'use client'
/**
 * The coach's voice in the browser. `say(text)` speaks and resolves when it has finished, which is what lets a
 * lesson keep the moves on the board in step with the words (lib/coach/demo.ts).
 *
 * Two voices: a neural one from the server (app/api/coach/speech, sentence by sentence, the next sentence fetched
 * while the current one plays), and the browser's own as the fallback when the server has none, a request fails,
 * or the browser refuses to play audio.
 */
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { chunkText, speechify, type VoiceLike } from '@/lib/voice/speech'

/** Speaking rate and volume for the coach's voice. */
const SETTINGS = { rate: 1, volume: 1 }
import { speakable, splitForSpeech } from './speakable'

type VoiceState = { /** The player's switch: the coach talks. */ enabled: boolean; speaking: boolean; /** The server has a neural voice: null until asked. */ neural: boolean | null; setEnabled: (enabled: boolean) => void }
export const useVoice = create<VoiceState>()(persist(set => ({
  enabled: true, speaking: false, neural: null,
  setEnabled: enabled => { if (!enabled) stopVoice(); set({ enabled }) },
}), { name: 'chess-coach-voice', version: 1, partialize: s => ({ enabled: s.enabled }) }))

// One request per caption where it fits: free speech tiers count requests, a few a minute.
const CHUNK = 380 // under the server's limit per request
const RETRY_NEURAL_MS = 45_000
let generation = 0
let tail: Promise<void> = Promise.resolve()
let neuralDownUntil = 0
let audio: HTMLAudioElement | null = null
let finishCurrent: (() => void) | null = null
const clips = new Map<string, Promise<string | null>>()

function fetchClip(text: string): Promise<string | null> {
  const cached = clips.get(text)
  if (cached) return cached
  if (useVoice.getState().neural === false || Date.now() < neuralDownUntil) return Promise.resolve(null)
  const clip = fetch('/api/coach/speech', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) })
    .then(async res => {
      if (!res.ok || !(res.headers.get('content-type') ?? '').startsWith('audio/')) throw new Error(String(res.status))
      return URL.createObjectURL(await res.blob())
    })
    .catch(() => { neuralDownUntil = Date.now() + RETRY_NEURAL_MS; clips.delete(text); return null })
  clips.set(text, clip)
  if (clips.size > 80) { const [oldest, url] = clips.entries().next().value!; clips.delete(oldest); void url.then(u => { if (u) URL.revokeObjectURL(u) }) }
  return clip
}

function playClip(url: string): Promise<boolean> {
  return new Promise(resolve => {
    const speech = SETTINGS
    audio ??= new Audio()
    const el = audio
    let done = false
    const finish = (ok: boolean) => { if (done) return; done = true; el.onended = el.onerror = null; finishCurrent = null; resolve(ok) }
    el.onended = () => finish(true)
    el.onerror = () => finish(false)
    finishCurrent = () => { el.pause(); finish(true) }
    el.src = url
    el.volume = Math.max(0, Math.min(1, speech.volume))
    el.playbackRate = Math.max(0.7, Math.min(1.5, speech.rate))
    el.play().catch(() => finish(false)) // autoplay refused, or the clip could not be decoded
  })
}

/** The most natural English voice this browser has: Edge's "Natural" voices first, then the usual good ones. */
const PREFERRED = [/natural.*(en-|english)|(andrew|brian|ryan|guy|christopher).*natural/i, /natural/i, /google uk english male/i, /daniel/i, /microsoft (ryan|george|guy)/i, /google us english/i, /google uk english female/i, /(arthur|oliver|alex)\b/i]
export function coachBrowserVoice(voices: VoiceLike[]): VoiceLike | null {
  const english = voices.filter(v => /^en([-_]|$)/i.test(v.lang))
  for (const pattern of PREFERRED) { const v = english.find(x => pattern.test(x.name)); if (v) return v }
  return english.find(v => v.default) ?? english[0] ?? null
}

function speakInBrowser(text: string): Promise<void> {
  return new Promise(resolve => {
    const synth = typeof window === 'undefined' ? undefined : window.speechSynthesis
    if (!synth || typeof SpeechSynthesisUtterance === 'undefined') { resolve(); return }
    const speech = SETTINGS
    const utterance = new SpeechSynthesisUtterance(speechify(text))
    const voice = coachBrowserVoice(synth.getVoices())
    if (voice) utterance.voice = voice as SpeechSynthesisVoice
    utterance.lang = voice?.lang ?? 'en-US'; utterance.rate = Math.max(0.7, Math.min(1.5, speech.rate)); utterance.volume = Math.max(0, Math.min(1, speech.volume))
    let done = false
    // Some engines never fire `end`: the watchdog keeps a lesson from waiting forever.
    const watchdog = setTimeout(() => finish(), 2500 + (text.length * 95) / utterance.rate)
    const finish = () => { if (done) return; done = true; clearTimeout(watchdog); finishCurrent = null; resolve() }
    utterance.onend = finish; utterance.onerror = finish
    finishCurrent = () => { try { synth.cancel() } catch { /* nothing to cancel */ } finish() }
    try { synth.speak(utterance) } catch { finish() }
  })
}

async function speakAll(chunks: string[], mine: number) {
  if (mine !== generation) return
  useVoice.setState({ speaking: true })
  try {
    for (let i = 0; i < chunks.length && mine === generation; i++) {
      if (chunks[i + 1]) void fetchClip(chunks[i + 1])
      const url = await fetchClip(chunks[i])
      if (mine !== generation) break
      if (!url || !(await playClip(url))) for (const part of chunkText(chunks[i], 180)) { if (mine === generation) await speakInBrowser(part) }
    }
  } finally {
    if (mine === generation) useVoice.setState({ speaking: false })
  }
}

/** Speak, after anything already being said. Resolves when it has been said, at once when the voice is off. */
export function say(text: string, options: { /** Speak even when the coach's voice is switched off (the player pressed Read aloud). */ force?: boolean } = {}): Promise<void> {
  if (typeof window === 'undefined' || (!useVoice.getState().enabled && !options.force)) return Promise.resolve()
  const chunks = splitForSpeech(speakable(text), CHUNK)
  if (!chunks.length) return Promise.resolve()
  const mine = generation
  tail = tail.then(() => speakAll(chunks, mine)).catch(() => {})
  return tail
}

/**
 * Say a walkthrough comment with the browser's own voice: free and instant (the neural voice allows only a few
 * requests a minute). Replaces whatever was being said. Resolves when it has been said, at once when muted.
 */
export function sayBrowser(text: string): Promise<void> {
  if (typeof window === 'undefined' || !useVoice.getState().enabled) return Promise.resolve()
  stopVoice()
  const mine = generation
  useVoice.setState({ speaking: true })
  return (async () => {
    for (const part of chunkText(speakable(text), 180)) { if (mine !== generation) break; await speakInBrowser(part) }
  })().finally(() => { if (mine === generation) useVoice.setState({ speaking: false }) })
}

/** Fetch the audio for something about to be said, so it starts without a pause. */
export function prepare(text: string) {
  if (typeof window === 'undefined' || !useVoice.getState().enabled) return
  const first = splitForSpeech(speakable(text), CHUNK)[0]
  if (first) void fetchClip(first)
}

/** Stop talking now and drop what was queued. */
export function stopVoice() {
  generation++
  tail = Promise.resolve()
  finishCurrent?.()
  if (typeof window !== 'undefined') useVoice.setState({ speaking: false })
}
