import { describe, expect, it } from 'vitest'
import { guessColor, parsePgn } from './pgn'

// The shape of a PGN exported from the author's chess app: the player is "Guest", the opponent is named.
const exported = (white: string, black: string) => `[Event "Casual game"]\n[Site "?"]\n[White "${white}"]\n[Black "${black}"]\n[Result "0-1"]\n[Level "3"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 0-1`

describe('PGN files', () => {
  it('reads the moves and tags', () => {
    const p = parsePgn(exported('Guest', 'Club Player'))
    expect(p.sans).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nd4', 'Nxe5', 'Qg5'])
    expect(p.tags.Black).toBe('Club Player')
  })

  it('reads the first game of a file with several, and a byte-order mark', () => {
    expect(parsePgn(`﻿${exported('A', 'B')}\n\n${exported('C', 'D')}`).tags.White).toBe('A')
  })

  it('says why a PGN cannot be read', () => {
    expect(() => parsePgn('1. e4 e5 2. Ke3')).toThrow(/could not be read/)
    expect(() => parsePgn('[Event "x"]\n\n*')).toThrow(/no moves/)
  })
})

describe('guessing the player\'s colour', () => {
  it('takes the side named Guest (or You, Me)', () => {
    expect(guessColor({ White: 'Guest', Black: 'Club Player' }).color).toBe('w')
    expect(guessColor({ White: 'Club Player', Black: 'Guest' }).color).toBe('b')
    expect(guessColor({ White: 'Stockfish', Black: 'me' }).color).toBe('b')
  })

  it('takes the side that is not a computer', () => {
    expect(guessColor({ White: 'Computer', Black: 'Aadi' }).color).toBe('b')
    expect(guessColor({ White: 'Aadi', Black: 'Stockfish level 3' }).color).toBe('w')
  })

  it('uses a name the player confirmed before', () => {
    expect(guessColor({ White: 'magnus', Black: 'aadi_k' }, 'Aadi_K')).toEqual({ color: 'b', reason: 'Black is "aadi_k", the name you used before' })
  })

  it('falls back to White and says so', () => {
    expect(guessColor({ White: 'Anna', Black: 'Ben' })).toEqual({ color: 'w', reason: 'nothing in the file says, so White' })
    expect(guessColor({})).toEqual({ color: 'w', reason: 'nothing in the file says, so White' })
  })
})
