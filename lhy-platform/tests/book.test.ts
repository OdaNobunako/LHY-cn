import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { root } from '../tools/catalog.ts'
import { charts as authored } from '../tools/charts.ts'
import { charts, getRule, ruleInfo, searchRules } from '../packages/rulebook/index.ts'
import { LEGACY, VERSION, unit } from '../packages/rules/model.ts'
import { mission } from '../packages/content/missions.ts'
import { replay, submit, view } from '../packages/platform/session.ts'
import { rules, setup } from '../packages/rules/index.ts'
import { sight, losesCover, fireQuery, deniedShots } from '../packages/rules/queries.ts'
import { rangePenalty } from '../packages/rules/values.ts'
import { lookup } from '../packages/rules/tables.ts'
import { hexes } from '../packages/engine/hex.ts'

const search = (q: string, filters: Record<string, string> = {}) =>
  searchRules(new URLSearchParams({ q, ...filters }))
const initial = () => structuredClone(setup(mission('T01'), 15).state)
test('规则库覆盖 23 章，全部条款与中英文、附表、FAQ 和规则表可解析', () => {
  const db = new DatabaseSync(join(root, 'data/rules.sqlite'), { readOnly: true })
  try {
    assert.equal(db.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok')
    assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0)
    assert.equal(ruleInfo.site, 'https://www.rulespal.com/last-hundred-yards')
    assert.equal(ruleInfo.chapterList.length, 23)
    assert.equal(ruleInfo.rules, 275)
    const rules = db.prepare('SELECT id FROM rules WHERE chapter IS NOT NULL').all()
    assert.equal(rules.length, 266)
    for (const { id } of rules) {
      const item = getRule(String(id))
      assert(item.title && item.zh && item.en.includes(item.id))
      assert(
        item.page && item.page >= 4 && item.lastPage && item.lastPage >= item.page && item.lastPage <= 36,
      )
    }
    for (const a of db.prepare('SELECT * FROM aliases').all()) assert.equal(getRule(String(a.alias)).id, a.id)
    for (const id of ['matrix', 'capability']) assert.match(getRule(id).en, /\| --- \|/)
    assert.equal(search('', { kind: 'faq' }).total, 593)
    for (const [tier, n] of Object.entries({
      official: 210,
      rulebook: 261,
      consensus: 23,
      interpretation: 99,
    })) {
      assert.equal(search('', { tier }).total, n)
    }
    for (const { id } of db.prepare('SELECT id FROM faq').all()) {
      const hit = getRule(String(id))
      assert(hit.faq && hit.en && hit.title && hit.url?.startsWith(ruleInfo.site + '/faq/'))
    }
    assert.deepEqual(charts, authored, '修改表格后需重建规则库')
    assert.equal(ruleInfo.charts, 22)
    for (const name of Object.keys(charts)) {
      const hit = getRule('chart-' + name)
      assert(hit.chart?.rows.length && hit.linked.some((x) => x.kind === 'rule'))
    }
  } finally {
    db.close()
  }
})
test('检索支持错印别名、阶段、字母条款、中文和英文，拒绝非法参数', () => {
  assert.equal(search('11.4.0.4').hits[0].id, '11.4.10.4')
  assert.equal(getRule('5.VI').id, '5.0')
  assert.equal(getRule('2.3').rulings[0].faq, 'faq-stacking-limit-per-player')
  assert.equal(getRule('chart-stack').rulings.length, 2)
  assert.equal(getRule('11.3.3a').id, '11.3.3')
  assert.equal(getRule('6.II.4').id, '6.0')
  assert.equal(search('隐匿状态').hits[0].id, '4.3')
  assert.equal(search('line of sight').hits[0].id, '4.2')
  assert.equal(search('§ 13.1').hits[0].id, '13.1')
  assert(search('军医', { tier: 'official' }).hits.some((h) => h.id === 'faq-medic-return-placement'))
  assert(getRule('4.2.3').linked.some((h) => h.id === 'chart-blind'))
  assert.equal(search('', { chapter: '23' }).hits[0].id, '23.0')
  assert.equal(search("x' OR 1=1 --").total, 0)
  for (const bad of ['chapter=24', 'tier=other', 'limit=0', 'offset=-3', 'kind=sql'])
    assert.throws(() => searchRules(new URLSearchParams(bad)))
  assert.throws(() => getRule('__proto__'))
})
test('4.2.1b 沿共边两侧的遮挡格可以互不相邻，果园边界不干扰', () => {
  const s = initial()
  for (const h of hexes) s.mission.ground[h] = 'field'
  s.mission.ground.C3 = s.mission.ground.G4 = 'forest'
  assert(!sight(s, 'B3', 'J3').clear)
  assert(!sight(s, 'J3', 'B3').clear)
  s.mission.ground.G4 = 'field'
  s.mission.ground.G3 = 'forest'
  assert(sight(s, 'B3', 'J3').clear)
  s.mission.ground.G3 = s.mission.ground.G4 = 'orchard'
  assert.equal(sight(s, 'B3', 'J3').hindrance, 0)
  s.mission.ground.F4 = s.mission.ground.F5 = 'orchard'
  assert.equal(sight(s, 'F3', 'F9').hindrance, 2)
  assert(sight(s, 'F3', 'F9').clear)
  s.mission.ground.F6 = 'orchard'
  assert(!sight(s, 'F3', 'F9').clear)
})
test('4.1.15 果园 TEM 为零仍是掩护地形，11.3.3l 重组反应开火有例外', () => {
  const s = initial(),
    u = unit(s, 'US.A.1.2'),
    v = unit(s, 'GE.1.1.2')
  s.units = [u, v]
  s.mission.ground.F4 = 'orchard'
  assert(!losesCover(s, u, 'F4'))
  s.version = LEGACY
  assert(losesCover(s, u, 'F4'))
  s.version = VERSION
  s.phase = 'react'
  u.hex = 'F8'
  v.status = 'regroup'
  const before = fireQuery(s, u, v.hex)!.value
  s.previous = [{ kind: 'fire', unit: v.id, path: [v.hex] }]
  assert.equal(fireQuery(s, u, v.hex)!.value, before + 1)
})
test('射击受限原因与可行动作互斥，条文可查且不泄露隐匿目标编号', () => {
  const s = initial(),
    u = unit(s, 'US.A.1.2'),
    target = unit(s, 'GE.1.1.2')
  target.concealed = true
  function check(hex: string, ref?: string) {
    const actions = rules.legal(s)
    const blocked = deniedShots(s, actions)
    const match = blocked.find((x) => x.unit === u.id && x.hex === hex)
    assert(!JSON.stringify(blocked).includes(target.id))
    assert.equal(
      actions.some((a) => a.kind === 'fire' && a.unit === u.id && a.hex === hex),
      !ref,
    )
    assert.equal(match?.ref, ref)
    if (ref) assert(getRule(ref))
  }
  check('D8', '4.2.1')
  check('F9')
  u.range = 4
  check('F9', '1.8')
  u.range = 8
  s.mission.ground.F9 = 'stone'
  check('F9', '11.2a')
  u.status = 'broken'
  check('F9', '13.3.2')
  u.status = 'regroup'
  check('F9', '14.3.7a')
  u.status = 'ready'
  s.phase = 'react'
  s.active = 'GE'
  s.previous = [{ kind: 'move', unit: target.id, path: [target.hex] }]
  check('G8', '8.1')
  const attacker = unit(s, 'GE.1.1.1')
  attacker.hex = 'F4'
  s.previous.push({ kind: 'assault', unit: attacker.id, path: ['F4'] })
  s.clashes = [{ hex: u.hex, side: 'GE', arrows: [{ unit: attacker.id, from: 'F4', cycle: s.cycle }] }]
  check('F4')
  check('F9', '10.5.3.2a')
})
test('13.3.2 混乱单位可以移至不邻敌的相邻掩护格，21.0 超分即判负', () => {
  const s = initial(),
    u = unit(s, 'US.A.1.2')
  u.status = 'broken'
  s.mission.ground.F4 = 'orchard'
  const moved = rules.decide(s, 'move/' + u.id + '/F4').state
  assert.equal(unit(moved, u.id).status, 'broken')
  assert.throws(() => rules.decide(s, 'move/' + u.id + '/F5'))
  unit(s, 'GE.1.1.2').hex = 'F5'
  assert.throws(() => rules.decide(s, 'move/' + u.id + '/F4'))
  s.phase = 'adjust'
  s.mission.maxScore = 1
  assert.equal(rules.decide(s, 'finish').state.result?.winner, 'GE')
  s.version = LEGACY
  assert.equal(rules.decide(s, 'finish').state.result, null)
})
test('旧版教学存档按原裁定重放与续局，战报引用可解析', () => {
  const recording = JSON.parse(readFileSync(join(root, 'examples/T01.json'), 'utf8'))
  const g = replay(recording)
  const old = view(g, 'example')
  assert.equal(old.version, LEGACY)
  assert.equal(old.score.total, 9)
  assert.equal(old.result?.winner, 'US')
  const fresh = replay({ ...recording, actions: [] })
  assert.equal(submit(fresh, 0, 'US', recording.actions[0]).recording.version, LEGACY)
  for (const e of old.log) for (const ref of e.ref.split(' / ')) if (/^\d/.test(ref)) assert(getRule(ref))
})
test('辅助表实算覆盖原骰边界、限幅、国籍、重整和盲区例外', () => {
  for (const kind of ['small', 'anti'] as const)
    for (const [range, ...bands] of charts[kind].rows) {
      bands.forEach((last, i) => assert.equal(rangePenalty(kind, range, last), i))
      assert.throws(() => rangePenalty(kind, range, range + 1))
    }
  const shot = {
    kind: 'armor' as const,
    atv: -1,
    roll: 10,
    armor: 14,
    aev: 10,
    range: 5,
    distance: 1,
    moving: false,
    extra: 0,
  }
  assert.equal(lookup(shot).result, '无影响')
  assert.equal(lookup({ ...shot, aev: 9 }).result, '装甲车辆故障')
  assert.equal(lookup({ ...shot, armor: 11 }).result, '装甲车辆故障')
  assert.match(lookup({ ...shot, atv: -2 }).result, /禁止开火/)
  assert.equal(lookup({ kind: 'time', roll: 9 }).result, '流逝 5 分钟')
  assert.equal(lookup({ kind: 'blind', height: 2, distance: 1, special: true }).result, '盲区 1 格')
  assert.equal(lookup({ kind: 'blind', height: 1, distance: 20, special: false }).result, '盲区 10 格')
  assert.throws(() => lookup({ kind: 'blind', height: 0, distance: 1, special: false }))
  assert.match(lookup({ kind: 'assault', roll: 1, extra: -10 }).detail, /最终值 -3/)
  assert.match(lookup({ kind: 'assault', roll: 10, extra: 10 }).detail, /战后挺进/)
  assert.equal(lookup({ kind: 'support', roll: 4, platoon: true, extend: true }).result, '延伸失败')
  assert.equal(lookup({ kind: 'support', roll: 4, platoon: false, extend: false }).result, '恢复成功')
  assert.match(lookup({ kind: 'coordination', roll: 5, extra: 3 }).result, /可联合/)
  assert.equal(lookup({ kind: 'fate', roll: 5, eastern: true }).result, '狙击手')
  assert.equal(lookup({ kind: 'fate', roll: 5, eastern: false }).result, '恢复')
  assert.equal(lookup({ kind: 'destroy', roll: 1, extra: 12 }).result, '无影响')
  const small = {
    kind: 'small' as const,
    roll: 8,
    sav: 1,
    quality: 6,
    range: 8,
    distance: 6,
    extra: 0,
    broken: false,
    underscored: false,
  }
  assert.equal(lookup(small).result, '移除全格隐匿')
  assert.equal(lookup({ ...small, underscored: true }).result, '目标混乱')
  const recovery = {
    kind: 'recovery' as const,
    roll: 10,
    quality: 6,
    regroup: false,
    hero: true,
    leader: false,
    elite: false,
    suppressed: true,
    eastern: false,
  }
  assert.equal(lookup(recovery).result, '触发英勇')
  assert.match(lookup({ ...recovery, roll: 1, leader: true }).result, /重整/)
  assert.equal(lookup({ ...recovery, hero: false }).result, '仍未恢复')
})
