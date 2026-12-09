'use client'
/**
 * The coach in the app: a conversation about the reviewed game. The model is reached through /api/coach (the key
 * stays on the server); its tools run here, against the game on the board, the review's Stockfish worker, the board
 * itself (lib/coach/demo.ts) and what the coach remembers of the player (lib/coach/memory.ts).
 * The loop itself is lib/coach/turn.ts.
 */
import { create } from 'zustand'
import { Chess } from 'chess.js'
import { useGame } from '@/lib/game/store'
import { analyzePosition } from '@/lib/review/analyzer'
import type { EngineLine } from '@/lib/engine/stockfish-engine'
import type { Review } from '@/lib/review/review'
import { naturalMove } from '@/lib/voice/spoken'
import { buildContext, moveFact, moveLabel } from './context'
import { demoFinished, showDemo, useDemo, type Demo } from './demo'
import { whatIfMove } from './whatif'
import { allowedMoves, annotationPlies, annotationTask, checkAnnotations, type Annotation } from './annotate'
import { prepare as prepareVoice, say, stopVoice, useVoice } from './voice'
import { playerHistory, useMemory } from './memory'
import { LIMITS, type CoachError, type CoachMessage, type CoachResponse } from './protocol'
import { resolvePosition, runTool, toolActivity, type ToolGame, type ToolHost } from './tools'
import { runTurn, StaleTurn, trimHistory } from './turn'

type CoachState = {
  /** The game this conversation is about (start position + moves). A different game starts a new conversation. */
  key: string
  messages: CoachMessage[]
  /** Lines the coach put on the board, by the index of the answer they belong to: the answer offers them again. */
  demos: Record<number, Demo[]>
  /** The conversation opened with the coach's own debrief: its first message (the request for it) is not shown. */
  opened: boolean
  status: 'idle' | 'thinking'
  /** What the coach is doing right now ("Asking Stockfish about 12. Nf3"). */
  activity: string | null
  error: string | null
  /** Whether the server has a model key: null until asked. */
  configured: boolean | null
  /** Where each question was asked, by the index of the question in `messages`: the chat labels it, and the label steps the board there. */
  asked: Record<number, { ply: number | null; label: string }>
}

const empty = { key: '', messages: [] as CoachMessage[], demos: {} as Record<number, Demo[]>, opened: false, status: 'idle' as const, activity: null, error: null, asked: {} as CoachState['asked'] }
export const useCoach = create<CoachState>(() => ({ ...empty, configured: null }))

/** What the coach is asked when the Coach tab opens on a freshly reviewed game. The player does not see the request, only the answer. */
export const DEBRIEF_REQUEST = 'Give me your debrief of this game in under 110 words. First the one moment that decided it, with the correction shown on the board. Then how this game fits what you know of my play from the player history (a habit repeating, or something that got better); if this is the first game you have seen of me, skip that. End with the one thing to practise next.'

/** Answers up to this length are spoken as they arrive. */
const SPEAK_UNASKED = 700
let turn = 0

// Engine results are kept for the game being discussed: a position is searched once, however often it comes up.
let engineKey = ''
const engineCache = new Map<string, EngineLine[]>()
async function cachedAnalysis(key: string, fen: string, lines: number, isStale: () => boolean): Promise<EngineLine[]> {
  if (engineKey !== key) { engineKey = key; engineCache.clear() }
  const known = engineCache.get(fen)
  if (known) return known
  const found = await analyzePosition(fen, lines, isStale)
  if (found.length && engineKey === key) engineCache.set(fen, found)
  return found
}

/** The player's moves worth analysing before the model is asked: the two costliest, and the one on the board if it cost something. */
export function movesToPrepare(review: Review, human: 'w' | 'b', viewPly: number | null): number[] {
  const costly = review.moves.filter(m => m.color === human && m.loss > 5).sort((a, b) => b.loss - a.loss).slice(0, 2).map(m => m.ply)
  const viewed = viewPly !== null && viewPly > 0 && (review.moves[viewPly - 1]?.loss ?? 0) > 5 ? [viewPly] : []
  return [...new Set([...viewed, ...costly])].slice(0, 3)
}

/**
 * The positions analysed before the model is asked: the position before each of those moves (what was better), and
 * the position after the costliest one (how it was punished, with the ideas along the engine's line).
 */
export function preparePlan(review: Review, human: 'w' | 'b', viewPly: number | null): Array<{ ply: number; when: 'before' | 'after' }> {
  const plies = movesToPrepare(review, human, viewPly)
  const worst = review.moves.filter(m => m.color === human && m.loss > 5).sort((a, b) => b.loss - a.loss)[0]
  const plan: Array<{ ply: number; when: 'before' | 'after' }> = plies.map(ply => ({ ply, when: 'before' as const }))
  // Nothing to punish when the move ended the game.
  if (worst && worst.ply < review.moves.length) plan.splice(plies.indexOf(worst.ply) + 1, 0, { ply: worst.ply, when: 'after' })
  // The move the player is asking about (walkthrough, chat, Explain): before and after it, first, whatever it cost.
  if (viewPly !== null && viewPly > 0 && viewPly <= review.moves.length) {
    const asked = [{ ply: viewPly, when: 'before' as const }, ...(viewPly < review.moves.length ? [{ ply: viewPly, when: 'after' as const }] : [])]
    return [...asked, ...plan.filter(p => !asked.some(a => a.ply === p.ply && a.when === p.when))].slice(0, 5)
  }
  return plan
}

/**
 * Stockfish on those positions, done here so the model does not spend a request asking for it: with the analysis
 * already in the record, a lesson and its answer fit in one model call. Returns the text for the record.
 * Exported for the coach evaluation (eval/coach), which runs the same preparation outside the browser.
 */
export async function prepare(review: Review, game: ToolGame, host: ToolHost, human: 'w' | 'b', viewPly: number | null): Promise<string[]> {
  const out: string[] = []
  for (const position of preparePlan(review, human, viewPly)) {
    const text = await runTool(game, host, 'engine_analysis', JSON.stringify(position))
    if (text.includes('Stockfish, best move first')) out.push(text)
  }
  return out
}

/**
 * The coach without the model: when every free model is busy, the debrief is put together from the engine review
 * itself. The costliest move, what it did, Stockfish's better line played on the board, and the review's first lesson.
 * Less of a conversation, but the player still gets taught instead of an error.
 */
export function engineDebrief(review: Review, game: ToolGame, human: 'w' | 'b', summary: string, analyzed: Map<string, string[][]>): { text: string; demo: Demo | null } {
  const worst = review.moves.filter(m => m.color === human && m.loss > 5).sort((a, b) => b.loss - a.loss)[0]
  const lesson = review.lessons[human].find(l => l.id !== 'clean')
  const note = 'The AI coach is busy at the moment, so this comes straight from the engine review. Ask again in a minute for more.'
  if (!worst) return { text: [summary, lesson?.detail, note].filter(Boolean).join('\n\n'), demo: null }
  const before = resolvePosition(game, { ply: worst.ply, when: 'before' })
  const lines = 'fen' in before ? analyzed.get(before.fen) : undefined
  const line = (lines?.find(l => l[0] && worst.bestSan && l[0].replace(/[+#]/g, '') === worst.bestSan.replace(/[+#]/g, '')) ?? lines?.[0] ?? (worst.bestSan ? [worst.bestSan] : [])).slice(0, 4)
  const fact = moveFact(game.history, worst.ply)
  const better = line[0] ?? worst.bestSan
  const said = `On move ${Math.ceil(worst.ply / 2)} you played ${naturalMove(worst.san).toLowerCase()}${fact ? `: it ${fact}` : ''}. ${better ? `Stockfish prefers ${naturalMove(better).toLowerCase()}. Watch.` : ''}`
  const text = [`The move that cost most was ${moveLabel(worst)} (${worst.evalBefore} to ${worst.evalAfter})${fact ? `: it ${fact}` : ''}.${better ? ` ${better} was better; it is on the board now.` : ''}`, lesson ? `${lesson.title}. ${lesson.detail}` : '', note].filter(Boolean).join('\n\n')
  return { text, demo: line.length && 'fen' in before ? { title: `Instead of ${moveLabel(worst)}`, basePly: worst.ply - 1, line, intro: said } : null }
}
export const coachGameKey = () => { const g = useGame.getState(); return `${g.startFen}|${g.history.map(m => m.san).join(' ')}` }

export async function checkCoach() {
  if (useCoach.getState().configured !== null) return
  try {
    const res = await fetch('/api/coach')
    const body = res.ok ? await res.json() as { configured?: boolean; voice?: boolean } : {}
    useVoice.setState({ neural: body.voice === true })
    useCoach.setState({ configured: body.configured === true })
  } catch { useCoach.setState({ configured: false }) }
}

export function resetCoach() { turn++; stopVoice(); useCoach.setState({ ...empty }) }

async function callModel(context: string, messages: CoachMessage[], final: boolean, task?: 'annotate') {
  const res = await fetch('/api/coach', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ context, messages, final, ...(task ? { task } : {}) }) })
  const body = await res.json().catch(() => null) as CoachResponse | CoachError | null
  if (!res.ok || !body || 'error' in body) {
    if (body && 'error' in body && body.error === 'not_configured') useCoach.setState({ configured: false })
    throw new Error(body && 'error' in body ? body.detail : 'The coach could not be reached. Try again.')
  }
  return body.message
}

/**
 * The coach speaks first: its debrief of a freshly reviewed game, in the light of the player's earlier games.
 * Asked once per game; reopening the tab shows the saved one again without another model call.
 */
export async function openCoach() {
  const review = useGame.getState().review
  const state = useCoach.getState()
  const key = coachGameKey()
  if (review.status !== 'done' || !review.review || state.status === 'thinking' || state.configured !== true) return
  if (state.key === key && state.messages.length) return
  const saved = useMemory.getState().debrief
  if (saved?.key === key) { useCoach.setState({ ...empty, key, opened: true, messages: [{ role: 'user', content: DEBRIEF_REQUEST }, { role: 'assistant', content: saved.text }] }); return }
  // Too short to say anything about: wait for the player's own question.
  const human = useGame.getState().human
  if (!review.review.moves.some(m => m.color === human && m.loss > 5) && review.review.graded[human] < 4) return
  await askCoach(DEBRIEF_REQUEST, { opening: true })
}

/** The game record's fixed part for the game on the board (the analysed positions are added per request). */
function recordBase(key: string) {
  const game = useGame.getState()
  const opponentName = game.players[game.human === 'w' ? 'black' : 'white']
  return {
    human: game.human, result: game.result, viewPly: game.viewPly,
    opponent: opponentName ? { name: opponentName } : undefined,
    startFen: game.startFen === new Chess().fen() ? undefined : game.startFen,
    history: playerHistory(useMemory.getState(), key),
    moves: game.history,
  }
}

/**
 * The walkthrough's comments from the model: ONE request for the whole game, through the annotate_game tool, for the
 * moves that matter (lib/coach/annotate.ts). Every comment is checked before it is used; the rest keep their
 * rule-based comment. Null when the game changed meanwhile.
 */
export async function annotateGame(): Promise<{ comments: Annotation[]; dropped: string[] } | null> {
  const game = useGame.getState(), review = game.review.review
  if (!review) return null
  const key = coachGameKey()
  const plies = annotationPlies(review, game.human)
  if (!plies.length) return { comments: [], dropped: [] }
  const isStale = () => coachGameKey() !== key
  const host: ToolHost = { analyze: (fen, lines) => cachedAnalysis(key, fen, lines, isStale), analyzed: new Map() }
  const toolGame = { startFen: game.startFen, history: game.history }
  const analysed = await prepare(review, toolGame, host, game.human, null).catch(() => [] as string[])
  if (isStale()) return null
  const context = buildContext({ ...recordBase(key), viewPly: null, analysed }, review).slice(0, LIMITS.context)
  const message = await callModel(context, [{ role: 'user', content: annotationTask(review, game.history, game.human, plies) }], false, 'annotate')
  if (isStale()) return null
  const call = message.tool_calls?.find(c => c.function.name === 'annotate_game')
  let args: unknown = null
  try { args = JSON.parse(call?.function.arguments || 'null') } catch { /* nothing usable */ }
  const { kept, dropped } = checkAnnotations(args, plies, ply => allowedMoves(review, game.history, ply, host.analyzed))
  return { comments: kept, dropped }
}

export async function askCoach(question: string, options: { opening?: boolean; about?: { ply: number | null; label: string } } = {}) {
  const text = options.opening ? question : question.trim().slice(0, LIMITS.question)
  const review = useGame.getState().review
  if (!text || useCoach.getState().status === 'thinking' || review.status !== 'done' || !review.review) return
  const game = useGame.getState()
  const key = coachGameKey()
  if (useCoach.getState().key !== key) useCoach.setState({ ...empty, key, opened: !!options.opening })
  const record = recordBase(key)
  const reviewed = review.review
  const toolGame = { startFen: game.startFen, history: game.history }
  const mine = ++turn
  const isStale = () => mine !== turn || coachGameKey() !== key
  const add = (message: CoachMessage) => { if (!isStale()) useCoach.setState(s => ({ messages: [...s.messages, message] })) }
  // The question carries the position it was asked at, so the model answers about that move and not an earlier topic.
  add({ role: 'user', content: options.about ? `[Asked at ${options.about.label}] ${text}` : text })
  const asked = useCoach.getState().messages.length
  if (options.about && !isStale()) useCoach.setState(s => ({ asked: { ...s.asked, [asked - 1]: options.about! } }))
  // A coach's line on the board: questions about "here" mean that position, so it is analysed and described too.
  const lesson = useDemo.getState()
  const onLine = lesson.demo && lesson.step > 0 ? { ply: lesson.demo.basePly, when: 'after' as const, line: lesson.demo.line.slice(0, lesson.step) } : null
  const shown: Demo[] = []
  const analyzed = new Map<string, string[][]>()
  const host: ToolHost = {
    analyze: (fen, lines) => cachedAnalysis(key, fen, lines, isStale),
    show: demo => { if (isStale() || !showDemo(demo)) return false; shown.push(demo); return true },
    remember: note => useMemory.getState().addNote(note),
    analyzed,
  }
  useCoach.setState({ status: 'thinking', activity: 'Checking your key moves with Stockfish', error: null })
  stopVoice() // a new question interrupts whatever the coach was still saying
  try {
    // Stockfish first, here, so the model can teach and answer in a single request.
    const analysed = await prepare(reviewed, toolGame, host, game.human, game.viewPly).catch(() => [] as string[])
    if (onLine) {
      const text = await runTool(toolGame, host, 'engine_analysis', JSON.stringify(onLine)).catch(() => '')
      if (text.includes('Stockfish, best move first')) analysed.unshift(`ON THE BOARD NOW: the coach's line, not a position of the game: after ply ${onLine.ply} with the moves ${onLine.line.join(' ')}. When the player says "here" or "this position", they mean this one: in tools use ply ${onLine.ply}, when "after", line ${JSON.stringify(onLine.line)}.
${text}`)
    }
    // "What if I had played X here?": X is tested with Stockfish now, from the position asked about, so the answer is one request.
    const from = onLine ?? (game.viewPly !== null && game.viewPly > 0 ? { ply: game.viewPly, when: 'before' as const, line: [] as string[] } : null)
    const fromPosition = from && !options.opening ? resolvePosition(toolGame, from) : null
    const proposed = fromPosition && 'fen' in fromPosition ? whatIfMove(text, fromPosition.fen) : null
    if (from && proposed) {
      const spec = { ...from, line: [...from.line, proposed] }
      const result = await runTool(toolGame, host, 'engine_analysis', JSON.stringify(spec)).catch(() => '')
      if (result.includes('Stockfish, best move first')) analysed.unshift(`WHAT-IF ALREADY ANALYSED (the player asks about ${proposed}; answer from this, no engine_analysis call needed): ${fromPosition && 'title' in fromPosition ? fromPosition.title : ''}, then ${proposed}. In tools: ply ${spec.ply}, when "${spec.when}", line ${JSON.stringify(spec.line)}.
${result}`)
    }
    if (isStale()) throw new StaleTurn()
    const context = buildContext({ ...record, analysed }, reviewed).slice(0, LIMITS.context)
    useCoach.setState({ activity: null })
    const added = await runTurn(trimHistory(useCoach.getState().messages), {
      callModel: (messages, final) => callModel(context, messages, final),
      runTool: async call => {
        const before = shown.length
        const result = await runTool(toolGame, host, call.function.name, call.function.arguments)
        // A lesson that went up and came with its written answer ends the turn: no second request for the answer.
        let answer: unknown
        try { answer = (JSON.parse(call.function.arguments || '{}') as { answer?: unknown }).answer } catch { /* no answer given */ }
        return call.function.name === 'show_on_board' && shown.length > before && typeof answer === 'string' && answer.trim().length >= 20 ? { result, final: answer } : result
      },
      onMessage: add,
      onToolStart: call => { let args = {}; try { args = JSON.parse(call.function.arguments || '{}') } catch { /* shown without detail */ } if (!isStale()) useCoach.setState({ activity: toolActivity(toolGame, call.function.name, args) }) },
      isStale,
    })
    if (!isStale()) {
      if (shown.length) useCoach.setState(s => ({ demos: { ...s.demos, [s.messages.length - 1]: shown.filter(d => d.line.length) } }))
      const answer = added.at(-1)
      if (options.opening && answer?.role === 'assistant' && answer.content) useMemory.getState().setDebrief(key, answer.content)
      // The coach says its answer too, once the lesson on the board (if any) has been played through.
      const words = answer?.role === 'assistant' ? answer.content : null
      // A long walkthrough is not read out unasked (Read aloud does it): free speech tiers allow only a few requests a minute.
      // Its audio is fetched while the lesson is still playing, so the answer follows without a pause.
      if (words && words.length <= SPEAK_UNASKED) prepareVoice(words)
      if (words && words.length <= SPEAK_UNASKED) void demoFinished().then(() => { if (!isStale() && mine === turn) void say(words) })
    }
  } catch (error) {
    // Drop the half-finished turn (a tool call without its result would break the next request); the question stays.
    // A failed opening debrief leaves nothing behind: the player just sees the empty tab and can ask.
    if (!(error instanceof StaleTurn) && !isStale()) {
      if (options.opening && asked === 1) {
        // The model could not be reached for the debrief: the engine review still can teach (not saved, so the real one is asked for next time).
        const local = engineDebrief(reviewed, toolGame, game.human, review.summary, analyzed)
        const shownLocal = local.demo && showDemo(local.demo) ? [local.demo] : []
        useCoach.setState(s => ({ messages: [...s.messages.slice(0, asked), { role: 'assistant', content: local.text }], demos: shownLocal.length ? { ...s.demos, [asked]: shownLocal } : s.demos, error: null }))
      } else useCoach.setState(s => ({ messages: s.messages.slice(0, asked), error: error instanceof Error ? error.message : 'The coach could not be reached. Try again.' }))
    }
  } finally {
    if (mine === turn) useCoach.setState({ status: 'idle', activity: null })
  }
}
