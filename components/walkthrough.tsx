'use client'
/**
 * The walkthrough: the coach's comment on the move on the board, the controls, and autoplay. Each comment is said in
 * the browser's voice (or held long enough to read when muted), then the next move comes. At the end: the debrief.
 */
import { useEffect } from 'react'
import { gameKey, useGame } from '@/lib/game/store'
import { CLASS_INFO } from '@/lib/review/review'
import { gradeLine } from '@/lib/coach/annotate'
import { askCoach, coachGameKey, openCoach, useCoach } from '@/lib/coach/agent'
import { numberedLine, stopDemo, useDemo } from '@/lib/coach/demo'
import { readingTime } from '@/lib/coach/speakable'
import { sayBrowser, useVoice } from '@/lib/coach/voice'
import { finishWalkthrough, setPlaying, useWalk } from '@/lib/coach/walkthrough'
import { moveLabel } from '@/lib/coach/context'
import { CoachAvatar, COACH_NAME } from './coach-avatar'
import { CoachText } from './coach-panel'
import { Icon } from './icons'

/** An evaluation from the mover's side ("+1.2", "M3", "-M2") turned to the player's side. */
export function forPlayer(evalText: string, moverIsPlayer: boolean): string {
  if (moverIsPlayer) return evalText
  return evalText.startsWith('-') ? `+${evalText.slice(1)}`.replace('+M', 'M') : `-${evalText.replace(/^\+/, '')}`
}

export const explainRequest = (label: string) => `Explain ${label}: was it a good move, and what was the idea or the problem with it?`

export function Walkthrough({ onExplain }: { onExplain: () => void }) {
  const game = useGame()
  const walk = useWalk()
  const demo = useDemo(s => s.demo)
  const coach = useCoach()
  const voice = useVoice(s => s.enabled)
  const review = game.review.status === 'done' ? game.review.review : null
  const total = game.history.length
  const ply = game.viewPly ?? total
  const m = review && ply > 0 ? review.moves[ply - 1] : null
  const current = walk.key === gameKey(game)
  const comment = current ? walk.comments[ply] : undefined
  const debrief = coach.key === coachGameKey() && coach.opened ? coach.messages.find((x, i) => i > 0 && x.role === 'assistant' && x.content && !('tool_calls' in x && x.tool_calls)) : undefined
  const debriefing = coach.key === coachGameKey() && coach.status === 'thinking' && coach.opened && !debrief
  const caption = useDemo(s => s.caption), demoStep = useDemo(s => s.step)
  // While a coach's line is on the board, the bubble shows it with the answer it belongs to.
  const latest = coach.key === coachGameKey() ? [...coach.messages].reverse().find(x => x.role === 'assistant' && x.content && !('tool_calls' in x && x.tool_calls)) : undefined

  // Autoplay: say the comment (or give time to read it), then the next move. Stops while a lesson plays or the chat is busy.
  useEffect(() => {
    if (!walk.playing || walk.held || demo || !review || !current || coach.status === 'thinking') return
    let cancelled = false
    const text = [m ? gradeLine(m) : '', useWalk.getState().comments[ply]?.text ?? ''].filter(Boolean).join(' ')
    const started = Date.now()
    void (async () => {
      await sayBrowser(text)
      const rest = useVoice.getState().enabled ? 500 : Math.max(0, readingTime(text) - (Date.now() - started))
      await new Promise(resolve => setTimeout(resolve, rest))
      if (cancelled || !useWalk.getState().playing) return
      if (ply >= total) finishWalkthrough(); else useGame.getState().setViewPly(ply + 1)
    })()
    return () => { cancelled = true }
  }, [walk.playing, walk.held, demo, review, current, ply, total, m, coach.status])

  // Keyboard: arrows step, Home/End jump, space plays or pauses. Not while typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.closest('input, textarea, select, [contenteditable=true]'))) return
      const s = useGame.getState(), at = s.viewPly ?? s.history.length
      const go = (p: number | null) => { e.preventDefault(); setPlaying(false); s.setViewPly(p) }
      if (e.key === 'ArrowRight') go(Math.min(at + 1, s.history.length))
      else if (e.key === 'ArrowLeft') go(Math.max(at - 1, 0))
      else if (e.key === 'Home') go(0)
      else if (e.key === 'End') go(null)
      else if (e.key === ' ' && s.review.status === 'done') { e.preventDefault(); setPlaying(!useWalk.getState().playing) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const go = (p: number | null) => { setPlaying(false); game.setViewPly(p) }
  const explain = () => {
    if (!m) return
    const label = moveLabel(m)
    setPlaying(false); onExplain()
    void askCoach(explainRequest(label), { about: { ply: m.ply, label } })
  }

  return <section className="card walk" aria-label="Walkthrough">
    <div className="walk-head">
      <CoachAvatar size={44} />
      <div>
        <b className="walk-name">{COACH_NAME}</b>
        <span className="muted walk-status">{!review ? (game.review.status === 'running' ? 'Stockfish is reviewing the game…' : 'Waiting for a game') : walk.annotating === 'running' ? 'Writing notes on the key moves…' : walk.annotating === 'failed' ? (coach.configured === false ? 'Notes from the rules only: the AI coach is not switched on here' : 'Quick notes only for now: the AI coach is busy') : 'Your coach'}</span>
      </div>
      {m && <span className={`walk-grade tone-${m.klass}`}>{CLASS_INFO[m.klass].label}</span>}
    </div>
    <div className="walk-bubble" aria-live="polite">
      {demo && <>
        <p className="walk-label">On the board · {demo.title}</p>
        <p className="walk-lesson">{numberedLine(demo, game.startFen.split(' ')[1] !== 'b').map((san, i) => <span key={i} className={i < demoStep ? 'played' : ''}>{san}</span>)}</p>
        {caption && <p className="coach-caption">{caption}</p>}
        {latest?.content && <CoachText text={latest.content} history={game.history} />}
        <button type="button" className="text-action" onClick={stopDemo}>Back to the game</button>
      </>}
      {!demo && <>
      {!review && <p className="muted">{game.review.status === 'running' ? `Reviewing… ${Math.round(game.review.progress * 100)}%` : 'Load a game: the review and the walkthrough start by themselves.'}</p>}
      {review && ply === 0 && <p>The starting position. Press play, or step through with the arrows, and I will comment on every move.</p>}
      {review && m && <>
        <p className="walk-line"><b className={`tone-${m.klass}`}>{gradeLine(m)}</b> <span className="muted">Evaluation for you: {forPlayer(m.evalBefore, m.color === game.human)} → {forPlayer(m.evalAfter, m.color === game.human)}</span></p>
        {comment?.text && <div className={comment.source === 'coach' ? 'walk-text walk-text--coach' : 'walk-text'}><CoachText text={comment.text} history={game.history} /></div>}
      </>}
      {review && ply === total && <div className="walk-debrief">
        {debrief?.content ? <><p className="walk-label">Debrief</p><CoachText text={debrief.content} history={game.history} /></>
          : debriefing ? <p className="muted">{COACH_NAME} is preparing the debrief: checking your key moves with Stockfish…</p>
          : coach.configured === false ? <p className="muted">The AI coach is not switched on here (no model key), so there is no debrief. The engine review and the notes above still work.</p>
          : <button type="button" className="btn" onClick={() => void openCoach()}>Debrief</button>}
      </div>}
      </>}
    </div>
    <div className="walk-controls">
      <button type="button" onClick={() => go(0)} disabled={!total || ply === 0} aria-label="First position" title="First (Home)"><Icon name="skip-start" /></button>
      <button type="button" onClick={() => go(Math.max(ply - 1, 0))} disabled={!total || ply === 0} aria-label="Previous move" title="Previous (←)"><Icon name="chevron-left" /></button>
      <button type="button" className="walk-play" onClick={() => setPlaying(!walk.playing)} disabled={!review} aria-label={walk.playing ? 'Pause' : 'Play'} title="Play or pause (space)"><Icon name={walk.playing ? 'pause' : 'play'} /></button>
      <button type="button" onClick={() => go(ply + 1)} disabled={ply >= total} aria-label="Next move" title="Next (→)"><Icon name="chevron-right" /></button>
      <button type="button" onClick={() => go(null)} disabled={ply >= total} aria-label="Last position" title="Last (End)"><Icon name="skip-end" /></button>
      <span className="muted walk-count">{total ? `${ply} / ${total}` : 'No moves'}</span>
      {m && <button type="button" className="text-action" onClick={explain} disabled={coach.status === 'thinking' || coach.configured === false} title="The coach looks at this move with Stockfish and answers in the chat">Explain</button>}
    </div>
    {!voice && <p className="muted walk-note">The voice is off: comments stay up long enough to read.</p>}
  </section>
}
