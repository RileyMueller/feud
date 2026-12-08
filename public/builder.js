import { api, esc, toast } from './common.js';

const $ = (id) => document.getElementById(id);
let playlists = [];
let cur = null; // current playlist (expanded)
let tagModes = {}; // tag -> 'inc' | 'exc'
let results = [], total = 0;
let suggestions = []; // [{q, state: 'new'|'kept'|'vetoed'}]
const vetoed = new Set(); // vetoed this session: never suggested again until reload
let meta = null;

// ---------- question card ----------
function card(q, { actions = '', cls = '' } = {}) {
  const prev = q.answers.slice(0, 4).map((a) => `${esc(a.text)} <b>${a.points}</b>`).join(' · ') + (q.answers.length > 4 ? ' · …' : '');
  const badges = (q.playedAt ? `<span class="badge played" title="Last played ${new Date(q.playedAt).toLocaleString()}">played</span>` : '') +
    (q.source === 'custom' ? '<span class="badge edited">custom</span>' : q.edited ? '<span class="badge edited">edited</span>' : '');
  return `<div class="q ${cls}" data-id="${esc(q.id)}">
    <div class="qt">${esc(q.question)}${badges}</div>
    <div class="ansPrev">${prev}</div>
    <div class="meta">${q.answers.length} answers · ${esc(q.source)} ${(q.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>
    ${actions ? `<div class="acts">${actions}</div>` : ''}
  </div>`;
}
const inPlaylist = (id) => !!cur?.questionIds.includes(id);

// ---------- playlists ----------
async function loadPlaylists(selectId) {
  playlists = await api('/api/playlists');
  const id = selectId || cur?.id || localStorage.getItem('ss.playlist') || playlists[0]?.id;
  if (id && playlists.some((p) => p.id === id)) await openPlaylist(id);
  else { cur = null; renderCur(); }
  renderPlaylists();
}
function renderPlaylists() {
  $('plList').innerHTML = playlists.length
    ? playlists.map((p) => `<div class="pl ${p.id === cur?.id ? 'on' : ''}" data-pl="${esc(p.id)}">${esc(p.name)}<span class="c">${p.count}</span></div>`).join('')
    : '<div class="muted small">No playlists yet.</div>';
}
async function openPlaylist(id) {
  cur = await api('/api/playlists/' + id);
  localStorage.setItem('ss.playlist', id);
  renderCur();
  renderPlaylists();
  renderResults();
}
async function savePlaylist(patch) {
  cur = await api('/api/playlists/' + cur.id, { method: 'PUT', body: patch });
  const p = playlists.find((x) => x.id === cur.id);
  if (p) { p.name = cur.name; p.count = cur.questionIds.length; }
  renderCur(); renderPlaylists(); renderResults(); renderSuggestions();
}
async function addToPlaylist(ids) {
  if (!cur) { toast('Create or pick a playlist first'); return false; }
  const next = [...cur.questionIds, ...ids.filter((id) => !cur.questionIds.includes(id))];
  await savePlaylist({ questionIds: next });
  return true;
}

function renderCur() {
  if (!cur) {
    $('curHead').innerHTML = '<h2>Playlist</h2>';
    $('curList').innerHTML = '<div class="empty">Create a playlist on the left, then add questions from the right: search, or use <b>Suggest 5</b> to keep or veto random picks.</div>';
    return;
  }
  const n = cur.questionIds.length;
  $('curHead').innerHTML = `
    <input class="name" id="plName" value="${esc(cur.name)}" title="Click to rename">
    <div class="row small muted">${n} question${n === 1 ? '' : 's'} · played in this order
      <span class="spacer"></span>
      <button id="plShuffle" ${n < 2 ? 'disabled' : ''}>Shuffle</button>
      <button id="plDup">Duplicate</button>
      <button class="danger" id="plDel">Delete</button></div>`;
  $('curList').className = 'cur';
  $('curList').innerHTML = n
    ? cur.questions.map((q, i) => card(q, { cls: (q.missing ? 'missing' : '') }).replace('<div class="qt">', `<div class="idx">${i + 1}</div><div><div class="qt">`)
      .replace(/<\/div>\s*$/, `</div><div class="side">
        <button data-up="${i}" ${i === 0 ? 'disabled' : ''} title="Move up">↑</button>
        <button data-down="${i}" ${i === n - 1 ? 'disabled' : ''} title="Move down">↓</button>
        ${q.missing ? '' : `<button data-edit="${esc(q.id)}" title="Edit">✎</button>`}
        <button data-remove="${esc(q.id)}" title="Remove from playlist">✕</button></div></div>`)).join('')
    : '<div class="empty">Empty playlist. Add questions from the right.</div>';
  [...$('curList').querySelectorAll('.q')].forEach((el, i) => { el.draggable = true; el.dataset.index = i; });
}

// drag to reorder
let dragFrom = null;
$('curList').addEventListener('dragstart', (e) => { const q = e.target.closest('.q'); if (!q) return; dragFrom = Number(q.dataset.index); q.classList.add('dragging'); });
$('curList').addEventListener('dragend', (e) => { e.target.closest('.q')?.classList.remove('dragging'); });
$('curList').addEventListener('dragover', (e) => { if (dragFrom === null) return; e.preventDefault(); document.querySelectorAll('.dropTarget').forEach((x) => x.classList.remove('dropTarget')); e.target.closest('.q')?.classList.add('dropTarget'); });
$('curList').addEventListener('drop', (e) => {
  e.preventDefault();
  const to = e.target.closest('.q');
  document.querySelectorAll('.dropTarget').forEach((x) => x.classList.remove('dropTarget'));
  if (!to || dragFrom === null) return;
  const ids = [...cur.questionIds];
  const [moved] = ids.splice(dragFrom, 1);
  ids.splice(Number(to.dataset.index), 0, moved);
  dragFrom = null;
  savePlaylist({ questionIds: ids });
});

// ---------- browsing ----------
function filterParams(extra = {}) {
  const p = new URLSearchParams();
  const v = (id) => $(id).value.trim();
  if (v('q')) p.set('q', v('q'));
  if ($('answersToo').checked) p.set('answersToo', '1');
  if (v('min')) p.set('min', v('min'));
  if (v('max')) p.set('max', v('max'));
  if (v('source')) p.set('source', v('source'));
  if ($('unplayed').checked) p.set('unplayed', '1');
  if ($('edited').checked) p.set('edited', '1');
  const inc = Object.keys(tagModes).filter((t) => tagModes[t] === 'inc');
  const exc = Object.keys(tagModes).filter((t) => tagModes[t] === 'exc');
  if (inc.length) p.set('include', inc.join(','));
  if (exc.length) p.set('exclude', exc.join(','));
  for (const [k, val] of Object.entries(extra)) p.set(k, val);
  return p;
}
function filterObject() {
  const p = filterParams();
  const list = (k) => (p.get(k) || '').split(',').filter(Boolean);
  return { q: p.get('q') || '', answersToo: p.has('answersToo'), minAnswers: Number(p.get('min')) || 0, maxAnswers: Number(p.get('max')) || 0,
    source: p.get('source') || '', unplayed: p.has('unplayed'), edited: p.has('edited'), includeTags: list('include'), excludeTags: list('exclude') };
}

let searchSeq = 0;
async function search(append = false) {
  const my = ++searchSeq;
  const r = await api('/api/questions?' + filterParams({ offset: append ? results.length : 0, limit: 40 }));
  if (my !== searchSeq) return;
  results = append ? [...results, ...r.items] : r.items;
  total = r.total;
  renderResults();
}
function renderResults() {
  $('resultCount').textContent = `${total.toLocaleString()} matching question${total === 1 ? '' : 's'}`;
  $('results').innerHTML = results.map((q) => card(q, {
    cls: inPlaylist(q.id) ? 'inpl' : '',
    actions: (inPlaylist(q.id) ? '<button disabled>✓ In playlist</button>' : `<button class="primary" data-add="${esc(q.id)}">+ Add</button>`) +
      `<button data-edit="${esc(q.id)}">✎ Edit / tag</button>`,
  })).join('') || '<div class="empty">No questions match these filters.</div>';
  $('more').style.display = results.length < total ? '' : 'none';
}

async function loadTags() {
  meta = await api('/api/meta');
  const tags = Object.entries(meta.tags).sort((a, b) => b[1] - a[1]);
  $('tagChips').innerHTML = tags.map(([t, n]) => `<span class="tag ${tagModes[t] || ''}" data-tag="${esc(t)}">${esc(t)} <span class="muted">${n}</span></span>`).join('') || '<span class="small muted">none yet</span>';
  $('tagList').innerHTML = tags.map(([t]) => `<option value="${esc(t)}">`).join('');
  $('poolInfo').textContent = `${meta.total.toLocaleString()} questions in the pool`;
  const src = $('source');
  if (src.options.length === 1) {
    for (const s of [...(meta.sources || []), { id: 'custom', name: 'Your own questions' }]) src.add(new Option(s.name, s.id));
  }
}

// ---------- suggest 5 ----------
async function suggest() {
  const exclude = [...(cur?.questionIds || []), ...vetoed, ...suggestions.map((s) => s.q.id)];
  const qs = await api('/api/suggest?' + filterParams({ n: 5, excludeIds: exclude.join(',') }));
  if (!qs.length) { toast('Nothing left that matches these filters'); return; }
  suggestions = qs.map((q) => ({ q, state: 'new' }));
  renderSuggestions();
}
function renderSuggestions() {
  if (!suggestions.length) { $('suggestions').innerHTML = ''; return; }
  const pending = suggestions.filter((s) => s.state === 'new').length;
  $('suggestions').innerHTML = `<div class="head"><b>Suggestions</b><span class="small muted">${pending} to decide</span><span class="spacer"></span>
      <button class="primary" id="keepAll" ${pending ? '' : 'disabled'}>Keep all remaining <kbd>A</kbd></button>
      <button id="nextFive">${pending ? 'Veto the rest & ' : ''}Next 5 ↻ <kbd>N</kbd></button>
      <button id="closeSug">Close <kbd>Esc</kbd></button></div>` +
    suggestions.map((s) => {
      const current = s === currentSuggestion();
      return card(s.q, {
        cls: s.state + (current ? ' current' : ''),
        actions: s.state === 'kept' ? '<button disabled>✓ Kept</button>'
          : `<button class="primary" data-keep="${esc(s.q.id)}">✓ Keep${current ? ' <kbd>K</kbd>' : ''}</button><button data-veto="${esc(s.q.id)}">✕ Veto${current ? ' <kbd>X</kbd>' : ''}</button><button data-edit="${esc(s.q.id)}">✎ Edit / tag${current ? ' <kbd>E</kbd>' : ''}</button>`,
      });
    }).join('');
}
const currentSuggestion = () => suggestions.find((s) => s.state === 'new');
async function keep(ids) {
  if (!(await addToPlaylist(ids))) return;
  suggestions.forEach((s) => { if (ids.includes(s.q.id)) s.state = 'kept'; });
  renderSuggestions();
  if (suggestions.every((s) => s.state !== 'new')) setTimeout(() => { if (suggestions.every((s) => s.state !== 'new')) suggest(); }, 600);
}
function veto(id) {
  vetoed.add(id);
  suggestions.forEach((s) => { if (s.q.id === id) s.state = 'vetoed'; });
  renderSuggestions();
  if (suggestions.every((s) => s.state !== 'new')) suggest();
}

// ---------- edit dialog ----------
let editing = null; // question being edited, or {custom:true}
function answerRow(a = { text: '', points: '' }, i) {
  return `<tr class="${i >= 8 ? 'over8' : ''}"><td class="num">${i + 1}</td>
    <td><input type="text" class="aText" value="${esc(a.text)}"></td>
    <td class="pts"><input type="number" class="aPts" min="0" value="${esc(a.points)}"></td>
    <td><input type="text" class="aAlias" value="${esc((a.aliases || []).join(', '))}" placeholder="optional"></td>
    <td class="ops"><button type="button" data-merge="${i}" title="Merge into the answer above (adds the points)" ${i === 0 ? 'disabled' : ''}>⤒ merge</button>
      <button type="button" data-delrow="${i}" title="Remove">✕</button></td></tr>`;
}
function readAnswers() {
  return [...$('eAnswers').tBodies[0].rows].map((r) => ({
    text: r.querySelector('.aText').value.trim(),
    points: Number(r.querySelector('.aPts').value) || 0,
    aliases: r.querySelector('.aAlias').value.split(',').map((x) => x.trim()).filter(Boolean),
  }));
}
function writeAnswers(list) {
  $('eAnswers').tBodies[0].innerHTML = list.map(answerRow).join('');
  updateTotal();
}
function updateTotal() {
  const list = readAnswers();
  $('eTotal').textContent = `${list.length} answers · ${list.reduce((s, a) => s + a.points, 0)} points total`;
}
async function openEditor(id) {
  if (id) {
    editing = await api('/api/questions/' + id);
    $('editTitle').textContent = 'Edit question';
    $('editSource').textContent = `${editing.source} · ${editing.id}`;
  } else {
    editing = { custom: true, question: '', answers: [], tags: [] };
    $('editTitle').textContent = 'Write your own question';
    $('editSource').textContent = 'saved as a custom question';
  }
  $('eQuestion').value = editing.question;
  $('eTags').value = (editing.tags || []).join(', ');
  writeAnswers(editing.answers.length ? editing.answers : Array.from({ length: 5 }, () => ({ text: '', points: '' })));
  const isImported = id && editing.source !== 'custom';
  $('eRevert').style.display = isImported && editing.edited ? '' : 'none';
  $('eDelete').style.display = id ? '' : 'none';
  $('eOriginalBox').style.display = editing.original ? '' : 'none';
  if (editing.original) $('eOriginal').innerHTML = `<p>${esc(editing.original.question)}</p>` + editing.original.answers.map((a) => `${esc(a.text)} (${a.points})`).join(' · ') + `<p>Tags: ${(editing.original.tags || []).join(', ') || 'none'}</p>`;
  $('editDlg').showModal();
  $('eQuestion').focus();
}
$('eAnswers').addEventListener('input', updateTotal);
$('eAnswers').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const list = readAnswers();
  if (b.dataset.delrow !== undefined) list.splice(Number(b.dataset.delrow), 1);
  if (b.dataset.merge !== undefined) {
    const i = Number(b.dataset.merge);
    list[i - 1].points += list[i].points;
    list[i - 1].aliases = [...new Set([...(list[i - 1].aliases || []), list[i].text, ...(list[i].aliases || [])])];
    list.splice(i, 1);
  }
  writeAnswers(list);
});
$('eAdd').onclick = () => { const l = readAnswers(); l.push({ text: '', points: '' }); writeAnswers(l); $('eAnswers').querySelector('tr:last-child .aText').focus(); };
$('eTrim').onclick = () => writeAnswers(readAnswers().sort((a, b) => b.points - a.points).slice(0, 8));
$('eCancel').onclick = () => $('editDlg').close();
$('editForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = {
    question: $('eQuestion').value.trim(),
    tags: $('eTags').value.split(',').map((t) => t.trim()).filter(Boolean),
    answers: readAnswers().filter((a) => a.text),
  };
  try {
    const saved = editing.custom
      ? await api('/api/questions', { method: 'POST', body })
      : await api('/api/questions/' + editing.id, { method: 'PUT', body });
    $('editDlg').close();
    toast('Saved');
    if (editing.custom && cur && confirm('Add your new question to this playlist?')) await addToPlaylist([saved.id]);
    await refreshAfterEdit(saved);
  } catch (err) { toast(err.message); }
});
$('eRevert').onclick = async () => {
  if (!confirm('Throw away your edits and go back to the imported version?')) return;
  const q = await api(`/api/questions/${editing.id}/revert`, { method: 'POST' });
  $('editDlg').close();
  await refreshAfterEdit(q);
};
$('eDelete').onclick = async () => {
  if (!confirm('Delete this question? It will no longer show up in search or suggestions.')) return;
  await api('/api/questions/' + editing.id, { method: 'DELETE' });
  $('editDlg').close();
  if (cur?.questionIds.includes(editing.id)) await savePlaylist({ questionIds: cur.questionIds.filter((x) => x !== editing.id) });
  await refreshAfterEdit(null);
};
async function refreshAfterEdit(q) {
  if (q) suggestions.forEach((s) => { if (s.q.id === q.id) s.q = q; });
  renderSuggestions();
  await Promise.all([loadTags(), search(), cur ? openPlaylist(cur.id) : null]);
}

// ---------- bulk tag ----------
$('bulkTagBtn').onclick = async () => {
  if (!total) return toast('No results to tag');
  const input = prompt(`Tag all ${total} matching questions.\nType a tag to ADD (e.g. christmas), or -tag to REMOVE (e.g. -adult):`);
  if (!input) return;
  const t = input.trim();
  const remove = t.startsWith('-');
  const tag = t.replace(/^-/, '').trim();
  if (!tag) return;
  const r = await api('/api/questions/bulk-tag', { method: 'POST', body: { filters: filterObject(), add: remove ? [] : [tag], remove: remove ? [tag] : [] } });
  toast(`${remove ? 'Removed' : 'Added'} "${tag}" on ${r.changed} questions`);
  await loadTags();
  await search();
};

// ---------- events ----------
document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-pl],[data-tag],button');
  if (!t || t.disabled) return;
  const d = t.dataset;
  if (d.pl) return openPlaylist(d.pl);
  if (d.tag) {
    tagModes[d.tag] = tagModes[d.tag] === 'inc' ? 'exc' : tagModes[d.tag] === 'exc' ? undefined : 'inc';
    if (!tagModes[d.tag]) delete tagModes[d.tag];
    loadTags(); search(); return;
  }
  if (d.add) { if (await addToPlaylist([d.add])) toast('Added'); return; }
  if (d.edit) return openEditor(d.edit);
  if (d.keep) return keep([d.keep]);
  if (d.veto) return veto(d.veto);
  if (d.remove) return savePlaylist({ questionIds: cur.questionIds.filter((x) => x !== d.remove) });
  if (d.up !== undefined || d.down !== undefined) {
    const i = Number(d.up ?? d.down), j = d.up !== undefined ? i - 1 : i + 1;
    const ids = [...cur.questionIds];
    [ids[i], ids[j]] = [ids[j], ids[i]];
    return savePlaylist({ questionIds: ids });
  }
  switch (t.id) {
    case 'keepAll': return keep(suggestions.filter((s) => s.state === 'new').map((s) => s.q.id));
    case 'nextFive': suggestions.filter((s) => s.state === 'new').forEach((s) => vetoed.add(s.q.id)); return suggest();
    case 'closeSug': suggestions = []; return renderSuggestions();
    case 'plShuffle': return savePlaylist({ questionIds: [...cur.questionIds].sort(() => Math.random() - 0.5) });
    case 'plDup': { const p = await api(`/api/playlists/${cur.id}/duplicate`, { method: 'POST' }); return loadPlaylists(p.id); }
    case 'plDel':
      if (!confirm(`Delete the playlist "${cur.name}"? (The questions themselves stay.)`)) return;
      await api('/api/playlists/' + cur.id, { method: 'DELETE' });
      cur = null; localStorage.removeItem('ss.playlist');
      return loadPlaylists();
  }
});
document.addEventListener('change', (e) => { if (e.target.id === 'plName') savePlaylist({ name: e.target.value }); });
document.addEventListener('keydown', (e) => { if (e.target.id === 'plName' && e.key === 'Enter') e.target.blur(); });
$('newPl').onclick = async () => {
  const name = prompt('Name for the new playlist:', `Family game ${new Date().toLocaleDateString()}`);
  if (!name) return;
  const p = await api('/api/playlists', { method: 'POST', body: { name } });
  await loadPlaylists(p.id);
};
$('newQ').onclick = () => openEditor(null);

// ---------- keyboard ----------
// S suggest · K keep · X veto · E edit · A keep all · N next 5 · Esc close · / search · W write a question
document.addEventListener('keydown', (e) => {
  if ($('editDlg').open) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); $('editForm').requestSubmit(); }
    return;
  }
  if (e.target.matches('input, textarea, select')) {
    if (e.key === 'Escape') e.target.blur();
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  const cs = currentSuggestion();
  const keys = {
    Slash: () => $('q').focus(),
    KeyS: () => suggest(),
    KeyW: () => openEditor(null),
    KeyK: () => cs && keep([cs.q.id]),
    KeyX: () => cs && veto(cs.q.id),
    KeyE: () => cs && openEditor(cs.q.id),
    KeyA: () => suggestions.length && $('keepAll') && !$('keepAll').disabled && $('keepAll').click(),
    KeyN: () => suggestions.length && $('nextFive').click(),
    Escape: () => { suggestions = []; renderSuggestions(); },
  };
  if (keys[e.code]) { e.preventDefault(); keys[e.code](); }
});
$('suggestBtn').onclick = suggest;
$('more').onclick = () => search(true);
let deb;
for (const id of ['q', 'min', 'max']) $(id).addEventListener('input', () => { clearTimeout(deb); deb = setTimeout(() => search(), 200); });
for (const id of ['answersToo', 'source', 'unplayed', 'edited']) $(id).addEventListener('change', () => search());

await loadTags();
await loadPlaylists();
await search();
