// Lightweight Web Audio API chess sound synthesizer (no external assets required).

let audioCtx = null;

function getCtx() {
  try {
    if (typeof window === "undefined") return null;
    if (!audioCtx) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return null;
      audioCtx = new AudioContextClass();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  } catch {
    return null;
  }
}

function playTone(freq, duration, type = "sine", gainVal = 0.12, delay = 0) {
  try {
    const ctx = getCtx();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  } catch {
    // Never let audio playback errors interrupt gameplay on mobile browsers
  }
}

export function playChessSound(kind, muted) {
  if (muted) return;
  if (kind === "move") {
    playTone(240, 0.065, "triangle", 0.14);
  } else if (kind === "capture") {
    playTone(170, 0.08, "sawtooth", 0.11);
    playTone(110, 0.07, "triangle", 0.12, 0.02);
  } else if (kind === "check") {
    playTone(520, 0.11, "triangle", 0.14);
    playTone(680, 0.12, "sine", 0.12, 0.06);
  } else if (kind === "castle") {
    playTone(220, 0.06, "triangle", 0.13);
    playTone(290, 0.07, "triangle", 0.13, 0.07);
  } else if (kind === "promote") {
    playTone(440, 0.08, "sine", 0.12);
    playTone(660, 0.12, "sine", 0.13, 0.07);
  } else if (kind === "gameover") {
    playTone(392, 0.12, "sine", 0.12);
    playTone(523.25, 0.18, "sine", 0.12, 0.1);
  }
}
