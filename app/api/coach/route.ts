/**
 * The coach's server half: one model call per request. The browser runs the agent loop and the chess tools
 * (lib/coach/agent.ts); this route only adds what must stay on the server: the API key, the coach's instructions and
 * the tool definitions. So a visitor can ask the coach about a game, but cannot use this as a general chat proxy
 * with a prompt of their own.
 *
 * Providers speak the OpenAI chat-completions format. Set any of these (see README, "The coach"):
 *   COACH_API_KEY + COACH_BASE_URL + COACH_MODEL   any other OpenAI-compatible service (OpenRouter, AI Gateway, Ollama)
 *   GEMINI_API_KEY               Google AI Studio (free tier) optional GEMINI_MODEL
 *   GROQ_API_KEY                 Groq (free tier)            optional GROQ_MODEL
 * With several set they are tried in that order, model by model, so one allowance running out falls through to the next.
 * Model names change often: without an explicit model the route asks the provider what it serves and picks from that.
 */
import { ANNOTATE_SYSTEM, ANNOTATE_TOOL, COACH_SYSTEM, COACH_TOOLS, LIMITS, type CoachError, type CoachMessage, type CoachRequest, type CoachResponse, type ToolCall } from '@/lib/coach/protocol'
import { crossSite, limiter, visitor } from '@/lib/coach/guard'
import { speechProviders } from '@/lib/coach/speech-server'

export const maxDuration = 60
/** How long to wait once when every model says "too many requests". Tests set it to 0. */
const BUSY_WAIT_MS = process.env.NODE_ENV === 'test' ? 0 : 15_000

type Provider = { name: string; baseUrl: string; key: string; /** Models to use, best first, from the ids the provider lists. */ rank: (ids: string[]) => string[]; fallback: string[] }

const firstOfEach = (patterns: RegExp[]) => (ids: string[]) => [...new Set(patterns.map(p => ids.find(i => p.test(i))).filter((id): id is string => !!id))]
/**
 * Gemini's free models, the light one first. On the free tier the larger Flash models stall for long stretches
 * (no answer in 30 seconds when this was measured) while Flash-Lite answers in about a second, and the coach's facts
 * come from Stockfish, not from the model's own chess. The larger ones are the reserve; GEMINI_MODEL pins one.
 */
export function rankGemini(ids: string[]): string[] {
  const names = ids.map(id => id.replace(/^models\//, ''))
  const newest = (pattern: RegExp) => names.map(id => ({ id, v: Number(pattern.exec(id)?.[1] ?? NaN) })).filter(x => !Number.isNaN(x.v)).sort((a, b) => b.v - a.v)[0]?.id
  const lite = names.includes('gemini-flash-lite-latest') ? 'gemini-flash-lite-latest' : newest(/^gemini-(\d+(?:\.\d+)?)-flash-lite$/)
  return [...new Set([lite, names.includes('gemini-flash-latest') ? 'gemini-flash-latest' : undefined, newest(/^gemini-(\d+(?:\.\d+)?)-flash$/)].filter((id): id is string => !!id))]
}

/**
 * Order matters on free tiers. Gemini comes first: its allowance is counted in requests and takes a whole game record
 * with room to spare. Groq's is about 8,000 tokens a minute per model, which is two coach requests, so it is the
 * reserve, and its models are used in turn because each has its own allowance.
 */
function providers(): Provider[] {
  const env = process.env, list: Provider[] = []
  const only = (model: string | undefined, rank: Provider['rank']): Provider['rank'] => (model ? () => [model] : rank)
  if (env.COACH_API_KEY && env.COACH_BASE_URL) list.push({ name: 'custom', baseUrl: env.COACH_BASE_URL.replace(/\/+$/, ''), key: env.COACH_API_KEY, rank: only(env.COACH_MODEL, ids => ids.slice(0, 1)), fallback: env.COACH_MODEL ? [env.COACH_MODEL] : [] })
  if (env.GEMINI_API_KEY) list.push({ name: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', key: env.GEMINI_API_KEY, rank: only(env.GEMINI_MODEL, rankGemini), fallback: [env.GEMINI_MODEL || 'gemini-flash-latest'] })
  if (env.GROQ_API_KEY) list.push({ name: 'groq', baseUrl: 'https://api.groq.com/openai/v1', key: env.GROQ_API_KEY, rank: only(env.GROQ_MODEL, firstOfEach([/gpt-oss-120b/, /qwen/, /kimi-k2/, /llama.*70b/, /gpt-oss-20b/])), fallback: [env.GROQ_MODEL || 'openai/gpt-oss-120b'] })
  return list
}

const models = new Map<string, { ids: string[]; at: number }>()
async function modelsFor(provider: Provider): Promise<string[]> {
  const named = provider.rank([]) // a model set in the environment needs no lookup
  if (named.length) return named
  const cached = models.get(provider.name)
  if (cached && Date.now() - cached.at < 3_600_000) return cached.ids
  let ids: string[] = []
  try {
    const res = await fetch(`${provider.baseUrl}/models`, { headers: { Authorization: `Bearer ${provider.key}` }, signal: AbortSignal.timeout(8000) })
    if (res.ok) { const body = await res.json() as { data?: Array<{ id?: string }> }; ids = provider.rank((body.data ?? []).map(m => String(m.id ?? '')).filter(Boolean)) }
  } catch { /* fall back below */ }
  if (!ids.length) ids = provider.fallback
  if (ids.length) models.set(provider.name, { ids, at: Date.now() })
  return ids
}

// Best-effort limit per visitor (per server instance): a turn of the coach is up to 6 calls.
const limited = limiter(90)

const fail = (status: number, error: CoachError['error'], detail: string) => Response.json({ error, detail } satisfies CoachError, { status })

/** Only the fields the coach uses reach the provider; anything else in the body is dropped. */
function clean(body: unknown): CoachRequest | string {
  if (!body || typeof body !== 'object') return 'Body must be a JSON object.'
  const { context, messages, final, task } = body as Record<string, unknown>
  if (typeof context !== 'string' || !context.trim() || context.length > LIMITS.context) return 'Missing or oversized game record.'
  if (!Array.isArray(messages) || !messages.length || messages.length > LIMITS.messages) return 'Missing or too many messages.'
  const out: CoachMessage[] = []
  let total = context.length
  for (const raw of messages as Array<Record<string, unknown>>) {
    if (!raw || typeof raw !== 'object') return 'Bad message.'
    const content = raw.content === null || raw.content === undefined ? null : String(raw.content)
    if (content && content.length > LIMITS.messageChars) return 'A message is too long.'
    total += content?.length ?? 0
    if (raw.role === 'user') { if (!content) return 'Empty question.'; out.push({ role: 'user', content }) }
    else if (raw.role === 'tool') { if (typeof raw.tool_call_id !== 'string') return 'Bad tool result.'; out.push({ role: 'tool', tool_call_id: raw.tool_call_id, content: content ?? '' }) }
    else if (raw.role === 'assistant') {
      const toolCalls = Array.isArray(raw.tool_calls) && raw.tool_calls.length ? raw.tool_calls as ToolCall[] : undefined
      if (toolCalls) { const size = JSON.stringify(toolCalls).length; if (toolCalls.length > 8 || size > LIMITS.messageChars) return 'Bad tool calls.'; total += size }
      out.push({ role: 'assistant', content, ...(toolCalls ? { tool_calls: toolCalls } : {}) })
    } else return 'Bad message role.'
  }
  if (total > LIMITS.totalChars) return 'The conversation is too long. Start a new one.'
  if (out[0].role !== 'user') return 'The conversation must start with a question.'
  return { context, messages: out, final: final === true, ...(task === 'annotate' ? { task: 'annotate' as const } : {}) }
}

/**
 * Tool calls travel back to the provider as they came, but a turn can change provider half way (the first one hit its
 * limit). Gemini signs its own tool calls and refuses unsigned ones, so calls made elsewhere get the marker Google
 * documents for history that did not come from Gemini; other providers do not know the field, so it is dropped for them.
 */
const UNSIGNED = 'skip_thought_signature_validator'
export function messagesFor(provider: string, messages: CoachMessage[]): CoachMessage[] {
  return messages.map(m => {
    if (m.role !== 'assistant' || !m.tool_calls) return m
    return { ...m, tool_calls: m.tool_calls.map(call => {
      const { extra_content: extra, ...rest } = call as ToolCall & { extra_content?: { google?: { thought_signature?: string } } }
      if (provider !== 'gemini') return rest as ToolCall
      return (extra?.google?.thought_signature ? call : { ...rest, extra_content: { google: { thought_signature: UNSIGNED } } }) as ToolCall
    }) }
  })
}

type Delta = { content?: unknown; tool_calls?: Array<Partial<ToolCall> & { index?: number; function?: { name?: string; arguments?: string } }> }

/**
 * A streamed reply put back together: text deltas joined, tool calls rebuilt from their pieces (a provider may send a
 * call whole or its arguments bit by bit; fields it adds, such as Gemini's signature, are kept).
 */
export function assemble(deltas: Delta[]): { content: string; toolCalls: ToolCall[] } {
  let content = ''
  const calls: Array<Record<string, unknown> & { function: { name: string; arguments: string } }> = []
  for (const delta of deltas) {
    if (typeof delta.content === 'string') content += delta.content
    for (const piece of delta.tool_calls ?? []) {
      const at = piece.index ?? (piece.id && calls.some(c => c.id === piece.id) ? calls.findIndex(c => c.id === piece.id) : piece.id || !calls.length ? calls.length : calls.length - 1)
      const { function: fn, index: _index, ...rest } = piece
      const call = calls[at] ??= { type: 'function', function: { name: '', arguments: '' } }
      Object.assign(call, rest)
      if (fn?.name) call.function.name = fn.name
      if (fn?.arguments) call.function.arguments += fn.arguments
    }
  }
  return { content, toolCalls: calls.filter(c => c.function.name).map((c, i) => ({ ...c, id: String(c.id ?? `call_${i}`), type: 'function' as const })) }
}

/**
 * One model call, streamed. The stream is not shown to the player; it is how the route tells a model that has not
 * started (overloaded: ask another) from one that is busy writing a long answer (leave it alone). `onStart` fires at
 * the first piece of the reply.
 */
async function callProvider(provider: Provider, model: string, request: CoachRequest, cancel?: AbortSignal, onStart?: () => void): Promise<CoachResponse['message']> {
  const abort = new AbortController()
  cancel?.addEventListener('abort', () => abort.abort(), { once: true })
  // No first word after this long means overloaded; a reply still running after CALL_TIMEOUT_MS is given up on.
  let waiting: ReturnType<typeof setTimeout> | undefined = setTimeout(() => abort.abort(), FIRST_WORD_MS)
  const total = setTimeout(() => abort.abort(), CALL_TIMEOUT_MS)
  const started = () => { if (waiting === undefined) return; clearTimeout(waiting); waiting = undefined; onStart?.() }
  try {
    const res = await fetch(`${provider.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${provider.key}` },
      signal: abort.signal,
      body: JSON.stringify({
        model,
        messages: [{ role: 'system', content: `${COACH_SYSTEM}${request.task === 'annotate' ? `\n\n${ANNOTATE_SYSTEM}` : ''}\n\n=== GAME RECORD ===\n${request.context}` }, ...messagesFor(provider.name, request.messages)],
        ...(request.task === 'annotate' ? { tools: [ANNOTATE_TOOL], tool_choice: 'required' } : request.final ? {} : { tools: COACH_TOOLS, tool_choice: 'auto' }),
        temperature: 0.3,
        // Counted against a tokens-per-minute allowance before a word is written, so no larger than an answer needs
        // (the walkthrough's comments for a whole game need more room than one answer).
        max_tokens: request.task === 'annotate' ? 2000 : 1200,
        stream: true,
      }),
    })
    if (!res.ok) {
      if (res.status === 404) models.delete(provider.name) // the model went away: look the list up again next time
      throw Object.assign(new Error(`${provider.name} (${model}) answered ${res.status}: ${(await res.text()).replace(/\s+/g, ' ').slice(0, 300)}`), { status: res.status })
    }
    const deltas: Delta[] = []
    if ((res.headers.get('content-type') ?? '').includes('json') || !res.body) {
      // Not a stream after all: the whole reply in one piece.
      const data = await res.json() as { choices?: Array<{ message?: Delta }> }
      started()
      const message = data.choices?.[0]?.message
      if (message) deltas.push({ ...message, content: Array.isArray(message.content) ? message.content.map(part => (typeof part === 'string' ? part : String((part as { text?: unknown }).text ?? ''))).join('') : message.content })
    } else {
      const reader = res.body.getReader(), decoder = new TextDecoder()
      let buffer = ''
      for (;;) {
        const { done, value } = await reader.read()
        buffer += decoder.decode(value, { stream: !done })
        const lines = buffer.split('\n')
        buffer = done ? '' : lines.pop() ?? ''
        for (const line of lines) {
          const data = line.startsWith('data:') ? line.slice(5).trim() : ''
          if (!data || data === '[DONE]') continue
          let chunk: { choices?: Array<{ delta?: Delta }>; error?: { message?: string; code?: number } }
          try { chunk = JSON.parse(data) } catch { continue }
          if (chunk.error) throw Object.assign(new Error(`${provider.name} (${model}) failed mid-reply: ${String(chunk.error.message).slice(0, 200)}`), { status: chunk.error.code })
          const delta = chunk.choices?.[0]?.delta
          if (delta) { started(); deltas.push(delta) }
        }
        if (done) break
      }
    }
    const { content, toolCalls: all } = assemble(deltas)
    const toolCalls = !request.final && all.length ? all.slice(0, 4) : undefined
    if (!toolCalls && !content.trim()) throw new Error(`${provider.name} (${model}) returned an empty answer`)
    return { role: 'assistant', content: content.trim() ? content : null, ...(toolCalls ? { tool_calls: toolCalls } : {}) }
  } finally { clearTimeout(waiting); clearTimeout(total) }
}

const CALL_TIMEOUT_MS = 40_000
/** A model that has not begun its reply by now is overloaded. */
const FIRST_WORD_MS = process.env.NODE_ENV === 'test' ? 1_000 : 14_000
/**
 * A healthy model has begun its reply by now. If not, the next model is asked as well and the first answer wins.
 * Generous on purpose: a reply that is a tool call arrives in one piece at the end, so "has not begun" can also mean
 * "is writing a lesson", and asking a second model too early spends a request for nothing.
 */
const HEDGE_MS = process.env.NODE_ENV === 'test' ? 40 : 5_000
// A model that failed is left alone for a while, so the next question does not wait for it again:
// a minute after "too many requests" (allowances are per minute), ten minutes after a timeout or a server error
// (free models get overloaded for a while), as long after a request it rejected outright, and a minute when it
// was simply beaten to the answer by the model asked after it.
const REST_BUSY_MS = 60_000, REST_SLOW_MS = 10 * 60_000, REST_BROKEN_MS = 10 * 60_000, REST_LAGGING_MS = 60_000
const resting = new Map<string, number>()
/** The model that answered last is asked first for a while: what worked a moment ago is the best guess for now. */
let lastWinner: { id: string; at: number } | null = null
const STICKY_MS = 30 * 60_000

type Candidate = { provider: Provider; model: string; id: string }
type Settled = { c: Candidate; message: CoachResponse['message'] } | { c: Candidate; error: unknown }

/**
 * One pass over every provider and its models, healthy ones first. Free models stall without warning, so this does not
 * wait a model out: after HEDGE_MS without an answer the next one is asked too (three at most at once), a failure is
 * replaced at once, and the first answer wins. Returns the answer, or what went wrong.
 */
async function ask(list: Provider[], request: CoachRequest): Promise<{ message: CoachResponse['message']; by: string } | { busy: boolean; errors: string[] }> {
  const errors: string[] = []
  let busy = false
  const candidates: Candidate[] = []
  for (const provider of list) for (const model of (await modelsFor(provider)).slice(0, 3)) candidates.push({ provider, model, id: `${provider.name}:${model}` })
  const awake = candidates.filter(c => (resting.get(c.id) ?? 0) <= Date.now())
  // With every model resting there is nothing to lose by asking again.
  const queue = awake.length ? awake : candidates
  const favourite = lastWinner && Date.now() - lastWinner.at < STICKY_MS ? queue.findIndex(c => c.id === lastWinner!.id) : -1
  if (favourite > 0) queue.unshift(...queue.splice(favourite, 1))
  const locked = new Set<string>()
  const running = new Map<string, { c: Candidate; cancel: AbortController; startedAt: number; writing: boolean; done: Promise<Settled> }>()
  const start = () => {
    let c = queue.shift()
    while (c && locked.has(c.provider.name)) c = queue.shift()
    if (!c) return
    const candidate = c, cancel = new AbortController()
    const entry = { c, cancel, startedAt: Date.now(), writing: false, done: undefined as unknown as Promise<Settled> }
    entry.done = callProvider(c.provider, c.model, request, cancel.signal, () => { entry.writing = true }).then(message => ({ c: candidate, message }), error => ({ c: candidate, error }))
    running.set(c.id, entry)
  }
  start()
  while (running.size) {
    let timer: ReturnType<typeof setTimeout> | undefined
    // Only while nobody has begun to answer: a model that is writing is left to finish.
    const writing = () => [...running.values()].some(r => r.writing)
    const hedge = queue.length && running.size < 3 && !writing() ? new Promise<'hedge'>(resolve => { timer = setTimeout(() => resolve('hedge'), HEDGE_MS) }) : null
    const settled = await Promise.race<Settled | 'hedge'>([...[...running.values()].map(r => r.done), ...(hedge ? [hedge] : [])])
    clearTimeout(timer)
    if (settled === 'hedge') { if (!writing()) start(); continue }
    const won = running.get(settled.c.id)!
    running.delete(settled.c.id)
    if ('message' in settled) {
      for (const other of running.values()) { other.cancel.abort(); if (other.startedAt < won.startedAt && !other.writing) resting.set(other.c.id, Date.now() + REST_LAGGING_MS) }
      lastWinner = { id: settled.c.id, at: Date.now() }
      return { message: settled.message, by: settled.c.id }
    }
    const status = (settled.error as { status?: number }).status
    errors.push(settled.error instanceof Error ? settled.error.message : String(settled.error))
    // One line per model passed over, so the server log shows why an answer came from the reserve.
    if (process.env.NODE_ENV !== 'test') console.warn('[coach] passed over', settled.c.id, status ?? 'no reply in time', errors.at(-1)!.slice(0, 160))
    if (status === 429) busy = true
    if (status === 401 || status === 403) locked.add(settled.c.provider.name) // the key is wrong: no model of this provider will work
    resting.set(settled.c.id, Date.now() + (status === 429 ? REST_BUSY_MS : status === 400 || status === 401 || status === 403 || status === 404 ? REST_BROKEN_MS : REST_SLOW_MS))
    if (!running.size) start()
  }
  return { busy, errors }
}

/** Is the coach set up, and does it have a neural voice? The Coach tab asks before it offers a question box. */
export async function GET() {
  return Response.json({ configured: providers().length > 0, voice: speechProviders().length > 0 })
}

export async function POST(request: Request) {
  if (crossSite(request)) return fail(403, 'bad_request', 'Cross-site requests are not allowed.')
  const list = providers()
  if (!list.length) return fail(503, 'not_configured', 'No model API key is set on the server (GROQ_API_KEY, GEMINI_API_KEY or COACH_API_KEY).')
  if (limited(visitor(request))) return fail(429, 'rate_limited', 'Too many questions in a short time. Try again in a few minutes.')
  let body: unknown
  try { body = await request.json() } catch { return fail(400, 'bad_request', 'Body must be JSON.') }
  const cleaned = clean(body)
  if (typeof cleaned === 'string') return fail(400, 'bad_request', cleaned)

  let result = await ask(list, cleaned)
  // Everyone busy: allowances are per minute, so one short wait usually clears it and saves the player a failed question.
  if (!('message' in result) && result.busy) { await new Promise(resolve => setTimeout(resolve, BUSY_WAIT_MS)); result = await ask(list, cleaned) }
  if ('message' in result) return Response.json({ message: result.message } satisfies CoachResponse, { headers: { 'X-Coach-Model': result.by } })
  console.error('[coach] all providers failed:', result.errors.join(' | '))
  return result.busy ? fail(429, 'rate_limited', 'The coach is busy right now (the model\'s free limit was reached). Try again in a minute.')
    : fail(502, 'provider_failed', 'The coach could not be reached. Try again.')
}
