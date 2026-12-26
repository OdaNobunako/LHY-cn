import type { Scenario, Token } from '../content/scenarios.ts'
import { terrain, enemy } from './model.ts'
import {
  alive,
  at,
  attached,
  board,
  center,
  fit,
  inCommand,
  stats,
  foot,
  group,
  leader,
  officer,
  soviet,
  tank,
  type State,
} from './field.ts'
import { specialFire, driveThrough } from './maneuver.ts'
import { pool, riders, loadable } from './special.ts'
import { shot } from './effects.ts'

export type Order = {
  escortOnly?: boolean
  label?: string
  members?: string[]
  parts?: Record<string, number>
  mandatory?: boolean
  via?: string
  second?: { parts?: Record<string, number>; hex: string; target: string; drm: number; flank?: boolean }
  id: string
  kind: string
  unit?: string
  hex?: string
  path?: string[]
  target?: string
  cost?: number
  drm?: number
  flank?: boolean
}
function order(kind: string, u?: Token, hex?: string, extra: Partial<Order> = {}): Order {
  return { kind, id: [kind, u?.id, hex, extra.target].filter(Boolean).join('/'), unit: u?.id, hex, ...extra }
}
export function formation(m: Scenario, s: State, u: Token) {
  if (!attached(u)) return group(u)
  const list = m.forces[u.side].platoons
  const near = u.hex && at(s, u.hex, u.side).find((v) => foot(v) || officer(v))
  return near ? group(near) : (list[0] ?? group(u))
}
export function remaining(m: Scenario, s: State) {
  const all = s.units.filter((u) => u.side === s.initiative && !u.removed)
  const groups = [...new Set(all.filter((u) => !attached(u) && !(soviet(u) && officer(u))).map(group))]
  if (!groups.length && all.length) groups.push(formation(m, s, all[0]))
  return groups.filter((g) => !s.done.includes(g))
}
function commanded(s: State, g: string) {
  return alive(s, s.initiative).some(
    (u) => (tank(u) || officer(u)) && (group(u) === g || (soviet(u) && g.startsWith(group(u) + '.'))),
  )
}

export const companyOf = (g: string) => g.slice(0, g.lastIndexOf('.'))
const armorGroup = (s: State, g: string) => s.units.some((u) => group(u) === g && tank(u))
export function activation(m: Scenario, s: State) {
  if (s.phase !== 'act' || s.setup || s.result || s.pendingRetreat) return
  const left = remaining(m, s)
  const heroes = left.filter((g) => s.units.some((u) => group(u) === g && u.heroic && !u.spent && !u.removed))
  const companies = [...new Set((heroes.length ? heroes : left).map(companyOf))]
  const company = s.company ?? (s.groups.length ? companyOf(s.groups[0]) : undefined)
  const platoons = (heroes.length ? heroes : left).filter((g) => !company || companyOf(g) === company)
  const partner = (g: string) =>
    left.filter(
      (t) =>
        t !== g &&
        commanded(s, g) &&
        commanded(s, t) &&
        (companyOf(g) === companyOf(t) || armorGroup(s, g) !== armorGroup(s, t)),
    )
  const joint = s.joint && s.groups.length === 1 && !s.current.length ? partner(s.groups[0]) : []
  const coordinate = s.joint === undefined && !s.groups.length && platoons.some((g) => partner(g).length > 0)
  return { company, companies, platoons, joint, coordinate, heroes }
}
export function choices(m: Scenario, s: State, u: Token) {
  if (s.phase === 'react') return !!u.hex || m.forces[u.side].deployment.mode === 'entry'
  const g = formation(m, s, u)
  if (s.done.includes(g) && !attached(u)) return false
  if (
    s.company &&
    !s.groups.length &&
    companyOf(g) !== s.company &&
    !attached(u) &&
    !(soviet(u) && officer(u))
  )
    return false
  if (s.groups.length === 0) return remaining(m, s).includes(g) || (soviet(u) && officer(u)) || attached(u)
  if (s.groups.includes(g) || attached(u) || (soviet(u) && officer(u))) return true
  if (
    !s.explicitPlatoon &&
    s.joint &&
    s.groups.length === 1 &&
    [g, ...s.groups].every((p) => commanded(s, p))
  )
    return true
  return (
    !!u.hex &&
    !officer(u) &&
    (!s.company || tank(u) || s.company === companyOf(g)) &&
    at(s, u.hex, u.side).some((v) => foot(v) && s.groups.includes(group(v))) &&
    leader(s, u)?.hex !== u.hex
  )
}
function routes(
  m: Scenario,
  s: State,
  u: Token,
  withdraw = false,
  reverse = false,
  prefix?: string[],
  escort = false,
) {
  const b = board(m),
    start = u.hex!,
    vehicle = tank(u),
    react = s.phase === 'react'
  const night = !!start && b.dark(s, start, 3)
  const budget = withdraw
    ? 4
    : vehicle
      ? (night ? (react ? 2 : 3) : reverse ? 3 : react ? 4 : 5) -
        Number(!u.moving) -
        Number(s.obstacles[start] === 'wire')
      : (react ? 2 : 3) - Number(night && !soviet(u) && !u.heroic)
  const min = vehicle || withdraw ? 0 : react ? 1 : 2
  const paths = new Map<string, { path: string[]; cost: number }>()
  const roadCosts = new Map<string, number>()
  const queue = start ? [{ hex: start, bonus: !withdraw && !night, cost: 0, path: [] as string[] }] : []
  const foes = alive(s, enemy(u.side)).filter((v) => !v.hidden)
  // §20.7h-i. The first on-board hex also costs MP. Route from every legal
  // edge hex together so one destination cannot produce duplicate commands.
  if (!start) {
    if (m.forces[u.side].deployment.mode !== 'entry') return []
    for (const c of b.cells) {
      if (prefix?.length && prefix[0] !== c.key) continue
      if (
        c.zone !== u.side ||
        center(s, c.key) ||
        foes.some((v) => v.hex === c.key) ||
        !fit([...at(s, c.key, u.side), u])
      )
        continue
      const entry = { cost: terrain[c.ground].mp, path: [c.key] }
      paths.set(c.key, entry)
      if (s.obstacles[c.key] !== 'wire')
        queue.push({
          hex: c.key,
          bonus:
            !withdraw &&
            c.roads.length > 0 &&
            !b.dark(s, c.key) &&
            foes.every((v) => b.distance(c.key, v.hex!) > 2),
          ...entry,
        })
    }
  }
  const command =
    (withdraw || vehicle) && u.isolated && soviet(u)
      ? b.cells.filter(
          (c) =>
            !c.excluded &&
            inCommand(m, s, u, c.key) &&
            !center(s, c.key) &&
            fit([...at(s, c.key, u.side).filter((t) => t !== u), u]) &&
            !foes.some((v) => v.hex === c.key),
        )
      : []
  const distanceToCommand = (h: string) => Math.min(...command.map((c) => b.distance(h, c.key)))
  const proximity = (h: string) => Math.min(...foes.map((v) => b.distance(h, v.hex!)))
  while (queue.length) {
    const { hex, cost, path, bonus } = queue.shift()!
    const source = b.cell(hex)
    for (const k of source.neighbors) {
      if (prefix && path.length < prefix.length && prefix[path.length] !== k) continue
      if (k === start || path.includes(k)) continue
      if (vehicle && s.obstacles[hex] === 'roadblock' && k !== u.roadEntry) continue
      const c = b.cell(k),
        road = source.roads.includes(k) && s.obstacles[k] !== 'roadblock' && s.obstacles[hex] !== 'roadblock',
        trail = source.trails.includes(k)
      const friends = at(s, k, u.side)
      const targets = foes.filter((v) => v.hex === k)
      const closed = center(s, k) && !vehicle
      if (!vehicle && s.wireTried.includes(hex) && b.edge(k, u.side) > b.edge(hex, u.side)) continue
      if (u.rallyAt && b.distance(k, u.rallyAt) >= b.distance(hex, u.rallyAt)) continue
      if (withdraw || (vehicle && u.isolated && soviet(u))) {
        if (targets.length) continue
        const route = [start, ...path, k]
        if (
          !route.slice(1).every((p, i) => b.edge(p, u.side) < b.edge(route[i], u.side)) &&
          !(
            command.length &&
            route.slice(1).every((p, i) => distanceToCommand(p) < distanceToCommand(route[i]))
          )
        )
          continue
        if (
          route.length > 4 &&
          (night || route.slice(1).some((p) => ['stone', 'wood'].includes(b.cell(p).ground)))
        )
          continue
      }
      if (closed || (u.heroic && proximity(k) >= proximity(hex))) continue
      const step =
        withdraw || road
          ? 1
          : vehicle
            ? (trail ? 2 : c.ground === 'dense' ? 4 : c.ground === 'forest' ? 3 : 1) +
              Number(source.walls.includes(k) || source.treeLines.includes(k))
            : terrain[c.ground].mp
      const next = cost + step + Number(!vehicle && s.obstacles[k] === 'roadblock')
      const connected = bonus && road && !b.dark(s, k) && proximity(k) > 2
      const allowance = budget + Number(connected)
      if (next > allowance && path.length >= min) continue
      if (targets.length) {
        if (
          withdraw ||
          reverse ||
          (u.isolated && !u.heroic) ||
          u.regroup ||
          path.length > (vehicle ? 2 : u.heroic ? 4 : 1) ||
          !start ||
          path.length + 1 !== b.distance(start, k) ||
          u.broken ||
          (!escort && u.kind === '机枪') ||
          (soviet(u) && officer(u)) ||
          (vehicle && riders(s, u).length) ||
          (!escort && !foot(u) && !tank(u) && !friends.some((v) => foot(v) && group(v) === group(u)))
        )
          continue
        if (targets.some((t) => s.charges[t.id])) continue
        const pending = alive(s, u.side).filter((v) => s.charges[v.id] === k)
        if (!fit([...friends, ...pending, u])) continue
      } else if (!fit([...friends, u])) continue
      const best = paths.get(k)?.cost ?? Infinity
      if (connected) {
        if ((roadCosts.get(k) ?? Infinity) <= next) continue
        roadCosts.set(k, next)
      } else if (best <= next) continue
      const route = { path: [...path, k], cost: next }
      if (next <= best) paths.set(k, route)
      if (!targets.length && s.obstacles[k] !== 'wire' && (next < allowance || route.path.length < min))
        queue.push({ hex: k, bonus: connected, ...route })
    }
  }
  return [...paths].map(([k, r]) =>
    order(
      foes.some((v) => v.hex === k)
        ? 'assault'
        : withdraw
          ? 'withdraw'
          : reverse
            ? 'reverse'
            : !start
              ? 'enter'
              : 'move',
      u,
      k,
      r,
    ),
  )
}
export function orders(m: Scenario, s: State, prefix?: string[], escorts = false): Order[] {
  if (s.result || s.setup) return []
  const b = board(m),
    side = s.seat,
    react = s.phase === 'react',
    out: Order[] = []
  if (s.phase === 'fire' || s.phase === 'time') return [order(s.phase)]
  if (s.phase === 'advance') {
    const a = s.advance!
    for (const u of at(s, a.from, a.side).filter((u) => !s.advanced.includes(u.id) && !u.broken && !u.fault))
      for (const h of b.cell(a.from).neighbors) {
        if (tank(u) && s.obstacles[a.from] === 'roadblock' && u.roadEntry !== h) continue
        const contest = at(s, h, enemy(a.side)).length > 0
        if (contest && ((!tank(u) && !foot(u)) || u.regroup || u.isolated)) continue
        if (fit([...at(s, h, a.side), u])) out.push(order('advance', u, h))
      }
    return [...out, order('stay')]
  }
  if (s.selection) {
    const { hex, picks } = s.selection
    const list = at(s, hex, side)
    const ids = picks[side]!
    const options: Order[] = []
    if (ids.length)
      options.push({
        kind: 'commit',
        id: 'commit/' + hex,
        label:
          '确认参战 · ' +
          hex +
          ' · ' +
          ids.length +
          ' 个单位' +
          ' · ' +
          list.filter((u) => ids.includes(u.id) && !tank(u)).reduce((n, u) => n + u.steps - u.loss, 0) +
          '/4 步',
      })
    for (const u of list) {
      const on = ids.includes(u.id)
      const members = on ? ids.filter((id) => id !== u.id) : [...ids, u.id]
      if (
        fit(
          list.filter((t) => members.includes(t.id)),
          true,
        )
      )
        options.push({
          kind: 'select',
          id: 'select/' + u.id,
          members,
          label: (on ? '✓ 移出 ' : '＋ 加入 ') + u.id + ' · ' + u.kind + ' · 突击 ' + stats(u).assault,
        })
    }
    return options
  }
  if (s.phase === 'assault') return [...s.assaults.keys()].map((h) => order('resolve', undefined, h))
  if (s.phase === 'adjust') {
    const battery = s.batteries[side]!
    const u = at(s, battery.origin!, side).find((v) => !tank(v) && !v.broken && !v.regroup)
    if (u)
      for (const c of b.cells)
        if (
          b.distance(c.key, battery.target!) <= 2 &&
          b.los(s, u.hex!, c.key).clear &&
          !at(s, c.key, side).some((v) => !tank(v))
        )
          out.push(order('extend', u, c.key))
    return [...out, order('release')]
  }
  if (!react && s.company && !s.groups.length) {
    const a = activation(m, s)!
    return [
      ...(a.coordinate ? [order('coordinate')] : []),
      ...a.platoons.map((g) => ({ kind: 'platoon', id: 'platoon/' + g, label: g })),
    ]
  }
  const eligible = s.units.filter(
    (u) =>
      u.side === side &&
      !u.removed &&
      (!u.spent || (react && u.watch)) &&
      choices(m, s, u) &&
      (!u.hex ||
        !s.assaults.has(u.hex) ||
        (react && s.assaults.get(u.hex) !== side && s.last.some((e) => e.path.includes(u.hex!)))),
  )
  const brave = eligible.find((u) => u.heroic)
  let forced = false
  if (
    !react &&
    !s.groups.length &&
    s.joint === undefined &&
    remaining(m, s).filter((g) => commanded(s, g)).length > 1
  )
    out.push(order('coordinate'))
  for (const u of eligible) {
    if (brave && brave !== u) continue
    if (!u.hex) {
      out.push(...routes(m, s, u, false, false, prefix))
      continue
    }
    const from = u.hex
    const inAssault = s.assaults.has(from)
    const pending = Object.values(s.charges).includes(from)
    const full =
      !react ||
      s.last.some((e) =>
        e.path.some((h) => {
          const ray = b.los(s, from, h)
          return (
            ray.clear &&
            (!ray.coveredRoad ||
              b.distance(from, h) <= (s.units.some((t) => t.id === e.id && tank(t)) ? 6 : 4))
          )
        }),
      )
    const lead = leader(s, u)
    const restricted =
      !!lead &&
      (lead.hex === from ||
        (!tank(u) &&
          b.distance(lead.hex!, from) <= 1 &&
          (soviet(u) ||
            (!terrain[b.cell(from).ground].cover && !terrain[b.cell(lead.hex!).ground].cover) ||
            b.cell(from).roads.includes(lead.hex!))))
    if (u.carrier) {
      out.push(order('unload', u))
      continue
    }
    const pinned = !tank(u) && center(s, from)
    const must = !!(
      u.heroic ||
      u.fault ||
      (!react &&
        (u.moving ||
          (tank(u) &&
            alive(s, enemy(side)).some(
              (v) => !v.hidden && !v.concealed && tank(v) && b.los(s, v.hex!, from).clear,
            )))) ||
      ((u.broken || u.regroup) && b.seen(s, from, enemy(side)))
    )
    const before = out.length
    if (
      !react &&
      !must &&
      !tank(u) &&
      m.id !== 'T01' &&
      !attached(u) &&
      !officer(u) &&
      !leader(s, u) &&
      s.units.some((v) => v.side === side && officer(v) && v.removed && (soviet(u) || group(v) === group(u)))
    )
      continue
    if (
      s.light === 'night' &&
      !(side in s.illumination) &&
      !pinned &&
      !tank(u) &&
      !u.broken &&
      !u.regroup &&
      !u.heroic
    ) {
      const visible = alive(s, enemy(side)).filter((t) => !t.hidden)
      for (const c of b.cells)
        if (b.distance(from, c.key) <= 4 && visible.some((t) => b.distance(t.hex!, c.key) <= 1))
          out.push(order('flare', u, c.key))
    }
    if (
      !pinned &&
      s.batteries[side]?.state === 'ready' &&
      !tank(u) &&
      !u.isolated &&
      !u.broken &&
      !u.regroup &&
      !u.heroic &&
      (u.steps || officer(u))
    ) {
      for (const c of b.cells) {
        if (inAssault && (!officer(u) || c.key !== from)) continue
        const ray = b.los(s, from, c.key)
        if (
          !ray.clear ||
          (ray.coveredRoad && b.distance(from, c.key) > 4) ||
          (!inAssault && at(s, c.key, side).some((v) => !tank(v)))
        )
          continue
        for (const ammo of ['HE', 'SMK']) out.push(order(ammo, u, c.key))
      }
    }
    if (!tank(u) && !u.heroic && !inAssault) out.push(...routes(m, s, u, true, false, prefix))
    if (u.fault && !full && !restricted && react && side !== s.initiative) out.push(order('recover', u))
    if ((full || restricted) && !pinned) {
      if (!inAssault && (u.broken || u.regroup || u.fault)) out.push(order('recover', u))
      if (u.broken && !inAssault && !pending)
        for (const h of b.cell(from).neighbors) {
          if (
            terrain[b.cell(h).ground].cover &&
            !center(s, h) &&
            fit([...at(s, h, side), u]) &&
            !alive(s, enemy(side)).some((t) => !t.hidden && b.distance(h, t.hex!) <= 1)
          )
            out.push(order('move', u, h, { path: [h] }))
        }
      if (
        !u.broken &&
        !u.fault &&
        (!u.isolated || (tank(u) && soviet(u))) &&
        !u.regroup &&
        !u.watch &&
        ((!inAssault && !pending) || tank(u))
      ) {
        if (
          !react &&
          !inAssault &&
          !pending &&
          !u.moving &&
          !u.heroic &&
          (tank(u) || u.kind === '步兵班') &&
          s.obstacles[from] === 'roadblock'
        )
          out.push(order('clearRoad', u))
        if (!tank(u) && !u.heroic)
          for (const t of at(s, from, side))
            if (loadable(s, u, t)) out.push(order('load', u, from, { target: t.id }))
        if (
          foot(u) &&
          !soviet(u) &&
          u.steps === 2 &&
          !u.loss &&
          !u.heroic &&
          !s.units.some((v) => v.split && !v.merged && group(u) === group(v)) &&
          pool(s, u).length >= 2
        )
          out.push(order('split', u))
        out.push(...routes(m, s, u, false, false, prefix))
        if (
          escorts &&
          !tank(u) &&
          !foot(u) &&
          !(officer(u) && soviet(u)) &&
          ['军官', '机枪', '轻型反坦克武器', '火焰喷射器'].includes(u.kind)
        ) {
          for (const o of routes(m, s, u, false, false, prefix, true))
            if (o.kind === 'assault' && !out.some((t) => t.id === o.id)) out.push({ ...o, escortOnly: true })
        }
        if (tank(u)) {
          out.push(...routes(m, s, u, false, true, prefix))
          if (!inAssault && !pending && !u.isolated) out.push(...driveThrough(m, s, u))
          if (u.moving) {
            out.push(order('stop', u))
            if (!react) out.push(order('watch', u))
          }
        }
      }
      if (full && !u.heroic && !u.fault && !u.broken && !u.splitFired) {
        const incoming = alive(s, enemy(side)).filter((t) => t.hex === from || s.charges[t.id] === from)
        const targets = alive(s, enemy(side)).filter((v) => {
          if (v.hidden || (react && !s.last.some((e) => e.id === v.id))) return false
          if (!inAssault && !pending) return true
          if (inAssault && !tank(u) && incoming.some(foot)) return false
          if (tank(v)) return !incoming.some(tank) || incoming.includes(v)
          return !tank(u) && b.distance(from, v.hex!) === 1
        })
        const done = new Set<string>()
        for (const v of targets) {
          if (!tank(v) && done.has(v.hex!)) continue
          const q = shot(m, s, u, v, Number(!!u.moving))
          if (q) {
            if (!tank(v)) done.add(v.hex!)
            const kind = tank(v) ? 'anti' : 'small'
            out.push(order(kind, u, v.hex!, { ...q, target: v.id }))
            if (tank(u) && !u.moving && !u.watch && q.drm > -4) {
              const shifted = shot(m, s, u, v, 1)
              if (shifted)
                out.push(order(tank(v) ? 'shiftAT' : 'shift', u, v.hex!, { ...shifted, target: v.id }))
            }
          }
        }
        const options = out.slice(before)
        if (!inAssault && !pending) out.push(...specialFire(m, s, u, targets, options, options))
      }
    }
    if (
      must &&
      out.length > before &&
      (react
        ? (full || u.fault || u.heroic) && side !== s.initiative
        : s.groups.length > 0 || formation(m, s, u) === remaining(m, s)[0])
    ) {
      forced = true
      for (const o of out.slice(before)) o.mandatory = true
    }
  }
  if (react && s.passed && !s.current.length)
    for (const [id, h] of Object.entries(s.charges)) {
      const unit = eligible.find((u) => u.id === id) ?? s.units.find((t) => t.id === id)
      if (unit?.side === side && !unit.heroic) out.push(order('feint', unit, h))
    }
  if (brave) for (const o of out) if (o.unit === brave.id) o.mandatory = true
  if ((!forced && !brave) || !out.length) out.push(order('pass'))
  return out
}

export function choose(m: Scenario, s: State, legal: Order[]) {
  if (!legal.length) throw Error('没有可执行的指令')
  if (legal.length === 1) return legal[0]
  const side = s.seat,
    b = board(m)
  const goals = b.cells.filter((c) => (c.points || c.church) && s.control[c.key] !== side)
  const enemies = alive(s, enemy(side)).filter((v) => !v.hidden)
  const dest = goals.length ? goals.map((c) => c.key) : enemies.map((u) => u.hex!)
  const dist = (h: string) => Math.min(30, ...dest.map((t) => b.distance(h, t)))
  const attack = side === m.attacker
  const weights: Record<string, number> = {
    stay: 3,
    coordinate: 200,
    recover: 180,
    clearRoad: 100,
    stop: 1,
    watch: 0,
    pass: 2,
    release: 3,
    commit: 100,
    resolve: 10,
  }
  function value(o: Order) {
    const h = o.hex!
    if (o.kind === 'advance') return goals.some((c) => c.key === h) ? 40 : 0
    if (o.kind === 'extend') return enemies.some((v) => v.hex === h) ? 20 : 0
    if (o.kind === 'HE') return enemies.some((v) => v.hex === h && !tank(v)) ? 150 : 0
    if (o.kind === 'enter') return 100 - dist(h) - at(s, h, side).length * 2
    if (o.kind === 'anti' || o.kind === 'small')
      return (
        (o.kind === 'anti' ? 115 : attack ? 39 : 100) +
        o.drm! * 3 -
        s.markers.filter((k) => k.hex === h).length * 6
      )
    if (o.kind === 'assault') return (attack ? 95 : 48) + (goals.some((c) => c.key === h) ? 20 : 0)
    if (o.kind === 'move') {
      const u = s.units.find((v) => v.id === o.unit)!
      const gain = dist(u.hex!) - dist(h)
      if (!attack && !goals.length && !u.moving && !u.heroic) return 0
      return (
        35 + gain * 6 - dist(h) * 0.4 + Number(terrain[b.cell(h).ground].cover) - at(s, h, side).length * 2
      )
    }
    return weights[o.kind] ?? -1
  }
  let best = legal[0],
    score = -Infinity
  for (const o of legal) {
    const v = value(o)
    if (v > score) {
      best = o
      score = v
    }
  }
  return best
}
