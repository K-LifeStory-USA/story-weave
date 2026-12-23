// 스킬 실행기. Claude Agent SDK로 storyweave-editor 플러그인의 스킬을 실행한다.
// 인증: 이 컴퓨터에 로그인된 Claude(Claude Code)를 그대로 쓴다. 앱은 로그인 정보를 받거나 저장하지 않는다.
//       ANTHROPIC_API_KEY 환경 변수가 있으면 SDK가 그것을 쓴다(나중에 API 키 실행으로 바꿀 때).
// 권한: SDK의 권한 체계를 쓴다. 고치는 실행(mode 'edit')은 작업 폴더(cwd) 안의 파일 수정과,
//       아래 목록의 명령만 허용한다. 목록에 없는 도구·명령은 물어볼 사람이 없으므로 거절된다.
const fs = require('node:fs')
const { execFileSync } = require('node:child_process')

const READ = ['Skill', 'Read', 'Glob', 'Grep', 'TodoWrite']
const EDIT = [...READ, 'Edit', 'Write', 'WebSearch', 'WebFetch',
  'Bash(python3:*)', 'Bash(git add:*)', 'Bash(git commit:*)', 'Bash(git -c:*)', 'Bash(git status:*)', 'Bash(git diff:*)', 'Bash(git log:*)', 'Bash(git mv:*)', 'Bash(git show:*)',
  'Bash(ls:*)', 'Bash(cat:*)', 'Bash(head:*)', 'Bash(tail:*)', 'Bash(wc:*)', 'Bash(grep:*)', 'Bash(mkdir:*)', 'Bash(cp:*)']
const NEVER = ['Bash(git push:*)', 'Bash(git remote:*)', 'Bash(git reset:*)', 'Bash(git checkout:*)', 'Bash(git branch:*)', 'Bash(git worktree:*)', 'Bash(rm:*)', 'Bash(sudo:*)', 'Bash(curl:*)', 'Bash(ssh:*)']

// 저자에게 보여 줄 쉬운 진행 단계
function stepOf(b) {
  const s = JSON.stringify(b.input || {})
  if (b.name === 'Skill') return /final-check/.test(s) ? '새로 쓴 글을 마지막으로 다시 읽는 중' : /round-edit/.test(s) ? '고르신 내용대로 원고를 고치는 중' : /portal-publish/.test(s) ? '다음 검토 항목을 준비하는 중' : null
  if (b.name === 'Bash') return /portal_build/.test(s) ? '다음 검토 항목을 만드는 중' : /footnotes\.py|numbering\.py/.test(s) ? '각주와 번호를 정리하는 중' : /edits\.py|blocks\.py/.test(s) ? '원고에 반영하는 중' : /git .*commit/.test(s) ? '바뀐 내용을 기록하는 중' : null
  if (b.name === 'WebSearch' || b.name === 'WebFetch') return '수치와 출처를 확인하는 중'
  if (b.name === 'Edit' || b.name === 'Write') return /manuscript\.md/.test(s) ? '원고를 고치는 중' : /state\.json|overrides/.test(s) ? '다음 검토 항목을 준비하는 중' : null
  return null
}

/** @returns {Promise<{ok:boolean, summary:string, error?:string}>} */
async function runAgent({ cwd, prompt, plugin, mode = 'read', signal, kind }, on) {
  if (!fs.existsSync(plugin)) return { ok: false, summary: '', error: `플러그인 폴더를 찾지 못했습니다: ${plugin}` }
  if (process.env.SW_FAKE_AGENT === 'fail') return { ok: false, summary: '', error: 'Invalid API key · Please run /login' }
  if (process.env.SW_FAKE_AGENT) return fake(cwd, on, kind)            // 자동 시험용
  let sdk
  try { sdk = await import('@anthropic-ai/claude-agent-sdk') } catch (e) { return { ok: false, summary: '', error: 'Claude 실행기를 불러오지 못했습니다. (' + e.message + ')' } }
  const abortController = new AbortController()
  if (signal) signal.addEventListener('abort', () => abortController.abort())
  let summary = '', ok = false, error = ''
  try {
    const q = sdk.query({ prompt, options: {
      cwd, plugins: [{ type: 'local', path: plugin }], additionalDirectories: [plugin], abortController,
      allowedTools: mode === 'edit' ? EDIT : READ, disallowedTools: NEVER, permissionMode: mode === 'edit' ? 'acceptEdits' : 'default',
    } })
    for await (const m of q) {
      if (m.type === 'system' && m.subtype === 'init') on({ line: `플러그인: ${(m.plugins || []).map(p => p.name).join(', ') || '없음'}` })
      else if (m.type === 'assistant') for (const b of (m.message && m.message.content) || []) {
        if (b.type === 'text' && b.text.trim()) { summary = b.text.trim(); on({ line: summary }) }
        else if (b.type === 'tool_use') { const st = stepOf(b); if (st) on({ step: st }); on({ line: `· ${b.name} ${JSON.stringify(b.input || {}).slice(0, 160)}` }) }
      } else if (m.type === 'result') {
        ok = m.subtype === 'success' && !m.is_error; if (m.result) summary = String(m.result).trim()
        if (!ok) error = '작업이 끝까지 가지 못했습니다 (' + m.subtype + '). ' + summary.slice(0, 300)
        on({ line: ok ? '— 끝 —' : '— 멈춤: ' + m.subtype + ' —' })
      }
    }
  } catch (e) {
    error = abortController.signal.aborted ? '멈췄습니다.' : '실행하지 못했습니다: ' + (e && e.message || e)
    on({ line: error })
  }
  return { ok, summary, error }
}

// 실제 AI 없이 흐름만 시험: 원고 한 곳을 고치고 커밋한다
function fake(cwd, on, kind) {
  const p = require('node:path').join(cwd, 'manuscript.md')
  if (kind === 'final') {
    fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace('포퓰리즘', '포퓰리즘 '))
    execFileSync('git', ['-C', cwd, '-c', 'user.name=StoryWeave', '-c', 'user.email=sw@localhost', 'commit', '-qam', 'sw-final(test): 시험 점검'])
    return { ok: true, summary: '시험 실행: 새로 쓴 글에서 띄어쓰기 한 곳을 바로잡았습니다. 표 1-1의 수치 두 건은 출처를 확인하지 못했으니 직접 확인해 주세요.' }
  }
  on({ step: '고르신 내용대로 원고를 고치는 중' })
  fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace('남미는 지난 한 세기 동안', '남미는 지난 백 년 동안'))
  execFileSync('git', ['-C', cwd, '-c', 'user.name=StoryWeave', '-c', 'user.email=sw@localhost', 'commit', '-qam', 'sw-edit(test): 시험 수정'])
  return { ok: true, summary: '시험 실행: 1장 첫 문장의 표현 한 곳을 고쳤습니다.' }
}
module.exports = { runAgent }
