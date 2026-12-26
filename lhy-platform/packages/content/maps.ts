import { readFileSync } from 'node:fs'
import type { Sector } from '../../tools/maps.ts'
import type { Hex } from '../engine/hex.ts'
import { terrain, type Terrain } from '../rules/model.ts'

const data: Sector[] = JSON.parse(readFileSync(new URL('../../data/maps.json', import.meta.url), 'utf8'))
export const maps = data.map((m) => ({
  ...m,
  src: '/assets/sector/' + m.sector,
  cells: m.cells.map((c) => ({ ...c, ...terrain[c.ground] })),
}))
export type MapInfo = (typeof maps)[number]

export function mapGround(sector: number) {
  const m = maps.find((m) => m.sector === sector)
  if (!m) throw Error('地图未入库 ' + sector)
  return {
    sector,
    halfHexes: true,
    ground: Object.fromEntries(m.cells.map((c) => [c.h, c.ground])) as Record<Hex, Terrain>,
    roads: Object.fromEntries(
      m.cells.filter((c) => c.roads.length || c.trails.length).map((c) => [c.h, [...c.roads, ...c.trails]]),
    ),
    walls: m.walls,
    treeLines: m.treeLines,
    coveredRoads: m.cells.filter((c) => c.coveredRoad).map((c) => c.h),
  }
}
