/**
 * The coach's written words made fit to be spoken. Chess notation reads badly aloud ("N x g five plus"), so moves
 * become words ("knight takes g5, check"), evaluations become "plus 1.2" and "mate in 3", and the marks that only
 * mean something on a page are dropped. Pure.
 */
import { naturalMove } from '@/lib/voice/spoken'

const SAN = String.raw`(?:[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][18]=[QRBN]|O-O(?:-O)?)[+#]?`
// "7. Nxg5", "7... hxg5", "7…hxg5", and the dotless "7 Nxg5" some models write
const NUMBERED = new RegExp(String.raw`\b\d{1,3}(?:\s?(?:\.{3}|…|\.)\s?(${SAN}|[a-h][1-8][+#]?)|\s(${SAN}))`, 'g')
const BARE = new RegExp(String.raw`(?<![A-Za-z0-9])(${SAN})(?![A-Za-z0-9])`, 'g')

export function speakable(text: string): string {
  return text
    .replace(/\*+|__|`/g, '')
    .replace(/^\s*(?:[-•*]|#+)\s+/gm, '')
    .replace(/[!?]{2}|\?!|!\?/g, '')
    .replace(NUMBERED, (_, san: string | undefined, dotless: string | undefined) => naturalMove(san ?? dotless!).toLowerCase())
    .replace(BARE, (_, san: string) => naturalMove(san).toLowerCase())
    .replace(/(^|[\s(])-?M(\d+)\b/g, (_, lead: string, n: string) => `${lead}mate in ${n}`)
    .replace(/(^|[\s(])([+-])(\d+\.\d+)\b/g, (_, lead: string, sign: string, n: string) => `${lead}${sign === '+' ? 'plus' : 'minus'} ${n}`)
    .replace(/\s*\n+\s*/g, ' ')
    .replace(/(^|[.!?]\s+)([a-z])/g, (_, lead: string, c: string) => lead + c.toUpperCase())
    .replace(/\s+/g, ' ')
    .trim()
}

/** How long a caption needs on screen when nobody reads it aloud, in ms. */
export function readingTime(text: string): number {
  return Math.max(1200, Math.min(7000, 500 + text.length * 48))
}

/** Split at sentence ends, then at commas and spaces, so no part is longer than `max`. */
export function splitForSpeech(text: string, max: number): string[] {
  const out: string[] = []
  let current = ''
  for (const sentence of text.split(/(?<=[.!?;:])\s+/).filter(Boolean)) {
    let rest = sentence
    while (rest.length > max) { const cut = Math.max(rest.lastIndexOf(', ', max), rest.lastIndexOf(' ', max)); const at = cut > 0 ? cut + 1 : max; if (current) { out.push(current); current = '' } out.push(rest.slice(0, at).trim()); rest = rest.slice(at).trim() }
    if (!rest) continue
    if (current && current.length + 1 + rest.length > max) { out.push(current); current = rest } else current = current ? `${current} ${rest}` : rest
  }
  if (current) out.push(current)
  return out
}
