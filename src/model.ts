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
  find?: string[]          // 줄 번호가 없을 때 원고에서 자리를 찾을 말(앞쪽일수록 중요)
  tag: string              // 카드 머리말
  title: string
  before?: string
  after?: string
  body?: string
  ask?: string
  opts: Opt[]
  textOn?: string[]        // 이 선택을 고르면 글 입력란을 연다 ('*' = 항상)
  more?: number            // 같은 수정이 더 있는 곳 수
  stale?: boolean          // 검토 항목을 만든 뒤 이 자리의 글이 바뀌어, 단서(key)를 찾지 못했다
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
  for (const q of R.questions || []) out.push({ id: q.id, kind: 'q', stage: q.stage, need: true, line: q.line || null, key: q.key, find: q.anchor ? [q.anchor] : hints(q.q), tag: '질문 · ' + q.tag, title: q.q, body: q.ctx, opts: [], textOn: ['*'] })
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

// 질문 문장에서 원고 자리를 찾을 단서: 표·그림 번호, 따옴표 안의 말, 수치
function hints(q: string): string[] {
  const out: string[] = []
  for (const m of q.matchAll(/(표|그림)\s*\d+-\d+/g)) out.push(m[0].replace(/\s+/g, ' '))
  for (const m of q.matchAll(/['‘「『"“]([^'’」』"”]{2,30})['’」』"”]/g)) out.push(m[1])
  for (const m of q.matchAll(/\d[\d,.]*\s?(%|년|명|원|달러|회)/g)) out.push(m[0])
  return out
}
/** 줄 번호가 없는 항목의 자리를 원고에서 찾는다. 가장 중요한 단서가 있는 줄 가운데 다른 단서가 가장 많이 겹치는 줄. */
export function locate(lines: string[], find: string[]): { line: number; key: string } | null {
  if (!find.length) return null
  const norm = (s: string) => s.replace(/\\|\*\*|<\/?b>/g, '')
  for (const main of find) {
    let best = -1, score = -1
    lines.forEach((raw, i) => {
      const s = norm(raw); if (!s.includes(main) || /^\[\^\w+\]:/.test(raw)) return
      // 표·그림 번호는 제목 줄에서 시작해 아래 몇 줄(표 본문)까지 본다
      let sc = 0; const near = norm(lines.slice(i, i + 12).join('\n'))
      for (const f of find) if (f !== main && near.includes(f)) sc++
      if (/^\s*[-*]\s/.test(raw) && i < 80) sc -= 1          // 차례 줄은 뒤로
      if (sc > score) { score = sc; best = i }
    })
    if (best >= 0) {
      // 다른 단서가 바로 아래 표 줄에 있으면 그 줄로
      for (const f of find) if (f !== main) for (let k = best; k < Math.min(lines.length, best + 12); k++) if (norm(lines[k]).includes(f)) return { line: k + 1, key: f }
      return { line: best + 1, key: main }
    }
  }
  return null
}

/** 검토 항목을 만든 때의 원고(기준본)와 지금 원고의 차이 묶음: [옛 시작 줄, 옛 줄 수, 새 시작 줄, 새 줄 수] (git diff -U0의 헤더 그대로) */
export type Shift = [number, number, number, number]
/**
 * 항목의 줄 번호를 지금 원고에 맞춘다. 원고에 ID를 심지 않고, 기준본과의 차이로 자리를 옮긴다.
 * 1) 바뀌지 않은 줄은 앞에서 늘거나 준 줄 수만큼 민다. 2) 바뀐 묶음 안의 줄은 새 묶음에서 단서(key)가 있는 줄을 찾는다.
 * 3) 그래도 단서가 없으면 가까운 줄, 원고 전체(한 곳뿐일 때) 순으로 찾고, 못 찾으면 stale로 표시한다.
 */
export function reanchor(anns: Ann[], shift: Shift[], lines: string[]): Ann[] {
  const norm = (s: string) => s.replace(/\\|\*\*|<\/?b>/g, '')
  const N = lines.map(norm)
  const has = (ln: number, key: string) => ln >= 1 && ln <= N.length && N[ln - 1].includes(key)
  return anns.map(a => {
    if (a.line == null) return a
    let line = a.line, inside = false
    for (const [s, b, c, d] of shift) {
      const oldEnd = b ? s + b : s + 1, newEnd = d ? c + d : c + 1        // 묶음 바로 다음 줄(옛·새)
      if (a.line < (b ? s : s + 1)) break
      if (a.line >= oldEnd) { line = a.line + (newEnd - oldEnd); continue }
      inside = true; line = d ? Math.min(c + (a.line - s), c + d - 1) : Math.max(1, c)
      if (a.key && d) { const k = norm(a.key); for (let i = c; i < c + d; i++) if (has(i, k)) { line = i; inside = false; break } }
      break
    }
    line = Math.max(1, Math.min(line, lines.length))
    if (!a.key) return line === a.line && !inside ? a : { ...a, line, stale: inside && a.kind !== 'q' || undefined }
    const k = norm(a.key)
    if (has(line, k)) return line === a.line ? a : { ...a, line }
    for (let r = 1; r <= 20; r++) { if (has(line - r, k)) return { ...a, line: line - r }; if (has(line + r, k)) return { ...a, line: line + r } }
    let hit = -1, n = 0; N.forEach((s, i) => { if (s.includes(k)) { n++; hit = i + 1 } })
    if (n === 1) return { ...a, line: hit }
    return { ...a, line, stale: inside || undefined }
  })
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
