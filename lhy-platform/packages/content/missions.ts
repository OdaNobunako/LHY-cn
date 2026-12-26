import { mapGround } from './maps.ts'
import { infantry } from './units.ts'
import { hexes, type Hex } from '../engine/hex.ts'
import type { Mission, Ratings, Side, Terrain, Unit } from '../rules/model.ts'

// Full cells B–J only. Training overlays approximate individual structures as a whole hex.
const sector9 = Object.fromEntries(hexes.map((h) => [h, 'field'])) as Record<Hex, Terrain>
function mark(type: Terrain, ...ids: Hex[]) {
  for (const h of ids) sector9[h] = type
}
mark(
  'road',
  'J1',
  'I1',
  'H1',
  'G1',
  'F1',
  'F2',
  'F3',
  'F4',
  'F5',
  'F6',
  'F7',
  'F8',
  'F9',
  'G10',
  'G11',
  'G12',
  'F12',
  'G7',
  'H7',
  'I8',
  'J7',
  'J8',
  'J9',
  'J10',
  'J11',
  'J12',
  'E8',
  'D7',
  'C8',
  'B7',
  'B6',
  'B5',
  'B4',
  'B3',
  'B2',
)
mark(
  'forest',
  'J6',
  'I5',
  'I6',
  'I7',
  'I9',
  'H6',
  'H8',
  'H9',
  'F10',
  'E6',
  'E10',
  'E11',
  'D3',
  'D4',
  'D5',
  'D6',
  'D10',
  'D11',
  'C2',
  'C3',
  'C4',
  'C5',
  'C10',
  'C11',
  'C12',
  'B10',
)
mark('wood', 'G5', 'D8', 'C9', 'B11')

const sections: Record<string, Ratings> = {}
for (const key of ['US.A.1', 'US.A.2', 'GE.1.1', 'GE.1.2'])
  for (const letter of 'abcd') {
    const id = key + '.' + letter
    sections[id] = infantry(id)
  }
function platoon(side: Side, p: number, ...deployment: Hex[]): Unit[] {
  return deployment.map((hex, i) => {
    const image = [side, side === 'US' ? 'A' : '1', p, i + 1].join('.')
    return {
      id: image,
      name: p + '排' + (i + 1) + '班',
      side,
      platoon: p,
      image,
      hex,
      steps: 2,
      ...infantry(image),
      status: 'ready',
      spent: false,
      concealed: false,
    }
  })
}
const common = {
  revision: 2,
  initial: 'US' as const,
  sections,
  initiative: { US: 1, GE: 0 },
}
export const missions: Mission[] = [
  {
    ...common,
    sector: 9,
    ground: sector9,
    id: 'T01',
    title: '路口争夺战',
    limit: 16,
    cdl: 3,
    maxScore: 16,
    description:
      '美军从西侧沿道路推进。占领 F7 路口，并在回合结束时将进攻得分控制在 16 分以内。德军负责阻击。',
    objectives: ['F7'],
    start: [...platoon('US', 1, 'G3', 'F3', 'E3'), ...platoon('GE', 1, 'G8', 'F9', 'D8')],
  },
  {
    ...common,
    sector: 9,
    ground: sector9,
    id: 'T02',
    title: '双翼合击',
    limit: 24,
    cdl: 5,
    maxScore: 24,
    description:
      '美军两个排分进合击，夺取 G5 农舍与 D8 村落。回合结束时需控制两处目标，进攻得分不超过 24 分。',
    objectives: ['G5', 'D8'],
    start: [
      ...platoon('US', 1, 'H2', 'G2', 'F2'),
      ...platoon('US', 2, 'E3', 'D3', 'C3'),
      ...platoon('GE', 1, 'G5', 'H6', 'F7'),
      ...platoon('GE', 2, 'D8', 'E8', 'C9'),
    ],
  },
  {
    ...common,
    ...mapGround(3),
    id: 'T03',
    title: '石屋据点',
    limit: 20,
    cdl: 3,
    maxScore: 20,
    description: '美军从西侧穿过林间空地，夺取 G8 石屋。回合结束时控制目标，进攻得分不超过 20 分。',
    objectives: ['G8'],
    start: [...platoon('US', 1, 'H3', 'G3', 'F3'), ...platoon('GE', 1, 'H6', 'G8', 'F7')],
  },
  {
    ...common,
    ...mapGround(11),
    id: 'T11',
    title: '教堂东侧',
    limit: 18,
    cdl: 3,
    maxScore: 18,
    description: '美军从教堂一带向东推进，夺取 G7 路口。回合结束时控制目标，进攻得分不超过 18 分。',
    objectives: ['G7'],
    start: [...platoon('US', 1, 'F3', 'E4', 'D4'), ...platoon('GE', 1, 'H6', 'G7', 'F6')],
  },
  {
    ...common,
    ...mapGround(41),
    id: 'T05',
    title: '长街争夺战',
    limit: 18,
    cdl: 3,
    maxScore: 18,
    description: '美军从西侧林木线推进，夺取 F6 村口。回合结束时控制目标，进攻得分不超过 18 分。',
    objectives: ['F6'],
    start: [...platoon('US', 1, 'G2', 'F2', 'E2'), ...platoon('GE', 1, 'G7', 'F7', 'E6')],
  },
]
export function mission(id: string, revision?: number) {
  const found = missions.find((m) => m.id === id)
  if (!found) throw Error('教学任务不存在')
  // Revision 1 used SAV 1 for two German sections. Preserve historical dice outcomes.
  if (revision === 1 && found.sector === 9) {
    const old = { ...sections }
    for (const key of ['GE.1.2.a', 'GE.1.2.d']) old[key] = { ...sections[key], sav: 1 }
    return { ...found, revision, sections: old }
  }
  return found
}
