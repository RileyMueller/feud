// Sounds: every game moment has a named "slot". A file in the sounds/ folder named after a slot
// (e.g. sounds/strike.mp3) replaces the built-in sound for that slot, or adds one where there is none.
// More specific names win: for team 1's third strike the board tries strike-3, then strike.
// An empty file named <slot>.off silences that slot.

// ---------- slot catalogue (shown on the Setup page) ----------
export const SLOTS = [
  ['newGame', 'A new game is started', 'none'],
  ['lobby', 'The title screen is shown', 'none'],
  ['roundStart', 'A new round starts', 'built-in', ['roundStart-sudden (sudden death)', 'roundStart-2 (round number)']],
  ['questionShown', 'The question appears on the TV', 'none'],
  ['questionHidden', 'The host hides the question again', 'none'],
  ['questionSkipped', 'The host swaps the question', 'none'],
  ['buzzersOpen', 'Buzzers go live', 'built-in'],
  ['buzz', 'A team buzzes in', 'built-in', ['buzz-team1', 'buzz-team2']],
  ['faceoffWon', 'A team wins the face-off', 'none', ['faceoffWon-team1', 'faceoffWon-team2']],
  ['faceoffReset', 'Both teams missed: buzz again (or face-off restarted)', 'none'],
  ['play', 'The face-off winner chooses to play', 'none', ['play-team1', 'play-team2']],
  ['pass', 'The face-off winner passes', 'none', ['pass-team1', 'pass-team2']],
  ['control', 'The host hands control to a team (override)', 'none'],
  ['reveal', 'A correct answer is revealed', 'built-in', ['reveal-1 … reveal-8 (by answer number: reveal-1 is the top answer)']],
  ['revealQuiet', 'An answer is shown without points (end of round)', 'built-in'],
  ['revealAll', 'All remaining answers are shown at once', 'built-in'],
  ['hide', 'The host hides an answer again', 'none'],
  ['strike', 'Wrong answer / strike', 'built-in', ['strike-1', 'strike-2', 'strike-3']],
  ['steal', 'Third strike: the other team can steal', 'none', ['steal-team1', 'steal-team2']],
  ['stealSuccess', 'The steal works', 'none', ['stealSuccess-team1', 'stealSuccess-team2']],
  ['stealFail', 'The steal fails', 'none', ['stealFail-team1', 'stealFail-team2']],
  ['roundWin', 'A team wins the round', 'built-in', ['roundWin-team1', 'roundWin-team2']],
  ['timerStart', 'The countdown starts', 'none'],
  ['tick', 'Each second of the countdown', 'built-in'],
  ['timeUp', 'The countdown runs out', 'built-in'],
  ['timerStop', 'The host stops the countdown', 'none'],
  ['scoreAdjust', 'The host changes a score', 'none'],
  ['gameOver', 'The game is won', 'built-in', ['gameOver-team1', 'gameOver-team2', 'gameOver-tie']],
  ['undo', 'The host presses undo', 'none'],
];

// Which slot names to try for an event, most specific first.
export function slotsFor(ev) {
  const team = ev.team === 0 || ev.team === 1 ? `-team${ev.team + 1}` : '';
  switch (ev.type) {
    case 'roundStart': return [ev.suddenDeath ? 'roundStart-sudden' : `roundStart-${ev.round}`, 'roundStart'];
    case 'reveal': return [`reveal-${ev.index + 1}`, 'reveal'];
    case 'strike': return [`strike-${ev.count}`, 'strike'];
    case 'gameOver': return [ev.winner === 'tie' ? 'gameOver-tie' : `gameOver-team${ev.winner + 1}`, 'gameOver'];
    default: return team ? [ev.type + team, ev.type] : [ev.type];
  }
}

// ---------- audio plumbing ----------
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
    decodeAll();
  }
  if (ctx.state === 'suspended') ctx.resume();
}

// ---------- custom files ----------
let custom = {};        // slot -> url
let muted = new Set();  // slots silenced with <slot>.off
const buffers = new Map(); // url -> AudioBuffer | Promise
const playing = new Set();

export async function loadCustomSounds() {
  try {
    const r = await (await fetch('/api/sounds', { cache: 'no-store' })).json();
    custom = r.files; muted = new Set(r.muted);
    decodeAll();
    return r;
  } catch { return null; }
}
function decodeAll() {
  if (!ctx) return;
  for (const url of Object.values(custom)) {
    if (buffers.has(url)) continue;
    buffers.set(url, fetch(url).then((res) => res.arrayBuffer()).then((ab) => ctx.decodeAudioData(ab))
      .then((buf) => { buffers.set(url, buf); return buf; })
      .catch((e) => { console.warn('Could not load sound', url, e); buffers.delete(url); }));
  }
}
async function playFile(url) {
  let buf = buffers.get(url);
  if (!buf) { decodeAll(); buf = buffers.get(url); }
  buf = await buf;
  if (!buf || !enabled) return;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(master);
  playing.add(src);
  src.onended = () => playing.delete(src);
  src.start();
}
// Stop custom files still playing (e.g. long title music when a round starts).
export function stopAll() { for (const s of playing) { try { s.stop(); } catch { /* already stopped */ } } playing.clear(); }

// Play the first matching slot: a custom file, a mute marker, or a built-in sound.
export function play(names) {
  if (!ctx || !enabled) return;
  for (const n of names) {
    if (custom[n]) return playFile(custom[n]);
    if (muted.has(n)) return;
  }
  for (const n of names) if (builtin[n]) return builtin[n]();
}

// ---------- built-in synthesized sounds ----------
function tone({ freq, type = 'sine', start = 0, dur = 0.3, vol = 0.5, attack = 0.005, slideTo = null }) {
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
  [[1, 1], [2.01, 0.45], [3.02, 0.2], [4.2, 0.1]].forEach(([m, v]) => tone({ freq: freq * m, start, dur: dur / m ** 0.3, vol: vol * v }));
}
const builtin = {
  reveal() { bell(880, 0, 0.45); bell(1318.5, 0.09, 0.35); },
  revealQuiet() { bell(660, 0, 0.18, 0.6); },
  revealAll() { bell(660, 0, 0.18, 0.6); bell(880, 0.12, 0.15, 0.6); },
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
  gameOver() {
    const notes = [[523.25, 0, 0.18], [523.25, 0.2, 0.18], [523.25, 0.4, 0.18], [659.25, 0.6, 0.5], [587.33, 1.1, 0.18], [659.25, 1.3, 0.18], [783.99, 1.5, 1.1]];
    notes.forEach(([f, s, d]) => { tone({ freq: f, type: 'sawtooth', start: s, dur: d + 0.1, vol: 0.16 }); tone({ freq: f / 2, type: 'triangle', start: s, dur: d + 0.1, vol: 0.22 }); });
    bell(1567.98, 1.5, 0.25, 1.8);
  },
};
