/**
 * Checks the evaluation set against Stockfish, without any model: every game is legal, the expected mistake is the
 * player's costliest move in the app's own review, and the expected better move is one Stockfish likes.
 * Writes results/accepted.json: per case, the moves Stockfish rates as good as its best at the mistake (scoring uses it).
 *
 *   pnpm coach:eval:validate
 */
import { afterAll, beforeAll, expect, test } from 'vitest'
import { installNodeWorker, stopEngines } from './node-engine'
import { CASES } from './cases'
import { cachedLines, plain, reviewCase, save } from './lib'
import { lineSans } from '@/lib/coach/position'
import { Chess } from 'chess.js'

beforeAll(() => installNodeWorker())
afterAll(() => stopEngines())

test('evaluation set agrees with Stockfish', async () => {
  const accepted: Record<string, string[]> = {}
  const problems: string[] = []
  for (const c of CASES) {
    const { review, history, startFen } = await reviewCase(c)
    const mine = review.moves.filter(m => m.color === c.player)
    const worst = [...mine].sort((a, b) => b.loss - a.loss)[0]
    const at = review.moves[c.mistake.ply - 1]
    const board = new Chess(startFen)
    for (const m of history.slice(0, c.mistake.ply - 1)) board.move(m.san)
    const fen = board.fen()
    const lines = await cachedLines(fen, 3)
    const cp = (l: (typeof lines)[number]) => (l.score.mate !== undefined ? (l.score.mate > 0 ? 100_000 - l.score.mate : -100_000 - l.score.mate) : l.score.cp ?? 0)
    const best = lines.length ? cp(lines[0]) : 0
    const good = lines.filter(l => best - cp(l) <= 50 || (best > 50_000 && cp(l) > 50_000)).map(l => lineSans(fen, l.pv, 1)[0]).filter(Boolean)
    accepted[c.id] = good
    const top = lines.map(l => `${lineSans(fen, l.pv, 1)[0]} (${l.score.mate !== undefined ? `M${l.score.mate}` : l.score.cp})`).join(', ')
    const flags: string[] = []
    if (!at || plain(at.san) !== plain(c.mistake.san) || at.color !== c.player) flags.push(`ply ${c.mistake.ply} is ${at?.san} by ${at?.color}, not ${c.mistake.san}`)
    if (worst?.ply !== c.mistake.ply) flags.push(`player's costliest move is ply ${worst?.ply} ${worst?.san} (loss ${worst?.loss.toFixed(1)}), mistake loss ${at?.loss.toFixed(1)}`)
    if (!c.better.some(b => good.map(plain).includes(plain(b)))) flags.push(`listed better ${c.better.join('/')} not among Stockfish's good moves`)
    console.log(`${flags.length ? '!!' : 'ok'} ${c.id.padEnd(22)} mistake ${c.mistake.san} loss ${at?.loss.toFixed(1)} ${at?.evalBefore} -> ${at?.evalAfter} [${at?.patterns.join(',')}] | engine: ${top}${flags.length ? `\n     ${flags.join('\n     ')}` : ''}`)
    if (flags.length) problems.push(c.id)
  }
  save('accepted.json', accepted)
  console.log(`\n${CASES.length - problems.length}/${CASES.length} cases agree with Stockfish.${problems.length ? ` Check: ${problems.join(', ')}` : ''}`)
  expect(problems, 'cases that disagree with Stockfish').toEqual([])
}, 60 * 60_000)
