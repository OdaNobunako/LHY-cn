import { readFileSync } from 'node:fs'
import { adjacent, hexes, point } from '../engine/hex.ts'
import { missions } from './missions.ts'
import { terrain, type Terrain } from '../rules/model.ts'
import { maps } from './maps.ts'
import { marks } from './marks.ts'
import { counters, type Counter } from './units.ts'
import { nextRoll } from '../engine/core.ts'
import { sides, type Side } from '../rules/model.ts'

type Edge = 'north' | 'south' | 'east' | 'west'
type Force = {
  nationality?: 'US' | 'GE' | 'BR' | 'SU' | 'JP'
  description: string
  steps: number
  cdl: number
  initiative: number
  coordination: number
  fbe: Edge
  deployment: {
    sector: number
    mode: 'entry' | 'setup'
    visibleHex?: string
    northOf?: number | string
    southOf?: string
    edge?: Edge
    hidden?: boolean
    concealed?: boolean
    text: string
  }
  commander?: string
  partial?: number[]
  spg?: string
  platoons: string[]
  extraSection?: string
  mg: number
  latw?: number
  armor?: { platoon: string; count: number }
  mortar?: {
    caliber: string
    observer: string
    impact: string
    recoveryMax?: number
    appliesToExtension?: boolean
  }
}
type Definition = {
  forbidIP?: boolean
  training?: {
    roadblock?: string
    targets: string[]
    limit: number
    roster: Record<Side, [string, string][]>
    soviet?: boolean
    elite?: boolean
  }
  id: string
  number: number
  revision: number
  card: string
  title: string
  name: string
  date: string
  location: string
  background: string
  north: 'up'
  layout: { sector: number; rotation: 0 | 90 | 180 }[]
  excludeHalfEdges: Edge[]
  attacker: Side
  initial: Side
  firstSetup: Side
  forces: Record<Side, Force>
  objective: {
    sector: number
    church: string
    text: string
    required: number
  } & (
    | { type: 'clearVillage'; forts: string[] }
    | { type: 'woodAndChurch' }
    | { type: 'buildingPoints'; total: number; churchPoints: number; ruralPoints: number }
  )
  specialRules: string[]
  victory: { attackerMax: number; defenderMin: number; endScore: number; subtractBuildingPoints: false }
}
export type Cell = {
  ground: Terrain
  roads: string[]
  trails: string[]
  walls: string[]
  treeLines: string[]
  coveredRoad: boolean
  key: string
  aliases: string[]
  x: number
  y: number
  name: string
  half: boolean
  excluded: boolean
  zone?: Side
  church: boolean
  points: number
  neighbors: string[]
}
const sector9 = {
  sector: 9,
  width: 2952,
  height: 1968,
  src: '/assets/sector/9',
  cells: hexes.map((h) => {
    const ground = missions[0].ground[h]
    return {
      h,
      ...point(h),
      ground,
      ...terrain[ground],
      half: false,
      neighbors: adjacent(h).filter((n) => hexes.includes(n)),
      roads: [],
      trails: [],
      walls: [],
      treeLines: [],
      coveredRoad: false,
    }
  }),
}
const sectors = [...maps, sector9]
function project(d: Definition) {
  let height = 0,
    width = 0
  const cells = new Map<string, Cell>()
  const byKey = new Map<string, Cell>()
  const tiles = d.layout.map(({ sector, rotation }) => {
    const map = sectors.find((m) => m.sector === sector)
    if (!map) throw Error('缺少剧本地图 ' + sector)
    const { width: w, height: h, src } = map
    const top = height
    const tw = rotation === 90 ? h : w
    if (width && tw !== width) throw Error('分区宽度不匹配')
    width = tw
    height += rotation === 90 ? w : h
    // One affine transform drives both the artwork and the original hex centers.
    const matrix =
      rotation === 90
        ? [0, 1, -1, 0, h, top]
        : rotation === 180
          ? [-1, 0, 0, -1, w, top + h]
          : [1, 0, 0, 1, 0, top]
    const [a, b, c, e, tx, ty] = matrix
    for (const cell of map.cells) {
      const u = (cell.x * w) / 26,
        v = (cell.y * h) / 10
      const x = Math.round(a * u + c * v + tx),
        y = Math.round(b * u + e * v + ty)
      const key = sector + ':' + cell.h
      const pos = x + ',' + y
      const existing = cells.get(pos)
      if (existing) {
        if (!cell.half || !existing.half || existing.zone) throw Error('拼图边界冲突 ' + key)
        existing.aliases.push(key)
        existing.half = false
        byKey.set(key, existing)
        continue
      }
      const excluded =
        cell.half &&
        ((x === 0 && d.excludeHalfEdges.includes('west')) ||
          (x === width && d.excludeHalfEdges.includes('east')))
      const obj = d.objective
      const church = sector === obj.sector && cell.h === obj.church
      const wood = sector === obj.sector && cell.ground === 'wood'
      const points =
        obj.type === 'buildingPoints'
          ? church
            ? obj.churchPoints
            : wood
              ? obj.ruralPoints
              : 0
          : Number(wood)
      // Rows refer to printed coordinates. Direction is relative to the oriented map.
      const zone =
        excluded || d.training
          ? undefined
          : sides.find((side) => {
              const z = d.forces[side].deployment
              if (z.sector !== sector) return false
              if (z.mode === 'entry') return z.edge === 'south' && cell.x >= 25 && rotation === 90
              if (z.visibleHex === cell.h) return true
              if (typeof z.northOf === 'number')
                return rotation === 90 && Number(cell.h.slice(1)) <= z.northOf
              if (z.northOf) return rotation === 0 && cell.h[0] >= z.northOf
              return !!z.southOf && rotation === 180 && cell.h[0] >= z.southOf
            })
      const projected: Cell = {
        key,
        aliases: [key],
        x,
        y,
        half: cell.half,
        excluded,
        zone,
        church,
        ground: cell.ground,
        roads: [],
        trails: [],
        walls: [],
        treeLines: [],
        coveredRoad: !!cell.coveredRoad,
        points: d.training ? Number(d.training.targets.includes(cell.h)) : points,
        name: church ? '教堂' : cell.name,
        neighbors: [],
      }
      cells.set(pos, projected)
      byKey.set(key, projected)
    }
    return { sector, rotation, src, w, h, matrix }
  })
  for (const { sector } of tiles) {
    for (const cell of sectors.find((m) => m.sector === sector)!.cells) {
      const at = byKey.get(sector + ':' + cell.h)!
      if (at.excluded) continue
      for (const h of cell.neighbors) {
        const dest = byKey.get(sector + ':' + h)!
        if (dest.excluded) continue
        if (!at.neighbors.includes(dest.key)) at.neighbors.push(dest.key)
        for (const type of ['roads', 'trails', 'walls', 'treeLines'] as const) {
          if ((cell[type] as string[] | undefined)?.includes(h)) at[type].push(dest.key)
        }
      }
    }
  }
  const all = [...cells.values()]
  if (d.objective.type === 'clearVillage') {
    const village = new Set([d.objective.forts[0]])
    for (const key of village) {
      const here = byKey.get(key)!
      for (const h of here.neighbors) if (['wood', 'stone'].includes(byKey.get(h)!.ground)) village.add(h)
    }
    for (const c of all) c.points = Number(village.has(c.key))
    if (!d.objective.forts.every((h) => village.has(h))) throw Error('村庄范围错误')
  }
  const total = all.reduce((v, c) => v + c.points, 0)
  if (
    (!d.training && d.objective.type !== 'clearVillage' && all.filter((c) => c.church).length !== 1) ||
    total < d.objective.required ||
    (d.objective.type === 'buildingPoints' && total !== d.objective.total)
  )
    throw Error('剧本建筑目标有误 ' + d.id)
  return { width, height, tiles, cells: all, flat: tiles[0].rotation === 90 }
}

function support(f: Force, side: Side) {
  if (!f.mortar) return []
  return [f.mortar.observer, f.mortar.impact].map((id) => {
    const mark = marks.find((m) => m.id === id && m.army === side)
    if (!mark) throw Error('缺少迫击炮标记 ' + id)
    return mark
  })
}
const definitions: Definition[] = JSON.parse(
  readFileSync(new URL('../../data/missions.json', import.meta.url), 'utf8'),
)
function practice(number: number): Definition {
  const base = missions[number - 1],
    sector = base.sector
  const soviet = number === 4,
    armor = number === 3
  const targets = armor ? ['G6'] : base.objectives
  const limit = base.limit
  const forces = structuredClone(definitions[1].forces)
  const roster: Record<Side, [string, string][]> = { US: [], GE: [] }
  for (const side of sides) {
    const a = side === 'US'
    const troops = roster[side]
    function group(p: string, hexes: string[], leader?: string) {
      if (leader) troops.push([leader, hexes[0]])
      hexes.forEach((h, i) => troops.push([p + '.' + (i + 1), h]))
    }
    if (armor) group(a ? 'US.Arm.A.1' : 'GE.Pz.1.2', a ? ['H3', 'G3', 'G2'] : ['H9', 'G7', 'F8'])
    else if (soviet) {
      if (a) {
        group('GD.1.1', ['F3', 'E4', 'D4'], 'GD.1.Federov')
        group('GD.1.2', ['G3', 'H3', 'I3'])
      } else {
        group('GE.FJ.1.1', ['H6', 'G7', 'F6'], 'GE.FJ.1.1.Berger')
        group('GE.FJ.1.2', ['E8', 'D8', 'C9'], 'GE.FJ.1.2.Muller')
      }
    } else {
      const infantry = base.start.filter((u) => u.side === side)
      for (const u of infantry) {
        if (number === 2 && u.id.endsWith('.1') && u.id.split('.').length === 4) {
          const prefix = u.id.slice(0, -2)
          const officer = counters.find((c) => c.kind === '军官' && c.id.startsWith(prefix + '.'))!
          troops.push([officer.id, u.hex])
        }
        troops.push([u.id, u.hex])
      }
    }
    const mortar = number === 2 ? forces[side].mortar : undefined
    if (mortar) {
      delete mortar.recoveryMax
      delete mortar.appliesToExtension
    }
    forces[side] = {
      steps: armor
        ? 3
        : soviet
          ? 12
          : base.start.filter((u) => u.side === side).reduce((sum, u) => sum + u.steps, 0),
      cdl: armor ? 2 : soviet ? 5 : base.cdl,
      description: armor
        ? a
          ? '3 辆 M4A3(75)'
          : '3 辆四号坦克'
        : soviet
          ? a
            ? '近卫步兵 2 个排、1 名苏军军官'
            : '伞兵 2 个排、2 名德军军官'
          : number === 2
            ? '2 个步兵排、2 名军官、1 个 ' + mortar!.caliber + ' 迫击炮组'
            : '1 个步兵排',
      initiative: a ? 1 : 0,
      coordination: soviet ? (a ? 1 : 3) : 0,
      fbe: a ? 'west' : 'east',
      deployment: { sector, mode: 'setup', text: '按练习预设位置开局。' },
      mg: 0,
      platoons: [],
      mortar,
    }
  }
  const name = ['路口争夺战', '双翼合击', '装甲交锋', '近卫军与伞兵', '长街争夺战'][number - 1]
  const title = ['步兵基础', '军官与迫击炮', '坦克对战', '苏德精英对抗', '村落与掩蔽道路'][number - 1]
  const objective =
    (soviet ? '苏军' : '美军') +
    '须在 ' +
    limit +
    ' 分钟内控制 ' +
    targets.join(' 和 ') +
    '，进攻得分不超过 ' +
    limit +
    ' 分。' +
    (armor ? '全歼敌方坦克亦可获胜。' : '')
  return {
    id: 'T0' + number,
    number,
    revision: 1,
    card: '',
    name,
    title,
    date: '练习 ' + number,
    location: '第 ' + sector + ' 分区',
    background: title,
    training: {
      targets,
      limit,
      roster,
      soviet,
      elite: soviet,
      roadblock: [undefined, undefined, '3:E10', '11:B11', '41:F5'][number - 1],
    },
    north: 'up',
    layout: [{ sector, rotation: 0 }],
    excludeHalfEdges: [],
    attacker: 'US',
    initial: 'US',
    firstSetup: 'GE',
    forces,
    objective: {
      sector,
      church: '',
      type: 'buildingPoints',
      required: targets.length,
      total: targets.length,
      ruralPoints: 1,
      churchPoints: 0,
      text: objective,
    },
    specialRules: [
      [
        '双方各三个步兵班。',
        '军官协助恢复。迫击炮组可选择高爆或烟雾，恢复与延伸均需掷出 4 或以下。',
        '反坦克火力区分正面和侧后装甲。故障车辆可尝试修复。',
        '近卫军与德军伞兵均为精英。苏军失去指挥时行动受限，受到混乱时改为损失兵力。',
        '双方各三个步兵班。美军从西侧林木线推进。穿过掩蔽道路的轻武器射击限两格。',
      ][number - 1],
    ],
    victory: {
      attackerMax: limit,
      defenderMin: limit + 1,
      endScore: limit + 1,
      subtractBuildingPoints: false,
    },
  }
}
function build(d: Definition) {
  return {
    ...d,
    src: d.training ? '' : '/assets/mission/' + d.number,
    board: project(d),
    support: { US: support(d.forces.US, 'US'), GE: support(d.forces.GE, 'GE') },
  }
}
export const scenarios = definitions.map(build)
export const exercises = missions.map((_, i) => build(practice(i + 1)))
export const battles = [...scenarios, ...exercises]
export type Scenario = (typeof scenarios)[number]
export function scenario(id: string) {
  const m = battles.find((m) => m.id === (id === 'T11' ? 'T04' : id))
  if (!m) throw Error('剧本未入库')
  return m
}

export type Token = {
  id: string
  side: Side
  kind: string
  label: string
  file: string
  back?: string
  steps: number
  hex: string | null
  hidden: boolean
  flipped: boolean
  loss: number
  removed?: boolean
  activity?: 'Fire' | 'Maneuver'
  stopping?: boolean
  roadEntry?: string
  motionFrom?: string
  spent?: boolean
  concealed?: boolean
  broken?: boolean
  regroup?: boolean
  fault?: boolean
  moving?: boolean
  heroic?: boolean
  isolated?: boolean
  support?: boolean
  elite?: boolean
  replacement?: string
  returnAt?: number
  watch?: boolean
  carrier?: string
  split?: string
  merged?: boolean
  splitFired?: boolean
  lostOnDrop?: number
  rallyAt?: string
  pinnedWire?: boolean
  from?: string
  shot?: string
  advanced?: boolean
}
// §20.6. Draw partial platoons and support without replacement, within each named formation.
export function roster(m: Scenario, seed: number) {
  const units: Token[] = []
  for (const side of sides) {
    const f = m.forces[side]
    const army = f.nationality ?? side
    function draw(prefix: string, kind: string, count: number, steps: number) {
      const pool = counters.filter(
        (c) => c.army === army && !c.dummy && c.kind === kind && c.id.startsWith(prefix + '.'),
      )
      if (pool.length < count) throw Error('兵力库不足 ' + prefix)
      for (let i = 0; i < count; i++) {
        const roll = nextRoll(seed, pool.length)
        seed = roll.seed
        add(pool.splice(roll.value - 1, 1)[0], steps)
      }
    }
    function add(c: Counter, steps: number) {
      units.push({
        id: c.id,
        side,
        kind: f.spg && c.kind === '自行火炮' ? '坦克' : c.kind,
        ...(m.objective.type === 'clearVillage'
          ? { elite: side === 'GE' || c.kind === '步兵班', support: c.kind === '自行火炮' }
          : {}),
        label: c.model || c.kind,
        file: c.front.file,
        back: c.back?.file,
        steps,
        hidden: !!f.deployment.hidden,
        hex: null,
        flipped: false,
        loss: 0,
      })
    }
    if (m.training)
      for (const [id, h] of m.training.roster[side]) {
        const c = counters.find((c) => c.id === id && !c.dummy)
        if (!c || c.army !== (side === 'US' && m.training.soviet ? 'SU' : side))
          throw Error('练习算子不存在 ' + id)
        add(c, c.kind === '军官' ? 0 : c.kind === '坦克' ? 1 : 2)
        Object.assign(units.at(-1)!, { hex: m.layout[0].sector + ':' + h, elite: m.training.elite })
      }
    if (f.commander)
      add(
        counters.find((c) => c.id === f.commander && c.army === army && c.kind === '军官')!,
        0,
      )
    for (const [i, prefix] of f.platoons.entries()) {
      const p = counters.filter((c) => c.army === army && !c.dummy && c.id.startsWith(prefix + '.'))
      const squads = p.filter((c) => c.kind === '步兵班')
      const leaders = p.filter((c) => c.kind === '军官')
      if (squads.length !== 3 || leaders.length !== (f.commander ? 0 : 1))
        throw Error('步兵排编成有误 ' + prefix)
      if (!f.commander) add(leaders[0], 0)
      if (f.partial) {
        draw(prefix, '步兵班', Math.floor(f.partial[i] / 2), 2)
        if (f.partial[i] % 2) draw(prefix, '步兵分队', 1, 1)
        continue
      }
      for (const c of squads) add(c, 2)
    }
    if (f.extraSection) draw(f.extraSection, '步兵分队', 1, 1)
    if (f.armor) draw(f.armor.platoon, '坦克', f.armor.count, 1)
    if (f.spg) draw(f.spg, '自行火炮', 1, 1)
    draw((army === 'SU' ? 'GD' : side) + '.MG', '机枪', f.mg, 1)
    if (f.latw) draw(side + '.LATW', '轻型反坦克武器', f.latw, 0)
    if (units.filter((u) => u.side === side).reduce((n, u) => n + u.steps, 0) !== f.steps)
      throw Error('战斗步数不符 ' + m.id)
  }
  return units
}
