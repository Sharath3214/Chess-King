"""SQLite persistence layer for Chess King games."""

from __future__ import annotations

import json
import os
import sqlite3
import threading
import time
from pathlib import Path

from game import ChessGame

_DEFAULT_DB = Path(__file__).resolve().parent / "chess_king.db"
_lock = threading.Lock()
_conn: sqlite3.Connection | None = None
_conn_path: str | None = None


def _db_path() -> str:
    return os.environ.get("CHESS_KING_DB", str(_DEFAULT_DB))


def _get_conn() -> sqlite3.Connection:
    global _conn, _conn_path
    path = _db_path()
    if _conn is None or _conn_path != path:
        if _conn is not None:
            _conn.close()
        _conn = sqlite3.connect(path, check_same_thread=False)
        _conn.row_factory = sqlite3.Row
        _conn.execute(
            """
            CREATE TABLE IF NOT EXISTS games (
                game_id TEXT PRIMARY KEY,
                mode TEXT NOT NULL,
                human_side TEXT NOT NULL,
                uci_history TEXT NOT NULL,
                resigned_by TEXT,
                draw_reason TEXT,
                updated_at REAL NOT NULL
            )
            """
        )
        _conn.commit()
        _conn_path = path
    return _conn


def save_game(game_id: str, game: ChessGame) -> None:
    with _lock:
        conn = _get_conn()
        conn.execute(
            """
            INSERT INTO games (game_id, mode, human_side, uci_history, resigned_by, draw_reason, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(game_id) DO UPDATE SET
                mode = excluded.mode,
                human_side = excluded.human_side,
                uci_history = excluded.uci_history,
                resigned_by = excluded.resigned_by,
                draw_reason = excluded.draw_reason,
                updated_at = excluded.updated_at
            """,
            (
                game_id,
                game.mode,
                game.human_side,
                json.dumps(game.uci_history),
                game.resigned_by,
                game.draw_reason,
                time.time(),
            ),
        )
        conn.commit()


def load_game(game_id: str) -> ChessGame | None:
    with _lock:
        conn = _get_conn()
        row = conn.execute(
            "SELECT mode, human_side, uci_history, resigned_by, draw_reason FROM games WHERE game_id = ?",
            (game_id,),
        ).fetchone()
        if row is None:
            return None
        return ChessGame(
            mode=row["mode"],
            human_side=row["human_side"],
            uci_history=json.loads(row["uci_history"]),
            resigned_by=row["resigned_by"],
            draw_reason=row["draw_reason"],
        )


def close_db() -> None:
    global _conn, _conn_path
    with _lock:
        if _conn is not None:
            _conn.close()
            _conn = None
            _conn_path = None
