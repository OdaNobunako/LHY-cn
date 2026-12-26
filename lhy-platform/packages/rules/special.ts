import type { Scenario, Token } from '../content/scenarios.ts'
import { counters, type Counter } from '../content/units.ts'
import {
  alive,
  at,
  board,
  fit,
  foot,
  group,
  log,
  officer,
  pick,
  roll,
  soviet,
  tank,
  type State,
} from './field.ts'
import { disrupt, fault, quality, wound } from './effects.ts'
import { terrain } from './model.ts'

export function drill(m: Scenario, s: State, option: string) {
  if (!m.training || s.log.length || s.turn !== 1) throw Error('练习条件仅限开局前设置')
  if (option === 'night' || option === 'dawn') {
    s.light = option
    log(s, option === 'night' ? '夜间练习 · 每方每回合可请求照明' : '黎明练习 · 10 分钟后转为白天')
  } else if (option === 'roadblock' && m.training.roadblock) {
    const h = m.training.roadblock
    const c = board(m).cell(h)
    if (!c.roads.length || !terrain[c.ground].cover || at(s, h).length)
      throw Error('路障需要空置的掩蔽道路格')
    s.obstacles[h] = 'roadblock'
    log(s, h + ' · 掩蔽道路设置路障 §4.1.17')
  } else if (option === 'barriers') {
    const b = board(m)
    const anchor = m.layout[0].sector + ':' + m.training.targets[0]
    const nearby = b
      .cell(anchor)
      .neighbors.filter((h) => !at(s, h).length)
      .sort((a, c) => b.cell(a).x - b.cell(c).x)
    s.obstacles[nearby[0]] = 'wire'
    s.obstacles[nearby[1]] = 'mine'
    log(s, '突破练习 · 德军布设铁丝网与隐藏雷区 §19')
  } else if (option === 'drop' && m.id === 'T04') {
    const b = board(m)
    const plan = alive(s, 'GE').map((u) => {
      const rally = group(u).endsWith('.1') ? '11:G7' : '11:E8',
        die = roll(s, 6),
        n = roll(s, 6)
      return { u, rally, die, n, h: b.scatter(rally, die, n) }
    })
    for (const { u, rally, die, n, h } of plan) {
      u.rallyAt = rally
      u.hex = h ?? null
      log(s, u.id + ' 伞降 ' + die + ' 方向 ' + n + ' 格 · ' + (h ?? '图外'))
    }
    for (const { u, h } of plan) {
      const r = roll(s)
      const bad = !h || terrain[b.cell(h).ground].cover
      if (bad || r > quality(u)) disrupt(s, u, bad || r === 10)
      u.lostOnDrop = u.loss
      if (!h) u.removed = true
      else if (!u.removed && at(s, h, 'US').length) s.assaults.set(h, 'GE')
      log(s, u.id + ' 着陆检定 ' + r + ' §16.1')
    }
    rally(m, s)
  } else throw Error('此练习不支持该条件')
}
export function rally(m: Scenario, s: State) {
  const b = board(m)
  for (const u of alive(s).filter((t) => t.rallyAt)) {
    const friendly = alive(s, u.side).filter((v) => group(v) === group(u))
    const near = friendly.filter((v) => b.distance(v.hex!, u.rallyAt!) <= 1)
    const steps = (vs: Token[]) => vs.reduce((n, v) => n + v.steps - v.loss, 0)
    const ready = near.some(officer) && steps(near.filter((v) => !v.broken && !v.regroup)) >= 4
    if (
      u.heroic ||
      steps(friendly) < 4 ||
      (ready && near.includes(u)) ||
      (!u.broken && alive(s, 'US').some((v) => b.distance(v.hex!, u.hex!) <= 2))
    )
      delete u.rallyAt
  }
}
export function illuminate(m: Scenario, s: State, u: Token, h: string) {
  const r = roll(s),
    d = r <= 5 ? roll(s) : 0
  const place = d >= 7 ? h : d ? board(m).scatter(h, d, 2) : undefined
  if (place) s.illumination[u.side] = place
  else s.illumination[u.side] = ''
  log(s, '照明 ' + r + (d ? ' · 精度 ' + d : '') + ' · ' + (place ?? '未照亮') + ' §17.4')
}
export function breach(m: Scenario, s: State, u: Token, h: string) {
  if (!u.hex || s.obstacles[u.hex] !== 'wire' || u.heroic) return true
  const b = board(m)
  if (!tank(u) && b.edge(h, u.side) <= b.edge(u.hex, u.side)) return true
  const r = roll(s),
    ok = tank(u) ? r < 10 : r <= 5
  if (ok) delete s.obstacles[u.hex]
  else if (!tank(u)) {
    u.pinnedWire = true
    s.wireTried.push(u.hex)
  }
  log(s, u.id + ' 突破铁丝网 ' + r + (ok ? ' 成功' : ' 受阻') + ' §19.2')
  return ok
}
export function mines(s: State, u: Token) {
  if (u.side === 'GE' || !u.hex || s.obstacles[u.hex] !== 'mine') return
  const die = roll(s)
  s.knownMine = true
  log(s, u.hex + ' 触雷 ' + die + ' §19.1')
  if (tank(u) && die >= 9) fault(s, u)
  if (!tank(u) && die === 10) wound(s, u)
}
export function pool(s: State, u: Token, kind = '步兵分队') {
  return counters.filter(
    (c) =>
      !c.dummy &&
      c.kind === kind &&
      c.id.startsWith(group(u) + '.') &&
      !s.units.some((v) => !v.removed && (v.replacement ?? v.id) === c.id),
  )
}
function display(u: Token, c: Counter) {
  u.file = c.front.file
  u.back = c.back?.file
  u.kind = u.label = c.kind
  u.replacement = c.id
}
export function split(s: State, u: Token) {
  const available = pool(s, u)
  const first = pick(s, available)
  const others = available.filter((c) => c !== first)
  const mixed = others.filter((c) => c.front.sav !== first.front.sav)
  const second = pick(s, u.side === 'GE' && mixed.length ? mixed : others)
  u.steps = 1
  u.split = u.id
  u.spent = false
  const v = { ...u, id: group(u) + '.section' + s.units.length }
  display(u, first)
  display(v, second)
  s.units.push(v)
  log(s, u.split + ' 拆分为 ' + first.id + ' 和 ' + second.id + ' §10.3.2')
}
export function merge(s: State) {
  for (const u of alive(s)) {
    if (!foot(u) || u.removed || u.steps - u.loss !== 1 || u.carrier) continue
    const v = at(s, u.hex!, u.side).find(
      (v) => v !== u && foot(v) && !v.carrier && group(v) === group(u) && v.steps - v.loss === 1,
    )
    if (!v) continue
    const available = pool(s, u, '步兵班')
    if (!soviet(u) && !available.length) continue
    const carry = u.loss + v.loss
    const mismatch = !!u.regroup !== !!v.regroup || !!u.broken !== !!v.broken
    if (mismatch) {
      const affected = roll(s) > 6
      u.broken = affected && !!(u.broken || v.broken)
      u.regroup = affected && !u.broken && !!(u.regroup || v.regroup)
    }
    u.concealed = !!u.concealed && !!v.concealed
    u.hidden = u.hidden && v.hidden
    u.flipped = !!u.broken
    v.lostOnDrop = (v.lostOnDrop ?? 0) + (u.lostOnDrop ?? 0)
    delete u.lostOnDrop
    u.loss = 0
    u.steps = 2
    delete u.split
    v.removed = true
    v.steps = v.loss = carry
    v.merged = true
    if (!soviet(u)) display(u, pick(s, available))
    log(s, u.hex + ' 同排步兵组合并为班 §10.3.3')
  }
}
export function riders(s: State, u: Token) {
  return alive(s, u.side).filter((v) => v.carrier === u.id)
}
export function loadable(s: State, u: Token, v: Token) {
  const list = [...riders(s, v), u]
  return (
    tank(v) &&
    !v.moving &&
    !v.fault &&
    !tank(u) &&
    !u.carrier &&
    !u.broken &&
    list.reduce((n, t) => n + t.steps - t.loss, 0) <= 2 &&
    list.filter(officer).length <= 1 &&
    list.filter((t) => !t.steps && !officer(t)).length <= 1 &&
    fit(at(s, v.hex!, v.side))
  )
}
