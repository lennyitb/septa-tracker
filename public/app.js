'use strict';

const REFRESH_MS = 30_000;
const boardEl = document.getElementById('board');
const updatedEl = document.getElementById('updated');

let data = null;        // last /api/board
let lastOk = 0;         // when it arrived (local clock)
let skew = 0;           // server clock - local clock
const open = new Map(); // service id -> last /api/detail (or null while loading)
const openAlerts = new Set(); // expanded alert banners (by route)

const ROUTE_STYLE = { B1: { label: 'BSL', color: '#F26100' } };
const routeLabel = (r) => ROUTE_STYLE[r]?.label || r;
const routeColor = (r) => ROUTE_STYLE[r]?.color || '#2a2a2a';
const TYPE_LABEL = { ALERT: 'Alert', DETOUR: 'Detour', ADVISORY: 'Advisory' };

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

// ---- section order --------------------------------------------------------

// Both sections are shown; the one that fits the time of day comes first.
function sectionOrder(secs) {
  const hour = +new Date().toLocaleString('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' });
  const first = hour < 13 ? 'school' : 'home';
  return [...secs].sort((x, y) => (y.id === first) - (x.id === first));
}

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

function chips(svc) {
  const list = alertsFor(svc.routes);
  const types = [...new Set(list.map((a) => a.type))].sort();
  return types.map((t) => h('span', { class: 'chip ' + t.toLowerCase() }, TYPE_LABEL[t] || t));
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
        h('div', { class: 'where' }, h('span', { class: 'stop' }, svc.stopName), ...chips(svc)),
      ),
      renderWhen(svc),
    ),
    isOpen && renderDetail(svc),
    isOpen && alertsFor(svc.routes).length > 0 && h('div', { class: 'detail-alerts' }, alertsFor(svc.routes).map(alertItem)),
  );
}

// ---- alerts --------------------------------------------------------------

const alertsFor = (routes) => (data?.alerts || []).filter((a) => a.routes.some((r) => routes.includes(r)));
const until = (a) => (a.end ? 'until ' + new Date(a.end).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' }) : 'until further notice');
const plural = (n, w) => { w = w.toLowerCase(); return n === 1 ? `1 ${w}` : `${n} ${w.endsWith('y') ? w.slice(0, -1) + 'ies' : w + 's'}`; };

function alertItem(a) {
  return h('div', { class: 'alert-item' },
    h('div', { class: 'alert-title' },
      h('span', { class: 'kind ' + a.type.toLowerCase() }, TYPE_LABEL[a.type] || a.type),
      a.title || '', h('span', { class: 'until' }, ` · ${until(a)}`)),
    h('div', { class: 'alert-text' }, a.text),
  );
}

function summarize(list) {
  const counts = {};
  for (const a of list) counts[a.type] = (counts[a.type] || 0) + 1;
  return Object.entries(counts).map(([t, n]) => plural(n, TYPE_LABEL[t] || t)).join(', ');
}

// One banner per route on the page that has something active.
function renderAlertBanners() {
  const order = [];
  for (const sec of data.sections) for (const g of sec.groups) for (const svc of g.services) for (const r of svc.routes) if (!order.includes(r)) order.push(r);
  const banners = order.map((r) => [r, alertsFor([r])]).filter(([, list]) => list.length);
  if (!banners.length) return null;
  return h('div', { class: 'alerts' }, banners.map(([r, list]) => {
    const isOpen = openAlerts.has(r);
    const worst = list.some((a) => a.type === 'ALERT' || a.severity === 'SEVERE') ? 'alert' : list.some((a) => a.type === 'DETOUR') ? 'detour' : 'advisory';
    return h('div', { class: 'banner ' + worst },
      h('button', { 'aria-expanded': String(isOpen), onclick: () => { isOpen ? openAlerts.delete(r) : openAlerts.add(r); render(); } },
        h('span', { class: 'mini-badge', style: `background:${routeColor(r)}` }, routeLabel(r)),
        h('span', { class: 'banner-text' }, h('b', null, summarize(list)), isOpen ? '' : ` · ${list[0].title || list[0].text}`),
        h('span', { class: 'chev' }, isOpen ? '▴' : '▾'),
      ),
      isOpen && h('div', { class: 'banner-body' }, list.map(alertItem)),
    );
  }));
}

function render() {
  if (!data) return;
  boardEl.replaceChildren(...[renderAlertBanners(), ...sectionOrder(data.sections).map((sec) => [
    h('div', { class: 'sec-head' }, h('h3', null, sec.title)),
    sec.groups.map((g) => [h('h2', null, g.title), g.services.map(renderService)]),
  ])].flat(Infinity).filter(Boolean));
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

refresh();
setInterval(refresh, REFRESH_MS);
setInterval(render, 10_000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
