'use client'
/**
 * Loading a game: upload a .pgn file (picker or drag and drop), paste a PGN, pick a sample from the evaluation set,
 * or play the moves on the board. For a PGN the player's colour is guessed from its tags and can be changed.
 */
import { useRef, useState } from 'react'
import type { Color } from 'chess.js'
import { useGame } from '@/lib/game/store'
import { guessColor, parsePgn } from '@/lib/game/pgn'
import { resultFromTag } from '@/lib/game/rules'
import { SAMPLES } from '@/lib/game/samples'
import { stopDemo } from '@/lib/coach/demo'

export type LoadMode = 'upload' | 'sample' | 'pgn' | 'board'
const NAME_KEY = 'chess-coach-player-name'
const readName = () => { try { return localStorage.getItem(NAME_KEY) } catch { return null } }
const saveName = (name: string | undefined) => { try { if (name && name !== '?') localStorage.setItem(NAME_KEY, name) } catch { /* private mode */ } }

export function GameLoader({ mode, setMode }: { mode: LoadMode; setMode: (mode: LoadMode) => void }) {
  const game = useGame()
  const [sample, setSample] = useState(SAMPLES[0].id)
  const [pgn, setPgn] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [guess, setGuess] = useState<{ file?: string; reason: string } | null>(null)
  const [dragging, setDragging] = useState(false)
  const picker = useRef<HTMLInputElement>(null)

  const loadText = (text: string, file?: string) => {
    try {
      const parsed = parsePgn(text)
      const g = guessColor(parsed.tags, readName())
      stopDemo(); setError(null)
      const { White: white, Black: black } = parsed.tags
      game.load({ startFen: parsed.startFen, sans: parsed.sans, human: g.color, title: white && black && white !== '?' && black !== '?' ? `${white} vs ${black}` : file ?? 'Your game', players: { white, black }, result: resultFromTag(parsed.tags.Result) ?? undefined })
      setGuess({ file, reason: g.reason })
    } catch (e) { setError(e instanceof Error ? e.message : 'That PGN could not be read.'); setGuess(null) }
  }
  const loadFile = async (file: File | undefined) => {
    if (!file) return
    if (file.size > 512_000) { setError('That file is too large for a PGN (over 500 KB).'); return }
    loadText(await file.text(), file.name)
  }
  const loadSample = (id: string) => {
    const s = SAMPLES.find(x => x.id === id)!
    stopDemo(); setError(null); setGuess(null)
    game.load({ startFen: s.fen, sans: s.sans, human: s.human, title: s.label })
  }
  const newBoard = () => { stopDemo(); setError(null); setGuess(null); game.load({ sans: [], human: game.human, title: 'Your game' }) }
  const changeColor = (c: Color) => { game.setHuman(c); if (guess) saveName(game.players[c === 'w' ? 'white' : 'black']) }

  return <section className="card loader" aria-label="Load a game"
    onDragOver={e => { e.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)}
    onDrop={e => { e.preventDefault(); setDragging(false); setMode('upload'); void loadFile(e.dataTransfer.files[0]) }}>
    <div className="tabs" role="tablist">
      {([['upload', 'Upload PGN'], ['sample', 'Samples'], ['pgn', 'Paste'], ['board', 'Play on board']] as const).map(([id, label]) =>
        <button key={id} type="button" role="tab" aria-selected={mode === id} className={mode === id ? 'active' : ''} onClick={() => { setMode(id); if (id === 'board' && game.title !== 'Your game') newBoard() }}>{label}</button>)}
    </div>
    {mode === 'upload' && <button type="button" className={`dropzone${dragging ? ' dropzone--over' : ''}`} onClick={() => picker.current?.click()}>
      <b>Drop a .pgn file here</b>
      <span>or click to choose one. Download the PGN of a game you played, then load it here.</span>
      <input ref={picker} type="file" accept=".pgn,.txt,application/x-chess-pgn,text/plain" hidden onChange={e => { void loadFile(e.target.files?.[0]); e.target.value = '' }} />
    </button>}
    {mode === 'sample' && <div className="row">
      <select value={sample} onChange={e => setSample(e.target.value)} aria-label="Sample game">
        {SAMPLES.map(s => <option key={s.id} value={s.id}>{s.label} (you are {s.human === 'w' ? 'White' : 'Black'})</option>)}
      </select>
      <button type="button" className="btn" onClick={() => loadSample(sample)}>Load</button>
    </div>}
    {mode === 'pgn' && <div className="stack">
      <textarea value={pgn} onChange={e => setPgn(e.target.value)} rows={4} placeholder={'1. e4 e5 2. Nf3 Nc6 3. Bc4 ...'} aria-label="PGN" />
      <div className="row"><button type="button" className="btn" onClick={() => loadText(pgn)} disabled={!pgn.trim()}>Load PGN</button></div>
    </div>}
    {mode === 'board' && <div className="row">
      <ColorPick value={game.human} onChange={c => game.setHuman(c)} />
      <button type="button" className="btn btn--quiet" onClick={() => game.undo()} disabled={!game.history.length}>Undo</button>
      <button type="button" className="btn btn--quiet" onClick={newBoard}>Clear</button>
      <span className="hint">Click a piece, then its square. You play both sides.</span>
    </div>}
    {guess && (mode === 'upload' || mode === 'pgn') && <p className="guess" role="status">
      {guess.file ? <><b>{guess.file}</b> loaded. </> : 'Loaded. '}
      <ColorPick value={game.human} onChange={changeColor} /> <span className="muted">(guessed: {guess.reason})</span>
    </p>}
    {error && <p className="error" role="alert">{error}</p>}
  </section>
}

function ColorPick({ value, onChange }: { value: Color; onChange: (c: Color) => void }) {
  return <label className="color-pick">You played
    <select value={value} onChange={e => onChange(e.target.value as Color)} aria-label="The side you played"><option value="w">White</option><option value="b">Black</option></select>
  </label>
}
