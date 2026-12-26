import type { Event } from '../engine/core.ts'
import { losses, score, sides, type State } from '../rules/model.ts'

export function report(s: State, events: Event<State>[]) {
  return {
    ...score(s),
    stats: sides.map((side) => {
      const own = events.filter((e) => e.side === side)
      const dice = own.flatMap((e) => (e.die === undefined ? [] : [e.die]))
      return {
        side,
        loss: losses(s, side),
        shots: own.filter((e) => e.kind === 'shot').length,
        charges: own.filter((e) => e.kind === 'charge').length,
        rolls: dice.length,
        histogram: Array.from({ length: 10 }, (_, i) => dice.filter((d) => d === i + 1).length),
      }
    }),
  }
}
