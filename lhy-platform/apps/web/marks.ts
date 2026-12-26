import type { Mark } from '../../packages/content/marks.ts'
import { $, api, ruleLink } from './ui.ts'
import { open, modal } from './dialogs.ts'

const armies: Record<string, string> = { common: '通用', US: '美军', GE: '德军', BR: '英军', SU: '苏军' }
let marks: Mark[] = []
const initial = { search: '', army: '', category: '', face: '' }
const filters = { ...initial }
let page = 0
const size = 18
function card(m: Mark) {
  const captions =
    m.kind === 'FO' ? ['初始', '最终'] : m.kind === 'Motion' ? ['移动中', '停车中'] : ['突击', '突击箭头']
  const face = (file: string, i: number) =>
    `<a href="/assets/mark/${file}" target="_blank" rel="noopener" title="${file}"><img src="/assets/mark/${file}" alt="${file}">${m.back ? captions[i] : '原图 ↗'}</a>`
  return `<article><div class="faces">${face(m.front, 0)}${m.back ? face(m.back, 1) : ''}</div>
 <div><small>${[armies[m.army], m.branch, m.category].filter(Boolean).join(' · ')}</small><strong>${m.label}</strong><small>${m.id}</small>
 ${m.rule ? ruleLink(m.rule, '§ ' + m.rule) : ''}</div></article>`
}
export async function markDatabase(file?: string) {
  if (!marks.length) marks = await api<Mark[]>('marks')
  if (file) {
    Object.assign(filters, initial, { search: file })
    page = 0
  }
  const options = (items: Record<string, string>) =>
    Object.entries(items)
      .map(([key, value]) => `<option value="${key}">${value}</option>`)
      .join('')
  open(
    '标记数据库 · Europe 5.0.2',
    `
 <div class="tabs"><button data-do="catalog">分区原图</button><button data-do="cards">任务卡</button><button data-do="maps">地图数据库</button><button data-do="database">单位数据库</button><button class="chosen" data-do="marks">标记数据库</button><button data-do="scenarios">剧本数据库</button></div>
 <form id="markFilters"><input type="search" name="search" aria-label="搜索标记" placeholder="名称、文件名、口径或修正值">
 <select name="army" aria-label="标记阵营"><option value="">全部阵营</option>${options(armies)}</select>
 <select name="category" aria-label="标记类别"><option value="">全部类别</option>${options(Object.fromEntries(marks.map((m) => [m.category, m.category])))}</select>
 <select name="face" aria-label="标记面数"><option value="">全部面数</option><option value="single">单面</option><option value="double">双面</option></select>
 <button type="reset" class="rule-link">重置</button></form>
 <p>双面标记并列显示，点击可查看原图。反坦克修正中的 E 表示侧击。</p>
 <div id="markPages"></div><section id="markList"></section>`,
    true,
  )
  const form = $<HTMLFormElement>('#markFilters')
  for (const [k, v] of Object.entries(filters)) (form.elements.namedItem(k) as HTMLInputElement).value = v
  function draw() {
    const terms = filters.search.trim().toLowerCase().split(/\s+/)
    const list = marks.filter((m) => {
      if (
        (filters.army && filters.army !== m.army) ||
        (filters.category && filters.category !== m.category) ||
        (filters.face && filters.face !== (m.back ? 'double' : 'single'))
      )
        return false
      const text = [armies[m.army], m.branch, m.category, m.label, m.kind, m.front, m.back, m.rule]
        .join(' ')
        .toLowerCase()
      return terms.every((t) => text.includes(t))
    })
    const start = page * size
    $('#markPages').innerHTML =
      `<span aria-live="polite">${list.length} / ${marks.length} 条 · ${list.length + list.filter((m) => m.back).length} 张图</span><button id="markPrev" ${page ? '' : 'disabled'}>上一页</button> ${page + 1} / ${Math.max(1, Math.ceil(list.length / size))} <button id="markNext" ${start + size >= list.length ? 'disabled' : ''}>下一页</button>`
    $('#markPrev').onclick = () => {
      page--
      draw()
    }
    $('#markNext').onclick = () => {
      page++
      draw()
    }
    $('#markList').innerHTML =
      list
        .slice(start, start + size)
        .map(card)
        .join('') || '<p>未找到匹配标记，请调整筛选条件。</p>'
    modal.scrollTop = 0
  }
  form.onsubmit = (e) => e.preventDefault()
  form.onreset = () => {
    Object.assign(filters, initial)
    page = 0
    draw()
  }
  form.oninput = () => {
    Object.assign(filters, Object.fromEntries(new FormData(form)))
    page = 0
    draw()
  }
  draw()
}
