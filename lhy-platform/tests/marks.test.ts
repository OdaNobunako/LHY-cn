import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { source, catalog } from '../tools/catalog.ts'
import { marks, fireMark } from '../packages/content/marks.ts'
import { fireBounds } from '../packages/rules/values.ts'
import { getRule } from '../packages/rulebook/index.ts'

test('标记数据库逐图覆盖，正反配对、近卫军归属和条文链接', () => {
  const { files } = catalog()
  const faces = marks.flatMap((m) => (m.back ? [m.front, m.back] : [m.front]))
  assert.deepEqual(faces.sort(), readdirSync(join(source, 'images', 'mark')).sort())
  assert.equal(new Set(marks.map((m) => m.id)).size, 169)
  assert.equal(faces.length, 206)
  for (const file of faces) {
    const path = files.get('/assets/mark/' + file)
    assert(path)
    assert.equal(readFileSync(path).readUInt32BE(0), 0x89504e47)
  }
  for (const m of marks) {
    if (m.rule) assert(getRule(m.rule))
    if (m.id.startsWith('GD.')) assert(m.army === 'SU' && m.branch === '近卫军')
    if (m.back) assert.equal(m.front.replace('_F.png', ''), m.back.replace(/_B(\.FIX)?\.png$/, ''))
  }
  assert.equal(marks.filter((m) => m.back?.endsWith('.FIX.png')).length, 3)
  assert.equal(marks.find((m) => m.id === 'Mkr_Illumination')?.back, null)
})
test('全部火力修正及侧击标记与裁判范围一致', () => {
  for (const [i, k] of (['SADRM', 'MDRM', 'ATDRM'] as const).entries()) {
    const { min, max } = fireBounds[i]
    for (let d = min; d <= max; d++) {
      assert.equal(fireMark(k, d), 'Mkr_' + k + '.' + d + '.png')
      if (k === 'ATDRM') assert.equal(fireMark(k, d, true), 'Mkr_ATDRM.' + d + 'e.png')
    }
  }
})
