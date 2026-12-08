'use client'
/** The move list (graded once reviewed), the step buttons, and the review: accuracy and its summary. */
import { useGame } from '@/lib/game/store'
import { runReview } from '@/lib/game/review-run'
import { CLASS_INFO } from '@/lib/review/review'
import { Icon } from './icons'

export function MovesPanel() {
  const game = useGame()
  const { review } = game
  const graded = review.status === 'done' ? review.review : null
  const total = game.history.length, current = game.viewPly ?? total
  const whiteFirst = game.startFen.split(' ')[1] !== 'b'
  const rows: Array<{ number: number; plies: Array<number | null> }> = []
  for (let ply = 1; ply <= total; ply++) {
    const white = (ply % 2 === 1) === whiteFirst
    const number = Math.floor((ply - 1 + (whiteFirst ? 0 : 1)) / 2) + 1
    if (white || !rows.length) rows.push({ number, plies: white ? [ply, null] : [null, ply] })
    else rows[rows.length - 1].plies[1] = ply
  }
  const go = (ply: number | null) => game.setViewPly(ply)

  return <section className="card moves" aria-label="Moves and review">
    <header className="moves-head">
      <h2>{game.title}</h2>
      <span className="muted">You: {game.human === 'w' ? 'White' : 'Black'}{game.result ? ` · ${game.result}` : ''}</span>
    </header>
    <nav className="steps" aria-label="Step through the game">
      <button type="button" onClick={() => go(0)} disabled={!total || current === 0} aria-label="Start position"><Icon name="skip-start" /></button>
      <button type="button" onClick={() => go(current - 1)} disabled={!total || current === 0} aria-label="Previous move"><Icon name="chevron-left" /></button>
      <span className="muted">{total ? `${current} / ${total}` : 'No moves yet'}</span>
      <button type="button" onClick={() => go(current + 1)} disabled={game.viewPly === null} aria-label="Next move"><Icon name="chevron-right" /></button>
      <button type="button" onClick={() => go(null)} disabled={game.viewPly === null} aria-label="Last position"><Icon name="skip-end" /></button>
    </nav>
    <ol className="move-list">
      {rows.map(row => <li key={row.number}>
        <span className="move-no">{row.number}.</span>
        {row.plies.map((ply, i) => {
          if (ply === null) return <span key={i} className="move move--empty">…</span>
          const m = game.history[ply - 1], g = graded?.moves[ply - 1]
          return <button key={i} type="button" className={`move${current === ply ? ' move--on' : ''}${g ? ` tone-${g.klass}` : ''}`} onClick={() => go(ply)} title={g ? `${CLASS_INFO[g.klass].label}${g.bestSan && g.bestSan !== g.san && g.loss > 1.5 ? ` · best was ${g.bestSan}` : ''}` : undefined}>
            {m.san}{g && CLASS_INFO[g.klass].symbol ? <sup>{CLASS_INFO[g.klass].symbol}</sup> : null}
          </button>
        })}
      </li>)}
    </ol>
    {!graded && <div className="review-start">
      {review.status === 'running'
        ? <div className="progress" role="progressbar" aria-valuenow={Math.round(review.progress * 100)} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${review.progress * 100}%` }} /><em>Stockfish is reviewing… {Math.round(review.progress * 100)}%</em></div>
        : <button type="button" className="btn btn--primary" onClick={() => void runReview()} disabled={total < 2}>{review.status === 'error' ? 'Retry review' : 'Review'}</button>}
      {total < 2 && <p className="muted">Load a game or play a few moves first.</p>}
    </div>}
    {graded && <div className="review">
      <div className="accuracy">
        {(['w', 'b'] as const).map(side => <div key={side} className={side === game.human ? 'acc acc--you' : 'acc'}>
          <small>{side === game.human ? 'You' : 'Opponent'} ({side === 'w' ? 'White' : 'Black'})</small>
          <b>{graded.accuracy[side] === null ? '—' : graded.accuracy[side]!.toFixed(1)}</b>
          <small>{graded.accuracy[side] === null ? 'too few moves to grade' : 'accuracy'}</small>
        </div>)}
      </div>
      <p className="summary">{review.summary}</p>
      <p className="legend muted"><span className="tone-blunder">?? blunder</span> <span className="tone-mistake">? mistake</span> <span className="tone-inaccuracy">?! inaccuracy</span> <span className="tone-great">! great</span>. Hover a move for its grade.</p>
    </div>}
  </section>
}
