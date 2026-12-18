export const BOARD_THEMES = {
  classic: {
    label: "Classic Green",
    light: "#eeeed2",
    dark: "#769656",
  },
  walnut: {
    label: "Walnut Wood",
    light: "#f0d9b5",
    dark: "#b58863",
  },
  slate: {
    label: "Midnight Slate",
    light: "#dee3e6",
    dark: "#6d8499",
  },
};

export const TIME_CONTROLS = [
  { id: "unlimited", label: "Unlimited", initialMs: null, incrementMs: 0 },
  { id: "3+2", label: "Blitz 3+2", initialMs: 3 * 60 * 1000, incrementMs: 2000 },
  { id: "5+0", label: "Blitz 5+0", initialMs: 5 * 60 * 1000, incrementMs: 0 },
  { id: "10+0", label: "Rapid 10+0", initialMs: 10 * 60 * 1000, incrementMs: 0 },
  { id: "15+10", label: "Rapid 15+10", initialMs: 15 * 60 * 1000, incrementMs: 10000 },
];

export const PIECE_GLYPHS = {
  w: { q: "♕", r: "♖", b: "♗", n: "♘", p: "♙" },
  b: { q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" },
};

const OUTCOME_LABELS = {
  checkmate: "Checkmate",
  stalemate: "Stalemate",
  resignation: "Resignation",
  insufficient_material: "Insufficient material",
  threefold_repetition: "Threefold repetition",
  fivefold_repetition: "Fivefold repetition",
  fifty_moves: "50-move rule",
  seventyfive_moves: "75-move rule",
};

export function formatStatus(game, thinking, timedOutSide) {
  if (timedOutSide) {
    const winner = timedOutSide === "white" ? "Black" : "White";
    return `Time out — ${winner} wins`;
  }
  if (!game) return "Loading...";
  if (thinking) return "Stockfish is thinking...";
  if (game.is_game_over) {
    const reason = OUTCOME_LABELS[game.outcome_reason] || "Game over";
    if (game.result === "1-0") return `${reason} — White wins`;
    if (game.result === "0-1") return `${reason} — Black wins`;
    if (game.result === "1/2-1/2") return `Draw by ${reason.toLowerCase()}`;
    return `Game over (${game.result})`;
  }
  const side = game.turn === "white" ? "White" : "Black";
  return game.is_check ? `${side} to move — Check!` : `${side} to move`;
}

export function formatClock(ms) {
  if (ms === null || ms === undefined) return "∞";
  const clamped = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function legalTargetsFrom(legalMoves, sourceSquare) {
  if (!legalMoves || !sourceSquare) return [];
  const targets = new Set();
  for (const uci of legalMoves) {
    if (uci.startsWith(sourceSquare)) {
      targets.add(uci.slice(2, 4));
    }
  }
  return Array.from(targets);
}

export function isPromotionMove(legalMoves, sourceSquare, targetSquare) {
  if (!legalMoves || !sourceSquare || !targetSquare) return false;
  const prefix = sourceSquare + targetSquare;
  return legalMoves.some((uci) => uci.startsWith(prefix) && uci.length === 5);
}

export function parseFenPieces(fen) {
  if (!fen) return {};
  const boardPart = fen.split(" ")[0];
  const ranks = boardPart.split("/");
  const map = {};
  const files = "abcdefgh";
  for (let r = 0; r < 8; r += 1) {
    let fileIdx = 0;
    for (const ch of ranks[r] || "") {
      if (ch >= "1" && ch <= "8") {
        fileIdx += Number(ch);
      } else {
        const sq = files[fileIdx] + String(8 - r);
        const color = ch === ch.toUpperCase() ? "w" : "b";
        map[sq] = color + ch.toUpperCase();
        fileIdx += 1;
      }
    }
  }
  return map;
}

export function findKingInCheck(fen) {
  if (!fen) return null;
  const parts = fen.split(" ");
  const turn = parts[1];
  const target = turn === "w" ? "wK" : "bK";
  const pieces = parseFenPieces(fen);
  for (const [sq, code] of Object.entries(pieces)) {
    if (code === target) return sq;
  }
  return null;
}

export function formatEval(evalCp, mateIn) {
  if (mateIn !== null && mateIn !== undefined) {
    if (mateIn === 0) return { label: "Mate", whitePercent: 50 };
    const absM = Math.abs(mateIn);
    return {
      label: mateIn > 0 ? `M${absM}` : `-M${absM}`,
      whitePercent: mateIn > 0 ? 100 : 0,
    };
  }
  if (evalCp === null || evalCp === undefined) {
    return { label: "0.0", whitePercent: 50 };
  }
  const pawns = evalCp / 100;
  const sign = pawns > 0.05 ? "+" : "";
  // Smooth sigmoid-like clamp between 5% and 95% over [-10, +10] pawns
  const clamped = Math.max(-1000, Math.min(1000, evalCp));
  const whitePercent = 50 + (clamped / 1000) * 45;
  return {
    label: `${sign}${pawns.toFixed(1)}`,
    whitePercent,
  };
}
