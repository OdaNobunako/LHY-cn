import { charts } from '../rulebook/index.ts'

function number(value: string | number) {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw Error('规则表缺少数值')
  return value
}
const stack = charts.stack.rows[0],
  foot = charts.movement.rows[0]
export const stacking = number(stack[1]),
  participants = number(stack[2])
export const movement = {
  act: number(foot[1]),
  react: number(foot[2]),
  minAct: number(foot[4]),
  minReact: number(foot[5]),
}
const conceal = charts.conceal.rows[0]
export const reveal = { open: number(conceal[1]), move: number(conceal[2]), fire: number(conceal[3]) }
export const coordination = charts.coordination.rows[0][0]
export const fireBounds = charts.fire.rows.map(([, min, max]) => ({ min: number(min), max: number(max) }))
const distances = [charts.small, charts.anti].map(
  (chart) => new Map(chart.rows.map(([range, ...cutoffs]) => [range, cutoffs])),
)
export function rangePenalty(type: 'small' | 'anti', range: number, distance: number) {
  const band = distances[type === 'small' ? 0 : 1].get(type === 'small' && range <= 4 ? 4 : range)
  if (!band || distance > range || distance < 1) throw Error('射程或距离无效')
  const i = band.findIndex((upper) => distance <= upper)
  if (i < 0) throw Error('超出射程')
  return i
}

export function terrainRow(name: string, block: boolean, cover: boolean, chartName = name) {
  const row = charts.terrain.rows.find((r) => r[0] === chartName)
  if (!row) throw Error('缺少地形 ' + chartName)
  return { name, mp: number(row[2]), tem: typeof row[6] === 'number' ? row[6] : 0, block, cover }
}
export function minutes(n: number) {
  const row = charts.time.rows.find(([min, max]) => n >= min && n <= max)
  if (!row) throw Error('时间流逝骰点无效')
  return row[2]
}
export function casualtyPoints(diff: number, nationality?: string) {
  // §21.2 The side with excess losses determines the value of each box.
  if (nationality === 'SU' || nationality === 'JP') return diff
  const row = charts.points.rows.find(([d]) => d === Math.abs(diff))
  return row ? row[diff < 0 ? 2 : 1] : diff * 3
}
export function assaultRow(total: number) {
  const row = charts.assault.rows.find(([min, max]) => total >= number(min) && total <= number(max))
  if (!row) throw Error('突击结果越界')
  return {
    defender: row[2] === '防御方',
    extreme: row[0] === -3 || row[0] === 14,
    close: row[0] === 2 || row[0] === 6,
    loser: row[2],
    effect: row[3],
    attempt: row[4],
  }
}
export const smallModifier = (row: number) => number(charts.drms.rows[row][1])
export const recoveryModifier = (row: number) => number(charts.recovery.rows[row][1])
export const avm = (row: number, defense = false) => number(charts.avm.rows[row][defense ? 2 : 1])
