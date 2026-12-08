/** Well-known openings by their first moves: the review marks book moves with them, and the coach's memory names the opening a game began with. */
import type { Color } from 'chess.js'

export type Opening = {
  id: string; name: string; eco: string; side: Color
  /** Book moves in SAN from the start position. In the trainer you play `side`'s moves; the bot answers from the book. */
  moves: string[]
  idea: string
}

export const OPENINGS: Opening[] = [
  { id: 'italian', name: 'Italian Game', eco: 'C50', side: 'w', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6', 'd3'], idea: 'Bishop eyes f7, c3 and d4 build a centre slowly.' },
  { id: 'ruy', name: 'Ruy Lopez', eco: 'C60', side: 'w', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7', 'Re1'], idea: 'Pressure the knight that defends e5; castle early and play for d4.' },
  { id: 'london', name: 'London System', eco: 'D02', side: 'w', moves: ['d4', 'd5', 'Bf4', 'Nf6', 'e3', 'e6', 'Nf3', 'c5', 'c3', 'Nc6', 'Nbd2'], idea: 'The same solid set-up against almost anything: bishop out before e3.' },
  { id: 'queens-gambit', name: "Queen's Gambit Declined", eco: 'D35', side: 'w', moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'Bg5', 'Be7', 'e3', 'O-O', 'Nf3'], idea: 'Offer the c-pawn to win the centre; pin the f6 knight.' },
  { id: 'english', name: 'English Opening', eco: 'A20', side: 'w', moves: ['c4', 'e5', 'Nc3', 'Nf6', 'g3', 'd5', 'cxd5', 'Nxd5', 'Bg2'], idea: 'A reversed Sicilian: the g2 bishop rakes the long diagonal.' },
  { id: 'scotch', name: 'Scotch Game', eco: 'C45', side: 'w', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'd4', 'exd4', 'Nxd4', 'Bc5', 'Be3', 'Qf6', 'c3'], idea: 'Open the centre at once and develop with tempo.' },
  { id: 'sicilian-najdorf', name: 'Sicilian Najdorf', eco: 'B90', side: 'b', moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6'], idea: 'Trade a wing pawn for a centre pawn; a6 keeps pieces off b5.' },
  { id: 'sicilian-dragon', name: 'Sicilian Dragon', eco: 'B70', side: 'b', moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'g6', 'Be2', 'Bg7'], idea: 'The dragon bishop on g7 breathes down the long diagonal.' },
  { id: 'french', name: 'French Defence', eco: 'C11', side: 'b', moves: ['e4', 'e6', 'd4', 'd5', 'Nc3', 'Nf6', 'Bg5', 'Be7', 'e5', 'Nfd7'], idea: 'A solid chain e6-d5; strike back later with c5 and f6.' },
  { id: 'caro-kann', name: 'Caro-Kann Defence', eco: 'B12', side: 'b', moves: ['e4', 'c6', 'd4', 'd5', 'e5', 'Bf5', 'Nf3', 'e6', 'Be2', 'c5'], idea: 'Like the French, but the light bishop gets out first.' },
  { id: 'kings-indian', name: "King's Indian Defence", eco: 'E90', side: 'b', moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7', 'e4', 'd6', 'Nf3', 'O-O', 'Be2', 'e5'], idea: 'Let White build a centre, then attack it and the king.' },
  { id: 'scandinavian', name: 'Scandinavian Defence', eco: 'B01', side: 'b', moves: ['e4', 'd5', 'exd5', 'Qxd5', 'Nc3', 'Qa5', 'd4', 'Nf6', 'Nf3', 'c6'], idea: 'Challenge e4 on move one; the queen settles on a5.' },
]

