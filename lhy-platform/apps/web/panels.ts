import { unitMarks, hexMarks, trackMarks } from './placements.ts'
import type { Action } from '../../packages/rules/model.ts'
import type { View } from '../../packages/platform/session.ts'
import {
  $,
  icon,
  art,
  names,
  badge,
  pad,
  status,
  signed,
  ruleLink,
  references,
  phaseRules,
  type Piece,
} from './ui.ts'
const phases = [
  ['I', '主动权'],
  ['II', '激活与反应'],
  ['III', '火力结算'],
  ['IV', '突击结算'],
  ['V', '炮火调整'],
  ['VI', '时间流逝'],
  ['VII', '清理'],
]
export function top(v: View) {
  const m = v.mission
  $('#status').innerHTML =
    `<button class="mission" data-do="mission"><span class="tag">教学 ${m.id}</span><strong>${m.title}</strong>${icon('info')}</button>
    <span class="goal">${icon('flag')}夺取 ${m.objectives.map((h) => h + (v.control[h] === 'US' ? ' ✓' : '')).join('、')}</span>
    <div class="metrics">
    <span>${icon('repeat')}回合 <b>${pad(v.turn)}</b></span>
    <span>${icon('clock')}时间 <b>${pad(v.elapsed)}<em> / ${m.limit}</em></b>分</span>
    ${v.report.stats.map((t) => `<span>${badge(t.side)}${names[t.side]}伤亡 <b>${t.loss}</b></span>`).join('')}</div>`
  const current = {
    initiative: 0,
    act: 1,
    select: 1,
    react: 1,
    fire: 2,
    assault: 3,
    adjust: 4,
    time: 5,
    cleanup: 6,
    end: 6,
  }[v.phase]
  $('#phases').innerHTML = phases
    .map(
      ([num, name], i) =>
        `<span class="${i === current ? 'now' : i < current ? 'past' : ''}">${i < current ? icon('check') : '<em>' + num + '</em>'}${name}</span>`,
    )
    .join('')
}
export function logMarkup(v: View, full = false) {
  const list = v.log
    .map((e, i) => ({ ...e, i }))
    .filter((e) => full || !['autoPass', 'cycle'].includes(e.kind))
    .reverse()
  return list
    .slice(0, full ? list.length : 12)
    .map(
      (e) =>
        `<div class="entry"><span class="${e.die ? 'die' : ''}">${e.die ?? pad(e.i + 1)}</span><p>${e.text} <small>${references(e.ref)}</small></p></div>`,
    )
    .join('')
}
const labels = { move: '移动', fire: '射击', assault: '突击', recover: '恢复' }
const modes = ['move', 'fire', 'assault', 'recover'] as const
function actionButton(a: Action, label = a.label) {
  return `<button class="commit" data-action="${a.id}">${label} ${icon('next')}</button>`
}
function choice(a: Action) {
  const info =
    a.kind === 'move' || a.kind === 'assault'
      ? a.path?.join(' → ') + ' · ' + a.cost + ' MP'
      : a.kind === 'fire'
        ? a.trace
            ?.map((t) => ruleLink(t.ref === '上限' ? '11.2' : t.ref, t.label + signed(t.value)))
            .join('，') || '无修正'
        : 'D10 加修正后不超过素质即成功'
  const ref =
    a.kind === 'move' ? '10.1' : a.kind === 'assault' ? '10.5.2' : a.kind === 'recover' ? '12.1' : '11.3.3'
  return `<div class="proposal">${info} ${ruleLink(ref, '§ ' + ref)}</div><div class="split"><button aria-label="取消预览" data-do="cancel">${icon('close')}</button>${actionButton(a, '确认' + a.label)}</div>`
}
function unitPanel(v: View, u: Piece, mode: string, pick?: Action) {
  const actions = v.actions.filter((a) => a.unit === u.id)
  const same = actions.filter((a) => a.kind === mode)
  const choices = v.units.filter((t) => v.actions.some((a) => a.unit === t.id))
  const group = v.units.filter((t) => t.hex === u.hex)
  const selectors = choices.length > 1 ? choices : group
  const hint = !actions.length
    ? '该单位当前没有可执行的行动。'
    : mode === 'move'
      ? '点击高亮格预览路线'
      : mode === 'fire'
        ? '点击红色目标查看修正'
        : mode === 'assault'
          ? '点击目标预览突击路线'
          : '选择恢复进行检定'
  const tiles = modes
    .map(
      (k) =>
        `<button data-mode="${k}" ${actions.some((a) => a.kind === k) ? '' : 'disabled'} class="${k === mode ? 'chosen' : ''}">${icon(k)}${labels[k]}</button>`,
    )
    .join('')
  return `<div class="unitline">${u.image ? `<button data-do="database" data-face="${art(u).split('/').at(-1)}" title="查看单位数据库"><img src="${art(u)}" alt="${u.name}"></button>` : '<b>?</b>'}
    <div><strong>${u.name.replace('排', '排 · ')}</strong> <span class="tagline">${status(u)}</span>
    <p>${icon('pin')}${u.hex} <span>${names[u.side]}${u.image ? '步兵' + (u.steps === 2 ? '班' : '组') : ''}</span></p></div>
    ${selectors.length > 1 ? `<button class="switch" data-do="units" title="切换单位">${icon('more')}</button>` : ''}</div>
    ${
      u.image
        ? `<div class="ratings">${[
            ['素质', u.quality],
            ['火力', u.sav],
            ['射程', u.range],
            ['突击', u.av],
          ]
            .map(([k, n]) => `<span>${k}<b>${n}</b></span>`)
            .join('')}</div>`
        : ''
    }
    ${unitMarks(v, u)}
    ${actions.length ? '<div class="tiles">' + tiles + '</div>' : ''}
    ${pick ? choice(pick) + (pick.hex && v.units.some((t) => t.hex === pick.hex) ? hexMarks(v, pick.hex) : '') : `<div class="hint">${hint}${same.length ? ' <b>' + same.length + ' 处可选</b>' : ''}</div>`}`
}
export function sidebar(
  v: View,
  selected: string,
  mode: string,
  auto: boolean,
  review: boolean,
  pick?: Action,
) {
  const u = v.units.find((t) => t.id === selected)
  const title = {
    act: '激活行动',
    react: '反应行动',
    select: '选择作战排',
    fire: '火力结算',
    assault: '突击结算',
    adjust: '回合收尾',
    initiative: '主动权',
    time: '时间流逝',
    cleanup: '清理',
    end: '推演结束',
  }[v.phase]
  const pass = v.actions.find((a) => a.kind === 'pass')
  const force = v.actions.some((a) => a.mandatory)
  const decisions = v.actions.filter((a) => !a.unit && a.kind !== 'pass')
  const lead = v.result?.winner ?? v.actor
  let body = ''
  if (review)
    body = `<h2>第 ${v.step} 步</h2><p>${v.log.at(-1)?.text ?? ''}</p><button class="commit" data-do="live">返回当前对局</button>`
  else if (v.result)
    body = `<h2>${names[v.result.winner]}获胜</h2><p>${v.result.reason} · 进攻得分 ${v.score.total}</p><button class="commit" data-do="report">查看战报与回放 ${icon('next')}</button><button data-do="new" class="wide">新建推演</button>`
  else if (decisions.length) {
    const note =
      v.phase === 'select'
        ? '选择本次行动的排，或尝试联合激活。'
        : v.phase === 'fire'
          ? v.markers.length
            ? '每枚标记单独掷骰，同一目标格只取最高结果。'
            : '本回合没有待结算的火力。'
          : v.phase === 'assault'
            ? '选择突击结算顺序。'
            : '按时间表掷骰，检查伤亡、隐匿和任务胜负。'
    body = `<p>${note}</p>${v.markers.map((m) => `<div class="marker">${m.from} → ${m.hex}<button class="rule-link" data-do="marks" data-face="${m.file}"><img width="32" style="vertical-align:middle" src="/assets/mark/${m.file}" alt=""> DRM ${signed(m.drm)}</button></div>`).join('')}
      ${decisions.map((a) => actionButton(a)).join('')}`
  } else {
    if (u) body = unitPanel(v, u, mode, pick)
    else body = '<p>本环节已无其他可执行行动。</p>'
    if (!pick && pass) body += actionButton(pass)
    if (!pass && force) body += '<small class="warn">须先完成强制行动 · ' + ruleLink('9.1') + '</small>'
  }
  const phaseRef = phaseRules[v.phase]
  $('#command').innerHTML =
    `<div class="paneltitle">${badge(lead)}<b>${names[lead]} · ${title}</b>${ruleLink(phaseRef, '§ ' + phaseRef)}<span class="lit">${review ? '回放' : auto ? '演示中' : v.result ? '已结束' : v.phase === 'react' ? '反应中' : v.active === v.actor ? '主动方' : '反应方'}</span></div><div class="body">${body}${trackMarks(v)}</div>`
  $('#history').innerHTML =
    `<div class="paneltitle">${icon('log')}<b>裁判记录</b><button data-do="log">全部记录 ${icon('expand')}</button></div><div class="entries">${logMarkup(v)}</div>`
  $('#auto').innerHTML = icon(auto ? 'pause' : 'play') + (auto ? '暂停推演' : '自动推演')
  $('#auto').classList.toggle('playing', auto)
  for (const b of document.querySelectorAll<HTMLButtonElement>('.auto button'))
    b.disabled = review || !!v.result
  $('#playback').hidden = !review
  if (review)
    $('#playback').innerHTML =
      `<button data-do="prev">${icon('back')}</button><span>回放 ${v.step} / ${v.length}</span><input type="range" id="slider" min="0" max="${v.length}" value="${v.step}" aria-label="回放步数"><button data-do="next">${icon('next')}</button><button data-do="live">退出回放</button>`
}
