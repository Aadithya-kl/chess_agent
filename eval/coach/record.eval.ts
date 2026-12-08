/**
 * Prints the game record the coach would be given for a case (no model call): to read what the coach knows.
 *
 *   EVAL_ONLY=petrov-trap pnpm coach:eval:record
 */
import { afterAll, beforeAll, test } from 'vitest'
import { installNodeWorker, stopEngines } from './node-engine'
import { CASES } from './cases'
import { cachedLines, reviewCase } from './lib'
import { buildContext } from '@/lib/coach/context'
import { LIMITS } from '@/lib/coach/protocol'
import type { ToolHost } from '@/lib/coach/tools'
import { prepare } from '@/lib/coach/agent'
import { playerHistory } from '@/lib/coach/memory'

beforeAll(() => installNodeWorker())
afterAll(() => stopEngines())

test('game records', async () => {
  const only = (process.env.EVAL_ONLY ?? '').split(',').map(s => s.trim()).filter(Boolean)
  for (const c of only.length ? CASES.filter(x => only.includes(x.id)) : CASES.slice(0, 1)) {
    const { startFen, history, result, review } = await reviewCase(c)
    const game = { startFen, history }
    const host: ToolHost = { analyze: (fen, lines) => cachedLines(fen, lines), analyzed: new Map() }
    const analysed = await prepare(review, game, host, c.player, null)
    const record = buildContext({ human: c.player, result, viewPly: null, startFen: c.fen, moves: history, analysed, history: playerHistory({ games: [], notes: [] }) }, review)
    console.log(`\n######## ${c.id} (${record.length} characters, limit ${LIMITS.context})\n${record}`)
  }
})
