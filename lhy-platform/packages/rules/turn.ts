import { coordination, minutes } from './values.ts'
import { Transaction } from '../engine/core.ts'
import { type Hex } from '../engine/hex.ts'
import {
  arrival,
  at,
  VERSION,
  LEGACY,
  die,
  enemy,
  nation,
  score,
  troops,
  unit,
  update,
  type Action,
  type Mission,
  type Module,
  type Side,
  type State,
  type Tx,
  type Unit,
} from './model.ts'
import { losesCover, options, seen } from './queries.ts'
import { recover, resolveAssault, resolveFire } from './combat.ts'

export function initiative(us: number, ge: number): Side {
  return us === ge ? (us % 2 ? 'GE' : 'US') : us > ge ? 'US' : 'GE'
}
export { minutes }
function activate(tx: Tx, platoons: number[]) {
  const s = tx.state
  tx.emit(
    'activate',
    '6 / 7',
    nation[s.active] + ' · 第 ' + platoons.join('、') + ' 排激活',
    {
      phase: 'act',
      platoons,
      actor: s.active,
      pending: s.pending.filter((p) => !platoons.includes(p)),
      cycle: s.cycle + 1,
      current: [],
      previous: [],
      passes: 0,
    },
    { side: s.active },
  )
}
function nextPlatoon(tx: Tx) {
  const s = tx.state
  if (s.pending.length === 1) activate(tx, s.pending)
  else if (s.pending.length > 1)
    tx.emit('select', '6.0', nation[s.active] + ' 选择激活排', {
      phase: 'select',
      actor: s.active,
      platoons: [],
      current: [],
      previous: [],
    })
  else
    tx.emit('phase', '5.III', '激活结束，进入火力结算', {
      phase: 'fire',
      actor: s.active,
      platoons: [],
      current: [],
      previous: [],
    })
}
function begin(tx: Tx) {
  const s = tx.state
  let side = s.mission.initial
  if (s.turn > 1) {
    const us = s.active === 'US' ? s.mission.initiative.US : 0,
      ge = s.active === 'GE' ? s.mission.initiative.GE : 0
    side = initiative(die(tx, 'US', '5.I', '主动权', us) + us, die(tx, 'GE', '5.I', '主动权', ge) + ge)
  }
  tx.emit(
    'initiative',
    '5.I / 20.2',
    nation[side] + (s.turn === 1 ? ' 按任务设置先手' : ' 获得主动权'),
    {
      active: side,
      actor: side,
      coordinated: false,
      pending: [...new Set(troops(s, side).map((u) => u.platoon))].sort(),
    },
    { side },
  )
  nextPlatoon(tx)
}
export function setup(m: Mission, seed: number, version = VERSION) {
  const initial: State = {
    mission: m,
    version,
    seed,
    turn: 1,
    elapsed: 0,
    phase: 'initiative',
    active: m.initial,
    actor: m.initial,
    control: Object.fromEntries(m.objectives.map((h) => [h, 'GE'])) as Record<Hex, Side>,
    units: m.start,
    pending: [],
    platoons: [],
    coordinated: false,
    current: [],
    previous: [],
    passes: 0,
    cycle: 0,
    markers: [],
    clashes: [],
    result: null,
  }
  const tx = new Transaction(initial)
  begin(tx)
  return { initial, ...tx }
}
export const command: Module = {
  id: 'command',
  actions(s) {
    if (s.phase !== 'select') return []
    const list: Action[] = s.pending.map((n) => ({
      kind: 'activate',
      id: 'activate/' + n,
      label: '激活第 ' + n + ' 排',
      platoons: [n],
    }))
    if (!s.coordinated && s.pending.length > 1)
      list.push({ kind: 'coordinate', id: 'coordinate', label: '尝试联合激活 · ' + coordination + '+' })
    return list
  },
  apply(tx, a) {
    if (a.kind === 'activate' && a.platoons) return activate(tx, a.platoons)
    const ok = die(tx, tx.state.active, '7.1', '联合激活 ≥ ' + coordination) >= coordination
    tx.emit('coordinate', '7.1', ok ? '联合激活成功' : '未能联合，请选择一个排', { coordinated: true })
    if (ok) activate(tx, tx.state.pending.slice(0, 2))
  },
}

function relocate(tx: Tx, u: Unit, path: Hex[], attack: boolean) {
  const s = tx.state,
    hex = path.at(-1) ?? u.hex
  const revealed = path.some((h) => losesCover(s, u, h))
  const control = { ...s.control }
  for (const h of path)
    if (s.mission.objectives.includes(h) && !at(s, h, enemy(u.side)).length) control[h] = u.side
  // 11.3.1a. If the stack splits, training scenarios leave the marker with the stationary group.
  const carry = at(s, u.hex, u.side).length === 1
  const markers = s.markers.map((m) => (carry && m.hex === u.hex && m.side !== u.side ? { ...m, hex } : m))
  tx.emit(
    'travel',
    '10.1 / 11.3.1',
    nation[u.side] + u.name + ' · ' + [u.hex, ...path].join(' → ') + (attack ? ' 突击' : ''),
    {
      ...arrival(s, u.side, hex),
      units: update(s, u.id, { hex, spent: true, concealed: u.concealed && !revealed }),
      markers,
      control,
    },
    { side: u.side, unit: u.id, hex },
  )
}
function perform(tx: Tx, a: Action) {
  const s = tx.state,
    u = unit(s, a.unit)
  if (a.kind === 'recover') return recover(tx, u)
  if (!a.hex) throw Error('行动缺少目标')
  const hex = a.hex
  let path = [u.hex]
  if (a.kind === 'fire' && a.value !== undefined && a.trace) {
    const marker = { side: u.side, from: u.hex, hex, drm: a.value, trace: a.trace }
    const terms = a.trace.map((m) => m.label + (m.value > 0 ? '+' : '') + m.value).join('，')
    tx.emit(
      'shot',
      '11.3.3',
      nation[u.side] + u.name + ' → ' + hex + ' · 修正 ' + a.value + '（' + (terms || '无修正') + '）',
      {
        markers: [...s.markers, marker],
        units: update(s, u.id, { spent: true, concealed: u.concealed && !losesCover(s, u, u.hex, true) }),
      },
      { side: u.side, unit: u.id, hex, value: a.value },
    )
  } else if (a.kind === 'move' && a.path) {
    path = a.path
    relocate(tx, u, path, false)
  } else if (a.kind === 'assault' && a.path) {
    const immediate = a.path.length === 1
    path = immediate ? a.path : a.path.slice(0, -1)
    relocate(tx, u, path, true)
    const arrow = { unit: u.id, from: immediate ? u.hex : path[0], cycle: s.cycle }
    const clash = s.clashes.find((c) => c.hex === hex) ?? { hex, side: u.side, arrows: [] }
    tx.emit(
      'charge',
      '10.5.2',
      hex + (immediate ? ' · 相邻突击立即入格' : ' · 等待反应结束再入格'),
      { clashes: [...s.clashes.filter((c) => c !== clash), { ...clash, arrows: [...clash.arrows, arrow] }] },
      { side: u.side, hex },
    )
  } else throw Error('行动类型无效')
  tx.emit(
    'action',
    '9.0',
    u.name + ' 已行动',
    { current: [...s.current, { unit: u.id, kind: a.kind, path }] },
    { unit: u.id, side: u.side },
  )
}
function adjust(tx: Tx) {
  for (const c of tx.state.clashes) {
    for (const a of c.arrows) {
      const u = unit(tx.state, a.unit)
      if (u.hex !== c.hex) relocate(tx, u, [c.hex], true)
    }
    tx.emit('engaged', '10.5.3', c.hex + ' · 锁定参战单位', {
      units: tx.state.units.map((u) => (u.hex === c.hex ? { ...u, spent: true } : u)),
    })
  }
  tx.emit('cycle', '6.II.4', '双方连续跳过，本次激活周期结束', { current: [], previous: [], passes: 0 })
  nextPlatoon(tx)
}
function offer(tx: Tx) {
  const s = tx.state
  const pass = s.phase === 'react' && !s.current.length
  const passes = pass ? s.passes + 1 : 0
  const actor = enemy(s.actor)
  tx.emit(
    'window',
    '6.II / 8',
    nation[s.actor] + (pass ? ' 跳过反应' : s.phase === 'act' ? ' 结束激活' : ' 结束反应'),
    { phase: 'react', passes, actor, previous: s.current, current: [] },
    { side: s.actor },
  )
  if (passes === 2) return adjust(tx)
  if (!tx.state.units.some((u) => options(tx.state, u).length)) {
    tx.emit('autoPass', '8', nation[actor] + ' 无适用反应，自动跳过', {})
    offer(tx)
  }
}
export const maneuvers: Module = {
  id: 'maneuvers',
  requires: ['command'],
  actions(s) {
    if (s.phase !== 'act' && s.phase !== 'react') return []
    const actions = s.units.flatMap((u) => options(s, u))
    if (!actions.some((a) => a.mandatory))
      actions.push({
        kind: 'pass',
        id: 'pass',
        label: s.phase === 'act' ? '结束激活' : s.current.length ? '结束反应' : '跳过反应',
      })
    return actions
  },
  apply(tx, a) {
    if (a.kind === 'pass') offer(tx)
    else perform(tx, a)
  },
}

function cleanup(tx: Tx) {
  const s = tx.state,
    m = s.mission
  tx.emit('phase', '5.V', '无迫击炮支援，跳过炮火调整', { phase: 'adjust' })
  tx.emit('phase', '5.VI', '时间流逝', { phase: 'time' })
  const delta = minutes(die(tx, s.active, '5.VI', '时间流逝'))
  const units = s.units.map((u) => ({
    ...u,
    spent: false,
    concealed: u.concealed || (u.status === 'ready' && !seen(s, u.hex, enemy(u.side))),
  }))
  tx.emit('cleanup', '5.VII / 4.3.2', '经过 ' + delta + ' 分钟 · 重置行动，检查隐匿与目标', {
    phase: 'cleanup',
    elapsed: s.elapsed + delta,
    units,
  })
  const now = tx.state,
    { diff, total } = score(now)
  const taken = m.objectives.every((h) => now.control[h] === 'US')
  let result: State['result'] = null
  if (!troops(now, 'US').length || !troops(now, 'GE').length)
    result = { winner: troops(now, 'US').length ? 'US' : 'GE', reason: '一方无剩余兵力' }
  else if (Math.abs(diff) > m.cdl) result = { winner: diff > 0 ? 'GE' : 'US', reason: '超过伤亡差值上限' }
  else if (taken)
    result = {
      winner: total <= m.maxScore ? 'US' : 'GE',
      reason: total <= m.maxScore ? '目标全部夺取，得分达标' : '夺取目标但得分超限',
    }
  else if (now.version !== LEGACY && total > m.maxScore)
    result = { winner: 'GE', reason: '进攻得分超过任务上限' }
  else if (now.elapsed >= m.limit) result = { winner: 'GE', reason: '时限已到，德军守住目标' }
  if (result)
    tx.emit('end', '21 / 20.5 / 21.2', nation[result.winner] + '获胜 · ' + result.reason, {
      phase: 'end',
      result,
    })
  else {
    tx.emit('turn', '5.I', '第 ' + (now.turn + 1) + ' 回合', { turn: now.turn + 1, phase: 'initiative' })
    begin(tx)
  }
}
export const resolution: Module = {
  id: 'resolution',
  requires: ['maneuvers'],
  actions(s) {
    if (s.phase === 'fire')
      return [
        {
          id: 'resolve',
          kind: 'resolve',
          label: s.markers.length ? '结算全部火力' : s.clashes.length ? '进入突击结算' : '确认本回合无火力',
        },
      ]
    if (s.phase === 'assault')
      return s.clashes.map((c) => ({
        id: 'resolve/' + c.hex,
        kind: 'resolve',
        hex: c.hex,
        label: '结算 ' + c.hex + ' 突击',
      }))
    if (s.phase === 'adjust') return [{ id: 'finish', kind: 'finish', label: '推进时间并清理' }]
    return []
  },
  apply(tx, a) {
    if (a.kind === 'finish') return cleanup(tx)
    if (tx.state.phase === 'fire') resolveFire(tx)
    else {
      const clash = tx.state.clashes.find((c) => c.hex === a.hex)
      if (!clash) throw Error('突击目标无效')
      resolveAssault(tx, clash)
    }
    if (tx.state.clashes.length) tx.emit('phase', '5.IV', '选择待结算突击', { phase: 'assault' })
    else tx.emit('phase', '5.IV', '无剩余突击，进入回合收尾', { phase: 'adjust' })
  },
}
