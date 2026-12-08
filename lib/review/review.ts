/**
 * Game review: turns per-position engine evaluations into a class for every move (brilliant … blunder), accuracy per
 * player and per phase, an evaluation graph, the key moments, and concrete lessons: the recurring errors in this
 * game, with the moves where they happened and what to train.
 *
 * Fairness: both sides go through exactly the same rules. Engine noise (an equal-strength alternative scoring a hair
 * lower at a fixed depth) is forgiven for everyone the same way: a move whose loss is under NOISE, or that matches the
 * engine's second choice when that choice is just as good, counts as best. Nothing is waved through because of who
 * played it, and a side with too few graded moves gets no accuracy at all instead of a free 100.
 *
 * Strictness: thresholds follow Lichess's winning-chance judgements (inaccuracy from 5%, mistake from 10%, blunder
 * from 20% of winning chances lost), and a few chess facts override the percentage: missing a forced mate, walking
 * into one, or throwing away a winning position is never "good" just because the percentage drop looks small.
 *
 * Pure: the engine work happens elsewhere (lib/review/analyzer.ts). Win chances use the Lichess model
 * (https://lichess.org/page/accuracy): winPercent(cp) = 50 + 50·(2/(1+e^(−0.00368208·cp)) − 1),
 * and per-move accuracy = 103.1668·e^(−0.04354·Δwin) − 3.1669.
 */
import { Chess, type Color, type Move } from 'chess.js'
import type { WhiteScore } from '@/lib/engine/eval'
import { OPENINGS } from './openings'

export type MoveClass = 'book' | 'brilliant' | 'great' | 'best' | 'excellent' | 'good' | 'inaccuracy' | 'mistake' | 'blunder' | 'forced'
export type Phase = 'opening' | 'middlegame' | 'endgame'
/** What went wrong with a move, in chess terms (only set on inaccuracies and worse). */
export type Pattern = 'hung' | 'allowed-tactic' | 'missed-capture' | 'missed-mate' | 'allowed-mate' | 'missed-tactic' | 'threw-win'
export type PositionEval = { score: WhiteScore; best: string | null; /** Score of the second-best move (MultiPV 2), White's view. */ second?: WhiteScore | null; /** The second-best move. */ secondMove?: string | null }
export type ReviewedMove = {
  ply: number; san: string; color: Color; uci: string
  klass: MoveClass
  phase: Phase
  /** White's win chance (0-100) after the move. */
  winAfter: number
  /** Win chance the mover lost with this move (0 = best play). */
  loss: number
  accuracy: number
  bestSan: string | null
  bestUci: string | null
  /** Engine evaluation before and after the move, in pawns from the mover's side ("+1.2", "M3", "-M2"). */
  evalBefore: string
  evalAfter: string
  patterns: Pattern[]
}
export type Lesson = {
  id: Pattern | 'phase' | 'clean'
  title: string
  detail: string
  /** Moves where it happened, worst first. */
  plies: number[]
  /** What to practise. */
  train: 'tactics' | 'mates' | 'endgames' | 'openings' | 'stronger' | null
  /** Winning chance lost to this, summed: used to rank lessons. */
  cost: number
}
export type Review = {
  moves: ReviewedMove[]
  /** Accuracy per side; null when the side has fewer than MIN_GRADED graded moves. */
  accuracy: Record<Color, number | null>
  /** Graded moves per side (book and forced moves are not graded). */
  graded: Record<Color, number>
  phaseAccuracy: Record<Color, Record<Phase, number | null>>
  counts: Record<Color, Record<MoveClass, number>>
  /** White's win chance at every ply, starting position first. */
  graph: number[]
  keyMoments: number[]
  lessons: Record<Color, Lesson[]>
}

/** A side needs this many graded moves before its accuracy means anything. */
export const MIN_GRADED = 6
/** Losses under this many points of winning chance are engine noise, for both sides alike. */
export const NOISE = 1.5
const PHASE_MIN = 3

const MATE_CP = 10000
export function scoreToCp(score: WhiteScore): number {
  if (score.mate !== undefined) return score.mate === 0 ? 0 : Math.sign(score.mate) * (MATE_CP - Math.abs(score.mate) * 10)
  return Math.max(-MATE_CP, Math.min(MATE_CP, score.cp ?? 0))
}
/** White's chance of winning, 0-100. */
export function winPercent(score: WhiteScore): number {
  const cp = Math.max(-1000, Math.min(1000, scoreToCp(score)))
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1)
}
export function moveAccuracy(winLoss: number): number {
  return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * Math.max(0, winLoss)) - 3.1669))
}
/** An evaluation from one side's point of view, as players write it: +1.2, -0.4, M3, -M2. */
export function formatEval(score: WhiteScore, side: Color): string {
  const sign = side === 'w' ? 1 : -1
  if (score.mate !== undefined && score.mate !== 0) { const m = score.mate * sign; return m > 0 ? `M${m}` : `-M${-m}` }
  const cp = (score.cp ?? 0) * sign
  return `${cp > 0 ? '+' : cp < 0 ? '-' : ''}${(Math.abs(cp) / 100).toFixed(1)}`
}
const mateFor = (score: WhiteScore | undefined, side: Color) => score?.mate !== undefined && score.mate !== 0 ? (side === 'w' ? score.mate : -score.mate) : null

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }
const materialFor = (game: Chess, color: Color) => game.board().flat().reduce((sum, p) => sum + (p && p.color === color ? VALUE[p.type] : 0), 0)
const piecesFor = (game: Chess, color: Color) => game.board().flat().reduce((sum, p) => sum + (p && p.color === color && p.type !== 'p' ? VALUE[p.type] : 0), 0)

function isBook(sans: string[]) { return OPENINGS.some(o => sans.length <= o.moves.length && sans.every((s, i) => o.moves[i] === s)) }
function phaseOf(game: Chess, ply: number): Phase {
  if (piecesFor(game, 'w') <= 13 && piecesFor(game, 'b') <= 13) return 'endgame'
  return ply <= 20 ? 'opening' : 'middlegame'
}
function tryMove(fen: string, uci: string | null | undefined): Move | null {
  if (!uci) return null
  try { return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }) } catch { return null }
}

const RANK: MoveClass[] = ['best', 'excellent', 'good', 'inaccuracy', 'mistake', 'blunder']
const atLeast = (klass: MoveClass, floor: MoveClass): MoveClass => (RANK.indexOf(klass) >= 0 && RANK.indexOf(klass) < RANK.indexOf(floor) ? floor : klass)

export function classify(loss: number, isBest: boolean, extras: { book?: boolean; forced?: boolean; sacrifice?: boolean; onlyMove?: boolean; stillOk?: boolean } = {}): MoveClass {
  if (extras.book) return 'book'
  if (extras.forced) return 'forced'
  if (isBest || loss <= NOISE) {
    if (extras.sacrifice && extras.stillOk) return 'brilliant'
    if (extras.onlyMove) return 'great'
    return 'best'
  }
  if (loss <= 2.5) return 'excellent'
  if (loss <= 5) return 'good'
  if (loss <= 10) return 'inaccuracy'
  if (loss <= 20) return 'mistake'
  return 'blunder'
}

function blend(values: number[]): number {
  // Lichess blends the mean with the harmonic mean so one blunder weighs more than many fine moves.
  const mean = values.reduce((a, b) => a + b, 0) / values.length
  const harmonic = values.length / values.reduce((a, b) => a + 1 / Math.max(1, b), 0)
  return Math.round(((mean + harmonic) / 2) * 10) / 10
}

/**
 * Review a game. `evals[i]` is the evaluation of the position before ply i (evals.length = moves + 1; the last one is
 * the final position). Positions that are game over may carry a mate/0 score.
 */
export function reviewGame(moves: Move[], evals: PositionEval[], startFen?: string): Review {
  const game = new Chess(startFen)
  const graph = [winPercent(evals[0]?.score ?? { cp: 0 })]
  const reviewed: ReviewedMove[] = []
  const sans: string[] = []
  let bookStill = !startFen
  moves.forEach((move, i) => {
    const before = evals[i], after = evals[i + 1] ?? before
    const fenBefore = game.fen()
    const legalCount = game.moves().length
    const bestUci = before?.best ?? null
    const bestMove = tryMove(fenBefore, bestUci)
    const bestSan = bestMove?.san ?? null
    const mover = move.color, them: Color = mover === 'w' ? 'b' : 'w'
    const phase = phaseOf(game, i + 1)
    const materialBefore = materialFor(game, mover) - materialFor(game, them)
    game.move(move.san)
    sans.push(move.san)
    const materialAfter = materialFor(game, mover) - materialFor(game, them)
    const winBefore = winPercent(before?.score ?? { cp: 0 }), winAfter = winPercent(after?.score ?? { cp: 0 })
    const moverBefore = mover === 'w' ? winBefore : 100 - winBefore
    const moverAfter = mover === 'w' ? winAfter : 100 - winAfter
    const uci = move.from + move.to + (move.promotion ?? '')
    const secondWin = before?.second ? winPercent(before.second) : null
    const moverSecond = secondWin === null ? null : mover === 'w' ? secondWin : 100 - secondWin
    // Same rule for everyone: the engine's first choice, or its second when that is just as good, is a best move.
    const isBest = uci === bestUci || (uci === before?.secondMove && moverSecond !== null && moverBefore - moverSecond <= NOISE)
    const rawLoss = Math.max(0, moverBefore - moverAfter)
    const loss = isBest ? Math.min(rawLoss, NOISE) : rawLoss
    bookStill = bookStill && isBook(sans)
    let klass = classify(loss, isBest, {
      book: bookStill,
      forced: legalCount === 1,
      // gave up material (not a trade) and the position is still fine afterwards
      sacrifice: materialAfter <= materialBefore - 2 && !(move.captured && VALUE[move.captured] >= VALUE[move.piece]),
      stillOk: moverAfter >= 45,
      onlyMove: moverSecond !== null && moverBefore - moverSecond >= 20 && moverAfter >= 40,
    })

    // Chess facts the percentage can hide: these set a floor under the class.
    const patterns: Pattern[] = []
    const mateBefore = mateFor(before?.score, mover), mateAfter = mateFor(after?.score, mover)
    const graded = klass !== 'book' && klass !== 'forced' && !isBest
    if (graded) {
      if (mateBefore !== null && mateBefore > 0 && !(mateAfter !== null && mateAfter > 0) && !game.isCheckmate()) { patterns.push('missed-mate'); klass = atLeast(klass, mateBefore <= 2 ? 'blunder' : 'mistake') }
      if (mateAfter !== null && mateAfter < 0 && !(mateBefore !== null && mateBefore < 0)) { patterns.push('allowed-mate'); klass = atLeast(klass, 'blunder') }
      if (moverBefore >= 75 && (moverAfter <= 60 || loss >= 15)) { patterns.push('threw-win'); klass = atLeast(klass, 'mistake') }
      if (loss > 5) {
        const reply = tryMove(game.fen(), after?.best)
        const cpDrop = (scoreToCp(before?.score ?? { cp: 0 }) - scoreToCp(after?.score ?? { cp: 0 })) * (mover === 'w' ? 1 : -1)
        if (reply?.captured && VALUE[reply.captured] >= 3 && !(move.captured && VALUE[move.captured] >= VALUE[reply.captured])) patterns.push('hung')
        // a check or capture that wins material over the next moves: a fork, pin or skewer the move allowed
        else if (reply && (reply.captured || reply.san.includes('+')) && cpDrop >= 150 && !patterns.includes('allowed-mate')) patterns.push('allowed-tactic')
        if (bestMove?.captured && VALUE[bestMove.captured] >= 3 && !(move.captured && VALUE[move.captured] >= VALUE[bestMove.captured])) patterns.push('missed-capture')
        else if (bestMove && (bestMove.san.includes('+') || bestMove.san.includes('#')) && !patterns.includes('missed-mate')) patterns.push('missed-tactic')
      }
    }

    reviewed.push({
      ply: i + 1, san: move.san, color: mover, uci, klass, phase, winAfter, loss, accuracy: moveAccuracy(loss), bestSan, bestUci,
      evalBefore: formatEval(before?.score ?? { cp: 0 }, mover), evalAfter: formatEval(after?.score ?? { cp: 0 }, mover), patterns,
    })
    graph.push(winAfter)
  })

  const isGraded = (m: ReviewedMove) => m.klass !== 'book' && m.klass !== 'forced'
  const accuracy = { w: null, b: null } as Record<Color, number | null>
  const graded = { w: 0, b: 0 } as Record<Color, number>
  const phaseAccuracy = { w: { opening: null, middlegame: null, endgame: null }, b: { opening: null, middlegame: null, endgame: null } } as Review['phaseAccuracy']
  for (const color of ['w', 'b'] as const) {
    const own = reviewed.filter(m => m.color === color && isGraded(m))
    graded[color] = own.length
    if (own.length >= MIN_GRADED) accuracy[color] = blend(own.map(m => m.accuracy))
    for (const phase of ['opening', 'middlegame', 'endgame'] as const) {
      const inPhase = own.filter(m => m.phase === phase)
      if (inPhase.length >= PHASE_MIN) phaseAccuracy[color][phase] = blend(inPhase.map(m => m.accuracy))
    }
  }
  const empty = (): Record<MoveClass, number> => ({ book: 0, brilliant: 0, great: 0, best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0, forced: 0 })
  const counts = { w: empty(), b: empty() }
  for (const m of reviewed) counts[m.color][m.klass]++
  // Key moments: the biggest swings, in game order.
  const keyMoments = reviewed.filter(m => m.klass === 'mistake' || m.klass === 'blunder' || m.klass === 'brilliant' || m.klass === 'great').sort((a, b) => b.loss - a.loss).slice(0, 6).map(m => m.ply).sort((a, b) => a - b)
  const review: Review = { moves: reviewed, accuracy, graded, phaseAccuracy, counts, graph, keyMoments, lessons: { w: [], b: [] } }
  review.lessons = { w: lessonsFor(review, 'w'), b: lessonsFor(review, 'b') }
  return review
}

/** The opponent's best reply after a move, in SAN (from the next reviewed move's best line). */
const tryReply = (review: Review, m: ReviewedMove) => review.moves[m.ply]?.bestSan ?? null
const moveLabel = (m: ReviewedMove) => `${Math.ceil(m.ply / 2)}${m.color === 'w' ? '.' : '…'} ${m.san}`
const listMoves = (ms: ReviewedMove[]) => ms.slice(0, 3).map(moveLabel).join(', ') + (ms.length > 3 ? ` and ${ms.length - 3} more` : '')
const times = (n: number) => (n === 1 ? 'Once' : n === 2 ? 'Twice' : `${n} times`)
const PHASE_NAME: Record<Phase, string> = { opening: 'opening', middlegame: 'middlegame', endgame: 'endgame' }

/** The recurring errors of one side, ranked by how much they cost, each with the moves and what to practise. */
export function lessonsFor(review: Review, side: Color): Lesson[] {
  const own = review.moves.filter(m => m.color === side)
  const bad = own.filter(m => m.klass === 'inaccuracy' || m.klass === 'mistake' || m.klass === 'blunder')
  const by = (p: Pattern) => bad.filter(m => m.patterns.includes(p)).sort((a, b) => b.loss - a.loss)
  const cost = (ms: ReviewedMove[]) => ms.reduce((sum, m) => sum + m.loss, 0)
  const lessons: Lesson[] = []
  const add = (id: Lesson['id'], ms: ReviewedMove[], title: string, detail: string, train: Lesson['train']) => { if (ms.length) lessons.push({ id, title, detail, plies: ms.map(m => m.ply), train, cost: cost(ms) }) }

  const allowed = by('allowed-mate')
  add('allowed-mate', allowed, 'Mate threats overlooked', `${times(allowed.length)} you walked into a forced mate (${listMoves(allowed)}). Before every move, look at every check your opponent could give in reply.`, 'mates')
  const missedMate = by('missed-mate')
  add('missed-mate', missedMate, 'Checkmates missed', `${times(missedMate.length)} you had a forced mate and played something else (${listMoves(missedMate)}${missedMate[0]?.bestSan ? `; ${moveLabel(missedMate[0]).split(' ')[0]} ${missedMate[0].bestSan} started it` : ''}). Check every check, capture and threat first.`, 'mates')
  const hung = by('hung')
  add('hung', hung, 'Pieces left hanging', `${times(hung.length)} your move let the opponent win material (${listMoves(hung)}). Before you let go of a piece, ask what they can capture now and whether it is defended.`, 'tactics')
  const allowedTactic = by('allowed-tactic')
  add('allowed-tactic', allowedTactic, 'Tactics allowed', `${times(allowedTactic.length)} your move let the opponent win material with a forcing move (${allowedTactic.slice(0, 3).map(m => `${moveLabel(m)}: they had ${tryReply(review, m) ?? 'a forcing reply'}`).join('; ')}). Before you move, check every check and capture your opponent would have next.`, 'tactics')
  const missedCap = by('missed-capture')
  add('missed-capture', missedCap, 'Free material missed', `${times(missedCap.length)} you could have won material and did not (${missedCap.slice(0, 3).map(m => `${moveLabel(m)}: ${m.bestSan} was better`).join('; ')}). Scan for undefended pieces on every move.`, 'tactics')
  const tactic = by('missed-tactic')
  add('missed-tactic', tactic, 'Forcing moves missed', `${times(tactic.length)} the strongest move was a check you did not consider (${tactic.slice(0, 3).map(m => `${moveLabel(m)}: ${m.bestSan}`).join('; ')}). Look at checks first, then captures, then threats.`, 'tactics')
  const threw = by('threw-win')
  add('threw-win', threw, 'Winning positions let slip', `${times(threw.length)} you were winning and let it go (${threw.slice(0, 3).map(m => `${moveLabel(m)}: ${m.evalBefore} to ${m.evalAfter}`).join('; ')}). When ahead, trade pieces, keep your king safe and take away counterplay.`, 'endgames')

  // The weakest phase, when it clearly trails the strongest.
  const phases = (['opening', 'middlegame', 'endgame'] as const).map(p => ({ p, acc: review.phaseAccuracy[side][p] })).filter((x): x is { p: Phase; acc: number } => x.acc !== null)
  if (phases.length >= 2) {
    const worst = phases.reduce((a, b) => (b.acc < a.acc ? b : a)), best = phases.reduce((a, b) => (b.acc > a.acc ? b : a))
    if (worst.acc < 80 && best.acc - worst.acc >= 10) {
      const ms = own.filter(m => m.phase === worst.p && m.loss > 5).sort((a, b) => b.loss - a.loss)
      lessons.push({ id: 'phase', title: `Your ${PHASE_NAME[worst.p]} needs work`, detail: `Accuracy ${worst.acc.toFixed(0)} in the ${PHASE_NAME[worst.p]} against ${best.acc.toFixed(0)} in the ${PHASE_NAME[best.p]}.${worst.p === 'endgame' ? ' Endgame drills against full-strength defence fix this fastest.' : worst.p === 'opening' ? ' Learn the main ideas of one opening for each colour and stick to them.' : ' Slow down in complicated positions: list the forcing moves for both sides before you choose.'}`, plies: ms.map(m => m.ply), train: worst.p === 'endgame' ? 'endgames' : worst.p === 'opening' ? 'openings' : 'tactics', cost: cost(ms) / 4 })
    }
  }
  lessons.sort((a, b) => b.cost - a.cost)
  const acc = review.accuracy[side]
  if (!lessons.length && acc !== null && acc >= 85 && review.counts[side].mistake + review.counts[side].blunder === 0) {
    lessons.push({ id: 'clean', title: 'No recurring errors', detail: `Accuracy ${acc.toFixed(1)} with no mistakes or blunders. This opponent is not testing you: move up to a stronger one.`, plies: [], train: 'stronger', cost: 0 })
  }
  return lessons.slice(0, 4)
}

/** `symbol` is the classic annotation mark; `icon` (components/icons.tsx) is used where there is no mark. */
export const CLASS_INFO: Record<MoveClass, { label: string; symbol: string; tone: string; icon?: string }> = {
  book: { label: 'Book', symbol: '', icon: 'book', tone: 'book' },
  brilliant: { label: 'Brilliant', symbol: '!!', tone: 'brilliant' },
  great: { label: 'Great', symbol: '!', tone: 'great' },
  best: { label: 'Best', symbol: '', icon: 'star', tone: 'best' },
  excellent: { label: 'Excellent', symbol: '', icon: 'check', tone: 'excellent' },
  good: { label: 'Good', symbol: '', icon: 'check', tone: 'good' },
  inaccuracy: { label: 'Inaccuracy', symbol: '?!', tone: 'inaccuracy' },
  mistake: { label: 'Mistake', symbol: '?', tone: 'mistake' },
  blunder: { label: 'Blunder', symbol: '??', tone: 'blunder' },
  forced: { label: 'Forced', symbol: '', icon: 'chevron-right', tone: 'forced' },
}

/** A factual one-paragraph summary for the review panel: numbers, the costliest move, the top lesson. No praise. */
export function reviewSummary(review: Review, human: Color): string {
  const n = review.graded[human]
  if (review.accuracy[human] === null) return `Too short to grade: ${n} move${n === 1 ? '' : 's'} of yours after the opening, and a fair grade needs at least ${MIN_GRADED}. Play a longer game and review it again.`
  const acc = review.accuracy[human]!, c = review.counts[human]
  const errors = [c.blunder && `${c.blunder} blunder${c.blunder > 1 ? 's' : ''}`, c.mistake && `${c.mistake} mistake${c.mistake > 1 ? 's' : ''}`, c.inaccuracy && `${c.inaccuracy} inaccurac${c.inaccuracy > 1 ? 'ies' : 'y'}`].filter(Boolean).join(', ') || 'no inaccuracies, mistakes or blunders'
  const worst = review.moves.filter(m => m.color === human && m.loss > 5).sort((a, b) => b.loss - a.loss)[0]
  const costly = worst ? ` Costliest move: ${moveLabel(worst)} (${worst.evalBefore} to ${worst.evalAfter}${worst.bestSan && worst.bestSan !== worst.san ? `; ${worst.bestSan} was best` : ''}).` : ''
  const lesson = review.lessons[human][0]
  const focus = lesson && lesson.id !== 'clean' ? ` Work on: ${lesson.title.toLowerCase()}.` : ''
  return `${acc.toFixed(1)}% accuracy over ${n} graded moves: ${errors}.${costly}${focus}`
}
