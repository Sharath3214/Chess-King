from __future__ import annotations

import os
import uuid
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

import db
import engine
from game import ChessGame


@asynccontextmanager
async def lifespan(app: FastAPI):
    yield
    engine.close_engine()
    db.close_db()


app = FastAPI(title="Chess King API", lifespan=lifespan)

_default_origins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]
_extra_origins = [
    o.strip()
    for o in os.environ.get("CORS_ORIGINS", "").split(",")
    if o.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_default_origins + _extra_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)


class CreateGameRequest(BaseModel):
    mode: Literal["engine", "local"] = "engine"
    human_side: Literal["white", "black"] = "white"


class MoveRequest(BaseModel):
    move: str  # UCI format, e.g. "e2e4" or "e7e8q"


class EngineMoveRequest(BaseModel):
    skill: int = Field(default=8, ge=0, le=20)
    think_time: float = Field(default=0.5, ge=0.05, le=5)


class UndoRequest(BaseModel):
    steps: int = Field(default=1, ge=1, le=20)


class ResignRequest(BaseModel):
    side: Literal["white", "black"]


def _load_or_404(game_id: str) -> ChessGame:
    game = db.load_game(game_id)
    if game is None:
        raise HTTPException(status_code=404, detail="Game not found")
    return game


def _state_payload(game_id: str, game: ChessGame) -> dict:
    return {"game_id": game_id, **game.state()}


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/games")
def create_game(body: CreateGameRequest | None = None):
    req = body or CreateGameRequest()
    game_id = str(uuid.uuid4())
    game = ChessGame(mode=req.mode, human_side=req.human_side)
    db.save_game(game_id, game)
    return _state_payload(game_id, game)


@app.get("/games/{game_id}")
def read_game(game_id: str):
    game = _load_or_404(game_id)
    return _state_payload(game_id, game)


@app.post("/games/{game_id}/move")
def play_move(game_id: str, body: MoveRequest):
    game = _load_or_404(game_id)
    try:
        game.make_move(body.move)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    db.save_game(game_id, game)
    return _state_payload(game_id, game)


@app.post("/games/{game_id}/engine-move")
def play_engine_move(game_id: str, body: EngineMoveRequest):
    game = _load_or_404(game_id)
    if game.is_game_over():
        raise HTTPException(status_code=400, detail="The game is already over")
    try:
        move = engine.best_move(game.board, body.skill, body.think_time)
    except engine.EngineNotFound as e:
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=503, detail=f"Engine error: {e}")
    game.make_move(move.uci())
    db.save_game(game_id, game)
    return _state_payload(game_id, game)


@app.post("/games/{game_id}/undo")
def undo_move(game_id: str, body: UndoRequest | None = None):
    game = _load_or_404(game_id)
    req = body or UndoRequest()
    try:
        game.undo(req.steps)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    db.save_game(game_id, game)
    return _state_payload(game_id, game)


@app.post("/games/{game_id}/resign")
def resign_game(game_id: str, body: ResignRequest):
    game = _load_or_404(game_id)
    try:
        game.resign(body.side)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    db.save_game(game_id, game)
    return _state_payload(game_id, game)


@app.post("/games/{game_id}/claim-draw")
def claim_draw(game_id: str):
    game = _load_or_404(game_id)
    try:
        game.claim_draw()
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    db.save_game(game_id, game)
    return _state_payload(game_id, game)


@app.get("/games/{game_id}/analysis")
def analyze_game(
    game_id: str,
    think_time: float = Query(default=0.2, ge=0.05, le=2.0),
):
    game = _load_or_404(game_id)
    try:
        return engine.analyze_position(game.board, think_time=think_time)
    except engine.EngineNotFound as e:
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=503, detail=f"Engine error: {e}")


@app.get("/games/{game_id}/pgn")
def export_pgn(game_id: str):
    game = _load_or_404(game_id)
    return {"pgn": game.to_pgn()}
