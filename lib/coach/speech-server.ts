/**
 * The coach's voice, server side: turns one short piece of text into audio with a neural text-to-speech model.
 * Used by app/api/coach/speech/route.ts only (it reads the API keys). Voices, tried in this order:
 *   COACH_TTS_API_KEY + COACH_TTS_BASE_URL + COACH_TTS_MODEL   any OpenAI-compatible /audio/speech   optional COACH_TTS_VOICE
 *   GEMINI_API_KEY   Gemini text-to-speech (the same key as the coach)   optional GEMINI_TTS_MODEL, GEMINI_TTS_VOICE
 *   GROQ_API_KEY     Orpheus on Groq (the same key as the coach)         optional GROQ_TTS_MODEL, GROQ_TTS_VOICE
 *
 * Free tiers allow only a few speech requests a minute per model. So: Gemini's speech models are used in turn (each
 * has its own allowance and they share the same voices), a model that says "too many requests" rests for a minute,
 * one that fails for another reason (no access, terms not accepted) rests for ten, and the next one is tried at once.
 * With none available the browser's own voice is used (lib/coach/voice.ts), so a lesson never waits.
 */

import { splitForSpeech } from './speakable'

export type Speech = { audio: Uint8Array; type: string }
type Voice = { name: string; speak: (text: string) => Promise<Speech> }

/** Longest text one request may carry: a caption of a lesson, or a couple of sentences of an answer. */
export const MAX_SPEECH_CHARS = 400
/** Orpheus on Groq takes this much per call; longer text is spoken in parts and joined. */
const GROQ_CHARS = 200
// Optional style for Gemini, e.g. "Say warmly: ". Keep it to a few words: a long instruction gets read out loud.
const STYLE = process.env.GEMINI_TTS_STYLE ?? ''

class SpeechError extends Error { constructor(message: string, readonly status?: number) { super(message) } }

/** Raw 16-bit PCM in a WAV container, so a browser can play it. */
export function pcmToWav(pcm: Uint8Array, sampleRate = 24000, channels = 1): Uint8Array {
  const out = new Uint8Array(44 + pcm.length), view = new DataView(out.buffer)
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i) }
  text(0, 'RIFF'); view.setUint32(4, 36 + pcm.length, true); text(8, 'WAVE'); text(12, 'fmt ')
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, channels, true)
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * channels * 2, true); view.setUint16(32, channels * 2, true); view.setUint16(34, 16, true)
  text(36, 'data'); view.setUint32(40, pcm.length, true); out.set(pcm, 44)
  return out
}

/** The samples of a 16-bit PCM WAV file with its format, or null when it is something else. */
export function wavPcm(wav: Uint8Array): { pcm: Uint8Array; sampleRate: number; channels: number } | null {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength)
  const tag = (at: number) => String.fromCharCode(wav[at], wav[at + 1], wav[at + 2], wav[at + 3])
  if (wav.length < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null
  let sampleRate = 0, channels = 0, bits = 0
  for (let at = 12; at + 8 <= wav.length;) {
    const id = tag(at), size = view.getUint32(at + 4, true)
    if (id === 'fmt ') { if (view.getUint16(at + 8, true) !== 1) return null; channels = view.getUint16(at + 10, true); sampleRate = view.getUint32(at + 12, true); bits = view.getUint16(at + 22, true) }
    // A streamed file may leave the data size as 0 or 0xFFFFFFFF: then the samples run to the end.
    if (id === 'data') return bits === 16 && sampleRate ? { pcm: wav.slice(at + 8, size === 0 || at + 8 + size > wav.length ? wav.length : at + 8 + size), sampleRate, channels } : null
    at += 8 + size + (size % 2)
  }
  return null
}

/** Gemini's speech models, best first: the newest Flash, then its lighter and older siblings. Pro models are left out (no free allowance). */
export function geminiTtsModels(names: string[]): string[] {
  const tts = names.map(n => n.replace(/^models\//, '')).filter(n => /^gemini-.*tts/.test(n) && !/pro/.test(n))
  const version = (n: string) => Number(/^gemini-(\d+(?:\.\d+)?)/.exec(n)?.[1] ?? 0)
  const rank = (n: string) => version(n) * 10 + (/lite/.test(n) ? 1 : 2) - (/preview/.test(n) ? 0.5 : 0)
  return [...new Set(tts)].sort((a, b) => rank(b) - rank(a))
}

let geminiList: { ids: string[]; at: number } | null = null
async function geminiModels(key: string): Promise<string[]> {
  if (process.env.GEMINI_TTS_MODEL) return [process.env.GEMINI_TTS_MODEL]
  if (geminiList && Date.now() - geminiList.at < 3_600_000) return geminiList.ids
  let ids: string[] = []
  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(8000) })
    if (res.ok) ids = geminiTtsModels(((await res.json()) as { models?: Array<{ name?: string }> }).models?.map(m => String(m.name ?? '')) ?? [])
  } catch { /* fall back below */ }
  if (!ids.length) ids = ['gemini-2.5-flash-preview-tts']
  geminiList = { ids, at: Date.now() }
  return ids
}

async function gemini(key: string, model: string, text: string): Promise<Speech> {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, signal: AbortSignal.timeout(25_000),
    body: JSON.stringify({
      contents: [{ parts: [{ text: STYLE + text }] }],
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: process.env.GEMINI_TTS_VOICE || 'Charon' } } } },
    }),
  })
  if (!res.ok) { if (res.status === 404) geminiList = null; throw new SpeechError(`gemini tts (${model}) answered ${res.status}: ${(await res.text()).replace(/\s+/g, ' ').slice(0, 160)}`, res.status) }
  const data = await res.json() as { candidates?: Array<{ content?: { parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }> } }> }
  const part = data.candidates?.[0]?.content?.parts?.find(p => p.inlineData?.data)?.inlineData
  if (!part?.data) throw new SpeechError(`gemini tts (${model}) returned no audio`)
  const bytes = Uint8Array.from(Buffer.from(part.data, 'base64'))
  const mime = part.mimeType ?? ''
  if (/wav|mpeg|mp3|ogg/.test(mime)) return { audio: bytes, type: mime.split(';')[0] }
  return { audio: pcmToWav(bytes, Number(/rate=(\d+)/.exec(mime)?.[1] ?? 24000)), type: 'audio/wav' }
}

async function openAiSpeech(name: string, baseUrl: string, key: string, model: string, voice: string | undefined, text: string): Promise<Speech> {
  const res = await fetch(`${baseUrl}/audio/speech`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(25_000),
    body: JSON.stringify({ model, input: text, response_format: 'wav', ...(voice ? { voice } : {}) }),
  })
  if (!res.ok) throw new SpeechError(`${name} tts (${model}) answered ${res.status}: ${(await res.text()).replace(/\s+/g, ' ').slice(0, 160)}`, res.status)
  const audio = new Uint8Array(await res.arrayBuffer())
  if (audio.length < 100) throw new SpeechError(`${name} tts (${model}) returned no audio`)
  return { audio, type: res.headers.get('content-type')?.split(';')[0] || 'audio/wav' }
}

/** Orpheus takes short inputs: speak the text in parts and join the audio into one clip. */
async function groq(key: string, text: string): Promise<Speech> {
  const say = (part: string) => openAiSpeech('groq', 'https://api.groq.com/openai/v1', key, process.env.GROQ_TTS_MODEL || 'canopylabs/orpheus-v1-english', process.env.GROQ_TTS_VOICE || 'troy', part)
  const parts = splitForSpeech(text, GROQ_CHARS)
  if (parts.length <= 1) return say(text)
  const clips: NonNullable<ReturnType<typeof wavPcm>>[] = []
  for (const part of parts) { const pcm = wavPcm((await say(part)).audio); if (!pcm) throw new SpeechError('groq tts returned audio that cannot be joined'); clips.push(pcm) }
  const joined = new Uint8Array(clips.reduce((sum, c) => sum + c.pcm.length, 0))
  let at = 0
  for (const clip of clips) { joined.set(clip.pcm, at); at += clip.pcm.length }
  return { audio: pcmToWav(joined, clips[0].sampleRate, clips[0].channels), type: 'audio/wav' }
}

/** Whether any speech provider is set up (not whether it is working this minute). */
export function speechProviders(): string[] {
  const env = process.env
  return [env.COACH_TTS_API_KEY && env.COACH_TTS_BASE_URL && env.COACH_TTS_MODEL ? 'custom' : '', env.GEMINI_API_KEY ? 'gemini' : '', env.GROQ_API_KEY ? 'groq' : ''].filter(Boolean)
}

async function voices(): Promise<Voice[]> {
  const env = process.env, list: Voice[] = []
  if (env.COACH_TTS_API_KEY && env.COACH_TTS_BASE_URL && env.COACH_TTS_MODEL) list.push({ name: 'custom', speak: text => openAiSpeech('custom', env.COACH_TTS_BASE_URL!.replace(/\/+$/, ''), env.COACH_TTS_API_KEY!, env.COACH_TTS_MODEL!, env.COACH_TTS_VOICE, text) })
  if (env.GEMINI_API_KEY) for (const model of await geminiModels(env.GEMINI_API_KEY)) list.push({ name: `gemini:${model}`, speak: text => gemini(env.GEMINI_API_KEY!, model, text) })
  if (env.GROQ_API_KEY) list.push({ name: 'groq', speak: text => groq(env.GROQ_API_KEY!, text) })
  return list
}

const BUSY_MS = 65_000, BROKEN_MS = 10 * 60_000
const resting = new Map<string, number>()
export function resetSpeechCooldowns() { resting.clear(); geminiList = null }

/** Audio for the text from the first voice that works, or null when none does right now. */
export async function synthesize(text: string): Promise<Speech | null> {
  const errors: string[] = []
  for (const voice of await voices()) {
    if ((resting.get(voice.name) ?? 0) > Date.now()) continue
    try { return await voice.speak(text) }
    catch (error) {
      const busy = error instanceof SpeechError && error.status === 429
      resting.set(voice.name, Date.now() + (busy ? BUSY_MS : BROKEN_MS))
      // "Too many requests" is routine on a free tier; anything else is worth a line in the log, once per rest.
      if (!busy) errors.push(error instanceof Error ? error.message : String(error))
    }
  }
  if (errors.length) console.error('[coach] speech failed:', errors.join(' | '))
  return null
}
