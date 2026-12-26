import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
export const root = resolve(import.meta.dirname, '..')
export const source = resolve(root, '../LHY-Europe.5.0.2')
export function catalog() {
  const images = join(source, 'images')
  const files = new Map<string, string>()
  const add = (id: string, ...parts: string[]) => {
    const file = join(images, ...parts)
    if (!existsSync(file)) throw Error('缺失模组文件 ' + file)
    files.set('/assets/' + id, file)
  }
  const maps: number[] = [],
    cards: { num: number; src: string; saved: boolean }[] = []
  for (const f of readdirSync(join(images, 'map'))) {
    const n = /^Sector_(\d+)_v\d+\.jpg$/i.exec(f)
    if (n) {
      maps.push(+n[1])
      add('sector/' + n[1], 'map', f)
    }
  }
  maps.sort((a, b) => a - b)
  const saves = readdirSync(source).filter((f) => /^Mission \d+\.vsav$/.test(f))
  for (const f of readdirSync(join(images, 'mission')).sort((a, b) =>
    a.localeCompare(b, 'en', { numeric: true }),
  )) {
    const match = /^Mission (\d+)(-\d+)?\..+\.jpg$/i.exec(f)
    if (!match) continue
    const id = 'mission/' + match[1] + (match[2] ?? '')
    cards.push({
      num: +match[1],
      src: '/assets/' + id,
      saved: saves.includes('Mission ' + match[1] + '.vsav'),
    })
    add(id, 'mission', f)
  }
  const counters: Record<string, number> = {}
  for (const side of ['US', 'GE', 'BR', 'SU']) {
    const entries = readdirSync(join(images, 'unit', side)).filter((f) => f.endsWith('.png'))
    counters[side] = entries.length
    for (const f of entries) add('counter/' + f, 'unit', side, f)
  }
  const markerFiles = readdirSync(join(images, 'mark')).filter((f) => /^[\w.-]+\.png$/.test(f))
  for (const f of markerFiles) add('mark/' + f, 'mark', f)
  add('rules.pdf', 'table', '最后一百码规则.pdf')
  add('aid1', 'table', '玩家提示卡_01.png')
  add('aid2', 'table', '玩家提示卡_02.png')
  add('track', 'table', 'LHY Game Trax 2024-01-01.png')
  const module = readFileSync(join(source, 'moduledata'), 'utf8')
  const version = module.match(/<version>(.*?)<\/version>/)?.[1]
  const xml = readFileSync(join(source, 'buildFile.xml'), 'utf8')
  const grid = xml.match(/<VASSAL\.build\.module\.map\.boardPicker\.board\.HexGrid [^>]+>/)?.[0] ?? ''
  const spacing = ['dx', 'dy'].map((k) => Number(grid.match(new RegExp(k + '="([^"]+)"'))?.[1]))
  if (!maps.includes(9) || spacing.some((n) => !Number.isFinite(n))) throw Error('第 9 分区或网格配置缺失')
  return {
    files,
    summary: {
      maps,
      cards,
      counters,
      markerFiles: markerFiles.length,
      saves: saves.length,
      version,
      spacing,
    },
  }
}
export type Catalog = ReturnType<typeof catalog>['summary']
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(catalog().summary, null, 2))
