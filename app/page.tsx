'use client'
import { useEffect, useState } from 'react'
import { Board } from '@/components/board'
import { CoachPanel } from '@/components/coach-panel'
import { CoachAvatar, COACH_NAME } from '@/components/coach-avatar'
import { GameMenu } from '@/components/game-menu'
import { ReviewPanel } from '@/components/walkthrough'
import { Icon } from '@/components/icons'
import { PlayerStrip } from '@/components/player-strip'
import { PlayPanel } from '@/components/play-panel'
import { playerMove, stopPlay, usePlay } from '@/lib/game/play'
import { endRetry, tryMove, useRetry } from '@/lib/coach/retry'
import { useGame } from '@/lib/game/store'
import { runReview } from '@/lib/game/review-run'
import { loadPgnFile } from '@/lib/game/load'
import { startWalkthrough } from '@/lib/coach/walkthrough'
import { checkCoach } from '@/lib/coach/agent'
import { useVoice } from '@/lib/coach/voice'

const CHAT_KEY = 'chess-coach-chat-open'

export default function Home() {
  const [mode, setModeState] = useState<'review' | 'play'>('review')
  const [chat, setChatState] = useState(false)
  const playing = usePlay(s => s.active)
  const retryPly = useRetry(s => s.ply)
  const [note, setNote] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const [full, setFull] = useState(false)
  const history = useGame(s => s.history), reviewStatus = useGame(s => s.review.status), human = useGame(s => s.human)
  const voice = useVoice()

  // Is the AI coach switched on (a model key on the server)? Needed for the debrief even while the chat is hidden.
  useEffect(() => { void checkCoach() }, [])
  // The chat panel remembers whether it was left open.
  useEffect(() => { try { setChatState(localStorage.getItem(CHAT_KEY) === '1') } catch { /* private mode */ } }, [])
  const setChat = (open: boolean) => { setChatState(open); try { localStorage.setItem(CHAT_KEY, open ? '1' : '0') } catch { /* private mode */ } }
  // In Review, a loaded game is reviewed straight away, and a finished review starts the walkthrough at move 1.
  useEffect(() => { if (mode === 'review' && reviewStatus === 'idle' && history.length >= 2) void runReview() }, [mode, reviewStatus, history, human])
  const setMode = (m: 'review' | 'play') => { endRetry(); if (m === 'review') stopPlay(); setModeState(m) }
  useEffect(() => { if (reviewStatus === 'done') startWalkthrough() }, [reviewStatus])
  useEffect(() => { const on = () => setFull(!!document.fullscreenElement); document.addEventListener('fullscreenchange', on); return () => document.removeEventListener('fullscreenchange', on) }, [])
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(null), 6000); return () => clearTimeout(t) }, [note])

  const toggleFull = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.().catch(() => {}) }
  const drop = (file: File | undefined) => { setDragging(false); if (file) loadPgnFile(file).then(reason => setNote(`${file.name}: ${reason}`), e => setNote(e instanceof Error ? e.message : 'That file could not be read.')) }

  return <div className={`shell${chat ? ' shell--chat' : ''}`}
    onDragOver={e => { e.preventDefault(); setDragging(true) }} onDragLeave={e => { if (e.target === e.currentTarget) setDragging(false) }}
    onDrop={e => { e.preventDefault(); setMode('review'); drop(e.dataTransfer.files[0]) }}>
    <header className="bar">
      <span className="wordmark">Chess Coach Agent</span>
      <nav className="tabs-bar" aria-label="Mode">
        <button type="button" className={mode === 'review' ? 'on' : ''} onClick={() => setMode('review')}>Review</button>
        <button type="button" className={mode === 'play' ? 'on' : ''} onClick={() => setMode('play')}>Play</button>
      </nav>
      <span className="bar-gap" />
      <GameMenu onLoaded={n => { setMode('review'); setNote(n) }} />
      <button type="button" className="bar-btn" onClick={() => voice.setEnabled(!voice.enabled)} aria-pressed={voice.enabled} title={voice.enabled ? 'Mute the coach' : 'Let the coach speak'}><Icon name={voice.enabled ? 'speaker' : 'speaker-off'} size={18} /></button>
      <button type="button" className="bar-btn" onClick={toggleFull} title={full ? 'Exit full screen' : 'Full screen'}><Icon name={full ? 'shrink' : 'expand'} size={18} /></button>
      <button type="button" className={`bar-btn${chat ? ' bar-btn--on' : ''}`} onClick={() => setChat(!chat)} title="Ask the coach"><Icon name="chat" size={18} /><span className="bar-label">Ask</span></button>
    </header>
    <main className="stage">
      <section className="board-col">
        <PlayerStrip side="opponent" coachOpponent={playing}>
          <button type="button" className="strip-full" onClick={toggleFull} title={full ? 'Exit full screen' : 'Full screen'} aria-label={full ? 'Exit full screen' : 'Full screen'}><Icon name={full ? 'shrink' : 'expand'} size={18} /></button>
        </PlayerStrip>
        <Board editable={(mode === 'play' && playing) || (mode === 'review' && retryPly !== null)} movableAt={mode === 'review' && retryPly !== null ? retryPly - 1 : null}
          onMove={(from, to) => { if (mode === 'review' && retryPly !== null) void tryMove(from, to); else void playerMove(from, to) }} />
        <PlayerStrip side="you" coachOpponent={playing} />
      </section>
      <section className="panel" aria-label={mode === 'play' ? 'Play' : 'Review'}>
        {mode === 'play' ? <PlayPanel onReview={() => setMode('review')} /> : <ReviewPanel onExplain={() => setChat(true)} />}
      </section>
    </main>
    {note && <p className="toast" role="status">{note}</p>}
    {dragging && <div className="drop-hint">Drop the .pgn file to open it</div>}
    <aside className={`chat${chat ? ' chat--open' : ''}`} aria-label={`Ask ${COACH_NAME}`} aria-hidden={!chat}>
      <header className="chat-head">
        <CoachAvatar size={32} />
        <h2>Ask {COACH_NAME}</h2>
        <button type="button" className="bar-btn" onClick={() => setChat(false)} aria-label="Hide the chat">✕</button>
      </header>
      {chat && <CoachPanel />}
    </aside>
    <footer className="foot">Stockfish.js 19 (<a href="/stockfish/COPYING.txt">GPL-3.0</a>) · chess.js (BSD-2-Clause) · facts from the engine, words from a language model</footer>
  </div>
}
