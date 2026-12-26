import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { createApp } from '../server/http.ts'
import { battles, scenario } from '../packages/content/scenarios.ts'
import { newTable, tableView, type TableView } from '../packages/platform/table.ts'
import { decide, selectPlan } from '../packages/platform/opponent.ts'

test('AI 选择成功率较高的策略并探索未尝试的策略', () => {
  assert.equal(selectPlan([{ plan: 0, reward: 1 }]), 1)
  assert.equal(selectPlan([0, 1, 2, 3].map((plan) => ({ plan, reward: Number(plan === 2) }))), 2)
})
test('八个剧本双方均能通过合法指令完成推演', () => {
  for (const m of battles) {
    const r = newTable(m.id, 31)
    let v = tableView(r, m.id)
    while (!v.result && v.seq < 800) {
      r.actions.push(decide(m, v, v.seat === m.attacker ? 3 : 1))
      v = tableView(r, m.id)
    }
    assert.ok(v.result, m.id)
    assert.equal(tableView(r, '').result, v.result)
  }
})
test('人机存档、撤销与独立学习记录', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lhy-ai-'))
  const app = createApp(dir)
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  t.after(() => {
    app.close()
  })
  const addr = app.address()
  assert(addr && typeof addr !== 'string')
  const base = 'http://127.0.0.1:' + addr.port + '/api/table/'
  async function post(path: string, body: unknown): Promise<TableView> {
    const res = await fetch(base + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const data = await res.json()
    assert.ok(res.ok, JSON.stringify(data.error))
    return data
  }
  const opts = { mission: 'T01', ai: 'GE' }
  let v = await post('new', opts)
  const play = (action: string) => post('play?id=' + v.id, { seq: v.seq, action })
  const step = () => play(decide(scenario(v.mission), v, 0))
  const first = v.seq
  v = await step()
  v = await play('undo')
  assert.equal(v.seq, first)
  while (!v.result && v.seq < 500) {
    assert.equal(v.seat, 'US')
    v = await step()
  }
  assert.ok(v.result)
  const record = await (await fetch(base + 'export?id=' + v.id)).json()
  assert.equal((await post('import', record)).result, v.result)
  assert.equal(Object.keys(JSON.parse(readFileSync(join(dir, 'ai-training.json'), 'utf8'))).length, 1)
  assert.equal((await post('new', opts)).ai?.games, 1)
  assert.equal((await post('new', { ...opts, ai: 'US' })).ai?.games, 0)

  v = await post('new', { mission: 'M08' })
  v = await play('auto')
  assert.equal(v.seq, 1)
  v = await play('undo')
  assert.equal(v.seq, 0)
  v = await play('control/GE')
  assert.equal(v.seat, 'US')
  assert.equal(v.setup, true)
  v = await play('control/manual')
  assert.equal(v.ai, undefined)
  v = await play('deploy')
  assert.ok(v.units.filter((u) => u.side === 'US').every((u) => u.hex))
  v = await post('new', { mission: 'T02' })
  while (!v.result && v.seq < 800) v = await play('round')
  assert.ok(v.result)
  const replay = await (await fetch(base + 'export?id=' + v.id)).json()
  assert.ok(!replay.actions.some((x: string) => ['round', 'auto'].includes(x)))
  for (const ai of ['US', 'GE']) assert.equal((await post('new', { mission: 'T02', ai })).ai?.games, 1)
})

test('AI 战后挺进优先分散，按剩余步数统计友军及待突击单位', () => {
  const m = scenario('T02')
  const v = tableView(newTable(m.id, 12), '')
  const [u, x, y] = v.units.filter((t) => t.side === v.seat && t.steps === 2)
  const h = m.board.cells.find((c) => c.points || c.church)!.key
  v.units = [u, x, y]
  x.hex = h
  v.auto!.charges[y.id] = h
  v.auto!.orders = [
    { id: 'advance', kind: 'advance', hex: h, unit: u.id },
    { id: 'stay', kind: 'stay' },
  ]
  assert.equal(decide(m, v, 0), 'stay')
  x.loss = y.loss = 1
  assert.equal(decide(m, v, 0), 'advance')
})
