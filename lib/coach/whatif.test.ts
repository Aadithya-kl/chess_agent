import { describe, expect, it } from 'vitest'
import { Chess } from 'chess.js'
import { whatIfMove } from './whatif'

// The Petrov trap, before 4... Nf6 (Black to move).
const before = (() => { const g = new Chess(); for (const san of 'e4 e5 Nf3 Nf6 Nxe5 Nxe4 Qe2'.split(' ')) g.move(san); return g.fen() })()

describe('what-if questions', () => {
  it('finds the move a what-if question proposes, if it is legal there', () => {
    expect(whatIfMove('What if I had played Qe7 here instead?', before)).toBe('Qe7')
    expect(whatIfMove('how about d5?', before)).toBe('d5')
    expect(whatIfMove('Why not Nf6 back... or Nc5?', before)).toBe('Nf6')
  })

  it('skips moves that are not legal and returns nothing when none is', () => {
    expect(whatIfMove('What if I had played Bb5 or Qe7?', before)).toBe('Qe7') // Bb5: the d7 pawn blocks the bishop
    expect(whatIfMove('What if I had played Kd7?', before)).toBeNull()
  })

  it('ignores questions that do not ask about another move', () => {
    expect(whatIfMove('Why was Nf6 bad?', before)).toBeNull()
    expect(whatIfMove('Explain this move', before)).toBeNull()
  })
})
