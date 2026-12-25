'use strict';

const REFRESH_MS = 30_000;
const boardEl = document.getElementById('board');
const updatedEl = document.getElementById('updated');

let data = null;        // last /api/board
let lastOk = 0;         // when it arrived (local clock)
let skew = 0;           // server clock - local clock
const open = new Map(); // service id -> last /api/detail (or null while loading)

const B_STYLE = { label: 'B', color: '#F26100' };
const ROUTE_STYLE = { B1: B_STYLE, B2: B_STYLE, B1_OWL: B_STYLE };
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
function minsLabel(t, approx) {
  const m = mins(t);
  return (approx ? '~' : '') + (m === 0 ? 'Now' : m >= 60 ? clock(t) : String(m));
}
const shortWhen = (t) => (mins(t) >= 60 ? clock(t) : String(mins(t)));
const mark = (d) => (d.live ? h('span', { class: 'live-dot', title: 'Live' }) : h('span', { class: 'sched-mark', title: 'Scheduled' }, 's'));

// ---- section order --------------------------------------------------------

// Both sections are shown; the one that fits the time of day comes first.
// Between semesters "From home" stays on top all day. Temple Law's spring
// 2027 classes start January 11 (law.temple.edu academic calendar).
const SEMESTER_STARTS = Date.UTC(2027, 0, 11, 5); // midnight in Philadelphia

function sectionOrder(secs) {
  if (Date.now() < SEMESTER_STARTS) return [...secs].sort((x, y) => (y.id === 'school') - (x.id === 'school'));
  const hour = +new Date().toLocaleString('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' });
  const first = hour < 13 ? 'school' : 'home';
  return [...secs].sort((x, y) => (y.id === first) - (x.id === first));
}

// ---- rendering -----------------------------------------------------------

const etDay = (t) => new Date(t).toLocaleDateString('en-US', { timeZone: 'America/New_York' });
const weekday = (t) => new Date(t).toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short' });

// Local + express (Spring Garden): one line per route. A route whose next
// train is an hour or more away "resumes" then.
function renderSplitWhen(svc) {
  return h('div', { class: 'when split' }, svc.routes.map((r) => {
    const list = svc.deps.filter((d) => d.route === r && d.t > now() - 30_000);
    const pill = h('span', { class: 'svc-pill', style: `background:${svc.color}` }, r);
    if (!list.length) return h('div', { class: 'split-line' }, pill, h('span', { class: 'resumes' }, 'not running'));
    const [first, ...rest] = list;
    if (mins(first.t) >= 60) {
      const day = etDay(first.t) === etDay(now()) ? '' : weekday(first.t) + ' ';
      return h('div', { class: 'split-line' }, pill, h('span', { class: 'resumes' }, `resumes ${day}${clock(first.t)}`));
    }
    return h('div', { class: 'split-line' }, pill,
      h('span', { class: 'split-next' }, mark(first), mins(first.t) === 0 ? 'Now' : mins(first.t), mins(first.t) > 0 && h('small', null, 'min')),
      rest.length > 0 && h('span', { class: 'split-then' }, rest.slice(0, 1).map((d) => shortWhen(d.t)).join(', ')),
    );
  }));
}

function renderWhen(svc) {
  if (svc.split && svc.deps.length) return renderSplitWhen(svc);
  if (svc.error && !svc.deps.length) return h('div', { class: 'when' }, h('div', { class: 'none' }, 'unavailable'));
  const deps = svc.deps.filter((d) => d.t > now() - 30_000);
  if (!deps.length) return h('div', { class: 'when' }, h('div', { class: 'none' }, 'none soon'));
  const [first, ...rest] = deps;
  const m = minsLabel(first.t, first.approx);
  return h('div', { class: 'when' },
    h('div', { class: 'next' }, mark(first), m, mins(first.t) > 0 && mins(first.t) < 60 && h('small', null, 'min')),
    rest.length > 0 && h('div', { class: 'then' }, 'then ', rest.slice(0, 2).map((d) => (d.approx ? '~' : '') + shortWhen(d.t)).join(', ')),
  );
}

const routeBadge = (label, color) => h('span', { class: 'mini-badge', style: `background:${color}` }, label);

function routeTag(svc, d) {
  // For combined services (4/16) say which route each trip is.
  return svc.routes.length > 1 ? d.route + ' ' : '';
}

// Lines with no live tracking at all, named with the agency that runs them.
function noTrackingNote(svc) {
  const [agency, line] = svc.routes.includes('PATCO') ? ['DRPA', 'the PATCO']
    : svc.routes.includes('L1') ? ['SEPTA', 'the L'] : ['SEPTA', 'the BSL'];
  return `${agency} has no live tracking for ${line}, so these are scheduled times.`;
}

// Solid silhouette icons, drawn in the text color.
const ICONS = {
  walk: 'M13.5 5.5c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zM9.8 8.9L7 23h2.1l1.8-8 2.1 2v6h2v-7.5l-2.1-2 .6-3C14.8 12 16.8 13 19 13v-2c-1.9 0-3.5-1-4.3-2.4l-1-1.6c-.4-.6-1-1-1.7-1-.3 0-.5.1-.8.1L6 8.3V13h2V9.6l1.8-.7',
  run: 'M13.49 5.48c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm-3.6 13.9l1-4.4 2.1 2v6h2v-7.5l-2.1-2 .6-3c1.3 1.5 3.3 2.5 5.5 2.5v-2c-1.9 0-3.5-1-4.3-2.5l-1-1.6c-.4-.6-1-1-1.7-1-.3 0-.5.1-.8.1l-5.2 2.2v4.7h2v-3.4l1.8-.7-1.6 8.1-4.9-1-.4 2 7 1.4z',
  wait: 'M12 6a8 8 0 1 0 0 16a8 8 0 1 0 0-16zM11 9h2v6h-2zM10 1.5h4v2h-4zM11 3.5h2v2.5h-2zM18.6 5.2l1.4-1.4 1.6 1.6-1.4 1.4z',
};
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', ICONS[name]);
  path.setAttribute('fill-rule', 'evenodd');
  svg.append(path);
  return svg;
}

// The PATCO connection for a badged row: where to get off, the walk and wait,
// and when the other vehicle leaves. When an earlier connection is only
// possible by running, a second, italic column shows that timeline from where
// it differs.
function renderTransfer(svc) {
  const x = svc.transfer;
  if (!x) return null;
  const alt = x.alt;
  const col = (times, cls) => h('div', { class: cls }, [].concat(times).map((t) => h('b', null, t)));
  const step = (label, times, altTimes, sub) => h('li', { class: 'xfer-line' + (alt ? ' two' : '') + ([].concat(times).length > 1 ? ' tall' : '') },
    h('div', null, label, sub && h('div', { class: 'xfer-sub' }, sub)),
    h('div', { class: 'xfer-times' }, col(times, 'plan'), alt && (altTimes && altTimes !== times ? col(altTimes, 'alt') : h('div', { class: 'alt' }))));
  const tilde = x.approx ? '~' : '';
  const spare = (n) => `${Math.max(0, n)} min`;
  // Walk and wait share one cell on the right, one per line.
  const walk = step(x.dir === 'to' ? ['Go to ', routeBadge('PATCO', '#BC0035'), ' ', x.station] : ['Go to ', routeBadge(svc.routeLabel, svc.color), ' ', x.boardName],
    [[icon('walk'), `${x.walkMin} min`], [icon('wait'), spare(x.spare)]],
    alt && [[icon('run'), `${alt.runMin} min`], [icon('wait'), spare(alt.spare)]], x.walk);
  const steps = x.dir === 'to'
    ? [
      step(`Get off at ${x.getOff}`, tilde + clock(x.arrive), alt && tilde + clock(x.arrive)),
      walk,
      step('Eastbound PATCO leaves', clock(x.train), alt && clock(alt.train)),
      x.hf && step('Arrive at Haddonfield', clock(x.hf), alt && alt.hf && clock(alt.hf)),
      x.hf && step('Go to destination', [[icon('walk'), `${x.destWalkMin} min`], clock(x.dest)],
        alt && alt.dest && [[icon('walk'), `${x.destWalkMin} min`], clock(alt.dest)]),
    ]
    : [
      x.board && step(`Westbound PATCO ${x.board < now() ? 'left' : 'leaves'} Haddonfield`, clock(x.board), alt && clock(x.board)),
      step(`Get off at ${x.station}`, clock(x.off), alt && clock(x.off)),
      walk,
      step(`The ${svc.routeLabel || svc.routes[0]} leaves`, tilde + clock(x.leave), alt && tilde + clock(alt.leave)),
      step(`Go home from ${x.homeName}`, [[icon('walk'), `${x.homeWalkMin} min`], clock(x.door)],
        alt && [[icon('walk'), `${x.homeWalkMin} min`], clock(alt.door)]),
    ];
  return h('div', { class: 'xfer' },
    h('div', { class: 'xfer-title' }, h('span', null, x.dir === 'to' ? 'PATCO transfer' : 'From PATCO'),
      alt && h('span', { class: 'xfer-heads' }, h('span', null, 'Plan'), h('span', { class: 'alt' }, 'If you run'))),
    h('ol', null, steps));
}

function renderDetail(svc) {
  const body = renderDetailBody(svc);
  const xfer = renderTransfer(svc);
  if (xfer) body.insertBefore(xfer, body.firstChild);
  return body;
}

function renderDetailBody(svc) {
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
        det.trips.map((t) => h('th', null, mark(t), t.service ? `${t.route} ${t.service.toLowerCase()}` : [routeTag(svc, t), t.live && t.vehicle ? `#${t.vehicle}` : (t.live ? 'live' : 'sched')])),
      )),
      h('tbody', null, det.stops.map((s, i) => h('tr', { class: s.anchor ? 'anchor' : null },
        h('td', null, s.name, s.note && h('span', { class: 'stop-note' }, s.note)),
        det.trips.map((t) => {
          const v = t.times[i];
          if (v === 'passed') return h('td', { class: 'passed' }, 'passed');
          if (v === 'skip') return h('td', { class: 'na' }, 'skips');
          if (v == null) return h('td', { class: 'na' }, '—');
          const m = mins(v);
          const tilde = s.approx ? '~' : '';
          if (m >= 60) return h('td', null, tilde + clock(v));
          return h('td', null, tilde + (m === 0 ? 'Now' : `${m} min`), h('span', { class: 'clock' }, tilde + clock(v)));
        }),
      ))),
    ),
    det.detour && h('div', { class: 'note detour-note' }, det.detour),
    h('div', { class: 'note' },
      anyLive && 'Live trips use SEPTA’s GPS predictions. ',
      anySched && (svc.mode === 'subway' ? noTrackingNote(svc) : 'Trips marked “s” are not tracked yet, so they show scheduled times.'),
    ),
  );
}

function caution(svc) {
  const list = alertsFor(svc);
  if (!list.length) return null;
  const serious = list.some((a) => a.priority || a.type === 'ALERT' || a.severity === 'SEVERE');
  return h('span', { class: 'caution' + (serious ? ' serious' : ''), title: `${list.length} notice${list.length === 1 ? '' : 's'} — tap for details` }, '⚠');
}

function renderService(svc) {
  const isOpen = open.has(svc.id);
  const first = svc.deps[0];
  const dest = first?.dest ? `to ${first.dest}` : `to ${svc.towards}`;
  const badge = h('div', { class: 'badge' + (svc.routeLabel.length >= 5 ? ' tiny' : svc.routeLabel.length >= 3 ? ' small' : ''), style: `background:${svc.color}` }, svc.routeLabel);
  return h('section', { class: 'svc' },
    h('button', { 'aria-expanded': String(isOpen), onclick: () => toggle(svc.id) },
      svc.badge && h('div', { class: 'best-row' }, h('span', { class: 'best-badge' }, svc.badge.text, h('span', null, ` · ${svc.badge.detail}`)),
        svc.badge.tight && h('span', { class: 'tight-badge' }, icon('run'), svc.badge.tight)),
      badge,
      h('div', { class: 'what' },
        h('div', { class: 'dir' }, svc.label, h('span', { class: 'dest' }, ` ${dest}`)),
        h('div', { class: 'where' }, h('span', { class: 'stop' + (svc.usualStop ? ' detour-stop' : '') }, svc.stopName), caution(svc)),
        svc.usualStop
          ? h('div', { class: 'usual' }, `Detour · usually ${svc.usualStop}`)
          : svc.impact && h('div', { class: 'impact' }, svc.impact),
      ),
      renderWhen(svc),
    ),
    isOpen && renderDetail(svc),
    isOpen && alertsFor(svc).length > 0 && h('div', { class: 'detail-alerts' }, [...alertsFor(svc)].sort((x, y) => !!y.priority - !!x.priority).map(alertItem)),
  );
}

// ---- alerts --------------------------------------------------------------

// Direction an alert is about, when its text says so ("SB via 17th", "Northbound platform").
function alertDir(a) {
  const t = `${a.title || ''} ${a.text}`;
  const n = /\b(NB|Northbound)\b/i.test(t), s = /\b(SB|Southbound)\b/i.test(t);
  return n === s ? null : n ? 'Northbound' : 'Southbound';
}
// Alerts for a service: same route, and not clearly about the other direction.
const alertsFor = (svc) => (data?.alerts || []).filter((a) => a.routes.some((r) => svc.routes.includes(r))
  && (!alertDir(a) || !/^(North|South)bound/.test(svc.label) || svc.label.startsWith(alertDir(a))));
const until = (a) => (a.end ? 'until ' + new Date(a.end).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' }) : 'until further notice');

function alertItem(a) {
  return h('div', { class: 'alert-item' },
    h('div', { class: 'alert-title' },
      h('span', { class: 'kind ' + a.type.toLowerCase() }, TYPE_LABEL[a.type] || a.type),
      a.title || '', h('span', { class: 'until' }, ` · ${until(a)}`)),
    a.headline && !a.priority && h('div', { class: 'alert-headline' }, a.headline),
    h('div', { class: 'alert-text' }, a.text),
  );
}

// High-priority alerts (they hit her daily-driver stops) go at the very top,
// fully shown. Everything else is a caution triangle on the route's rows.
const openBanners = new Set();
function renderPriorityBanners() {
  const list = (data.alerts || []).filter((a) => a.priority);
  if (!list.length) return null;
  return h('div', { class: 'alerts' }, list.map((a) => {
    const isOpen = openBanners.has(a.id);
    return h('div', { class: 'banner ' + (a.type === 'ALERT' || a.severity === 'SEVERE' ? 'alert' : 'detour') },
      h('button', { 'aria-expanded': String(isOpen), onclick: () => { isOpen ? openBanners.delete(a.id) : openBanners.add(a.id); render(); } },
        h('span', { class: 'banner-routes' }, [...new Map(a.routes.map((r) => [routeLabel(r), r])).values()].map((r) => h('span', { class: 'mini-badge', style: `background:${routeColor(r)}` }, routeLabel(r)))),
        h('span', null, h('span', { class: 'banner-headline' }, a.headline || a.title || a.text), a.headlineDetail && h('span', { class: 'banner-detail' }, a.headlineDetail)),
        h('span', { class: 'chev' }, isOpen ? '▴' : '▾'),
      ),
      isOpen && h('div', { class: 'banner-body' }, alertItem(a)),
    );
  }));
}

function render() {
  if (!data) return;
  boardEl.replaceChildren(...[renderPriorityBanners(), ...sectionOrder(data.sections).map((sec) => [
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
  await Promise.all([...open.keys()].map(loadDetail));
}

// ---- pull to refresh -----------------------------------------------------
// Saved to the home screen, the page runs without Safari's own
// pull-to-refresh, so do it ourselves: drag down from the top and let go.

const PULL_THRESHOLD = 70;
const ptr = document.getElementById('ptr');
const ptrText = ptr.querySelector('span');
let pullStart = null, pullDist = 0, refreshing = false;

function setPull(dist, label) {
  pullDist = dist;
  ptr.style.height = `${dist}px`;
  ptr.classList.toggle('ready', dist >= PULL_THRESHOLD);
  if (label) ptrText.textContent = label;
}

document.addEventListener('touchstart', (e) => {
  if (refreshing || window.scrollY > 0 || e.touches.length !== 1 || e.target.closest('#trip')) return;
  pullStart = e.touches[0].clientY;
}, { passive: true });

document.addEventListener('touchmove', (e) => {
  if (pullStart === null) return;
  const dy = e.touches[0].clientY - pullStart;
  if (dy <= 0 || window.scrollY > 0) { if (pullDist) setPull(0); return; }
  e.preventDefault(); // keep the page from rubber-banding while we pull
  ptr.style.transition = 'none';
  const dist = Math.min(110, dy * 0.5);
  setPull(dist, dist >= PULL_THRESHOLD ? 'Release to refresh' : 'Pull to refresh');
}, { passive: false });

async function endPull() {
  if (pullStart === null) return;
  pullStart = null;
  ptr.style.transition = '';
  if (pullDist < PULL_THRESHOLD) { setPull(0); return; }
  refreshing = true;
  ptr.classList.add('busy');
  setPull(48, 'Refreshing…');
  await refresh();
  refreshing = false;
  ptr.classList.remove('busy');
  setPull(0);
}
document.addEventListener('touchend', endPull);
document.addEventListener('touchcancel', endPull);

refresh();
setInterval(refresh, REFRESH_MS);
setInterval(render, 10_000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
