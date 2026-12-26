import { fireBounds, stacking } from './values.ts'
import { engine } from '../engine/core.ts'
import { cells, distance } from '../engine/hex.ts'
import { at, strength, type Action, type State } from './model.ts'
import { command, maneuvers, resolution, setup } from './turn.ts'

export function invariant(s: State) {
  const ids = new Set()
  for (const u of s.units) {
    if (!cells.has(u.hex) || !s.mission.ground[u.hex] || ids.has(u.id) || ![1, 2].includes(u.steps))
      throw Error('单位位置、编号或兵力非法')
    ids.add(u.id)
    if (strength(at(s, u.hex, u.side)) > stacking) throw Error('超出堆叠上限')
    if (at(s, u.hex).some((t) => t.side !== u.side) && !s.clashes.some((c) => c.hex === u.hex))
      throw Error('非突击格混合堆叠')
  }
  if (s.markers.some((m) => m.drm < fireBounds[0].min || m.drm > fireBounds[0].max))
    throw Error('火力标记越界')
  if ((s.phase === 'end') !== !!s.result) throw Error('终局异常')
  if (s.phase !== 'react' && s.active !== s.actor) throw Error('行动权错误')
  if (s.phase === 'assault' && !s.clashes.length) throw Error('无待结算突击')
}
export const rules = engine<State, Action>([command, maneuvers, resolution], invariant)
export { setup }

// A transparent test driver. Only ranks legal moves, never reads seed or upcoming dice.
export function suggest(s: State, actions: Action[]) {
  const legal = actions.some((a) => a.mandatory) ? actions.filter((a) => a.mandatory) : actions
  const goals = s.mission.objectives.filter((h) => s.control[h] !== 'US')
  function utility(a: Action) {
    if (a.kind === 'coordinate') return 150
    if (a.kind === 'recover') return 120
    if (a.kind === 'pass') return 0
    if (!a.unit || !a.hex) return 10
    const u = s.units.find((v) => v.id === a.unit)
    if (!u) return -1
    const h = a.hex
    const targets = s.actor === 'US' && goals.length ? goals : s.mission.objectives
    const metric = (cell: typeof h) => Math.min(...targets.map((o) => distance(cell, o)))
    if (a.kind === 'assault') return s.mission.objectives.includes(h) ? 110 : 55
    if (a.kind === 'fire') {
      // Prefer one covering shot while the rest of the platoon advances.
      const cover = s.phase === 'act' && !s.current.some((t) => t.kind === 'fire') ? 28 : 0
      return 42 + cover + (a.value ?? 0) * 4 + (s.mission.objectives.includes(h) ? 15 : 0)
    }
    const gain = metric(u.hex) - metric(h)
    if (gain <= 0 || s.mission.objectives.includes(u.hex)) return -1
    if (s.actor === 'GE' && at(s, h, 'GE').length) return 5
    return (metric(h) === 0 ? 95 : s.actor === 'US' ? 46 : 20) + gain * 4 - at(s, h).length * 6
  }
  return legal.slice().sort((a, b) => utility(b) - utility(a))[0]
}
