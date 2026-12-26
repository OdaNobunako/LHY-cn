import type { Side } from '../../packages/rules/model.ts'
import type { View } from '../../packages/platform/session.ts'
export const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!
export const ruleLink = (ref: string, label = ref) =>
  `<button class="rule-link" data-ref="${ref}" title="查看规则 ${ref}">${label}</button>`
export const phaseRules: Record<View['phase'], string> = {
  initiative: '5.I',
  act: '7.0',
  react: '8.0',
  select: '7.1',
  fire: '13.1',
  assault: '14.1',
  adjust: '5.V',
  time: '5.VI',
  cleanup: '5.VII',
  end: '21.2',
}
export const references = (refs: string) =>
  refs
    .split(' / ')
    .map((r) => (/^\d/.test(r) ? ruleLink(r) : r))
    .join(' / ')
export const names = { US: '美军', GE: '德军' }
export const pad = (n: number) => String(n).padStart(2, '0')
export const signed = (n: number) => (n > 0 ? '+' + n : '' + n)
export const icon = (id: string) => '<i data-icon="' + id + '"></i>'
const paths: Record<string, string> = {
  book: 'M3 5q5-2 9 1 4-3 9-1v15q-5-2-9 0-4-2-9 0z M12 6v14',
  save: 'M4 3h13l4 4v14H3V3zM7 3v6h9V3M7 21v-8h10v8',
  plus: 'M5 12h14M12 5v14',
  minus: 'M5 12h14',
  next: 'M4 12h16m-7-7 7 7-7 7',
  clock: 'M21 12a9 9 0 1 0 -18 0a9 9 0 1 0 18 0M12 7v5l3 2',
  repeat: 'M4 10a8 8 0 0 1 14-3l2 2m0-5v5h-5M20 14a8 8 0 0 1-14 3l-2-2m0 5v-5h5',
  info: 'M21 12a9 9 0 1 0-18 0a9 9 0 1 0 18 0M12 11v5m0-9v.2',
  layers: 'M2 8l10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5',
  grid: 'M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10',
  center: 'M8 3H3v5M16 3h5v5M8 21H3v-5m13 5h5v-5M9 12h6M12 9v6',
  los: 'M2 12Q12-3 22 12 12 27 2 12zM15 12a3 3 0 1 1-6 0a3 3 0 1 1 6 0',
  move: 'M7 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0M7 18h9a3 3 0 0 0 0-6H8a3 3 0 0 1 0-6h12m-4-4 4 4-4 4',
  fire: 'M20 12a8 8 0 1 0-16 0a8 8 0 1 0 16 0M2 12h6m8 0h6M12 2v6m0 8v6M12 12v.1',
  assault: 'M4 4l5 1 10 10-4 4L5 9zM14 20l6-6m-3 3 4 4M14 8l3-3 4-1-1 5-3 3M4 14l6 6m-3-3-4 4m2-6 4-4',
  recover: 'M8 3h8v5h5v8h-5v5H8v-5H3V8h5z',
  flag: 'M5 21V4m0 1c4-5 10 3 15-1v10c-5 4-11-4-15 1',
  log: 'M5 3h14v18H5zM9 8h6m-6 4h6m-6 4h4',
  more: 'M5 9l7 7 7-7',
  step: 'M5 4v16l11-8zM20 4v16',
  play: 'M6 4v16l14-8z',
  pause: 'M8 5v14M16 5v14',
  close: 'M5 5l14 14M19 5 5 19',
  back: 'M19 12H5m7-7-7 7 7 7',
  check: 'M4 12l5 5 11-11',
  download: 'M12 2v14m-5-5 5 5 5-5M4 16v5h16v-5',
  map: 'M2 6l7-3 6 3 7-3v15l-7 3-6-3-7 3zM9 3v15m6-12v15',
  pin: 'M12 22S4 14 4 10a8 8 0 1 1 16 0c0 4-8 12-8 12zM15 10a3 3 0 1 1-6 0a3 3 0 1 1 6 0',
  expand: 'M13 4h7v7m0-7-9 9m6 1v6H4V7h6',
}
export function icons() {
  document.querySelectorAll<HTMLElement>('i[data-icon]:empty').forEach((e) => {
    e.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[e.dataset.icon!]}"/></svg>`
  })
}
export const badge = (s: Side) => `<span class="insignia ${s}">${s === 'US' ? '★' : '✚'}</span>`
export type Piece = View['units'][number]
export const art = (u: Piece) => '/assets/counter/' + u.image + (u.status === 'broken' ? '_B.png' : '_F.png')
export const status = (u: Piece) =>
  u.status === 'broken'
    ? '混乱'
    : u.status === 'regroup'
      ? '重组'
      : u.spent
        ? '已行动'
        : u.concealed
          ? '隐匿'
          : '待命'
export async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(
    '/api/' + path,
    body === undefined
      ? {}
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
  )
  const data = await res.json()
  if (!res.ok) throw Error(data.error ?? '请求失败')
  return data
}
let timer: number
export function toast(text: string) {
  $('#toast').textContent = text
  $('#toast').hidden = false
  clearTimeout(timer)
  timer = window.setTimeout(() => ($('#toast').hidden = true), 3500)
}
