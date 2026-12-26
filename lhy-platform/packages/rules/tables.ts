// Standalone table lookups. These take an already selected target and never advance match RNG.
import { charts } from '../rulebook/index.ts'
import { assaultRow, coordination, minutes, fireBounds, rangePenalty, recoveryModifier } from './values.ts'
export type Trial =
  | {
      kind: 'armor'
      roll: number
      armor: number
      aev?: number
      atv: number
      range: number
      distance: number
      moving: boolean
      extra: number
    }
  | { kind: 'repair' | 'time'; roll: number }
  | { kind: 'assault' | 'destroy' | 'coordination'; roll: number; extra: number }
  | { kind: 'blind'; height: number; distance: number; special: boolean }
  | {
      kind: 'small'
      roll: number
      sav: number
      range: number
      distance: number
      quality: number
      extra: number
      broken: boolean
      underscored: boolean
    }
  | {
      kind: 'recovery'
      roll: number
      quality: number
      suppressed: boolean
      leader: boolean
      elite: boolean
      eastern: boolean
      regroup: boolean
      hero: boolean
    }
  | { kind: 'support'; roll: number; platoon: boolean; extend: boolean }
  | { kind: 'fate'; roll: number; eastern: boolean }
  | { kind: 'mine'; roll: number; target: 'afv' | 'soft' | 'foot' }
function valid(n: number, min: number, max: number) {
  if (!Number.isInteger(n) || n < min || n > max) throw Error('请输入 ' + min + ' 到 ' + max + ' 之间的整数')
}
function flags(...values: boolean[]) {
  if (values.some((v) => typeof v !== 'boolean')) throw Error('选项格式无效')
}
export function lookup(q: Trial) {
  if (!q || typeof q !== 'object') throw Error('请选择试算类型')
  if (q.kind === 'blind') {
    valid(q.height, 1, 5)
    valid(q.distance, 1, 20)
    flags(q.special)
    const special = q.height <= 2 && q.distance === 1 && q.special
    const n = special ? 1 : charts.blind.rows[q.height - 1][q.distance]
    return {
      result: '盲区 ' + n + ' 格',
      detail:
        '相对高差 ' +
        q.height +
        '，较高格距地形 ' +
        q.distance +
        ' 格。' +
        (special ? '适用相邻遮挡例外。' : '') +
        '盲区位于遮挡地形之后。',
      ref: '4.2.3',
      page: 9,
    }
  }
  valid(q.roll, 1, 10)
  if (q.kind === 'time')
    return {
      result: '流逝 ' + minutes(q.roll) + ' 分钟',
      detail: '时间表原骰 ' + q.roll + '。',
      ref: '5.VI / 20.3',
      page: 10,
    }
  if (q.kind === 'assault') {
    valid(q.extra, -40, 40)
    const drm = Math.max(-4, Math.min(4, q.extra)),
      total = q.roll + drm,
      row = assaultRow(total)
    return {
      result: row.loser + '撤退',
      detail:
        '突击净修正 ' +
        drm +
        '，最终值 ' +
        total +
        '。' +
        row.effect +
        '。摧毁车辆企图由' +
        row.attempt +
        '执行。城镇强制伤亡及苏日例外另查原表。',
      ref: '14.1 / 14.3',
      page: 25,
    }
  }
  if (q.kind === 'destroy') {
    valid(q.extra, -10, 30)
    const total = q.roll + Math.min(8, q.extra)
    return {
      result: total >= 10 ? '目标被摧毁' : '无影响',
      detail:
        '修正最高 +8，最终值 ' +
        total +
        '，达到 10 摧毁。每方每次突击至多一次。修正差异请查 14.3.2.1 的裁决说明。',
      ref: '14.3.2.1 / 14.3.2.2',
      page: 26,
    }
  }
  if (q.kind === 'coordination') {
    valid(q.extra, -10, 10)
    const total = q.roll + q.extra
    return {
      result: total >= coordination ? '可联合激活两个合格排' : '各排单独激活',
      detail: '修正后 ' + total + '，须达到 ' + coordination + '。无军官在场的排不得参与联合激活。',
      ref: '7.1 / 15.1',
      page: 11,
    }
  }
  if (q.kind === 'fate') {
    flags(q.eastern)
    const i = q.eastern ? 3 : 1
    const row = charts.fate.rows.find((r) => q.roll >= Number(r[i]) && q.roll <= Number(r[i + 1]))!
    return { result: String(row[0]), detail: String(row[5]) + '。只影响掷骰方。', ref: '18.0', page: 31 }
  }
  if (q.kind === 'support') {
    flags(q.platoon, q.extend)
    const target = Number(charts.support.rows[Number(q.platoon)][q.extend ? 2 : 1])
    return {
      result: (q.extend ? '延伸' : '恢复') + (q.roll <= target ? '成功' : '失败'),
      detail: '原骰 ' + q.roll + '，成功上限 ' + target + '。假设已符合申请条件。',
      ref: q.extend ? '11.4.9' : '11.4.8',
      page: 20,
    }
  }
  if (q.kind === 'recovery') {
    valid(q.quality, 1, 10)
    flags(q.suppressed, q.leader, q.eastern, q.elite, q.regroup, q.hero)
    const total = [q.suppressed, q.leader, q.eastern, q.elite].reduce(
      (sum, flag, i) => sum + (flag ? recoveryModifier(i) : 0),
      q.roll,
    )
    const result =
      q.roll === 10 && q.hero
        ? '触发英勇'
        : total > q.quality
          ? '仍未恢复'
          : q.regroup || total <= 1
            ? '重整，可再行动'
            : '恢复，已行动'
    return {
      result,
      detail:
        '原骰 ' + q.roll + '，修正后 ' + total + '，对照素质 ' + q.quality + '。重组按本次参与者最佳素质。',
      ref: '12.2 / 12.3 / 12.4 / 12.6',
      page: 22,
    }
  }
  if (q.kind === 'small') {
    valid(q.sav, -10, 12)
    valid(q.quality, 1, 10)
    valid(q.extra, -20, 20)
    valid(q.range, 1, 15)
    valid(q.distance, 1, q.range)
    flags(q.broken, q.underscored)
    const band = rangePenalty('small', q.range, q.distance)
    const penalty = q.underscored ? 0 : band
    const drm = Math.min(fireBounds[0].max, q.sav - penalty + q.extra)
    const total = q.roll + drm
    const blocked = drm < fireBounds[0].min
    const result = blocked
      ? '无效火力，禁止开火'
      : total < q.quality
        ? '无影响'
        : total === q.quality
          ? '移除全格隐匿'
          : total >= 10 || q.broken
            ? '损失 1 点兵力'
            : '目标混乱'
    return {
      markDrm: blocked ? null : drm,
      result,
      detail:
        '距离修正 −' +
        penalty +
        '，净 DRM ' +
        drm +
        '。' +
        (blocked
          ? ''
          : '最终火力 ' +
            total +
            '，对照素质 ' +
            q.quality +
            '。只试算日间普通步兵的一枚标记，整格只取最高结果。'),
      ref: '11.3.3 / 13.1',
      page: 23,
    }
  }
  if (q.kind === 'mine') {
    if (!['afv', 'soft', 'foot'].includes(q.target)) throw Error('雷区目标无效')
    const [, threshold, effect] = charts.mine.rows[{ foot: 0, afv: 1, soft: 2 }[q.target]]
    const hit = q.roll >= Number(threshold) ? String(effect) : '无影响'
    return {
      result: hit,
      detail: '未修正 D10 = ' + q.roll + '。每个非车辆堆叠或单辆车分别检定。',
      ref: '19.1.1',
      page: 31,
    }
  }
  if (q.kind === 'repair') {
    const hit = String(
      charts.repair.rows.find(([lo, hi]) => q.roll >= Number(lo) && q.roll <= Number(hi))![2],
    )
    return { result: hit, detail: '按故障恢复表查值，D10 = ' + q.roll + '。', ref: '12.7', page: 23 }
  }
  if (q.kind !== 'armor') throw Error('请指定查表类型')
  valid(q.atv, -10, 12)
  valid(q.armor, 0, 30)
  if (q.aev !== undefined) valid(q.aev, 0, 30)
  const defense = q.aev ?? q.armor
  valid(q.extra, -20, 20)
  valid(q.range, 2, 30)
  if (typeof q.moving !== 'boolean') throw Error('武器参数无效')
  valid(q.distance, 1, q.range)
  const band = rangePenalty('anti', Math.max(3, q.range), q.distance)
  if (q.atv < -1 && q.armor >= 5)
    return {
      result: '目标不合格，禁止开火',
      detail: 'ATV 低于 −1 只可攻击 AV 低于 5 的车辆。',
      ref: '11.5a',
      page: 21,
    }
  const move = Number(q.moving)
  const drm = Math.min(fireBounds[2].max, q.atv - band - move + q.extra)
  const total = q.roll + drm
  const detail =
    'ATV ' +
    q.atv +
    '，距离 −' +
    band +
    '，移动目标 −' +
    move +
    '，其他修正 ' +
    q.extra +
    '。净 DRM ' +
    drm +
    '。'
  const result =
    drm < fireBounds[2].min
      ? '无效火力，禁止开火'
      : q.roll <= 2
        ? '原骰 ≤ 2，无影响'
        : total > defense
          ? '目标被摧毁'
          : total === defense || (q.roll === 10 && Math.abs(q.armor - total) <= 2)
            ? '装甲车辆故障'
            : '无影响'
  return {
    markDrm: drm < fireBounds[2].min ? null : drm,
    result,
    detail:
      detail +
      (drm < fireBounds[2].min
        ? ''
        : '最终火力 ' +
          total +
          (q.aev === undefined ? '，正面 AV ' : '，侧后 AEV ') +
          defense +
          (q.aev !== undefined && q.roll === 10 ? '。原骰 10 另与 AV ' + q.armor + ' 比较。' : '。')),
    ref: '11.5.4 / 13.2',
    page: 24,
  }
}
