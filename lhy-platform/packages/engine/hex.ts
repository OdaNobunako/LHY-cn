export type Hex = `${'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I' | 'J' | 'K'}${number}`
export type Point = { x: number; y: number }
// Sector art is pointy-top. One x unit is half a column and one y unit is a row.
export const cells = new Map<Hex, Point>()
for (let y = 0; y <= 10; y++) {
  for (let x = 1 - (y % 2); x <= 26; x += 2) {
    cells.set((String.fromCharCode(75 - y) + Math.ceil(x / 2)) as Hex, { x, y })
  }
}
export const sectorHexes = [...cells.keys()]
export const isHalf = ({ x, y }: Point) => x === 0 || x === 26 || y === 0 || y === 10
// The original scenarios use only complete hexes. Keep their iteration order for replays.
export const hexes = sectorHexes.filter((h) => !isHalf(point(h)))
export function point(h: Hex) {
  const p = cells.get(h)
  if (!p) throw Error('未知格号 ' + h)
  return p
}
export function distance(a: Hex, b: Hex) {
  const A = point(a),
    B = point(b)
  const dx = Math.abs(A.x - B.x),
    dy = Math.abs(A.y - B.y)
  return Math.max(dy, (dx + dy) / 2)
}
const neighbors = new Map(sectorHexes.map((a) => [a, sectorHexes.filter((b) => distance(a, b) === 1)]))
export const adjacent = (a: Hex) => neighbors.get(a) ?? []

// Clip a line segment to each convex hex using |x|<=1 and |x|+3|y|<=2.
// Ignore vertex contact. When a segment lies on a shared edge, return both sides.
const planes = [
  [1, 0, 1],
  [-1, 0, 1],
  [1, 3, 2],
  [-1, 3, 2],
  [1, -3, 2],
  [-1, -3, 2],
]
const cache = new Map<string, Hex[][]>()
export function crossing(a: Hex, b: Hex, includeHalf = false) {
  const key = a + '-' + b + (includeHalf ? '+' : '')
  const saved = cache.get(key)
  if (saved) return saved
  const A = point(a),
    B = point(b)
  const spans = new Map<number, Hex[]>()
  for (const h of includeHalf ? sectorHexes : hexes) {
    if (h === a || h === b) continue
    const C = point(h)
    let start = 0,
      end = 1
    for (const [nx, ny, d] of planes) {
      const v = (B.x - A.x) * nx + (B.y - A.y) * ny
      const m = d - (A.x - C.x) * nx - (A.y - C.y) * ny
      if (v > 0) end = Math.min(end, m / v)
      else if (v < 0) start = Math.max(start, m / v)
      else if (m < 0) {
        end = -1
        break
      }
    }
    if (end - start > 1e-8) {
      const t = Math.round((start + end) * 1e8)
      spans.set(t, [...(spans.get(t) ?? []), h])
    }
  }
  const path = [...spans.entries()].sort(([a], [b]) => a - b).map(([, hs]) => hs)
  cache.set(key, path)
  return path
}

// §4.1.9.4. Treat the road centerline as open only when every step on the
// entire straight ray follows a printed connection. Turns don't open LOS.
export function throughRoad<H extends string>(
  from: H,
  to: H,
  steps: number,
  xy: (h: H) => Point,
  roads: (h: H) => readonly H[],
  covered: (h: H) => boolean,
) {
  if (steps < 2) return false
  const a = xy(from),
    b = xy(to)
  const dx = (b.x - a.x) / steps,
    dy = (b.y - a.y) / steps
  if (!Number.isInteger(dx) || !Number.isInteger(dy)) return false
  let at = from,
    passes = false
  for (let i = 1; i <= steps; i++) {
    const next = roads(at).find((h) => xy(h).x === a.x + dx * i && xy(h).y === a.y + dy * i)
    if (!next) return false
    if (i < steps && covered(next)) passes = true
    at = next
  }
  return passes && at === to
}
