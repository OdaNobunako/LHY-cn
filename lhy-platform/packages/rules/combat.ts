import { avm, participants, stacking, recoveryModifier, assaultRow } from './values.ts'
import { cover } from './queries.ts'
import { explain, nextRoll } from '../engine/core.ts'
import { adjacent, distance, point, type Hex } from '../engine/hex.ts'
import {
  assaultValue,
  arrival,
  at,
  die,
  enemy,
  nation,
  signed,
  strength,
  troops,
  unit,
  update,
  type Clash,
  type Side,
  type State,
  type Tx,
  type Unit,
} from './model.ts'

function choose<T>(tx: Tx, pool: T[], reason: string) {
  if (!pool.length) throw Error('候选列表为空')
  if (pool.length === 1) return pool[0]
  const pick = nextRoll(tx.state.seed, pool.length)
  tx.emit('pick', '13.1 / 13.3.3', reason + ' · 随机选取第 ' + pick.value + ' 项', { seed: pick.seed })
  return pool[pick.value - 1]
}

export function casualty(tx: Tx, u: Unit) {
  const s = tx.state,
    survivor = u.steps > 1
  let units = s.units.filter((v) => v.id !== u.id)
  if (survivor) {
    const prefix = u.image.slice(0, -1)
    const pool = Object.keys(s.mission.sections).filter(
      (key) => key.startsWith(prefix) && !units.some((v) => v.image === key),
    )
    const image = choose(tx, pool, '补充步兵组')
    units = update(s, u.id, {
      image,
      ...s.mission.sections[image],
      name: u.platoon + '排' + image.slice(-1) + '组',
      steps: 1,
      concealed: false,
      status: 'broken',
    })
  }
  tx.emit(
    'casualty',
    '13.3.3',
    nation[u.side] + u.name + ' 在 ' + u.hex + (survivor ? ' 损失 1 点，减为混乱步兵组' : ' 被消灭'),
    { units },
    { side: u.side, unit: u.id, hex: u.hex, value: 1 },
  )
}
function disrupt(tx: Tx, u: Unit) {
  if (u.status === 'broken') return casualty(tx, u)
  tx.emit(
    'disrupt',
    '13.3.2',
    nation[u.side] + u.name + ' 陷入混乱',
    { units: update(tx.state, u.id, { status: 'broken', concealed: false }) },
    { side: u.side, unit: u.id, hex: u.hex },
  )
}
function qualityCheck(tx: Tx, u: Unit) {
  if (die(tx, u.side, '13.3.1', u.name + ' 素质检定 ≤ ' + u.quality) > u.quality) disrupt(tx, u)
}
export function recover(tx: Tx, u: Unit) {
  const s = tx.state,
    group =
      u.status === 'regroup' ? at(s, u.hex, u.side).filter((t) => t.status === 'regroup' && !t.spent) : [u]
  const drm = s.markers.some((m) => m.hex === u.hex && m.side !== u.side) ? recoveryModifier(0) : 0
  const quality = Math.max(...group.map((t) => t.quality))
  const raw = die(tx, u.side, '12.2', u.name + ' 恢复 ≤ ' + quality + (drm ? '（压制）' : ''), drm)
  const success = raw + drm <= quality
  const rally = success && (u.status === 'regroup' || raw + drm <= 1)
  const units = s.units.map((t) =>
    group.includes(t) ? { ...t, spent: !rally, status: success ? ('ready' as const) : t.status } : t,
  )
  const current = [
    ...s.current,
    ...group.map((t) => ({ unit: t.id, kind: 'recover' as const, path: [u.hex] })),
  ]
  tx.emit(
    'recover',
    u.status === 'regroup' ? '12.4 / 12.5' : '12.3 / 12.5',
    u.hex + ' · ' + (rally ? '重整成功，可再行动' : success ? '恢复成功' : '恢复失败'),
    { units, current },
    { unit: u.id, side: u.side },
  )
}

// Keep all rolls from the same stack together. A shot survives the loss of its shooter.
export function resolveFire(tx: Tx) {
  const { markers } = tx.state
  for (const key of new Set(markers.map((m) => m.side + m.hex))) {
    const shots = markers.filter((m) => m.side + m.hex === key)
    const { side, hex } = shots[0]
    const targets = at(tx.state, hex, enemy(side))
    if (!targets.length) continue
    const results = shots.map((m) => die(tx, side, '13.1', m.from + ' → ' + hex, m.drm) + m.drm)
    const best = Math.max(...results)
    const rank = (u: Unit) =>
      (u.status === 'broken' ? 0 : u.concealed ? 1 : 2) * 10000 +
      u.quality * 100 +
      assaultValue(u) * 10 +
      (u.status === 'broken' ? 0 : u.sav)
    const top = Math.max(...targets.map(rank))
    const main = choose(
      tx,
      targets.filter((t) => rank(t) === top),
      '同优先级目标',
    )
    tx.emit(
      'impact',
      '13.1',
      hex +
        ' · 取最高 ' +
        best +
        ' 对 ' +
        main.name +
        ' 素质 ' +
        main.quality +
        (best === main.quality ? '，全格暴露' : best < main.quality ? '，无效' : '，命中'),
      {},
      { side, hex, value: best },
    )
    if (best === main.quality) {
      tx.emit('reveal', '4.3.1.1e', hex + ' · 移除隐匿', {
        units: tx.state.units.map((v) => (targets.includes(v) ? { ...v, concealed: false } : v)),
      })
    } else if (best > main.quality) {
      if (best >= 10) casualty(tx, main)
      else disrupt(tx, main)
      for (const t of targets) if (t.id !== main.id) qualityCheck(tx, t)
    }
  }
  tx.emit('cleared', '13.1', markers.length ? '移除所有轻武器标记' : '本回合无待结算火力', { markers: [] })
}

export function assaultQuery(s: State, c: Clash) {
  const group = (side: Side) => {
    let room = participants
    return at(s, c.hex, side)
      .sort((a, b) => assaultValue(b) - assaultValue(a) || b.quality - a.quality)
      .filter((u) => {
        if (u.steps > room) return false
        room -= u.steps
        return true
      })
  }
  const attackers = group(c.side),
    defenders = group(enemy(c.side))
  const quality = (us: Unit[]) => Math.max(0, ...us.map((u) => u.quality))
  const total = (us: Unit[]) => us.reduce((t, u) => t + assaultValue(u), 0)
  const pincer = c.arrows.some((a) =>
    c.arrows.some((b) => a.cycle === b.cycle && distance(a.from, b.from) > 1),
  )
  return explain(
    [
      { label: '突击值差', value: total(attackers) - total(defenders), ref: '14.1' },
      {
        label: '素质差',
        value: Math.max(-avm(0, true), Math.min(avm(0), quality(attackers) - quality(defenders))),
        ref: '14.2a',
      },
      {
        label: '防御方重组',
        value: defenders.some((u) => u.status === 'regroup') ? avm(1) : 0,
        ref: '14.2b',
      },
      {
        label: '乡村建筑',
        value: ['wood', 'stone'].includes(s.mission.ground[c.hex]) ? -avm(2, true) : 0,
        ref: '14.2c',
      },
      { label: '盲目突击', value: defenders.some((v) => v.concealed) ? -avm(3, true) : 0, ref: '14.2d' },
      { label: '夹击', value: pincer ? avm(7) : 0, ref: '14.2h' },
    ],
    -4,
    4,
  )
}

// Training convention: take the shortest retreat, towards a friendly edge, preferring safety.
function retreat(tx: Tx, id: string, extreme: boolean) {
  const s = tx.state,
    u = unit(s, id),
    towards = u.side === 'US' ? -1 : 1
  const path: Hex[] = []
  let h = u.hex,
    exposed = false
  for (let i = 0; i < (extreme ? 4 : 2); i++) {
    const danger = (cell: Hex) =>
      troops(s, enemy(u.side)).some(
        (v) => v.hex !== h && v.status !== 'broken' && distance(cell, v.hex) === 1,
      )
    const cost = (cell: Hex) => Number(danger(cell)) * 10 + Math.abs(point(cell).y - point(u.hex).y)
    const next: Hex | undefined = adjacent(h)
      .filter(
        (t) =>
          s.mission.ground[t] &&
          (point(t).x - point(h).x) * towards > 0 &&
          !at(s, t, enemy(u.side)).length &&
          strength(at(s, t, u.side)) + u.steps <= stacking,
      )
      .sort((a, b) => cost(a) - cost(b))[0]
    if (!next) {
      tx.emit(
        'casualty',
        '14.3.3 / 教学撤退',
        u.name + ' 无退路，退出战场',
        { units: s.units.filter((v) => v.id !== id) },
        { side: u.side, unit: id, value: u.steps },
      )
      return
    }
    exposed ||= danger(next)
    path.push(next)
    h = next
    if (!extreme && cover(s, h)) break
  }
  const control = { ...s.control }
  for (const cell of path) if (s.mission.objectives.includes(cell)) control[cell] = u.side
  tx.emit(
    'retreat',
    '14.3.3',
    nation[u.side] + u.name + ' 撤向 ' + path.join(' → '),
    { ...arrival(s, u.side, h), units: update(s, id, { hex: h, concealed: false }), control },
    { side: u.side, hex: h },
  )
  if (exposed && u.status !== 'broken') qualityCheck(tx, unit(tx.state, id))
}
export function resolveAssault(tx: Tx, c: Clash) {
  const { side, hex } = c,
    s = tx.state,
    a = at(s, hex, side),
    d = at(s, hex, enemy(side))
  if (a.length && d.length) {
    const { value, trace } = assaultQuery(s, c)
    tx.emit(
      'avm',
      '14.2',
      hex +
        ' · ' +
        (trace.map((m) => m.label + signed(m.value)).join('，') || '双方相当') +
        ' · 突击修正 ' +
        signed(value),
      {},
    )
    const result = die(tx, side, '14.1', hex + ' 突击', value) + value
    const { defender, extreme, close } = assaultRow(result)
    const losing = defender ? d : a
    for (const u of losing) {
      retreat(tx, u.id, extreme)
      const v = tx.state.units.find((t) => t.id === u.id)
      if (!v) continue
      if (extreme) casualty(tx, v)
      else if (close) qualityCheck(tx, v)
      else if (v.status === 'broken') casualty(tx, v)
      else {
        disrupt(tx, v)
        qualityCheck(tx, unit(tx.state, u.id))
      }
    }
    if (close) {
      const involved = [...a, ...d].map((u) => u.id)
      tx.emit('regroup', '14.3.6', hex + ' · 双方未混乱单位重组', {
        units: tx.state.units.map((v) =>
          involved.includes(v.id) && v.status !== 'broken'
            ? { ...v, status: 'regroup', concealed: false }
            : v,
        ),
      })
    }
  } else tx.emit('unopposed', '14.1', hex + ' · 火力结算后无交战双方', {})
  const owner = at(tx.state, hex)[0]?.side,
    control = { ...tx.state.control }
  if (owner && s.mission.objectives.includes(hex)) control[hex] = owner
  tx.emit('assaultEnd', '14.3 / 21.1', hex + ' 突击结束', {
    control,
    units: tx.state.units.map((v) => (v.hex === hex ? { ...v, concealed: false } : v)),
    clashes: s.clashes.filter((v) => v !== c),
  })
}
