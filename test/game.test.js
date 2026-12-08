import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../lib/game.js';
import { DEFAULT_SETTINGS } from '../lib/store.js';

// Minimal in-memory stand-in for Store.
function fakeStore(settings = {}) {
  const qs = new Map();
  for (let n = 1; n <= 10; n++) {
    qs.set('q' + n, { id: 'q' + n, question: 'Question ' + n, tags: [], answers: [40, 30, 15, 10, 5].map((p, i) => ({ text: `A${i + 1}`, points: p })) });
  }
  return {
    settings: structuredClone({ ...DEFAULT_SETTINGS, ...settings }),
    get: (id) => qs.get(id) || null,
    random: (f) => [...qs.values()].filter((q) => !(f.excludeIds || []).includes(q.id)).slice(0, 1),
    getPlaylist: () => ({ id: 'pl', name: 'PL', questionIds: ['q1', 'q2', 'q3', 'q4', 'q5'] }),
    markPlayed() {}, loadGame: () => null, saveGame() {},
  };
}
function newGame(settings) {
  const g = new Game(fakeStore(settings), () => {});
  const d = (type, data = {}) => g.dispatch({ type, ...data });
  d('newGame', { playlistId: 'pl' });
  return { g, d, s: () => g.state };
}

test('face-off: top answer wins immediately, play, clear board', () => {
  const { d, s } = newGame();
  d('startRound');
  assert.equal(s().question.id, 'q1');
  d('openBuzzers');
  assert.equal(d('buzz', { team: 1 }), true);
  assert.equal(d('buzz', { team: 0 }), false, 'second buzz ignored');
  d('answer', { index: 0 });
  assert.equal(s().phase, 'playOrPass');
  assert.equal(s().faceoffWinner, 1);
  d('choose', { play: true });
  assert.equal(s().control, 1);
  for (const i of [1, 2, 3]) d('answer', { index: i });
  d('miss');
  d('answer', { index: 4 });
  assert.equal(s().phase, 'roundEnd');
  assert.deepEqual(s().scores, [0, 100]);
});

test('face-off: second team beats a lower answer; pass', () => {
  const { d, s } = newGame();
  d('startRound'); d('openBuzzers'); d('buzz', { team: 0 });
  d('answer', { index: 3 });
  assert.equal(s().faceoff.turn, 1);
  d('answer', { index: 1 });
  assert.equal(s().faceoffWinner, 1);
  d('choose', { play: false });
  assert.equal(s().control, 0);
  assert.equal(s().pot, 40);
});

test('face-off: first misses, second misses -> buzz again; first answer kept if second misses', () => {
  const { d, s } = newGame();
  d('startRound'); d('openBuzzers'); d('buzz', { team: 0 });
  d('miss'); d('miss');
  assert.equal(s().buzz.open, true);
  assert.equal(s().phase, 'faceoff');
  d('buzz', { team: 1 });
  d('answer', { index: 2 });
  d('miss');
  assert.equal(s().faceoffWinner, 1);
});

test('three strikes -> steal succeeds / fails', () => {
  const { d, s } = newGame();
  d('startRound'); d('openBuzzers'); d('buzz', { team: 0 }); d('answer', { index: 0 }); d('choose', { play: true });
  d('miss'); d('miss'); d('miss');
  assert.equal(s().phase, 'steal');
  d('answer', { index: 2 });
  assert.equal(s().roundWinner, 1);
  assert.deepEqual(s().scores, [0, 55]);
  d('startRound'); d('openBuzzers'); d('buzz', { team: 0 }); d('answer', { index: 0 }); d('choose', { play: true });
  d('answer', { index: 1 }); d('miss'); d('miss'); d('miss'); d('miss');
  assert.equal(s().roundWinner, 0);
  assert.deepEqual(s().scores, [70, 55]);
});

test('multipliers and first-to-target ending', () => {
  const { d, s } = newGame({ win: { ...DEFAULT_SETTINGS.win, target: 150, pointsMultipliers: [1, 2] } });
  const winRound = (team) => { d('openBuzzers'); d('buzz', { team }); d('answer', { index: 0 }); d('choose', { play: true }); for (const i of [1, 2, 3, 4]) d('answer', { index: i }); };
  d('startRound'); winRound(0);
  assert.equal(s().scores[0], 100);
  d('startRound');
  assert.equal(s().multiplier, 2);
  winRound(1);
  assert.equal(s().scores[1], 200);
  d('startRound');
  assert.equal(s().phase, 'gameOver');
  assert.equal(s().winner, 1);
});

test('fixed rounds tie -> sudden death decides', () => {
  const { d, s } = newGame({ win: { ...DEFAULT_SETTINGS.win, mode: 'rounds', roundsMultipliers: [1] } });
  d('startRound'); d('openBuzzers'); d('buzz', { team: 0 }); d('answer', { index: 0 }); d('choose', { play: true });
  d('miss'); d('miss'); d('miss'); d('miss'); // team 0 keeps 40
  d('adjustScore', { team: 1, delta: 40 });
  d('startRound');
  assert.equal(s().suddenDeath, true);
  assert.equal(s().multiplier, 3);
  d('openBuzzers'); d('buzz', { team: 1 }); d('answer', { index: 1 }); d('answer', { index: 2 });
  assert.equal(s().phase, 'gameOver');
  assert.equal(s().winner, 1);
  assert.equal(s().scores[1], 40 + (30 + 15) * 3); // both face-off answers go in the pot, as in a normal face-off
});

test('undo restores previous states, including a whole new game', () => {
  const { d, s } = newGame();
  d('startRound'); d('openBuzzers'); d('buzz', { team: 0 });
  d('answer', { index: 1 });
  assert.equal(s().pot, 30);
  d('undo');
  assert.equal(s().pot, 0);
  assert.equal(s().question.answers[1].revealed, false);
  assert.equal(s().faceoff.turn, 0);
  d('undo');
  assert.equal(s().buzz.open, true);
  assert.ok(s().event.seq > 0);
});

test('overrides: award, set control, strikes, skip', () => {
  const { d, s } = newGame();
  d('startRound');
  d('setControl', { team: 1 });
  assert.equal(s().phase, 'play');
  d('answer', { index: 0 });
  d('setStrikes', { strikes: 3 });
  assert.equal(s().phase, 'steal');
  d('setStrikes', { strikes: 1 });
  assert.equal(s().phase, 'play');
  d('award', { team: 0 });
  assert.deepEqual(s().scores, [40, 0]);
  d('startRound');
  const id = s().question.id;
  d('skipQuestion');
  assert.notEqual(s().question.id, id);
  assert.equal(s().round, 2);
});

test('board state hides unrevealed answers and unshown question', () => {
  const { g, d } = newGame();
  d('startRound');
  const pub = g.publicState();
  assert.equal(pub.question.text, null);
  assert.equal(pub.question.answers[0].text, undefined);
  assert.equal(pub.queue, undefined);
});

test('every event of an action is kept, in order', () => {
  const { d, s } = newGame();
  d('startRound'); d('openBuzzers'); d('buzz', { team: 0 });
  d('answer', { index: 2 }); d('miss'); // team 1 misses: strike X AND team 0 wins the face-off
  assert.deepEqual(s().events.map((e) => e.type), ['strike', 'faceoffWon']);
  d('choose', { play: false });
  assert.deepEqual(s().events.map((e) => e.type), ['pass']);
  d('miss'); d('miss'); d('miss');
  assert.deepEqual(s().events.map((e) => e.type), ['strike', 'steal']);
  d('miss');
  assert.deepEqual(s().events.map((e) => e.type), ['strike', 'stealFail', 'roundWin']);
  const seqs = s().events.map((e) => e.seq);
  assert.deepEqual(seqs, [...seqs].sort((a, b) => a - b));
});
