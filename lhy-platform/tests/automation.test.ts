import { decide } from '../packages/platform/opponent.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { battles, scenario, roster } from '../packages/content/scenarios.ts'
import { newTable, tableView } from '../packages/platform/table.ts'
import { start, board, stats, at, fit, inCommand, commands } from '../packages/rules/field.ts'
import {
  assaultValueAt,
  armorResult,
  bombard,
  disrupt,
  fire,
  recover,
  shot,
} from '../packages/rules/effects.ts'
import { execute } from '../packages/rules/sequence.ts'
import { orders } from '../packages/rules/orders.ts'
import { nextRoll } from '../packages/engine/core.ts'
import { merge, split } from '../packages/rules/special.ts'
function fixture(id: string) {
  const m = scenario(id)
  const s = start(m, {
    turn: 1,
    elapsed: 0,
    initiative: m.initial,
    seat: m.initial,
    setup: false,
    units: roster(m, 1),
    control: {},
    assaults: new Map(),
    result: '',
    note: '',
    seed: 1,
  })
  return { s, m }
}
test('M44 加固建筑轻武器和突击修正', () => {
  const { s, m } = fixture('M44')
  const att = s.units.find((u) => u.id === 'GD.1.1.1')!,
    def = s.units.find((u) => u.side === 'GE' && u.kind === '步兵班')!
  att.hex = '41:F4'
  def.hex = '41:E4'
  def.hidden = false
  s.fort = def.hex
  assert.equal(shot(m, s, att, def)?.parts.地形与工事, -3)
  assert.equal(assaultValueAt(m, s, def.hex, [att], [def]).parts.防御掩护, -2)
})
function seedFor(...values: number[]) {
  for (let seed = 0; seed < 100000; seed++) {
    let x = seed
    if (
      values.every((v) => {
        const r = nextRoll(x)
        x = r.seed
        return r.value === v
      })
    )
      return seed
  }
  throw Error('缺少测试骰序')
}
test('八局使用统一裁判，按实际部队抽取算子，第四练习使用近卫军与伞兵', () => {
  assert.deepEqual(
    battles.map((t) => t.id),
    ['M01', 'M08', 'M44', 'T01', 'T02', 'T03', 'T04', 'T05'],
  )
  const t2 = fixture('T02')
  assert.equal(t2.s.units.filter((t) => t.kind === '军官').length, 4)
  assert.equal(t2.m.forces.US.mortar?.caliber, '60 mm')
  assert.equal(t2.m.forces.GE.mortar?.caliber, '8 cm')
  assert(!t2.m.forces.US.mortar?.recoveryMax)
  const t3 = fixture('T03')
  assert.equal(t3.s.units.length, 6)
  assert(t3.s.units.every((t) => t.kind === '坦克' && stats(t).canAntiTank))
  const t4 = fixture('T04')
  assert(t4.s.units.every((t) => t.elite && t.id.startsWith(t.side === 'US' ? 'GD.' : 'GE.FJ.')))
  assert.equal(t4.m.forces.US.coordination, 1)
  assert.equal(t4.m.forces.GE.coordination, 3)
  assert.equal(newTable('T11', 0).mission, 'T04')
  for (const m of battles) {
    const v = tableView(newTable(m.id, 10), '')
    assert(v.auto)
    assert.equal(v.setup, !m.training)
    for (const u of v.units.filter((t) => t.hex)) assert(board(m).cell(u.hex!))
  }
})
test('§20 真实指令接受边界，拒绝越界及旧版自由移子、换方和扣血', () => {
  const r = newTable('M01', 12)
  const id = tableView(r, '').units[0].id
  assert.equal(tableView({ ...r, actions: ['place/' + id + '/11:F9'] }, '').units[0].hex, '11:F9')
  assert.throws(() => tableView({ ...r, actions: ['place/' + id + '/11:F10'] }, ''))
  r.actions = ['auto']
  const game = tableView(r, '')
  assert(game.units.every((u) => u.side === 'GE'))
  assert(game.auto?.orders.some((o) => o.kind === 'enter' && o.hex === '11:F13'))
  const board1 = board(scenario('M01'))
  const enter = game.auto!.orders.filter((o) => o.kind === 'enter')
  assert(enter.some((o) => o.path!.length === 3))
  for (const o of enter) {
    assert.equal(board1.cell(o.path![0]).zone, 'GE')
    const road =
      o.path!.length > 1 && o.path!.every((h, i, path) => !i || board1.cell(path[i - 1]).roads.includes(h))
    assert(o.cost! <= (road ? 4 : 3))
    assert.equal(o.path!.at(-1), o.hex)
    assert(o.path!.every((h, i, path) => !i || board1.cell(path[i - 1]).neighbors.includes(h)))
  }
  const march = enter.find((o) => o.path!.length === 3)!
  const moved = tableView({ ...r, actions: [...r.actions, march.id] }, '')
  assert.equal(moved.units.find((u) => u.id === march.unit)!.hex, march.hex)
  assert(!moved.auto!.orders.some((o) => o.unit === march.unit))
  for (const a of ['swap', 'end', 'roll', 'place/GE.2.2.1/11:E4', 'loss/GE.2.2.1', 'variant/night']) {
    assert.throws(() => tableView({ ...r, actions: [...r.actions, a] }, ''))
  }
  const b = newTable('M08', 51)
  for (const h of ['11:B1', '3:C1']) {
    const u = tableView(b, '').units.find((u) => !u.hex)!
    b.actions.push('place/' + u.id + '/' + h)
    assert.equal(tableView(b, '').units.find((v) => v.id === u.id)?.hex, h)
    b.actions.push('auto')
  }
  assert(!tableView(b, '').setup)
})
test('§20.9 进入未暴露防守格时停在邻格，揭示后安排突击', () => {
  const { m, s } = fixture('M01')
  const def = s.units.find((u) => u.side === 'US' && u.kind === '步兵班')!
  const inf = s.units.find((u) => u.side === 'GE' && u.kind === '步兵班')!
  def.hex = '11:F9'
  inf.hex = '11:F10'
  const order = orders(m, s).find((o) => o.kind === 'move' && o.unit === inf.id && o.hex === def.hex)!
  assert(order && def.hidden)
  execute(m, s, order, () => '')
  assert.equal(inf.hex, '11:F10')
  assert.equal(def.hidden, false)
  assert.equal(s.charges[inf.id], '11:F9')
})
test('§11 炮击不占用请求者行动，精度依原图方向，延伸与恢复分开判定', () => {
  const { s, m } = fixture('T02')
  const u = s.units[0],
    o = orders(m, s).find((o) => o.unit === u.id && o.kind === 'HE' && o.hex === '9:H4')!
  s.seed = seedFor(1)
  execute(m, s, o, () => '')
  assert(!u.spent)
  assert.equal(s.markers.length, 2)
  assert.equal(s.markers[0].hex, '9:H4')
  assert.equal(s.markers[1].hex, '9:H3')
  assert(!orders(m, s).some((o) => o.kind === 'HE' || o.kind === 'SMK'))
  assert(orders(m, s).some((o) => o.kind === 'move' && o.unit === u.id))
  const x = fixture('M08')
  x.s.batteries.US = { state: 'pending' }
  x.s.seed = seedFor(5)
  execute(x.m, x.s, { kind: 'fire', id: 'fire' }, () => '')
  assert.equal(x.s.batteries.US.state, 'ready')
  x.s.batteries.US = { state: 'fired', target: '3:G8', ammo: 'HE' }
  x.s.adjust = ['US']
  x.s.seed = seedFor(5)
  execute(x.m, x.s, { kind: 'extend', id: 'extend', unit: x.s.units[0].id, hex: '3:G8' }, () => '')
  assert.equal(x.s.batteries.US.state, 'pending')
  const y = fixture('T02')
  bombard(y.m, y.s, y.s.units[0], '9:H4', 'SMK')
  assert.equal(y.s.markers.length, 3)
  assert(y.s.markers.every((k) => k.kind === 'SMK'))
})
test('§11.5 / 13.2 低骰、自然 10、侧击装甲、故障重整、同一车辆取最坏结果', () => {
  assert.equal(armorResult(2, 8, 6), 0)
  assert.equal(armorResult(10, 0, 12), 1)
  assert.equal(armorResult(9, 0, 10), 0)
  assert.equal(armorResult(9, 2, 10), 2)
  const { s, m } = fixture('T03')
  const u = s.units[1],
    v = at(s, '3:G7')[0]
  const q = shot(m, s, u, v)!
  assert(!q.flank)
  v.from = '3:G6'
  v.moving = true
  assert(shot(m, s, u, v)?.flank)
  s.markers.push({ kind: 'anti', hex: v.hex!, aim: v.id, drm: 0, source: u.id, side: 'US', flank: true })
  s.seed = seedFor(stats(v).aev!)
  fire(m, s)
  assert(v.fault && !v.removed)
  s.seed = seedFor(1)
  recover(m, s, v)
  assert(!v.fault && !v.spent)
  for (const drm of [1, 5])
    s.markers.push({ kind: 'anti', hex: v.hex!, aim: v.id, drm, source: u.id, side: 'US' })
  s.seed = seedFor(9, 9)
  fire(m, s)
  assert.equal(v.loss, 1)
  assert(v.removed)
})
test('§15 混乱改减员，苏军翻至削弱面，德国精英用负修正恢复', () => {
  const { s, m } = fixture('T04')
  const u = s.units.find((v) => v.id === 'GD.1.1.1')!
  disrupt(s, u)
  assert.equal(u.loss, 1)
  assert(!u.broken && u.flipped)
  assert.equal(stats(u).assault, 1)
  disrupt(s, u)
  assert(u.removed)
  const v = s.units.find((v) => v.id === 'GE.FJ.1.1.2')!
  disrupt(s, v)
  assert(v.broken)
  s.seed = seedFor(stats(v).quality! + 1)
  recover(m, s, v)
  assert(!v.broken)
})
test('§10 拆分与合并保留步数，同排步兵组抽取不重复', () => {
  const { s } = fixture('T01')
  const u = s.units[0]
  split(s, u)
  assert.equal(at(s, u.hex!).length, 2)
  assert.notEqual(u.file, s.units.at(-1)?.file)
  merge(s)
  assert.equal(at(s, u.hex!).length, 1)
  assert.equal(u.steps, 2)
  assert.equal(
    s.units.reduce((n, t) => n + t.loss, 0),
    0,
  )
})
test('从部署到终局，各剧本批量执行与逐步执行一致，导入重放与撤销无漂移', () => {
  for (const m of battles) {
    const r = newTable(m.id, 7)
    let v = tableView(r, 'loop')
    while (v.setup) {
      r.actions.push('auto')
      v = tableView(r, 'loop')
    }
    const copy = structuredClone(r)
    do {
      copy.actions.push('auto')
    } while (
      tableView(copy, 'step').turn === 1 &&
      !tableView(copy, 'step').result &&
      copy.actions.length < 150
    )
    r.actions.push('round')
    v = tableView(r, 'loop')
    const step = tableView(copy, 'step')
    assert.deepEqual(step.auto?.log, v.auto?.log)
    assert.deepEqual(step.units, v.units)
    assert.deepEqual(step.score, v.score)
    while (!v.result && r.actions.length < 50) {
      r.actions.push('round')
      v = tableView(r, 'loop')
    }
    assert(v.result, m.id)
    assert.equal(v.auto?.orders.length, 0)
    assert.throws(() => tableView({ ...r, actions: [...r.actions, 'auto'] }, ''))
    const fresh = tableView(JSON.parse(JSON.stringify(r)), '')
    assert.deepEqual({ ...fresh, id: v.id }, v)
    r.actions.pop()
    assert(!tableView(r, 'loop').result)
  }
})
test('练习附加条件可独立启动，照明、黎明、铁丝网、伞降均进入裁判流程', () => {
  for (const variant of ['night', 'dawn', 'barriers', 'drop']) {
    const r = newTable('T04', 5)
    r.actions.push('variant/' + variant)
    let v = tableView(r, 'variant')
    if (variant === 'night') {
      const flare = v.auto!.orders.find((o) => o.kind === 'flare')!
      assert(flare)
      r.actions.push(flare.id)
      assert(Object.hasOwn(tableView(r, 'variant').auto!.illumination, 'US'))
    }
    if (variant === 'barriers') assert.deepEqual(Object.values(v.auto!.obstacles), ['wire'])
    if (variant === 'drop') assert(v.auto!.log.some((t) => t.includes('着陆检定')))
    while (!v.result && r.actions.length < 30) {
      r.actions.push('round')
      v = tableView(r, 'variant')
    }
    assert(v.result)
  }
})

test('M01 road bonus requires a safe connected route', () => {
  const { s, m } = fixture('M01')
  const u = s.units.find((t) => t.side === 'GE' && t.kind === '步兵班')!
  const v = s.units.find((t) => t.side === 'US' && t.kind === '步兵班')!
  u.hex = '11:F0'
  const route = () => orders(m, s).find((o) => o.unit === u.id && o.kind === 'move' && o.hex === '11:G4')
  assert.equal(route()?.cost, 4)
  s.light = 'night'
  assert(!route())
  s.light = 'day'
  v.hidden = false
  v.hex = '11:G5'
  assert(!route())
})
test('M01 idle reaction target, charge arrow and finite small arms', () => {
  const { s, m } = fixture('M01')
  const u = s.units.find((t) => t.side === 'GE' && t.kind === '步兵班')!
  const v = s.units.find((t) => t.side === 'US' && t.kind === '步兵班')!
  u.hex = '11:F10'
  v.hex = '11:F9'
  v.hidden = v.concealed = false
  delete v.pinnedWire
  const q = shot(m, s, u, v)!
  assert(Number.isFinite(q.drm))
  assert.equal(
    q.drm,
    Object.values(q.parts).reduce((a, b) => a + b, 0),
  )
  s.phase = 'react'
  s.last = [{ id: 'other', path: ['11:F11'] }]
  const can = () => orders(m, s).some((o) => o.kind === 'assault' && o.unit === u.id && o.hex === v.hex)
  assert(can())
  s.charges[v.id] = '11:F8'
  assert(!can())
})

test('§14 六步堆叠，双方分别选择四步参战', () => {
  const { s, m } = fixture('T01')
  const h = '9:G5'
  for (const u of s.units) u.hex = h
  s.phase = 'assault'
  s.assaults.set(h, 'US')
  const play = (id: string) => {
    const o = orders(m, s).find((x) => x.id === id)
    assert(o, id)
    execute(m, s, o, () => '')
  }
  play('resolve/' + h)
  for (const side of ['US', 'GE'] as const) {
    assert.equal(s.seat, side)
    const stack = at(s, h, side)
    assert(fit(stack) && !fit(stack, true))
    const picked = s.selection!.picks[side]!
    const spare = stack.find((u) => !picked.includes(u.id))!
    assert(!orders(m, s).some((o) => o.id === 'select/' + spare.id))
    play('select/' + picked[0])
    play('select/' + spare.id)
    assert(s.selection!.picks[side]!.includes(spare.id))
    play('commit/' + h)
  }
  assert(!s.selection && !s.assaults.has(h))
})
test('§20.7 IP 在初始部署时放置、撤除和保留', () => {
  for (const mission of ['M01', 'M08', 'T04']) {
    const r = newTable(mission, 12)
    r.actions.push(mission === 'T04' ? 'setupIP' : 'deploy')
    const view = () => tableView(r, '')
    const opt = view().auto!.ipOptions[0]
    assert(opt)
    r.actions.push(opt.id)
    assert.equal(view().auto!.obstacles[opt.hex], 'ip')
    r.actions.push(opt.id)
    assert(!view().auto!.obstacles[opt.hex])
    r.actions.push(opt.id, 'ready')
    if (mission === 'M08') r.actions.push('auto')
    assert(!view().setup)
    assert.equal(view().auto!.obstacles[opt.hex], mission === 'M01' ? undefined : 'ip')
    assert.throws(() => tableView({ ...r, actions: [...r.actions, opt.id] }, ''))
  }
})
test('M08 对手只收到隐匿标记和匿名编号', () => {
  const r = newTable('M08', 12)
  r.actions.push('deploy')
  const own = tableView(r, '').units.find((u) => u.side === 'GE' && u.concealed && !u.hidden)!
  r.actions.push('ready')
  const v = tableView(r, '')
  assert(v.units.some((u) => u.hex === own.hex && u.file === 'GE.Concealment.png'))
  assert(!JSON.stringify(v).includes(own.id))
  assert(!JSON.stringify(v).includes(own.file))
})
test('§15.2.2.2 苏军可背离友方边界向指挥区撤离', () => {
  const { s, m } = fixture('T04')
  const b = board(m)
  const [l, u] = s.units
  s.units = [l, u]
  l.hex = '11:F9'
  u.hex = '11:F1'
  u.isolated = true
  s.light = 'night'
  assert(!inCommand(m, s, u, u.hex))
  const o = orders(m, s).find(
    (o) =>
      o.unit === u.id &&
      o.kind === 'withdraw' &&
      b.edge(o.hex!, u.side) > b.edge(u.hex!, u.side) &&
      b.distance(o.hex!, l.hex!) < b.distance(u.hex!, l.hex!),
  )
  assert(o)
  assert(o.path!.length <= 3)
})

test('T05 正向使用第 41 分区，直街掩蔽、转角建筑和林木线按格边判定', () => {
  const { m, s } = fixture('T05')
  const b = board(m)
  assert.deepEqual(m.layout, [{ sector: 41, rotation: 0 }])
  assert.deepEqual(m.board.tiles[0].matrix, [1, 0, 0, 1, 0, 0])
  assert.equal(m.board.cells.length, 148)
  assert.equal(b.cell('41:F6').points, 1)
  assert.equal(b.cell('41:F6').ground, 'wood')
  assert.equal(b.cell('41:F2').ground, 'lined')
  assert.equal(b.cell('41:J9').ground, 'wood')
  assert(b.cell('41:F6').roads.includes('41:G7'))
  assert(!b.cell('41:F6').roads.includes('41:G6'))
  assert(!b.los(s, '41:H2', '41:D2').clear)
  assert(b.los(s, '41:G2', '41:F1').cover)
  assert(!b.los(s, '41:E4', '41:F6').clear)
  assert(b.los(s, '41:F2', '41:F5').coveredRoad)
  const a = at(s, '41:F2')[0],
    d = at(s, '41:F7')[0]
  d.hex = '41:F4'
  assert(shot(m, s, a, d))
  d.hex = '41:F5'
  assert.equal(shot(m, s, a, d), undefined)
  const r = newTable('T05', 12)
  r.actions.push('variant/roadblock')
  assert.equal(tableView(r, '').auto?.obstacles['41:F5'], 'roadblock')
})

test('苏军军官在掷骰前指定一个格，轻火力和迫击炮只修正最终结果一次', () => {
  for (const kind of ['small', 'HE'] as const) {
    const { s, m } = fixture('T04')
    s.markers.push(
      { hex: '11:E4', kind, source: 'test', drm: 0, side: 'GE' },
      { hex: '11:G3', kind, source: 'test', drm: 0, side: 'GE' },
    )
    s.retreatInput = []
    const seed = s.seed
    assert.throws(() => fire(m, s), /掷骰前/)
    assert.equal(s.seed, seed)
    s.retreatInput = ['aid/11:E4']
    fire(m, s)
    assert.equal(s.aidUsed?.['GD.1.Federov'], '11:E4')
    assert.equal(s.log.filter((t) => t.includes('苏军军官') && t.includes('−1 =')).length, 1)
  }
})
test('突击格或炮击中心的苏军军官不能协助', () => {
  for (const assault of [true, false]) {
    const { s, m } = fixture('T04')
    s.retreatInput = []
    s.markers.push({ hex: '11:E4', kind: 'small', source: 'test', drm: 0, side: 'GE' })
    if (assault) s.assaults.set('11:F3', 'GE')
    else s.markers.push({ hex: '11:F3', kind: 'HE', center: true, source: 'test', drm: 0, side: 'GE' })
    fire(m, s)
    assert.ok(!s.aidUsed?.['GD.1.Federov'])
  }
})
test('随队支援只能与战斗单位一同突击', () => {
  const r = newTable('T02', 1)
  for (let i = 0; i < 11; i++) r.actions.push('live:' + decide(scenario('T02'), tableView(r, 'escort'), 0))
  const a = tableView(r, 'escort').auto!
  const o = a.orders.find((t) => t.escortOnly)!
  assert.ok(o)
  assert.throws(() => tableView({ ...r, actions: [...r.actions, 'live:' + o.id] }, 'solo'))
  r.actions.push('live:' + a.batches[o.id].id)
  const v = tableView(r, 'escort')
  const members = a.batches[o.id].members
  assert.equal(members.length, 2)
  assert.equal(v.auto!.arrows.filter((t) => t.target === o.hex && t.hex === '9:F4').length, 2)
  for (const id of members) assert.equal(v.units.find((t) => t.id === id)?.hex, '9:F4')
})

test('苏军协助选格可重放，未选格不消耗军官次数', () => {
  const r = newTable('T04', 1)
  for (let i = 0; i < 16; i++) r.actions.push('live:' + decide(scenario('T04'), tableView(r, 'aid'), 0))
  const a = tableView(r, 'aid').auto!
  assert.equal(a.aid?.hexes.length, 2)
  assert.match(a.orders[0].label!, /GD.1.2.1/)
  assert.throws(() => tableView({ ...r, actions: [...r.actions, 'live:aid/11:F3'] }, 'invalid'))
  r.actions.push('live:' + a.orders[0].id)
  assert.deepEqual(tableView(r, 'replayed').auto!.aidUsed, { 'GD.1.Federov': '11:G4' })
})

test('苏军军官按星内数值指挥，超过两格还须通视', () => {
  const { m, s } = fixture('T04')
  const b = board(m)
  const leader = s.units.find((u) => u.id === 'GD.1.Federov')!
  const cells = b.cells.filter((c) => !c.excluded)
  for (const [distance, clear] of [
    [2, false],
    [3, false],
    [3, true],
    [4, true],
    [5, true],
  ] as const) {
    const origin = cells.find((a) =>
      cells.some((c) => b.distance(a.key, c.key) === distance && b.los(s, a.key, c.key).clear === clear),
    )!
    const target = cells.find(
      (c) => b.distance(origin.key, c.key) === distance && b.los(s, origin.key, c.key).clear === clear,
    )!
    for (const [id, r] of [
      ['SU.Volkov', 2],
      ['GD.1.Federov', 3],
      ['SU.1.Andreyev', 4],
    ] as const) {
      assert.equal(
        commands(m, s, { ...leader, id, hex: origin.key }, target.key),
        distance <= r && (distance <= 2 || clear),
        id,
      )
    }
  }
})
