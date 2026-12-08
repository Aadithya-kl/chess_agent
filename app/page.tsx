'use client'
import { useEffect, useState } from 'react'
import { Board } from '@/components/board'
import { CoachPanel } from '@/components/coach-panel'
import { GameLoader, type LoadMode } from '@/components/game-loader'
import { MovesPanel } from '@/components/moves-panel'
import { useGame } from '@/lib/game/store'
import { SAMPLES } from '@/lib/game/samples'

export default function Home() {
  const [mode, setMode] = useState<LoadMode>('sample')
  // Open on the first sample game, so there is something to review straight away.
  useEffect(() => {
    const s = SAMPLES[0]
    if (!useGame.getState().history.length) useGame.getState().load({ startFen: s.fen, sans: s.sans, human: s.human, title: s.label })
  }, [])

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
        <MovesPanel />
        <section className="card coach" aria-label="Coach"><h2>Coach</h2><CoachPanel /></section>
      </div>
    </div>
    <footer className="foot muted">
      Engine: <a href="https://github.com/nmrugg/stockfish.js">Stockfish.js</a> 19 (GPL-3.0, licence in <a href="/stockfish/COPYING.txt">/stockfish/COPYING.txt</a>), running in your browser. Rules: <a href="https://github.com/jhlywa/chess.js">chess.js</a> (BSD-2-Clause). The coach&apos;s words come from a language model; its chess facts come from Stockfish and the rules.
    </footer>
  </main>
}
