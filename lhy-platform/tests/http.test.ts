import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { createApp } from '../server/http.ts'
import { catalog, root } from '../tools/catalog.ts'
import type { View, Recording } from '../packages/platform/session.ts'
import { missions } from '../packages/content/missions.ts'

test('内容索引、实际算子和地图引用可解析', () => {
  const { summary, files } = catalog()
  assert.equal(summary.version, '5.0.2')
  assert(summary.saves > 0 && summary.cards.length > 0)
  for (const m of missions) {
    assert(files.has('/assets/sector/' + m.sector))
    for (const u of [...m.start.map((u) => u.image), ...Object.keys(m.sections)])
      for (const face of ['F', 'B']) assert(files.has('/assets/counter/' + u + '_' + face + '.png'))
  }
})
test('本地裁判拒绝重复提交，重启续局，导入重放及伪造数据处理', async (t) => {
  const base = join(root, 'test-results')
  mkdirSync(base, { recursive: true })
  const dir = mkdtempSync(join(base, 'http-'))
  async function listen() {
    const app = createApp(dir)
    app.listen(0, '127.0.0.1')
    await once(app, 'listening')
    t.after(() => {
      app.close()
    })
    const addr = app.address()
    assert(addr && typeof addr !== 'string')
    return 'http://127.0.0.1:' + addr.port
  }
  let url = await listen()
  function post(path: string, body: unknown) {
    return fetch(url + '/api/' + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  }
  const db = await (await fetch(url + '/api/missions')).json()
  assert.deepEqual(
    db.map((m: { id: string }) => m.id),
    ['M01', 'M08', 'M44'],
  )
  assert.equal((await fetch(url + '/api/missions?id=M02')).status, 400)
  for (const m of db) {
    const game = await (await post('table/new', { mission: m.id })).json()
    const play = 'table/play?id=' + game.id
    const action = 'place/' + game.units[0].id + '/' + m.layout[0].sector + ':E4'
    assert.equal((await post(play, { seq: 0, action: 'ready' })).status, 400)
    const changed = await (await post(play, { seq: 0, action })).json()
    assert.equal(changed.units[0].hex, m.layout[0].sector + ':E4')
    assert.equal((await post(play, { seq: 0, action })).status, 409)
    const record = await (await fetch(url + '/api/table/export?id=' + game.id)).json()
    const copy = await (await post('table/import', record)).json()
    assert.notEqual(copy.id, game.id)
    assert.deepEqual({ ...copy, id: game.id }, changed)
    assert.equal((await post('table/import', { ...record, actions: ['bogus'] })).status, 400)
  }
  const maps = await (await fetch(url + '/api/maps')).json()
  assert.deepEqual(
    maps.map((m: { sector: number }) => m.sector),
    [3, 11, 41],
  )
  for (const [i, mission] of ['T03', 'T11', 'T05'].entries()) {
    const info = await (await fetch(url + '/api/board?mission=' + mission)).json()
    assert.deepEqual(info.cells, maps[i].cells)
    const image = await fetch(url + info.src)
    assert.equal(image.headers.get('content-type'), 'image/jpeg')
    assert((await image.arrayBuffer()).byteLength > 1000000)
    const created = await (await post('new', { mission })).json()
    const save = await (await fetch(url + '/api/export?id=' + created.id)).json()
    const restored = await (await post('import', save)).json()
    assert.equal(restored.mission.sector, maps[i].sector)
  }
  const units = await (await fetch(url + '/api/units')).json()
  assert.equal(units.length, 867)
  const trial = { kind: 'armor', armor: 4, atv: 12, range: 30, roll: 6, extra: 0, moving: false, distance: 2 }
  for (const weapon of ['GD.Dummy.T34.png', 'GE.1.1.b_F.png', 'GD.T.1.1.1_B.png', 'bad.png']) {
    assert.equal((await post('trial', { ...trial, weapon })).status, 400)
  }
  const zero = await post('trial', { ...trial, weapon: 'GE.FlaK38.4_F.png' })
  assert.match((await zero.json()).detail, /ATV 0，/)
  assert.equal((await post('trial', { ...trial, weapon: 'base.US.LATW_F.png', distance: 3 })).status, 400)
  const info = await (await fetch(url + '/api/rules/info')).json()
  assert.equal(info.numbered, 266)
  assert.equal((await (await fetch(url + '/api/rules?id=11.3.3b')).json()).id, '11.3.3')
  assert.equal((await (await fetch(url + '/api/rules?kind=chart')).json()).total, 22)
  assert.equal((await fetch(url + '/api/rules?id=unknown')).status, 400)
  assert.equal((await fetch(url + '/data/rules.sqlite')).status, 404)
  const game = (await (await post('new', { mission: 'T01' })).json()) as View
  assert.equal(
    game.actions.some((a) => a.id === 'pass'),
    true,
  )
  const path = 'play?id=' + game.id
  const payload = { seq: 0, actor: 'US', action: 'move/US.A.1.2/F6', seed: 1 }
  assert.equal((await post(path, { ...payload, actor: 'GE' })).status, 400)
  assert.equal((await post(path, { ...payload, action: 'move/US.A.1.2/F9' })).status, 400)
  const res = await Promise.all([post(path, payload), post(path, payload)])
  assert.deepEqual(res.map((r) => r.status).sort(), [200, 409])
  const now = (await res.find((r) => r.ok)!.json()) as View
  assert.equal(now.step, 1)
  assert.equal(now.units.find((u) => u.id === 'US.A.1.2')?.hex, 'F6')
  url = await listen()
  const after = await (await fetch(url + '/api/view?id=' + game.id)).json()
  assert.deepEqual(after, now)
  const old = (await (await fetch(url + '/api/view?id=' + game.id + '&step=0')).json()) as View
  assert.equal(old.actions.length, 0)
  assert.deepEqual(old.units, game.units)
  const r = (await (await fetch(url + '/api/export?id=' + game.id)).json()) as Recording
  assert.deepEqual(r.actions, [payload.action])
  const imported = (await (await post('import', r)).json()) as View
  assert.notEqual(imported.id, now.id)
  assert.deepEqual({ ...imported, id: now.id }, now)
  assert.equal((await post('import', { ...r, actions: ['fake'] })).status, 400)
  assert.equal((await fetch(url + '/saves/' + game.id + '.json')).status, 404)
  assert.equal(
    (await fetch(url + '/api/export?id=' + game.id, { headers: { origin: 'http://example.org' } })).status,
    403,
  )
})
