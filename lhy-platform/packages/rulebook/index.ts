import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import type { charts as sourceCharts } from '../../tools/charts.ts'

const db = new DatabaseSync(fileURLToPath(new URL('../../data/rules.sqlite', import.meta.url)), {
  readOnly: true,
})
db.exec('PRAGMA query_only=ON')
const meta = Object.fromEntries(
  db
    .prepare('SELECT key,value FROM metadata')
    .all()
    .map((row) => [row.key, JSON.parse(String(row.value))]),
) as {
  site: string
  edition: string
  versionDate: string
  faqDate: string
  chapters: number
  numbered: number
  rules: number
  faq: number
  charts: number
}
if (
  meta.edition !== 'v4.3' ||
  meta.numbered !== 266 ||
  meta.versionDate !== '2026-04-26' ||
  db.prepare('PRAGMA user_version').get()?.user_version !== 1
)
  throw Error('规则库与裁判版本不符')
const chartRows = db.prepare('SELECT name,detail FROM charts').all()
if (chartRows.length !== meta.charts) throw Error('缺少规则表')
export const charts = Object.fromEntries(
  chartRows.map((row) => [row.name, JSON.parse(String(row.detail))]),
) as typeof sourceCharts

export type RuleHit = {
  id: string
  kind: 'rule' | 'faq' | 'chart'
  chapter: number | null
  title: string
  subtitle: string
  page: number | null
  lastPage: number | null
  tier: 'official' | 'rulebook' | 'consensus' | 'interpretation' | null
}
type Entry = RuleHit & { zh: string; en: string; url: string | null; detail: string; tags: string }
export type RuleDetail = Omit<Entry, 'detail' | 'tags'> & {
  rulings: { authority: string; note: string; faq: string | null }[]
  linked: RuleHit[]
  aliases: string[]
  chart?: (typeof charts)[keyof typeof charts]
  faq?: {
    rationale?: string
    tierLabel: string
    sources: { url: string; role: string; section?: string; author?: string; stance: string }[]
  }
}
const aliasMap = new Map(
  db
    .prepare('SELECT alias,id FROM aliases')
    .all()
    .map((r) => [String(r.alias).toLowerCase(), String(r.id)]),
)
const normalize = (text: string) => text.normalize('NFKC').trim().toLowerCase()
const canonical = (q: string) => aliasMap.get(q) ?? q
const entries = db.prepare('SELECT * FROM entries ORDER BY rowid').all() as Entry[]
if (entries.length !== meta.rules + meta.faq + meta.charts) throw Error('规则库记录数量不符')
const index = new Map(
  entries.map(({ zh, en, url, detail, tags, ...hit }) => {
    const name = normalize(hit.title + ' ' + hit.subtitle)
    const text = normalize(
      [name, hit.id, tags, zh, en, hit.kind === 'faq' ? JSON.parse(detail).rationale : ''].join(' '),
    )
    return [hit.id, { hit, name, text }]
  }),
)
const chapterList = entries
  .filter((e) => e.id.endsWith('.0'))
  .map((e) => ({ id: e.id, chapter: e.chapter!, title: e.title }))
export const ruleInfo = { ...meta, chapterList }
const related = db.prepare(
  'SELECT dst AS id FROM links WHERE src=? UNION SELECT src AS id FROM links WHERE dst=?',
)
const notes = db.prepare('SELECT authority,note,faq FROM rulings WHERE authority=? OR chart=?')
const find = db.prepare('SELECT * FROM entries WHERE id=?')
const aliases = db.prepare('SELECT alias FROM aliases WHERE id=? ORDER BY alias')

export function getRule(key: string): RuleDetail {
  const id = canonical(normalize(key))
  const record = find.get(id) as Entry | undefined
  if (!record) throw Error('未找到该规则')
  const { detail, tags: _, ...item } = record
  const neighborhood = new Set(related.all(id, id).map((r) => r.id))
  const linked = Array.from(index.values(), (r) => r.hit).filter((hit) => neighborhood.has(hit.id))
  return {
    ...item,
    rulings: notes.all(id, id) as RuleDetail['rulings'],
    linked,
    aliases: aliases.all(id).map((r) => String(r.alias)),
    ...(item.kind === 'chart'
      ? { chart: charts[id.slice(6) as keyof typeof charts] }
      : item.kind === 'faq'
        ? { faq: JSON.parse(detail) }
        : {}),
  }
}

// At this scale a normalized substring index supports Chinese, abbreviations and mixed
// queries without segmenting Chinese or exposing a SQL/FTS query language to clients.
export function searchRules(params: URLSearchParams) {
  const q = normalize(params.get('q') ?? '').replace(/^§\s*/, '')
  const kind = params.get('kind') || 'all',
    chapter = params.get('chapter') || '',
    tier = params.get('tier') || ''
  const offset = Number(params.get('offset') ?? 0),
    limit = Number(params.get('limit') ?? 50)
  if (
    q.length > 100 ||
    !['all', 'faq', 'rule', 'chart'].includes(kind) ||
    (chapter && !chapterList.some((c) => c.chapter.toString() === chapter)) ||
    (tier && !['official', 'rulebook', 'consensus', 'interpretation'].includes(tier)) ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 100
  )
    throw Error('规则查询参数无效')
  const exact = canonical(q)
  const terms = q.split(/\s+/)
  const hits: { hit: RuleHit; rank: number }[] = []
  for (const { hit, name, text } of index.values()) {
    if (
      (kind !== 'all' && kind !== hit.kind) ||
      (chapter && String(hit.chapter) !== chapter) ||
      (tier && tier !== hit.tier)
    )
      continue
    if (!q) {
      hits.push({ hit, rank: 0 })
      continue
    }
    const match = hit.id === exact
    if (!match && !terms.every((word) => text.includes(word))) continue
    const rank = match
      ? 0
      : hit.title.toLowerCase() === q
        ? 1
        : hit.id.startsWith(q + '.')
          ? 2
          : terms.every((word) => name.includes(word))
            ? 3
            : hit.kind === 'rule'
              ? 4
              : hit.kind === 'chart'
                ? 5
                : 6
    hits.push({ hit, rank })
  }
  hits.sort((a, b) => a.rank - b.rank)
  return {
    total: hits.length,
    offset,
    exactRef: hits[0]?.hit.id === exact ? q : null,
    hits: hits.slice(offset, offset + limit).map((x) => x.hit),
  }
}
