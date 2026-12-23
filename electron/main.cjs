// StoryWeave — Electron 메인 프로세스: 원고 폴더 읽기·쓰기, Git 저장 지점, 스킬 실행
const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron')
const pdf = require('./pdf.cjs')
const fs = require('node:fs'), path = require('node:path')
const { execFile } = require('node:child_process')
const { runAgent } = require('./agent.cjs')
const makeNext = require('./next.cjs')
const makeSync = require('./sync.cjs')
// 한 컴퓨터에서 저자·편집자 두 역할을 시험할 때: SW_PROFILE=editor 로 설정·등록 원고를 따로 둔다
if (process.env.SW_PROFILE) app.setPath('userData', path.join(app.getPath('appData'), 'story-weave-' + process.env.SW_PROFILE.replace(/[^\w-]/g, '')))

const cfgPath = () => path.join(app.getPath('userData'), 'config.json')
const loadCfg = () => { try { return { roots: [], ...JSON.parse(fs.readFileSync(cfgPath(), 'utf8')) } } catch { return { roots: [], pluginPath: '' } } }
const me = () => { const u = loadCfg().user || {}; return { name: u.name || '', role: u.role === 'editor' ? 'editor' : 'author' } }
const saveCfg = c => { fs.mkdirSync(path.dirname(cfgPath()), { recursive: true }); fs.writeFileSync(cfgPath(), JSON.stringify(c, null, 1)) }
const readJson = (p, d = null) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')) } catch { return d } }
const isMs = d => fs.existsSync(path.join(d, 'manuscript.md'))

// 등록한 폴더가 원고 폴더이거나, 그 아래(또는 manuscripts/ 아래)에 원고 폴더가 있으면 찾는다
function findManuscripts(root) {
  if (!fs.existsSync(root)) return [{ dir: root, title: path.basename(root), author: '', round: '', missing: true }]
  const dirs = isMs(root) ? [root] : []
  if (!dirs.length) for (const base of [root, path.join(root, 'manuscripts')]) {
    if (!fs.existsSync(base)) continue
    for (const n of fs.readdirSync(base)) { const d = path.join(base, n); try { if (fs.statSync(d).isDirectory() && isMs(d)) dirs.push(d) } catch {} }
  }
  return dirs.map(dir => {
    const m = readJson(path.join(dir, 'manifest.json'), {}), s = readJson(path.join(dir, 'portal', 'state.json'), {})
    const sandbox = !!m.sandbox
    const helpOpen = (readJson(path.join(dir, 'collab', 'help.json'), []) || []).filter(h => h.status === 'open').length
    // 개발 실행(npm run dev)에서는 시험용 원고만 연다. 진짜 원고를 열려면 SW_REAL=1
    return { dir, title: m.title || path.basename(dir), author: m.author || '', round: (s.round && s.round.label) || '', sandbox, helpOpen, locked: DEV && !sandbox && !process.env.SW_REAL }
  })
}
const DEV = !!process.env.SW_DEV
const list = () => loadCfg().roots.flatMap(findManuscripts)
const guard = dir => {                                        // 등록된 원고 폴더 밖은 건드리지 않는다
  const m = list().find(x => x.dir === dir)
  if (!m) throw new Error('등록되지 않은 원고 폴더입니다.')
  if (m.locked) throw new Error('개발 실행에서는 시험용 원고만 엽니다.')
  return dir
}
const inside = (dir, rel) => { const p = path.resolve(dir, rel); if (!p.startsWith(path.resolve(dir) + path.sep)) throw new Error('원고 폴더 밖의 파일입니다.'); return p }
const git = (dir, args) => new Promise(res => execFile('git', ['-C', dir, ...args], { maxBuffer: 1 << 24 }, (e, out, err) => res({ ok: !e, out: (out || '').trim(), err: (err || '').trim() })))

const gitRaw = (dir, args) => new Promise(res => execFile('git', ['-C', dir, ...args], { maxBuffer: 1 << 26 }, (e, out) => res(e ? null : String(out))))

const H = {
  list,
  async addRoot() {
    const r = await dialog.showOpenDialog({ title: '원고 폴더 고르기', properties: ['openDirectory'] })
    if (!r.canceled && r.filePaths[0]) { const c = loadCfg(); if (!c.roots.includes(r.filePaths[0])) c.roots.push(r.filePaths[0]); saveCfg(c) }
    return list()
  },
  // 검토 항목을 만든 때의 원고(기준본)와 지금 원고의 차이. 항목의 줄 번호를 지금 원고에 맞추는 데 쓴다.
  async shiftOf(dir, round) {
    try {
      guard(dir)
      let base = null; const blob = round && round.meta && round.meta.base && round.meta.base.blob
      if (blob && /^[0-9a-f]{40}$/.test(blob)) base = await gitRaw(dir, ['cat-file', '-p', blob])
      if (base == null) {       // 예전 회차: 회차 상태(portal/state.json)가 마지막으로 기록된 때의 원고
        const c = (await git(dir, ['log', '-1', '--format=%H', '--', 'portal/state.json'])).out
        if (c) base = await gitRaw(dir, ['show', c + ':manuscript.md'])
      }
      if (base == null) return []
      const tmp = path.join(app.getPath('temp'), `sw-base-${process.pid}-${Date.now()}.md`); fs.writeFileSync(tmp, base)
      const d = await new Promise(res => execFile('git', ['diff', '--no-index', '-U0', '--no-color', tmp, path.join(dir, 'manuscript.md')], { maxBuffer: 1 << 26 }, (_e, out) => res(String(out || ''))))
      fs.rmSync(tmp, { force: true })
      const out = []; for (const l of d.split('\n')) { const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(l); if (m) out.push([+m[1], m[2] === undefined ? 1 : +m[2], +m[3], m[4] === undefined ? 1 : +m[4]]) }
      return out
    } catch { return [] }
  },
  async open(dir) {
    guard(dir)
    const m = readJson(path.join(dir, 'manifest.json'), {}), s = readJson(path.join(dir, 'portal', 'state.json'), {})
    const round = readJson(path.join(dir, 'portal', 'build', 'round.json'))
    const roundId = (round && round.meta && round.meta.round && round.meta.round.id) || (s.round && s.round.id) || 'r1'
    const dec = readJson(path.join(dir, 'portal', 'rounds', roundId, 'decisions.local.json'), [])
    return { dir, shift: await H.shiftOf(dir, round), title: m.title || path.basename(dir), author: m.author || '', sandbox: !!m.sandbox, me: me(), collab: sync.collab(dir), text: fs.readFileSync(path.join(dir, 'manuscript.md'), 'utf8'), round, roundId,
             decisions: Object.fromEntries((Array.isArray(dec) ? dec : []).map(d => [d.item, d])),
             submitted: readJson(path.join(dir, 'portal', 'rounds', roundId, 'submitted.json')), final: readJson(path.join(dir, 'portal', 'final.json')), finalCheck: (() => { try { return fs.readFileSync(path.join(dir, 'report', 'final-check.md'), 'utf8') } catch { return '' } })() }
  },
  saveText(dir, text) { guard(dir); const p = path.join(dir, 'manuscript.md'); fs.writeFileSync(p + '.tmp', text); fs.renameSync(p + '.tmp', p) },
  saveDecisions(dir, roundId, map) {
    guard(dir); const d = inside(dir, path.join('portal', 'rounds', String(roundId).replace(/[^\w-]/g, '_')))
    fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'decisions.local.json'), JSON.stringify(Object.values(map), null, 1))
  },
  async commit(dir, message, quiet) {
    guard(dir)
    if (!(await git(dir, ['rev-parse', '--is-inside-work-tree'])).ok) return '이 원고 폴더는 아직 이력 관리(Git)가 설정되지 않았습니다.'
    // 검토 데이터(portal/build)도 함께 주고받는다: 예전 원고 폴더의 제외 설정을 푼다
    const gi = path.join(dir, '.gitignore')
    if (fs.existsSync(gi) && /^portal\/build\/?$/m.test(fs.readFileSync(gi, 'utf8'))) fs.writeFileSync(gi, fs.readFileSync(gi, 'utf8').replace(/^portal\/build\/?\n?/m, ''))
    for (const p of ['manuscript.md', 'portal/rounds', 'portal/build', 'collab', '.gitignore']) if (fs.existsSync(path.join(dir, p))) await git(dir, ['add', '-A', p])
    if ((await git(dir, ['diff', '--cached', '--quiet'])).ok) return ''
    const email = (await git(dir, ['config', 'user.email'])).out || 'storyweave@localhost'
    const r = await git(dir, ['-c', 'user.name=' + (me().name || 'StoryWeave'), '-c', 'user.email=' + email, 'commit', '-m', message])
    if (!r.ok) return '이력에 기록하지 못했습니다: ' + (r.err || r.out)
    if (!quiet) sync.push(dir).then(p => { for (const w of BrowserWindow.getAllWindows()) w.webContents.send('sw:syncState', { dir, sync: p.state }) })
    return ''
  },
  // 저자가 "검토 마치기"를 누름: 회차 폴더에 기록하고 이력에 남긴다
  async submit(dir, roundId, info) {
    guard(dir); const rid = String(roundId).replace(/[^\w-]/g, '_')
    const d = inside(dir, path.join('portal', 'rounds', rid)); fs.mkdirSync(d, { recursive: true })
    const rec = { round: rid, submitted: true, at: new Date().toISOString(), decided: info.decided, total: info.total }
    fs.writeFileSync(path.join(d, 'submitted.json'), JSON.stringify(rec, null, 1))
    await H.commit(dir, `user-edit: 저자 ${rid} 검토 마침 (꼭 고를 것 ${info.decided}/${info.total})`)
    return rec
  },
  info: () => ({ editor: !!process.env.SW_EDITOR, me: me() }),
  setUser(name, role) { const c = loadCfg(); c.user = { name: String(name).trim().slice(0, 40), role: role === 'editor' ? 'editor' : 'author' }; saveCfg(c); return me() },
  sync: dir => sync.tick(guard(dir)),
  take: dir => sync.take(guard(dir)),
  give: dir => sync.give(guard(dir)),
  help: (dir, message, where) => sync.help(guard(dir), message, where),
  reply: (dir, id, message) => sync.reply(guard(dir), id, message),
  asset(dir, rel) {
    guard(dir); const p = inside(dir, rel)
    const mime = { '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' }[path.extname(p).toLowerCase()]
    if (!mime) throw new Error('그림 파일이 아닙니다.')
    return `data:${mime};base64,` + fs.readFileSync(p).toString('base64')
  },
  async run(dir, prompt, e) {          // 편집자용 상태 점검(읽기 전용)
    guard(dir)
    const r = await runAgent({ cwd: dir, prompt, plugin: pluginPath(), mode: 'read' }, ev => { if (ev.line) e.sender.send('sw:runLog', ev.line) })
    if (r.error) e.sender.send('sw:runLog', r.error)
  },
  pdfSizes: () => Object.entries(pdf.SIZES).map(([id, s]) => ({ id, label: s.label })),
  async exportPdf(dir, opts) {
    guard(dir)
    const m = readJson(path.join(dir, 'manifest.json'), {}), s = readJson(path.join(dir, 'portal', 'state.json'), {})
    const title = m.title || path.basename(dir), label = [(s.round && s.round.label) ? s.round.label + ' 편집본' : '', new Date().toLocaleDateString('ko-KR')].filter(Boolean).join(' · ')
    const size = pdf.SIZES[opts.size] ? opts.size : 'a4'
    const name = `${title} - ${(s.round && s.round.label) || '원고'} (${pdf.SIZES[size].label.split(' ')[0]}).pdf`.replace(/[\\/:*?"<>|]/g, '_')
    const r = process.env.SW_PDF_OUT ? { filePath: process.env.SW_PDF_OUT } : await dialog.showSaveDialog({ title: 'PDF로 저장', defaultPath: path.join(pdf.docsDir(), name), filters: [{ name: 'PDF', extensions: ['pdf'] }] })
    if (r.canceled || !r.filePath) return ''
    await pdf.exportPdf(dir, { size, font: opts.font, marks: !!opts.marks, review: Array.isArray(opts.review) ? opts.review.slice(0, 1500) : null, title, author: m.author || '', label }, r.filePath)
    if (!process.env.SW_PDF_OUT) shell.showItemInFolder(r.filePath)
    return r.filePath
  },
  nextStatus: dir => next.status(guard(dir)),
  nextStart: (dir, kind, e) => next.start(guard(dir), ev => e.sender.send('sw:nextLog', ev), kind === 'final' ? 'final' : 'next'),
  // 이전 상태: 원고가 바뀐 기록 목록, 그때와 지금의 차이, 그때의 전문
  async history(dir) {
    guard(dir)
    const r = await git(dir, ['log', '-n', '120', '--format=%H%x09%aI%x09%an%x09%s', '--', 'manuscript.md'])
    const what = (s, by) => /^user-edit/.test(s) ? (/회수/.test(s) ? '검토 내용 정리' : `${by} 님이 고침`) : /^sw-final/.test(s) ? '원고 마무리 점검' : /^sw-format/.test(s) ? '형식 바로잡음' : /^sw-/.test(s) ? '편집본 반영' : /^init|^import/i.test(s) ? '처음 상태' : '기록'
    return r.out.split('\n').filter(Boolean).map(l => { const [sha, at, by, ...s] = l.split('\t'); return { sha, at, by, what: what(s.join(' '), by) } })
  },
  async historyDiff(dir, sha) {
    guard(dir); if (!/^[0-9a-f]{7,40}$/.test(sha)) return { hunks: [], total: 0 }
    const d = await git(dir, ['diff', '-U0', '--no-color', sha, '--', 'manuscript.md'])
    const hunks = []; let cur = null
    for (const l of d.out.split('\n')) {
      const m = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(l)
      if (m) { cur = { before: [], after: [], start: +m[1], count: m[2] === undefined ? 1 : +m[2] }; hunks.push(cur) }
      else if (cur && l.startsWith('-') && !l.startsWith('---')) cur.before.push(l.slice(1))
      else if (cur && l.startsWith('+') && !l.startsWith('+++')) cur.after.push(l.slice(1))
    }
    return { hunks: hunks.slice(0, 200), total: hunks.length }
  },
  async historyText(dir, sha) { guard(dir); if (!/^[0-9a-f]{7,40}$/.test(sha)) return null; return gitRaw(dir, ['show', sha + ':manuscript.md']) },
  // 마무리를 풀고 다시 검토(편집자용)
  async reopen(dir) { guard(dir); fs.rmSync(path.join(dir, 'portal', 'final.json'), { force: true }); await git(dir, ['add', '-A', 'portal/final.json']); return H.commit(dir, 'sw-final: 마무리 풀고 다시 검토') },
  async exportDocx(dir) {
    guard(dir)
    const m = readJson(path.join(dir, 'manifest.json'), {}), name = `${m.title || path.basename(dir)} - 최종 원고.docx`.replace(/[\\/:*?"<>|]/g, '_')
    const r = process.env.SW_DOCX_OUT ? { filePath: process.env.SW_DOCX_OUT } : await dialog.showSaveDialog({ title: 'Word로 저장', defaultPath: path.join(pdf.docsDir(), name), filters: [{ name: 'Word', extensions: ['docx'] }] })
    if (r.canceled || !r.filePath) return { path: '' }
    const env = { ...process.env, PATH: [process.env.PATH, '/opt/homebrew/bin', '/usr/local/bin'].join(':') }
    const x = await new Promise(res => execFile('python3', [path.join(pluginPath(), 'scripts', 'export_docx.py'), dir, r.filePath, '--final'], { env, maxBuffer: 1 << 24 }, (e, o, err) => res({ ok: !e, err: String(err || (e && e.message) || '') })))
    if (!x.ok) return { path: '', error: /pandoc/i.test(x.err) ? 'Word 파일을 만드는 도구(pandoc)가 이 컴퓨터에 없습니다. 편집자에게 알려 주세요. PDF로는 지금 저장하실 수 있습니다.' : 'Word 파일을 만들지 못했습니다. 편집자에게 알려 주세요.', detail: x.err.slice(-800) }
    if (!process.env.SW_DOCX_OUT) shell.showItemInFolder(r.filePath)
    return { path: r.filePath }
  },
  nextStop: dir => next.stop(guard(dir)),
  nextAccept: async dir => { const e = await next.accept(guard(dir)); if (!e) await sync.push(dir); return e },
  nextDiscard: dir => next.discard(guard(dir)),
}
const pluginPath = () => loadCfg().pluginPath || process.env.SW_PLUGIN || path.resolve(__dirname, '..', '..', 'kstory-claude-marketplace', 'plugins', 'storyweave-editor')
const sync = makeSync({ git, me, commit: (dir, m) => H.commit(dir, m, true) })
const next = makeNext({ userData: () => app.getPath('userData'), pluginPath, commitMain: dir => H.commit(dir, 'user-edit: 저자 검토·수정 (자동 기록)') })
const WITH_EVENT = new Set(['run', 'nextStart'])
for (const [k, fn] of Object.entries(H)) ipcMain.handle('sw:' + k, (e, ...a) => WITH_EVENT.has(k) ? fn(...a, e) : fn(...a))

function createWindow() {
  const w = new BrowserWindow({ width: 1480, height: 940, minWidth: 980, minHeight: 640, title: 'StoryWeave',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true } })
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  if (process.env.SW_DEV) w.loadURL('http://localhost:5173'); else w.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
}
app.whenReady().then(() => {
  const auto = [process.env.SW_ROOT, DEV && path.resolve(__dirname, '..', '..', 'sandbox-manuscript' + (process.env.SW_PROFILE ? '-' + process.env.SW_PROFILE : ''))].filter(p => p && fs.existsSync(p))
  if (auto.length) { const c = loadCfg(); for (const p of auto) if (!c.roots.includes(p)) c.roots.push(p); saveCfg(c) }
  createWindow(); app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow() })
})
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
