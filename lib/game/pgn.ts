/**
 * Reading a PGN file and guessing which side the player had. Pure: no stores, no browser.
 *
 * The guess uses the White/Black tags. Games exported from the author's own chess app name the player "Guest" and the
 * computer opponent by its name (or "Computer"); other sites put the account name there, which the app remembers once
 * the player has confirmed it (`knownName`).
 */
import { Chess, type Color } from 'chess.js'

export type ParsedPgn = { startFen?: string; sans: string[]; tags: Record<string, string> }

/** A PGN's tags and moves. Throws with a readable message when it cannot be read or has no moves. */
export function parsePgn(pgn: string): ParsedPgn {
  const game = new Chess()
  // Files often hold several games: the first one is used.
  const first = pgn.replace(/^﻿/, '').trim().split(/\n\s*\n(?=\[Event )/)[0]
  try { game.loadPgn(first) } catch (error) { throw new Error(`That PGN could not be read: ${error instanceof Error ? error.message : 'unknown error'}`) }
  const tags = game.getHeaders() as Record<string, string>
  const sans = game.history()
  if (!sans.length) throw new Error('That PGN has no moves.')
  return { startFen: tags.FEN || undefined, sans, tags }
}

const SELF = /^(guest|you|me|myself|player|human)$/i
const MACHINE = /(computer|engine|stockfish|komodo|leela|lc0|\bbot\b|\bai\b|cpu|level\s*\d)/i

export type ColorGuess = { color: Color; reason: string }

/** Which side the player probably had, and why. White when nothing in the tags says otherwise. */
export function guessColor(tags: Record<string, string>, knownName?: string | null): ColorGuess {
  const white = (tags.White ?? '').trim(), black = (tags.Black ?? '').trim()
  if (SELF.test(white) && !SELF.test(black)) return { color: 'w', reason: `White is "${white}"` }
  if (SELF.test(black) && !SELF.test(white)) return { color: 'b', reason: `Black is "${black}"` }
  if (MACHINE.test(black) && !MACHINE.test(white)) return { color: 'w', reason: `Black is "${black}", a computer` }
  if (MACHINE.test(white) && !MACHINE.test(black)) return { color: 'b', reason: `White is "${white}", a computer` }
  const known = knownName?.trim().toLowerCase()
  if (known && white.toLowerCase() === known) return { color: 'w', reason: `White is "${white}", the name you used before` }
  if (known && black.toLowerCase() === known) return { color: 'b', reason: `Black is "${black}", the name you used before` }
  return { color: 'w', reason: 'nothing in the file says, so White' }
}
