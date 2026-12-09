import { beforeEach, describe, expect, it } from 'vitest'
import { useGame } from './store'
import { gameEnd, usePlay } from './play'

const setup = (sans: string, human: 'w' | 'b', startFen?: string) => {
  useGame.getState().load({ startFen, sans: sans.split(' ').filter(Boolean), human, title: 'test' })
  usePlay.setState({ active: true, resigned: false })
}

describe('how a game against the coach ends', () => {
  beforeEach(() => usePlay.setState({ active: false, resigned: false }))

  it('says nothing while the game goes on, or when not playing the coach', () => {
    setup('e4 e5', 'w')
    expect(gameEnd()).toBeNull()
    usePlay.setState({ active: false })
    expect(gameEnd()).toBeNull()
  })

  it('declares checkmate, for the player or for the coach', () => {
    setup('f3 e5 g4 Qh4#', 'w')
    expect(gameEnd()).toEqual({ title: 'Checkmate. Vega wins.', detail: 'Your king is in check and has no legal move.', outcome: 'loss' })
    setup('f3 e5 g4 Qh4#', 'b')
    expect(gameEnd()?.title).toBe('Checkmate. You win!')
  })

  it('declares stalemate', () => {
    setup('', 'w', '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')
    expect(gameEnd()).toEqual({ title: 'Stalemate. A draw.', detail: 'Vega has no legal move but is not in check.', outcome: 'draw' })
  })

  it('declares a draw by repetition', () => {
    setup('Nf3 Nf6 Ng1 Ng8 Nf3 Nf6 Ng1 Ng8', 'w')
    expect(gameEnd()).toEqual({ title: 'Draw by repetition.', detail: 'The same position came up three times.', outcome: 'draw' })
  })

  it('declares a resignation', () => {
    setup('e4 e5', 'w')
    usePlay.setState({ resigned: true })
    expect(gameEnd()?.title).toBe('You resigned. Vega wins.')
  })
})
