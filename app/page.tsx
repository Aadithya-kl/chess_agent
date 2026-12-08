'use client'
import { useEffect, useState } from 'react'
import { Board } from '@/components/board'
import { CoachPanel } from '@/components/coach-panel'
import { GameLoader, type LoadMode } from '@/components/game-loader'
import { MovesPanel } from '@/components/moves-panel'
import { useGame } from '@/lib/game/store'
import { runReview } from '@/lib/game/review-run'
import { startWalkthrough } from '@/lib/coach/walkthrough'
import { Walkthrough } from '@/components/walkthrough'

export default function Home() {
  const [mode, setMode] = useState<LoadMode>('upload')
  const history = useGame(s => s.history), reviewStatus = useGame(s => s.review.status), human = useGame(s => s.human)
  // A loaded game is reviewed straight away. Not while moves are being played on the board: that game is not finished.
  useEffect(() => {
    if (mode !== 'board' && reviewStatus === 'idle' && history.length >= 2) void runReview()
  }, [mode, reviewStatus, history, human])
  // A finished review starts the walkthrough at move 1.
  useEffect(() => { if (reviewStatus === 'done') startWalkthrough() }, [reviewStatus])

  return <main className="app">
    <header className="top">
      <p className="eyebrow">Agentic AI · grounded in Stockfish</p>
      <h1>Chess Coach Agent</h1>
      <p className="muted">An AI coach grounded in Stockfish. Load a game, review it, and ask why a move was a mistake.</p>
    </header>
    <div className="layout">
      <div className="col col--board">
        <GameLoader mode={mode} setMode={setMode} />
        <Board editable={mode === 'board'} />
      </div>
      <div className="col col--side">
        <Walkthrough onExplain={() => document.querySelector('.coach')?.scrollIntoView({ behavior: 'smooth' })} />
        <MovesPanel />
        <section className="card coach" aria-label="Coach"><h2>Coach</h2><CoachPanel /></section>
      </div>
    </div>
    <footer className="foot muted">
      Engine: <a href="https://github.com/nmrugg/stockfish.js">Stockfish.js</a> 19 (GPL-3.0, licence in <a href="/stockfish/COPYING.txt">/stockfish/COPYING.txt</a>), running in your browser. Rules: <a href="https://github.com/jhlywa/chess.js">chess.js</a> (BSD-2-Clause). The coach&apos;s words come from a language model; its chess facts come from Stockfish and the rules.
    </footer>
  </main>
}
