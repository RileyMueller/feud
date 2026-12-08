import { subscribe, installBuzzers, esc } from './common.js';
import { play, slotsFor, unlock, setEnabled, loadCustomSounds, stopAll } from './sound.js';

const $ = (id) => document.getElementById(id);
let state = null;
let prev = null;
let lastSeq = null;
const shownScores = [0, 0];

installBuzzers(() => state);

// ---------- start / full screen on the TV ----------
async function goFullscreen() {
  try {
    if ('getScreenDetails' in window) {
      const details = await window.getScreenDetails();
      const tv = details.screens.find((s) => s !== details.currentScreen && !s.isPrimary) || details.currentScreen;
      await document.documentElement.requestFullscreen({ screen: tv });
      return;
    }
  } catch { /* permission refused: fall through */ }
  try { await document.documentElement.requestFullscreen(); } catch { /* ignore */ }
}
loadCustomSounds();
window.addEventListener('focus', loadCustomSounds);
setInterval(loadCustomSounds, 20000); // pick up files dropped into sounds/ while the game runs
$('startBtn').onclick = async () => { unlock(); $('startOverlay').remove(); await goFullscreen(); };
$('startHereBtn').onclick = () => { unlock(); $('startOverlay').remove(); };
// ?preview skips the start screen (no sound until you click somewhere)
if (new URLSearchParams(location.search).has('preview')) { $('startOverlay').remove(); window.addEventListener('click', unlock); }
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyF' && !e.repeat && !document.getElementById('startOverlay')) {
    document.fullscreenElement ? document.exitFullscreen() : goFullscreen();
  }
});
// Hide the mouse cursor on the TV when idle.
let cursorT;
window.addEventListener('mousemove', () => { document.body.style.cursor = ''; clearTimeout(cursorT); cursorT = setTimeout(() => (document.body.style.cursor = 'none'), 2000); });

// ---------- rendering ----------
function teamColor(i) { return state.settings.teams[i]?.color || (i ? '#2a9d8f' : '#d9622b'); }

function renderTeams() {
  const s = state;
  [0, 1].forEach((i) => {
    const el = $('team' + i);
    el.style.setProperty('--c', teamColor(i));
    let status = '';
    if (s.phase === 'faceoff' && s.faceoff.turn === i) status = 'Answering';
    else if (s.phase === 'faceoff' && s.buzz.winner === i && !s.faceoff.results.length) status = 'Buzzed in!';
    else if (s.phase === 'playOrPass' && s.faceoffWinner === i) status = 'Play or pass?';
    else if (s.phase === 'play' && s.control === i) status = 'Playing';
    else if (s.phase === 'steal' && s.control !== i) status = 'Steal!';
    else if (s.phase === 'roundEnd' && s.roundWinner === i) status = `+${s.lastAward?.points ?? 0}`;
    const showMarks = (s.phase === 'play' || s.phase === 'steal') && s.control === i;
    const active = (s.phase === 'faceoff' && s.faceoff.turn === i) || (s.phase === 'play' && s.control === i) ||
      (s.phase === 'steal' && s.control !== i) || (s.phase === 'playOrPass' && s.faceoffWinner === i);
    el.classList.toggle('active', active);
    el.innerHTML = `<div class="name">${esc(s.settings.teams[i].name)}</div>
      <div class="score" id="score${i}">${shownScores[i]}</div>
      <div class="status">${status ? `<span>${esc(status)}</span>` : ''}</div>
      <div class="marks">${showMarks ? [1, 2, 3].map((n) => `<i class="${s.strikes >= n ? 'on' : ''}">✕</i>`).join('') : ''}</div>`;
  });
}

function animateScores() {
  [0, 1].forEach((i) => {
    const target = state.scores[i];
    const from = shownScores[i];
    if (from === target) return;
    const t0 = performance.now();
    const dur = Math.min(1600, 300 + Math.abs(target - from) * 8);
    const step = (now) => {
      const k = Math.min(1, (now - t0) / dur);
      shownScores[i] = Math.round(from + (target - from) * (1 - (1 - k) ** 3));
      const el = $('score' + i);
      if (el) el.textContent = shownScores[i];
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

function renderTiles() {
  const q = state.question;
  const answers = q?.answers || [];
  const n = 8;
  const tiles = $('tiles');
  if (tiles.children.length !== n) {
    tiles.innerHTML = Array.from({ length: n }, (_, i) => `<div class="tile" data-i="${i}"><div class="inner"><div class="front"></div><div class="back"></div></div></div>`).join('');
  }
  [...tiles.children].forEach((tile, i) => {
    const a = answers[i];
    tile.classList.toggle('empty', !a);
    tile.querySelector('.front').innerHTML = a ? `<div class="num">${i + 1}</div>` : '';
    if (a?.revealed) {
      const len = a.text.length;
      tile.querySelector('.back').innerHTML = `<div class="text ${len > 26 ? 'xlong' : len > 17 ? 'long' : ''}">${esc(a.text)}</div><div class="pts">${a.points}</div>`;
    }
    tile.classList.toggle('quiet', !!a?.revealed && a.by === 'host');
    tile.classList.toggle('revealed', !!a?.revealed);
  });
}

function renderTop() {
  const s = state;
  const multName = { 2: 'Double points', 3: 'Triple points' }[s.multiplier] || (s.multiplier > 1 ? `${s.multiplier}× points` : '');
  $('roundInfo').innerHTML = s.question
    ? `${s.suddenDeath ? 'Sudden death' : `Round ${s.round}`}${multName ? `<span class="mult">${multName}</span>` : ''}`
    : '';
  const qEl = $('question');
  const text = s.question?.text;
  const html = text ? esc(text) : s.question ? 'Listen up…' : '';
  if (qEl.dataset.html !== html) {
    qEl.innerHTML = html;
    qEl.dataset.html = html;
    qEl.classList.toggle('waiting', !text);
    qEl.classList.remove('pop'); void qEl.offsetWidth; if (text) qEl.classList.add('pop');
  }
  $('potValue').textContent = s.pot;
  const msg = $('message');
  if (msg.textContent !== (s.message || '')) {
    msg.textContent = s.message || '';
    msg.classList.remove('pop'); void msg.offsetWidth; msg.classList.add('pop');
  }
}

function renderScreens() {
  const s = state;
  const vs = () => `<div class="vs">${[0, 1].map((i) => `<div class="t" style="--c:${teamColor(i)}">${esc(s.settings.teams[i].name)}<div class="sc">${s.scores[i]}</div></div>`).join('<div class="amp">vs</div>')}</div>`;
  const lobby = $('lobby');
  lobby.classList.toggle('on', s.phase === 'lobby');
  if (s.phase === 'lobby') lobby.innerHTML = `<div class="title">${esc(s.settings.title)}</div><div class="subtitle">We surveyed the people. Can you guess what they said?</div>${vs()}`;
  const over = $('gameover');
  over.classList.toggle('on', s.phase === 'gameOver');
  if (s.phase === 'gameOver') {
    const w = s.winner;
    over.innerHTML = `<div class="subtitle">And the winner is…</div>
      <div class="winner" style="color:${w === 'tie' ? 'var(--gold)' : teamColor(w)}">${w === 'tie' ? "It's a tie!" : esc(s.settings.teams[w].name)}</div>${vs()}`;
  }
}

// ---------- timer ----------
let timerRAF = null, lastSecond = null, timeUpPlayed = false;
function runTimer() {
  cancelAnimationFrame(timerRAF);
  const t = state.timer;
  $('timer').classList.toggle('on', !!t);
  if (!t) return;
  timeUpPlayed = false;
  lastSecond = null;
  const loop = () => {
    const left = Math.max(0, t.endsAt - Date.now());
    const sec = Math.ceil(left / 1000);
    $('timerText').textContent = sec;
    $('timerBar').style.strokeDashoffset = String(276.5 * (1 - left / (t.seconds * 1000)));
    $('timer').classList.toggle('low', sec <= 3);
    if (sec !== lastSecond && sec > 0 && lastSecond !== null) play(['tick']);
    lastSecond = sec;
    if (left <= 0) {
      if (!timeUpPlayed) { timeUpPlayed = true; play(['timeUp']); }
      $('timerText').textContent = '0';
      setTimeout(() => { if (state.timer === t) $('timer').classList.remove('on'); }, 2500);
      return;
    }
    timerRAF = requestAnimationFrame(loop);
  };
  loop();
}

// ---------- effects ----------
function showStrikes(count) {
  const box = $('strikes');
  box.innerHTML = Array.from({ length: count }, () => '<div class="x">✕</div>').join('');
  clearTimeout(box._t);
  box._t = setTimeout(() => (box.innerHTML = ''), 1500);
}

function pulse(el, cls) { if (!el) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }

// Visual effect for one event (sound is handled separately, by slot name).
function showEvent(ev) {
  switch (ev.type) {
    case 'buzz': pulse($('team' + ev.team), 'buzzed'); break;
    case 'strike': showStrikes(ev.count); break;
    case 'roundWin': pulse($('team' + ev.team), 'won'); break;
    case 'reveal': pulse($('tiles').children[ev.index], 'flash'); pulse($('pot'), 'bump'); break;
    case 'revealQuiet': pulse($('tiles').children[ev.index], 'flash'); break;
    case 'gameOver': if (ev.winner !== 'tie') confetti(teamColor(ev.winner)); break;
  }
}

// One host action can produce several events (e.g. a strike, then the other team wins the face-off).
// Space their sounds out so they don't pile on top of each other.
const SOUND_GAP_MS = 650;
function handleEvents(events) {
  if (events.some((e) => ['newGame', 'lobby', 'roundStart'].includes(e.type))) { stopAll(); loadCustomSounds(); }
  events.forEach((ev, i) => {
    showEvent(ev);
    setTimeout(() => play(slotsFor(ev)), i * SOUND_GAP_MS);
  });
}

// ---------- confetti ----------
function confetti(color) {
  const cv = $('confetti');
  const ctx = cv.getContext('2d');
  cv.width = innerWidth; cv.height = innerHeight;
  const colors = [color, '#f2b134', '#f6e7c8', '#d9622b', '#2a9d8f', color];
  const parts = Array.from({ length: 260 }, () => ({
    x: Math.random() * cv.width, y: -20 - Math.random() * cv.height * 0.6, vx: (Math.random() - 0.5) * 4, vy: 2 + Math.random() * 4,
    r: 6 + Math.random() * 8, a: Math.random() * 6, va: (Math.random() - 0.5) * 0.3, c: colors[(Math.random() * colors.length) | 0],
  }));
  const t0 = performance.now();
  const frame = (now) => {
    ctx.clearRect(0, 0, cv.width, cv.height);
    for (const p of parts) {
      p.x += p.vx; p.y += p.vy; p.a += p.va; p.vy += 0.03;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.fillStyle = p.c; ctx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); ctx.restore();
    }
    if (now - t0 < 7000) requestAnimationFrame(frame); else ctx.clearRect(0, 0, cv.width, cv.height);
  };
  requestAnimationFrame(frame);
}

// ---------- main ----------
subscribe('board', (s) => {
  prev = state;
  state = s;
  setEnabled(s.settings.sound !== false);
  if (!prev) { shownScores[0] = s.scores[0]; shownScores[1] = s.scores[1]; }
  document.documentElement.style.setProperty('--t0', teamColor(0));
  document.documentElement.style.setProperty('--t1', teamColor(1));
  renderTop();
  renderTiles();
  renderTeams();
  renderScreens();
  animateScores();
  if (JSON.stringify(prev?.timer) !== JSON.stringify(s.timer)) runTimer();
  if (lastSeq !== null && s.event.seq > lastSeq) handleEvents((s.events || [s.event]).filter((e) => e.seq > lastSeq));
  lastSeq = s.event.seq;
}, (online) => $('offline').classList.toggle('on', !online));
