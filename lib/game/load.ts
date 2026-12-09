'use client'
/** Loading a game from a PGN (file or text) or a sample, used by the game menu and by dropping a file on the page. */
import { useGame } from './store'
import { guessColor, parsePgn } from './pgn'
import { resultFromTag } from './rules'
import { SAMPLES } from './samples'
import { stopDemo } from '@/lib/coach/demo'

const NAME_KEY = 'chess-coach-player-name'
export const readPlayerName = () => { try { return localStorage.getItem(NAME_KEY) } catch { return null } }
export const savePlayerName = (name: string | undefined) => { try { if (name && name !== '?') localStorage.setItem(NAME_KEY, name) } catch { /* private mode */ } }

/** Load a PGN; returns why the player's colour was guessed. Throws a readable error. */
export function loadPgnText(text: string, fileName?: string): string {
  const parsed = parsePgn(text)
  const g = guessColor(parsed.tags, readPlayerName())
  const { White: white, Black: black } = parsed.tags
  stopDemo()
  useGame.getState().load({
    startFen: parsed.startFen, sans: parsed.sans, human: g.color,
    title: white && black && white !== '?' && black !== '?' ? `${white} vs ${black}` : fileName ?? 'Your game',
    players: { white: white && white !== '?' ? white : undefined, black: black && black !== '?' ? black : undefined },
    result: resultFromTag(parsed.tags.Result) ?? undefined,
  })
  return g.reason
}

export async function loadPgnFile(file: File): Promise<string> {
  if (file.size > 512_000) throw new Error('That file is too large for a PGN (over 500 KB).')
  return loadPgnText(await file.text(), file.name)
}

export function loadSample(id: string) {
  const s = SAMPLES.find(x => x.id === id)
  if (!s) return
  stopDemo()
  useGame.getState().load({ startFen: s.fen, sans: s.sans, human: s.human, title: s.label })
}
