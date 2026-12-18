import { Chess } from "chess.js";
import { uciToSan } from "./localGame";

const WORKER_PATH = `${import.meta.env.BASE_URL || "./"}engine/stockfish-19-lite-single.js`;

class StockfishClient {
  constructor() {
    this.worker = null;
    this.readyPromise = null;
    this.queue = Promise.resolve();
    this.activeHandler = null;
    this.activeIsAnalysis = false;
  }

  _ensureWorker() {
    if (this.worker && this.readyPromise) {
      return this.readyPromise;
    }

    this.readyPromise = new Promise((resolve, reject) => {
      try {
        const worker = new Worker(WORKER_PATH);
        this.worker = worker;

        let uciOk = false;
        const initTimeout = setTimeout(() => {
          this._resetWorker();
          reject(new Error("Stockfish engine timed out while initializing"));
        }, 20000);

        worker.onmessage = (ev) => {
          const line = typeof ev.data === "string" ? ev.data : String(ev.data || "");

          if (!uciOk) {
            if (line === "uciok") {
              uciOk = true;
              worker.postMessage("isready");
            }
            return;
          }

          if (line === "readyok" && !this.activeHandler) {
            clearTimeout(initTimeout);
            resolve(worker);
            return;
          }

          if (this.activeHandler) {
            this.activeHandler(line);
          }
        };

        worker.onerror = (err) => {
          clearTimeout(initTimeout);
          const message = err?.message || "Stockfish worker crashed";
          this._resetWorker();
          reject(new Error(message));
        };

        worker.postMessage("uci");
      } catch (err) {
        this._resetWorker();
        reject(err);
      }
    });

    return this.readyPromise;
  }

  _resetWorker() {
    if (this.worker) {
      try {
        this.worker.terminate();
      } catch {
        // ignore
      }
    }
    this.worker = null;
    this.readyPromise = null;
    this.activeHandler = null;
    this.activeIsAnalysis = false;
  }

  _stopAnalysisIfRunning() {
    if (this.worker && this.activeHandler && this.activeIsAnalysis) {
      try {
        this.worker.postMessage("stop");
      } catch {
        // ignore
      }
    }
  }

  _enqueue(task) {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => {});
    return run;
  }

  _search(fen, skill, thinkTimeMs, isAnalysis = false) {
    if (!isAnalysis) {
      this._stopAnalysisIfRunning();
    }

    return this._enqueue(async () => {
      const worker = await this._ensureWorker();
      const clampedSkill = Math.max(0, Math.min(20, Math.round(skill)));
      const moveTime = Math.max(50, Math.min(3000, Math.round(thinkTimeMs)));
      const isBlackTurn = fen.split(" ")[1] === "b";

      return new Promise((resolve, reject) => {
        let evalCp = null;
        let mateIn = null;
        let pvBest = null;

        const timeout = setTimeout(() => {
          this.activeHandler = null;
          this.activeIsAnalysis = false;
          this._resetWorker();
          reject(new Error("Stockfish search timed out"));
        }, moveTime + 8000);

        this.activeIsAnalysis = isAnalysis;
        this.activeHandler = (line) => {
          if (line.startsWith("info ")) {
            const cpMatch = line.match(/\bscore cp (-?\d+)/);
            const mateMatch = line.match(/\bscore mate (-?\d+)/);
            if (cpMatch) {
              const rawCp = Number(cpMatch[1]);
              evalCp = isBlackTurn ? -rawCp : rawCp;
              mateIn = null;
            } else if (mateMatch) {
              const rawMate = Number(mateMatch[1]);
              mateIn = isBlackTurn ? -rawMate : rawMate;
              evalCp = null;
            }
            const pvMatch = line.match(/\bpv ([a-h][1-8][a-h][1-8][qrbn]?)/);
            if (pvMatch) {
              pvBest = pvMatch[1];
            }
            return;
          }

          if (line.startsWith("bestmove ")) {
            clearTimeout(timeout);
            this.activeHandler = null;
            this.activeIsAnalysis = false;
            const parts = line.split(/\s+/);
            const move = parts[1] && parts[1] !== "(none)" ? parts[1] : pvBest;
            resolve({
              bestMove: move || null,
              evalCp,
              mateIn,
            });
          }
        };

        worker.postMessage(`setoption name Skill Level value ${clampedSkill}`);
        worker.postMessage(`position fen ${fen}`);
        worker.postMessage(`go movetime ${moveTime}`);
      });
    });
  }

  async bestMove(fen, skill = 8, thinkTimeMs = 400) {
    const res = await this._search(fen, skill, thinkTimeMs, false);
    if (!res.bestMove) {
      throw new Error("Stockfish returned no move");
    }
    return res.bestMove;
  }

  async analyzePosition(fen, thinkTimeMs = 150) {
    const chess = new Chess(fen);
    if (chess.isGameOver()) {
      let mateIn = null;
      let evalCp = 0;
      if (chess.isCheckmate()) {
        mateIn = 0;
        evalCp = chess.turn() === "w" ? -10000 : 10000;
      }
      return {
        eval_cp: evalCp,
        mate_in: mateIn,
        best_move: null,
        best_move_san: null,
      };
    }

    const res = await this._search(fen, 20, thinkTimeMs, true);
    return {
      eval_cp: res.evalCp,
      mate_in: res.mateIn,
      best_move: res.bestMove,
      best_move_san: uciToSan(fen, res.bestMove),
    };
  }
}

export const stockfishClient = new StockfishClient();
