import { markArt } from './placements.ts'
import type { Board, View } from '../../packages/platform/session.ts'
import type { Action } from '../../packages/rules/model.ts'
import { $, api, art, icon, names, pad, status, toast, ruleLink, type Piece } from './ui.ts'

type Cell = Board['cells'][number]
const svg = document.querySelector<SVGSVGElement>('#battle')!
const centers = new Map<string, Cell>()
let inset = 0
let zoom = 1,
  cx = 1476,
  cy = 984,
  showLabels = false
let measuring = false,
  start = '',
  ticket = 0
let drag: null | { x: number; y: number; cx: number; cy: number } = null
let moved = false
const xy = (h: string) => {
  const c = centers.get(h)!
  return [(c.x * 2952) / 26, c.y * 196.8]
}
export const shape = '0,-130 112,-65 112,65 0,130 -112,65 -112,-65'
const flag = `<circle r="73" fill="#1b241f" stroke="#ffcf69" stroke-width="8"/>
  <path d="M-23 36v-71M-21-31q20-15 37-2t25-1v35q-17 11-29 1t-33 0Z" stroke="#ffcf69" fill="#ffcf69" stroke-width="6" stroke-linejoin="round"/>`
export function mapData(data: Board) {
  inset = data.halfHexes ? 136 : 0
  $('#art').setAttribute('href', data.src)
  svg.setAttribute('aria-label', '第 ' + data.sector + ' 分区作战地图')
  $('#sector').textContent = '分区 ' + pad(data.sector)
  $('#scale').textContent = data.yards + ' 码 / 格'
  centers.clear()
  data.cells.forEach((c) => centers.set(c.h, c))
}
function piece(u: Piece, selected: boolean, can: boolean, i: number, n: number) {
  const x = (i - (n - 1) / 2) * 29,
    y = (i - (n - 1) / 2) * 17
  const tag =
    u.status === 'broken' ? '乱' : u.status === 'regroup' ? '组' : u.spent ? '✓' : u.concealed ? '?' : ''
  return `<g transform="translate(${x} ${y})" class="counter" data-unit="${u.id}">
    <title>${names[u.side]} ${u.name} · ${u.hex} · ${status(u)}</title>
    ${selected ? '<path d="M-25-124H25L0-96Z" fill="#ffda78" stroke="#322912" stroke-width="4"/>' : ''}
    <rect x="-86" y="-86" width="172" height="172" rx="17" fill="#141f1b"/>
    ${u.image ? `<image x="-78" y="-78" width="156" height="156" href="${art(u)}" style="${can ? '' : 'filter:brightness(.44)'}"/>` : '<text y="30" fill="#eee" font-size="90">?</text>'}
    ${tag ? `<g transform="translate(73 -75)"><circle r="32" fill="${u.status === 'broken' ? '#af4335' : '#253634'}" stroke="#f4ebcb" stroke-width="4"/><text y="14" font-size="42" fill="white">${tag}</text></g>` : ''}
    </g>`
}
export function drawMap(v: View, selected: string, mode: string, pick?: Action) {
  const legal = v.actions.filter((a) => a.unit === selected && a.kind === mode)
  const targets = new Set(legal.map((a) => a.hex))
  const active = v.units.find((u) => u.id === selected)
  $('#grid').innerHTML = Array.from(centers.values(), ({ h, half }) => {
    const [x, y] = xy(h)
    const cls = active?.hex === h ? 'selected' : targets.has(h) ? mode : ''
    return `<g transform="translate(${x} ${y})" data-cell="${h}">
      <polygon points="${shape}" class="hex ${half ? 'half' : ''} ${cls} ${h === pick?.hex ? 'picked' : ''}"/>
      ${showLabels || targets.has(h) ? `<text y="95" class="coord">${h}</text>` : ''}</g>`
  }).join('')
  let pieces = ''
  for (const { h } of centers.values()) {
    const stack = v.units
      .filter((u) => u.hex === h)
      .sort((u, w) => Number(u.id === selected) - Number(w.id === selected))
    const obj = v.mission.objectives.includes(h)
    const shots = v.placements.filter((m) => m.hex === h)
    if (!stack.length && !obj && !shots.length) continue
    const [x, y] = xy(h)
    pieces += `<g transform="translate(${x} ${y})" data-cell="${h}">
      ${obj ? '<polygon points="' + shape + '" fill="#ffd55730" stroke="#fbd16d" stroke-dasharray="18 8" stroke-width="8"/>' : ''}
      ${stack
        .map((u, i) =>
          piece(
            u,
            u.id === selected,
            v.actions.some((a) => a.unit === u.id),
            i,
            stack.length,
          ),
        )
        .join('')}
      ${stack.length > 1 ? `<circle cx="-84" cy="74" r="34" fill="#1b2523" stroke="white" stroke-width="4"/><text x="-84" y="89" fill="white" font-size="45">${stack.length}</text>` : ''}
      ${obj ? `<g transform="${stack.length ? 'translate(-78 -82) scale(.55)' : 'translate(0 -17)'}">${flag}</g>${stack.length ? '' : '<text class="coord objective" y="98">' + h + '</text>'}` : ''}
      ${markArt(shots, selected)}
      </g>`
  }
  for (const m of v.assaultMarkers) {
    const [x, y] = xy(m.hex),
      [tx, ty] = xy(m.target)
    const arrow = m.hex !== m.target
    const angle = arrow ? (Math.atan2(ty - y, tx - x) * 180) / Math.PI + 90 : 0
    const label = names[m.side] + '突击 · ' + m.hex + (arrow ? ' → ' + m.target : '')
    pieces += `<g class="assault-mark" data-cell="${m.hex}" data-target="${m.target}" pointer-events="none" aria-label="${label}" transform="translate(${x} ${y}) rotate(${angle})"><title>${label}</title><image x="-47" y="-112" width="94" height="94" href="/assets/mark/${m.file}"/></g>`
  }
  $('#pieces').innerHTML = pieces
  if (!measuring) preview(active, pick)
  $('#legend').innerHTML =
    `<span class="key us">美军</span><span class="key ge">德军</span><span class="key obj">目标</span>${targets.size ? `<span class="key ${mode === 'move' ? 'reach' : 'aim'}">${mode === 'move' ? '可移动' : mode === 'fire' ? '可射击' : '可突击'}</span>` : ''}`
  $('#hover').innerHTML = icon('map') + '<span>拖动平移 · 滚轮缩放</span>'
}
function line(path: string[], color: string) {
  const points = path.map((h) => xy(h).join(',')).join(' ')
  const [x, y] = xy(path.at(-1)!)
  $('#arrows').innerHTML =
    `<polyline points="${points}" stroke="#171c16" opacity=".8" fill="none" stroke-width="13"/>
    <polyline points="${points}" stroke="${color}" fill="none" stroke-dasharray="22 10" stroke-width="8"/>
    <circle cx="${x}" cy="${y}" r="29" fill="none" stroke="${color}" stroke-width="8"/>`
}
export function preview(u?: Piece, a?: Action) {
  if (measuring) return
  if (!u || !a?.hex) {
    $('#arrows').innerHTML = ''
    return
  }
  line([u.hex, ...(a.path ?? [a.hex])], a.kind === 'move' ? '#ffe69a' : '#ff704c')
}
export function endMeasure() {
  measuring = false
  start = ''
  ticket++
  $('#measure').hidden = true
  $('#arrows').innerHTML = ''
  $('[data-do="los"]').classList.remove('on')
}
async function measure(hex: string, id: string) {
  if (!start || start === hex) {
    start = hex
    $('#measure').textContent = hex + ' · 选择终点'
    line([hex], '#ffd679')
    return
  }
  const from = start,
    current = ++ticket
  const a = centers.get(from)!,
    b = centers.get(hex)!
  const dy = Math.abs(a.y - b.y)
  const d = Math.max(dy, (Math.abs(a.x - b.x) + dy) / 2)
  const res = await api<{ clear: boolean; hindrance: number; block: string | null }>(
    'line?id=' + id + '&from=' + from + '&to=' + hex,
  )
  if (ticket !== current) return
  line([from, hex], res.clear ? '#b6ffb0' : '#ff6344')
  const label = !res.clear
    ? '受阻于 ' + res.block
    : res.hindrance
      ? '可见 · 干扰 ' + res.hindrance
      : '视线畅通'
  const ref = !res.clear ? '4.2.1' : res.hindrance ? '4.2.4' : '4.2'
  $('#measure').textContent = `${from} → ${hex} · ${d} 格 · ${label} `
  $('#measure').insertAdjacentHTML('beforeend', ruleLink(ref, '§ ' + ref) + ' · 再点测量键退出')
  start = ''
}

function fit() {
  const w = (2952 + 3 * inset) / zoom,
    h = (1968 + 2 * inset) / zoom
  cx = Math.min(2952 + 1.5 * inset - w / 2, Math.max(w / 2 - 1.5 * inset, cx))
  cy = Math.min(1968 + inset - h / 2, Math.max(h / 2 - inset, cy))
  svg.setAttribute('viewBox', [cx - w / 2, cy - h / 2, w, h].join(' '))
}
export function mapTool(action: string) {
  if (action === 'labels') {
    showLabels = !showLabels
    $('[data-do="labels"]').classList.toggle('on', showLabels)
  }
  if (action === 'los') {
    if (measuring) endMeasure()
    else {
      measuring = true
      $('#measure').hidden = false
      $('#measure').textContent = '视线测量 · 选择起点'
      $('[data-do="los"]').classList.add('on')
    }
  }
  if (action === 'center') zoom = 1
  if (action === 'plus') zoom = Math.min(3.5, zoom * 1.25)
  if (action === 'minus') zoom = Math.max(1, zoom / 1.25)
  fit()
}
export function bindMap(
  get: () => View,
  select: (hex: string, id?: string) => void,
  hover: (h: string) => void,
) {
  svg.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse())
      const next = Math.min(3.5, Math.max(1, zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)))
      cx += (p.x - cx) * (1 - zoom / next)
      cy += (p.y - cy) * (1 - zoom / next)
      zoom = next
      fit()
    },
    { passive: false },
  )
  svg.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, cx, cy }
    moved = false
  })
  window.addEventListener('pointerup', () => (drag = null))
  svg.addEventListener('pointercancel', () => (drag = null))
  svg.addEventListener('pointermove', (e) => {
    if (!get()) return
    if (drag) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return
      moved = true
      const scale = svg.getScreenCTM()!.a
      cx = drag.cx - (e.clientX - drag.x) / scale
      cy = drag.cy - (e.clientY - drag.y) / scale
      fit()
      return
    }
    const h = (e.target as Element).closest<SVGGElement>('[data-cell]')?.dataset.cell
    if (!h) return
    const c = centers.get(h)!
    const features = [
      c.name,
      c.hut ? '小屋' : '',
      c.coveredRoad ? '掩蔽道路' : c.roads.length && c.name !== '道路' ? '道路' : '',
      c.treeLines?.length ? '林木线 ' + c.treeLines.join('/') : '',
      c.trails.length ? '小径' : '',
      c.walls.length ? '墙边 ' + c.walls.join('/') : '',
    ].filter(Boolean)
    $('#hover').textContent = [h + (c.half ? ' 半格' : ''), ...features, c.mp + ' MP', 'TEM ' + c.tem].join(
      ' · ',
    )
    hover(h)
  })
  svg.addEventListener('pointerleave', () => hover(''))
  svg.addEventListener('click', (e) => {
    if (moved) return
    const element = e.target as Element
    const h = element.closest<SVGGElement>('[data-cell]')?.dataset.cell
    if (!h) return
    if (measuring) return void measure(h, get().id).catch((e) => toast(e.message))
    select(h, element.closest<SVGGElement>('[data-unit]')?.dataset.unit)
  })
}
