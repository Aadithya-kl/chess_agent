'use client'
/** "Review": Stockfish over every position (lib/review/analyzer.ts), graded (lib/review/review.ts), noted in the coach's memory. */
import { Chess } from 'chess.js'
import { analyzeGame } from '@/lib/review/analyzer'
import { reviewGame, reviewSummary } from '@/lib/review/review'
import { summarizeGame, useMemory } from '@/lib/coach/memory'
import { gameKey, START_FEN, useGame } from './store'

export async function runReview() {
  const game = useGame.getState()
  const key = gameKey(game)
  const current = game.review
  if ((current.status === 'running' || current.status === 'done') && current.key === key) return
  if (game.history.length < 2) return
  const stale = () => gameKey(useGame.getState()) !== key
  useGame.setState({ review: { status: 'running', progress: 0, review: null, key, summary: '' } })
  try {
    const evals = await analyzeGame(game.startFen, game.history, (done, total) => {
      if (!stale()) useGame.setState(s => ({ review: { ...s.review, progress: done / total } }))
    }, stale)
    if (stale()) return
    const review = reviewGame(game.history, evals, game.startFen === START_FEN ? undefined : game.startFen)
    useGame.setState({ review: { status: 'done', progress: 1, review, key, summary: reviewSummary(review, game.human) } })
    // The coach keeps a note of every reviewed game the player played a few moves in (lib/coach/memory.ts).
    const mine = review.moves.filter(m => m.color === game.human).length
    if (mine >= 3) {
      const opponent = game.players[game.human === 'w' ? 'black' : 'white']
      useMemory.getState().recordGame(summarizeGame(review, { key, human: game.human, result: game.result, opponent: opponent ?? 'Opponent' }))
    }
  } catch {
    if (!stale()) useGame.setState(s => ({ review: { ...s.review, status: 'error' } }))
  }
}

/** A PGN's tags and moves. Throws with a readable message when the moves are not legal. */
export function parsePgn(pgn: string): { startFen?: string; sans: string[]; tags: Record<string, string> } {
  const game = new Chess()
  try { game.loadPgn(pgn.trim()) } catch (error) { throw new Error(`That PGN could not be read: ${error instanceof Error ? error.message : 'unknown error'}`) }
  const tags = game.getHeaders() as Record<string, string>
  const sans = game.history()
  if (!sans.length) throw new Error('That PGN has no moves.')
  return { startFen: tags.FEN || undefined, sans, tags }
}
