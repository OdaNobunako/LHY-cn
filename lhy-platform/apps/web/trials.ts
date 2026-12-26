import type { UnitFace } from '../../packages/content/units.ts'
import { $, api, references } from './ui.ts'
import { open } from './dialogs.ts'
import type { Trial, lookup } from '../../packages/rules/tables.ts'
const number = (label: string, name: string, value: number, min: number, max: number) =>
  `<label>${label}<input type="number" name="${name}" value="${value}" min="${min}" max="${max}" required></label>`
const flag = (name: string, label: string) => `<label>${label}<input type="checkbox" name="${name}"></label>`
const extra = number('其余修正合计', 'extra', 0, -20, 20)
const quality = number('适用素质', 'quality', 6, 1, 10)
const fields = {
  small: `${number('轻武器火力值 SAV', 'sav', 1, -10, 12)}
<label>武器射程<select name="range">${[1, 2, 3, 4, 8, 10, 12, 15].map((n) => `<option ${n === 8 ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
${number('距离（格）', 'distance', 6, 1, 15)}${quality}${extra}${flag('broken', '目标已混乱')}${flag('underscored', '射程带下划线')}`,
  recovery:
    quality +
    flag('regroup', '重组恢复（否则混乱恢复）') +
    flag('suppressed', '被压制') +
    flag('leader', '军官协助') +
    flag('elite', '精英') +
    flag('eastern', '苏联或日本') +
    flag('hero', '步兵且五格内有合法英勇目标'),
  blind:
    number('高差', 'height', 2, 1, 5) +
    number('距遮挡地形（格）', 'distance', 6, 1, 20) +
    flag('special', '相邻森林或视线穿过建筑、林木线'),
  support: flag('platoon', '迫击炮排（否则为组）') + flag('extend', '延伸（否则为恢复）'),
  fate: flag('eastern', '对手为苏联或日本'),
  time: '',
  coordination: number('联合激活修正', 'extra', 0, -10, 10),
  assault: number('双方修正后突击值之差', 'extra', 2, -40, 40),
  destroy: number('摧毁车辆修正合计', 'extra', 2, -10, 30),
  armor: '',
  mine: '',
  repair: '',
}
export function trials(kind: Trial['kind'] = 'armor', weapon?: UnitFace) {
  const tabs = [
    ['armor', '反坦克火力'],
    ['repair', '故障恢复'],
    ['mine', '雷区效果'],
    ['small', '轻武器'],
    ['assault', '突击'],
    ['destroy', '摧毁车辆'],
    ['recovery', '步兵恢复'],
    ['blind', '盲区'],
    ['support', '迫击炮'],
    ['coordination', '联合激活'],
    ['fate', '命运'],
    ['time', '时间'],
  ]
  open(
    '规则试算',
    `<p><button class="rule-link" data-do="help">返回规则库</button>　独立查表，不消耗对局骰子。</p>
    <div class="tabs trial-tabs">${tabs.map(([key, name]) => `<button class="${key === kind ? 'chosen' : ''}" data-trial="${key}">${name}</button>`).join('')}</div>
    ${weapon ? `<p><button class="rule-link" data-do="database">返回单位数据库</button>　${weapon.file} · ${kind === 'armor' ? 'ATV ' + weapon.atv : 'SAV ' + weapon.sav} · 射程 ${kind === 'armor' ? weapon.atRange : weapon.range} 格</p>` : ''}
<form id="trial">
      ${kind === 'blind' ? '' : number(kind === 'fate' ? '主动权原骰 10 后的命运骰' : 'D10 骰点', 'roll', 8, 1, 10)}${fields[kind]}
      ${
        kind === 'armor'
          ? `
        ${number('目标 AFV 正面装甲 AV', 'armor', 8, 0, 30)}
        <label>侧击时填侧后装甲 AEV<input type="number" name="aev" min="0" max="30" placeholder="正面射击留空"></label>
        ${number('反坦克火力值 ATV', 'atv', 3, -10, 12)}
        <label>武器射程<select name="range">${[3, 4, 5, 12, 15, 18, 21, 24, 30].map((r) => `<option value="${r}" ${r === 21 ? 'selected' : ''}>${r === 3 ? 'LATW' : r}</option>`).join('')}</select></label>
        ${number('目标距离（格）', 'distance', 10, 1, 30)}
        ${number('其余修正合计', 'extra', 0, -20, 20)}
        <label>目标正在移动<input type="checkbox" name="moving" checked></label>`
          : ''
      }
      ${kind === 'mine' ? '<label>进入雷区的目标<select name="target"><option value="afv">装甲战斗车辆</option><option value="soft">战斗车辆或运输车</option><option value="foot">非车辆堆叠</option></select></label>' : ''}
      <button type="submit" class="commit">计算判定结果</button>
    </form><div id="outcome" aria-live="polite"></div>`,
  )
  const form = $<HTMLFormElement>('#trial')
  if (weapon) {
    const input = (name: string) => form.elements.namedItem(name) as HTMLInputElement
    const field = kind === 'armor' ? 'atv' : 'sav'
    const limit = kind === 'armor' ? weapon.atRange! : weapon.range!
    input(field).value = String(weapon[field])
    input(field).readOnly = true
    const range = form.querySelector('select')!
    range.replaceChildren(new Option(String(limit)))
    range.disabled = true
    input('distance').max = String(limit)
    input('distance').value = String(Math.min(+input('distance').value, limit))
  }
  form.oninput = () => $('#outcome').replaceChildren()
  form.onsubmit = async (e) => {
    e.preventDefault()
    const data = new FormData(form)
    if (data.get('aev') === '') data.delete('aev')
    const values = Object.fromEntries(Array.from(data, ([k, v]) => [k, k === 'target' ? v : Number(v)]))
    for (const el of form.querySelectorAll<HTMLInputElement>('input[type=checkbox]'))
      Object.assign(values, { [el.name]: el.checked })
    try {
      const r = await api<ReturnType<typeof lookup> & { mark?: string }>('trial', {
        kind,
        ...values,
        weapon: weapon?.file,
      })
      if (form.isConnected)
        $('#outcome').innerHTML =
          `<h3>${r.result}</h3>${r.mark ? `<button class="rule-link" data-do="marks" data-face="${r.mark}"><img width="58" style="vertical-align:middle" src="/assets/mark/${r.mark}" alt=""> 查看火力标记</button>` : ''}<p>${r.detail}</p>查看条文 ${references(r.ref)}　<a target="_blank" rel="noopener" href="/assets/rules.pdf#page=${r.page}">中文 PDF ↗</a>`
    } catch (err) {
      if (form.isConnected) $('#outcome').textContent = err instanceof Error ? err.message : '试算失败'
    }
  }
}
