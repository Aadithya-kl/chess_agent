'use client'
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Move } from 'chess.js'
import { useGame } from '@/lib/game/store'
import { runReview } from '@/lib/game/review-run'
import { askCoach, checkCoach, coachGameKey, resetCoach, useCoach } from '@/lib/coach/agent'
import { numberedLine, showDemo, stepDemo, stopDemo, useDemo } from '@/lib/coach/demo'
import { holdWalk } from '@/lib/coach/walkthrough'
import { moveLabel } from '@/lib/coach/context'
import { say, stopVoice, useVoice } from '@/lib/coach/voice'
import { formLine, useMemory } from '@/lib/coach/memory'
import { LIMITS } from '@/lib/coach/protocol'
import { Icon } from './icons'

const viewReviewedMove = (ply: number) => { stopDemo(); useGame.getState().setViewPly(ply) }

// The dot is optional ("7 Nxg5"): a match only becomes a link when that move really was played at that number.
const MOVE_REF = /(\d{1,3})\s?(\.{3}|…|\.|(?=\s))\s?((?:[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h](?:x[a-h])?[1-8](?:=[QRBN])?|O-O(?:-O)?)[+#]?)/g
const bare = (san: string) => san.replace(/[+#!?]/g, '')

/** The coach's text with every move it names from this game ("12. Nf3", "12... Nf6") turned into a link to the board. */
export function CoachText({ text, history }: { text: string; history: Move[] }) {
  const line = (value: string, key: number) => {
    const parts: ReactNode[] = []
    let last = 0
    for (const match of value.matchAll(MOVE_REF)) {
      // Without a dot the colour is not written: take whichever side played that move at that number.
      const first = (Number(match[1]) - 1) * 2 + 1
      const ply = match[2] === '.' ? first : match[2] ? first + 1 : [first, first + 1].find(p => history[p - 1] && bare(history[p - 1].san) === bare(match[3])) ?? 0
      const move = history[ply - 1]
      if (!move || bare(move.san) !== bare(match[3])) continue
      parts.push(value.slice(last, match.index))
      parts.push(<button key={match.index} type="button" className="coach-move" onClick={() => viewReviewedMove(ply)} title="Show this move on the board">{match[0]}</button>)
      last = match.index! + match[0].length
    }
    parts.push(value.slice(last))
    const bullet = /^\s*[-•*]\s+/.test(value)
    return <p key={key} className={bullet ? 'coach-bullet' : undefined}>{bullet ? parts.map((part, i) => (i === 0 && typeof part === 'string' ? part.replace(/^\s*[-•*]\s+/, '') : <Fragment key={i}>{part}</Fragment>)) : parts}</p>
  }
  // The coach is told to write plain text; strip the markdown marks a model adds anyway.
  return <>{text.replace(/\*\*|__|^#+\s*|(?<=\S)\*|\*(?=\S)/gm, '').split(/\n+/).filter(l => l.trim()).map(line)}</>
}

/** Ask the coach about the reviewed game: why a move was bad, what was better, what to train. */
export function CoachPanel() {
  const game = useGame()
  const review = useGame(s => s.review)
  const coach = useCoach()
  const [text, setText] = useState('')
  const feed = useRef<HTMLDivElement>(null)
  const reviewed = review.status === 'done' && review.review ? review.review : null
  const sameGame = coach.key === coachGameKey()
  // Shown: questions and answers. Not shown: tool calls and results, and the request behind the coach's opening debrief.
  const messages = sameGame ? coach.messages.map((m, index) => ({ m, index })).filter(({ m, index }) => !(coach.opened && index === 0) && (m.role === 'user' || (m.role === 'assistant' && !!m.content && !m.tool_calls))) : []
  const demo = useDemo(s => s.demo), demoStep = useDemo(s => s.step), caption = useDemo(s => s.caption)
  const voice = useVoice()
  const form = formLine(useMemory())
  const whiteFirst = game.startFen.split(' ')[1] !== 'b'
  const thinking = sameGame && coach.status === 'thinking'
  useEffect(() => { void checkCoach() }, [])
  // The coach's debrief comes at the end of the walkthrough (lib/coach/walkthrough.ts).
  useEffect(() => { feed.current?.scrollTo({ top: feed.current.scrollHeight, behavior: 'smooth' }) }, [messages.length, thinking, coach.activity, coach.error, demo])

  if (!reviewed) {
    return <div className="review-panel coach-panel">
      <p className="review-pitch">Your <b>coach</b> explains the game in plain words: why a move was a mistake, what was better and what to practise. It works from the engine review, so the game is reviewed first.</p>
      {review.status === 'running'
        ? <div className="review-progress" role="progressbar" aria-valuenow={Math.round(review.progress * 100)} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${review.progress * 100}%` }} /><em>Analysing… {Math.round(review.progress * 100)}%</em></div>
        : <button type="button" className="btn btn--gold" onClick={() => void runReview()} disabled={game.history.length < 2}>{review.status === 'error' ? 'Retry review' : 'Review this game'}</button>}
      {game.history.length < 2 && <p className="empty-info">Play a few moves first.</p>}
    </div>
  }
  if (coach.configured === false) {
    return <div className="review-panel coach-panel">
      <p className="review-pitch">The <b>coach</b> is not switched on for this site yet: it needs a model API key on the server. Set GEMINI_API_KEY or GROQ_API_KEY (see the README). The engine review above works without it.</p>
    </div>
  }

  const viewed = game.viewPly !== null && game.viewPly > 0 ? reviewed.moves[game.viewPly - 1] : null
  const viewedLabel = viewed ? `${Math.ceil(viewed.ply / 2)}${viewed.color === 'w' ? '.' : '...'} ${viewed.san}` : null
  const worst = reviewed.moves.filter(m => m.color === game.human && m.loss > 5).sort((a, b) => b.loss - a.loss)[0]
  const prompts = [
    ...(viewedLabel ? [{ label: `Explain ${viewedLabel}`, ask: `Explain ${viewedLabel}: was it a good move, and what was the idea or the problem with it?` }] : []),
    ...(worst && worst !== viewed ? [{ label: 'My biggest mistake', ask: 'What was my biggest mistake in this game, why was it bad, and what should I have played instead?' }] : []),
    ...(worst ? [{ label: 'Show me the fix', ask: 'Show me on the board what I should have played at my costliest mistake, and why it is better.' }] : []),
    ...(useMemory.getState().games.length >= 2 ? [{ label: 'How am I doing?', ask: 'Looking at my recent games, how am I progressing, and which habit should I fix first?' }] : []),
    { label: 'Walk me through it', ask: 'Walk me through this game: the turning points, in order, and what decided it.' },
    { label: 'What should I train?', ask: 'Based on this game and my earlier ones, what is the one habit I should work on, and how?' },
  ].slice(0, 3)
  // What a question is about: the coach's line when one is on the board, else the move shown (or the start / the end).
  const lineNow = demo ? numberedLine(demo, whiteFirst).slice(0, demoStep) : []
  const about = demo
    ? { ply: demo.basePly, label: lineNow.length ? `the coach's line after ${lineNow.join(' ')}` : `the start of the coach's line (${demo.title})` }
    : game.viewPly === 0 ? { ply: 0, label: 'the starting position' }
    : viewed ? { ply: viewed.ply, label: moveLabel(viewed) }
    : { ply: null, label: 'the final position' }
  const submit = (value: string) => { if (!value.trim() || thinking) return; setText(''); void askCoach(value, { about }) }

  return <div className="coach-panel">
    <div className="coach-feed" ref={feed} role="log" aria-live="polite" aria-label="Conversation with your coach">
      {messages.length === 0 && !thinking && <div className="chat-empty">
        <p>Ask about the position on the board.</p>
        <div className="chat-suggest">{prompts.map(p => <button key={p.label} type="button" className="chip" disabled={thinking} onClick={() => submit(p.ask)}>{p.label}</button>)}</div>
      </div>}
      {messages.map(({ m, index }) => m.role === 'user'
        ? <div key={index} className="msg msg--you">
            {coach.asked[index] && <button type="button" className="msg-at" onClick={() => { const at = coach.asked[index]; stopDemo(); useGame.getState().setViewPly(at.ply) }} title="Show this position on the board">{coach.asked[index].label}</button>}
            <p>{m.content?.replace(/^\[Asked at [^\]]*\]\s*/, '')}</p>
          </div>
        : <div key={index} className="msg msg--coach">
            <CoachText text={m.content ?? ''} history={game.history} />
            <div className="msg-actions">
              {(coach.demos[index] ?? []).map((d, n) => <button key={n} type="button" className="chip" onClick={() => showDemo(d)}><Icon name="play" size={11} />Show on board</button>)}
              <button type="button" className="msg-read" onClick={() => { stopVoice(); void say(m.content ?? '', { force: true }) }} aria-label="Read aloud" title="Read aloud"><Icon name="speaker" size={14} /></button>
            </div>
          </div>)}
      {thinking && <div className="msg msg--coach coach-thinking" role="status"><i /><i /><i /><span>{coach.activity ?? 'Thinking'}…</span></div>}
      {sameGame && coach.error && <p className="coach-error" role="alert">{/limit|busy|too many/i.test(coach.error) ? `The free allowance of the AI model is used up for the moment. ${coach.error}` : coach.error}</p>}
    </div>
    <div className="chat-bottom">
      <div className="chat-about"><span>Asking about <b>{about.label}</b></span>{messages.length > 0 && <button type="button" className="msg-new" disabled={thinking} onClick={resetCoach}>New chat</button>}</div>
      <form className="chat-input" onSubmit={event => { event.preventDefault(); submit(text) }}>
        <input value={text} onChange={event => setText(event.target.value)} onFocus={() => holdWalk(true)} onBlur={() => holdWalk(false)} maxLength={LIMITS.question} placeholder={'Type a question, or "what if I had played…?"'} aria-label="Question for your coach" />
        <button type="submit" disabled={!text.trim() || thinking} aria-label="Ask"><Icon name="send" size={16} /></button>
      </form>
    </div>
  </div>
}
