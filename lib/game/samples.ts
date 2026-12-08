/** Sample games to try the coach on: six games from the evaluation set (eval/coach/cases.ts), one per theme. */
import { CASES, type EvalCase } from '@/eval/coach/cases'

const PICK: Array<[string, string]> = [
  ['petrov-trap', 'Discovered attack: the Petrov trap'],
  ['mortimer-trap', 'Fork: the Mortimer trap'],
  ['caro-smothered', 'Pin and mate: Caro-Kann smothered mate'],
  ['stafford-bg5', 'Hidden mate: the Stafford Gambit trap'],
  ['back-rank-left', 'Back rank: a rook leaves its post'],
  ['knight-for-pawn', 'Bad trade: a knight for a pawn'],
]

export type Sample = { id: string; label: string; theme: EvalCase['theme']; fen?: string; sans: string[]; human: 'w' | 'b' }

export const SAMPLES: Sample[] = PICK.map(([id, label]) => {
  const c = CASES.find(x => x.id === id)
  if (!c) throw new Error(`Unknown sample ${id}`)
  return { id, label, theme: c.theme, fen: c.fen, sans: c.moves.split(/\s+/).filter(Boolean), human: c.player }
})
