import { type Cell, type Scenario, type Token } from '../content/scenarios.ts'
import { counters } from '../content/units.ts'
import { nextRoll } from '../engine/core.ts'
import { throughRoad } from '../engine/hex.ts'
import { wallEffect } from '../engine/wall.ts'
import { terrain, type Side, enemy, nation } from './model.ts'

export type Marker = {
  kind: 'small' | 'anti' | 'HE' | 'SMK'
  hex: string
  drm: number
  source: string
  side: Side
  aim?: string
  flank?: boolean
  center?: boolean
  heavy?: boolean
}
export type Battery = {
  state: 'ready' | 'pending' | 'fired' | 'extended'
  observer?: string
  target?: string
  ammo?: 'HE' | 'SMK'
  origin?: string
}
type Event = { id: string; path: string[] }
export type Phase = 'act' | 'react' | 'fire' | 'assault' | 'advance' | 'adjust' | 'time'
export type Base = {
  fort?: string
  turn: number
  elapsed: number
  initiative: Side
  seat: Side
  setup: boolean
  units: Token[]
  control: Record<string, Side | null>
  assaults: Map<string, Side>
  result: string
  note: string
  seed: number
}
export type State = Base & {
  aidUsed?: Record<string, string>
  pendingAid?: { before: State; command: string; answers: string[]; unit: string; hexes: string[] }

  company?: string
  explicitPlatoon?: boolean
  legacyRetreat?: boolean
  retreatInput?: string[]
  pendingRetreat?: {
    before: State
    command: string
    answers: string[]
    unit: string
    options: import('./retreat.ts').Route[]
  }

  selection?: { hex: string; attacker: Side; picks: Partial<Record<Side, string[]>> }
  knownMine?: boolean
  light: 'day' | 'night' | 'dawn'
  illumination: Partial<Record<Side, string>>
  obstacles: Record<string, 'mine' | 'wire' | 'ip' | 'roadblock'>
  wireTried: string[]
  advance?: { from: string; side: Side }
  advanced: string[]
  phase: Phase
  groups: string[]
  done: string[]
  joint?: boolean
  current: Event[]
  last: Event[]
  passed: boolean
  markers: Marker[]
  batteries: Partial<Record<Side, Battery>>
  adjust: Side[]
  log: string[]
  charges: Record<string, string>
}
export function start(m: Scenario, base: Base): State {
  const s: State = {
    ...base,
    advanced: [],
    light: 'day',
    illumination: {},
    obstacles: {},
    wireTried: [],
    phase: 'act',
    groups: [],
    done: [],
    current: [],
    last: [],
    passed: false,
    markers: [],
    batteries: {},
    adjust: [],
    log: [],
    charges: {},
  }
  for (const side of ['US', 'GE'] as const) if (m.forces[side].mortar) s.batteries[side] = { state: 'ready' }
  if (m.training) {
    s.setup = false
    s.seat = m.initial
    for (const h in s.control) s.control[h] = enemy(m.attacker)
  }
  for (const u of s.units) u.concealed = !m.training && m.forces[u.side].deployment.concealed !== false
  return s
}
export function diceText(r: number, drm: number) {
  return 'D10 = ' + r + (drm < 0 ? ' − ' : ' + ') + Math.abs(drm) + ' = ' + (r + drm)
}
export function breakdown(parts: Record<string, number> | undefined, drm: number) {
  const items = Object.entries(parts ?? {})
  const delta = drm - items.reduce((sum, [, n]) => sum + n, 0)
  if (delta) items.push(['行动修正', delta])
  return (
    items
      .filter(([, n]) => n)
      .map(([k, n]) => k + (n > 0 ? '+' : '') + n)
      .join('、') || '无修正'
  )
}
export function log(s: State, line: string) {
  s.note = line
  s.log.push('R' + s.turn + ' · ' + line)
}
export function roll(s: State, n = 10) {
  const r = nextRoll(s.seed, n)
  s.seed = r.seed
  return r.value
}
export function pick<T>(s: State, arr: T[]) {
  return arr.length === 1 ? arr[0] : arr[roll(s, arr.length) - 1]
}
export const army = (m: Scenario, side: Side) =>
  (m.training?.soviet || m.forces.US.nationality === 'SU') && side === 'US' ? '苏军' : nation[side]
const db = new Map(counters.map((c) => [c.id, c]))
export const tank = (u: Token) => u.kind === '坦克'
export const officer = (u: Token) => u.kind === '军官'
export const foot = (u: Token) => u.kind === '步兵班' || u.kind === '步兵分队'
export const soviet = (u: Token) => db.get(u.id)?.army === 'SU'
export const group = (u: Token) => u.id.split('.').slice(0, -1).join('.')
export const attached = (u: Token) => !!u.support || (!foot(u) && !officer(u) && !tank(u))
export const stats = (u: Token) => {
  const c = db.get(u.replacement ?? u.id)!
  return u.flipped && c.back ? c.back : c.front
}
export const alive = (s: State, side?: Side) =>
  s.units.filter((u) => !u.removed && u.hex && (!side || side === u.side))
export const at = (s: Pick<State, 'units'>, h: string, side?: Side) =>
  s.units.filter((u) => !u.removed && u.hex === h && (!side || side === u.side))
export const hits = (s: State, u: Token) =>
  s.markers.filter((k) =>
    tank(u)
      ? k.aim === u.id
      : k.hex === u.hex && (k.kind === 'HE' || (k.kind === 'small' && k.side !== u.side)),
  )
export const center = (s: State, h: string) =>
  s.markers.some((k) => k.hex === h && k.kind === 'HE' && k.center)
export function fit(stack: Token[], attack = false) {
  const n = (kind: string) => stack.filter((u) => u.kind === kind).length
  return (
    stack.filter(attack ? (u) => !tank(u) : foot).reduce((a, u) => a + u.steps - u.loss, 0) <=
      (attack ? 4 : 6) &&
    n('机枪') <= 2 &&
    n('坦克') <= (attack ? 1 : 2) &&
    n('军官') + n('轻型反坦克武器') <= 2 &&
    (!attack || (n('军官') <= 1 && n('轻型反坦克武器') <= 1))
  )
}
export function maxAssault(list: Token[]) {
  let best: Token[] = [],
    value = -Infinity
  function search(i: number, chosen: Token[], sum: number) {
    if (chosen.length && (sum > value || (sum === value && chosen.length > best.length))) {
      best = chosen
      value = sum
    }
    for (let j = i; j < list.length; j++) {
      const t = list[j],
        next = [...chosen, t]
      if (fit(next, true)) search(j + 1, next, sum + stats(t).assault - Number(tank(t) && !!t.moving))
    }
  }
  search(0, [], 0)
  return best
}
export function commands(m: Scenario, s: State, l: Token, h: string) {
  if (!officer(l) || l.broken || l.removed || !l.hex) return false
  const b = board(m),
    d = b.distance(l.hex, h)
  const face = stats(l)
  const radius = soviet(l) ? face.commandRange : face.quality
  return d <= (radius ?? 0) && (d <= 2 || b.los(s, l.hex, h).clear)
}
export function belongs(l: Token, u: Token) {
  return l.side === u.side && (attached(u) || u.id.startsWith(group(l) + '.'))
}
export function inCommand(m: Scenario, s: State, u: Token, h: string): boolean {
  if (tank(u) && soviet(u)) {
    const b = board(m)
    const others = alive(s, u.side).filter((t) => tank(t) && t !== u)
    const last = !s.units.some((t) => t !== u && !t.removed && group(t) === group(u))
    return (
      s.units.some((t) => !t.removed && t.carrier === u.id) ||
      others.some(
        (t) =>
          (group(t) === group(u) ||
            (last &&
              group(t).split('.').slice(0, -1).join('.') === group(u).split('.').slice(0, -1).join('.'))) &&
          b.distance(h, t.hex!) <= 2 &&
          (h === t.hex || b.los(s, h, t.hex!).clear),
      ) ||
      at(s, h, u.side).some((t) => officer(t) || (foot(t) && inCommand(m, s, t, h)))
    )
  }
  return alive(s, u.side).some((l) => belongs(l, u) && commands(m, s, l, h))
}
export function control(s: State, h: string) {
  if (!Object.hasOwn(s.control, h)) return
  const stack = at(s, h),
    inf = stack.find((u) => u.steps && !tank(u) && !u.carrier)
  if (inf && stack.every((u) => u.side === inf.side)) s.control[h] = inf.side
}
type Trace = { road: boolean; blocked: boolean; cover: boolean; path: string[]; orchards: number }
function field(m: Scenario) {
  const cells = m.board.cells.filter((c) => !c.excluded)
  const index = new Map(cells.map((c) => [c.key, c]))
  const cell = (h: string) => index.get(h)!
  const pos = (c: Cell) => ({
    x: Math.round(((m.board.flat ? c.y : c.x) * 26) / 2952),
    y: Math.round(((m.board.flat ? m.board.width - c.x : c.y) * 10) / 1968),
  })
  const coords = new Map(cells.map((c) => [c.key, pos(c)]))
  const xy = (h: string) => coords.get(h)!
  const distance = (h: string, k: string) => {
    const a = xy(h),
      b = xy(k),
      dy = Math.abs(a.y - b.y)
    return Math.max(dy, (dy + Math.abs(a.x - b.x)) / 2)
  }
  const edges = cells.flatMap((c) =>
    [...c.walls, ...c.treeLines].filter((k) => k > c.key).map((k) => [c.key, k]),
  )
  const hasCovered = cells.some((c) => c.coveredRoad)
  const triple = (h: string) => ({ x: xy(h).x, y: xy(h).y * 3 })
  const cache = new Map<string, Trace>()
  // Clip the segment to oriented hexes, including the merged A row of M08.
  function trace(from: string, to: string) {
    const key = from + '/' + to
    if (cache.has(key)) return cache.get(key)!
    const a = xy(from),
      b = xy(to),
      dx = b.x - a.x,
      dy = b.y - a.y
    const road =
      hasCovered &&
      throughRoad(
        from,
        to,
        distance(from, to),
        xy,
        (h) => cell(h).roads,
        (h) => cell(h).coveredRoad,
      )
    const result: Trace = { road, blocked: false, cover: false, path: [], orchards: 0 }
    let left = false,
      right = false
    if (distance(from, to) > 1)
      for (const [h, p] of coords) {
        if (h === from || h === to) continue
        let lo = 0,
          hi = 1,
          edge = false
        for (const [nx, ny, r] of planes) {
          const v = dx * nx + dy * ny,
            t = r - (a.x - p.x) * nx - (a.y - p.y) * ny
          if (v > 0) hi = Math.min(hi, t / v)
          else if (v < 0) lo = Math.max(lo, t / v)
          else if (t < 0) {
            hi = -1
            break
          } else if (t === 0) edge = true
        }
        if (hi - lo < 1e-7) continue
        const ground = cell(h).ground
        if (terrain[ground].block && !(road && cell(h).coveredRoad)) {
          if (!edge) result.blocked = true
          else if (dx * (p.y - a.y) > dy * (p.x - a.x)) left = true
          else right = true
          if (left && right) result.blocked = true
        }
        if (!edge) {
          result.path.push(h)
          if (ground === 'orchard') result.orchards++
        }
        if (result.blocked) break
      }
    for (const [h, k] of edges) {
      const effect = wallEffect(triple(from), triple(to), triple(h), triple(k))
      if (effect === 'blocked') result.blocked = true
      if (effect === 'cover') result.cover = true
    }
    cache.set(key, result)
    return result
  }
  function los(
    s: Pick<State, 'light' | 'illumination' | 'units' | 'obstacles' | 'markers'>,
    a: string,
    b: string,
  ) {
    const t = trace(a, b)
    const atNight = dark(s, b)
    const dist = distance(a, b)
    const limit =
      s.light === 'dawn'
        ? at(s, b).some(tank)
          ? 8
          : 4
        : s.light === 'night'
          ? atNight
            ? 2
            : Infinity
          : Infinity
    const nightLOS =
      s.light === 'night' &&
      Object.values(s.illumination).some(
        (k) =>
          k && distance(k, a) <= 4 && distance(k, b) <= 4 && (distance(k, a) <= 2 || distance(k, b) <= 2),
      )
    const hindrance =
      t.orchards +
      t.path.filter((h) => s.obstacles[h] === 'roadblock').length +
      s.markers.filter(
        (k) =>
          (k.kind === 'SMK' || k.kind === 'HE') && (k.hex === a || k.hex === b || t.path.includes(k.hex)),
      ).length
    return {
      coveredRoad: t.road,
      clear: !t.blocked && hindrance <= 2 && (dist <= limit || nightLOS),
      hindrance,
      cover: t.cover,
    }
  }
  function seen(s: State, h: string, side: Side, range = Infinity) {
    return alive(s, side).some(
      (u) => distance(u.hex!, h) <= range && (tank(u) || !center(s, u.hex!)) && los(s, u.hex!, h).clear,
    )
  }
  function edge(h: string, side: Side) {
    const c = cell(h)
    switch (m.forces[side].fbe) {
      case 'east':
        return m.board.width - c.x
      case 'west':
        return c.x
      case 'north':
        return c.y
      case 'south':
        return m.board.height - c.y
    }
  }
  function dark(s: Pick<State, 'light' | 'illumination'>, h: string, radius = 2) {
    return s.light === 'night' && !Object.values(s.illumination).some((k) => k && distance(k, h) <= radius)
  }
  function scatter(h: string, die: number, n = 1) {
    const p = cell(h)
    const rotation = m.layout.find((t) => h.startsWith(t.sector + ':'))!.rotation
    return cells.find(
      (c) =>
        distance(c.key, h) === n &&
        Math.abs(
          Math.cos(Math.atan2(c.y - p.y, c.x - p.x) - ((rotation + (die - 4) * 60) * Math.PI) / 180) - 1,
        ) < 0.0001,
    )?.key
  }
  return { cells, cell, distance, los, seen, edge, dark, scatter }
}
const planes = [
  [1, 0, 1],
  [-1, 0, 1],
  [1, 3, 2],
  [1, -3, 2],
  [-1, 3, 2],
  [-1, -3, 2],
]
const fields = new WeakMap<Scenario, ReturnType<typeof field>>()
export function board(m: Scenario) {
  if (!fields.has(m)) fields.set(m, field(m))
  return fields.get(m)!
}
export function leader(s: State, u: Token) {
  return alive(s, u.side).find(
    (v) => officer(v) && !v.broken && (attached(u) || soviet(u) || group(u) === group(v)),
  )
}
export function exposed(s: State, m: Scenario, u: Token, h: string, ignore?: string) {
  const b = board(m)
  return (
    !u.broken &&
    !tank(u) &&
    !at(s, h, u.side).some((v) => u !== v && v.steps && !v.fault && !v.broken) &&
    b
      .cell(h)
      .neighbors.some(
        (k) =>
          k !== ignore &&
          !center(s, k) &&
          !s.assaults.has(k) &&
          at(s, k, enemy(u.side)).some((v) => v.steps && !v.broken && !v.fault),
      )
  )
}
export function reveal(m: Scenario, s: State, u: Token, fire = false) {
  u.hidden = false
  const b = board(m),
    h = u.hex!,
    cover = terrain[b.cell(h).ground].cover
  const d = b.dark(s, h)
    ? 1
    : s.light === 'dawn'
      ? tank(u)
        ? 4
        : 2
      : tank(u)
        ? cover
          ? 8
          : Infinity
        : !cover
          ? 8
          : fire
            ? 2
            : u.kind === '轻型反坦克武器'
              ? 1
              : soviet(u)
                ? 2
                : 3
  if (b.seen(s, h, enemy(u.side), d)) u.concealed = false
}
export function discover(m: Scenario, s: State) {
  const b = board(m)
  for (const u of alive(s)) {
    if (
      u.hidden &&
      alive(s, enemy(u.side)).some(
        (v) =>
          v.steps &&
          b.distance(u.hex!, v.hex!) <=
            (tank(u) && s.light === 'day' && ['field', 'road'].includes(b.cell(u.hex!).ground)
              ? 10
              : soviet(u) || !u.steps
                ? 2
                : 3) &&
          b.los(s, v.hex!, u.hex!).clear,
      )
    ) {
      u.hidden = false
      u.concealed = true
      log(s, u.id + ' 在 ' + u.hex + ' 暴露 §20.9')
    }
    if (tank(u) && b.seen(s, u.hex!, enemy(u.side), 1)) u.concealed = false
  }
}
