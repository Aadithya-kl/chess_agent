import type { PieceSymbol } from 'chess.js'

const NAMES: Record<PieceSymbol, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' }
const LETTERS: Record<string, string> = { N: 'knight', B: 'bishop', R: 'rook', Q: 'queen', K: 'king' }

export const pieceName = (piece: PieceSymbol) => NAMES[piece]

/** Squares read letter-by-letter so TTS never says "ee-four" as a word. */
export const spokenSquare = (square: string) => `${square[0].toUpperCase()} ${square[1]}`

/**
 * SAN → spoken English. Nf3 → "knight F 3", exd5 → "E takes D 5", O-O → "castles kingside",
 * e8=Q → "E 8 promotes to queen", Qh4# → "queen H 4, checkmate".
 */
export function spokenMove(san: string): string {
  let text = san
  let suffix = ''
  if (text.endsWith('#')) { suffix = ', checkmate'; text = text.slice(0, -1) }
  else if (text.endsWith('+')) { suffix = ', check'; text = text.slice(0, -1) }
  if (text === 'O-O') return `castles kingside${suffix}`
  if (text === 'O-O-O') return `castles queenside${suffix}`
  let promotion = ''
  const promo = text.match(/=([QRBN])$/)
  if (promo) { promotion = ` promotes to ${LETTERS[promo[1]]}`; text = text.slice(0, -2) }
  const capture = text.includes('x')
  const body = text.replace('x', '')
  const dest = body.slice(-2)
  const head = body.slice(0, -2)
  let piece = ''
  let origin = ''
  if (head && LETTERS[head[0]]) { piece = LETTERS[head[0]]; origin = head.slice(1) }
  else origin = head
  const originSpoken = origin.length === 2 ? spokenSquare(origin) : origin.length === 1 ? (/[a-h]/.test(origin) ? origin.toUpperCase() : `on rank ${origin}`) : ''
  const parts = [piece, originSpoken, capture ? 'takes' : '', spokenSquare(dest)].filter(Boolean)
  return `${parts.join(' ')}${promotion}${suffix}`
}

/**
 * SAN → natural announcement, used for move confirmations and Stockfish replies:
 * Nf6 → "Knight to f6", Qxd5 → "Queen takes d5", e4 → "Pawn to e4", exd5 → "Pawn takes d5",
 * O-O → "Kingside castle", e8=Q → "Pawn promotes to queen", Qh4# → "Queen to h4, checkmate".
 * Squares stay as "f6"; the speech service spaces them out for the synthesizer.
 */
export function naturalMove(san: string): string {
  let text = san.replace(/[!?]+$/, '')
  let suffix = ''
  if (text.endsWith('#')) { suffix = ', checkmate'; text = text.slice(0, -1) }
  else if (text.endsWith('+')) { suffix = ', check'; text = text.slice(0, -1) }
  if (text === 'O-O') return `Kingside castle${suffix}`
  if (text === 'O-O-O') return `Queenside castle${suffix}`
  const promo = text.match(/=([QRBN])$/)
  if (promo) text = text.slice(0, -2)
  const capture = text.includes('x')
  const body = text.replace('x', '')
  const dest = body.slice(-2)
  const head = body.slice(0, -2)
  const piece = head && LETTERS[head[0]] ? LETTERS[head[0]] : 'pawn'
  const name = piece[0].toUpperCase() + piece.slice(1)
  if (promo) return `${capture ? `Pawn takes ${dest} and promotes` : 'Pawn promotes'} to ${LETTERS[promo[1]]}${suffix}`
  return `${name} ${capture ? 'takes' : 'to'} ${dest}${suffix}`
}
