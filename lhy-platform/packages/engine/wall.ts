import { point, type Hex, type Point } from './hex.ts'

// Triple the row coordinate so both centers and vertices lie on an integer grid.
function center(h: Hex) {
  const { x, y } = point(h)
  return { x, y: 3 * y }
}
function side(a: Point, b: Point, c: Point) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
}
function touches(p: Point, v: Point) {
  const dx = Math.abs(p.x - v.x)
  return dx <= 1 && dx + Math.abs(p.y - v.y) <= 2
}
export function traceWall(from: Hex, to: Hex, edge: [Hex, Hex]) {
  return wallEffect(center(from), center(to), center(edge[0]), center(edge[1]))
}
export function wallEffect(a: Point, b: Point, c: Point, d: Point) {
  const x = (c.x + d.x) / 2,
    y = (c.y + d.y) / 2
  const dx = (d.y - c.y) / 6,
    dy = (c.x - d.x) / 2
  const u = { x: x - dx, y: y - dy },
    v = { x: x + dx, y: y + dy }
  if (side(a, b, u) * side(a, b, v) > 0 || side(u, v, a) * side(u, v, b) > 0) return
  if (
    Math.max(a.x, b.x) < Math.min(u.x, v.x) ||
    Math.min(a.x, b.x) > Math.max(u.x, v.x) ||
    Math.max(a.y, b.y) < Math.min(u.y, v.y) ||
    Math.min(a.y, b.y) > Math.max(u.y, v.y)
  )
    return
  // 4.2.1g: adjacency to either vertex is enough to see past a wall.
  if (![a, b].some((p) => touches(p, u) || touches(p, v))) return 'blocked'
  if ([c, d].some((p) => p.x === b.x && p.y === b.y) && side(u, v, a) * side(u, v, b) < 0) return 'cover'
}
