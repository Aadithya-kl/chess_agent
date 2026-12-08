import { describe, expect, it } from 'vitest'
import { Chess } from 'chess.js'
import { sideToMove, toWhitePov } from './eval'
import { isBestMoveLine, parseBestMove, parseInfoDepth, parseInfoPv, parseInfoScore } from './uci'

describe('White-POV evaluation convention', () => {
  const blackToMove = (() => { const g = new Chess(); g.move('e4'); return g.fen() })()
  it('keeps UCI scores for white to move and negates them for black to move', () => {
    expect(toWhitePov({ cp: 40 }, new Chess().fen())).toEqual({ cp: 40 })
    expect(toWhitePov({ cp: 40 }, blackToMove)).toEqual({ cp: -40 })
    expect(toWhitePov({ mate: 3 }, blackToMove)).toEqual({ mate: -3 })
  })
  it('uses the SEARCHED position, so a late score from a stale position is not mis-signed', () => {
    const searched = new Chess().fen() // white to move when searched; the live game has since moved on
    expect(toWhitePov({ cp: 25 }, searched)).toEqual({ cp: 25 })
    expect(sideToMove(blackToMove)).toBe('b')
  })
})

describe('UCI info parsing', () => {
  it('parses pv, depth and bounds', () => {
    const line = 'info depth 12 seldepth 16 multipv 1 score cp 33 nodes 1 nps 2 pv e2e4 e7e5 g1f3'
    expect(parseInfoPv(line)).toEqual(['e2e4', 'e7e5', 'g1f3'])
    expect(parseInfoDepth(line)).toBe(12)
    expect(parseInfoScore('info depth 3 score cp 10 lowerbound pv e2e4')).toEqual({ cp: 10, bound: 'lower' })
    expect(parseInfoPv('info depth 1 score cp 2')).toEqual([])
  })
  it('recognises bestmove (none) as a bestmove line without a move', () => {
    expect(isBestMoveLine('bestmove (none)')).toBe(true)
    expect(parseBestMove('bestmove (none)')).toBeNull()
    expect(isBestMoveLine('info string x')).toBe(false)
  })
})
