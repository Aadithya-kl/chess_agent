/**
 * The coach's voice: one sentence in, audio out (lib/coach/speech-server.ts picks the provider). The browser asks
 * sentence by sentence while a lesson plays (lib/coach/voice.ts) and falls back to its own voice when this route
 * has nothing to offer: 503 when no speech provider is set up or none is working right now.
 */
import { crossSite, limiter, visitor } from '@/lib/coach/guard'
import { MAX_SPEECH_CHARS, speechProviders, synthesize } from '@/lib/coach/speech-server'

export const maxDuration = 30
// A narrated lesson is a dozen sentences; allow a few lessons a minute.
const limited = limiter(300)

export async function POST(request: Request) {
  if (crossSite(request)) return Response.json({ error: 'bad_request' }, { status: 403 })
  if (!speechProviders().length) return Response.json({ error: 'not_configured' }, { status: 503 })
  if (limited(visitor(request))) return Response.json({ error: 'rate_limited' }, { status: 429 })
  let text = ''
  try { text = String(((await request.json()) as { text?: unknown }).text ?? '').replace(/\s+/g, ' ').trim() } catch { /* handled below */ }
  if (!text || text.length > MAX_SPEECH_CHARS) return Response.json({ error: 'bad_request' }, { status: 400 })
  const speech = await synthesize(text)
  if (!speech) return Response.json({ error: 'provider_failed' }, { status: 503 })
  return new Response(speech.audio as BodyInit, { headers: { 'Content-Type': speech.type, 'Cache-Control': 'private, max-age=3600' } })
}
