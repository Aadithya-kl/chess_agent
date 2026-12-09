/**
 * Comments for the move-by-move walkthrough, without a model request per move.
 *
 * - `ruleComment`: an instant comment for every move, built only from what is already known: the grade, what the move
 *   did in material, the ideas the rules find (lib/coach/position.ts), the opening name for book moves, and the
 *   engine's better move and punishing reply for mistakes.
 * - `annotationPlies` / `annotationTask`: the moves worth a real coach's comment (about 12 at most), offered to the
 *   model in ONE request for the whole game through the `annotate_game` tool.
 * - `checkAnnotations`: each model comment is checked before it replaces a rule comment: its ply must be one that was
 *   offered, and every move it names must be the move played, the engine's choice, the engine's reply, or in the
 *   engine's lines for that position. Anything else is dropped and the rule comment stays.
 *
 * Pure: no stores, no engine, no network.
 */
import type { Color, Move } from 'chess.js'
import { CLASS_INFO, type Review, type ReviewedMove } from '@/lib/review/review'
import { moveFact, moveLabel } from './context'
import { openingName } from './memory'
import { lineIdeas } from './position'

const plain = (san: string) => san.replace(/[+#!?]/g, '')
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const article = (word: string) => (/^[aeiou]/i.test(word) ? 'an' : 'a')
/** A move written with its number, as players write it: "5. Nc6+", "4... Qe7". */
const numbered = (ply: number, color: Color, san: string) => moveLabel({ ply, color, san })

/** The headline of a move: "4... Nf6 is a blunder." */
export function gradeLine(m: ReviewedMove): string {
  const label = moveLabel(m)
  switch (m.klass) {
    case 'book': return `${label} is a book move.`
    case 'best': return `${label} is the best move.`
    case 'forced': return `${label} was the only legal move.`
    case 'brilliant': case 'great': return `${label} is ${article(m.klass)} ${m.klass} move.`
    default: { const word = CLASS_INFO[m.klass].label.toLowerCase(); return `${label} is ${article(word)} ${word}${m.klass === 'good' || m.klass === 'excellent' ? ' move' : ''}.` }
  }
}

/** What one move does in ideas ("forks the king on e1 and the knight on e5"), without its number. */
function whatItDoes(fen: string, san: string): string {
  const [idea] = lineIdeas(fen, [san], 1)
  if (!idea) return ''
  return idea.replace(/^\d+\.(\.\.)?\s+\S+\s+/, '').replace(/\.$/, '')
}

/**
 * An instant comment for a move: one or two sentences, every fact from the review or the rules.
 * `whose` says "you" for the player's moves and "the opponent" otherwise.
 */
export function ruleComment(review: Review, moves: Move[], ply: number, human: Color, replySan?: string): string {
  const m = review.moves[ply - 1], move = moves[ply - 1]
  if (!m || !move) return ''
  const mine = m.color === human
  const parts: string[] = []
  if (m.klass === 'book') {
    const name = openingName(moves.slice(0, ply).map(x => x.san))
    parts.push(name ? `A standard move of the ${name}.` : 'A standard opening move.')
  }
  const does = whatItDoes(move.before, move.san)
  const fact = moveFact(moves, ply)
  if (fact) parts.push(`${capital(fact.replace(/^took /, 'it takes ').replace(/^the /, 'the '))}.`)
  else if (does && !/^takes /.test(does)) parts.push(`It ${does}.`)
  if (m.loss > 5) {
    // What went wrong: the engine's reply, and what was better.
    const reply = replySan ?? review.moves[ply]?.bestSan
    const punished = reply ? whatItDoes(move.after, reply) : ''
    if (reply && punished) parts.push(`It allows ${numbered(ply + 1, m.color === 'w' ? 'b' : 'w', reply)}, which ${punished}.`)
    else if (m.patterns.includes('allowed-mate')) parts.push(mine ? 'It walks into a forced mate.' : 'It walks into a forced mate for you to find.')
    else if (m.patterns.includes('hung')) parts.push('It leaves material hanging.')
    if (m.bestSan && plain(m.bestSan) !== plain(m.san)) {
      const better = whatItDoes(move.before, m.bestSan)
      parts.push(`${numbered(ply, m.color, m.bestSan)} was better${better ? `: it ${better}` : ''}.`)
    }
  } else if ((m.klass === 'great' || m.klass === 'brilliant') && !parts.length) {
    parts.push(mine ? 'You found the strongest move here.' : 'The opponent found the strongest move here.')
  }
  return parts.slice(0, 2).join(' ')
}

/** The moves worth a real comment, worst first, at most `max`: the player's errors, great moves, the opponent's big errors, the turning points. */
export function annotationPlies(review: Review, human: Color, max = 12): number[] {
  const picked = review.moves.filter(m =>
    (m.color === human && (m.klass === 'inaccuracy' || m.klass === 'mistake' || m.klass === 'blunder')) ||
    m.klass === 'great' || m.klass === 'brilliant' ||
    (m.color !== human && (m.klass === 'mistake' || m.klass === 'blunder')) ||
    review.keyMoments.includes(m.ply))
  return picked.sort((a, b) => b.loss - a.loss).slice(0, max).map(m => m.ply).sort((a, b) => a - b)
}

/** The moves a comment on this ply may name: the one played, the engine's choice, the engine's reply, the next move played, and the engine's lines there. */
export function allowedMoves(review: Review, moves: Move[], ply: number, lines: Map<string, string[][]> = new Map()): Set<string> {
  const out = new Set<string>()
  const add = (san: string | null | undefined) => { if (san) out.add(plain(san)) }
  add(moves[ply - 1]?.san); add(review.moves[ply - 1]?.bestSan)
  add(moves[ply]?.san); add(review.moves[ply]?.bestSan)
  for (const fen of [moves[ply - 1]?.before, moves[ply - 1]?.after]) for (const line of (fen ? lines.get(fen) : undefined) ?? []) line.forEach(add)
  return out
}

/** The moves a text names: piece moves, captures, castling and promotions ("Nf6", "exd5", "O-O", "e8=Q"); bare squares such as "e4" are read as squares. */
export function movesNamed(text: string): string[] {
  return [...text.matchAll(/(?<![A-Za-z0-9])(O-O(?:-O)?|[KQRBN][a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?|[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][18]=[QRBN])[+#]?(?![A-Za-z0-9])/g)].map(m => plain(m[1]))
}

/** The instruction for the one annotation request: which plies to comment on, with their facts. */
export function annotationTask(review: Review, moves: Move[], human: Color, plies: number[]): string {
  const rows = plies.map(ply => {
    const m = review.moves[ply - 1]
    return `- ply ${ply}: ${moveLabel(m)} by ${m.color === human ? 'you' : 'the opponent'}, ${CLASS_INFO[m.klass].label.toLowerCase()}, ${m.evalBefore} -> ${m.evalAfter}${m.bestSan && plain(m.bestSan) !== plain(m.san) ? `, engine's choice ${m.bestSan}` : ''}. Facts: ${ruleComment(review, moves, ply, human) || 'none beyond the record'}`
  })
  return `Annotate this game for a move-by-move walkthrough. Call annotate_game once, with one comment for each of these plies (and no others):\n${rows.join('\n')}`
}

export type Annotation = { ply: number; text: string }
/** The model's comments that pass the checks, and why the others were dropped. */
export function checkAnnotations(raw: unknown, offered: number[], allowed: (ply: number) => Set<string>): { kept: Annotation[]; dropped: string[] } {
  const list = (raw && typeof raw === 'object' && Array.isArray((raw as { comments?: unknown }).comments)) ? (raw as { comments: unknown[] }).comments : []
  const kept: Annotation[] = [], dropped: string[] = []
  for (const item of list.slice(0, 20)) {
    const ply = Number((item as { ply?: unknown })?.ply), text = String((item as { text?: unknown })?.text ?? '').trim().replace(/\s+/g, ' ')
    if (!offered.includes(ply)) { dropped.push(`ply ${ply}: not offered`); continue }
    if (text.length < 15 || text.length > 400) { dropped.push(`ply ${ply}: length ${text.length}`); continue }
    if (kept.some(k => k.ply === ply)) { dropped.push(`ply ${ply}: duplicate`); continue }
    const ok = allowed(ply), bad = movesNamed(text).filter(san => !ok.has(san))
    if (bad.length) { dropped.push(`ply ${ply}: names ${bad.join(', ')}`); continue }
    kept.push({ ply, text })
  }
  return { kept, dropped }
}
