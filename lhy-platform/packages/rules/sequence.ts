import { counters } from '../content/units.ts'
import type { Scenario, Token } from '../content/scenarios.ts'
import { charts } from '../rulebook/index.ts'
import { enemy, sides, type Side } from './model.ts'
import { coordination, minutes } from './values.ts'
import {
  maxAssault,
  diceText,
  breakdown,
  alive,
  army,
  at,
  attached,
  board,
  control,
  discover,
  exposed,
  fit,
  inCommand,
  stats,
  foot,
  group,
  log,
  officer,
  pick,
  reveal,
  roll,
  soviet,
  tank,
  type State,
} from './field.ts'
import { assault, bombard, fault, fire, quality, recover, restore, retreat, wound } from './effects.ts'
import { intercept } from './maneuver.ts'
import { breach, illuminate, merge, mines, rally, riders, split } from './special.ts'
import { companyOf, formation, remaining, type Order } from './orders.ts'

function event(m: Scenario, s: State, side: Side, raw: number) {
  const b = board(m),
    list = alive(s, side)
  if (raw === 1) {
    const v = alive(s, enemy(side)).find(
      (u) => u.concealed && !u.hidden && b.seen(s, u.hex!, side, s.light === 'night' ? 3 : 5),
    )
    if (v) for (const u of at(s, v.hex!, v.side)) u.concealed = false
    log(s, army(m, side) + ' 侦察 · ' + (v?.hex ?? '无可见目标'))
  }
  if (raw !== 10) return false
  const die = roll(s),
    i = m.training?.soviet || m.forces.US.nationality === 'SU' ? 3 : 1
  const name = charts.fate.rows.find((r) => die >= Number(r[i]) && die <= Number(r[i + 1]))![0]
  log(s, army(m, side) + ' 命运 ' + die + ' · ' + name + ' §18')
  if (name === '犹豫') return true
  if (name === '狙击手') {
    const officers = list.filter((u) => officer(u) && !u.hidden),
      vehicles = list.filter(tank)
    if (officers.length) wound(s, pick(s, officers))
    else if (vehicles.length) fault(s, pick(s, vehicles))
  }
  if (name === '恐慌' && list.length) {
    const h = pick(s, list).hex!
    for (const u of at(s, h, side)) {
      retreat(m, s, u, 4)
      u.spent = true
    }
  }
  if (name === '军医') {
    const pool = s.units.filter(
      (u) =>
        u.side === side &&
        !u.merged &&
        u.loss &&
        foot(u) &&
        list.some(
          (v) =>
            group(v) === group(u) && v !== u && fit([...at(s, v.hex!, side), { ...u, loss: u.loss - 1 }]),
        ),
    )
    if (pool.length) {
      const u = pick(s, pool),
        c = countersById(u)
      if (u.removed)
        u.hex = list.find(
          (v) => group(v) === group(u) && fit([...at(s, v.hex!, side), { ...u, loss: u.loss - 1 }]),
        )!.hex
      u.removed = false
      u.loss--
      if (u.lostOnDrop && u.loss < u.lostOnDrop) u.lostOnDrop = u.loss
      if (!u.loss) {
        u.file = c.front.file
        u.back = c.back?.file
        if (u.id === c.id) delete u.replacement
        else u.replacement = c.id
        u.kind = u.label = c.kind
      }
      restore(u)
      log(s, u.id + ' 归队')
      return false
    }
  }
  if (name === '恢复' || name === '军医') {
    const h = list.find((u) => u.fault || u.broken || u.regroup)?.hex
    if (h) for (const u of at(s, h, side)) restore(u)
  }
  return false
}
function countersById(u: Token) {
  const name = u.steps === 2 ? '步兵班' : '步兵分队'
  const available = counters.filter((c) => c.kind === name && c.id.startsWith(group(u) + '.') && !c.dummy)
  return available.find((c) => c.id === u.id) ?? available.find((c) => c.id === u.replacement) ?? available[0]
}
function initiative(m: Scenario, s: State) {
  const prev = s.initiative
  for (;;) {
    const a = roll(s),
      d = roll(s),
      x = a + (prev === 'US' ? m.forces.US.initiative : 0),
      y = d + (prev === 'GE' ? m.forces.GE.initiative : 0)
    log(s, '主动权 · ' + army(m, 'US') + ' ' + diceText(a, x - a) + ' / 德军 ' + diceText(d, y - d) + ' §6')
    const us = event(m, s, 'US', a),
      ge = event(m, s, 'GE', d)
    if (us && ge) continue
    s.initiative = us ? 'GE' : ge ? 'US' : x > y || (x === y && x % 2 === 0) ? 'US' : 'GE'
    break
  }
  const has = (p: Side) => m.id === 'T01' || alive(s, p).some((u) => tank(u) || officer(u))
  if (!has(s.initiative)) s.initiative = enemy(s.initiative)
  s.seat = s.initiative
  s.phase = has(s.initiative) && remaining(m, s).length ? 'act' : 'fire'
  log(s, army(m, s.initiative) + ' 掌握主动权')
}
function cleanup(m: Scenario, s: State, score: () => string) {
  const r = roll(s)
  s.elapsed += minutes(r)
  log(s, '时间骰 D10 = ' + r + ' · +' + minutes(r) + ' 分钟 · 累计 ' + s.elapsed + ' 分钟')
  const b = board(m)
  for (const u of s.units) {
    if (!u.spent) u.moving = false
    delete u.watch
    delete u.pinnedWire
    delete u.splitFired
    u.spent = false
    delete u.shot
    delete u.from
    delete u.advanced
    if (u.removed && u.returnAt && u.returnAt <= s.elapsed) {
      const v = alive(s, u.side).find(
        (v) => foot(v) && (soviet(u) || group(v) === group(u)) && fit([...at(s, v.hex!, u.side), u]),
      )
      if (v) {
        u.hex = v.hex
        u.hidden = v.hidden
        u.concealed = true
        u.removed = false
        delete u.returnAt
        restore(u)
        if (soviet(u)) u.flipped = true
        log(s, u.id + ' 归队 ' + v.hex)
      }
    }
  }
  s.advanced = []
  s.wireTried = []
  if (s.light === 'dawn' && s.elapsed >= 10) s.light = 'day'
  rally(m, s)
  merge(s)
  for (const u of alive(s)) {
    if (soviet(u) && !officer(u) && !u.heroic) {
      u.isolated = !u.carrier && !inCommand(m, s, u, u.hex!)
    }
    if (!b.seen(s, u.hex!, enemy(u.side))) u.concealed = true
    control(s, u.hex!)
  }
  log(s, '清理 · 更新单位状态与目标控制，检查胜负 §5')
  s.result = score()
  if (s.result) {
    log(s, s.result)
    return
  }
  s.turn++
  delete s.aidUsed
  s.groups = []
  delete s.company
  delete s.explicitPlatoon
  s.done = []
  s.joint = undefined
  s.current = []
  s.last = []
  s.passed = false
  initiative(m, s)
}
function adjust(m: Scenario, s: State) {
  s.illumination = {}
  const smoke = new Set<string>()
  s.markers = s.markers.filter((k) => {
    if (k.kind !== 'SMK') return false
    if (smoke.has(k.hex)) return true
    smoke.add(k.hex)
    return false
  })
  for (const side of sides) {
    const bat = s.batteries[side]
    if (!bat) continue
    if (bat.state === 'pending') {
      const r = roll(s),
        max = m.forces[side].mortar!.recoveryMax ?? 4
      if (r <= max) bat.state = 'ready'
      log(s, army(m, side) + ' 迫击炮恢复 ' + r + ' / ' + max + (r <= max ? ' 成功' : ' 失败'))
    } else if (
      bat.state === 'fired' &&
      at(s, bat.origin!, side).some((v) => !v.broken && !tank(v) && !v.regroup)
    )
      s.adjust.push(side)
    else if (bat.state !== 'ready') s.batteries[side] = { state: 'pending' }
  }
  if (s.adjust.length === 2 && roll(s) < roll(s)) s.adjust.reverse()
  s.phase = s.adjust.length ? 'adjust' : 'time'
  s.seat = s.adjust[0] ?? s.initiative
}
function moveTo(m: Scenario, s: State, u: Token, h: string) {
  const from = u.hex
  if (from) {
    if (!tank(u) && at(s, from, u.side).filter((v) => !tank(v)).length === 1) {
      for (const k of s.markers) if (k.kind === 'small' && k.hex === from && k.side !== u.side) k.hex = h
    }
    for (const k of s.markers) if (k.aim === u.id) k.hex = h
    u.from = from
    if (tank(u)) u.motionFrom = from
  }
  if (tank(u)) u.roadEntry = s.obstacles[h] === 'roadblock' ? (from ?? undefined) : undefined
  u.hex = h
  reveal(m, s, u)
  if (tank(u))
    for (const v of riders(s, u)) {
      v.hex = h
      v.hidden = false
      v.concealed = u.concealed
    }
  mines(s, u)
  control(s, h)
  if (at(s, h, enemy(u.side)).length && !s.assaults.has(h)) s.assaults.set(h, u.side)
}
function pass(m: Scenario, s: State) {
  const act = s.phase === 'act'
  log(s, army(m, s.seat) + (act ? ' 结束激活 §7' : s.current.length ? ' 结束反应 §8' : ' 跳过反应 §8'))
  if (act) {
    if (!s.groups.length && remaining(m, s).length) s.groups.push(remaining(m, s)[0])
    s.done.push(...s.groups)
  }
  discover(m, s)
  const stop = !act && s.passed && !s.current.length
  s.passed = !act && !s.current.length
  s.last = s.current
  s.current = []
  if (!stop) {
    s.phase = 'react'
    s.seat = enemy(s.seat)
    log(s, army(m, s.seat) + ' 反应')
    return
  }
  for (const [id, h] of Object.entries(s.charges)) {
    const u = s.units.find((v) => v.id === id)!
    if (!u.removed && !u.broken) moveTo(m, s, u, h)
  }
  s.charges = {}
  for (const u of s.units) {
    delete u.activity
    delete u.stopping
  }
  s.passed = false
  s.seat = s.initiative
  s.groups = []
  s.last = []
  delete s.explicitPlatoon
  if (s.company && !remaining(m, s).some((g) => companyOf(g) === s.company)) {
    delete s.company
    s.joint = undefined
  }
  s.phase = remaining(m, s).length ? 'act' : 'fire'
  log(s, s.phase === 'act' ? '选择下一个排' : '全部排完成激活，进入火力结算')
}
export function activateGroup(m: Scenario, s: State, u: Token) {
  if (s.phase === 'act') {
    let g = formation(m, s, u)
    if (((soviet(u) && officer(u)) || attached(u)) && !s.groups.length) g = remaining(m, s)[0]
    if (
      !s.groups.length ||
      (!s.explicitPlatoon &&
        s.joint &&
        s.groups.length === 1 &&
        !s.groups.includes(g) &&
        !attached(u) &&
        !(soviet(u) && officer(u)))
    )
      s.groups.push(g)
  }
}
function selectForAssault(s: State, h: string) {
  const attacker = s.assaults.get(h)!
  const selection = s.selection ?? { hex: h, attacker, picks: {} as Partial<Record<Side, string[]>> }
  for (const team of [attacker, enemy(attacker)]) {
    const stack = at(s, h, team)
    if (selection.picks[team] || stack.length <= 1) continue
    const picked = s.legacyRetreat
      ? stack
          .sort((x, y) => stats(y).assault - stats(x).assault)
          .reduce<Token[]>((a, u) => (fit([...a, u], true) ? [...a, u] : a), [])
      : maxAssault(stack)
    selection.picks[team] = picked.map((u) => u.id)
    s.selection = selection
    s.phase = 'assault'
    s.seat = team
    return true
  }
  return false
}
export function execute(m: Scenario, s: State, o: Order, score: () => string) {
  const side = s.seat,
    h = s.selection?.hex ?? o.hex!,
    k = o.kind
  if (k === 'select') {
    s.selection!.picks[side] = o.members!
    return
  }
  if (k === 'pass') return pass(m, s)
  if (k === 'coordinate') {
    const r = roll(s),
      drm = m.forces[side].coordination
    s.joint = r + drm >= Number(coordination)
    log(s, '联合激活 ' + r + ' → ' + (r + drm) + (s.joint ? ' 成功' : ' 失败') + ' §7.1')
    return
  }
  if (k === 'advance') {
    const v = s.units.find((t) => t.id === o.unit)!
    s.advanced.push(v.id)
    moveTo(m, s, v, h)
    log(s, v.id + ' 战后挺进 ' + h + ' §14.3.4')
    if (s.assaults.has(h)) {
      delete s.advance
      if (selectForAssault(s, h)) return
      assault(m, s, h)
      if (!s.advance) {
        s.seat = s.initiative
        if (s.assaults.size) s.phase = 'assault'
        else adjust(m, s)
      } else s.seat = (s as State).advance!.side
    }
    return
  }
  if (k === 'fire' || k === 'resolve' || k === 'commit' || k === 'stay') {
    if (k === 'fire') {
      log(s, '火力结算 §13')
      fire(m, s)
    } else if (k === 'stay') {
      log(s, army(m, side) + ' 结束挺进 §14.3.4')
      delete s.advance
      s.seat = s.initiative
    } else {
      if (selectForAssault(s, h)) return
      assault(m, s, h)
      delete s.selection
      s.seat = s.initiative
    }
    if (s.advance) {
      s.seat = s.advance.side
      s.phase = 'advance'
    } else if (s.assaults.size) s.phase = 'assault'
    else adjust(m, s)
    return
  }
  if (k === 'time') return cleanup(m, s, score)
  if (k === 'release' || k === 'extend') {
    const bat = s.batteries[side]!
    if (k === 'extend') {
      const r = roll(s)
      log(s, army(m, side) + ' 延伸炮击 ' + r + ' / 4 ' + (r <= 4 ? '成功' : '失败'))
      if (r <= 4)
        bombard(
          m,
          s,
          s.units.find((u) => u.id === o.unit)!,
          h,
          bat.ammo!,
          true,
        )
      else s.batteries[side] = { state: 'pending' }
    } else {
      s.batteries[side] = { state: 'pending' }
      log(s, army(m, side) + ' 停止炮击，等待恢复 §11.4.9')
    }
    s.adjust.shift()
    s.seat = s.adjust[0] ?? s.initiative
    s.phase = s.adjust.length ? 'adjust' : 'time'
    return
  }
  const u = s.units.find((v) => v.id === o.unit)!
  activateGroup(m, s, u)
  if (k === 'feint') {
    delete s.charges[u.id]
    if (!tank(u) && roll(s) > quality(u)) retreat(m, s, u, 2)
    log(s, u.id + ' 佯攻 §10.5.2.3')
    return
  }
  if (k === 'flare') return illuminate(m, s, u, h)
  if (k === 'split') return split(s, u)
  if (k === 'HE' || k === 'SMK') return bombard(m, s, u, h, k)
  const path: string[] = []
  u.stopping =
    tank(u) &&
    !!u.moving &&
    !['move', 'reverse', 'shift', 'shiftAT', 'bypass', 'overrun', 'assault', 'withdraw'].includes(k)
  u.activity = 'Maneuver'
  u.spent = true
  if (k === 'clearRoad') {
    const helpers = at(s, u.hex!, side).filter(
      (v) =>
        v !== u &&
        !v.spent &&
        !v.broken &&
        !v.regroup &&
        !v.fault &&
        !v.moving &&
        !v.carrier &&
        (v.kind === '步兵班' || tank(v)) &&
        group(v) === group(u),
    )
    for (const v of helpers) {
      v.spent = true
      v.activity = 'Maneuver'
      s.current.push({ id: v.id, path: [u.hex!] })
    }
    const die = roll(s),
      success = die - helpers.length <= 4
    if (success) delete s.obstacles[u.hex!]
    log(
      s,
      u.hex + ' 路障移除检定 ' + die + ' − ' + helpers.length + (success ? ' 成功' : ' 失败') + ' §4.1.17',
    )
  } else if (k === 'load') {
    u.carrier = o.target
    log(s, u.id + ' 搭乘 ' + o.target)
  } else if (k === 'unload') {
    const v = s.units.find((t) => t.id === u.carrier)!
    if (v.moving) v.stopping = true
    v.moving = false
    delete u.carrier
    log(s, u.id + ' 卸载')
    control(s, u.hex!)
  } else if (k === 'recover') recover(m, s, u)
  else if (k === 'watch' || k === 'stop') {
    u.watch = k === 'watch'
    u.moving = false
    log(s, u.id + (k === 'watch' ? ' 监视' : ' 停车'))
  } else if (o.target) {
    const anti = tank(s.units.find((v) => v.id === o.target)!)
    const shift = k === 'shift' || k === 'shiftAT' || k === 'relocate'
    if (k === 'haltFire' || k === 'latw') {
      const to = o.path![0]
      if (at(s, to, enemy(side)).length || !breach(m, s, u, to)) {
        log(s, u.id + ' 进路受阻')
        return
      }
      moveTo(m, s, u, to)
      path.push(to)
      if (u.removed || u.fault) return
    }
    if (o.second)
      s.markers.push({
        kind: anti ? 'anti' : 'small',
        hex: o.second.hex,
        source: u.id,
        side,
        aim: anti ? o.second.target : undefined,
        drm: o.second.drm,
        flank: o.second.flank,
      })
    s.markers.push({
      kind: anti ? 'anti' : 'small',
      hex: h,
      source: u.id,
      side,
      aim: anti ? o.target : undefined,
      drm: o.drm!,
      flank: o.flank,
    })
    if (u.split) for (const v of s.units) if (v.split === u.split) v.splitFired = true
    u.watch = false
    u.activity = 'Fire'
    u.shot = h
    u.moving = shift
    reveal(m, s, u, true)
    if (k === 'relocate') {
      const to = o.path![0]
      if (!at(s, to, enemy(side)).length && breach(m, s, u, to)) {
        moveTo(m, s, u, to)
        path.push(to)
      }
    }
    if (o.second)
      log(
        s,
        u.id +
          ' → ' +
          o.second.hex +
          ' 分散射击 · ' +
          breakdown(o.second.parts, o.second.drm) +
          ' · 总修正 ' +
          o.second.drm +
          ' §11',
      )
    log(
      s,
      u.id +
        (o.second ? ' 分散开火 ' + o.second.hex + ' / ' + o.second.drm : '') +
        ' → ' +
        h +
        (anti ? ' 反坦克' : ' 轻武器') +
        (o.flank ? ' 侧击' : '') +
        ' DRM ' +
        o.drm +
        '（' +
        breakdown(o.parts, o.drm!) +
        '） §11',
    )
  } else {
    if (tank(u)) {
      u.moving = true
      u.advanced = k === 'reverse'
    }
    if (k === 'withdraw' && !u.isolated) u.regroup = false
    const origin = u.hex
    const route = o.path ?? [h]
    for (const step of route) {
      if (!breach(m, s, u, step)) break
      if (u.hex && s.markers.some((t) => t.kind === 'HE' && t.hex === u.hex)) {
        const loss = u.loss
        fire(m, s, u)
        if (u.removed || u.fault) break
        if (u.broken || loss !== u.loss) {
          retreat(m, s, u, 2)
          break
        }
      }
      const hidden = at(s, step, enemy(side)).filter((v) => v.hidden)
      if (hidden.length) {
        for (const v of hidden) {
          v.hidden = false
          v.concealed = true
        }
        log(s, '在 ' + step + ' 遭遇隐藏单位，停止移动 §20.9')
        if (
          u.hex &&
          foot(u) &&
          !u.broken &&
          k !== 'withdraw' &&
          fit([...at(s, step, side), ...alive(s, side).filter((t) => s.charges[t.id] === step), u])
        )
          s.charges[u.id] = step
        break
      }
      if (k === 'assault' && route.length > 1 && step === h) {
        s.charges[u.id] = h
        break
      }
      if (step === o.via && (k === 'bypass' || k === 'overrun')) {
        intercept(m, s, u, o)
        path.push(step)
        if (u.removed || u.fault) break
        continue
      }
      moveTo(m, s, u, step)
      path.push(step)
      if (k === 'withdraw' && exposed(s, m, u, step)) u.regroup = true
      if (u.removed || u.fault || (u.broken && k !== 'withdraw')) break
    }
    log(
      s,
      u.id +
        ' ' +
        (k === 'assault'
          ? '突击 ' + h
          : k === 'withdraw'
            ? '撤离'
            : k === 'enter'
              ? '入场'
              : k === 'reverse'
                ? '倒车'
                : '移动') +
        ' · ' +
        ([origin, ...path].filter(Boolean).join(' → ') || u.hex || '未入场') +
        (o.cost !== undefined ? ' · 指令 ' + o.cost + ' MP' : '') +
        (s.charges[u.id] ? ' · 待突击' : '') +
        ' §10',
    )
  }
  if (u.hex && !u.removed) s.current.push({ id: u.id, path: path.length ? path : [u.hex] })
}
export function deploy(m: Scenario, s: State) {
  const b = board(m),
    side = s.seat
  const candidates = b.cells.filter((c) => c.zone === side)
  for (const u of s.units.filter((v) => v.side === side && !v.hex)) {
    const leader = alive(s, side).find((v) => group(v) === group(u) && officer(v))
    const weight = (h: string) => {
      const c = b.cell(h),
        d = leader ? b.distance(h, leader.hex!) : 0
      const aim = Math.min(...b.cells.filter((t) => t.points || t.church).map((t) => b.distance(h, t.key)))
      return (
        aim +
        (d > 2 ? d * 2 : 0) +
        at(s, h, side).length * 3 +
        Number(c.half) * 2 -
        Number(c.church) * 2 +
        Number(tank(u) && ['dense', 'forest'].includes(c.ground)) * 5
      )
    }
    const options = candidates
      .filter((c) => fit([...at(s, c.key, side), u]))
      .map((c) => ({ c, cost: weight(c.key) }))
    options.sort((a, d) => a.cost - d.cost)
    u.hex = options[0].c.key
    if (m.forces[side].deployment.visibleHex === u.hex.split(':')[1]) u.hidden = false
    if (u.kind === '轻型反坦克武器') u.hidden = true
  }
  log(s, army(m, side) + ' 完成布阵')
}
