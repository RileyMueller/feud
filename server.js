// Survey Showdown server: static pages + JSON API + Server-Sent Events. No dependencies.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store, httpError } from './lib/store.js';
import { Game } from './lib/game.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const SOUNDS = process.env.SOUNDS_DIR ? path.resolve(process.env.SOUNDS_DIR) : path.join(ROOT, 'sounds');
const AUDIO_EXT = ['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.webm', '.flac', '.opus'];
const PORT = Number(process.env.PORT) || 3141;
const HOST = process.env.HOST || '127.0.0.1';

// DATA_DIR lets you run a second copy (e.g. for testing) without touching your real data.
const store = new Store(process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data'));
if (!store.list.length) console.warn('\n  No questions found. Run `npm run import` first.\n');

// ---------- live updates (SSE) ----------
const clients = new Set(); // {res, role}
let saveTimer = null;
function broadcast() {
  const pub = JSON.stringify(game.publicState());
  const host = JSON.stringify(game.hostState());
  for (const c of clients) c.res.write(`data: ${c.role === 'board' ? pub : host}\n\n`);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => store.saveGame(game.state), 200);
}
const game = new Game(store, broadcast);
setInterval(() => { for (const c of clients) c.res.write(': ping\n\n'); }, 15000);

// ---------- helpers ----------
const MIME_AUDIO = { '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.webm': 'audio/webm', '.flac': 'audio/flac' };
const MIME = { ...MIME_AUDIO, '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2' };
function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
async function readBody(req) {
  let data = '';
  for await (const chunk of req) { data += chunk; if (data.length > 5e6) throw httpError(413, 'Too large'); }
  if (!data) return {};
  try { return JSON.parse(data); } catch { throw httpError(400, 'Invalid JSON'); }
}
function filtersFrom(sp) {
  const list = (k) => (sp.get(k) || '').split(',').map((x) => x.trim()).filter(Boolean);
  return {
    q: sp.get('q') || '',
    answersToo: sp.get('answersToo') === '1',
    includeTags: list('include'),
    excludeTags: list('exclude'),
    minAnswers: Number(sp.get('min')) || 0,
    maxAnswers: Number(sp.get('max')) || 0,
    source: sp.get('source') || '',
    edited: sp.get('edited') === '1',
    unplayed: sp.get('unplayed') === '1',
    excludeIds: list('excludeIds'),
  };
}

// ---------- routes ----------
const PAGES = { '/': 'host.html', '/host': 'host.html', '/board': 'board.html', '/builder': 'builder.html', '/setup': 'setup.html' };

async function route(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const m = req.method;

  if (p === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    const c = { res, role: url.searchParams.get('role') === 'board' ? 'board' : 'host' };
    clients.add(c);
    res.write(`data: ${JSON.stringify(c.role === 'board' ? game.publicState() : game.hostState())}\n\n`);
    req.on('close', () => clients.delete(c));
    return;
  }

  if (p.startsWith('/api/')) {
    // game
    if (p === '/api/buzz' && m === 'POST') {
      const { team } = await readBody(req);
      const ok = game.dispatch({ type: 'buzz', team });
      if (ok) broadcast();
      return send(res, 200, { ok });
    }
    if (p === '/api/game/action' && m === 'POST') {
      const action = await readBody(req);
      const ok = game.dispatch(action);
      if (ok) broadcast();
      return send(res, 200, { ok });
    }
    if (p === '/api/state') return send(res, 200, game.hostState());

    // custom sound files: sounds/<slot>.<ext> overrides a sound; sounds/<slot>.off silences it
    if (p === '/api/sounds') {
      fs.mkdirSync(SOUNDS, { recursive: true });
      const files = {}, muted = [], ignored = [];
      for (const f of fs.readdirSync(SOUNDS).sort()) {
        const ext = path.extname(f).toLowerCase();
        const slot = path.basename(f, path.extname(f));
        if (ext === '.off') muted.push(slot);
        else if (AUDIO_EXT.includes(ext)) files[slot] = '/sounds/' + encodeURIComponent(f);
        else if (!/^readme/i.test(f) && !f.startsWith('.')) ignored.push(f);
      }
      return send(res, 200, { dir: SOUNDS, files, muted, ignored });
    }

    // settings
    if (p === '/api/settings') {
      if (m === 'GET') return send(res, 200, store.settings);
      if (m === 'PUT') {
        const s = store.saveSettings(await readBody(req));
        game.state.settings = s;
        broadcast();
        return send(res, 200, s);
      }
    }

    // questions
    if (p === '/api/meta') return send(res, 200, { ...store.meta, total: store.list.length, tags: store.tags() });
    if (p === '/api/tags') return send(res, 200, store.tags());
    if (p === '/api/questions' && m === 'GET') {
      const sp = url.searchParams;
      return send(res, 200, store.search(filtersFrom(sp), Number(sp.get('offset')) || 0, Math.min(200, Number(sp.get('limit')) || 50)));
    }
    if (p === '/api/questions' && m === 'POST') return send(res, 200, store.createQuestion(await readBody(req)));
    if (p === '/api/suggest') {
      const sp = url.searchParams;
      return send(res, 200, store.random(filtersFrom(sp), Math.min(20, Number(sp.get('n')) || 5)));
    }
    if (p === '/api/questions/bulk-tag' && m === 'POST') {
      const b = await readBody(req);
      const ids = b.ids || store.filter(b.filters || {}).map((q) => q.id);
      return send(res, 200, { changed: store.bulkTag(ids, b.add || [], b.remove || []) });
    }
    let mm = p.match(/^\/api\/questions\/([\w-]+)(\/revert)?$/);
    if (mm) {
      const id = mm[1];
      if (mm[2] && m === 'POST') return send(res, 200, store.revertQuestion(id));
      if (m === 'GET') { const q = store.get(id); return q ? send(res, 200, q) : send(res, 404, { error: 'Not found' }); }
      if (m === 'PUT') return send(res, 200, store.saveQuestion(id, await readBody(req)));
      if (m === 'DELETE') { store.deleteQuestion(id); return send(res, 200, { ok: true }); }
    }

    // playlists
    if (p === '/api/playlists' && m === 'GET') return send(res, 200, store.listPlaylists());
    if (p === '/api/playlists' && m === 'POST') {
      const b = await readBody(req);
      return send(res, 200, store.createPlaylist(b.name || 'Untitled', b.questionIds || []));
    }
    mm = p.match(/^\/api\/playlists\/([a-z0-9-]+)(\/duplicate)?$/);
    if (mm) {
      const id = mm[1];
      if (mm[2] && m === 'POST') {
        const src = store.getPlaylist(id, false);
        return send(res, 200, store.createPlaylist(src.name + ' (copy)', src.questionIds));
      }
      if (m === 'GET') return send(res, 200, store.getPlaylist(id));
      if (m === 'PUT') return send(res, 200, store.updatePlaylist(id, await readBody(req)));
      if (m === 'DELETE') { store.deletePlaylist(id); return send(res, 200, { ok: true }); }
    }
    return send(res, 404, { error: 'Unknown endpoint' });
  }

  // static (sound files come from the sounds/ folder)
  if (p.startsWith('/sounds/')) {
    const f = path.join(SOUNDS, path.basename(decodeURIComponent(p)));
    if (!AUDIO_EXT.includes(path.extname(f).toLowerCase()) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f).toLowerCase()], 'Cache-Control': 'no-cache' });
    return fs.createReadStream(f).pipe(res);
  }
  const file = PAGES[p] ? path.join(PUBLIC, PAGES[p]) : path.join(PUBLIC, path.normalize(p).replace(/^([/\\])+/, ''));
  if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    return res.end('Not found');
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(file).pipe(res);
}

http.createServer((req, res) => {
  route(req, res).catch((err) => {
    if (!err.status) console.error(err);
    if (!res.headersSent) send(res, err.status || 500, { error: err.message });
  });
}).listen(PORT, HOST, () => {
  const base = `http://localhost:${PORT}`;
  console.log(`\n  Survey Showdown is running (${store.list.length} questions loaded)\n`);
  console.log(`  Host console   ${base}/host     <- laptop screen`);
  console.log(`  TV board       ${base}/board    <- drag to the TV, click "Start board"`);
  console.log(`  Builder        ${base}/builder  <- playlists & question editing`);
  console.log(`  Setup          ${base}/setup    <- teams, buzzer keys, rules\n`);
});
