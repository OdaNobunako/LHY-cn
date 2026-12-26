import { readFileSync } from 'node:fs'
export type Mark = {
  id: string
  army: string
  branch: string
  kind: string
  category: string
  label: string
  caliber: string | null
  drm: number | null
  flank: boolean
  rule: string | null
  front: string
  back: string | null
}
export const marks: Mark[] = JSON.parse(
  readFileSync(new URL('../../data/marks.json', import.meta.url), 'utf8'),
)
const byId = new Map(marks.map((m) => [m.id, m]))
export function fireMark(kind: 'SADRM' | 'ATDRM' | 'MDRM', drm: number, flank = false) {
  const mark = byId.get('Mkr_' + kind + '.' + drm + (flank ? 'e' : ''))
  if (!mark) throw Error('缺少火力修正标记')
  return mark.front
}
export function assaultMark(side: string, arrow = false) {
  const mark = byId.get(side + '.Assault')
  const file = arrow ? mark?.back : mark?.front
  if (!file) throw Error('缺少突击标记 ' + side)
  return file
}
