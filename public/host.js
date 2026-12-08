import { api, act, subscribe, installBuzzers, esc, keyLabel, toast } from './common.js';

const $ = (id) => document.getElementById(id);
let state = null;
let primary = null; // the action Space triggers

installBuzzers(() => state);

// ---------- board window ----------
$('openBoard').onclick = () => {
  window.open('/board', 'ssboard', 'popup,width=1280,height=720');
  toast('Drag the new window onto the TV, then click "Start board"', 4000);
};

// ---------- actions ----------
async function run(type, data) {
  try {
    const r = await act(type, data);
    if (!r.ok) toast('Not available right now');
  } catch (e) { toast(e.message); }
}
const teamName = (i) => state.settings.teams[i].name;
const teamColor = (i) => state.settings.teams[i].color;
const other = (t) => (t === 0 ? 1 : 0);

// ---------- rendering ----------
function render() {
  const s = state;
  document.documentElement.style.setProperty('--t0', teamColor(0));
  document.documentElement.style.setProperty('--t1', teamColor(1));
  renderPhase();
  renderQuestion();
  renderActions();
  renderScores();
  renderOverrides();
  renderUpcoming();
  $('undoBtn').disabled = !s.canUndo;
  $('timerBtn').textContent = '';
  $('timerBtn').innerHTML = `⏱ ${s.timer ? 'Stop timer' : `Timer (${s.settings.timerSeconds}s)`}`;
  const w = s.settings.win;
  $('ruleSummary').innerHTML = (w.mode === 'points'
    ? `First to <b>${w.target}</b> points. Multipliers by round: ${w.pointsMultipliers.join(', ')} (the last one repeats).`
    : `<b>${w.roundsMultipliers.length}</b> rounds, multipliers ${w.roundsMultipliers.join(', ')}. Sudden death if tied.`) +
    ` <a href="/setup">Change in Setup</a>`;
  $('buzzKeysInfo').innerHTML = s.settings.buzzKeys.map((keys, i) =>
    `<span style="color:${teamColor(i)}">■</span> ${esc(teamName(i))} buzzer: ${keys.map((k) => `<kbd>${esc(keyLabel(k))}</kbd>`).join(' ') || '<i>none set</i>'}`).join(' &nbsp; ');
  labelHotkeys();
  renderLegend();
}

// ---------- hotkeys ----------
// A button declares data-hotkey="<KeyboardEvent.code>". It gets a key badge, and the key clicks it
// while it is on screen and enabled, so the key always does what the visible button says.
const TEAM_KEYS = ['ArrowLeft', 'ArrowRight'];
const KEY_NAMES = { Space: 'Space', ArrowLeft: '←', ArrowRight: '→' };
const keyName = (code) => KEY_NAMES[code] || keyLabel(code);
const isBuzzKey = (code) => state.settings.buzzKeys.some((keys) => keys.includes(code));
function labelHotkeys() {
  for (const b of document.querySelectorAll('[data-hotkey]')) {
    b.querySelector(':scope > kbd.hk')?.remove();
    if (isBuzzKey(b.dataset.hotkey)) continue; // a team buzzer owns this key
    b.insertAdjacentHTML('beforeend', ` <kbd class="hk">${esc(keyName(b.dataset.hotkey))}</kbd>`);
  }
}
function hotkeyButton(code) {
  // On screen and enabled. Buttons in the collapsed "Host overrides" panel still count.
  const usable = (b) => !b.disabled && (b.offsetParent !== null || (b.closest('details') && b.closest('details').offsetParent !== null));
  return [...document.querySelectorAll(`[data-hotkey="${code}"]`)].find(usable);
}
function renderLegend() {
  const k = (code) => (isBuzzKey(code) ? '' : `<kbd>${esc(keyName(code))}</kbd>`);
  const items = [
    [k('Space'), 'next step (the gold button)'],
    ['<kbd>1</kbd>–<kbd>8</kbd>', 'reveal / judge an answer'],
    ['<kbd>Shift</kbd>+<kbd>1</kbd>–<kbd>8</kbd>', 'show/hide an answer on TV, no points'],
    [k('KeyX'), 'wrong answer / strike'],
    [k('ArrowLeft') + k('ArrowRight'), 'pick the left / right team (who buzzed first, who plays)'],
    [k('KeyB'), 'open buzzers'],
    [k('KeyR'), 'restart face-off'],
    [k('KeyT'), 'timer'],
    [k('KeyV'), 'show/hide question on TV'],
    [k('KeyA'), 'reveal all answers (no points)'],
    [k('KeyS'), 'swap for the next question'],
    [k('KeyN'), 'next round'],
    [k('KeyL'), 'title screen'],
    ['<kbd>Ctrl</kbd>+<kbd>Z</kbd>', 'undo'],
  ].filter(([key]) => key);
  $('keyLegend').innerHTML = items.map(([key, what]) => `<span class="li">${key} ${what}</span>`).join('');
}

function renderPhase() {
  const s = state;
  const names = { lobby: 'Lobby', faceoff: 'Face-off', playOrPass: 'Play or pass', play: 'Playing', steal: 'Steal', roundEnd: 'Round over', gameOver: 'Game over' };
  const mult = s.multiplier > 1 ? ` · <b>${s.multiplier}× points</b>` : '';
  const rounds = s.totalRounds ? ` of ${s.totalRounds}` : '';
  $('phaseLine').innerHTML = s.question || s.phase === 'gameOver'
    ? `${s.suddenDeath ? '<b>Sudden death</b>' : `Round ${s.round}${rounds}`}${mult} · ${names[s.phase]}${s.playlist ? ` · ${esc(s.playlist.name)}` : ''}`
    : `${names[s.phase]}${s.playlist ? ` · ${esc(s.playlist.name)}` : ''}`;
  $('guide').innerHTML = guideText();
}

function guideText() {
  const s = state;
  const T = (i) => `<b style="color:${teamColor(i)}">${esc(teamName(i))}</b>`;
  switch (s.phase) {
    case 'lobby': return s.round === 0 ? 'The TV shows the title screen. Press <kbd>Space</kbd> to start round 1.' : 'Back in the lobby.';
    case 'faceoff':
      if (!s.questionShown) return `Read the question aloud, then press <kbd>Space</kbd> to put it on the TV.`;
      if (s.buzz.open) return `Buzzers are live. Waiting for someone to buzz in…`;
      if (s.faceoff.turn !== null) {
        const first = s.faceoff.results.length === 0;
        return `${T(s.faceoff.turn)} ${first ? 'buzzed in! Click their answer' : 'gets a chance to beat that. Click their answer'}, or <kbd>X</kbd> if it isn't on the board.`;
      }
      return s.suddenDeath ? 'Sudden death! Open the buzzers: the higher answer wins the game.' : 'Press <kbd>Space</kbd> to open the buzzers for the face-off.';
    case 'playOrPass': return `${T(s.faceoffWinner)} won the face-off. Do they want to play or pass?`;
    case 'play': return `${T(s.control)} are playing. Strikes: <b>${s.strikes}/3</b>. Click correct answers, <kbd>X</kbd> for a strike.`;
    case 'steal': return `${T(other(s.control))} can steal! Their team agrees on ONE answer. Click it if it's on the board, or <kbd>X</kbd> if not.`;
    case 'roundEnd':
      return `${s.roundWinner !== null ? `${T(s.roundWinner)} won ${s.lastAward?.points ?? 0} points.` : ''} Reveal the rest of the answers if you like (no points), then press <kbd>Space</kbd> for the next round.`;
    case 'gameOver': return s.winner === 'tie' ? "It's a tie!" : `${T(s.winner)} win the game! 🎉 Start a new game below.`;
  }
  return '';
}

function renderQuestion() {
  const s = state;
  const q = s.question;
  $('qPanel').style.display = q ? '' : 'none';
  if (!q) return;
  $('qText').innerHTML = `${esc(q.text)} <span class="badge ${s.questionShown ? 'live' : 'hidden'}">${s.questionShown ? 'on TV' : 'hidden from TV'}</span>`;
  const answerable = answerMode() !== null;
  $('answers').innerHTML = Array.from({ length: 8 }, (_, i) => {
    const a = q.answers[i];
    if (!a) return '<div class="ans empty"></div>';
    const by = a.by === 0 || a.by === 1 ? teamColor(a.by) : '#666';
    return `<div class="ans ${a.revealed ? 'revealed' : ''} ${!answerable || a.revealed ? 'disabled' : ''}" style="--by:${by}">
      <button class="main" data-answer="${i}" ${a.revealed || !answerable ? 'disabled' : ''}><span class="n">${i + 1}</span><span class="t">${esc(a.text)}</span><span class="p">${a.points}</span></button>
      <button class="eye" data-toggle="${i}" title="${a.revealed ? 'Hide this answer on the TV (no point change)' : 'Show this answer on the TV without scoring it'} (Shift+${i + 1})">${a.revealed ? '🙈' : '👁'}</button>
    </div>`;
  }).join('');
  $('missBtn').disabled = !answerable || answerMode() === 'quiet';
}

// What clicking an answer means right now (null = nothing).
function answerMode() {
  const s = state;
  if (s.phase === 'faceoff' && s.faceoff.turn !== null) return 'faceoff';
  if (s.phase === 'play' || s.phase === 'steal') return s.phase;
  if (s.phase === 'roundEnd' || s.phase === 'gameOver') return 'quiet';
  return null;
}

function renderActions() {
  const s = state;
  const el = $('actions');
  const parts = [];
  primary = null;
  // Team buttons: ← is the left team on the TV (team 1), → the right team (team 2).
  const teamBtn = (i, label, action, data) => `<button class="teamBtn" style="border-color:${teamColor(i)}" data-act="${action}" data-json='${JSON.stringify(data)}' data-hotkey="${TEAM_KEYS[i]}">${label}</button>`;
  const prim = (label, type, data = {}) => { primary = { type, data }; parts.push(`<button class="primary big" data-primary data-hotkey="Space">${label}</button>`); };

  switch (s.phase) {
    case 'lobby':
      prim(s.round === 0 ? 'Start round 1' : 'Start next round', 'startRound');
      break;
    case 'faceoff':
      if (!s.questionShown) prim('Show question on TV', 'showQuestion', { show: true });
      else if (!s.buzz.open && s.faceoff.turn === null) prim('Open buzzers', 'openBuzzers');
      if (s.buzz.open || (!s.faceoff.results.length && s.faceoff.turn === null)) {
        parts.push(`<div class="small muted">Who buzzed first? (if you're judging by ear, or a buzzer misfires)</div>`);
        parts.push(`<div class="two">${[0, 1].map((i) => teamBtn(i, esc(teamName(i)), 'pickBuzz', { team: i })).join('')}</div>`);
      }
      if (!s.questionShown || (!s.buzz.open && s.faceoff.turn === null)) parts.push(`<button data-act="openBuzzers" data-hotkey="KeyB">Open buzzers now</button>`);
      if (s.buzz.winner !== null || s.faceoff.results.length) parts.push(`<button data-act="resetFaceoff" data-hotkey="KeyR">Restart face-off</button>`);
      break;
    case 'playOrPass': {
      const w = s.faceoffWinner;
      primary = { type: 'choose', data: { play: true } };
      parts.push(`<div class="small muted">Press the arrow for the team that will play, or <kbd>Space</kbd> if ${esc(teamName(w))} play.</div>`);
      parts.push(`<div class="two">${[0, 1].map((i) => i === w
        ? teamBtn(i, `${esc(teamName(i))} play`, 'choose', { play: true })
        : teamBtn(i, `Pass: ${esc(teamName(i))} play`, 'choose', { play: false })).join('')}</div>`);
      break;
    }
    case 'play':
      parts.push(`<div class="muted">${esc(teamName(s.control))} have the board: ${s.strikes} strike${s.strikes === 1 ? '' : 's'}.</div>`);
      break;
    case 'steal':
      parts.push(`<div class="two"><button class="miss" data-act="miss" data-hotkey="KeyX">Steal failed ✕</button><button disabled>Correct? Click the answer</button></div>`);
      break;
    case 'roundEnd':
      if (s.question?.answers.some((a) => !a.revealed)) {
        prim('Reveal remaining answers', 'revealAll');
        parts.push(`<button data-act="startRound" data-hotkey="KeyN">${s.gameOverPending ? (s.scores[0] === s.scores[1] ? 'Skip to sudden death' : 'Finish game') : 'Skip to next round'}</button>`);
      } else {
        prim(s.gameOverPending ? (s.scores[0] === s.scores[1] ? 'Tied! Start sudden death' : 'Finish game & crown the winner') : 'Next round', 'startRound');
      }
      break;
    case 'gameOver':
      parts.push(`<div class="muted">Game over. Start a new game below, or reveal leftover answers.</div>`);
      break;
  }
  el.innerHTML = `<h3>Next step</h3>${parts.join('')}`;
}

function renderScores() {
  const s = state;
  $('scores').innerHTML = [0, 1].map((i) => `
    <div class="tc" style="--c:${teamColor(i)}">
      <div class="nm">${esc(teamName(i))}${s.control === i && ['play', 'steal'].includes(s.phase) ? ' 🎯' : ''}</div>
      <div class="sc">${s.scores[i]}</div>
      <div class="adj">${[-10, -5, 5, 10].map((d) => `<button data-act="adjustScore" data-json='{"team":${i},"delta":${d}}'>${d > 0 ? '+' : ''}${d}</button>`).join('')}
        <button data-custom-score="${i}" title="Add or subtract any amount">±…</button></div>
    </div>`).join('') +
    `<div class="pot"><span>Points on the board: <b style="color:var(--gold);font-size:22px">${s.pot}</b></span>
     <span class="adj">${[-5, 5].map((d) => `<button data-act="adjustPot" data-json='{"delta":${d}}'>${d > 0 ? '+' : ''}${d}</button>`).join(' ')}</span></div>`;
}

function renderOverrides() {
  const s = state;
  const hasQ = !!s.question && !['lobby'].includes(s.phase);
  const live = hasQ && !['roundEnd', 'gameOver'].includes(s.phase);
  const tb = (i, label, action, data, dis = false) => `<button style="border-color:${teamColor(i)}" data-act="${action}" data-json='${JSON.stringify(data)}' ${dis ? 'disabled' : ''}>${label}</button>`;
  $('overrideBody').innerHTML = `
    <div class="row"><span class="lbl">Give the points on the board to a team and end the round</span>
      ${[0, 1].map((i) => tb(i, `Award ${s.pot} to ${esc(teamName(i))}`, 'award', { team: i }, !live)).join('')}</div>
    <div class="row"><span class="lbl">Change which team is playing</span>
      ${[0, 1].map((i) => tb(i, esc(teamName(i)), 'setControl', { team: i }, !live)).join('')}</div>
    <div class="row"><span class="lbl">Set strikes</span>
      ${[0, 1, 2, 3].map((n) => `<button data-act="setStrikes" data-json='{"strikes":${n}}' ${!live || s.control === null ? 'disabled' : ''} ${s.strikes === n ? 'class="primary"' : ''}>${n}</button>`).join('')}</div>
    <div class="row"><span class="lbl">Point multiplier for this round</span>
      ${[1, 2, 3].map((n) => `<button data-act="setMultiplier" data-json='{"multiplier":${n}}' ${s.multiplier === n ? 'class="primary"' : ''}>${n}×</button>`).join('')}</div>
    <div class="row"><span class="lbl">Question</span>
      <button data-act="showQuestion" data-hotkey="KeyV" ${!hasQ ? 'disabled' : ''}>${s.questionShown ? 'Hide question on TV' : 'Show question on TV'}</button>
      <button data-act="skipQuestion" data-hotkey="KeyS" ${!hasQ ? 'disabled' : ''}>Swap for next question</button>
      <button data-act="revealAll" data-hotkey="KeyA" ${!hasQ ? 'disabled' : ''}>Reveal all (no points)</button></div>
    <div class="row"><span class="lbl">Game</span>
      <button data-act="resetFaceoff" data-hotkey="KeyR" ${!['faceoff', 'playOrPass'].includes(s.phase) ? 'disabled' : ''}>Restart face-off</button>
      <button data-act="toLobby" data-hotkey="KeyL">Show title screen</button>
      <button class="danger" data-confirm="End the game now and declare the leader the winner?" data-act="endGame">End game now</button></div>`;
}

function renderUpcoming() {
  const s = state;
  const items = s.upcoming || [];
  $('upcoming').innerHTML = items.length
    ? items.map((u, i) => `<div class="u ${i ? 'muted' : ''}">${i === 0 ? '<b>Next:</b> ' : ''}${esc(u.question)} <span class="small muted">(${u.answers} answers)</span></div>`).join('') +
      (s.remaining > items.length ? `<div class="small muted">…and ${s.remaining - items.length} more</div>` : '')
    : `<div class="muted small">${s.playlist ? 'Playlist used up: ' : 'No playlist: '}questions will be picked at random using your Setup fallback filters.</div>`;
}

// ---------- events ----------
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  if (b.dataset.answer !== undefined) return run('answer', { index: Number(b.dataset.answer) });
  if (b.dataset.toggle !== undefined) return run('toggleAnswer', { index: Number(b.dataset.toggle) });
  if (b.dataset.primary !== undefined && primary) return run(primary.type, primary.data);
  if (b.dataset.customScore !== undefined) {
    const v = prompt(`Add how many points to ${teamName(Number(b.dataset.customScore))}? (negative to subtract)`);
    if (v && !isNaN(Number(v))) run('adjustScore', { team: Number(b.dataset.customScore), delta: Number(v) });
    return;
  }
  if (b.dataset.act) {
    if (b.dataset.confirm && !confirm(b.dataset.confirm)) return;
    return run(b.dataset.act, b.dataset.json ? JSON.parse(b.dataset.json) : {});
  }
});
$('missBtn').onclick = () => run('miss');
$('timerBtn').onclick = () => run('timer');
$('undoBtn').onclick = () => run('undo');
$('newGameBtn').onclick = () => {
  const inProgress = state.round > 0 && state.phase !== 'gameOver';
  if (inProgress && !confirm('Start a new game? Scores reset. (You can still Undo this.)')) return;
  run('newGame', { playlistId: $('playlistSel').value || null });
};

window.addEventListener('keydown', (e) => {
  if (!state) return;
  if (e.target.matches('input, textarea, select')) return;
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') { e.preventDefault(); return run('undo'); }
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  // Never treat a team's buzzer key as a host shortcut, even when buzzers are closed.
  if (isBuzzKey(e.code)) return;
  const digit = e.code.match(/^(?:Digit|Numpad)([1-8])$/);
  if (digit) {
    e.preventDefault();
    const i = Number(digit[1]) - 1;
    const a = state.question?.answers[i];
    if (!a) return;
    if (e.shiftKey) return run('toggleAnswer', { index: i });
    if (!a.revealed && answerMode()) run('answer', { index: i });
    return;
  }
  const b = hotkeyButton(e.code);
  if (b) { e.preventDefault(); b.click(); return; }
  // Space with no gold button (play or pass): do the default choice, which is "winner plays".
  if (e.code === 'Space') { e.preventDefault(); if (primary) run(primary.type, primary.data); }
});

async function loadPlaylists() {
  const lists = await api('/api/playlists');
  const sel = $('playlistSel');
  const cur = sel.value || state?.playlist?.id || '';
  sel.innerHTML = `<option value="">No playlist: random questions</option>` +
    lists.map((p) => `<option value="${esc(p.id)}">${esc(p.name)} (${p.count})</option>`).join('');
  sel.value = lists.some((p) => p.id === cur) ? cur : (lists[0]?.id || '');
}

subscribe('host', (s) => { state = s; render(); }, (on) => $('conn').classList.toggle('on', on));
loadPlaylists();
window.addEventListener('focus', loadPlaylists);
