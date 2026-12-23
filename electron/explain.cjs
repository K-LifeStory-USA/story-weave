// 막혔을 때 저자에게 보여 줄 쉬운 안내. 원래 오류(raw)는 편집자에게 보내는 도움 요청에만 붙인다.
const SAFE = ' 원고와 고르신 내용은 그대로 있습니다.'
const RULES = [
  [/멈췄습니다|aborted/i, 'stopped', '멈췄습니다.' + SAFE, false],
  [/\/login|invalid api key|authentication|unauthori[sz]ed|\b401\b|oauth|not logged in|로그인/i, 'login', '이 컴퓨터의 Claude 로그인이 풀린 것 같습니다. 다시 로그인해야 계속할 수 있습니다. 편집자에게 도움을 요청해 주세요.' + SAFE, true],
  [/usage limit|rate.?limit|\b429\b|limit reached|overloaded|\b529\b|quota/i, 'limit', '지금은 Claude 사용량이 가득 찼거나 붐비고 있습니다. 몇 시간 뒤에 다시 눌러 주세요.' + SAFE, false],
  [/ENOTFOUND|ECONNRE|ETIMEDOUT|EAI_AGAIN|network|fetch failed|socket hang up/i, 'network', '인터넷 연결이 끊긴 것 같습니다. 연결을 확인하고 다시 눌러 주세요.' + SAFE, false],
  [/max_turns/i, 'long', '작업이 너무 길어져 중간에 멈췄습니다. 한 번 더 눌러 보시고, 또 멈추면 편집자에게 도움을 요청해 주세요.' + SAFE, true],
  [/python3|플러그인|편집 도구|실행기를 불러오지/i, 'setup', '앱 설치에 빠진 것이 있어 시작하지 못했습니다. 편집자가 한 번 봐야 합니다.' + SAFE, true],
  [/기록되지 않은 다른 변경|합치지 못했습니다|작업본을 만들지|겹쳐서/i, 'repo', '원고 폴더 상태가 예상과 달라 진행하지 않았습니다. 편집자가 한 번 봐야 합니다.' + SAFE, true],
]
/** @returns {{kind:string, text:string, needHelp:boolean, detail:string}} */
function explain(raw, what = '만들지') {
  const s = String(raw || '')
  for (const [re, kind, text, needHelp] of RULES) if (re.test(s)) return { kind, text, needHelp, detail: s.slice(0, 1500) }
  return { kind: 'unknown', text: `${what} 못했습니다. 한 번 더 눌러 보시고, 또 안 되면 편집자에게 도움을 요청해 주세요.` + SAFE, needHelp: true, detail: s.slice(0, 1500) }
}
module.exports = { explain }
