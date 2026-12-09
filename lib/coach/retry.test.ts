import { describe, expect, it } from 'vitest'
import { judgeTry } from './retry'

// Winning chances for the player: best play 55, the mistake played 10.
describe('judging a try at a better move', () => {
  it('accepts the engine move, or anything within 5 of best play', () => {
    expect(judgeTry(55, 0, 10, true)).toBe('right')
    expect(judgeTry(55, 51, 10, false)).toBe('right')
  })
  it('calls a try better when it clearly improves on the mistake, but is not best', () => {
    expect(judgeTry(55, 30, 10, false)).toBe('better')
  })
  it('says a try does not fix it when it is about as bad as the mistake', () => {
    expect(judgeTry(55, 12, 10, false)).toBe('wrong')
    expect(judgeTry(55, 5, 10, false)).toBe('wrong')
  })
})
