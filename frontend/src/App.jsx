import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chessboard } from "react-chessboard";
import EvalBar from "./components/EvalBar";
import PlayerBar from "./components/PlayerBar";
import PromotionModal from "./components/PromotionModal";
import { LocalChessGame, START_FEN } from "./engine/localGame";
import { stockfishClient } from "./engine/stockfishClient";
import {
  BOARD_THEMES,
  TIME_CONTROLS,
  formatStatus,
  isPromotionMove,
  legalTargetsFrom,
  parseFenPieces,
} from "./utils/chessHelpers";
import { playChessSound } from "./utils/sound";

const STORAGE_KEY = "chess_king_offline_game_v1";

function soundForMove(gameData) {
  if (!gameData) return;
  if (gameData.is_game_over) {
    playChessSound("gameover", false);
    return;
  }
  if (gameData.is_check) {
    playChessSound("check", false);
    return;
  }
  const lastSan = gameData.history?.[gameData.history.length - 1] || "";
  if (lastSan.startsWith("O-O")) {
    playChessSound("castle", false);
  } else if (lastSan.includes("=")) {
    playChessSound("promote", false);
  } else if (lastSan.includes("x")) {
    playChessSound("capture", false);
  } else {
    playChessSound("move", false);
  }
}

function loadSavedGame() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return new LocalChessGame(parsed);
  } catch {
    localStorage.removeItem(STORAGE_KEY);
    return null;
  }
}

function getOrCreateInitialGame() {
  const saved = loadSavedGame();
  if (saved) return saved;
  const fresh = new LocalChessGame({ mode: "engine", humanSide: "white" });
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh.serialize()));
  } catch {
    // Ignore storage quota errors
  }
  return fresh;
}

export default function App() {
  const [initialInstance] = useState(() => getOrCreateInitialGame());
  const initialState = initialInstance.state();

  const [game, setGame] = useState(initialState);
  const [error, setError] = useState("");
  const [mode, setMode] = useState(initialState.mode);
  const [humanSide, setHumanSide] = useState(initialState.human_side);
  const [orientation, setOrientation] = useState(
    initialState.mode === "engine" ? initialState.human_side : "white"
  );
  const [skill, setSkill] = useState(8);
  const [thinking, setThinking] = useState(false);

  // Interactive UX states
  const [selectedSquare, setSelectedSquare] = useState(null);
  const [pendingPromo, setPendingPromo] = useState(null);
  const [viewPly, setViewPly] = useState(null);
  const [themeKey, setThemeKey] = useState("classic");
  const [muted, setMuted] = useState(false);
  const [showEval, setShowEval] = useState(true);
  const [evaluation, setEvaluation] = useState(null);
  const [hintMove, setHintMove] = useState(null);
  const [pgnCopied, setPgnCopied] = useState(false);

  // Clocks
  const [timeControlId, setTimeControlId] = useState("unlimited");
  const [clocks, setClocks] = useState({ white: null, black: null });
  const [timedOutSide, setTimedOutSide] = useState(null);

  const gameRef = useRef(initialInstance);
  const session = useRef(0);
  const lastTapRef = useRef({ square: null, time: 0 });
  const skillRef = useRef(skill);
  const mutedRef = useRef(muted);
  const showEvalRef = useRef(showEval);
  const timeControlRef = useRef(TIME_CONTROLS[0]);

  useEffect(() => {
    skillRef.current = skill;
    mutedRef.current = muted;
    showEvalRef.current = showEval;
    timeControlRef.current =
      TIME_CONTROLS.find((tc) => tc.id === timeControlId) || TIME_CONTROLS[0];
  }, [skill, muted, showEval, timeControlId]);

  const persistAndSync = useCallback((instance) => {
    gameRef.current = instance;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(instance.serialize()));
    } catch {
      // Ignore storage quota errors
    }
    const nextState = instance.state();
    setGame(nextState);
    return nextState;
  }, []);

  const triggerSound = useCallback((gameData) => {
    if (!mutedRef.current) {
      soundForMove(gameData);
    }
  }, []);

  const refreshEval = useCallback(async (fen, token) => {
    if (!showEvalRef.current || !fen) return;
    try {
      const analysis = await stockfishClient.analyzePosition(fen, 150);
      if (token !== session.current) return;
      setEvaluation(analysis);
    } catch {
      // Non-critical if analysis is interrupted
    }
  }, []);

  const askEngine = useCallback(
    async (token) => {
      const instance = gameRef.current;
      if (!instance || instance.isGameOver()) return null;

      setThinking(true);
      try {
        const uci = await stockfishClient.bestMove(
          instance.chess.fen(),
          skillRef.current,
          380
        );
        if (token !== session.current || gameRef.current !== instance) {
          return null;
        }
        instance.makeMove(uci);
        const nextState = persistAndSync(instance);
        setError("");
        setHintMove(null);
        setViewPly(null);
        triggerSound(nextState);

        const inc = timeControlRef.current.incrementMs;
        if (inc > 0) {
          const movedSide = nextState.turn === "white" ? "black" : "white";
          setClocks((prev) =>
            prev[movedSide] === null
              ? prev
              : { ...prev, [movedSide]: prev[movedSide] + inc }
          );
        }

        refreshEval(nextState.fen, token);
        return nextState;
      } catch (err) {
        if (token !== session.current) return null;
        setError(err?.message || "Stockfish could not move.");
        return null;
      } finally {
        if (token === session.current) setThinking(false);
      }
    },
    [persistAndSync, refreshEval, triggerSound]
  );

  const startNewGame = useCallback(
    async (
      nextMode = mode,
      nextSide = humanSide,
      nextTimeControlId = timeControlId
    ) => {
      const token = ++session.current;
      const tc =
        TIME_CONTROLS.find((item) => item.id === nextTimeControlId) ||
        TIME_CONTROLS[0];

      setThinking(false);
      setError("");
      setSelectedSquare(null);
      setPendingPromo(null);
      setViewPly(null);
      setHintMove(null);
      setEvaluation(null);
      setTimedOutSide(null);
      setMode(nextMode);
      setHumanSide(nextSide);
      setOrientation(nextMode === "engine" ? nextSide : "white");
      setTimeControlId(tc.id);
      setClocks({ white: tc.initialMs, black: tc.initialMs });

      const instance = new LocalChessGame({
        mode: nextMode,
        humanSide: nextSide,
      });
      const state = persistAndSync(instance);

      if (nextMode === "engine" && nextSide === "black") {
        await askEngine(token);
      } else {
        refreshEval(state.fen, token);
      }
    },
    [askEngine, humanSide, mode, persistAndSync, refreshEval, timeControlId]
  );

  // Run Stockfish or initial position analysis on initial mount
  useEffect(() => {
    const token = ++session.current;
    const instance = gameRef.current;
    if (!instance) return;
    const state = instance.state();
    if (
      state.mode === "engine" &&
      !state.is_game_over &&
      state.turn !== state.human_side
    ) {
      askEngine(token);
    } else {
      refreshEval(state.fen, token);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Live clock countdown once first move is played
  useEffect(() => {
    if (
      !game ||
      game.is_game_over ||
      timedOutSide ||
      game.history.length === 0 ||
      clocks.white === null ||
      clocks.black === null
    ) {
      return;
    }

    const activeSide = game.turn;
    let lastTick = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      const delta = now - lastTick;
      lastTick = now;

      setClocks((prev) => {
        if (prev[activeSide] === null) return prev;
        const nextVal = Math.max(0, prev[activeSide] - delta);
        if (nextVal === 0) {
          setTimedOutSide(activeSide);
          if (!mutedRef.current) playChessSound("gameover", false);
        }
        return { ...prev, [activeSide]: nextVal };
      });
    }, 200);

    return () => clearInterval(timer);
  }, [game, timedOutSide, clocks.white, clocks.black]);

  // Keyboard navigation through move history
  useEffect(() => {
    function handleKeyDown(e) {
      if (!game || game.fen_history.length <= 1) return;
      if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
      const maxPly = game.fen_history.length - 1;
      const current = viewPly === null ? maxPly : viewPly;

      if (e.key === "ArrowLeft") {
        e.preventDefault();
        setSelectedSquare(null);
        setViewPly(Math.max(0, current - 1));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setSelectedSquare(null);
        const next = current + 1;
        setViewPly(next >= maxPly ? null : next);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [game, viewPly]);

  const totalPlies = game ? game.fen_history.length - 1 : 0;
  const viewingHistory = viewPly !== null && viewPly < totalPlies;
  const effectivePly = viewingHistory ? viewPly : totalPlies;
  const displayedFen = game ? game.fen_history[effectivePly] : START_FEN;

  const canHumanInteract = Boolean(
    game &&
      !game.is_game_over &&
      !timedOutSide &&
      !thinking &&
      !viewingHistory &&
      (game.mode === "local" || game.turn === game.human_side)
  );

  const submitMove = useCallback(
    async (uci) => {
      const instance = gameRef.current;
      if (!instance) return false;
      const token = session.current;
      const movedSide = instance.state().turn;

      setSelectedSquare(null);
      setPendingPromo(null);
      setHintMove(null);
      setViewPly(null);

      try {
        instance.makeMove(uci);
        const nextState = persistAndSync(instance);
        setError("");
        triggerSound(nextState);

        const inc = timeControlRef.current.incrementMs;
        if (inc > 0) {
          setClocks((prev) =>
            prev[movedSide] === null
              ? prev
              : { ...prev, [movedSide]: prev[movedSide] + inc }
          );
        }

        if (nextState.mode === "engine" && !nextState.is_game_over) {
          await askEngine(token);
        } else {
          refreshEval(nextState.fen, token);
        }
        return true;
      } catch (err) {
        setError(err?.message || "Illegal move.");
        return false;
      }
    },
    [askEngine, persistAndSync, refreshEval, triggerSound]
  );

  function onPieceDrop({ piece, sourceSquare, targetSquare }) {
    if (!canHumanInteract || !targetSquare || sourceSquare === targetSquare) {
      return false;
    }

    const activeColor = game.turn === "white" ? "w" : "b";
    if (piece.pieceType[0] !== activeColor) return false;

    if (isPromotionMove(game.legal_moves, sourceSquare, targetSquare)) {
      setSelectedSquare(null);
      setPendingPromo({
        from: sourceSquare,
        to: targetSquare,
        color: game.turn,
      });
      return false;
    }

    const move = sourceSquare + targetSquare;
    if (!game.legal_moves.includes(move)) return false;

    submitMove(move);
    return true;
  }

  function onSquareClick({ piece, square }) {
    if (!canHumanInteract) return;

    const now = Date.now();
    if (
      lastTapRef.current.square === square &&
      now - lastTapRef.current.time < 120
    ) {
      return;
    }
    lastTapRef.current = { square, time: now };

    const activeColor = game.turn === "white" ? "w" : "b";

    if (selectedSquare) {
      if (selectedSquare === square) {
        setSelectedSquare(null);
        return;
      }

      const targets = legalTargetsFrom(game.legal_moves, selectedSquare);
      if (targets.includes(square)) {
        if (isPromotionMove(game.legal_moves, selectedSquare, square)) {
          setPendingPromo({
            from: selectedSquare,
            to: square,
            color: game.turn,
          });
          setSelectedSquare(null);
        } else {
          submitMove(selectedSquare + square);
        }
        return;
      }
    }

    if (piece && piece.pieceType[0] === activeColor) {
      setSelectedSquare(square);
    } else {
      setSelectedSquare(null);
    }
  }

  function handleUndo() {
    const instance = gameRef.current;
    if (!instance || !game || thinking || game.history.length === 0) return;
    const token = ++session.current;
    const steps =
      game.mode === "engine" &&
      game.turn === game.human_side &&
      game.history.length >= 2
        ? 2
        : 1;

    setSelectedSquare(null);
    setPendingPromo(null);
    setHintMove(null);
    setViewPly(null);

    try {
      instance.undo(steps);
      const nextState = persistAndSync(instance);
      setError("");
      refreshEval(nextState.fen, token);
    } catch (err) {
      setError(err?.message || "Cannot undo move.");
    }
  }

  function handleResign() {
    const instance = gameRef.current;
    if (!instance || !game || game.is_game_over || timedOutSide || thinking) return;
    ++session.current;
    const resignSide = game.mode === "engine" ? game.human_side : game.turn;
    try {
      instance.resign(resignSide);
      const nextState = persistAndSync(instance);
      setSelectedSquare(null);
      setHintMove(null);
      setViewPly(null);
      triggerSound(nextState);
    } catch (err) {
      setError(err?.message || "Could not resign.");
    }
  }

  function handleClaimDraw() {
    const instance = gameRef.current;
    if (!instance || !game || !game.can_claim_draw || thinking) return;
    ++session.current;
    try {
      instance.claimDraw();
      const nextState = persistAndSync(instance);
      setSelectedSquare(null);
      setHintMove(null);
      setViewPly(null);
      triggerSound(nextState);
    } catch (err) {
      setError(err?.message || "Could not claim draw.");
    }
  }

  async function handleHint() {
    if (!game || game.is_game_over || timedOutSide || thinking) return;
    try {
      const analysis = await stockfishClient.analyzePosition(game.fen, 260);
      setEvaluation(analysis);
      if (analysis.best_move) {
        setHintMove(analysis);
      }
    } catch (err) {
      setError(err?.message || "Could not compute hint.");
    }
  }

  async function handleCopyPgn() {
    const instance = gameRef.current;
    if (!instance) return;
    try {
      await navigator.clipboard.writeText(instance.toPgn());
      setPgnCopied(true);
      setTimeout(() => setPgnCopied(false), 1800);
    } catch {
      setError("Could not copy PGN.");
    }
  }

  function handleDownloadPgn() {
    const instance = gameRef.current;
    if (!instance) return;
    try {
      const blob = new Blob([instance.toPgn()], {
        type: "application/x-chess-pgn",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `chess-king-${instance.id.slice(0, 8)}.pgn`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setError("Could not download PGN.");
    }
  }

  const squareStyles = useMemo(() => {
    const styles = {};
    if (!game) return styles;

    if (effectivePly > 0) {
      const uci = game.uci_history[effectivePly - 1];
      if (uci) {
        styles[uci.slice(0, 2)] = { backgroundColor: "rgba(255, 213, 79, 0.42)" };
        styles[uci.slice(2, 4)] = { backgroundColor: "rgba(255, 213, 79, 0.55)" };
      }
    }

    if (!viewingHistory && game.check_square) {
      styles[game.check_square] = {
        background:
          "radial-gradient(circle, rgba(235, 64, 52, 0.9) 0%, rgba(235, 64, 52, 0.45) 55%, transparent 75%)",
      };
    }

    if (selectedSquare && canHumanInteract) {
      styles[selectedSquare] = {
        backgroundColor: "rgba(106, 176, 76, 0.55)",
      };
      const boardPieces = parseFenPieces(displayedFen);
      const targets = legalTargetsFrom(game.legal_moves, selectedSquare);
      for (const sq of targets) {
        const hasPiece = Boolean(boardPieces[sq]);
        styles[sq] = {
          ...(styles[sq] || {}),
          background: hasPiece
            ? "radial-gradient(circle, transparent 58%, rgba(0, 0, 0, 0.34) 60%, rgba(0, 0, 0, 0.34) 74%, transparent 76%)"
            : "radial-gradient(circle, rgba(0, 0, 0, 0.28) 21%, transparent 23%)",
        };
      }
    }

    return styles;
  }, [canHumanInteract, displayedFen, effectivePly, game, selectedSquare, viewingHistory]);

  const hintArrows = useMemo(() => {
    if (!hintMove?.best_move || viewingHistory) return [];
    return [
      {
        startSquare: hintMove.best_move.slice(0, 2),
        endSquare: hintMove.best_move.slice(2, 4),
        color: "rgba(76, 175, 80, 0.85)",
      },
    ];
  }, [hintMove, viewingHistory]);

  const moveRows = useMemo(() => {
    const rows = [];
    if (!game) return rows;
    for (let i = 0; i < game.history.length; i += 2) {
      rows.push({
        number: i / 2 + 1,
        white: game.history[i],
        whitePly: i + 1,
        black: game.history[i + 1] || "",
        blackPly: i + 2,
      });
    }
    return rows;
  }, [game]);

  const theme = BOARD_THEMES[themeKey] || BOARD_THEMES.classic;
  const topSide = orientation === "white" ? "black" : "white";
  const bottomSide = orientation === "white" ? "white" : "black";

  function labelForSide(side) {
    if (!game || game.mode === "local") {
      return side === "white" ? "White" : "Black";
    }
    return side === game.human_side ? "You" : `Stockfish (${skill})`;
  }

  const balance = game?.captured?.material_balance || 0;
  const topAdv = topSide === "white" ? Math.max(0, balance) : Math.max(0, -balance);
  const bottomAdv = bottomSide === "white" ? Math.max(0, balance) : Math.max(0, -balance);
  const isLiveGameActive = Boolean(game && !game.is_game_over && !timedOutSide);

  return (
    <div className="page">
      <header className="topbar">
        <div>
          <h1>Chess King</h1>
          <p className="subtitle">
            {mode === "engine"
              ? "Offline vs. Stockfish"
              : "2-Player Local Match"}
          </p>
        </div>
        <div className="topbar-actions">
          <button
            type="button"
            className={muted ? "" : "active"}
            onClick={() => setMuted((m) => !m)}
            title={muted ? "Unmute sounds" : "Mute sounds"}
          >
            {muted ? "Sound: Off" : "Sound: On"}
          </button>
          <button
            type="button"
            className={showEval ? "active" : ""}
            onClick={() => setShowEval((v) => !v)}
          >
            {showEval ? "Eval: On" : "Eval: Off"}
          </button>
          <select
            className="theme-select"
            value={themeKey}
            onChange={(e) => setThemeKey(e.target.value)}
            aria-label="Board theme"
          >
            {Object.entries(BOARD_THEMES).map(([key, item]) => (
              <option key={key} value={key}>
                {item.label}
              </option>
            ))}
          </select>
        </div>
      </header>

      {error && <p className="error">{error}</p>}

      <div className="layout">
        <div className="board-stage">
          {showEval && <EvalBar evaluation={evaluation} orientation={orientation} />}

          <div className="board-column">
            <PlayerBar
              side={topSide}
              label={labelForSide(topSide)}
              capturedPieces={game?.captured?.[topSide] || []}
              advantage={topAdv}
              clockMs={clocks[topSide]}
              active={isLiveGameActive && game?.turn === topSide}
              lowTime={clocks[topSide] !== null && clocks[topSide] < 20000}
            />

            <div className="board">
              <Chessboard
                options={{
                  id: "main-board",
                  position: displayedFen,
                  boardOrientation: orientation,
                  onPieceDrop,
                  onSquareClick,
                  squareStyles,
                  arrows: hintArrows,
                  darkSquareStyle: { backgroundColor: theme.dark },
                  lightSquareStyle: { backgroundColor: theme.light },
                  dragActivationDistance: 10,
                  allowDragOffBoard: false,
                  allowDrawingArrows: false,
                  allowDragging: Boolean(canHumanInteract),
                  canDragPiece: ({ piece }) => {
                    if (!canHumanInteract) return false;
                    const color = piece.pieceType[0];
                    return game.turn === "white" ? color === "w" : color === "b";
                  },
                }}
              />
            </div>

            <PlayerBar
              side={bottomSide}
              label={labelForSide(bottomSide)}
              capturedPieces={game?.captured?.[bottomSide] || []}
              advantage={bottomAdv}
              clockMs={clocks[bottomSide]}
              active={isLiveGameActive && game?.turn === bottomSide}
              lowTime={clocks[bottomSide] !== null && clocks[bottomSide] < 20000}
            />
          </div>
        </div>

        <aside className="panel">
          <div className={`status-banner ${game?.is_game_over || timedOutSide ? "status-over" : ""}`}>
            <h2>{formatStatus(game, thinking, timedOutSide)}</h2>
            {viewingHistory && (
              <div className="history-banner">
                Viewing move {effectivePly} of {totalPlies} —{" "}
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => setViewPly(null)}
                >
                  Return to live board
                </button>
              </div>
            )}
            {hintMove?.best_move_san && !viewingHistory && (
              <div className="hint-banner">
                Suggested move: <strong>{hintMove.best_move_san}</strong>
              </div>
            )}
          </div>

          <div className="control-group">
            <span className="group-label">Game Mode</span>
            <div className="side-row">
              <button
                type="button"
                className={mode === "engine" && humanSide === "white" ? "active" : ""}
                onClick={() => startNewGame("engine", "white", timeControlId)}
              >
                vs AI (White)
              </button>
              <button
                type="button"
                className={mode === "engine" && humanSide === "black" ? "active" : ""}
                onClick={() => startNewGame("engine", "black", timeControlId)}
              >
                vs AI (Black)
              </button>
              <button
                type="button"
                className={mode === "local" ? "active" : ""}
                onClick={() => startNewGame("local", "white", timeControlId)}
              >
                2 Players
              </button>
            </div>
          </div>

          <div className="control-row">
            <label className="inline-field">
              <span className="group-label">Clock</span>
              <select
                value={timeControlId}
                onChange={(e) => startNewGame(mode, humanSide, e.target.value)}
              >
                {TIME_CONTROLS.map((tc) => (
                  <option key={tc.id} value={tc.id}>
                    {tc.label}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={() => startNewGame(mode, humanSide, timeControlId)}
            >
              New Game
            </button>

            <button
              type="button"
              onClick={() =>
                setOrientation((o) => (o === "white" ? "black" : "white"))
              }
            >
              Flip Board
            </button>
          </div>

          {mode === "engine" && (
            <label className="skill">
              <span>
                Stockfish Strength <strong>{skill}</strong>
                <span className="hint"> / 20</span>
              </span>
              <input
                type="range"
                min="0"
                max="20"
                value={skill}
                onChange={(e) => setSkill(Number(e.target.value))}
              />
            </label>
          )}

          <div className="action-row">
            <button
              type="button"
              disabled={!game || game.history.length === 0 || thinking || game.resigned_by !== null}
              onClick={handleUndo}
            >
              Undo
            </button>
            <button
              type="button"
              disabled={!isLiveGameActive || thinking}
              onClick={handleHint}
            >
              Hint
            </button>
            <button
              type="button"
              disabled={!isLiveGameActive || thinking}
              onClick={handleResign}
            >
              Resign
            </button>
            {game?.can_claim_draw && (
              <button
                type="button"
                className="active"
                disabled={thinking}
                onClick={handleClaimDraw}
              >
                Claim Draw
              </button>
            )}
          </div>

          <div className="moves-header">
            <h3>Moves</h3>
            <div className="history-nav">
              <button
                type="button"
                disabled={effectivePly === 0}
                onClick={() => {
                  setSelectedSquare(null);
                  setViewPly(0);
                }}
                title="First position"
              >
                {"|<"}
              </button>
              <button
                type="button"
                disabled={effectivePly === 0}
                onClick={() => {
                  setSelectedSquare(null);
                  setViewPly(Math.max(0, effectivePly - 1));
                }}
                title="Previous move"
              >
                {"<"}
              </button>
              <button
                type="button"
                disabled={!viewingHistory}
                onClick={() => {
                  setSelectedSquare(null);
                  const next = effectivePly + 1;
                  setViewPly(next >= totalPlies ? null : next);
                }}
                title="Next move"
              >
                {">"}
              </button>
              <button
                type="button"
                disabled={!viewingHistory}
                onClick={() => {
                  setSelectedSquare(null);
                  setViewPly(null);
                }}
                title="Latest position"
              >
                {">|"}
              </button>
            </div>
          </div>

          <div className="moves">
            {moveRows.length === 0 && <div className="hint">No moves yet</div>}
            {moveRows.map((r) => (
              <div key={r.number} className="move-row">
                <span className="move-num">{r.number}.</span>
                <button
                  type="button"
                  className={`move-cell ${effectivePly === r.whitePly ? "move-current" : ""}`}
                  onClick={() => {
                    setSelectedSquare(null);
                    setViewPly(r.whitePly === totalPlies ? null : r.whitePly);
                  }}
                >
                  {r.white}
                </button>
                {r.black ? (
                  <button
                    type="button"
                    className={`move-cell ${effectivePly === r.blackPly ? "move-current" : ""}`}
                    onClick={() => {
                      setSelectedSquare(null);
                      setViewPly(r.blackPly === totalPlies ? null : r.blackPly);
                    }}
                  >
                    {r.black}
                  </button>
                ) : (
                  <span />
                )}
              </div>
            ))}
          </div>

          <div className="pgn-row">
            <button type="button" onClick={handleCopyPgn} disabled={!game}>
              {pgnCopied ? "PGN Copied!" : "Copy PGN"}
            </button>
            <button type="button" onClick={handleDownloadPgn} disabled={!game}>
              Download PGN
            </button>
          </div>
        </aside>
      </div>

      {pendingPromo && (
        <PromotionModal
          color={pendingPromo.color}
          onSelect={(pieceCode) =>
            submitMove(pendingPromo.from + pendingPromo.to + pieceCode)
          }
          onCancel={() => setPendingPromo(null)}
        />
      )}
    </div>
  );
}
