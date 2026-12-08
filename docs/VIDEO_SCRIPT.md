# Video script: Chess Coach Agent (about 5 to 5½ minutes)

Chess Coach Agent: an agentic AI chess coach grounded in Stockfish. K. L. Aadithya, PRN 230200017. CDS405 Agentic AI & Autonomous Intelligence.

**Before recording**
- Use a desktop browser at full width, with sound on.
- Open the live site in a fresh private window, so no saved memory or debrief carries over.
- Have these open in other tabs:
  - the GitHub repository;
  - `docs/PROJECT_DOCUMENTATION.md` on GitHub (it shows the architecture diagram);
  - `lib/coach/tools.ts` and `lib/coach/position.ts` on GitHub.
- Do one practice run: the first model request of the day can be slower.

Timings are a guide.

---

## 1. The problem (0:00 to 0:30)

**Screen:** the app as it opens: the board with the Petrov trap loaded.

**Say:** "When you lose a game of chess you want to know three things: which move lost it, what you should have played, and why. Stockfish gives you the first two as numbers. A language model can explain in words, but it can't calculate chess: ask it about a position and it will invent pieces. Chess Coach Agent is an agent that explains like a coach, but only says what the engine and the rules have checked."

## 2. Architecture (0:30 to 1:10)

**Screen:** the diagram in the documentation. Point at each box as you name it.

**Say:** "The agent loop runs in the browser, next to the game, the board, and Stockfish running as WebAssembly in a worker. The server route only holds the API key, the coach's instructions and the tool list, and makes one model call per request: Gemini Flash-Lite first, Groq as the reserve, with automatic failover. The model has four tools: look at a position, ask Stockfish, teach on the board, and remember something about the player. Every claim it makes has to come from the game record or from one of those tools."

## 3. Load a game (1:10 to 1:40)

**Screen:** the loader at the top. Show the three tabs briefly: **Sample games**, **Paste PGN** (with the "I played White/Black" choice), and **Play on the board**. Go back to Sample games and pick **Discovered attack: the Petrov trap**, then click **Load**.

**Say:** "I can paste a PGN, play the moves on the board, or pick a sample. These samples come from my evaluation set. In this one I played Black, and on move 4 I played knight to f6."

## 4. Review, then the agent decides (1:40 to 2:50)

**Screen:** click **Review**. Show the move list getting its grades (4... Nf6 marked ??), then the coach's debrief arriving and the lesson playing on the board, marked "Coach's line".

**Say while it reviews:** "Stockfish reviews every position in my browser and grades each move. Before the language model is asked anything, the agent runs Stockfish again on my costliest move, the position before it and after it. It writes a game record: every move, its grade, what it did in material, the engine's lines, and the chess ideas the rules find. Here that's 'discovered check ready on the open e-file'. The record also names my costliest move, so the coach explains the move that really decided the game."

**Say when the answer appears:** "Now the model decides. The position is already analysed, so it calls the show-on-board tool directly, with the lesson and the written answer in the same call. That ends the turn in a single model request. It found 4... Nf6, explained the discovered check that won my queen, and it's playing Stockfish's better move, 4... Qe7, on the board while it talks."

**Point at:** the answer text, a move link (click it to show the board jumping to that move), the "Coach's line" label, and **Back to the game**.

## 5. Guardrails and ideas (2:50 to 3:40)

**Screen:** `lib/coach/tools.ts` around the `show_on_board` checks, then `lib/coach/position.ts` (the list of ideas: fork, pin, skewer, discovered attack, back rank).

**Say:** "The model isn't trusted with chess, so the tool checks it. If it wants to teach from a position it hasn't analysed, the lesson isn't shown: Stockfish analyses the position and the result goes back with 'write it from these facts'. If the first move of the lesson isn't one of Stockfish's top moves, the lesson is refused. The ideas come from plain rules, not from the model: forks, pins, skewers, discovered attacks, overloaded defenders, weak back ranks, king safety and mate threats, in the position and along Stockfish's lines. They have their own tests."

## 6. Follow-up and memory (3:40 to 4:20)

**Screen:** back in the app. Click **Show me the fix**, or type "Why was 4... Nf6 bad?". Then load a second sample (for example **Fork: the Mortimer trap**), review it, and show its debrief.

**Say:** "I can ask follow-ups in plain words, and the answers are spoken; the speaker button mutes them. The coach also remembers me. After each game it keeps a short note in my browser: accuracy, the kinds of error, my costliest move. On my first game it's told not to invent habits. From the second game on, it compares." (Then say what it actually said about the second game.)

## 7. Evaluation, honestly (4:20 to 5:10)

**Screen:** the evaluation section of the documentation (the before/after table).

**Say:** "To measure it I built 26 short games, mostly well-known traps from real play, each with one known mistake, checked by Stockfish first. Each game runs through the real coach with one fixed model, and the whole set runs twice so you can see the noise. With facts about material only, the coach was fully right (the mistake, a better move and the reason) in 12 and 10 games of 26. With the chess ideas added, it was 18 and 14. Two runs of the same code differ by 2 to 4 games, so the honest gain is about five games, not an exact number. It now always names the mistake. Some reasons are still generic or partly wrong; that's the next thing to improve."

## 8. Close (5:10 to 5:30)

**Screen:** the live site, then the GitHub repository.

**Say:** "Chess Coach Agent is live; no account needed. Load a game, press Review, and ask. The code, the setup instructions, the evaluation and the documentation are in the GitHub repository. Thank you."
