'use client'
/** Play the coach: the setup, Vega's comment on your last move, the moves, and hint / takeback / resign / new game. */
import { useEffect, useState } from 'react'
import type { Color } from 'chess.js'
import { boardPosition, useGame } from '@/lib/game/store'
import { gameEnd, hint, LEVELS, resign, startPlay, stopPlay, takeback, usePlay, type Level } from '@/lib/game/play'
import { CoachAvatar, COACH_NAME } from './coach-avatar'
import { GradeMark } from './board'
import { CoachText } from './coach-panel'
import { MoveList } from './walkthrough'
import { Icon } from './icons'

export function PlayPanel({ onReview }: { onReview: () => void }) {
  const game = useGame()
  const play = usePlay()
  const [color, setColor] = useState<Color | 'random'>('w')
  const [level, setLevel] = useState<Level>('medium')
  const position = boardPosition({ ...game, viewPly: null })
  const end = gameEnd(COACH_NAME)
  const over = !!end
  const lastMine = [...game.history.keys()].reverse().map(i => i + 1).find(p => game.history[p - 1].color === game.human)
  const note = lastMine ? play.notes[lastMine] : undefined
  // After "Try again": the move taken back, until the player plays another one.
  const [again, setAgain] = useState<{ san: string; at: number } | null>(null)
  useEffect(() => { if (again && game.history.length > again.at) setAgain(null) }, [game.history.length, again])
  const retryable = !!note && !play.thinking && !end && !!lastMine && ['inaccuracy', 'mistake', 'blunder'].includes(note.klass)
  const tryAgain = () => { if (!lastMine) return; const san = game.history[lastMine - 1].san; takeback(); setAgain({ san, at: lastMine - 1 }) }
  const marks = Object.fromEntries(Object.entries(play.notes).map(([p, n]) => [Number(p), n.klass]))

  if (!play.active) return <div className="panel-body">
    <div className="coach-row">
      <CoachAvatar size={56} />
      <div className="bubble"><p className="bubble-head">Play a game with me.</p><p className="bubble-text">I comment on every move you make.</p></div>
    </div>
    <div className="setup">
      <p className="setup-label">You play</p>
      <div className="seg">{([['w', 'White'], ['b', 'Black'], ['random', 'Random']] as const).map(([v, l]) => <button key={v} type="button" className={color === v ? 'on' : ''} onClick={() => setColor(v)}>{l}</button>)}</div>
      <p className="setup-label">{COACH_NAME} plays</p>
      <div className="seg">{(Object.keys(LEVELS) as Level[]).map(l => <button key={l} type="button" className={level === l ? 'on' : ''} onClick={() => setLevel(l)}>{LEVELS[l].label}</button>)}</div>
      <button type="button" className="btn btn--wide" onClick={() => void startPlay(color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : color, level)}>Start</button>
    </div>
  </div>

  const status = play.thinking ? (position.turn() === game.human ? 'Checking your move…' : `${COACH_NAME} is thinking…`)
    : position.turn() === game.human ? 'Your move.' : ''

  return <div className="panel-body">
    <div className="coach-row">
      <CoachAvatar size={56} />
      <div className="bubble" aria-live="polite">
        {end ? <>
          <p className={`bubble-head result result--${end.outcome}`}>{end.title}</p>
          <p className="bubble-text">{end.detail}</p>
          {note && <p className="bubble-status">Your last move: {note.head}.</p>}
        </> : again ? <>
          <p className="bubble-head">Find a better move than {again.san}.</p>
          <p className="bubble-text">The position is back as it was. Take your time.</p>
        </> : note ? <>
          <p className="bubble-head"><GradeMark klass={note.klass} /><span>{note.head}</span></p>
          {note.text && <div className="bubble-text"><CoachText text={note.text} history={game.history} /></div>}
          <p className="bubble-status">{status}</p>
          {retryable && <div className="bubble-actions"><button type="button" className="chip chip--main" onClick={tryAgain}>Try again</button></div>}
        </> : <p className="bubble-head">{status || 'Your move.'}</p>}
      </div>
    </div>
    <MoveList marks={marks} />
    {over
      ? <div className="play-end">
          <button type="button" className="btn btn--wide" onClick={() => { stopPlay(); onReview() }} disabled={game.history.length < 2}>Review this game</button>
          <div className="play-end-row">
            <button type="button" className="text-action" onClick={takeback} disabled={play.thinking}>Take back</button>
            <button type="button" className="text-action" onClick={() => stopPlay()}>New game</button>
          </div>
        </div>
      : <div className="controls controls--play">
          <button type="button" onClick={hint} disabled={play.thinking || position.turn() !== game.human} title="Hint: the engine's move as an arrow"><Icon name="bulb" size={20} /><span>Hint</span></button>
          <button type="button" onClick={takeback} disabled={play.thinking || !game.history.length} title="Take back your last move"><Icon name="undo" size={20} /><span>Takeback</span></button>
          <button type="button" onClick={resign} disabled={play.thinking && !game.history.length} title="Resign"><Icon name="flag" size={20} /><span>Resign</span></button>
        </div>}
  </div>
}
