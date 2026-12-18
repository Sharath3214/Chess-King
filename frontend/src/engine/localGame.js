import { Chess } from "chess.js";

const PIECE_ORDER = { q: 0, r: 1, b: 2, n: 3, p: 4 };
const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9 };
export const START_FEN =
  "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

export class LocalChessGame {
  constructor({
    id = null,
    mode = "engine",
    humanSide = "white",
    uciHistory = [],
    resignedBy = null,
    drawReason = null,
  } = {}) {
    if (mode !== "engine" && mode !== "local") {
      throw new Error(`Invalid mode: ${mode}`);
    }
    if (humanSide !== "white" && humanSide !== "black") {
      throw new Error(`Invalid side: ${humanSide}`);
    }

    this.id = id || generateGameId();
    this.mode = mode;
    this.humanSide = humanSide;
    this.resignedBy = null;
    this.drawReason = null;
    this._rebuildFromUci(uciHistory);

    if (resignedBy === "white" || resignedBy === "black") {
      this.resignedBy = resignedBy;
    }
    if (drawReason) {
      this.drawReason = drawReason;
    }
  }

  _rebuildFromUci(uciHistory) {
    this.chess = new Chess();
    this.uciHistory = [];
    this.sanHistory = [];
    this.fenHistory = [this.chess.fen()];
    this.capturedByWhite = [];
    this.capturedByBlack = [];

    for (const uci of uciHistory) {
      this._pushUci(uci);
    }
  }

  _pushUci(uci) {
    if (typeof uci !== "string" || uci.length < 4 || uci.length > 5) {
      throw new Error(`Invalid move format: ${uci}`);
    }
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length === 5 ? uci[4] : undefined;

    let moveObj;
    try {
      moveObj = this.chess.move({ from, to, promotion });
    } catch {
      throw new Error(`Illegal move: ${uci}`);
    }
    if (!moveObj) {
      throw new Error(`Illegal move: ${uci}`);
    }

    if (moveObj.captured) {
      if (moveObj.color === "w") {
        this.capturedByWhite.push(moveObj.captured);
      } else {
        this.capturedByBlack.push(moveObj.captured);
      }
    }

    this.sanHistory.push(moveObj.san);
    this.uciHistory.push(uci);
    this.fenHistory.push(this.chess.fen());
  }

  makeMove(uci) {
    if (this.isGameOver()) {
      throw new Error("The game is already over");
    }
    this._pushUci(uci);
  }

  undo(steps = 1) {
    if (steps < 1) {
      throw new Error("Steps must be at least 1");
    }
    if (this.resignedBy !== null || this.drawReason !== null) {
      throw new Error("Cannot undo after resignation or agreed draw");
    }
    if (this.uciHistory.length === 0) {
      throw new Error("No moves to undo");
    }

    const targetLen = Math.max(0, this.uciHistory.length - steps);
    const undone = this.uciHistory.length - targetLen;
    const remaining = this.uciHistory.slice(0, targetLen);
    this._rebuildFromUci(remaining);
    return undone;
  }

  resign(side) {
    if (side !== "white" && side !== "black") {
      throw new Error(`Invalid side: ${side}`);
    }
    if (this.isGameOver()) {
      throw new Error("The game is already over");
    }
    this.resignedBy = side;
  }

  claimDraw() {
    if (this.isGameOver()) {
      throw new Error("The game is already over");
    }
    if (this.chess.isThreefoldRepetition()) {
      this.drawReason = "threefold_repetition";
    } else if (this.chess.isDrawByFiftyMoves()) {
      this.drawReason = "fifty_moves";
    } else {
      throw new Error("No draw claim available in this position");
    }
  }

  isGameOver() {
    return (
      this.resignedBy !== null ||
      this.drawReason !== null ||
      this.chess.isGameOver()
    );
  }

  result() {
    if (this.resignedBy === "white") return "0-1";
    if (this.resignedBy === "black") return "1-0";
    if (this.drawReason !== null) return "1/2-1/2";
    if (!this.chess.isGameOver()) return null;
    if (this.chess.isCheckmate()) {
      return this.chess.turn() === "w" ? "0-1" : "1-0";
    }
    return "1/2-1/2";
  }

  outcomeReason() {
    if (this.resignedBy !== null) return "resignation";
    if (this.drawReason !== null) return this.drawReason;
    if (this.chess.isCheckmate()) return "checkmate";
    if (this.chess.isStalemate()) return "stalemate";
    if (this.chess.isInsufficientMaterial()) return "insufficient_material";
    if (this.chess.isThreefoldRepetition()) return "threefold_repetition";
    if (this.chess.isDrawByFiftyMoves()) return "fifty_moves";
    if (this.chess.isDraw()) return "draw";
    return null;
  }

  _materialBalance() {
    let score = 0;
    for (const row of this.chess.board()) {
      for (const cell of row) {
        if (!cell || cell.type === "k") continue;
        const val = PIECE_VALUES[cell.type] || 0;
        score += cell.color === "w" ? val : -val;
      }
    }
    return score;
  }

  _checkSquare() {
    if (!this.chess.isCheck()) return null;
    const turn = this.chess.turn();
    for (const row of this.chess.board()) {
      for (const cell of row) {
        if (cell && cell.type === "k" && cell.color === turn) {
          return cell.square;
        }
      }
    }
    return null;
  }

  toPgn() {
    const copy = new Chess();
    for (const uci of this.uciHistory) {
      copy.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci.length === 5 ? uci[4] : undefined,
      });
    }
    copy.setHeader("Event", "Chess King");
    copy.setHeader("Site", "Offline");
    if (this.mode === "engine") {
      copy.setHeader("White", this.humanSide === "white" ? "Player" : "Stockfish");
      copy.setHeader("Black", this.humanSide === "white" ? "Stockfish" : "Player");
    } else {
      copy.setHeader("White", "White");
      copy.setHeader("Black", "Black");
    }
    copy.setHeader("Result", this.result() || "*");
    return copy.pgn();
  }

  serialize() {
    return {
      id: this.id,
      mode: this.mode,
      humanSide: this.humanSide,
      uciHistory: [...this.uciHistory],
      resignedBy: this.resignedBy,
      drawReason: this.drawReason,
    };
  }

  state() {
    const lastUci =
      this.uciHistory.length > 0
        ? this.uciHistory[this.uciHistory.length - 1]
        : null;
    const lastMove = lastUci
      ? { from: lastUci.slice(0, 2), to: lastUci.slice(2, 4) }
      : null;

    const over = this.isGameOver();
    const canClaimDraw =
      !over &&
      (this.chess.isThreefoldRepetition() || this.chess.isDrawByFiftyMoves());

    return {
      game_id: this.id,
      fen: this.chess.fen(),
      turn: this.chess.turn() === "w" ? "white" : "black",
      mode: this.mode,
      human_side: this.humanSide,
      is_check: this.chess.isCheck(),
      check_square: this._checkSquare(),
      is_checkmate: this.chess.isCheckmate(),
      is_stalemate: this.chess.isStalemate(),
      is_game_over: over,
      result: this.result(),
      outcome_reason: this.outcomeReason(),
      resigned_by: this.resignedBy,
      can_claim_draw: canClaimDraw,
      legal_moves: over
        ? []
        : this.chess
            .moves({ verbose: true })
            .map((m) => m.from + m.to + (m.promotion || "")),
      history: [...this.sanHistory],
      uci_history: [...this.uciHistory],
      fen_history: [...this.fenHistory],
      last_move: lastMove,
      captured: {
        white: [...this.capturedByWhite].sort(
          (a, b) => (PIECE_ORDER[a] ?? 9) - (PIECE_ORDER[b] ?? 9)
        ),
        black: [...this.capturedByBlack].sort(
          (a, b) => (PIECE_ORDER[a] ?? 9) - (PIECE_ORDER[b] ?? 9)
        ),
        material_balance: this._materialBalance(),
      },
    };
  }
}

export function uciToSan(fen, uci) {
  if (!uci) return null;
  try {
    const chess = new Chess(fen);
    const move = chess.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci.length === 5 ? uci[4] : undefined,
    });
    return move ? move.san : null;
  } catch {
    return null;
  }
}

function generateGameId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `ck-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
