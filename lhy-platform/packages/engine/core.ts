// Pure engine. Each recorded event is both an explanation and a serializable state transition.
export type Meta = { side?: 'US' | 'GE'; die?: number; unit?: string; hex?: string; value?: number }
export type Event<S> = Meta & { kind: string; ref: string; text: string; patch: Partial<S> }
export type Choice = { id: string }
export type RuleModule<S, A extends Choice> = {
  id: string
  requires?: string[]
  actions: (s: Readonly<S>) => A[]
  apply: (tx: Transaction<S>, action: A) => void
}

export function fold<S>(initial: S, events: Event<S>[]): S {
  return events.reduce((s, event) => ({ ...s, ...event.patch }), initial)
}

export class Transaction<S> {
  state: S
  events: Event<S>[] = []
  constructor(state: S) {
    this.state = state
  }
  emit(kind: string, ref: string, text: string, patch: Partial<S>, meta: Meta = {}) {
    const event = { kind, ref, text, patch, ...meta }
    this.events.push(event)
    this.state = fold(this.state, [event])
  }
}

// Stable across JS implementations. Rejection sampling avoids modulo bias.
export function nextRoll(seed: number, faces = 10) {
  if (!Number.isInteger(faces) || faces < 1 || faces > 65536) throw Error('骰子面数越界')
  const limit = 4294967296 - (4294967296 % faces)
  let n: number
  do {
    seed = (seed + 0x6d2b79f5) >>> 0
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x)
    n = (x ^ (x >>> 14)) >>> 0
  } while (n >= limit)
  return { seed, value: (n % faces) + 1 }
}

export function engine<S, A extends Choice>(modules: RuleModule<S, A>[], check: (s: S) => void) {
  const known = new Set<string>()
  for (const m of modules) {
    if (known.has(m.id) || m.requires?.some((id) => !known.has(id)))
      throw Error('重复模块或缺少前置规则 ' + m.id)
    known.add(m.id)
  }
  function collect(state: S) {
    const choices = new Map<string, { action: A; run: RuleModule<S, A>['apply'] }>()
    for (const m of modules)
      for (const a of m.actions(state)) {
        if (choices.has(a.id)) throw Error('行动标识冲突 ' + a.id)
        choices.set(a.id, { action: a, run: m.apply })
      }
    return choices
  }
  return {
    legal: (state: S) => Array.from(collect(state).values(), (v) => v.action),
    decide(state: S, id: string) {
      const match = collect(state).get(id)
      if (!match) throw Error('当前局面不允许该行动')
      const tx = new Transaction(state)
      match.run(tx, match.action)
      check(tx.state)
      if (!tx.events.length) throw Error('行动没有产生事件')
      return tx
    },
  }
}

export type Modifier = { label: string; value: number; ref: string }
export function explain(terms: Modifier[], min = -Infinity, max = Infinity) {
  const raw = terms.reduce((sum, t) => sum + t.value, 0)
  const value = Math.max(min, Math.min(max, raw))
  const trace = terms.filter((t) => t.value !== 0)
  if (value !== raw) trace.push({ label: '限幅', value: value - raw, ref: '上限' })
  return { value, trace }
}
