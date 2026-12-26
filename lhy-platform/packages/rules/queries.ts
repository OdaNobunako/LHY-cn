import {
  fireBounds,
  movement,
  participants,
  rangePenalty,
  reveal,
  smallModifier,
  stacking,
} from './values.ts'
import { traceWall } from '../engine/wall.ts'
import { throughRoad, adjacent, crossing, distance, point, type Hex } from '../engine/hex.ts'
import { explain, type Modifier } from '../engine/core.ts'
import {
  at,
  LEGACY,
  enemy,
  signed,
  strength,
  terrain,
  troops,
  unit,
  type Action,
  type Side,
  type State,
  type Unit,
} from './model.ts'

export function sight(s: State, from: Hex, to: Hex) {
  let hindrance = 0
  const spans = crossing(from, to, s.mission.halfHexes)
  const road =
    !!s.mission.coveredRoads?.length &&
    throughRoad<Hex>(
      from,
      to,
      distance(from, to),
      point,
      (h) => s.mission.roads?.[h] ?? [],
      (h) => !!s.mission.coveredRoads?.includes(h),
    )
  const legacy = s.version === LEGACY
  let left = '',
    right = ''
  for (const group of spans) {
    if (road && group.length === 1 && s.mission.coveredRoads?.includes(group[0])) continue
    const kinds = group.map((h) => s.mission.ground[h])
    // 4.2.1b: blockers on opposite sides need not be in the same crossed pair.
    if (!legacy && group.length > 1) {
      const a = point(from),
        b = point(to)
      for (const h of group) {
        if (!terrain[s.mission.ground[h]].block) continue
        const p = point(h)
        if ((b.x - a.x) * (p.y - a.y) > (b.y - a.y) * (p.x - a.x)) left = h
        else right = h
      }
      if (left && right) return { clear: false, hindrance, block: [left, right].sort().join('/'), spans }
      continue
    }
    // 4.1.15 excludes hexsides and vertices. 4.2.1i blocks the third orchard.
    if (kinds.every((k) => terrain[k].block) || (kinds.every((k) => k === 'orchard') && ++hindrance > 2))
      return { clear: false, hindrance, block: group.join('/'), spans }
  }
  for (const edge of s.mission.walls ?? []) {
    if (traceWall(from, to, edge) === 'blocked')
      return { clear: false, hindrance, block: edge.join('/') + ' 石墙', spans }
  }
  for (const edge of s.mission.treeLines ?? []) {
    if (traceWall(from, to, edge) === 'blocked')
      return { clear: false, hindrance, block: edge.join('/') + ' 林木线', spans }
  }
  return { clear: true, hindrance, block: null, spans, coveredRoad: road }
}
export const seen = (s: State, h: Hex, by: Side, range = Infinity) =>
  troops(s, by).some((v) => distance(h, v.hex) <= range && sight(s, v.hex, h).clear)
export function cover(s: State, h: Hex) {
  const ground = terrain[s.mission.ground[h]]
  return s.version === LEGACY ? ground.tem < 0 : ground.cover
}
export const losesCover = (s: State, u: Unit, h: Hex, fire = false) =>
  seen(s, h, enemy(u.side), !cover(s, h) ? reveal.open : fire ? reveal.fire : reveal.move)

export function observed(s: State, u: Unit) {
  return s.previous.filter((a) =>
    a.path.some((h) => {
      const ray = sight(s, u.hex, h)
      return ray.clear && (!ray.coveredRoad || distance(u.hex, h) <= 4)
    }),
  )
}
export const mandatory = (s: State, u: Unit) => {
  if (u.status === 'ready') return false
  if (s.phase === 'act') return seen(s, u.hex, enemy(u.side))
  return (
    u.side !== s.active &&
    troops(s, s.active).some((v) => s.platoons.includes(v.platoon) && sight(s, u.hex, v.hex).clear)
  )
}

export function fireQuery(s: State, u: Unit, h: Hex) {
  const result = evaluateShot(s, u, h)
  return 'reason' in result ? null : result
}

function evaluateShot(s: State, u: Unit, h: Hex) {
  const d = distance(u.hex, h),
    targets = at(s, h, enemy(u.side))
  if (!targets.length) return { reason: '目标格内没有已知敌军。', ref: '11.0' }
  if (d < 1 || at(s, h, u.side).length)
    return { reason: '目标格内有友方步兵，不能用轻武器射击。', ref: '11.3a' }
  const los = sight(s, u.hex, h)
  if (!los.clear) return { reason: '视线受阻于 ' + los.block + '。', ref: '4.2.1' }
  if (los.coveredRoad && d > 2) return { reason: '穿过掩蔽道路时，轻武器射程上限为 2 格。', ref: '4.1.9.4' }
  if (d > u.range) return { reason: `目标距离 ${d} 格，超出本单位 ${u.range} 格的射程。`, ref: '1.8' }
  const moved =
    s.phase === 'react' &&
    s.previous.some(
      (a) => (a.kind === 'move' || a.kind === 'assault') && targets.some((t) => t.id === a.unit),
    )
  const suppression = s.markers.filter((m) => m.side !== u.side && m.hex === u.hex).length
  const returningRegroupFire =
    s.version !== LEGACY &&
    s.phase === 'react' &&
    s.previous.some(
      (a) => a.kind === 'fire' && targets.some((t) => t.id === a.unit && t.status === 'regroup'),
    )
  const ground = terrain[s.mission.ground[h]]
  const behind = (edges?: [Hex, Hex][]) =>
    edges?.some(
      (edge) =>
        traceWall(u.hex, h, edge) === 'cover' &&
        (!edge.includes(u.hex) || (s.entered?.[h] ?? 0) < (s.entered?.[u.hex] ?? 0)),
    )
  const wall = behind(s.mission.walls),
    tree = behind(s.mission.treeLines)
  const mods: Modifier[] = [
    { label: '轻武器', value: u.sav, ref: '1.5' },
    { label: d + ' 格', value: -rangePenalty('small', u.range, d), ref: '11.3.3a' },
    { label: '压制', value: smallModifier(0) * Math.ceil(suppression / 2), ref: '11.3.3b' },
    { label: '近距反应', value: moved && d <= 2 ? smallModifier(1) : 0, ref: '11.3.3c' },
    { label: '重组', value: u.status === 'regroup' ? smallModifier(6) : 0, ref: '11.3.3f' },
    { label: '隐匿', value: targets.every((t) => t.concealed) ? smallModifier(4) : 0, ref: '11.3.3h' },
    { label: '干扰', value: smallModifier(5) * los.hindrance, ref: '11.3.3i' },
    {
      label: '密集',
      value: smallModifier(8) * Math.max(0, Math.ceil((strength(targets) - 4) / 2)),
      ref: '11.3.3j',
    },
    {
      label: '卧倒',
      value: !returningRegroupFire && targets.every((t) => t.status !== 'ready') ? smallModifier(7) : 0,
      ref: '11.3.3l',
    },
    (wall || tree) && ground.tem > -1
      ? {
          label: tree ? '林木线' : '石墙',
          value: -1,
          ref: tree ? '4.1.8' : '4.1.7',
        }
      : { label: ground.name, value: ground.tem, ref: '11.3.3o' },
  ]
  const result = explain(mods, -Infinity, fireBounds[0].max)
  if (result.value < fireBounds[0].min)
    return { reason: `轻武器火力净修正低于 ${fireBounds[0].min}，属于无效火力。`, ref: '11.2a' }
  return result
}

// Use the same checks for legal actions and the map's read-only explanations.
function shotRuling(s: State, u: Unit, h: Hex, engaged: boolean, observedTarget: boolean) {
  if (u.status === 'broken') return { reason: '混乱中的单位不能开火。', ref: '13.3.2' }
  if (u.status === 'regroup' && (s.phase !== 'react' || distance(h, u.hex) > 1))
    return { reason: '重组中的单位只能向相邻格反应开火。', ref: '14.3.7a' }
  if (!observedTarget) return { reason: '本次反应只能射击刚刚在视线内行动过的敌方单位。', ref: '8.1' }
  if (engaged && distance(h, u.hex) > 1)
    return { reason: '受到突击时，步兵只能向相邻格反应开火。', ref: '10.5.3.2a' }
  return evaluateShot(s, u, h)
}

function fireTargets(s: State, u: Unit, observedIds: string[]) {
  return new Set(
    troops(s, enemy(u.side))
      .filter((t) => s.phase === 'act' || observedIds.includes(t.id))
      .map((t) => t.hex),
  )
}

export function deniedShots(s: State, actions: Action[]) {
  const denied: { unit: string; hex: Hex; reason: string; ref: string }[] = []
  const eligible = new Set(actions.map((a) => a.unit))
  const contacts = new Set(troops(s, enemy(s.actor)).map((t) => t.hex))
  for (const u of troops(s, s.actor)) {
    if (!eligible.has(u.id)) continue
    const targets = fireTargets(
      s,
      u,
      observed(s, u).map((a) => a.unit),
    )
    const engaged = s.clashes.some((c) => c.hex === u.hex)
    for (const hex of contacts) {
      if (actions.some((a) => a.unit === u.id && a.kind === 'fire' && a.hex === hex)) continue
      const verdict = shotRuling(s, u, hex, engaged, targets.has(hex))
      if ('reason' in verdict) denied.push({ unit: u.id, hex, ...verdict })
    }
  }
  return denied
}

export function routes(s: State, u: Unit): Action[] {
  const moves = new Map<Hex, Action>(),
    assaults = new Map<Hex, Action>()
  const mp = s.phase === 'act' ? movement.act : movement.react,
    minimum = s.phase === 'act' ? movement.minAct : movement.minReact
  function step(h: Hex, cost: number, path: Hex[]) {
    for (const next of adjacent(h)) {
      if (next === u.hex || path.includes(next)) continue
      if (!s.mission.ground[next]) continue
      const alongRoad = s.mission.roads?.[h]?.includes(next)
      const newCost = cost + terrain[alongRoad ? 'road' : s.mission.ground[next]].mp
      if (newCost > mp && path.length >= minimum) continue
      const route = [...path, next],
        other = enemy(u.side)
      if (at(s, next, other).length) {
        // Direct assaults enter immediately. Longer assaults stop for reaction before entry.
        if (route.length > 2 || distance(u.hex, next) !== route.length || assaults.has(next)) continue
        const pending = s.clashes.find((c) => c.hex === next)
        if (pending && pending.side !== u.side) continue
        if (s.clashes.some((c) => c.arrows.some((a) => unit(s, a.unit).hex === next))) continue
        const committed = pending?.arrows.map((a) => unit(s, a.unit)) ?? []
        if (strength(committed) + u.steps > participants) continue
        assaults.set(next, {
          id: 'assault/' + u.id + '/' + next,
          label: '突击 ' + next,
          kind: 'assault',
          unit: u.id,
          hex: next,
          path: route,
          cost: newCost,
        })
        continue
      }
      if (s.clashes.some((c) => c.hex === next) || strength(at(s, next, u.side)) + u.steps > stacking)
        continue
      if ((moves.get(next)?.cost ?? Infinity) <= newCost) continue
      moves.set(next, {
        id: 'move/' + u.id + '/' + next,
        label: '移动至 ' + next,
        kind: 'move',
        unit: u.id,
        hex: next,
        path: route,
        cost: newCost,
      })
      if (newCost < mp || route.length < minimum) step(next, newCost, route)
    }
  }
  step(u.hex, 0, [])
  return [...moves.values(), ...assaults.values()]
}

export function options(s: State, u: Unit): Action[] {
  if (u.side !== s.actor || u.spent || !['act', 'react'].includes(s.phase)) return []
  if (s.phase === 'act' && !s.platoons.includes(u.platoon)) return []
  const engaged = s.clashes.find((c) => c.hex === u.hex)
  if (engaged && at(s, u.hex, enemy(u.side)).length) return []
  const forced = mandatory(s, u)
  const observedIds = observed(s, u).map((a) => a.unit)
  if (s.phase === 'react' && !observedIds.length && !forced) return []
  const actions: Action[] = []
  if (u.status !== 'ready')
    actions.push({ kind: 'recover', label: '尝试恢复', id: 'recover/' + u.id, unit: u.id, mandatory: forced })
  if (u.status === 'ready' && !engaged) actions.push(...routes(s, u))
  // 13.3.2 allows a single adjacent move into cover, still disrupted.
  if (s.version !== LEGACY && u.status === 'broken' && !engaged) {
    for (const move of routes(s, u))
      if (
        move.kind === 'move' &&
        move.path?.length === 1 &&
        move.hex &&
        cover(s, move.hex) &&
        !troops(s, enemy(u.side)).some((t) => distance(t.hex, move.hex!) === 1)
      )
        actions.push({ ...move, mandatory: forced })
  }
  for (const h of fireTargets(s, u, observedIds)) {
    const query = shotRuling(s, u, h, !!engaged, true)
    if (!('reason' in query))
      actions.push({
        kind: 'fire',
        id: 'fire/' + u.id + '/' + h,
        label: '射击 ' + h + '  ' + signed(query.value),
        unit: u.id,
        hex: h,
        ...query,
        mandatory: forced,
      })
  }
  return actions
}
