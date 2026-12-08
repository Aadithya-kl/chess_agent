import { describe, expect, it } from 'vitest'
import { Chess } from 'chess.js'
import { backRankWeakness, describePosition, findDiscoveries, findForks, findLineTactics, findOverloaded, kingSafety, lineIdeas, mateThreats, pawnStructure, positionIdeas } from './position'

/** The position after these moves (SAN, from the start or a FEN). */
const after = (moves: string, fen?: string) => { const g = new Chess(fen); for (const m of moves.split(' ').filter(Boolean)) g.move(m); return g.fen() }

describe('ideas in a position', () => {
  it('finds a fork: the queen check on a5 hits the king and the knight on e5 (Mortimer trap)', () => {
    const fen = after('e4 e5 Nf3 Nc6 Bb5 Nf6 d3 Ne7 Nxe5 c6 Ba4 Qa5+')
    const fork = findForks(fen).find(f => f.by.square === 'a5')
    expect(fork?.targets.map(t => t.square).sort()).toEqual(['a4', 'e1', 'e5']) // the loose bishop on a4 too
    expect(positionIdeas(fen).join('\n')).toContain('Fork: Black\'s queen on a5 attacks the king on e1, the knight on e5 and the bishop on a4 at once.')
  })

  it('does not call a piece attacking one defended pawn and one equal piece a fork', () => {
    expect(findForks(after('e4 e5 Nf3 Nc6'))).toEqual([])
  })

  it('finds a pin: the bishop on g5 pins the knight on f6 to the queen (Elephant trap)', () => {
    const pins = findLineTactics(after('d4 d5 c4 e6 Nc3 Nf6 Bg5')).filter(t => t.kind === 'pin')
    expect(pins.map(t => `${t.by.square}>${t.front.square}>${t.back.square}`)).toContain('g5>f6>d8')
  })

  it('finds a skewer: the rook check on h6 with the queen behind the king', () => {
    const fen = after('Kf6 Rh6+', '8/5k2/q7/8/8/8/5PP1/6KR b - - 0 1')
    const skewer = findLineTactics(fen).find(t => t.kind === 'skewer')
    expect(skewer && [skewer.by.square, skewer.front.square, skewer.back.square]).toEqual(['h6', 'f6', 'a6'])
  })

  it('finds a discovered check ready on the open e-file (Petrov trap after 4...Nf6)', () => {
    const found = findDiscoveries(after('e4 e5 Nf3 Nf6 Nxe5 Nxe4 Qe2 Nf6'))
    expect(found.map(d => `${d.by.square}>${d.mover.square}>${d.target.square}`)).toContain('e2>e5>e8')
  })

  it('finds an overloaded defender: one queen guarding two attacked pieces', () => {
    const [o] = findOverloaded('6k1/8/3q1n2/6B1/Rb6/8/8/6K1 w - - 0 1')
    expect(o.defender.square).toBe('d6')
    expect(o.guards.map(g => g.square).sort()).toEqual(['b4', 'f6'])
  })

  it('finds a weak back rank and the mate it allows', () => {
    const fen = '6k1/5ppp/8/8/8/8/5PPP/3R2K1 b - - 0 1'
    expect(backRankWeakness(fen, 'b')?.king.square).toBe('g8')
    expect(backRankWeakness(fen, 'w')).toBeNull() // Black has no rook or queen to use it
    expect(mateThreats(fen, 'w')).toEqual(['Rd8#'])
    expect(backRankWeakness('r5k1/5ppp/8/8/8/8/5PPP/3R2K1 b - - 0 1', 'b')).toBeNull() // the rook on a8 still guards it
    expect(lineIdeas('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', ['Rd8#'])).toEqual(['1. Rd8# is a back-rank mate.'])
    expect(mateThreats(fen)).toEqual([])
  })

  it('keeps quiet about things that do not matter', () => {
    const petrov = after('e4 e5 Nf3 Nf6 Nxe5 Nxe4 Qe2 Nf6')
    expect(backRankWeakness(petrov, 'w')).toBeNull() // White can still castle
    // Stafford, before 6. Bg5: the queens face each other on the d-file through the d3 pawn, both defended: no pin.
    expect(findLineTactics(after('e4 e5 Nf3 Nf6 Nxe5 Nc6 Nxc6 dxc6 d3 Bc5'))).toEqual([])
    // A pawn in front of a rook is not called pinned.
    expect(findLineTactics('r3k3/1p6/8/8/4Q3/8/8/4K3 b - - 0 1')).toEqual([])
  })

  it('finds a mate in one for the side to move', () => {
    expect(mateThreats(after('e4 e5 Bc4 Nc6 Qh5 Nf6'))).toEqual(['Qxf7#'])
  })

  it('sees the open h-file in front of a castled king (Fishing Pole trap)', () => {
    const safety = kingSafety(after('e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Ng4 h3 h5 hxg4 hxg4'), 'w')
    expect(safety?.openFiles).toContain('h-file')
    expect(safety?.missingShield).toContain('h2')
  })

  it('reads the pawn structure: passed, isolated and doubled pawns', () => {
    expect(pawnStructure('4k3/8/8/3P4/8/2P5/P1P5/4K3 w - - 0 1', 'w')).toEqual({ passed: ['a2', 'c2', 'c3', 'd5'], isolated: ['a2'], doubled: ['c-file'] })
    expect(pawnStructure('4k3/3p4/8/8/8/8/3P4/4K3 w - - 0 1', 'w').passed).toEqual([])
  })

  it('adds the ideas to the position facts the coach reads', () => {
    expect(describePosition(after('e4 e5 Nf3 Nf6 Nxe5 Nxe4 Qe2 Nf6'))).toContain('Discovered check ready: if White\'s knight on e5 moves, the queen on e2 attacks the king on e8.')
    expect(describePosition(new Chess().fen())).not.toContain('Ideas on the board') // nothing to say at the start
    expect(backRankWeakness(new Chess().fen(), 'w')).toBeNull()
  })
})

describe('ideas along a line', () => {
  it('names the fork in the punishing line (Mortimer trap)', () => {
    expect(lineIdeas(after('e4 e5 Nf3 Nc6 Bb5 Nf6 d3 Ne7 Nxe5 c6 Ba4'), ['Qa5+', 'c3', 'Qxe5'])[0]).toBe('6... Qa5+ forks the king on e1, the knight on e5 and the bishop on a4.')
  })

  it('names a discovered check that also attacks the queen (Petrov trap)', () => {
    const ideas = lineIdeas(after('e4 e5 Nf3 Nf6 Nxe5 Nxe4 Qe2 Nf6'), ['Nc6+'])
    expect(ideas).toEqual(['5. Nc6+ attacks the queen on d8 and uncovers the queen on e2: discovered check.'])
  })

  it('names a skewer, and accepts UCI moves', () => {
    expect(lineIdeas('8/5k2/q7/8/8/8/5PP1/6KR b - - 0 1', ['f7f6', 'h1h6'])).toContain('2. Rh6+ skewers the king on f6 and the queen on a6 behind it.')
  })

  it('says why a mate works when a defender is pinned (Caro-Kann smothered mate)', () => {
    expect(lineIdeas(after('e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nd7 Qe2 Ngf6'), ['Nd6#'])).toEqual(['6. Nd6# is checkmate (the pawn on e7 is pinned to its king by the queen on e2).'])
  })

  it('names a mate threat', () => {
    // Fishing Pole: after ...Qh4 Black threatens Qh2 mate once the g-pawn arrives; here the threat is Qh2# at once.
    const ideas = lineIdeas(after('e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Ng4 h3 h5 hxg4 hxg4 Ne1 Qh4 f3'), ['g3'])
    expect(ideas.join(' ')).toContain('threatens mate with Qh2#')
  })

  it('stops at an illegal move and says nothing about quiet moves', () => {
    expect(lineIdeas(new Chess().fen(), ['e4', 'Ke7'])).toEqual([])
  })
})
