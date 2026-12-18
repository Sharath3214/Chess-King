import assert from "node:assert/strict";
import test from "node:test";
import { LocalChessGame, uciToSan } from "../src/engine/localGame.js";

test("initial game state has 20 legal moves and white turn", () => {
  const game = new LocalChessGame();
  const state = game.state();
  assert.equal(state.turn, "white");
  assert.equal(state.legal_moves.length, 20);
  assert.equal(state.is_game_over, false);
  assert.equal(state.fen_history.length, 1);
});

test("captures, en passant, promotion, and material balance", () => {
  const game = new LocalChessGame({ mode: "local" });
  const moves = [
    "e2e4",
    "a7a6",
    "e4e5",
    "d7d5",
    "e5d6",
    "b7b6",
    "d6c7",
    "a6a5",
    "c7b8q",
  ];
  for (const m of moves) {
    game.makeMove(m);
  }
  const state = game.state();
  assert.deepEqual(state.captured.white, ["n", "p", "p"]);
  assert.deepEqual(state.captured.black, []);
  assert.equal(state.captured.material_balance, 13);
  assert.equal(state.history.at(-1), "cxb8=Q");
});

test("fools mate checkmate, undo, and serialization roundtrip", () => {
  const game = new LocalChessGame();
  for (const m of ["f2f3", "e7e5", "g2g4", "d8h4"]) {
    game.makeMove(m);
  }
  const state = game.state();
  assert.equal(state.is_checkmate, true);
  assert.equal(state.is_game_over, true);
  assert.equal(state.result, "0-1");
  assert.equal(state.outcome_reason, "checkmate");
  assert.equal(state.check_square, "e1");

  const restored = new LocalChessGame(game.serialize());
  assert.equal(restored.state().fen, state.fen);
  assert.equal(restored.state().is_checkmate, true);

  const undone = restored.undo(2);
  assert.equal(undone, 2);
  assert.equal(restored.isGameOver(), false);
  assert.equal(restored.state().history.length, 2);
});

test("threefold repetition draw and resignation PGN", () => {
  const game = new LocalChessGame();
  const cycle = ["g1f3", "g8f6", "f3g1", "f6g8"];
  for (const m of [...cycle, ...cycle]) {
    game.makeMove(m);
  }
  assert.equal(game.state().is_game_over, true);
  assert.equal(game.state().result, "1/2-1/2");
  assert.equal(game.state().outcome_reason, "threefold_repetition");

  const game2 = new LocalChessGame({ mode: "engine", humanSide: "white" });
  game2.makeMove("e2e4");
  game2.resign("white");
  assert.equal(game2.state().result, "0-1");
  assert.equal(game2.state().outcome_reason, "resignation");
  assert.match(game2.toPgn(), /\[Event "Chess King"\]/);
});

test("uciToSan converts UCI move cleanly", () => {
  const san = uciToSan(
    "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
    "c7c5"
  );
  assert.equal(san, "c5");
});
