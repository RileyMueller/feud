// Shared browser helpers.
export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

export const act = (type, data = {}) => api('/api/game/action', { method: 'POST', body: { type, ...data } });

// Live state from the server. Reconnects automatically (EventSource does that for us).
export function subscribe(role, onState, onStatus = () => {}) {
  const es = new EventSource('/events?role=' + role);
  es.onmessage = (e) => onState(JSON.parse(e.data));
  es.onopen = () => onStatus(true);
  es.onerror = () => onStatus(false);
  return es;
}

// Buzzers: keyboard keys / USB buzzers (which present themselves as keyboards).
// Captured in whichever window has focus (host console or board); the server decides who was first.
export function installBuzzers(getState) {
  window.addEventListener('keydown', (e) => {
    const s = getState();
    if (!s?.settings || e.repeat) return;
    const team = s.settings.buzzKeys.findIndex((codes) => codes.includes(e.code));
    if (team < 0) return;
    // Only swallow the key when buzzers are live, so the keys still type normally in text boxes otherwise.
    if (!s.buzz?.open) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    fetch('/api/buzz', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ team }) });
  }, true);
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function keyLabel(code) {
  const arrows = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
  if (arrows[code]) return arrows[code];
  return code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad/, 'Num ').replace(/(.)(Left|Right)$/, '$1 $2');
}

export function toast(msg, ms = 2200) {
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.append(el); }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), ms);
}
