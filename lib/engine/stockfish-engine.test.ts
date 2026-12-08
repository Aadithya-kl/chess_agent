import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Chess } from 'chess.js'
import { isAbortError, StockfishEngine, type WorkerLike } from './stockfish-engine'
import { isUciMoveLegal } from './uci'

const START = new Chess().fen()
const AFTER_E4 = (() => { const g = new Chess(); g.move('e4'); return g.fen() })()
const firstLegal = (fen: string) => { const m = new Chess(fen).moves({ verbose: true })[0]; return m.from + m.to + (m.promotion ?? '') }

/**
 * Fake Stockfish worker modelling the protocol probed against the real build:
 *  - one bestmove per `go`; commands issued while searching are queued (run after the search ends);
 *  - `stop` is out-of-band: the running search ends and its bestmove (for the OLD position) arrives ~1 ms later;
 *  - `stop` while idle does nothing.
 */
class FakeStockfish implements WorkerLike {
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror: ((event: unknown) => void) | null = null
  log: Array<{ at: number; cmd: string }> = []
  terminated = false
  ignoreStop = false
  private fen = ''
  private running: { fen: string; timer: ReturnType<typeof setTimeout> } | null = null
  private backlog: string[] = []
  constructor(private searchMs = 100) {}
  private emit(line: string, delay = 1) { setTimeout(() => { if (!this.terminated) this.onmessage?.({ data: line }) }, delay) }
  postMessage(cmd: string) {
    this.log.push({ at: Date.now(), cmd })
    if (cmd === 'uci') { this.emit('uciok'); return }
    if (cmd === 'isready') { this.emit('readyok'); return }
    if (cmd === 'stop') { if (this.running && !this.ignoreStop) this.finish(); return }
    if (this.running) { this.backlog.push(cmd); return }
    this.exec(cmd)
  }
  private exec(cmd: string) {
    if (cmd.startsWith('position fen ')) this.fen = cmd.slice('position fen '.length)
    else if (cmd.startsWith('go')) this.running = { fen: this.fen, timer: setTimeout(() => this.finish(), this.searchMs) }
  }
  private finish() {
    const run = this.running!; this.running = null; clearTimeout(run.timer)
    const move = firstLegal(run.fen)
    this.emit(`info depth 9 score cp 31 pv ${move}`, 0)
    this.emit(`bestmove ${move}`)
    while (this.backlog.length && !this.running) this.exec(this.backlog.shift()!)
  }
  terminate() { this.terminated = true; if (this.running) clearTimeout(this.running.timer) }
  sent(prefix: string) { return this.log.filter(entry => entry.cmd.startsWith(prefix)) }
}

let workers: FakeStockfish[]
const make = (searchMs = 100) => new StockfishEngine(() => { const worker = new FakeStockfish(searchMs); workers.push(worker); return worker }, 500, 1000)
const settle = (ms: number) => vi.advanceTimersByTimeAsync(ms)
/** init() is timer-driven in the fake worker, so advance the clock while it boots. */
const boot = async (engine: StockfishEngine) => { const ready = engine.init(); await settle(5); await ready }

beforeEach(() => { vi.useFakeTimers(); workers = [] })
afterEach(() => { vi.useRealTimers() })

describe('StockfishEngine request serialization (regression: stale bestmove resolved the next search)', () => {
  it('a move search started while an analysis runs resolves with ITS move, never the stale analysis move', async () => {
    const engine = make(); await boot(engine)
    const analysis = engine.getBestMove(START, { delayMs: 0, analysis: true }); analysis.catch(() => {})
    await settle(10) // analysis `go` is now running inside the worker
    const reply = engine.getBestMove(AFTER_E4, { delayMs: 0 })
    await settle(500)
    const move = await reply
    expect(isUciMoveLegal(new Chess(AFTER_E4), move)).toBe(true)
    expect(move).toBe(firstLegal(AFTER_E4))
    expect(isUciMoveLegal(new Chess(START), move)).toBe(false) // it is NOT the stale white move
    await expect(analysis).rejects.toSatisfy(isAbortError)
  })

  it('never has two searches outstanding: the next position/go is sent only after the stale bestmove is consumed', async () => {
    const engine = make(); await boot(engine)
    void engine.getBestMove(START, { delayMs: 0, analysis: true }).catch(() => {})
    await settle(10)
    const reply = engine.getBestMove(AFTER_E4, { delayMs: 0 }); await settle(500); await reply
    const worker = workers[0]
    const stopAt = worker.sent('stop')[0].at
    const secondPosition = worker.sent('position fen').find(entry => entry.cmd.endsWith(AFTER_E4))!
    expect(secondPosition.at).toBeGreaterThan(stopAt) // waited for the engine to drain the aborted search
    expect(worker.sent('go')).toHaveLength(2)
  })

  it('an analysis never disturbs a move search that is already running', async () => {
    const engine = make(); await boot(engine)
    const reply = engine.getBestMove(AFTER_E4, { delayMs: 0 })
    await settle(10)
    const analysis = engine.getBestMove(AFTER_E4, { delayMs: 0, analysis: true })
    await settle(600)
    expect(await reply).toBe(firstLegal(AFTER_E4))
    expect(await analysis).toBe(firstLegal(AFTER_E4))
    expect(workers[0].sent('stop')).toHaveLength(0)
  })

  it('stop() (undo / restart / resign) rejects everything and the stale bestmove cannot resolve the next search', async () => {
    const engine = make(); await boot(engine)
    const first = engine.getBestMove(AFTER_E4, { delayMs: 0 }); first.catch(() => {})
    await settle(10)
    engine.stop()
    await expect(first).rejects.toSatisfy(isAbortError)
    const second = engine.getBestMove(START, { delayMs: 0 })
    await settle(500)
    expect(await second).toBe(firstLegal(START))
  })

  it('drops a stale request before it ever reaches the engine', async () => {
    const engine = make(); await boot(engine)
    let stale = false
    const reply = engine.getBestMove(AFTER_E4, { delayMs: 0 }); reply.catch(() => {})
    await settle(10)
    const queued = engine.getBestMove(AFTER_E4, { delayMs: 0, analysis: true, isStale: () => stale }); queued.catch(() => {})
    stale = true
    await settle(600)
    await reply
    await expect(queued).rejects.toSatisfy(isAbortError)
    expect(workers[0].sent('go')).toHaveLength(1)
  })

  it('plays at the chosen level but analyses at full strength', async () => {
    const engine = make(); await boot(engine); engine.setLevel(3)
    const a = engine.getBestMove(START, { delayMs: 0 }); await settle(300); await a
    const b = engine.getBestMove(START, { delayMs: 0, analysis: true }); await settle(300); await b
    const options = workers[0].log.map(entry => entry.cmd).filter(cmd => cmd.startsWith('setoption'))
    expect(options).toEqual([
      'setoption name Skill Level value 3', 'setoption name UCI_LimitStrength value true', `setoption name UCI_Elo value ${1320 + 3 * 80}`,
      // Analysis must also lift the Skill Level, or hints after a weak bot move come from a weakened engine.
      'setoption name UCI_LimitStrength value false', 'setoption name Skill Level value 20',
    ])
    expect(workers[0].sent('go')[0].cmd).toBe('go depth 10')
  })

  it('holds the engine reply for at least delayMs (natural thinking pause)', async () => {
    const engine = make(20); await boot(engine)
    let done = false
    const reply = engine.getBestMove(START, { delayMs: 800 }).then(move => { done = true; return move })
    await settle(500); expect(done).toBe(false)
    await settle(400); expect(await reply).toBe(firstLegal(START))
  })

  it('publishes scores tagged with the searched position', async () => {
    const engine = make(20); await boot(engine)
    const seen: Array<{ cp?: number; fen: string; kind: string }> = []
    engine.onScore((score, meta) => seen.push({ cp: score.cp, ...meta }))
    const reply = engine.getBestMove(AFTER_E4, { delayMs: 0 }); await settle(100); await reply
    expect(seen).toEqual([{ cp: 31, fen: AFTER_E4, kind: 'play' }])
  })
})

describe('StockfishEngine failure handling', () => {
  it('does not cache a failed init: the next call creates a fresh worker and works', async () => {
    let attempt = 0
    const engine = new StockfishEngine(() => {
      attempt++
      const worker = new FakeStockfish(20); workers.push(worker)
      if (attempt === 1) { const post = worker.postMessage.bind(worker); worker.postMessage = cmd => { post(cmd); if (cmd === 'uci') setTimeout(() => worker.onerror?.({}), 0) }; worker.postMessage('noop') }
      return worker
    }, 500, 1000)
    const first = engine.init(); first.catch(() => {})
    await settle(5)
    await expect(first).rejects.toThrow('failed to load')
    const second = engine.init(); await settle(20); await second
    expect(attempt).toBe(2)
  })

  it('times out a worker that never answers and allows a retry', async () => {
    let attempt = 0
    const engine = new StockfishEngine(() => { attempt++; const worker = new FakeStockfish(20); if (attempt === 1) worker.postMessage = () => {}; workers.push(worker); return worker }, 500, 1000)
    const first = engine.init(); first.catch(() => {})
    await settle(1100)
    await expect(first).rejects.toThrow('timed out')
    const second = engine.init(); await settle(20); await second
    expect(attempt).toBe(2)
  })

  it('replaces a wedged worker that never answers `stop`, then serves the queued request', async () => {
    const engine = make(5000); await boot(engine)
    workers[0].ignoreStop = true
    const first = engine.getBestMove(START, { delayMs: 0 }); first.catch(() => {})
    await settle(10)
    const second = engine.getBestMove(AFTER_E4, { delayMs: 0 })
    await settle(10)
    workers[0].terminate()
    await settle(700) // recovery timer (500 ms) fires, new worker is initialised
    await settle(5200)
    expect(workers).toHaveLength(2)
    expect(await second).toBe(firstLegal(AFTER_E4))
  })

  it('rejects searches (instead of hanging) when the worker crashes mid-search', async () => {
    const engine = make(5000); await boot(engine)
    const search = engine.getBestMove(START, { delayMs: 0 }); search.catch(() => {})
    await settle(10)
    workers[0].onerror?.({})
    await expect(search).rejects.toThrow('stopped unexpectedly')
  })
})

describe('StockfishEngine MultiPV (regression: the review graded moves with the second line\'s score)', () => {
  it('keeps the first line as the score and the second line as the alternative', async () => {
    class MultiPv extends FakeStockfish {
      postMessage(cmd: string) {
        if (cmd.startsWith('go')) {
          const lines = [
            'info depth 13 seldepth 23 multipv 1 score cp 71 nodes 1 pv c4d5 d8d5',
            'info depth 13 seldepth 22 multipv 2 score cp -37 nodes 1 pv a4a3 a5c4',
            'info depth 14 seldepth 18 multipv 1 score cp 72 nodes 2 pv c4d5 d8d5',
            'info depth 14 seldepth 23 multipv 2 score cp -17 nodes 2 pv c4d3 d5f4',
            'bestmove c4d5 ponder d8d5',
          ]
          lines.forEach((line, i) => setTimeout(() => this.onmessage?.({ data: line }), 2 + i))
          return
        }
        super.postMessage(cmd)
      }
    }
    const engine = new StockfishEngine(() => new MultiPv(), 500, 1000); await boot(engine)
    const result = engine.search({ fen: START, kind: 'analysis', go: 'go depth 14', fullStrength: true, multipv: 2 })
    await settle(50)
    const r = await result
    expect(r.bestMove).toBe('c4d5')
    expect(r.score).toEqual({ cp: 72 })
    expect(r.second).toEqual({ cp: -17 })
    expect(r.secondMove).toBe('c4d3')
  })
})
