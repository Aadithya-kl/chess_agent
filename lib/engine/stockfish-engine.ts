import type { EngineAdapter, GetBestMoveOptions, PlayOptions, ScoreMeta } from './random-engine'
import { isBestMoveLine, parseBestMove, parseInfoDepth, parseInfoPv, parseInfoScore, type UciScore } from './uci'

/**
 * Minimal Worker surface used by the engine (lets tests inject a fake that models the real UCI protocol).
 * Protocol facts, probed against the bundled stockfish-19-lite-single build:
 *  - every `go` produces exactly one `bestmove`, in order;
 *  - `stop` while searching makes the engine emit that search's `bestmove` (for the OLD position) immediately;
 *  - `stop` while idle does nothing;
 *  - a `go` sent while another search runs is queued by the engine, not run concurrently.
 * To make stale results impossible this class never has more than one `go` outstanding: an aborted
 * search is stopped, its trailing `bestmove` is consumed and dropped, and only then is the next `go` sent.
 */
export interface WorkerLike {
  postMessage(message: string): void
  terminate(): void
  onmessage: ((event: { data: unknown }) => void) | null
  onerror: ((event: unknown) => void) | null
}

export type SearchKind = 'play' | 'analysis'
export interface SearchRequest {
  fen: string
  kind: SearchKind
  /** UCI `go` command, e.g. `go depth 12` or `go movetime 1000`. */
  go: string
  /** Analysis wants the engine's true best move: disables UCI_LimitStrength for this search. */
  fullStrength?: boolean
  /** Minimum time before the result is delivered (artificial "thinking" pause for engine moves). */
  holdMs?: number
  /** Checked just before the search starts; a stale request is dropped without ever reaching the engine. */
  isStale?: () => boolean
  /** A bot's own strength (overrides the level): Skill Level 0-20 and an optional Elo limit. */
  strength?: { skill?: number; elo?: number }
  /** Lines to search (MultiPV). Game review asks for 2 to spot "only moves". */
  multipv?: number
}
export interface SearchResult { bestMove: string; score: UciScore | null; pv: string[]; depth: number; /** Score of the second line when multipv ≥ 2 (side to move's view). */ second?: UciScore | null; /** First move of the second line. */ secondMove?: string | null; /** Every searched line, best first (one per MultiPV), each from the side to move's view. */ lines?: EngineLine[] }
export type EngineLine = { score: UciScore; pv: string[] }

interface Pending extends SearchRequest {
  id: number
  resolve: (result: SearchResult) => void
  reject: (error: Error) => void
  requestedAt: number
  score: UciScore | null
  pv: string[]
  depth: number
  second?: UciScore | null
  secondMove?: string | null
  lines: EngineLine[]
  aborted: boolean
  holdTimer?: ReturnType<typeof setTimeout>
}

const abortError = () => new DOMException('Search stopped', 'AbortError')
export const isAbortError = (error: unknown) => error instanceof DOMException && error.name === 'AbortError'
const defaultCreateWorker = (): WorkerLike => new Worker('/stockfish/stockfish-19-lite-single.js') as unknown as WorkerLike

export class StockfishEngine implements EngineAdapter {
  private worker: WorkerLike | null = null
  private ready: Promise<void> | null = null
  private level = 1
  private listeners = new Set<(score: UciScore, meta: ScoreMeta) => void>()
  private queue: Pending[] = []
  /** The search whose `go` has been sent and whose `bestmove` has not arrived yet (may already be aborted). */
  private active: Pending | null = null
  private nextId = 1
  private epoch = 0
  private appliedStrength: string | null = null
  private appliedMultipv = 1
  private recoveryTimer: ReturnType<typeof setTimeout> | undefined

  constructor(private createWorker: () => WorkerLike = defaultCreateWorker, private recoveryMs = 2000, private initTimeoutMs = 8000) {}

  init(): Promise<void> {
    if (this.ready) return this.ready
    const ready = new Promise<void>((resolve, reject) => {
      let worker: WorkerLike
      try { worker = this.createWorker() } catch { reject(new Error('Stockfish is unavailable in this browser')); return }
      this.worker = worker
      let settled = false
      const fail = (error: Error) => { if (settled) return; settled = true; clearTimeout(timeout); this.discardWorker(); reject(error) }
      const timeout = setTimeout(() => fail(new Error('Stockfish initialization timed out')), this.initTimeoutMs)
      worker.onmessage = event => {
        const line = String(event.data)
        if (line === 'uciok') worker.postMessage('isready')
        else if (line === 'readyok' && !settled) { settled = true; clearTimeout(timeout); resolve() }
        else this.handle(line)
      }
      worker.onerror = () => { if (!settled) fail(new Error('Stockfish failed to load')); else this.crash(new Error('Stockfish stopped unexpectedly')) }
      worker.postMessage('uci')
    })
    this.ready = ready
    // A failed init must not be cached: the next call creates a fresh worker.
    ready.catch(() => { if (this.ready === ready) this.ready = null })
    return ready
  }

  setLevel(level: number) { this.level = Math.max(1, Math.min(8, level)) }
  onScore(listener: (score: UciScore, meta: ScoreMeta) => void) { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }

  /** Low-level entry point for every search. Serialized; see class comment. */
  async search(request: SearchRequest): Promise<SearchResult> {
    const epoch = this.epoch
    await this.init()
    if (!this.worker) await this.init() // worker was discarded (crash/restart) while we were waiting
    if (epoch !== this.epoch) throw abortError() // stop() ran while Stockfish was still loading
    return new Promise<SearchResult>((resolve, reject) => {
      const pending: Pending = { ...request, id: this.nextId++, resolve, reject, requestedAt: Date.now(), score: null, pv: [], depth: 0, lines: [], aborted: false }
      // An engine move supersedes everything. An analysis only supersedes analyses of other positions
      // and never disturbs a move search that is already running.
      if (request.kind === 'play') this.abortWhere(() => true)
      else this.abortWhere(other => other.kind === 'analysis' && other.fen !== request.fen)
      this.queue.push(pending)
      this.pump()
    })
  }

  getBestMove(fen: string, opts: GetBestMoveOptions) {
    const analysis = Boolean(opts.analysis)
    return this.search({
      fen,
      kind: analysis ? 'analysis' : 'play',
      go: analysis ? 'go depth 12' : `go depth ${4 + this.level * 2}`,
      fullStrength: analysis,
      holdMs: analysis ? 0 : Math.max(0, opts.delayMs),
      isStale: opts.isStale,
    }).then(result => result.bestMove)
  }

  /** A move at a limited strength (not used by the coach; kept with the engine wrapper). */
  play(fen: string, opts: PlayOptions) {
    const strength = opts.elo ? { elo: Math.max(1320, opts.elo), skill: opts.skill } : { skill: opts.skill ?? 20 }
    return this.search({ fen, kind: 'play', go: `go depth ${opts.depth}`, strength, holdMs: Math.max(0, opts.delayMs), isStale: opts.isStale }).then(result => result.bestMove)
  }

  /** Abort the running search and everything queued. */
  stop() { this.epoch++; this.abortWhere(() => true) }

  dispose() {
    this.stop()
    this.worker?.postMessage('quit')
    this.discardWorker()
  }

  // --- internals -------------------------------------------------------------------------------

  private abortWhere(predicate: (p: Pending) => boolean) {
    for (const pending of [...(this.active ? [this.active] : []), ...this.queue]) if (!pending.aborted && predicate(pending)) this.abort(pending)
  }

  private abort(pending: Pending) {
    pending.aborted = true
    clearTimeout(pending.holdTimer)
    pending.reject(abortError())
    this.queue = this.queue.filter(item => item !== pending)
    if (pending === this.active) {
      this.worker?.postMessage('stop')
      // The trailing bestmove normally arrives within milliseconds. If it never does, the worker is
      // wedged: replace it so later requests do not wait forever.
      clearTimeout(this.recoveryTimer)
      this.recoveryTimer = setTimeout(() => this.restartWorker(), this.recoveryMs)
    }
  }

  private pump() {
    if (this.active || !this.worker) return // wait for the outstanding bestmove first
    while (this.queue.length) {
      const next = this.queue.shift()!
      if (next.aborted) continue
      if (next.isStale?.()) { next.aborted = true; next.reject(abortError()); continue }
      this.start(next)
      return
    }
  }

  private start(pending: Pending) {
    const worker = this.worker!
    const custom = pending.strength
    const strength = pending.fullStrength ? 'full' : custom ? `custom:${custom.skill ?? 20}:${custom.elo ?? 0}` : `limited:${this.level}`
    if (strength !== this.appliedStrength) {
      if (pending.fullStrength) { worker.postMessage('setoption name UCI_LimitStrength value false'); worker.postMessage('setoption name Skill Level value 20') }
      else if (custom) {
        worker.postMessage(`setoption name Skill Level value ${custom.skill ?? 20}`)
        worker.postMessage(`setoption name UCI_LimitStrength value ${custom.elo ? 'true' : 'false'}`)
        if (custom.elo) worker.postMessage(`setoption name UCI_Elo value ${custom.elo}`)
      } else {
        worker.postMessage(`setoption name Skill Level value ${this.level}`)
        worker.postMessage('setoption name UCI_LimitStrength value true')
        worker.postMessage(`setoption name UCI_Elo value ${1320 + this.level * 80}`)
      }
      this.appliedStrength = strength
    }
    const multipv = pending.multipv ?? 1
    if (multipv !== this.appliedMultipv) { worker.postMessage(`setoption name MultiPV value ${multipv}`); this.appliedMultipv = multipv }
    worker.postMessage(`position fen ${pending.fen}`)
    worker.postMessage(pending.go)
    this.active = pending
  }

  private handle(line: string) {
    const active = this.active
    if (!active) return
    if (line.startsWith('info')) {
      const score = parseInfoScore(line)
      const line2 = /\bmultipv\s+(\d+)/.exec(line)
      if (score && !score.bound && !active.aborted) { const pv = parseInfoPv(line); if (pv.length) active.lines[Number(line2?.[1] ?? 1) - 1] = { score, pv } }
      if (score && !active.aborted && line2 && line2[1] !== '1') { if (line2[1] === '2' && !score.bound) { active.second = score; active.secondMove = parseInfoPv(line)[0] ?? null } return }
      if (score && !active.aborted) {
        if (!score.bound) { active.score = score; active.pv = parseInfoPv(line); active.depth = parseInfoDepth(line) }
        this.listeners.forEach(listener => listener(score, { fen: active.fen, kind: active.kind }))
      }
      return
    }
    if (!isBestMoveLine(line)) return
    this.active = null
    clearTimeout(this.recoveryTimer)
    if (!active.aborted) {
      const move = parseBestMove(line)
      if (!move) { active.aborted = true; active.reject(new Error('The engine has no legal move in this position.')) }
      else this.deliver(active, { bestMove: move, score: active.score, pv: active.pv.length ? active.pv : [move], depth: active.depth, second: active.second ?? null, secondMove: active.secondMove ?? null, lines: active.lines.filter(Boolean) })
    }
    this.pump()
  }

  private deliver(pending: Pending, result: SearchResult) {
    const wait = (pending.holdMs ?? 0) - (Date.now() - pending.requestedAt)
    if (wait <= 0) { pending.resolve(result); return }
    pending.holdTimer = setTimeout(() => { if (!pending.aborted) pending.resolve(result) }, wait)
  }

  private restartWorker() {
    this.discardWorker()
    if (!this.queue.length) return
    this.init().then(() => this.pump(), error => this.failQueued(error instanceof Error ? error : new Error('Stockfish unavailable')))
  }

  private crash(error: Error) {
    const active = this.active // discardWorker() clears it
    this.discardWorker()
    if (active && !active.aborted) { active.aborted = true; clearTimeout(active.holdTimer); active.reject(error) }
    this.failQueued(error)
  }

  private failQueued(error: Error) {
    const queued = this.queue; this.queue = []
    for (const pending of queued) if (!pending.aborted) { pending.aborted = true; pending.reject(error) }
  }

  private discardWorker() {
    clearTimeout(this.recoveryTimer)
    const worker = this.worker
    this.worker = null; this.ready = null; this.appliedStrength = null; this.active = null
    if (worker) { worker.onmessage = null; worker.onerror = null; try { worker.terminate() } catch { /* already gone */ } }
  }
}
