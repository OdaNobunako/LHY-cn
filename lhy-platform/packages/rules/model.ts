import type { Modifier, RuleModule, Transaction } from '../engine/core.ts'
import { nextRoll } from '../engine/core.ts'
import type { Hex } from '../engine/hex.ts'

import { casualtyPoints, terrainRow } from './values.ts'
export const LEGACY = 'training-4.3.1'
export const VERSION = 'training-4.3.2'
export type Side = 'US' | 'GE'
export const sides: Side[] = ['US', 'GE']
export const enemy = (p: Side): Side => (p === 'US' ? 'GE' : 'US')
export const nation = { US: '美军', GE: '德军' }
export type Terrain = 'field' | 'road' | 'lined' | 'dense' | 'forest' | 'orchard' | 'wood' | 'stone'
export const terrain: Record<Terrain, ReturnType<typeof terrainRow>> = {
  field: terrainRow('开阔地', false, false, '乡村'),
  road: terrainRow('道路', false, false, '道路 / 铁路'),
  lined: {
    ...terrainRow('林木线道路', false, true, '道路 / 铁路'),
    tem: terrainRow('林木线', false, true).tem,
  },
  dense: terrainRow('茂密森林', true, true, '茂密森林 / 茂密丛林'),
  forest: terrainRow('森林', true, true, '森林 / 丛林'),
  orchard: terrainRow('果园', false, true, '棕榈树林 / 果园 / 灌木'),
  wood: terrainRow('木制建筑', true, true),
  stone: terrainRow('石砌建筑', true, true),
}
export type Ratings = { quality: number; sav: number; range: 4 | 8 | 10 | 12 | 15; av: number }
export type Unit = Ratings & {
  id: string
  name: string
  side: Side
  platoon: number
  hex: Hex
  image: string
  steps: number
  status: 'ready' | 'broken' | 'regroup'
  spent: boolean
  concealed: boolean
}
export type Mission = {
  id: string
  title: string
  revision: number
  sector: number
  description: string
  ground: Record<Hex, Terrain>
  halfHexes?: boolean
  roads?: Partial<Record<Hex, Hex[]>>
  walls?: [Hex, Hex][]
  treeLines?: [Hex, Hex][]
  coveredRoads?: Hex[]
  start: Unit[]
  objectives: Hex[]
  initial: Side
  limit: number
  cdl: number
  maxScore: number
  initiative: Record<Side, number>
  sections: Record<string, Ratings>
}
export type Activity = { unit: string; kind: 'move' | 'fire' | 'recover' | 'assault'; path: Hex[] }
export type Marker = { side: Side; from: Hex; hex: Hex; drm: number; trace: Modifier[] }
export type Clash = { side: Side; hex: Hex; arrows: { unit: string; from: Hex; cycle: number }[] }
export type Phase =
  'initiative' | 'select' | 'act' | 'react' | 'fire' | 'assault' | 'adjust' | 'time' | 'cleanup' | 'end'
export type State = {
  version: string
  mission: Mission
  seed: number
  turn: number
  elapsed: number
  phase: Phase
  active: Side
  actor: Side
  entered?: Partial<Record<Hex, number>>
  control: Record<Hex, Side>
  units: Unit[]
  pending: number[]
  platoons: number[]
  coordinated: boolean
  current: Activity[]
  previous: Activity[]
  passes: number
  cycle: number
  markers: Marker[]
  clashes: Clash[]
  result: null | { winner: Side; reason: string }
}
export type Action = {
  id: string
  label: string
  kind: 'move' | 'fire' | 'assault' | 'recover' | 'pass' | 'activate' | 'coordinate' | 'resolve' | 'finish'
  unit?: string
  hex?: Hex
  path?: Hex[]
  cost?: number
  trace?: Modifier[]
  value?: number
  platoons?: number[]
  mandatory?: boolean
}
export type Module = RuleModule<State, Action>
export type Tx = Transaction<State>
export function die(tx: Tx, side: Side, ref: string, reason: string, modifier = 0) {
  const { seed, value } = nextRoll(tx.state.seed)
  const total = value + modifier
  const suffix = modifier ? ' ' + signed(modifier) + ' = ' + total : ''
  tx.emit(
    'roll',
    ref,
    nation[side] + ' · ' + reason + '  D10 = ' + value + suffix,
    { seed },
    { side, die: value, value: total },
  )
  return value
}
export const signed = (n: number) => (n > 0 ? '+' + n : String(n))
export const at = (s: State, h: Hex, side?: Side) =>
  s.units.filter((u) => u.hex === h && (!side || side === u.side))
// Keep the arrival order of uninterrupted stacks for shared wall protection (4.1.7).
export function arrival(s: State, side: Side, h: Hex): Partial<State> {
  if ((!s.mission.walls?.length && !s.mission.treeLines?.length) || at(s, h, side).length) return {}
  const entered = s.entered ?? {}
  return { entered: { ...entered, [h]: 1 + Math.max(0, ...Object.values(entered).map((n) => n ?? 0)) } }
}
export const troops = (s: State, side: Side) => s.units.filter((u) => u.side === side)
export const assaultValue = (u: Unit) =>
  u.status === 'broken' ? (u.steps === 1 ? 0 : u.quality === 7 || u.av === 3 ? 2 : 1) : u.av
export const strength = (units: Unit[]) => units.reduce((v, u) => v + u.steps, 0)
export function update(s: State, id: string, changes: Partial<Unit>) {
  return s.units.map((u) => (u.id === id ? { ...u, ...changes } : u))
}
export function unit(s: State, id?: string) {
  const u = s.units.find((u) => u.id === id)
  if (!u) throw Error('单位不存在')
  return u
}
export function losses(s: State, side: Side) {
  return strength(s.mission.start.filter((u) => u.side === side)) - strength(troops(s, side))
}
export function score(s: State) {
  const diff = losses(s, 'US') - losses(s, 'GE')
  const cp = casualtyPoints(diff)
  return { diff, cp, total: s.elapsed + cp }
}
