import { RetreatChoice, routeId } from '../rules/retreat.ts'
import type { Opponent } from './opponent.ts'
import {
  belongs,
  commands,
  officer,
  soviet,
  foot,
  maxAssault,
  log,
  stats,
  at,
  fit,
  tank,
} from '../rules/field.ts'
import { AidChoice, assaultValueAt, mortarValue } from '../rules/effects.ts'
import { fieldPlacements } from './placements.ts'
import { drill } from '../rules/special.ts'
import { army, control, start, type State as AutoState, type Base } from '../rules/field.ts'
import { activation, companyOf, choices, orders, choose, type Order } from '../rules/orders.ts'
import { activateGroup, deploy, execute } from '../rules/sequence.ts'
import { marks, assaultMark } from '../content/marks.ts'
import { roster, scenario, type Scenario, type Token } from '../content/scenarios.ts'
import { nextRoll } from '../engine/core.ts'
import { enemy, nation, type Side } from '../rules/model.ts'
import { casualtyPoints, minutes } from '../rules/values.ts'

export type TableRecord = {
  ai?: Opponent
  coaches?: Partial<Record<Side, Opponent>>
  firstManual?: Partial<Record<Side, number>>
  firstAuto?: Partial<Record<Side, number>>
  checkpoints?: number[]
  imported?: boolean
  version: 'table-1' | 'table-2'
  mission: string
  revision: number
  seed: number
  actions: string[]
}
export function newTable(id: string, seed: number): TableRecord {
  return { version: 'table-2', mission: scenario(id).id, revision: scenario(id).revision, seed, actions: [] }
}
type Control = Record<string, Side | null>
type State = Base
export function evaluate(
  m: Scenario,
  control: Control,
  loss: Record<Side, number>,
  elapsed: number,
  units: Token[] = [],
) {
  const a = m.attacker,
    d = enemy(a)
  const held = m.board.cells.filter((c) => control[c.key] === a)
  const church = held.some((c) => c.church)
  const village = m.objective.type === 'clearVillage'
  const cleared =
    village &&
    !units.some(
      (u) =>
        u.hex &&
        !u.removed &&
        u.side !== a &&
        u.steps &&
        !tank(u) &&
        !u.broken &&
        m.board.cells.some((c) => c.points && c.key === u.hex),
    )
  const count = village ? Number(cleared) : held.reduce((n, c) => n + c.points, 0)
  const complete = village
    ? cleared
    : count >= m.objective.required && (m.objective.type === 'buildingPoints' || church)
  const diff = loss[a] - loss[d],
    losingSide = diff < 0 ? d : a,
    nationality =
      m.forces[losingSide].nationality ??
      ((m.training?.soviet || m.forces.US.nationality === 'SU') && losingSide === 'US' ? 'SU' : losingSide),
    cp = casualtyPoints(diff, nationality),
    total = elapsed + cp
  const { attackerMax, defenderMin, endScore } = m.victory
  const exceeded = diff > m.forces[a].cdl ? a : -diff > m.forces[d].cdl ? d : null
  let result = ''
  if (m.training) {
    const win = exceeded
      ? enemy(exceeded)
      : complete && total <= attackerMax
        ? a
        : elapsed >= m.training.limit || total >= endScore
          ? d
          : null
    if (win)
      result =
        army(m, win) +
        '胜 · ' +
        (exceeded
          ? '伤亡差超限'
          : complete && win === a
            ? '达成目标'
            : total >= endScore
              ? '得分超限'
              : '时间耗尽') +
        ' · ' +
        total +
        ' 分'
  } else if (exceeded) result = army(m, enemy(exceeded)) + '胜 · ' + army(m, exceeded) + '伤亡差超限'
  else if (complete || total >= endScore) {
    const victory =
      total <= attackerMax ? army(m, a) + '胜' : total >= defenderMin ? army(m, d) + '胜' : '平局'
    result = victory + ' · ' + (complete ? '达成目标' : '得分达上限') + ' · ' + total + ' 分'
  }
  return { church, count, complete, loss, diff, cp, total, result }
}
function initial(m: Scenario, seed: number): State {
  const control: Control = {}
  for (const c of m.board.cells) {
    if (c.points || c.church)
      control[c.key] = m.forces[m.attacker].deployment.mode === 'entry' ? enemy(m.attacker) : (c.zone ?? null)
  }
  return {
    turn: 1,
    elapsed: 0,
    initiative: m.initial,
    seat: m.firstSetup,
    setup: true,
    units: roster(m, seed ^ 0x16ab3d71),
    control,
    assaults: new Map(),
    result: '',
    note: '',
    seed,
  }
}
const onMap = (u: Token) => u.hex !== null && !u.removed
// A tank's control lasts only during occupation. Remember the other side's
// previous control until an uncontested non-vehicular combat unit takes over.
function trackOccupation(s: State, key: string | null, entering?: Side) {
  if (!key) return
  const stack = s.units.filter((u) => onMap(u) && u.hex === key)
  if (!stack.some((u) => u.side === 'US') || !stack.some((u) => u.side === 'GE')) s.assaults.delete(key)
  else if (entering && !s.assaults.has(key)) s.assaults.set(key, entering)
  if (!Object.hasOwn(s.control, key)) return
  const troop = stack.find((u) => u.steps && u.kind !== '坦克')
  if (troop && stack.every((u) => u.side === troop.side)) s.control[key] = troop.side
}
function score(m: Scenario, s: State) {
  const control = { ...s.control }
  const loss = { US: 0, GE: 0 }
  for (const u of s.units) loss[u.side] += Math.max(0, u.loss - (u.lostOnDrop ?? 0))
  for (const key of Object.keys(control)) {
    const stack = s.units.filter((u) => onMap(u) && u.hex === key)
    if (stack.some((u) => u.side === 'GE') && stack.some((u) => u.side === 'US')) control[key] = null
    else if (stack.some((u) => u.kind === '坦克')) control[key] = stack[0].side
  }
  const points = evaluate(m, control, loss, s.elapsed, s.units)
  if (m.id === 'T03') {
    const has = (p: Side) => s.units.some((v) => v.side === p && !v.removed && v.steps)
    if (!has('US') || !has('GE'))
      points.result = (!has('US') && !has('GE') ? '平局' : has('US') ? '美军胜' : '德军胜') + ' · 坦克全损'
  }
  return { control, ...points }
}
function stackLimit(stack: Token[]) {
  const n = (kind: string) => stack.filter((u) => u.kind === kind).length
  const foot = stack.filter((u) => u.kind === '步兵班' || u.kind === '步兵分队')
  if (
    foot.reduce((a, u) => a + u.steps - u.loss, 0) > 6 ||
    n('机枪') > 2 ||
    n('坦克') > 2 ||
    n('军官') + n('轻型反坦克武器') > 2
  )
    throw Error('超过该格堆叠上限（§2.3）')
}
function apply(m: Scenario, s: State, action: string) {
  if (s.result || typeof action !== 'string' || action.length > 80) throw Error('剧本行动无效')
  const [kind, id, key, extra] = action.split('/')
  if (extra !== undefined || (key !== undefined && kind !== 'place')) throw Error('剧本行动格式有误')
  const side = s.seat
  const roll = () => {
    const r = nextRoll(s.seed)
    s.seed = r.seed
    return r.value
  }
  if (s.setup && side === m.firstSetup && m.objective.type === 'clearVillage') {
    if (kind === 'fort' && !key && m.objective.forts.includes(id)) {
      s.fort = id
      return
    }
    if (action === 'ready' && !s.fort) throw Error('请秘密选择加固建筑')
  }
  if (action === 'ready' && s.setup) {
    if (s.units.some((u) => u.side === side && !u.hex)) throw Error('请完成本方部署')
    const next = enemy(side)
    s.setup = side === m.firstSetup && m.forces[next].deployment.mode === 'setup'
    s.seat = s.setup ? next : s.initiative
    return
  }
  if (!s.setup) {
    if (action === 'swap') {
      s.seat = enemy(side)
      return
    }
    if (action === 'roll') {
      s.note = nation[side] + ' · D10 = ' + roll()
      return
    }
    if (action === 'initiative') {
      s.initiative = enemy(s.initiative)
      s.seat = s.initiative
      return
    }
    if (action === 'mortar' && m.forces[side].mortar?.recoveryMax) {
      const r = roll()
      s.note =
        '60 mm 恢复 · D10 = ' + r + (r <= m.forces[side].mortar!.recoveryMax! ? ' · 恢复成功' : ' · 未恢复')
      return
    }
    if (action === 'end') {
      s.assaults.clear()
      const t = roll()
      s.elapsed += minutes(t)
      s.note = '时间骰 ' + t + ' · +' + minutes(t) + ' 分钟'
      s.result = score(m, s).result
      if (!s.result) {
        const us = roll(),
          ge = roll()
        const usVal = us + (s.initiative === 'US' ? m.forces.US.initiative : 0)
        const geVal = ge + (s.initiative === 'GE' ? m.forces.GE.initiative : 0)
        s.initiative = usVal > geVal || (usVal === geVal && usVal % 2 === 0) ? 'US' : 'GE'
        s.seat = s.initiative
        s.turn++
        s.note += ' · 主动权 美 ' + us + '→' + usVal + ' / 德 ' + ge + '→' + geVal
        if ([us, ge].some((n) => n === 1 || n === 10)) s.note += ' · 请查随机事件 §18'
      }
      return
    }
  }
  const u = s.units.find((u) => u.id === id && u.side === side && !u.removed)
  if (!u) throw Error('请选择本方在场或待部署单位')
  if (kind === 'place') {
    const c = m.board.cells.find((c) => c.key === key)
    if (!c || c.excluded) throw Error('此格不在剧本范围内')
    const entry = !s.setup && !u.hex
    if ((s.setup || entry) && c.zone !== side) throw Error(m.forces[side].deployment.text)
    if (s.setup || entry)
      stackLimit([...s.units.filter((v) => v !== u && v.side === side && onMap(v) && v.hex === key), u])
    const previous = u.hex
    u.hex = key
    const z = m.forces[side].deployment
    if (s.setup && z.visibleHex) u.hidden = key.split(':')[1] !== z.visibleHex
    if (!s.setup) {
      trackOccupation(s, previous)
      trackOccupation(s, key, previous !== key ? side : undefined)
    }
    return
  }
  if (kind === 'hide' && u.kind === '轻型反坦克武器' && s.setup) {
    u.hidden = !u.hidden
    return
  }
  if (s.setup || !onMap(u)) throw Error('此单位尚未进入行动阶段')
  if (kind === 'flip' && u.back) {
    u.flipped = !u.flipped
    return
  }
  if (kind === 'reveal' && u.hidden) {
    u.hidden = false
    return
  }
  if (kind === 'loss') {
    u.loss = Math.min(u.steps, u.loss + 1)
    u.removed = u.loss === u.steps
    trackOccupation(s, u.hex)
    return
  }
  throw Error('无效剧本行动')
}
// A replay is authoritative. Cache only a validated prefix, never a client board.

function ipOptions(m: Scenario, s: AutoState) {
  if (!s.setup || s.seat === m.attacker || m.forbidIP) return []
  const seen = new Set<string>()
  return s.units.flatMap((u) => {
    const h = u.hex
    if (
      !h ||
      seen.has(h) ||
      u.side !== s.seat ||
      u.removed ||
      tank(u) ||
      u.kind === '轻型反坦克武器' ||
      (s.obstacles[h] && s.obstacles[h] !== 'ip')
    )
      return []
    const c = m.board.cells.find((c) => c.key === h)!
    if (c.church || ['wood', 'stone'].includes(c.ground)) return []
    seen.add(h)
    return [{ id: 'ip/' + u.id, hex: h, placed: s.obstacles[h] === 'ip' }]
  })
}
function aliases(s: Base) {
  const map = new Map<string, string>()
  if (!s.result)
    for (const u of s.units)
      if (u.side !== s.seat && (u.concealed || u.hidden)) map.set(u.id, '匿' + (map.size + 1))
  const ids = [...map.keys()].sort((a, b) => b.length - a.length)
  const pattern = ids.length ? new RegExp(ids.map((id) => id.replaceAll('.', '\\.')).join('|'), 'g') : null
  return (value: string) => (pattern ? value.replace(pattern, (id) => map.get(id)!) : value)
}
function preview(s: AutoState, m: Scenario, h: string, side: Side, extra: Token[]) {
  const pending = s.units
    .filter(
      (u) =>
        !u.removed &&
        u.hex &&
        u.side === side &&
        s.charges[u.id] === h &&
        u.hex !== h &&
        (!u.hidden || u.side === s.seat) &&
        !extra.some((t) => t.id === u.id),
    )
    .map((u) => ({ ...u, from: u.hex! }))
  const a = [...at(s, h, side), ...pending, ...extra],
    d = at(s, h, enemy(side))
  if (!a.length || !d.length || [...a, ...d].some((t) => (t.hidden || t.concealed) && t.side !== s.seat))
    return null
  if (
    (d.every((v) => v.fault) && a.some((u) => tank(u) && !u.fault)) ||
    (d.every((v) => v.kind === '轻型反坦克武器') && a.some((v) => v.steps && !v.broken && !v.fault))
  )
    return { note: '守方直接损失，无需掷骰' }

  if ([...a, ...d].every(tank)) return { note: '纯装甲突击，比较反坦克值' }
  if ([...a, ...d].every((t) => !t.steps)) return { note: '非战斗单位比较素质' }
  return {
    ...assaultValueAt(m, s, h, maxAssault(a), maxAssault(d)),
    optimized: a.length > 1 || d.length > 1,
    note: '',
  }
}
function stackOrders(m: Scenario, s: AutoState, legal: ReturnType<typeof orders>) {
  const batches: Record<string, { id: string; members: string[]; preview: ReturnType<typeof preview> }> = {}
  const routes = legal.filter((o) => o.kind === 'move' || o.kind === 'assault')
  for (const o of routes) {
    if (o.escortOnly) continue
    const lead = s.units.find((t) => t.id === o.unit)!
    if (!lead.hex) continue
    const friends = at(s, lead.hex, s.seat)
    if (friends.length < 2) continue
    const temp = { ...s, groups: [...s.groups] },
      members = [lead],
      ids = [o.id],
      attack = o.kind === 'assault',
      h = o.hex!
    activateGroup(m, temp, lead)
    for (const t of friends) {
      if (t === lead || !choices(m, temp, t)) continue
      const next = routes.find(
        (q) => q.unit === t.id && q.hex === h && q.kind === o.kind && String(q.path) === String(o.path),
      )
      if (
        !next ||
        (next.escortOnly && !foot(lead) && !tank(lead)) ||
        !(o.path ?? [h]).every((k) => {
          const assault = attack && k === h
          return fit([
            ...at(s, k, s.seat),
            ...(assault
              ? s.units.filter((v) => s.charges[v.id] === k && !v.removed && v.side === s.seat)
              : []),
            ...members,
            t,
          ])
        })
      )
        continue
      members.push(t)
      ids.push(next.id)
      activateGroup(m, temp, t)
    }
    if (ids.length > 1)
      batches[o.id] = {
        id: 'stack:' + ids.join('|'),
        members: members.map((t) => t.id),
        preview: attack
          ? preview(
              s,
              m,
              h,
              s.assaults.get(h) ?? s.seat,
              members.map((t) => ({ ...t, moving: tank(t) || t.moving, from: o.path?.at(-2) ?? lead.hex! })),
            )
          : null,
      }
  }
  for (const o of routes.filter((t) => t.escortOnly)) {
    const shared = Object.values(batches).find((b) => b.id.split('|').includes(o.id))
    if (shared) batches[o.id] = shared
  }
  return batches
}
const cache = new Map<string, { key: string; actions: string[]; state: AutoState }>()

function planned(m: Scenario, s: AutoState, path: string[]) {
  if (
    !Array.isArray(path) ||
    path.length > 12 ||
    path.some((k) => typeof k !== 'string' || !m.board.cells.some((c) => c.key === k))
  )
    throw Error('无效路径')
  return orders(m, s, path, true).filter(
    (o) =>
      ['move', 'enter', 'withdraw', 'reverse', 'assault'].includes(o.kind) &&
      o.path &&
      o.path.length >= path.length &&
      o.path.length <= path.length + 1 &&
      path.every((k, i) => k === o.path![i]),
  )
}
function autoGame(
  m: Scenario,
  r: TableRecord,
  id: string,
  prefix?: string[],
  assaultPlan?: { unit: string; together: boolean },
) {
  const key = [r.version, m.id, r.revision, r.seed].join('/')
  const old = cache.get(id)
  const match =
    old &&
    old.key === key &&
    old.actions.length <= r.actions.length &&
    old.actions.every((v, i) => v === r.actions[i])
  let s = match ? structuredClone(old.state) : start(m, initial(m, r.seed))
  // A saved command plus its answers is replayed from the same RNG state on resume.
  function step(input: string) {
    if (typeof input !== 'string') throw Error('无效指令')
    const live = input.startsWith('live:')
    let command = live ? input.slice(5) : input
    const pending = s.pendingRetreat ?? s.pendingAid
    const answers = pending ? [...pending.answers] : []
    if (pending) {
      if ('hexes' in pending) {
        if (command !== 'aid/skip' && !pending.hexes.some((h) => 'aid/' + h === command))
          throw Error('请选择可协助的格')
        answers.push(command)
      } else {
        const picked = pending.options.find((t) => routeId(t) === command)
        if (!picked) throw Error('请选择合法的撤退路径')
        answers.push(routeId(picked))
      }
      command = pending.command
      s = structuredClone(pending.before)
    }
    if (!live && !pending) {
      s.legacyRetreat = true
      applyOne(command)
      delete s.legacyRetreat
      return
    }
    const before = structuredClone(s)
    s.retreatInput = [...answers]
    try {
      applyOne(command)
      if (s.retreatInput.length) throw Error('撤退选择与当前战局不符')
      if (s.phase === 'act' && s.groups.length && !s.company) s.company = companyOf(s.groups[0])
    } catch (e) {
      if (e instanceof AidChoice) {
        s.pendingAid = { before, command, answers, unit: e.unit, hexes: e.hexes }
        s.seat = s.units.find((t) => t.id === e.unit)!.side
        log(s, e.unit + ' · 掷骰前选择一个受协助格 §13.1')
        return
      }
      if (!(e instanceof RetreatChoice)) throw e
      s.pendingRetreat = { before, command, answers, unit: e.unit, options: e.options }
      s.seat = s.units.find((t) => t.id === e.unit)!.side
      log(s, army(m, s.seat) + ' · ' + e.unit + ' 选择撤退路径与距离 §14.3.3')
    } finally {
      delete s.retreatInput
    }
  }
  function applyOne(action: string) {
    if (s.result || typeof action !== 'string' || action.length > 512) throw Error('无效指令')
    if (action === 'setupIP' && m.training && !m.forbidIP && !s.setup && !s.log.length && s.turn === 1) {
      s.setup = true
      s.seat = enemy(m.attacker)
      return
    }
    if (m.training && s.setup) {
      if (action === 'ready' || action === 'auto') {
        s.setup = false
        s.seat = m.initial
        log(s, '防守方完成野战工事部署 §20.7')
        return
      }
      if (!action.startsWith('ip/')) throw Error('练习仅可设置野战工事')
    }
    if (action.startsWith('variant/')) return drill(m, s, action.slice(8))
    if (s.setup) {
      if (action.startsWith('ip/') && s.seat !== m.attacker) {
        const u = s.units.find((t) => t.side === s.seat && t.id === action.slice(3))
        if (
          !u?.hex ||
          u.kind === '坦克' ||
          u.kind === '轻型反坦克武器' ||
          ['stone', 'wood'].includes(m.board.cells.find((c) => c.key === u.hex)!.ground)
        )
          throw Error('工事须配置在防守步兵或军官所在的非建筑格')
        if (!ipOptions(m, s).some((o) => o.hex === u.hex)) throw Error('该格不可放置野战工事')
        if (s.obstacles[u.hex]) delete s.obstacles[u.hex]
        else s.obstacles[u.hex] = 'ip'
        return
      }
      if (action === 'deploy' && !s.units.some((u) => u.side === s.seat && !u.hex)) throw Error('部署已完成')
      if (action === 'auto' || action === 'deploy') {
        if (!s.fort && m.objective.type === 'clearVillage') {
          const forts = m.objective.forts
          s.fort = forts[nextRoll(s.seed ^ 0x1ab, forts.length).value - 1]
        }
        deploy(m, s)
        if (action === 'deploy') return
        action = 'ready'
      }
      const side = s.seat
      const allowedIP = ipOptions(m, s)
      apply(m, s, action)
      for (const o of allowedIP)
        if (
          o.placed &&
          !s.units.some((u) => u.side === side && u.hex === o.hex && !tank(u) && u.kind !== '轻型反坦克武器')
        )
          delete s.obstacles[o.hex]
      if (action === 'ready') log(s, army(m, side) + ' 完成部署 §20.7')
      else if (action.startsWith('place/')) log(s, army(m, side) + ' 调整部署 §20.7')
      if (!s.setup) {
        for (const h in s.obstacles)
          if (!s.units.some((u) => u.hex === h && u.kind !== '坦克' && u.kind !== '轻型反坦克武器'))
            delete s.obstacles[h]
        for (const u of s.units) if (u.hex) control(s, u.hex)
      }
      return
    }
    if (action.startsWith('company/') || action.startsWith('platoon/')) {
      const a = activation(m, s),
        [kind, id, ...extra] = action.split('/')
      if (!a || extra.length || !id) throw Error('当前不能选择编制')
      if (kind === 'company') {
        if (a.company || !a.companies.includes(id)) throw Error('不可选择该连')
        s.company = id
        log(s, '选定作战连 ' + id + ' §6')
      } else {
        if (!(s.groups.length ? a.joint : a.platoons).includes(id)) throw Error('不可激活该排')
        s.company ??= companyOf(id)
        s.groups.push(id)
        s.explicitPlatoon = true
        log(s, '激活作战排 ' + id + ' §7')
      }
      return
    }
    const route = action.startsWith('plan:') ? action.slice(5).split(';') : undefined
    const legal = route
      ? planned(m, s, route[0].split(',')).filter((o) => o.path!.join(',') === route[0])
      : orders(m, s, undefined, action.startsWith('stack:'))
    if (route) {
      if (route.length !== 2 || !legal.length) throw Error('路径不可用')
      action = route[1]
      if (action === 'auto') throw Error('无效路径指令')
    }

    if (action.startsWith('stack:')) {
      const ids = action.slice(6).split('|')
      if (
        stackOrders(m, s, legal)[ids[0]]?.id !== action &&
        (!s.legacyRetreat ||
          stackOrders(
            m,
            s,
            legal.filter((o) => !o.escortOnly),
          )[ids[0]]?.id !== action)
      )
        throw Error('同行编制或路径无效')
      // Validate against a single departure position. Stop the column on unexpected contact.
      log(s, '一同行动 · ' + ids.map((id) => legal.find((o) => o.id === id)?.unit).join('、'))
      for (const id of ids) {
        const next = legal.find((o) => o.id === id)!
        const unit = s.units.find((t) => t.id === next.unit)!
        execute(m, s, next, () => score(m, s).result)
        if (
          unit.removed ||
          unit.hex !==
            (next.kind === 'assault' && (next.path?.length ?? 0) > 1 ? next.path!.at(-2) : next.hex)
        )
          break
      }
      return
    }
    const mask = aliases(s)
    const o =
      action === 'auto' ? choose(m, s, legal) : legal.find((o) => o.id === action || mask(o.id) === action)
    if (!o || o.escortOnly) throw Error('此阶段不能执行该指令，请按高亮提示行动')
    execute(m, s, o, () => {
      const q = score(m, s)
      log(
        s,
        '胜负检查 · 目标 ' +
          q.count +
          '/' +
          m.objective.required +
          '（' +
          (q.complete ? '达成' : '未达成') +
          '） · 伤亡差 ' +
          q.diff +
          ' · 时间 ' +
          s.elapsed +
          ' ＋ 伤亡分 ' +
          q.cp +
          ' = ' +
          q.total +
          ' 分' +
          (q.result ? '' : ' · 继续推演'),
      )
      return q.result
    })
  }
  for (let i = match ? old.actions.length : 0; i < r.actions.length; i++) {
    const a = r.actions[i]
    if (a === 'round' && !s.setup && !s.result) {
      const turn = s.turn
      let limit = 200
      while (!s.result && s.turn === turn && limit-- > 0) step('auto')
      if (limit <= 0) throw Error('单回合行动数超出范围')
    } else step(a)
  }
  const pending = s.pendingRetreat
  let legal: Order[] = s.pendingAid
    ? [
        ...s.pendingAid.hexes.map((h) => {
          const leader = s.units.find((t) => t.id === s.pendingAid!.unit)!
          const names = at(s, h, leader.side)
            .filter((t) => t !== leader && soviet(t) && !tank(t) && !t.carrier && belongs(leader, t))
            .map((t) => t.id)
          return { kind: 'aid', id: 'aid/' + h, hex: h, label: '协助 ' + h + ' · ' + names.join('、') }
        }),
        { kind: 'aid', id: 'aid/skip', label: '本次不协助' },
      ]
    : pending
      ? pending.options.map((t) => ({
          kind: 'retreat',
          id: routeId(t),
          unit: pending.unit,
          path: t.path,
          cost: t.cost,
          hex: t.path.at(-1),
          label: t.exit ? '撤出地图' : '结束撤退',
        }))
      : prefix
        ? planned(m, s, prefix)
        : orders(m, s, undefined, true)
  if (id) {
    if (cache.size >= 24) cache.delete(cache.keys().next().value!)
    cache.set(id, { key, actions: [...r.actions], state: structuredClone(s) })
  }

  const batches = stackOrders(m, s, legal)
  legal = legal.filter((o) => !o.escortOnly || batches[o.id])
  if (prefix && assaultPlan && !pending) {
    // Keep a waypoint only if a legal assault can still be completed through it.
    legal = legal.filter((o) => {
      if (o.unit !== assaultPlan.unit || !o.path || !['move', 'assault'].includes(o.kind)) return false
      if (assaultPlan.together && !batches[o.id]) return false
      if (o.kind === 'assault' || o.path.length === prefix.length) return true
      const onward = orders(m, s, o.path, true).filter(
        (t) => t.kind === 'assault' && t.path && t.path.length > o.path!.length,
      )
      const groups = assaultPlan.together ? stackOrders(m, s, onward) : undefined
      return onward.some((t) => t.unit === o.unit && (!groups || groups[t.id]))
    })
  }
  const arrows = Object.entries(s.charges).flatMap(([id, target]) => {
    const u = s.units.find((v) => v.id === id)
    if (!u?.hex || u.removed || (u.hidden && u.side !== s.seat)) return []
    return [
      {
        hex: u.hex,
        target,
        file: assaultMark(
          (m.training?.soviet || m.forces.US.nationality === 'SU') && u.side === 'US' ? 'SU' : u.side,
          true,
        ),
      },
    ]
  })
  const obstacles = Object.fromEntries(
    Object.entries(s.obstacles).filter(([h, k]) =>
      k === 'mine'
        ? s.knownMine || s.seat === 'GE'
        : k !== 'ip' || s.seat !== m.attacker || !s.units.some((v) => v.hidden && v.hex === h),
    ),
  )
  const visible = { ...s, obstacles, units: s.units.filter((t) => !t.hidden || t.side === s.seat) }
  const clashes = new Map(s.assaults)
  for (const u of visible.units)
    if (!u.removed && s.charges[u.id] && !clashes.has(s.charges[u.id])) clashes.set(s.charges[u.id], u.side)
  return {
    s,
    details: {
      commandRanges: Object.fromEntries(
        s.units
          .filter((u) => u.side === s.seat && soviet(u) && officer(u) && u.hex && !u.removed)
          .map((u) => [
            u.id,
            m.board.cells.filter((c) => !c.excluded && commands(m, s, u, c.key)).map((c) => c.key),
          ]),
      ),
      ipOptions: ipOptions(m, s),
      batches,
      arrows,
      intents: Object.fromEntries(
        legal
          .filter((o) => o.kind === 'assault')
          .map((o) => {
            const u = s.units.find((t) => t.id === o.unit)!
            return [
              o.id,
              preview(s, m, o.hex!, s.assaults.get(o.hex!) ?? u.side, [
                { ...u, moving: tank(u) || u.moving, from: o.path?.at(-2) ?? u.hex! },
              ]),
            ]
          }),
      ),
      obstacles,
      light: s.light,
      illumination: s.illumination,
      aid: s.pendingAid ? { unit: s.pendingAid.unit, hexes: s.pendingAid.hexes } : undefined,
      aidUsed: s.aidUsed ?? {},
      activation: s.pendingAid ? undefined : activation(m, s),
      retreat: pending
        ? { unit: pending.unit, options: pending.options.map((t) => ({ ...t, id: routeId(t) })) }
        : undefined,
      selecting: pending || s.pendingAid ? undefined : s.selection?.hex,
      selected: s.selection?.picks[s.seat] ?? [],
      phase: s.phase,
      groups: s.groups,
      done: s.done,
      joint: s.joint,

      orders: legal.map((o) => {
        if (o.hex && (o.kind === 'HE' || (o.kind === 'extend' && s.batteries[s.seat]?.ammo === 'HE')))
          Object.assign(o, mortarValue(m, visible, o.hex, s.seat))
        return o
      }),
      clashes: Object.fromEntries([...clashes].map(([h, side]) => [h, preview(s, m, h, side, [])])),

      batteries: Object.fromEntries(
        Object.entries(s.batteries).map(([side, bat]) => [
          side,
          side !== s.seat && s.units.some((u) => u.id === bat.observer && u.hidden)
            ? { state: bat.state, target: bat.target, ammo: bat.ammo }
            : bat,
        ]),
      ) as typeof s.batteries,
      markers: s.markers,
      log: s.log,
      charges: s.charges,
    },
  }
}
export function tableView(
  r: TableRecord,
  id: string,
  prefix?: string[],
  assaultPlan?: { unit: string; together: boolean },
) {
  const m = scenario(r.mission)
  if (
    (r.version !== 'table-1' && r.version !== 'table-2') ||
    ((m.training || m.objective.type === 'clearVillage') && r.version !== 'table-2') ||
    r.revision !== m.revision ||
    !Number.isInteger(r.seed) ||
    r.seed < 0 ||
    r.seed > 0xffffffff ||
    !Array.isArray(r.actions) ||
    r.actions.length > 5000
  )
    throw Error('剧本存档格式错误')
  const auto = r.version === 'table-2' ? autoGame(m, r, id, prefix, assaultPlan) : null
  const s = auto?.s ?? initial(m, r.seed)
  if (!auto) for (const action of r.actions) apply(m, s, action)
  const { seat, turn, elapsed, setup, initiative, note, result } = s
  const units = s.units.filter((u) => !u.removed && (u.side === seat || (!u.hidden && u.hex) || result))
  const tally = score(m, s)
  const view = {
    placements: fieldPlacements(
      m,
      s,
      units,
      tally.control,
      tally.loss.US - tally.loss.GE,
      auto?.s,
      auto?.details.obstacles,
    ),
    id,
    mission: m.id,
    fort: seat === m.firstSetup || result ? s.fort : undefined,
    ai: r.ai,
    canUndo: r.checkpoints ? !!r.checkpoints.length && !result : r.ai ? false : r.actions.length > 0,
    auto: auto?.details,
    seq: r.actions.length,
    // Preserve the original attacker across reinforcements without revealing a hidden contact.
    assaultMarkers: [...s.assaults]
      .filter(([hex, side]) =>
        [side, enemy(side)].every((team) => units.some((u) => !u.hidden && u.hex === hex && u.side === team)),
      )
      .map(([hex, side]) => ({
        hex,
        side,
        file: assaultMark(
          (m.training?.soviet || m.forces.US.nationality === 'SU') && side === 'US' ? 'SU' : side,
        ),
      })),
    faces: Object.fromEntries(units.filter((t) => t.side === seat).map((t) => [t.id, stats(t)])),
    units,
    seat,
    turn,
    elapsed,
    setup,
    initiative,
    note,
    result,
    score: tally,
  }
  const mask = aliases(s)
  const concealed = new Set(units.filter((u) => !result && u.side !== seat && u.concealed).map((u) => u.id))
  view.units = units.map((u): Token => {
    if (!concealed.has(u.id)) return u
    const team = (m.training?.soviet || m.forces.US.nationality === 'SU') && u.side === 'US' ? 'SU' : u.side
    return {
      id: u.id,
      side: u.side,
      hex: u.hex,
      kind: '隐匿',
      label: '隐匿单位',
      file: marks.find((m) => m.id === team + '.Concealment')!.front,
      concealed: true,
      steps: 0,
      loss: 0,
      flipped: false,
      hidden: false,
    }
  })
  view.placements = view.placements.filter(
    (p) => !p.unit || !concealed.has(p.unit) || p.kind === 'Concealment',
  )
  if (view.auto)
    view.auto = {
      ...view.auto,
      log: view.auto.log.map((line) =>
        [...concealed].some((id) => line.includes(id)) ? '隐匿单位行动' : line,
      ),
    }
  if (!result && s.units.some((u) => u.side !== seat && (u.hidden || u.concealed)))
    return JSON.parse(mask(JSON.stringify(view))) as typeof view
  return view
}
export type TableView = ReturnType<typeof tableView>
