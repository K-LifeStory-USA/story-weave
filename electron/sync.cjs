// 양방향 작업: 원격 저장소(Git)로 원고·결정·상태를 주고받는다.
// - 열 때와 주기적으로 받아 오고(pull), 기록이 생길 때마다 올린다(push). 사용자는 Git을 보지 않는다.
// - 한 번에 한쪽만 고친다: collab/state.json 의 holder('author' | 'editor'). 다른 쪽은 읽기만 한다.
// - 도움 요청과 답변: collab/help.json
const fs = require('node:fs'), path = require('node:path')

module.exports = function makeSync({ git, commit, me }) {
  const readJson = (p, d) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')) } catch { return d } }
  const hasRemote = async dir => !!(await git(dir, ['remote'])).out
  const branch = async dir => (await git(dir, ['rev-parse', '--abbrev-ref', 'HEAD'])).out || 'main'

  function collab(dir) {
    const s = readJson(path.join(dir, 'collab', 'state.json'), {})
    return { holder: s.holder === 'editor' ? 'editor' : 'author', name: s.name || '', since: s.since || '', help: readJson(path.join(dir, 'collab', 'help.json'), []) }
  }

  /** 받아 오기. changed: 상대가 올린 내용이 들어왔다 */
  async function pull(dir) {
    if (!(await hasRemote(dir))) return { state: 'local', changed: false }
    if (!(await git(dir, ['fetch', '--quiet', 'origin'])).ok) return { state: 'offline', changed: false }
    const up = 'origin/' + await branch(dir)
    if (!(await git(dir, ['rev-parse', '--verify', '--quiet', up])).ok) return { state: 'ahead', changed: false }
    const [ahead, behind] = (await git(dir, ['rev-list', '--left-right', '--count', `HEAD...${up}`])).out.split(/\s+/).map(Number)
    if (!behind) return { state: ahead ? 'ahead' : 'ok', changed: false }
    if ((await git(dir, ['status', '--porcelain'])).out) return { state: 'busy', changed: false }        // 기록 전인 변경이 있으면 다음에
    const r = ahead ? await git(dir, ['rebase', up]) : await git(dir, ['merge', '--ff-only', up])
    if (!r.ok) { if (ahead) await git(dir, ['rebase', '--abort']); return { state: 'conflict', changed: false } }
    return { state: ahead ? 'ahead' : 'ok', changed: true }
  }
  /** 올리기 */
  async function push(dir) {
    if (!(await hasRemote(dir))) return { state: 'local', changed: false }
    const br = await branch(dir)
    let r = await git(dir, ['push', '--quiet', '-u', 'origin', br]), changed = false
    if (!r.ok) {
      const p = await pull(dir); if (p.state === 'conflict' || p.state === 'offline') return p
      changed = p.changed; r = await git(dir, ['push', '--quiet', '-u', 'origin', br])
    }
    return { state: r.ok ? 'ok' : 'offline', changed }
  }
  /** 주기 점검: 기록 → 받기 → (앞서 있으면) 올리기 */
  async function tick(dir) {
    let r = await pull(dir)
    if (r.state === 'ahead') { const p = await push(dir); r = { state: p.state, changed: r.changed || p.changed } }
    return { sync: r.state, changed: r.changed, collab: collab(dir), me: me() }
  }
  // collab 파일을 바꾸는 일은 항상: 받기 → 바꾸기 → 기록 → 올리기
  async function change(dir, message, fn) {
    await pull(dir)
    fs.mkdirSync(path.join(dir, 'collab'), { recursive: true }); fn()
    const e = await commit(dir, message); if (e) return { error: e }
    const p = await push(dir)
    return { sync: p.state, collab: collab(dir), error: p.state === 'conflict' ? '상대가 동시에 바꾼 내용과 겹쳐서 올리지 못했습니다.' : '' }
  }
  const writeState = (dir, holder) => fs.writeFileSync(path.join(dir, 'collab', 'state.json'), JSON.stringify({ holder, name: me().name, since: new Date().toISOString() }, null, 1))
  const writeHelp = (dir, list) => fs.writeFileSync(path.join(dir, 'collab', 'help.json'), JSON.stringify(list, null, 1))

  return {
    collab, pull, push, tick,
    take: dir => change(dir, `collab: ${me().name} 이어받음`, () => writeState(dir, me().role)),
    give: dir => change(dir, `collab: ${me().name} 돌려줌`, () => writeState(dir, me().role === 'editor' ? 'author' : 'editor')),
    help: (dir, message, where) => change(dir, `collab: 도움 요청 (${me().name})`, () => {
      const list = collab(dir).help
      list.push({ id: Date.now().toString(36), from: me().name, at: new Date().toISOString(), message: String(message).slice(0, 4000), where: where || '', status: 'open', reply: '', replyBy: '', replyAt: '' })
      writeHelp(dir, list)
    }),
    reply: (dir, id, message) => change(dir, `collab: 도움 요청에 답함 (${me().name})`, () => {
      const list = collab(dir).help; const h = list.find(x => x.id === id)
      if (h) { h.status = 'answered'; h.reply = String(message).slice(0, 4000); h.replyBy = me().name; h.replyAt = new Date().toISOString() }
      writeHelp(dir, list)
    }),
  }
}
