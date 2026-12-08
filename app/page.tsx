'use client'
import { useEffect, useState } from 'react'
import { Board } from '@/components/board'
import { CoachPanel } from '@/components/coach-panel'
import { CoachAvatar, COACH_NAME } from '@/components/coach-avatar'
import { GameLoader, type LoadMode } from '@/components/game-loader'
import { MovesPanel } from '@/components/moves-panel'
import { Walkthrough } from '@/components/walkthrough'
import { useGame } from '@/lib/game/store'
import { runReview } from '@/lib/game/review-run'
import { startWalkthrough } from '@/lib/coach/walkthrough'
import { checkCoach } from '@/lib/coach/agent'

const CHAT_KEY = 'chess-coach-chat-open'

export default function Home() {
  const [mode, setMode] = useState<LoadMode>('upload')
  const [chat, setChatState] = useState(false)
  const history = useGame(s => s.history), reviewStatus = useGame(s => s.review.status), human = useGame(s => s.human)
  // Is the AI coach switched on (a model key on the server)? Needed for the debrief even while the chat is hidden.
  useEffect(() => { void checkCoach() }, [])
  // The chat panel remembers whether it was left open.
  useEffect(() => { try { setChatState(localStorage.getItem(CHAT_KEY) === '1') } catch { /* private mode */ } }, [])
  const setChat = (open: boolean) => { setChatState(open); try { localStorage.setItem(CHAT_KEY, open ? '1' : '0') } catch { /* private mode */ } }
  // A loaded game is reviewed straight away. Not while moves are being played on the board: that game is not finished.
  useEffect(() => {
    if (mode !== 'board' && reviewStatus === 'idle' && history.length >= 2) void runReview()
  }, [mode, reviewStatus, history, human])
  // A finished review starts the walkthrough at move 1.
  useEffect(() => { if (reviewStatus === 'done') startWalkthrough() }, [reviewStatus])

  return <main className={`app${chat ? ' app--chat' : ''}`}>
    <header className="top">
      <div>
        <p className="eyebrow">Agentic AI · grounded in Stockfish</p>
        <h1>Chess Coach Agent</h1>
        <p className="muted">Upload a game: Stockfish reviews it, then {COACH_NAME} walks you through it move by move. Ask about any position.</p>
      </div>
      {!chat && <button type="button" className="btn ask-toggle" onClick={() => setChat(true)}>Ask the coach</button>}
    </header>
    <div className="layout">
      <div className="col col--board">
        <GameLoader mode={mode} setMode={setMode} />
        <Board editable={mode === 'board'} />
      </div>
      <div className="col col--side">
        <Walkthrough onExplain={() => setChat(true)} />
        <MovesPanel />
      </div>
    </div>
    <aside className={`chat${chat ? ' chat--open' : ''}`} aria-label={`Ask ${COACH_NAME}`} aria-hidden={!chat}>
      <header className="chat-head">
        <CoachAvatar size={32} />
        <h2>Ask {COACH_NAME}</h2>
        <button type="button" className="text-action" onClick={() => setChat(false)}>Hide</button>
      </header>
      {chat && <CoachPanel />}
    </aside>
    <footer className="foot muted">
      Engine: <a href="https://github.com/nmrugg/stockfish.js">Stockfish.js</a> 19 (GPL-3.0, licence in <a href="/stockfish/COPYING.txt">/stockfish/COPYING.txt</a>), running in your browser. Rules: <a href="https://github.com/jhlywa/chess.js">chess.js</a> (BSD-2-Clause). The coach&apos;s words come from a language model; its chess facts come from Stockfish and the rules.
    </footer>
  </main>
}
