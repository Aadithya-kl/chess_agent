# Chess Coach Agent

**An agentic AI chess coach grounded in Stockfish.** Final project for CDS405 Agentic AI & Autonomous Intelligence (instructor: Kartavya Sathish Sonar). K. L. Aadithya, PRN 230200017. Solo project.

You upload a chess game and Stockfish reviews it in your browser. The coach, a language-model agent called Vega, then walks you through it move by move. It explains which move decided the game, what you should have played, and why, plays the correction on the board, and answers your doubts about any position.

The agent is not trusted to calculate chess. Every claim has to come from the engine review or from a tool:
- position facts and tactical ideas found by the rules,
- Stockfish's best lines,
- a board lesson that is refused unless its first move is one of Stockfish's.

It also remembers the player across games.

- **Live:** https://chessagent-9m4y.vercel.app
- **Documentation:** [docs/PROJECT_DOCUMENTATION.md](docs/PROJECT_DOCUMENTATION.md) ([PDF](docs/PROJECT_DOCUMENTATION.pdf)): architecture, agent workflow, tools, models, memory, evaluation, limitations
- **Video script:** [docs/VIDEO_SCRIPT.md](docs/VIDEO_SCRIPT.md)

## Try it in two minutes

1. **Open a game.** Open https://chessagent-9m4y.vercel.app. A sample game is already on the board. To use your own, press **Game** to upload a `.pgn` file, paste a PGN or pick a sample, or simply drop a `.pgn` file anywhere on the page. Your colour is guessed from the White and Black names, and you can change it under the board.
2. **Watch the walkthrough.** Stockfish reviews the game in your browser, then the coach, **Vega**, walks through it move by move:
   - each move's grade and the evaluation, with one or two sentences about it;
   - a grade mark on the board, and an arrow for the engine's better move;
   - the evaluation bar and a graph with the key moments.

   When it reaches one of your mistakes, Vega stops and asks you to **find a better move** on the board, checks each try with Stockfish, and gives a hint after two tries. It plays by itself. Use the big buttons or the arrow keys to step, and the space bar to pause. At the last move comes Vega's debrief, with the better line played on the board.
3. **Ask a doubt.** Press **Explain this move**, or **Ask** in the top bar, and type a question about the position on the board ("Why is this bad?", "What if I had played Qe7 here?").
4. **Play the coach.** Choose **Play** in the top bar, pick your colour and Vega's strength, and play. After each of your moves Vega grades it and says what it was; after a mistake, **Try again** lets you look for a better move. You can ask for a hint, take a move back, or resign; at the end, **Review this game**.

No account is needed. The speaker button mutes the voice, and the full-screen button enlarges the board.

## Run it locally

Needs Node 22.18 or newer and pnpm.

```bash
pnpm install
cp .env.example .env.local   # then add GEMINI_API_KEY and/or GROQ_API_KEY
pnpm dev                     # http://localhost:3000
pnpm test                    # unit tests
pnpm build                   # production build
```

Free keys: Google AI Studio (https://aistudio.google.com/apikey) and Groq (https://console.groq.com/keys). Without any key, the app still loads games and runs the Stockfish review; the coach then says it is not switched on.

## Environment variables

Every variable is listed in [.env.example](.env.example), with a comment saying what it does. The usual setup needs only one or two:

| Variable | What it is for |
| --- | --- |
| `GEMINI_API_KEY` | Google Gemini. The coach asks Gemini Flash-Lite first; also used for the coach's voice |
| `GROQ_API_KEY` | Groq, used as the reserve when Gemini is busy; also a voice (Orpheus) |
| `COACH_API_KEY`, `COACH_BASE_URL`, `COACH_MODEL` | Optional: any other OpenAI-compatible service, tried first when set |
| `GEMINI_MODEL`, `GROQ_MODEL` | Optional: pin one model |
| `GEMINI_TTS_*`, `GROQ_TTS_*`, `COACH_TTS_*` | Optional: voice models and voices |

The keys stay on the server, in the `/api/coach` routes. The browser never sees them.

## Evaluation

[eval/coach/](eval/coach/) holds 26 short games with a known mistake each, mostly well-known traps from real play.

| Command | What it does |
| --- | --- |
| `pnpm coach:eval:validate` | Checks every case with Stockfish. No keys needed. |
| `pnpm coach:eval` | Runs the real coach on every game and scores it: did it name the mistake, a better move, and the right reason. Uses the keys in `.env.local`, about one model request per game per run. |
| `pnpm coach:eval:record` | Prints the game record the coach receives for a game. |
| `node eval/coach/compare.mjs ...` | Prints a before/after table from two result files. |

Options, set as environment variables for one run: `EVAL_REPEAT` (runs, default 2), `EVAL_MODEL` (the pinned Gemini model, default `gemini-flash-lite-latest`; `any` for normal failover), `EVAL_ONLY` (case ids), `EVAL_LABEL` (results file name), `EVAL_PAUSE_MS`.

**Results** (one pinned model, two runs each), counting games where the mistake, a better move and the reason were all right:
- before the chess-idea detection: 12 and 10 of 26;
- after it: 18 and 14 of 26.

The standalone app, in its final form, scored 17 of 26 in one run. Two runs of the same code differ by 2 to 4 games, so the gain is roughly +5, not exact. Details and what is still weak are in the documentation, section 9.

## Project layout

```
app/page.tsx                 the page: loader, board, walkthrough, moves and graph, chat panel
app/api/coach/route.ts       one model call per request (keys, instructions, tool list, failover)
app/api/coach/speech/route.ts  the coach's voice
components/                  board (marks, arrow, evaluation bar), loader (upload), walkthrough, moves panel, chat
lib/coach/                   the agent: turn loop, tools, game record, chess facts and ideas, walkthrough comments
                             (annotate.ts), what-if questions, memory, voice, board lessons
lib/review/                  Stockfish over every position, move grading
lib/engine/                  the Stockfish Web Worker wrapper
lib/game/                    the app's store, sample games, PGN files and the colour guess
public/stockfish/            Stockfish.js 19 lite (WebAssembly) and its licence
eval/coach/                  the evaluation set, scorer and results
```

## Attributions

- [Stockfish.js](https://github.com/nmrugg/stockfish.js) 19 lite: the Stockfish chess engine compiled to WebAssembly, GPL-3.0. The licence text is in `public/stockfish/COPYING.txt`. The engine runs unmodified in the browser.
- [chess.js](https://github.com/jhlywa/chess.js), BSD-2-Clause: move generation and rules.
- Next.js, React and zustand, MIT.
- Language models: Google Gemini and Groq, through their OpenAI-compatible APIs.
