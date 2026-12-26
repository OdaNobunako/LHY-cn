import { markArt } from './placements.ts'
import type { Scenario, Token } from '../../packages/content/scenarios.ts'
import type { TableView } from '../../packages/platform/table.ts'
import type { Side } from '../../packages/rules/model.ts'
import { $, api, badge, icon, names, pad, signed, ruleLink } from './ui.ts'
import { open, modal } from './dialogs.ts'
import { shape } from './map.ts'

const edge = { north: '北', south: '南', west: '西', east: '东' }
const color = { US: '#c7ef84', GE: '#92cffa' }
let data: Scenario[] = []
export async function scenarios() {
  if (!data.length) data = await api<Scenario[]>('missions?all=1')
  return data
}
export function recentTables() {
  const list = JSON.parse(localStorage.getItem('lhy-tables') ?? '[]') as {
    id: string
    mission: string
    label: string
  }[]
  return list.filter((t) => /^[0-9a-f-]{36}$/.test(t.id))
}
export const sideOrder = (m: Scenario): Side[] => (m.firstSetup === 'US' ? ['US', 'GE'] : ['GE', 'US'])
export const team = (m: Scenario, s: Side) =>
  (m.training?.soviet || m.forces.US.nationality === 'SU') && s === 'US' ? '苏军' : names[s]
export const flag = (m: Scenario, s: Side) =>
  (m.training?.soviet || m.forces.US.nationality === 'SU') && s === 'US'
    ? '<span class="insignia SU">★</span>'
    : badge(s)
export const fbe = (m: Scenario, side: Side) =>
  flag(m, side) + ' ' + team(m, side) + ' · ' + edge[m.forces[side].fbe] + '侧友方边'
export function goal(m: Scenario) {
  const v = m.victory
  if (m.training) return `<p>${m.objective.text}</p>`
  return `<div class="scVictory"><b style="color:${color[m.attacker]}">0–${v.attackerMax}　${team(m, m.attacker)}胜</b><b>${v.attackerMax + 1}–${v.defenderMin - 1}　平局</b><b style="color:${color[m.firstSetup]}">${v.defenderMin}+　${team(m, m.firstSetup)}胜</b></div>`
}
function tokenArt(units: Token[], picked: string, ready: Set<string>, dim: boolean) {
  if (!units.length) return ''
  const u =
    units.find((t) => t.id === picked) ??
    units.findLast((t) => ready.has(t.id)) ??
    units.findLast((t) => t.kind !== '隐匿') ??
    units.at(-1)!
  const shade = dim && !ready.has(u.id) ? 'filter:brightness(.44)' : ''
  if (u.kind === '隐匿')
    return `<rect x="-87" y="-87" width="174" height="174" rx="13" fill="#192323" /><image style="${shade}" x="-81" y="-81" width="162" height="162" href="/assets/mark/${u.file}"/>${units.length > 1 ? '<text y="-64" class="scTag">×' + units.length + '</text>' : ''}`
  const tag = [
    u.hidden ? '隐' : u.concealed ? '匿' : '',
    u.fault
      ? '故障'
      : u.broken
        ? '乱'
        : u.regroup
          ? '组'
          : u.heroic
            ? '勇'
            : u.moving
              ? '动'
              : u.spent
                ? '✓'
                : '',
    u.loss ? '−1' : '',
    units.length > 1 ? '×' + units.length : '',
  ]
    .filter(Boolean)
    .join(' ')
  return `<rect x="-87" y="-87" width="174" height="174" rx="13" fill="#192323" />
  <image style="${shade}" x="-78" y="-78" width="156" height="156" href="/assets/counter/${u.flipped ? u.back : u.file}"/>
  ${tag ? `<text y="-64" class="scTag">${tag}</text>` : ''}`
}
export function boardArt(
  m: Scenario,
  zones: boolean,
  labels: boolean,
  v?: TableView,
  picked = '',
  focus = '',
  highlights = new Map<string, string>(),
  ready = new Set<string>(),
  command = new Set<string>(),
) {
  const b = m.board,
    pad = v ? 115 : 0
  const tiles = b.tiles
    .map(
      (t) =>
        `<image href="${t.src}" width="${t.w}" height="${t.h}" transform="matrix(${t.matrix.join(' ')})"/>`,
    )
    .join('')
  const pieces: string[] = []
  const cells = b.cells
    .map((c) => {
      const zone = zones && c.zone && (!v || c.zone === v.seat) ? c.zone : null
      const side = v?.score.control[c.key]
      const objective = c.church || c.points
      const x = Math.max(50, Math.min(b.width - 50, c.x)) - c.x
      const y = Math.max(48, Math.min(b.height - 48, c.y)) - c.y
      const at = `translate(${c.x} ${c.y})`
      const stack = v?.units.filter((u) => u.hex === c.key) ?? []
      if (stack.length)
        pieces.push(
          `<g transform="${at}">${tokenArt(stack, picked, ready, !!v?.auto && !v.setup && !v.result)}</g>`,
        )
      const light = highlights.get(c.key)
      const badges = markArt(
        v?.placements.filter(
          (p) =>
            p.hex === c.key &&
            !(p.kind === 'Concealment' && stack.some((t) => t.kind === '隐匿' && t.id === p.unit)),
        ) ?? [],
        picked,
      )
      if (badges) pieces.push(`<g transform="${at}">${badges}</g>`)
      const inRange = command.has(c.key)
      const stroke =
        light || (focus === c.key ? '#fff' : objective ? '#ffe294' : zone ? color[zone] : '#14210f55')
      const fill = light
        ? light + '42'
        : inRange
          ? '#71ccff55'
          : c.excluded
            ? 'url(#outOfPlay)'
            : zone
              ? color[zone] + '50'
              : zones
                ? '#0b130f66'
                : 'transparent'
      return `<g transform="${at}" data-loc="${c.key}" class="${c.excluded ? 'scOut' : ''}">
    <title>${c.aliases.join(' / ')} · ${c.excluded ? '不可用' : c.name}${objective && m.objective.type === 'clearVillage' ? ' · 村庄' : ''}${c.zone ? ' · ' + team(m, c.zone) + (m.forces[c.zone].deployment.mode === 'setup' ? '部署' : '入场') : ''}${stack.map((u) => ' · ' + u.id).join('')}</title>
    <polygon points="${shape}" transform="rotate(${b.flat ? 90 : 0})" fill="${fill}" stroke="${stroke}" stroke-width="${light || focus === c.key ? 14 : objective ? 10 : zone ? 5 : 2}"/>
    ${inRange ? '<circle class="commandDot" cx="-70" cy="-54" r="14" fill="#93e7ff" stroke="#10345b" stroke-width="4"/>' : ''}
    ${objective && m.objective.type !== 'clearVillage' ? `<circle r="62" fill="#1c281f" stroke="#ffdb83" stroke-width="8"/><text y="24" style="fill:${side ? color[side] : '#ffe49d'}">${m.training ? '⚑' : c.church ? '✝' : m.objective.type === 'buildingPoints' ? '1' : '木'}</text>` : ''}
    ${labels ? `<text class="scCoord" x="${x}" y="${objective ? 94 : y + 15}">${c.key.split(':')[1]}</text>` : ''}</g>`
    })
    .join('')
  for (const arrow of v?.auto?.arrows ?? []) {
    const c = b.cells.find((c) => c.key === arrow.hex)!,
      t = b.cells.find((c) => c.key === arrow.target)!
    const angle = (Math.atan2(t.y - c.y, t.x - c.x) * 180) / Math.PI + 90
    pieces.push(
      `<g class="assault-mark" transform="translate(${c.x} ${c.y}) rotate(${angle})"><image x="-47" y="-112" width="94" height="94" href="/assets/mark/${arrow.file}"/></g>`,
    )
  }
  for (const mark of v?.assaultMarkers ?? []) {
    const c = b.cells.find((c) => c.key === mark.hex)!
    pieces.push(
      `<image class="assault-mark" aria-label="${team(m, mark.side)}突击 · ${mark.hex}" x="${c.x - 47}" y="${c.y - 112}" width="94" height="94" href="/assets/mark/${mark.file}"/>`,
    )
  }
  return `<svg class="scBoard" viewBox="${-pad} ${-pad} ${b.width + pad * 2} ${b.height + pad * 2}" aria-label="剧本 ${m.number} · 北朝上">
    <defs><pattern id="outOfPlay" patternUnits="userSpaceOnUse" width="36" height="36" patternTransform="rotate(45)"><rect width="36" height="36" fill="#142322a0"/><rect width="12" height="36" fill="#182621cc"/></pattern></defs>
    ${tiles}${cells}<g pointer-events="none">${pieces.join('')}</g></svg>`
}

function force(m: Scenario, side: Side) {
  const f = m.forces[side]
  return `<section class="scForce"><div>${flag(m, side)} <b>${team(m, side)} · ${side === m.attacker ? '进攻' : '防守'}</b><span>${f.steps} 步</span><span>伤亡差上限 ${f.cdl}</span><span>主动权 ${signed(f.initiative)}</span>${f.coordination ? `<span>协同 ${signed(f.coordination)}</span>` : ''}</div>
  <p>${f.description}</p><div class="scOrder">${f.deployment.text}</div>
  </section>`
}
export async function scenarioDatabase(id = 'M01') {
  const all = await scenarios()
  const m = all.find((s) => s.id === id)!
  const sides = sideOrder(m)
  const north = m.training || m.forces.US.fbe === 'north' ? 'US' : 'GE'
  const south = north === 'US' ? 'GE' : 'US'
  const recent = recentTables().filter((t) => t.mission === id)
  open(
    '剧本数据库',
    `<div class="tabs"><button data-do="catalog">分区原图</button><button data-do="cards">任务卡</button><button data-do="maps">地图数据库</button><button data-do="database">单位数据库</button><button data-do="marks">标记数据库</button><button class="chosen" data-do="scenarios" data-scenario="${id}">剧本数据库</button></div>
  <div class="scPicker">${all.map((t) => `<button data-do="scenarios" data-scenario="${t.id}" aria-pressed="${t === m}"><strong>${t.training ? t.id : pad(t.number)}</strong><span>${t.name}<small>${t.title}</small></span></button>`).join('')}</div>
  <div class="scBrief">
  <div class="scAtlas">
  <div class="scEdge">${fbe(m, north)}<b>↑ 北</b></div>
  <div id="scPreview">${boardArt(m, true, false)}</div>
  <div class="scEdge">${fbe(m, south)}<button id="scZones" aria-pressed="true">部署区</button><button id="scLabels" aria-pressed="false">格号</button></div>
  <div class="scCaption">${m.layout.map((t, i) => (m.layout.length > 1 ? (i ? '南图 ' : '北图 ') : '') + t.sector + ' 号 · ' + (t.rotation ? '顺时针 ' + t.rotation + '°' : '正向')).join('　/　')}</div>
  <div id="scInspect">点击地图查看格号、地形和部署限制</div>
  </div>
  <div class="scText">
  <div class="scMeta">${m.date.replaceAll('-', '.')}　${m.location}${m.src ? `<a href="${m.src}" target="_blank" rel="noopener">原始剧本卡 ↗</a>` : ''}</div>
  <details><summary>战斗背景</summary><p>${m.background}</p></details>
  <h3>${m.objective.text}</h3>
  <p>${m.training ? '练习采用固定部署，时间与得分在回合结束时检查。' : `回合结束时，若达成目标、任一方伤亡差超限，或最终得分 ≥ ${m.victory.endScore}，剧本结束。伤亡差超限的一方直接落败。其余情况按时间加伤亡点数判定。`}${m.training?.soviet || m.forces.US.nationality === 'SU' || Object.values(m.forces).some((f) => f.nationality === 'SU' || f.nationality === 'JP') ? '苏军或日军伤亡较多时，每差 1 步计 1 分。进攻方多损加分，防守方多损扣分。其他国籍按普通伤亡表计分。' : ''}${ruleLink('21.2', '§21.2')}</p>
  ${m.training ? '' : goal(m)}
  <div class="scMeta">${m.training ? '预设部署' : team(m, m.firstSetup) + '先部署'}　·　${team(m, m.initial)}首回合掌握主动权</div>
  ${sides.map((s) => force(m, s)).join('')}
  <h3>剧本特殊规则</h3>
  <ol>${m.specialRules.map((t) => '<li>' + t + '</li>').join('')}</ol>
  <h3>人机对战</h3><div class="scActions">${sides.map((p) => `<button class="gold" data-ai-table="${id}" data-ai="${p === 'US' ? 'GE' : 'US'}">我方 · ${team(m, p)}${p === m.attacker ? '进攻' : '防守'}</button>`).join('')}</div><small>AI 自动操作对方。完局后按剧本和阵营在本机积累战绩，调整后续战术偏好。</small><h3>同机双人</h3>
  <div class="scActions"><button class="gold" data-start-table="${id}">${icon('plus')}新建剧本推演</button>${recent.length ? `<button data-table="${recent[0].id}">继续上局 →</button>` : ''}<button data-do="import">导入存档</button></div>
  <small>同机轮流操作 · 自动结算火力、突击、伤亡和胜负。可逐步推演或自动完成本回合。</small>
  ${recent.length ? `<details><summary>最近对局（${recent.length}）</summary>${recent.map((t) => `<button class="row" data-table="${t.id}">${id} · ${t.id.slice(0, 8)}<small>${t.label.replace(/[^0-9美苏德军第回合部署结束· ]/g, '')}</small></button>`).join('')}</details>` : ''}
  </div></div>`,
    true,
  )
  modal.classList.add('atlasDialog', 'scDialog')
  modal.scrollTop = 0
  let zones = true,
    labels = false
  function draw() {
    $('#scPreview').innerHTML = boardArt(m, zones, labels)
    $('#scZones').setAttribute('aria-pressed', String(zones))
    $('#scLabels').setAttribute('aria-pressed', String(labels))
  }
  $('#scZones').onclick = () => {
    zones = !zones
    draw()
  }
  $('#scLabels').onclick = () => {
    labels = !labels
    draw()
  }
  $('#scPreview').onclick = (e) => {
    const key = (e.target as Element).closest('[data-loc]')?.getAttribute('data-loc')
    const c = m.board.cells.find((c) => c.key === key)
    if (c)
      $('#scInspect').textContent = [
        c.aliases.join(' / '),
        c.name,
        c.coveredRoad ? '掩蔽道路' : '',
        c.treeLines.length ? '林木线' : '',
        c.excluded
          ? '不可用'
          : c.zone
            ? team(m, c.zone) + (m.forces[c.zone].deployment.mode === 'entry' ? '入场' : '部署')
            : '不可初始部署',
        !m.training && c.points && m.objective.type === 'buildingPoints' ? c.points + ' 点' : '',
      ]
        .filter(Boolean)
        .join(' · ')
  }
}
