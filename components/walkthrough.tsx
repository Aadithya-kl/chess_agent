'use client'
/**
 * The review panel: the coach's bubble for the move on the board, the move list, the evaluation graph and the controls.
 * Autoplay steps through the game, each comment said in the browser's voice (or held long enough to read when muted).
 * At the end: the debrief. While a coach's line plays on the board, the bubble shows that line and its answer.
 */
import { useEffect, useRef } from 'react'
import { gameKey, useGame } from '@/lib/game/store'
import { CLASS_INFO, type MoveClass } from '@/lib/review/review'
import { gradeLine } from '@/lib/coach/annotate'
import { askCoach, coachGameKey, openCoach, useCoach } from '@/lib/coach/agent'
import { numberedLine, stopDemo, useDemo } from '@/lib/coach/demo'
import { readingTime } from '@/lib/coach/speakable'
import { sayBrowser, useVoice } from '@/lib/coach/voice'
import { finishWalkthrough, setPlaying, useWalk } from '@/lib/coach/walkthrough'
import { moveLabel } from '@/lib/coach/context'
import { CoachAvatar } from './coach-avatar'
import { CoachText } from './coach-panel'
import { Icon } from './icons'
import { GradeMark } from './board'
import { endRetry, showAnswer, startRetry, useRetry } from '@/lib/coach/retry'

/** The player's moves worth retrying: mistakes and blunders (and inaccuracies, by hand). */
const RETRY: string[] = ['mistake', 'blunder']
/** Mistakes already offered for retry in autoplay, per game, so autoplay does not stop twice at the same one. */
const offered = new Set<string>()

/** An evaluation from the mover's side ("+1.2", "M3", "-M2") turned to the player's side. */
export function forPlayer(evalText: string, moverIsPlayer: boolean): string {
  if (moverIsPlayer) return evalText
  return evalText.startsWith('-') ? `+${evalText.slice(1)}`.replace('+M', 'M') : `-${evalText.replace(/^\+/, '')}`
}

export const explainRequest = (label: string) => `Explain ${label}: was it a good move, and what was the idea or the problem with it?`

export function ReviewPanel({ onExplain }: { onExplain: () => void }) {
  const game = useGame()
  const walk = useWalk()
  const demo = useDemo(s => s.demo), caption = useDemo(s => s.caption), demoStep = useDemo(s => s.step)
  const coach = useCoach()
  const review = game.review.status === 'done' ? game.review.review : null
  const total = game.history.length
  const ply = game.viewPly ?? total
  const m = review && ply > 0 ? review.moves[ply - 1] : null
  const current = walk.key === gameKey(game)
  const comment = current ? walk.comments[ply] : undefined
  const sameCoach = coach.key === coachGameKey()
  const debrief = sameCoach && coach.opened ? coach.messages.find((x, i) => i > 0 && x.role === 'assistant' && x.content && !('tool_calls' in x && x.tool_calls)) : undefined
  const debriefing = sameCoach && coach.status === 'thinking' && coach.opened && !debrief
  const retry = useRetry()
  const latest = sameCoach ? [...coach.messages].reverse().find(x => x.role === 'assistant' && x.content && !('tool_calls' in x && x.tool_calls)) : undefined

  // Autoplay: say the comment (or give time to read it), then the next move. Stops while a lesson plays or the chat is busy.
  useEffect(() => {
    if (!walk.playing || walk.held || demo || !review || !current || coach.status === 'thinking' || useRetry.getState().ply !== null) return
    let cancelled = false
    const text = [m ? gradeLine(m) : '', useWalk.getState().comments[ply]?.text ?? ''].filter(Boolean).join(' ')
    const started = Date.now()
    void (async () => {
      await sayBrowser(text)
      const rest = useVoice.getState().enabled ? 500 : Math.max(0, readingTime(text) - (Date.now() - started))
      await new Promise(resolve => setTimeout(resolve, rest))
      if (cancelled || !useWalk.getState().playing) return
      // At one of the player's mistakes, the walkthrough stops and asks the player to find a better move.
      const id = `${gameKey(useGame.getState())}#${ply}`
      if (m && m.color === useGame.getState().human && RETRY.includes(m.klass) && !offered.has(id)) { offered.add(id); setPlaying(false); startRetry(ply); return }
      if (ply >= total) finishWalkthrough(); else useGame.getState().setViewPly(ply + 1)
    })()
    return () => { cancelled = true }
  }, [walk.playing, walk.held, demo, review, current, ply, total, m, coach.status])

  // Keyboard: arrows step, Home/End jump, space plays or pauses. Not while typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && t.closest('input, textarea, select, [contenteditable=true]')) return
      const s = useGame.getState(), at = s.viewPly ?? s.history.length
      const go = (p: number | null) => { e.preventDefault(); setPlaying(false); endRetry(); stopDemo(); s.setViewPly(p) }
      if (e.key === 'ArrowRight') go(Math.min(at + 1, s.history.length))
      else if (e.key === 'ArrowLeft') go(Math.max(at - 1, 0))
      else if (e.key === 'Home') go(0)
      else if (e.key === 'End') go(null)
      else if (e.key === ' ' && s.review.status === 'done') { e.preventDefault(); setPlaying(!useWalk.getState().playing) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const go = (p: number | null) => { setPlaying(false); endRetry(); stopDemo(); game.setViewPly(p) }
  const resume = () => { const at = retry.ply; endRetry(); if (at !== null) { game.setViewPly(at); setPlaying(true) } }
  const explain = () => {
    if (!m) return
    const label = moveLabel(m)
    setPlaying(false); onExplain()
    void askCoach(explainRequest(label), { about: { ply: m.ply, label } })
  }

  return <div className="panel-body">
    <div className="coach-row">
      <CoachAvatar size={56} />
      <div className="bubble" aria-live="polite">
        {retry.ply !== null ? <>
          <p className="bubble-head"><span>{retry.status === 'right' ? 'Well found!' : retry.status === 'shown' ? 'The better move' : 'Find a better move'}</span></p>
          <p className="bubble-text">{retry.message}</p>
          <div className="bubble-actions">
            {retry.status === 'right' || retry.status === 'shown'
              ? <button type="button" className="chip chip--main" onClick={resume}>Continue</button>
              : <><button type="button" className="chip" onClick={showAnswer} disabled={retry.status === 'checking'}>Show me</button>
                <button type="button" className="chip" onClick={resume}>Skip</button></>}
          </div>
        </> : demo ? <>
          <p className="bubble-head"><span>{demo.title}</span></p>
          <p className="bubble-line">{numberedLine(demo, game.startFen.split(' ')[1] !== 'b').map((san, i) => <span key={i} className={i < demoStep ? 'played' : ''}>{san} </span>)}</p>
          {caption && <p className="bubble-text">{caption}</p>}
          {latest?.content && <div className="bubble-text"><CoachText text={latest.content} history={game.history} /></div>}
          <button type="button" className="link" onClick={stopDemo}>Back to the game</button>
        </> : !review ? <p className="bubble-head">{game.review.status === 'running' ? `Reviewing… ${Math.round(game.review.progress * 100)}%` : game.review.status === 'error' ? 'The review could not run.' : 'Open a game to start.'}</p>
        : ply === total && (debrief || debriefing) ? <>
          <p className="bubble-head"><span>Debrief</span></p>
          {debrief?.content ? <div className="bubble-text"><CoachText text={debrief.content} history={game.history} /></div> : <p className="bubble-text muted">Checking your key moves…</p>}
        </> : m ? <>
          <p className="bubble-head"><GradeMark klass={m.klass} /><span className={`tone-${m.klass}`}>{gradeLine(m).replace(/\.$/, '')}</span><b className="eval-chip">{forPlayer(m.evalAfter, m.color === game.human)}</b></p>
          {comment?.text && <div className="bubble-text"><CoachText text={comment.text} history={game.history} /></div>}
          <div className="bubble-actions">
            {m.color === game.human && (RETRY.includes(m.klass) || m.klass === 'inaccuracy') && <button type="button" className="chip chip--main" onClick={() => { setPlaying(false); startRetry(m.ply) }}>Find a better move</button>}
            <button type="button" className="chip" onClick={explain} disabled={coach.status === 'thinking' || coach.configured === false}>Explain</button>
          </div>
        </> : <p className="bubble-head">Starting position. Press play.</p>}
      </div>
    </div>
    <MoveList />
    {review && <EvalGraph />}
    <div className="controls">
      <button type="button" onClick={() => go(0)} disabled={!total || ply === 0} aria-label="First move" title="First (Home)"><Icon name="skip-start" size={20} /></button>
      <button type="button" onClick={() => go(Math.max(ply - 1, 0))} disabled={!total || ply === 0} aria-label="Previous move" title="Previous (←)"><Icon name="chevron-left" size={20} /></button>
      <button type="button" className="controls-main" onClick={() => setPlaying(!walk.playing)} disabled={!review} aria-label={walk.playing ? 'Pause' : 'Play'} title="Play or pause (space)"><Icon name={walk.playing ? 'pause' : 'play'} size={20} /></button>
      <button type="button" onClick={() => go(ply + 1 >= total ? null : ply + 1)} disabled={ply >= total} aria-label="Next move" title="Next (→)"><Icon name="chevron-right" size={20} /></button>
      <button type="button" onClick={() => go(null)} disabled={ply >= total} aria-label="Last move" title="Last (End)"><Icon name="skip-end" size={20} /></button>
    </div>
    {review && ply === total && !debrief && !debriefing && coach.configured === true && !walk.playing && <button type="button" className="btn btn--wide" onClick={() => void openCoach()}>Debrief</button>}
  </div>
}

/** The moves in pairs, graded once reviewed; the move on the board is highlighted and kept in view. */
export function MoveList({ marks }: { marks?: Record<number, MoveClass> } = {}) {
  const game = useGame()
  const graded = game.review.status === 'done' ? game.review.review : null
  const total = game.history.length, at = game.viewPly ?? total
  const whiteFirst = game.startFen.split(' ')[1] !== 'b'
  const list = useRef<HTMLOListElement>(null)
  useEffect(() => { list.current?.querySelector('.mv--on')?.scrollIntoView({ block: 'nearest' }) }, [at])
  const rows: Array<{ number: number; plies: Array<number | null> }> = []
  for (let ply = 1; ply <= total; ply++) {
    const white = (ply % 2 === 1) === whiteFirst
    const number = Math.floor((ply - 1 + (whiteFirst ? 0 : 1)) / 2) + 1
    if (white || !rows.length) rows.push({ number, plies: white ? [ply, null] : [null, ply] })
    else rows[rows.length - 1].plies[1] = ply
  }
  const go = (ply: number) => { setPlaying(false); stopDemo(); game.setViewPly(ply >= total ? null : ply) }
  return <ol className="moves" ref={list}>
    {rows.map(row => <li key={row.number}>
      <span className="mv-no">{row.number}</span>
      {row.plies.map((ply, i) => {
        if (ply === null) return <span key={i} className="mv mv--empty" />
        const klass = marks ? marks[ply] : graded?.moves[ply - 1]?.klass
        const shown = klass && CLASS_INFO[klass].symbol
        return <button key={i} type="button" className={`mv${at === ply ? ' mv--on' : ''}${klass ? ` tone-${klass}` : ''}`} onClick={() => go(ply)} title={klass ? CLASS_INFO[klass].label : undefined}>
          {game.history[ply - 1].san}{shown ? <sup>{CLASS_INFO[klass!].symbol}</sup> : null}
        </button>
      })}
    </li>)}
  </ol>
}

/** Your winning chance over the game; the key moments are marked. Click to go to a move. */
export function EvalGraph() {
  const game = useGame()
  const review = game.review.review
  if (!review) return null
  const n = review.graph.length - 1, W = 300, H = 56
  const mine = (v: number) => (game.human === 'w' ? v : 100 - v)
  const x = (ply: number) => (n ? (ply / n) * W : 0), y = (v: number) => H - (mine(v) / 100) * H
  const points = review.graph.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  const at = game.viewPly ?? n
  const go = (ply: number) => { setPlaying(false); stopDemo(); game.setViewPly(ply >= n ? null : ply) }
  return <div className="graph" role="img" aria-label="Your winning chance, move by move">
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" onClick={e => { const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect(); go(Math.round(((e.clientX - r.left) / r.width) * n)) }}>
      <polygon points={`0,${H} ${points} ${W},${H}`} className="graph-area" />
      <line x1="0" y1={H / 2} x2={W} y2={H / 2} className="graph-mid" />
      {review.keyMoments.map(p => <line key={p} x1={x(p)} y1="0" x2={x(p)} y2={H} className={`graph-key tone-${review.moves[p - 1].klass}`} />)}
      <line x1={x(at)} y1="0" x2={x(at)} y2={H} className="graph-now" />
    </svg>
    {review.keyMoments.map(p => <button key={p} type="button" className={`graph-dot tone-${review.moves[p - 1].klass}`} style={{ left: `${(p / n) * 100}%` }} onClick={() => go(p)} aria-label={`Key moment: ${moveLabel(review.moves[p - 1])}`} title={moveLabel(review.moves[p - 1])} />)}
  </div>
}
