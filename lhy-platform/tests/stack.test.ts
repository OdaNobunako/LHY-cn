import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newTable, tableView } from '../packages/platform/table.ts'
test('同行移动与突击按出发位置校验，可重放并整步撤销', () => {
  const r = newTable('T01', 1)
  r.actions = [
    'move/US.A.1.2/9:G5',
    'move/US.A.1.3/9:G5',
    'move/US.A.1.1/9:I1',
    'pass',
    'move/GE.1.1.3/9:F7',
    'move/GE.1.1.2/9:G9',
    'move/GE.1.1.1/9:E7',
    'pass',
    'pass',
    'pass',
    'fire',
    'time',
    'move/GE.1.1.3/9:C7',
    'move/GE.1.1.2/9:H11',
    'move/GE.1.1.1/9:G6',
    'pass',
  ]
  const v = tableView(r, 'stack-test')
  for (const kind of ['move', 'assault']) {
    const batch = Object.values(v.auto!.batches).find((b) => b.id.startsWith('stack:' + kind + '/'))!
    assert.ok(batch)
    const next = { ...r, actions: [...r.actions, batch.id] }
    const x = tableView(next, 'stack-test')
    assert.equal(x.seq, v.seq + 1)
    for (const id of batch.members) assert.ok(x.units.find((t) => t.id === id)?.spent)
    assert.deepEqual(x.units, tableView(next, 'replay-stack').units)
    assert.deepEqual(tableView(r, 'stack-test').units, v.units)
    assert.throws(() => tableView({ ...r, actions: [...r.actions, batch.id + '|invalid'] }, 'stack-test'))
  }
})
