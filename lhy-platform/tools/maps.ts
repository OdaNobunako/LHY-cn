import { readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { catalog, root } from './catalog.ts'
import { adjacent, point, isHalf, sectorHexes, type Hex } from '../packages/engine/hex.ts'
import type { Terrain } from '../packages/rules/model.ts'

// Read the boards with the sector number at lower right. Routes run through
// successive hexes. A junction never implies links to every nearby road hex.
type Survey = {
  sector: number
  version: number
  treeLines?: [Hex, Hex][]
  lined?: Hex[]
  covered?: Hex[]
  forest: Hex[]
  dense: Hex[]
  wood: Hex[]
  stone: Hex[]
  huts: Hex[]
  roads: Hex[][]
  trails: Hex[][]
  walls: [Hex, Hex][]
}
const boundary: Hex[] = ['K3', 'K11', 'J0', 'J13', 'B0', 'B13', 'A3', 'A11']
const surveys: Survey[] = [
  {
    sector: 3,
    version: 2,
    forest: [
      ...boundary,
      'J2',
      'J3',
      'J4',
      'H10',
      'H12',
      'F4',
      'F6',
      'F12',
      'E7',
      'E12',
      'D5',
      'D6',
      'D7',
      'C6',
    ],
    dense: ['I3', 'I4', 'I10', 'I11', 'H2', 'H11', 'G11', 'F11', 'E4', 'E5', 'E6'],
    wood: ['J1', 'I6', 'H6', 'G12', 'E10', 'B11'],
    stone: ['G8'],
    huts: ['J1', 'H6', 'B11'],
    roads: [
      ['K2', 'J1'],
      ['K7', 'J6', 'I7', 'H7', 'H8', 'G9', 'F9', 'E10', 'D9', 'C9', 'C8', 'B7', 'A7'],
      ['K12', 'J12', 'I13', 'H13', 'G13', 'F13'],
      ['G13', 'G12'],
      ['F0', 'F1', 'E2', 'D2', 'C2', 'B1', 'A2'],
      ['A12', 'B11'],
    ],
    trails: [['J6', 'I6', 'H6', 'H7', 'G8', 'G9']],
    walls: [],
  },
  {
    sector: 11,
    version: 2,
    forest: [...boundary, 'J1', 'I13', 'H2', 'H12', 'D6', 'C11', 'B5', 'B10', 'B11'],
    dense: ['I3', 'H3', 'H9', 'G9', 'G10', 'F9', 'E9', 'C6', 'C7'],
    wood: ['J4', 'J6', 'J10', 'H5', 'H6', 'G3', 'F5', 'F6', 'E11', 'B1'],
    stone: ['E4'],
    huts: ['J4', 'J10', 'H5', 'G3', 'F5', 'E11'],
    roads: [
      ['K2', 'J2', 'J3', 'J4'],
      ['K7', 'J7', 'I8', 'H7', 'G7', 'F7', 'E8', 'D8', 'C8', 'B7', 'A7'],
      ['K12', 'J11'],
      ['F0', 'F1', 'F2', 'F3', 'G4', 'G5', 'G6', 'G7'],
      ['D8', 'D9', 'E10', 'F10', 'F11', 'F12', 'F13'],
      ['A2', 'B1'],
      ['A12', 'B11'],
    ],
    trails: [],
    walls: [
      ['J5', 'K5'],
      ['J5', 'K6'],
      ['E5', 'D4'],
      ['E5', 'D5'],
      ['E6', 'D5'],
    ],
  },
  {
    sector: 41,
    version: 9,
    forest: [...boundary, 'J1', 'I12', 'D8', 'B5'],
    dense: [],
    stone: [],
    wood: [
      'K2',
      'J6',
      'J9',
      'I6',
      'I7',
      'I8',
      'H5',
      'H7',
      'G5',
      'G7',
      'F3',
      'F4',
      'F5',
      'F6',
      'F7',
      'F8',
      'F9',
      'F10',
      'E4',
      'E6',
      'E8',
      'D3',
      'D4',
      'A12',
    ],
    huts: ['J9', 'I6', 'I8', 'G7', 'F3', 'F4', 'F5', 'F8', 'F10', 'E8', 'D3'],
    roads: [
      ['F0', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12', 'F13'],
      ['A2', 'B2', 'C3', 'D3', 'E4', 'F4', 'G5', 'H5', 'I6', 'J6', 'K7'],
      ['F3', 'E4', 'D4', 'C5', 'C6', 'B6', 'A7'],
      ['F6', 'G7', 'H7', 'I7', 'J6'],
      ['H7', 'I8', 'J8', 'J9'],
      ['F11', 'G12', 'H12', 'I13', 'J12', 'K12'],
    ],
    // Only continuous belts of trees, not the thin field borders (§4.0a).
    // The route between J8 and I8 passes through the gap.
    treeLines: [
      ['F1', 'G1'],
      ['F1', 'G2'],
      ['F1', 'E1'],
      ['F1', 'E2'],
      ['F2', 'G2'],
      ['F2', 'G3'],
      ['F2', 'E2'],
      ['F2', 'E3'],
      ['J7', 'I7'],
      ['J7', 'I8'],
      ['J8', 'I9'],
      ['J9', 'I9'],
      ['A10', 'B9'],
      ['A10', 'B10'],
      ['A11', 'B10'],
      ['A11', 'B11'],
    ],
    lined: ['F1', 'F2'],
    covered: [
      'F1',
      'F2',
      'F3',
      'F4',
      'F5',
      'F6',
      'F7',
      'F8',
      'F9',
      'F10',
      'G5',
      'G7',
      'H5',
      'H7',
      'I6',
      'I7',
      'I8',
      'J6',
      'E4',
      'D3',
      'D4',
    ],
    walls: [],
    trails: [],
  },
]
const { files } = catalog()
function build(s: Survey) {
  const { sector, walls } = s
  const file = 'Sector_' + sector + '_v' + s.version + '.jpg'
  if (basename(files.get('/assets/sector/' + sector) ?? '') !== file) throw Error('分区图版本不符 ' + sector)
  const primary = new Map<Hex, Terrain>()
  for (const key of ['forest', 'dense', 'wood', 'stone', 'lined'] as const) {
    for (const h of s[key] ?? []) {
      point(h)
      if (primary.has(h)) throw Error('地形重复 ' + h)
      primary.set(h, key)
    }
  }
  for (const h of s.huts) if (!s.wood.includes(h)) throw Error('请核对独立小屋 ' + h)
  function links(paths: Hex[][]) {
    const graph = new Map<Hex, Hex[]>()
    for (const path of paths)
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1],
          b = path[i]
        if (!adjacent(a).includes(b) || graph.get(a)?.includes(b)) throw Error('格边错误 ' + a + ' / ' + b)
        graph.set(a, [...(graph.get(a) ?? []), b])
        graph.set(b, [...(graph.get(b) ?? []), a])
      }
    return graph
  }
  const roads = links(s.roads),
    trails = links(s.trails),
    edges = links(walls),
    trees = links(s.treeLines ?? [])
  for (const h of s.covered ?? []) if (!roads.has(h) || !primary.has(h)) throw Error('无效掩蔽道路 ' + h)
  for (const [a, b] of s.treeLines ?? [])
    if (roads.get(a)?.includes(b)) throw Error('林木线与道路相交 ' + a + ' ' + b)
  const cells = sectorHexes.map((h) => {
    const p = point(h)
    const ground: Terrain = primary.get(h) ?? (roads.has(h) ? 'road' : 'field')
    return {
      h,
      ...p,
      half: isHalf(p),
      ground,
      level: 0,
      hut: s.huts.includes(h),
      neighbors: adjacent(h),
      roads: roads.get(h) ?? [],
      trails: trails.get(h) ?? [],
      walls: edges.get(h) ?? [],
      ...(s.treeLines ? { treeLines: trees.get(h) ?? [], coveredRoad: s.covered?.includes(h) ?? false } : {}),
    }
  })
  return {
    sector,
    file,
    width: 2952,
    height: 1968,
    yards: 50,
    walls,
    ...(s.treeLines ? { treeLines: s.treeLines } : {}),
    cells,
  }
}
export type Sector = ReturnType<typeof build>
const maps = surveys.map(build)
const file = join(root, 'data/maps.json')
const data = JSON.stringify(maps, null, 2) + '\n'
if (process.argv.includes('--verify')) {
  if (readFileSync(file, 'utf8').replaceAll('\r\n', '\n') !== data) throw Error('地图数据库需要更新')
} else writeFileSync(file, data)
for (const m of maps)
  console.log(
    '分区',
    m.sector,
    m.cells.length,
    '格，半格',
    m.cells.filter((c) => c.half).length,
    '，墙边',
    m.walls.length,
  )
