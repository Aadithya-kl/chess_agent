import type { Chess, Color } from 'chess.js'

export const colorName = (color: Color) => (color === 'w' ? 'White' : 'Black')

/** How a finished game ended, in words; null while it is still going. */
export function outcome(game: Chess): string | null {
  if (game.isCheckmate()) return `${colorName(game.turn() === 'w' ? 'b' : 'w')} wins by checkmate`
  if (game.isStalemate()) return 'Draw by stalemate'
  if (game.isThreefoldRepetition()) return 'Draw by threefold repetition'
  if (game.isDrawByFiftyMoves()) return 'Draw by the fifty-move rule'
  if (game.isInsufficientMaterial()) return 'Draw by insufficient material'
  if (game.isDraw()) return 'Draw'
  return null
}

/** A PGN result tag in words ("1-0" → "White wins"), null when unknown or "*". */
export function resultFromTag(tag: string | undefined): string | null {
  if (tag === '1-0') return 'White wins'
  if (tag === '0-1') return 'Black wins'
  if (tag === '1/2-1/2') return 'Draw'
  return null
}
