import assert from 'node:assert/strict'
import { battles } from '../packages/content/scenarios.ts'
import { nextRoll } from '../packages/engine/core.ts'
import { newTable, tableView } from '../packages/platform/table.ts'

let mixedSteps = 0
for (const m of battles) {
  const hexes = new Set(m.board.cells.filter((c) => !c.excluded).map((c) => c.key))
  let n = 0
  for (const random of [false, true]) {
    for (let seed = 0; seed < (random ? 6 : 25); seed++) {
      const record = newTable(m.id, seed)
      const slot = 'verify/' + m.id
      let rng = seed
      if (random && m.training && seed % 2)
        record.actions.push('variant/' + (m.id === 'T04' ? 'drop' : 'night'))
      let v = tableView(record, slot)
      for (let i = 0; i < (random ? 1800 : 50) && !v.result; i++) {
        const options = v.auto!.orders
        let action = 'auto'
        if (random) {
          const r = nextRoll(rng, Math.max(1, options.length))
          rng = r.seed
          if (options.length && i % 4 !== 0) action = options[r.value - 1].id
          mixedSteps++
        } else if (!v.setup) action = 'round'
        record.actions.push(action)
        v = tableView(record, slot)
        assert.equal(v.units.length, new Set(v.units.map((t) => t.id)).size, m.id + ' 重复单位')
        for (const t of v.units) assert((!t.hex || hexes.has(t.hex)) && t.loss <= t.steps, m.id + ' ' + t.id)
      }
      assert(v.result, m.id + ' seed ' + seed + ' 未结束')
      assert.equal(v.auto!.orders.length, 0)
      n++
    }
  }
  console.log(m.id, n + ' 局通过')
}
console.log('混合行动共 ' + mixedSteps + ' 步')
