'use strict';

const REFRESH_MS = 30_000;
const boardEl = document.getElementById('board');
const updatedEl = document.getElementById('updated');
const tabs = [...document.querySelectorAll('.tabs button')];

let data = null;        // last /api/board
let lastOk = 0;         // when it arrived (local clock)
let skew = 0;           // server clock - local clock
const open = new Map(); // service id -> last /api/detail (or null while loading)

// ---- helpers -------------------------------------------------------------

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) el.append(k instanceof Node ? k : String(k));
  return el;
}
const now = () => Date.now() + skew;
const mins = (t) => Math.max(0, Math.floor((t - now()) / 60000));
const clock = (t) => new Date(t).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }).replace(/\s?([AP])M/, (_, a) => a.toLowerCase());
function minsLabel(t) {
  const m = mins(t);
  return m === 0 ? 'Now' : m >= 60 ? clock(t) : String(m);
}
const shortWhen = (t) => (mins(t) >= 60 ? clock(t) : String(mins(t)));
const mark = (d) => (d.live ? h('span', { class: 'live-dot', title: 'Live' }) : h('span', { class: 'sched-mark', title: 'Scheduled' }, 's'));

// ---- tabs ----------------------------------------------------------------

function defaultSection() {
  const saved = JSON.parse(localStorage.getItem('section') || 'null');
  if (saved && Date.now() - saved.at < 2 * 3600_000) return saved.id;
  const hour = +new Date().toLocaleString('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' });
  return hour < 13 ? 'school' : 'home';
}
let section = defaultSection();
function selectTab(id, remember) {
  section = id;
  if (remember) localStorage.setItem('section', JSON.stringify({ id, at: Date.now() }));
  for (const b of tabs) b.setAttribute('aria-selected', String(b.dataset.section === id));
  render();
}
for (const b of tabs) b.addEventListener('click', () => selectTab(b.dataset.section, true));

// ---- rendering -----------------------------------------------------------

function renderWhen(svc) {
  if (svc.error && !svc.deps.length) return h('div', { class: 'when' }, h('div', { class: 'none' }, 'unavailable'));
  const deps = svc.deps.filter((d) => d.t > now() - 30_000);
  if (!deps.length) return h('div', { class: 'when' }, h('div', { class: 'none' }, 'none soon'));
  const [first, ...rest] = deps;
  const m = minsLabel(first.t);
  return h('div', { class: 'when' },
    h('div', { class: 'next' }, mark(first), m, m !== 'Now' && mins(first.t) < 60 && h('small', null, 'min')),
    rest.length > 0 && h('div', { class: 'then' }, 'then ', rest.slice(0, 2).map((d) => shortWhen(d.t)).join(', ')),
  );
}

function routeTag(svc, d) {
  // For combined services (4/16) say which route each trip is.
  return svc.routes.length > 1 ? d.route + ' ' : '';
}

function renderDetail(svc) {
  const det = open.get(svc.id);
  if (!det) return h('div', { class: 'detail' }, h('div', { class: 'loading' }, 'Loading nearby stops…'));
  if (det.error) return h('div', { class: 'detail' }, h('div', { class: 'loading' }, 'Could not load stop times.'));
  if (!det.trips.length) return h('div', { class: 'detail' }, h('div', { class: 'loading' }, 'No upcoming trips.'));
  const anyLive = det.trips.some((t) => t.live);
  const anySched = det.trips.some((t) => !t.live);
  return h('div', { class: 'detail' },
    h('table', null,
      h('thead', null, h('tr', null,
        h('th', null, 'Stop'),
        det.trips.map((t) => h('th', null, mark(t), routeTag(svc, t), t.live && t.vehicle ? `#${t.vehicle}` : (t.live ? 'live' : 'sched'))),
      )),
      h('tbody', null, det.stops.map((s, i) => h('tr', { class: s.anchor ? 'anchor' : null },
        h('td', null, s.name),
        det.trips.map((t) => {
          const v = t.times[i];
          if (v === 'passed') return h('td', { class: 'passed' }, 'passed');
          if (v == null) return h('td', { class: 'na' }, '—');
          const m = mins(v);
          if (m >= 60) return h('td', null, clock(v));
          return h('td', null, m === 0 ? 'Now' : `${m} min`, h('span', { class: 'clock' }, clock(v)));
        }),
      ))),
    ),
    h('div', { class: 'note' },
      anyLive && 'Live trips use SEPTA’s GPS predictions. ',
      anySched && (svc.mode === 'subway' ? 'SEPTA has no live tracking for the BSL, so these are scheduled times.' : 'Trips marked “s” are not tracked yet, so they show scheduled times.'),
    ),
  );
}

function renderService(svc) {
  const isOpen = open.has(svc.id);
  const first = svc.deps[0];
  const dest = first?.dest ? `to ${first.dest}` : `to ${svc.towards}`;
  const badge = h('div', { class: 'badge' + (svc.routeLabel.length > 3 ? ' small' : ''), style: `background:${svc.color}` }, svc.routeLabel);
  return h('section', { class: 'svc' },
    h('button', { 'aria-expanded': String(isOpen), onclick: () => toggle(svc.id) },
      badge,
      h('div', { class: 'what' },
        h('div', { class: 'dir' }, svc.label, h('span', { class: 'dest' }, ` ${dest}`)),
        h('div', { class: 'where' }, svc.stopName),
      ),
      renderWhen(svc),
    ),
    isOpen && renderDetail(svc),
  );
}

function render() {
  if (!data) return;
  const sec = data.sections.find((s) => s.id === section) || data.sections[0];
  boardEl.replaceChildren(...[
    h('div', { class: 'subtitle' }, sec.subtitle),
    sec.groups.map((g) => [h('h2', null, g.title), g.services.map(renderService)]),
  ].flat(Infinity));
  const age = Math.round((Date.now() - lastOk) / 1000);
  updatedEl.textContent = age < 60 ? `Updated ${age < 5 ? 'just now' : age + 's ago'}` : `Last updated ${clock(lastOk + skew)}, retrying…`;
  updatedEl.parentElement.classList.toggle('stale', age >= 90);
}

// ---- data ----------------------------------------------------------------

async function getJson(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(res.status);
  return res.json();
}

async function loadDetail(id) {
  try { open.set(id, await getJson('api/detail?id=' + encodeURIComponent(id))); }
  catch { if (open.has(id) && !open.get(id)) open.set(id, { error: true }); }
  render();
}

function toggle(id) {
  if (open.has(id)) { open.delete(id); render(); return; }
  open.set(id, null);
  render();
  loadDetail(id);
}

async function refresh() {
  try {
    const d = await getJson('api/board');
    skew = d.now - Date.now();
    data = d;
    lastOk = Date.now();
  } catch { /* keep showing the last data */ }
  render();
  for (const id of open.keys()) loadDetail(id);
}

selectTab(section, false);
refresh();
setInterval(refresh, REFRESH_MS);
setInterval(render, 10_000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
