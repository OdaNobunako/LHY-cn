import { board } from '../rules/field.ts'
import { distance } from '../engine/hex.ts'
import { marks } from '../content/marks.ts'
import type { Scenario, Token } from '../content/scenarios.ts'
import type { State as Field, Base } from '../rules/field.ts'
import { losses, signed, sides, type Side, type State } from '../rules/model.ts'
import type { Event } from '../engine/core.ts'

export type Placement = {
  file: string
  kind: string
  label: string
  detail: string
  rule: string | null
  hex?: string
  unit?: string
  target?: string
  layer?: string
  angle?: number
}
const catalog = new Map(marks.map((m) => [m.id, m]))
const countries = { US: '美军', GE: '德军', SU: '苏军', BR: '英军', common: '' }
function inventory(soviet = false) {
  const list: Placement[] = []
  const army = (side: Side) => (soviet && side === 'US' ? 'SU' : side)
  const name = (side: Side) => countries[army(side)]
  function add(id: string, detail: string, hex?: string, unit?: string, back = false, target?: string) {
    const m = catalog.get(id)
    if (!m) throw Error('缺少标记 ' + id)
    const file = back ? m.back : m.front
    if (!file) throw Error('缺少标记背面 ' + id)
    const label =
      m.kind === 'Motion' ? (back ? '停车中' : '移动中') : m.kind === 'Assault' && back ? '突击箭头' : m.label
    list.push({
      file,
      kind: m.kind,
      label: [countries[m.army as keyof typeof countries], label].filter(Boolean).join(' · '),
      detail,
      rule: m.rule,
      hex,
      unit,
      target,
    })
  }
  function tracks(
    side: Side,
    elapsed: number,
    diff: number,
    cdl: Record<Side, number>,
    control: Record<string, Side | null>,
  ) {
    add(army(side) + '.Initiative', '本回合掌握主动权')
    for (const who of sides) {
      const n = cdl[who]
      add(army(who) + '.CDL' + (army(who) === 'SU' && n > 8 ? '.8' : ''), '上限 ' + n + ' 点')
    }
    add(
      'Mkr_Casualty',
      diff ? name(diff > 0 ? 'US' : 'GE') + '多损失 ' + Math.abs(diff) + ' 点' : '双方伤亡相同',
    )
    for (const [id, value] of [
      ['1.Hour', Math.floor(elapsed / 60)],
      ['10.Minutes', Math.floor((elapsed % 60) / 10)],
      ['1.Minute', elapsed % 10],
    ] as const)
      add('TL.' + id, '轨道位置 ' + value + ' · 累计 ' + elapsed + ' 分钟')
    add('North-Arrow', '地图朝向 · 北朝上')
    for (const [hex, owner] of Object.entries(control))
      if (owner) add(army(owner) + '.Control', '控制目标格', hex)
  }
  function fire(
    kind: 'SADRM' | 'ATDRM' | 'MDRM',
    drm: number,
    hex: string,
    source: string,
    unit?: string,
    flank = false,
  ) {
    // Some special attacks calculate values outside the printed series. Preserve the actual number.
    const n = Math.max(-4, Math.min(kind === 'ATDRM' ? 8 : 3, drm))
    add(
      'Mkr_' + kind + '.' + n + (flank && kind === 'ATDRM' ? 'e' : ''),
      '实际 DRM ' +
        signed(drm) +
        (flank ? ' · 侧击' : '') +
        ' · ' +
        source +
        (n !== drm ? ' · 超出印刷范围' : ''),
      hex,
      unit,
    )
  }
  return { list, add, army, name, tracks, fire }
}

export function fieldPlacements(
  m: Scenario,
  s: Base,
  units: Token[],
  control: Base['control'],
  diff: number,
  a?: Field,
  obstacles: Record<string, string> = {},
) {
  const { list, add, army, name, tracks, fire } = inventory(
    m.training?.soviet || m.forces.US.nationality === 'SU',
  )
  tracks(s.initiative, s.elapsed, diff, { US: m.forces.US.cdl, GE: m.forces.GE.cdl }, control)
  for (const [h, side] of s.assaults)
    if (sides.every((p) => units.some((u) => u.hex === h && u.side === p && !u.hidden))) {
      add(army(side) + '.Assault', '双方已接战 · 突击结算后移除', h)
      const dirs = units.flatMap((u) =>
        u.hex === h && u.side === side && u.from && !u.hidden ? [u.from] : [],
      )
      if (dirs.some((x) => dirs.some((y) => board(m).distance(x, y) > 1)))
        add('Mkr_Enveloped', '多方向夹击 · 突击修正 +2', h)
    }
  const visible = new Map(units.map((u) => [u.id, u]))
  const rally = new Set<string>()
  for (const u of units) {
    if (!u.hex) continue
    const own = (id: string, detail: string, back = false) => add(id, detail, u.hex!, u.id, back)
    const team = army(u.side) + '.'
    if (u.concealed && !u.hidden) own(team + 'Concealment', '处于隐匿状态 · §4.3')
    if (u.regroup) own('Mkr_Regroup', '重组中 · 待恢复或解除')
    if (u.heroic) own(team + 'Hero', '英勇状态 · §12.6')
    if (u.isolated && !u.heroic && army(u.side) === 'SU') own('SU.OOC', '失去指挥 · §15.2.2.2')
    if (u.watch) own('Mkr_Overwatch', '监视中 · 可按规则反应')
    if (u.kind === '坦克' && (u.moving || u.stopping)) {
      own('Mkr_Motion', u.moving ? '移动目标 · §10.4.1' : '本周期停车 · 调整时移除', !u.moving)
      const origin = u.from ?? u.motionFrom
      if (origin && origin !== u.hex) {
        const b = board(m),
          start = b.cell(origin),
          end = b.cell(u.hex)
        const mark = list.at(-1)!
        mark.layer = catalog.get('Layer.' + (u.moving ? 'Green' : 'Red') + '.12')!.front
        mark.angle =
          (Math.atan2(end.y - start.y, end.x - start.x) * 180) / Math.PI + 90 + (u.advanced ? 180 : 0)
        mark.detail += ' · ' + origin + ' → ' + u.hex
      }
    }
    if (u.activity)
      own(
        team + u.activity,
        u.activity === 'Fire' ? '开火' + (u.shot ? ' → ' + u.shot : '') : '机动或恢复 · 周期结束移除',
      )
    if (u.rallyAt && !rally.has(u.rallyAt)) {
      const group = u.id.split('.').slice(0, -1).join('.')
      const id = group
        .replace(/^GE\.FJ\.1\./, 'GE.FJ.1.Assembly.')
        .replace(/^(US\.AB\.[AB])\./, '$1.Assembly.')
      if (catalog.has(id)) {
        add(id, '集结点 · ' + group, u.rallyAt)
        rally.add(u.rallyAt)
      }
    }
    const target = a?.charges[u.id]
    if (target) add(team + 'Assault', '接近中 → ' + target, u.hex, u.id, true, target)
  }
  if (!a) return list
  for (const [h, type] of Object.entries(obstacles)) {
    if (type === 'ip') add(army(m.attacker === 'US' ? 'GE' : 'US') + '.IP', '野战工事 · §4.1.16', h)
    else if (type === 'wire') add('Mkr_Wire', '进入后须处理铁丝网 · §19.2', h)
    else if (type === 'mine') add('Mkr_Mines', '已知雷区 · §19.1', h)
    else if (type === 'roadblock') add('Roadblock', '阻断道路 · §4.1.17', h)
  }
  for (const side of sides) {
    const light = a.illumination[side]
    if (light) add('Mkr_Illumination', name(side) + '照明 · 调整时移除', light)
    const bat = a.batteries[side]
    if (!bat?.target || !bat.origin || !['fired', 'extended'].includes(bat.state)) continue
    const observer = visible.get(bat.observer ?? '')
    const secret = !observer || observer.hidden
    const ammo = bat.ammo === 'HE' ? '高爆弹' : '烟幕弹'
    const fo = m.support[side].find((v) => v.kind === 'FO'),
      pi = m.support[side].find((v) => v.kind === 'PI')
    if (fo)
      add(
        fo.id,
        (bat.state === 'extended' ? '已延伸' : '初始') + ' · ' + ammo + ' → ' + bat.target,
        secret ? undefined : bat.origin,
        !secret && observer.hex === bat.origin ? observer.id : undefined,
        bat.state === 'extended',
      )
    if (pi) add(pi.id, ammo + ' · 炮击中心', bat.target)
  }
  for (const k of a.markers) {
    const shooter = visible.get(k.source)
    const source = shooter && !shooter.hidden ? shooter.id : name(k.side) + '火力'
    if (k.kind === 'SMK') add('Mkr_Smoke', source + ' · 烟雾', k.hex)
    else if (k.kind === 'anti') {
      const target = visible.get(k.aim ?? '')
      if (target?.hex) fire('ATDRM', k.drm, target.hex, source, target.id, k.flank)
    } else
      fire(
        k.kind === 'HE' ? 'MDRM' : 'SADRM',
        k.drm,
        k.hex,
        source + (k.kind === 'HE' ? (k.center ? ' · 中心' : ' · 散布') : ''),
        undefined,
        k.flank,
      )
  }
  return list
}

export function trainingPlacements(
  s: State,
  events: Event<State>[],
  units: { id: string; hex: string; side: Side; concealed: boolean; status: string | null }[],
  assaults: { side: Side; hex: string; target: string }[],
) {
  const { list, tracks, add, fire } = inventory()
  tracks(
    s.active,
    s.elapsed,
    losses(s, 'US') - losses(s, 'GE'),
    { US: s.mission.cdl, GE: s.mission.cdl },
    s.control,
  )
  const activity = new Map<string, string>()
  for (const e of events.slice(events.findLastIndex((e) => e.kind === 'cycle') + 1)) {
    if (e.kind === 'action' || e.kind === 'recover')
      for (const a of e.patch.current ?? []) activity.set(a.unit, a.kind)
  }
  for (const u of units) {
    if (u.concealed) add(u.side + '.Concealment', '处于隐匿状态', u.hex, u.id)
    if (u.status === 'regroup') add('Mkr_Regroup', '重组中 · 待恢复或解除', u.hex, u.id)
    const kind = activity.get(u.id)
    if (kind) add(u.side + (kind === 'fire' ? '.Fire' : '.Maneuver'), '本激活周期 · 调整时移除', u.hex, u.id)
  }
  for (const k of s.markers) fire('SADRM', k.drm, k.hex, k.from + ' → ' + k.hex)
  for (const c of assaults) {
    if (c.target === c.hex) {
      add(c.side + '.Assault', '双方已接战', c.hex)
      const arrows = s.clashes.find((k) => k.hex === c.hex)!.arrows
      if (arrows.some((x) => arrows.some((y) => x.cycle === y.cycle && distance(x.from, y.from) > 1)))
        add('Mkr_Enveloped', '多方向夹击 · 突击修正 +2', c.hex)
    } else
      for (const arrow of s.clashes.find((k) => k.hex === c.target)?.arrows ?? [])
        if (arrow.from === c.hex && units.some((u) => u.id === arrow.unit && u.hex === c.hex))
          add(c.side + '.Assault', '接近中 → ' + c.target, c.hex, arrow.unit, true, c.target)
  }
  return list
}
