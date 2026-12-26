import test from 'node:test'
import assert from 'node:assert/strict'
import { maps, mapGround } from '../packages/content/maps.ts'
import { mission } from '../packages/content/missions.ts'
import { distance, point, type Hex } from '../packages/engine/hex.ts'
import { board, line, newGame, replay } from '../packages/platform/session.ts'
import { setup } from '../packages/rules/index.ts'
import { fireQuery, routes, sight } from '../packages/rules/queries.ts'
import { arrival } from '../packages/rules/model.ts'

test('第 3、11、41 分区入库，完整格、半格、格边和任务地形一致', () => {
  assert.deepEqual(
    maps.map((m) => m.sector),
    [3, 11, 41],
  )
  assert.throws(() => mapGround(9))
  for (const [i, m] of maps.entries()) {
    const id = ['T03', 'T11', 'T05'][i]
    const b = board(id),
      task = mission(id)
    assert.equal(b.sector, m.sector)
    assert.equal(b.src, '/assets/sector/' + m.sector)
    assert.deepEqual(b.cells, m.cells)
    assert.equal(m.cells.filter((c) => c.half).length, 36)
    assert.equal(m.cells.filter((c) => !c.half).length, 112)
    const cells = new Map(m.cells.map((c) => [c.h, c]))
    assert.equal(cells.size, 148)
    assert.deepEqual(point('K1'), { x: 1, y: 0 })
    assert.deepEqual(point('B13'), { x: 26, y: 9 })
    for (const c of m.cells) {
      assert.equal(c.ground, task.ground[c.h])
      assert.deepEqual({ x: c.x, y: c.y }, point(c.h))
      for (const field of ['neighbors', 'roads', 'trails', 'walls', 'treeLines'] as const) {
        for (const other of c[field] ?? []) {
          assert.equal(distance(c.h, other), 1)
          assert(cells.get(other)?.[field]?.includes(c.h))
        }
      }
    }
    assert([...task.start.map((u) => u.hex), ...task.objectives].every((h) => cells.has(h)))
    const s = setup(task, 2).state
    for (const a of cells.keys())
      for (const b of cells.keys()) assert.equal(sight(s, a, b).clear, sight(s, b, a).clear)
  }
  assert.equal(maps[0].walls.length, 0)
  assert.equal(maps[1].walls.length, 5)
  assert.equal(mission('T03').ground.G8, 'stone')
  assert.equal(mission('T11').ground.E4, 'stone')
  assert.equal(mission('T03').ground.E4, 'dense')
})
test('半格通行与道路消耗按地图判定，旧任务仍限于完整格', () => {
  const old = replay(newGame('T01', 12))
  assert.equal(board('T01').cells.length, 112)
  assert.throws(() => line(old, 'A12', 'B11'))
  const game = replay(newGame('T11', 12))
  assert(line(game, 'A12', 'B11').clear)
  function from(id: string, h: Hex) {
    const s = setup(mission(id), 12).state
    const u = { ...s.units[0], hex: h }
    s.units = [u]
    return routes(s, u)
  }
  assert.equal(from('T11', 'A12').find((a) => a.hex === 'B11')?.cost, 1)
  assert.equal(from('T11', 'B12').find((a) => a.hex === 'B11')?.cost, 1.5)
  assert(!from('T01', 'B11').some((a) => a.hex === 'A12'))
  assert(from('T03', 'B11').some((a) => a.hex === 'A12'))
})
test('石墙遮挡双向视线，相邻共边按先到方给予掩护', () => {
  const s = setup(mission('T11'), 1).state
  assert.match(sight(s, 'C5', 'F5').block ?? '', /石墙/)
  assert(sight(s, 'D4', 'E5').clear)
  const woods = setup(mission('T03'), 1).state
  assert.equal(sight(woods, 'C5', 'F5').block, 'D5')
  assert.equal(sight(woods, 'F5', 'C5').block, 'E5')
  const a = { ...s.units[0], hex: 'E5' as const }
  const b = { ...s.units[3], hex: 'D4' as const }
  s.units = [b]
  Object.assign(s, arrival(s, a.side, a.hex))
  s.units = [a, b]
  assert.equal(fireQuery(s, a, b.hex)?.trace.find((m) => m.ref === '4.1.7')?.value, -1)
  assert(!fireQuery(s, b, a.hex)?.trace.some((m) => m.ref === '4.1.7'))
})
