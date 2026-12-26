import type { MapInfo } from '../../packages/content/maps.ts'
import { $, api, pad } from './ui.ts'
import { open, modal } from './dialogs.ts'
import { scenarios } from './scenarios.ts'
import { shape } from './map.ts'

type Cell = MapInfo['cells'][number]
let maps: MapInfo[] = []
const layers: [string, (c: Cell) => boolean][] = [
  ['全部地形', () => true],
  ['建筑', (c) => c.ground === 'wood' || c.ground === 'stone'],
  ['石砌建筑', (c) => c.ground === 'stone'],
  ['木制建筑', (c) => c.ground === 'wood'],
  ['附有小屋', (c) => c.hut],
  ['森林', (c) => c.ground === 'forest'],
  ['茂密森林', (c) => c.ground === 'dense'],
  ['道路', (c) => !!c.roads.length],
  ['小径', (c) => !!c.trails.length],
  ['掩蔽道路', (c) => !!c.coveredRoad],
  ['林木线', (c) => !!c.treeLines?.length],
  ['墙边', (c) => !!c.walls.length],
  ['开阔地', (c) => c.ground === 'field'],
  ['边界半格', (c) => c.half],
]
export async function mapDatabase(sector: number) {
  const library = await scenarios()
  if (!maps.length) maps = await api<MapInfo[]>('maps')
  open(
    '地图数据库 · Europe 5.0.2',
    `
    <div class="tabs"><button data-do="catalog">分区原图</button><button data-do="cards">任务卡</button><button data-do="maps" class="chosen">地图数据库</button><button data-do="database">单位数据库</button><button data-do="marks">标记数据库</button><button data-do="scenarios">剧本数据库</button></div>
    <div class="atlasBar">
      ${maps.map((m) => `<button data-sector="${m.sector}">地图 ${pad(m.sector)}</button>`).join('')}
      <select id="atlasLayer" aria-label="筛选地形"></select>
      <input id="atlasSearch" aria-label="定位格号" type="search" maxlength="4" placeholder="输入格号">
      <label><input id="atlasLabels" type="checkbox">格号</label>
      <a id="atlasArt" target="_blank" rel="noopener">查看原图 ↗</a>
    </div>
    <div class="atlasBody">
      <div><svg id="atlas" viewBox="0 0 2952 1968" aria-label="点击六角格查看地形"><image width="2952" height="1968"/><g></g></svg>
      <div class="atlasFoot"><span id="atlasCount" aria-live="polite"></span><span id="atlasSize"></span></div></div>
      <div class="atlasSide"><div id="atlasInfo" aria-live="polite"></div><div id="atlasMission"></div></div>
    </div>`,
    true,
  )
  modal.classList.add('atlasDialog')
  modal.scrollTop = 0
  const layer = $<HTMLSelectElement>('#atlasLayer'),
    search = $<HTMLInputElement>('#atlasSearch'),
    labels = $<HTMLInputElement>('#atlasLabels')
  let map: MapInfo, selected: Cell | undefined
  function draw() {
    const query = search.value.trim().toUpperCase()
    const match = layers[layer.selectedIndex][1]
    const results = map.cells.filter((c) => match(c) && (!query || c.h === query))
    if (!selected || !results.includes(selected)) selected = results[0]
    const filter = !!query || layer.selectedIndex > 0
    $('#atlasCount').textContent = filter ? '匹配 ' + results.length + ' 格' : '点击地图查看格内地形与相邻格'
    $('#atlas g').innerHTML = map.cells
      .map((c) => {
        const current = c === selected
        const cls = current ? 'active' : filter ? (results.includes(c) ? 'matched' : 'dim') : ''
        const dx = c.x === 0 ? 54 : c.x === 26 ? -54 : 0,
          dy = c.y === 0 ? 60 : c.y === 10 ? -36 : 13
        return `<g transform="translate(${(c.x * map.width) / 26} ${(c.y * map.height) / 10})" data-hex="${c.h}" class="${cls}">
        <title>${c.h} · ${c.name}</title><polygon points="${shape}"/>
        ${current || labels.checked ? `<text x="${dx}" y="${dy}">${c.h}</text>` : ''}</g>`
      })
      .join('')
    const c = selected
    const row = (title: string, items: string[]) =>
      items.length
        ? `<div class="atlasRow"><small>${title}</small><div>${items.map((h) => `<button data-hex="${h}">${h}</button>`).join('')}</div></div>`
        : ''
    $('#atlasInfo').innerHTML = c
      ? `
    <h3><b>${c.h}</b> ${c.name}${c.hut ? ' · 小屋' : ''}</h3>
    <small>${c.half ? '边界半格' : '完整格'}　${c.coveredRoad ? '掩蔽道路' : '地面高度 ' + c.level}　${c.cover ? '有掩护' : '无地形掩护'}</small>
    <div class="atlasStats"><div>步兵 MP<b>${c.mp}</b></div><div>射击 TEM<b>${c.tem}</b></div><div>视线<b>${c.coveredRoad && c.block ? '沿路可见' : c.block ? '遮挡' : '通透'}</b></div></div>
    ${row('道路', c.roads)}${row('小径', c.trails)}${row('石墙', c.walls)}${row('林木线', c.treeLines ?? [])}${row('相邻格', c.neighbors)}
    <small>${map.treeLines?.length ? '林木线按格边判定。沿直通的掩蔽道路穿格射击时，轻武器射程上限为 2 格。' : '建筑按整格遮挡。墙边掩护取决于射击方向。'}</small>`
      : '<p>没有匹配的格子。请检查格号或更换地形筛选。</p>'
  }
  function choose(m: MapInfo) {
    map = m
    const related = library.filter((t) => t.layout.some((tile) => tile.sector === map.sector))
    const mission = related.find((t) => t.training)
    modal
      .querySelectorAll<HTMLButtonElement>('[data-sector]')
      .forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.sector) === m.sector)))
    $('#atlas image').setAttribute('href', m.src)
    $('#atlasArt').setAttribute('href', m.src)
    $('#atlasSize').textContent =
      m.cells.length + ' 格 · 含 ' + m.cells.filter((c) => c.half).length + ' 个半格'
    layer.innerHTML = layers
      .map(([label, p]) => `<option>${label} · ${m.cells.filter(p).length}</option>`)
      .join('')
    search.value = ''
    selected = m.cells.find((c) => mission?.training?.targets.includes(c.h))
    const links = related
      .map(
        (t) =>
          `<button class="rule-link" data-do="scenarios" data-scenario="${t.id}">${t.training ? '练习详情与人机对战' : '剧本 ' + t.number + ' · ' + t.name} →</button>`,
      )
      .join('')
    if (!mission?.training) {
      $('#atlasMission').innerHTML = links
      draw()
      return
    }
    $('#atlasMission').innerHTML = `<small>自编教学 · ${mission.id} · ${mission.training.limit} 分钟</small>
    <h3>${mission.name}</h3><p>${mission.objective.text}</p>
    <button class="commit" data-mission="${mission.id}">在地图 ${pad(m.sector)} 新建推演</button>${links}`
    draw()
  }
  for (const button of modal.querySelectorAll<HTMLButtonElement>('[data-sector]'))
    button.onclick = () => choose(maps.find((m) => m.sector === Number(button.dataset.sector))!)
  for (const region of [$('#atlas'), $('#atlasInfo')]) {
    region.onclick = (e) => {
      const h = (e.target as Element).closest('[data-hex]')?.getAttribute('data-hex')
      if (!h) return
      selected = map.cells.find((c) => c.h === h)
      search.value = ''
      if (selected && !layers[layer.selectedIndex][1](selected)) layer.selectedIndex = 0
      draw()
    }
  }
  layer.onchange = () => {
    search.value = ''
    draw()
  }
  search.oninput = draw
  labels.onchange = draw
  choose(maps.find((m) => m.sector === sector) ?? maps[0])
}
