import { h, render, Fragment } from 'preact'
import { useEffect, useMemo, useRef, useState, useCallback } from 'preact/hooks'
import type { EditorView } from '@codemirror/view'
import { api, MsData, MsInfo, Draft, Hunk, Me, Collab, SyncState, Help, Trouble, Past, PastHunk, PrintCard } from './api'
import { Ann, Decision, STAGES, buildAnns, reanchor, decided, outline, locate } from './model'
import { createEditor, setAnns, annPositions, jumpTo, jumpToLine, setReadOnly, restoreLines, replaceAll } from './editor'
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
function PdfMenu({ dir, flush, onDone, cards }: { dir: string; flush: () => Promise<void>; onDone: (msg: string) => void; cards: () => PrintCard[] }) {
  const [open, setOpen] = useState(false); const [sizes, setSizes] = useState<{ id: string; label: string }[]>([])
  const [size, setSize] = useState(() => { try { return localStorage.getItem('sw-pdf-size') || 'a4' } catch { return 'a4' } })
  const [marks, setMarks] = useState(true); const [busy, setBusy] = useState(false); const [rev, setRev] = useState(false)
  useEffect(() => { if (open && !sizes.length) api.pdfSizes().then(setSizes) }, [open])
  const go = async () => {
    setBusy(true); try { localStorage.setItem('sw-pdf-size', size) } catch { /* 무시 */ }
    try { await flush(); const p = await api.exportPdf(dir, { size, font: loadLook().font, marks: marks || rev, review: rev ? cards() : undefined }); if (p) { onDone('PDF로 저장했습니다: ' + p); setOpen(false) } }
    catch (e: any) { onDone('PDF를 만들지 못했습니다: ' + (e?.message || e)) }
    setBusy(false)
  }
  if (!api.electron) return null
  return <div class="look">
    <button class="btn sm" aria-expanded={open} onClick={() => setOpen(!open)}>PDF로 저장</button>
    {open && <div class="pop" role="dialog" aria-label="PDF로 저장">
      <b>종이 크기</b>{sizes.map(s => <button class={'opt sm2' + (size === s.id ? ' on' : '')} onClick={() => setSize(s.id)}>{s.label}</button>)}
      <label class="row" style={{ fontSize: '13px' }}><input type="checkbox" checked={marks} onChange={e => setMarks((e.target as HTMLInputElement).checked)} /> 옮겨 온 부분·편집 초안 표시 넣기</label>
      <label class="row" style={{ fontSize: '13px' }}><input type="checkbox" checked={rev} onChange={e => setRev((e.target as HTMLInputElement).checked)} /> 검토 목록 넣기 (종이로 검토하실 때)</label>
      {rev && <span class="mute sm">오른쪽에 지금 보이는 항목 {open ? cards().length : 0}건을 앞에 싣고, 본문의 같은 자리에 같은 번호를 찍습니다.</span>}
      <span class="mute sm">지금 원고 전체를 책 모양으로 만듭니다. 글꼴은 "가 글꼴"에서 고른 것을 씁니다.</span>
      <div class="row"><button class="btn sm" onClick={() => setOpen(false)}>닫기</button><span class="grow" /><button class="btn sm pri" disabled={busy} onClick={go}>{busy ? '만드는 중…' : '저장'}</button></div>
    </div>}
  </div>
}

/* ---------- 첫 화면: 원고 목록 ---------- */
const ROLE = { author: '저자', editor: '편집자' }
function Who({ me, onSet }: { me: Me | null; onSet: (m: Me) => void }) {
  const [edit, setEdit] = useState(false); const [name, setName] = useState(me?.name || ''); const [role, setRole] = useState<string>(me?.role || 'author')
  useEffect(() => { if (me) { setName(me.name); setRole(me.role) } }, [me])
  if (!me) return null
  if (me.name && !edit) return <button class="btn sm" onClick={() => setEdit(true)} title="이름과 역할 바꾸기">{me.name} · {ROLE[me.role]}</button>
  return <form class="who" onSubmit={e => { e.preventDefault(); if (name.trim()) api.setUser(name, role).then(m => { onSet(m); setEdit(false) }) }}>
    <b>누가 쓰시나요?</b>
    <input placeholder="이름" value={name} onInput={e => setName((e.target as HTMLInputElement).value)} />
    <label><input type="radio" name="role" checked={role === 'author'} onChange={() => setRole('author')} /> 저자</label>
    <label><input type="radio" name="role" checked={role === 'editor'} onChange={() => setRole('editor')} /> 편집자</label>
    <button class="btn sm pri" type="submit">확인</button>
  </form>
}
function Home({ onOpen }: { onOpen: (dir: string) => void }) {
  const [list, setList] = useState<MsInfo[] | null>(null)
  const [me, setMe] = useState<Me | null>(null)
  useEffect(() => {
    let alive = true
    // 목록을 먼저 보여 주고, 원고마다 상대가 올린 것(도움 요청 등)을 받아 온 뒤 다시 그린다
    const refresh = async () => { const l = await api.list(); if (!alive) return; setList(l); await Promise.all(l.filter(m => !m.missing && !m.locked).map(m => api.sync(m.dir).catch(() => null))); if (alive) setList(await api.list()) }
    refresh(); api.info().then(i => setMe(i.me)); const t = setInterval(refresh, 60000)
    return () => { alive = false; clearInterval(t) }
  }, [])
  return <div class="home">
    <header><div class="logo">StoryWeave</div><span class="grow" /><Who me={me} onSet={setMe} />{api.electron && <button class="btn" onClick={() => api.addRoot().then(setList)}>원고 폴더 추가</button>}</header>
    {me && !me.name && <p class="banner" style={{ borderRadius: '10px', border: 0 }}>먼저 위에서 이름과 역할을 알려 주세요. 함께 작업할 때 누가 무엇을 했는지 표시하는 데 씁니다.</p>}
    <h1>원고</h1>
    {list === null ? <p class="mute">불러오는 중…</p> : !list.length ? <p class="mute">아직 등록된 원고가 없습니다. "원고 폴더 추가"로 원고가 있는 폴더를 골라 주세요.</p> :
      <div class="mslist">{list.map(m => <button class={'mscard' + (m.sandbox ? ' sb' : '')} disabled={m.missing || m.locked || !me?.name} onClick={() => onOpen(m.dir)}>
        <b>{m.title}</b><span>{m.author}</span>
        <span class="row">{m.sandbox && <span class="chip sbx">시험용</span>}<span class="chip">{m.missing ? '폴더를 찾을 수 없음' : (m.round ? m.round + ' 검토' : '검토 전')}</span>{!!m.helpOpen && <span class="chip sbx">도움 요청 {m.helpOpen}</span>}{m.locked && <span class="mute sm">진짜 원고 · 개발 실행에서는 열지 않습니다</span>}</span>
        <small>{m.dir}</small></button>)}</div>}
    {!!list?.length && me && !me.name && <span />}
  </div>
}

/* ---------- 검토 카드 ---------- */
function Card({ a, d, sel, here, ro, onPick, onSave }: { a: Ann; d?: Decision; sel: boolean; here: boolean; ro: boolean; onPick: () => void; onSave: (choice: string | null, text?: string) => void }) {
  const [text, setText] = useState(d?.text || '')
  useEffect(() => { setText(d?.text || '') }, [d?.text])
  const st = d?.choice || null
  const showText = a.textOn && (a.textOn.includes('*') || (st && a.textOn.includes(st)))
  return <article id={'card-' + a.id} class={`card k-${a.kind}${sel ? ' sel' : ''}${decided(d) ? ' done' : ''}${here ? ' here' : ''}`} onClick={onPick}>
    <div class="row"><span class={`tag t-${a.kind}`}>{a.tag}</span>{a.need && <span class="need">꼭 확인</span>}<span class="grow" />{decided(d) && <span class="ok">✓</span>}{a.line == null && <span class="mute sm">위치 없음</span>}</div>
    {a.stale && <div class="stale">이 항목을 만든 뒤에 원고의 이 부분이 바뀌었습니다. 아직 해당하는지 봐 주세요.</div>}
    <b class="tt">{a.title}</b>
    {a.before && <div class="bf">{a.before}</div>}
    {a.after && <div class="af">{a.after}</div>}
    {a.body && <div class="body">{a.body}</div>}
    {a.ask && <div class="ask">{a.ask}</div>}
    {!!a.more && <div class="mute sm">같은 수정이 {a.more}곳 더 있습니다</div>}
    {!!a.opts.length && <div class="row opts">{a.opts.map(o => <button class={`btn sm ${o.tone}${st === o.v ? ' on' : ''}`} disabled={ro} onClick={e => { e.stopPropagation(); onSave(st === o.v ? null : o.v, text) }}>{o.label}</button>)}</div>}
    {showText && <textarea rows={3} value={text} placeholder={a.kind === 'q' ? '답변을 적어 주세요' : '의견이나 고칠 내용을 적어 주세요'} readOnly={ro} onClick={e => e.stopPropagation()}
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
function Working({ final, steps, lines, onStop }: { final: boolean; steps: string[]; lines: string[]; onStop: () => void }) {
  const [more, setMore] = useState(false)
  return <div class="sheet" key="working" role="dialog" aria-label="다음 편집본 만드는 중"><div class="sheetin">
    <h2>{final ? '원고를 마무리하고 있습니다' : '다음 편집본을 만들고 있습니다'}</h2>
    <p class="mute">{final ? '편집하면서 새로 쓴 글을 마지막으로 다시 읽고, 원고 속 편집 표시를 지웁니다.' : '고르신 내용대로 원고를 고치고 다음에 확인하실 항목을 준비합니다.'} 몇 분에서 십여 분 걸릴 수 있습니다. 이 창을 열어 두세요.</p>
    <ol class="steps">{steps.map((s, i) => <li class={i === steps.length - 1 ? 'cur' : 'done'}>{s}{i === steps.length - 1 ? '…' : ''}</li>)}</ol>
    <div class="row"><button class="btn sm" onClick={() => setMore(!more)}>{more ? '자세한 기록 숨기기' : '자세한 기록 보기'}</button><span class="grow" /><button class="btn sm no" onClick={onStop}>멈추기</button></div>
    {more && <pre class="detail">{lines.join('\n')}</pre>}
  </div></div>
}
function Review({ d, busy, onAccept, onDiscard }: { d: Draft; busy: boolean; onAccept: () => void; onDiscard: () => void }) {
  const [sure, setSure] = useState(false)
  return <div class="sheet" key="review" role="dialog" aria-label="새 편집본 확인"><div class="sheetin wide">
    <h2>{d.kind === 'final' ? '마무리할 원고가 준비됐습니다' : '새 편집본이 준비됐습니다'}</h2>
    {d.summary && <div class="sum"><Rich text={d.summary} /></div>}
    <b class="sec">원고에서 바뀐 곳 {d.total}곳</b>
    {!d.total && <p class="mute">{d.kind === 'final' ? '마지막 점검에서 고친 곳은 없습니다.' : '원고 본문은 바뀌지 않았습니다. 다음에 확인하실 항목만 새로 준비했습니다.'}</p>}
    {d.kind === 'final' && <p class="mute">편집 표시(편집 초안·옮겨 옴) {d.marks || 0}곳은 글은 그대로 두고 표시만 지웁니다.</p>}
    <div class="dlist">{d.hunks.map(x => <DiffPair hunk={x} />)}{d.total > d.hunks.length && <p class="mute">… 외 {d.total - d.hunks.length}곳</p>}</div>
    <div class="row foot">
      <span class="mute sm grow">{d.kind === 'final' ? '받아들이면 검토가 끝나고 최종 원고가 됩니다. 버리면 원고는 지금 그대로 남습니다.' : '받아들이면 이 편집본으로 다음 검토가 시작됩니다. 버리면 원고는 지금 그대로 남습니다.'}</span>
      {sure ? <Fragment><span class="warn">정말 버릴까요?</span><button class="btn sm" disabled={busy} onClick={() => setSure(false)}>아니요</button><button class="btn sm no on" disabled={busy} onClick={onDiscard}>버리기</button></Fragment>
        : <button class="btn" disabled={busy} onClick={() => setSure(true)}>버리고 원래대로</button>}
      <button class="btn pri" disabled={busy} onClick={onAccept}>{d.kind === 'final' ? '이 원고로 마무리' : '이 편집본으로 진행'}</button>
    </div>
  </div></div>
}

/* ---------- 이전 상태(되돌리기) ---------- */
const when = (s: string) => new Date(s).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })
function Rich({ text }: { text: string }) {
  return <Fragment>{text.split('\n').map((l, i) => <Fragment>{i > 0 && <br />}{l.split('**').map((s, k) => k % 2 ? <b>{s}</b> : s)}</Fragment>)}</Fragment>
}
function PastMenu({ dir, onPick }: { dir: string; onPick: (p: Past) => void }) {
  const [open, setOpen] = useState(false); const [list, setList] = useState<Past[] | null>(null)
  useEffect(() => { if (open) api.history(dir).then(setList) }, [open])
  return <div class="look">
    <button class="btn sm" aria-expanded={open} onClick={() => setOpen(!open)} title="예전 원고와 견주어 보고, 지운 글을 되살립니다">이전 상태</button>
    {open && <div class="pop past" role="dialog" aria-label="이전 상태">
      <b>언제의 원고와 견주어 볼까요?</b>
      <span class="mute sm">원고는 고칠 때마다 자동으로 기록됩니다. 고르시면 그때와 지금이 다른 곳을 보여 드립니다.</span>
      <div class="plist">{list === null ? <span class="mute sm">불러오는 중…</span> : !list.length ? <span class="mute sm">아직 기록이 없습니다.</span>
        : list.map(p => <button class="opt sm2" onClick={() => { setOpen(false); onPick(p) }}><span>{when(p.at)}</span><span class="mute">{p.what}</span></button>)}</div>
      <div class="row"><span class="grow" /><button class="btn sm" onClick={() => setOpen(false)}>닫기</button></div>
    </div>}
  </div>
}
function PastSheet({ p, hunks, total, ro, busy, onRestore, onSee, onAll, onClose }: { p: Past; hunks: PastHunk[] | null; total: number; ro: boolean; busy: boolean; onRestore: (x: PastHunk) => void; onSee: (x: PastHunk) => void; onAll: () => void; onClose: () => void }) {
  const [sure, setSure] = useState(false)
  return <div class="sheet" key="past" role="dialog" aria-label="이전 상태와 견주기"><div class="sheetin wide">
    <h2>{when(p.at)}의 원고와 지금</h2>
    <p class="mute">{p.what} 때의 기록입니다. 위가 그때, 아래가 지금입니다. "그때 글로"를 누르면 그 부분만 그때의 글로 돌아갑니다. 되살린 것도 기록되므로 다시 되돌릴 수 있습니다.</p>
    <b class="sec">{hunks === null ? '견주는 중…' : `다른 곳 ${total}곳`}</b>
    {hunks && !total && <p class="mute">그때와 지금의 원고가 같습니다.</p>}
    <div class="dlist">{(hunks || []).map(x => <div class="pastrow"><DiffPair hunk={x} />
      <div class="row"><button class="btn sm" onClick={() => onSee(x)}>원고에서 보기</button><span class="grow" />{!ro && <button class="btn sm ed" disabled={busy} onClick={() => onRestore(x)}>{x.before.length ? '그때 글로' : '지금 추가된 글 빼기'}</button>}</div></div>)}
      {hunks && total > hunks.length && <p class="mute">… 외 {total - hunks.length}곳. 앞의 것을 되살리면 이어서 보입니다.</p>}</div>
    <div class="row foot">
      {!ro && !!total && (sure ? <Fragment><span class="warn">원고 전체가 {when(p.at)}의 글로 바뀝니다. 그 뒤에 고친 것은 모두 없어집니다. 계속할까요?</span><button class="btn sm" onClick={() => setSure(false)}>아니요</button><button class="btn sm no on" disabled={busy} onClick={onAll}>전체 되돌리기</button></Fragment>
        : <button class="btn" onClick={() => setSure(true)}>전체를 그때로</button>)}
      <span class="grow" /><button class="btn pri" onClick={onClose}>닫기</button>
    </div>
  </div></div>
}

/* ---------- 도움 요청 ---------- */
function HelpButton({ where, waiting, onSend }: { where: string; waiting: boolean; onSend: (m: string, where: string) => void }) {
  const [open, setOpen] = useState(false); const [m, setM] = useState('')
  return <div class="look">
    <button class={'btn sm' + (waiting ? ' ed on' : '')} aria-expanded={open} onClick={() => setOpen(!open)}>{waiting ? '도움 요청함' : '도움 요청'}</button>
    {open && <div class="pop" role="dialog" aria-label="도움 요청">
      <b>편집자에게 도움 요청</b>
      <span class="mute sm">막힌 곳이나 궁금한 점을 적어 주세요. 편집자가 같은 원고를 열어 보고 답합니다.{where ? ' 지금 보시는 곳(' + where + ')도 함께 전달됩니다.' : ''}</span>
      <textarea rows={4} value={m} placeholder="예: 3장의 새 절이 마음에 들지 않는데 어떻게 고쳐 달라고 해야 할지 모르겠어요." onInput={e => setM((e.target as HTMLTextAreaElement).value)} />
      <div class="row"><button class="btn sm" onClick={() => setOpen(false)}>닫기</button><span class="grow" /><button class="btn sm pri" disabled={!m.trim()} onClick={() => { onSend(m.trim(), where); setM(''); setOpen(false) }}>보내기</button></div>
    </div>}
  </div>
}
function HelpRow({ req, onJump, onReply }: { req: Help; onJump: () => void; onReply: (m: string) => void }) {
  const h0 = req
  const [m, setM] = useState('')
  return <div class="next help"><div class="grow" style={{ minWidth: '260px' }}><b>도움 요청 · {h0.from}</b> <span class="mute sm">{new Date(h0.at).toLocaleString('ko-KR')}</span><br />{h0.message}
      {h0.where && <Fragment><br /><button class="linkb" onClick={onJump}>보던 곳: {h0.where}</button></Fragment>}</div>
    <textarea rows={2} value={m} placeholder="답변을 적어 주세요" onInput={e => setM((e.target as HTMLTextAreaElement).value)} />
    <button class="btn sm pri" disabled={!m.trim()} onClick={() => onReply(m.trim())}>답하고 닫기</button></div>
}

/* ---------- 원고 화면 ---------- */
function Manuscript({ data, onBack, onReload }: { data: MsData; onBack: () => void; onReload: () => void }) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const anns = useMemo(() => { const ls = data.text.split('\n'); return reanchor(buildAnns(data.round), data.shift || [], ls).map(a => { if (a.line == null && a.find) { const p = locate(ls, a.find); if (p) return { ...a, line: p.line, key: p.key } } return a }) }, [data])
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
  const me: Me = data.me || { name: '', role: 'author' }
  const [collab, setCollab] = useState<Collab>(data.collab || { holder: 'author', name: '', since: '', help: [] })
  const [sync, setSync] = useState<SyncState>('local')
  const canEdit = collab.holder === me.role
  const other = me.role === 'author' ? '편집자' : '저자'
  const savedRef = useRef(saved); savedRef.current = saved
  // 주기적으로 주고받기. 상대가 올린 내용이 들어오면 다시 연다(고치는 중이 아닐 때).
  useEffect(() => {
    let alive = true
    const tick = () => api.sync(data.dir).then(r => { if (!alive) return; setSync(r.sync); setCollab(r.collab); if (r.changed && savedRef.current === 'ok') onReload() }).catch(() => {})
    tick(); const t = setInterval(tick, 30000); const off = api.onSync(e => { if (e.dir === data.dir) setSync(e.sync) })
    return () => { alive = false; clearInterval(t); off() }
  }, [data])
  useEffect(() => { if (view.current) setReadOnly(view.current, !canEdit) }, [canEdit, data])
  // 편집자: 새 도움 요청이 오면 알림
  const seenHelp = useRef<Set<string>>(new Set(collab.help.map(h => h.id)))
  useEffect(() => { for (const h of collab.help) if (!seenHelp.current.has(h.id)) { seenHelp.current.add(h.id); if (me.role === 'editor' && h.status === 'open') try { new Notification('도움 요청 · ' + data.title, { body: h.from + ': ' + h.message }) } catch { /* 무시 */ } } }, [collab])
  const act = async (p: Promise<{ collab?: Collab; error?: string }>) => { const r = await p; if (r.collab) setCollab(r.collab); if (r.error) setMsg(r.error) }
  const openHelp = collab.help.filter(h => h.status === 'open')
  const [ackd, setAckd] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('sw-help-ack') || '[]') } catch { return [] } })
  const answers = collab.help.filter(h => h.status === 'answered' && h.from === me.name && !ackd.includes(h.id))
  const ack = (id: string) => { const n = [...ackd, id]; setAckd(n); try { localStorage.setItem('sw-help-ack', JSON.stringify(n)) } catch { /* 무시 */ } }
  const hist = useRef<any>(null)
  const [work, setWork] = useState<{ final: boolean; steps: string[]; lines: string[] } | null>(null)
  const [trouble, setTrouble] = useState<Trouble | null>(null)
  const fin = data.final || null
  const [sureFin, setSureFin] = useState(false)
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
    setReadOnly(v, !canEdit)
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
  const record = useCallback(async () => { clearTimeout(hist.current); const e = await api.commit(data.dir, `user-edit: ${ROLE[me.role]} 검토·수정 (자동 기록)`); if (e) setMsg(e) }, [data])
  const first = useRef(true)
  useEffect(() => { if (first.current) { first.current = false; return } clearTimeout(hist.current); hist.current = setTimeout(record, 45000); return () => clearTimeout(hist.current) }, [text, dec])
  const back = async () => { clearTimeout(timer.current); await api.saveText(data.dir, view.current ? view.current.state.doc.toString() : text); await record(); onBack() }
  const left = need.length - needDone
  const [sureNext, setSureNext] = useState(false)
  const makeNext = async (kind: 'next' | 'final' = 'next') => {
    if (kind === 'final' && !sureFin) { setSureFin(true); setSureNext(false); return }
    if (kind === 'next' && !data.sandbox && !sureNext) { setSureNext(true); setSureFin(false); return }
    setSureNext(false); setSureFin(false); setTrouble(null)
    clearTimeout(timer.current); clearTimeout(hist.current); await api.saveText(data.dir, view.current ? view.current.state.doc.toString() : text)
    setWork({ final: kind === 'final', steps: ['준비하는 중'], lines: [] })
    try {
      const r = await api.nextStart(data.dir, kind, e => setWork(w => w && ({ final: w.final, steps: e.step && w.steps[w.steps.length - 1] !== e.step ? [...w.steps, e.step] : w.steps, lines: e.line ? [...w.lines, e.line].slice(-400) : w.lines })))
      setWork(null)
      if (!r.ok) { if (r.trouble && r.trouble.kind !== 'stopped') setTrouble(r.trouble); else setMsg(r.trouble?.text || r.error || '만들지 못했습니다.'); return }
      const s = await api.nextStatus(data.dir); if (s.draft) setDraft(s.draft)
    } catch (e: any) {
      setWork(null)
      setMsg(/No handler registered/.test(String(e?.message)) ? '앱이 새 버전으로 바뀌었습니다. 앱을 완전히 끄고 다시 켜 주세요.' : '만들지 못했습니다: ' + (e?.message || e))
    }
  }
  // 이전 상태와 견주기 · 되살리기
  const [past, setPast] = useState<{ p: Past; hunks: PastHunk[] | null; total: number } | null>(null)
  const flushNow = async () => { clearTimeout(timer.current); await api.saveText(data.dir, view.current ? view.current.state.doc.toString() : text); setSaved('ok') }
  const loadPast = async (p: Past) => { await flushNow(); const r = await api.historyDiff(data.dir, p.sha); setPast({ p, hunks: r.hunks, total: r.total }) }
  const openPast = (p: Past) => { setPast({ p, hunks: null, total: 0 }); loadPast(p) }
  const restore = async (x: PastHunk) => { if (!view.current || !past) return; setBusy(true); restoreLines(view.current, x.start, x.count, x.before); await loadPast(past.p); setBusy(false) }
  const restoreAll = async () => { if (!view.current || !past) return; setBusy(true); const t = await api.historyText(data.dir, past.p.sha); if (t != null) { replaceAll(view.current, t); await flushNow() } setBusy(false); setPast(null) }
  const seePast = (x: PastHunk) => { if (view.current) jumpToLine(view.current, Math.max(1, x.start)); setPast(null) }
  // 종이 검토용: 지금 보이는 카드에 번호·자리(장·절)를 붙인다
  const printCards = (): PrintCard[] => {
    const v = view.current
    return [...loose, ...placed].map((a, i) => {
      const p = pos.get(a.id), line = v && p != null ? v.state.doc.lineAt(Math.min(p, v.state.doc.length)).number : null
      let where = ''; if (line != null) for (const x of heads) { if (x.line > line) break; if (x.level <= 3) where = x.text }
      const d = dec[a.id], chosen = a.opts.find(o => o.v === d?.choice)?.label
      return { n: i + 1, line, where, tag: a.tag, need: !!a.need, title: a.title, before: a.before, after: a.after, body: a.body, ask: a.ask, opts: a.opts.map(o => o.label), chosen, text: d?.text || '', write: !!a.textOn }
    })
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
      {sync !== 'local' && <span class={'syncc s-' + sync} title="상대와 주고받는 상태">{({ ok: '함께 보는 중', ahead: '올리는 중…', offline: '연결 안 됨 · 나중에 올림', conflict: '겹침 · 편집자 확인 필요', busy: '함께 보는 중' } as any)[sync]}</span>}
      {me.role === 'author' && api.electron && <HelpButton where={heads[curHead]?.text || ''} waiting={openHelp.some(h => h.from === me.name)} onSend={(m, w) => act(api.help(data.dir, m, w))} />}
      <PdfMenu dir={data.dir} flush={async () => { clearTimeout(timer.current); await api.saveText(data.dir, view.current ? view.current.state.doc.toString() : text); setSaved('ok') }} onDone={m => { setMsg(m); setTimeout(() => setMsg(''), 8000) }} cards={printCards} />
      {api.electron && <PastMenu dir={data.dir} onPick={openPast} />}
      <LookMenu onChange={() => view.current?.requestMeasure()} />
      {editor && <button class="btn sm" onClick={run} title="편집자용: 스킬 실행기 점검">상태 점검</button>}
    </header>
    {!canEdit && <div class="next lock" key="lock"><span><b>지금은 {other}{collab.name ? '(' + collab.name + ')' : ''}가 작업 중입니다.</b> 읽기만 할 수 있습니다. 끝나면 자동으로 다시 열립니다.</span><span class="grow" />
      <button class="btn sm" onClick={() => act(api.take(data.dir))}>{me.role === 'editor' ? '이어받기' : '다시 가져오기'}</button></div>}
    {canEdit && me.role === 'editor' && <div class="next lock" key="lock2"><span><b>편집자가 이어받아 작업 중입니다.</b> 저자는 읽기만 할 수 있습니다.</span><span class="grow" /><button class="btn sm pri" onClick={async () => { await record(); act(api.give(data.dir)) }}>저자에게 돌려주기</button></div>}
    {me.role === 'editor' && openHelp.map(q => <HelpRow key={q.id} req={q} onJump={() => { const x = heads.find(y => y.text === q.where); if (x && view.current) jumpToLine(view.current, x.line) }} onReply={m => act(api.reply(data.dir, q.id, m))} />)}
    {answers.map(q => <div class="next ans" key={'a' + q.id}><span><b>{q.replyBy || '편집자'}의 답변:</b> {q.reply}<br /><span class="mute sm">내 질문: {q.message}</span></span><span class="grow" /><button class="btn sm" onClick={() => ack(q.id)}>확인</button></div>)}
    {trouble && <div class="next trb" key="trb" role="alert"><span><b>잠시 막혔습니다.</b> {trouble.text}</span><span class="grow" />
      {me.role === 'author' && api.electron && <button class="btn sm pri" onClick={async () => { await act(api.help(data.dir, '[앱에서 막힘] ' + trouble.text + '\n\n— 기술 정보(편집자용) —\n' + trouble.detail + (trouble.log ? '\n' + trouble.log : ''), heads[curHead]?.text || '')); setTrouble(null); setMsg('편집자에게 알렸습니다. 답이 오면 이 화면 위에 나타납니다.'); setTimeout(() => setMsg(''), 8000) }}>편집자에게 알리기</button>}
      <button class="btn sm" onClick={() => setTrouble(null)}>닫기</button></div>}
    {fin && <div class="next fin" key="fin"><span class="ok">✓</span><span><b>{new Date(fin.at).toLocaleDateString('ko-KR')}에 원고를 마무리했습니다.</b> 최종 원고를 파일로 저장하실 수 있습니다. 원고는 여기서 계속 고치셔도 됩니다.</span><span class="grow" />
      <button class="btn sm pri" onClick={async () => { const r = await api.exportDocx(data.dir); if (r.error) setTrouble({ kind: 'docx', text: r.error, needHelp: true, detail: r.detail || '' }); else if (r.path) { setMsg('저장했습니다: ' + r.path); setTimeout(() => setMsg(''), 8000) } }}>Word로 저장</button>
      <span class="mute sm">PDF는 위의 "PDF로 저장"</span>
      {me.role === 'editor' && canEdit && <button class="btn sm" onClick={async () => { const e = await api.reopen(data.dir); if (e) setMsg(e); else onReload() }}>다시 검토 열기</button>}</div>}
    <div class="next" key="next" hidden={!canEdit || !!fin}>
      {submitted ? <Fragment><span class="ok">✓</span><span><b>{new Date(submitted.at).toLocaleDateString('ko-KR')}에 검토를 마치셨습니다.</b> 더 고치거나 고르셔도 됩니다. 준비되시면 "다음 편집본 만들기"를 눌러 주세요.</span></Fragment>
        : left > 0 ? <span><b>지금 하실 일:</b> 오른쪽의 "꼭 확인" 항목 {left}건을 골라 주세요. 원고는 어디든 눌러서 바로 고치실 수 있습니다.</span>
        : <span><b>꼭 고르실 것을 모두 고르셨습니다.</b> 더 보실 것이 없으면 "검토 마치기"를 눌러 주세요.</span>}
      <span class="grow" />
      {ask && <span class="warn">아직 {left}건이 남아 있습니다. 그래도 마칠까요?</span>}
      {ask && <button class="btn sm" onClick={() => setAsk(false)}>계속 검토</button>}
      {sureNext && <span class="warn">「{data.title}」의 다음 편집본을 만들까요?</span>}
      {sureNext && <button class="btn sm" onClick={() => setSureNext(false)}>아니요</button>}
      {sureFin && <span class="warn">{left > 0 ? `"꼭 확인" 항목이 ${left}건 남아 있습니다. ` : ''}고쳐 달라고 하신 것이 남아 있으면 먼저 "다음 편집본 만들기"를 눌러 주세요. 지금 마무리할까요?</span>}
      {sureFin && <button class="btn sm" onClick={() => setSureFin(false)}>아니요</button>}
      {submitted && api.electron && !ask && !sureNext && <button class={'btn sm' + (sureFin || !anns.length ? ' pri' : '')} onClick={() => makeNext('final')} title="새로 쓴 글을 마지막으로 점검하고 편집 표시를 지워 최종 원고로 만듭니다">{sureFin ? '네, 마무리' : '원고 마무리'}</button>}
      {submitted && api.electron && !ask && !sureFin && <button class={'btn sm' + (anns.length ? ' pri' : '')} onClick={() => makeNext('next')} title="고르신 내용대로 원고를 고치고 다음 검토 항목을 만듭니다">{sureNext ? '네, 만들기' : '다음 편집본 만들기'}</button>}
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
        {fin && <div class="findone"><b>검토가 끝났습니다</b><p>편집 표시를 지운 최종 원고입니다.</p>{fin.summary && <p class="fs"><Rich text={fin.summary} /></p>}
          {!!data.finalCheck && <details><summary>마지막 점검에서 직접 확인하실 것</summary><div class="fc"><Rich text={data.finalCheck.replace(/^#+\s*/gm, '').trim()} /></div></details>}
          <p>아래 항목은 지난 검토 기록입니다.</p></div>}
        <div class="cards" onMouseEnter={() => { sideHover.current = true }} onMouseLeave={() => { sideHover.current = false }}>
          {!!loose.length && <Fragment><div class="sec">원고 전체에 대한 질문 · 위치 없는 항목</div>{loose.map(a => <Card key={a.id} a={a} d={dec[a.id]} sel={sel === a.id} here={false} ro={!canEdit || !!fin} onPick={() => setSel(a.id)} onSave={(c, t) => save(a, c, t)} />)}<div class="sec">원고 순서대로</div></Fragment>}
          {placed.map(a => <Card key={a.id} a={a} d={dec[a.id]} sel={sel === a.id} here={a.id === hereId} ro={!canEdit || !!fin} onPick={() => pick(a)} onSave={(c, t) => save(a, c, t)} />)}
          {!sorted.length && <p class="mute pad">이 조건에 맞는 항목이 없습니다.</p>}
        </div>
      </aside>
    </div>
    {past && <PastSheet p={past.p} hunks={past.hunks} total={past.total} ro={!canEdit} busy={busy} onRestore={restore} onSee={seePast} onAll={restoreAll} onClose={() => setPast(null)} />}
    {work && <Working final={work.final} steps={work.steps} lines={work.lines} onStop={() => api.nextStop(data.dir)} />}
    {draft && !work && <Review d={draft} busy={busy} onAccept={accept} onDiscard={discard} />}
    {log && <div class="log" key="log"><div class="row"><b>상태 점검 (편집자용)</b><span class="grow" /><button class="btn sm" onClick={() => setLog(null)}>닫기</button></div><pre>{log.join('\n')}</pre></div>}
  </div>
}

function App() {
  const [data, setData] = useState<MsData | null>(null)
  const [err, setErr] = useState('')
  const [n, setN] = useState(0)
  const open = (dir: string) => api.sync(dir).catch(() => null).then(() => api.open(dir)).then(d => { setData(d); setN(x => x + 1) }).catch(e => setErr('원고를 열지 못했습니다: ' + (e?.message || e)))
  if (data) return <Manuscript key={n} data={data} onBack={() => setData(null)} onReload={() => open(data.dir)} />
  return <Fragment>{err && <div class="banner">{err}</div>}<Home onOpen={open} /></Fragment>
}
render(<App />, document.getElementById('app')!)
