// 화면 ↔ 파일 시스템. Electron에서는 preload의 window.sw, 브라우저(화면 확인용)에서는 /ms/* 읽기 전용.
import type { Decision } from './model'

export type Me = { name: string; role: 'author' | 'editor' }
export type Help = { id: string; from: string; at: string; message: string; where: string; status: 'open' | 'answered'; reply: string; replyBy: string; replyAt: string }
export type Collab = { holder: 'author' | 'editor'; name: string; since: string; help: Help[] }
export type SyncState = 'ok' | 'ahead' | 'local' | 'offline' | 'conflict' | 'busy'
export type MsInfo = { helpOpen?: number; dir: string; title: string; author: string; round: string; missing?: boolean; sandbox?: boolean; locked?: boolean }
export type MsData = { dir: string; title: string; author: string; text: string; round: any | null; roundId: string; decisions: Record<string, Decision>; submitted?: { at: string } | null; final?: { at: string; summary?: string; marks?: number } | null; finalCheck?: string; shift?: [number, number, number, number][]; sandbox?: boolean; me?: Me; collab?: Collab }
export type Hunk = { before: string[]; after: string[] }
export type Past = { sha: string; at: string; by: string; what: string }
export type PastHunk = Hunk & { start: number; count: number }
export type PrintCard = { n: number; line: number | null; where: string; tag: string; need: boolean; title: string; before?: string; after?: string; body?: string; ask?: string; opts: string[]; chosen?: string; text?: string; write: boolean }
export type Trouble = { kind: string; text: string; needHelp: boolean; detail: string; log?: string }
export type Draft = { kind?: 'next' | 'final'; marks?: number; summary: string; next: string; hunks: Hunk[]; total: number; files: string }
export type NextStatus = { state: 'none' | 'running' | 'pending'; draft?: Draft }
export type NextEvent = { step?: string; line?: string }
export type Api = {
  electron: boolean
  list(): Promise<MsInfo[]>
  addRoot(): Promise<MsInfo[]>
  open(dir: string): Promise<MsData>
  saveText(dir: string, text: string): Promise<void>
  saveDecisions(dir: string, roundId: string, d: Record<string, Decision>): Promise<void>
  commit(dir: string, message: string): Promise<string>
  submit(dir: string, roundId: string, info: { decided: number; total: number }): Promise<{ at: string }>
  info(): Promise<{ editor: boolean; me: Me }>
  setUser(name: string, role: string): Promise<Me>
  sync(dir: string): Promise<{ sync: SyncState; changed: boolean; collab: Collab; me: Me }>
  onSync(fn: (e: { dir: string; sync: SyncState }) => void): () => void
  take(dir: string): Promise<{ collab?: Collab; error?: string }>
  give(dir: string): Promise<{ collab?: Collab; error?: string }>
  help(dir: string, message: string, where: string): Promise<{ collab?: Collab; error?: string }>
  reply(dir: string, id: string, message: string): Promise<{ collab?: Collab; error?: string }>
  asset(dir: string, rel: string): Promise<string>
  run(dir: string, prompt: string, onLog: (line: string) => void): Promise<void>
  pdfSizes(): Promise<{ id: string; label: string }[]>
  exportPdf(dir: string, opts: { size: string; font: string; marks: boolean; review?: PrintCard[] }): Promise<string>
  history(dir: string): Promise<Past[]>
  historyDiff(dir: string, sha: string): Promise<{ hunks: PastHunk[]; total: number }>
  historyText(dir: string, sha: string): Promise<string | null>
  nextStatus(dir: string): Promise<NextStatus>
  nextStart(dir: string, kind: 'next' | 'final', on: (e: NextEvent) => void): Promise<{ ok: boolean; error?: string; trouble?: Trouble }>
  reopen(dir: string): Promise<string>
  exportDocx(dir: string): Promise<{ path: string; error?: string; detail?: string }>
  nextStop(dir: string): Promise<void>
  nextAccept(dir: string): Promise<string>
  nextDiscard(dir: string): Promise<string>
}

const sw = (window as any).sw

const electronApi: Api = {
  electron: true,
  list: () => sw.invoke('list'),
  addRoot: () => sw.invoke('addRoot'),
  open: dir => sw.invoke('open', dir),
  saveText: (dir, text) => sw.invoke('saveText', dir, text),
  saveDecisions: (dir, r, d) => sw.invoke('saveDecisions', dir, r, d),
  commit: (dir, m) => sw.invoke('commit', dir, m),
  submit: (dir, r, i) => sw.invoke('submit', dir, r, i),
  info: () => sw.invoke('info'),
  setUser: (n, r) => sw.invoke('setUser', n, r),
  sync: dir => sw.invoke('sync', dir),
  onSync: fn => sw.on('syncState', fn),
  take: dir => sw.invoke('take', dir), give: dir => sw.invoke('give', dir),
  help: (dir, m, w) => sw.invoke('help', dir, m, w), reply: (dir, id, m) => sw.invoke('reply', dir, id, m),
  asset: (dir, rel) => sw.invoke('asset', dir, rel),
  run: async (dir, prompt, onLog) => { const off = sw.on('runLog', onLog); try { await sw.invoke('run', dir, prompt) } finally { off() } },
  pdfSizes: () => sw.invoke('pdfSizes'),
  exportPdf: (dir, o) => sw.invoke('exportPdf', dir, o),
  history: dir => sw.invoke('history', dir), historyDiff: (dir, s) => sw.invoke('historyDiff', dir, s), historyText: (dir, s) => sw.invoke('historyText', dir, s),
  nextStatus: dir => sw.invoke('nextStatus', dir),
  nextStart: async (dir, kind, on) => { const off = sw.on('nextLog', on); try { return await sw.invoke('nextStart', dir, kind) } finally { off() } },
  reopen: dir => sw.invoke('reopen', dir), exportDocx: dir => sw.invoke('exportDocx', dir),
  nextStop: dir => sw.invoke('nextStop', dir),
  nextAccept: dir => sw.invoke('nextAccept', dir),
  nextDiscard: dir => sw.invoke('nextDiscard', dir),
}

const j = async (u: string) => { const r = await fetch(u); return r.ok ? r.json() : null }
const webApi: Api = {
  electron: false,
  list: async () => { const m = await j('/ms/manifest.json'); const s = await j('/ms/portal/state.json'); return m ? [{ dir: '/ms', title: m.title, author: m.author, round: (s && s.round && s.round.label) || '' }] : [] },
  addRoot: async () => webApi.list(),
  open: async dir => {
    const [text, round, m] = await Promise.all([fetch('/ms/manuscript.md').then(r => r.text()), j('/ms/portal/build/round.json'), j('/ms/manifest.json')])
    const roundId = (round && round.meta && round.meta.round && round.meta.round.id) || 'r1'
    let decisions = {}; try { decisions = JSON.parse(localStorage.getItem('sw-dec-' + roundId) || '{}') } catch { /* 없음 */ }
    return { dir, title: (m && m.title) || '원고', author: (m && m.author) || '', text, round, roundId, decisions }
  },
  saveText: async () => { /* 브라우저 확인용: 저장하지 않음 */ },
  saveDecisions: async (_d, r, d) => { try { localStorage.setItem('sw-dec-' + r, JSON.stringify(d)) } catch { /* 무시 */ } },
  commit: async () => '',
  submit: async () => ({ at: new Date().toISOString() }),
  info: async () => ({ editor: false, me: { name: '보기', role: 'author' as const } }),
  setUser: async (n, r) => ({ name: n, role: r === 'editor' ? 'editor' as const : 'author' as const }),
  sync: async () => ({ sync: 'local' as const, changed: false, collab: { holder: 'author' as const, name: '', since: '', help: [] }, me: { name: '보기', role: 'author' as const } }),
  onSync: () => () => {},
  take: async () => ({}), give: async () => ({}), help: async () => ({}), reply: async () => ({}),
  asset: async (_d, rel) => '/ms/' + rel,
  run: async (_d, _p, onLog) => { onLog('앱(Electron)에서만 실행됩니다.') },
  pdfSizes: async () => [], exportPdf: async () => '',
  nextStatus: async () => ({ state: 'none' }),
  nextStart: async () => ({ ok: false, error: '앱에서만 실행됩니다.' }),
  nextStop: async () => {}, nextAccept: async () => '', nextDiscard: async () => '', reopen: async () => '', exportDocx: async () => ({ path: '' }), history: async () => [], historyDiff: async () => ({ hunks: [], total: 0 }), historyText: async () => null,
}

export const api: Api = sw ? electronApi : webApi
