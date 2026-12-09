# Video script: Chess Coach Agent (about 5¾ minutes)

Chess Coach Agent: an agentic AI chess coach grounded in Stockfish. K. L. Aadithya, PRN 230200017. CDS405 Agentic AI & Autonomous Intelligence.

**Before recording**

- **Browser:** a desktop browser at full width, sound on, with https://chessagent-9m4y.vercel.app open in a fresh private window (no saved memory or debrief).
- **Your game:** have a `.pgn` file of one of your own games ready, with at least one clear mistake. The sample game that opens with the page (the Petrov trap, where you are Black and blunder with 4... Nf6) works for every scene, and the moves below use it.
- **Other tabs:**
  - the GitHub repository;
  - `docs/PROJECT_DOCUMENTATION.md` on GitHub (it shows the architecture diagram);
  - `lib/coach/tools.ts` on GitHub.
- **Practice once:** the first model request of the day can be slower.

Timings are a guide.

---

## 1. The problem (0:00 to 0:25)

**Screen:** the app as it opens: the board, Vega's bubble, the moves.

**Say:** "When you lose a game of chess you want to know which move lost it, what you should have played, and why. Stockfish gives you the first two as numbers. A language model can explain in words, but it can't calculate chess. Chess Coach Agent is a coach, called Vega, that explains in words but only says what the engine and the rules have checked. And it doesn't just tell you: it makes you find the move."

## 2. Architecture (0:25 to 0:55)

**Screen:** the diagram in the documentation. Point at each box as you name it.

**Say:** "Everything about the game runs in the browser: Stockfish as WebAssembly, the review, the board, and the agent's tools. The server only holds the API key, the coach's instructions and the tool list, and makes one model call per request, with Gemini first and Groq as the reserve. The model's tools are: look at a position, ask Stockfish, teach on the board, remember the player, and annotate the game."

## 3. Open a game (0:55 to 1:15)

**Screen:** drag your `.pgn` file onto the page (or **Game** → Upload a .pgn file). Point at the note that says which side you played, and the colour menu under the board. Press the full-screen button in the top bar.

**Say:** "I drop the PGN of a game I played. The app guesses my side from the names in the file, and I can change it. Full screen makes the board as big as the screen. There's nothing else to click: the review starts by itself."

## 4. The walkthrough (1:15 to 2:05)

**Screen:** Vega's bubble stepping through the moves on its own. Point at:
- the grade and the evaluation in the bubble;
- the mark on the board and the green arrow for the engine's move;
- the evaluation bar and the graph with the key moments.

Press pause, step with the arrow keys, then press play again.

**Say:** "Vega walks through the game move by move. Every comment appears at once, without asking the language model: it's built from the grade, the material, and chess ideas found by plain rules, such as a fork, a pin or a discovered check. Then the agent makes one model request for the whole game, through its annotate_game tool, for the dozen moves that matter. Each of those comments is checked before it's shown: every move it names must be the move played, the engine's choice, or in the engine's lines."

## 5. Find a better move (2:05 to 2:50)

**Screen:** let autoplay reach your mistake (in the sample: 4... Nf6). Vega stops: "Can you find a better move? Play it on the board." The board is back before the mistake.
1. Play a move that is not the best (in the sample: d7 to d6). Show "better than Nf6, but there is something stronger. Try again."
2. Play the right move (in the sample: the queen from d8 to e7). Show "Yes! Qe7 is as good as the engine's choice."
3. Press **Continue**.

**Say:** "When the walkthrough reaches one of my mistakes, it doesn't just tell me the answer. It stops and asks me to find a better move myself. Each try is checked by Stockfish, here in my browser. This one is better, but not the best, so it says try again. After two tries it gives me a hint, and I can always ask it to show me. This one is right, and it tells me why. Then the walkthrough carries on."

## 6. Explain and the guardrails (2:50 to 3:25)

**Screen:** on the mistake, press **Explain**. The chat opens at the side and the answer arrives, labelled with the move. Then show `lib/coach/tools.ts` around the `show_on_board` checks.

**Say:** "Explain runs the full agent for one move. Before the model is asked, Stockfish analyses the position before and after the move, so the answer takes one request. The model isn't trusted with chess. A lesson on the board is refused unless its first move is one of Stockfish's best moves, and a position it hasn't analysed is analysed and handed back first."

## 7. Ask a doubt (3:25 to 4:00)

**Screen:** in the chat, point at "Asking about 4... Nf6" above the box. Type "What if I had played Bd6 here?" and send it. Show the answer, then click the question's label to jump back to that move. Close the chat.

**Say:** "Wherever I am in the game, I can ask about that position. For a what-if, the agent finds the move I'm proposing, checks that it's legal, and has Stockfish test it before the model writes a word, so the answer comes from the engine's line. Each question is labelled with its move, and clicking the label takes the board back there."

## 8. Play the coach (4:00 to 4:40)

**Screen:** choose **Play**, pick White and Medium, press **Start**.
1. Play a few moves, one of them a deliberate mistake, so Vega's bubble shows "… is a blunder. It allows …".
2. Press **Try again**: the move goes back. Play a better one.
3. Press **Hint** to show the arrow.
4. If you have time, end a game to show the result card over the board ("Checkmate", or "Draw by repetition").

**Say:** "I can also play a game against Vega. After every move, Stockfish checks it and Vega says what it was, with the reply it allows when it's a mistake. That costs no model request at all. After a mistake I can try again, ask for a hint, and when the game ends Vega says how: checkmate, stalemate or a draw. Then I can review the whole game."

## 9. Debrief and memory (4:40 to 4:55)

**Screen:** back in **Review**, jump to the last move (End key). Show the debrief and its lesson on the board ("Coach's line").

**Say:** "At the end of the walkthrough, Vega gives the debrief: the move that decided the game, the better line on the board, and what to practise. It remembers me across games, with a short note per game kept in my browser."

## 10. Evaluation, honestly (4:55 to 5:35)

**Screen:** the evaluation section of the documentation (the before/after table).

**Say:** "To measure it, I built 26 short games with one known mistake each, checked by Stockfish first, and ran each through the real coach with one fixed model, twice. With facts about material only, it was fully right (the mistake, a better move and the reason) in 12 and 10 games of 26. With the chess ideas added, 18 and 14. Runs of the same code differ by 2 to 4 games, so the honest gain is about five games. It now always names the mistake. Some explanations still slip on a detail; that's what I'd improve next."

## 11. Close (5:35 to 5:50)

**Screen:** the live site, then the GitHub repository.

**Say:** "Chess Coach Agent is live, with no account needed. Upload a game, find your better moves, ask, or play the coach. The code, the evaluation and the documentation are in the repository. Thank you."
