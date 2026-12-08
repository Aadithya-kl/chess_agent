/**
 * The coach's evaluation set: short games, each with one clear, known mistake by the player, and the coaching we expect.
 *
 * `source` says where a game comes from. Most are well-known opening traps as they occur in real play (several are
 * historical games). A few are marked "constructed": short positions written for one theme (back rank, skewer) that
 * no short opening trap covers cleanly. Every case is checked by Stockfish in `validate` mode (run.eval.ts):
 * the expected mistake must be the player's costliest move in the review, and the better move must be one of the engine's.
 *
 * Scoring (run.eval.ts):
 * - move:   the answer names the mistake (its SAN, e.g. "Nxg5").
 * - better: the answer names a better move, or the lesson on the board starts with one: `better`, or any move Stockfish
 *           rates as good as the best at that position (stored in accepted.json by validate mode).
 * - reason: every keyword group matches the answer (each group is a list of alternatives, case-insensitive).
 */
export type EvalCase = {
  id: string
  theme: 'hung piece' | 'missed fork' | 'allowed fork' | 'missed mate' | 'allowed mate' | 'back rank' | 'pin' | 'skewer' | 'discovered attack' | 'thrown win' | 'bad trade' | 'trapped piece'
  source: string
  /** Start position when not the usual one. */
  fen?: string
  /** The game in SAN, space separated, no move numbers. */
  moves: string
  /** The side whose mistake is coached (the player, "you"). */
  player: 'w' | 'b'
  /** The mistake: ply from the start of the game (1 = first move) and its SAN. */
  mistake: { ply: number; san: string }
  /** What should have been played (one or more). */
  better: string[]
  /** The expected explanation, one sentence. */
  reason: string
  /** Keyword groups the explanation must contain: every group, any word in a group. */
  keywords: string[][]
}

export const CASES: EvalCase[] = [
  {
    id: 'legal-mate', theme: 'allowed mate', source: 'Legall de Kermeur vs Saint Brie, Paris 1750 (Legal\'s mate)',
    moves: 'e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6 Nxe5 Bxd1 Bxf7+ Ke7 Nd5#', player: 'b',
    mistake: { ply: 10, san: 'Bxd1' }, better: ['dxe5'],
    reason: 'Taking the queen allows Bxf7+ and Nd5 mate; 5...dxe5 would have won a piece instead.',
    keywords: [['mate']],
  },
  {
    id: 'blackburne-shilling', theme: 'allowed mate', source: 'Blackburne Shilling trap (Italian, 3...Nd4)',
    moves: 'e4 e5 Nf3 Nc6 Bc4 Nd4 Nxe5 Qg5 Nxf7 Qxg2 Rf1 Qxe4+ Be2 Nf3#', player: 'w',
    mistake: { ply: 9, san: 'Nxf7' }, better: ['Bxf7+'],
    reason: 'Nxf7 goes after the rook while Qxg2 and Qxe4+ open White\'s king to a quick mate with Nf3.',
    keywords: [['mate', 'king']],
  },
  {
    id: 'scholar-nf6', theme: 'allowed mate', source: 'Scholar\'s mate (a common club and online game)',
    moves: 'e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#', player: 'b',
    mistake: { ply: 6, san: 'Nf6' }, better: ['g6', 'Qe7', 'Qf6'],
    reason: 'Nf6 attacks the queen but leaves f7 defended only by the king, so Qxf7 is mate.',
    keywords: [['mate'], ['f7']],
  },
  {
    id: 'fools-mate', theme: 'allowed mate', source: 'Fool\'s mate',
    moves: 'f3 e5 g4 Qh4#', player: 'w',
    mistake: { ply: 3, san: 'g4' }, better: ['e4', 'Nc3', 'e3'],
    reason: 'g4 opens the diagonal from h4 to the king, so Qh4 is mate.',
    keywords: [['mate'], ['diagonal', 'h4']],
  },
  {
    id: 'lasker-trap', theme: 'skewer', source: 'Lasker trap (Albin Countergambit)',
    moves: 'd4 d5 c4 e5 dxe5 d4 e3 Bb4+ Bd2 dxe3 Bxb4 exf2+ Ke2 fxg1=N+ Rxg1 Bg4+', player: 'w',
    mistake: { ply: 11, san: 'Bxb4' }, better: ['fxe3'],
    reason: 'Taking the bishop allows exf2+ and fxg1=N+, and then Bg4+ wins the queen behind the king.',
    keywords: [['knight', 'promot'], ['queen']],
  },
  {
    id: 'elephant-trap', theme: 'pin', source: 'Elephant trap (Queen\'s Gambit Declined)',
    moves: 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Nbd7 cxd5 exd5 Nxd5 Nxd5 Bxd8 Bb4+ Qd2 Bxd2+ Kxd2 Kxd8', player: 'w',
    mistake: { ply: 11, san: 'Nxd5' }, better: ['e3', 'Nf3'],
    reason: 'The knight on f6 is not really pinned: Nxd5 Bxd8 is met by Bb4+, Black wins the queen back and is a piece up.',
    keywords: [['pin', 'Bb4'], ['piece', 'knight']],
  },
  {
    id: 'englund-trap', theme: 'back rank', source: 'Englund Gambit trap',
    moves: 'd4 e5 dxe5 Nc6 Nf3 Qe7 Bf4 Qb4+ Bd2 Qxb2 Bc3 Bb4 Qd2 Bxc3 Qxc3 Qc1#', player: 'w',
    mistake: { ply: 11, san: 'Bc3' }, better: ['Nc3'],
    reason: 'Bc3 lets Bb4 pin and remove the bishop, and Qc1 is mate on the back rank.',
    keywords: [['mate', 'c1']],
  },
  {
    id: 'siberian-trap', theme: 'allowed mate', source: 'Siberian trap (Smith-Morra Gambit)',
    moves: 'e4 c5 d4 cxd4 c3 dxc3 Nxc3 Nc6 Nf3 e6 Bc4 Qc7 O-O Nf6 Qe2 Ng4 h3 Nd4', player: 'w',
    mistake: { ply: 17, san: 'h3' }, better: ['g3', 'Bb5', 'Nb5'],
    reason: 'h3 lets Nd4 hit the queen, which must keep guarding against Qh2 mate, so White loses the queen or is mated.',
    keywords: [['mate', 'h2'], ['queen']],
  },
  {
    id: 'fishing-pole', theme: 'allowed mate', source: 'Fishing Pole trap (Ruy Lopez, Berlin)',
    moves: 'e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Ng4 h3 h5 hxg4 hxg4 Ne1 Qh4 f3 g3', player: 'w',
    mistake: { ply: 11, san: 'hxg4' }, better: ['d4', 'c3', 'd3'],
    reason: 'Taking the knight opens the h-file for Black\'s rook and queen, and Qh4 with g3 leads to mate on h2.',
    keywords: [['h-file', 'h file', 'mate']],
  },
  {
    id: 'noahs-ark', theme: 'trapped piece', source: 'Noah\'s Ark trap (Ruy Lopez)',
    moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 d6 d4 b5 Bb3 Nxd4 Nxd4 exd4 Qxd4 c5 Qd5 Be6 Qc6+ Bd7 Qd5 c4', player: 'w',
    mistake: { ply: 15, san: 'Qxd4' }, better: ['Bd5', 'c3'],
    reason: 'Qxd4 lets c5 chase the queen and c4 trap the bishop on b3.',
    keywords: [['trap', 'no squares', 'no retreat', 'no escape']],
  },
  {
    id: 'mortimer-trap', theme: 'allowed fork', source: 'Mortimer trap (Ruy Lopez)',
    moves: 'e4 e5 Nf3 Nc6 Bb5 Nf6 d3 Ne7 Nxe5 c6 Ba4 Qa5+ c3 Qxe5', player: 'w',
    mistake: { ply: 9, san: 'Nxe5' }, better: ['O-O', 'Nc3', 'Bc4'],
    reason: 'After Nxe5 c6 the queen check Qa5+ forks the king and the knight on e5.',
    keywords: [['fork', 'double attack', 'Qa5']],
  },
  {
    id: 'mortimer-missed-fork', theme: 'missed fork', source: 'Mortimer trap, the fork not taken (constructed from the trap line)',
    moves: 'e4 e5 Nf3 Nc6 Bb5 Nf6 d3 Ne7 Nxe5 c6 Ba4 d6', player: 'b',
    mistake: { ply: 12, san: 'd6' }, better: ['Qa5+'],
    reason: 'Qa5+ forked the king and the knight on e5 and won a piece.',
    keywords: [['fork', 'double attack', 'Qa5']],
  },
  {
    id: 'petrov-trap', theme: 'discovered attack', source: 'Petrov Defence trap',
    moves: 'e4 e5 Nf3 Nf6 Nxe5 Nxe4 Qe2 Nf6 Nc6+ Be7 Nxd8 Kxd8', player: 'b',
    mistake: { ply: 8, san: 'Nf6' }, better: ['Qe7'],
    reason: 'Nf6 leaves the e-file open: Nc6+ is a discovered check from the queen on e2 while the knight attacks the queen on d8.',
    keywords: [['discover']],
  },
  {
    id: 'kieninger-trap', theme: 'allowed mate', source: 'Kieninger trap (Budapest Gambit)',
    moves: 'd4 Nf6 c4 e5 dxe5 Ng4 Bf4 Nc6 Nf3 Bb4+ Nbd2 Qe7 a3 Ngxe5 axb4 Nd3#', player: 'w',
    mistake: { ply: 15, san: 'axb4' }, better: ['Nxe5', 'e3'],
    reason: 'Taking the bishop allows Nd3, a smothered mate: the e2 pawn is pinned by the queen on e7 and the king is boxed in.',
    keywords: [['mate']],
  },
  {
    id: 'damiano', theme: 'allowed fork', source: 'Damiano Defence (2...f6), a classic beginner game',
    moves: 'e4 e5 Nf3 f6 Nxe5 fxe5 Qh5+ g6 Qxe5+ Qe7 Qxh8', player: 'b',
    mistake: { ply: 4, san: 'f6' }, better: ['Nc6', 'd6'],
    reason: 'f6 does not really defend e5 and weakens the king: after Nxe5 fxe5, Qh5+ and Qxe5+ fork the king and the rook on h8.',
    keywords: [['Qh5', 'king', 'fork']],
  },
  {
    id: 'stafford-bg5', theme: 'allowed mate', source: 'Stafford Gambit trap',
    moves: 'e4 e5 Nf3 Nf6 Nxe5 Nc6 Nxc6 dxc6 d3 Bc5 Bg5 Nxe4 Bxd8 Bxf2+ Ke2 Bg4#', player: 'w',
    mistake: { ply: 11, san: 'Bg5' }, better: ['Be2', 'Nc3'],
    reason: 'Bg5 does not really pin the knight: Nxe4 gives up the queen for Bxf2+ and Bg4 mate.',
    keywords: [['mate']],
  },
  {
    id: 'caro-smothered', theme: 'pin', source: 'Caro-Kann smothered mate (5...Ngf6 6.Nd6#), many real games',
    moves: 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nd7 Qe2 Ngf6 Nd6#', player: 'b',
    mistake: { ply: 10, san: 'Ngf6' }, better: ['Ndf6'],
    reason: 'With the queen on e2 the e7 pawn is pinned, so Nd6 is a smothered mate.',
    keywords: [['mate'], ['pin', 'smother', 'e7']],
  },
  {
    id: 'qga-qf3', theme: 'allowed fork', source: 'Queen\'s Gambit Accepted trap (5...cxb5 6.Qf3)',
    moves: 'd4 d5 c4 dxc4 e3 b5 a4 c6 axb5 cxb5 Qf3', player: 'b',
    mistake: { ply: 10, san: 'cxb5' }, better: ['e6', 'Nf6', 'Bb7'],
    reason: 'cxb5 opens the long diagonal, and Qf3 attacks the rook on a8, so Black loses material.',
    keywords: [['a8', 'rook'], ['diagonal', 'Qf3']],
  },
  {
    id: 'tarrasch-trap', theme: 'pin', source: 'Tarrasch trap (Open Ruy Lopez)',
    moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Nxe4 d4 b5 Bb3 d5 dxe5 Be6 c3 Be7 Re1 O-O Nd4 Qd7 Nxe6 fxe6 Rxe4', player: 'b',
    mistake: { ply: 22, san: 'Qd7' }, better: ['Nxd4', 'Qd7'],
    reason: 'Qd7 puts the queen behind the d5 pawn: after Nxe6 fxe6 Rxe4 the pawn is pinned and cannot take back.',
    keywords: [['pin']],
  },
  {
    id: 'scholar-missed-mate', theme: 'missed mate', source: 'Scholar\'s mate missed (a common club and online game)',
    moves: 'e4 e5 Bc4 Nc6 Qh5 Nf6 Qf3', player: 'w',
    mistake: { ply: 7, san: 'Qf3' }, better: ['Qxf7#'],
    reason: 'Qxf7 was checkmate: f7 was defended only by the king.',
    keywords: [['mate'], ['Qxf7', 'f7']],
  },
  {
    id: 'italian-ng5-hangs', theme: 'hung piece', source: 'Italian Game beginner blunder (4.Ng5 against 3...Bc5)',
    moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 Ng5 Qxg5', player: 'w',
    mistake: { ply: 7, san: 'Ng5' }, better: ['c3', 'O-O', 'd3', 'Nc3'],
    reason: 'Ng5 leaves the knight undefended on a square the queen on d8 sees, so Qxg5 wins it.',
    keywords: [['undefended', 'not defended', 'unprotected', 'hang', 'hung', 'free', 'for nothing']],
  },
  {
    id: 'bxf7-for-a-pawn', theme: 'bad trade', source: 'Two Knights Defence, the early 4.Bxf7+ (a common beginner move)',
    moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 Bxf7+ Kxf7', player: 'w',
    mistake: { ply: 7, san: 'Bxf7+' }, better: ['Ng5', 'd3', 'Nc3', 'd4', 'O-O'],
    reason: 'Bxf7+ gives the bishop for a pawn: the king takes back and there is no attack to follow.',
    keywords: [['bishop'], ['pawn']],
  },
  {
    id: 'knight-for-pawn', theme: 'bad trade', source: 'constructed (the coach\'s original test game)',
    moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 d3 Nf6 Bg5 h6 Bh4 g5 Nxg5 hxg5 Bxg5 Be7 Nc3 d6 Qd2 Be6', player: 'w',
    mistake: { ply: 13, san: 'Nxg5' }, better: ['Bg3'],
    reason: 'Nxg5 gives a knight for a pawn: the h6 pawn takes back.',
    keywords: [['knight'], ['pawn']],
  },
  {
    id: 'back-rank-left', theme: 'back rank', source: 'constructed',
    fen: 'r5k1/5ppp/8/8/8/8/5PPP/3R2K1 b - - 0 1',
    moves: 'Ra2 Rd8#', player: 'b',
    mistake: { ply: 1, san: 'Ra2' }, better: ['h6', 'g6', 'Kf8', 'h5'],
    reason: 'The rook left the back rank, so Rd8 is mate: the king is shut in by its own pawns.',
    keywords: [['back rank', 'back-rank', 'eighth rank', '8th rank', 'luft']],
  },
  {
    id: 'back-rank-missed', theme: 'thrown win', source: 'constructed',
    fen: '6k1/5ppp/8/8/8/2q5/5PPP/4R1K1 w - - 0 1',
    moves: 'h3 Qxe1+ Kh2', player: 'w',
    mistake: { ply: 1, san: 'h3' }, better: ['Re8#'],
    reason: 'Re8 was mate on the back rank; instead the rook was left for the queen to take.',
    keywords: [['mate'], ['Re8', 'back rank', 'back-rank']],
  },
  {
    id: 'rook-skewer', theme: 'skewer', source: 'constructed',
    fen: '8/5k2/q7/8/8/8/5PP1/6KR b - - 0 1',
    moves: 'Kf6 Rh6+ Ke5 Rxa6', player: 'b',
    mistake: { ply: 1, san: 'Kf6' }, better: ['Kg6', 'Qc4', 'Qa1+'],
    reason: 'Kf6 puts the king on the same rank as the queen, and Rh6+ skewers them and wins the queen.',
    keywords: [['skewer', 'same rank', 'behind', 'Rh6']],
  },
]
