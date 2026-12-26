import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog } from '../tools/catalog.ts'
import { counters, weaponRatings } from '../packages/content/units.ts'
import { newGame, replay } from '../packages/platform/session.ts'
import { lookup } from '../packages/rules/tables.ts'

test('Europe 5.0.2 全部算面唯一覆盖，近卫军、伪装和空值独立判断', () => {
  const { files } = catalog()
  const names = new Set([...files.keys()].filter((p) => p.startsWith('/assets/counter/')))
  assert.equal(names.size, 1629)
  assert.equal(counters.length, 867)
  assert.equal(counters.filter((u) => u.army === 'SU').length, 220)
  assert.equal(counters.filter((u) => u.guards).length, 100)
  assert.equal(counters.filter((u) => u.dummy).length, 16)
  for (const u of counters) {
    const prefix = u.id
      .replace(/^base\./, '')
      .split('.')[0]
      .toUpperCase()
    assert.equal(!!u.guards, prefix === 'GD')
    assert.equal(u.army, prefix === 'GD' ? 'SU' : prefix)
    assert.equal(u.dummy, u.id.includes('.Dummy.'))
    for (const f of [u.front, u.back]) {
      if (!f) continue
      assert(names.delete('/assets/counter/' + f.file), f.file)
      assert.equal(f.canAntiTank, !u.dummy && f.atv !== null)
      if (!f.canAntiTank || f.star) assert.throws(() => weaponRatings(f.file, 'armor'))
      else {
        const w = weaponRatings(f.file, 'armor')
        assert.deepEqual(w, { atv: f.atv, range: f.atRange })
        lookup({
          kind: 'armor',
          atv: f.atv!,
          range: f.atRange!,
          distance: f.atRange!,
          armor: 4,
          roll: 5,
          moving: false,
          extra: 0,
        })
      }
      if (!f.canSmall || f.star) assert.throws(() => weaponRatings(f.file, 'small'))
      else assert.deepEqual(weaponRatings(f.file, 'small'), { sav: f.sav, range: f.range })
    }
  }
  assert.equal(names.size, 0)
  assert.deepEqual(weaponRatings('GD.1.1.3_B.png', 'armor'), { atv: -2, range: 4 })
  assert.throws(() => weaponRatings('GD.1.1.1_F.png', 'armor'))
})
test('教学局读取算面，新旧任务修订号可分别回放', () => {
  const r = newGame('T02', 1)
  const previous = replay({ ...r, revision: 1 })
  assert.equal(previous.recording.revision, 1)
  for (const id of ['GE.1.2.a', 'GE.1.2.d']) {
    assert.equal(previous.state.mission.sections[id].sav, 1)
    assert.equal(replay(r).state.mission.sections[id].sav, 0)
  }
})

test('苏军和近卫军军官五角星指挥距离', () => {
  const officers = counters.filter((u) => u.army === 'SU' && u.kind === '军官')
  assert.equal(officers.length, 16)
  for (const [radius, names] of [
    [2, 'Golubev Volkov'],
    [3, 'Federov Mikhailov Litsios Balakin Dmitriev Chernov Luckyanov Krupin'],
    [4, 'Sidorov Semenov Lenkov Andreyev Molotov Vasiliev'],
  ] as const) {
    assert.deepEqual(
      officers
        .filter((u) => u.front.commandRange === radius)
        .map((u) => u.model)
        .sort(),
      names.split(' ').sort(),
    )
  }
})
