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
  ].slice(0, 4)
  // What a question is about: the coach's line when one is on the board, else the move shown (or the start / the end).
  const lineNow = demo ? numberedLine(demo, whiteFirst).slice(0, demoStep) : []
  const about = demo
    ? { ply: demo.basePly, label: lineNow.length ? `the coach's line, after ${lineNow.join(' ')}` : `the coach's line, before ${demo.title.replace(/^Instead of /, '')}` }
    : game.viewPly === 0 ? { ply: 0, label: 'the starting position' }
    : viewed ? { ply: viewed.ply, label: moveLabel(viewed) }
    : { ply: null, label: 'the final position' }
  const submit = (value: string) => { if (!value.trim() || thinking) return; setText(''); void askCoach(value, { about }) }

  return <div className="coach-panel">
    <div className="coach-feed" ref={feed} role="log" aria-live="polite" aria-label="Conversation with your coach">
      <div className="coach-top">
        <p className="coach-form-line" title="What your coach has seen of your play so far"><Icon name="chart" size={13} />{form ?? 'Your coach'}</p>
        <button type="button" className={`ghost-icon coach-voice${voice.enabled ? ' on' : ''}${voice.speaking ? ' speaking' : ''}`} onClick={() => voice.setEnabled(!voice.enabled)} aria-pressed={voice.enabled} aria-label={voice.enabled ? 'Coach voice on. Turn it off' : 'Coach voice off. Turn it on'} title={voice.enabled ? 'The coach speaks. Click to mute' : 'The coach is muted. Click to let it speak'}><Icon name={voice.enabled ? 'speaker' : 'speaker-off'} size={16} /></button>
      </div>
      {messages.length === 0 && !thinking && <p className="coach-intro">Ask about any move of this game. Step to a move on the board and ask “why was this bad?”, or pick a question below. The coach checks its answers with Stockfish.</p>}
      {messages.map(({ m, index }) => m.role === 'user'
        ? <div key={index} className="coach-msg coach-msg--you">
            {coach.asked[index] && <button type="button" className="asked-at" onClick={() => { const at = coach.asked[index]; stopDemo(); useGame.getState().setViewPly(at.ply) }} title="Show this position on the board">at {coach.asked[index].label}</button>}
            <p>{m.content}</p>
          </div>
        : <div key={index} className="coach-msg coach-msg--coach">
            <CoachText text={m.content ?? ''} history={game.history} />
            {(coach.demos[index] ?? []).map((d, n) => <button key={n} type="button" className="coach-show" onClick={() => showDemo(d)}><Icon name="play" size={12} /><span><b>{d.title}</b> {numberedLine(d, whiteFirst).slice(0, 4).join(' ')}{d.line.length > 4 ? ' …' : ''}</span></button>)}
            <button type="button" className="text-action" onClick={() => { stopVoice(); void say(m.content ?? '', { force: true }) }}>Read aloud</button>
          </div>)}
      {thinking && <div className="coach-msg coach-msg--coach coach-thinking" role="status"><i /><i /><i /><span>{coach.activity ?? 'Thinking'}…</span></div>}
      {sameGame && coach.error && <p className="coach-error" role="alert">{/limit|busy|too many/i.test(coach.error) ? `The free allowance of the AI model is used up for the moment. ${coach.error}` : coach.error}</p>}
    </div>
    {demo && <div className="coach-demo-bar" role="status">
      <p><b>On the board · {demo.title}</b>{numberedLine(demo, whiteFirst).map((san, i) => <span key={i} className={i < demoStep ? 'played' : ''}>{san}</span>)}</p>
      {caption && <p className="coach-caption" aria-live="polite">{caption}</p>}
      <div>
        <button type="button" className="ghost-icon" onClick={() => stepDemo(-1)} disabled={demoStep === 0} aria-label="Previous move of the line"><Icon name="chevron-left" size={15} /></button>
        <button type="button" className="ghost-icon" onClick={() => stepDemo(1)} disabled={demoStep >= demo.line.length} aria-label="Next move of the line"><Icon name="chevron-right" size={15} /></button>
        <button type="button" className="ghost-icon" onClick={() => showDemo(demo)} aria-label="Play the line again"><Icon name="refresh" size={14} /></button>
        <button type="button" className="text-action" onClick={stopDemo}>Back to the game</button>
      </div>
    </div>}
    <div className="coach-prompts">
      {prompts.map(p => <button key={p.label} type="button" className="text-action" disabled={thinking} onClick={() => submit(p.ask)}>{p.label}</button>)}
      {messages.length > 0 && <button type="button" className="text-action coach-clear" disabled={thinking} onClick={resetCoach}>New chat</button>}
    </div>
    <p className="asking">Asking about <b>{about.label}</b></p>
    <form className="chat-form coach-form" onSubmit={event => { event.preventDefault(); submit(text) }}>
      <input value={text} onChange={event => setText(event.target.value)} onFocus={() => holdWalk(true)} onBlur={() => holdWalk(false)} maxLength={LIMITS.question} placeholder={viewedLabel ? `Ask about ${viewedLabel}, or "what if I had played…?"` : 'Ask your coach…'} aria-label="Question for your coach" />
      <button type="submit" className="ghost-icon" disabled={!text.trim() || thinking} aria-label="Ask"><Icon name="send" size={16} /></button>
    </form>
  </div>
}
