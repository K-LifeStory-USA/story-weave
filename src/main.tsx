import { h, render, Fragment } from 'preact'
import { useEffect, useMemo, useRef, useState, useCallback } from 'preact/hooks'
import type { EditorView } from '@codemirror/view'
import { api, MsData, MsInfo, Draft, Hunk } from './api'
import { Ann, Decision, STAGES, buildAnns, decided, outline, locate } from './model'
import { createEditor, setAnns, annPositions, jumpTo, jumpToLine } from './editor'
import './styles.css'
import '@fontsource/noto-serif-kr/400.css'
import '@fontsource/noto-serif-kr/700.css'
import '@fontsource/gowun-batang/400.css'
import '@fontsource/gowun-batang/700.css'
import '@fontsource/nanum-myeongjo/400.css'
import '@fontsource/nanum-myeongjo/700.css'
import '@fontsource/noto-sans-kr/400.css'
import '@fontsource/noto-sans-kr/700.css'

/* ---------- 글꼴·글자 크기 (이 컴퓨터에 기억) ---------- */
const FONTS: [string, string, string][] = [
  ['noto-serif', '본명조', "'Noto Serif KR', serif"],
  ['gowun', '고운바탕', "'Gowun Batang', serif"],
  ['nanum', '나눔명조', "'Nanum Myeongjo', serif"],
  ['noto-sans', '본고딕', "'Noto Sans KR', sans-serif"],
  ['system', 'Mac 기본 명조', "'AppleMyungjo', 'Apple SD Gothic Neo', serif"],
]
const SIZES: [number, string][] = [[15, '작게'], [17, '보통'], [19, '크게'], [22, '아주 크게']]
type Look = { font: string; size: number }
const loadLook = (): Look => { try { return { font: 'noto-serif', size: 17, ...JSON.parse(localStorage.getItem('sw-look') || '{}') } } catch { return { font: 'noto-serif', size: 17 } } }
function applyLook(l: Look) {
  const f = FONTS.find(x => x[0] === l.font) || FONTS[0]
  document.documentElement.style.setProperty('--text', f[2]); document.documentElement.style.setProperty('--fs', l.size + 'px')
  try { localStorage.setItem('sw-look', JSON.stringify(l)) } catch { /* 무시 */ }
}
applyLook(loadLook())
function LookMenu({ onChange }: { onChange: () => void }) {
  const [open, setOpen] = useState(false); const [l, setL] = useState(loadLook())
  const set = (n: Look) => { setL(n); applyLook(n); (document as any).fonts?.ready.then(onChange); onChange() }
  return <div class="look">
    <button class="btn sm" aria-expanded={open} onClick={() => setOpen(!open)} title="글꼴과 글자 크기">가 글꼴</button>
    {open && <div class="pop" role="dialog" aria-label="글꼴과 글자 크기">
      <b>글꼴</b>{FONTS.map(f => <button class={'opt' + (l.font === f[0] ? ' on' : '')} style={{ fontFamily: f[2] }} onClick={() => set({ ...l, font: f[0] })}>{f[1]} <span>대한민국 경제항로 123</span></button>)}
      <b>글자 크기</b><div class="row">{SIZES.map(s => <button class={'btn sm' + (l.size === s[0] ? ' pri' : '')} onClick={() => set({ ...l, size: s[0] })}>{s[1]}</button>)}</div>
      <button class="btn sm" onClick={() => setOpen(false)}>닫기</button>
    </div>}
  </div>
}

/* ---------- PDF로 저장 ---------- */
function PdfMenu({ dir, flush, onDone }: { dir: string; flush: () => Promise<void>; onDone: (msg: string) => void }) {
  const [open, setOpen] = useState(false); const [sizes, setSizes] = useState<{ id: string; label: string }[]>([])
  const [size, setSize] = useState(() => { try { return localStorage.getItem('sw-pdf-size') || 'a4' } catch { return 'a4' } })
  const [marks, setMarks] = useState(true); const [busy, setBusy] = useState(false)
  useEffect(() => { if (open && !sizes.length) api.pdfSizes().then(setSizes) }, [open])
  const go = async () => {
    setBusy(true); try { localStorage.setItem('sw-pdf-size', size) } catch { /* 무시 */ }
    try { await flush(); const p = await api.exportPdf(dir, { size, font: loadLook().font, marks }); if (p) { onDone('PDF로 저장했습니다: ' + p); setOpen(false) } }
    catch (e: any) { onDone('PDF를 만들지 못했습니다: ' + (e?.message || e)) }
    setBusy(false)
  }
  if (!api.electron) return null
  return <div class="look">
    <button class="btn sm" aria-expanded={open} onClick={() => setOpen(!open)}>PDF로 저장</button>
    {open && <div class="pop" role="dialog" aria-label="PDF로 저장">
      <b>종이 크기</b>{sizes.map(s => <button class={'opt sm2' + (size === s.id ? ' on' : '')} onClick={() => setSize(s.id)}>{s.label}</button>)}
      <label class="row" style={{ fontSize: '13px' }}><input type="checkbox" checked={marks} onChange={e => setMarks((e.target as HTMLInputElement).checked)} /> 옮겨 온 부분·편집 초안 표시 넣기</label>
      <span class="mute sm">지금 원고 전체를 책 모양으로 만듭니다. 글꼴은 "가 글꼴"에서 고른 것을 씁니다.</span>
      <div class="row"><button class="btn sm" onClick={() => setOpen(false)}>닫기</button><span class="grow" /><button class="btn sm pri" disabled={busy} onClick={go}>{busy ? '만드는 중…' : '저장'}</button></div>
    </div>}
  </div>
}

/* ---------- 첫 화면: 원고 목록 ---------- */
function Home({ onOpen }: { onOpen: (dir: string) => void }) {
  const [list, setList] = useState<MsInfo[] | null>(null)
  useEffect(() => { api.list().then(setList) }, [])
  return <div class="home">
    <header><div class="logo">StoryWeave</div><span class="grow" />{api.electron && <button class="btn" onClick={() => api.addRoot().then(setList)}>원고 폴더 추가</button>}</header>
    <h1>원고</h1>
    {list === null ? <p class="mute">불러오는 중…</p> : !list.length ? <p class="mute">아직 등록된 원고가 없습니다. "원고 폴더 추가"로 원고가 있는 폴더를 골라 주세요.</p> :
      <div class="mslist">{list.map(m => <button class={'mscard' + (m.sandbox ? ' sb' : '')} disabled={m.missing || m.locked} onClick={() => onOpen(m.dir)}>
        <b>{m.title}</b><span>{m.author}</span>
        <span class="row">{m.sandbox && <span class="chip sbx">시험용</span>}<span class="chip">{m.missing ? '폴더를 찾을 수 없음' : (m.round ? m.round + ' 검토' : '검토 전')}</span>{m.locked && <span class="mute sm">진짜 원고 · 개발 실행에서는 열지 않습니다</span>}</span>
        <small>{m.dir}</small></button>)}</div>}
  </div>
}

/* ---------- 검토 카드 ---------- */
function Card({ a, d, sel, here, onPick, onSave }: { a: Ann; d?: Decision; sel: boolean; here: boolean; onPick: () => void; onSave: (choice: string | null, text?: string) => void }) {
  const [text, setText] = useState(d?.text || '')
  useEffect(() => { setText(d?.text || '') }, [d?.text])
  const st = d?.choice || null
  const showText = a.textOn && (a.textOn.includes('*') || (st && a.textOn.includes(st)))
  return <article id={'card-' + a.id} class={`card k-${a.kind}${sel ? ' sel' : ''}${decided(d) ? ' done' : ''}${here ? ' here' : ''}`} onClick={onPick}>
    <div class="row"><span class={`tag t-${a.kind}`}>{a.tag}</span>{a.need && <span class="need">꼭 확인</span>}<span class="grow" />{decided(d) && <span class="ok">✓</span>}{a.line == null && <span class="mute sm">위치 없음</span>}</div>
    <b class="tt">{a.title}</b>
    {a.before && <div class="bf">{a.before}</div>}
    {a.after && <div class="af">{a.after}</div>}
    {a.body && <div class="body">{a.body}</div>}
    {a.ask && <div class="ask">{a.ask}</div>}
    {!!a.more && <div class="mute sm">같은 수정이 {a.more}곳 더 있습니다</div>}
    {!!a.opts.length && <div class="row opts">{a.opts.map(o => <button class={`btn sm ${o.tone}${st === o.v ? ' on' : ''}`} onClick={e => { e.stopPropagation(); onSave(st === o.v ? null : o.v, text) }}>{o.label}</button>)}</div>}
    {showText && <textarea rows={3} value={text} placeholder={a.kind === 'q' ? '답변을 적어 주세요' : '의견이나 고칠 내용을 적어 주세요'} onClick={e => e.stopPropagation()}
      onInput={e => setText((e.target as HTMLTextAreaElement).value)} onBlur={() => { if (text !== (d?.text || '')) onSave(st, text) }} />}
  </article>
}

/* ---------- 다음 편집본: 만드는 중 / 바뀐 곳 확인 ---------- */
const plain = (s: string) => s.replace(/\\(?=[\[\]])|\*\*|<\/?b>|\[\^\w+\]/g, '').replace(/^#{1,6}\s+/, '')
function DiffPair({ hunk }: { hunk: Hunk }) {
  const a = hunk.before.map(plain).join('\n'), b = hunk.after.map(plain).join('\n')
  let p = 0; while (p < a.length && p < b.length && a[p] === b[p]) p++
  let s = 0; while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++
  const cut = (t: string, cls: string) => { const mid = t.slice(p, t.length - s); const pre = t.slice(Math.max(0, p - 60), p), post = t.slice(t.length - s, t.length - s + 60)
    return <p class={'dp ' + cls}>{p > 60 ? '…' : ''}{pre}<mark>{mid}</mark>{post}{s > 60 ? '…' : ''}</p> }
  if (!a) return <div class="dpair"><span class="dl add">새로 넣음</span><p class="dp af2">{b.length > 600 ? b.slice(0, 600) + '…' : b}</p></div>
  if (!b) return <div class="dpair"><span class="dl del">뺌</span><p class="dp bf2">{a.length > 600 ? a.slice(0, 600) + '…' : a}</p></div>
  return <div class="dpair"><span class="dl">고침</span>{cut(a, 'bf2')}{cut(b, 'af2')}</div>
}
function Working({ steps, lines, onStop }: { steps: string[]; lines: string[]; onStop: () => void }) {
  const [more, setMore] = useState(false)
  return <div class="sheet" key="working" role="dialog" aria-label="다음 편집본 만드는 중"><div class="sheetin">
    <h2>다음 편집본을 만들고 있습니다</h2>
    <p class="mute">고르신 내용대로 원고를 고치고 다음에 확인하실 항목을 준비합니다. 몇 분에서 십여 분 걸릴 수 있습니다. 이 창을 열어 두세요.</p>
    <ol class="steps">{steps.map((s, i) => <li class={i === steps.length - 1 ? 'cur' : 'done'}>{s}{i === steps.length - 1 ? '…' : ''}</li>)}</ol>
    <div class="row"><button class="btn sm" onClick={() => setMore(!more)}>{more ? '자세한 기록 숨기기' : '자세한 기록 보기'}</button><span class="grow" /><button class="btn sm no" onClick={onStop}>멈추기</button></div>
    {more && <pre class="detail">{lines.join('\n')}</pre>}
  </div></div>
}
function Review({ d, busy, onAccept, onDiscard }: { d: Draft; busy: boolean; onAccept: () => void; onDiscard: () => void }) {
  const [sure, setSure] = useState(false)
  return <div class="sheet" key="review" role="dialog" aria-label="새 편집본 확인"><div class="sheetin wide">
    <h2>새 편집본이 준비됐습니다</h2>
    {d.summary && <div class="sum">{d.summary}</div>}
    <b class="sec">원고에서 바뀐 곳 {d.total}곳</b>
    {!d.total && <p class="mute">원고 본문은 바뀌지 않았습니다. 다음에 확인하실 항목만 새로 준비했습니다.</p>}
    <div class="dlist">{d.hunks.map(x => <DiffPair hunk={x} />)}{d.total > d.hunks.length && <p class="mute">… 외 {d.total - d.hunks.length}곳</p>}</div>
    <div class="row foot">
      <span class="mute sm grow">받아들이면 이 편집본으로 다음 검토가 시작됩니다. 버리면 원고는 지금 그대로 남습니다.</span>
      {sure ? <Fragment><span class="warn">정말 버릴까요?</span><button class="btn sm" disabled={busy} onClick={() => setSure(false)}>아니요</button><button class="btn sm no on" disabled={busy} onClick={onDiscard}>버리기</button></Fragment>
        : <button class="btn" disabled={busy} onClick={() => setSure(true)}>버리고 원래대로</button>}
      <button class="btn pri" disabled={busy} onClick={onAccept}>이 편집본으로 진행</button>
    </div>
  </div></div>
}

/* ---------- 원고 화면 ---------- */
function Manuscript({ data, onBack, onReload }: { data: MsData; onBack: () => void; onReload: () => void }) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const anns = useMemo(() => { const ls = data.text.split('\n'); return buildAnns(data.round).map(a => { if (a.line == null && a.find) { const p = locate(ls, a.find); if (p) return { ...a, line: p.line, key: p.key } } return a }) }, [data])
  const [dec, setDec] = useState<Record<string, Decision>>(data.decisions || {})
  const [sel, setSel] = useState<string | null>(null)
  const [stages, setStages] = useState<Set<string>>(new Set(['struct', 'fact', 'lin', 'dia']))
  const [onlyNeed, setOnlyNeed] = useState(false)
  const [onlyTodo, setOnlyTodo] = useState(false)
  const [text, setText] = useState(data.text)
  const [saved, setSaved] = useState<'ok' | 'dirty' | 'saving'>('ok')
  const [topPos, setTopPos] = useState(0)
  const [pos, setPos] = useState<Map<string, number>>(new Map())
  const [msg, setMsg] = useState('')
  const [submitted, setSubmitted] = useState(data.submitted || null)
  const [ask, setAsk] = useState(false)
  const [editor, setEditor] = useState(false)
  const hist = useRef<any>(null)
  const [work, setWork] = useState<{ steps: string[]; lines: string[] } | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { api.nextStatus(data.dir).then(s => { if (s.state === 'pending' && s.draft) setDraft(s.draft) }).catch(() => {}) }, [data])
  useEffect(() => { api.info().then(i => setEditor(i.editor)) }, [])
  const [log, setLog] = useState<string[] | null>(null)
  const timer = useRef<any>(null)

  const shownAnns = useMemo(() => anns.filter(a => stages.has(a.stage) && (!onlyNeed || a.need) && (!onlyTodo || !decided(dec[a.id]))), [anns, stages, onlyNeed, onlyTodo, dec])
  const done = useMemo(() => new Set(anns.filter(a => decided(dec[a.id])).map(a => a.id)), [anns, dec])
  const need = anns.filter(a => a.need), needDone = need.filter(a => done.has(a.id)).length

  useEffect(() => {
    const v = createEditor({
      parent: host.current!, text: data.text, asset: rel => api.asset(data.dir, rel.includes('_attachments/') ? '_attachments/' + rel.split('_attachments/')[1] : rel),
      onChange: t => { setText(t); setSaved('dirty'); clearTimeout(timer.current); timer.current = setTimeout(() => { setSaved('saving'); api.saveText(data.dir, t).then(() => setSaved('ok')) }, 900) },
      onAnnClick: id => { setSel(id); requestAnimationFrame(() => document.getElementById('card-' + id)?.scrollIntoView({ block: 'center', behavior: 'smooth' })) },
      onScroll: setTopPos,
    })
    view.current = v
    return () => v.destroy()
  }, [data])

  // 표시 갱신 (필터·선택·결정이 바뀔 때). 숨긴 항목도 자리는 계속 따라간다.
  useEffect(() => {
    const v = view.current; if (!v) return
    v.dispatch({ effects: setAnns.of({ anns, selected: sel, done, shown: new Set(shownAnns.map(a => a.id)) }) })
    setPos(annPositions(v.state))
  }, [anns, shownAnns, sel, done])
  useEffect(() => { const v = view.current; if (v) setPos(annPositions(v.state)) }, [text])

  const save = useCallback((a: Ann, choice: string | null, t?: string) => {
    setDec(m => {
      const n = { ...m }
      if (!choice && !(t && t.trim())) delete n[a.id]
      else n[a.id] = { round: data.roundId, item: a.id, kind: a.kind, choice, text: t || '', at: new Date().toISOString() }
      api.saveDecisions(data.dir, data.roundId, n)
      return n
    })
  }, [data])

  const pick = (a: Ann) => { setSel(a.id); const p = pos.get(a.id); if (p != null && view.current) jumpTo(view.current, p) }
  const sorted = useMemo(() => [...shownAnns].sort((x, y) => (pos.get(x.id) ?? -1) - (pos.get(y.id) ?? -1)), [shownAnns, pos])
  const loose = sorted.filter(a => !pos.has(a.id)), placed = sorted.filter(a => pos.has(a.id))
  const hereId = (placed.find(a => pos.get(a.id)! >= topPos) || placed[placed.length - 1])?.id
  const sideHover = useRef(false)
  useEffect(() => { if (hereId && !sideHover.current) document.getElementById('card-' + hereId)?.scrollIntoView({ block: 'start' }) }, [hereId])
  const heads = useMemo(() => outline(text), [text])
  const curHead = useMemo(() => { const v = view.current; if (!v) return -1; const ln = v.state.doc.lineAt(Math.min(topPos, v.state.doc.length)).number; let k = -1; heads.forEach((x, i) => { if (x.line <= ln + 1) k = i }); return k }, [topPos, heads])
  const countBy = (line: number, next: number) => placed.filter(a => { const v = view.current; if (!v) return false; const l = v.state.doc.lineAt(pos.get(a.id)!).number; return l >= line && l < next && !done.has(a.id) }).length
  const toggle = (id: string) => setStages(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  // 이력(저장 지점)은 사용자가 신경 쓰지 않게 자동으로: 고친 뒤 잠시 쉬면, 그리고 원고를 닫을 때 기록한다
  const record = useCallback(async () => { clearTimeout(hist.current); const e = await api.commit(data.dir, 'user-edit: 저자 검토·수정 (자동 기록)'); if (e) setMsg(e) }, [data])
  const first = useRef(true)
  useEffect(() => { if (first.current) { first.current = false; return } clearTimeout(hist.current); hist.current = setTimeout(record, 45000); return () => clearTimeout(hist.current) }, [text, dec])
  const back = async () => { clearTimeout(timer.current); await api.saveText(data.dir, view.current ? view.current.state.doc.toString() : text); await record(); onBack() }
  const left = need.length - needDone
  const [sureNext, setSureNext] = useState(false)
  const makeNext = async () => {
    if (!data.sandbox && !sureNext) { setSureNext(true); return }
    setSureNext(false)
    clearTimeout(timer.current); clearTimeout(hist.current); await api.saveText(data.dir, view.current ? view.current.state.doc.toString() : text)
    setWork({ steps: ['준비하는 중'], lines: [] })
    try {
      const r = await api.nextStart(data.dir, e => setWork(w => w && ({ steps: e.step && w.steps[w.steps.length - 1] !== e.step ? [...w.steps, e.step] : w.steps, lines: e.line ? [...w.lines, e.line].slice(-400) : w.lines })))
      setWork(null)
      if (!r.ok) { setMsg(r.error || '만들지 못했습니다.'); return }
      const s = await api.nextStatus(data.dir); if (s.draft) setDraft(s.draft)
    } catch (e: any) {
      setWork(null)
      setMsg(/No handler registered/.test(String(e?.message)) ? '앱이 새 버전으로 바뀌었습니다. 앱을 완전히 끄고 다시 켜 주세요.' : '만들지 못했습니다: ' + (e?.message || e))
    }
  }
  const accept = async () => { setBusy(true); const e = await api.nextAccept(data.dir); setBusy(false); if (e) { setMsg(e); return } setDraft(null); onReload() }
  const discard = async () => { setBusy(true); await api.nextDiscard(data.dir); setBusy(false); setDraft(null) }
  const finish = async () => {
    if (left > 0 && !ask) { setAsk(true); return }
    setAsk(false); await api.saveText(data.dir, text)
    setSubmitted(await api.submit(data.dir, data.roundId, { decided: needDone, total: need.length }))
  }
  const run = async () => { setLog(['다음 단계를 확인합니다…']); await api.run(data.dir, '/storyweave-editor:sw-edit 지금 상태를 알려 주고, 다음 할 일을 한 문단으로 설명해 줘. 파일은 고치지 마.', l => setLog(x => [...(x || []), l])) }

  return <div class="ms">
    <header class="top" key="top">
      <button class="btn sm" onClick={back}>← 원고 목록</button>
      <div class="title"><small>{data.round?.meta?.round?.label ? data.round.meta.round.label + ' 검토' : '원고'}</small><b>{data.title}</b></div>
      {data.sandbox && <span class="chip sbx">시험용 원고</span>}
      <div class="prog"><span>꼭 고르실 것 {needDone} / {need.length}</span><div class="bar"><i style={{ width: (need.length ? needDone / need.length * 100 : 0) + '%' }} /></div></div>
      <span class="grow" />
      <span class={'save ' + saved}>{saved === 'ok' ? '저장됨' : saved === 'saving' ? '저장 중…' : '고치는 중'}</span>
      <PdfMenu dir={data.dir} flush={async () => { clearTimeout(timer.current); await api.saveText(data.dir, view.current ? view.current.state.doc.toString() : text); setSaved('ok') }} onDone={m => { setMsg(m); setTimeout(() => setMsg(''), 8000) }} />
      <LookMenu onChange={() => view.current?.requestMeasure()} />
      {editor && <button class="btn sm" onClick={run} title="편집자용: 스킬 실행기 점검">상태 점검</button>}
    </header>
    <div class="next" key="next">
      {submitted ? <Fragment><span class="ok">✓</span><span><b>{new Date(submitted.at).toLocaleDateString('ko-KR')}에 검토를 마치셨습니다.</b> 더 고치거나 고르셔도 됩니다. 준비되시면 "다음 편집본 만들기"를 눌러 주세요.</span></Fragment>
        : left > 0 ? <span><b>지금 하실 일:</b> 오른쪽의 "꼭 확인" 항목 {left}건을 골라 주세요. 원고는 어디든 눌러서 바로 고치실 수 있습니다.</span>
        : <span><b>꼭 고르실 것을 모두 고르셨습니다.</b> 더 보실 것이 없으면 "검토 마치기"를 눌러 주세요.</span>}
      <span class="grow" />
      {ask && <span class="warn">아직 {left}건이 남아 있습니다. 그래도 마칠까요?</span>}
      {ask && <button class="btn sm" onClick={() => setAsk(false)}>계속 검토</button>}
      {sureNext && <span class="warn">「{data.title}」의 다음 편집본을 만들까요?</span>}
      {sureNext && <button class="btn sm" onClick={() => setSureNext(false)}>아니요</button>}
      {submitted && api.electron && !ask && <button class="btn sm pri" onClick={makeNext} title="고르신 내용대로 원고를 고치고 다음 검토 항목을 만듭니다">{sureNext ? '네, 만들기' : '다음 편집본 만들기'}</button>}
      {!submitted && <button class={'btn sm' + (left === 0 || ask ? ' pri' : '')} onClick={finish}>{ask ? '그래도 마치기' : '검토 마치기'}</button>}
    </div>
    <div class="banner" key="msg" hidden={!msg}>{msg}</div>
    <div class="cols" key="cols">
      <nav class="outline" aria-label="목차">
        {heads.map((x, i) => { const next = heads.slice(i + 1).find(y => y.level <= x.level)?.line ?? 1e9; const n = x.level <= 2 ? countBy(x.line, next) : 0
          return <button class={`ol l${x.level}${i === curHead ? ' cur' : ''}`} onClick={() => view.current && jumpToLine(view.current, x.line)}><span>{x.text}</span>{!!n && <i>{n}</i>}</button> })}
      </nav>
      <main class="paper" ref={host} />
      <aside class="side" aria-label="검토 항목">
        <div class="filters">
          <div class="row">{STAGES.map(s => { const n = anns.filter(a => a.stage === s.id).length; return n ? <button class={'fchip' + (stages.has(s.id) ? ' on' : '')} onClick={() => toggle(s.id)}>{s.label} {n}</button> : null })}</div>
          <div class="row"><label><input type="checkbox" checked={onlyNeed} onChange={e => setOnlyNeed((e.target as HTMLInputElement).checked)} /> 꼭 확인만</label>
            <label><input type="checkbox" checked={onlyTodo} onChange={e => setOnlyTodo((e.target as HTMLInputElement).checked)} /> 남은 것만</label><span class="grow" /><span class="mute sm">{sorted.length}건</span></div>
        </div>
        <div class="cards" onMouseEnter={() => { sideHover.current = true }} onMouseLeave={() => { sideHover.current = false }}>
          {!!loose.length && <Fragment><div class="sec">원고 전체에 대한 질문 · 위치 없는 항목</div>{loose.map(a => <Card key={a.id} a={a} d={dec[a.id]} sel={sel === a.id} here={false} onPick={() => setSel(a.id)} onSave={(c, t) => save(a, c, t)} />)}<div class="sec">원고 순서대로</div></Fragment>}
          {placed.map(a => <Card key={a.id} a={a} d={dec[a.id]} sel={sel === a.id} here={a.id === hereId} onPick={() => pick(a)} onSave={(c, t) => save(a, c, t)} />)}
          {!sorted.length && <p class="mute pad">이 조건에 맞는 항목이 없습니다.</p>}
        </div>
      </aside>
    </div>
    {work && <Working steps={work.steps} lines={work.lines} onStop={() => api.nextStop(data.dir)} />}
    {draft && !work && <Review d={draft} busy={busy} onAccept={accept} onDiscard={discard} />}
    {log && <div class="log" key="log"><div class="row"><b>상태 점검 (편집자용)</b><span class="grow" /><button class="btn sm" onClick={() => setLog(null)}>닫기</button></div><pre>{log.join('\n')}</pre></div>}
  </div>
}

function App() {
  const [data, setData] = useState<MsData | null>(null)
  const [err, setErr] = useState('')
  const [n, setN] = useState(0)
  const open = (dir: string) => api.open(dir).then(d => { setData(d); setN(x => x + 1) }).catch(e => setErr('원고를 열지 못했습니다: ' + (e?.message || e)))
  if (data) return <Manuscript key={n} data={data} onBack={() => setData(null)} onReload={() => open(data.dir)} />
  return <Fragment>{err && <div class="banner">{err}</div>}<Home onOpen={open} /></Fragment>
}
render(<App />, document.getElementById('app')!)
