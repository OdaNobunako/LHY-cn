import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { source, root } from './catalog.ts'
import type { Mark } from '../packages/content/marks.ts'

const definitions: Record<string, [string, string, string?]> = {
  FO: ['迫击炮', '炮火观察员', '11.4.1'],
  PI: ['迫击炮', '炮击中心', '11.4.7.1'],
  SADRM: ['火力修正', '轻武器', '11.3'],
  ATDRM: ['火力修正', '反坦克', '11.5.1'],
  MDRM: ['火力修正', '迫击炮', '11.4.6'],
  Assault: ['行动', '突击', '10.5'],
  Fire: ['行动', '射击', '11.0'],
  Maneuver: ['行动', '机动', '10.0'],
  Motion: ['行动', '移动状态', '10.4.1'],
  Overwatch: ['行动', '监视', '10.4.1'],
  IP: ['阵地与障碍', '野战工事', '4.1.16'],
  Wire: ['阵地与障碍', '铁丝网', '19.2'],
  Mines: ['阵地与障碍', '雷区', '19.1'],
  Roadblock: ['阵地与障碍', '路障', '4.1.17'],
  Smoke: ['战场环境', '烟雾', '11.4.11'],
  Illumination: ['战场环境', '照明', '17.4'],
  Assembly: ['部队状态', '集结点', '16.1.7'],
  Regroup: ['部队状态', '重组', '14.3.6'],
  OOC: ['部队状态', '失去指挥', '15.2.2.2'],
  Hero: ['部队状态', '英勇（英雄）', '12.6'],
  Concealment: ['部队状态', '隐匿', '4.3'],
  Enveloped: ['部队状态', '夹击', '14.2'],
  Initiative: ['对局记录', '主动权', '20.2'],
  Control: ['对局记录', '控制权', '21.1'],
  Casualty: ['对局记录', '伤亡', '20.4'],
  CDL: ['对局记录', '伤亡差值上限', '20.5'],
  TL: ['对局记录', '时间', '20.3'],
  Layer: ['地图辅助', '方向图层'],
  'North-Arrow': ['地图辅助', '指北针'],
}
const branches: Record<string, string> = { GD: '近卫军', AB: '空降部队', FJ: '伞兵', SS: '武装党卫军' }
export function buildMarks() {
  const dir = join(source, 'images', 'mark')
  const groups = new Map<string, { front?: string; back?: string }>()
  for (const file of readdirSync(dir).sort()) {
    if (!/^[\w.-]+\.png$/.test(file)) throw Error('无法识别的标记 ' + file)
    const id = file.replace(/(?:_[FB](?:\.FIX)?)?\.png$/, '')
    const face = /_B(?:\.FIX)?\.png$/.test(file) ? 'back' : 'front'
    const pair = groups.get(id) ?? {}
    if (pair[face]) throw Error('重复标记 ' + file)
    pair[face] = file
    groups.set(id, pair)
  }
  return Array.from(groups, ([id, { front, back }]): Mark => {
    if (!front) throw Error('缺失正面 ' + id)
    const tokens = id
      .replace(/^Mkr_/, '')
      .replace(/Primary\.?Impact/, 'PI')
      .split('.')
    const prefix = tokens[0]
    const army = prefix === 'GD' ? 'SU' : /^(BR|GE|SU|US)$/.test(prefix) ? prefix : 'common'
    const branch = branches[tokens.find((t) => branches[t]) ?? ''] ?? ''
    const kind = tokens.find((t) => Object.hasOwn(definitions, t))
    if (!kind) throw Error('未知标记 ' + id)
    const [category, name, rule] = definitions[kind]
    const drm = kind.endsWith('DRM') ? parseInt(tokens[1], 10) : null
    const flank = kind === 'ATDRM' && id.endsWith('e')
    const caliber =
      tokens.find((t) => /^\d+(mm|cm)$/.test(t)) ??
      (army === 'US' && ['FO', 'PI'].includes(kind)
        ? tokens.includes('ABC')
          ? '81mm'
          : '60mm'
        : army === 'GE' && ['PI', 'FO'].includes(kind)
          ? '8cm'
          : null)
    const detail = tokens
      .filter((t) => t !== kind && t !== prefix && !branches[t] && t !== caliber)
      .map(
        (t) =>
          (
            ({
              Plt: '排',
              Sec: '组',
              Red: '红色',
              Green: '绿色',
              Hour: '小时',
              Minute: '分钟',
              Minutes: '分钟',
            }) as Record<string, string>
          )[t] ?? t,
      )
      .join(' ')
    const label =
      drm !== null
        ? name + ' ' + kind + ' ' + (drm > 0 ? '+' : '') + drm + (flank ? ' E · 侧击' : '')
        : [name, caliber, kind === 'CDL' && detail ? '+8' : detail].filter(Boolean).join(' ')
    return {
      id,
      army,
      branch,
      kind,
      category,
      label,
      caliber,
      drm,
      flank,
      rule: rule ?? null,
      front,
      back: back ?? null,
    }
  })
}
const marks = buildMarks()
const path = join(root, 'data', 'marks.json')
const data = JSON.stringify(marks, null, 2) + '\n'
if (process.argv.includes('--verify')) {
  if (readFileSync(path, 'utf8').replaceAll('\r\n', '\n') !== data) throw Error('标记数据库需要更新')
} else writeFileSync(path, data)
console.log(marks.length, '条标记，双面', marks.filter((m) => m.back).length)
