import { describe, expect, it } from 'vitest'
import { Chess } from 'chess.js'
import { reviewGame, type PositionEval } from '@/lib/review/review'
import { allowedMoves, annotationPlies, annotationTask, checkAnnotations, gradeLine, movesNamed, ruleComment } from './annotate'

// The Petrov trap with Black as the player: 4... Nf6 allows 5. Nc6+, a discovered check that wins the queen.
const game = new Chess()
for (const san of 'e4 e5 Nf3 Nf6 Nxe5 Nxe4 Qe2 Nf6 Nc6+ Be7 Nxd8 Kxd8'.split(' ')) game.move(san)
const moves = game.history({ verbose: true })
const best: Record<number, string> = { 7: 'd8e7', 8: 'e5c6' }
const evals: PositionEval[] = Array.from({ length: moves.length + 1 }, (_, i) => ({ score: { cp: i >= 8 ? 650 : 40 }, best: best[i] ?? moves[i]?.from + moves[i]?.to }))
const review = reviewGame(moves, evals)

describe('rule-based comments (no model request)', () => {
  it('heads each move with its grade', () => {
    expect(gradeLine(review.moves[7])).toBe('4... Nf6 is a blunder.')
    expect(gradeLine(review.moves[0])).toBe('1. e4 is a book move.')
    expect(gradeLine(review.moves[8])).toBe('5. Nc6+ is the best move.')
  })

  it('explains a mistake by its idea: the punishing reply and the better move, with their numbers', () => {
    expect(ruleComment(review, moves, 8, 'b')).toBe('It allows 5. Nc6+, which attacks the queen on d8 and uncovers the queen on e2: discovered check. 4... Qe7 was better: it attacks the knight on e5.')
  })

  it('uses the reply it is given when the game has no next move yet (playing the coach)', () => {
    const short = reviewGame(moves.slice(0, 8), evals.slice(0, 9))
    expect(ruleComment(short, moves.slice(0, 8), 8, 'b', 'Nc6+')).toContain('It allows 5. Nc6+, which attacks the queen on d8')
  })

  it('says what a quiet or capturing move does, from the rules', () => {
    expect(ruleComment(review, moves, 7, 'b')).toBe('It attacks the knight on e4.')
    expect(ruleComment(review, moves, 5, 'b')).toBe('It takes a pawn.')
    expect(ruleComment(review, moves, 1, 'b')).toBe('A standard opening move.')
  })

  it('names the opening for book moves when it is known', () => {
    const italian = new Chess()
    for (const san of 'e4 e5 Nf3 Nc6 Bc4 Bc5'.split(' ')) italian.move(san)
    const ms = italian.history({ verbose: true })
    const r = reviewGame(ms, ms.map(() => ({ score: { cp: 20 }, best: null })).concat([{ score: { cp: 20 }, best: null }]))
    expect(ruleComment(r, ms, 6, 'w')).toMatch(/^A standard move of the .*Italian/)
  })
})

describe('the one annotation request', () => {
  it('offers the moves that matter, at most twelve', () => {
    expect(annotationPlies(review, 'b')).toEqual([8])
    expect(annotationTask(review, moves, 'b', [8])).toContain('- ply 8: 4... Nf6 by you, blunder')
  })

  it('reads moves in a comment but not bare squares', () => {
    expect(movesNamed('After 4... Nf6 the e-file opens and 5. Nc6+ wins; the pawn on e4 and O-O and exd5 and e8=Q')).toEqual(['Nf6', 'Nc6', 'O-O', 'exd5', 'e8=Q'])
  })

  it('allows the move played, the engine\'s choice, the reply and the engine\'s lines', () => {
    const lines = new Map([[moves[7].before, [['Qe7', 'Qxe4', 'd6']]]])
    expect([...allowedMoves(review, moves, 8, lines)].sort()).toEqual(['Nc6', 'Qe7', 'Qxe4', 'd6', 'Nf6'].sort())
  })
})

describe('checking the model\'s comments before they are shown', () => {
  const allowed = (ply: number) => allowedMoves(review, moves, ply)
  it('keeps a comment on an offered move that names only checked moves', () => {
    const { kept, dropped } = checkAnnotations({ comments: [{ ply: 8, text: 'After 4... Nf6 the e-file is open, so 5. Nc6+ is a discovered check that wins your queen. 4... Qe7 holds.' }] }, [8], allowed)
    expect(dropped).toEqual([])
    expect(kept).toHaveLength(1)
  })

  it('drops a comment on a ply that was not offered, a duplicate, or one that names an unchecked move', () => {
    const { kept, dropped } = checkAnnotations({ comments: [
      { ply: 3, text: 'A fine developing move that controls the centre.' },
      { ply: 8, text: 'Here 4... Bd6 would have defended everything perfectly.' },
      { ply: 8, text: 'Nf6 loses the queen to a discovered check.' },
      { ply: 8, text: 'Nf6 loses the queen to a discovered check, again.' },
    ] }, [8], allowed)
    expect(kept.map(k => k.text)).toEqual(['Nf6 loses the queen to a discovered check.'])
    expect(dropped).toEqual(['ply 3: not offered', 'ply 8: names Bd6', 'ply 8: duplicate'])
  })

  it('ignores answers that are not in the expected shape', () => {
    expect(checkAnnotations('nonsense', [8], allowed).kept).toEqual([])
    expect(checkAnnotations({ comments: [{ ply: 8, text: 'short' }] }, [8], allowed).kept).toEqual([])
  })
})
