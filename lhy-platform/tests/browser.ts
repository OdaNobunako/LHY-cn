import { newGame } from '../packages/platform/session.ts'
import { chromium } from 'playwright-core'
import { once } from 'node:events'
import { join } from 'node:path'
import { mkdirSync, mkdtempSync } from 'node:fs'
import assert from 'node:assert/strict'
import { createApp } from '../server/http.ts'
import { root } from '../tools/catalog.ts'

const out = join(root, 'test-results')
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const app = createApp(mkdtempSync(join(out, 'run-')))
app.listen(0, '127.0.0.1')
await once(app, 'listening')
const address = app.address()
assert(address && typeof address !== 'string')
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.setDefaultTimeout(4500)
const errors: string[] = []
page.on('pageerror', (e) => {
  console.error(e)
  errors.push(e.message)
})
page.on('response', (r) => {
  if (r.status() >= 400) errors.push(r.url())
})
const shot = async (name: string) => page.screenshot({ path: join(out, name + '.png'), fullPage: true })
const click = async (s: string) => page.locator(s).first().click()
const btn = async (s: string) => click('[data-do="' + s + '"]')
try {
  await page.goto('http://127.0.0.1:' + address.port + '/#tutorial')
  await page.waitForSelector('.hex.move')
  await page.waitForLoadState('networkidle')
  await shot('board')
  await click('.unitline [data-face]')
  await page.waitForSelector('#unitList article')
  assert.equal(await page.locator('#unitList article').count(), 1)
  await click('[data-fire="small"]')
  assert.equal(await page.inputValue('#trial [name=sav]'), '1')
  await click('#trial .commit')
  await page.waitForSelector('#outcome h3')
  await click('#outcome [data-do="marks"]')
  await page.waitForSelector('#markList img')
  assert.equal(await page.locator('#markList img').count(), 1)
  await btn('close')
  await page.setViewportSize({ width: 390, height: 844 })
  await shot('mobile')
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
  await page.setViewportSize({ width: 1366, height: 768 })
  await btn('los')
  await click('[data-cell="F4"] polygon')
  await click('[data-cell="F6"] polygon')
  await page.getByText(/2 格 · 视线畅通/).waitFor()
  await click('#measure [data-ref="4.2"]')
  await page.locator('#book-detail h2').filter({ hasText: '视线' }).waitFor()
  await btn('close')
  await btn('los')
  await click('[data-mode="fire"]')
  await click('[data-unit="GE.1.1.3"]')
  await page.locator('#modal p').filter({ hasText: '视线受阻于 E6' }).waitFor()
  await click('#modal [data-ref="4.2.1"]')
  await page.locator('#book-detail h2').filter({ hasText: '§ 4.2.1' }).waitFor()
  await btn('close')
  await click('[data-unit="GE.1.1.2"]')
  await shot('fire')
  await click('.proposal [data-ref="11.3.3a"]')
  await page.waitForSelector('#book-detail > .book-focus')
  await click('#book-detail .english summary')
  await page.waitForSelector('#book-detail .english[open] .book-focus')
  await btn('close')
  await page.waitForSelector('.proposal')
  await click('[data-action^="fire/"]')
  await page.waitForSelector('#pieces image[href^="/assets/mark/Mkr_SADRM."]')
  await page.waitForSelector('.unitline:has-text("1班")')
  await click('#grid [data-cell="G4"] polygon')
  await click('[data-action^="move/"]')
  await page.getByText(/G3 → G4/).waitFor()
  await click('[data-action="pass"]')
  await page.getByText('德军 · 反应行动').waitFor()
  await click('[data-action="pass"]')
  await click('[data-action="resolve"]')
  await page.waitForSelector('[data-action="finish"]')
  await btn('report')
  await btn('replay')
  await page.waitForSelector('#slider')
  await btn('next')
  await page.getByText('回放 1 / 5').waitFor()
  await btn('live')
  await page.waitForSelector('[data-action="finish"]')
  await page.reload()
  await page.waitForSelector('[data-action="finish"]')
  await click('.entry [data-ref]')
  await page.waitForSelector('#book-detail h2')
  await btn('close')
  await btn('help')
  const search = page.locator('#book-q')
  await search.fill('11.4.0.4')
  await page.locator('#book-detail h2').filter({ hasText: '榴弹发射器恢复' }).waitFor()
  await search.fill('隐匿')
  await page.locator('#book-detail h2').filter({ hasText: '隐匿' }).waitFor()
  await shot('rulebook')
  await search.fill('')
  await page.locator('#book-chapter').selectOption('23')
  await page.locator('#book-detail h2').filter({ hasText: '自定义任务' }).waitFor()
  await click('[data-kind="faq"]')
  await page.locator('#book-tier').selectOption('official')
  await page.getByText('210 条', { exact: true }).waitFor()
  await page.locator('#book-detail h2').filter({ hasText: '官方裁决' }).waitFor()
  await shot('rule-faq')
  await click('[data-kind="chart"]')
  await page.waitForSelector('#book-detail table')
  await shot('rule-chart')
  await page.setViewportSize({ width: 390, height: 844 })
  await click('[data-rule="chart-blind"]')
  await page.locator('#book-detail h2').filter({ hasText: '盲区' }).waitFor()
  await shot('rule-mobile')
  assert(
    await page.evaluate(
      () => document.querySelector('dialog')!.scrollWidth <= document.querySelector('dialog')!.clientWidth,
    ),
  )
  await click('[data-trial="blind"]')
  await click('#trial .commit')
  await page.getByText('盲区 2 格', { exact: true }).waitFor()
  await page.setViewportSize({ width: 1366, height: 768 })
  await click('#modal [data-do="help"]')
  await btn('trials')
  await click('#trial .commit')
  await page.getByText('目标被摧毁').waitFor()
  await click('[data-trial="mine"]')
  await click('#trial .commit')
  await page.getByText('无影响', { exact: true }).waitFor()
  for (const kind of [
    'time',
    'assault',
    'destroy',
    'recovery',
    'fate',
    'coordination',
    'small',
    'support',
    'repair',
  ]) {
    await click('[data-trial="' + kind + '"]')
    await click('#trial .commit')
    await page.waitForSelector('#outcome h3')
  }
  await btn('close')
  await btn('catalog')
  await page.waitForSelector('.gallery img')
  assert.equal(await page.locator('.gallery a').count(), 51)
  await btn('maps')
  await page.waitForSelector('#atlas [data-hex]')
  assert.equal(await page.locator('#atlas [data-hex]').count(), 148)
  assert.equal(await page.locator('[data-sector]').count(), 3)
  await page.locator('#atlasInfo h3').filter({ hasText: 'G6 开阔地' }).waitFor()
  await shot('maps')
  await page.fill('#atlasSearch', 'e4')
  await page.locator('#atlasInfo h3').filter({ hasText: '茂密森林' }).waitFor()
  await click('[data-sector="41"]')
  await page.waitForSelector('#atlas image[href="/assets/sector/41"]')
  await page.locator('#atlasInfo h3').filter({ hasText: 'F6 木制建筑' }).waitFor()
  assert.equal(await page.locator('#atlasMission [data-mission="T05"]').count(), 1)
  assert.equal(await page.locator('#atlasMission [data-scenario=M44]').count(), 1)
  await page.selectOption('#atlasLayer', { label: '掩蔽道路 · 21' })
  await page.waitForLoadState('networkidle')
  await shot('maps-41')
  await page.fill('#atlasSearch', 'F2')
  await page.locator('#atlasInfo h3').filter({ hasText: '林木线道路' }).waitFor()
  await click('[data-sector="11"]')
  await click('#atlas [data-hex="E5"] polygon')
  await page.locator('#atlasInfo').getByText('石墙').waitFor()
  await click('#atlasInfo [data-hex="D4"]')
  assert.equal(await page.innerText('#atlasInfo h3 b'), 'D4')
  await page.selectOption('#atlasLayer', { label: '墙边 · 7' })
  await page.setViewportSize({ width: 390, height: 844 })
  await shot('maps-mobile')
  assert(
    await page.evaluate(() => {
      const dialog = document.querySelector('dialog')!
      return dialog.scrollWidth <= dialog.clientWidth
    }),
  )
  await page.setViewportSize({ width: 1366, height: 768 })
  const legacy = async (mission: string) =>
    page.locator('#input').setInputFiles({
      name: 'training.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(newGame(mission, 1))),
    })
  await legacy('T11')
  await page.waitForSelector('#art[href="/assets/sector/11"]')
  await page.waitForSelector('#grid [data-cell="K1"]')
  await shot('map11')
  await btn('los')
  await click('#grid [data-cell="C5"] polygon')
  await click('#grid [data-cell="F5"] polygon')
  await page.locator('#measure').filter({ hasText: '石墙' }).waitFor()
  await btn('los')
  await btn('new')
  await legacy('T03')
  await page.waitForSelector('#art[href="/assets/sector/3"]')
  await page.waitForSelector('#grid [data-cell="G4"] .move')
  await click('#grid [data-cell="G4"] .move')
  await click('[data-action^="move/"]')
  await page.waitForSelector('#pieces [data-cell="G4"]')
  await page.reload()
  await page.waitForSelector('#art[href="/assets/sector/3"]')
  await page.waitForSelector('#pieces [data-cell="G4"]')
  assert.equal(await page.innerText('#sector'), '分区 03')
  await btn('catalog')
  await btn('cards')
  await page.waitForSelector('[href="/assets/mission/1"]')
  await click('#modal [data-do="marks"]')
  await page.waitForSelector('#markList img')
  assert.equal(await page.innerText('#markPages span'), '169 / 169 条 · 206 张图')
  await page.setViewportSize({ width: 390, height: 844 })
  assert(
    await page.evaluate(() => {
      const el = document.querySelector('#modal')!
      return el.scrollWidth <= el.clientWidth
    }),
  )
  await page.setViewportSize({ width: 1366, height: 768 })
  await click('#markNext')
  await page.selectOption('#markFilters [name=army]', 'SU')
  await page.fill('#markFilters input', '近卫军')
  assert.equal(await page.locator('#markList img').count(), 3)
  await click('#markFilters button')
  await page.fill('#markFilters input', 'US.AB.FO.A_B.FIX.png')
  assert.equal(await page.locator('#markList img').count(), 2)
  await click('#modal [data-do="database"]')
  await page.waitForSelector('#unitList img')
  await page.fill('#unitFilters input', '')
  await page.selectOption('#unitFilters [name=army]', 'SU')
  assert.equal(await page.locator('#unitPages span').innerText(), '220 / 867 条')
  await page.fill('#unitFilters input', '近卫军')
  assert.equal(await page.locator('#unitPages span').innerText(), '100 / 867 条')
  await page.selectOption('#unitFilters [name=ability]', 'dummy')
  assert.equal(await page.locator('#unitList article').count(), 4)
  assert.equal(await page.locator('#unitList button').count(), 0)
  await page.selectOption('#unitFilters [name=ability]', '')
  await page.fill('#unitFilters input', 'GD.T.1.1.1')
  await page.selectOption('#unitFilters [name=side]', 'back')
  assert.equal(await page.locator('#unitList article').count(), 1)
  assert.equal(await page.locator('#unitList button').count(), 0)
  await page.selectOption('#unitFilters [name=side]', 'front')
  await click('#unitList button')
  assert.equal(await page.inputValue('#trial [name=atv]'), '5')
  await click('#trial .commit')
  await page.waitForSelector('#outcome h3')
  await btn('close')
  await btn('new')
  await legacy('T02')
  await page.waitForSelector('[data-action="coordinate"]')
  await btn('auto')
  await page.waitForSelector('#auto.playing')
  await btn('auto')
  await page.waitForSelector('#auto:not(.playing)')
  await btn('save')
  const attack = {
    ...newGame('T01', 1),
    actions: ['fire/US.A.1.2/G8', 'move/US.A.1.1/G6', 'move/US.A.1.3/F5', 'pass', 'assault/GE.1.1.1/G6'],
  }
  await page.locator('#input').setInputFiles({
    name: 'attack.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(attack)),
  })
  const arrow = '.assault-mark[data-cell="G7"][data-target="G6"] image[href="/assets/mark/GE.Assault_B.png"]'
  await page.waitForSelector(arrow)
  await page.reload()
  await page.waitForSelector(arrow)
  await click('[data-action="pass"]')
  await page.waitForSelector('.assault-mark[data-cell="G6"] image[href="/assets/mark/GE.Assault_F.png"]')
  assert.equal(await page.locator(arrow).count(), 0)
  await click('[data-action="resolve"]')
  await click('[data-action="resolve/G6"]')
  await page.waitForSelector('[data-action="finish"]')
  assert.equal(await page.locator('.assault-mark').count(), 0)
  await btn('save')
  await page.locator('#input').setInputFiles({
    name: 'practice.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(newGame('T01', 15))),
  })
  await page.waitForSelector('.hex.move')
  await btn('auto')
  await page.getByText('推演结束', { exact: false }).waitFor({ timeout: 60000 })
  await btn('report')
  await page.waitForSelector('.bars')
  await shot('report')
  await btn('close')
  await shot('end')
  assert(
    await page.evaluate(() => document.querySelector('#map')!.getBoundingClientRect().bottom < innerHeight),
  )
  assert.deepEqual(errors, [])
  console.log(
    'PASS desktop, mobile, LOS, moves, shots, reaction, resolution, replay, reload, catalog, automation',
  )
} catch (e) {
  await shot('failure')
  console.error(errors)
  throw e
} finally {
  await browser.close()
  app.close()
}
