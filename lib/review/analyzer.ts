'use client'
/**
 * Runs the engine over every position of a game for the review (lib/review/review.ts). It uses its own Stockfish
 * worker, so reviewing never slows down or disturbs a game in progress.
 */
import { Chess, type Move } from 'chess.js'
import { toWhitePov } from '@/lib/engine/eval'
import { StockfishEngine, type EngineLine } from '@/lib/engine/stockfish-engine'
import type { PositionEval } from './review'

/**
 * Search per position: depth 14, capped at 1.5 s. Deep enough that a quiet good move is not mistaken for a slip (shallow
 * searches swing by tenths of a pawn, which a strict grading would punish), and the same budget for both sides.
 */
export const REVIEW_DEPTH = 14
export const REVIEW_MOVETIME_MS = 1500
let reviewEngine: StockfishEngine | null = null

/** Evaluation of the final position without asking the engine (it has no move to search). */
function terminal(game: Chess): PositionEval | null {
  if (game.isCheckmate()) return { score: { cp: game.turn() === 'w' ? -10000 : 10000 }, best: null }
  if (game.isGameOver()) return { score: { cp: 0 }, best: null }
  return null
}

export async function analyzeGame(startFen: string, moves: Move[], onProgress: (done: number, total: number) => void, isStale: () => boolean): Promise<PositionEval[]> {
  reviewEngine ??= new StockfishEngine()
  const engine = reviewEngine
  await engine.init()
  const game = new Chess(startFen)
  const fens = [game.fen()]
  for (const move of moves) { game.move(move.san); fens.push(game.fen()) }
  const evals: PositionEval[] = []
  for (let i = 0; i < fens.length; i++) {
    if (isStale()) throw new DOMException('Review cancelled', 'AbortError')
    const position = new Chess(fens[i])
    const end = terminal(position)
    if (end) { evals.push(end); onProgress(i + 1, fens.length); continue }
    const result = await engine.search({ fen: fens[i], kind: 'analysis', go: `go depth ${REVIEW_DEPTH} movetime ${REVIEW_MOVETIME_MS}`, fullStrength: true, multipv: 2, isStale })
    evals.push({ score: toWhitePov(result.score ?? { cp: 0 }, fens[i]), best: result.bestMove, second: result.second ? toWhitePov(result.second, fens[i]) : null, secondMove: result.secondMove ?? null })
    onProgress(i + 1, fens.length)
  }
  return evals
}

export function stopReview() { reviewEngine?.stop() }

/**
 * One position searched on demand for the coach (lib/coach): the engine's best few lines, on the review's own worker.
 * Scores are from the side to move's point of view, as the engine reports them.
 */
export async function analyzePosition(fen: string, lines = 3, isStale?: () => boolean): Promise<EngineLine[]> {
  reviewEngine ??= new StockfishEngine()
  const result = await reviewEngine.search({ fen, kind: 'analysis', go: 'go depth 16 movetime 2000', fullStrength: true, multipv: lines, isStale })
  return result.lines?.length ? result.lines : result.score ? [{ score: result.score, pv: result.pv }] : []
}
