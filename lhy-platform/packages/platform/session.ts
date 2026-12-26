import { trainingPlacements } from './placements.ts'
import { maps } from '../content/maps.ts'
import { assaultMark, fireMark } from '../content/marks.ts'
import { fold, type Event } from '../engine/core.ts'
import { hexes, point, type Hex } from '../engine/hex.ts'
import { mission, missions } from '../content/missions.ts'
import { rules, setup, invariant, suggest } from '../rules/index.ts'
import { assaultValue, score, terrain, LEGACY, VERSION, type State, type Side } from '../rules/model.ts'
import { report } from '../aar/index.ts'
import { deniedShots, sight } from '../rules/queries.ts'
export type Recording = {
  version: string
  mission: string
  revision: number
  seed: number
  actions: string[]
}
export function newGame(id: string, seed: number): Recording {
  return { version: VERSION, mission: id, revision: mission(id).revision, seed, actions: [] }
}
export function replay(input: Recording) {
  const r = input
  if (
    !r ||
    (r.version !== VERSION && r.version !== LEGACY) ||
    mission(r.mission, r.revision).revision !== r.revision ||
    (r.version === LEGACY && mission(r.mission).sector !== 9) ||
    !Number.isSafeInteger(r.seed) ||
    r.seed < 0 ||
    r.seed > 0xffffffff ||
    !Array.isArray(r.actions) ||
    r.actions.length > 2000
  )
    throw Error('存档版本或格式不兼容')
  const game = setup(mission(r.mission, r.revision), r.seed, r.version)
  invariant(game.state)
  const starts = [game.events.length]
  for (const id of r.actions) {
    if (typeof id !== 'string' || id.length > 100) throw Error('存档行动格式错误')
    const turn = rules.decide(game.state, id)
    game.state = turn.state
    game.events.push(...turn.events)
    starts.push(game.events.length)
  }
  return {
    ...game,
    starts,
    recording: {
      ...newGame(r.mission, r.seed),
      version: r.version,
      revision: r.revision,
      actions: r.actions.slice(),
    },
  }
}
export type Game = ReturnType<typeof replay>
export function submit(g: Game, seq: number, actor: Side, action: string) {
  const r = g.recording
  if (r.actions.length !== seq) throw Error('局面已改变，请刷新对局')
  if (g.state.actor !== actor) throw Error('当前并非该方行动')
  if (seq >= 2000) throw Error('超过教学局长度上限')
  const id = action === 'auto' ? suggest(g.state, rules.legal(g.state))?.id : action
  const tx = rules.decide(g.state, id)
  const events = [...g.events, ...tx.events]
  return {
    initial: g.initial,
    state: tx.state,
    events,
    starts: [...g.starts, events.length],
    recording: { ...r, actions: [...r.actions, id] },
  }
}
export function log(events: Event<State>[]) {
  return events
    .filter(
      (e) =>
        !['action', 'phase', 'cleared'].includes(e.kind) || (e.kind === 'phase' && e.patch.phase === 'fire'),
    )
    .map(({ kind, ref, text, side, die }) => ({ kind, ref, text, side, die }))
}
export function atStep(g: Game, step: number) {
  if (!Number.isSafeInteger(step) || step < 0 || step >= g.starts.length) throw Error('回放位置无效')
  return fold(g.initial, g.events.slice(0, g.starts[step]))
}
// Derive both faces from the replayed position. An arrow's origin stays in
// the clash after entry for retreat calculations, so it alone cannot select the face.
export function assaultMarkers(s: State) {
  const result: { side: Side; hex: Hex; target: Hex; file: string }[] = []
  for (const c of s.clashes) {
    const origins = new Set<Hex>()
    for (const a of c.arrows) {
      const attacker = s.units.find((u) => u.id === a.unit)
      if (attacker && attacker.hex === a.from) origins.add(a.from)
    }
    for (const hex of origins)
      result.push({ side: c.side, hex, target: c.hex, file: assaultMark(c.side, true) })
    const stack = s.units.filter((u) => u.hex === c.hex)
    if (stack.some((u) => u.side === c.side) && stack.some((u) => u.side !== c.side))
      result.push({ side: c.side, hex: c.hex, target: c.hex, file: assaultMark(c.side) })
  }
  return result
}
export function view(g: Game, id: string, step = g.recording.actions.length) {
  const s = atStep(g, step),
    m = s.mission
  const events = g.events.slice(0, g.starts[step])
  const assaults = assaultMarkers(s)
  const length = g.recording.actions.length
  const actions = step === length ? rules.legal(s) : []
  // One local shared seat. Concealed counters show neither face nor identity for the other side.
  const units = s.units.map((u, i) =>
    u.concealed && u.side !== s.actor && !s.result
      ? {
          side: u.side,
          hex: u.hex,
          id: 'contact' + i,
          concealed: true as const,
          name: '隐匿单位',
          image: null,
          spent: u.spent,
          status: null,
          platoon: null,
          steps: null,
          quality: null,
          sav: null,
          range: null,
          av: null,
        }
      : { ...u, av: assaultValue(u), sav: u.status === 'broken' ? 0 : u.sav },
  )
  return {
    id,
    step,
    length,
    version: s.version,
    mission: {
      id: m.id,
      title: m.title,
      description: m.description,
      sector: m.sector,
      limit: m.limit,
      objectives: m.objectives,
      cdl: m.cdl,
      maxScore: m.maxScore,
    },
    units,
    active: s.active,
    actor: s.actor,
    platoons: s.platoons,
    turn: s.turn,
    phase: s.phase,
    elapsed: s.elapsed,
    control: s.control,
    score: score(s),
    result: s.result,
    markers: s.markers.map((m) => ({ ...m, file: fireMark('SADRM', m.drm) })),
    assaultMarkers: assaults,
    placements: trainingPlacements(s, events, units, assaults),
    clashes: s.clashes.map((c) => ({ hex: c.hex, side: c.side, from: c.arrows.map((a) => a.from) })),
    actions,
    deniedShots: deniedShots(s, actions),
    log: log(events),
    report: report(s, events),
  }
}
export function board(id: string) {
  const m = mission(id)
  const map = maps.find((t) => t.sector === m.sector)
  return {
    sector: m.sector,
    src: map?.src ?? '/assets/sector/' + m.sector,
    yards: map?.yards ?? 50,
    halfHexes: !!map,
    missions: missions.map(({ id, title, description, limit, sector, start, objectives }) => ({
      id,
      title,
      description,
      limit,
      sector,
      objectives,
      count: start.length,
    })),
    cells:
      map?.cells ??
      hexes.map((h) => ({
        h,
        ...point(h),
        ...terrain[m.ground[h]],
        half: false,
        roads: [],
        trails: [],
        walls: [],
        treeLines: [],
        coveredRoad: false,
        hut: false,
      })),
  }
}
export function line(g: Game, from: Hex, to: Hex) {
  point(from)
  point(to)
  if (!g.state.mission.ground[from] || !g.state.mission.ground[to]) throw Error('格号超出当前任务范围')
  return sight(g.state, from, to)
}
export type View = ReturnType<typeof view>
export type Board = ReturnType<typeof board>
