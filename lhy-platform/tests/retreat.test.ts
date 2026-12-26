import assert from 'node:assert/strict'
import { test } from 'node:test'
import { scenario, roster } from '../packages/content/scenarios.ts'
import { start, board, foot, tank } from '../packages/rules/field.ts'
import { retreatRoutes, routeId, RetreatChoice } from '../packages/rules/retreat.ts'
import { retreat } from '../packages/rules/effects.ts'
import { newTable, tableView } from '../packages/platform/table.ts'
import { decide } from '../packages/platform/opponent.ts'
function fixture(armor = false) {
  const m = scenario('T02')
  const u = roster(scenario(armor ? 'T03' : 'T02'), 1).find(
    (t) => t.side === 'US' && (armor ? tank(t) : foot(t)),
  )!
  u.hex = '9:F5'
  const s = start(m, {
    turn: 1,
    elapsed: 0,
    initiative: 'US',
    seat: 'US',
    setup: false,
    units: [u],
    control: {},
    assaults: new Map(),
    result: '',
    note: '',
    seed: 1,
  })
  return { s, m, u }
}
test('14.3.3 首格掩护、工事、夜间上限与炮击终点', () => {
  const { m, s, u } = fixture()
  const routes = () => retreatRoutes(m, s, u)
  assert(routes().some((r) => r.path.length === 4))
  assert(routes().some((r) => r.path.join() === '9:G5'))
  assert(!routes().some((r) => r.path.join() === '9:F4'))
  s.obstacles['9:F4'] = 'ip'
  assert(routes().some((r) => r.path.join() === '9:F4'))
  s.light = 'night'
  assert(routes().every((r) => r.path.length <= 3))
  s.markers.push({ kind: 'HE', side: 'GE', source: 'test', hex: '9:F4', drm: 0 })
  assert(routes().every((r) => r.path.at(-1) !== '9:F4'))
  s.retreatInput = []
  assert.throws(() => retreat(m, s, u, 2), RetreatChoice)
  const r = routes().find((r) => r.path.length === 3)!
  s.retreatInput = [routeId(r)]
  retreat(m, s, u, 2)
  assert.equal(u.hex, r.path.at(-1))
})
test('14.3.3.3 车辆可向敌方边退，4 MP，故障车辆消灭', () => {
  const { m, s, u } = fixture(true)
  const routes = retreatRoutes(m, s, u)
  assert(routes.every((r) => r.cost <= 4))
  assert(routes.some((r) => r.path[0] === '9:F6'))
  assert(!routes.some((r) => r.path[0] === '9:E6'))
  u.fault = true
  retreat(m, s, u, 2)
  assert(u.removed)
})
test('14.3.3.2 退路优先级及突围，不以敌占格为终点', () => {
  const { m, s, u } = fixture()
  const b = board(m)
  const list = b.cell(u.hex!).neighbors.filter((k) => b.edge(k, 'US') < b.edge(u.hex!, 'US'))
  for (const h of list) s.units.push({ ...u, id: 'GE.' + h, side: 'GE', hex: h })
  const paths = retreatRoutes(m, s, u)
  assert(paths.length > 0)
  assert(paths.every((r) => r.breach && !list.includes(r.path.at(-1)!)))
})
test('6.0 选连后不可越连激活，撤销还原', () => {
  const r = newTable('M08', 1)
  r.actions.push('auto', 'auto')
  let v = tableView(r, 'activation-test')
  assert(v.auto!.activation!.companies.includes('US.B'))
  r.actions.push('live:company/US.B')
  v = tableView(r, 'activation-test')
  assert(v.auto!.activation!.platoons.every((g) => g.startsWith('US.B.')))
  assert.throws(() =>
    tableView({ ...r, actions: [...r.actions, 'live:platoon/US.Arm.A.1'] }, 'activation-test'),
  )
  r.actions.push('live:platoon/US.B.2')
  assert.deepEqual(tableView(r, 'activation-test').auto!.groups, ['US.B.2'])
  r.actions.pop()
  assert.deepEqual(tableView(r, 'activation-test').auto!.groups, [])
})
test('突击撤退交给执行方，非法路线被拒绝，重放和撤销保持骰点', () => {
  const m = scenario('M08'),
    r = newTable(m.id, 1)
  let v = tableView(r, 'retreat-live')
  for (let i = 0; i < 400 && !v.result; i++) {
    if (v.auto!.phase === 'assault' && v.auto!.retreat) break
    r.actions.push('live:' + decide(m, v, 0))
    v = tableView(r, 'retreat-live')
  }
  const prompt = v.auto!.retreat!
  assert(prompt)
  assert(v.units.some((t) => t.side === v.seat && t.id === prompt.unit))
  assert.throws(() => tableView({ ...r, actions: [...r.actions, 'live:retreat/99:Z99'] }, 'retreat-live'))
  r.actions.push('live:' + prompt.options[0].id)
  const next = tableView(r, 'retreat-live')
  assert.deepEqual(next.auto!.log, tableView(r, 'retreat-replay').auto!.log)
  r.actions.pop()
  assert.deepEqual(tableView(r, 'retreat-live').auto!.retreat, prompt)
})
