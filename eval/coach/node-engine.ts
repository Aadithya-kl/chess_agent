/**
 * Stockfish for the coach evaluation, in Node. The app runs the engine in a Web Worker
 * (`new Worker('/stockfish/stockfish-19-lite-single.js')`); here the same engine build from the `stockfish` npm package
 * runs as a child process speaking UCI over stdin/stdout, behind a minimal `Worker` global. So the app's own engine
 * wrapper, review and coach tools run unchanged.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const children = new Set<ChildProcessWithoutNullStreams>()

class NodeWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror: ((event: unknown) => void) | null = null
  private child: ChildProcessWithoutNullStreams
  constructor() {
    const { findEngine } = require('stockfish') as { findEngine: (type: string) => string }
    this.child = spawn(process.execPath, [findEngine('lite-single')], { stdio: 'pipe' })
    children.add(this.child)
    let buffer = ''
    this.child.stdout.on('data', chunk => {
      buffer += String(chunk)
      const lines = buffer.split(/\r?\n/)
      buffer = lines.pop() ?? ''
      for (const line of lines) if (line.trim()) this.onmessage?.({ data: line.trim() })
    })
    this.child.on('error', error => this.onerror?.(error))
  }
  postMessage(message: string) { this.child.stdin.write(`${message}\n`) }
  terminate() { this.child.kill(); children.delete(this.child) }
}

export function installNodeWorker() {
  ;(globalThis as unknown as { Worker: unknown }).Worker = NodeWorker
}
export function stopEngines() { for (const child of children) child.kill(); children.clear() }
