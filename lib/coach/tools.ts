/**
 * The coach's tools, run in the browser: the positions come from the game on the board and the engine is the
 * Stockfish worker the review already uses. Each tool returns text for the model to read (lib/coach/protocol.ts
 * describes the tools to the model). Mistakes in the arguments come back as text too, so the model can correct itself.
 */
import { Chess, type Move } from 'chess.js'
import type { EngineLine } from '@/lib/engine/stockfish-engine'
import { describePosition, lineIdeas, lineSans, lineToSan, materialBalance, playLine, scoreText } from './position'

export type ToolGame = { startFen: string; history: Move[] }
export type Analyze = (fen: string, lines: number) => Promise<EngineLine[]>
/** What the tools need from the app: the engine, the board and the coach's memory. */
export type ToolHost = {
  analyze: Analyze
  /** Put a line on the board (lib/coach/demo.ts). False when it could not be shown. */
  show?: (demo: { title: string; basePly: number; line: string[]; intro?: string; says?: Array<string | undefined> }) => boolean
  /** Keep an observation about the player for later games (lib/coach/memory.ts). */
  remember?: (text: string) => void
  /** Positions the engine has looked at in this turn, with its lines (as SAN). A lesson must start from one of them. */
  analyzed?: Map<string, string[][]>
}
type Resolved = { fen: string; title: string; basePly: number; played: string[]; move: string } | { error: string }

/** The FEN a tool call points at: before or after a ply of the game, then an optional what-if line. */
export function resolvePosition(game: ToolGame, args: Record<string, unknown>): Resolved {
  const total = game.history.length
  const ply = Number(args.ply)
  if (!Number.isInteger(ply) || ply < 0 || ply > total) return { error: `ply must be a whole number from 0 to ${total} (this game has ${total} plies).` }
  const when = args.when === 'after' ? 'after' : 'before'
  if (when === 'before' && ply === 0) return { error: 'There is no move at ply 0. Use ply 0 with when="after" for the starting position, or ply 1 with when="before".' }
  const count = when === 'before' ? ply - 1 : ply
  const board = new Chess(game.startFen)
  for (const move of game.history.slice(0, count)) board.move(move.san)
  const move = ply > 0 ? game.history[ply - 1] : null
  const name = move ? `${Math.ceil(ply / 2)}${move.color === 'w' ? '.' : '...'} ${move.san}` : ''
  let title = ply === 0 ? 'Starting position' : `Position ${when} ${name} (ply ${ply})`
  let fen = board.fen()
  let whatIf: string[] = []
  const line = Array.isArray(args.line) ? args.line.map(String).filter(s => s.trim()) : typeof args.line === 'string' && args.line.trim() ? args.line.trim().split(/\s+/) : []
  if (line.length) {
    const played = playLine(fen, line.slice(0, 12))
    if (!played.ok) return { error: `${title}: ${played.error}` }
    fen = played.fen
    whatIf = played.played
    title += `, then the what-if ${played.played.join(' ')}`
  }
  return { fen, title, basePly: count, played: whatIf, move: name }
}

/** The material count once a line has been played out: what the line wins or loses, in plain numbers. */
function materialAfter(fen: string, pv: string[]): string {
  const played = playLine(fen, pv.slice(0, 8))
  return played.ok ? materialBalance(played.fen) : 'unknown'
}

function engineReport(fen: string, lines: EngineLine[]): string {
  const turn = new Chess(fen).turn()
  if (!lines.length) return 'The engine returned nothing for this position.'
  return [`Stockfish, best move first (evaluations from White's point of view: + is good for White, - for Black). Material now: ${materialBalance(fen)}.`,
    ...lines.map((line, i) => {
      const ideas = lineIdeas(fen, line.pv, 4)
      return `${i + 1}. ${scoreText(line.score, turn)}: ${lineToSan(fen, line.pv)}   [material after this line: ${materialAfter(fen, line.pv)}]${ideas.length ? `\n   Ideas along this line: ${ideas.join(' ')}` : ''}`
    })].join('\n')
}

const plain = (san: string) => san.replace(/[+#!?]/g, '')

/** Ask the engine about a position and remember its lines for this turn. Empty when the engine is unavailable. */
async function analyse(host: ToolHost, fen: string): Promise<EngineLine[]> {
  let lines: EngineLine[] = []
  try { lines = (await host.analyze(fen, 3)) ?? [] } catch { lines = [] }
  if (lines.length) host.analyzed?.set(fen, lines.map(line => lineSans(fen, line.pv)))
  return lines
}

export const TOOL_NAMES = ['look_at_position', 'engine_analysis', 'show_on_board', 'remember_about_player'] as const
export type ToolName = typeof TOOL_NAMES[number]

/** A few words on what the coach is doing, for the "thinking" line in the Coach tab. */
export function toolActivity(game: ToolGame, name: string, args: Record<string, unknown>): string {
  const move = game.history[Number(args.ply) - 1]
  const where = move ? `${Math.ceil(Number(args.ply) / 2)}${move.color === 'w' ? '.' : '…'} ${move.san}` : 'the position'
  const whatIf = Array.isArray(args.line) && args.line.length ? ` (what if ${args.line.slice(0, 3).join(' ')}${args.line.length > 3 ? '…' : ''})` : ''
  if (name === 'remember_about_player') return 'Making a note about how you play'
  if (name === 'show_on_board') return `Showing ${where} on the board`
  return name === 'engine_analysis' ? `Asking Stockfish about ${where}${whatIf}` : `Looking at ${where}${whatIf}`
}

export async function runTool(game: ToolGame, host: ToolHost, name: string, rawArgs: string): Promise<string> {
  let args: Record<string, unknown>
  try { const parsed = rawArgs.trim() ? JSON.parse(rawArgs) : {}; args = parsed && typeof parsed === 'object' ? parsed : {} } catch { return 'The arguments were not valid JSON. Send {"ply": number, "when": "before" | "after"}.' }
  if (!TOOL_NAMES.includes(name as ToolName)) return `There is no tool called "${name}". Use one of: ${TOOL_NAMES.join(', ')}.`
  if (name === 'remember_about_player') {
    const text = typeof args.note === 'string' ? args.note.trim() : ''
    if (text.length < 8) return 'Send {"note": "one sentence about a habit of this player"}.'
    if (!host.remember) return 'Notes cannot be saved right now.'
    host.remember(text)
    return 'Noted. You will see this note in the player history in later games.'
  }
  // A lesson's moves come as steps, each with the sentence to say as it is played.
  let intro: string | undefined, says: Array<string | undefined> | undefined
  if (name === 'show_on_board') {
    const words = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, 320) : undefined)
    intro = words(args.intro)
    if (Array.isArray(args.steps)) {
      const steps = (args.steps as Array<{ move?: unknown; say?: unknown } | string>).map(s => (typeof s === 'string' ? { move: s, say: undefined } : s)).filter(s => s && typeof s.move === 'string' && s.move.trim().replace(/^\d+\.(\.\.)?\s*/, '')).slice(0, 12)
      args = { ...args, line: steps.map(s => s.move as string) }
      says = steps.map(s => words(s.say))
    }
  }
  let position = resolvePosition(game, args)
  // A lesson whose first move is one of Stockfish's but whose later steps went wrong (a skipped or illegal move) is not
  // thrown away: it is played along the engine's line from that first move instead.
  if ('error' in position && name === 'show_on_board' && Array.isArray(args.line) && args.line.length && host.analyzed) {
    const base = resolvePosition(game, { ply: args.ply, when: args.when })
    const first = plain(String(args.line[0]).replace(/^\d+\.(\.\.)?\s*/, ''))
    const match = 'error' in base ? undefined : host.analyzed.get(base.fen)?.find(line => line[0] && plain(line[0]) === first)
    if (match) { args = { ...args, line: match.slice(0, 4) }; says = undefined; position = resolvePosition(game, args) }
  }
  if ('error' in position) return position.error
  // A lesson teaches the engine's moves, not the model's guess. The position it starts from must have been analysed in
  // this turn (if not, it is analysed now and the result handed back, so the introduction can be written from facts),
  // and its first move must be one of the engine's. A lesson given as one move is played on along the engine's line.
  if (name === 'show_on_board' && position.played.length && host.analyzed) {
    const base = resolvePosition(game, { ply: args.ply, when: args.when })
    if (!('error' in base) && !new Chess(base.fen).isGameOver()) {
      let known = host.analyzed.get(base.fen)
      if (!known) {
        const lines = await analyse(host, base.fen)
        if (lines.length) return `Not shown yet: you had not analysed this position, so here is the analysis. Write the lesson from these facts and call show_on_board again: an intro that says what is really going on here, and steps that follow one of Stockfish's lines (three or four moves).\n${base.title}\nFEN: ${base.fen}\n${describePosition(base.fen)}\n\n${engineReport(base.fen, lines)}`
        known = undefined
      }
      if (known) {
        const first = plain(position.played[0])
        const match = known.find(line => line[0] && plain(line[0]) === first)
        if (!match) return `Not shown: ${position.played[0]} is not one of Stockfish's moves in this position (${known.map(line => line[0]).filter(Boolean).join(', ')}). Teach one of those lines.`
        // Follow the engine's line where the lesson is too short to show anything, or leaves it.
        const agrees = position.played.every((san, i) => match[i] !== undefined && plain(match[i]) === plain(san))
        if ((position.played.length < 3 && match.length > position.played.length) || !agrees) {
          const line = match.slice(0, Math.max(3, Math.min(4, match.length)))
          args = { ...args, line }
          says = undefined
          const longer = resolvePosition(game, args)
          if (!('error' in longer)) position = longer
        }
      }
    }
  }
  const facts = `${position.title}\nFEN: ${position.fen}\n${describePosition(position.fen)}`
  if (name === 'show_on_board') {
    const title = !position.played.length ? position.title.replace(/ \(ply \d+\)/, '') : !position.move ? 'From the start' : args.when === 'after' ? `After ${position.move}` : `Instead of ${position.move}`
    const shown = host.show?.({ title, basePly: position.basePly, line: position.played, ...(intro ? { intro } : {}), ...(says?.some(Boolean) ? { says } : {}) }) ?? false
    if (!shown) return 'The board could not show this just now. Describe the moves in words instead.'
    return `The board is now showing this to the player: ${position.title}${position.played.length ? ', played out move by move' : ''}${intro ? ', after your introduction was spoken to them (the moves themselves play without commentary). In your written answer give the takeaway in one or two sentences' : '. Say in your answer what they are looking at'}. Final position:\n${describePosition(position.fen)}`
  }
  if (name === 'look_at_position') return facts
  if (new Chess(position.fen).isGameOver()) return `${facts}\nThe game is over in this position, so there is nothing for the engine to search.`
  const lines = await analyse(host, position.fen)
  if (!lines.length) return `${facts}\n\nThe engine could not analyse this position just now. Answer from the facts above and the game record, and say the line was not checked.`
  return `${facts}\n\n${engineReport(position.fen, lines)}`
}
