import type { TableView } from './table.ts'
import type { Scenario, Token } from '../content/scenarios.ts'
import { board, fit, group, foot, officer, soviet, tank } from '../rules/field.ts'
import { terrain, type Side } from '../rules/model.ts'
import type { Order } from '../rules/orders.ts'

export type Opponent = { side: Side; plan: number; games: number }
export const plans = ['均衡', '重视掩护', '加强压制', '快速机动']
export function selectPlan(results: { plan: number; reward: number }[]) {
  // Upper confidence bound balances exploitation with periodic exploration.
  const scores = plans.map((_, i) => {
    const samples = results.filter((x) => x.plan === i)
    return samples.length
      ? samples.reduce((n, x) => n + x.reward, 0) / samples.length +
          Math.sqrt((2 * Math.log(results.length + 1)) / samples.length)
      : Infinity
  })
  return scores.indexOf(Math.max(...scores))
}
const support = (u: Token) => !foot(u) && !tank(u)
export function decide(m: Scenario, v: TableView, plan: number): string {
  const a = v.auto!,
    side = v.seat,
    attack = side === m.attacker,
    b = board(m),
    d = b.distance
  if (a.aid) return a.orders[0].id
  if (a.retreat) return a.retreat.options[0].id
  if (a.activation?.company && !a.groups.length)
    return a.orders.find((o) => o.kind === 'coordinate')?.id ?? 'platoon/' + a.activation.platoons[0]
  const own = v.units.filter((u) => u.side === side),
    friends = own.filter((u) => u.hex),
    foes = v.units.filter((u) => u.side !== side && u.hex)
  // Count friendly surviving steps once, including assaults committed to this hex.
  const targetSteps = 4
  const remaining = (u: Token) => Math.max(0, u.steps - u.loss)
  function projected(h: string, ids: string[]) {
    return own.reduce(
      (sum, t) => sum + (t.hex === h || a.charges[t.id] === h || ids.includes(t.id) ? remaining(t) : 0),
      0,
    )
  }
  function crowding(h: string, u: Token) {
    if (!remaining(u)) return 0
    const total = projected(h, [u.id])
    const excess = Math.max(0, total - targetSteps)
    const relief = u.hex ? Math.min(remaining(u), Math.max(0, projected(u.hex, []) - targetSteps)) : 0
    return excess * 155 + (total - remaining(u)) * 3 - relief * 18
  }
  const troops = own.filter(foot),
    infantry = friends.filter(foot)
  const goals = b.cells
    .filter((c) => c.points || c.church)
    .sort((x, y) => Number(!!y.church) - Number(!!x.church) || y.points - x.points)
  const open = goals.filter((c) => v.score.control[c.key] !== side)
  const main = (attack ? open[0] : undefined) ?? goals[0]
  const other = open.find((c) => d(c.key, main.key) >= 3)
  const nearest = (h: string, list: Token[]) => Math.min(30, ...list.map((t) => d(h, t.hex!)))
  const objective = (h: string) => Math.min(30, ...goals.map((c) => d(h, c.key)))
  const cover = (h: string) => terrain[b.cell(h).ground].cover || a.obstacles[h] === 'ip'
  const exposed = (h: string) =>
    foes.filter(
      (t) =>
        !t.broken &&
        !t.spent &&
        d(h, t.hex!) <= 4 &&
        !a.markers.some((k) => k.hex === t.hex) &&
        b.los({ ...a, units: v.units }, t.hex!, h).clear,
    ).length
  const aim = (u: Token) => (other && troops.indexOf(u) % 4 === 3 ? other.key : main.key)
  const caution = plan === 1 ? 1.5 : 1,
    pace = plan === 3 ? 1.4 : 1
  function cohesion(u: Token, h: string) {
    const peers = infantry.filter((t) => t !== u),
      n = nearest(h, peers)
    const command = nearest(
      h,
      friends.filter((t) => officer(t) && !t.broken),
    )
    const mates = peers.filter((t) => group(t) === group(u))
    const triangle = mates.filter((t) => d(h, t.hex!) === 1).length
    return (
      (officer(u) && mates.length
        ? nearest(h, mates) === 0
          ? 58
          : -20
        : support(u)
          ? n === 0
            ? 48
            : -15 - n
          : tank(u) && peers.length
            ? n <= 1
              ? 15
              : -8 * n
            : n === 0
              ? -24
              : n <= 2
                ? 8
                : 0) +
      (attack && foot(u) ? triangle * 6 : 0) -
      (soviet(u) && !officer(u) && command < 30 && command > 1 ? 40 : 0)
    )
  }
  if (v.setup) {
    if (m.objective.type === 'clearVillage' && !v.fort) {
      const forts = m.objective.forts
      return (
        'fort/' + forts[(plan + own.reduce((n, u) => n + u.id.charCodeAt(u.id.length - 1), 0)) % forts.length]
      )
    }
    const u = [...own].sort((x, y) => Number(!foot(x)) - Number(!foot(y))).find((t) => !t.hex)
    if (!u) return a.ipOptions.find((o) => !o.placed)?.id ?? 'ready'
    const zone = b.cells.filter((c) => c.zone === side && !c.excluded)
    const front = Math.max(...zone.map((c) => b.edge(c.key, side)))
    const rear = Math.min(...zone.map((c) => b.edge(c.key, side)))
    const index = troops.indexOf(u)
    const line = index === 0 ? 1 : index === troops.length - 1 ? 3 : 2
    const value = (h: string) => {
      const depth = (front - b.edge(h, side)) / Math.max(1, front - rear)
      return (
        cohesion(u, h) -
        crowding(h, u) +
        Number(cover(h)) * 7 * caution -
        12 * friends.filter((t) => t.hex === h && support(t) === support(u)).length +
        (attack
          ? -5 * d(h, aim(u))
          : line === 3
            ? -10 * objective(h)
            : -45 * Math.abs(depth - (line === 1 ? 0 : 0.35)) - 2 * objective(h))
      )
    }
    const options = zone.filter((c) => fit([...friends.filter((t) => t.hex === c.key), u]))
    const best = options.map((c) => ({ h: c.key, n: value(c.key) })).sort((x, y) => y.n - x.n)[0]
    return 'place/' + u.id + '/' + best.h
  }
  const priority: Record<string, number> = {
    coordinate: 300,
    recover: 210,
    clearRoad: 100,
    stay: 3,
    pass: 2,
    release: 3,
    stop: 1,
    resolve: 10,
  }
  const lines = infantry.map((t) => b.edge(t.hex!, side)).sort((x, y) => x - y)
  const middle = lines[Math.floor(lines.length / 2)] ?? 0
  const pressure = (h: string) => foes.filter((t) => !t.broken && d(h, t.hex!) <= 3)
  const collapse = own.filter((t) => t.broken || t.regroup).length >= Math.max(2, own.length / 3)
  function value(o: Order) {
    const h = o.hex!,
      u = own.find((t) => t.id === o.unit),
      kind = o.kind
    if (kind === 'commit') return 1000
    if (kind === 'advance') return open.some((c) => c.key === h) ? 90 : attack ? 10 : 0
    if (kind === 'extend' || kind === 'HE') return foes.some((t) => t.hex === h && !tank(t)) ? 130 : 0
    if (!u || !h) return priority[kind] ?? -1
    const from = u.hex,
      depth = from ? b.edge(from, side) : 0
    const rear = support(u) || troops.indexOf(u) % 4 === 2
    const scout = depth > middle + 100 || (troops.indexOf(u) === 0 && depth > middle)
    const nearby = from ? pressure(from) : []
    const flank = nearby.some((t) => nearby.some((q) => d(t.hex!, q.hex!) >= 4))
    const retreat =
      !attack &&
      from &&
      objective(from) > 1 &&
      ((scout && (nearby.length || a.markers.some((k) => k.hex === from))) ||
        collapse ||
        flank ||
        nearby.length > (plan === 3 ? 1 : 2) * infantry.filter((t) => d(from, t.hex!) <= 2).length)
    if (kind === 'anti' || kind === 'small') {
      const critical = kind === 'anti' || objective(h) === 0 || Object.values(a.charges).includes(from!)
      return (
        (critical ? 110 : attack && !rear ? 35 : 80) +
        (o.drm ?? 0) * 5 +
        Number(plan === 2) * 16 +
        (nearest(h, infantry) <= 3 ? 15 : 0) -
        (critical ? 6 : 70) * a.markers.filter((k) => k.hex === h).length
      )
    }
    if (kind === 'assault') {
      const q = a.intents[o.id]
      const mod = q && 'drm' in q ? q.drm : 0
      return (
        (attack ? 65 : 30) +
        mod * 14 +
        (q && 'parts' in q && q.parts.夹击 ? 40 : 0) +
        Number(objective(h) === 0) * 25
      )
    }
    if (!['move', 'enter', 'withdraw', 'reverse'].includes(kind)) return priority[kind] ?? -1
    if (kind === 'withdraw' && !retreat) return -10
    const safety = (Number(cover(h)) * 12 - 8 * exposed(h) * (cover(h) ? 0.4 : 1)) * caution
    const links = cohesion(u, h)
    if (!from) return 150 + links + safety - 5 * d(h, aim(u))
    if (!attack) {
      if (retreat && b.edge(h, side) < depth)
        return (
          160 +
          links +
          safety -
          (scout && !collapse && !flank ? Math.abs(b.edge(h, side) - middle) / 8 : 9 * objective(h)) +
          Math.min(3, nearest(h, foes)) * 5
        )
      if (objective(from) === 0 && !support(u)) return -50
      if (!open.length && !retreat && depth <= middle && b.edge(h, side) > middle + 100) return -30
      return (
        links +
        safety -
        25 +
        8 * pace * (objective(from) - objective(h)) +
        (open.some((c) => c.key === h) ? 90 : 0)
      )
    }
    const gain = d(from, aim(u)) - d(h, aim(u))
    const wrap = foes.some(
      (t) =>
        d(h, t.hex!) === 1 && infantry.some((p) => p !== u && d(p.hex!, t.hex!) === 1 && d(h, p.hex!) > 1),
    )
    return (
      28 +
      links +
      safety +
      gain * 15 * pace +
      Number(wrap) * 22 -
      Number(rear) * 10 +
      Number(open.some((c) => c.key === h)) * 55
    )
  }
  function destination(o: Order) {
    if (['haltFire', 'latw', 'relocate'].includes(o.kind)) return o.path?.[0]
    if (['move', 'enter', 'withdraw', 'reverse', 'advance', 'assault', 'bypass', 'overrun'].includes(o.kind))
      return o.hex
  }
  const ranked = a.orders
    .filter((o) => !o.escortOnly)
    .map((o) => {
      const h = destination(o)
      const unit = h && own.find((t) => t.id === o.unit)
      return { o, n: value(o) - (h && unit ? crowding(h, unit) : 0) }
    })
    .sort((x, y) => y.n - x.n)
  const best = ranked[0].o
  const batch = a.batches[best.id]
  return batch &&
    batch.id.length <= 100 &&
    projected(best.hex!, batch.members) <= targetSteps &&
    batch.members.filter((id) => own.some((t) => t.id === id && foot(t))).length === 1
    ? batch.id
    : best.id
}
