export type UciScore = { cp?: number; mate?: number; bound?: 'lower' | 'upper' }
export type ParsedUciMove = { from: string; to: string; promotion?: string }
export function parseBestMove(line: string) { const match = line.match(/^bestmove\s+([a-h][1-8][a-h][1-8][qrbn]?)/); return match?.[1] ?? null }
/** True for any `bestmove` line, including `bestmove (none)` (no legal moves). */
export function isBestMoveLine(line: string) { return /^bestmove(\s|$)/.test(line) }
export function parseInfoScore(line: string): UciScore | null {
  const bound = /\b(lowerbound|upperbound)\b/.exec(line)?.[1]
  const flag = bound ? { bound: bound === 'lowerbound' ? 'lower' as const : 'upper' as const } : {}
  const mate = line.match(/\bscore\s+mate\s+(-?\d+)/); if (mate) return { mate: Number(mate[1]), ...flag }
  const cp = line.match(/\bscore\s+cp\s+(-?\d+)/); return cp ? { cp: Number(cp[1]), ...flag } : null
}
/** Principal variation of an `info ... pv e2e4 e7e5` line (UCI long algebraic moves). */
export function parseInfoPv(line: string): string[] {
  const match = line.match(/\bpv\s+((?:[a-h][1-8][a-h][1-8][qrbn]?\s*)+)/)
  return match ? match[1].trim().split(/\s+/) : []
}
export function parseInfoDepth(line: string): number { const match = line.match(/\bdepth\s+(\d+)/); return match ? Number(match[1]) : 0 }
export function uciToMove(uci: string): ParsedUciMove { return { from: uci.slice(0, 2), to: uci.slice(2, 4), ...(uci[4] ? { promotion: uci[4] } : {}) } }
export function isUciMoveLegal(game: { moves: (options: { verbose: true }) => Array<{ from: string; to: string; promotion?: string }> }, uci: string) { const parsed = uciToMove(uci); return game.moves({ verbose: true }).some(move => move.from === parsed.from && move.to === parsed.to && (move.promotion ?? undefined) === parsed.promotion) }
