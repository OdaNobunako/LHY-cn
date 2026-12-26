import { test } from 'node:test'
import assert from 'node:assert/strict'
import { basename } from 'node:path'
import { scenarios, scenario, roster } from '../packages/content/scenarios.ts'
import { catalog } from '../tools/catalog.ts'
import { evaluate, tableView, newTable } from '../packages/platform/table.ts'
import { sides, type Side } from '../packages/rules/model.ts'

test('M44 村庄、秘密加固、F10 例外和苏军伤亡差', () => {
  const m = scenario('M44'),
    cells = m.board.cells
  assert.equal(m.board.tiles[0].rotation, 90)
  assert.equal(cells.filter((c) => c.points).length, 21)
  assert.equal(cells.find((c) => c.key === '41:J9')!.points, 0)
  assert.equal(cells.filter((c) => c.excluded).length, 26)
  const r = newTable('M44', 64),
    view = () => tableView(r, 'fort44')
  const id = view().units.find((u) => u.kind === '步兵班')!.id
  assert.throws(() => tableView({ ...r, actions: ['place/' + id + '/41:E10'] }, ''))
  assert.throws(() => tableView({ ...r, actions: ['fort/41:F5'] }, ''))
  r.actions.push('fort/41:E4', 'place/' + id + '/41:F10')
  assert.equal(view().units.find((u) => u.id === id)!.hidden, false)
  r.actions.push('place/' + id + '/41:F9', 'deploy')
  assert.equal(view().fort, '41:E4')
  assert(view().units.find((u) => u.id === id)!.hidden)
  r.actions.push('ready')
  const v = view()
  assert.equal(v.seat, 'US')
  assert(!v.fort)
  assert.equal(v.units.filter((u) => u.id.startsWith('GD.T.1.2.')).length, 3)
  assert(v.units.some((u) => u.id === 'GD.1.Federov'))
  const defenders = roster(m, 8)
    .filter((u) => u.side === 'GE')
    .map((u) => ({ ...u, hex: '41:E4' }))
  assert(defenders.some((u) => u.support && u.elite && u.label === 'JgdPz 38t'))
  const check = (n: number, us = 0, ge = 0) => evaluate(m, {}, { US: us, GE: ge }, n, defenders)
  assert(!check(40).result)
  assert.equal(check(0, 8).cp, 8)
  assert.match(check(0, 9).result, /德军胜/)
  assert.match(check(0, 0, 2).result, /苏军胜/)
  for (const u of defenders) if (u.steps && !u.support) u.broken = true
  assert.match(check(30).result, /苏军胜/)
  assert.match(check(31).result, /平局/)
  assert.match(check(40).result, /平局/)
  assert.match(check(41).result, /德军胜/)
})
const one = scenario('M01'),
  eight = scenario('M08')
test('剧本库只包含三份指定原卡，算子、步数、迫击炮标记均有来源', () => {
  const { files } = catalog()
  assert.deepEqual(
    scenarios.map((m) => m.number),
    [1, 8, 44],
  )
  assert(scenario('T01').training)
  for (const m of scenarios) {
    assert.equal(basename(files.get(m.src)!), m.card)
    for (let seed = 0; seed < 24; seed++) {
      const units = roster(m, seed)
      assert.equal(new Set(units.map((u) => u.id)).size, units.length)
      assert.equal(units.filter((u) => u.kind === '坦克').length, m === one ? 0 : m === eight ? 5 : 4)
      for (const u of units) assert(files.has('/assets/counter/' + u.file))
      for (const side of sides) {
        assert.equal(
          units.filter((u) => u.side === side).reduce((n, u) => n + u.steps, 0),
          m.forces[side].steps,
        )
        for (const mark of m.support[side]) assert(files.has('/assets/mark/' + mark.front))
      }
    }
  }
})
test('M01 右下转左下，数字向南递增，东西半格不入场', () => {
  const b = one.board
  assert.deepEqual(b.tiles[0].matrix, [0, 1, -1, 0, 1968, 0])
  assert.equal(b.cells.filter((c) => c.excluded).length, 26)
  assert(b.cells.every((c) => !c.excluded || (!c.zone && !c.neighbors.length)))
  const at = (h: string) => b.cells.find((c) => c.key === '11:' + h)!
  assert(at('B13').x < at('J13').x)
  assert(at('E8').y < at('E9').y)
  assert.equal(at('E8').zone, 'US')
  assert.equal(at('E9').zone, 'US')
  assert.equal(at('E10').zone, undefined)
  assert.equal(at('F13').zone, 'GE')
  assert.equal(at('E13').zone, 'GE')
  assert.equal(at('K13').zone, undefined)
  assert.equal(at('F12').zone, undefined)
})
test('M08 北图正向，南图倒转，A 行合并且邻接双向，部署包含 B/C 行', () => {
  const b = eight.board,
    at = (key: string) => b.cells.find((c) => c.key === key)!
  assert.deepEqual(
    b.tiles.map((t) => [t.sector, t.rotation]),
    [
      [11, 0],
      [3, 180],
    ],
  )
  assert.equal(b.cells.length, 283)
  assert.equal(b.cells.filter((c) => c.aliases.length === 2).length, 13)
  assert.deepEqual(at('11:A1').aliases, ['11:A1', '3:A13'])
  assert.equal(at('11:A7').neighbors.length, 6)
  for (const c of b.cells) for (const h of c.neighbors) assert(at(h).neighbors.includes(c.key))
  assert(at('11:K1').y < at('11:A1').y && at('3:K1').y > at('11:A1').y)
  assert.equal(at('11:B1').zone, 'GE')
  assert.equal(at('11:A1').zone, undefined)
  assert.equal(at('11:C1').zone, 'GE')
  assert.equal(at('3:C1').zone, 'US')
  assert.equal(at('3:B1').zone, undefined)
  assert.equal(at('3:D1').zone, 'US')
  assert.equal(at('11:E4').points, 3)
  assert.equal(
    b.cells.reduce((a, c) => a + c.points, 0),
    13,
  )
  assert(!b.cells.some((c) => c.key.startsWith('3:') && c.points))
})
test('M01 隐藏、先部署、南缘入场、存档重放', () => {
  const r = newTable(one.id, 21)
  r.version = 'table-1'
  const view = () => tableView(r, 'test')
  const start = view()
  assert.equal(start.seat, 'US')
  assert(start.units.every((u) => u.hidden))
  assert.throws(() => tableView({ ...r, actions: ['ready'] }, ''))
  for (const key of ['11:F10', '11:K6', '3:F8'])
    assert.throws(() => tableView({ ...r, actions: ['place/' + start.units[0].id + '/' + key] }, ''))
  r.actions = start.units.map((u, i) => 'place/' + u.id + '/11:F' + (i + 1))
  r.actions.push('ready')
  const ge = view()
  assert.equal(ge.seat, 'GE')
  assert(!ge.setup)
  assert(ge.units.every((u) => u.side === 'GE' && !u.hidden && !u.hex))
  assert.throws(() => tableView({ ...r, actions: [...r.actions, 'place/GE.2.2.1/11:F12'] }, ''))
  r.actions.push('place/GE.2.2.1/11:F13', 'place/GE.2.2.1/11:E4', 'end')
  assert.equal(view().score.church, true)
  assert.deepEqual(tableView(JSON.parse(JSON.stringify(r)), 'test'), view())
})
test('M08 可完整部署与换方，坦克离开目标恢复原控制权，计分按回合末判定', () => {
  const r = newTable(eight.id, 701)
  r.version = 'table-1'
  const view = () => tableView(r, 'test')
  for (const side of ['GE', 'US']) {
    const s = view()
    assert.equal(s.seat, side)
    const cells = eight.board.cells.filter((c) => c.zone === side && !c.points && !c.half)
    r.actions.push(
      ...s.units.filter((u) => u.side === side).map((u, i) => 'place/' + u.id + '/' + cells[i].key),
      'ready',
    )
  }
  assert(!view().setup)
  const tank = view().units.find((u) => u.side === 'US' && u.kind === '坦克')!
  r.actions.push('place/' + tank.id + '/11:E4')
  assert.equal(view().score.count, 3)
  r.actions.push('place/' + tank.id + '/3:D1', 'mortar')
  assert.equal(view().score.count, 0)
  assert.match(view().note, /60 mm/)
  const targets = eight.board.cells.filter((c) => c.points === 1).slice(0, 7)
  for (const c of targets) r.actions.push('place/US.B.1.1/' + c.key)
  r.actions.push('place/US.B.1.1/11:E4')
  assert.equal(view().score.count, 10)
  assert(!view().result)
  r.actions.push('end')
  assert.match(view().result, /美军胜/)
  assert.equal(view().score.total, view().elapsed)
})
test('胜负边界、平局、伤亡差严格超限和教堂条件', () => {
  for (const m of [one, eight]) {
    const control: Record<string, Side> = {}
    for (const c of m.board.cells.filter((c) => c.points && !c.church).slice(0, m === one ? 5 : 7))
      control[c.key] = m.attacker
    const score = (t: number, us = 0, ge = 0) => evaluate(m, control, { US: us, GE: ge }, t)
    const max = m === one ? 35 : 40
    assert(!score(max).complete)
    assert(!score(max + 10).result)
    assert(score(max + 11).result)
    assert(!score(10, m.forces.US.cdl).result)
    assert(!score(10, 0, m.forces.GE.cdl).result)
    assert.match(score(10, m.forces.US.cdl + 1).result, /德军胜/)
    assert.match(score(10, 0, m.forces.GE.cdl + 1).result, /美军胜/)
    control['11:E4'] = m.attacker
    assert(score(20).complete)
    assert.match(score(max).result, m === one ? /德军胜/ : /美军胜/)
    assert.match(score(max + 1).result, /平局/)
    assert.match(score(max + 10).result, /平局/)
    assert.match(score(max + 11).result, m === one ? /美军胜/ : /德军胜/)
    assert.equal(score(10, 1).total, m === one ? 6 : 14)
  }
})

test('手动剧本突击标记不泄露隐蔽单位，揭示后显示，撤离、撤销和回合结束同步', () => {
  const r = newTable(one.id, 21)
  r.version = 'table-1'
  const view = () => tableView(r, 'test')
  const units = view().units
  r.actions = units.map((u, i) => 'place/' + u.id + '/11:F' + (i + 1))
  r.actions.push('ready', 'place/GE.2.2.1/11:F13', 'place/GE.2.2.1/11:F1')
  assert.deepEqual(view().assaultMarkers, [])
  r.actions.push('swap', 'reveal/' + units[0].id)
  const marker = [{ hex: '11:F1', side: 'GE', file: 'GE.Assault_F.png' }]
  assert.deepEqual(view().assaultMarkers, marker)
  r.actions.push('place/' + units[0].id + '/11:E1')
  assert.deepEqual(view().assaultMarkers, [])
  r.actions.pop()
  assert.deepEqual(view().assaultMarkers, marker)
  r.actions.push('end')
  assert.deepEqual(view().assaultMarkers, [])
})

test('§21.2 苏日伤亡差逐步计一分，普通方查表，CDL 仍按步数', () => {
  const m = scenario('T04')
  for (const n of [0, 1, 2, 5, 6]) {
    const q = evaluate(m, {}, { US: 2 + n, GE: 2 }, 10)
    assert.equal(q.cp, n)
    assert.equal(q.total, 10 + n)
    assert.equal(q.result.includes('伤亡差超限'), n > m.forces.US.cdl)
  }
  assert.equal(evaluate(m, {}, { US: 1, GE: 3 }, 10).cp, -6)
  const jp = structuredClone(eight)
  jp.forces.GE.nationality = 'JP'
  assert.equal(evaluate(jp, {}, { US: 2, GE: 5 }, 10).total, 7)
  assert.equal(evaluate(jp, {}, { US: 3, GE: 2 }, 10).cp, 4)
  jp.attacker = 'GE'
  assert.equal(evaluate(jp, {}, { US: 2, GE: 5 }, 10).total, 13)
})
