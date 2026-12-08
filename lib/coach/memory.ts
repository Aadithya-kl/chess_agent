/**
 * What the coach remembers about the player, kept in this browser: one short note per reviewed game (accuracy, the
 * kinds of error, the costliest move, the opening) and a few observations the coach wrote down itself. From these
 * it builds the player's history for the coach (how they play, what keeps going wrong, whether it is getting better),
 * so its advice is about the player and not only about the game in front of it.
 *
 * `summarizeGame`, `addGame` and `playerHistory` are pure; the store only keeps the data (localStorage).
 */
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Color } from 'chess.js'
import { OPENINGS } from '@/lib/review/openings'
import type { Pattern, Phase, Review } from '@/lib/review/review'

export type GameNote = {
  /** Start position + moves: the same game reviewed again replaces its note. */
  key: string
  at: number
  color: Color
  opponent: string
  opponentElo?: number
  result: 'win' | 'draw' | 'loss' | 'unfinished'
  plies: number
  accuracy: number | null
  phase: Record<Phase, number | null>
  blunders: number; mistakes: number; inaccuracies: number
  /** How often each kind of error happened in this game. */
  patterns: Partial<Record<Pattern, number>>
  opening: string | null
  /** The costliest move: "12. Nf3", what was better, and where in the game. */
  worst: { move: string; best: string | null; phase: Phase } | null
}
export type CoachNote = { at: number; text: string }
export type Memory = { games: GameNote[]; notes: CoachNote[]; /** The coach's opening words on a game, so reopening the tab does not ask again. */ debrief: { key: string; text: string } | null }

export const MAX_GAMES = 40, MAX_NOTES = 12

const PATTERN_NAME: Record<Pattern, string> = {
  hung: 'left a piece hanging', 'allowed-tactic': 'allowed a tactic', 'missed-capture': 'missed free material', 'missed-mate': 'missed a checkmate',
  'allowed-mate': 'walked into a mate', 'missed-tactic': 'missed a forcing move', 'threw-win': 'let a winning position slip',
}

export function openingName(sans: string[]): string | null {
  let best: { name: string; length: number } | null = null
  for (const o of OPENINGS) {
    let n = 0
    while (n < o.moves.length && n < sans.length && o.moves[n] === sans[n]) n++
    if (n >= 4 && (!best || n > best.length)) best = { name: o.name, length: n }
  }
  return best?.name ?? null
}

export function resultFor(result: string | null, human: Color): GameNote['result'] {
  if (!result) return 'unfinished'
  if (result.startsWith('Draw')) return 'draw'
  return result.startsWith(human === 'w' ? 'White' : 'Black') ? 'win' : 'loss'
}

/** One reviewed game as a note. */
export function summarizeGame(review: Review, game: { key: string; human: Color; result: string | null; opponent?: string; opponentElo?: number; at?: number }): GameNote {
  const own = review.moves.filter(m => m.color === game.human)
  const patterns: GameNote['patterns'] = {}
  for (const m of own) for (const p of m.patterns) patterns[p] = (patterns[p] ?? 0) + 1
  const worst = own.filter(m => m.loss > 5).sort((a, b) => b.loss - a.loss)[0]
  const c = review.counts[game.human]
  return {
    key: game.key, at: game.at ?? Date.now(), color: game.human, opponent: game.opponent ?? 'Opponent', opponentElo: game.opponentElo,
    result: resultFor(game.result, game.human), plies: review.moves.length, accuracy: review.accuracy[game.human], phase: { ...review.phaseAccuracy[game.human] },
    blunders: c.blunder, mistakes: c.mistake, inaccuracies: c.inaccuracy, patterns, opening: openingName(review.moves.map(m => m.san)),
    worst: worst ? { move: `${Math.ceil(worst.ply / 2)}${worst.color === 'w' ? '.' : '...'} ${worst.san}`, best: worst.bestSan && worst.bestSan !== worst.san ? worst.bestSan : null, phase: worst.phase } : null,
  }
}

/** Newest first. A game reviewed again, or reviewed mid-game and again later, keeps one note. */
export function addGame(games: GameNote[], note: GameNote): GameNote[] {
  const sameGame = (g: GameNote) => g.key === note.key || note.key.startsWith(`${g.key} `) || g.key.startsWith(`${note.key} `)
  const earlier = games.find(sameGame)
  return [{ ...note, at: earlier?.at ?? note.at }, ...games.filter(g => !sameGame(g))].slice(0, MAX_GAMES)
}

const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null)
const day = (at: number) => new Date(at).toISOString().slice(0, 10)

/** The trend in accuracy: the last few games against the ones before. Null until there is enough to compare. */
export function accuracyTrend(games: GameNote[]): { recent: number; before: number; delta: number } | null {
  const graded = games.filter(g => g.accuracy !== null)
  if (graded.length < 4) return null
  const split = Math.min(5, Math.floor(graded.length / 2))
  const recent = mean(graded.slice(0, split).map(g => g.accuracy!))!, before = mean(graded.slice(split, split * 2).map(g => g.accuracy!))!
  return { recent, before, delta: recent - before }
}

/** The kinds of error that keep coming back, most frequent first: in how many of the last games, and how often in all. */
export function recurring(games: GameNote[], window = 10): Array<{ pattern: Pattern; name: string; games: number; of: number; times: number }> {
  const recent = games.slice(0, window)
  const out = (Object.keys(PATTERN_NAME) as Pattern[]).map(pattern => ({
    pattern, name: PATTERN_NAME[pattern], of: recent.length,
    games: recent.filter(g => (g.patterns[pattern] ?? 0) > 0).length, times: recent.reduce((sum, g) => sum + (g.patterns[pattern] ?? 0), 0),
  }))
  return out.filter(x => x.games > 0).sort((a, b) => b.games - a.games || b.times - a.times)
}

/** One line for the Coach tab: how many games the coach has seen and what stands out. */
export function formLine(memory: Pick<Memory, 'games'>): string | null {
  const games = memory.games
  if (!games.length) return null
  const parts = [`${games.length} game${games.length === 1 ? '' : 's'} reviewed`]
  const trend = accuracyTrend(games), avg = mean(games.slice(0, 5).filter(g => g.accuracy !== null).map(g => g.accuracy!))
  if (trend && Math.abs(trend.delta) >= 2) parts.push(`accuracy ${trend.delta > 0 ? 'up' : 'down'} ${Math.abs(trend.delta).toFixed(0)} (now ${trend.recent.toFixed(0)})`)
  else if (avg !== null) parts.push(`accuracy ${avg.toFixed(0)}`)
  const top = recurring(games)[0]
  if (top && top.games >= 2) parts.push(`${top.name} in ${top.games} of the last ${top.of}`)
  return parts.join(' · ')
}

/** The player's history as the coach reads it. `currentKey` marks the game being discussed so it is not counted as "previous". */
export function playerHistory(memory: Pick<Memory, 'games' | 'notes'>, currentKey?: string): string {
  const games = memory.games
  const earlier = games.filter(g => g.key !== currentKey)
  if (!earlier.length && !memory.notes.length) return 'This is the first game of this player you have seen. You have no history yet: say nothing about trends or habits.'
  const lines: string[] = []
  lines.push(`You have reviewed ${games.length} game${games.length === 1 ? '' : 's'} with this player${games.length ? ` since ${day(games.at(-1)!.at)}` : ''}${currentKey && games.some(g => g.key === currentKey) ? ', this one included' : ''}.`)
  const tally = (list: GameNote[]) => `${list.filter(g => g.result === 'win').length} won, ${list.filter(g => g.result === 'draw').length} drawn, ${list.filter(g => g.result === 'loss').length} lost`
  const finished = games.filter(g => g.result !== 'unfinished')
  if (finished.length) lines.push(`Results: ${tally(finished)} (as White ${tally(finished.filter(g => g.color === 'w'))}; as Black ${tally(finished.filter(g => g.color === 'b'))}).`)
  const trend = accuracyTrend(games)
  const all = mean(games.filter(g => g.accuracy !== null).map(g => g.accuracy!))
  if (trend) lines.push(`Accuracy: ${trend.recent.toFixed(1)} over the most recent games against ${trend.before.toFixed(1)} over the ones before (${trend.delta >= 2 ? 'improving' : trend.delta <= -2 ? 'getting worse' : 'steady'}).`)
  else if (all !== null) lines.push(`Average accuracy so far: ${all.toFixed(1)} (too few games for a trend).`)
  const phases = (['opening', 'middlegame', 'endgame'] as const).map(p => ({ p, v: mean(games.map(g => g.phase[p]).filter((v): v is number => v !== null)) })).filter((x): x is { p: Phase; v: number } => x.v !== null)
  if (phases.length) lines.push(`Average accuracy by phase: ${phases.map(x => `${x.p} ${x.v.toFixed(0)}`).join(', ')}.`)
  const errors = games.length ? `${(games.reduce((s, g) => s + g.blunders, 0) / games.length).toFixed(1)} blunders and ${(games.reduce((s, g) => s + g.mistakes, 0) / games.length).toFixed(1)} mistakes per game` : ''
  if (errors) lines.push(`On average: ${errors}.`)
  const habits = recurring(games)
  if (habits.length) lines.push(`Errors that keep coming back: ${habits.slice(0, 4).map(h => `${h.name} (in ${h.games} of the last ${h.of} games, ${h.times} time${h.times === 1 ? '' : 's'})`).join('; ')}.`)
  const openings = new Map<string, number>()
  for (const g of games) if (g.opening) openings.set(`${g.opening} as ${g.color === 'w' ? 'White' : 'Black'}`, (openings.get(`${g.opening} as ${g.color === 'w' ? 'White' : 'Black'}`) ?? 0) + 1)
  if (openings.size) lines.push(`Openings played: ${[...openings].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([name, n]) => `${name} (${n})`).join(', ')}.`)
  if (memory.notes.length) { lines.push('Your own notes about this player from earlier sessions:'); for (const n of memory.notes) lines.push(`- ${day(n.at)}: ${n.text}`) }
  if (earlier.length) {
    lines.push('Earlier games, newest first (date | colour | opponent | result | accuracy | errors | costliest move):')
    for (const g of earlier.slice(0, 6)) {
      const kinds = (Object.keys(g.patterns) as Pattern[]).map(p => PATTERN_NAME[p]).slice(0, 3).join(', ')
      lines.push([day(g.at), g.color === 'w' ? 'White' : 'Black', `${g.opponent}${g.opponentElo ? ` (${g.opponentElo})` : ''}`, g.result, g.accuracy === null ? 'not graded' : g.accuracy.toFixed(0), `${g.blunders} blunders, ${g.mistakes} mistakes${kinds ? `: ${kinds}` : ''}`, g.worst ? `${g.worst.move} in the ${g.worst.phase}${g.worst.best ? ` (${g.worst.best} was better)` : ''}` : 'none'].join(' | '))
    }
  }
  return lines.join('\n')
}

type MemoryStore = Memory & {
  recordGame: (note: GameNote) => void
  addNote: (text: string) => void
  setDebrief: (key: string, text: string) => void
  forget: () => void
}

export const useMemory = create<MemoryStore>()(persist(set => ({
  games: [], notes: [], debrief: null,
  recordGame: note => set(s => ({ games: addGame(s.games, note) })),
  addNote: text => set(s => ({ notes: [{ at: Date.now(), text: text.trim().slice(0, 200) }, ...s.notes.filter(n => n.text.toLowerCase() !== text.trim().toLowerCase())].slice(0, MAX_NOTES) })),
  setDebrief: (key, text) => set({ debrief: { key, text } }),
  forget: () => set({ games: [], notes: [], debrief: null }),
}), { name: 'chess-coach-memory', version: 1 }))
