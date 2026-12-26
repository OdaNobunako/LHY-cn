import type { Scenario, Token } from '../content/scenarios.ts'
import type { Order } from './orders.ts'
import { at, board, fit, foot, hits, log, reveal, roll, stats, tank, type State } from './field.ts'
import { enemy, terrain } from './model.ts'
import { fault, shot, wound } from './effects.ts'
import { riders } from './special.ts'

// Compare the two fire rays to sectors bounded by the printed hex vertices.
function sharesArc(m: Scenario, h: string, x: string, y: string, count: number) {
  const b = board(m),
    p = b.cell(h)
  function within(k: string, theta: number) {
    const q = b.cell(k)
    return (
      Math.cos(Math.atan2(q.y - p.y, q.x - p.x) - (theta * Math.PI) / 180) >=
      Math.cos((count * Math.PI) / 6) - 0.004
    )
  }
  return [0, 60, 120, 180, 240, 300].some((n) => {
    const angle = n + (m.board.flat ? 90 : 0) + (count === 2 ? 30 : 0)
    return within(x, angle) && within(y, angle)
  })
}
export function specialFire(
  m: Scenario,
  s: State,
  u: Token,
  targets: Token[],
  moves: Order[],
  shots: Order[],
) {
  const out: Order[] = [],
    b = board(m)
  const armor = tank(u)
  const adjacent = moves.filter((o) => o.kind === 'move' && o.path?.length === 1)
  if (!u.watch && (armor || u.kind === '轻型反坦克武器')) {
    for (const step of adjacent)
      for (const v of targets) {
        const after = !!u.moving || !armor
        const origin = after ? step.hex! : u.hex!
        const f = shot(m, s, { ...u, hex: origin }, v, armor ? 2 : 0)
        if (!f) continue
        const kind = !armor ? 'latw' : after ? 'haltFire' : 'relocate'
        out.push({
          kind,
          unit: u.id,
          id: [kind, u.id, step.hex, v.id].join('/'),
          hex: v.hex!,
          target: v.id,
          path: step.path,
          ...f,
        })
      }
  }
  if (s.phase === 'react')
    for (const v of targets.filter(tank)) {
      const path = s.last.find((t) => t.id === v.id)?.path
      if (!path || path.length < 3 || b.los(s, u.hex!, v.hex!).clear) continue
      let visible: string[] = []
      for (const k of path) {
        if (!terrain[b.cell(k).ground].cover && b.los(s, u.hex!, k).clear) visible.push(k)
        else visible = []
        if (visible.length !== 3) continue
        for (const x of visible) {
          const q = shot(m, s, u, { ...v, hex: x }, 1 + Number(!!u.moving))
          if (q)
            out.push({
              kind: 'opportunity',
              unit: u.id,
              id: ['opportunity', u.id, x, v.id].join('/'),
              hex: v.hex!,
              target: v.id,
              via: x,
              ...q,
            })
        }
        break
      }
    }
  if (u.moving || (!armor && ((stats(u).sav ?? 0) < 1 || s.phase !== 'react' || stats(u).range === 2)))
    return out
  const penalty = armor ? 3 : 2
  const list = shots.filter(
    (o) =>
      o.kind === (armor ? 'anti' : 'small') &&
      o.drm! >= -4 + penalty &&
      (armor || targets.some((v) => v.id === o.target && v.from)),
  )
  for (const [i, x] of list.entries())
    for (const y of list.slice(i + 1)) {
      if (!sharesArc(m, u.hex!, x.hex!, y.hex!, armor ? 1 : 2)) continue
      out.push({
        ...x,
        id: ['spread', u.id, x.target, y.target].join('/'),
        kind: 'spread',
        parts: { ...x.parts, 分散射击: -penalty },
        drm: x.drm! - penalty,
        second: {
          parts: { ...y.parts, 分散射击: -penalty },
          hex: y.hex!,
          target: y.target!,
          drm: y.drm! - penalty,
          flank: y.flank,
        },
      })
    }
  return out
}
export function driveThrough(m: Scenario, s: State, u: Token) {
  const b = board(m),
    out: Order[] = [],
    from = b.cell(u.hex!)
  const budget = (s.phase === 'react' ? 4 : 5) - Number(!u.moving)
  if (b.dark(s, u.hex!, 3) || s.obstacles[u.hex!] === 'wire' || s.obstacles[u.hex!] === 'roadblock') return []
  for (const h of from.neighbors) {
    const c = b.cell(h)
    if (s.assaults.has(h) || s.obstacles[h] === 'wire' || !['field', 'road'].includes(c.ground)) continue
    const targets = at(s, h, enemy(u.side)).filter((v) => !v.hidden)
    if (!targets.length) continue
    for (const k of c.neighbors) {
      if (k === from.key || at(s, k, enemy(u.side)).some((t) => !t.hidden) || !fit([...at(s, k, u.side), u]))
        continue
      const cell = b.cell(k)
      if (!['field', 'road'].includes(cell.ground)) continue
      for (const kind of ['bypass', 'overrun']) {
        if (kind === 'overrun' && (targets.some(tank) || riders(s, u).length)) continue
        const cost =
          2 + Number(kind === 'overrun') + Number(from.walls.includes(h)) + Number(c.walls.includes(k))
        if (cost <= budget)
          out.push({ id: [kind, u.id, h, k].join('/'), kind, unit: u.id, hex: k, via: h, path: [h, k], cost })
      }
    }
  }
  return out
}
export function intercept(m: Scenario, s: State, u: Token, o: Order) {
  const h = o.via!,
    defenders = at(s, h, enemy(u.side)).filter((v) => !v.broken && !v.fault && !v.spent)
  const overrun = o.kind === 'overrun'
  if (overrun) {
    s.markers.push({
      kind: 'small',
      side: u.side,
      source: u.id,
      hex: h,
      drm: (stats(u).sav ?? 0) + (s.obstacles[h] === 'ip' ? -2 : 0),
    })
    log(s, u.id + ' 机械化冲击 ' + h + ' §10.4.5')
  }
  const guns = defenders.filter((v) => (stats(v).atv ?? -10) >= (overrun ? 0 : -1))
  for (const v of guns) {
    const drm = stats(v).atv! - 1 - Math.ceil(hits(s, v).length / 2)
    if (drm < -4) continue
    v.spent = true
    v.activity = 'Fire'
    reveal(m, s, v, true)
    s.markers.push({ kind: 'anti', hex: u.hex!, side: v.side, source: v.id, aim: u.id, drm })
    log(s, v.id + ' 对穿越车辆反应开火 DRM ' + drm)
  }
  const squad = defenders.find((t) => foot(t) && t.steps - t.loss === 2)
  if (overrun && !guns.length && squad) {
    squad.spent = true
    reveal(m, s, squad, true)
    const r = roll(s)
    log(s, squad.id + ' 反冲击检定 ' + r)
    if (r === 10) {
      if (squad.side === 'GE') wound(s, u)
      else fault(s, u)
    }
  }
}
