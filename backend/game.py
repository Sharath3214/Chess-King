from __future__ import annotations

import io
import chess
import chess.pgn

PIECE_ORDER = {"q": 0, "r": 1, "b": 2, "n": 3, "p": 4}
PIECE_VALUES = {
    chess.PAWN: 1,
    chess.KNIGHT: 3,
    chess.BISHOP: 3,
    chess.ROOK: 5,
    chess.QUEEN: 9,
}


class ChessGame:
    """Wraps a python-chess Board with history, game outcomes, captures, and PGN export."""

    def __init__(
        self,
        mode: str = "engine",
        human_side: str = "white",
        uci_history: list[str] | None = None,
        resigned_by: str | None = None,
        draw_reason: str | None = None,
    ):
        if mode not in ("engine", "local"):
            raise ValueError(f"Invalid mode: {mode}")
        if human_side not in ("white", "black"):
            raise ValueError(f"Invalid side: {human_side}")

        self.mode = mode
        self.human_side = human_side
        self.board = chess.Board()
        self.san_history: list[str] = []
        self.uci_history: list[str] = []
        self.fen_history: list[str] = [self.board.fen()]
        self.captured_by_white: list[str] = []
        self.captured_by_black: list[str] = []
        self.resigned_by: str | None = None
        self.draw_reason: str | None = None

        if uci_history:
            for uci in uci_history:
                self.make_move(uci)

        if resigned_by in ("white", "black"):
            self.resigned_by = resigned_by
        if draw_reason:
            self.draw_reason = draw_reason

    def make_move(self, uci: str) -> None:
        """Play a move given in UCI format, e.g. 'e2e4' or 'e7e8q' (promotion)."""
        if self.is_game_over():
            raise ValueError("The game is already over")

        try:
            move = chess.Move.from_uci(uci)
        except ValueError:
            raise ValueError(f"Invalid move format: {uci}")

        if move not in self.board.legal_moves:
            raise ValueError(f"Illegal move: {uci}")

        if self.board.is_capture(move):
            if self.board.is_en_passant(move):
                captured_symbol = "p"
            else:
                captured_piece = self.board.piece_at(move.to_square)
                captured_symbol = captured_piece.symbol().lower() if captured_piece else "p"

            if self.board.turn == chess.WHITE:
                self.captured_by_white.append(captured_symbol)
            else:
                self.captured_by_black.append(captured_symbol)

        self.san_history.append(self.board.san(move))
        self.uci_history.append(move.uci())
        self.board.push(move)
        self.fen_history.append(self.board.fen())

    def undo(self, steps: int = 1) -> int:
        """Undo up to `steps` half-moves. Returns the number of moves actually undone."""
        if steps < 1:
            raise ValueError("Steps must be at least 1")
        if self.resigned_by is not None or self.draw_reason is not None:
            raise ValueError("Cannot undo after resignation or agreed draw")
        if not self.uci_history:
            raise ValueError("No moves to undo")

        undone = 0
        # Rebuild cleanly via replay so captures/FEN/SAN stay 100% consistent
        target_len = max(0, len(self.uci_history) - steps)
        undone = len(self.uci_history) - target_len
        remaining = self.uci_history[:target_len]

        self.board = chess.Board()
        self.san_history = []
        self.uci_history = []
        self.fen_history = [self.board.fen()]
        self.captured_by_white = []
        self.captured_by_black = []
        for uci in remaining:
            self.make_move(uci)
        return undone

    def resign(self, side: str) -> None:
        if side not in ("white", "black"):
            raise ValueError(f"Invalid side: {side}")
        if self.is_game_over():
            raise ValueError("The game is already over")
        self.resigned_by = side

    def claim_draw(self) -> None:
        if self.is_game_over():
            raise ValueError("The game is already over")
        if not self.board.can_claim_draw():
            raise ValueError("No draw claim available in this position")
        if self.board.can_claim_threefold_repetition():
            self.draw_reason = "threefold_repetition"
        else:
            self.draw_reason = "fifty_moves"

    def is_game_over(self) -> bool:
        return (
            self.resigned_by is not None
            or self.draw_reason is not None
            or self.board.is_game_over()
        )

    def result(self) -> str | None:
        if self.resigned_by == "white":
            return "0-1"
        if self.resigned_by == "black":
            return "1-0"
        if self.draw_reason is not None:
            return "1/2-1/2"
        if self.board.is_game_over():
            return self.board.result()
        return None

    def outcome_reason(self) -> str | None:
        if self.resigned_by is not None:
            return "resignation"
        if self.draw_reason is not None:
            return self.draw_reason
        b = self.board
        if b.is_checkmate():
            return "checkmate"
        if b.is_stalemate():
            return "stalemate"
        if b.is_insufficient_material():
            return "insufficient_material"
        if b.is_seventyfive_moves():
            return "seventyfive_moves"
        if b.is_fivefold_repetition():
            return "fivefold_repetition"
        return None

    def _material_balance(self) -> int:
        """Positive if White is ahead in material, negative if Black is ahead."""
        score = 0
        for piece_type, value in PIECE_VALUES.items():
            white_count = len(self.board.pieces(piece_type, chess.WHITE))
            black_count = len(self.board.pieces(piece_type, chess.BLACK))
            score += (white_count - black_count) * value
        return score

    def to_pgn(self) -> str:
        game = chess.pgn.Game.from_board(self.board)
        game.headers["Event"] = "Chess King"
        game.headers["Site"] = "Local"
        if self.mode == "engine":
            game.headers["White"] = "Player" if self.human_side == "white" else "Stockfish"
            game.headers["Black"] = "Stockfish" if self.human_side == "white" else "Player"
        else:
            game.headers["White"] = "White"
            game.headers["Black"] = "Black"
        game.headers["Result"] = self.result() or "*"

        exporter = chess.pgn.StringExporter(headers=True, variations=False, comments=False)
        return game.accept(exporter)

    def state(self) -> dict:
        b = self.board
        last_move = None
        if self.uci_history:
            last_uci = self.uci_history[-1]
            last_move = {"from": last_uci[:2], "to": last_uci[2:4]}

        king_sq = b.king(b.turn)
        check_square = chess.square_name(king_sq) if (b.is_check() and king_sq is not None) else None

        return {
            "fen": b.fen(),
            "turn": "white" if b.turn == chess.WHITE else "black",
            "mode": self.mode,
            "human_side": self.human_side,
            "is_check": b.is_check(),
            "check_square": check_square,
            "is_checkmate": b.is_checkmate(),
            "is_stalemate": b.is_stalemate(),
            "is_game_over": self.is_game_over(),
            "result": self.result(),
            "outcome_reason": self.outcome_reason(),
            "resigned_by": self.resigned_by,
            "can_claim_draw": (not self.is_game_over()) and b.can_claim_draw(),
            "legal_moves": [] if self.is_game_over() else [m.uci() for m in b.legal_moves],
            "history": list(self.san_history),
            "uci_history": list(self.uci_history),
            "fen_history": list(self.fen_history),
            "last_move": last_move,
            "captured": {
                "white": sorted(self.captured_by_white, key=lambda p: PIECE_ORDER.get(p, 9)),
                "black": sorted(self.captured_by_black, key=lambda p: PIECE_ORDER.get(p, 9)),
                "material_balance": self._material_balance(),
            },
        }
