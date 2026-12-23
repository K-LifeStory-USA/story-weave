// 원고 편집기: 파일은 Markdown 원문 그대로, 화면은 책처럼 (Obsidian 라이브 미리보기 방식)
import { EditorState, StateField, StateEffect, Range, Extension, Compartment } from '@codemirror/state'
import { EditorView, Decoration, DecorationSet, WidgetType, keymap } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { markdown } from '@codemirror/lang-markdown'
import { search, searchKeymap } from '@codemirror/search'
import type { Ann } from './model'

/* ---------- 검토 항목 표시: 원고를 고쳐도 자리를 따라간다 ---------- */
export const setAnns = StateEffect.define<{ anns: Ann[]; selected: string | null; done: Set<string>; shown: Set<string> }>()
const annId = (spec: any): string | undefined => { const a = spec.attributes || {}; return a['data-ann'] || a['data-annx'] }

function annDecos(state: EditorState, anns: Ann[], selected: string | null, done: Set<string>, shown: Set<string>, prev?: Map<string, number>): DecorationSet {
  const rs: Range<Decoration>[] = []
  const doc = state.doc
  for (const a of anns) {
    let from: number, to: number
    const p = prev && prev.get(a.id)
    let ln = p != null ? doc.lineAt(Math.min(p, doc.length)) : a.line && a.line <= doc.lines ? doc.line(a.line) : null
    if (!ln) continue
    while (!ln.text.trim() && ln.number < doc.lines) ln = doc.line(ln.number + 1)
    const k = a.key ? ln.text.indexOf(a.key) : -1
    if (k >= 0) { from = ln.from + k; to = from + a.key!.length } else { from = ln.from; to = ln.to }
    if (to <= from) continue
    if (!shown.has(a.id)) { rs.push(Decoration.mark({ class: 'annx', attributes: { 'data-annx': a.id }, inclusive: false }).range(from, to)); continue }
    const cls = `ann ann-${a.kind}${a.need ? ' ann-need' : ''}${done.has(a.id) ? ' ann-done' : ''}${selected === a.id ? ' ann-sel' : ''}`
    rs.push(Decoration.mark({ class: cls, attributes: { 'data-ann': a.id }, inclusive: false }).range(from, to))
  }
  return Decoration.set(rs, true)
}
export function annPositions(state: EditorState): Map<string, number> {
  const m = new Map<string, number>()
  const it = state.field(annField).iter()
  for (; it.value; it.next()) { const id = annId(it.value.spec); if (id && !m.has(id)) m.set(id, it.from) }
  return m
}
const annField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(v, tr) {
    v = v.map(tr.changes)
    for (const e of tr.effects) if (e.is(setAnns)) {
      const prev = new Map<string, number>(); const it = v.iter()
      for (; it.value; it.next()) { const id = annId(it.value.spec); if (id && !prev.has(id)) prev.set(id, it.from) }
      v = annDecos(tr.state, e.value.anns, e.value.selected, e.value.done, e.value.shown, prev.size ? prev : undefined)
    }
    return v
  },
  provide: f => EditorView.decorations.from(f),
})

/* ---------- 책처럼 보이게 ---------- */
const OPEN = /^<!--\s*sw:(draft|moved)\s+(\S+)(?:\s+from="([^"]*)")?\s*-->\s*$/
const CLOSE = /^<!--\s*\/sw:(draft|moved)\s*-->\s*$/
const IMG = /^!\[([^\]]*)\]\(([^)]+)\)\s*$/

class Label extends WidgetType {
  constructor(readonly cls: string, readonly text: string, readonly sub = '') { super() }
  eq(o: Label) { return o.cls === this.cls && o.text === this.text && o.sub === this.sub }
  toDOM() { const d = document.createElement('span'); d.className = 'mk ' + this.cls; const b = document.createElement('b'); b.textContent = this.text; d.append(b); if (this.sub) d.append(' ' + this.sub); return d }
}
class Img extends WidgetType {
  constructor(readonly rel: string, readonly alt: string, readonly resolve: (rel: string) => Promise<string>) { super() }
  eq(o: Img) { return o.rel === this.rel }
  toDOM() {
    const f = document.createElement('figure'); f.className = 'fig'
    const i = document.createElement('img'); i.alt = this.alt; f.append(i)
    this.resolve(this.rel).then(u => { i.src = u }).catch(() => { f.textContent = '그림을 불러오지 못했습니다: ' + this.rel })
    return f
  }
}
class Fn extends WidgetType {
  constructor(readonly n: string, readonly text: string) { super() }
  eq(o: Fn) { return o.n === this.n && o.text === this.text }
  toDOM() { const s = document.createElement('sup'); s.className = 'fnw'; s.textContent = this.n; s.title = this.text || '각주 내용이 없습니다'; return s }
  ignoreEvent() { return false }
}
const cells = (s: string) => s.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim().replace(/\\|\*\*|<\/?b>|\[\^\w+\]/g, ''))
class Table extends WidgetType {
  constructor(readonly rows: string[], readonly pos: number) { super() }
  eq(o: Table) { return o.pos === this.pos && o.rows.join('\n') === this.rows.join('\n') }
  toDOM(view: EditorView) {
    const w = document.createElement('div'); w.className = 'tw'; w.title = '누르면 표를 고칠 수 있습니다'
    const t = document.createElement('table')
    this.rows.filter(r => !/^\s*\|[\s\-:|]+\|?\s*$/.test(r)).forEach((r, ri) => {
      const tr = document.createElement('tr')
      cells(r).forEach(c => { const td = document.createElement(ri ? 'td' : 'th'); td.textContent = c; tr.append(td) })
      t.append(tr)
    })
    w.append(t)
    w.addEventListener('mousedown', e => { e.preventDefault(); view.dispatch({ selection: { anchor: this.pos } }); view.focus() })
    return w
  }
  ignoreEvent() { return false }
}

function preview(state: EditorState, resolve: (rel: string) => Promise<string>): DecorationSet {
  const rs: Range<Decoration>[] = []
  const doc = state.doc
  const cur = new Set<number>()
  for (const r of state.selection.ranges) for (let n = doc.lineAt(r.from).number; n <= doc.lineAt(r.to).number; n++) cur.add(n)
  let region: string | null = null
  const notes = new Map<string, string>()
  for (let n = 1; n <= doc.lines; n++) { const m = /^\[\^(\w+)\]:\s?(.*)$/.exec(doc.line(n).text); if (m) notes.set(m[1], m[2].replace(/\*\*|<\/?b>/g, '')) }
  for (let n = 1; n <= doc.lines; n++) {
    const ln = doc.line(n), s = ln.text, on = cur.has(n)
    let m: RegExpExecArray | null
    if ((m = OPEN.exec(s))) {
      region = m[1]
      if (!on) rs.push(Decoration.replace({ widget: new Label(region, region === 'draft' ? '편집 초안' : '옮겨 옴', region === 'draft' ? '저자 확인 전까지 확정하지 않습니다' : (m[3] ? m[3] + '에서 옮겼습니다' : '')) }).range(ln.from, ln.to))
      rs.push(Decoration.line({ class: `box box-${region} box-top` }).range(ln.from)); continue
    }
    if (CLOSE.test(s)) {
      if (!on) rs.push(Decoration.replace({ widget: new Label('end', '▲ 여기까지') }).range(ln.from, ln.to))
      rs.push(Decoration.line({ class: `box box-${region || 'moved'} box-bot` }).range(ln.from)); region = null; continue
    }
    if (region) rs.push(Decoration.line({ class: `box box-${region}` }).range(ln.from))
    if (s.startsWith('|')) {                                   // 표
      let e = n; while (e < doc.lines && doc.line(e + 1).text.startsWith('|')) e++
      const rows: string[] = []; let inside = false
      for (let k = n; k <= e; k++) { rows.push(doc.line(k).text); if (cur.has(k)) inside = true }
      if (!inside && e > n) rs.push(Decoration.replace({ widget: new Table(rows, ln.from), block: true }).range(ln.from, doc.line(e).to))
      else for (let k = n; k <= e; k++) rs.push(Decoration.line({ class: 'tbl-raw' }).range(doc.line(k).from))
      n = e; continue
    }
    if ((m = /^(#{1,6})\s+/.exec(s))) {
      rs.push(Decoration.line({ class: `hd hd${m[1].length}` }).range(ln.from))
      if (!on) rs.push(Decoration.replace({}).range(ln.from, ln.from + m[0].length))
    } else if ((m = IMG.exec(s))) {
      rs.push(Decoration.line({ class: on ? 'img-src' : 'img-src img-hide' }).range(ln.from))
      rs.push(Decoration.widget({ widget: new Img(m[2], m[1], resolve), block: true, side: 1 }).range(ln.to))
      continue
    } else if (/^\[\^\w+\]:/.test(s)) rs.push(Decoration.line({ class: 'fndef' }).range(ln.from))
    else if (/^\*(그림|표)[^*]*\*\s*$/.test(s)) { rs.push(Decoration.line({ class: 'cap' }).range(ln.from)); if (!on) { rs.push(Decoration.replace({}).range(ln.from, ln.from + 1)); const e = ln.from + s.replace(/\s+$/, '').length; rs.push(Decoration.replace({}).range(e - 1, e)) } continue }
    else if (/^(---|\* \* \*)\s*$/.test(s)) rs.push(Decoration.line({ class: 'hr' }).range(ln.from))
    // 글자 강조·각주 표시
    // 굵게는 CommonMark처럼: 여는 ** 뒤와 닫는 ** 앞에 공백이 없어야 하고, 안에 **가 없어야 한다. 짝이 안 맞는 **는 그대로 보인다(sw-format이 고칠 곳)
    const re = /\*\*(?=\S)((?:(?!\*\*).)+?)(?<=\S)\*\*|<b>(.+?)<\/b>|(?<![*\w\\])\*(?=[^\s*])([^*]+?)(?<=[^\s*])\*(?![*\w])/g
    while ((m = re.exec(s))) {
      const a = ln.from + m.index, b = a + m[0].length
      if (m[3] !== undefined) { if (/^[-*]\s/.test(s) && m.index === 0) continue; rs.push(Decoration.mark({ class: 'ital' }).range(a + 1, b - 1)); if (!on) { rs.push(Decoration.replace({}).range(a, a + 1)); rs.push(Decoration.replace({}).range(b - 1, b)) } continue }
      const open = m[0].startsWith('**') ? 2 : 3, close = m[0].startsWith('**') ? 2 : 4
      rs.push(Decoration.mark({ class: 'bold' }).range(a + open, b - close))
      if (!on) { rs.push(Decoration.replace({}).range(a, a + open)); rs.push(Decoration.replace({}).range(b - close, b)) }
    }
    // 각주 표시 → 번호 (굵은 글씨 안에 있어도)
    const fr = /\[\^(\w+)\](?!:)/g
    while ((m = fr.exec(s))) {
      const a = ln.from + m.index, b = a + m[0].length
      if (on) rs.push(Decoration.mark({ class: 'fn' }).range(a, b)); else rs.push(Decoration.replace({ widget: new Fn(m[1], notes.get(m[1]) || '') }).range(a, b))
    }
    // Markdown 이스케이프(\[ \] \& \- …)의 역슬래시는 숨긴다
    if (!on) { const er = /\\(?=[!-\/:-@\[-`{-~])/g; while ((m = er.exec(s))) rs.push(Decoration.replace({}).range(ln.from + m.index, ln.from + m.index + 1)) }
  }
  return Decoration.set(rs, true)
}
const previewField = (resolve: (rel: string) => Promise<string>) => StateField.define<DecorationSet>({
  create: s => preview(s, resolve),
  update: (v, tr) => (tr.docChanged || tr.selection) ? preview(tr.state, resolve) : v,
  provide: f => EditorView.decorations.from(f),
})

const ro = new Compartment()
/** 읽기 전용 전환 (상대가 작업 중일 때) */
export function setReadOnly(view: EditorView, on: boolean) { view.dispatch({ effects: ro.reconfigure([EditorState.readOnly.of(on), EditorView.editable.of(!on)]) }) }

export type EditorOpts = {
  parent: HTMLElement; text: string
  asset: (rel: string) => Promise<string>
  onChange: (text: string) => void
  onAnnClick: (id: string) => void
  onScroll: (topPos: number) => void
}
export function createEditor(o: EditorOpts): EditorView {
  const ext: Extension[] = [
    history(), keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap]), search({ top: true }),
    ro.of([]), markdown(), EditorView.lineWrapping, annField, previewField(o.asset),
    EditorView.updateListener.of(u => { if (u.docChanged) o.onChange(u.state.doc.toString()) }),
    EditorView.domEventHandlers({
      click: (e) => { const el = (e.target as HTMLElement).closest('[data-ann]'); if (el) o.onAnnClick(el.getAttribute('data-ann')!) },
    }),
    EditorView.contentAttributes.of({ spellcheck: 'false', lang: 'ko' }),
  ]
  const view = new EditorView({ parent: o.parent, state: EditorState.create({ doc: o.text, extensions: ext }) })
  view.scrollDOM.addEventListener('scroll', () => { o.onScroll(view.lineBlockAtHeight(view.scrollDOM.scrollTop + 8).from) }, { passive: true })
  return view
}
export function jumpTo(view: EditorView, pos: number) {
  view.dispatch({ effects: EditorView.scrollIntoView(Math.min(pos, view.state.doc.length), { y: 'start', yMargin: 90 }) })
}
/** 지금 원고의 줄 묶음(start부터 count줄)을 예전 글(old)로 바꾼다. count가 0이면 start줄 뒤에 넣는다(start 0 = 맨 앞). */
export function restoreLines(view: EditorView, start: number, count: number, old: string[]) {
  const doc = view.state.doc; let from: number, to: number, insert = old.join('\n')
  if (count > 0) {
    from = doc.line(Math.min(start, doc.lines)).from; to = doc.line(Math.min(start + count - 1, doc.lines)).to
    if (!old.length) { if (to < doc.length) to++; else if (from > 0) from-- }
  } else if (start <= 0) { from = to = 0; insert += '\n' }
  else { from = to = doc.line(Math.min(start, doc.lines)).to; insert = '\n' + insert }
  view.dispatch({ changes: { from, to, insert }, effects: EditorView.scrollIntoView(from, { y: 'center' }) })
}
export function replaceAll(view: EditorView, text: string) { view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } }) }
export function jumpToLine(view: EditorView, line: number) { jumpTo(view, view.state.doc.line(Math.min(line, view.state.doc.lines)).from) }
