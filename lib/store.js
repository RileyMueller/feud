// Disk-backed storage: imported questions + your overrides, playlists, settings, play history.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const DEFAULT_SETTINGS = {
  title: 'Survey Showdown',
  teams: [
    { name: 'Team One', color: '#d9622b' },
    { name: 'Team Two', color: '#2a9d8f' },
  ],
  // KeyboardEvent.code values. USB buzzers usually send keys like these too: use Setup > Learn.
  buzzKeys: [['KeyQ'], ['KeyP']],
  win: {
    mode: 'points', // 'points' | 'rounds'
    target: 300,
    pointsMultipliers: [1, 1, 1, 2, 3], // round N uses entry N; past the end, the last entry repeats
    roundsMultipliers: [1, 1, 2, 3],    // 'rounds' mode: number of entries = number of rounds
    suddenDeathMultiplier: 3,
  },
  timerSeconds: 5,
  maxAnswers: 8,
  sound: true,
  // Used when a playlist runs out (or no playlist is chosen):
  fallback: { minAnswers: 4, maxAnswers: 8, excludeTags: ['adult'] },
};

function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJSON(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
  fs.renameSync(tmp, file);
}
const deepMerge = (base, extra) => {
  if (Array.isArray(base) || typeof base !== 'object' || base === null) return extra === undefined ? base : extra;
  const out = { ...base };
  for (const k of Object.keys(extra || {})) out[k] = k in base ? deepMerge(base[k], extra[k]) : extra[k];
  return out;
};
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'playlist';

export class Store {
  constructor(dataDir) {
    this.dir = dataDir;
    this.f = {
      questions: path.join(dataDir, 'questions.json'),
      overrides: path.join(dataDir, 'overrides.json'),
      settings: path.join(dataDir, 'settings.json'),
      played: path.join(dataDir, 'played.json'),
      playlists: path.join(dataDir, 'playlists'),
      game: path.join(dataDir, 'current-game.json'),
    };
    this.reload();
  }

  reload() {
    const doc = readJSON(this.f.questions, { meta: { sources: [] }, questions: [] });
    this.meta = doc.meta;
    this.base = new Map(doc.questions.map((q) => [q.id, q]));
    this.overrides = readJSON(this.f.overrides, {});
    this.played = readJSON(this.f.played, {});
    this.settings = deepMerge(DEFAULT_SETTINGS, readJSON(this.f.settings, {}));
    this.rebuild();
  }

  // Effective question = imported question with your edits applied, plus your custom questions.
  rebuild() {
    this.all = new Map();
    for (const [id, q] of this.base) {
      const o = this.overrides[id];
      if (o?.deleted) continue;
      this.all.set(id, o ? { ...q, ...o, id, source: q.source, edited: true } : q);
    }
    for (const [id, o] of Object.entries(this.overrides)) {
      if (o.custom && !o.deleted) this.all.set(id, { ...o, id, source: 'custom', edited: true });
    }
    this.list = [...this.all.values()];
  }

  get(id) {
    const q = this.all.get(id);
    return q ? { ...q, playedAt: this.played[id] || null, original: q.edited && this.base.get(id) ? this.base.get(id) : undefined } : null;
  }

  // ---------- questions ----------
  filter(f = {}) {
    const terms = (f.q || '').toLowerCase().split(/\s+/).filter(Boolean);
    const inc = f.includeTags || [], exc = f.excludeTags || [];
    const excludeIds = new Set(f.excludeIds || []);
    return this.list.filter((q) => {
      if (excludeIds.has(q.id)) return false;
      if (f.minAnswers && q.answers.length < f.minAnswers) return false;
      if (f.maxAnswers && q.answers.length > f.maxAnswers) return false;
      if (f.source && q.source !== f.source) return false;
      if (f.edited && !q.edited) return false;
      if (f.unplayed && this.played[q.id]) return false;
      if (inc.length && !inc.every((t) => q.tags?.includes(t))) return false;
      if (exc.length && exc.some((t) => q.tags?.includes(t))) return false;
      if (terms.length) {
        const hay = (q.question + ' ' + (f.answersToo ? q.answers.map((a) => a.text).join(' ') : '')).toLowerCase();
        if (!terms.every((t) => hay.includes(t))) return false;
      }
      return true;
    });
  }

  search(f, offset = 0, limit = 50) {
    const hits = this.filter(f);
    return { total: hits.length, items: hits.slice(offset, offset + limit).map((q) => ({ ...q, playedAt: this.played[q.id] || null })) };
  }

  random(f, n) {
    const hits = this.filter(f);
    for (let i = hits.length - 1; i > 0 && i >= hits.length - n; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [hits[i], hits[j]] = [hits[j], hits[i]];
    }
    return hits.slice(-n).reverse().map((q) => ({ ...q, playedAt: this.played[q.id] || null }));
  }

  tags() {
    const counts = {};
    for (const q of this.list) for (const t of q.tags || []) counts[t] = (counts[t] || 0) + 1;
    return counts;
  }

  saveQuestion(id, data) {
    const clean = sanitizeQuestion(data);
    if (this.overrides[id]?.custom) this.overrides[id] = { ...clean, custom: true };
    else if (this.base.has(id)) this.overrides[id] = clean;
    else throw httpError(404, 'No such question');
    writeJSON(this.f.overrides, this.overrides);
    this.rebuild();
    return this.get(id);
  }

  createQuestion(data) {
    const id = 'c-' + crypto.randomBytes(4).toString('hex');
    this.overrides[id] = { ...sanitizeQuestion(data), custom: true };
    writeJSON(this.f.overrides, this.overrides);
    this.rebuild();
    return this.get(id);
  }

  revertQuestion(id) {
    if (this.overrides[id]?.custom) throw httpError(400, 'Custom questions have no original to revert to');
    delete this.overrides[id];
    writeJSON(this.f.overrides, this.overrides);
    this.rebuild();
    return this.get(id);
  }

  deleteQuestion(id) {
    if (!this.all.has(id)) throw httpError(404, 'No such question');
    if (this.overrides[id]?.custom) delete this.overrides[id];
    else this.overrides[id] = { ...(this.overrides[id] || {}), deleted: true };
    writeJSON(this.f.overrides, this.overrides);
    this.rebuild();
  }

  bulkTag(ids, add = [], remove = []) {
    let n = 0;
    for (const id of ids) {
      const q = this.all.get(id);
      if (!q) continue;
      const tags = new Set(q.tags || []);
      add.forEach((t) => tags.add(normTag(t)));
      remove.forEach((t) => tags.delete(normTag(t)));
      const next = [...tags].filter(Boolean).sort();
      if (next.join() === (q.tags || []).join()) continue;
      const o = { ...(this.overrides[id] || {}), tags: next };
      const base = this.base.get(id);
      // Drop a tags-only override that's back to matching the imported version.
      if (base && !o.custom && Object.keys(o).length === 1 && next.join() === (base.tags || []).join()) delete this.overrides[id];
      else this.overrides[id] = o;
      n++;
    }
    writeJSON(this.f.overrides, this.overrides);
    this.rebuild();
    return n;
  }

  markPlayed(id) {
    this.played[id] = new Date().toISOString();
    writeJSON(this.f.played, this.played);
  }

  // ---------- playlists ----------
  playlistPath(id) {
    if (!/^[a-z0-9-]+$/.test(id)) throw httpError(400, 'Bad playlist id');
    return path.join(this.f.playlists, id + '.json');
  }
  listPlaylists() {
    fs.mkdirSync(this.f.playlists, { recursive: true });
    return fs.readdirSync(this.f.playlists).filter((f) => f.endsWith('.json'))
      .map((f) => readJSON(path.join(this.f.playlists, f), null)).filter(Boolean)
      .map((p) => ({ id: p.id, name: p.name, count: p.questionIds.length, updatedAt: p.updatedAt }))
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  }
  getPlaylist(id, expand = true) {
    const p = readJSON(this.playlistPath(id), null);
    if (!p) throw httpError(404, 'No such playlist');
    if (expand) p.questions = p.questionIds.map((qid) => this.get(qid) || { id: qid, missing: true, question: '(question no longer exists)', answers: [], tags: [] });
    return p;
  }
  createPlaylist(name, questionIds = []) {
    const id = slug(name) + '-' + crypto.randomBytes(2).toString('hex');
    const p = { id, name: name.trim() || 'Untitled', questionIds, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    writeJSON(this.playlistPath(id), p);
    return this.getPlaylist(id);
  }
  updatePlaylist(id, patch) {
    const p = this.getPlaylist(id, false);
    if (typeof patch.name === 'string') p.name = patch.name.trim() || p.name;
    if (Array.isArray(patch.questionIds)) p.questionIds = [...new Set(patch.questionIds.filter((x) => typeof x === 'string'))];
    p.updatedAt = new Date().toISOString();
    writeJSON(this.playlistPath(id), p);
    return this.getPlaylist(id);
  }
  deletePlaylist(id) { fs.rmSync(this.playlistPath(id), { force: true }); }

  // ---------- settings / game persistence ----------
  saveSettings(patch) {
    this.settings = deepMerge(this.settings, patch);
    writeJSON(this.f.settings, this.settings);
    return this.settings;
  }
  loadGame() { return readJSON(this.f.game, null); }
  saveGame(state) { writeJSON(this.f.game, state); }
}

export function httpError(status, message) { return Object.assign(new Error(message), { status }); }
const normTag = (t) => String(t).trim().toLowerCase().replace(/\s+/g, '-');

function sanitizeQuestion(d) {
  const question = String(d.question || '').trim();
  if (!question) throw httpError(400, 'Question text is required');
  const answers = (d.answers || []).map((a) => ({
    text: String(a.text || '').trim(),
    points: Math.max(0, Math.round(Number(a.points) || 0)),
    ...(a.aliases?.length ? { aliases: a.aliases.map(String).filter(Boolean) } : {}),
  })).filter((a) => a.text);
  if (answers.length < 1) throw httpError(400, 'At least one answer is required');
  answers.sort((a, b) => b.points - a.points);
  const tags = [...new Set((d.tags || []).map(normTag).filter(Boolean))].sort();
  return { question, answers, tags };
}
