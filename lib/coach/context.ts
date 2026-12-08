/**
 * The game record the coach works from: who played, the result, the review's numbers and lessons, and every move
 * with its grade, evaluations and the engine's choice. Built from the finished review (lib/review/review.ts), so the
 * coach starts from what Stockfish already found and only calls the engine for the moves it is asked about.
 *
 * Pure: takes plain data, returns text.
 */
import type { Color, Move, PieceSymbol } from 'chess.js'
import { CLASS_INFO, type Review, type ReviewedMove } from '@/lib/review/review'
import { lineIdeas, positionIdeas } from './position'

export type CoachGame = {
  human: Color
  /** The player's rating, when known. */
  rating?: number
  opponent?: { name: string; elo?: number }
  /** Result text, or null while the game is still going. */
  result: string | null
  /** Set when the game did not start from the usual position. */
  startFen?: string
  /** The ply the player is looking at on the board, null for the last position. */
  viewPly: number | null
  /** What the coach knows about the player from earlier games (lib/coach/memory.ts). */
  history?: string
  /** The moves as played, to state plain facts about them (what was captured, what was lost at once). */
  moves?: Move[]
  /** Engine analysis done before the model was asked (the player's costliest moves), so it does not have to ask for it. */
  analysed?: string[]
}

const PIECE: Record<PieceSymbol, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' }
/** What a move did in material, from the game itself: what it took, and whether the piece that moved was taken straight back. */
export function moveFact(moves: Move[] | undefined, ply: number): string {
  const move = moves?.[ply - 1], reply = moves?.[ply]
  if (!move) return ''
  const took = move.captured ? `took a ${PIECE[move.captured]}` : ''
  // The capturing piece and where it stood are spelled out: a model reading only "hxg5" has put that pawn on the wrong square.
  const lost = reply?.captured && reply.to === move.to ? `the ${PIECE[move.promotion ?? move.piece]} that moved was taken at once by the ${PIECE[reply.piece]} from ${reply.from} (${reply.san})` : ''
  return [took, lost].filter(Boolean).join('; ')
}

/**
 * The ideas behind a costly move, from the rules (lib/coach/position.ts): what the move allowed (ideas on the board
 * after it that were not there before), what the engine's reply does, and what the engine's choice would have done.
 */
export function moveIdeas(moves: Move[] | undefined, review: Review, ply: number): string {
  const move = moves?.[ply - 1], reviewed = review.moves[ply - 1]
  if (!move || !reviewed) return ''
  const before = new Set(positionIdeas(move.before))
  const allowed = positionIdeas(move.after).filter(i => !before.has(i) && !/ pawns: /.test(i)).slice(0, 3)
  const reply = review.moves[ply]?.bestSan
  const punished = reply ? lineIdeas(move.after, [reply], 1) : []
  const better = reviewed.bestSan && reviewed.bestSan !== reviewed.san ? lineIdeas(move.before, [reviewed.bestSan], 1) : []
  return [allowed.length ? `after it: ${allowed.join(' ')}` : '', punished.length ? `engine's reply: ${punished.join(' ')}` : '', better.length ? `engine's choice instead: ${better.join(' ')}` : ''].filter(Boolean).join(' ')
}

const sideName = (c: Color) => (c === 'w' ? 'White' : 'Black')
export const moveLabel = (m: Pick<ReviewedMove, 'ply' | 'color' | 'san'>) => `${Math.ceil(m.ply / 2)}${m.color === 'w' ? '.' : '...'} ${m.san}`
const level = (rating: number) => (rating < 1000 ? 'beginner' : rating < 1400 ? 'improving club player' : rating < 1800 ? 'solid club player' : 'strong player')

export function buildContext(game: CoachGame, review: Review): string {
  const you = game.human, them: Color = you === 'w' ? 'b' : 'w'
  const lines: string[] = []
  lines.push(`The player ("you") had ${sideName(you)}${game.rating ? `, rated about ${game.rating} (${level(game.rating)})` : ''}.`)
  lines.push(`Opponent: ${game.opponent?.name ?? 'unknown'}${game.opponent?.elo ? ` (${game.opponent.elo})` : ''}, ${sideName(them)}.`)
  lines.push(`Result: ${game.result ?? 'the game is still in progress'}.`)
  if (game.startFen) lines.push(`The game started from this position, not the usual one: ${game.startFen}`)
  const acc = (c: Color) => (review.accuracy[c] === null ? 'too few moves to grade' : review.accuracy[c]!.toFixed(1))
  lines.push(`Accuracy: you ${acc(you)}, opponent ${acc(them)}.`)
  const phases = (['opening', 'middlegame', 'endgame'] as const).filter(p => review.phaseAccuracy[you][p] !== null).map(p => `${p} ${review.phaseAccuracy[you][p]!.toFixed(0)}`)
  if (phases.length) lines.push(`Your accuracy by phase: ${phases.join(', ')}.`)
  const counts = (c: Color) => (['brilliant', 'great', 'inaccuracy', 'mistake', 'blunder'] as const).filter(k => review.counts[c][k]).map(k => `${review.counts[c][k]} ${CLASS_INFO[k].label.toLowerCase()}`).join(', ') || 'no inaccuracies, mistakes or blunders'
  lines.push(`Your moves: ${counts(you)}. Opponent's: ${counts(them)}.`)
  if (review.lessons[you].length) { lines.push('What the review says you should work on:'); for (const l of review.lessons[you]) lines.push(`- ${l.title}: ${l.detail}`) }
  if (review.keyMoments.length) lines.push(`Turning points (ply): ${review.keyMoments.join(', ')}.`)
  const worst = review.moves.filter(m => m.color === you && m.loss > 5).sort((a, b) => b.loss - a.loss)[0]
  if (worst) lines.push(`Your costliest move: ply ${worst.ply}, ${moveLabel(worst)} (${worst.evalBefore} -> ${worst.evalAfter}${worst.bestSan && worst.bestSan !== worst.san ? `; ${worst.bestSan} was better` : ''}). When the player asks about the decisive moment or their biggest mistake, explain this move, not a later move that only finished what it started.`)
  const viewed = game.viewPly !== null && game.viewPly > 0 ? review.moves[game.viewPly - 1] : null
  lines.push(viewed ? `On the board the player is looking at the position after ply ${viewed.ply} (${moveLabel(viewed)}). "This move" or "here" means that move.` : 'On the board the player is looking at the last position of the game.')
  lines.push('')
  // Quiet moves get a short row (most of a game is quiet, and free tiers count every token); the moves that matter get the full one.
  lines.push('Moves. Columns: ply | move | who | grade. Moves that cost something, and the one being looked at, continue: | evaluation before -> after (from the mover\'s side; M3 = mate in 3) | engine\'s choice when it differs | what went wrong | what the move did in material (fact) | for your costly moves, the ideas found by the rules (what the move allowed, the engine\'s reply, the engine\'s choice)')
  for (const m of review.moves) {
    const better = m.bestSan && m.bestSan !== m.san && m.klass !== 'book' && m.loss > 1.5 ? `best was ${m.bestSan}` : ''
    const quiet = m.loss <= 1.5 && !m.patterns.length && m.klass !== 'brilliant' && m.klass !== 'great' && m !== viewed
    if (quiet) { lines.push([m.ply, moveLabel(m), m.color === you ? 'you' : 'opponent', CLASS_INFO[m.klass].label.toLowerCase()].join(' | ')); continue }
    lines.push([m.ply, moveLabel(m), m.color === you ? 'you' : 'opponent', CLASS_INFO[m.klass].label.toLowerCase(), `${m.evalBefore} -> ${m.evalAfter}`, better, m.patterns.join(', '), m.loss > 5 || m.klass === 'brilliant' ? moveFact(game.moves, m.ply) : '', m.color === you && m.loss > 5 ? moveIdeas(game.moves, review, m.ply) : ''].join(' | ').replace(/( \| )+$/, ''))
  }
  if (game.analysed?.length) lines.push('', '=== ALREADY ANALYSED (Stockfish; no engine_analysis call needed for these positions) ===', game.analysed.join('\n\n'))
  if (game.history) lines.push('', '=== PLAYER HISTORY ===', game.history)
  return lines.join('\n')
}
