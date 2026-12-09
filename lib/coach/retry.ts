'use client'
/**
 * Learning from a mistake: the board goes back to the position before the player's mistake and the player looks for
 * a better move themselves. Each try is checked by Stockfish (a quick search of the position after it) and judged
 * against the best play there: as good as the engine's choice, better than what was played, or no better. After two
 * tries a hint shows which piece to move; after three, or on request, the answer is shown on the board.
 */
import { create } from 'zustand'
import { Chess, type Square } from 'chess.js'
import { useGame } from '@/lib/game/store'
import { quickEval } from '@/lib/game/play'
import { winPercent } from '@/lib/review/review'
import { moveLabel } from './context'
import { lineIdeas } from './position'
import { showDemo, stopDemo } from './demo'
import { sayBrowser, stopVoice } from './voice'

export type Verdict = 'right' | 'better' | 'wrong'
/** How good a try is, in winning chances for the player: within 5 of the best play is right; clearly better than the mistake is better. */
export function judgeTry(best: number, tried: number, played: number, isEngineMove: boolean): Verdict {
  if (isEngineMove || best - tried <= 5) return 'right'
  return tried - played >= 5 ? 'better' : 'wrong'
}

type RetryState = {
  /** The ply of the mistake being retried; null when not retrying. */
  ply: number | null
  tries: number
  status: 'asking' | 'checking' | 'right' | 'better' | 'wrong' | 'shown'
  message: string
  /** The square of the piece the engine would move, after two tries. */
  hintSquare: Square | null
}
export const useRetry = create<RetryState>(() => ({ ply: null, tries: 0, status: 'asking', message: '', hintSquare: null }))

const say = (message: string) => { void sayBrowser(message) }

/** Start: the board at the position before the mistake, the player to move. */
export function startRetry(ply: number) {
  const review = useGame.getState().review.review
  const m = review?.moves[ply - 1]
  if (!m) return
  stopDemo()
  useGame.getState().setViewPly(ply - 1)
  const message = `You played ${moveLabel(m)} here. Can you find a better move? Play it on the board.`
  useRetry.setState({ ply, tries: 0, status: 'asking', message, hintSquare: null })
  say(message)
}

export function endRetry() { stopVoice(); stopDemo(); useRetry.setState({ ply: null, tries: 0, status: 'asking', message: '', hintSquare: null }) }

/** A try on the board: checked by Stockfish, judged, explained from the rules. */
export async function tryMove(from: Square, to: Square) {
  const r = useRetry.getState(), game = useGame.getState(), review = game.review.review
  if (r.ply === null || !review || r.status === 'checking') return
  const ply = r.ply, m = review.moves[ply - 1], before = game.history[ply - 1].before
  let san: string
  try { san = new Chess(before).move({ from, to, promotion: 'q' }).san } catch { return }
  const plain = (s: string) => s.replace(/[+#!?]/g, '')
  if (plain(san) === plain(m.san)) { const message = `That is the move you played. Look for another one.`; useRetry.setState({ message }); say(message); return }
  useRetry.setState({ status: 'checking', message: `Checking ${san} with Stockfish…` })
  // The try is shown on the board while it is checked.
  showDemo({ title: 'Your try', basePly: ply - 1, line: [san] })
  const after = new Chess(before); after.move(san)
  const evaluation = await quickEval(after.fen()).catch(() => null)
  if (useRetry.getState().ply !== ply) return
  const mine = (white: number) => (m.color === 'w' ? white : 100 - white)
  const best = mine(review.graph[ply - 1]), played = mine(review.graph[ply])
  const tried = evaluation ? mine(winPercent(evaluation.score)) : played
  const verdict = judgeTry(best, tried, played, !!m.bestSan && plain(san) === plain(m.bestSan))
  const tries = r.tries + 1
  const [idea] = lineIdeas(before, [san], 1)
  const does = idea ? ` It ${idea.replace(/^\d+\.(\.\.)?\s+\S+\s+/, '').replace(/\.$/, '')}.` : ''
  let message: string
  if (verdict === 'right') message = `Yes! ${san} is as good as the engine's choice.${does}`
  else if (verdict === 'better') message = `${san} is better than ${m.san}, but there is something stronger. Try again.`
  else {
    // What goes wrong: the engine's reply to the try.
    let reply = ''
    try { if (evaluation?.best) reply = after.move({ from: evaluation.best.slice(0, 2), to: evaluation.best.slice(2, 4), promotion: evaluation.best[4] }).san } catch { /* none */ }
    message = `${san} does not fix it${reply ? `: the answer ${reply} is still strong` : ''}. Try again.`
  }
  const hintSquare = verdict !== 'right' && tries >= 2 && m.bestUci ? m.bestUci.slice(0, 2) as Square : null
  if (hintSquare && tries === 2) message += ` Hint: look at the piece on ${hintSquare}.`
  useRetry.setState({ tries, status: verdict, message, hintSquare })
  say(message)
  if (verdict !== 'right') setTimeout(() => { if (useRetry.getState().ply === ply && useRetry.getState().status !== 'right') stopDemo() }, 1800)
  if (verdict !== 'right' && tries >= 3) setTimeout(() => showAnswer(), 2200)
}

/** Show the engine's move on the board, with what it does. */
export function showAnswer() {
  const r = useRetry.getState(), game = useGame.getState(), review = game.review.review
  if (r.ply === null || !review) return
  const m = review.moves[r.ply - 1]
  if (!m.bestSan) return
  const [idea] = lineIdeas(game.history[r.ply - 1].before, [m.bestSan], 1)
  const message = `The engine's move was ${m.bestSan}.${idea ? ` It ${idea.replace(/^\d+\.(\.\.)?\s+\S+\s+/, '').replace(/\.$/, '')}.` : ''}`
  showDemo({ title: `Better than ${moveLabel(m)}`, basePly: r.ply - 1, line: [m.bestSan] })
  useRetry.setState({ status: 'shown', message, hintSquare: null })
  say(message)
}
