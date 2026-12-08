/**
 * Runs every case of the evaluation set through the real coach and scores it.
 * One coach turn per game, exactly as the Coach tab's opening debrief: Stockfish prepares the player's costliest
 * moves (the app's `movesToPrepare`), the record is built by `buildContext`, the turn runs through `runTurn` with the
 * app's own tools, and each model call goes through the real /api/coach route handler with the keys in .env.local.
 *
 *   pnpm coach:eval                       all cases, twice, results in eval/coach/results/run.json
 *   EVAL_LABEL=baseline pnpm coach:eval   name the results file
 *   EVAL_ONLY=legal-mate,fools-mate ...   a few cases only
 *   EVAL_REPEAT=1 ...                     how many times to run the whole set (default 2, to show the noise)
 *   EVAL_MODEL=gemini-flash-lite-latest   the one Gemini model every answer comes from (the default). The other
 *                                         providers are switched off in this process, so nothing falls back to them.
 *                                         EVAL_MODEL=any uses the route's normal order and failover.
 *   EVAL_PAUSE_MS=6000 ...                pause between games (free tiers count requests per minute)
 *
 * The player history is the one the app sends on a player's first reviewed game (lib/coach/memory.ts).
 */
import { afterAll, beforeAll, test } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { installNodeWorker, stopEngines } from './node-engine'
import { CASES } from './cases'
import { cachedLines, loadKeys, RESULTS, reviewCase, save, score, table, type Score } from './lib'
import { buildContext } from '@/lib/coach/context'
import { LIMITS, type CoachError, type CoachMessage, type CoachResponse } from '@/lib/coach/protocol'
import { runTool, type ToolHost } from '@/lib/coach/tools'
import { runTurn } from '@/lib/coach/turn'
import { DEBRIEF_REQUEST, prepare } from '@/lib/coach/agent'
import { playerHistory } from '@/lib/coach/memory'

beforeAll(() => installNodeWorker())
afterAll(() => stopEngines())

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

test('coach evaluation', async () => {
  const keys = loadKeys()
  if (!keys.some(k => k.endsWith('_API_KEY'))) throw new Error('No model key in .env.local (GEMINI_API_KEY, GROQ_API_KEY or COACH_API_KEY).')
  const pinned = process.env.EVAL_MODEL ?? 'gemini-flash-lite-latest'
  if (pinned !== 'any') {
    if (!process.env.GEMINI_API_KEY) throw new Error('EVAL_MODEL pins a Gemini model, but GEMINI_API_KEY is not in .env.local.')
    process.env.GEMINI_MODEL = pinned
    for (const name of ['GROQ_API_KEY', 'COACH_API_KEY', 'COACH_BASE_URL', 'COACH_MODEL']) delete process.env[name]
  }
  console.log(`Keys loaded: ${keys.join(', ')} (values not shown). Model: ${pinned === 'any' ? 'route order with failover' : `gemini:${pinned} only`}`)
  const { POST } = await import('@/app/api/coach/route')
  const accepted: Record<string, string[]> = existsSync(`${RESULTS}accepted.json`) ? JSON.parse(readFileSync(`${RESULTS}accepted.json`, 'utf8')) : {}
  const only = (process.env.EVAL_ONLY ?? '').split(',').map(s => s.trim()).filter(Boolean)
  const pause = Number(process.env.EVAL_PAUSE_MS ?? 5000)
  const cases = only.length ? CASES.filter(c => only.includes(c.id)) : CASES
  const repeat = Math.max(1, Number(process.env.EVAL_REPEAT ?? 2))
  const runs: Array<{ run: number; summary: string; byModel: string; requests: number; cases: unknown[] }> = []
  let requests = 0

  for (let run = 1; run <= repeat; run++) {
  const rows: Array<{ id: string; theme: string; score: Score | null; note?: string; model?: string }> = []
  const details: unknown[] = []
  const before = requests
  for (const [index, c] of cases.entries()) {
    if (index || run > 1) await sleep(pause)
    const { startFen, history: moves, result, review } = await reviewCase(c)
    const game = { startFen, history: moves }
    const shown: Array<{ line: string[]; intro?: string }> = []
    const host: ToolHost = { analyze: (fen, lines) => cachedLines(fen, lines), show: demo => { shown.push(demo); return true }, remember: () => {}, analyzed: new Map() }
    // As the app's prepare() (lib/coach/agent.ts): Stockfish on the costliest moves, put in the record.
    const analysed = await prepare(review, game, host, c.player, null)
    const history = playerHistory({ games: [], notes: [] })
    const context = buildContext({ human: c.player, result, viewPly: null, startFen: c.fen, moves: game.history, analysed, history }, review).slice(0, LIMITS.context)
    const models: string[] = []
    let calls = 0
    const callModel = async (messages: CoachMessage[], final: boolean) => {
      for (let attempt = 0; ; attempt++) {
        calls++; requests++
        const res = await POST(new Request('http://localhost/api/coach', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ context, messages, final }) }))
        const body = await res.json() as CoachResponse | CoachError
        if (res.ok && 'message' in body) { models.push(res.headers.get('X-Coach-Model') ?? '?'); return body.message }
        // Free tier out of requests for the minute: one long wait, then one more try.
        if (res.status === 429 && attempt === 0) { console.log(`  ${c.id}: busy, waiting 60 s`); await sleep(60_000); continue }
        // The model overloaded or timed out (no other provider to fall back to when one model is pinned): wait, ask again.
        if (res.status === 502 && attempt < 2) { console.log(`  ${c.id}: no answer, waiting 30 s`); await sleep(30_000); continue }
        throw new Error('error' in body ? `${body.error}: ${body.detail}` : `HTTP ${res.status}`)
      }
    }
    const tools: string[] = []
    let answer = '', error: string | null = null
    try {
      const added = await runTurn([{ role: 'user', content: DEBRIEF_REQUEST }], {
        callModel,
        runTool: async call => {
          tools.push(call.function.name)
          const before = shown.length
          const out = await runTool(game, host, call.function.name, call.function.arguments)
          let given: unknown
          try { given = (JSON.parse(call.function.arguments || '{}') as { answer?: unknown }).answer } catch { /* none */ }
          return call.function.name === 'show_on_board' && shown.length > before && typeof given === 'string' && given.trim().length >= 20 ? { result: out, final: given } : out
        },
      })
      const last = added.at(-1)
      answer = last?.role === 'assistant' ? last.content ?? '' : ''
    } catch (e) { error = e instanceof Error ? e.message : String(e) }
    const coaching = { answer, intros: shown.map(d => d.intro ?? '').filter(Boolean), firstShown: shown.map(d => d.line[0]).filter(Boolean) }
    const s = error ? null : score(c, accepted[c.id] ?? [], coaching)
    rows.push({ id: c.id, theme: c.theme, score: s, model: models.at(-1), note: error ? `ERROR ${error.slice(0, 80)}` : `${calls} call${calls === 1 ? '' : 's'}${tools.length ? `, ${tools.join('+')}` : ''}${models.length ? `, ${[...new Set(models)].join('+')}` : ''}` })
    details.push({ id: c.id, theme: c.theme, expected: { mistake: c.mistake, better: c.better, reason: c.reason }, score: s, error, models, calls, tools, shown, answer })
    console.log(`run ${run} ${String(index + 1).padStart(2)}/${cases.length} ${c.id}: ${s ? `move ${s.move ? 'yes' : 'no'}, better ${s.better ? 'yes' : 'no'}, reason ${s.reason ? 'yes' : 'no'}` : `error: ${error}`}`)
  }

  const summary = table(rows)
  const byModel = perModel(rows)
  runs.push({ run, summary, byModel, requests: requests - before, cases: details })
  console.log(`\n=== Run ${run} of ${repeat} ===\n${summary}\n${byModel}\nModel requests in this run: ${requests - before}`)
  }

  const label = process.env.EVAL_LABEL || 'run'
  save(`${label}.json`, { label, at: new Date().toISOString(), model: pinned, requests, runs })
  console.log(`\nTotals:\n${runs.map(r => `  run ${r.run}: ${r.summary.split('\n').at(-1)}`).join('\n')}\nModel requests: ${requests}. Answers in eval/coach/results/${label}.json`)
})

/** "All three" per model, for runs where answers came from more than one model. */
function perModel(rows: Array<{ score: Score | null; model?: string }>): string {
  const by = new Map<string, { n: number; all: number }>()
  for (const r of rows) if (r.score) { const m = by.get(r.model ?? '?') ?? { n: 0, all: 0 }; m.n++; if (r.score.move && r.score.better && r.score.reason) m.all++; by.set(r.model ?? '?', m) }
  return `By model (all three right): ${[...by].map(([model, m]) => `${model} ${m.all}/${m.n}`).join(', ')}`
}
