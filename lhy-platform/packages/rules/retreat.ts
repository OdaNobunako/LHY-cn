import type { Scenario, Token } from '../content/scenarios.ts'
import { terrain, enemy } from './model.ts'
import { at, board, fit, tank, center, type State } from './field.ts'

export type Route = {
  path: string[]
  cost: number
  exit?: boolean
  risk?: boolean
  breach?: boolean
  sideExit?: boolean
}
export class RetreatChoice extends Error {
  constructor(unit: string, options: Route[]) {
    super('请选择撤退路线')
    this.unit = unit
    this.options = options
  }
  unit: string
  options: Route[]
}
export const routeId = (r: Route) => 'retreat/' + r.path.join(',') + (r.exit ? '/exit' : '')
// Enumerate complete legal continuations before ranking each next hex (§14.3.3).
export function retreatRoutes(m: Scenario, s: State, u: Token): Route[] {
  if (
    !u.hex ||
    u.fault ||
    u.removed ||
    ['永备工事', 'FP'].includes(u.kind) ||
    (u.kind === '牵引火炮' && !u.carrier)
  )
    return []
  const b = board(m),
    start = u.hex,
    vehicle = tank(u),
    side = u.side,
    foe = enemy(side)
  const edge = (h: string) => b.edge(h, side)
  const he = (h: string) => s.markers.some((k) => k.kind === 'HE' && k.hex === h)
  const enemies = (h: string) => at(s, h, foe).filter((t) => !t.hidden)
  const near = (h: string, prev: string) =>
    !vehicle &&
    !at(s, h, side).some((t) => t !== u && t.steps && !t.broken && !t.fault) &&
    b
      .cell(h)
      .neighbors.some(
        (k) =>
          k !== prev &&
          k !== start &&
          !center(s, k) &&
          !s.assaults.has(k) &&
          enemies(k).some((t) => t.steps && !t.fault && !t.broken),
      )
  const fbe = m.forces[side].fbe,
    ebe = m.forces[foe].fbe
  const xs = b.cells.map((c) => c.x),
    ys = b.cells.map((c) => c.y)
  const left = Math.min(...xs),
    right = Math.max(...xs),
    top = Math.min(...ys),
    bottom = Math.max(...ys)
  const rim = (h: string) => {
    const c = b.cell(h),
      dx = m.board.flat ? 2 : 115,
      dy = m.board.flat ? 115 : 2
    return [
      c.x - left < dx ? 'west' : '',
      right - c.x < dx ? 'east' : '',
      c.y - top < dy ? 'north' : '',
      bottom - c.y < dy ? 'south' : '',
    ].filter(Boolean)
  }
  const rally = u.rallyAt
  const goals = !vehicle && rally ? Object.keys(s.control).filter((k) => s.control[k] === side) : []
  if (rally && !vehicle) {
    if (!enemies(rally).some((t) => t.steps)) goals.push(rally)
    else {
      const others = s.units
        .filter((t) => t.side === side && t.rallyAt && t.rallyAt !== rally && !t.removed)
        .map((t) => t.rallyAt!)
      const min = Math.min(...others.map((k) => b.distance(start, k)))
      goals.push(...others.filter((k) => b.distance(start, k) === min))
    }
  }
  const visit = (r: Route, max: number): Route[] => {
    const n = r.path.length,
      pos = r.path.at(-1) ?? start,
      c = b.cell(pos),
      prior = r.path.at(-2) ?? start
    const wired = n > 0 && s.obstacles[pos] === 'wire'
    const stop =
      n > 0 &&
      !he(pos) &&
      !enemies(pos).length &&
      fit([...at(s, pos, side).filter((t) => t !== u), u]) &&
      (!rally || vehicle || goals.some((k) => b.distance(pos, k) <= 1)) &&
      (vehicle ||
        n >= 2 ||
        wired ||
        terrain[c.ground].cover ||
        s.obstacles[pos] === 'ip' ||
        at(s, pos, side).some(tank) ||
        b.cell(start).walls.includes(pos))
    const result: Route[] = stop ? [r] : []
    if (n >= max || wired || (vehicle && r.cost >= 4)) return result
    const border = rim(pos)
    const tiers: Route[][] = Array.from({ length: 10 }, () => [])
    if ((!rally || vehicle) && border.some((dir) => dir !== ebe)) {
      tiers[vehicle ? 0 : 4].push({ ...r, exit: true, sideExit: !border.includes(fbe), cost: r.cost + 1 })
    }
    for (const h of c.neighbors) {
      if (h === start || r.path.includes(h)) continue
      const dest = b.cell(h),
        occupied = enemies(h),
        danger = near(h, pos),
        road = c.roads.includes(h) && s.obstacles[h] !== 'roadblock' && s.obstacles[pos] !== 'roadblock'
      let tier = 0,
        cost = 1
      if (vehicle) {
        if (s.obstacles[pos] === 'roadblock' && h !== (n ? prior : u.roadEntry)) continue
        if (!road && ['forest', 'dense', 'lined'].includes(dest.ground)) continue
        cost =
          (road
            ? 1
            : (c.trails.includes(h) ? 2 : 1) + Number(c.walls.includes(h) || c.treeLines.includes(h))) +
          Number(s.obstacles[pos] === 'wire')
        if (r.cost + cost > 4) continue
      } else if (rally) {
        if (!goals.some((k) => b.distance(h, k) < b.distance(pos, k))) continue
        tier = occupied.length ? 6 : danger ? 2 : 0
      } else {
        const toward = edge(h) < edge(pos) || (edge(h) === edge(pos) && (!n || edge(prior) !== edge(pos)))
        const around =
          border.length &&
          rim(h).some((k) => border.includes(k)) &&
          b.distance(start, h) > b.distance(start, pos)
        if (!toward && !around) continue
        tier = occupied.length ? 6 : toward ? (danger ? 2 : 0) : 4
      }
      const limit = /河流|沼泽|丛林|城镇建筑|林荫道|下沉道路/.test(dest.name) ? 3 : max
      if (n + 1 > limit) continue
      const next = visit(
        {
          path: [...r.path, h],
          cost: r.cost + cost,
          risk: r.risk || (!u.broken && danger && !dest.name.includes('城镇')),
          breach: r.breach || (!vehicle && occupied.some((t) => t.steps > 0)),
        },
        limit,
      )
      tiers[tier + Number(he(h))].push(...next)
    }
    const valid = tiers.find((t) => t.length)
    if (valid) result.push(...valid)
    return result
  }
  const list = visit({ path: [], cost: 0 }, s.light === 'night' ? 3 : 4)
  const penalty = (r: Route) =>
    Number(!!r.exit) * 100 +
    Number(!!r.risk) * 8 +
    Number(!!r.breach) * 10 +
    Math.abs(r.path.length - 2) -
    Number(terrain[b.cell(r.path.at(-1) ?? start).ground].cover)
  return list.sort((a, b) => penalty(a) - penalty(b))
}
