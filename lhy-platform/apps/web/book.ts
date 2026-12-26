import { $, api, icon, icons, phaseRules } from './ui.ts'
import { modal, open } from './dialogs.ts'
import type { RuleDetail, RuleHit, ruleInfo, searchRules } from '../../packages/rulebook/index.ts'
import type { View } from '../../packages/platform/session.ts'

const esc = (v: unknown) =>
  String(v)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
function external(url: string, label: string) {
  return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)} ↗</a>`
}
const captions = { rule: '条文', chart: '速查表', faq: '问答' }
const tierNames = {
  official: '官方裁决',
  rulebook: '规则书释义',
  consensus: '社区共识',
  interpretation: '未确认解读',
}
const aids = { aid1: '提示卡 01', aid2: '提示卡 02', track: 'Game Trax' }
const trialLinks: Record<string, string> = {
  anti: 'armor',
  repair: 'repair',
  mine: 'mine',
  blind: 'blind',
  assault: 'assault',
  time: 'time',
  support: 'support',
  recovery: 'recovery',
  fate: 'fate',
  small: 'small',
  destroy: 'destroy',
  coordination: 'coordination',
}
const jump = (id: string, title: string, style = '') =>
  `<button data-rule="${esc(id)}" class="${style}">${esc(title)}</button>`
function hitMarkup(hit: RuleHit) {
  const code = hit.tier ? tierNames[hit.tier] : hit.chapter ? hit.id : captions[hit.kind]
  return `<button class="book-hit" data-rule="${esc(hit.id)}"><span>${esc(code)}</span><b>${esc(hit.title)}</b></button>`
}
function tableHtml(rows: (string | number)[][]) {
  const [head, ...body] = rows
  return `<div class="table-scroll"><table><thead><tr>${head.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
 <tbody>${body.map((row) => `<tr>${row.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
}
// Only a small, escaped subset of source Markdown is needed: emphasis and tables.
function prose(text: string, anchor: string) {
  const rows = text.split('\n')
  const parts: string[] = []
  for (let i = 0; i < rows.length; i++) {
    const line = rows[i].trim()
    if (!line) continue
    if (line.startsWith('|')) {
      const grid: string[][] = []
      for (; i < rows.length && rows[i].trim().startsWith('|'); i++) {
        if (!/^\|[\s:|-]+\|$/.test(rows[i]))
          grid.push(
            rows[i]
              .trim()
              .split('|')
              .slice(1, -1)
              .map((t) => t.trim().replaceAll('**', '')),
          )
      }
      i--
      if (grid.length) parts.push(tableHtml(grid))
      continue
    }
    const clean = line.replace(/^#+ /, '')
    const focus = anchor && clean.replaceAll('**', '').toLowerCase().startsWith(anchor)
    parts.push(
      `<p${focus ? ' class="book-focus"' : ''}>${esc(clean)
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/\*([^*]+)\*/g, '<em>$1</em>')}</p>`,
    )
  }
  return parts.join('')
}

function renderDetail(r: RuleDetail, requested: string) {
  const ref = requested.toLowerCase()
  const anchor = r.aliases.some((x) => x.toLowerCase() === ref)
    ? /^\d+\.[iv]+$/i.test(ref)
      ? ref.slice(2) + '.'
      : /[a-z]$/.test(ref)
        ? ref.slice(-1) + ')'
        : ref === '6.ii.4'
          ? '4.'
          : ''
    : ''
  const aidsList = r.linked.filter((h) => h.kind === 'chart')
  const faqList = r.linked.filter((h) => h.kind === 'faq')
  const related = r.linked.filter((h) => h.kind === 'rule')
  const label = r.tier ? tierNames[r.tier] : r.chapter ? '§ ' + r.id : captions[r.kind]
  const pages = r.page
    ? '中文 PDF 第 ' + r.page + (r.lastPage !== r.page ? '–' + r.lastPage : '') + ' 页'
    : ''
  const source = [
    r.url ? external(r.url, r.kind === 'faq' ? 'RulesPal 问答' : 'RulesPal 原文') : '',
    r.page ? external('/assets/rules.pdf#page=' + r.page, pages) : '',
    r.chart ? external('/assets/' + r.chart.source, aids[r.chart.source]) : '',
  ].join('')
  let body = ''
  if (r.chart) {
    const trial = trialLinks[r.id.slice(6)]
    body =
      tableHtml([r.chart.columns, ...r.chart.rows]) +
      `<p>${esc(r.chart.note)}</p>` +
      (trial ? `<button class="book-trial" data-trial="${trial}">打开此表试算 ${icon('next')}</button>` : '')
  } else if (r.faq) {
    const sources = r.faq.sources.filter(
      (s) => s.url.startsWith('https://') || /^\/last-hundred-yards\//.test(s.url),
    )
    body = `<small>${esc(r.faq.tierLabel)}</small>${prose(r.en, '')}
       ${r.tier === 'interpretation' || r.tier === 'consensus' ? '<p class="book-notice">此项仅供参考，不覆盖规则书或官方裁决。</p>' : ''}
       <details><summary>依据与来源 · ${sources.length}</summary>${prose(r.faq.rationale ?? '', '')}
       ${sources.map((s) => external(new URL(s.url, 'https://www.rulespal.com').href, (s.author || s.role) + ' · ' + (s.section || s.stance))).join('<br>')}</details>`
  } else {
    const english = r.en.replace(/^#{2,3} .*\n/, '').replace(/^\*\*[\d.]+[^*]*\*\*\s*/, '')
    const zh = r.zh.replace(/^[\d.]+/, '').trim()
    const chinese =
      zh === r.title
        ? ''
        : zh.startsWith(r.title + '\n') || zh.startsWith(r.title + '：')
          ? zh.slice(r.title.length + 1)
          : zh
    const primary = chinese || english
    const sample = r.id === 'counter' || r.id === 'capability' || r.id === 'matrix'
    body = `${chinese && english ? `<details class="english"><summary>RulesPal 英文裁决原文</summary>${prose(english, anchor)}</details>` : ''}
       ${chinese ? '<div class="book-section">中文参考 · 本地规则书</div>' : ''}
       ${primary ? prose(primary, anchor) : '<p>本条为分节标题，详见下方关联条文。</p>'}
       ${sample ? external('/assets/rules.pdf#page=' + r.page, '查看中文原表与排版') : ''}
       `
  }
  return `<div class="book-source">${source}</div>
    <h2><span>${esc(label)}</span> ${esc(r.title)}</h2>
    <div class="book-sub">${esc(r.subtitle)}</div>
    ${aidsList.length ? `<div class="book-related">${aidsList.map((h) => jump(h.id, h.title)).join('')}</div>` : ''}
    ${r.rulings.map((n) => `<p class="book-notice">§ ${esc(n.authority)}　${esc(n.note)} ${n.faq ? jump(n.faq, '查看裁决', 'rule-link') : ''}</p>`).join('')}
    ${body}
    ${related.length ? `<div class="book-section">关联条文 · ${related.length}</div><div class="book-related">${related.map((h) => jump(h.id, (h.chapter ? h.id + ' ' : '') + h.title)).join('')}</div>` : ''}
    ${faqList.length ? `<details><summary>相关问答 · ${faqList.length}</summary>${faqList.map(hitMarkup).join('')}</details>` : ''}`
}

let info: typeof ruleInfo
export async function book(v: View, requested?: string) {
  info ??= await api<typeof ruleInfo>('rules/info')
  const phase = phaseRules[v.phase]
  open(
    '规则库 · 最后一百码',
    `
    <div class="book-bar">
     <div>${external(info.site, 'RulesPal')} · ${info.edition} · ${info.versionDate} <small>中文资料供对照，冲突按 RulesPal 裁决。任务特殊规则优先。${v.version === 'training-4.3.1' ? '本局为旧存档，仍沿用原版裁定。' : ''}</small></div>
     <button data-do="guide">推演指引</button><button data-do="trials">规则试算 ${icon('next')}</button>
    </div>
    <div class="book-body">
      <section class="book-find">
        <input id="book-q" type="search" placeholder="条款号、中文或英文关键词" maxlength="100" aria-label="检索规则">
        <div class="book-tabs">
          <button data-kind="rule">条文 ${info.numbered}</button><button data-kind="chart">表格 ${info.charts}</button><button data-kind="faq">问答 ${info.faq}</button>
        </div>
        <select id="book-chapter" aria-label="选择章节"><option value="">全部章节与附表</option>
          ${info.chapterList.map((c) => `<option value="${c.chapter}">${c.id}　${esc(c.title)}</option>`).join('')}
        </select>
        <select id="book-tier" aria-label="筛选问答依据" hidden><option value="">全部问答 · ${info.faqDate}</option>
          ${Object.entries(tierNames)
            .map(([key, title]) => `<option value="${key}">${title}</option>`)
            .join('')}
        </select>
        <div id="book-count"></div>
        <div id="book-list"></div>
      </section>
      <section class="book-read">
        <div class="book-actions">
          <button id="book-back" disabled>${icon('back')} 返回</button>
          ${jump(phase, '本阶段')}
          ${jump('chart-terrain', '地形')}
          ${jump('chart-small', '射程')}
          ${jump('chart-assault', '突击')}
        </div>
        <article id="book-detail" aria-live="polite"></article>
      </section>
    </div>`,
    true,
  )
  modal.classList.add('book')
  modal.scrollTop = 0
  const root = $('.book-body'),
    q = $<HTMLInputElement>('#book-q'),
    chapter = $<HTMLSelectElement>('#book-chapter'),
    tier = $<HTMLSelectElement>('#book-tier')
  const back = $<HTMLButtonElement>('#book-back'),
    list = $('#book-list'),
    detail = $('#book-detail'),
    count = $('#book-count')
  let kind = 'rule',
    querySerial = 0,
    readSerial = 0,
    timer = 0
  const trail: string[] = []
  let current = ''
  function highlight() {
    list
      .querySelectorAll<HTMLButtonElement>('[data-rule]')
      .forEach((b) => b.classList.toggle('current', b.dataset.rule === current))
  }
  async function read(id: string, push = true, scroll = true) {
    const serial = ++readSerial
    try {
      const r = await api<RuleDetail>('rules?id=' + encodeURIComponent(id))
      if (serial !== readSerial || !root.isConnected) return
      if (push && current && current !== r.id) trail.push(current)
      current = r.id
      back.disabled = !trail.length
      detail.innerHTML = renderDetail(r, id)
      detail.scrollTop = 0
      highlight()
      icons()
      const focus = detail.querySelector<HTMLElement>(':scope > .book-focus')
      if (focus) detail.scrollTop = focus.offsetTop - 12

      if (scroll && matchMedia('(max-width: 760px)').matches)
        $('.book-read').scrollIntoView({ block: 'start' })
    } catch {
      if (serial === readSerial) detail.textContent = '无法读取该条文，请按编号检索。'
    }
  }
  async function search(offset = 0, select = true, locate = false) {
    clearTimeout(timer)
    const serial = ++querySerial
    const params = new URLSearchParams({
      kind,
      q: q.value,
      offset: String(offset),
      chapter: kind === 'rule' ? chapter.value : '',
      tier: kind === 'faq' ? tier.value : '',
    })
    try {
      const result = await api<ReturnType<typeof searchRules>>('rules?' + params)
      if (serial !== querySerial || !root.isConnected) return
      const { total, hits } = result
      count.textContent =
        (kind === 'rule' && !chapter.value && !q.value ? '23 章 · 含前言与附表 · ' : '') + total + ' 条'
      if (!offset) list.replaceChildren()
      list.querySelector('.book-more')?.remove()
      list.insertAdjacentHTML(
        'beforeend',
        hits.map(hitMarkup).join('') +
          (offset + hits.length < total
            ? `<button class="book-more" data-more="${offset + hits.length}">加载更多</button>`
            : ''),
      )
      if (!total) list.innerHTML = '<p>没有匹配项，请换个关键词或放宽筛选条件。</p>'
      if (!offset) list.scrollTop = 0
      if (
        locate &&
        kind === 'rule' &&
        !q.value &&
        !chapter.value &&
        /^\d/.test(current) &&
        !list.querySelector('[data-rule="' + current + '"]') &&
        offset + hits.length < total
      ) {
        await search(offset + hits.length, false, true)
        return
      }
      if (select && hits.length) void read(result.exactRef || hits[0].id, true, false)
      else {
        highlight()
        const selected = list.querySelector<HTMLElement>('.current')
        if (selected && locate) list.scrollTop = selected.offsetTop - list.offsetTop - 18
      }
    } catch {
      if (serial === querySerial) count.textContent = '查询失败，请重试'
    }
  }
  function tabs() {
    root
      .querySelectorAll<HTMLButtonElement>('[data-kind]')
      .forEach((el) => el.classList.toggle('current', kind === el.dataset.kind))
    chapter.hidden = kind !== 'rule'
    tier.hidden = kind !== 'faq'
  }
  root.onclick = (e) => {
    const el = (e.target as Element).closest('button')
    if (!el) return
    if (el.dataset.rule) void read(el.dataset.rule)
    if (el === back && trail.length) void read(trail.pop()!, false)
    if (el.dataset.more) void search(+el.dataset.more, false)
    if (el.dataset.kind) {
      kind = el.dataset.kind
      chapter.value = tier.value = ''
      tabs()
      void search()
    }
  }
  chapter.onchange = tier.onchange = () => void search()
  q.oninput = () => {
    clearTimeout(timer)
    ++querySerial
    timer = window.setTimeout(() => void search(), 120)
  }
  q.onkeydown = (e) => {
    if (e.key === 'Enter') void search()
  }
  if (requested?.startsWith('chart-')) kind = 'chart'
  if (requested?.startsWith('faq-')) kind = 'faq'
  tabs()
  await read(requested || phase, false, false)
  await search(0, false, true)
}
