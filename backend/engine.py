"""Stockfish wrapper used by the API.

One engine process is shared by every game. Requests are serialized with a lock
so two moves never talk to Stockfish at the same time.
"""

from __future__ import annotations

import threading
from collections.abc import Callable
from pathlib import Path
from typing import TypeVar

import chess
import chess.engine

_ENGINE_PATH = Path(__file__).resolve().parent / "engine" / "stockfish.exe"
_lock = threading.Lock()
_engine: chess.engine.SimpleEngine | None = None

T = TypeVar("T")


class EngineNotFound(FileNotFoundError):
    """Raised when the Stockfish binary is missing."""


def _binary() -> str:
    if not _ENGINE_PATH.is_file():
        raise EngineNotFound(
            f"Stockfish not found at {_ENGINE_PATH}. "
            "Place stockfish.exe in the backend/engine folder."
        )
    return str(_ENGINE_PATH)


def _open_engine() -> chess.engine.SimpleEngine:
    global _engine
    if _engine is None:
        _engine = chess.engine.SimpleEngine.popen_uci(_binary())
        _engine.configure({"Threads": 1, "Hash": 32})
    return _engine


def _drop_engine() -> None:
    global _engine
    if _engine is not None:
        try:
            _engine.quit()
        except chess.engine.EngineError:
            pass
        _engine = None


def _run_with_engine(fn: Callable[[chess.engine.SimpleEngine], T]) -> T:
    with _lock:
        last_error: Exception | None = None
        for _ in range(2):
            try:
                eng = _open_engine()
                return fn(eng)
            except EngineNotFound:
                raise
            except (chess.engine.EngineError, chess.engine.EngineTerminatedError) as exc:
                last_error = exc
                _drop_engine()

        raise chess.engine.EngineError(f"Stockfish failed: {last_error}")


def best_move(board: chess.Board, skill: int, think_time: float) -> chess.Move:
    """Return Stockfish's chosen move for this position."""
    skill = max(0, min(20, int(skill)))
    think_time = max(0.05, float(think_time))

    def _query(eng: chess.engine.SimpleEngine) -> chess.Move:
        eng.configure({"Skill Level": skill})
        result = eng.play(board, chess.engine.Limit(time=think_time))
        if result.move is None:
            raise chess.engine.EngineError("Stockfish returned no move")
        return result.move

    return _run_with_engine(_query)


def analyze_position(board: chess.Board, think_time: float = 0.25) -> dict:
    """Return position evaluation (White's perspective) and best move hint."""
    if board.is_game_over():
        mate_in = 0 if board.is_checkmate() else None
        if mate_in == 0 and board.turn == chess.WHITE:
            # White is checkmated
            eval_cp = -10000
        elif mate_in == 0:
            eval_cp = 10000
        else:
            eval_cp = 0
        return {
            "eval_cp": eval_cp,
            "mate_in": mate_in,
            "best_move": None,
            "best_move_san": None,
        }

    think_time = max(0.05, min(3.0, float(think_time)))

    def _query(eng: chess.engine.SimpleEngine) -> dict:
        eng.configure({"Skill Level": 20})
        info = eng.analyse(board, chess.engine.Limit(time=think_time))
        score = info["score"].white()
        pv = info.get("pv") or []
        best = pv[0] if pv else None
        return {
            "eval_cp": score.score(),
            "mate_in": score.mate(),
            "best_move": best.uci() if best else None,
            "best_move_san": board.san(best) if best else None,
        }

    return _run_with_engine(_query)


def close_engine() -> None:
    with _lock:
        _drop_engine()
