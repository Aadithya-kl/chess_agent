'use client'
/** The "Game" menu: upload a .pgn file, paste a PGN, or open a sample. */
import { useEffect, useRef, useState } from 'react'
import { loadPgnFile, loadPgnText, loadSample } from '@/lib/game/load'
import { SAMPLES } from '@/lib/game/samples'
import { Icon } from './icons'

export function GameMenu({ onLoaded }: { onLoaded: (note: string | null) => void }) {
  const [open, setOpen] = useState(false)
  const [paste, setPaste] = useState(false)
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open])
  const done = (note: string | null) => { setOpen(false); setPaste(false); setError(null); onLoaded(note) }
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : 'That PGN could not be read.')

  return <div className="menu" ref={box}>
    <button type="button" className="bar-btn bar-btn--primary" onClick={() => setOpen(!open)} aria-expanded={open}><Icon name="upload" size={16} /><span className="bar-label">Game</span></button>
    {open && <div className="menu-pop" role="menu">
      <button type="button" role="menuitem" className="menu-item" onClick={() => picker.current?.click()}><Icon name="upload" />Upload a .pgn file</button>
      <input ref={picker} type="file" accept=".pgn,.txt,application/x-chess-pgn,text/plain" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) loadPgnFile(f).then(reason => done(`${f.name}: ${reason}`), fail) }} />
      <button type="button" role="menuitem" className="menu-item" onClick={() => setPaste(!paste)}><Icon name="paste" />Paste a PGN</button>
      {paste && <div className="menu-paste">
        <textarea value={text} onChange={e => setText(e.target.value)} rows={4} placeholder="1. e4 e5 2. Nf3 …" aria-label="PGN" autoFocus />
        <button type="button" className="btn" disabled={!text.trim()} onClick={() => { try { done(loadPgnText(text)) } catch (e) { fail(e) } }}>Load</button>
      </div>}
      <p className="menu-label">Samples</p>
      {SAMPLES.map(s => <button key={s.id} type="button" role="menuitem" className="menu-item menu-item--sample" onClick={() => { loadSample(s.id); done(null) }}>{s.label}</button>)}
      {error && <p className="error" role="alert">{error}</p>}
    </div>}
  </div>
}
