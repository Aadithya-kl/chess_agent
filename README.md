# Chess Coach Agent

**An agentic AI chess coach grounded in Stockfish.** Final project for CDS405 Agentic AI & Autonomous Intelligence (instructor: Kartavya Sathish Sonar). K. L. Aadithya, PRN 230200017. Solo project.

You load a chess game and Stockfish reviews it in your browser. Then a language-model agent explains your mistakes: which move decided the game, what you should have played, and why. It plays the correction on the board, speaks, and answers follow-up questions.

The agent is not trusted to calculate chess. Every claim has to come from the engine review or from a tool:
- position facts and tactical ideas found by the rules,
- Stockfish's best lines,
- a board lesson that is refused unless its first move is one of Stockfish's.

It also remembers the player across games.

- **Live:** https://LIVE-LINK-PENDING.vercel.app
- **Documentation:** [docs/PROJECT_DOCUMENTATION.md](docs/PROJECT_DOCUMENTATION.md) ([PDF](docs/PROJECT_DOCUMENTATION.pdf)): architecture, agent workflow, tools, models, memory, evaluation, limitations
- **Video script:** [docs/VIDEO_SCRIPT.md](docs/VIDEO_SCRIPT.md)

## Try it in two minutes

1. Open the live link. A sample game is already loaded: the Petrov trap, where you played Black.
2. Press **Review**. Stockfish grades every move in your browser, which takes a few seconds.
3. The coach gives its debrief within a few seconds:
   - the move that decided the game, with the idea behind it (here, a discovered check that wins the queen);
   - a better move, played out on the board, which is marked "Coach's line";
   - one thing to practise.

   It reads the answer aloud; the speaker button mutes it. **Back to the game** returns the board.
4. Ask a follow-up, with the buttons ("My biggest mistake", "Show me the fix") or by typing a question such as "Why was 4... Nf6 bad?". Move numbers in answers are links to the board.
5. Try another sample (a fork, a pin and mate, a back-rank mate, a bad trade). Or paste your own PGN and say which colour you played, or play moves for both sides on the board with **Play on the board**.

No account is needed. If the free model allowance is used up for the moment, the coach still gives a debrief built from the engine review alone, and says so.

## Run it locally

Needs Node 22.18 or newer and pnpm.

```bash
pnpm install
cp .env.example .env.local   # then add GEMINI_API_KEY and/or GROQ_API_KEY
pnpm dev                     # http://localhost:3000
pnpm test                    # unit tests (105)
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

Two runs of the same code differ by 2 to 4 games, so the gain is roughly +5, not exact. Details and what is still weak are in the documentation, section 9.

## Project layout

```
app/page.tsx                 the page: board, moves and review, coach
app/api/coach/route.ts       one model call per request (keys, instructions, tool list, failover)
app/api/coach/speech/route.ts  the coach's voice
components/                  board, game loader, moves panel, coach panel
lib/coach/                   the agent: turn loop, tools, game record, chess facts and ideas, memory, voice, board lessons
lib/review/                  Stockfish over every position, move grading
lib/engine/                  the Stockfish Web Worker wrapper
lib/game/                    the app's store, sample games, PGN loading
public/stockfish/            Stockfish.js 19 lite (WebAssembly) and its licence
eval/coach/                  the evaluation set, scorer and results
```

## Attributions

- [Stockfish.js](https://github.com/nmrugg/stockfish.js) 19 lite: the Stockfish chess engine compiled to WebAssembly, GPL-3.0. The licence text is in `public/stockfish/COPYING.txt`. The engine runs unmodified in the browser.
- [chess.js](https://github.com/jhlywa/chess.js), BSD-2-Clause: move generation and rules.
- Next.js, React and zustand, MIT.
- Language models: Google Gemini and Groq, through their OpenAI-compatible APIs.
