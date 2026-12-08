/**
 * The coach evaluation's moving parts: replay a case, review it with the app's own engine code, run one coach turn
 * through the app's own route, and score the answer. Used by validate.eval.ts (engine only) and run.eval.ts (with the model).
 */
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Chess, type Move } from 'chess.js'
import { outcome } from '@/lib/game/rules'
import { analyzeGame, analyzePosition } from '@/lib/review/analyzer'
import { reviewGame, type PositionEval, type Review } from '@/lib/review/review'
import type { EngineLine } from '@/lib/engine/stockfish-engine'
import type { EvalCase } from './cases'

export const DIR = fileURLToPath(new URL('./', import.meta.url))
export const CACHE = `${DIR}.cache/`
export const RESULTS = `${DIR}results/`

/** The game of a case as the app holds it: start FEN and verbose moves. Throws on an illegal move. */
export function replay(c: EvalCase): { startFen: string; history: Move[]; result: string | null } {
  const game = new Chess(c.fen)
  const startFen = game.fen()
  for (const san of c.moves.split(/\s+/).filter(Boolean)) {
    try { game.move(san) } catch { throw new Error(`${c.id}: illegal move ${san} after ${game.history().join(' ')}`) }
  }
  return { startFen, history: game.history({ verbose: true }), result: outcome(game) }
}

/** Review of a case, cached on disk so every run scores the coach on the same review. */
export async function reviewCase(c: EvalCase): Promise<{ startFen: string; history: Move[]; result: string | null; review: Review; evals: PositionEval[] }> {
  const game = replay(c)
  mkdirSync(CACHE, { recursive: true })
  const file = `${CACHE}${c.id}.json`
  let evals: PositionEval[] | null = null
  if (existsSync(file)) {
    const saved = JSON.parse(readFileSync(file, 'utf8')) as { moves: string; fen?: string; evals: PositionEval[] }
    if (saved.moves === c.moves && saved.fen === c.fen) evals = saved.evals
  }
  if (!evals) {
    evals = await analyzeGame(game.startFen, game.history, () => {}, () => false)
    writeFileSync(file, JSON.stringify({ moves: c.moves, fen: c.fen, evals }))
  }
  const review = reviewGame(game.history, evals, c.fen ? game.startFen : undefined)
  return { ...game, review, evals }
}

/** Engine lines per FEN, cached on disk: repeat runs ask Stockfish nothing new, so before/after runs see the same lines. */
const linesFile = () => `${CACHE}lines.json`
let lineCache: Record<string, EngineLine[]> | null = null
export async function cachedLines(fen: string, count: number): Promise<EngineLine[]> {
  lineCache ??= existsSync(linesFile()) ? JSON.parse(readFileSync(linesFile(), 'utf8')) : {}
  const key = `${count}|${fen}`
  if (lineCache![key]) return lineCache![key]
  const found = await analyzePosition(fen, count)
  if (found.length) { lineCache![key] = found; mkdirSync(CACHE, { recursive: true }); writeFileSync(linesFile(), JSON.stringify(lineCache)) }
  return found
}

/** The keys from .env.local, put into this process only. Values are never printed. */
export function loadKeys(): string[] {
  const file = process.env.EVAL_ENV_FILE || `${DIR}../../.env.local`
  if (!existsSync(file)) return []
  const wanted = ['GEMINI_API_KEY', 'GROQ_API_KEY', 'COACH_API_KEY', 'COACH_BASE_URL', 'COACH_MODEL', 'GEMINI_MODEL', 'GROQ_MODEL']
  const found: string[] = []
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(line)
    if (!m || !wanted.includes(m[1])) continue
    process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2')
    found.push(m[1])
  }
  return found
}

export const plain = (san: string) => san.replace(/[+#!?]/g, '')
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** Does the text name this move? "Nxg5", "7. Nxg5", "Nxg5+" all count; "Qg4" does not count as "g4". */
export function names(text: string, san: string): boolean {
  return new RegExp(`(^|[^A-Za-z0-9])${escape(plain(san))}(?![A-Za-z0-9=])`).test(text)
}

export type Score = { move: boolean; better: boolean; reason: boolean }
export function score(c: EvalCase, accepted: string[], coaching: { answer: string; intros: string[]; firstShown: string[] }): Score {
  const text = [coaching.answer, ...coaching.intros].join('\n')
  const goodMoves = [...new Set([...accepted, ...c.better].map(plain))]
  return {
    move: names(coaching.answer, c.mistake.san),
    better: goodMoves.some(m => names(coaching.answer, m)) || coaching.firstShown.some(m => goodMoves.includes(plain(m))),
    reason: c.keywords.every(group => group.some(word => text.toLowerCase().includes(word.toLowerCase()))),
  }
}

export function table(rows: Array<{ id: string; theme: string; score: Score | null; note?: string }>): string {
  const mark = (b: boolean | undefined) => (b === undefined ? ' - ' : b ? ' ✓ ' : ' ✗ ')
  const out = [`${'case'.padEnd(24)} ${'theme'.padEnd(18)} move better reason  note`]
  for (const r of rows) out.push(`${r.id.padEnd(24)} ${r.theme.padEnd(18)} ${mark(r.score?.move)}  ${mark(r.score?.better)}  ${mark(r.score?.reason)}   ${r.note ?? ''}`)
  const scored = rows.filter(r => r.score)
  const n = (k: keyof Score) => scored.filter(r => r.score![k]).length
  out.push('', `Scored ${scored.length} of ${rows.length}.  Move ${n('move')}/${scored.length}  Better ${n('better')}/${scored.length}  Reason ${n('reason')}/${scored.length}  All three ${scored.filter(r => r.score!.move && r.score!.better && r.score!.reason).length}/${scored.length}`)
  return out.join('\n')
}

export function save(name: string, data: unknown) { mkdirSync(RESULTS, { recursive: true }); writeFileSync(`${RESULTS}${name}`, `${JSON.stringify(data, null, 2)}\n`) }
