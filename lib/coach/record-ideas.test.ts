import { describe, expect, it } from 'vitest'
import { Chess } from 'chess.js'
import { reviewGame, type PositionEval } from '@/lib/review/review'
import { buildContext, moveIdeas } from './context'
import { preparePlan } from './agent'

// The Petrov trap with Black as the player: 4... Nf6 allows 5. Nc6+, a discovered check that wins the queen.
const game = new Chess()
for (const san of 'e4 e5 Nf3 Nf6 Nxe5 Nxe4 Qe2 Nf6 Nc6+ Be7 Nxd8 Kxd8'.split(' ')) game.move(san)
const moves = game.history({ verbose: true })
// Engine scores (White's view) before each ply: level until 4... Nf6, then White is winning.
const best: Record<number, string> = { 7: 'd8e7', 8: 'e5c6' }
const evals: PositionEval[] = Array.from({ length: moves.length + 1 }, (_, i) => ({ score: { cp: i >= 8 ? 650 : 40 }, best: best[i] ?? moves[i]?.from + moves[i]?.to }))
const review = reviewGame(moves, evals)

describe('the record names the costliest move and its ideas', () => {
  it('analyses the position after the costliest move as well as before it', () => {
    expect(preparePlan(review, 'b', null)).toEqual([{ ply: 8, when: 'before' }, { ply: 8, when: 'after' }])
  })

  it('says which move to explain', () => {
    const record = buildContext({ human: 'b', result: null, viewPly: null, moves }, review)
    expect(record).toContain('Your costliest move: ply 8, 4... Nf6 (')
    expect(record).toContain('explain this move, not a later move')
  })

  it('puts the ideas on the costly move\'s row: what it allowed, the reply and the better move', () => {
    const ideas = moveIdeas(moves, review, 8)
    expect(ideas).toContain('after it: Discovered check ready: if White\'s knight on e5 moves, the queen on e2 attacks the king on e8.')
    expect(ideas).toContain('engine\'s reply: 5. Nc6+ attacks the queen on d8 and uncovers the queen on e2: discovered check.')
    expect(ideas).toContain('engine\'s choice instead: 4... Qe7 attacks the knight on e5.')
    expect(buildContext({ human: 'b', result: null, viewPly: null, moves }, review).split('\n').find(l => l.startsWith('8 |'))).toContain('Discovered check ready')
  })
})
