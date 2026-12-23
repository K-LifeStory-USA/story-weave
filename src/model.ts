// 포털 데이터(round.json) → 원고에 붙는 검토 항목(Ann)
export type Opt = { v: string; label: string; tone: 'ok' | 'no' | 'ed' }
export type AnnKind = 'check' | 'check2' | 'prop' | 'q' | 'fig' | 'change' | 'note'
export type Ann = {
  id: string
  kind: AnnKind
  stage: 'lin' | 'fact' | 'struct' | 'lang' | 'hum' | 'dia' | 'intake'
  need: boolean            // 꼭 고르실 것
  line: number | null      // 원고 줄(1부터). null = 위치 없는 항목
  key?: string             // 그 줄에서 강조할 말
  tag: string              // 카드 머리말
  title: string
  before?: string
  after?: string
  body?: string
  ask?: string
  opts: Opt[]
  textOn?: string[]        // 이 선택을 고르면 글 입력란을 연다 ('*' = 항상)
  more?: number            // 같은 수정이 더 있는 곳 수
}
export type Decision = { round: string; item: string; kind: string; choice: string | null; text?: string; at: string }

export const STAGES: { id: Ann['stage']; label: string }[] = [
  { id: 'struct', label: '구조' }, { id: 'fact', label: '사실' }, { id: 'lin', label: '일관성' },
  { id: 'dia', label: '그림' }, { id: 'lang', label: '문장' }, { id: 'hum', label: '자연스러운 문장' },
]

const O = (v: string, label: string, tone: Opt['tone']): Opt => ({ v, label, tone })

export function buildAnns(R: any): Ann[] {
  if (!R) return []
  const out: Ann[] = []
  const r2 = !!(R.past && R.past.label)
  for (const c of R.checks || []) {
    const l = (c.locs || [])[0]
    if (c.kind === 'confirm') out.push({
      id: c.id, kind: 'check2', stage: c.stage, need: !!c.need, line: l ? l.line : null, key: l && l.key, tag: '고친 곳',
      title: c.title, before: c.found, after: c.fix === '삭제' ? '(삭제했습니다)' : c.fix, ask: c.ask, more: Math.max(0, (c.locs || []).length - 1),
      opts: [O('ok', '확인했어요', 'ok'), O('re', '다시 봐 주세요', 'ed')], textOn: ['re'],
    })
    else out.push({
      id: c.id, kind: 'check', stage: c.stage, need: true, line: l ? l.line : null, key: l && l.key, tag: '확인', title: c.title, before: c.found, after: c.fix,
      more: Math.max(0, (c.locs || []).length - 1), opts: [O('ok', '이대로 고쳐 주세요', 'ok'), O('keep', '원문 유지', 'no'), O('ans', '직접 답하기', 'ed')], textOn: ['ans'],
    })
  }
  for (const c of R.confirms || []) {
    const l = (c.locs || [])[0]
    out.push({
      id: c.id, kind: 'check2', stage: 'struct', need: !!c.need, line: l ? l.line : null, key: l && l.key, tag: c.need ? '편집자 판단' : '고친 곳',
      title: c.title, before: c.found, after: c.fix === '삭제' ? '(삭제했습니다)' : c.fix, ask: c.ask,
      opts: [O('ok', '그대로 좋아요', 'ok'), O('undo', '되돌려 주세요', 'no'), O('re', '의견 남기기', 'ed')], textOn: ['re'],
    })
  }
  for (const p of (R.structure && R.structure.proposals) || []) {
    const draft = p.kind === 'draft', moved = p.kind === 'moved'
    out.push({
      id: p.id, kind: 'prop', stage: 'struct', need: r2 ? draft : true, line: p.line || null, tag: draft ? '편집 초안' : moved ? '옮겨 옴' : p.action,
      title: p.title, body: r2 ? [p.prev && `1차 답변: ${p.prev}`, ...(p.did || []), p.from && `${p.from}에서 옮겼습니다.`].filter(Boolean).join(' · ') : p.why, ask: p.ask,
      opts: draft ? [O('ok', '이대로 좋아요', 'ok'), O('fix', '고쳐 주세요', 'ed'), O('no', '빼 주세요', 'no')]
        : moved ? [O('ok', '확인했어요', 'ok'), O('fix', '다시 봐 주세요', 'ed')]
        : r2 ? [] : p.kind === 'add' ? [O('mat', '자료를 드릴게요', 'ed'), O('draft', '초안을 써 주세요', 'ok'), O('no', '필요 없어요', 'no')]
        : [O('yes', '이렇게 해 주세요', 'ok'), O('hold', '논의 필요', 'ed'), O('no', '그대로 둘게요', 'no')],
      textOn: ['fix', 'mat'],
    })
  }
  for (const q of R.questions || []) out.push({ id: q.id, kind: 'q', stage: q.stage, need: true, line: null, tag: '질문 · ' + q.tag, title: q.q, body: q.ctx, opts: [], textOn: ['*'] })
  for (const f of R.figures || []) out.push({
    id: f.id, kind: 'fig', stage: 'dia', need: true, line: f.line, tag: '그림', title: `${f.num} ${f.title}`,
    opts: [O('ok', '이 그림으로 할게요', 'ok'), O('re', '다시 만들어 주세요', 'ed')], textOn: ['re'],
  })
  for (const s of R.sections || []) {
    for (const b of s.blocks || []) if (b.k === 'p') for (const x of b.segs || []) if (typeof x !== 'string') out.push({
      id: x.id, kind: 'change', stage: x.st === 'humanizer' ? 'hum' : 'lang', need: false, line: b.line, key: x.after, tag: x.school || '문장', title: x.name,
      before: x.before, after: x.after, body: x.why, opts: [O('acc', '좋아요', 'ok'), O('rej', '원래대로', 'no'), O('edit', '직접 고침', 'ed')], textOn: ['edit'],
    })
    for (const n of s.notes || []) out.push({
      id: n.id, kind: 'note', stage: 'lang', need: false, line: n.pl || n.line || null, tag: '편집자 메모', title: n.name, body: n.text,
      opts: [O('ok', '확인했어요', 'ok'), O('fix', '의견 남기기', 'ed')], textOn: ['fix'],
    })
  }
  return out
}

export const decided = (d?: Decision) => !!(d && (d.choice || (d.text && d.text.trim())))

export type Heading = { level: number; text: string; line: number }
export function outline(text: string): Heading[] {
  const hs: Heading[] = []
  text.split('\n').forEach((s, i) => {
    const m = /^(#{1,3})\s+(.*)$/.exec(s)
    if (m) hs.push({ level: m[1].length, text: m[2].replace(/\\|\*\*|<\/?b>|\[\^\w+\]/g, '').trim(), line: i + 1 })
  })
  return hs
}
