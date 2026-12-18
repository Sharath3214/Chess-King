import { useEffect } from "react";
import { PIECE_GLYPHS } from "../utils/chessHelpers";

const CHOICES = [
  { code: "q", name: "Queen" },
  { code: "r", name: "Rook" },
  { code: "b", name: "Bishop" },
  { code: "n", name: "Knight" },
];

export default function PromotionModal({ color, onSelect, onCancel }) {
  useEffect(() => {
    function handleKey(e) {
      if (e.key === "Escape") onCancel();
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onCancel]);

  const glyphs = color === "black" ? PIECE_GLYPHS.b : PIECE_GLYPHS.w;

  return (
    <div className="modal-backdrop" onClick={onCancel} role="dialog" aria-modal="true">
      <div className="promo-modal" onClick={(e) => e.stopPropagation()}>
        <h3>Promote Pawn</h3>
        <div className="promo-choices">
          {CHOICES.map((c) => (
            <button
              key={c.code}
              type="button"
              className="promo-btn"
              onClick={() => onSelect(c.code)}
              title={c.name}
            >
              <span className="promo-glyph">{glyphs[c.code]}</span>
              <span className="promo-name">{c.name}</span>
            </button>
          ))}
        </div>
        <button type="button" className="promo-cancel" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
