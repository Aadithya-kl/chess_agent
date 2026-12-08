'use client'
/**
 * The move-by-move walkthrough of a reviewed game. Every move has a comment at once (rule-based, lib/coach/annotate.ts);
 * the moves that matter then get the model's comment from ONE request for the whole game (annotateGame in agent.ts).
 * Autoplay steps through the game, each comment said in the browser's voice or held long enough to read; at the end
 * the coach gives its debrief (openCoach), with the lesson on the board.
 */
import { create } from 'zustand'
import { gameKey, useGame } from '@/lib/game/store'
import { ruleComment } from './annotate'
import { annotateGame, openCoach } from './agent'
import { stopVoice } from './voice'

export type WalkComment = { text: string; source: 'rules' | 'coach' }
type WalkState = {
  /** The game these comments belong to. */
  key: string
  comments: Record<number, WalkComment>
  annotating: 'idle' | 'running' | 'done' | 'failed'
  playing: boolean
  /** Paused because the player is typing or the coach is answering in the chat. */
  held: boolean
}

export const useWalk = create<WalkState>(() => ({ key: '', comments: {}, annotating: 'idle', playing: false, held: false }))

/** Start the walkthrough of a freshly reviewed game: rule comments for every move, the board at move 1, autoplay on, the model's comments on their way. */
export function startWalkthrough() {
  const game = useGame.getState(), review = game.review.review
  if (!review) return
  const key = gameKey(game)
  if (useWalk.getState().key === key) return
  const comments: Record<number, WalkComment> = {}
  for (let ply = 1; ply <= game.history.length; ply++) comments[ply] = { text: ruleComment(review, game.history, ply, game.human), source: 'rules' }
  useWalk.setState({ key, comments, annotating: 'running', playing: true, held: false })
  game.setViewPly(1)
  void annotateGame().then(result => {
    if (!result || useWalk.getState().key !== key) return
    useWalk.setState(s => {
      const next = { ...s.comments }
      for (const c of result.comments) next[c.ply] = { text: c.text, source: 'coach' }
      return { comments: next, annotating: 'done' }
    })
  }).catch(() => { if (useWalk.getState().key === key) useWalk.setState({ annotating: 'failed' }) })
}

export function setPlaying(playing: boolean) {
  if (!playing) stopVoice()
  useWalk.setState({ playing })
  // Pressing play at the end starts again from the first move.
  const game = useGame.getState()
  if (playing && (game.viewPly === null || game.viewPly >= game.history.length)) game.setViewPly(1)
}

export const holdWalk = (held: boolean) => { if (held) stopVoice(); useWalk.setState({ held }) }

/** Reached the last move: autoplay stops and the coach gives its debrief (asked once per game, then saved). */
export function finishWalkthrough() {
  useWalk.setState({ playing: false })
  void openCoach()
}
