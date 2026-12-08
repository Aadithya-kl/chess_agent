'use client'
/**
 * The board: the game's position (or the coach's lesson while one is playing), from the player's side.
 * When `editable`, moves are played by clicking a piece and then its square (for both sides).
 */
import { useState } from 'react'
import type { Square } from 'chess.js'
import { boardPosition, useGame } from '@/lib/game/store'
import { demoPosition, useDemo } from '@/lib/coach/demo'

const GLYPH: Record<string, string> = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' }
const FILES = 'abcdefgh'

export function Board({ editable }: { editable: boolean }) {
  const game = useGame()
  const demo = useDemo(s => s.demo), step = useDemo(s => s.step)
  const [selected, setSelected] = useState<Square | null>(null)
  const position = demo ? demoPosition(game.startFen, game.history, demo, step) : boardPosition(game)
  const last = position.history({ verbose: true }).at(-1)
  const canMove = editable && !demo && game.viewPly === null && !position.isGameOver()
  const targets = selected && canMove ? position.moves({ square: selected, verbose: true }).map(m => m.to) : []
  const flipped = game.human === 'b'
  const ranks = flipped ? [1, 2, 3, 4, 5, 6, 7, 8] : [8, 7, 6, 5, 4, 3, 2, 1]
  const files = flipped ? [...FILES].reverse() : [...FILES]

  const click = (square: Square) => {
    if (!canMove) return
    const piece = position.get(square)
    if (selected && targets.includes(square)) { game.play(selected, square); setSelected(null); return }
    setSelected(piece && piece.color === position.turn() ? square : null)
  }

  return <div className={`board${demo ? ' board--lesson' : ''}`} role="grid" aria-label={demo ? `Coach's lesson: ${demo.title}` : 'Chess board'}>
    {demo && <span className="board-tag">Coach&apos;s line</span>}
    {ranks.map(rank => files.map((file, f) => {
      const square = `${file}${rank}` as Square
      const piece = position.get(square)
      const dark = (FILES.indexOf(file) + rank) % 2 === 0
      const classes = ['sq', dark ? 'sq--dark' : 'sq--light', last && (last.from === square || last.to === square) ? 'sq--last' : '', selected === square ? 'sq--selected' : '', targets.includes(square) ? 'sq--target' : ''].filter(Boolean).join(' ')
      return <button key={square} type="button" className={classes} onClick={() => click(square)} aria-label={`${square}${piece ? ` ${piece.color === 'w' ? 'white' : 'black'} ${piece.type}` : ''}`} tabIndex={canMove ? 0 : -1}>
        {piece && <span className={`pc pc--${piece.color}`}>{GLYPH[piece.type]}{'︎'}</span>}
        {f === 0 && <span className="coord coord--rank">{rank}</span>}
        {rank === ranks[7] && <span className="coord coord--file">{file}</span>}
      </button>
    }))}
  </div>
}
