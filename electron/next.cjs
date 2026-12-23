// "다음 편집본 만들기": 저자의 결정을 회수하고, 결정대로 원고를 고치고, 다음 검토 항목을 만든다.
// 작업은 원고 폴더가 아니라 별도 작업본(Git worktree, 가지 sw-draft)에서 한다.
// 끝나면 바뀐 곳을 보여 주고, 저자가 받아들이면 원고에 합치고(ff), 버리면 작업본만 지운다.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto')
const { execFile } = require('node:child_process')
const { runAgent } = require('./agent.cjs')
const { explain } = require('./explain.cjs')

const BR = 'sw-draft'
const sh = (cmd, args, opts = {}) => new Promise(res => execFile(cmd, args, { maxBuffer: 1 << 26, ...opts }, (e, out, err) => res({ ok: !e, out: (out || '').trim(), err: (err || '').trim() || (e && e.message) || '' })))
const git = (dir, args) => sh('git', ['-C', dir, ...args])
const ID = ['-c', 'user.name=StoryWeave', '-c', 'user.email=storyweave@localhost']
const readJson = (p, d = null) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')) } catch { return d } }
const cpdir = (a, b) => { if (fs.existsSync(a)) fs.cpSync(a, b, { recursive: true, force: true }) }

module.exports = function makeNext({ userData, pluginPath, commitMain }) {
  const workOf = dir => path.join(userData(), 'work', crypto.createHash('sha1').update(dir).digest('hex').slice(0, 12))
  const metaOf = dir => workOf(dir) + '.json'
  const running = new Map()                 // dir → AbortController
  const hasDraft = async dir => (await git(dir, ['rev-parse', '--verify', '--quiet', BR])).ok

  async function cleanup(dir) {
    const w = workOf(dir)
    await git(dir, ['worktree', 'remove', '--force', w]); fs.rmSync(w, { recursive: true, force: true })
    await git(dir, ['worktree', 'prune']); await git(dir, ['branch', '-D', BR]); fs.rmSync(metaOf(dir), { force: true })
  }

  // 원고에서 바뀐 곳(문단 단위 전/후)
  async function changes(dir) {
    const d = await git(dir, ['diff', '-U0', '--no-color', 'HEAD', BR, '--', 'manuscript.md'])
    const hunks = []; let cur = null
    for (const l of d.out.split('\n')) {
      if (l.startsWith('@@')) { cur = { before: [], after: [] }; hunks.push(cur) }
      else if (cur && l.startsWith('-') && !l.startsWith('---')) cur.before.push(l.slice(1))
      else if (cur && l.startsWith('+') && !l.startsWith('+++')) cur.after.push(l.slice(1))
    }
    const clean = a => a.filter(s => s.trim() && !/^<!--\s*\/?sw:/.test(s))
    return hunks.map(h => ({ before: clean(h.before), after: clean(h.after) })).filter(h => h.before.length || h.after.length)
  }
  async function status(dir) {
    if (running.has(dir)) return { state: 'running' }
    if (!(await hasDraft(dir))) return { state: 'none' }
    const meta = readJson(metaOf(dir), {})
    if (!meta.finished) { await cleanup(dir); return { state: 'none' } }       // 중간에 꺼진 작업본은 버린다
    const hunks = await changes(dir)
    const files = (await git(dir, ['diff', '--stat', 'HEAD', BR])).out.split('\n').pop() || ''
    return { state: 'pending', draft: { kind: meta.kind || 'next', marks: meta.marks || 0, summary: meta.summary || '', next: meta.next || '', hunks: hunks.slice(0, 300), total: hunks.length, files } }
  }

  // 실패하면 쉬운 안내(trouble)를 붙여 돌려준다
  async function start(dir, on, kind = 'next') {
    const tail = []; const on2 = ev => { if (ev.line) { tail.push(ev.line); if (tail.length > 12) tail.shift() } on(ev) }
    const r = await start0(dir, on2, kind)
    if (!r.ok) r.trouble = { ...explain(r.error, kind === 'final' ? '마무리하지' : '만들지'), log: tail.join('\n').slice(-1500) }
    return r
  }
  async function start0(dir, on, kind) {
    const FINAL = kind === 'final'
    if (running.has(dir)) return { ok: false, error: '이미 만드는 중입니다.' }
    const plugin = pluginPath(); const w = workOf(dir)
    if (!fs.existsSync(plugin)) return { ok: false, error: `편집 도구(플러그인) 폴더를 찾지 못했습니다: ${plugin}` }
    if (!(await sh('python3', ['--version'])).ok) return { ok: false, error: 'python3을 찾지 못했습니다.' }
    const ac = new AbortController(); running.set(dir, ac)
    try {
      const e = await commitMain(dir); if (e) return { ok: false, error: e }
      const st = (await git(dir, ['status', '--porcelain'])).out
      if (st) return { ok: false, error: '원고 폴더에 기록되지 않은 다른 변경이 있어 시작하지 않았습니다. 편집자에게 알려 주세요.\n' + st }
      await cleanup(dir)
      const state = readJson(path.join(dir, 'portal', 'state.json'), {})
      const rid = (state.round && state.round.id) || 'r1', next = 'r' + ((parseInt(rid.slice(1), 10) || 1) + 1)
      fs.mkdirSync(path.dirname(w), { recursive: true })
      const wt = await git(dir, ['worktree', 'add', '-B', BR, w, 'HEAD']); if (!wt.ok) return { ok: false, error: '작업본을 만들지 못했습니다: ' + wt.err }
      cpdir(path.join(dir, 'portal', 'build'), path.join(w, 'portal', 'build'))
      fs.writeFileSync(metaOf(dir), JSON.stringify({ kind, rid, next, started: new Date().toISOString() }))
      if (FINAL) return await finalRun(dir, w, plugin, rid, ac, on)

      on({ step: '고르신 내용을 정리하는 중' })
      const dec = path.join(w, 'portal', 'rounds', rid, 'decisions.local.json')
      if (fs.existsSync(dec)) {
        const p = await sh('python3', [path.join(plugin, 'scripts', 'portal_pull.py'), w, dec, '--round', rid], { cwd: w })
        on({ line: p.out || p.err }); if (!p.ok) { await cleanup(dir); return { ok: false, error: '고르신 내용을 정리하지 못했습니다. 편집자에게 알려 주세요.\n' + p.err.split('\n').slice(-2).join(' ') } }
        await git(w, ['add', '-A']); await git(w, [...ID, 'commit', '-m', `user-edit: 저자 ${rid} 검토 회수`])
      } else on({ line: '고른 항목이 없습니다.' })

      const prompt = [
        `너는 StoryWeave 앱 안에서 사람 없이 실행된다. 현재 폴더는 원고 저장소의 임시 작업본이다. 질문하지 말고 끝까지 진행한다.`,
        `$SW = ${path.join(plugin, 'scripts')}`,
        `상황: 저자가 ${rid} 검토를 마쳤다. 결정은 회수되어 report/author-reply-${rid}.md 와 portal/rounds/${rid}/decisions.json 에 있다(없으면 고른 항목이 없는 것이다).`,
        `할 일:`,
        `1. storyweave-editor:sw-round-edit 스킬대로 ${next} 편집을 한다. 저자가 결정한 것만 반영한다. 결정하지 않은 항목은 건드리지 않고, 다음 회차에 그대로 다시 묻는다. 반영할 결정이 없으면 원고를 고치지 않는다.`,
        `2. storyweave-editor:sw-portal-publish 스킬의 1·2단계만 한다: portal/state.json을 ${next}로 갱신하고(prev=${rid}, edits, overrides) portal_build.py를 실행해 portal/build/round.json을 새로 만든다. Artifact 게시, 인쇄본, 공유 안내는 하지 않는다.`,
        `3. 단계마다 커밋한다(git -c user.name=StoryWeave -c user.email=storyweave@localhost commit). 커밋 메시지에 Co-Authored-By나 세션 링크를 넣지 않는다. push는 하지 않는다.`,
        `규칙: 이 폴더 밖의 파일은 고치지 않는다. source/ 는 접수 당시 원본 보관용이며 새 수정본이 아니다. 새 수치는 출처를 확인한 것만 넣고, 저자의 증언은 저자가 말한 것만 쓴다.`,
        `마지막 메시지는 저자가 읽는 요약이다. 쉬운 한국어 다섯 줄 이내로, 무엇을 고쳤는지와 저자가 다음에 확인할 것을 쓴다. 파일 이름, 줄 번호, 스킬 이름, 커밋 번호, 회차 기호(r2 등)는 쓰지 않는다.`,
      ].join('\n')
      const r = await runAgent({ cwd: w, prompt, plugin, mode: 'edit', signal: ac.signal }, on)
      if (!r.ok) { await cleanup(dir); return { ok: false, error: r.error || '만들지 못했습니다.' } }
      const dirty = (await git(w, ['status', '--porcelain'])).out          // 커밋을 빠뜨린 변경이 있으면 마저 기록
      if (dirty) { await git(w, ['add', '-A']); await git(w, [...ID, 'commit', '-m', `sw-edit(${next}): 남은 변경 기록`]) }
      fs.writeFileSync(metaOf(dir), JSON.stringify({ rid, next, finished: new Date().toISOString(), summary: r.summary }))
      return { ok: true }
    } finally { running.delete(dir) }
  }
  // 원고 마무리: 새로 쓴 글(편집 초안·옮긴 자리)을 마지막으로 다시 점검하고, 표시 주석을 뺀다
  async function finalRun(dir, w, plugin, rid, ac, on) {
    on({ step: '새로 쓴 글을 마지막으로 다시 읽는 중' })
    const prompt = [
      `너는 StoryWeave 앱 안에서 사람 없이 실행된다. 현재 폴더는 원고 저장소의 임시 작업본이다. 질문하지 말고 끝까지 진행한다.`,
      `$SW = ${path.join(plugin, 'scripts')}`,
      `상황: 저자가 검토를 모두 마치고 원고를 마무리하려 한다. storyweave-editor:sw-final-check 스킬대로 마지막 점검을 한다.`,
      `표시 주석(<!-- sw:draft … -->, <!-- sw:moved … -->)은 지우지 않는다. 앱이 점검 뒤에 뺀다.`,
      `단계마다 커밋한다(git -c user.name=StoryWeave -c user.email=storyweave@localhost commit). 커밋 메시지에 Co-Authored-By나 세션 링크를 넣지 않는다. push는 하지 않는다.`,
      `규칙: 이 폴더 밖의 파일은 고치지 않는다. source/ 는 접수 당시 원본 보관용이다. 저자의 뜻과 문체는 바꾸지 않는다.`,
      `마지막 메시지는 저자가 읽는 요약이다. 쉬운 한국어 다섯 줄 이내로, 무엇을 바로잡았는지와 저자가 직접 확인해야 할 것(확인하지 못한 수치 등)을 쓴다. 파일 이름, 줄 번호, 스킬 이름, 커밋 번호, 회차 기호는 쓰지 않는다.`,
    ].join('\n')
    const r = await runAgent({ cwd: w, prompt, plugin, mode: 'edit', signal: ac.signal, kind: 'final' }, on)
    if (!r.ok) { await cleanup(dir); return { ok: false, error: r.error || '마무리하지 못했습니다.' } }
    on({ step: '편집 표시를 지우는 중' })
    const p = path.join(w, 'manuscript.md'), t = fs.readFileSync(p, 'utf8')
    const marks = (t.match(/<!--\s*sw:(draft|moved)\b[^>]*-->/g) || []).length
    fs.writeFileSync(p, t.replace(/^[ \t]*<!--\s*\/?sw:(draft|moved)\b[^>]*-->[ \t]*\n?/gm, '').replace(/\n{4,}/g, '\n\n\n'))
    fs.mkdirSync(path.join(w, 'portal'), { recursive: true })
    fs.writeFileSync(path.join(w, 'portal', 'final.json'), JSON.stringify({ final: true, at: new Date().toISOString(), round: rid, marks, summary: r.summary }, null, 1))
    await git(w, ['add', '-A']); await git(w, [...ID, 'commit', '-m', `sw-final: 마지막 점검 반영, 편집 표시 ${marks}곳 제거, 원고 마무리`])
    fs.writeFileSync(metaOf(dir), JSON.stringify({ kind: 'final', rid, finished: new Date().toISOString(), summary: r.summary, marks }))
    return { ok: true }
  }
  function stop(dir) { const ac = running.get(dir); if (ac) ac.abort() }

  async function accept(dir) {
    const st = await status(dir); if (st.state !== 'pending') return '받아들일 편집본이 없습니다.'
    const e = await commitMain(dir); if (e) return e
    const m = await git(dir, ['merge', '--ff-only', BR])
    if (!m.ok) return '편집본을 만든 뒤에 원고가 바뀌어서 합치지 못했습니다. 편집자에게 알려 주세요.'
    if ((st.draft.kind || 'next') !== 'final') cpdir(path.join(workOf(dir), 'portal', 'build'), path.join(dir, 'portal', 'build'))
    await cleanup(dir); return ''
  }
  async function discard(dir) { await cleanup(dir); return '' }
  return { status, start, stop, accept, discard }
}
