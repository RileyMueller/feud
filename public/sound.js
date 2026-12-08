// All sounds are synthesized with Web Audio: no audio files.
let ctx = null;
let master = null;
export let enabled = true;
export function setEnabled(v) { enabled = v; }

export function unlock() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = 0.55;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp).connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
}

function tone({ freq, type = 'sine', start = 0, dur = 0.3, vol = 0.5, attack = 0.005, slideTo = null }) {
  if (!ctx || !enabled) return;
  const t = ctx.currentTime + start;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.05);
}

function bell(freq, start = 0, vol = 0.4, dur = 1.1) {
  // a few inharmonic partials make a pleasant chime
  [[1, 1], [2.01, 0.45], [3.02, 0.2], [4.2, 0.1]].forEach(([m, v]) => tone({ freq: freq * m, start, dur: dur / m ** 0.3, vol: vol * v }));
}

export const sfx = {
  reveal() { bell(880, 0, 0.45); bell(1318.5, 0.09, 0.35); },
  revealQuiet() { bell(660, 0, 0.18, 0.6); },
  strike() {
    tone({ freq: 110, type: 'sawtooth', dur: 0.75, vol: 0.45, attack: 0.01 });
    tone({ freq: 116, type: 'square', dur: 0.75, vol: 0.25, attack: 0.01 });
    tone({ freq: 55, type: 'sawtooth', dur: 0.75, vol: 0.3, attack: 0.01 });
  },
  buzz() {
    tone({ freq: 523, type: 'square', dur: 0.12, vol: 0.3 });
    tone({ freq: 784, type: 'square', start: 0.1, dur: 0.25, vol: 0.3 });
  },
  buzzersOpen() { tone({ freq: 392, type: 'triangle', dur: 0.15, vol: 0.25 }); tone({ freq: 587, type: 'triangle', start: 0.12, dur: 0.2, vol: 0.25 }); },
  tick() { tone({ freq: 1200, type: 'square', dur: 0.04, vol: 0.12 }); },
  timeUp() { tone({ freq: 220, type: 'sawtooth', dur: 0.5, vol: 0.35, slideTo: 140 }); },
  roundWin() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone({ freq: f, type: 'triangle', start: i * 0.11, dur: 0.5, vol: 0.32 }));
    bell(1046.5, 0.45, 0.3, 1.4);
  },
  roundStart() { [392, 523.25].forEach((f, i) => tone({ freq: f, type: 'triangle', start: i * 0.14, dur: 0.35, vol: 0.28 })); },
  fanfare() {
    const notes = [[523.25, 0, 0.18], [523.25, 0.2, 0.18], [523.25, 0.4, 0.18], [659.25, 0.6, 0.5], [587.33, 1.1, 0.18], [659.25, 1.3, 0.18], [783.99, 1.5, 1.1]];
    notes.forEach(([f, s, d]) => { tone({ freq: f, type: 'sawtooth', start: s, dur: d + 0.1, vol: 0.16 }); tone({ freq: f / 2, type: 'triangle', start: s, dur: d + 0.1, vol: 0.22 }); });
    bell(1567.98, 1.5, 0.25, 1.8);
  },
};
