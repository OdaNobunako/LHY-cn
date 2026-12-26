import type { Placement } from '../../packages/platform/placements.ts'

type Subject = { id: string; hex: string | null; label?: string; name?: string; kind?: string }
type Position = { placements: Placement[]; units: Subject[] }
function rows(items: Placement[], u?: Subject) {
  return items
    .map((p) => {
      const excluded = u?.kind === '坦克' && ['MDRM', 'SADRM'].includes(p.kind)
      return `<button class="markRow" data-do="marks" data-face="${p.file}" title="查看标记原图和规则"><img src="/assets/mark/${p.file}" alt=""><span><b>${p.label}</b>${p.rule && !p.detail.includes('§') ? ' <small class="markRef">§ ' + p.rule + '</small>' : ''}<small>${p.detail}${excluded ? ' · 不直接命中本车' : ''}</small></span></button>`
    })
    .join('')
}
export function unitMarks(v: Position, u: Subject) {
  const personal = v.placements.filter((p) => p.unit === u.id)
  const area = v.placements.filter((p) => u.hex && p.hex === u.hex && !p.unit)
  const stack = u.hex && v.units.some((t) => t.hex === u.hex && t.id !== u.id)
  return `<div class="markInfo"><div class="markHeading">单位标记 · ${personal.length}${stack ? `<button class="rule-link" data-do="inspectMarks" data-hex="${u.hex}">展开堆叠</button>` : ''}</div>${rows(personal)}
 ${area.length ? `<div class="markHeading">所在格 · ${u.hex} · ${area.length}</div>${rows(area, u)}` : ''}</div>`
}
export function hexMarks(v: Position, h: string) {
  const units = v.units.filter((u) => u.hex === h)
  const area = v.placements.filter((p) => p.hex === h && !p.unit)
  return `<div class="markStack">${!units.length && !area.length ? '该格暂无标记' : ''}${units
    .map((u) => {
      const mine = v.placements.filter((p) => p.unit === u.id)
      return `<div class="markHeading">${u.label ?? u.name ?? u.id}${u.id.startsWith('contact') ? '' : ' · ' + u.id} · ${mine.length} 枚</div>${rows(mine)}`
    })
    .join('')}${area.length ? '<div class="markHeading">格内标记 · ' + h + '</div>' + rows(area) : ''}</div>`
}
export function trackMarks(v: Position) {
  return (
    '<details class="markTracks"><summary>对局标记 · 主动权、伤亡与时间</summary>' +
    rows(v.placements.filter((p) => !p.hex)) +
    '</details>'
  )
}
export function markArt(items: Placement[], picked: string) {
  const priority = (p: Placement) =>
    p.kind.endsWith('DRM') || p.kind === 'Smoke'
      ? 0
      : p.unit === picked
        ? 1
        : p.kind === 'Control'
          ? 4
          : p.kind === 'Concealment'
            ? 3
            : 2
  const marks = items.filter((p) => p.kind !== 'Assault').sort((a, b) => priority(a) - priority(b))
  if (!marks.length) return ''
  const cols = Math.min(3, marks.length)
  const size = Math.min(cols === 1 ? 86 : cols === 2 ? 80 : 64, 160 / Math.ceil(marks.length / cols))
  const title = marks.map((p) => p.label + ' · ' + p.detail).join(' / ')
  return `<g class="fieldMarks" pointer-events="none" aria-label="${title}"><title>${title}</title>${marks
    .map((p, i) => {
      const x = 100 - size * ((i % cols) + 1),
        y = 103 - size * (1 + Math.floor(i / cols))
      return `<image x="${x}" y="${y}" width="${size}" height="${size}" href="/assets/mark/${p.layer ?? p.file}" transform="rotate(${p.angle ?? 0} ${x + size / 2} ${y + size / 2})"/>`
    })
    .join('')}</g>`
}
