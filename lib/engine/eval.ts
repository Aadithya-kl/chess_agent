import type { UciScore } from './uci'

/**
 * Evaluation convention used everywhere in the app (store, eval bar, assistant):
 * scores are from WHITE's point of view. Positive cp / positive mate = White is better.
 * UCI engines report from the side-to-move's point of view, so every raw score must be
 * converted with the side to move of the position that was actually searched.
 */
export type WhiteScore = { cp?: number; mate?: number }

export function sideToMove(fen: string): 'w' | 'b' { return fen.split(' ')[1] === 'b' ? 'b' : 'w' }

export function toWhitePov(score: UciScore, fen: string): WhiteScore {
  const sign = sideToMove(fen) === 'w' ? 1 : -1
  return {
    ...(score.cp !== undefined ? { cp: score.cp * sign } : {}),
    ...(score.mate !== undefined ? { mate: score.mate * sign } : {}),
  }
}
