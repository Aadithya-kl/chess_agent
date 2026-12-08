'use client'
/** Three ways to load a game: a sample from the evaluation set, a pasted PGN, or moves played on the board. */
import { useState } from 'react'
import type { Color } from 'chess.js'
import { useGame } from '@/lib/game/store'
import { parsePgn } from '@/lib/game/review-run'
import { resultFromTag } from '@/lib/game/rules'
import { SAMPLES } from '@/lib/game/samples'
import { stopDemo } from '@/lib/coach/demo'

export type LoadMode = 'sample' | 'pgn' | 'board'

export function GameLoader({ mode, setMode }: { mode: LoadMode; setMode: (mode: LoadMode) => void }) {
  const game = useGame()
  const [sample, setSample] = useState(SAMPLES[0].id)
  const [pgn, setPgn] = useState('')
  const [pgnColor, setPgnColor] = useState<Color>('w')
  const [error, setError] = useState<string | null>(null)

  const loadSample = (id: string) => {
    const s = SAMPLES.find(x => x.id === id)!
    stopDemo(); setError(null)
    game.load({ startFen: s.fen, sans: s.sans, human: s.human, title: s.label })
  }
  const loadPgn = () => {
    try {
      const parsed = parsePgn(pgn)
      stopDemo(); setError(null)
      game.load({ startFen: parsed.startFen, sans: parsed.sans, human: pgnColor, title: [parsed.tags.White, parsed.tags.Black].every(Boolean) ? `${parsed.tags.White} vs ${parsed.tags.Black}` : 'Your game', players: { white: parsed.tags.White, black: parsed.tags.Black }, result: resultFromTag(parsed.tags.Result) ?? undefined })
    } catch (e) { setError(e instanceof Error ? e.message : 'That PGN could not be read.') }
  }
  const newBoard = () => { stopDemo(); setError(null); game.load({ sans: [], human: game.human, title: 'Your game' }) }

  return <section className="card loader" aria-label="Load a game">
    <div className="tabs" role="tablist">
      {([['sample', 'Sample games'], ['pgn', 'Paste PGN'], ['board', 'Play on the board']] as const).map(([id, label]) =>
        <button key={id} type="button" role="tab" aria-selected={mode === id} className={mode === id ? 'active' : ''} onClick={() => { setMode(id); if (id === 'board' && game.title !== 'Your game') newBoard() }}>{label}</button>)}
    </div>
    {mode === 'sample' && <div className="row">
      <select value={sample} onChange={e => setSample(e.target.value)} aria-label="Sample game">
        {SAMPLES.map(s => <option key={s.id} value={s.id}>{s.label} (you are {s.human === 'w' ? 'White' : 'Black'})</option>)}
      </select>
      <button type="button" className="btn" onClick={() => loadSample(sample)}>Load</button>
    </div>}
    {mode === 'pgn' && <div className="stack">
      <textarea value={pgn} onChange={e => setPgn(e.target.value)} rows={4} placeholder={'1. e4 e5 2. Nf3 Nc6 3. Bc4 ...'} aria-label="PGN" />
      <div className="row">
        <ColorPick value={pgnColor} onChange={setPgnColor} />
        <button type="button" className="btn" onClick={loadPgn} disabled={!pgn.trim()}>Load PGN</button>
      </div>
    </div>}
    {mode === 'board' && <div className="row">
      <ColorPick value={game.human} onChange={c => game.setHuman(c)} />
      <button type="button" className="btn btn--quiet" onClick={() => game.undo()} disabled={!game.history.length}>Undo</button>
      <button type="button" className="btn btn--quiet" onClick={newBoard}>Clear</button>
      <span className="hint">Click a piece, then its square. You play both sides.</span>
    </div>}
    {error && <p className="error" role="alert">{error}</p>}
  </section>
}

function ColorPick({ value, onChange }: { value: Color; onChange: (c: Color) => void }) {
  return <label className="color-pick">I played
    <select value={value} onChange={e => onChange(e.target.value as Color)}><option value="w">White</option><option value="b">Black</option></select>
  </label>
}
