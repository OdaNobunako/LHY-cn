import { RetreatChoice, retreatRoutes, routeId } from './retreat.ts'
import { mines, breach, riders } from './special.ts'
import type { Scenario, Token } from '../content/scenarios.ts'
import { counters } from '../content/units.ts'
import { charts } from '../rulebook/index.ts'
import { enemy, sides, terrain } from './model.ts'
import { assaultRow, fireBounds, rangePenalty } from './values.ts'
import {
  belongs,
  center,
  diceText,
  breakdown,
  alive,
  army,
  at,
  board,
  control,
  exposed,
  fit,
  foot,
  group,
  hits,
  log,
  officer,
  pick,
  roll,
  soviet,
  stats,
  tank,
  type State,
} from './field.ts'

export const quality = (u: Token) => stats(u).quality ?? 0
const strength = (list: Token[]) => list.reduce((n, u) => n + u.steps - u.loss, 0)
const dense = (list: Token[]) => Math.max(0, Math.ceil((strength(list.filter((u) => !tank(u))) - 4) / 2))
export function wound(s: State, u: Token) {
  if (u.removed) return
  u.concealed = u.hidden = false
  if (officer(u)) {
    u.returnAt = s.elapsed + (soviet(u) ? 5 : 7)
    u.removed = true
    log(s, u.id + ' 负伤，预计第 ' + u.returnAt + ' 分钟归队')
    return
  }
  u.loss = Math.min(u.steps, u.loss + 1)
  if (u.loss >= u.steps) {
    if (tank(u))
      for (const v of alive(s, u.side).filter((t) => t.carrier === u.id)) {
        delete v.carrier
        disrupt(s, v)
        if (!v.removed) check(s, v, true)
      }
    u.removed = true
    log(s, u.id + (tank(u) ? ' 被摧毁' : ' 被移除'))
    return
  }
  if (soviet(u)) u.flipped = true
  else {
    const pool = counters.filter(
      (c) =>
        c.kind === '步兵分队' &&
        !c.dummy &&
        c.id.startsWith(group(u) + '.') &&
        !s.units.some((v) => !v.removed && (v.id === c.id || v.replacement === c.id)),
    )
    if (pool.length) {
      const c = pick(s, pool)
      u.replacement = c.id
      u.file = c.front.file
      u.back = c.back?.file
      u.label = c.kind
      u.kind = c.kind
      u.flipped = true
      u.broken = true
    }
  }
  log(s, u.id + ' 损失 1 步 · ' + (u.replacement ?? '削弱'))
}
export function disrupt(s: State, u: Token, casualty = false) {
  const mustLose = casualty || u.broken || u.heroic || soviet(u)
  if (mustLose) wound(s, u)
  if (u.carrier) delete u.carrier
  if (!u.removed && !soviet(u)) {
    u.concealed = u.hidden = u.regroup = u.heroic = false
    u.broken = true
    u.flipped = true
    log(s, u.id + ' 混乱')
  }
}
function check(s: State, u: Token, loss = false) {
  const r = roll(s),
    q = quality(u)
  log(s, u.id + ' 素质检定 D10 = ' + r + ' / ' + q + (r > q ? ' · 失败' : ' · 通过') + ' §13.1')
  if (r > q) {
    if (loss) wound(s, u)
    else disrupt(s, u)
  }
}
export function restore(u: Token) {
  u.broken = u.regroup = u.fault = false
  u.flipped = soviet(u) && !!u.loss
}
export function fault(s: State, u: Token) {
  for (const v of alive(s, u.side).filter((t) => t.carrier === u.id)) {
    delete v.carrier
    if (soviet(v)) v.regroup = true
    else check(s, v)
  }
  delete u.stopping
  delete u.watch
  u.fault = u.flipped = true
  u.moving = u.hidden = u.concealed = false
  log(s, u.id + ' 故障')
}
export function recover(m: Scenario, s: State, u: Token) {
  const r = roll(s)
  if (u.fault) {
    log(s, u.id + ' 故障恢复 D10 ' + r + ' §12.7')
    if (r >= 8) wound(s, u)
    else if (r <= 4) {
      restore(u)
      u.spent = r !== 1
      log(s, r === 1 ? '车辆重整，可再次行动' : '修复成功')
    }
    return
  }
  const stack = at(s, u.hex!, u.side)
  const list = u.regroup ? stack.filter((v) => v.regroup) : [u]
  const aid = stack.some((v) => v !== u && officer(v) && !v.broken)
  const mod = Number(hits(s, u).length > 0) + Number(soviet(u)) - Number(aid) - Number(u.elite ?? false)
  const q = Math.max(...(list.some((v) => v.steps) ? list.filter((v) => v.steps) : list).map(quality))
  const hero = list.filter(foot)
  const brave =
    r === 10 &&
    hero.length &&
    alive(s, enemy(u.side)).some((v) => !v.hidden && board(m).distance(v.hex!, u.hex!) <= 5)
  const rally = !!u.regroup || r + mod <= 1
  const ok = !!brave || r + mod <= q
  for (const v of list) {
    v.spent = !(ok && rally)
    if (ok) restore(v)
  }
  log(
    s,
    u.id +
      ' 恢复 ' +
      r +
      ' → ' +
      (r + mod) +
      ' / ' +
      q +
      (ok ? (rally ? ' 重整' : ' 恢复成功') : ' 未恢复') +
      (aid ? ' · 军官协助' : '') +
      ' §12',
  )
  if (brave) {
    const v = pick(s, hero)
    for (const t of stack)
      if (t.broken || t.regroup) {
        t.spent = !!t.broken
        restore(t)
      }
    v.heroic = true
    v.spent = false
    log(s, v.id + ' 英勇，立即向敌移动')
  }
}

function flank(m: Scenario, s: State, u: Token, v: Token) {
  const b = board(m),
    p = b.cell(v.hex!),
    q = b.cell(u.hex!)
  const prior = s.markers.find(
    (k) => k.hex === v.hex && k.side === u.side && (k.kind === 'anti' || k.kind === 'small'),
  )
  const source = prior && s.units.find((t) => t.id === prior.source && group(t) === group(u))
  const moving = tank(v) && v.from
  const origin = moving ? v.from : (v.shot ?? (soviet(u) && s.phase === 'act' ? undefined : source?.hex))
  if (!origin) return false
  const r = b.cell(origin)
  const dot = (r.x - p.x) * (q.x - p.x) + (r.y - p.y) * (q.y - p.y)
  return moving && !v.advanced ? dot > 150 : dot < -150
}
export function shot(m: Scenario, s: State, u: Token, v: Token, move = 0) {
  const f = stats(u),
    b = board(m),
    h = v.hex!,
    from = u.hex!,
    d = Math.max(1, b.distance(from, h)),
    anti = tank(v)
  const range = anti ? f.atRange : f.range,
    fire = anti ? f.atv : f.sav
  if (anti && fire !== null && fire < -1 && (stats(v).armor ?? 0) >= 5) return
  if (
    !range ||
    fire === null ||
    !d ||
    d > range ||
    v.hidden ||
    u.broken ||
    u.fault ||
    (u.isolated && !tank(u) && d > 1 && s.phase === 'act')
  )
    return
  const ray = b.los(s, from, h)
  if (ray.coveredRoad && d > (anti ? 6 : 2)) return
  if (!ray.clear || (!anti && at(s, h, u.side).some((t) => !tank(t)))) return
  if (
    anti &&
    u.kind === '轻型反坦克武器' &&
    !terrain[b.cell(from).ground].cover &&
    !b.los(s, h, from).cover &&
    !at(s, from, u.side).some((t) => t.steps)
  )
    return
  const stack = at(s, h, v.side).filter((t) => !tank(t))
  const rear = flank(m, s, u, v)

  const parts: Record<string, number> = {
    基础火力: fire,
    距离: -rangePenalty(anti ? 'anti' : 'small', anti && range <= 3 ? 3 : range, d),
    视线阻碍: -ray.hindrance,
    受火: -Math.ceil(hits(s, u).length / 2),
    机动或临机: -move,
  }
  if (anti)
    Object.assign(parts, {
      精英: Number(u.elite ?? false),
      隐蔽: -Number(!!v.concealed),
      移动目标: -Number(!!v.moving),
      掩护: -Number(ray.cover || ['stone', 'wood'].includes(b.cell(h).ground)),
    })
  else
    Object.assign(parts, {
      地形与工事: stack.some((t) => t.carrier)
        ? 0
        : Math.min(
            s.fort === h ? -3 : terrain[b.cell(h).ground].tem,
            ray.cover ? -1 : 0,
            s.obstacles[h] === 'ip' || s.obstacles[h] === 'roadblock' ? -2 : 0,
          ),
      密集: dense(stack),
      侧击: Number(rear),
      黑暗: -Number(b.dark(s, h)),
      近距反应或铁丝网: Number(
        ((s.phase === 'react' && !!v.from && d <= 2 && !s.assaults.has(from)) || !!v.pinnedWire) && !tank(u),
      ),
      重组: -Number(!!u.regroup),
      隐蔽: -Number(stack.every((t) => t.concealed)),
      混乱: -Number(stack.every((t) => t.broken)),
      友军坦克: -Number(at(s, h, u.side).some(tank)),
    })
  const limit = fireBounds[anti ? 2 : 0]
  if (!Number.isFinite(total(parts)) || total(parts) < limit.min) return
  return { ...bounded(parts, limit.max), flank: rear }
}
const total = (parts: Record<string, number>) => Object.values(parts).reduce((a, b) => a + b, 0)
function bounded(parts: Record<string, number>, max: number, min = -Infinity) {
  const raw = total(parts),
    drm = Math.max(min, Math.min(max, raw))
  if (raw !== drm) parts.封顶调整 = drm - raw
  return { parts, drm }
}
export function mortarValue(m: Scenario, s: State, hex: string, side: Token['side'], direct = true) {
  const row = charts.mortar.rows[m.forces[side].mortar!.caliber === '8 cm' ? 2 : 1],
    c = board(m).cell(hex)
  return bounded(
    {
      炮火: Number(row[direct ? 1 : 2]),
      地形与工事: Math.min(terrain[c.ground].tem, s.obstacles[hex] === 'ip' ? -2 : 0),
      树林: Number(['dense', 'forest'].includes(c.ground)),
      密集: dense(at(s, hex)),
    },
    3,
  )
}
export function bombard(m: Scenario, s: State, u: Token, h: string, ammo: 'HE' | 'SMK', extension = false) {
  const b = board(m),
    side = u.side,
    cal = m.forces[side].mortar!.caliber,
    heavy = cal === '8 cm'
  const row = charts.mortar.rows[heavy ? 2 : 1]
  const count = Number(row[ammo === 'HE' ? 3 : 4])
  const clear = !b.los(s, u.hex!, h).hindrance && !soviet(u)
  s.batteries[side] = {
    observer: u.id,
    origin: u.hex!,
    state: extension ? 'extended' : 'fired',
    target: h,
    ammo,
  }
  const results: string[] = []
  for (let i = 0; i < count; i++) {
    const die = i === 0 && clear ? 0 : roll(s),
      direct = die === 0 || die >= 7
    const hex = direct ? h : b.scatter(h, die)
    if (!hex) {
      results.push(die + ' 越界')
      continue
    }
    const drm = ammo === 'HE' ? mortarValue(m, s, hex, side, direct).drm : 0
    s.markers.push({ kind: ammo, side, source: u.id, hex, drm, center: direct, heavy })
    if (direct && ammo === 'HE')
      for (const [id, target] of Object.entries(s.charges)) if (target === hex) delete s.charges[id]
    results.push((die ? '骰 ' + die + ' → ' : '') + hex + (ammo === 'HE' ? ' DRM ' + drm : ''))
  }
  log(
    s,
    army(m, side) +
      ' ' +
      cal +
      ' ' +
      (ammo === 'HE' ? '高爆' : '烟雾') +
      ' · ' +
      results.join('，') +
      ' §11.4',
  )
}
function strongest(s: State, list: Token[]) {
  const rate = (v: Token) =>
    (!v.steps ? 0 : v.broken ? 1 : v.concealed ? 2 : 3) * 10000 +
    quality(v) * 100 +
    stats(v).assault * 10 +
    (stats(v).sav ?? -4)
  const max = Math.max(...list.map(rate))
  return pick(
    s,
    list.filter((v) => rate(v) === max),
  )
}
export class AidChoice extends Error {
  unit: string
  hexes: string[]
  constructor(unit: string, hexes: string[]) {
    super('掷骰前指定军官协助')
    this.unit = unit
    this.hexes = hexes
  }
}
function declareAid(m: Scenario, s: State, markers: State['markers'], leaving?: Token) {
  const assisted = new Map<string, string>()
  if (s.legacyRetreat) return assisted
  const b = board(m)
  for (const l of alive(s).filter(
    (t) => soviet(t) && officer(t) && !t.broken && !s.assaults.has(t.hex!) && !center(s, t.hex!),
  )) {
    const targets = [
      ...new Set(
        markers.filter((k) => k.kind === 'HE' || (k.kind === 'small' && k.side !== l.side)).map((k) => k.hex),
      ),
    ]
    const hexes = targets.filter(
      (h) =>
        !assisted.has(h) &&
        b.distance(l.hex!, h) <= 2 &&
        (leaving ? [leaving] : at(s, h, l.side)).some(
          (t) => !tank(t) && !t.carrier && t !== l && soviet(t) && belongs(l, t),
        ),
    )
    if (!hexes.length) continue
    const used = s.aidUsed?.[l.id]
    if (used) {
      if (hexes.includes(used)) assisted.set(used, l.id)
      continue
    }
    if (!s.retreatInput) continue
    const answer = s.retreatInput.shift()
    if (!answer) throw new AidChoice(l.id, hexes)
    if (answer === 'aid/skip') {
      log(s, l.id + ' 放弃本次协助 §13.1')
      continue
    }
    const h = hexes.find((k) => 'aid/' + k === answer)
    if (!h) throw Error('军官不能协助该格')
    ;(s.aidUsed ??= {})[l.id] = h
    assisted.set(h, l.id)
    log(s, l.id + ' 掷骰前指定协助 ' + h + ' · 最终火力 −1 §13.1')
  }
  return assisted
}
function infantryFire(s: State, stack: Token[], total: number, aid?: string) {
  if (!stack.length) return
  const u = strongest(s, stack),
    q = quality(u)
  const high = total
  const assisted = aid && soviet(u) && s.units.some((l) => l.id === aid && l !== u && belongs(l, u))
  if (
    assisted ||
    stack.some((v) => officer(v) && !v.broken && quality(v) > q && (s.legacyRetreat || !soviet(v)))
  )
    total--
  log(
    s,
    u.hex +
      ' · 取最高 ' +
      high +
      (high !== total ? (assisted ? ' 苏军军官 ' + aid : ' 军官') + ' −1 = ' + total : '') +
      ' 对 ' +
      u.id +
      ' 素质 ' +
      q +
      ' · ' +
      (total >= 10 ? '命中并造成损失' : total > q ? '命中' : total === q ? '解除隐蔽' : '无效') +
      ' §13.1',
  )
  if (total === q) for (const v of stack) v.hidden = v.concealed = false
  if (total <= q && total < 10) return
  disrupt(s, u, total >= 10)
  for (const v of stack) if (v !== u && !soviet(v)) check(s, v)
}
export function armorResult(raw: number, drm: number, av: number) {
  if (raw <= 2) return 0
  const t = raw + drm
  return t > av ? 2 : t === av || (raw === 10 && av - t <= 2) ? 1 : 0
}
export function fire(m: Scenario, s: State, leaving?: Token, exit = false) {
  const b = board(m)
  const markers = leaving
    ? s.markers.filter(
        (k) =>
          (k.kind === 'HE' ||
            (exit && (k.aim === leaving.id || (k.kind === 'small' && k.side !== leaving.side)))) &&
          k.hex === leaving.hex,
      )
    : s.markers.filter((k) => k.kind !== 'SMK')
  const assisted = declareAid(m, s, markers, leaving)
  const vehicles = new Map<Token, number>()
  for (const h of new Set(markers.map((k) => k.hex))) {
    const stack = leaving ? [leaving] : at(s, h)
    const high = { US: -Infinity, GE: -Infinity }
    for (const k of markers.filter((k) => k.hex === h)) {
      const r = roll(s),
        t = r + k.drm
      if (k.kind === 'anti') {
        const v = stack.find((u) => u.id === k.aim)
        if (!v) continue
        const armor = (k.flank ? stats(v).aev : stats(v).armor)!
        const severity = armorResult(r, k.drm, armor)
        vehicles.set(v, Math.max(vehicles.get(v) ?? 0, severity))
        log(
          s,
          k.source +
            ' → ' +
            h +
            ' ' +
            v.id +
            ' 反坦克 ' +
            diceText(r, k.drm) +
            ' / ' +
            (k.flank ? '侧后 ' : '正面 ') +
            armor +
            ' · ' +
            ['无效', '故障', '摧毁'][severity] +
            ' §13.2',
        )
      } else {
        log(
          s,
          k.source + ' → ' + h + (k.kind === 'HE' ? ' 炮击 ' : ' 轻武器 ') + diceText(r, k.drm) + ' §13.1',
        )
        if (k.kind === 'HE' && k.heavy && r === 10 && stack.some(tank)) {
          const v = pick(s, stack.filter(tank))
          vehicles.set(v, Math.max(1, vehicles.get(v) ?? 0))
        }
        for (const side of sides)
          if (k.kind === 'HE' || side !== k.side) {
            const ignore = k.kind === 'HE' && (leaving || s.assaults.get(h) === side)
            high[side] = Math.max(high[side], t - (ignore ? terrain[b.cell(h).ground].tem : 0))
          }
      }
    }
    for (const side of sides)
      if (isFinite(high[side]))
        infantryFire(
          s,
          stack.filter((u) => !tank(u) && u.side === side && (s.legacyRetreat || !u.carrier)),
          high[side],
          assisted.get(h),
        )
  }
  for (const [v, severity] of vehicles) {
    if (severity === 1) fault(s, v)
    if (severity === 2) {
      wound(s, v)
      const nearby = at(s, v.hex!).filter((u) => !tank(u) && !u.broken)
      if (nearby.length && !terrain[b.cell(v.hex!).ground].cover) {
        const u = pick(s, nearby)
        if (soviet(u)) u.regroup = true
        else disrupt(s, u)
      }
    }
  }
  if (!leaving) s.markers = s.markers.filter((k) => k.kind === 'SMK' || k.kind === 'HE')
}

type RetreatTest = { unit: Token; near: boolean; through: boolean }
function testRetreat(s: State, tests: RetreatTest[]) {
  for (const kind of ['near', 'through'] as const) {
    const affected = tests.filter((t) => t[kind] && !t.unit.removed).map((t) => t.unit)
    const soviets = affected.filter(soviet).sort((a, b) => quality(b) - quality(a))
    for (const t of affected) {
      if (soviet(t) && t !== soviets[0]) continue
      log(s, t.id + (kind === 'near' ? ' 接敌检定 §14.3.3.5' : ' 突围检定 §14.3.3.6'))
      check(s, t, soviet(t))
    }
  }
}
function withdrawLosers(m: Scenario, s: State, list: Token[], oldDistance: number) {
  const tests: RetreatTest[] = []
  for (const u of list) if (!u.removed) retreat(m, s, u, oldDistance, tests)
  testRetreat(s, tests)
}
export function retreat(m: Scenario, s: State, u: Token, oldDistance: number, tests?: RetreatTest[]) {
  if (s.legacyRetreat) return replayRetreat(m, s, u, oldDistance)
  const options = retreatRoutes(m, s, u)
  const destroy = () => {
    log(s, u.id + ' 无合法撤退路线，消灭 §14.3.3')
    while (!u.removed) wound(s, u)
    delete u.returnAt
  }
  if (!options.length) {
    destroy()
    return
  }
  const choice = s.retreatInput?.shift()
  if (s.retreatInput && !choice) throw new RetreatChoice(u.id, options)
  const route = choice ? options.find((t) => routeId(t) === choice) : options[0]
  if (!route) throw Error('撤退路线不合法')
  const start = u.hex!,
    vehicle = tank(u),
    passengers = vehicle ? riders(s, u) : []
  const near = !!route.risk && !route.breach,
    through = !!route.breach
  if (vehicle) u.moving = true
  const traveled: string[] = []
  for (const h of route.path) {
    const pos = u.hex!
    if (pos !== start && s.markers.some((k) => k.kind === 'HE' && k.hex === pos)) {
      fire(m, s, u)
      if (u.removed) return
      if (u.fault) {
        destroy()
        return
      }
    }
    if (vehicle && s.obstacles[pos] === 'wire' && !breach(m, s, u, h)) {
      if (pos === start || at(s, pos, enemy(u.side)).length) destroy()
      return
    }
    if (
      pos !== start &&
      s.obstacles[pos] === 'mine' &&
      u.side !== 'GE' &&
      !u.heroic &&
      board(m).edge(h, u.side) > board(m).edge(pos, u.side)
    ) {
      const die = roll(s)
      log(s, u.id + ' 离开雷区 D10 = ' + die + (die > 5 ? ' 受阻' : ' 通过') + ' §19.1.2')
      if (die > 5) {
        u.spent = true
        break
      }
    }
    if (vehicle) {
      u.motionFrom = pos
      u.roadEntry = s.obstacles[h] === 'roadblock' ? pos : undefined
    }
    u.hex = h
    traveled.push(h)
    for (const p of passengers) p.hex = h
    if (board(m).edge(h, u.side) >= board(m).edge(pos, u.side)) mines(s, u)
    control(s, h)
    if (u.removed) return
    if (u.fault && h !== route.path.at(-1)) {
      destroy()
      return
    }
  }
  log(
    s,
    u.id +
      ' 撤退 ' +
      [start, ...traveled].join(' → ') +
      (vehicle ? ' · ' + route.cost + ' MP' : ' · ' + traveled.length + ' 格') +
      ' §14.3.3',
  )
  if (route.exit && u.hex === (route.path.at(-1) ?? start)) {
    if (route.sideExit && u.steps) {
      const r = roll(s)
      log(s, u.id + ' 侧边离图 D10 = ' + r + ' §10.2')
      if (r > 7) wound(s, u)
    }
    if (!u.removed) fire(m, s, u, true)
    for (const t of [u, ...passengers]) {
      t.removed = true
      delete t.returnAt
    }
    log(s, u.id + ' 离开任务地图 §10.2')
    return
  }
  const test = { unit: u, near, through }
  if (tests) tests.push(test)
  else testRetreat(s, [test])
}
// Preserve the original random stream only for commands saved before route selection.
function replayRetreat(m: Scenario, s: State, u: Token, count: number) {
  const b = board(m),
    from = u.hex!,
    visited = [from]
  if (u.fault) {
    wound(s, u)
    return
  }
  const vehicle = tank(u)
  if (vehicle) u.moving = true
  if (b.dark(s, from) && !vehicle) count = Math.min(3, count)
  let exposedOnRoute = false,
    mp = 4
  const bombarded = (h: string) => s.markers.some((k) => k.kind === 'HE' && k.hex === h)
  for (let i = 0; i < count && !u.removed; i++) {
    const pos = u.hex!,
      c = b.cell(pos)
    if (i && bombarded(pos)) {
      fire(m, s, u)
      if (u.removed) break
    }
    const cost = (h: string) =>
      c.roads.includes(h)
        ? 1
        : (c.trails.includes(h)
            ? 2
            : b.cell(h).ground === 'forest'
              ? 3
              : b.cell(h).ground === 'dense'
                ? 4
                : 1) + Number(c.walls.includes(h) || c.treeLines.includes(h))
    const options = c.neighbors.filter(
      (h) =>
        !visited.includes(h) &&
        (!vehicle || s.obstacles[pos] !== 'roadblock' || h === u.roadEntry) &&
        !at(s, h, enemy(u.side)).length &&
        fit([...at(s, h), u]) &&
        (vehicle ? mp >= cost(h) : b.edge(h, u.side) <= b.edge(pos, u.side)) &&
        (i < count - 1 || !bombarded(h)),
    )
    const penalty = (h: string) =>
      Number(bombarded(h)) * 8 +
      Number(b.edge(h, u.side) >= b.edge(pos, u.side)) * 4 +
      Number(exposed(s, m, u, h, pos)) * 2 -
      Number(terrain[b.cell(h).ground].cover)
    options.sort((a, d) => penalty(a) - penalty(d) || b.edge(a, u.side) - b.edge(d, u.side))
    if (!options.length) {
      const protectedFirst =
        i === 1 && (vehicle || terrain[c.ground].cover || c.walls.includes(from) || at(s, pos).some(tank))
      if (!protectedFirst && (i < 2 || bombarded(pos))) {
        const gap = c.neighbors.filter((h) => !visited.includes(h) && at(s, h, enemy(u.side)).length)
        const exit = gap
          .flatMap((h) => b.cell(h).neighbors)
          .find(
            (h) =>
              !visited.includes(h) &&
              b.edge(h, u.side) < b.edge(pos, u.side) &&
              !at(s, h, enemy(u.side)).length &&
              fit([...at(s, h), u]) &&
              !bombarded(h),
          )
        if (exit && !vehicle) {
          u.hex = exit
          control(s, exit)
          exposedOnRoute = true
          log(s, u.id + ' 突围 §14.3.3.6')
        } else {
          wound(s, u)
          if (!u.removed) wound(s, u)
        }
      }
      break
    }
    if (vehicle) u.motionFrom = pos
    if (vehicle) u.roadEntry = s.obstacles[options[0]] === 'roadblock' ? pos : undefined
    u.hex = options[0]
    visited.push(u.hex)
    control(s, u.hex)
    if (vehicle) mp -= cost(u.hex)
    if (exposed(s, m, u, u.hex, pos)) exposedOnRoute = true
    if (s.obstacles[u.hex] === 'wire') break
  }
  if (!u.removed && exposedOnRoute && !vehicle) check(s, u)
  if (!u.removed) log(s, u.id + ' 撤退 ' + from + ' → ' + u.hex)
}
export function assaultValueAt(m: Scenario, s: State, h: string, a: Token[], d: Token[]) {
  const cell = board(m).cell(h)
  const cover =
    ((s.obstacles[h] === 'ip' || s.obstacles[h] === 'roadblock' || ['stone', 'wood'].includes(cell.ground)) &&
      d.some((u) => !tank(u))) ||
    a.some((v) => v.from && cell.walls.includes(v.from))
  const sum = (l: Token[]) => l.reduce((r, u) => r + stats(u).assault - Number(tank(u) && !!u.moving), 0)
  const best = (l: Token[]) => Math.max(0, ...l.filter((u) => u.steps).map(quality))
  const cap = (x: number, n: number) => Math.max(-n, Math.min(n, x))
  const dirs = a.map((v) => v.from).filter(Boolean) as string[]
  const pincer = dirs.some((x) => dirs.some((y) => board(m).distance(x, y) > 1))

  return bounded(
    {
      攻方突击: sum(a),
      守方突击: -sum(d),
      素质差: best(a) && best(d) ? cap(best(a) - best(d), 3) : 0,
      守方重组: Number(d.some((u) => u.regroup)),
      防御掩护: s.fort === h ? -2 : -Number(cover),
      盲目突击: -Number(d.some((u) => u.concealed && u.steps)),
      夹击: 2 * Number(pincer),
    },
    4,
    -4,
  )
}
export function assault(m: Scenario, s: State, h: string) {
  const side = s.assaults.get(h)!,
    a = at(s, h, side),
    d = at(s, h, enemy(side))
  const cell = board(m).cell(h)
  s.assaults.delete(h)
  if (!a.length || !d.length) {
    control(s, h)
    return
  }
  if (
    (d.every((v) => v.fault) && a.some((u) => tank(u) && !u.fault)) ||
    (d.every((v) => v.kind === '轻型反坦克武器') && a.some((v) => v.steps && !v.broken && !v.fault))
  ) {
    for (const v of d) wound(s, v)
    control(s, h)
    return
  }
  const vehicles = [...a, ...d].every(tank)
  if (vehicles || [...a, ...d].every((u) => !u.steps)) {
    const min = (units: Token[]) =>
      Math.min(...units.map((u) => (vehicles ? (stats(u).atv ?? -10) : quality(u))))
    const losers = min(a) === min(d) ? pick(s, [a, d]) : min(a) < min(d) ? a : d
    log(s, h + ' ' + (vehicles ? '纯装甲突击，比较反坦克值' : '非战斗单位比较素质') + ' §14.1')
    withdrawLosers(m, s, losers, 2)
    control(s, h)
    return
  }
  const chosen = (list: Token[]) => list.filter((u) => s.selection?.picks[u.side]?.includes(u.id) ?? true)
  const attackers = chosen(a),
    defenders = chosen(d)
  const { drm, parts } = assaultValueAt(m, s, h, attackers, defenders)
  log(
    s,
    h +
      ' · ' +
      attackers.map((t) => t.id).join('、') +
      ' 突击 ' +
      defenders.map((t) => t.id).join('、') +
      ' · ' +
      breakdown(parts, drm) +
      ' · 总修正 ' +
      drm +
      ' §14.2',
  )
  const r = roll(s),
    row = assaultRow(r + drm),
    losers = row.defender ? d : a
  log(s, h + ' 突击 ' + diceText(r, drm) + ' · ' + row.loser + ' ' + row.effect + ' §14')
  for (const [own, other] of [
    [a, d],
    [d, a],
  ]) {
    if (row.extreme && own === losers) continue
    const v = chosen(other).find(tank)
    if (!v) continue
    const men = chosen(own).filter((u) => !u.broken && !tank(u))
    let bonus =
      2 * men.filter((u) => (foot(u) && !soviet(u)) || u.kind === '步兵分队').length +
      men.filter((u) => (stats(u).atv ?? -1) >= 0 || u.heroic || stats(u).assault === 3).length
    if (v.fault) bonus += 2
    if (v.moving) bonus--
    if (chosen(other).length === 1 && terrain[cell.ground].cover) bonus += 3
    const die = roll(s)
    log(s, v.id + ' 摧毁企图 ' + die + ' → ' + (die + Math.min(8, bonus)))
    if (die + Math.min(8, bonus) >= 10) wound(s, v)
  }
  for (const v of [...a, ...d]) delete v.carrier
  const su = losers.filter((u) => soviet(u) && !tank(u) && !u.removed)
  const top = su.length ? strongest(s, su) : undefined
  if ((row.defender ? a : d).some((u) => !u.removed)) withdrawLosers(m, s, losers, row.extreme ? 4 : 2)
  for (const u of [...a, ...d].filter((v) => !v.removed)) {
    u.hidden = u.concealed = u.heroic = false
    if (!tank(u)) {
      if (losers.includes(u)) {
        if (soviet(u)) {
          if (u === top) {
            if (row.close) check(s, u, true)
            else wound(s, u)
          } else if (row.extreme) check(s, u, true)
        } else if (row.extreme) disrupt(s, u, true)
        else if (row.close) check(s, u)
        else {
          const broken = u.broken
          disrupt(s, u)
          if (!broken && !u.removed) check(s, u, true)
        }
      }
      if (!u.broken && (row.close || soviet(u))) u.regroup = true
    }
  }
  if (row.extreme) {
    const win = row.defender ? side : enemy(side)
    if (at(s, h, win).some((u) => !s.advanced.includes(u.id) && !u.broken && !u.fault))
      s.advance = { from: h, side: win }
  }
  for (const v of [...a, ...d].filter((u) => officer(u) && !u.removed)) {
    const r = roll(s) + Number(!at(s, v.hex!, v.side).some((t) => t.steps)) * 2
    log(s, v.id + ' 军官检定 ' + r)
    if (r >= 9) wound(s, v)
  }
  control(s, h)
}
