import test from 'node:test'
import assert from 'node:assert/strict'
import { lookup, type Trial } from '../packages/rules/tables.ts'

const q: Trial = { kind: 'armor', roll: 8, armor: 8, atv: 3, range: 21, distance: 10, moving: true, extra: 0 }
test('11.5.3 规则书第 21–22 页示例，谢尔曼对移动目标净 DRM 为 +1', () => {
  assert.match(lookup(q).detail, /净 DRM 1/)
  assert.equal(lookup(q).result, '目标被摧毁')
  assert.equal(lookup({ ...q, roll: 7 }).result, '装甲车辆故障')
  assert.equal(lookup({ ...q, roll: 6 }).result, '无影响')
})
test('13.2 车辆低骰免疫、自然 10、禁射与射程边界', () => {
  assert.equal(lookup({ ...q, roll: 2, armor: 1 }).result, '原骰 ≤ 2，无影响')
  assert.equal(lookup({ ...q, roll: 10, armor: 13 }).result, '装甲车辆故障')
  assert.equal(lookup({ ...q, roll: 10, armor: 14 }).result, '无影响')
  assert.equal(lookup({ ...q, extra: -6 }).result, '无效火力，禁止开火')
  assert.match(lookup({ ...q, extra: 12 }).detail, /净 DRM 8/)
  assert.throws(() => lookup({ ...q, distance: 22 }))
  assert.throws(() => lookup({ ...q, roll: 0 }))
})
test('12.7 / 19.1 故障与雷区检定', () => {
  assert.deepEqual(
    [1, 2, 4, 5, 7, 8, 10].map((roll) => lookup({ kind: 'repair', roll }).result),
    ['重整', '恢复', '恢复', '仍然故障', '仍然故障', '被击毁并放弃', '被击毁并放弃'],
  )
  assert.equal(lookup({ kind: 'mine', target: 'afv', roll: 8 }).result, '无影响')
  assert.equal(lookup({ kind: 'mine', target: 'afv', roll: 9 }).result, '装甲车辆故障')
  assert.equal(lookup({ kind: 'mine', target: 'soft', roll: 8 }).result, '车辆被摧毁')
  assert.match(lookup({ kind: 'mine', target: 'foot', roll: 10 }).result, /损失/)
})
