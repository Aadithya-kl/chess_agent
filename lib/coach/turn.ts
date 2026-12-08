/**
 * One turn of the coach: the player asks, the model either answers or asks for tools, the tools run and their
 * results go back, until there is an answer. The model call and the tools are passed in, so this loop is the same
 * in the app (lib/coach/agent.ts: the /api/coach route and the real engine) and in tests (fakes).
 */
import type { CoachMessage, ToolCall } from './protocol'

export type AssistantMessage = Extract<CoachMessage, { role: 'assistant' }>
export type TurnDeps = {
  /** One model call. `final` means the model must answer without tools. */
  callModel: (messages: CoachMessage[], final: boolean) => Promise<AssistantMessage>
  /** The tool's result for the model. With `final`, the tool also carried the answer for the player: the turn ends there, without another model call. */
  runTool: (call: ToolCall) => Promise<string | { result: string; final?: string }>
  /** Called with every message added to the conversation, as it happens. */
  onMessage?: (message: CoachMessage) => void
  onToolStart?: (call: ToolCall) => void
  isStale?: () => boolean
}

/** Model calls per turn. The last one is made without tools, so a turn always ends in an answer. */
export const MAX_STEPS = 6

export class StaleTurn extends Error { constructor() { super('The conversation moved on') } }

/** Runs the turn and returns the messages it added (tool calls, tool results, the answer). `history` ends with the question. */
export async function runTurn(history: CoachMessage[], deps: TurnDeps, maxSteps = MAX_STEPS): Promise<CoachMessage[]> {
  const added: CoachMessage[] = []
  const push = (message: CoachMessage) => { added.push(message); deps.onMessage?.(message) }
  const stale = () => { if (deps.isStale?.()) throw new StaleTurn() }
  for (let step = 1; step <= maxSteps; step++) {
    const final = step === maxSteps
    const reply = await deps.callModel([...history, ...added], final)
    stale()
    const calls = final ? [] : reply.tool_calls ?? []
    if (!calls.length) {
      push({ role: 'assistant', content: reply.content?.trim() || 'I could not put an answer together for that. Try asking it another way.' })
      return added
    }
    push({ role: 'assistant', content: reply.content ?? null, tool_calls: calls })
    // One at a time: the engine searches one position at a time, and a second search would cancel the first.
    let closing: string | undefined
    for (const call of calls) {
      deps.onToolStart?.(call)
      let result: string
      try { const out = await deps.runTool(call); result = typeof out === 'string' ? out : out.result; if (typeof out !== 'string' && out.final?.trim()) closing = out.final.trim() }
      catch (error) { result = `The tool failed: ${error instanceof Error ? error.message : 'unknown error'}.` }
      stale()
      push({ role: 'tool', tool_call_id: call.id, content: result })
    }
    if (closing) { push({ role: 'assistant', content: closing }); return added }
  }
  return added
}

/**
 * Keep a long conversation inside the request limits: drop the oldest whole turns (a question with its tool calls
 * and answer) so no tool result is ever sent without the call it belongs to.
 */
export function trimHistory(messages: CoachMessage[], maxMessages = 40, maxChars = 60_000): CoachMessage[] {
  const size = (list: CoachMessage[]) => list.reduce((sum, m) => sum + (m.content?.length ?? 0) + ('tool_calls' in m && m.tool_calls ? JSON.stringify(m.tool_calls).length : 0), 0)
  let kept = messages
  while (kept.length > maxMessages || size(kept) > maxChars) {
    const next = kept.findIndex((m, i) => i > 0 && m.role === 'user')
    if (next < 0) break
    kept = kept.slice(next)
  }
  return kept
}
