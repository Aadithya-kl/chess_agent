'use client'
/**
 * The one store of this app: the game being studied (start position and moves), which side the player had, the
 * position on the board, and the engine review. The coach (lib/coach) reads the game and the review from here.
 */
import { create } from 'zustand'
import { Chess, type Color, type Move, type Square } from 'chess.js'
import type { Review } from '@/lib/review/review'
import { outcome } from './rules'
import { SAMPLES } from './samples'

export const START_FEN = new Chess().fen()

export type ReviewState = {
  status: 'idle' | 'running' | 'done' | 'error'
  progress: number
  review: Review | null
  /** The game the review belongs to (start position + moves). */
  key: string
  summary: string
}
export type LoadedGame = { startFen?: string; sans: string[]; human: Color; title: string; players?: { white?: string; black?: string }; result?: string | null }

type GameState = {
  startFen: string
  history: Move[]
  /** The side the player ("you") had. */
  human: Color
  /** The ply shown on the board; null for the last position. */
  viewPly: number | null
  result: string | null
  title: string
  players: { white?: string; black?: string }
  review: ReviewState
  /** Replace the game (sample, PGN or a fresh board). Throws on an illegal move. */
  load: (game: LoadedGame) => void
  /** Play a move for the side to move, at the end of the game. False when it is not legal. */
  play: (from: Square, to: Square, promotion?: string) => boolean
  undo: () => void
  setHuman: (color: Color) => void
  setViewPly: (ply: number | null) => void
}

export const gameKey = (s: { startFen: string; history: Move[] }) => `${s.startFen}|${s.history.map(m => m.san).join(' ')}`
const idleReview = (): ReviewState => ({ status: 'idle', progress: 0, review: null, key: '', summary: '' })

function replay(startFen: string, sans: string[]): Chess {
  const game = new Chess(startFen)
  for (const san of sans) {
    try { game.move(san) } catch { throw new Error(`"${san}" is not a legal move after ${game.history().join(' ') || 'the start'}.`) }
  }
  return game
}

// The page opens on the first sample game (also in the server-rendered page, so it never flashes an empty board).
const first = SAMPLES[0]
const opening = replay(first.fen ?? START_FEN, first.sans)

export const useGame = create<GameState>((set, get) => ({
  startFen: first.fen ?? START_FEN,
  history: opening.history({ verbose: true }),
  human: first.human,
  viewPly: null,
  result: outcome(opening),
  title: first.label,
  players: {},
  review: idleReview(),
  load: ({ startFen = START_FEN, sans, human, title, players = {}, result }) => {
    const game = replay(startFen, sans)
    set({ startFen, history: game.history({ verbose: true }), human, title, players, result: result ?? outcome(game), viewPly: null, review: idleReview() })
  },
  play: (from, to, promotion) => {
    const { startFen, history, viewPly } = get()
    if (viewPly !== null) return false
    const game = replay(startFen, history.map(m => m.san))
    if (game.isGameOver()) return false
    try { game.move({ from, to, promotion: promotion ?? 'q' }) } catch { return false }
    set({ history: game.history({ verbose: true }), result: outcome(game), review: idleReview() })
    return true
  },
  undo: () => {
    const { startFen, history } = get()
    if (!history.length) return
    const game = replay(startFen, history.slice(0, -1).map(m => m.san))
    set({ history: game.history({ verbose: true }), result: outcome(game), viewPly: null, review: idleReview() })
  },
  setHuman: human => { if (human !== get().human) set({ human, review: idleReview() }) },
  setViewPly: ply => set({ viewPly: ply === null || ply >= get().history.length ? null : Math.max(0, ply) }),
}))

/** The position on the board right now (the viewed ply, or the last one). */
export function boardPosition(s: Pick<GameState, 'startFen' | 'history' | 'viewPly'>): Chess {
  const game = new Chess(s.startFen)
  for (const move of s.history.slice(0, s.viewPly ?? s.history.length)) game.move(move.san)
  return game
}
