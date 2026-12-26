import { readFileSync } from 'node:fs'

export type UnitFace = {
  file: string
  atv: number | null
  atRange: number | null
  assault: number
  sav: number | null
  range: number | null
  commandRange?: number
  quality: number | null
  armor: number | null
  aev: number | null
  star?: boolean
  canSmall: boolean
  canAntiTank: boolean
}
export type Counter = {
  id: string
  army: 'US' | 'GE' | 'BR' | 'SU'
  guards?: boolean
  kind: string
  model: string
  dummy: boolean
  front: UnitFace
  back: UnitFace | null
}
export const counters: Counter[] = JSON.parse(
  readFileSync(new URL('../../data/units.json', import.meta.url), 'utf8'),
)
const byFile = new Map<string, UnitFace>()
const byId = new Map<string, Counter>()
for (const unit of counters) {
  if (byId.has(unit.id)) throw Error('重复单位 ' + unit.id)
  byId.set(unit.id, unit)
  for (const f of [unit.front, unit.back]) {
    if (!f) continue
    if (
      byFile.has(f.file) ||
      (unit.army === 'SU' && unit.kind === '军官'
        ? !Number.isInteger(f.commandRange) || (f.commandRange ?? 0) < 1
        : f.commandRange !== undefined) ||
      (f.atv === null) !== (f.atRange === null) ||
      (f.sav === null) !== (f.range === null)
    )
      throw Error('单位数据错误 ' + f.file)
    f.canSmall = !unit.dummy && f.sav !== null
    f.canAntiTank = !unit.dummy && f.atv !== null
    byFile.set(f.file, f)
  }
}
export function infantry(id: string): import('../rules/model.ts').Ratings {
  const u = byId.get(id)
  if (!u || u.dummy || !['步兵班', '步兵分队'].includes(u.kind)) throw Error('无效步兵 ' + id)
  const { quality, sav, range, assault: av } = u.front
  if (
    quality === null ||
    sav === null ||
    !(range === 4 || range === 8 || range === 10 || range === 12 || range === 15)
  )
    throw Error('缺少步兵数值 ' + id)
  return { quality, sav, range, av }
}
export function weaponRatings(file: string, kind: string) {
  const f = byFile.get(file)
  if (kind === 'small') {
    if (!f?.canSmall || f.star) throw Error('此算面不适用普通轻武器试算')
    return { sav: f.sav!, range: f.range! }
  }
  if (kind !== 'armor') throw Error('武器试算类型错误')
  if (!f?.canAntiTank) throw Error('未知算面、伪装单位或没有反坦克值，禁止反坦克射击')
  if (f.star) throw Error('带星号的特殊武器须单独裁定')
  return { atv: f.atv!, range: f.atRange! }
}
