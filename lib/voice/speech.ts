/** Small text helpers for the coach's voice (lib/coach/voice.ts). */

export interface VoiceLike { name: string; lang: string; voiceURI: string; default?: boolean; localService?: boolean }

/** Squares are read letter-by-digit ("f6" → "F 6") so TTS engines never say "eff-six" as one word. */
export function speechify(text: string): string {
  return text.replace(/\b([a-h])([1-8])\b/g, (_, f: string, r: string) => `${f.toUpperCase()} ${r}`)
}

/** Split into sentences, then split any sentence longer than `max` at commas/spaces. */
export function chunkText(text: string, max = 180): string[] {
  const sentences = text.split(/(?<=[.!?])\s+/).map(s => s.trim()).filter(Boolean)
  const out: string[] = []
  for (const sentence of sentences) {
    let rest = sentence
    while (rest.length > max) {
      const cut = Math.max(rest.lastIndexOf(', ', max), rest.lastIndexOf(' ', max))
      const at = cut > 0 ? cut + 1 : max
      out.push(rest.slice(0, at).trim()); rest = rest.slice(at).trim()
    }
    if (rest) out.push(rest)
  }
  return out
}
