# Chess Coach Agent: an agentic AI chess coach grounded in Stockfish

| | |
| --- | --- |
| Course | CDS405 Agentic AI & Autonomous Intelligence |
| Instructor | Kartavya Sathish Sonar |
| Student | K. L. Aadithya, PRN 230200017 |
| Type | Solo project |
| Live | https://LIVE-LINK-PENDING.vercel.app |
| Code | https://github.com/Aadithya-kl/chess_agent |

## 1. Problem statement

A beginner or club player who loses a game wants to know three things: which move lost it, what should have been played, and why, in words they can follow. A chess engine such as Stockfish gives the first two, but only as numbers and move lists, not the reason. A language model can explain in plain words, but it cannot calculate chess reliably. Asked about a position, it often invents pieces, misreads squares or claims that a line wins when it does not.

The goal of this project is a coach that explains like a person and is as reliable as the engine: every claim it makes about the game must come from the engine review or from a tool that checked it.

## 2. Why an agent and not a chatbot

A chatbot with a good prompt would read the moves and answer from its own idea of chess. That is the failure this project is built to avoid: in an early test where the model answered without tools, it produced a wrong explanation.

The coach is therefore an **agent**:

- **It acts in an environment.** The environment is the reviewed game, the Stockfish engine running in the browser, the chess board on the page, and the player's memory store.
- **It decides what to do next.** In each step the model either answers, or asks for a tool. Results come back, and it decides again, until it has an answer (at most six model calls per turn).
- **Its actions are checked.** A board lesson is refused unless its first move is one of Stockfish's best moves. A position the agent has not analysed is analysed first and handed back to it.
- **It has memory.** It keeps notes on the player across games and receives their history with every question.
- **It produces outputs in the world.** It plays moves on the board, speaks, and writes the answer.

## 3. Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI["Page: board, moves, coach panel<br/>app/page.tsx, components/"]
    ST[(Game store<br/>lib/game/store.ts)]
    RV["Engine review<br/>lib/review/"]
    AG["Agent loop<br/>lib/coach/agent.ts + turn.ts"]
    CTX["Game record builder<br/>lib/coach/context.ts"]
    TL["Tools<br/>lib/coach/tools.ts"]
    ID["Chess facts and ideas<br/>lib/coach/position.ts"]
    SF[(Stockfish 19 WASM<br/>Web Worker)]
    BD["Board lesson<br/>lib/coach/demo.ts"]
    MEM[(Player memory<br/>localStorage)]
    VO["Voice<br/>lib/coach/voice.ts"]
  end
  subgraph Server["Server (Vercel functions)"]
    RT["/api/coach<br/>key, instructions,<br/>tool list, failover"]
    SP["/api/coach/speech<br/>text to speech"]
  end
  LLM[(Gemini Flash-Lite<br/>Groq in reserve)]
  TTS[(Gemini TTS / Groq Orpheus)]

  UI --> ST
  ST --> RV --> SF
  UI --> AG
  RV --> CTX
  MEM --> CTX
  ID --> CTX
  AG --> CTX
  AG -- one model call --> RT --> LLM
  LLM -- answer or tool calls --> RT --> AG
  AG -- tool call --> TL
  TL --> ID
  TL --> SF
  TL --> BD
  TL --> MEM
  AG --> VO --> SP --> TTS
```

The split is deliberate. The **server routes** hold only what must stay secret or fixed: the API keys, the coach's instructions and the tool definitions. A visitor can ask about a game but cannot use the route as a general chat proxy with a prompt of their own. The **tools run in the browser**, where the game, the board and the Stockfish worker already are. The server therefore does no chess, and stays a small function that is cheap to host.

| Part | File | Role |
| --- | --- | --- |
| Page | `app/page.tsx`, `components/` | Game loader (sample, PGN, board), board, move list with grades, review, coach panel |
| Game store | `lib/game/store.ts` | The game, the player's colour, the position shown, the review |
| Review | `lib/review/analyzer.ts`, `lib/review/review.ts` | Stockfish over every position; each move graded by the winning chance it lost |
| Agent | `lib/coach/agent.ts` | Prepares engine analysis, builds the record, runs the turn, speaks the answer, falls back to an engine-only debrief |
| Turn loop | `lib/coach/turn.ts` | Model call → tools → results back; at most 6 calls, the last one without tools |
| Game record | `lib/coach/context.ts` | The review as text: players, result, accuracy, lessons, the costliest move, one row per move with its ideas, analysed positions, player history |
| Tools | `lib/coach/tools.ts` | Position facts, Stockfish lines with the ideas along them, board lessons, notes about the player |
| Chess facts and ideas | `lib/coach/position.ts` | Pure functions on the rules (chess.js): pieces, material, loose pieces, forks, pins, skewers, discovered attacks, overloaded defenders, back rank, king safety, mate threats, pawn structure |
| Protocol | `lib/coach/protocol.ts` | Message shapes, tool definitions, the coach's system instructions, size limits |
| Route | `app/api/coach/route.ts` | One model call per request, streamed, with provider failover |
| Guard | `lib/coach/guard.ts` | Same-origin check; 90 model calls and 300 speech calls per visitor per 10 minutes |
| Memory | `lib/coach/memory.ts` | Notes per game and the coach's own notes, kept in the browser |
| Voice | `lib/coach/voice.ts`, `lib/coach/speakable.ts`, `app/api/coach/speech/route.ts` | Neural voice from the server, the browser's voice as fallback, notation turned into words |

## 4. Workflow of one coach turn

The opening debrief, which the coach gives by itself as soon as a game has been reviewed, runs like this. A follow-up question runs the same way.

1. **Review.** The player loads a game and presses **Review**. Stockfish searches every position in the browser (depth 14, at most 1.5 s per position, two lines). `reviewGame()` grades each move by the winning chance it lost (best, excellent, good, inaccuracy, mistake, blunder…) and tags patterns such as `hung`, `allowed-mate`, `missed-mate`, `allowed-tactic` and `threw-win`.
2. **Prepare.** Before the model is asked anything, the agent runs `engine_analysis` itself on the positions that matter:
   - the position **before** each of the player's two costliest moves, and before the move being looked at if it cost something (what was better);
   - the position **after** the costliest move (how it was punished).

   Each analysis gives Stockfish's three best lines at depth 16, the material after each line, and the ideas along each line, for example "5. Nc6+ attacks the queen on d8 and uncovers the queen on e2: discovered check". Results are cached per game.
3. **Build the record.** `buildContext()` writes the game record. It contains:
   - who played, the result, accuracy, and the review's lessons;
   - the player's **costliest move, named explicitly**, with the instruction to explain that move and not a later move that only finished what it started;
   - one row per move. Costly moves carry the evaluation before and after, the engine's choice, what went wrong, and what the move did in material. The player's costly moves also carry their **ideas**: what the move allowed, what the engine's reply does, and what the engine's choice would have done;
   - the analysed positions, under `=== ALREADY ANALYSED ===`;
   - the player's history, under `=== PLAYER HISTORY ===`.

   The record is capped at 16,000 characters.
4. **Model call.** The browser sends the record and the conversation to `/api/coach`. The route adds the instructions and the tools, and asks the model.
5. **Decision.** The model either answers in text, which ends the turn, or asks for tools. Its instructions say when:
   - If the record answers the question (how the game went, what to train), it answers without tools.
   - If the position is already analysed, it calls `show_on_board` straight away, with the lesson and the full written answer in the same call.
   - Only for a position not yet analysed does it call `engine_analysis` or `look_at_position` first.
   - It must never state an evaluation, best move, line or tactical motif that no tool result or record row showed it, and it explains mistakes by their listed ideas (fork, pin, discovered check, back rank).
6. **Tools run in the browser**, one at a time, because the engine searches one position at a time. Their results go back into the conversation as text.
7. **Lesson checks** (`show_on_board`):
   - If the starting position has not been analysed in this turn, it is analysed now. The lesson is **not shown**: the analysis is handed back with "write the lesson from these facts and call again".
   - If the lesson's first move is not one of Stockfish's top moves there, the lesson is **refused**, and the reply lists the moves that are.
   - If the lesson is only one move long, or leaves the engine's line, it is replaced by three or four moves of the matching Stockfish line.
8. **One request per turn.** A successful `show_on_board` call that carries a written `answer` ends the turn at once, with no second model call. Because step 2 ran beforehand, a debrief usually takes a single model request.
9. **Limits.** At most six model calls per turn. The sixth is made without tools, so a turn always ends with an answer.
10. **Output.** The answer appears in the coach panel, and move numbers such as `7. Nxg5` become links to the board. The lesson plays on the board, which is read-only and marked "Coach's line": the introduction is spoken, then the moves play. Answers up to 700 characters are read aloud once the lesson has finished.
11. **Fallback.** If no model can be reached for the debrief, the agent builds one from the engine review alone: the costliest move, what it did, Stockfish's better line on the board, the review's first lesson, and a note that the AI coach is busy.

## 5. Tools

| Tool | What it returns | Typical use |
| --- | --- | --- |
| `look_at_position` | Facts from the rules: every piece by square, material count, pieces that can be won (attacked and undefended, or attacked by something cheaper), the ideas on the board (see below), the checks and captures available | Before saying what a piece attacks or defends |
| `engine_analysis` | The same facts, plus Stockfish's three best lines with evaluation, the material after each line, and the ideas along each line | Why a move was bad (the position after it), what was better (the position before it), whether a what-if works (`line`) |
| `show_on_board` | Puts a lesson on the board (position, spoken intro, moves) and carries the written answer | Correcting a mistake, or showing how it gets punished |
| `remember_about_player` | Saves one lasting observation about the player | A habit the history does not mention yet; at most once per game |

Positions are addressed as `ply` (1 = White's first move) plus `when: "before" | "after"`, with an optional what-if `line` of moves. Illegal moves come back as text listing the legal moves, so the model can correct itself.

**Ideas found by the rules** (`lib/coach/position.ts`, pure functions with their own tests). They describe what is on the board, never what it is worth; that is Stockfish's job.

| Idea | What is detected |
| --- | --- |
| Fork | A piece attacking two or more real targets: the king, anything worth more than it, or anything undefended |
| Pin | A piece that cannot move without exposing its king, or a more valuable piece the attacker would really win |
| Skewer | A valuable piece attacked, with a less valuable one behind it on the same line |
| Discovered attack or check | A line piece aimed through one of its own pieces at a target; along a line, the move that uncovers it |
| Overloaded defender | The only defender of two or more attacked pieces |
| Weak back rank | A king that cannot step off its first rank while the other side has a rook or queen. Not counted while the side can still castle, or while its own rook guards the rank |
| King safety | Open files in front of the king, half-open files with an enemy rook or queen on them, holes in a castled king's pawn shield |
| Mate threats | Mate in one for the side to move, and what the other side would mate with if it were its move |
| Pawn structure | Passed, isolated and doubled pawns |

Along a line, each move is described by what it does: checkmate (including a back-rank mate, and which defenders were pinned), a fork, a pin or skewer, a discovered attack, a mate threat, or the piece it wins. The rules were tuned against the evaluation games to keep out noise, such as a "weak back rank" in the starting position, or a pawn "pinned" to a defended piece.

## 6. Models and failover

- **Order:** a custom OpenAI-compatible service if one is configured (`COACH_*`), then Google Gemini, then Groq. Up to three models per provider, picked from the provider's own model list.
- **Gemini Flash-Lite first.** On the free tier the larger Flash models often stalled for 30 s or more, while Flash-Lite answered in 1 to 5 s. Since the chess facts come from Stockfish and the rules, the model's job is language, and the light model is enough.
- **Groq is the reserve.** Its free tier allows about 8,000 tokens a minute per model, roughly two coach requests.
- **Hedging:** if a model has not started answering after 5 s, the next one is asked as well, and the first answer wins. A model with no first word after 14 s is dropped; any call is cut off at 40 s.
- **Resting:** a model that failed is skipped for a while: 60 s after "too many requests", and 10 minutes after a timeout, a server error or a rejected request. A wrong key locks out that whole provider.
- **Sticky winner:** the model that answered last is asked first for the next 30 minutes.
- **Busy everywhere:** one 15 s wait, then one more pass.
- **Streaming:** replies are streamed, which is how the route tells a model that has not started from one that is still writing. Temperature 0.3, at most 1,200 output tokens. The response header `X-Coach-Model` names the model that answered.
- **Mixed providers:** tool calls made by another provider in the same turn get Gemini's documented `skip_thought_signature_validator` marker, so a turn can switch provider half way.

## 7. Frameworks and libraries

Next.js 16 (App Router; the page plus two API routes), React 19, TypeScript, zustand (state stores), chess.js (rules and PGN), Stockfish.js 19 lite (single-threaded WebAssembly in a Web Worker), and Vitest (tests). The language models are reached through the OpenAI-compatible chat-completions API that both Gemini and Groq offer; no AI framework is used. The agent loop, the tool runner and the failover route are about 750 lines of the project's own TypeScript.

## 8. Memory

Kept in the player's browser (`localStorage`, key `chess-coach-memory`):

- **A note per reviewed game** (the last 40): colour, opponent, result, accuracy overall and by phase, counts of blunders, mistakes and inaccuracies, the kinds of error (hung piece, allowed mate, missed tactic, …), the costliest move with the better one, and the opening.
- **The coach's own notes** (the last 12), written with `remember_about_player`, for example "Attacks before finishing development and leaves the king in the centre."
- **The saved debrief** of the current game, so reopening the game does not ask the model again.

**How it changes the coaching.** With every question, the coach gets a player history built from these notes:
- results by colour and the accuracy trend (improving, steady or getting worse);
- average accuracy by phase;
- errors that keep coming back ("left a piece hanging, in 3 of the last 5 games");
- openings played, its own notes, and the last six games.

Its instructions are to say when a game repeats a known habit, to say when something improved, and never to invent history. On a player's first game, the history says so explicitly ("say nothing about trends or habits"), and the instructions forbid any talk of habits, tendencies or repeats. Nothing about the player is stored on the server.

## 9. Evaluation

**Test set.** 26 short games, each with one clear, known mistake by the player:

- 21 well-known traps from real play: Légal's mate, the Blackburne Shilling, Elephant, Lasker, Englund, Siberian, Fishing Pole, Noah's Ark, Mortimer, Petrov, Kieninger, Stafford and Tarrasch traps, Scholar's and Fool's mate, the Caro-Kann smothered mate, and others.
- 5 marked as constructed: two back-rank positions, a skewer, a missed fork, and a knight-for-a-pawn game.

Themes covered: hung piece, missed and allowed fork, missed and allowed mate, back rank, pin, skewer, discovered attack, trapped piece, thrown win and bad trade. Each case lists the mistake, the better move, and the reason in one sentence.

**Checked by Stockfish first.** A validation run confirms, with the project's own review code, that each expected mistake really is the player's costliest move. It also records the moves Stockfish rates as good as its best at that point. Four cases from the first draft disagreed with the engine and were corrected.

**Scoring.** Each game goes through the real coach exactly as the debrief does: the same preparation, record, turn loop and tools, and the real `/api/coach` route with a real model. Three checks:

- **Move:** the answer names the mistake in notation.
- **Better:** the answer names a better move (the listed one, or any move Stockfish rates as good as its best), or the lesson on the board starts with one.
- **Reason:** the answer contains the key idea, for example "mate", "fork", "pin", "discovered" or "back rank".

**Method.** Every run uses one model only (Gemini Flash-Lite, with the other providers switched off for the evaluation), sends the same player-history line as the app does on a first game, and runs the whole set twice. When the model was overloaded (error 503), the request was retried. Games that still failed were run again once and counted in the same run: 8 games before, 1 after.

**Results, before and after the chess-idea detection:**

| | Named the mistake | Named a better move | Reason matched | All three |
| --- | --- | --- | --- | --- |
| Before, run 1 | 22 / 26 | 25 / 26 | 14 / 26 | **12 / 26** |
| Before, run 2 | 18 / 26 | 26 / 26 | 13 / 26 | **10 / 26** |
| After, run 1 | 26 / 26 | 26 / 26 | 18 / 26 | **18 / 26** |
| After, run 2 | 26 / 26 | 26 / 26 | 14 / 26 | **14 / 26** |

"Before" is the coach with facts about material only. "After" adds the ideas of section 5, names the costliest move in the record, and tightens the instructions (notation for every move; no habits on a first game). These runs were made while the coach was still part of the larger app. Run again once on this standalone app (same model, 9 December 2026), it scored 26, 26, 18 and **18 / 26** on the same four checks, in line with the "after" runs (`eval/coach/results/standalone-pinned.json`).

**How to read it.** Two runs of the same code differ by 2 to 4 games, so the gain is roughly +5 games fully right, not an exact number. What changed reliably:

- **The mistake is always named in notation:** 26 of 26 in both runs, against 22 and 18 before.
- **The coach explains the move that decided the game.** In the Stafford and Blackburne traps it no longer explains the last move before mate.
- **Explanations use ideas.** For example, it now says that the Petrov trap's 4... Nf6 left the e-file open for a discovered check (all three right in both runs, against neither before), and that the missed Mortimer fork was 6... Qa5+.
- **No invented habits on a first game:** none of the 52 answers after the change claimed one.

**What is still weak:**

- **Some reasons are generic or shallow.** In the Englund, Fishing Pole, Siberian and Mortimer traps, the answer has the right move but a generic reason ("check your opponent's threats").
- **Some are partly wrong.** In the Elephant trap, the coach said the knight was left undefended, when the point is the Bb4+ trick. In the Tarrasch trap it blamed an undefended bishop instead of the pin on the d5 pawn.
- **Missing idea:** trapped pieces (Noah's Ark) are not detected yet.
- **The reason check is a keyword match.** It can miss a correct explanation worded differently (in the Lasker trap, "exf2+ forks your king and knight" is true but not the expected wording), or accept a vague one. All answers are saved in `eval/coach/results/` so they can be read.

**How to run it.** Everything is in `eval/coach/`:
- `pnpm coach:eval:validate` runs the Stockfish check;
- `pnpm coach:eval` runs the coach on every game, with the keys in `.env.local`;
- `pnpm coach:eval:record` prints the record the coach receives;
- `node eval/coach/compare.mjs` prints the before/after table.

## 10. Deployment and setup

- **Hosting:** Vercel, one project built from the `main` branch of the GitHub repository. The page is static and the two `/api/coach` routes run as serverless functions. The model keys (`GEMINI_API_KEY`, `GROQ_API_KEY`) are Vercel environment variables, never in the code. No database and no other server are needed.
- **Local setup:** Node 22.18 or newer and pnpm.
  - `pnpm install`;
  - copy `.env.example` to `.env.local` and add a Gemini and/or a Groq key;
  - `pnpm dev` starts it;
  - `pnpm test` runs the 105 unit tests, and `pnpm build` checks the production build.
- **Using it:** open the site, and a sample game is already loaded. Press **Review**: Stockfish grades the moves, then the coach gives its debrief and plays the correction on the board. Ask follow-ups with the buttons or by typing. Other games can be loaded as a sample, a pasted PGN (choosing which colour you played), or moves played for both sides on the board.

LIVE-CHECK-PENDING

## 11. Known limitations

- **Explanations are better, but not always deep.** About half to two thirds of the evaluation games get a fully right explanation. The rest have the right moves with a generic or partly wrong reason (see the evaluation).
- **Long answers are less reliable.** The engine checks cover lessons and the moves they teach, not every sentence of a long walkthrough.
- **Free-tier limits.** Model and speech allowances are small and change. The voice starts 3 to 5 s after the text, and when every model is busy the coach falls back to an engine-only debrief.
- **Memory is per browser.** The player history lives in localStorage, so it does not follow the player to another device.
- **Short games are not graded for accuracy.** Fewer than six graded moves per side shows "too few moves to grade", although the coach still explains the mistakes.
- **Coaching is after the game only.** Questions are typed, not spoken, and there is no coaching during a game.
- **Long games:** the record is cut at 16,000 characters, and the player history at its end is trimmed first.

## 12. Origin and contributions

The coach was first developed inside my AirChess chess web app (a mini project for another course), and is submitted here as a standalone agent: the coach, its tools, the evaluation and the documentation, without the rest of that app.

Solo project: K. L. Aadithya (PRN 230200017). Problem definition, design of the agent and its tools, the server route and failover, the chess-idea detection, memory, voice, the evaluation set and its runs, the standalone app, deployment and documentation.
