// 화면 ↔ 파일 시스템. Electron에서는 preload의 window.sw, 브라우저(화면 확인용)에서는 /ms/* 읽기 전용.
import type { Decision } from './model'

export type MsInfo = { dir: string; title: string; author: string; round: string; missing?: boolean; sandbox?: boolean; locked?: boolean }
export type MsData = { dir: string; title: string; author: string; text: string; round: any | null; roundId: string; decisions: Record<string, Decision>; submitted?: { at: string } | null; sandbox?: boolean }
export type Hunk = { before: string[]; after: string[] }
export type Draft = { summary: string; next: string; hunks: Hunk[]; total: number; files: string }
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
  info(): Promise<{ editor: boolean }>
  asset(dir: string, rel: string): Promise<string>
  run(dir: string, prompt: string, onLog: (line: string) => void): Promise<void>
  pdfSizes(): Promise<{ id: string; label: string }[]>
  exportPdf(dir: string, opts: { size: string; font: string; marks: boolean }): Promise<string>
  nextStatus(dir: string): Promise<NextStatus>
  nextStart(dir: string, on: (e: NextEvent) => void): Promise<{ ok: boolean; error?: string }>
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
  asset: (dir, rel) => sw.invoke('asset', dir, rel),
  run: async (dir, prompt, onLog) => { const off = sw.on('runLog', onLog); try { await sw.invoke('run', dir, prompt) } finally { off() } },
  pdfSizes: () => sw.invoke('pdfSizes'),
  exportPdf: (dir, o) => sw.invoke('exportPdf', dir, o),
  nextStatus: dir => sw.invoke('nextStatus', dir),
  nextStart: async (dir, on) => { const off = sw.on('nextLog', on); try { return await sw.invoke('nextStart', dir) } finally { off() } },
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
  info: async () => ({ editor: false }),
  asset: async (_d, rel) => '/ms/' + rel,
  run: async (_d, _p, onLog) => { onLog('앱(Electron)에서만 실행됩니다.') },
  pdfSizes: async () => [], exportPdf: async () => '',
  nextStatus: async () => ({ state: 'none' }),
  nextStart: async () => ({ ok: false, error: '앱에서만 실행됩니다.' }),
  nextStop: async () => {}, nextAccept: async () => '', nextDiscard: async () => '',
}

export const api: Api = sw ? electronApi : webApi
