import { test } from 'node:test'
import assert from 'node:assert/strict'
import { scenario, roster } from '../packages/content/scenarios.ts'
import { marks } from '../packages/content/marks.ts'
import { start } from '../packages/rules/field.ts'
import { orders } from '../packages/rules/orders.ts'
import { execute } from '../packages/rules/sequence.ts'
import { fieldPlacements } from '../packages/platform/placements.ts'
import { tableView, newTable } from '../packages/platform/table.ts'
import { view, replay, newGame } from '../packages/platform/session.ts'

function fixture(id: string) {
  const m = scenario(id)
  const s = start(m, {
    turn: 1,
    elapsed: 72,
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
  const list = () =>
    fieldPlacements(
      m,
      s,
      s.units.filter((u) => !u.removed && (!u.hidden || u.side === s.seat)),
      s.control,
      1,
      s,
      s.obstacles,
    )
  return { m, s, list }
}
test('单位标记、格内修正、全局轨道分开，反坦克只跟随受击车辆', () => {
  const { s, list } = fixture('T03')
  const [a, b] = s.units
  b.hex = a.hex
  a.moving = true
  a.activity = 'Maneuver'
  a.from = '3:H4'
  s.markers.push({ kind: 'anti', hex: a.hex!, source: 'GE', side: 'GE', aim: a.id, drm: 0, flank: true })
  let p = list()
  assert.equal(p.find((t) => t.kind === 'Motion')?.layer, 'Layer.Green.12.png')
  assert.equal(p.find((t) => t.kind === 'ATDRM')?.file, 'Mkr_ATDRM.0e.png')
  assert(!p.some((t) => t.unit === b.id))
  assert.equal(p.filter((t) => t.kind === 'TL').length, 3)
  a.hex = '3:H5'
  a.moving = false
  a.stopping = true
  a.watch = true
  p = list()
  assert.equal(p.find((t) => t.kind === 'Motion')?.file, 'Mkr_Motion_B.png')
  assert.equal(p.find((t) => t.kind === 'ATDRM')?.hex, a.hex)
  assert(p.some((t) => t.kind === 'Overwatch'))
  a.removed = true
  assert(!list().some((t) => t.unit === a.id))
})
test('观察员延伸翻面，烟幕按枚计，隐蔽观察员不泄露坐标', () => {
  const { s, list } = fixture('T02')
  const u = s.units[0],
    h = '9:H4'
  s.batteries.US = { state: 'fired', observer: u.id, origin: u.hex!, target: h, ammo: 'SMK' }
  for (let i = 0; i < 2; i++) s.markers.push({ kind: 'SMK', source: u.id, side: 'US', hex: h, drm: 0 })
  assert.equal(list().filter((p) => p.kind === 'Smoke').length, 2)
  assert.equal(list().find((p) => p.kind === 'FO')?.unit, u.id)
  assert.equal(list().find((p) => p.kind === 'PI')?.hex, h)
  s.batteries.US.state = 'extended'
  assert.equal(list().find((p) => p.kind === 'FO')?.file, 'US.FO.B.60mm_B.png')
  u.hidden = true
  s.seat = 'GE'
  assert(!list().find((p) => p.kind === 'FO')?.hex)
  assert(!JSON.stringify(list()).includes(u.id))
  s.batteries.US = { state: 'pending' }
  assert(!list().some((p) => p.kind === 'PI' || p.kind === 'FO'))
})
test('苏军归属、集结点、隐藏雷区与障碍条件', () => {
  const { s, list } = fixture('T04')
  const u = s.units[1]
  u.isolated = true
  u.concealed = true
  u.regroup = true
  assert.deepEqual(
    list()
      .filter((p) => p.unit === u.id)
      .map((p) => p.file)
      .sort(),
    ['Mkr_Regroup.png', 'SU.Concealment.png', 'SU.OOC.png'],
  )
  u.heroic = true
  assert(list().some((p) => p.file === 'SU.Hero.png'))
  for (const [option, kind] of [
    ['drop', 'Assembly'],
    ['barriers', 'Wire'],
    ['roadblock', 'Roadblock'],
  ]) {
    const r = newTable('T04', 1)
    r.actions = ['variant/' + option]
    const p = tableView(r, '').placements
    assert(p.some((t) => t.kind === kind))
    assert(!p.some((t) => t.kind === 'Mines'))
    assert(p.every((t) => marks.some((m) => m.front === t.file || m.back === t.file)))
  }
})
test('路障限制车辆穿越，检定成功移除', () => {
  const { s, m, list } = fixture('T03')
  const u = s.units[0]
  u.hex = '3:E10'
  u.roadEntry = '3:F9'
  s.obstacles[u.hex] = 'roadblock'
  const legal = orders(m, s).filter((o) => o.unit === u.id)
  assert(legal.some((o) => o.kind === 'move'))
  assert(legal.filter((o) => o.kind === 'move').every((o) => o.path?.[0] === u.roadEntry))
  const failed = structuredClone(s)
  execute(
    m,
    failed,
    legal.find((o) => o.kind === 'clearRoad')!,
    () => '',
  )
  assert.equal(failed.obstacles[u.hex], 'roadblock')
  s.seed = 2
  execute(
    m,
    s,
    legal.find((o) => o.kind === 'clearRoad')!,
    () => '',
  )
  assert(!list().some((p) => p.kind === 'Roadblock'))
})
test('教程回放重建行动标记，周期结束与伤害结算分离', () => {
  const r = newGame('T01', 1)
  r.actions = [
    'fire/US.A.1.2/G8',
    'move/US.A.1.1/G6',
    'move/US.A.1.3/F5',
    'pass',
    'assault/GE.1.1.1/G6',
    'pass',
    'resolve',
    'resolve/G6',
  ]
  const g = replay(r)
  const at = (n: number) => view(g, '', n).placements
  assert(at(4).some((p) => p.kind === 'Fire' && p.unit === 'US.A.1.2'))
  assert(at(4).some((p) => p.kind === 'Maneuver'))
  assert(!at(6).some((p) => p.kind === 'Fire' || p.kind === 'Maneuver'))
  assert(at(6).some((p) => p.kind === 'SADRM'))
  assert(!at(7).some((p) => p.kind === 'SADRM'))
})
