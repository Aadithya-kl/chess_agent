'use client'
/**
 * The coach teaching on the board: a line that was not played in the game (the better move and what follows, or the
 * punishment of a mistake), played out move by move on the real board while the coach says what each move is for.
 * The words set the pace: a move is played, its sentence is spoken (lib/coach/voice.ts), then the next move. With
 * the voice off the sentences show as captions and each stays up long enough to read.
 *
 * While a lesson is up the board is read-only and shows the lesson instead of the game; stepping through the game,
 * moving, or closing it brings the game back. Nothing here changes the game itself.
 */
import { create } from 'zustand'
import { Chess } from 'chess.js'
import { useGame } from '@/lib/game/store'
import { readingTime } from './speakable'
import { prepare, say, stopVoice, useVoice } from './voice'

export type Demo = {
  /** What is being shown, e.g. "Instead of 7. Nxg5". */
  title: string
  /** The ply of the game the line starts from (the board steps there first). */
  basePly: number
  /** The line, in SAN, from that position. */
  line: string[]
  /** Said while the starting position is on the board. */
  intro?: string
  /** Said as each move of the line is played (same order as `line`). */
  says?: Array<string | undefined>
}
type DemoState = {
  demo: Demo | null
  /** Moves of the line on the board so far. */
  step: number
  playing: boolean
  /** What the coach is saying about the position on the board. */
  caption: string | null
}

export const useDemo = create<DemoState>(() => ({ demo: null, step: 0, playing: false, caption: null }))
/** Shortest time a position stays up before the next move. */
export const STEP_MS = 1100
let run = 0
let finished: Promise<void> = Promise.resolve()
let wake: (() => void) | null = null

/** The position a demonstration shows right now, with the game's own moves before it (so pieces keep their identity and slide). */
export function demoPosition(startFen: string, history: Array<{ san: string }>, demo: Demo, step: number): Chess {
  const game = new Chess(startFen)
  for (const move of history.slice(0, demo.basePly)) game.move(move.san)
  for (const san of demo.line.slice(0, step)) game.move(san)
  return game
}

/** The moves of a line with their numbers, as players write them: ["7. Bg3", "d6", "8. c3"]. `whiteFirst` is who moves at ply 0 of the game. */
export function numberedLine(demo: Pick<Demo, 'basePly' | 'line'>, whiteFirst = true): string[] {
  return demo.line.map((san, i) => {
    const ply = demo.basePly + i, white = (ply % 2 === 0) === whiteFirst, number = Math.floor((ply + (whiteFirst ? 0 : 1)) / 2) + 1
    return white ? `${number}. ${san}` : i === 0 ? `${number}... ${san}` : san
  })
}

/**
 * What is said at a step: only the intro, before the first move. The player asked for no running commentary on the
 * moves themselves, so the line then plays through silently at a steady pace (`says` is kept but not spoken or shown).
 */
export const captionAt = (demo: Demo, step: number): string | null => (step === 0 ? demo.intro : null) || null

export function stopDemo() {
  run++; wake?.()
  if (!useDemo.getState().demo) return
  stopVoice()
  useDemo.setState({ demo: null, step: 0, playing: false, caption: null })
}

/** Resolves when the lesson on the board has been played to its end (or stopped). At once when there is none. */
export const demoFinished = () => finished

const pause = (ms: number) => new Promise<void>(resolve => { const timer = setTimeout(done, ms); function done() { clearTimeout(timer); wake = null; resolve() } wake = done })

/** Hold the position for its sentence: as long as it takes to say, or to read when the voice is off. */
async function narrate(text: string | null, mine: number) {
  if (mine !== run) return
  const spoken = !!text && useVoice.getState().enabled
  await Promise.all([spoken ? say(text!) : null, pause(text && !spoken ? readingTime(text) : STEP_MS)])
}

/** Play a lesson from its first move. Returns false when the line does not fit the game on the board. */
export function showDemo(demo: Demo): boolean {
  const game = useGame.getState()
  try { demoPosition(game.startFen, game.history, demo, demo.line.length) } catch { return false }
  if (demo.basePly < 0 || demo.basePly > game.history.length) return false
  stopDemo()
  const mine = ++run
  game.setViewPly(demo.basePly) // the game's own position first; at the last ply this is the live position
  useDemo.setState({ demo, step: 0, playing: demo.line.length > 0, caption: captionAt(demo, 0) })
  finished = (async () => {
    if (demo.intro) prepare(demo.intro)
    await narrate(captionAt(demo, 0), mine)
    for (let step = 1; step <= demo.line.length && mine === run; step++) {
      useDemo.setState({ step, caption: captionAt(demo, step) })
      await narrate(captionAt(demo, step), mine)
    }
    if (mine === run) useDemo.setState({ playing: false })
  })().catch(() => {})
  return true
}

/** Step a finished or paused lesson by hand: the board and the caption follow, the voice stops. */
export function stepDemo(delta: number) {
  const { demo, step } = useDemo.getState()
  if (!demo) return
  run++; wake?.(); stopVoice()
  const next = Math.max(0, Math.min(demo.line.length, step + delta))
  useDemo.setState({ step: next, playing: false, caption: captionAt(demo, next) })
}

// The game moving on (a move, a new game, stepping to another ply) ends the lesson.
if (typeof window !== 'undefined') {
  useGame.subscribe((state, previous) => {
    const { demo } = useDemo.getState()
    if (!demo) return
    const expected = demo.basePly >= state.history.length ? null : demo.basePly
    if (state.history !== previous.history || state.startFen !== previous.startFen || state.viewPly !== expected) stopDemo()
  })
}
