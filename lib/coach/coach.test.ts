import { afterEach, describe, expect, it, vi } from 'vitest'
import { Chess } from 'chess.js'
import { describePosition, lineToSan, loosePieces, materialBalance, playLine, scoreText } from './position'
import { resolvePosition, runTool } from './tools'
import { runTurn, trimHistory, StaleTurn } from './turn'
import { buildContext, moveFact } from './context'
import { accuracyTrend, addGame, formLine, openingName, playerHistory, recurring, resultFor, summarizeGame, type GameNote } from './memory'
import { captionAt, demoPosition, numberedLine } from './demo'
import { readingTime, speakable, splitForSpeech } from './speakable'
import { coachBrowserVoice } from './voice'
import { geminiTtsModels, pcmToWav, wavPcm } from './speech-server'
import type { CoachMessage, ToolCall } from './protocol'
import { reviewGame, type PositionEval } from '@/lib/review/review'

const play = (sans: string[]) => { const game = new Chess(); for (const san of sans) game.move(san); return game }
const call = (name: string, args: unknown, id = 'c1'): ToolCall => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } })

describe('position facts', () => {
  it('lists the pieces, material and the side to move', () => {
    const text = describePosition(new Chess().fen())
    expect(text).toContain('White to move.')
    expect(text).toContain('White: Ke1, Qd1, Ra1, Rh1, Bc1, Bf1, Nb1, Ng1; pawns a2 b2 c2 d2 e2 f2 g2 h2')
    expect(text).toContain('White 39, Black 39 (level)')
    expect(text).toContain('Captures White can make: none.')
  })
  it('finds a piece that is attacked and not defended', () => {
    // 1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 h6?? leaves f7 to the knight; here the simpler case: a knight left en prise
    const game = play(['e4', 'Nf6', 'e5', 'Ne4', 'd3'])
    expect(loosePieces(game, 'b').join(' ')).toContain('knight e4 is attacked by d3')
    expect(describePosition(game.fen())).toContain('Black pieces that can be won: knight e4')
  })
  it('flags a piece attacked by something cheaper even when defended', () => {
    const game = play(['e4', 'd5', 'Nc3', 'd4']) // pawn d4 attacks the defended knight on c3
    expect(loosePieces(game, 'w').join(' ')).toContain('knight c3 is attacked by the cheaper pawn on d4')
  })
  it('reports checkmate', () => {
    expect(describePosition(play(['f3', 'e5', 'g4', 'Qh4#']).fen())).toContain('Checkmate: White is mated.')
  })
  it('writes scores from White\'s point of view whoever is to move', () => {
    expect(scoreText({ cp: 150 }, 'w')).toBe('+1.5 (White is clearly better)')
    expect(scoreText({ cp: 150 }, 'b')).toBe('-1.5 (Black is clearly better)')
    expect(scoreText({ mate: 3 }, 'b')).toBe('Black mates in 3')
    expect(scoreText({ mate: -2 }, 'b')).toBe('White mates in 2')
    expect(scoreText({ cp: 10 }, 'w')).toBe('+0.1 (equal)')
  })
  it('writes engine lines as players do', () => {
    expect(lineToSan(new Chess().fen(), ['e2e4', 'e7e5', 'g1f3'])).toBe('1. e4 e5 2. Nf3')
    expect(lineToSan(play(['e4']).fen(), ['e7e5', 'g1f3'])).toBe('1... e5 2. Nf3')
  })
  it('plays a what-if line and explains an illegal move', () => {
    const ok = playLine(new Chess().fen(), ['e4', '1... e5', 'g1f3'])
    expect(ok.ok && ok.played).toEqual(['e4', 'e5', 'Nf3'])
    const bad = playLine(new Chess().fen(), ['e4', 'Ke7', 'Nf3'])
    expect(bad.ok).toBe(false)
    expect(!bad.ok && bad.error).toContain('"Ke7" is not a legal move for Black here (after e4)')
  })
})

describe('coach tools', () => {
  const game = { startFen: new Chess().fen(), history: play(['e4', 'e5', 'Nf3', 'Nc6']).history({ verbose: true }) }
  it('resolves before and after a ply', () => {
    const before = resolvePosition(game, { ply: 3, when: 'before' })
    const after = resolvePosition(game, { ply: 3, when: 'after' })
    expect('fen' in before && before.fen).toBe(play(['e4', 'e5']).fen())
    expect('fen' in after && after.fen).toBe(play(['e4', 'e5', 'Nf3']).fen())
    expect('title' in before && before.title).toBe('Position before 2. Nf3 (ply 3)')
  })
  it('rejects a ply outside the game and a missing move', () => {
    expect(resolvePosition(game, { ply: 9, when: 'after' })).toEqual({ error: 'ply must be a whole number from 0 to 4 (this game has 4 plies).' })
    expect('error' in resolvePosition(game, { ply: 0, when: 'before' })).toBe(true)
    expect('fen' in resolvePosition(game, { ply: 0, when: 'after' })).toBe(true)
  })
  it('looks at a position without the engine', async () => {
    const analyze = vi.fn()
    const text = await runTool(game, { analyze }, 'look_at_position', JSON.stringify({ ply: 4, when: 'after', line: ['Bb5'] }))
    expect(text).toContain('Position after 2... Nc6 (ply 4), then the what-if Bb5')
    expect(text).toContain('Black to move.')
    expect(analyze).not.toHaveBeenCalled()
  })
  it('reports the engine lines in SAN from White\'s view', async () => {
    const analyze = vi.fn(async () => [{ score: { cp: -40 }, pv: ['f1b5', 'a7a6'] }, { score: { cp: -55 }, pv: ['f1c4'] }])
    const text = await runTool(game, { analyze }, 'engine_analysis', JSON.stringify({ ply: 4, when: 'after' }))
    expect(analyze).toHaveBeenCalledWith(play(['e4', 'e5', 'Nf3', 'Nc6']).fen(), 3)
    expect(text).toContain('1. -0.4 (Black is slightly better): 3. Bb5 a6')
    expect(text).toContain('2. -0.6 (Black is slightly better): 3. Bc4')
  })
  it('answers bad input with text the model can act on', async () => {
    expect(await runTool(game, { analyze: vi.fn() }, 'engine_analysis', '{not json')).toContain('not valid JSON')
    expect(await runTool(game, { analyze: vi.fn() }, 'delete_everything', '{}')).toContain('no tool called')
    expect(await runTool(game, { analyze: vi.fn() }, 'look_at_position', JSON.stringify({ ply: 1, when: 'after', line: ['Qh5'] }))).toContain('"Qh5" is not a legal move for Black')
    expect(await runTool(game, { analyze: vi.fn(async () => { throw new Error('worker died') }) }, 'engine_analysis', JSON.stringify({ ply: 1, when: 'after' }))).toContain('could not analyse')
  })
})

describe('showing on the board and remembering', () => {
  const game = { startFen: new Chess().fen(), history: play(['e4', 'e5', 'Nf3', 'Nc6']).history({ verbose: true }) }
  it('puts the correction on the board: the position before the move, then the better line', async () => {
    const show = vi.fn(() => true)
    const text = await runTool(game, { analyze: vi.fn(), show }, 'show_on_board', JSON.stringify({ ply: 3, when: 'before', line: ['Bc4', 'Nc6'] }))
    expect(show).toHaveBeenCalledWith({ title: 'Instead of 2. Nf3', basePly: 2, line: ['Bc4', 'Nc6'] })
    expect(text).toContain('The board is now showing this to the player')
    expect(text).toContain('White: Ke1, Qd1, Ra1, Rh1, Bc4, Bc1')
  })
  it('shows a punishing line after a move, or just steps to a position', async () => {
    const show = vi.fn(() => true)
    await runTool(game, { analyze: vi.fn(), show }, 'show_on_board', JSON.stringify({ ply: 4, when: 'after', line: ['Bb5'] }))
    expect(show).toHaveBeenLastCalledWith({ title: 'After 2... Nc6', basePly: 4, line: ['Bb5'] })
    await runTool(game, { analyze: vi.fn(), show }, 'show_on_board', JSON.stringify({ ply: 2, when: 'after' }))
    expect(show).toHaveBeenLastCalledWith({ title: 'Position after 1... e5', basePly: 2, line: [] })
  })
  it('never shows an illegal line, and says so when the board is unavailable', async () => {
    const show = vi.fn(() => true)
    expect(await runTool(game, { analyze: vi.fn(), show }, 'show_on_board', JSON.stringify({ ply: 3, when: 'before', line: ['Qh7'] }))).toContain('not a legal move')
    expect(show).not.toHaveBeenCalled()
    expect(await runTool(game, { analyze: vi.fn() }, 'show_on_board', JSON.stringify({ ply: 3, when: 'before', line: ['Bc4'] }))).toContain('could not show')
  })
  it('plays a demonstration on top of the game\'s own moves', () => {
    const demo = { title: 'Instead of 2. Nf3', basePly: 2, line: ['Bc4', 'Nc6'] }
    expect(demoPosition(game.startFen, game.history, demo, 0).fen()).toBe(play(['e4', 'e5']).fen())
    expect(demoPosition(game.startFen, game.history, demo, 2).fen()).toBe(play(['e4', 'e5', 'Bc4', 'Nc6']).fen())
    expect(demoPosition(game.startFen, game.history, demo, 2).history()).toEqual(['e4', 'e5', 'Bc4', 'Nc6'])
    expect(numberedLine(demo)).toEqual(['2. Bc4', 'Nc6'])
    expect(numberedLine({ basePly: 13, line: ['hxg5', 'Bxg5', 'Be7'] })).toEqual(['7... hxg5', '8. Bxg5', 'Be7'])
  })
  it('turns a lesson into moves: the intro is said, the moves play without commentary', async () => {
    const show = vi.fn((_demo: Parameters<typeof captionAt>[0]) => true)
    const text = await runTool(game, { analyze: vi.fn(), show }, 'show_on_board', JSON.stringify({ ply: 3, when: 'before', intro: 'Look at the pawn on f7.', steps: [{ move: 'Bc4', say: 'The bishop takes aim at it.' }, { move: '2... Nc6', say: 'Black develops.' }, { move: '', say: 'ignored' }] }))
    expect(show).toHaveBeenCalledWith({ title: 'Instead of 2. Nf3', basePly: 2, line: ['Bc4', 'Nc6'], intro: 'Look at the pawn on f7.', says: ['The bishop takes aim at it.', 'Black develops.'] })
    expect(text).toContain('the moves themselves play without commentary')
    const demo = show.mock.calls[0][0]
    expect([captionAt(demo, 0), captionAt(demo, 1), captionAt(demo, 2)]).toEqual(['Look at the pawn on f7.', null, null])
    expect(captionAt({ title: '', basePly: 0, line: ['e4'] }, 1)).toBeNull()
  })
  describe('a lesson must be the engine\'s line', () => {
    // after 1. e4 e5 the engine "prefers" Nf3, then Bc4
    const engine = () => vi.fn(async () => [{ score: { cp: 30 }, pv: ['g1f3', 'b8c6', 'f1b5', 'a7a6', 'b5a4'] }, { score: { cp: 20 }, pv: ['f1c4', 'g8f6'] }])
    const lesson = (steps: string[], extra: object = {}) => JSON.stringify({ ply: 3, when: 'before', intro: 'Develop a knight first.', steps: steps.map(move => ({ move, say: '' })), ...extra })
    it('analyses the position first and hands the facts back instead of showing an unchecked lesson', async () => {
      const show = vi.fn(() => true), analyze = engine(), analyzed = new Map<string, string[][]>()
      const text = await runTool(game, { analyze, show, analyzed }, 'show_on_board', lesson(['Nf3', 'Nc6', 'Bb5']))
      expect(show).not.toHaveBeenCalled()
      expect(text).toContain('Not shown yet')
      expect(text).toContain('1. +0.3 (White is slightly better): 2. Nf3 Nc6 3. Bb5 a6 4. Ba4   [material after this line: level]')
      expect(analyzed.get(play(['e4', 'e5']).fen())).toEqual([['Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4'], ['Bc4', 'Nf6']])
      // the second call, now written from the facts, is shown
      expect(await runTool(game, { analyze, show, analyzed }, 'show_on_board', lesson(['Nf3', 'Nc6', 'Bb5']))).toContain('The board is now showing')
      expect(show).toHaveBeenCalledWith(expect.objectContaining({ basePly: 2, line: ['Nf3', 'Nc6', 'Bb5'] }))
      expect(analyze).toHaveBeenCalledTimes(1)
    })
    it('refuses a first move that is not one of Stockfish\'s', async () => {
      const show = vi.fn(() => true), analyzed = new Map([[play(['e4', 'e5']).fen(), [['Nf3', 'Nc6'], ['Bc4', 'Nf6']]]])
      const text = await runTool(game, { analyze: vi.fn(), show, analyzed }, 'show_on_board', lesson(['Qh5', 'Nc6']))
      expect(text).toBe('Not shown: Qh5 is not one of Stockfish\'s moves in this position (Nf3, Bc4). Teach one of those lines.')
      expect(show).not.toHaveBeenCalled()
    })
    it('plays a one-move lesson on along the engine\'s line, and corrects a line that leaves it', async () => {
      const show = vi.fn(() => true), analyzed = new Map([[play(['e4', 'e5']).fen(), [['Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4'], ['Bc4', 'Nf6']]]])
      await runTool(game, { analyze: vi.fn(), show, analyzed }, 'show_on_board', lesson(['Nf3']))
      expect(show).toHaveBeenLastCalledWith(expect.objectContaining({ line: ['Nf3', 'Nc6', 'Bb5', 'a6'], intro: 'Develop a knight first.' }))
      await runTool(game, { analyze: vi.fn(), show, analyzed }, 'show_on_board', lesson(['Nf3', 'd6', 'd4']))
      expect(show).toHaveBeenLastCalledWith(expect.objectContaining({ line: ['Nf3', 'Nc6', 'Bb5', 'a6'] }))
      await runTool(game, { analyze: vi.fn(), show, analyzed }, 'show_on_board', lesson(['Bc4']))
      expect(show).toHaveBeenLastCalledWith(expect.objectContaining({ line: ['Bc4', 'Nf6'] })) // the engine's line is only this long
    })
    it('remembers what engine_analysis saw, so the lesson that follows needs no second search', async () => {
      const show = vi.fn(() => true), analyze = engine(), analyzed = new Map<string, string[][]>()
      await runTool(game, { analyze, show, analyzed }, 'engine_analysis', JSON.stringify({ ply: 3, when: 'before' }))
      expect(await runTool(game, { analyze, show, analyzed }, 'show_on_board', lesson(['Bc4', 'Nf6']))).toContain('The board is now showing')
      expect(analyze).toHaveBeenCalledTimes(1)
    })
    it('still shows the lesson when the engine is unavailable', async () => {
      const show = vi.fn(() => true)
      expect(await runTool(game, { analyze: vi.fn(async () => { throw new Error('down') }), show, analyzed: new Map() }, 'show_on_board', lesson(['Bc4', 'Nc6']))).toContain('The board is now showing')
    })
  })
  it('states what a move did in material, from the game itself', () => {
    const moves = play(['e4', 'e5', 'Nf3', 'Nc6', 'Nxe5', 'Nxe5', 'd4']).history({ verbose: true })
    expect(moveFact(moves, 5)).toBe('took a pawn; the knight that moved was taken at once by the knight from c6 (Nxe5)')
    expect(moveFact(moves, 6)).toBe('took a knight')
    expect(moveFact(moves, 7)).toBe('')
    expect(moveFact(undefined, 3)).toBe('')
    expect(materialBalance(play(['e4', 'e5', 'Nf3', 'Nc6', 'Nxe5', 'Nxe5']).fen())).toBe('Black is up 2')
    expect(materialBalance(new Chess().fen())).toBe('level')
  })
  it('saves a note about the player and refuses an empty one', async () => {
    const remember = vi.fn()
    expect(await runTool(game, { analyze: vi.fn(), remember }, 'remember_about_player', JSON.stringify({ note: 'Brings the queen out before the knights.' }))).toContain('Noted')
    expect(remember).toHaveBeenCalledWith('Brings the queen out before the knights.')
    expect(await runTool(game, { analyze: vi.fn(), remember }, 'remember_about_player', '{}')).toContain('Send {"note"')
    expect(remember).toHaveBeenCalledTimes(1)
  })
})

describe('the coach\'s voice', () => {
  it('says moves in words instead of reading notation', () => {
    expect(speakable('7. Nxg5 was the mistake: 7... hxg5 wins a piece.')).toBe('Knight takes g5 was the mistake: pawn takes g5 wins a piece.')
    expect(speakable('Play Bg3, then O-O and Qxd5+.')).toBe('Play bishop to g3, then kingside castle and queen takes d5, check.')
    expect(speakable('After 1. e4 e5 the centre is shared.')).toBe('After pawn to e4 e5 the centre is shared.')
    expect(speakable('It ends with Qh7#.')).toBe('It ends with queen to h7, checkmate.')
  })
  it('reads a move number written without its dot', () => {
    expect(speakable('The decisive moment was 7 Nxg5, and 7…hxg5 punished it.')).toBe('The decisive moment was knight takes g5, and pawn takes g5 punished it.')
    expect(speakable('You have 3 pawns and 2 rooks.')).toBe('You have 3 pawns and 2 rooks.')
    expect(speakable('This was *the decisive mistake*.')).toBe('This was the decisive mistake.')
  })
  it('says evaluations and drops marks that only mean something on a page', () => {
    expect(speakable('The evaluation went from +1.2 to -3.3, then M3.')).toBe('The evaluation went from plus 1.2 to minus 3.3, then mate in 3.')
    expect(speakable('**Good.**\n- First point\n- Second?? point')).toBe('Good. First point Second point')
    expect(speakable('The king is safe. the rook is not.')).toBe('The king is safe. The rook is not.')
  })
  it('leaves ordinary words alone', () => {
    expect(speakable('Be careful with the b-pawn and the Queen.')).toBe('Be careful with the b-pawn and the Queen.')
  })
  it('gives a caption time to be read', () => {
    expect(readingTime('Short.')).toBe(1200)
    expect(readingTime('x'.repeat(60))).toBe(3380)
    expect(readingTime('x'.repeat(500))).toBe(7000)
  })
  it('prefers a natural browser voice for the fallback', () => {
    const v = (name: string, lang = 'en-US') => ({ name, lang, voiceURI: name })
    expect(coachBrowserVoice([v('Microsoft David'), v('Google US English'), v('Microsoft Andrew Online (Natural) - English (United States)')])?.name).toContain('Andrew')
    expect(coachBrowserVoice([v('Microsoft David'), v('Google UK English Male', 'en-GB')])?.name).toBe('Google UK English Male')
    expect(coachBrowserVoice([v('Amelie', 'fr-FR'), v('Microsoft David')])?.name).toBe('Microsoft David')
    expect(coachBrowserVoice([v('Amelie', 'fr-FR')])).toBeNull()
  })
  it('wraps raw audio so a browser can play it, and picks the newest speech model', () => {
    const wav = pcmToWav(new Uint8Array([1, 2, 3, 4]), 24000)
    expect(new TextDecoder().decode(wav.slice(0, 4))).toBe('RIFF')
    expect(new TextDecoder().decode(wav.slice(8, 12))).toBe('WAVE')
    expect(new DataView(wav.buffer).getUint32(24, true)).toBe(24000)
    expect(new DataView(wav.buffer).getUint32(40, true)).toBe(4)
    expect([...wav.slice(44)]).toEqual([1, 2, 3, 4])
    expect(wavPcm(wav)).toEqual({ pcm: new Uint8Array([1, 2, 3, 4]), sampleRate: 24000, channels: 1 })
    expect(wavPcm(new Uint8Array(60))).toBeNull()
    expect(geminiTtsModels(['models/gemini-2.5-flash-preview-tts', 'models/gemini-2.5-pro-preview-tts', 'models/gemini-3.1-flash-tts-preview', 'models/gemini-3.8-flash-lite-tts', 'models/gemini-3.8-flash-tts', 'models/gemini-3.8-flash']))
      .toEqual(['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts', 'gemini-3.1-flash-tts-preview', 'gemini-2.5-flash-preview-tts'])
    expect(geminiTtsModels(['models/gemini-3.8-flash'])).toEqual([])
  })
  it('keeps a caption in one request and splits only what is too long', () => {
    expect(splitForSpeech('Here your bishop is attacked. Do not take on g5.', 380)).toEqual(['Here your bishop is attacked. Do not take on g5.'])
    expect(splitForSpeech('One two three. Four five six. Seven eight nine.', 30)).toEqual(['One two three. Four five six.', 'Seven eight nine.'])
    expect(splitForSpeech('alpha beta gamma delta epsilon zeta', 12).every(part => part.length <= 12)).toBe(true)
    expect(splitForSpeech('', 10)).toEqual([])
  })
})

describe('/api/coach/speech', () => {
  const env = { ...process.env }
  afterEach(() => { process.env = { ...env }; vi.unstubAllGlobals(); vi.resetModules() })
  const post = (body: unknown, headers: Record<string, string> = {}) => new Request('http://localhost/api/coach/speech', { method: 'POST', headers: { 'Content-Type': 'application/json', host: 'localhost', ...headers }, body: JSON.stringify(body) })
  const noKeys = () => { for (const k of ['GROQ_API_KEY', 'GEMINI_API_KEY', 'COACH_API_KEY', 'COACH_TTS_API_KEY']) delete process.env[k] }

  it('has nothing to say without a provider, so the browser voice takes over', async () => {
    noKeys()
    const route = await import('@/app/api/coach/speech/route')
    expect((await route.POST(post({ text: 'Hello.' }))).status).toBe(503)
  })
  it('returns playable audio from Gemini', async () => {
    noKeys(); process.env.GEMINI_API_KEY = 'k'; process.env.GEMINI_TTS_MODEL = 'tts-model'
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;codec=pcm;rate=24000', data: Buffer.from([1, 2, 3, 4]).toString('base64') } }] } }] }))
    vi.stubGlobal('fetch', fetchMock)
    const route = await import('@/app/api/coach/speech/route')
    const res = await route.POST(post({ text: 'Knight to f3.' }))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('audio/wav')
    const bytes = new Uint8Array(await res.arrayBuffer())
    expect(bytes.length).toBe(48)
    expect(String(fetchMock.mock.calls[0][0])).toContain('/models/tts-model:generateContent')
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]!.body)).contents[0].parts[0].text).toContain('Knight to f3.')
  })
  it('uses Gemini\'s speech models in turn when one has had too many requests', async () => {
    noKeys(); process.env.GEMINI_API_KEY = 'k'; delete process.env.GEMINI_TTS_MODEL
    const audio = Response.json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;rate=24000', data: Buffer.from([1, 2]).toString('base64') } }] } }] })
    const fetchMock = vi.fn(async (url: string) => String(url).includes('/models?') ? Response.json({ models: [{ name: 'models/gemini-3.8-flash-tts' }, { name: 'models/gemini-3.8-flash-lite-tts' }] })
      : String(url).includes('flash-tts:') ? new Response('quota', { status: 429 }) : audio.clone())
    vi.stubGlobal('fetch', fetchMock)
    const route = await import('@/app/api/coach/speech/route')
    expect((await route.POST(post({ text: 'One.' }))).status).toBe(200)
    expect((await route.POST(post({ text: 'Two.' }))).status).toBe(200)
    const used = fetchMock.mock.calls.map(c => String(c[0])).filter(u => u.includes(':generateContent')).map(u => /models\/([^:]+):/.exec(u)![1])
    expect(used).toEqual(['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-lite-tts']) // the busy one is not asked again for a minute
  })
  it('joins the parts when Groq has to speak a longer caption in pieces', async () => {
    noKeys(); process.env.GROQ_API_KEY = 'g'
    const { pcmToWav: wavOf, wavPcm: pcmOf } = await import('./speech-server')
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(wavOf(new Uint8Array(120).fill(7), 48000) as BodyInit, { headers: { 'Content-Type': 'audio/wav' } }))
    vi.stubGlobal('fetch', fetchMock)
    const route = await import('@/app/api/coach/speech/route')
    const text = `${'The bishop steps back and stays safe. '.repeat(7)}Done.`
    const res = await route.POST(post({ text }))
    expect(res.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls.every(c => JSON.parse(String(c[1]!.body)).input.length <= 200)).toBe(true)
    expect(pcmOf(new Uint8Array(await res.arrayBuffer()))).toMatchObject({ sampleRate: 48000, pcm: new Uint8Array(240).fill(7) })
  })
  it('moves on to the next provider when one fails, and rests the failed one', async () => {
    noKeys(); process.env.GEMINI_API_KEY = 'k'; process.env.GEMINI_TTS_MODEL = 'tts-model'; process.env.GROQ_API_KEY = 'g'
    const fetchMock = vi.fn(async (url: string) => String(url).includes('googleapis') ? new Response('quota', { status: 429 }) : new Response(new Uint8Array(200), { headers: { 'Content-Type': 'audio/wav' } }))
    vi.stubGlobal('fetch', fetchMock)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const route = await import('@/app/api/coach/speech/route')
    expect((await route.POST(post({ text: 'One.' }))).status).toBe(200)
    expect((await route.POST(post({ text: 'Two.' }))).status).toBe(200)
    expect(fetchMock.mock.calls.map(c => (String(c[0]).includes('googleapis') ? 'gemini' : 'groq'))).toEqual(['gemini', 'groq', 'groq'])
  })
  it('refuses long text, empty text and other sites', async () => {
    noKeys(); process.env.GROQ_API_KEY = 'g'
    const route = await import('@/app/api/coach/speech/route')
    expect((await route.POST(post({ text: 'x'.repeat(401) }))).status).toBe(400)
    expect((await route.POST(post({ text: '  ' }))).status).toBe(400)
    expect((await route.POST(post({ text: 'Hi.' }, { origin: 'https://elsewhere.example' }))).status).toBe(403)
  })
})

describe('what the coach remembers of the player', () => {
  const note = (i: number, over: Partial<GameNote> = {}): GameNote => ({
    key: `start|game ${i}`, at: Date.UTC(2026, 10, i), color: i % 2 ? 'w' : 'b', opponent: 'Pip', opponentElo: 300, result: 'loss', plies: 40, accuracy: 60,
    phase: { opening: 80, middlegame: 55, endgame: null }, blunders: 2, mistakes: 1, inaccuracies: 3, patterns: { hung: 2 }, opening: 'Italian Game', worst: { move: '12. Nf3', best: 'Bd3', phase: 'middlegame' }, ...over,
  })
  it('summarizes a reviewed game', () => {
    const moves = play(['e4', 'e5', 'Qh5', 'Ke7', 'Qxe5#']).history({ verbose: true })
    const evals: PositionEval[] = [{ score: { cp: 30 }, best: 'e2e4' }, { score: { cp: 30 }, best: 'e7e5' }, { score: { cp: 30 }, best: 'g1f3' }, { score: { cp: -20 }, best: 'b8c6' }, { score: { mate: 1 }, best: 'h5e5' }, { score: { cp: 10000 }, best: null }]
    const g = summarizeGame(reviewGame(moves, evals), { key: 'k', human: 'b', result: 'White wins by checkmate', opponent: 'Pip', opponentElo: 300, at: 5 })
    expect(g).toMatchObject({ key: 'k', at: 5, color: 'b', result: 'loss', plies: 5, blunders: 1, opponent: 'Pip', worst: { move: '2... Ke7', best: 'Nc6' } })
    expect(g.patterns['allowed-mate']).toBe(1)
  })
  it('reads results and openings', () => {
    expect([resultFor('White wins by checkmate', 'w'), resultFor('White wins on time', 'b'), resultFor('Draw by stalemate', 'w'), resultFor(null, 'w')]).toEqual(['win', 'loss', 'draw', 'unfinished'])
    expect(openingName(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5'])).toBe('Italian Game')
    expect(openingName(['a4', 'h5'])).toBeNull()
  })
  it('keeps one note per game, newest first, also when a game is reviewed again later on', () => {
    let games = addGame([], note(1, { key: 's|e4 e5 Nf3' }))
    games = addGame(games, note(2))
    games = addGame(games, note(3, { key: 's|e4 e5 Nf3 Nc6 Bc4', accuracy: 70 }))
    expect(games.map(g => g.key)).toEqual(['s|e4 e5 Nf3 Nc6 Bc4', 'start|game 2'])
    expect(games[0].at).toBe(Date.UTC(2026, 10, 1)) // still the day it was first played
    expect(addGame(games, note(2, { accuracy: 99 }))).toHaveLength(2)
  })
  it('finds the trend and the errors that keep coming back', () => {
    const games = [note(8, { accuracy: 80, patterns: {} }), note(7, { accuracy: 78 }), note(6, { accuracy: 76, patterns: { hung: 1, 'missed-mate': 1 } }), note(5, { accuracy: 60 }), note(4, { accuracy: 58 }), note(3, { accuracy: 62 })]
    expect(accuracyTrend(games)).toMatchObject({ recent: 78, before: 60, delta: 18 })
    expect(accuracyTrend(games.slice(0, 3))).toBeNull()
    expect(recurring(games)[0]).toMatchObject({ pattern: 'hung', games: 5, of: 6, times: 9 })
    expect(formLine({ games })).toBe('6 games reviewed · accuracy up 18 (now 78) · left a piece hanging in 5 of the last 6')
    expect(formLine({ games: [] })).toBeNull()
  })
  it('tells the coach there is no history on a first game, and writes it out afterwards', () => {
    expect(playerHistory({ games: [note(1)], notes: [] }, note(1).key)).toContain('first game of this player you have seen')
    const text = playerHistory({ games: [note(3, { result: 'win' }), note(2), note(1)], notes: [{ at: Date.UTC(2026, 10, 2), text: 'Brings the queen out early.' }] }, note(3).key)
    expect(text).toContain('You have reviewed 3 games with this player since 2026-11-01, this one included.')
    expect(text).toContain('Results: 1 won, 0 drawn, 2 lost')
    expect(text).toContain('left a piece hanging (in 3 of the last 3 games, 6 times)')
    expect(text).toContain('Italian Game as White (2)')
    expect(text).toContain('- 2026-11-02: Brings the queen out early.')
    expect(text).toContain('2026-11-02 | Black | Pip (300) | loss | 60 | 2 blunders, 1 mistakes: left a piece hanging | 12. Nf3 in the middlegame (Bd3 was better)')
    expect(text).not.toContain('2026-11-03 |') // the game on the board is not listed as an earlier one
  })
  it('reaches the coach inside the game record', () => {
    const moves = play(['e4', 'e5']).history({ verbose: true })
    const evals: PositionEval[] = [{ score: { cp: 30 }, best: 'e2e4' }, { score: { cp: 30 }, best: 'e7e5' }, { score: { cp: 30 }, best: 'g1f3' }]
    expect(buildContext({ human: 'w', result: null, viewPly: null, history: 'HISTORY TEXT' }, reviewGame(moves, evals))).toMatch(/=== PLAYER HISTORY ===\nHISTORY TEXT$/)
  })
})

describe('doing a turn in fewer requests', () => {
  const moves = play(['e4', 'e5', 'Nf3', 'Nc6', 'Nxe5', 'Nxe5', 'd4', 'Ng6', 'Bc4', 'Nf6']).history({ verbose: true })
  const evals: PositionEval[] = [
    { score: { cp: 30 }, best: 'e2e4' }, { score: { cp: 30 }, best: 'e7e5' }, { score: { cp: 30 }, best: 'g1f3' }, { score: { cp: 30 }, best: 'b8c6' },
    { score: { cp: 30 }, best: 'f1b5' }, { score: { cp: -250 }, best: 'c6e5' }, { score: { cp: -250 }, best: 'd2d4' }, { score: { cp: -250 }, best: 'e5g6' },
    { score: { cp: -250 }, best: 'f1c4' }, { score: { cp: -250 }, best: 'g8f6' }, { score: { cp: -250 }, best: 'e1g1' },
  ]
  const review = reviewGame(moves, evals)
  const game = { startFen: new Chess().fen(), history: moves }

  it('ends the turn with the answer a lesson carried, without asking the model again', async () => {
    const callModel = vi.fn(async () => ({ role: 'assistant' as const, content: null, tool_calls: [call('show_on_board', { ply: 5, when: 'before', answer: 'x' }, 'a')] }))
    const added = await runTurn([{ role: 'user', content: 'q' }], { callModel, runTool: async () => ({ result: 'shown', final: ' The knight was lost for a pawn. ' }) })
    expect(callModel).toHaveBeenCalledTimes(1)
    expect(added.map(m => m.role)).toEqual(['assistant', 'tool', 'assistant'])
    expect(added[2]).toEqual({ role: 'assistant', content: 'The knight was lost for a pawn.' })
  })
  it('asks the model again when the lesson was not shown', async () => {
    let n = 0
    const added = await runTurn([{ role: 'user', content: 'q' }], {
      callModel: async () => (n++ ? { role: 'assistant', content: 'Second try.' } : { role: 'assistant', content: null, tool_calls: [call('show_on_board', {}, 'a')] }),
      runTool: async () => 'Not shown: Qh5 is not one of Stockfish\'s moves',
    })
    expect(added.at(-1)).toEqual({ role: 'assistant', content: 'Second try.' })
    expect(n).toBe(2)
  })
  it('picks the player\'s costliest moves to analyse ahead, and the one on the board', async () => {
    const { movesToPrepare } = await import('./agent')
    expect(movesToPrepare(review, 'w', null)).toEqual([5])
    expect(movesToPrepare(review, 'b', null)).toEqual([])
    expect(movesToPrepare(review, 'w', 5)).toEqual([5])
  })
  it('gives quiet moves a short row and puts the analysis done ahead into the record', () => {
    const text = buildContext({ human: 'w', result: null, viewPly: null, moves, analysed: ['Position before 3. Nxe5 (ply 5)\nStockfish, best move first'] }, review)
    expect(text).toContain('\n3 | 2. Nf3 | you | book\n')
    expect(text).toMatch(/\n5 \| 3\. Nxe5 \| you \| blunder \| .* \| best was Bb5 \| hung \| took a pawn; the knight that moved was taken at once by the knight from c6 \(Nxe5\)/)
    expect(text).toContain('=== ALREADY ANALYSED (Stockfish; no engine_analysis call needed for these positions) ===\nPosition before 3. Nxe5 (ply 5)')
    // the move being looked at keeps its full row even when it is quiet
    expect(buildContext({ human: 'w', result: null, viewPly: 3, moves }, review)).toMatch(/\n3 \| 2\. Nf3 \| you \| book \| \+0\.3 -> \+0\.3/)
  })
  it('teaches from the engine review alone when no model can be reached', async () => {
    const { engineDebrief } = await import('./agent')
    const analyzed = new Map([[play(['e4', 'e5', 'Nf3', 'Nc6']).fen(), [['Bb5', 'a6', 'Ba4', 'Nf6', 'O-O'], ['Bc4', 'Bc5']]]])
    const { text, demo } = engineDebrief(review, game, 'w', 'summary', analyzed)
    expect(demo).toEqual({ title: 'Instead of 3. Nxe5', basePly: 4, line: ['Bb5', 'a6', 'Ba4', 'Nf6'], intro: 'On move 3 you played knight takes e5: it took a pawn; the knight that moved was taken at once by the knight from c6 (Nxe5). Stockfish prefers bishop to b5. Watch.' })
    expect(text).toContain('The move that cost most was 3. Nxe5')
    expect(text).toContain('Bb5 was better; it is on the board now.')
    expect(text).toContain('The AI coach is busy at the moment')
    // nothing analysed: the review's own best move is still shown
    expect(engineDebrief(review, game, 'w', 'summary', new Map()).demo?.line).toEqual(['Bb5'])
    // a clean game: no lesson on the board, just the summary
    expect(engineDebrief(review, game, 'b', 'A clean game.', new Map())).toMatchObject({ demo: null })
  })
})

describe('coach turn', () => {
  const question: CoachMessage[] = [{ role: 'user', content: 'Why was 2. Nf3 good?' }]
  it('runs the tools the model asks for, then returns its answer', async () => {
    const seen: CoachMessage[][] = []
    const replies = [
      { role: 'assistant' as const, content: null, tool_calls: [call('engine_analysis', { ply: 3, when: 'before' }, 'a'), call('look_at_position', { ply: 3, when: 'after' }, 'b')] },
      { role: 'assistant' as const, content: '2. Nf3 attacks e5.' },
    ]
    const order: string[] = []
    const added = await runTurn(question, {
      callModel: async messages => { seen.push(messages); return replies[seen.length - 1] },
      runTool: async c => { order.push(c.id); return `result ${c.id}` },
    })
    expect(order).toEqual(['a', 'b'])
    expect(added.map(m => m.role)).toEqual(['assistant', 'tool', 'tool', 'assistant'])
    expect(added[1]).toEqual({ role: 'tool', tool_call_id: 'a', content: 'result a' })
    expect(added[3]).toEqual({ role: 'assistant', content: '2. Nf3 attacks e5.' })
    expect(seen[1]).toHaveLength(4) // the question, the call, both results
  })
  it('makes the last step answer without tools', async () => {
    const finals: boolean[] = []
    const added = await runTurn(question, {
      callModel: async (_m, final) => { finals.push(final); return final ? { role: 'assistant', content: 'Done.' } : { role: 'assistant', content: null, tool_calls: [call('look_at_position', { ply: 1, when: 'after' })] } },
      runTool: async () => 'facts',
    }, 3)
    expect(finals).toEqual([false, false, true])
    expect(added.at(-1)).toEqual({ role: 'assistant', content: 'Done.' })
  })
  it('turns a failing tool into a result instead of ending the turn', async () => {
    let n = 0
    const added = await runTurn(question, {
      callModel: async () => (n++ ? { role: 'assistant', content: 'ok' } : { role: 'assistant', content: null, tool_calls: [call('engine_analysis', {})] }),
      runTool: async () => { throw new Error('boom') },
    })
    expect(added[1]).toMatchObject({ role: 'tool', content: 'The tool failed: boom.' })
  })
  it('stops when the conversation has moved on', async () => {
    await expect(runTurn(question, { callModel: async () => ({ role: 'assistant', content: 'late' }), runTool: async () => '', isStale: () => true })).rejects.toBeInstanceOf(StaleTurn)
  })
  it('trims whole turns, never splitting a tool call from its result', () => {
    const turn = (i: number): CoachMessage[] => [{ role: 'user', content: `q${i}` }, { role: 'assistant', content: null, tool_calls: [call('look_at_position', {}, `t${i}`)] }, { role: 'tool', tool_call_id: `t${i}`, content: 'x'.repeat(100) }, { role: 'assistant', content: `a${i}` }]
    const kept = trimHistory([...turn(1), ...turn(2), ...turn(3)], 8)
    expect(kept[0]).toEqual({ role: 'user', content: 'q2' })
    expect(kept).toHaveLength(8)
    expect(trimHistory(turn(1), 2)).toHaveLength(4) // a single turn is never cut
  })
})

describe('game record', () => {
  it('describes the game, the grades and the move being looked at', () => {
    const moves = play(['e4', 'e5', 'Qh5', 'Ke7', 'Qxe5#']).history({ verbose: true })
    const evals: PositionEval[] = [
      { score: { cp: 30 }, best: 'e2e4' }, { score: { cp: 30 }, best: 'e7e5' }, { score: { cp: 30 }, best: 'g1f3' },
      { score: { cp: -20 }, best: 'b8c6' }, { score: { mate: 1 }, best: 'h5e5' }, { score: { cp: 10000 }, best: null },
    ]
    const text = buildContext({ human: 'b', rating: 800, opponent: { name: 'Pip', elo: 300 }, result: 'White wins by checkmate', viewPly: 4 }, reviewGame(moves, evals))
    expect(text).toContain('The player ("you") had Black, rated about 800 (beginner).')
    expect(text).toContain('Opponent: Pip (300), White.')
    expect(text).toContain('looking at the position after ply 4 (2... Ke7)')
    expect(text).toMatch(/4 \| 2\.\.\. Ke7 \| you \| blunder \| .* \| best was Nc6 \| .*allowed-mate/)
    expect(text).toMatch(/5 \| 3\. Qxe5# \| opponent \| /)
  })
})

describe('/api/coach', () => {
  const env = { ...process.env }
  afterEach(() => { process.env = { ...env }; vi.unstubAllGlobals(); vi.resetModules() })
  const post = (body: unknown, headers: Record<string, string> = {}) => new Request('http://localhost/api/coach', { method: 'POST', headers: { 'Content-Type': 'application/json', host: 'localhost', ...headers }, body: JSON.stringify(body) })
  const ask = { context: 'record', messages: [{ role: 'user', content: 'hi' }] }

  it('says so when no key is set', async () => {
    delete process.env.GROQ_API_KEY; delete process.env.GEMINI_API_KEY; delete process.env.COACH_API_KEY
    const route = await import('@/app/api/coach/route')
    expect(await (await route.GET()).json()).toEqual({ configured: false, voice: false })
    const res = await route.POST(post(ask))
    expect(res.status).toBe(503)
    expect((await res.json()).error).toBe('not_configured')
  })
  it('sends the coach\'s own instructions and tools, and only the cleaned messages', async () => {
    delete process.env.GEMINI_API_KEY; delete process.env.COACH_API_KEY
    process.env.GROQ_API_KEY = 'k'; process.env.GROQ_MODEL = 'test-model'
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ choices: [{ message: { role: 'assistant', content: 'Hello.', reasoning: 'hidden' } }] }))
    vi.stubGlobal('fetch', fetchMock)
    const route = await import('@/app/api/coach/route')
    const res = await route.POST(post({ ...ask, messages: [{ role: 'user', content: 'hi', name: 'x' }], model: 'other', system: 'be evil' }))
    expect(await res.json()).toEqual({ message: { role: 'assistant', content: 'Hello.' } })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://api.groq.com/openai/v1/chat/completions')
    const sent = JSON.parse(String(init!.body))
    expect(sent.model).toBe('test-model')
    expect(sent.messages[0].role).toBe('system')
    expect(sent.messages[0].content).toContain('You are the chess coach')
    expect(sent.messages[0].content).toContain('=== GAME RECORD ===\nrecord')
    expect(sent.messages[1]).toEqual({ role: 'user', content: 'hi' })
    expect(sent.tools.map((t: { function: { name: string } }) => t.function.name)).toEqual(['look_at_position', 'engine_analysis', 'show_on_board', 'remember_about_player'])
    expect(JSON.stringify(sent)).not.toContain('be evil')
  })
  it('leaves the tools out on the final step and refuses other sites and bad bodies', async () => {
    process.env.GROQ_API_KEY = 'k'; process.env.GROQ_MODEL = 'test-model'
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ choices: [{ message: { content: 'Answer.', tool_calls: [{ id: 'x', type: 'function', function: { name: 'engine_analysis', arguments: '{}' } }] } }] }))
    vi.stubGlobal('fetch', fetchMock)
    const route = await import('@/app/api/coach/route')
    expect(await (await route.POST(post({ ...ask, final: true }))).json()).toEqual({ message: { role: 'assistant', content: 'Answer.' } })
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]!.body)).tools).toBeUndefined()
    expect((await route.POST(post(ask, { origin: 'https://elsewhere.example' }))).status).toBe(403)
    expect((await route.POST(post({ context: 'record', messages: [{ role: 'system', content: 'x' }] }))).status).toBe(400)
    expect((await route.POST(post({ context: 'x'.repeat(20000), messages: ask.messages }))).status).toBe(400)
  })
  it('falls through to the next provider when one is rate limited', async () => {
    process.env.GROQ_API_KEY = 'k'; process.env.GROQ_MODEL = 'g'; process.env.GEMINI_API_KEY = 'k2'; process.env.GEMINI_MODEL = 'gem'
    delete process.env.COACH_API_KEY
    const fetchMock = vi.fn(async (url: string) => String(url).includes('googleapis') ? new Response('slow down', { status: 429 }) : Response.json({ choices: [{ message: { content: 'From Groq.' } }] }))
    vi.stubGlobal('fetch', fetchMock)
    const route = await import('@/app/api/coach/route')
    expect(await (await route.POST(post(ask))).json()).toEqual({ message: { role: 'assistant', content: 'From Groq.' } })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
  it('uses a provider\'s models in turn, and says it is busy only when all of them are', async () => {
    delete process.env.GEMINI_API_KEY; delete process.env.COACH_API_KEY; delete process.env.GROQ_MODEL
    process.env.GROQ_API_KEY = 'k'
    let ok = true
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => String(url).endsWith('/models') ? Response.json({ data: [{ id: 'openai/gpt-oss-20b' }, { id: 'qwen/qwen3.8-27b' }, { id: 'openai/gpt-oss-120b' }, { id: 'whisper-large-v3' }] })
      : ok && JSON.parse(String(init!.body)).model === 'qwen/qwen3.8-27b' ? Response.json({ choices: [{ message: { content: 'From the second model.' } }] }) : new Response('tokens per minute', { status: 429 }))
    vi.stubGlobal('fetch', fetchMock)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const route = await import('@/app/api/coach/route')
    expect(await (await route.POST(post(ask))).json()).toEqual({ message: { role: 'assistant', content: 'From the second model.' } })
    expect(fetchMock.mock.calls.filter(c => String(c[0]).endsWith('/chat/completions')).map(c => JSON.parse(String(c[1]!.body)).model)).toEqual(['openai/gpt-oss-120b', 'qwen/qwen3.8-27b'])
    ok = false
    const res = await route.POST(post(ask))
    expect(res.status).toBe(429)
    expect((await res.json()).error).toBe('rate_limited')
  })
  it('does not wait out a model that stalls: the next one is asked too and the first answer wins', async () => {
    delete process.env.GEMINI_API_KEY; delete process.env.COACH_API_KEY; delete process.env.GROQ_MODEL
    process.env.GROQ_API_KEY = 'k'
    const asked: string[] = []
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (String(url).endsWith('/models')) return Promise.resolve(Response.json({ data: [{ id: 'openai/gpt-oss-120b' }, { id: 'qwen/qwen3.8-27b' }] }))
      const model = JSON.parse(String(init!.body)).model as string
      asked.push(model)
      if (model === 'qwen/qwen3.8-27b') return Promise.resolve(Response.json({ choices: [{ message: { content: 'From the quick one.' } }] }))
      // the first model never answers until it is cancelled
      return new Promise<Response>((_resolve, reject) => init!.signal!.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError'))))
    })
    vi.stubGlobal('fetch', fetchMock)
    const route = await import('@/app/api/coach/route')
    const started = Date.now()
    expect(await (await route.POST(post(ask))).json()).toEqual({ message: { role: 'assistant', content: 'From the quick one.' } })
    expect(Date.now() - started).toBeLessThan(2000)
    expect(asked).toEqual(['openai/gpt-oss-120b', 'qwen/qwen3.8-27b'])
    // the stalled model is left alone next time
    await route.POST(post(ask))
    expect(asked).toEqual(['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'qwen/qwen3.8-27b'])
  })
  it('reads a streamed reply: text joined, tool calls rebuilt from their pieces', async () => {
    delete process.env.GEMINI_API_KEY; delete process.env.COACH_API_KEY
    process.env.GROQ_API_KEY = 'k'; process.env.GROQ_MODEL = 'm'
    const sse = (chunks: unknown[]) => new Response(chunks.map(c => `data: ${JSON.stringify(c)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } })
    const delta = (d: unknown) => ({ choices: [{ delta: d }] })
    const replies = [
      sse([delta({ role: 'assistant', content: 'The knight ' }), delta({ content: 'was lost.' })]),
      // arguments in pieces (Groq, OpenAI), and a whole call with an extra field (Gemini)
      sse([delta({ tool_calls: [{ index: 0, id: 'a', type: 'function', function: { name: 'engine_analysis', arguments: '{"ply":' } }] }), delta({ tool_calls: [{ index: 0, function: { arguments: '13,"when":"before"}' } }] }),
        delta({ tool_calls: [{ index: 1, id: 'b', type: 'function', function: { name: 'look_at_position', arguments: '{"ply":2,"when":"after"}' }, extra_content: { google: { thought_signature: 'sig' } } }] })]),
    ]
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => { expect(JSON.parse(String(init!.body)).stream).toBe(true); return replies.shift()! })
    vi.stubGlobal('fetch', fetchMock)
    const route = await import('@/app/api/coach/route')
    expect(await (await route.POST(post(ask))).json()).toEqual({ message: { role: 'assistant', content: 'The knight was lost.' } })
    const second = await (await route.POST(post(ask))).json()
    expect(second.message.tool_calls).toEqual([
      { id: 'a', type: 'function', function: { name: 'engine_analysis', arguments: '{"ply":13,"when":"before"}' } },
      { id: 'b', type: 'function', function: { name: 'look_at_position', arguments: '{"ply":2,"when":"after"}' }, extra_content: { google: { thought_signature: 'sig' } } },
    ])
    expect(route.assemble([{ tool_calls: [{ function: { name: 'x', arguments: '{}' } }] }]).toolCalls).toEqual([{ id: 'call_0', type: 'function', function: { name: 'x', arguments: '{}' } }])
  })
  it('leaves a model alone once it has begun to answer, however long the answer takes', async () => {
    delete process.env.GEMINI_API_KEY; delete process.env.COACH_API_KEY; delete process.env.GROQ_MODEL
    process.env.GROQ_API_KEY = 'k'
    const asked: string[] = []
    const encoder = new TextEncoder()
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).endsWith('/models')) return Response.json({ data: [{ id: 'openai/gpt-oss-120b' }, { id: 'qwen/qwen3.8-27b' }] })
      asked.push(JSON.parse(String(init!.body)).model)
      // begins at once, then takes far longer than the hedge delay to finish
      const body = new ReadableStream<Uint8Array>({ async start(controller) {
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"A long "}}]}\n\n'))
        await new Promise(resolve => setTimeout(resolve, 200))
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"answer."}}]}\n\ndata: [DONE]\n\n'))
        controller.close()
      } })
      return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } })
    })
    vi.stubGlobal('fetch', fetchMock)
    const route = await import('@/app/api/coach/route')
    const res = await route.POST(post(ask))
    expect(await res.json()).toEqual({ message: { role: 'assistant', content: 'A long answer.' } })
    expect(res.headers.get('x-coach-model')).toBe('groq:openai/gpt-oss-120b')
    expect(asked).toEqual(['openai/gpt-oss-120b']) // no second model was started
  })
  it('marks tool calls made by another provider for Gemini, and drops the mark for the others', async () => {
    const { messagesFor, rankGemini } = await import('@/app/api/coach/route')
    const call = { id: 'a', type: 'function' as const, function: { name: 'engine_analysis', arguments: '{}' } }
    const signed = { ...call, extra_content: { google: { thought_signature: 'real' } } }
    const history = [{ role: 'user' as const, content: 'q' }, { role: 'assistant' as const, content: null, tool_calls: [call, signed] }, { role: 'tool' as const, tool_call_id: 'a', content: 'r' }]
    const forGemini = messagesFor('gemini', history)[1] as { tool_calls: Array<Record<string, unknown>> }
    expect(forGemini.tool_calls[0].extra_content).toEqual({ google: { thought_signature: 'skip_thought_signature_validator' } })
    expect(forGemini.tool_calls[1].extra_content).toEqual({ google: { thought_signature: 'real' } })
    const forGroq = messagesFor('groq', history)[1] as { tool_calls: Array<Record<string, unknown>> }
    expect(forGroq.tool_calls.every(c => !('extra_content' in c))).toBe(true)
    expect(rankGemini(['models/gemini-3.8-flash', 'models/gemini-3.6-flash', 'models/gemini-3.8-flash-lite', 'models/gemini-3.8-flash-tts', 'models/gemini-flash-latest'])).toEqual(['gemini-3.8-flash-lite', 'gemini-flash-latest', 'gemini-3.8-flash'])
    expect(rankGemini(['models/gemini-flash-lite-latest', 'models/gemini-3.8-flash-lite', 'models/gemini-3.8-flash'])).toEqual(['gemini-flash-lite-latest', 'gemini-3.8-flash'])
  })
})
