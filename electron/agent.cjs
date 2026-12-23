// 스킬 실행기 (실험 단계). Claude Agent SDK로 storyweave-editor 플러그인의 스킬을 원고 폴더에서 실행한다.
// 인증은 이 컴퓨터에 로그인된 Claude(Claude Code)를 그대로 쓴다. 앱은 로그인 정보를 받거나 저장하지 않는다.
// ANTHROPIC_API_KEY 환경 변수가 있으면 SDK가 그것을 쓴다(나중에 API 키 실행으로 바꿀 때).
const fs = require('node:fs')
async function runAgent({ dir, prompt, plugin }, log) {
  if (!fs.existsSync(plugin)) return log(`플러그인 폴더를 찾지 못했습니다: ${plugin}\n설정 파일(config.json)의 pluginPath를 확인해 주세요.`)
  let sdk
  try { sdk = await import('@anthropic-ai/claude-agent-sdk') } catch (e) { return log('Claude Agent SDK를 불러오지 못했습니다. npm install을 확인해 주세요.\n' + e.message) }
  try {
    // 지금은 읽기 전용 도구만 허용한다. 원고를 고치는 스킬은 승인 화면을 만든 뒤 연다.
    const q = sdk.query({ prompt, options: { cwd: dir, plugins: [{ type: 'local', path: plugin }], allowedTools: ['Skill', 'Read', 'Glob', 'Grep'], permissionMode: 'default' } })
    for await (const m of q) {
      if (m.type === 'system' && m.subtype === 'init') log(`플러그인: ${(m.plugins || []).map(p => p.name).join(', ') || '없음'}`)
      else if (m.type === 'assistant') for (const b of (m.message && m.message.content) || []) { if (b.type === 'text' && b.text.trim()) log(b.text.trim()); else if (b.type === 'tool_use') log(`· ${b.name}`) }
      else if (m.type === 'result') log(m.subtype === 'success' ? '— 끝 —' : `— 멈춤: ${m.subtype} —`)
    }
  } catch (e) { log('실행하지 못했습니다: ' + (e && e.message || e) + '\n이 컴퓨터에서 Claude에 로그인되어 있는지 확인해 주세요.') }
}
module.exports = { runAgent }
