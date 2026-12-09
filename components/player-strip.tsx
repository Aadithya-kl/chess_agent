'use client'
/** The name strip above (opponent) or below (you) the board: name, colour, accuracy once reviewed; yours can switch side. */
import { useGame } from '@/lib/game/store'
import { savePlayerName } from '@/lib/game/load'
import { COACH_NAME } from './coach-avatar'

export function PlayerStrip({ side, coachOpponent, children }: { side: 'you' | 'opponent'; coachOpponent?: boolean; children?: React.ReactNode }) {
  const game = useGame()
  const color = side === 'you' ? game.human : game.human === 'w' ? 'b' : 'w'
  const named = game.players[color === 'w' ? 'white' : 'black']
  const name = side === 'you' ? (named && !/^guest$/i.test(named) ? named : 'You') : coachOpponent ? COACH_NAME : named ?? 'Opponent'
  const review = game.review.status === 'done' ? game.review.review : null
  const acc = review?.accuracy[color]
  return <div className={`strip strip--${side}`}>
    <span className={`strip-dot strip-dot--${color}`} aria-hidden="true" />
    <b className="strip-name">{name}</b>
    {side === 'you' && !coachOpponent && <label className="strip-side" title="The side you played">
      <select value={game.human} onChange={e => { const c = e.target.value as 'w' | 'b'; game.setHuman(c); savePlayerName(game.players[c === 'w' ? 'white' : 'black']) }} aria-label="The side you played">
        <option value="w">White</option><option value="b">Black</option>
      </select>
    </label>}
    {acc !== undefined && acc !== null && <span className="strip-acc" title="Accuracy">{acc.toFixed(1)}</span>}
    {children}
  </div>
}
