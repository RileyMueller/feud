// The authoritative game state machine. The host console sends actions; the board just renders state.
//
// Phases:  lobby -> faceoff -> playOrPass -> play -> (steal) -> roundEnd -> faceoff ... -> gameOver
// Every action (except undo itself) snapshots the previous state, so the host can undo anything.

const HISTORY_LIMIT = 300;
const other = (t) => (t === 0 ? 1 : 0);

export function initialState(settings) {
  return {
    phase: 'lobby',
    scores: [0, 0],
    round: 0,
    suddenDeath: false,
    playlist: null,
    queue: [],
    cursor: 0,
    usedIds: [],
    question: null,
    questionShown: false,
    multiplier: 1,
    pot: 0,
    strikes: 0,
    control: null,
    faceoffWinner: null,
    buzz: { open: false, winner: null },
    faceoff: { turn: null, results: [] }, // results: [{team, index|null}]
    roundWinner: null,
    lastAward: null,
    winner: null,
    timer: null, // {endsAt, seconds}
    message: '',
    event: { seq: 0, type: 'init' },
    events: [], // every event from the last action, in order (the board plays a sound/animation for each)
    settings,
  };
}

export class Game {
  constructor(store, onChange) {
    this.store = store;
    this.onChange = onChange;
    this.history = [];
    this.seq = 0;
    const saved = store.loadGame();
    this.state = saved ? { ...initialState(store.settings), ...saved, settings: store.settings } : initialState(store.settings);
    this.seq = this.state.event?.seq || 0;
  }

  // ---------- helpers ----------
  emit(type, data = {}) {
    const ev = { seq: ++this.seq, type, ...data };
    this.state.event = ev;
    (this.batch ||= []).push(ev);
  }
  get s() { return this.state; }
  multFor(round) {
    const w = this.s.settings.win;
    const list = w.mode === 'rounds' ? w.roundsMultipliers : w.pointsMultipliers;
    return list[Math.min(round, list.length) - 1] || 1;
  }
  totalRounds() { const w = this.s.settings.win; return w.mode === 'rounds' ? w.roundsMultipliers.length : null; }

  nextQuestionId() {
    const s = this.s;
    while (s.cursor < s.queue.length) {
      const id = s.queue[s.cursor++];
      if (this.store.get(id) && !s.usedIds.includes(id)) return id;
    }
    // Playlist exhausted: draw from the pool using the fallback filters, preferring never-played questions.
    const fb = s.settings.fallback || {};
    const f = { ...fb, excludeIds: [...s.usedIds, ...s.queue] };
    const pick = this.store.random({ ...f, unplayed: true }, 1)[0] || this.store.random(f, 1)[0];
    return pick?.id || null;
  }

  loadQuestion(id) {
    const s = this.s;
    const q = this.store.get(id);
    const max = s.settings.maxAnswers || 8;
    s.question = {
      id: q.id,
      text: q.question,
      tags: q.tags || [],
      answers: q.answers.slice(0, max).map((a) => ({ text: a.text, points: a.points, revealed: false, by: null })),
    };
    s.usedIds.push(id);
    this.store.markPlayed(id);
  }

  resetRound() {
    const s = this.s;
    Object.assign(s, {
      questionShown: false, pot: 0, strikes: 0, control: null, faceoffWinner: null,
      buzz: { open: false, winner: null }, faceoff: { turn: null, results: [] },
      roundWinner: null, lastAward: null, timer: null, message: '',
    });
    s.phase = 'faceoff';
  }

  reveal(index, team, scoring = true) {
    const a = this.s.question?.answers[index];
    if (!a || a.revealed) return null;
    a.revealed = true;
    a.by = scoring ? team : 'host';
    const pts = scoring ? a.points * this.s.multiplier : 0;
    this.s.pot += pts;
    return a;
  }

  awardRound(team) {
    const s = this.s;
    if (s.phase === 'roundEnd' || s.phase === 'gameOver') return;
    s.scores[team] += s.pot;
    s.roundWinner = team;
    s.lastAward = { team, points: s.pot };
    s.phase = 'roundEnd';
    s.timer = null;
    s.buzz.open = false;
    s.message = `${s.settings.teams[team].name} win the round!`;
    this.emit('roundWin', { team, points: s.pot });
    s.pot = 0;
    if (s.suddenDeath) this.finishGame(team);
  }

  gameIsOver() {
    const s = this.s, w = s.settings.win;
    if (s.suddenDeath) return true;
    if (w.mode === 'rounds') return s.round >= w.roundsMultipliers.length;
    return Math.max(...s.scores) >= w.target;
  }

  finishGame(forced) {
    const s = this.s;
    s.phase = 'gameOver';
    s.timer = null;
    s.winner = forced ?? (s.scores[0] === s.scores[1] ? 'tie' : s.scores[0] > s.scores[1] ? 0 : 1);
    s.message = s.winner === 'tie' ? "It's a tie!" : `${s.settings.teams[s.winner].name} win!`;
    this.emit('gameOver', { winner: s.winner });
  }

  // Face-off resolution after each face-off answer/miss.
  resolveFaceoff() {
    const s = this.s, r = s.faceoff.results;
    const last = r[r.length - 1];
    if (last.index === 0) return this.faceoffWon(last.team); // hit the top answer
    if (r.length === 1) {
      s.faceoff.turn = other(last.team);
      s.message = `${s.settings.teams[s.faceoff.turn].name}: can you beat that?`;
      return;
    }
    const [a, b] = r.slice(-2);
    if (a.index === null && b.index === null) {
      s.faceoff = { turn: null, results: [] };
      s.buzz = { open: true, winner: null };
      s.message = 'Nobody hit it: buzz again!';
      this.emit('faceoffReset');
      return;
    }
    const best = a.index === null ? b : b.index === null ? a : a.index < b.index ? a : b;
    this.faceoffWon(best.team);
  }

  faceoffWon(team) {
    const s = this.s;
    s.faceoff.turn = null;
    s.timer = null;
    if (s.suddenDeath) {
      s.message = '';
      return this.awardRound(team);
    }
    s.faceoffWinner = team;
    s.phase = 'playOrPass';
    s.message = `${s.settings.teams[team].name} win the face-off: play or pass?`;
    this.emit('faceoffWon', { team });
  }

  // ---------- the action dispatcher ----------
  dispatch(action) {
    const s = this.s;
    const { type } = action;
    this.batch = [];
    if (type === 'undo') {
      const prev = this.history.pop();
      if (!prev) return false;
      this.state = { ...JSON.parse(prev), settings: this.store.settings };
      this.emit('undo');
      this.state.events = this.batch;
      return true;
    }
    const snapshot = JSON.stringify({ ...s, settings: undefined });
    const changed = this.apply(action);
    if (changed === false) return false;
    this.state.events = this.batch;
    this.history.push(snapshot);
    if (this.history.length > HISTORY_LIMIT) this.history.shift();
    return true;
  }

  apply(a) {
    const s = this.s;
    const teamOk = (t) => t === 0 || t === 1;
    switch (a.type) {
      // ----- game flow -----
      case 'newGame': {
        const fresh = initialState(this.store.settings);
        if (a.playlistId) {
          const p = this.store.getPlaylist(a.playlistId, false);
          fresh.playlist = { id: p.id, name: p.name };
          fresh.queue = p.questionIds;
        }
        this.state = fresh;
        this.history = [];
        this.emit('newGame');
        return true;
      }
      case 'startRound': {
        if (!['lobby', 'roundEnd'].includes(s.phase)) return false;
        if (s.phase === 'roundEnd' && this.gameIsOver()) {
          if (s.scores[0] !== s.scores[1]) { this.finishGame(); return true; }
          s.suddenDeath = true; // tied at the end: one-question sudden death
        }
        const id = this.nextQuestionId();
        if (!id) { s.message = 'No questions left!'; return true; }
        s.round += 1;
        this.resetRound();
        s.multiplier = s.suddenDeath ? s.settings.win.suddenDeathMultiplier : this.multFor(s.round);
        this.loadQuestion(id);
        this.emit('roundStart', { round: s.round, multiplier: s.multiplier, suddenDeath: s.suddenDeath });
        return true;
      }
      case 'skipQuestion': {
        if (!s.question) return false;
        const id = this.nextQuestionId();
        if (!id) return false;
        const keep = s.phase;
        this.resetRound();
        this.loadQuestion(id);
        if (keep === 'lobby') s.phase = 'faceoff';
        this.emit('questionSkipped');
        return true;
      }
      case 'showQuestion':
        if (!s.question) return false;
        s.questionShown = !s.questionShown || a.show === true;
        this.emit(s.questionShown ? 'questionShown' : 'questionHidden');
        return true;
      case 'openBuzzers':
        if (s.phase !== 'faceoff') return false;
        s.questionShown = true;
        s.buzz = { open: true, winner: null };
        s.faceoff = { turn: null, results: [] };
        s.message = '';
        this.emit('buzzersOpen');
        return true;
      case 'buzz': // from keyboard/USB buzzers
      case 'pickBuzz': { // host picks manually
        if (!teamOk(a.team) || s.phase !== 'faceoff') return false;
        if (a.type === 'buzz' && !s.buzz.open) return false;
        if (a.type === 'pickBuzz' && s.faceoff.results.length) return false;
        s.buzz = { open: false, winner: a.team };
        s.faceoff = { turn: a.team, results: [] };
        s.questionShown = true;
        s.message = '';
        this.emit('buzz', { team: a.team });
        return true;
      }
      case 'answer': { // host clicked answer #index
        const i = a.index;
        const ans = s.question?.answers[i];
        if (!ans || ans.revealed) return false;
        if (s.phase === 'faceoff') {
          if (s.faceoff.turn === null) return false;
          const team = s.faceoff.turn;
          this.reveal(i, team);
          this.emit('reveal', { index: i, team, points: ans.points });
          s.faceoff.results.push({ team, index: i });
          this.resolveFaceoff();
          return true;
        }
        if (s.phase === 'play') {
          this.reveal(i, s.control);
          this.emit('reveal', { index: i, team: s.control, points: ans.points });
          if (s.question.answers.every((x) => x.revealed)) this.awardRound(s.control);
          return true;
        }
        if (s.phase === 'steal') {
          const thief = other(s.control);
          this.reveal(i, thief);
          this.emit('reveal', { index: i, team: thief, points: ans.points });
          s.message = 'Stolen!';
          this.emit('stealSuccess', { team: thief });
          this.awardRound(thief);
          return true;
        }
        if (s.phase === 'roundEnd' || s.phase === 'gameOver') {
          this.reveal(i, null, false);
          this.emit('revealQuiet', { index: i });
          return true;
        }
        return false;
      }
      case 'miss': {
        if (s.phase === 'faceoff') {
          if (s.faceoff.turn === null) return false;
          s.faceoff.results.push({ team: s.faceoff.turn, index: null });
          this.emit('strike', { count: 1 });
          this.resolveFaceoff();
          return true;
        }
        if (s.phase === 'play') {
          s.strikes += 1;
          s.timer = null;
          this.emit('strike', { count: s.strikes });
          if (s.strikes >= 3) {
            s.phase = 'steal';
            s.message = `${s.settings.teams[other(s.control)].name}: one guess to steal!`;
            this.emit('steal', { team: other(s.control) });
          }
          return true;
        }
        if (s.phase === 'steal') {
          this.emit('strike', { count: 1 });
          this.emit('stealFail', { team: other(s.control) });
          s.message = 'Steal failed!';
          this.awardRound(s.control);
          return true;
        }
        return false;
      }
      case 'choose': { // play or pass
        if (s.phase !== 'playOrPass') return false;
        s.control = a.play ? s.faceoffWinner : other(s.faceoffWinner);
        s.phase = 'play';
        s.message = `${s.settings.teams[s.control].name} are playing`;
        this.emit(a.play ? 'play' : 'pass', { team: s.control });
        if (s.question.answers.every((x) => x.revealed)) this.awardRound(s.control);
        return true;
      }
      case 'revealAll': {
        if (!s.question) return false;
        let any = false;
        s.question.answers.forEach((x, i) => { if (!x.revealed) { this.reveal(i, null, false); any = true; } });
        if (!any) return false;
        this.emit('revealAll');
        return true;
      }
      case 'timer': {
        if (s.timer && a.start !== true) { s.timer = null; this.emit('timerStop'); return true; }
        const seconds = Number(a.seconds) || s.settings.timerSeconds || 5;
        s.timer = { endsAt: Date.now() + seconds * 1000, seconds };
        this.emit('timerStart', { seconds });
        return true;
      }
      // ----- host overrides -----
      case 'award':
        if (!teamOk(a.team) || !s.question || ['roundEnd', 'gameOver', 'lobby'].includes(s.phase)) return false;
        this.awardRound(a.team);
        return true;
      case 'adjustScore':
        if (!teamOk(a.team)) return false;
        s.scores[a.team] = Math.max(0, s.scores[a.team] + Math.round(Number(a.delta) || 0));
        this.emit('scoreAdjust', { team: a.team });
        return true;
      case 'adjustPot':
        s.pot = Math.max(0, s.pot + Math.round(Number(a.delta) || 0));
        this.emit('potAdjust');
        return true;
      case 'setControl':
        if (!teamOk(a.team) || !s.question) return false;
        s.control = a.team;
        if (['faceoff', 'playOrPass'].includes(s.phase)) s.phase = 'play';
        s.faceoff.turn = null;
        s.buzz.open = false;
        s.message = `${s.settings.teams[a.team].name} are playing`;
        this.emit('control', { team: a.team });
        return true;
      case 'setStrikes': {
        const n = Math.max(0, Math.min(3, Number(a.strikes) | 0));
        s.strikes = n;
        if (s.phase === 'steal' && n < 3) { s.phase = 'play'; s.message = ''; }
        else if (s.phase === 'play' && n >= 3) { s.phase = 'steal'; s.message = `${s.settings.teams[other(s.control)].name}: one guess to steal!`; }
        this.emit('strikesSet');
        return true;
      }
      case 'setMultiplier':
        s.multiplier = Math.max(1, Number(a.multiplier) | 0);
        this.emit('multiplier');
        return true;
      case 'toggleAnswer': { // reveal/hide without touching the pot
        const ans = s.question?.answers[a.index];
        if (!ans) return false;
        ans.revealed = !ans.revealed;
        ans.by = ans.revealed ? 'host' : null;
        this.emit(ans.revealed ? 'revealQuiet' : 'hide', { index: a.index });
        return true;
      }
      case 'resetFaceoff':
        if (s.phase !== 'faceoff' && s.phase !== 'playOrPass') return false;
        s.phase = 'faceoff';
        s.faceoff = { turn: null, results: [] };
        s.buzz = { open: false, winner: null };
        s.faceoffWinner = null;
        s.message = '';
        this.emit('faceoffReset');
        return true;
      case 'endGame':
        this.finishGame();
        return true;
      case 'toLobby':
        s.phase = 'lobby';
        s.question = null;
        s.timer = null;
        s.message = '';
        this.emit('lobby');
        return true;
      default:
        return false;
    }
  }

  // State for the TV board: unrevealed answers are hidden so nothing leaks.
  publicState() {
    const s = this.s;
    if (!s.question) return s;
    return {
      ...s,
      queue: undefined,
      question: {
        ...s.question,
        text: s.questionShown ? s.question.text : null,
        answers: s.question.answers.map((x) => (x.revealed ? x : { revealed: false })),
      },
    };
  }

  hostState() {
    const s = this.s;
    const upcoming = s.queue.slice(s.cursor, s.cursor + 5).map((id) => this.store.get(id)).filter(Boolean)
      .map((q) => ({ id: q.id, question: q.question, answers: q.answers.length }));
    return {
      ...s, upcoming, remaining: Math.max(0, s.queue.length - s.cursor), canUndo: this.history.length > 0,
      gameOverPending: s.phase === 'roundEnd' && this.gameIsOver(),
      totalRounds: this.totalRounds(),
    };
  }
}
