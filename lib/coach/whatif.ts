/**
 * "What if I had played Nf3 here?": find the move a question proposes, so the agent can test it with Stockfish before
 * the model is asked (the answer then takes one request and every claim comes from the engine). Pure.
 */
import { Chess } from 'chess.js'

const ASKS = /\b(what if|what about|how about|instead|had played|have played|could (i|have)|should i have|would .* (work|be)|was .* (better|possible)|why not)\b/i
const TOKEN = /(?<![A-Za-z0-9])(O-O(?:-O)?|[KQRBN][a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?|[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][1-8](?:=[QRBN])?)[+#]?(?![A-Za-z0-9])/g

/** The first move named in a what-if question that is legal in the position (FEN), as SAN; null when the question is not a what-if or names no legal move. */
export function whatIfMove(question: string, fen: string): string | null {
  if (!ASKS.test(question)) return null
  const game = new Chess(fen)
  for (const match of question.matchAll(TOKEN)) {
    try { const move = game.move(match[1]); game.undo(); return move.san } catch { /* not legal here: try the next one */ }
  }
  return null
}
