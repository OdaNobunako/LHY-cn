import type { Board, View } from '../../packages/platform/session.ts'
import type { Catalog } from '../../tools/catalog.ts'
import { $, api, art, badge, icon, icons, names, signed, status } from './ui.ts'
import { logMarkup } from './panels.ts'

export const modal = $<HTMLDialogElement>('#modal')
export function open(title: string, body: string, wide = false) {
  modal.className = wide ? 'large' : ''
  modal.innerHTML = `<div class="caption"><h2>${title}</h2><button data-do="close" aria-label="关闭">${icon('close')}</button></div><div class="contents">${body}</div>`
  icons()
  if (!modal.open) modal.showModal()
}
let index: Catalog
export async function show(what: string, v: View, b: Board) {
  const m = v.mission
  if (what === 'catalog' || what === 'cards') {
    index ??= await api<Catalog>('catalog')
    const maps = what === 'catalog'
    const panels = maps
      ? index.maps.map((n) => ({ src: '/assets/sector/' + n, label: '第 ' + n + ' 分区' }))
      : index.cards.map((c) => ({
          src: c.src,
          label: '任务 ' + c.src.split('/').at(-1) + (c.saved ? ' · 含存档' : ''),
        }))
    open(
      '模组资料 · Europe ' + index.version,
      `<p>当前模组包含 ${index.saves} 个 VASSAL 存档与 ${Object.values(index.counters).reduce((a, b) => a + b, 0)} 张单位图片。剧本 1、8 和 44 支持按卡面布阵和自动结算。</p>
      <div class="tabs"><button data-do="catalog" class="${maps ? 'chosen' : ''}">分区原图 ${index.maps.length}</button>
      <button data-do="cards" class="${!maps ? 'chosen' : ''}">任务卡 ${index.cards.length}</button><button data-do="maps">地图数据库</button><button data-do="database">单位数据库</button><button data-do="marks">标记数据库</button><button data-do="scenarios">剧本数据库</button></div>
      <div class="gallery">${panels.map((p) => `<a href="${p.src}" target="_blank" rel="noopener"><img loading="lazy" src="${p.src}" alt="${p.label}"><span>${p.label} ${icon('expand')}</span></a>`).join('')}</div>`,
      true,
    )
  }
  if (what === 'units')
    open(
      '切换单位',
      v.units
        .map(
          (
            u,
          ) => `<button class="row" data-piece="${u.id}">${u.image ? `<img src="${art(u)}" alt="">` : badge(u.side)}${names[u.side]} · ${u.name} / ${u.hex}
    <small>${status(u)}${v.actions.some((a) => a.unit === u.id) ? ' · 可行动' : ''}</small></button>`,
        )
        .join(''),
    )
  if (what === 'mission')
    open(
      m.id + ' · ' + m.title,
      `<p>${m.description}</p>
    ${b.halfHexes ? '<button class="rule-link" data-do="maps">查看本图地形 →</button>' : ''}
    <p>美军须在 ${m.limit} 分钟的时限内达成任务。超时当回合先检查目标。${v.version === 'training-4.3.1' ? '旧版存档沿用原有胜负条件。' : '回合结束时若进攻得分超过 ' + m.maxScore + ' 分，美军失败。'}双方伤亡差超过 ${m.cdl} 点时，损失较多方直接落败。</p>
    <p>进攻得分 = 流逝时间 + 伤亡点数。美军比德军多损失 1 点兵力加 4 分，多损失 2 点及以上按每点 3 分计算。德军损失更多时相应扣分。</p>
    <p>目前为 ${v.elapsed} 分钟，伤亡修正 ${signed(v.score.cp)}，合计 ${v.score.total} 分。</p><button class="commit" data-do="guide">查看教学规则</button>`,
    )
  if (what === 'new')
    open(
      '新建推演',
      `<h3>剧本推演</h3>
      <button class="row" data-do="scenarios" data-scenario="M01"><b>01　孤军奋战</b><small>On Their Own · 11 号图 →</small></button>
      <button class="row" data-do="scenarios" data-scenario="M44"><b>44　诺伊鲍尔上校</b><small>Oberst Neubauer · 41 号图 →</small></button>
      <button class="row" data-do="scenarios" data-scenario="M08"><b>08　黑猫布鲁斯</b><small>Black Cat Blues · 11 + 3 号图 →</small></button>
      <p>可选人机对战或同机轮流操作 · 自动结算和保存。点击剧本查看部署和胜负条件。</p>
      <h3>练习剧本 · 自动裁判</h3><button class="rule-link" data-do="maps">地图数据库 →</button>
      ${[
        ['T01', '路口争夺战', '步兵基础 · 夺取 F7 路口', '09'],
        ['T02', '双翼合击', '两排步兵与军官 · 60 mm 和 8 cm 迫击炮', '09'],
        ['T03', '装甲交锋', '坦克对战 · 谢尔曼对四号坦克', '03'],
        ['T04', '近卫军与伞兵', '苏联近卫军对德国伞兵 · 双方精英', '11'],
        ['T05', '长街争夺战', '村落与掩蔽道路 · 夺取 F6 村口', '41'],
      ]
        .map(
          ([id, t, d, sector]) =>
            `<button class="scenario" data-mission="${id}"><span class="tag">${id}</span> <strong>${t}</strong><p>${d}</p><small>第 ${sector} 分区</small>${icon('next')}</button>`,
        )
        .join('')}
      <button class="rule-link" data-do="scenarios" data-scenario="T01">练习人机对战、说明与存档 →</button>`,
    )
  if (what === 'guide')
    open(
      '推演指引与规则',
      `<h3>同机轮流操作</h3>
    <p>先选己方算子，再选移动、射击或突击。点击高亮目标格并确认。重叠单位可从单位卡右侧切换。视线工具可测任意两格。</p>
    <p>结束激活后，交给面板所示的一方反应。连续两次跳过就结束本次激活周期。射击先放修正标记，所有排完成激活后统一结算。</p>
    <p>“示范一步”会实际走一步。“自动推演”会替双方继续行动，可随时暂停接手。“战报回放”只读，不会改变当前进度。</p>
    <h3>教学规则 · ${v.version}</h3>
    <p>规则库覆盖全书与问答。本局自动裁判只处理下述教学范围。旧版存档按原裁定重放，新局回合结束时也会检查得分上限。</p>
    <p>第 ${m.sector} 分区 · ${b.halfHexes ? '含边界半格' : '仅完整格'} · 日间步兵。指挥有效，首回合美军先手。未启用军官实体、受限反应、随机事件、英勇、车辆和炮兵。建筑使用整格遮挡，移动自动选路线，撤退按教学优先级处理。隐匿只用于同机演示。</p>
    <button class="commit" data-do="help">查阅规则库</button><button class="row" data-do="trials">规则试算</button><div class="links">${[
      ['rules.pdf', '系列规则 PDF'],
      ['aid1', '提示卡 01 · 火力与突击'],
      ['aid2', '提示卡 02 · 地形与恢复'],
      ['track', '时间、伤亡与流程表'],
    ]
      .map(
        ([id, title]) =>
          `<a target="_blank" rel="noopener" class="row" href="/assets/${id}">${title}${icon('expand')}</a>`,
      )
      .join('')}</div>`,
    )
  if (what === 'log') open('裁判记录 · 最新在前', logMarkup(v, true))
  if (what === 'report')
    open(
      '战报与回放',
      `<h3>${m.title} · ${v.result ? names[v.result.winner] + '获胜' : '对局进行中'}</h3>
    <p>${v.result?.reason ?? '第 ' + v.turn + ' 回合'}　进攻得分 ${v.score.total} = 时间 ${v.elapsed} + 伤亡点数 (${signed(v.score.cp)})</p>
    ${v.report.stats
      .map(
        (
          t,
        ) => `<div class="summary">${badge(t.side)} ${names[t.side]}　损失 ${t.loss}　射击 ${t.shots}　突击 ${t.charges}　掷骰 ${t.rolls}
      <div class="bars">${t.histogram.map((n, i) => `<span><small>${n}</small><b style="height:${Math.max(1, (n * 48) / Math.max(1, ...t.histogram))}px"></b>${i + 1}</span>`).join('')}</div></div>`,
      )
      .join('')}
      <button class="commit" data-do="replay">从第 0 步回放 · 共 ${v.length} 步 ${icon('play')}</button>`,
    )
  if (what === 'save') {
    const recent = JSON.parse(localStorage.getItem('lhy-recent') ?? '[]') as string[]
    open(
      '本机存档',
      `<button data-do="scenarios" class="rule-link">继续剧本 1、8 或 44 →</button><p>每步自动保存。导出文件含随机种子和完整行动记录。导入会创建独立对局，原进度保留。</p>
      <a class="row" href="/api/export?id=${v.id}" download>导出当前对局 · JSON ${icon('download')}</a>
      <button class="row" data-do="import">导入存档 ${icon('save')}</button><h3>最近使用</h3>
      ${recent
        .filter((t) => /^[0-9a-f-]{36}$/.test(t))
        .map(
          (id) =>
            `<button class="row" data-load="${id}">${id === v.id ? '本局' : '对局'} · ${id.slice(0, 8)} <small>${id === v.id ? m.title : '继续推演'}</small></button>`,
        )
        .join('')}`,
    )
  }
}
