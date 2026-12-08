/**
 * Chess facts in words, for the coach (lib/coach/agent.ts). A language model reads a FEN badly and invents pieces;
 * it reads "White: Kg1, Qd1, Nf3 … Loose pieces: Black Nc6" well. Everything here comes from the rules (chess.js),
 * nothing is an opinion: where the pieces are, the material count, which pieces are attacked and undefended, and
 * the checks and captures the side to move has.
 *
 * Pure: no engine, no stores.
 */
import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js'
import type { UciScore } from '@/lib/engine/uci'

const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }
const LETTER: Record<PieceSymbol, string> = { k: 'K', q: 'Q', r: 'R', b: 'B', n: 'N', p: '' }
const NAME: Record<PieceSymbol, string> = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' }
const ORDER: PieceSymbol[] = ['k', 'q', 'r', 'b', 'n', 'p']
const sideName = (c: Color) => (c === 'w' ? 'White' : 'Black')
const label = (type: PieceSymbol, square: Square) => `${LETTER[type]}${square}`

type Placed = { type: PieceSymbol; color: Color; square: Square }
function pieces(game: Chess): Placed[] {
  return game.board().flat().filter((p): p is NonNullable<typeof p> => p !== null).map(p => ({ type: p.type, color: p.color, square: p.square }))
}

/** Pieces of `color` that can be won right now: attacked and undefended, or attacked by something cheaper. */
export function loosePieces(game: Chess, color: Color): string[] {
  const them: Color = color === 'w' ? 'b' : 'w'
  const board = new Map(pieces(game).map(p => [p.square, p]))
  const out: string[] = []
  for (const piece of pieces(game)) {
    if (piece.color !== color || piece.type === 'k') continue
    const attackers = game.attackers(piece.square, them)
    if (!attackers.length) continue
    const defenders = game.attackers(piece.square, color)
    const cheapest = attackers.map(sq => board.get(sq)!).sort((a, b) => VALUE[a.type] - VALUE[b.type])[0]
    const by = attackers.map(sq => label(board.get(sq)!.type, sq)).join(', ')
    if (!defenders.length) out.push(`${NAME[piece.type]} ${piece.square} is attacked by ${by} and not defended`)
    else if (cheapest.type !== 'k' && VALUE[cheapest.type] < VALUE[piece.type]) out.push(`${NAME[piece.type]} ${piece.square} is attacked by the cheaper ${NAME[cheapest.type]} on ${cheapest.square}`)
  }
  return out
}

/** A position as plain statements of fact. */
export function describePosition(fen: string): string {
  const game = new Chess(fen)
  const all = pieces(game)
  const lines: string[] = []
  const turn = game.turn()
  if (game.isCheckmate()) lines.push(`Checkmate: ${sideName(turn)} is mated.`)
  else if (game.isStalemate()) lines.push(`Stalemate: ${sideName(turn)} has no legal move. Draw.`)
  else if (game.isDraw()) lines.push('The game is drawn here.')
  else lines.push(`${sideName(turn)} to move${game.inCheck() ? ' and is in check' : ''}.`)
  for (const color of ['w', 'b'] as const) {
    const own = all.filter(p => p.color === color)
    const officers = ORDER.filter(t => t !== 'p').flatMap(t => own.filter(p => p.type === t).map(p => label(t, p.square)))
    const pawns = own.filter(p => p.type === 'p').map(p => p.square).sort()
    lines.push(`${sideName(color)}: ${officers.join(', ')}${pawns.length ? `; pawns ${pawns.join(' ')}` : '; no pawns'}`)
  }
  const material = (c: Color) => all.filter(p => p.color === c).reduce((sum, p) => sum + VALUE[p.type], 0)
  const w = material('w'), b = material('b')
  lines.push(`Material (pawn 1, knight/bishop 3, rook 5, queen 9): White ${w}, Black ${b}${w === b ? ' (level)' : ` (${w > b ? 'White' : 'Black'} is up ${Math.abs(w - b)})`}.`)
  for (const color of ['w', 'b'] as const) {
    const loose = loosePieces(game, color)
    if (loose.length) lines.push(`${sideName(color)} pieces that can be won: ${loose.join('; ')}.`)
  }
  const ideas = positionIdeas(fen)
  if (ideas.length) lines.push('Ideas on the board (found by the rules; Stockfish says what they are worth):', ...ideas.map(i => `- ${i}`))
  if (!game.isGameOver()) {
    const moves = game.moves({ verbose: true })
    const checks = moves.filter(m => m.san.includes('+') || m.san.includes('#')).map(m => m.san)
    const captures = moves.filter(m => m.captured).map(m => m.san)
    lines.push(`Checks ${sideName(turn)} can give: ${checks.length ? checks.join(', ') : 'none'}.`)
    lines.push(`Captures ${sideName(turn)} can make: ${captures.length ? captures.join(', ') : 'none'}.`)
  }
  return lines.join('\n')
}

/** Who is ahead in material, in words: "level", "White is up 3". */
export function materialBalance(fen: string): string {
  const all = pieces(new Chess(fen))
  const total = (c: Color) => all.filter(p => p.color === c).reduce((sum, p) => sum + VALUE[p.type], 0)
  const w = total('w'), b = total('b')
  return w === b ? 'level' : `${w > b ? 'White' : 'Black'} is up ${Math.abs(w - b)}`
}

/** A line of UCI moves as a list of SAN moves, stopping at the first illegal one. */
export function lineSans(fen: string, uciMoves: string[], max = 8): string[] {
  const game = new Chess(fen)
  const out: string[] = []
  for (const uci of uciMoves.slice(0, max)) { try { out.push(game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san) } catch { break } }
  return out
}

/** An engine score (side to move's view, as UCI reports it) in words from White's point of view. */
export function scoreText(score: UciScore, turn: Color): string {
  const sign = turn === 'w' ? 1 : -1
  if (score.mate !== undefined) {
    if (score.mate === 0) return 'checkmate'
    const forWhite = score.mate * sign > 0
    return `${forWhite ? 'White' : 'Black'} mates in ${Math.abs(score.mate)}`
  }
  const cp = (score.cp ?? 0) * sign
  const pawns = (Math.abs(cp) / 100).toFixed(1)
  if (Math.abs(cp) < 30) return `${cp >= 0 ? '+' : '-'}${pawns} (equal)`
  const who = cp > 0 ? 'White' : 'Black'
  const size = Math.abs(cp) < 100 ? 'slightly better' : Math.abs(cp) < 300 ? 'clearly better' : 'winning'
  return `${cp > 0 ? '+' : '-'}${pawns} (${who} is ${size})`
}

/** A line of UCI moves written the way players write it: "12. Bxf7+ Kxf7 13. Ng5+". Stops at the first illegal move. */
export function lineToSan(fen: string, uciMoves: string[], max = 8): string {
  const game = new Chess(fen)
  const out: string[] = []
  for (const uci of uciMoves.slice(0, max)) {
    const number = game.moveNumber(), white = game.turn() === 'w'
    let san: string
    try { san = game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san } catch { break }
    out.push(white ? `${number}. ${san}` : out.length ? san : `${number}... ${san}`)
  }
  return out.join(' ')
}

/**
 * Play moves (SAN such as "Nf3", or UCI such as "g1f3") from a position. Returns the new FEN and the moves as played,
 * or the first move that is not legal with the legal ones, so the coach can correct itself.
 */
export function playLine(fen: string, moves: string[]): { ok: true; fen: string; played: string[] } | { ok: false; error: string } {
  const game = new Chess(fen)
  const played: string[] = []
  for (const raw of moves) {
    const text = String(raw).trim().replace(/^\d+\.(\.\.)?\s*/, '')
    if (!text) continue
    try {
      const uci = /^[a-h][1-8][a-h][1-8][qrbn]?$/.exec(text)
      played.push((uci ? game.move({ from: text.slice(0, 2), to: text.slice(2, 4), promotion: text[4] }) : game.move(text)).san)
    } catch {
      const legal = game.moves()
      return { ok: false, error: `"${text}" is not a legal move for ${sideName(game.turn())} here${played.length ? ` (after ${played.join(' ')})` : ''}. Legal moves: ${legal.length ? legal.join(', ') : 'none, the game is over'}.` }
    }
  }
  return { ok: true, fen: game.fen(), played }
}

// ---------------------------------------------------------------------------------------------------------------
// Ideas: tactical and structural facts, found by the rules alone. The coach explains a mistake with these (a fork,
// a pin, a weak back rank) instead of only with material. Every function is pure and deterministic; none of them
// evaluates a position: they say what is on the board, and Stockfish says what it is worth.
// ---------------------------------------------------------------------------------------------------------------

type Board = Map<Square, Placed>
const FILES = 'abcdefgh'
/** Values for deciding what is a real target. The king counts as more than anything else. */
const WORTH: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 }
const ROOK_DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const
const BISHOP_DIRS = [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const
const KNIGHT_JUMPS = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]] as const
const KING_STEPS = [...ROOK_DIRS, ...BISHOP_DIRS]
const fileOf = (s: Square) => s.charCodeAt(0) - 97
const rankOf = (s: Square) => Number(s[1]) - 1
const at = (f: number, r: number): Square | null => (f >= 0 && f < 8 && r >= 0 && r < 8 ? `${FILES[f]}${r + 1}` as Square : null)
const other = (c: Color): Color => (c === 'w' ? 'b' : 'w')
/** "the knight on e5" */
const the = (p: Placed) => `the ${NAME[p.type]} on ${p.square}`
const whose = (c: Color) => (c === 'w' ? 'White\'s' : 'Black\'s')
const list = (items: string[]) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`)

function boardOf(fen: string): { game: Chess; board: Board } {
  const game = new Chess(fen)
  return { game, board: new Map(pieces(game).map(p => [p.square, p])) }
}

function directions(type: PieceSymbol) {
  return type === 'r' ? ROOK_DIRS : type === 'b' ? BISHOP_DIRS : type === 'q' ? KING_STEPS : []
}

/** The squares a piece attacks (moves along its lines up to and including the first piece, pins ignored). */
export function attackedFrom(board: Board, from: Square): Square[] {
  const piece = board.get(from)
  if (!piece) return []
  const f = fileOf(from), r = rankOf(from), out: Square[] = []
  const add = (s: Square | null) => { if (s) out.push(s) }
  if (piece.type === 'p') { const dr = piece.color === 'w' ? 1 : -1; add(at(f - 1, r + dr)); add(at(f + 1, r + dr)) }
  else if (piece.type === 'n') for (const [df, dr] of KNIGHT_JUMPS) add(at(f + df, r + dr))
  else if (piece.type === 'k') for (const [df, dr] of KING_STEPS) add(at(f + df, r + dr))
  else for (const [df, dr] of directions(piece.type)) {
    for (let i = 1; ; i++) { const s = at(f + df * i, r + dr * i); if (!s) break; out.push(s); if (board.has(s)) break }
  }
  return out
}

function attackersOf(board: Board, square: Square, color: Color): Placed[] {
  return [...board.values()].filter(p => p.color === color && attackedFrom(board, p.square).includes(square))
}

/** The pieces of the other side that a piece really threatens: the king, anything worth more, or anything undefended (pawns left out). */
function targetsOf(board: Board, from: Square): Placed[] {
  const piece = board.get(from)
  if (!piece) return []
  return attackedFrom(board, from).map(s => board.get(s)).filter((t): t is Placed => !!t && t.color !== piece.color && t.type !== 'p')
    .filter(t => t.type === 'k' || WORTH[t.type] > WORTH[piece.type] || !attackersOf(board, t.square, t.color).length)
}

export type Fork = { by: Placed; targets: Placed[] }
/** Pieces that attack two or more real targets at once. */
export function findForks(fen: string): Fork[] {
  const { board } = boardOf(fen)
  return [...board.values()].map(by => ({ by, targets: targetsOf(board, by.square).sort((a, b) => WORTH[b.type] - WORTH[a.type]) })).filter(f => f.targets.length >= 2)
}

export type LineTactic = { kind: 'pin' | 'skewer'; by: Placed; front: Placed; back: Placed }
/** Pins and skewers by one line piece (bishop, rook, queen). */
function lineTacticsFrom(board: Board, from: Square): LineTactic[] {
  const by = board.get(from)
  if (!by) return []
  const out: LineTactic[] = []
  for (const [df, dr] of directions(by.type)) {
    const hit: Placed[] = []
    for (let i = 1; hit.length < 2; i++) { const s = at(fileOf(from) + df * i, rankOf(from) + dr * i); if (!s) break; const p = board.get(s); if (p) hit.push(p) }
    const [front, back] = hit
    if (!front || !back || front.color === by.color || back.color === by.color) continue
    // A pin that matters: to the king, or to something worth more than the front piece that the attacker would really win
    // (worth more than the attacker, or undefended). A pawn counts as pinned only to its king or queen.
    const wins = back.type === 'k' || WORTH[back.type] > WORTH[by.type] || !attackersOf(board, back.square, back.color).length
    if (front.type !== 'k' && (back.type === 'k' || WORTH[back.type] > WORTH[front.type]) && wins && (front.type !== 'p' || back.type === 'k' || back.type === 'q')) out.push({ kind: 'pin', by, front, back })
    else if (back.type !== 'p' && (front.type === 'k' || WORTH[front.type] > WORTH[back.type]) && (WORTH[back.type] > WORTH[by.type] || !attackersOf(board, back.square, back.color).length)) out.push({ kind: 'skewer', by, front, back })
  }
  return out
}
/** Every pin and skewer on the board. A pin: the front piece cannot move without exposing a more valuable one (or the king). */
export function findLineTactics(fen: string): LineTactic[] {
  const { board } = boardOf(fen)
  return [...board.values()].filter(p => directions(p.type).length).flatMap(p => lineTacticsFrom(board, p.square))
}

export type Discovery = { by: Placed; mover: Placed; target: Placed }
/** Discovered attacks ready to go: a line piece aimed through one of its own pieces at a real target behind it. */
export function findDiscoveries(fen: string): Discovery[] {
  const { board } = boardOf(fen)
  const out: Discovery[] = []
  for (const by of board.values()) for (const [df, dr] of directions(by.type)) {
    const hit: Placed[] = []
    for (let i = 1; hit.length < 2; i++) { const s = at(fileOf(by.square) + df * i, rankOf(by.square) + dr * i); if (!s) break; const p = board.get(s); if (p) hit.push(p) }
    const [mover, target] = hit
    if (!mover || !target || mover.color !== by.color || mover.type === 'k' || target.color === by.color || target.type === 'p') continue
    if (target.type === 'k' || WORTH[target.type] > WORTH[by.type] || !attackersOf(board, target.square, target.color).length) out.push({ by, mover, target })
  }
  return out
}

export type Overload = { defender: Placed; guards: Placed[] }
/** A piece that is the only defender of two or more attacked pieces: it cannot hold both. */
export function findOverloaded(fen: string): Overload[] {
  const { board } = boardOf(fen)
  const duties = new Map<Square, Placed[]>()
  for (const piece of board.values()) {
    if (piece.type === 'k' || piece.type === 'p' || !attackersOf(board, piece.square, other(piece.color)).length) continue
    const defenders = attackersOf(board, piece.square, piece.color)
    if (defenders.length === 1) duties.set(defenders[0].square, [...(duties.get(defenders[0].square) ?? []), piece])
  }
  return [...duties].filter(([, guards]) => guards.length >= 2).map(([square, guards]) => ({ defender: board.get(square)!, guards }))
}

/** Moves that mate at once for the side to move; with `side` the other side, what it would mate with if it were its turn (a threat). */
export function mateThreats(fen: string, side?: Color): string[] {
  let game = new Chess(fen)
  if (side && side !== game.turn()) {
    if (game.inCheck()) return [] // the side to move must answer the check first; no threat to speak of
    const parts = fen.split(' ')
    parts[1] = side; parts[3] = '-'
    try { game = new Chess(parts.join(' ')) } catch { return [] }
  }
  if (game.isGameOver()) return []
  return game.moves({ verbose: true }).filter(m => { game.move(m); const mate = game.isCheckmate(); game.undo(); return mate }).map(m => m.san)
}

export type BackRank = { king: Placed; blocked: Square[] }
/** A king on its first rank that cannot step off it (own pieces in the way, or the squares covered) while the other side has a rook or queen. */
export function backRankWeakness(fen: string, color: Color): BackRank | null {
  const { board } = boardOf(fen)
  const king = [...board.values()].find(p => p.type === 'k' && p.color === color)
  const home = color === 'w' ? 0 : 7, up = color === 'w' ? 1 : -1
  if (!king || rankOf(king.square) !== home) return null
  // Still able to castle: the king has not settled anywhere yet, and its first rank is full of its own pieces.
  if (/[KQ]/.test(fen.split(' ')[2] ?? '') && color === 'w' || /[kq]/.test(fen.split(' ')[2] ?? '') && color === 'b') return null
  if (![...board.values()].some(p => p.color !== color && (p.type === 'r' || p.type === 'q'))) return null
  const forward = [-1, 0, 1].map(df => at(fileOf(king.square) + df, home + up)).filter((s): s is Square => !!s)
  const free = forward.filter(s => board.get(s)?.color !== color && !attackersOf(board, s, other(color)).length)
  // A rank check needs a way in: an empty square beside the king on its own rank (in the starting position the
  // king is boxed in by its own pieces, which is no weakness).
  const side = [-1, 1].map(df => at(fileOf(king.square) + df, home)).filter((s): s is Square => !!s)
  // A rook or queen of its own that sees the king along the rank guards it.
  const guarded = [...board.values()].some(p => p.color === color && (p.type === 'r' || p.type === 'q') && rankOf(p.square) === home && between(p.square, king.square).every(s => !board.has(s)))
  return free.length || guarded || side.every(s => board.get(s)?.color === color) ? null : { king, blocked: forward }
}

export type KingSafety = { king: Placed; openFiles: string[]; halfOpenFiles: string[]; missingShield: Square[] }
/** Open lines toward a king (when the other side has a rook or queen to use them) and holes in a castled king's pawn shield. */
export function kingSafety(fen: string, color: Color): KingSafety | null {
  const { board } = boardOf(fen)
  const king = [...board.values()].find(p => p.type === 'k' && p.color === color)
  if (!king) return null
  const heavy = [...board.values()].some(p => p.color !== color && (p.type === 'r' || p.type === 'q'))
  const kf = fileOf(king.square), up = color === 'w' ? 1 : -1, home = color === 'w' ? 0 : 7
  const pawnsOn = (f: number, c: Color) => [...board.values()].some(p => p.type === 'p' && p.color === c && fileOf(p.square) === f)
  const openFiles: string[] = [], halfOpenFiles: string[] = [], missingShield: Square[] = []
  for (const f of [kf - 1, kf, kf + 1].filter(f => f >= 0 && f < 8)) {
    if (!heavy) break
    if (!pawnsOn(f, color) && !pawnsOn(f, other(color))) openFiles.push(`${FILES[f]}-file`)
    // Half-open (only the other side's pawns on it): worth saying when a rook or queen of the other side already stands on it.
    else if (!pawnsOn(f, color) && [...board.values()].some(p => p.color !== color && (p.type === 'r' || p.type === 'q') && fileOf(p.square) === f)) halfOpenFiles.push(`${FILES[f]}-file`)
  }
  // A castled king (wing files, near home): which of the three shield files has no own pawn one or two squares in front.
  if ((kf <= 2 || kf >= 5) && Math.abs(rankOf(king.square) - home) <= 1) {
    for (const f of [kf - 1, kf, kf + 1].filter(f => f >= 0 && f < 8)) {
      const near = [1, 2].map(d => at(f, rankOf(king.square) + up * d)).filter((s): s is Square => !!s)
      if (!near.some(s => board.get(s)?.type === 'p' && board.get(s)?.color === color)) missingShield.push(near[0])
    }
  }
  return openFiles.length || halfOpenFiles.length || missingShield.length ? { king, openFiles, halfOpenFiles, missingShield } : null
}

export type PawnFacts = { passed: Square[]; isolated: Square[]; doubled: string[] }
/** Passed pawns (no enemy pawn ahead on its file or the next ones), isolated pawns (no own pawn on the next files), doubled pawns. */
export function pawnStructure(fen: string, color: Color): PawnFacts {
  const { board } = boardOf(fen)
  const pawns = [...board.values()].filter(p => p.type === 'p')
  const own = pawns.filter(p => p.color === color), theirs = pawns.filter(p => p.color !== color)
  const ahead = (a: Square, b: Square) => (color === 'w' ? rankOf(b) > rankOf(a) : rankOf(b) < rankOf(a))
  const passed = own.filter(p => !theirs.some(t => Math.abs(fileOf(t.square) - fileOf(p.square)) <= 1 && ahead(p.square, t.square))).map(p => p.square).sort()
  const isolated = own.filter(p => !own.some(o => Math.abs(fileOf(o.square) - fileOf(p.square)) === 1)).map(p => p.square).sort()
  const doubled = [...new Set(own.map(p => fileOf(p.square)))].filter(f => own.filter(p => fileOf(p.square) === f).length > 1).map(f => `${FILES[f]}-file`)
  return { passed, isolated, doubled }
}

/** The ideas in a position, as sentences for the coach. Empty when there is nothing tactical or structural worth saying. */
export function positionIdeas(fen: string): string[] {
  const game = new Chess(fen)
  if (game.isGameOver()) return []
  const turn = game.turn(), out: string[] = []
  const mates = mateThreats(fen)
  if (mates.length) out.push(`${sideName(turn)} can mate at once: ${mates.join(', ')}.`)
  const threats = mateThreats(fen, other(turn))
  if (threats.length) out.push(`${sideName(other(turn))} threatens mate (if it were its move): ${threats.join(', ')}.`)
  for (const f of findForks(fen)) out.push(`Fork: ${whose(f.by.color)} ${NAME[f.by.type]} on ${f.by.square} attacks ${list(f.targets.map(the))} at once.`)
  for (const t of findLineTactics(fen)) {
    out.push(t.kind === 'pin'
      ? `Pin: ${whose(t.front.color)} ${NAME[t.front.type]} on ${t.front.square} is pinned by the ${NAME[t.by.type]} on ${t.by.square} to ${t.back.type === 'k' ? 'its king' : the(t.back)} behind it${t.back.type === 'k' ? ' (it may not move off the line)' : ''}.`
      : `Skewer: ${whose(t.by.color)} ${NAME[t.by.type]} on ${t.by.square} attacks ${the(t.front)}, and ${the(t.back)} stands behind it on the same line.`)
  }
  for (const d of findDiscoveries(fen)) out.push(`Discovered ${d.target.type === 'k' ? 'check' : 'attack'} ready: if ${whose(d.mover.color)} ${NAME[d.mover.type]} on ${d.mover.square} moves, the ${NAME[d.by.type]} on ${d.by.square} attacks ${the(d.target)}.`)
  for (const o of findOverloaded(fen)) out.push(`Overloaded: ${whose(o.defender.color)} ${NAME[o.defender.type]} on ${o.defender.square} is the only defender of ${list(o.guards.map(the))}, which are both attacked.`)
  for (const color of ['w', 'b'] as const) {
    const weak = backRankWeakness(fen, color)
    if (weak) out.push(`Weak back rank: ${whose(color)} king on ${weak.king.square} cannot step off its first rank (${weak.blocked.join(', ')} blocked or covered), so a rook or queen check on that rank could be mate.`)
    const safety = kingSafety(fen, color)
    if (safety) {
      const parts = [safety.openFiles.length ? `open ${list(safety.openFiles)} (no pawns)` : '', safety.halfOpenFiles.length ? `no own pawn on the ${list(safety.halfOpenFiles)}` : '', safety.missingShield.length ? `pawn shield missing in front (${safety.missingShield.join(', ')})` : ''].filter(Boolean)
      out.push(`King safety, ${whose(color)} king on ${safety.king.square}: ${parts.join('; ')}.`)
    }
  }
  for (const color of ['w', 'b'] as const) {
    const pawns = pawnStructure(fen, color)
    const parts = [pawns.passed.length ? `passed ${pawns.passed.join(' ')}` : '', pawns.isolated.length ? `isolated ${pawns.isolated.join(' ')}` : '', pawns.doubled.length ? `doubled on the ${list(pawns.doubled)}` : ''].filter(Boolean)
    if (parts.length) out.push(`${sideName(color)} pawns: ${parts.join('; ')}.`)
  }
  return out
}

/**
 * What each move of a line does, in ideas: checkmate, a fork, a pin or skewer, a discovered attack, a mate threat, or
 * the piece it wins. For Stockfish's lines: the punishing reply after a mistake and the better line before it.
 * Moves are given in SAN or UCI, as playLine takes them; stops at the first illegal one.
 */
export function lineIdeas(fen: string, moves: string[], max = 4): string[] {
  const game = new Chess(fen)
  const out: string[] = []
  for (const raw of moves.slice(0, max)) {
    const label = `${game.moveNumber()}${game.turn() === 'w' ? '.' : '...'}`
    const before = new Map(pieces(game).map(p => [p.square, p]))
    let move: ReturnType<Chess['move']>
    try {
      const text = String(raw).trim()
      move = /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(text) ? game.move({ from: text.slice(0, 2), to: text.slice(2, 4), promotion: text[4] }) : game.move(text)
    } catch { break }
    const name = `${label} ${move.san}`
    const board: Board = new Map(pieces(game).map(p => [p.square, p]))
    if (game.isCheckmate()) {
      // Why nothing can take the mating piece or block: pinned defenders.
      const pinned = [...board.values()].filter(p => directions(p.type).length && p.color === move.color).flatMap(p => lineTacticsFrom(board, p.square)).filter(t => t.kind === 'pin' && t.back.type === 'k')
      const mated = [...board.values()].find(p => p.type === 'k' && p.color !== move.color)!
      const backRank = rankOf(mated.square) === (mated.color === 'w' ? 0 : 7) && rankOf(move.to) === rankOf(mated.square)
      out.push(`${name} is ${backRank ? 'a back-rank mate' : 'checkmate'}${pinned.length ? ` (${list(pinned.map(t => `${the(t.front)} is pinned to its king by the ${NAME[t.by.type]} on ${t.by.square}`))})` : ''}.`)
      break
    }
    const said: string[] = []
    if (move.captured && WORTH[move.captured] >= 3) said.push(`takes the ${NAME[move.captured]}`)
    const forked = targetsOf(board, move.to).sort((a, b) => WORTH[b.type] - WORTH[a.type])
    const lined = lineTacticsFrom(board, move.to)
    if (forked.length >= 2 && !lined.some(t => t.kind === 'skewer')) said.push(`forks ${list(forked.map(the))}`)
    else if (forked.length === 1 && !lined.some(t => t.front.square === forked[0].square)) said.push(`attacks ${the(forked[0])}`)
    for (const t of lined) said.push(t.kind === 'pin' ? `pins ${the(t.front)} to ${t.back.type === 'k' ? 'the king' : the(t.back)}` : `skewers ${the(t.front)} and ${the(t.back)} behind it`)
    // A discovered attack: a line piece of the mover that now reaches a target through the square the moved piece left.
    for (const by of board.values()) {
      if (by.color !== move.color || by.square === move.to || !directions(by.type).length) continue
      const now = targetsOf(board, by.square).filter(t => !attackedFrom(new Map(before), by.square).includes(t.square))
      for (const target of now) if (between(by.square, target.square).includes(move.from)) said.push(`uncovers the ${NAME[by.type]} on ${by.square}: discovered ${target.type === 'k' ? 'check' : `attack on ${the(target)}`}`)
    }
    if (!game.inCheck()) { const threats = mateThreats(game.fen(), move.color); if (threats.length) said.push(`threatens mate with ${threats.slice(0, 2).join(' or ')}`) }
    else if (!said.some(s => s.includes('check') || s.includes('the king'))) said.push('gives check')
    if (said.length) out.push(`${name} ${list(said)}.`)
  }
  return out
}

/** The squares strictly between two squares on one line (empty when they are not on a line). */
function between(a: Square, b: Square): Square[] {
  const df = Math.sign(fileOf(b) - fileOf(a)), dr = Math.sign(rankOf(b) - rankOf(a))
  const fd = Math.abs(fileOf(b) - fileOf(a)), rd = Math.abs(rankOf(b) - rankOf(a))
  if (!(fd === 0 || rd === 0 || fd === rd)) return []
  const out: Square[] = []
  for (let i = 1; i < Math.max(fd, rd); i++) out.push(at(fileOf(a) + df * i, rankOf(a) + dr * i)!)
  return out
}
