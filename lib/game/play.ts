'use client'
/**
 * Play the coach: the player plays a game against Vega (Stockfish at a chosen strength). After each of the player's
 * moves a quick engine check grades it and the coach says what it was at once, from the rules and the engine
 * (lib/coach/annotate.ts): no model request per move. Hint, takeback and resign; at the end the game can be reviewed
 * in full. The moves live in the one game store (lib/game/store.ts).
 */
import { create } from 'zustand'
import { Chess, type Color, type Square } from 'chess.js'
import { toWhitePov } from '@/lib/engine/eval'
import { StockfishEngine } from '@/lib/engine/stockfish-engine'
import { reviewGame, type MoveClass, type PositionEval } from '@/lib/review/review'
import { gradeLine, ruleComment } from '@/lib/coach/annotate'
import { sayBrowser, stopVoice } from '@/lib/coach/voice'
import { boardPosition, START_FEN, useGame } from './store'

export type Level = 'easy' | 'medium' | 'hard'
/** How strong the coach plays: Stockfish's Skill Level and search depth. */
export const LEVELS: Record<Level, { label: string; skill: number; depth: number }> = {
  easy: { label: 'Easy', skill: 2, depth: 5 },
  medium: { label: 'Medium', skill: 8, depth: 9 },
  hard: { label: 'Hard', skill: 16, depth: 13 },
}

type PlayState = {
  active: boolean
  level: Level
  thinking: boolean
  /** The engine's evaluation of each position of the game so far (index = ply). */
  evals: PositionEval[]
  /** The grade and comment of each of the player's moves (by ply). */
  notes: Record<number, { klass: MoveClass; head: string; text: string }>
  /** The engine's move for the player, shown as an arrow, when a hint was asked for. */
  hint: string | null
  resigned: boolean
}

export const usePlay = create<PlayState>(() => ({ active: false, level: 'medium', thinking: false, evals: [], notes: {}, hint: null, resigned: false }))

let engine: StockfishEngine | null = null
let run = 0
const eng = () => (engine ??= new StockfishEngine())

/** A quick evaluation of a position, enough to grade a move. */
export async function quickEval(fen: string): Promise<PositionEval> {
  const r = await eng().search({ fen, kind: 'analysis', go: 'go depth 11 movetime 700', fullStrength: true, multipv: 2 })
  return { score: toWhitePov(r.score ?? { cp: 0 }, fen), best: r.bestMove, second: r.second ? toWhitePov(r.second, fen) : null, secondMove: r.secondMove ?? null }
}

export async function startPlay(human: Color, level: Level) {
  const mine = ++run
  stopVoice()
  useGame.getState().load({ sans: [], human, title: 'You vs Vega', players: human === 'w' ? { white: 'You', black: 'Vega' } : { white: 'Vega', black: 'You' } })
  usePlay.setState({ active: true, level, thinking: true, evals: [], notes: {}, hint: null, resigned: false })
  const first = await quickEval(START_FEN).catch(() => null)
  if (mine !== run) return
  usePlay.setState({ evals: first ? [first] : [], thinking: false })
  if (human === 'b') await coachMove(mine)
}

export function stopPlay() { run++; stopVoice(); usePlay.setState({ active: false, thinking: false, hint: null }) }

/** The player's move on the board: play it, grade it, comment, then the coach replies. */
export async function playerMove(from: Square, to: Square) {
  const s = usePlay.getState(), game = useGame.getState()
  if (!s.active || s.thinking || s.resigned || game.viewPly !== null) return false
  if (boardPosition(game).turn() !== game.human) return false
  if (!game.play(from, to)) return false
  const mine = run
  usePlay.setState({ thinking: true, hint: null })
  await grade(mine)
  if (mine !== run) return true
  if (gameEnd()) { usePlay.setState({ thinking: false }); announceEnd(); return true }
  await coachMove(mine)
  return true
}

/** Evaluate the position after the last move, and if it was the player's, grade it and say so. */
async function grade(mine: number) {
  const game = useGame.getState()
  const ply = game.history.length
  const after = await quickEval(game.history[ply - 1].after).catch(() => null)
  if (mine !== run || !after) { usePlay.setState({ thinking: false }); return }
  const evals = [...usePlay.getState().evals.slice(0, ply), after]
  usePlay.setState({ evals })
  const move = game.history[ply - 1]
  if (move.color !== game.human || evals.length !== ply + 1) return
  const review = reviewGame(game.history, evals)
  const m = review.moves[ply - 1]
  const head = gradeLine(m).replace(/\.$/, '')
  // The engine's best reply, from the check just made: what the move allows.
  let reply: string | undefined
  try { if (after.best) reply = new Chess(move.after).move({ from: after.best.slice(0, 2), to: after.best.slice(2, 4), promotion: after.best[4] }).san } catch { /* no reply */ }
  const text = ruleComment(review, game.history, ply, game.human, reply)
  usePlay.setState(s => ({ notes: { ...s.notes, [ply]: { klass: m.klass, head, text } } }))
  void sayBrowser(`${head}. ${text}`)
}

async function coachMove(mine: number) {
  const game = useGame.getState()
  const position = boardPosition(game)
  if (position.isGameOver()) { usePlay.setState({ thinking: false }); return }
  usePlay.setState({ thinking: true })
  const { skill, depth } = LEVELS[usePlay.getState().level]
  let uci: string
  try { uci = await eng().play(position.fen(), { depth, skill, delayMs: 400, isStale: () => mine !== run }) } catch { if (mine === run) usePlay.setState({ thinking: false }); return }
  if (mine !== run) return
  useGame.getState().play(uci.slice(0, 2) as Square, uci.slice(2, 4) as Square, uci[4])
  await grade(mine)
  if (mine === run) { usePlay.setState({ thinking: false }); announceEnd() }
}

export function hint() {
  const s = usePlay.getState(), game = useGame.getState()
  const best = s.evals[game.history.length]?.best
  if (best) usePlay.setState({ hint: best })
}

/** Take back the last move pair (the coach's reply and the player's move). */
export function takeback() {
  const s = usePlay.getState(), game = useGame.getState()
  if (s.thinking || !game.history.length) return
  stopVoice()
  const undo = game.history.at(-1)!.color === game.human ? 1 : 2
  for (let i = 0; i < undo && useGame.getState().history.length; i++) useGame.getState().undo()
  const ply = useGame.getState().history.length
  const notes = Object.fromEntries(Object.entries(s.notes).filter(([p]) => Number(p) <= ply))
  usePlay.setState({ evals: s.evals.slice(0, ply + 1), notes, hint: null, resigned: false })
}

export function resign() { run++; stopVoice(); usePlay.setState({ resigned: true, thinking: false, hint: null }); announceEnd() }

export type GameEnd = { title: string; detail: string; outcome: 'win' | 'loss' | 'draw' }
/** How the game against the coach ended, in words; null while it goes on. Pure apart from reading the stores. */
export function gameEnd(coach = 'Vega'): GameEnd | null {
  const game = useGame.getState(), play = usePlay.getState()
  if (!play.active) return null
  if (play.resigned) return { title: `You resigned. ${coach} wins.`, detail: 'The game is over.', outcome: 'loss' }
  const final = boardPosition({ startFen: game.startFen, history: game.history, viewPly: null })
  if (final.isCheckmate()) {
    const youWon = final.turn() !== game.human
    return { title: youWon ? 'Checkmate. You win!' : `Checkmate. ${coach} wins.`, detail: `${youWon ? `${coach}'s` : 'Your'} king is in check and has no legal move.`, outcome: youWon ? 'win' : 'loss' }
  }
  if (final.isStalemate()) return { title: 'Stalemate. A draw.', detail: `${final.turn() === game.human ? 'You have' : `${coach} has`} no legal move but is not in check.`, outcome: 'draw' }
  if (final.isThreefoldRepetition()) return { title: 'Draw by repetition.', detail: 'The same position came up three times.', outcome: 'draw' }
  if (final.isInsufficientMaterial()) return { title: 'Draw.', detail: 'Neither side has enough pieces left to checkmate.', outcome: 'draw' }
  if (final.isDrawByFiftyMoves()) return { title: 'Draw by the fifty-move rule.', detail: 'Fifty moves each without a capture or a pawn move.', outcome: 'draw' }
  if (final.isDraw()) return { title: 'Draw.', detail: 'The game is drawn.', outcome: 'draw' }
  return null
}

/** Say the result once, when the game has just ended. */
function announceEnd() {
  const end = gameEnd()
  if (end) void sayBrowser(`${end.title} ${end.detail}`)
}
