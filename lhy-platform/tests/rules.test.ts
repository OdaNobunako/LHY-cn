import { test } from 'node:test'
import assert from 'node:assert/strict'
import { engine, fold, nextRoll, Transaction } from '../packages/engine/core.ts'
import { adjacent, crossing, distance, hexes, type Hex } from '../packages/engine/hex.ts'
import { mission } from '../packages/content/missions.ts'
import { rules, setup } from '../packages/rules/index.ts'
import { assaultValue, score, type State, unit } from '../packages/rules/model.ts'
import { fireQuery, routes, sight } from '../packages/rules/queries.ts'
import { assaultQuery, resolveFire } from '../packages/rules/combat.ts'
import { initiative, minutes } from '../packages/rules/turn.ts'
import { assaultMarkers, newGame, replay, submit, view, atStep } from '../packages/platform/session.ts'

const initial = (seed = 1) => structuredClone(setup(mission('T01'), seed).state)
const act = (s: State, id: string) => rules.decide(s, id).state
const ids = (s: State) => rules.legal(s).map((a) => a.id)
const leader = 'US.A.1.2'

test('模块依赖和行动名冲突会被拒绝', () => {
  const m = { id: 'a', actions: () => [{ id: 'a' }], apply: () => {} }
  assert.throws(() => engine([m, m], () => {}))
  assert.throws(() => engine([{ ...m, requires: ['absent'] }], () => {}))
  assert.throws(() => engine([m, { ...m, id: 'b' }], () => {}).legal({}))
})
test('六角距离、边界及双向视线', () => {
  assert.equal(hexes.length, 112)
  assert.equal(adjacent('F3').length, 6)
  const s = initial()
  for (const a of hexes)
    for (const b of hexes) {
      assert.equal(distance(a, b), distance(b, a))
      assert.equal(distance(a, b) === 1, adjacent(a).includes(b))
      assert.equal(sight(s, a, b).clear, sight(s, b, a).clear)
    }
  assert.deepEqual(crossing('F3', 'F9'), [['F4'], ['F5'], ['F6'], ['F7'], ['F8']])
})
test('4.2.1 共边两侧同时遮挡才阻断，起终点不阻断', () => {
  const s = initial()
  s.mission.ground.G3 = 'forest'
  assert(sight(s, 'F3', 'H3').clear)
  s.mission.ground.G4 = 'forest'
  assert(!sight(s, 'F3', 'H3').clear)
  assert(sight(s, 'G3', 'G4').clear)
  assert(!sight(s, 'G3', 'G8').clear)
})
test('5.0 主动权同分奇德偶美，时间表边界', () => {
  assert.equal(initiative(7, 7), 'GE')
  assert.equal(initiative(6, 6), 'US')
  assert.equal(initiative(6, 5), 'US')
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(minutes), [2, 2, 3, 3, 3, 4, 4, 4, 5, 5])
})
test('6–9 激活、反应窗口、连续跳过与延后火力', () => {
  const s = initial()
  const before = JSON.stringify(s)
  const fired = act(s, 'fire/' + leader + '/F9')
  assert.equal(JSON.stringify(s), before)
  assert.equal(fired.seed, s.seed)
  assert.equal(fired.markers[0].drm, -2)
  assert(!ids(fired).some((id) => id.includes(leader)))
  const reaction = act(fired, 'pass')
  assert.equal(reaction.actor, 'GE')
  assert.equal(reaction.phase, 'react')
  assert(ids(reaction).includes('fire/GE.1.1.2/F3'))
  assert(
    ids(reaction)
      .filter((id) => id.startsWith('fire'))
      .every((id) => id.endsWith('/F3')),
  )
  const returnFire = act(reaction, 'fire/GE.1.1.2/F3')
  const blocked = rules.decide(returnFire, 'pass')
  assert.equal(blocked.state.phase, 'fire')
  assert.equal(blocked.events.filter((e) => e.kind === 'autoPass').length, 2)
  const clear = structuredClone(returnFire)
  unit(clear, 'US.A.1.3').hex = 'F4'
  const back = act(clear, 'pass')
  assert.equal(back.phase, 'react')
  assert.equal(back.actor, 'US')
  assert.equal(back.markers.length, 2)
  const final = rules.decide(back, 'pass')
  assert.equal(final.state.phase, 'fire')
  assert.equal(final.events.filter((e) => e.kind === 'window').length, 2)
  const resolved = act(final.state, 'resolve')
  assert.notEqual(s.seed, resolved.seed)
  assert.equal(resolved.markers.length, 0)
  assert.equal(resolved.phase, 'adjust')
})
test('7.1 联合激活成功与失败，每连一次', () => {
  const first = (seed: number) => act(setup(mission('T02'), seed).state, 'coordinate')
  assert.deepEqual(first(1).platoons, [1, 2])
  const failed = first(2)
  assert.deepEqual(ids(failed), ['activate/1', 'activate/2'])
  const rest = act(act(failed, 'activate/2'), 'pass')
  assert.deepEqual(rest.platoons, [1])
})
test('9.1 强制恢复前不能结束，12.5 重整得到额外行动', () => {
  const s = initial(4)
  unit(s, leader).status = 'broken'
  assert(!ids(s).includes('pass'))
  const rallied = act(s, 'recover/' + leader)
  assert.equal(unit(rallied, leader).spent, false)
  assert(ids(rallied).some((id) => id.startsWith('move/' + leader)))
  assert(!ids(rallied).includes('recover/' + leader))
})
test('10.1 日间激活 3 MP，反应 2 MP，森林 1.5，禁止超堆叠', () => {
  const s = initial()
  const reach = (hex: Hex) => routes(s, unit(s, leader)).find((a) => a.hex === hex)
  assert.equal(reach('F6')?.cost, 3)
  assert.equal(reach('D3')?.cost, 2.5)
  s.phase = 'react'
  assert(!reach('D3'))
  assert(!reach('F6'))
  assert.equal(reach('F5')?.cost, 2)
  const extra = { ...unit(s, leader), id: 'extra', hex: 'G3' as const }
  s.units.push(extra, { ...extra, id: 'other' })
  assert(!reach('G3'))
})
test('10.5 相邻突击立即入格，跨两格先暴露接近路线，周期后合流', () => {
  const s = initial()
  unit(s, leader).hex = 'F7'
  let t = act(s, 'assault/' + leader + '/F9')
  assert.equal(unit(t, leader).hex, 'F8')
  assert.deepEqual(assaultMarkers(t), [{ side: 'US', hex: 'F8', target: 'F9', file: 'US.Assault_B.png' }])
  t = act(t, 'pass')
  assert.equal(t.phase, 'react')
  assert(ids(t).includes('fire/GE.1.1.2/F8'))
  t = act(t, 'pass')
  assert.equal(unit(t, leader).hex, 'F9')
  assert.equal(act(t, 'resolve').phase, 'assault')
  unit(s, leader).hex = 'F8'
  t = act(s, 'assault/' + leader + '/F9')
  assert.equal(unit(t, leader).hex, 'F9')
  assert.deepEqual(assaultMarkers(t), [{ side: 'US', hex: 'F9', target: 'F9', file: 'US.Assault_F.png' }])
  assert(!ids(act(t, 'pass')).some((a) => a.includes('GE.1.1.2')))
})
test('11.3.3 射程、压制、近距、TEM，修正低于 -4 禁射', () => {
  const s = initial()
  const u = unit(s, leader)
  u.hex = 'F1'
  s.mission.ground.F9 = 'forest'
  const q = () => fireQuery(s, u, 'F9')
  assert.equal(q()?.value, -3)
  for (let i = 0; i < 2; i++) s.markers.push({ hex: 'F1', side: 'GE', from: 'F9', trace: [], drm: 1 })
  assert.equal(q()?.value, -4)
  s.markers.push(s.markers[0])
  assert.equal(q(), null)
  s.markers = []
  u.hex = 'F7'
  s.phase = 'react'
  s.previous = [{ kind: 'move', unit: 'GE.1.1.2', path: ['F9'] }]
  assert.equal(q()?.value, 1)
  assert(q()?.trace.some((t) => t.ref === '11.3.3c'))
})
test('11.3.1 单独离格携带射击标记', () => {
  const s = initial()
  s.markers.push({ hex: 'F3', side: 'GE', from: 'F9', trace: [], drm: 0 })
  assert.equal(act(s, 'move/' + leader + '/F5').markers[0].hex, 'F5')
})
test('13.1 同格每枚独立掷骰，只取最高一次，10 点减员', () => {
  const s = initial(53)
  for (let i = 0; i < 2; i++) s.markers.push({ hex: 'F9', from: 'F3', drm: 0, trace: [], side: 'US' })
  const tx = new Transaction(s)
  resolveFire(tx)
  assert.equal(tx.events.filter((e) => e.kind === 'casualty').length, 1)
  assert.equal(tx.events.filter((e) => e.kind === 'roll').length, 2)
  const reduced = unit(tx.state, 'GE.1.1.2')
  assert.equal(reduced.steps, 1)
  assert.equal(reduced.status, 'broken')
  assert.equal(assaultValue(reduced), 0)
  assert.equal(score(tx.state).cp, -4)
})
test('13.1 等于素质只暴露，超过素质混乱，其他单位进行素质检定', () => {
  const s = initial(1)
  unit(s, 'GE.1.1.2').concealed = true
  s.markers.push({ hex: 'F9', from: 'F3', drm: -2, trace: [], side: 'US' })
  const tx = new Transaction(s)
  resolveFire(tx)
  assert.equal(unit(tx.state, 'GE.1.1.2').concealed, false)
  assert.equal(unit(tx.state, 'GE.1.1.2').status, 'ready')
  unit(s, 'GE.1.1.1').hex = 'F9'
  s.markers[0].drm = 0
  const again = new Transaction(s)
  resolveFire(again)
  assert.equal(unit(again.state, 'GE.1.1.1').status, 'broken')
  assert(again.events.some((e) => e.ref === '13.3.1'))
})
test('14.2 突击差值限幅，胜方占格且败方按友方方向撤退', () => {
  const s = initial(1)
  unit(s, leader).hex = 'F8'
  unit(s, leader).av = 8
  let t = act(s, 'assault/' + leader + '/F9')
  assert.equal(assaultQuery(t, t.clashes[0]).value, 4)
  t = act(t, 'pass')
  if (t.phase === 'react') t = act(t, 'pass')
  t = act(act(t, 'resolve'), 'resolve/F9')
  assert.equal(t.clashes.length, 0)
  assert.equal(unit(t, leader).hex, 'F9')
  assert.notEqual(unit(t, 'GE.1.1.2').hex, 'F9')
})
test('20–21 时间、控制、伤亡上限和终局锁定', () => {
  const s = initial(1)
  s.phase = 'adjust'
  s.control.F7 = 'US'
  const end = act(s, 'finish')
  assert.equal(end.elapsed, 4)
  assert.equal(end.result?.winner, 'US')
  assert.deepEqual(ids(end), [])
  s.units = s.units.slice(2)
  assert.equal(score(s).cp, 12)
  assert.equal(act(s, 'finish').result?.winner, 'GE')
})
test('只读快照不发送 RNG 或隐藏敌方算子详情', () => {
  const g = replay(newGame('T01', 4))
  const units = structuredClone(g.state.units)
  units[5].concealed = true
  g.events.push({ kind: 'conceal', ref: '4.3', text: '', patch: { units } })
  g.starts[0]++
  const snapshot = view(g, 'test')
  assert(!('seed' in snapshot))
  assert.equal(snapshot.units[5].image, null)
  assert.equal(snapshot.units[5].quality, null)
})
test('拒绝伪造行动、过期序号、非当前方与版本不匹配的录播', () => {
  const r = newGame('T01', 1),
    g = replay(r)
  assert.throws(() => submit(g, 1, 'US', 'pass'))
  assert.throws(() => submit(g, 0, 'GE', 'pass'))
  assert.throws(() => replay({ ...r, actions: ['fake'] }))
  assert.throws(() => replay({ ...r, version: 'obsolete' }))
  assert.throws(() => replay({ ...r, revision: r.revision + 1 }))
})
for (const id of ['T01', 'T02', 'T03', 'T11', 'T05'])
  test(id + ' 64 局自博弈及随机行动，逐步事件折叠与全局重放', () => {
    for (let seed = 0; seed < 64; seed++) {
      let g = replay(newGame(id, seed)),
        rng = seed
      while (!g.state.result) {
        const seq = g.recording.actions.length
        assert(seq < 450)
        const legal = rules.legal(g.state)
        assert(legal.length)
        const pick = nextRoll(rng, legal.length)
        rng = pick.seed
        const prev = g
        g = submit(g, seq, g.state.actor, seed < 32 ? 'auto' : legal[pick.value - 1].id)
        assert.deepEqual(fold(prev.state, g.events.slice(prev.events.length)), g.state)
      }
      const restored = replay(JSON.parse(JSON.stringify(g.recording)))
      assert.deepEqual(restored.state, g.state)
      assert.deepEqual(atStep(g, g.starts.length - 1), restored.state)
      assert.deepEqual(restored.events, g.events)
      const stats = view(g, 'test').report.stats
      for (const t of stats) {
        assert.equal(
          t.loss,
          g.events
            .filter((e) => e.kind === 'casualty' && e.side === t.side)
            .reduce((n, e) => n + (e.value ?? 0), 0),
        )
        assert.equal(
          t.rolls,
          t.histogram.reduce((a, b) => a + b, 0),
        )
      }
    }
  })

test('突击标记随回放步数在接近格、目标格和结算后切换', () => {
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
  const game = replay(r)
  const at = (step: number) => view(game, 'test', step).assaultMarkers
  assert.deepEqual(at(4), [])
  assert.deepEqual(at(5), [{ side: 'GE', hex: 'G7', target: 'G6', file: 'GE.Assault_B.png' }])
  assert.deepEqual(at(6), [{ side: 'GE', hex: 'G6', target: 'G6', file: 'GE.Assault_F.png' }])
  assert.deepEqual(at(7), at(6))
  assert.deepEqual(at(8), [])
})
