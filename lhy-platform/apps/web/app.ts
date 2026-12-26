import { hexMarks } from './placements.ts'
import { book } from './book.ts'
import { recentTables, scenarioDatabase } from './scenarios.ts'
import { loadTable, leaveTable, tableClick, pauseBattle } from './table.ts'
import type { TableView } from '../../packages/platform/table.ts'
import { mapDatabase } from './maps.ts'
import { markDatabase } from './marks.ts'
import { database, fireTrial } from './database.ts'
import { trials } from './trials.ts'
import type { Action } from '../../packages/rules/model.ts'
import type { Board, View } from '../../packages/platform/session.ts'
import { $, api, toast, icons, ruleLink, art } from './ui.ts'
import { bindMap, drawMap, endMeasure, mapData, mapTool, preview } from './map.ts'
import { top, sidebar } from './panels.ts'
import { modal, show, open } from './dialogs.ts'

let v: View, b: Board, pick: Action | undefined
let selected = '',
  mode = '',
  auto = false,
  busy = false,
  review = false
let timer: number
function choose(id?: string) {
  const list = v.actions.filter((a) => a.unit)
  selected =
    id ??
    list.find((a) => a.mandatory)?.unit ??
    list.find((a) => a.unit === selected)?.unit ??
    list.find((a) => a.unit === 'US.A.1.2')?.unit ??
    list[0]?.unit ??
    ''
  mode = list.find((a) => a.unit === selected)?.kind ?? ''
  pick = undefined
}
function render() {
  top(v)
  drawMap(v, selected, mode, pick)
  sidebar(v, selected, mode, auto, review, pick)
  icons()
}
function pause() {
  window.clearTimeout(timer)
  auto = false
}
function schedule() {
  clearTimeout(timer)
  if (auto && !v.result) timer = window.setTimeout(() => run(() => submit('auto')), 740)
}
async function run(task: () => Promise<unknown>) {
  if (busy) return
  busy = true
  try {
    await task()
  } catch (e) {
    pause()
    pauseBattle()
    toast(e instanceof Error ? e.message : '无法加载对局')
    if (v) render()
  } finally {
    busy = false
  }
}
async function load(game: View) {
  pause()
  if (!$('#tabletop').hidden) leaveTable()
  modal.close()
  b = await api<Board>('board?mission=' + game.mission.id)
  mapData(b)
  mapTool('center')
  endMeasure()
  v = game
  review = false
  selected = ''
  const recent = JSON.parse(localStorage.getItem('lhy-recent') ?? '[]') as string[]
  localStorage.setItem('lhy-recent', JSON.stringify([...new Set([v.id, ...recent])].slice(0, 15)))
  history.replaceState(null, '', '#' + v.id)
  choose()
  render()
}
async function submit(action: string) {
  if (review || v.result) return
  endMeasure()
  const old = v
  v = await api<View>('play?id=' + v.id, { seq: v.length, actor: v.actor, action })
  if (v.actor !== old.actor || v.turn !== old.turn) selected = ''
  if (v.result) pause()
  choose()
  render()
  schedule()
}
async function seek(step: number, readonly = true) {
  pause()
  endMeasure()
  modal.close()
  v = await api<View>('view?id=' + v.id + (readonly ? '&step=' + Math.min(v.length, Math.max(step, 0)) : ''))
  review = readonly
  if (review) {
    selected = ''
    pick = undefined
    mode = ''
  } else choose()
  render()
}
function inspectCell(h: string) {
  document.querySelector('#trainingStack')?.remove()
  const anchor = document.querySelector('#grid [data-cell="' + h + '"] polygon')
  if (!anchor) return
  const card = document.createElement('aside')
  card.id = 'trainingStack'
  card.innerHTML =
    '<header>' +
    h +
    '<button>关闭 ×</button></header>' +
    v.units
      .filter((u) => u.hex === h)
      .map((u) => (u.image ? '<img width="48" src="' + art(u) + '" alt="' + u.name + '">' : ''))
      .join('') +
    hexMarks(v, h)
  document.body.append(card)
  const r = anchor.getBoundingClientRect()
  card.style.left = Math.max(6, Math.min(innerWidth - card.offsetWidth - 6, r.right + 5)) + 'px'
  card.style.top = Math.max(6, Math.min(innerHeight - card.offsetHeight - 6, r.top)) + 'px'
  card.querySelector('header button')!.addEventListener('click', (e) => {
    e.stopPropagation()
    card.remove()
  })
}
document.addEventListener('pointerdown', (e) => {
  if (!(e.target as Element).closest('#trainingStack')) document.querySelector('#trainingStack')?.remove()
})
function target(h: string) {
  return v.actions.find((a) => a.unit === selected && a.kind === mode && a.hex === h)
}
bindMap(
  () => v,
  (h, id) => {
    if (busy || !v) return
    const inspect = () => inspectCell(h)
    const occupied = v.units.some((t) => t.hex === h) || v.placements.some((p) => p.hex === h)
    if (review || v.result) {
      if (occupied) inspect()
      return
    }
    if (auto) {
      pause()
      render()
      if (occupied) inspect()
      return
    }
    const a = target(h)
    if (id && v.actions.some((x) => x.unit === id) && id !== selected) choose(id)
    else if (a) pick = a
    else {
      const pieces = v.units.filter((t) => t.hex === h)
      const own = pieces.find((t) => v.actions.some((x) => x.unit === t.id))
      if (pieces.length > 1 && pieces.some((t) => t.id === selected)) return inspect()
      if (
        id &&
        id !== selected &&
        !v.actions.some((x) => x.unit === id) &&
        pieces.find((u) => u.id === id)?.side === v.actor
      )
        return inspect()
      if (own) choose(own.id)
      else if (id || pieces.length) {
        if (!v.actions.some((x) => x.unit)) return inspect()
        if (pieces[0].side !== v.actor) {
          const fire = v.actions.find((x) => x.unit === selected && x.hex === h && x.kind === 'fire')
          if (fire) {
            mode = 'fire'
            pick = fire
          } else {
            const reason = v.deniedShots.find((x) => x.unit === selected && x.hex === h)
            if (!reason) return inspect()
            const from = v.units.find((x) => x.id === selected)!.hex
            return open(
              `无法射击 · ${from} → ${reason.hex}`,
              `<p>${reason.reason} ${ruleLink(reason.ref, '查看 § ' + reason.ref)}</p>`,
            )
          }
        } else choose(id ?? pieces[0].id)
      } else if (occupied) return inspect()
      else if (pick) pick = undefined
      else return toast('请选择可行动单位或高亮目标格')
    }
    render()
    if (v.units.some((u) => u.hex === h)) inspectCell(h)
  },
  (h) => {
    if (!auto && !pick)
      preview(
        v.units.find((t) => t.id === selected),
        target(h),
      )
  },
)
async function click(el: HTMLElement) {
  const { do: cmd, mission, action, piece, load: id, mode: kind } = el.dataset
  if (cmd && !$('#tabletop').hidden) pauseBattle()
  if (cmd === 'close') return modal.close()
  if (!v) return
  if (cmd === 'auto') {
    if (auto) {
      pause()
      render()
    } else {
      auto = true
      await submit('auto')
    }
    return
  }
  if (auto) {
    pause()
    render()
  }
  if (cmd === 'scenarios') return scenarioDatabase(el.dataset.scenario)
  if (el.dataset.startTable || el.dataset.aiTable)
    return loadTable(
      await api<TableView>('table/new', {
        mission: el.dataset.startTable ?? el.dataset.aiTable,
        ai: el.dataset.ai,
      }),
    )
  if (el.dataset.table) return loadTable(await api<TableView>('table/view?id=' + el.dataset.table))
  if (el.dataset.exitTable) {
    leaveTable()
    history.replaceState(null, '', '#' + v.id)
    return
  }
  if (cmd === 'inspectMarks') {
    if (!$('#tabletop').hidden) return tableClick(el)
    return inspectCell(el.dataset.hex!)
  }
  if ((el.closest('#tabletop') && !cmd) || el.dataset.tb) return tableClick(el)
  if (mission) return loadTable(await api<TableView>('table/new', { mission }))
  if (id) return load(await api<View>('view?id=' + id))
  if (cmd === 'help' || el.dataset.ref) return book(v, el.dataset.ref)
  if (cmd === 'maps') return mapDatabase(Number(el.dataset.sectorId) || b.sector)
  if (cmd === 'marks') return markDatabase(el.dataset.face)
  if (cmd === 'database') return database(el.dataset.face)
  if (el.dataset.weapon) return fireTrial(el.dataset.weapon, el.dataset.fire === 'small')
  if (cmd === 'trials') return trials()
  if (el.dataset.trial) return trials(el.dataset.trial as Parameters<typeof trials>[0])
  if (cmd === 'import') return $('#input').click()
  if (action || cmd === 'once') return submit(action ?? 'auto')
  if (cmd === 'live') return seek(v.length, false)
  if (cmd === 'replay') return seek(0)
  if (cmd === 'prev' || cmd === 'next') return seek(v.step + (cmd === 'prev' ? -1 : 1))
  if (piece) {
    modal.close()
    choose(piece)
    render()
    return
  }
  if (kind) {
    mode = kind
    pick = kind === 'recover' ? v.actions.find((a) => a.unit === selected && a.kind === kind) : undefined
    endMeasure()
    render()
    return
  }
  if (cmd === 'cancel') {
    pick = undefined
    render()
    return
  }
  if (!cmd) return
  if (['labels', 'los', 'plus', 'minus', 'center'].includes(cmd)) {
    mapTool(cmd)
    if (cmd === 'labels') render()
    return
  }
  return show(cmd, v, b)
}
document.addEventListener('click', (e) => {
  const button = (e.target as Element).closest<HTMLButtonElement>('button,#tbArt [data-loc]')
  if (button && !button.disabled) void run(() => click(button))
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') document.querySelector('#trainingStack')?.remove()
  if (e.key === 'Escape' && !modal.open && v && $('#tabletop').hidden) {
    pause()
    endMeasure()
    pick = undefined
    render()
  }
})
document.addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement
  if (el.id === 'slider') void run(() => seek(+el.value))
  if (el.id === 'input' && el.files?.[0]) {
    const file = el.files[0]
    el.value = ''
    void run(async () => {
      if (file.size > 300000) throw Error('存档文件过大')
      const data = JSON.parse(await file.text())
      if (data.version === 'table-1' || data.version === 'table-2')
        return loadTable(await api<TableView>('table/import', data))
      await load(await api<View>('import', data))
    })
  }
})
icons()
void run(async () => {
  const saves = new Set(await api<string[]>('saves'))
  const recent = JSON.parse(localStorage.getItem('lhy-recent') ?? '[]') as string[]
  localStorage.setItem('lhy-recent', JSON.stringify(recent.filter((id) => saves.has(id))))
  localStorage.setItem('lhy-tables', JSON.stringify(recentTables().filter((t) => saves.has('table-' + t.id))))
  if (!saves.has('table-' + localStorage.getItem('lhy-current-table')))
    localStorage.removeItem('lhy-current-table')
  const requested = location.hash.slice(1)
  const hash = /^(table-)?[0-9a-f-]{36}$/.test(requested) && !saves.has(requested) ? '' : requested
  if (!hash) {
    const automatic = await api<ReturnType<typeof recentTables>>('automatic')
    const ids = new Set(automatic.map((x) => x.id))
    localStorage.setItem(
      'lhy-tables',
      JSON.stringify([...automatic, ...recentTables().filter((t) => !ids.has(t.id))]),
    )
    if (automatic.length) localStorage.setItem('lhy-current-table', automatic[0].id)
    else localStorage.removeItem('lhy-current-table')
  }
  const table = hash.startsWith('table-')
    ? hash.slice(6)
    : !hash
      ? localStorage.getItem('lhy-current-table')
      : null
  const id = (!table && hash) || JSON.parse(localStorage.getItem('lhy-recent') ?? '[]')[0]
  if (id && /^[0-9a-f-]{36}$/.test(id)) {
    try {
      await load(await api<View>('view?id=' + id))
    } catch {
      toast('未找到上次对局，已开启新教学任务')
    }
  }
  if (!v) await load(await api<View>('new', { mission: 'T01' }))
  if (/^(T0[1-5]|M01|M08|M44)$/.test(hash) || (!hash && !table))
    return loadTable(await api<TableView>('table/new', { mission: hash || 'T01' }))
  if (table && /^[0-9a-f-]{36}$/.test(table)) {
    try {
      await loadTable(await api<TableView>('table/view?id=' + table))
    } catch {
      localStorage.removeItem('lhy-current-table')
      toast('无法恢复上次剧本，已进入自动裁判练习')
      return loadTable(await api<TableView>('table/new', { mission: 'T01' }))
    }
  }
})
