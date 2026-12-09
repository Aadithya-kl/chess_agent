# Video script: Chess Coach Agent (about 6 minutes)

Chess Coach Agent: an agentic AI chess coach grounded in Stockfish. K. L. Aadithya, PRN 230200017. CDS405 Agentic AI & Autonomous Intelligence.

**Before recording**

- Use a desktop browser at full width, with sound on, and open https://chessagent-9m4y.vercel.app in a fresh private window (no saved memory or debrief).
- Have a `.pgn` file of one of your own games ready. If you don't have one, the sample game that opens with the page works for every scene.
- Have these open in other tabs:
  - the GitHub repository;
  - `docs/PROJECT_DOCUMENTATION.md` on GitHub (it shows the architecture diagram);
  - `lib/coach/annotate.ts` and `lib/coach/tools.ts` on GitHub.
- Do one practice run: the first model request of the day can be slower.

Timings are a guide.

---

## 1. The problem (0:00 to 0:30)

**Screen:** the app as it opens.

**Say:** "When you lose a game of chess you want to know three things: which move lost it, what you should have played, and why. Stockfish gives you the first two as numbers. A language model can explain in words, but it can't calculate chess: ask it about a position and it will invent pieces. Chess Coach Agent is a coach that explains in words but only says what the engine and the rules have checked. The coach is called Vega."

## 2. Architecture (0:30 to 1:05)

**Screen:** the diagram in the documentation. Point at each box as you name it.

**Say:** "Everything about the game runs in the browser: Stockfish as WebAssembly, the review, the board, and the agent's tools. The server only holds the API key, the coach's instructions and the tool list, and makes one model call per request, with Gemini first and Groq as the reserve. The model's tools are: look at a position, ask Stockfish, teach on the board, remember the player, and annotate the game. Every claim has to come from the game record or a tool."

## 3. Upload a game (1:05 to 1:30)

**Screen:** drag your `.pgn` file onto the page (or press **Game** → Upload a .pgn file). Point at the note "Black is 'Guest'" and the colour menu under the board.

**Say:** "I played this game earlier and downloaded the PGN. I drop it here. The app guesses which side I played from the names in the file, and I can change it. There's nothing to click after that: the review starts by itself."

## 4. The walkthrough (1:30 to 2:40)

**Screen:** the review progress, then Vega's bubble stepping through the moves on its own. Let it reach a mistake. Point at:
- the grade ("is a blunder") and the evaluation in the bubble;
- the red mark on the board and the green arrow for the better move;
- the evaluation bar and the graph with the key moments.

Press pause, step with the arrow keys, then press play again.

**Say:** "Vega walks through the game move by move. Every move gets a comment at once, without asking the language model: it's built from the grade, the material, and chess ideas found by plain rules, like a fork, a pin or a discovered check. Then the agent makes one single model request for the whole game, through its annotate_game tool, for the dozen moves that matter. Each of those comments is checked before it's shown: any move it names must be the one played, the engine's choice, or in the engine's lines. Otherwise the rule-based comment stays. So the whole walkthrough costs one request."

## 5. Explain and the guardrails (2:40 to 3:30)

**Screen:** on a mistake, press **Explain this move**. The chat panel opens at the side and the answer arrives, labelled with the move. Then show `lib/coach/tools.ts` around the `show_on_board` checks.

**Say:** "Explain runs the full agent for this one move. Before the model is asked anything, Stockfish analyses the position before and after the move and writes it into the game record, so the answer takes a single request. The model isn't trusted with chess, so the tools check it. A lesson on the board is refused unless its first move is one of Stockfish's best moves. If the model hasn't analysed a position, it gets the analysis back and has to write the lesson from those facts."

## 6. Ask a doubt (3:30 to 4:15)

**Screen:** in the chat panel, point at "Asking about 4... Nf6". Type "What if I had played Qe7 here?" and send it. Show the answer, then click the question's label to jump back to that move. Hide the panel.

**Say:** "Wherever I am in the game, I can ask about that position. Here I ask a what-if. The agent spots the move I'm proposing, checks that it's legal, and has Stockfish test it before the model writes a word. So the answer about Qe7 comes from the engine's line, not from the model's imagination. Each question is labelled with its move, and clicking the label takes the board back there."

## 6b. Play the coach (4:15 to 4:45)

**Screen:** choose **Play** in the top bar, pick White and Medium, press **Start**. Play a few moves, one of them a deliberate mistake, so Vega's bubble shows "… is a blunder. It allows …". Press **Hint**, then **Takeback**.

**Say:** "I can also play a game against Vega. After each of my moves, Stockfish checks it in my browser and Vega says at once what it was, with the reply it allows when it's a mistake. That costs no model request at all. I can ask for a hint, take a move back, and at the end review the whole game."

## 7. Debrief and memory (4:45 to 5:05)

**Screen:** jump to the last move (End key). Show the debrief and its lesson on the board ("Coach's line").

**Say:** "At the end, Vega gives the debrief: the move that decided the game, the better line on the board, and what to practise. It remembers me across games: a short note per game in my browser. On my first game it's told not to invent habits."

## 8. Evaluation, honestly (5:05 to 5:45)

**Screen:** the evaluation section of the documentation (the before/after table).

**Say:** "To measure it I built 26 short games, mostly well-known traps from real play, each with one known mistake, checked by Stockfish first. Each game runs through the real coach with one fixed model, twice. With facts about material only, the coach was fully right (the mistake, a better move and the reason) in 12 and 10 games of 26. With the chess ideas added, 18 and 14. Two runs of the same code differ by 2 to 4 games, so the honest gain is about five games. It now always names the mistake. Some reasons are still generic or partly wrong; that's what I'd improve next."

## 9. Close (5:45 to 6:00)

**Screen:** the live site, then the GitHub repository.

**Say:** "Chess Coach Agent is live; no account needed. Upload a game, watch the walkthrough, ask, or play the coach. The code, the setup, the evaluation and the documentation are in the repository. Thank you."
