import { Chess } from 'chess.js'
import type { UciScore } from './uci'

/** Which position/kind of search produced a score. Lets consumers ignore scores for stale positions. */
export type ScoreMeta = { fen: string; kind: 'play' | 'analysis' }
export type GetBestMoveOptions = { delayMs: number; analysis?: boolean; isStale?: () => boolean }

export interface EngineAdapter {
  init(): Promise<void>
  setLevel(level: number): void
  getBestMove(fen: string, opts: GetBestMoveOptions): Promise<string>
  stop(): void
  dispose(): void
  onScore?(listener: (score: UciScore, meta: ScoreMeta) => void): () => void
  /** A bot move at a given strength: search depth, Stockfish Skill Level (0-20) and/or an Elo limit. */
  play?(fen: string, opts: PlayOptions): Promise<string>
}
export type PlayOptions = { depth: number; skill?: number; elo?: number; delayMs: number; isStale?: () => boolean }
export class RandomEngine implements EngineAdapter {
  private cancel: (() => void) | null = null
  async init() { /* Random play has no external resources to initialize. */ }
  setLevel(_level: number) { /* Strength levels become active with Stockfish in Phase 4. */ }
  getBestMove(fen: string, opts: GetBestMoveOptions) {
    this.stop()
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.cancel = null
        const moves = new Chess(fen).moves({ verbose: true })
        const move = moves[Math.floor(Math.random() * moves.length)]
        if (!move) { reject(new Error('No legal moves available')); return }
        resolve(move.from + move.to + (move.promotion ?? ''))
      }, opts.delayMs)
      this.cancel = () => { clearTimeout(timer); reject(new DOMException('Search stopped', 'AbortError')) }
    })
  }
  stop() { const cancel = this.cancel; this.cancel = null; cancel?.() }
  dispose() { this.stop() }
}
