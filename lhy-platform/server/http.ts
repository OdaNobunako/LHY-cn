import { decide, selectPlan, plans } from '../packages/platform/opponent.ts'
import { army } from '../packages/rules/field.ts'
import { getRule, ruleInfo, searchRules } from '../packages/rulebook/index.ts'
import { maps } from '../packages/content/maps.ts'
import { battles, scenarios, scenario } from '../packages/content/scenarios.ts'
import { newTable, tableView, type TableRecord } from '../packages/platform/table.ts'
import { marks, fireMark } from '../packages/content/marks.ts'
import { counters, weaponRatings } from '../packages/content/units.ts'
import { lookup } from '../packages/rules/tables.ts'
import { createServer, type IncomingMessage } from 'node:http'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { stripTypeScriptTypes } from 'node:module'
import {
  statSync,
  readdirSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs'
import { join, extname } from 'node:path'
import { catalog, root } from '../tools/catalog.ts'
import { newGame, replay, submit, view, board, line, type Game } from '../packages/platform/session.ts'
import type { Hex } from '../packages/engine/hex.ts'

async function parse(req: IncomingMessage) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw Error('仅接受 JSON')
  let data = ''
  req.setEncoding('utf8')
  for await (const part of req) {
    data += part
    if (data.length > 300000) throw Error('文件过大')
  }
  return JSON.parse(data)
}
const types: Record<string, string> = {
  '.js': 'text/javascript',
  '.ts': 'text/javascript',
  '.html': 'text/html',
  '.css': 'text/css',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.pdf': 'application/pdf',
  '.svg': 'image/svg+xml',
}
// Identify this installation and the code actually loaded at process start.
function fingerprint() {
  const digest = createHash('sha256').update(root)
  for (const sub of ['server', 'apps/web', 'packages', 'tools', 'data']) {
    const dir = join(root, sub)
    for (const item of readdirSync(dir, { recursive: true, withFileTypes: true })) {
      if (!item.isFile() || !/[.](ts|html|css|json|sqlite|svg)$/.test(item.name)) continue
      const f = join(item.parentPath, item.name)
      digest.update(f).update(readFileSync(f))
    }
  }
  return digest.digest('hex')
}
export const build = fingerprint()
export function createApp(dir = join(root, 'saves')) {
  mkdirSync(dir, { recursive: true })
  const { files, summary } = catalog()
  const cache = new Map<string, Game>()
  const js = new Map<string, string>()
  function tablePath(id: string) {
    if (!/^[0-9a-f-]{36}$/.test(id)) throw Error('剧本存档编号无效')
    return join(dir, 'table-' + id + '.json')
  }
  function readTable(id: string): TableRecord {
    return JSON.parse(readFileSync(tablePath(id), 'utf8'))
  }

  type Sample = {
    plan: number
    reward: number
    mission: string
    side: string
    result: string
    turn: number
    loss: Record<string, number>
    objectives: number
  }
  const memory = join(dir, 'ai-training.json')
  function history(): Record<string, Sample> {
    return existsSync(memory) ? JSON.parse(readFileSync(memory, 'utf8')) : {}
  }

  function coach(r: TableRecord, side: 'US' | 'GE') {
    const pool = (r.coaches ??= {})
    if (r.ai) pool[r.ai.side] = r.ai
    if (!pool[side]) {
      const games = Object.values(history()).filter((x) => x.mission === r.mission && x.side === side)
      pool[side] = { side, plan: selectPlan(games), games: games.length }
    }
    return pool[side]!
  }
  function saveTable(id: string, r: TableRecord, request?: string) {
    let result = tableView(r, id)

    const m = scenario(r.mission)
    const start = r.actions.length
    function step() {
      if (r.actions.length - start >= 500) throw Error('AI 行动次数超限')
      const side = result.seat
      const ai = coach(r, side)
      ;(r.firstAuto ??= {})[side] ??= r.actions.length
      r.actions.push('live:' + decide(m, result, ai.plan))
      result = tableView(r, id)
    }
    if (request === 'auto') step()
    if (request === 'deploy') {
      const side = result.seat
      while (result.units.some((u) => u.side === side && !u.hex)) step()
    }
    if (request === 'round') {
      const turn = result.turn
      while (!result.result && result.turn === turn) step()
    }
    while (!result.result && result.seat === r.ai?.side) step()
    if (result.result && !r.imported && r.firstAuto) {
      const data = history()
      for (const side of ['US', 'GE'] as const) {
        if (r.firstAuto[side] === undefined || r.firstManual?.[side] !== undefined) continue
        const ai = coach(r, side)
        const reward = result.result.startsWith(army(m, ai.side) + '胜')
          ? 1
          : result.result.startsWith('平局')
            ? 0.5
            : 0
        data[id + '-' + side] = {
          mission: m.id,
          side: ai.side,
          plan: ai.plan,
          reward,
          result: result.result,
          turn: result.turn,
          loss: result.score.loss,
          objectives: result.score.count,
        }
      }
      writeFileSync(memory + '.tmp', JSON.stringify(data, null, 2))
      renameSync(memory + '.tmp', memory)
    }
    const path = tablePath(id)
    writeFileSync(path + '.tmp', JSON.stringify(r), 'utf8')
    renameSync(path + '.tmp', path)
    return result
  }
  function keep(id: string, g: Game) {
    if (cache.size >= 12) cache.delete(cache.keys().next().value as string)
    cache.set(id, g)
    return g
  }
  function store(id: string, g: Game) {
    const file = join(dir, id + '.json')
    writeFileSync(file + '.tmp', JSON.stringify(g.recording), 'utf8')
    renameSync(file + '.tmp', file)
    keep(id, g)
    return view(g, id)
  }
  function load(id: string) {
    if (!/^[0-9a-f-]{36}$/.test(id)) throw Error('对局编号无效')
    const path = join(dir, id + '.json')
    if (!existsSync(path)) throw Error('未找到本地对局')
    return cache.get(id) ?? keep(id, replay(JSON.parse(readFileSync(path, 'utf8'))))
  }
  return createServer(async (req, res) => {
    function json(value: unknown, status = 200) {
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      })
      res.end(JSON.stringify(value))
    }
    try {
      const address = req.socket.localPort
      const origin = 'http://127.0.0.1:' + address
      if (
        req.headers.host !== '127.0.0.1:' + address ||
        (req.headers.origin && req.headers.origin !== origin)
      )
        return json({ error: '请从本机启动地址访问' }, 403)
      const url = new URL(req.url ?? '/', origin)
      const path = url.pathname,
        params = url.searchParams
      const id = params.get('id') ?? ''
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Referrer-Policy', 'no-referrer')
      if (path === '/api/table/messages' && (req.method === 'GET' || req.method === 'POST')) {
        const body = req.method === 'POST' ? await parse(req) : undefined
        const file = tablePath(id) + '.messages'
        const record = readTable(id)
        const messages: { text: string; side: string; time: number; turn: number }[] = existsSync(file)
          ? JSON.parse(readFileSync(file, 'utf8'))
          : []
        if (body) {
          const text = typeof body.text === 'string' ? body.text.trim() : ''
          if (!text || text.length > 500) throw Error('请填写 1–500 字的留言')
          const view = tableView(record, id)
          messages.push({
            text,
            side: army(scenario(record.mission), view.seat),
            time: Date.now(),
            turn: view.turn,
          })
          writeFileSync(file + '.tmp', JSON.stringify(messages), 'utf8')
          renameSync(file + '.tmp', file)
        }
        return json(messages)
      }
      if (req.method === 'POST') {
        const body = await parse(req)
        if (path === '/api/table/new') {
          const r = newTable(body.mission, randomBytes(4).readUInt32LE())
          if (body.ai === 'US' || body.ai === 'GE') {
            const samples = Object.values(history()).filter(
              (x) => x.mission === r.mission && x.side === body.ai,
            )
            r.ai = { side: body.ai, plan: selectPlan(samples), games: samples.length }
          }
          return json(saveTable(randomUUID(), r))
        }
        if (path === '/api/table/import') {
          const { version, mission, revision, seed, actions } = body
          const r: TableRecord = { version, mission, revision, seed, actions, imported: true }
          if (
            body.ai &&
            version === 'table-2' &&
            ['US', 'GE'].includes(body.ai.side) &&
            Number.isInteger(body.ai.plan) &&
            plans[body.ai.plan]
          ) {
            r.ai = { side: body.ai.side, plan: body.ai.plan, games: 0 }
            r.imported = true
          }
          return json(saveTable(randomUUID(), r))
        }
        if (path === '/api/table/route') {
          const r = readTable(id)
          if (body.seq !== r.actions.length || !Array.isArray(body.path)) throw Error('请刷新对局')
          const a = tableView(
            r,
            id,
            body.path,
            body.assault ? { unit: body.assault, together: !!body.together } : undefined,
          ).auto!
          return json({ orders: a.orders, batches: a.batches, intents: a.intents })
        }
        if (path === '/api/table/play') {
          const r = readTable(id)
          if (body.seq !== r.actions.length) return json({ error: '剧本进度已更新，请刷新' }, 409)

          const action = body.action
          if (r.version === 'table-1') {
            if (action === 'undo') r.actions.pop()
            else r.actions.push(action)
            return json(saveTable(id, r))
          }
          const view = tableView(r, id)
          if (view.result) throw Error('本局已经结束')
          const points = (r.checkpoints ??= r.ai || r.imported ? [] : r.actions.map((_, i) => i))
          if (action === 'control/US' || action === 'control/GE' || action === 'control/manual') {
            r.ai = action === 'control/manual' ? undefined : coach(r, action === 'control/US' ? 'US' : 'GE')
            // Commands before a change of control belong to the previous player.
            r.checkpoints = []
          } else if (action === 'undo') {
            const index = points.pop()
            if (index === undefined) throw Error('没有可撤销的玩家指令')
            r.actions.length = index
            for (const map of [r.firstAuto, r.firstManual])
              if (map)
                for (const side of ['US', 'GE'] as const) {
                  if ((map[side] ?? -1) >= index) delete map[side]
                }
          } else {
            points.push(r.actions.length)
            if (['auto', 'round', 'deploy'].includes(action)) {
              if ((action === 'deploy' && !view.setup) || (action === 'round' && view.setup))
                throw Error('阶段不符')
              return json(saveTable(id, r, action))
            }
            ;(r.firstManual ??= {})[view.seat] ??= r.actions.length
            r.actions.push('live:' + action)
          }
          return json(saveTable(id, r))
        }
        if (path === '/api/trial') {
          if (body.weapon !== undefined) Object.assign(body, weaponRatings(body.weapon, body.kind))
          const result = lookup(body)
          if (result.markDrm != null)
            return json({
              ...result,
              mark: fireMark(
                body.kind === 'small' ? 'SADRM' : 'ATDRM',
                result.markDrm,
                body.kind === 'armor' && body.aev !== undefined,
              ),
            })
          return json(result)
        }
        if (path === '/api/new')
          return json(store(randomUUID(), replay(newGame(body.mission, randomBytes(4).readUInt32LE()))))
        if (path === '/api/import') return json(store(randomUUID(), replay(body)))
        if (path === '/api/play') {
          const g = load(id)
          if (g.recording.actions.length !== body.seq) return json({ error: '局面已更新，请刷新' }, 409)
          return json(store(id, submit(g, body.seq, body.actor, body.action)))
        }
      } else if (req.method === 'GET') {
        if (path === '/api/missions') return json(id ? scenario(id) : params.has('all') ? battles : scenarios)
        if (path === '/api/table/view') return json(tableView(readTable(id), id))
        if (path === '/api/table/export') {
          const r = readTable(id)
          res.setHeader(
            'Content-Disposition',
            'attachment; filename="LHY-' + r.mission + '-' + id.slice(0, 6) + '.json"',
          )
          return json(r)
        }
        if (path === '/api/rules/info') return json(ruleInfo)
        if (path === '/api/rules') return json(params.has('id') ? getRule(id) : searchRules(params))
        if (path === '/api/maps') return json(maps)
        if (path === '/api/marks') return json(marks)
        if (path === '/api/units') return json(counters)
        if (path === '/api/build') return json({ build })
        if (path === '/api/automatic') {
          const entries = readdirSync(dir)
            .filter((f) => /^table-[0-9a-f-]{36}\.json$/.test(f))
            .flatMap((f) => {
              const id = f.slice(6, -5)
              try {
                const r = readTable(id)
                if (
                  r.version !== 'table-2' ||
                  scenario(r.mission).revision !== r.revision ||
                  !Array.isArray(r.actions)
                )
                  return []
                return [
                  {
                    id,
                    mission: r.mission,
                    label:
                      (r.ai ? '对战 AI · ' + army(scenario(r.mission), r.ai.side) + ' · ' : '') +
                      r.actions.length +
                      ' 步',
                    modified: statSync(join(dir, f)).mtimeMs,
                  },
                ]
              } catch {
                return []
              }
            })
          return json(entries.sort((a, b) => b.modified - a.modified))
        }
        if (path === '/api/saves')
          return json(
            readdirSync(dir)
              .filter((f) => /^(table-)?[0-9a-f-]{36}\.json$/.test(f))
              .map((f) => f.slice(0, -5)),
          )
        if (path === '/api/catalog') return json(summary)
        if (path === '/api/board') return json(board(params.get('mission') ?? 'T01'))
        if (path === '/api/view')
          return json(view(load(id), id, params.has('step') ? Number(params.get('step')) : undefined))
        if (path === '/api/line')
          return json(line(load(id), params.get('from') as Hex, params.get('to') as Hex))
        if (path === '/api/export') {
          const g = load(id)
          res.setHeader(
            'Content-Disposition',
            'attachment; filename="LHY-' + g.recording.mission + '-' + id.slice(0, 6) + '.json"',
          )
          return json(g.recording)
        }
        const file =
          files.get(path) ??
          (path === '/'
            ? join(root, 'apps/web/index.html')
            : /^\/[a-z]+\.(ts|css|svg)$/.test(path)
              ? join(root, 'apps/web', path.slice(1))
              : null)
        if (file && existsSync(file)) {
          const suffix = extname(file)
          res.setHeader('Content-Type', types[suffix])
          res.setHeader('Cache-Control', files.has(path) ? 'private, max-age=86400' : 'no-cache')
          if (suffix === '.ts') {
            if (!js.has(file)) js.set(file, stripTypeScriptTypes(readFileSync(file, 'utf8')))
            return res.end(js.get(file))
          }
          return createReadStream(file)
            .on('error', () => res.destroy())
            .pipe(res)
        }
      }
      json({ error: '路径不存在' }, 404)
    } catch (e) {
      const msg =
        e instanceof Error && !('code' in e) && !(e instanceof SyntaxError) ? e.message : '无法读取或保存对局'
      json({ error: msg }, 400)
    }
  })
}
