import type { Counter, UnitFace } from '../../packages/content/units.ts'
import { api, $ } from './ui.ts'
import { open, modal } from './dialogs.ts'
import { trials } from './trials.ts'

const armies = { US: '美军', GE: '德军', BR: '英军', SU: '苏军' }
let units: Counter[] = []
const filters = { search: '', army: '', kind: '', ability: '', side: 'front', page: 0 }
const pageSize = 24
function card(u: Counter, f: UnitFace) {
  const at = f.atv === null ? '无反坦克值' : 'ATV ' + f.atv + (f.star ? '*' : '') + ' / ' + f.atRange + ' 格'
  const fields = [
    '突击 ' + f.assault,
    f.commandRange !== undefined ? '指挥范围 ' + f.commandRange + ' 格' : '',
    f.quality !== null ? '素质 ' + f.quality : '',
    f.sav !== null ? 'SAV ' + f.sav + (f.star ? '*' : '') + ' / ' + f.range + ' 格' : '',
    f.armor !== null ? '装甲 ' + f.armor + (f.aev !== null ? ' / ' + f.aev : '') : '',
  ]
  return `<article>
 <a href="/assets/counter/${f.file}" title="查看原图 · ${f.file}" target="_blank" rel="noopener"><img src="/assets/counter/${f.file}" alt="${f.file}"></a>
 <div><small>${armies[u.army]}${u.guards ? ' · 近卫军' : ''} · ${u.kind}${u.dummy ? ' · 伪装' : ''}</small>
 <strong>${u.model || u.id}</strong>${u.model ? '<small>' + u.id + '</small>' : ''}
 <div>${fields.filter(Boolean).join(' · ')}</div>
 <div>${at}</div>
 ${u.dummy ? '伪装单位 · 禁止射击' : !f.canAntiTank ? '不能反坦克' : f.star ? '特殊武器 · 单独裁定' : `<button class="rule-link" data-weapon="${f.file}">反坦克试算 →</button>`}
 ${!u.dummy && f.sav !== null && !f.star ? `<button class="rule-link" data-weapon="${f.file}" data-fire="small">轻武器试算 →</button>` : ''}
 </div></article>`
}
export function fireTrial(file: string, small: boolean) {
  const f = units.flatMap((u) => [u.front, u.back]).find((face) => face?.file === file)
  if (f && !f.star) trials(small ? 'small' : 'armor', f)
}
export async function database(file?: string) {
  if (file)
    Object.assign(filters, {
      search: file,
      side: file.endsWith('_B.png') ? 'back' : 'front',
      army: '',
      kind: '',
      ability: '',
      page: 0,
    })
  if (!units.length) units = await api<Counter[]>('units')
  const select = (key: keyof typeof filters, options: Record<string, string>) =>
    `<select name="${key}" aria-label="${Object.values(options)[0]}">${Object.entries(options)
      .map(([v, label]) => `<option value="${v}" ${filters[key] === v ? 'selected' : ''}>${label}</option>`)
      .join('')}</select>`
  open(
    '单位数据库 · Europe 5.0.2',
    `
 <div class="tabs"><button data-do="catalog">分区原图</button><button data-do="cards">任务卡</button><button data-do="maps">地图数据库</button><button class="chosen" data-do="database">单位数据库</button><button data-do="marks">标记数据库</button><button data-do="scenarios">剧本数据库</button></div>
 <form id="unitFilters">
 <input name="search" aria-label="搜索单位" placeholder="编号、型号、军官姓名" type="search">
 ${select('army', { '': '全部阵营', ...armies })}
 ${select('kind', { '': '全部兵种', ...Object.fromEntries(units.map((u) => [u.kind, u.kind])) })}
 ${select('side', { front: '正面 / 单面', back: '背面' })}
 ${select('ability', { '': '全部能力', yes: '可反坦克', no: '不能反坦克', dummy: '伪装单位' })}
 </form>
 <p>白圈表示伪装。射程与火力按当前算面显示，反坦克值为 0 仍可射击。装甲按正面 / 侧后列出。</p>
 <div id="unitPages"></div><section id="unitList"></section>`,
    true,
  )
  const form = $<HTMLFormElement>('#unitFilters')
  const search = form.querySelector('input')!
  search.value = filters.search
  form.onsubmit = (e) => e.preventDefault()
  function draw() {
    const q = filters.search.trim().toLowerCase()
    const list = units.flatMap((u) => {
      const f = filters.side === 'back' ? u.back : u.front
      if (!f || (filters.army && filters.army !== u.army) || (filters.kind && filters.kind !== u.kind))
        return []
      if (
        (filters.ability === 'dummy' && !u.dummy) ||
        (filters.ability === 'yes' && !f.canAntiTank) ||
        (filters.ability === 'no' && f.canAntiTank)
      )
        return []
      if (
        ![u.id, u.model, u.kind, armies[u.army], u.guards ? '苏联近卫军' : '', f.file]
          .join(' ')
          .toLowerCase()
          .includes(q)
      )
        return []
      return [{ u, f }]
    })
    const start = filters.page * pageSize
    $('#unitPages').innerHTML =
      `<span aria-live="polite">${list.length} / ${units.length} 条</span><button id="unitPrev" ${!start ? 'disabled' : ''}>上一页</button> ${filters.page + 1} / ${Math.max(1, Math.ceil(list.length / pageSize))} <button id="unitNext" ${start + pageSize >= list.length ? 'disabled' : ''}>下一页</button>`
    $('#unitPrev').onclick = () => {
      filters.page--
      draw()
    }
    $('#unitNext').onclick = () => {
      filters.page++
      draw()
    }
    $('#unitList').innerHTML =
      list
        .slice(start, start + pageSize)
        .map(({ u, f }) => card(u, f))
        .join('') || '<p>没有匹配的算面，请调整筛选条件。</p>'
    modal.scrollTop = 0
  }
  form.oninput = () => {
    Object.assign(filters, Object.fromEntries(new FormData(form)), { page: 0 })
    draw()
  }
  draw()
}
