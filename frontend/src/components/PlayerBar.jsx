import { PIECE_GLYPHS, formatClock } from "../utils/chessHelpers";

export default function PlayerBar({
  side,
  label,
  capturedPieces,
  advantage,
  clockMs,
  active,
  lowTime,
}) {
  // Pieces captured BY `side` are the opponent's pieces
  const oppColor = side === "white" ? "b" : "w";
  const glyphs = PIECE_GLYPHS[oppColor];

  return (
    <div className={`player-bar ${active ? "player-active" : ""}`}>
      <div className="player-meta">
        <span className={`player-dot ${side === "white" ? "dot-white" : "dot-black"}`} />
        <span className="player-name">{label}</span>
        {capturedPieces.length > 0 && (
          <span className="captured-list" aria-label="Captured pieces">
            {capturedPieces.map((p, idx) => (
              <span key={`${p}-${idx}`} className="captured-piece">
                {glyphs[p]}
              </span>
            ))}
          </span>
        )}
        {advantage > 0 && <span className="material-adv">+{advantage}</span>}
      </div>

      {clockMs !== null && (
        <div className={`clock ${active ? "clock-active" : ""} ${lowTime ? "clock-low" : ""}`}>
          {formatClock(clockMs)}
        </div>
      )}
    </div>
  );
}
