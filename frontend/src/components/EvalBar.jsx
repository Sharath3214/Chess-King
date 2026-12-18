import { formatEval } from "../utils/chessHelpers";

export default function EvalBar({ evaluation, orientation }) {
  const { label, whitePercent } = formatEval(
    evaluation?.eval_cp,
    evaluation?.mate_in
  );

  // When orientation is "white", white is at the bottom; when "black", white is at the top.
  const whiteOnBottom = orientation === "white";
  const whiteFavored = whitePercent >= 50;

  return (
    <div
      className="eval-bar"
      title={`Stockfish evaluation: ${label}`}
      aria-label={`Evaluation ${label}`}
    >
      <div
        className="eval-fill-white"
        style={{
          height: `${whitePercent}%`,
          order: whiteOnBottom ? 2 : 1,
        }}
      />
      <div
        className="eval-fill-black"
        style={{
          height: `${100 - whitePercent}%`,
          order: whiteOnBottom ? 1 : 2,
        }}
      />
      <span
        className={`eval-label ${
          whiteFavored ? "eval-label-white" : "eval-label-black"
        } ${whiteOnBottom ? "eval-bottom" : "eval-top"}`}
      >
        {label}
      </span>
    </div>
  );
}
