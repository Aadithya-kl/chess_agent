'use client'
/**
 * The board: the game's position (or the coach's lesson while one is playing), from the player's side. During the
 * walkthrough the move on the board carries its grade mark, and an arrow shows the engine's better move when the move
 * was not the best. The evaluation bar beside it follows the move shown. When `editable`, moves are played by
 * clicking a piece and then its square (for both sides).
 */
import { useState } from 'react'
import type { Square } from 'chess.js'
import { boardPosition, useGame } from '@/lib/game/store'
import { demoPosition, useDemo } from '@/lib/coach/demo'
import { CLASS_INFO, winPercent, type ReviewedMove } from '@/lib/review/review'
import { gameEnd, usePlay } from '@/lib/game/play'
import { useRetry } from '@/lib/coach/retry'

const GLYPH: Record<string, string> = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' }
const FILES = 'abcdefgh'
const MARK: Partial<Record<ReviewedMove['klass'], string>> = { best: '★', excellent: '✓', good: '✓', book: '≡', forced: '→' }

/** A move's grade as a small round mark: "??", "?", "!", or a sign for best, good, book and forced moves. */
export function GradeMark({ klass }: { klass: ReviewedMove['klass'] }) {
  return <span className={`badge badge--${klass}`} title={CLASS_INFO[klass].label} aria-label={CLASS_INFO[klass].label}>{CLASS_INFO[klass].symbol || MARK[klass] || '•'}</span>
}

/** `movableAt`: the ply at which moves may be played when it is not the last one (finding a better move). */
export function Board({ editable, onMove, movableAt }: { editable: boolean; onMove?: (from: Square, to: Square) => void; movableAt?: number | null }) {
  const game = useGame()
  const demo = useDemo(s => s.demo), step = useDemo(s => s.step)
  const [selected, setSelected] = useState<Square | null>(null)
  const position = demo ? demoPosition(game.startFen, game.history, demo, step) : boardPosition(game)
  const last = position.history({ verbose: true }).at(-1)
  const play = usePlay()
  const hintSquare = useRetry(s => s.hintSquare)
  const canMove = editable && !demo && (game.viewPly === null || (movableAt !== undefined && movableAt !== null && game.viewPly === movableAt)) && !position.isGameOver() && (!play.active || (!play.thinking && !play.resigned && position.turn() === game.human))
  const targets = selected && canMove ? position.moves({ square: selected, verbose: true }).map(m => m.to) : []
  const flipped = game.human === 'b'
  const ranks = flipped ? [1, 2, 3, 4, 5, 6, 7, 8] : [8, 7, 6, 5, 4, 3, 2, 1]
  const files = flipped ? [...FILES].reverse() : [...FILES]
  const review = game.review.status === 'done' ? game.review.review : null
  const ply = game.viewPly ?? game.history.length
  const graded = review && !demo && ply > 0 ? review.moves[ply - 1] : null
  // While playing the coach: the player's last move carries Vega's grade, and a hint shows as the arrow.
  // The player's last move keeps its mark after the coach replies.
  const notePly = play.active && !demo ? [ply, ply - 1].find(p => p > 0 && play.notes[p]) : undefined
  const mark = notePly ? { klass: play.notes[notePly].klass, square: game.history[notePly - 1].to } : graded ? { klass: graded.klass, square: graded.uci.slice(2, 4) } : null
  const arrow = play.active ? play.hint : graded && graded.bestUci && graded.bestUci !== graded.uci && graded.loss > 1.5 ? graded.bestUci : null
  // Centre of a square in board units (0..8), seen from the player's side.
  const centre = (sq: string) => { const f = FILES.indexOf(sq[0]), r = Number(sq[1]) - 1; return flipped ? { x: 7 - f + 0.5, y: r + 0.5 } : { x: f + 0.5, y: 7 - r + 0.5 } }

  const click = (square: Square) => {
    if (!canMove) return
    const piece = position.get(square)
    if (selected && targets.includes(square)) { if (onMove) onMove(selected, square); else game.play(selected, square); setSelected(null); return }
    setSelected(piece && piece.color === position.turn() ? square : null)
  }

  return <div className="board-frame">
    <EvalBar />
    <div className={`board${demo ? ' board--lesson' : ''}`} role="grid" aria-label={demo ? `Coach's lesson: ${demo.title}` : 'Chess board'}>
      {demo && <span className="board-tag">Coach&apos;s line</span>}
      {(() => { const end = play.active && !demo && game.viewPly === null ? gameEnd() : null; return end ? <div className={`board-result board-result--${end.outcome}`} role="status"><b>{end.title}</b><span>{end.detail}</span></div> : null })()}
      {ranks.map(rank => files.map((file, f) => {
        const square = `${file}${rank}` as Square
        const piece = position.get(square)
        const dark = (FILES.indexOf(file) + rank) % 2 === 0
        const classes = ['sq', dark ? 'sq--dark' : 'sq--light', last && (last.from === square || last.to === square) ? 'sq--last' : '', selected === square ? 'sq--selected' : '', targets.includes(square) ? 'sq--target' : '', hintSquare === square && !demo ? 'sq--hint' : ''].filter(Boolean).join(' ')
        return <button key={square} type="button" className={classes} onClick={() => click(square)} aria-label={`${square}${piece ? ` ${piece.color === 'w' ? 'white' : 'black'} ${piece.type}` : ''}`} tabIndex={canMove ? 0 : -1}>
          {piece && <span className={`pc pc--${piece.color}`} aria-hidden="true">{GLYPH[piece.type]}{'︎'}</span>}
          {f === 0 && <span className="coord coord--rank">{rank}</span>}
          {rank === ranks[7] && <span className="coord coord--file">{file}</span>}
          {mark && mark.square === square && <span className="sq-mark"><GradeMark klass={mark.klass} /></span>}
        </button>
      }))}
      {arrow && (() => {
        const a = centre(arrow.slice(0, 2)), b = centre(arrow.slice(2, 4))
        const len = Math.hypot(b.x - a.x, b.y - a.y), ux = (b.x - a.x) / len, uy = (b.y - a.y) / len
        const end = { x: b.x - ux * 0.3, y: b.y - uy * 0.3 }
        return <svg className="arrow" viewBox="0 0 8 8" aria-hidden="true">
          <defs><marker id="head" markerWidth="3" markerHeight="3" refX="1.5" refY="1.5" orient="auto"><path d="M0,0 L3,1.5 L0,3 z" fill="rgba(46, 125, 96, .9)" /></marker></defs>
          <line x1={a.x} y1={a.y} x2={end.x} y2={end.y} stroke="rgba(46, 125, 96, .82)" strokeWidth=".17" strokeLinecap="round" markerEnd="url(#head)" />
        </svg>
      })()}
    </div>
  </div>
}

/** White's winning chance at the move shown, as a bar beside the board (the player's side at the bottom). */
function EvalBar() {
  const game = useGame()
  const review = game.review.status === 'done' ? game.review.review : null
  const play = usePlay()
  const ply = game.viewPly ?? game.history.length
  const live = play.active ? play.evals[Math.min(ply, play.evals.length - 1)] : undefined
  const white = live ? winPercent(live.score) : review ? review.graph[Math.min(ply, review.graph.length - 1)] ?? 50 : 50
  const mine = game.human === 'w' ? white : 100 - white
  return <div className="evalbar" role="meter" aria-label="Your winning chance" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(mine)} title={review || live ? `Your winning chance: ${Math.round(mine)}%` : 'Evaluation appears after the review'}>
    <span className={game.human === 'w' ? 'evalbar-white' : 'evalbar-black'} style={{ height: `${mine}%` }} />
    <em>{review || live ? `${Math.round(mine)}` : ''}</em>
  </div>
}
