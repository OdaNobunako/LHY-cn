import { unitMarks, hexMarks, trackMarks } from './placements.ts'
import type { Scenario, Token } from '../../packages/content/scenarios.ts'
import type { TableView } from '../../packages/platform/table.ts'
import { $, api, icons, icon, names, signed, toast } from './ui.ts'
import { modal, open } from './dialogs.ts'
import { boardArt, recentTables, scenarios, fbe, team, flag } from './scenarios.ts'

const host = $('#tabletop')
let v: TableView, m: Scenario
let inspecting = false
let picked = '',
  focus = '',
  zoom = 1,
  labels = false
let mode = '',
  running = false,
  timer = 0
type Order = NonNullable<TableView['auto']>['orders'][number]
const phaseNames = {
  advance: '战后挺进',
  act: '激活',
  react: '反应',
  fire: '火力结算',
  assault: '突击结算',
  adjust: '炮火调整',
  time: '时间与清理',
}
const verbs: Record<string, string> = {
  advance: '战后挺进',
  stay: '结束挺进',
  spread: '分散开火',
  feint: '佯攻',
  bypass: '迂回',
  overrun: '机械化冲击',
  latw: '移动反坦克',
  haltFire: '急停开火',
  relocate: '射后转移',
  opportunity: '临机开火',
  flare: '照明',
  split: '拆分',
  load: '搭乘',
  unload: '卸载',
  move: '移动',
  enter: '入场',
  withdraw: '撤离',
  reverse: '倒车',
  small: '轻武器',
  anti: '反坦克',
  shift: '开火并转移',
  shiftAT: '反坦克并转移',
  assault: '突击',
  HE: '高爆',
  SMK: '烟雾',
  recover: '恢复',
  stop: '停车',
  watch: '监视',
  clearRoad: '同排可用班组及坦克移除路障',
  coordinate: '联合激活',
  fire: '结算火力',
  resolve: '结算突击',
  extend: '延伸炮击',
  release: '停止炮击',
  time: '掷时间骰并检查胜负',
}
const verb = (o: Order) =>
  o.label ?? (o.kind === 'pass' ? (v.auto?.phase === 'act' ? '结束激活' : '结束反应') : verbs[o.kind])

type RouteData = Pick<NonNullable<TableView['auto']>, 'orders' | 'batches' | 'intents'>
let draft: RouteData | undefined,
  way: string[] = [],
  firstHex = '',
  generation = 0
const beforeShot = () => ['latw', 'haltFire'].includes(mode)
const afterShot = () => ['relocate', 'shift', 'shiftAT'].includes(mode)
const movingStep = () => (beforeShot() ? !firstHex : afterShot() && !!firstHex)
const canPlan = () => ['move', 'assault', 'enter', 'withdraw', 'reverse'].includes(mode)
function resetAim() {
  generation++
  draft = undefined
  way = []
  firstHex = ''
}

function formationPanel() {
  const a = v.auto!,
    f = a.activation
  if (!f) return ''
  const label = (g: string) =>
    g
      .replace(/^(US|GE|GD)\./, '')
      .replace(/^(Arm|Pz)\./, '装甲 ')
      .replace(/^FJ\./, '伞兵 ')
  const company = (g: string) => label(g) + ' 连'
  const platoon = (g: string) => company(g.slice(0, g.lastIndexOf('.'))) + ' · ' + g.split('.').at(-1) + ' 排'
  const buttons = (list: string[], kind: string) =>
    list
      .map(
        (g) =>
          '<button data-tb="' +
          kind +
          '/' +
          g +
          '">' +
          (kind === 'company' ? company(g) : platoon(g)) +
          '</button>',
      )
      .join('')
  return (
    '<div class="tbFormation">' +
    (f.company ? '作战连 · ' + company(f.company) : '选择作战连') +
    (f.heroes.length ? ' · 英勇优先' : '') +
    '<div class="tbButtons">' +
    (!f.company ? buttons(f.companies, 'company') : '') +
    '</div>' +
    (a.groups.length ? '已激活　' + a.groups.map(platoon).join('、') : '选择作战排') +
    '<div class="tbButtons">' +
    (!a.groups.length
      ? buttons(f.platoons, 'platoon')
      : f.joint.length
        ? '联合激活 · ' + buttons(f.joint, 'platoon')
        : '') +
    '</div></div>'
  )
}
function retreatOptions() {
  return v.auto?.retreat?.options.filter((o) => way.every((h, i) => o.path[i] === h)) ?? []
}
function retreatPanel() {
  const u = active()!,
    routes = retreatOptions()
  const end = routes.filter((o) => o.path.length === way.length)
  const vehicle = u.kind === '坦克'
  const cost =
    vehicle && way.length ? routes.find((o) => o.path.length === way.length && !o.exit)?.cost : undefined
  return (
    '<div class="tbPlan">' +
    (vehicle ? '车辆 · 最多 4 MP' : '步兵 · 2–4 格，首格符合条件可停') +
    '<p>逐格点击亮格 · ' +
    [u.hex, ...way].join(' → ') +
    '　' +
    way.length +
    ' 格' +
    (cost ? ' · ' + cost + ' MP' : '') +
    '</p><div class="tbButtons">' +
    end
      .map(
        (o) =>
          '<button class="commit" data-tb="' +
          o.id +
          '">' +
          (o.exit ? (o.sideExit ? '侧边离图 · 检定' : '从友方边离图') : '结束撤退') +
          (o.breach ? ' · 突围' : '') +
          (o.risk ? ' · 接敌' : '') +
          '</button>',
      )
      .join('') +
    (way.length ? '<button data-tool="retreatBack">退一格</button>' : '') +
    '</div></div>'
  )
}
function choices(): Order[] {
  if (v.auto?.retreat) {
    const next = new Set(
      retreatOptions()
        .map((r) => r.path[way.length])
        .filter(Boolean),
    )
    return [...next].map((h) => ({ kind: 'retreat', id: '', hex: h, path: [...way, h], unit: picked }))
  }

  return (
    (draft ?? v.auto)?.orders.filter((o) => {
      if (!allowed(o)) return false
      if (draft)
        return (
          o.unit === picked &&
          (o.kind === mode || (mode === 'assault' && o.kind === 'move')) &&
          o.path?.length === way.length + 1
        )
      if (!o.unit) return true
      if (o.unit !== picked) return false
      if (afterShot()) {
        if (
          o.kind !== mode &&
          !(
            o.kind === 'relocate' &&
            v.auto?.orders.some((t) => t.kind === mode && t.target === o.target && t.unit === picked)
          )
        )
          return false
        return !firstHex || firstHex === o.hex
      }
      return o.kind === mode && (!beforeShot() || !firstHex || o.path?.[0] === firstHex)
    }) ?? []
  )
}
const destination = (o: Order) => (movingStep() ? (o.path?.[0] ?? active()?.hex) : o.hex)
function fixedTrace() {
  if (v.auto?.retreat && way.length)
    return { id: '', unit: picked, hex: way.at(-1), path: way, kind: 'retreat' }
  if (draft && way.length) return { id: '', unit: picked, hex: way.at(-1), path: way, kind: mode }
  if (firstHex) return { id: '', unit: picked, hex: firstHex, kind: mode, drm: afterShot() ? 0 : undefined }
}
function previewOrder(o?: Order) {
  if (!o) return fixedTrace()
  if (!firstHex && beforeShot()) return { ...o, hex: o.path?.[0], drm: undefined }
  if (!firstHex && afterShot()) return { ...o, path: undefined }
  return o
}
async function plan(path: string[]) {
  const stamp = ++generation
  const next = await api<RouteData>('table/route?id=' + v.id, {
    seq: v.seq,
    path,
    assault: mode === 'assault' ? picked : undefined,
    together,
  })
  if (stamp !== generation) return
  if (
    path.length &&
    !next.orders.some(
      (o) =>
        o.unit === picked &&
        (o.kind === mode || (mode === 'assault' && o.kind === 'move')) &&
        o.hex === path.at(-1) &&
        (!together || next.batches[o.id]),
    )
  )
    return toast('该路线不可行')
  draft = next
  way = path
  draw()
}
function aTogether() {
  return v.auto?.orders.some((o) => o.kind === 'assault' && o.unit === picked && v.auto?.batches[o.id])
    ? '一同行动 · 可突击'
    : '一同行动'
}
function aimControls() {
  if (v.auto?.retreat) return retreatPanel()
  if (!canPlan() && !afterShot() && !beforeShot()) return ''
  const button = (cmd: string, text: string) => '<button data-tool="' + cmd + '">' + text + '</button>'
  if (canPlan() && !draft) return button('plan', '规划路径')
  if (draft) {
    const end = draft.orders.find((o) => o.unit === picked && o.kind === mode && o.hex === way.at(-1))
    const id = end && (batch(end)?.id ?? end.id)
    return (
      '<div class="tbPlan">逐格点击亮格 · ' +
      (way.join(' → ') || '选择第一格') +
      (end ? ' · ' + (end.cost ?? 1) + ' MP' + explain(end) : '') +
      '<div class="tbButtons">' +
      (id
        ? '<button class="commit" data-tb="plan:' +
          way.join(',') +
          ';' +
          id +
          '">确认' +
          (together ? '一同' : '') +
          verbs[mode] +
          '</button>'
        : '') +
      (way.length ? button('backStep', '退一格') : '') +
      button('resetAim', '取消规划') +
      '</div></div>'
    )
  }
  return (
    '<div class="tbPlan">' +
    (firstHex ? '② ' + firstHex + ' 已选 · ' : '① ') +
    (movingStep()
      ? '选择移动目的地' + (afterShot() && mode !== 'relocate' ? '（可选原格）' : '')
      : '选择射击目标') +
    (firstHex ? button('resetAim', '重选') : '') +
    '</div>'
  )
}
function counter(u: Token) {
  return (
    '<img class="pieceFace" src="/assets/' +
    (u.kind === '隐匿' ? 'mark/' : 'counter/') +
    (u.flipped && u.back ? u.back : u.file) +
    '" alt="' +
    u.label +
    '">'
  )
}
function participants() {
  const a = v.auto!
  return (
    '<div class="tbPicks">' +
    own()
      .filter((u) => u.hex === a.selecting)
      .map((u) => {
        const on = a.selected.includes(u.id),
          o = a.orders.find((o) => o.id === 'select/' + u.id)
        return (
          '<button ' +
          (o ? 'data-tb="' + o.id + '"' : 'disabled') +
          ' aria-pressed="' +
          on +
          '">' +
          counter(u) +
          '<span>' +
          u.id +
          '<br>突击 ' +
          v.faces[u.id]?.assault +
          ' · ' +
          (on ? '✓ 参战' : o ? '加入' : '超限') +
          '</span></button>'
        )
      })
      .join('') +
    '</div>'
  )
}
document.addEventListener('pointerdown', (e) => {
  if (!(e.target as Element).closest('#tbStack')) closeStack()
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !modal.open) closeStack()
})
window.addEventListener('resize', closeStack)
function closeStack() {
  host.querySelector('#tbStack')?.remove()
}
function stackPopup(h: string, extra = '') {
  closeStack()
  const group = v.units
    .filter((t) => t.hex === h)
    .sort((a, b) => Number(a.kind === '隐匿') - Number(b.kind === '隐匿'))
  const anchor = host.querySelector('[data-loc="' + h + '"] polygon')
  if (!anchor) return
  const box = document.createElement('aside')
  box.id = 'tbStack'
  box.innerHTML =
    '<header>' +
    h +
    ' · ' +
    group.length +
    ' 枚<button data-tool="closeStack">关闭 ×</button></header>' +
    clash(h) +
    extra +
    group
      .map((t) => {
        const mine = v.placements.filter((p) => p.unit === t.id)
        return (
          '<div class="pieceLine ' +
          (bright(t) ? '' : 'dimmed') +
          '"><button ' +
          (t.side === v.seat && !v.auto?.selecting ? 'data-pick="' + t.id + '"' : 'disabled') +
          '>' +
          counter(t) +
          '<span>' +
          (t.kind === '隐匿' ? '隐匿单位' : t.id) +
          '</span></button><div>' +
          mine
            .map(
              (p) =>
                '<button data-do="marks" data-face="' +
                p.file +
                '" title="' +
                p.detail +
                '"><img src="/assets/mark/' +
                p.file +
                '">' +
                p.label +
                '</button>',
            )
            .join('') +
          '</div></div>'
        )
      })
      .join('') +
    (v.placements.some((p) => p.hex === h && !p.unit)
      ? hexMarks({ units: [], placements: v.placements }, h)
      : '')
  host.append(box)
  const r = anchor.getBoundingClientRect(),
    w = box.offsetWidth,
    height = box.offsetHeight
  box.style.left =
    Math.max(6, Math.min(innerWidth - w - 6, r.right + w + 8 < innerWidth ? r.right + 6 : r.left - w - 6)) +
    'px'
  box.style.top = Math.max(6, Math.min(innerHeight - height - 6, r.top + r.height / 2 - height / 2)) + 'px'
}

let rangeOn = true
let together = false
const ready = (o: Order) =>
  !!o.unit &&
  (o.mandatory || v.auto?.phase === 'react' || !['withdraw', 'HE', 'SMK', 'extend', 'flare'].includes(o.kind))
const allowed = (o: Order) => (together ? !!(draft ?? v.auto)?.batches[o.id] : !o.escortOnly)
const batch = (o: Order) => (together ? (draft ?? v.auto)?.batches[o.id] : undefined)
function values(u: Token) {
  const f = v.faces[u.id]
  if (!f) return ''
  const weapon = (x: number | null, r: number | null) => (x === null ? '无' : signed(x) + ' / ' + r + '格')
  return (
    '<div class="tbStats">' +
    [
      ['轻武器', weapon(f.sav, f.range)],
      ['反坦克', weapon(f.atv, f.atRange)],
      ['突击', f.assault],
      ['素质', f.quality],
      ['指挥范围', f.commandRange !== undefined ? f.commandRange + ' 格' : null],
      ['装甲', f.armor],
      ['效能', f.aev],
      ['步数', u.steps ? u.steps - u.loss + ' / ' + u.steps : null],
    ]
      .filter((x) => x[1] != null)
      .map(([k, n]) => '<span>' + k + ' <b>' + n + '</b></span>')
      .join('') +
    '</div>'
  )
}
function detail(
  label: string,
  q?: { parts?: Record<string, number>; drm?: number; note?: string; optimized?: boolean } | null,
) {
  if (q?.note) return '<div class="tbCalc">' + label + ' · ' + q.note + '</div>'
  if (!q?.parts || q.drm === undefined) return ''
  if (q.optimized) label += '（双方最大突击值）'
  const parts = { ...q.parts },
    delta = q.drm - Object.values(parts).reduce((a, b) => a + b, 0)
  if (delta) parts[label.includes('分散') ? '分散开火' : '开火并转移'] = delta
  return (
    '<div class="tbCalc"><strong>' +
    label +
    ' · 总修正 ' +
    signed(q.drm) +
    '</strong><div>' +
    Object.entries(parts)
      .filter(([k, n]) => n || ['基础火力', '攻方突击', '守方突击', '炮火'].includes(k))
      .map(([k, n]) => k + ' ' + signed(n))
      .join('　') +
    '</div></div>'
  )
}
function explain(o: Order) {
  return (
    (batch(o) ? '<p>同行 · ' + batch(o)!.members.join('、') + '</p>' : '') +
    detail(
      o.second
        ? '分散 · ' + o.hex
        : o.kind === 'HE' || o.kind === 'extend'
          ? '高爆 · 直接命中预估'
          : '射击 · ' + o.hex,
      o,
    ) +
    detail('分散 · ' + o.second?.hex, o.second) +
    detail('突击预估', batch(o)?.preview ?? (draft ?? v.auto)?.intents[o.id])
  )
}
const clash = (h: string) => detail('突击 · ' + h, v.auto?.clashes[h])
function trace(o?: Order) {
  host.querySelector('#tbTrace')?.remove()
  const svg = host.querySelector('.scBoard')
  if (!svg || !o?.hex || !o.unit) return
  const origin = active()?.hex
  const line = (keys: (string | null | undefined)[], color: string) => {
    const pts = keys.map((k) => m.board.cells.find((c) => c.key === k)).filter((c) => !!c)
    if (pts.length < 2) return ''
    const end = pts.at(-1)!,
      points = pts.map((c) => c.x + ',' + c.y).join(' ')
    return (
      '<polyline points="' +
      points +
      '" stroke="#14201e" stroke-width="22"/><polyline points="' +
      points +
      '" stroke="' +
      color +
      '" stroke-width="12" stroke-dasharray="32 12"/><circle cx="' +
      end.x +
      '" cy="' +
      end.y +
      '" r="34" stroke="' +
      color +
      '" stroke-width="11"/>'
    )
  }
  const fire = o.drm !== undefined || ['SMK', 'flare', 'extend'].includes(o.kind)
  const from = ['haltFire', 'latw'].includes(o.kind) ? o.path?.[0] : origin
  svg.insertAdjacentHTML(
    'beforeend',
    '<g id="tbTrace" fill="none" pointer-events="none" stroke-linejoin="round">' +
      line([origin, ...(o.path ?? (fire ? [] : [o.hex]))], o.kind === 'assault' ? '#ffaf63' : '#74ffdf') +
      (fire ? line([from, o.via ?? o.hex], '#ff7956') : '') +
      (o.second ? line([from, o.second.hex], '#ff7956') : '') +
      '</g>',
  )
}
const kinds = () => [
  ...new Set(
    v.auto?.orders
      .filter((o) => (together ? v.auto?.batches[o.id] : !o.escortOnly) && o.unit === picked && o.hex)
      .map((o) => o.kind),
  ),
]
function selectOrder() {
  if (v.setup || !v.auto) return
  const first = v.auto.orders.find(ready)
  picked = v.auto.aid?.unit ?? first?.unit ?? ''
  focus = active()?.hex ?? ''
  mode = ''
}
const btn = (action: string, label: string, disabled = false) =>
  `<button data-tb="${action}" ${disabled ? 'disabled' : ''}>${label}</button>`
export function pauseBattle() {
  running = false
  window.clearTimeout(timer)
  const btn = host.querySelector('[data-tb=run]')
  if (btn) btn.textContent = 'AI 对打'
}
function scheduleBattle() {
  if (!running || v.result) {
    pauseBattle()
    return
  }
  timer = window.setTimeout(() => {
    if (running && !modal.open) $('#tbPanel [data-tb="auto"]').click()
    else pauseBattle()
  }, 480)
}
const own = () => v.units.filter((u) => u.side === v.seat)
const active = () => own().find((u) => u.id === picked)
const reserve = () => own().filter((u) => !u.hex)
const showZones = () => !!(v.setup || (active() && !active()!.hex))
const stepName = () => (v.result ? '结束' : v.setup ? team(m, v.seat) + '部署' : '第 ' + v.turn + ' 回合')
function remember() {
  const entry = { id: v.id, mission: v.mission, label: stepName() }
  localStorage.setItem(
    'lhy-tables',
    JSON.stringify([entry, ...recentTables().filter((t) => t.id !== v.id)].slice(0, 30)),
  )
}
let chatTimer = 0
type ChatLine = { text: string; side: string; time: number; turn: number }
async function messages(send = false) {
  const id = v.id,
    input = $<HTMLTextAreaElement>('#tbText'),
    text = input.value.trim()
  if (send && !text) return
  const feed = $('#tbFeed')
  const lines = await api<ChatLine[]>('table/messages?id=' + id, send ? { text } : undefined)
  if (v.id !== id || !feed.isConnected) return
  if (send && input.value.trim() === text) input.value = ''
  if (feed.dataset.count === String(lines.length)) return
  const bottom = send || feed.scrollHeight - feed.scrollTop - feed.clientHeight < 36
  feed.dataset.count = String(lines.length)
  feed.replaceChildren()
  if (!lines.length) feed.textContent = '暂无留言。发言将保存在本局，双方可见。'
  for (const line of lines) {
    const node = document.createElement('article'),
      title = document.createElement('small')
    title.textContent =
      line.side +
      ' · 第 ' +
      line.turn +
      ' 回合 · ' +
      new Date(line.time).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    node.append(title, document.createTextNode(line.text))
    feed.append(node)
  }
  if (bottom) feed.scrollTop = feed.scrollHeight
}
function switchPanel(tab: string) {
  window.clearInterval(chatTimer)
  for (const b of host.querySelectorAll<HTMLElement>('[data-tool^="tab-"]')) {
    const id = b.dataset.tool!.slice(4)
    b.setAttribute('aria-selected', String(tab === id))
    $('#' + id).hidden = tab !== id
  }
  if (tab === 'tbChat') {
    void messages().catch((e) => toast(e.message))
    chatTimer = window.setInterval(() => void messages().catch(() => window.clearInterval(chatTimer)), 4000)
  }
}
export function leaveTable() {
  window.clearInterval(chatTimer)
  pauseBattle()
  host.hidden = true
  host.innerHTML = ''
  document.body.classList.remove('inTable')
  localStorage.removeItem('lhy-current-table')
  history.replaceState(null, '', location.pathname)
  modal.close()
}
export async function loadTable(game: TableView) {
  m = (await scenarios()).find((t) => t.id === game.mission)!
  pauseBattle()
  inspecting = false
  together = false
  resetAim()
  v = game
  remember()
  localStorage.setItem('lhy-current-table', v.id)
  history.replaceState(null, '', '#table-' + v.id)
  modal.close()
  zoom = 1
  picked = reserve()[0]?.id ?? ''
  focus = ''
  selectOrder()
  host.hidden = false
  document.body.classList.add('inTable')
  host.innerHTML = `<div class="tbHead">
    <button data-exit-table="1">${icon('back')}步兵教程</button><button data-do="new" class="gold">新建推演</button>
    <button data-do="scenarios" data-scenario="${m.id}"><span class="tag">${m.id}</span><b>${m.name}</b>${icon('info')}</button>
    <span id="tbTurn"></span>
    <button data-do="help" data-ref="${v.setup ? '20.7' : '5.0'}">${icon('book')}规则库</button><button data-do="trials">规则试算</button>
    <a href="/api/table/export?id=${v.id}" download>${icon('download')}导出</a>
    </div><div id="tbStatus"></div><div id="tbFlow"></div><div class="tbLayout">
    <div class="tbMap">
    <div class="tbBar">${fbe(m, m.training || m.forces.US.fbe === 'north' ? 'US' : 'GE')}<b><img src="/assets/mark/North-Arrow.png" width="28" style="vertical-align:middle" alt="北"></b>
      ${m.layout.length === 1 && m.layout[0].sector !== 9 ? '<button data-do="maps" data-sector-id="' + m.layout[0].sector + '">地图 ' + m.layout[0].sector + '</button>' : ''}
      <button data-tool="inspect" aria-pressed="false">查标记</button><button data-tool="labels">格号</button><button data-tool="out" aria-label="缩小">−</button><button data-tool="fit">复位</button><button data-tool="in" aria-label="放大">＋</button>
    </div>
    <div id="tbScroll"><div id="tbArt"></div></div>
    <div class="tbBar">${fbe(m, !m.training && m.forces.US.fbe === 'south' ? 'US' : 'GE')}<span id="tbInfo"></span></div>
    </div>
    <div class="tbSide">
    <section id="tbPanel"></section>
    <section class="tbDock"><nav role="tablist"><button role="tab" data-tool="tab-tbUnits">本方算子</button><button role="tab" data-tool="tab-tbLog">裁判记录</button><button role="tab" data-tool="tab-tbChat">公共留言</button></nav>
<div id="tbUnits"></div><div id="tbLog"></div>
<div id="tbChat"><div id="tbFeed"></div><div class="chatInput"><textarea id="tbText" maxlength="500" rows="2" aria-label="公共留言" placeholder="输入留言 · Enter 发送"></textarea><button data-tool="post">发送</button></div></div></section>
    </div></div>`
  switchPanel('tbUnits')
  $('#tbText').onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault()
      $('#tabletop [data-tool=post]').click()
    }
  }
  const scroll = $('#tbScroll')
  scroll.onscroll = closeStack

  scroll.onwheel = (e) => {
    if (e.ctrlKey) return
    e.preventDefault()
    changeZoom(e.deltaY > 0 ? -0.3 : 0.3, e.clientX, e.clientY)
  }
  let drag: { x: number; y: number; left: number; top: number } | undefined
  let moved = false
  scroll.onpointerdown = (e) => {
    moved = false
    if (e.pointerType === 'mouse')
      drag = { x: e.clientX, y: e.clientY, left: scroll.scrollLeft, top: scroll.scrollTop }
  }
  scroll.onpointerleave = () => {
    if (!modal.open) {
      trace(fixedTrace())
      $('#tbHint').innerHTML = ''
    }
  }
  scroll.onpointermove = (e) => {
    const key = (e.target as Element).closest('[data-loc]')?.getAttribute('data-loc')
    if (key) inspect(key)
    if (!drag || !e.buttons) return
    const x = e.clientX - drag.x,
      y = e.clientY - drag.y
    if (Math.abs(x) + Math.abs(y) > 5) {
      moved = true
      scroll.setPointerCapture(e.pointerId)
      scroll.scrollTo(drag.left - x, drag.top - y)
    }
  }
  scroll.onpointerup = () => {
    drag = undefined
  }
  scroll.onclick = (e) => {
    if (moved) e.stopPropagation()
  }
  draw()
}
function inspect(key: string) {
  const c = m.board.cells.find((c) => c.key === key)
  if (!c) return
  const o = choices().find((t) => destination(t) === key)
  trace(previewOrder(o))
  $('#tbHint').innerHTML = clash(key) + (o && (!beforeShot() || firstHex) ? explain(o) : '')
  const control = v.score.control[c.key]
  $('#tbInfo').textContent = [
    c.aliases.join(' / '),
    c.name,
    c.coveredRoad ? '掩蔽道路' : '',
    c.treeLines.length ? '林木线' : '',
    c.excluded ? '禁用' : control ? team(m, control) + '控制' : '',
    ...v.assaultMarkers.filter((a) => a.hex === key).map((a) => team(m, a.side) + '突击'),
    ...v.units.filter((u) => u.hex === c.key).map((u) => u.id),
    ...(v.auto?.markers
      .filter((k) => k.hex === key)
      .map((k) =>
        k.kind === 'SMK'
          ? '烟雾'
          : (k.kind === 'HE' ? '炮击' : k.kind === 'anti' ? '反坦克' : '轻武器') + ' ' + signed(k.drm),
      ) ?? []),
  ]
    .filter(Boolean)
    .join(' · ')
}
function changeZoom(delta: number, x?: number, y?: number) {
  const s = $('#tbScroll'),
    r = s.getBoundingClientRect()
  const px = x === undefined ? r.width / 2 : x - r.x,
    py = y === undefined ? r.height / 2 : y - r.y
  const u = (s.scrollLeft + px) / s.scrollWidth,
    w = (s.scrollTop + py) / s.scrollHeight
  zoom = delta ? Math.max(1, Math.min(4, zoom + delta)) : 1
  $('#tbArt').style.width = $('#tbArt').style.height = zoom * 100 + '%'
  s.scrollTo(u * s.scrollWidth - px, w * s.scrollHeight - py)
}
function bright(u: Token) {
  return (
    !v.auto ||
    v.setup ||
    !!v.result ||
    (v.auto.selecting
      ? u.hex === v.auto.selecting && u.side === v.seat
      : v.auto.aid
        ? u.id === v.auto.aid.unit
        : v.auto.orders.some((o) => ready(o) && o.unit === u.id))
  )
}
function unitRow(u: Token) {
  const loc = u.hex ?? (v.setup ? '待部署' : '待入场')
  const can = bright(u)
  const status = [
    u.watch ? '监视' : u.carrier ? '乘车' : u.rallyAt ? '待集结' : '',
    u.elite ? '精英' : '',
    u.fault ? '故障' : u.broken ? '混乱' : u.regroup ? '重组' : u.moving ? '移动中' : u.heroic ? '英勇' : '',
    u.isolated ? '失联' : '',
    u.spent ? '已行动' : can ? '可行动' : '',
  ]
    .filter(Boolean)
    .join(' · ')
  return `<button data-pick="${u.id}" class="tbUnit ${can ? 'canAct' : ''}" aria-pressed="${picked === u.id}">
  <img src="/assets/counter/${u.flipped ? u.back : u.file}" alt=""><span>${u.label} <small>${u.id}</small></span>
  <span>${u.hidden ? '隐 · ' : u.concealed ? '匿 · ' : ''}${loc}<small>${status ? status + ' · ' : ''}${u.steps ? u.steps - u.loss + ' 步' : '支援'}</small></span></button>`
}

function dashboard() {
  const a = v.auto,
    q = v.score,
    w = m.victory
  const stage = a?.aid
    ? '军官协助'
    : a?.retreat
      ? '撤退'
      : v.result
        ? '结束'
        : v.setup
          ? '部署'
          : a
            ? phaseNames[a.phase]
            : '手动'
  const index = v.result
    ? 7
    : v.setup || !a
      ? -1
      : { act: 1, react: 1, fire: 2, assault: 3, advance: 3, adjust: 4, time: 5 }[a.phase]
  const other = q.total - v.elapsed - q.cp
  const stat = (title: string, value: string | number) => '<span>' + title + ' <b>' + value + '</b></span>'
  $('#tbTurn').innerHTML =
    stat('', '第 ' + v.turn + ' 回合') +
    stat('主动权', team(m, v.initiative)) +
    stat('时间', v.elapsed + (m.training ? ' / ' + m.training.limit : '') + ' 分钟') +
    stat(a?.light === 'night' ? '夜间' : a?.light === 'dawn' ? '黎明' : '', stage)
  const objective =
    m.objective.type === 'clearVillage'
      ? m.objective.text + (v.fort ? '　加固建筑 ' + v.fort : '')
      : m.objective.text +
        '　进度 ' +
        q.count +
        ' / ' +
        m.objective.required +
        (!m.training && m.objective.type !== 'buildingPoints'
          ? ' · 教堂' + (q.church ? '已控制' : '未控制')
          : '')
  const victory = m.training
    ? ''
    : '　≤ ' +
      w.attackerMax +
      ' 进攻胜 · ' +
      (w.attackerMax + 1) +
      '–' +
      (w.defenderMin - 1) +
      ' 平 · ≥ ' +
      w.defenderMin +
      ' 防守胜'
  $('#tbStatus').innerHTML =
    '<div class="tbObjective"><b>目标</b> ' +
    objective +
    '<small>' +
    victory +
    '</small>' +
    (m.src ? ' <a href="' + m.src + '" target="_blank" rel="noopener">剧本卡 ↗</a>' : '') +
    '</div><div class="tbTotals">' +
    stat('总得分', q.total) +
    '<small>= 时间 ' +
    v.elapsed +
    ' ＋ 伤亡 ' +
    (q.cp < 0 ? '(' + q.cp + ')' : q.cp) +
    ' ＋ 剧本 ' +
    (other < 0 ? '(' + other + ')' : other) +
    '</small>' +
    stat(team(m, 'US') + '伤亡', q.loss.US) +
    stat(team(m, 'GE') + '伤亡', q.loss.GE) +
    stat('伤亡差（攻−守）', signed(q.diff)) +
    stat(
      '伤亡差上限',
      team(m, 'US') + ' ' + m.forces.US.cdl + ' / ' + team(m, 'GE') + ' ' + m.forces.GE.cdl,
    ) +
    '</div>'
  $('#tbFlow').innerHTML = ['主动权', '激活与反应', '火力结算', '突击结算', '炮火调整', '时间流逝', '清理']
    .map(
      (name, i) =>
        '<span ' +
        (i === index ? 'aria-current="step"' : i < index ? 'class="done"' : '') +
        '>' +
        (i < index ? '✓' : ['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ', 'Ⅵ', 'Ⅶ'][i]) +
        ' ' +
        name +
        '</span>',
    )
    .join('')
}
function journal(limit?: number) {
  const lines = v.auto?.log ?? (v.note ? [v.note] : [])
  return (
    lines
      .slice(limit ? -limit : 0)
      .reverse()
      .map((raw, i) => {
        const turn = raw.match(/^R(\d+) · /)
        const line = raw
          .slice(turn?.[0].length ?? 0)
          .replaceAll('&', '&amp;')
          .replaceAll('<', '&lt;')
        const die = line.match(/D10\s*=?\s*(\d+)/)?.[1]
        const ref = line.indexOf('§')
        return (
          '<div class="judgeEntry tbEvent"><span class="' +
          (die ? 'die' : '') +
          '">' +
          (die ?? String(lines.length - i).padStart(2, '0')) +
          '</span><div>' +
          (turn ? '<small>R' + turn[1] + '</small> ' : '') +
          (ref < 0 ? line : line.slice(0, ref) + ' <em>' + line.slice(ref) + '</em>') +
          '</div></div>'
        )
      })
      .join('') || '<p class="judgeEmpty">' + (v.setup ? '等待部署' : '等待首条行动记录') + '</p>'
  )
}
function draw() {
  closeStack()
  const f = m.forces[v.seat],
    u = active()
  const entry = !!u && !u.hex && !v.setup
  const help = host.querySelector<HTMLElement>('[data-do="help"]')!
  if (v.auto)
    help.dataset.ref = v.auto.retreat
      ? '14.3.3'
      : v.setup
        ? '20.7'
        : v.result
          ? '21.2'
          : {
              act: '7.0',
              react: '8.0',
              fire: '13.0',
              assault: '14.1',
              advance: '14.3.4',
              adjust: '11.4.9',
              time: '5.0',
            }[v.auto.phase]
  const remaining = reserve().length
  const order = showZones() ? f.deployment.text : '选中本方算子后点目标格移动。交战、反应和特殊事件手动裁定。'
  dashboard()
  const available = v.auto?.retreat ? [] : kinds()
  if (!available.includes(mode))
    mode =
      ['anti', 'small', 'move', 'enter', 'assault', 'extend', 'HE', 'withdraw'].find((k) =>
        available.includes(k),
      ) ??
      available[0] ??
      ''
  const light = new Map<string, string>()
  for (const o of choices()) {
    const h = destination(o)
    if (h)
      light.set(
        h,
        movingStep() ||
          ['move', 'retreat', 'enter', 'withdraw', 'reverse', 'advance', 'load'].includes(o.kind)
          ? '#8ce7cf'
          : '#ff906d',
      )
  }
  if (firstHex) light.set(firstHex, '#ffcf71')
  if (way.length) light.set(way.at(-1)!, '#ffcf71')
  $('#tbArt').innerHTML = boardArt(
    m,
    showZones(),
    labels,
    v,
    picked,
    focus,
    light,
    new Set(
      v.auto?.selecting
        ? own()
            .filter((t) => t.hex === v.auto?.selecting)
            .map((t) => t.id)
        : v.auto?.aid
          ? [v.auto.aid.unit]
          : v.auto?.orders.filter(ready).map((o) => o.unit!),
    ),
    new Set(rangeOn ? v.auto?.commandRanges[picked] : []),
  )
  $('#tbInfo').textContent = '点格查看 · 滚轮缩放 · 拖动平移'

  $('#tbPanel').innerHTML =
    `<div class="tbLine">${flag(m, v.seat)}<h3>${v.result || team(m, v.seat) + (v.setup ? '部署' : entry ? '入场' : '操作')}</h3><small>${v.ai ? 'AI · ' + team(m, v.ai.side) : '已自动保存'}</small>${btn('undo', '撤销', !v.canUndo)}</div>
    ${
      v.result
        ? ''
        : `<p>${order}</p>
    ${
      u
        ? `<div class="tbCurrent"><button data-do="database" data-face="${u.flipped ? u.back : u.file}" title="查看单位数据"><img src="/assets/counter/${u.flipped ? u.back : u.file}" alt="${u.label}"></button><div><b>${u.id}</b> · ${u.hex ?? (entry ? '待入场' : '待部署')} <button data-pick="">取消</button>
    <div class="tbButtons">${v.setup && u.kind === '轻型反坦克武器' ? btn('hide/' + u.id, u.hidden ? '取消隐藏' : '隐藏') : ''}
    ${!v.setup && u.hex ? [u.hidden ? btn('reveal/' + u.id, '揭示') : '', u.back ? btn('flip/' + u.id, '翻面') : '', btn('loss/' + u.id, u.steps - u.loss > 1 ? '损失 1 步' : '移除')].join('') : ''}</div></div></div>`
        : ''
    }
    ${
      v.setup
        ? `<button class="commit" data-tb="ready" ${remaining ? 'disabled' : ''}>${remaining ? '尚有 ' + remaining + ' 枚待部署' : v.seat === m.firstSetup ? '完成部署 · 交给' + team(m, m.attacker) : '完成部署 · 开始推演'}</button>`
        : `<div class="tbButtons">${btn('swap', '切换至' + names[v.seat === 'GE' ? 'US' : 'GE'])}${btn('roll', '掷 D10')}${btn('confirm', '回合结束')}${f.mortar?.recoveryMax ? btn('mortar', '60 mm 恢复') : ''}</div>`
    }`
    }
    ${v.note ? `<p class="tbNote">${v.note}</p>` : ''}`
  if (v.auto) {
    const a = v.auto,
      bat = a.batteries[v.seat],
      label = { ready: '就绪', pending: '待恢复', fired: '已请求', extended: '已延伸' }
    const tools = `<div class="tbButtons bench">${btn('auto', 'AI 示范一步')}${btn('run', running ? '暂停对打' : 'AI 对打')}${!v.setup ? btn('round', '完成本回合') : ''}${btn('control', 'AI 接管')}${btn('tracks', '对局标记')}${m.training && !v.seq ? btn('variants', '练习条件') + (!m.forbidIP ? btn('setupIP', '防守方部署 IP') : '') : ''}</div>`
    if (v.setup)
      $('#tbPanel').innerHTML +=
        `${m.objective.type === 'clearVillage' ? '<p>秘密选择加固建筑 · ' + (v.fort ?? '尚未选择') + '</p><div class="tbButtons">' + m.objective.forts.map((h) => btn('fort/' + h, (v.fort === h ? '✓ ' : '') + h)).join('') + '</div>' : ''}<div class="tbButtons">${btn('deploy', '自动布阵', !remaining)}</div>${a.ipOptions.length ? '<p>野战工事 IP · 点击格号放置或撤除</p><div class="tbButtons">' + a.ipOptions.map((opt) => btn(opt.id, (opt.placed ? '✓ 撤除 ' : '＋ 放置 ') + opt.hex)).join('') + '</div>' : ''}${tools}`
    else {
      const instant = a.orders.filter((o) => !o.hex && (!o.unit || o.unit === picked))
      const actions =
        (a.aid
          ? a.orders
              .filter((o) => o.kind === 'aid' && o.hex)
              .map((o) => btn(o.id, verb(o)))
              .join('')
          : a.selecting
            ? participants()
            : '') +
        instant
          .filter((o) => !['select', 'platoon', 'retreat'].includes(o.kind))
          .map((o) => btn(o.id, verb(o)))
          .join('')
      const reason = a.aid
        ? '掷骰前指定一个受协助格，轻武器或迫击炮的最终火力 −1。本回合限一格。'
        : a.retreat
          ? '由撤退方选择路径，确认后继续结算。'
          : a.activation?.company && !a.groups.length
            ? '请选择作战排。'
            : v.result
              ? ''
              : a.phase === 'act' || a.phase === 'react'
                ? available.length
                  ? '选择行动后点亮格，确认指令。'
                  : instant.some((o) => o.kind === 'pass')
                    ? '可结束本环节，交由对方反应。'
                    : '请选择可行动的本方算子。'
                : a.phase === 'adjust'
                  ? '点亮格尝试延伸炮击，或停止炮击。'
                  : a.phase === 'assault'
                    ? a.selecting
                      ? a.selecting +
                        ' · 选择参战单位。最多 4 步非车辆战斗单位、军官 1、轻型反坦克组 1、车辆 1。先移出再加入。'
                      : '点击标出的突击格，选择结算次序。'
                    : '按下方按钮结算。'
      $('#tbPanel').innerHTML =
        `<div class="tbLine">${flag(m, v.seat)}<h3>${v.result || team(m, v.seat) + ' · ' + (a.aid ? '军官协助' : a.retreat ? '撤退' : phaseNames[a.phase])}</h3><small>${running ? 'AI 对打中' : v.ai ? `AI · ${team(m, v.ai.side)} · 已学习 ${v.ai.games} 局` : '已保存'}</small>${btn('undo', '撤销', !v.canUndo)}</div>
 ${
   v.result
     ? btn('log', '查看结算记录')
     : `${formationPanel()}<p>${reason}</p>
 ${u ? `<div class="tbCurrent"><button data-do="database" data-face="${u.flipped ? u.back : u.file}"><img src="/assets/counter/${u.flipped ? u.back : u.file}" alt="${u.label}"/></button><div><b>${u.id}</b> · ${u.hex ?? '待入场'}<div class="tbButtons">${available.map((k) => `<button data-tool="mode-${k}" aria-pressed="${k === mode}">${verbs[k]}</button>`).join('')}</div></div></div>` : ''}
 ${bat ? `<p>${f.mortar?.caliber} 迫击炮 · ${label[bat.state]} ${bat.target ?? ''}</p>` : ''}
 <div class="tbButtons flow">${actions}</div>${tools}`
 }
 <p class="tbNote">${v.note || '当前阶段的可用指令由裁判生成。'}</p>`
    }
  }
  if (u) {
    const panel = $('#tbPanel')
    const row = panel.querySelector('.tbCurrent')
    if (row) {
      row.querySelector('div')!.insertAdjacentHTML('beforeend', aimControls())
      const range = v.auto?.commandRanges[u.id]
      if (range)
        row
          .querySelector('div')!
          .insertAdjacentHTML(
            'beforeend',
            '<button data-tool="range" aria-pressed="' +
              rangeOn +
              '">' +
              (rangeOn ? '隐藏' : '显示') +
              '指挥范围 · ' +
              v.faces[u.id].commandRange +
              ' 格</button><small>　' +
              (v.auto?.aidUsed[u.id] ? '已协助 ' + v.auto.aidUsed[u.id] : '2 格内或指挥距离内有视线') +
              '</small>',
          )
      row.querySelector('div')!.insertAdjacentHTML('afterbegin', values(u))
      if (v.auto?.orders.some((o) => o.unit === picked && v.auto?.batches[o.id]))
        row
          .querySelector('.tbButtons')!
          .insertAdjacentHTML(
            'afterbegin',
            '<button data-tool="together" aria-pressed="' +
              together +
              '">' +
              (together ? '取消同行' : aTogether()) +
              '</button>',
          )
    }
    const controls = panel.querySelector('.tbButtons.flow') ?? row
    if (controls) controls.insertAdjacentHTML('afterend', unitMarks(v, u))
    else panel.insertAdjacentHTML('beforeend', unitMarks(v, u))
  }
  const current = host.querySelector('.tbCurrent')
  if (current) current.insertAdjacentHTML('afterend', '<div id="tbHint"></div>')
  else $('#tbPanel').insertAdjacentHTML('beforeend', '<div id="tbHint"></div>')
  if (firstHex || draft || v.auto?.retreat) trace(fixedTrace())
  else if (focus) inspect(focus)
  const list = $('#tbUnits'),
    top = list.scrollTop
  list.innerHTML = `<div class="tbLine"><strong>本方算子 · ${own().length}</strong><small>点算子，再点地图</small></div>${own().map(unitRow).join('')}
    ${f.mortar ? `<div class="tbLine">${f.mortar.caliber} 迫击炮支援${m.support[v.seat].map((mark) => `<button data-do="marks" data-face="${mark.front}" title="${mark.label}"><img width="32" alt="${mark.label}" src="/assets/mark/${mark.front}"></button>`).join('')}</div>` : ''}`
  list.scrollTop = top
  const box = $('#tbLog')
  const offset = box.querySelector('.judgeList')?.scrollTop ?? 0
  const same = box.dataset.seq === String(v.seq)
  box.dataset.seq = String(v.seq)
  box.innerHTML =
    '<div class="tbLine"><strong>▤　裁判记录</strong>' +
    (v.auto ? btn('log', '全部记录 ↗') : !v.setup && !v.result ? btn('initiative', '调整主动权') : '') +
    '</div><div class="judgeList">' +
    journal(50) +
    '</div>'
  if (!same) $('#tbPanel').scrollTop = 0
  if (same) box.querySelector('.judgeList')!.scrollTop = offset
  icons()
}
async function act(action: string) {
  const old = v
  v = await api<TableView>('table/play?id=' + v.id, { seq: v.seq, action })
  together = false
  resetAim()
  remember()
  if (
    v.seat !== old.seat ||
    v.setup !== old.setup ||
    action.startsWith('control/') ||
    action === 'undo' ||
    !active() ||
    action.startsWith('place/')
  ) {
    picked = reserve()[0]?.id ?? ''
    focus = ''
  }
  if (action === 'end' || v.auto) modal.close()
  if (v.auto && !v.setup) {
    if ((action.startsWith('HE/') || action.startsWith('SMK/')) && active()) mode = 'move'
    else selectOrder()
  }
  if (v.result) pauseBattle()
  draw()
  scheduleBattle()
}
export async function tableClick(el: HTMLElement) {
  const { tb, pick, tool, loc } = el.dataset
  if (tool?.startsWith('tab-')) return switchPanel(tool.slice(4))
  if (tool === 'post') return messages(true)
  const fromStack = !!el.closest('#tbStack')
  closeStack()
  if (tool === 'closeStack') return
  if (tool === 'retreatBack') {
    way.pop()
    draw()
    return
  }
  if (tool === 'range') {
    rangeOn = !rangeOn
    draw()
    return
  }
  if (tool === 'plan') return plan([])
  if (tool === 'backStep') return plan(way.slice(0, -1))
  if (tool === 'resetAim') {
    resetAim()
    draw()
    return
  }
  if (tool === 'together' || tool?.startsWith('mode-')) resetAim()

  if (inspecting && (pick !== undefined || tb || tool?.startsWith('mode-'))) {
    inspecting = false
    $('#tbArt')
      .closest('.tbMap')!
      .querySelector('[data-tool="inspect"]')!
      .setAttribute('aria-pressed', 'false')
  }
  if (el.dataset.do === 'inspectMarks') return stackPopup(el.dataset.hex!)
  if (tb === 'run') {
    if (modal.open) modal.close()
    if (running) pauseBattle()
    else {
      running = true
      scheduleBattle()
    }
    draw()
    return
  }
  if (tb !== 'auto' && running) {
    pauseBattle()
    draw()
  }
  if (tb === 'control') {
    return open(
      '选择控制方式',
      `<p>当前操作 · ${team(m, v.seat)}。选择单方接管后，AI 自动行动至另一方操作。切换后只能撤销新的指令。</p><div class="tbButtons">${btn('control/US', 'AI 接管' + team(m, 'US'))}${btn('control/GE', 'AI 接管' + team(m, 'GE'))}${btn('control/manual', '双方手动')}${btn('run', 'AI 对打')}</div><p>对打时可随时暂停，暂停后恢复原控制方式。</p>`,
    )
  }
  if (tb === 'variants' && v.auto) {
    open(
      '可选练习条件',
      `<p>本局默认按日间预设推演。开局前可选择一项专项练习，撤销后可重选。</p><div class="tbButtons"><button data-tb="variant/night">夜间与照明</button><button data-tb="variant/dawn">黎明 10 分钟</button><button data-tb="variant/barriers">雷区与铁丝网</button>${m.training?.roadblock ? '<button data-tb="variant/roadblock">掩蔽道路与路障</button>' : ''}${m.id === 'T04' ? '<button data-tb="variant/drop">德军伞降与集结</button>' : ''}</div>`,
    )
    return
  }
  if (tb === 'tracks') return open('对局标记', trackMarks(v).replace('<details', '<details open'))
  if (tb === 'log' && v.auto) {
    open(
      '结算记录 · ' + m.name,
      '<p>最近的记录在前 · ' + v.auto.log.length + ' 条</p>' + journal() + trackMarks(v),
      true,
    )
    return
  }
  if (tool) {
    if (tool === 'together') {
      together = !together
      draw()
    } else if (tool === 'inspect') {
      inspecting = !inspecting
      el.setAttribute('aria-pressed', String(inspecting))
      $('#tbInfo').textContent = inspecting
        ? '点击任意格查看单位与标记，再点查标记退出'
        : '点格查看 · 滚轮缩放 · 拖动平移'
    } else if (tool.startsWith('mode-')) {
      mode = tool.slice(5)
      draw()
    } else if (tool === 'labels') {
      labels = !labels
      draw()
    } else changeZoom(tool === 'in' ? 0.5 : tool === 'out' ? -0.5 : 0)
  } else if (tb === 'confirm') {
    open(
      '结束第 ' + v.turn + ' 回合？',
      `<p>确认已完成双方行动及伤亡调整。将掷时间骰，检查目标、双方伤亡差和最终得分。若未结束，继续判定下一回合主动权。</p><button class="commit" data-tb="end">结算并检查胜负</button>`,
    )
  } else if (tb) await act(tb)
  else if (pick !== undefined) {
    if (v.auto?.aid) return toast('请先选择协助格')
    if (v.auto?.retreat) return toast('请先完成当前单位的撤退')
    if (!fromStack && picked === pick && active()?.hex) return stackPopup(active()!.hex!)
    together = false
    mode = ''
    resetAim()
    picked = pick
    $('.tbSide').scrollTop = 0
    focus = active()?.hex ?? ''
    draw()
    if (!fromStack && focus) stackPopup(focus)
  } else if (loc) {
    inspect(loc)
    const contents = clash(loc) + hexMarks(v, loc)
    const occupied = v.units.some((t) => t.hex === loc) || v.placements.some((p) => p.hex === loc)
    const hasUnit = v.units.some((t) => t.hex === loc)
    if (hasUnit && (inspecting || v.result || v.auto?.selecting)) return stackPopup(loc)
    if (inspecting) return stackPopup(loc)
    if (v.result) {
      if (occupied) stackPopup(loc)
      inspect(loc)
      return
    }
    const u = active()
    if (v.auto && !v.setup) {
      const actions = choices().filter((o) => destination(o) === loc)
      if (v.auto.retreat) {
        if (actions.length) {
          way.push(loc)
          draw()
          if (hasUnit) stackPopup(loc)
        } else if (hasUnit) stackPopup(loc)
        else toast('请选择亮格或在右侧结束撤退')
        return
      }
      if (actions.length && draft) {
        await plan([...way, loc])
        if (hasUnit && draft && way.at(-1) === loc) stackPopup(loc)
        return
      }
      if (actions.length && !firstHex && (beforeShot() || afterShot())) {
        firstHex = loc
        draw()
        if (hasUnit) stackPopup(loc)
        return
      }
      if (!actions.length && hasUnit) return stackPopup(loc)
      if (!actions.length && (draft || firstHex)) return toast('请选择亮格，或在右侧取消当前步骤')
      const stack = own().filter((t) => t.hex === loc)
      if (actions.length) {
        const confirmation = actions
          .map(
            (o) =>
              `${explain(o)}<p>${o.unit ?? ''} ${o.target ? '→ ' + o.target : ''} ${o.second ? '及 ' + o.second.target + ' DRM ' + signed(o.second.drm) : ''} ${o.via ? '经 ' + o.via : ''} ${o.cost ? '消耗 ' + o.cost + ' MP' : ''} ${o.drm !== undefined ? (o.flank ? '侧击 · ' : '') + 'DRM ' + signed(o.drm) : ''}</p>${o.path ? '<p>' + o.path.join(' → ') + '</p>' : ''}<button class="commit" data-tb="${batch(o)?.id ?? o.id}">确认${batch(o) ? '一同' : ''}${verb(o)}</button>`,
          )
          .join('')
        if (hasUnit) return stackPopup(loc, confirmation)
        open('确认行动 · ' + loc, (occupied ? contents : '') + confirmation)
      } else if (stack.length) {
        $('.tbSide').scrollTop = 0
        together = false
        picked = stack[(stack.findIndex((v) => v.id === picked) + 1) % stack.length].id
        mode = ''
        focus = loc
        draw()
      } else {
        inspect(loc)
        if (occupied) stackPopup(loc)
        else toast('请点选高亮的合法目标格')
      }
      return
    }
    if (hasUnit)
      return stackPopup(
        loc,
        u && u.hex !== loc
          ? '<button class="commit" data-tb="place/' + u.id + '/' + loc + '">放置 ' + u.id + '</button>'
          : '',
      )
    if (u && u.hex !== loc) await act('place/' + u.id + '/' + loc)
    else {
      const stack = own().filter((t) => t.hex === loc)
      picked = stack[(stack.findIndex((t) => t.id === picked) + 1) % stack.length]?.id ?? ''
      focus = loc
      draw()
      if (!stack.length && occupied) stackPopup(loc)
      else if (!u && !stack.length) toast('请从本方算子列表选择单位')
    }
  }
}
