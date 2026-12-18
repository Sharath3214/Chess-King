import os
import sys
import tempfile
import unittest
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

import db
import engine
import main
from fastapi import HTTPException
from game import ChessGame


class ChessGameUnitTests(unittest.TestCase):
    def test_initial_state(self):
        game = ChessGame()
        state = game.state()
        self.assertEqual(state["turn"], "white")
        self.assertEqual(len(state["legal_moves"]), 20)
        self.assertFalse(state["is_game_over"])
        self.assertIsNone(state["last_move"])
        self.assertEqual(len(state["fen_history"]), 1)

    def test_captures_en_passant_and_promotion(self):
        game = ChessGame(mode="local")
        for uci in ["e2e4", "a7a6", "e4e5", "d7d5", "e5d6", "b7b6", "d6c7", "a6a5", "c7b8q"]:
            game.make_move(uci)
        state = game.state()
        self.assertEqual(state["captured"]["white"], ["n", "p", "p"])
        self.assertEqual(state["captured"]["black"], [])
        # White lost 0 pawns, promoted 1 pawn to queen (+8), captured 2 pawns + 1 knight (+5) => +13
        self.assertEqual(state["captured"]["material_balance"], 13)
        self.assertEqual(state["history"][-1], "cxb8=Q")
        self.assertFalse(state["is_check"])

    def test_fools_mate_and_undo(self):
        game = ChessGame()
        for uci in ["f2f3", "e7e5", "g2g4", "d8h4"]:
            game.make_move(uci)
        state = game.state()
        self.assertTrue(state["is_checkmate"])
        self.assertTrue(state["is_game_over"])
        self.assertEqual(state["result"], "0-1")
        self.assertEqual(state["outcome_reason"], "checkmate")
        self.assertEqual(state["legal_moves"], [])

        undone = game.undo(2)
        self.assertEqual(undone, 2)
        self.assertFalse(game.is_game_over())
        self.assertEqual(len(game.uci_history), 2)

    def test_threefold_repetition_claim_draw(self):
        game = ChessGame()
        cycle = ["g1f3", "g8f6", "f3g1", "f6g8"]
        for uci in cycle * 2:
            game.make_move(uci)
        self.assertTrue(game.state()["can_claim_draw"])
        game.claim_draw()
        state = game.state()
        self.assertTrue(state["is_game_over"])
        self.assertEqual(state["result"], "1/2-1/2")
        self.assertEqual(state["outcome_reason"], "threefold_repetition")

    def test_resign_and_pgn(self):
        game = ChessGame(mode="engine", human_side="white")
        game.make_move("e2e4")
        game.make_move("e7e5")
        game.resign("white")
        state = game.state()
        self.assertTrue(state["is_game_over"])
        self.assertEqual(state["result"], "0-1")
        self.assertEqual(state["outcome_reason"], "resignation")
        pgn = game.to_pgn()
        self.assertIn('[Event "Chess King"]', pgn)
        self.assertIn("1. e4 e5 0-1", pgn)


class ApiAndPersistenceTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self._prev_db = os.environ.get("CHESS_KING_DB")
        os.environ["CHESS_KING_DB"] = str(Path(self._tmp.name) / "test.db")
        db.close_db()

    def tearDown(self):
        db.close_db()
        engine.close_engine()
        if self._prev_db is None:
            os.environ.pop("CHESS_KING_DB", None)
        else:
            os.environ["CHESS_KING_DB"] = self._prev_db
        self._tmp.cleanup()

    def test_full_game_persistence_and_stockfish(self):
        created = main.create_game(main.CreateGameRequest(mode="engine", human_side="white"))
        gid = created["game_id"]

        after_human = main.play_move(gid, main.MoveRequest(move="e2e4"))
        self.assertEqual(after_human["turn"], "black")
        self.assertEqual(after_human["history"], ["e4"])

        after_engine = main.play_engine_move(gid, main.EngineMoveRequest(skill=5, think_time=0.1))
        self.assertEqual(after_engine["turn"], "white")
        self.assertEqual(len(after_engine["history"]), 2)

        analysis = main.analyze_game(gid, think_time=0.1)
        self.assertIsNotNone(analysis["best_move"])
        self.assertIsNotNone(analysis["best_move_san"])
        self.assertTrue(
            analysis["eval_cp"] is not None or analysis["mate_in"] is not None
        )

        # Simulate server restart by closing DB connection and reloading
        db.close_db()
        reloaded = main.read_game(gid)
        self.assertEqual(reloaded["history"], after_engine["history"])

        after_undo = main.undo_move(gid, main.UndoRequest(steps=2))
        self.assertEqual(after_undo["history"], [])

        after_resign = main.resign_game(gid, main.ResignRequest(side="white"))
        self.assertEqual(after_resign["result"], "0-1")

        pgn_resp = main.export_pgn(gid)
        self.assertIn('[Result "0-1"]', pgn_resp["pgn"])

    def test_not_found_and_illegal_move(self):
        with self.assertRaises(HTTPException) as ctx:
            main.read_game("missing-id")
        self.assertEqual(ctx.exception.status_code, 404)

        created = main.create_game()
        with self.assertRaises(HTTPException) as ctx2:
            main.play_move(created["game_id"], main.MoveRequest(move="e2e5"))
        self.assertEqual(ctx2.exception.status_code, 400)


if __name__ == "__main__":
    unittest.main()
