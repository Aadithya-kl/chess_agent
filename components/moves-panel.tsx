'use client'
/** The move list (graded once reviewed), the step buttons, and the review: accuracy and its summary. */
import { useGame } from '@/lib/game/store'
import { runReview } from '@/lib/game/review-run'
import { CLASS_INFO } from '@/lib/review/review'
import { setPlaying } from '@/lib/coach/walkthrough'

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
  const go = (ply: number | null) => { setPlaying(false); game.setViewPly(ply) }

  return <section className="card moves" aria-label="Moves and review">
    <header className="moves-head">
      <h2>{game.title}</h2>
      <span className="muted">You: {game.human === 'w' ? 'White' : 'Black'}{game.result ? ` · ${game.result}` : ''}</span>
    </header>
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
    {graded && <EvalGraph />}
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

/** Your winning chance over the game, with the key moments marked: click anywhere to go to that move. */
function EvalGraph() {
  const game = useGame()
  const review = game.review.review
  if (!review) return null
  const n = review.graph.length - 1, W = 300, H = 64
  const mine = (v: number) => (game.human === 'w' ? v : 100 - v)
  const x = (ply: number) => (n ? (ply / n) * W : 0), y = (v: number) => H - (mine(v) / 100) * H
  const points = review.graph.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  const at = game.viewPly ?? n
  const go = (ply: number) => { setPlaying(false); game.setViewPly(ply >= n ? null : ply) }
  return <div className="graph">
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Your winning chance, move by move"
      onClick={e => { const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect(); go(Math.round(((e.clientX - r.left) / r.width) * n)) }}>
      <line x1="0" y1={H / 2} x2={W} y2={H / 2} className="graph-mid" />
      <polygon points={`0,${H} ${points} ${W},${H}`} className="graph-area" />
      <polyline points={points} className="graph-line" />
      {review.keyMoments.map(ply => <line key={ply} x1={x(ply)} y1="0" x2={x(ply)} y2={H} className={`graph-key tone-${review.moves[ply - 1].klass}`} />)}
      <line x1={x(at)} y1="0" x2={x(at)} y2={H} className="graph-now" />
    </svg>
    <div className="graph-moments">
      <span className="muted">Key moments:</span>
      {review.keyMoments.length ? review.keyMoments.map(ply => { const m = review.moves[ply - 1]; return <button key={ply} type="button" className={`moment tone-${m.klass}`} onClick={() => go(ply)} title={`${m.color === game.human ? 'You' : 'Opponent'}: ${m.klass}`}>{Math.ceil(ply / 2)}{m.color === 'w' ? '.' : '...'} {m.san}</button> }) : <span className="muted">none</span>}
    </div>
  </div>
}
