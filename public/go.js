'use strict';

// The Go button: pick where you're headed, get the steps, and keep them.
// The trip is saved on the phone, so it survives screen locks, app switches
// and the app being closed. Vehicles stay pinned after they leave.
// Uses the helpers in app.js (h, icon, now, mins, clock, getJson).

const TRIP_KEY = 'trip.v1';
const KEEP_MS = 2 * 3600_000;          // a trip lasts this long after it was started,
const KEEP_AFTER_ARRIVAL_MS = 1800_000; // or this long after arriving, whichever is later
const NOTE_MS = 10 * 60_000;
const tripEl = document.getElementById('trip');

let pinned = loadTrip(); // { from, to, walks, startedAt, small, trip, options, note, at }
let picker = null;       // { from, status, coords, busy, error } while choosing
let places = null;       // /api/places

// ---- saved trip ----------------------------------------------------------

function loadTrip() {
  try {
    const t = JSON.parse(localStorage.getItem(TRIP_KEY));
    return t?.trip?.legs?.length && !expired(t) ? t : null;
  } catch { return null; }
}
function expired(t) { return now() > Math.max(t.startedAt + KEEP_MS, t.trip.arrive + KEEP_AFTER_ARRIVAL_MS); }
function saveTrip() {
  try {
    if (pinned) localStorage.setItem(TRIP_KEY, JSON.stringify(pinned));
    else localStorage.removeItem(TRIP_KEY);
  } catch { /* private browsing: the trip lasts while the page is open */ }
}
function setTrip(t) { pinned = t; saveTrip(); renderTrip(); }

// ---- where are you -------------------------------------------------------

function meters(a, b) {
  const rad = Math.PI / 180;
  const x = (b[1] - a[1]) * rad * Math.cos(((a[0] + b[0]) / 2) * rad), y = (b[0] - a[0]) * rad;
  return Math.hypot(x, y) * 6371000;
}
function areaAt(coords) {
  return places.places.map((p) => ({ p, r: meters(coords, [p.lat, p.lon]) / p.radius }))
    .filter((x) => x.r <= 1).sort((a, b) => a.r - b.r)[0]?.p || null;
}
// Walking minutes to each stop a trip can start from: 30% extra for the street
// grid, at 80 m a minute. Worked out here so the location stays on the phone.
function walksFrom(coords, from, to) {
  return Object.fromEntries((places.ways[`${from}>${to}`] || []).filter((id) => places.boardAt[id])
    .map((id) => [id, Math.ceil(meters(coords, places.boardAt[id]) * 1.3 / 80)]));
}

const locate = () => new Promise((ok, no) => {
  if (!navigator.geolocation) no(new Error('none'));
  else navigator.geolocation.getCurrentPosition((p) => ok([p.coords.latitude, p.coords.longitude]), no, { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 });
});

async function openPicker() {
  const mine = picker = { from: null, status: 'Finding where you are…' };
  renderTrip();
  try { places ||= await getJson('api/places'); } catch {
    if (picker === mine) { mine.status = null; mine.error = 'No connection. Try again in a moment.'; renderTrip(); }
    return;
  }
  renderTrip();
  let status;
  try {
    mine.coords = await locate();
    const area = areaAt(mine.coords);
    mine.area = area?.id;
    if (mine.from) return; // already chosen by hand
    mine.from = area?.id || null;
    status = area ? `You’re near ${area.name}.` : 'You’re not near any of these. Choose where you’re starting.';
  } catch { status = 'Couldn’t get your location. Choose where you’re starting.'; }
  if (picker !== mine || (mine.from && !mine.area)) return;
  mine.status = status;
  renderTrip();
}

async function startTrip(to) {
  const mine = picker;
  mine.busy = to; mine.error = null;
  renderTrip();
  // The phone's location only says something about walks from the area it is in.
  const walks = mine.coords && mine.area === mine.from ? walksFrom(mine.coords, mine.from, to) : {};
  try {
    const r = await getJson('api/trip?' + tripQuery({ from: mine.from, to, walks }));
    if (picker !== mine) return;
    if (!r.options.length) mine.error = 'Nothing is running for that trip soon.';
    else {
      const [trip, ...options] = r.options;
      picker = null;
      setTrip({ from: mine.from, to, walks, startedAt: now(), small: false, trip, options, note: null, at: Date.now() });
      return;
    }
  } catch { mine.error = 'Couldn’t plan that. Check your connection and try again.'; }
  mine.busy = null;
  if (picker === mine) renderTrip();
}

// ---- keeping it up to date -----------------------------------------------

function tripQuery({ from, to, walks }, more = {}) {
  return new URLSearchParams({ from, to, walks: Object.entries(walks).map((x) => x.join(':')).join(','), ...more });
}
const sameLegs = (a, b) => a.legs.every((l, i) => l.trip === b.legs[i]?.trip);
const altFrom = (trip) => trip.legs.findIndex((l, i) => l.trip !== trip.alt?.legs[i]?.trip);

async function followTrip(miss) {
  const mine = pinned;
  if (!mine || now() > mine.trip.arrive + 5 * 60_000) return;
  const legs = mine.trip.legs.map((l) => ({ trip: l.trip, route: l.route, leave: l.leave, arrive: l.arrive, live: l.live, dest: l.dest, walk: l.walk.min, run: l.walk.run }));
  let r;
  try {
    r = await getJson('api/trip?' + tripQuery(mine, { option: mine.trip.option, legs: JSON.stringify(legs), ...(miss == null ? {} : { miss }) }));
  } catch {
    if (miss != null && pinned === mine) setTrip({ ...mine, note: { text: 'No signal, so the next one couldn’t be looked up.', at: now() } });
    return;
  }
  // Something else was picked, or it was closed, while this was loading.
  if (!pinned || pinned.trip !== mine.trip) return;
  const { trip } = r, old = mine.trip;
  // Once the sooner connection has left it can't be planned any more, but
  // whoever ran for it still needs to be able to say so.
  if (!trip.alt && old.alt && sameLegs(trip, old)) {
    const j = altFrom(old);
    if (j > 0 && old.alt.legs[j].leave <= now() && trip.legs[j].leave > now()) trip.alt = old.alt;
  }
  setTrip({ ...pinned, trip, options: r.options, note: noteText(r.notes, trip) || pinned.note, at: Date.now() });
}

function noteText(notes, trip) {
  const n = notes[0];
  const broken = trip.legs.find((l) => l.broken);
  const text = broken ? `Couldn’t find another ${theRoute(broken).replace(/^the /, '')} for this. Check the other ways below.`
    : n?.why === 'late' ? `Running late, so your connection is now the ${clock(n.leave)} ${n.route}.`
      : n?.why === 'canceled' ? `That one was canceled. This now uses the ${clock(n.leave)} ${n.route}.`
        : n?.why === 'sooner' ? `You can make a sooner connection now: the ${clock(n.leave)} ${n.route}.`
          : n?.why === 'missed' ? `Moved to the ${clock(n.leave)} ${n.route}.` : null;
  return text && { text, at: now() };
}

function swapTrip(trip) {
  setTrip({ ...pinned, trip, note: null });
  followTrip();
}
const madeAlt = () => swapTrip({ ...pinned.trip, legs: pinned.trip.alt.legs, arrive: pinned.trip.alt.arrive, alt: null });

// ---- steps ---------------------------------------------------------------

const placeName = { home: 'home', temple: 'school', center: 'Center City', haddonfield: 'your destination' };
const tripName = { home: 'Trip home', temple: 'Trip to school', center: 'Trip to Center City', haddonfield: 'Trip to Haddonfield' };
const theRoute = (l) => (l.routeLabel === 'PATCO' ? 'PATCO' : l.routeLabel === 'OWL' ? 'the Owl bus' : `the ${l.route}`);
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const about = (l, t) => (l.approx ? '~' : '') + clock(t);
const inMins = (t) => (mins(t) < 1 ? 'now' : mins(t) >= 60 ? `at ${clock(t)}` : `in ${mins(t)} min`);

// One entry per step. `until` is when it's over; `now` is what the headline
// says while it's the current one.
function stepsOf(trip, to) {
  const out = [];
  trip.legs.forEach((l, i) => {
    const w = l.walk, before = trip.legs[i - 1];
    const walkMin = w.run ? w.runMin : w.min;
    const walkIcon = [icon(w.run ? 'run' : 'walk'), `${walkMin} min`];
    if (!before) {
      const leaveBy = l.leave - walkMin * 60_000;
      if (walkMin) out.push({ until: leaveBy, label: `Walk to ${l.board}`, sub: l.usualBoard && `Detour stop, usually ${l.usualBoard}`, times: [walkIcon, `by ${about(l, leaveBy)}`], now: `Leave ${inMins(leaveBy)} for ${l.board}` });
    } else {
      out.push({
        until: Math.min(l.leave, before.arrive + walkMin * 60_000), label: `Walk to ${l.board}`, sub: w.note,
        times: [walkIcon, [icon('wait'), `${Math.max(0, Math.round((l.leave - before.arrive) / 60_000) - walkMin)} min`]],
        now: `Walk to ${l.board} for ${theRoute(l)} at ${about(l, l.leave)}`,
      });
    }
    out.push({ leg: i, until: l.leave, label: `${cap(theRoute(l))} leaves`, sub: [`${l.label} to ${l.dest || l.towards}`, l.live && ' · live'], live: l.live, times: about(l, l.leave), now: `${cap(theRoute(l))} leaves ${l.board} ${inMins(l.leave)}` });
    out.push({ until: l.arrive, label: `Get off at ${l.off}`, sub: l.usualOff && `Detour stop, usually ${l.usualOff}`, times: about(l, l.arrive), now: `Get off at ${l.off} ${inMins(l.arrive)}` });
  });
  if (trip.end.min) {
    const where = placeName[to] === 'home' ? 'Walk home' : `Walk to ${placeName[to]}`;
    out.push({ until: trip.arrive, label: where, times: [[icon('walk'), `${trip.end.min} min`], clock(trip.arrive)], now: `${where}, there ${inMins(trip.arrive)}` });
  }
  return out;
}

function headline(p) {
  const step = stepsOf(p.trip, p.to).find((s) => s.until > now());
  return step ? step.now : 'You should be there';
}

function renderSteps(p) {
  const { trip } = p;
  const steps = stepsOf(trip, p.to);
  const altSteps = trip.alt && stepsOf({ ...trip, ...trip.alt }, p.to);
  const current = steps.findIndex((s) => s.until > now());
  const j = trip.alt ? altFrom(trip) : -1;
  const col = (times, cls) => h('div', { class: cls }, [].concat(Array.isArray(times) ? times : [times]).map((t) => h('b', null, t)));
  return h('div', { class: 'xfer go-steps' },
    trip.alt && h('div', { class: 'xfer-title' }, h('span', null, ''), h('span', { class: 'xfer-heads' }, h('span', null, 'Plan'), h('span', { class: 'alt' }, trip.alt.legs.some((l, i) => i && l.walk.run) ? 'If you run' : 'Sooner'))),
    h('ol', null, steps.map((s, i) => {
      const l = s.leg == null ? null : trip.legs[s.leg];
      // From just before it's due until a few minutes after it left.
      const canMiss = l && now() > l.leave - 2 * 60_000 && now() < Math.min(l.arrive, l.leave + 10 * 60_000);
      const canMake = l && s.leg === j && now() > trip.legs[j - 1].arrive - 60_000 && now() < l.leave;
      return h('li', { class: 'xfer-line' + (altSteps ? ' two' : '') + (Array.isArray(s.times) ? ' tall' : '') + (current < 0 || i < current ? ' done' : i === current ? ' current' : ''), 'aria-current': i === current ? 'step' : null },
        h('div', null, s.label, s.sub && h('div', { class: 'xfer-sub' }, s.live && h('span', { class: 'live-dot' }), s.sub),
          (canMiss || canMake) && h('div', { class: 'go-fix' },
            canMake && h('button', { onclick: madeAlt }, `I made the ${clock(trip.alt.legs[j].leave)}`),
            canMiss && h('button', { onclick: () => followTrip(s.leg) }, 'Missed it, find the next'))),
        h('div', { class: 'xfer-times' }, col(s.times, 'plan'), altSteps && altSteps[i] && col(altSteps[i].times, 'alt')));
    })));
}

// ---- rendering -----------------------------------------------------------

const chip = (l) => h('span', { class: 'mini-badge', style: `background:${l.color}` }, l.routeLabel === 'OWL' ? 'OWL' : l.route);

function renderOption(o) {
  const first = o.legs[0];
  return h('button', { class: 'go-way', onclick: () => swapTrip(o) },
    h('span', { class: 'go-chips' }, o.legs.map(chip)),
    h('span', { class: 'go-way-what' }, `${about(first, first.leave)} from ${first.board}`, first.walk.run && h('i', null, icon('run'), 'if you run')),
    h('span', { class: 'go-way-end' }, h('small', null, 'arrive '), clock(o.arrive)));
}

function sheet(label, onclose, ...kids) {
  return [
    h('div', { class: 'go-scrim', onclick: onclose }),
    h('div', { class: 'go-sheet', role: 'dialog', 'aria-label': label }, kids),
  ];
}

function renderPicker() {
  const p = picker;
  const close = () => { picker = null; renderTrip(); };
  const names = places?.places || [];
  return sheet('Plan a trip', close,
    h('div', { class: 'go-head' }, h('h3', null, 'Where are you going?'), h('button', { class: 'go-x', 'aria-label': 'Close', onclick: close }, '✕')),
    p.status && h('p', { class: 'go-status', role: 'status' }, p.status),
    h('div', { class: 'go-label' }, 'From'),
    h('div', { class: 'go-from' }, names.map((x) => h('button', { 'aria-pressed': String(p.from === x.id), onclick: () => { p.from = x.id; p.error = null; if (p.area !== x.id) p.status = null; renderTrip(); } }, x.name))),
    h('div', { class: 'go-label' }, 'To'),
    h('div', { class: 'go-to' }, names.filter((x) => x.id !== p.from).map((x) => h('button', { disabled: !p.from || p.busy ? '' : null, onclick: () => startTrip(x.id) },
      h('b', null, x.name), h('span', null, p.busy === x.id ? 'Planning…' : x.sub)))),
    p.error && h('p', { class: 'go-error', role: 'alert' }, p.error));
}

function renderItinerary() {
  const p = pinned;
  const small = () => setTrip({ ...pinned, small: true });
  const age = Date.now() - p.at;
  return sheet('Your trip', small,
    h('div', { class: 'go-head' },
      h('div', null, h('h3', null, tripName[p.to]), h('div', { class: 'go-arrive' }, 'Arrive ', h('b', null, clock(p.trip.arrive)))),
      h('button', { class: 'go-x', 'aria-label': 'Minimize', onclick: small }, '▾'),
      h('button', { class: 'go-x', 'aria-label': 'End trip', onclick: () => setTrip(null) }, '✕')),
    h('div', { class: 'go-now' }, headline(p)),
    p.note && now() - p.note.at < NOTE_MS && h('p', { class: 'go-note', role: 'status' }, p.note.text),
    renderSteps(p),
    p.options.length > 0 && now() < p.trip.arrive && [h('div', { class: 'go-label' }, 'Other ways'), p.options.map(renderOption)],
    h('div', { class: 'go-foot' },
      h('span', null, age > 90_000 && now() < p.trip.arrive ? `No signal. Times are from ${clock(p.at + skew)}.` : 'Stays here until you end it, up to a couple of hours.'),
      h('button', { onclick: () => { openPicker(); } }, 'New trip')));
}

function renderBar() {
  if (!pinned) return h('button', { class: 'go-button', onclick: openPicker }, 'Go');
  return h('div', { class: 'go-bar' },
    h('button', { class: 'go-bar-main', 'aria-label': 'Open your trip', onclick: () => { setTrip({ ...pinned, small: false }); followTrip(); } },
      h('b', null, headline(pinned)), h('span', null, `${tripName[pinned.to]} · arrive ${clock(pinned.trip.arrive)}`)),
    h('button', { class: 'go-x', 'aria-label': 'End trip', onclick: () => setTrip(null) }, '✕'));
}

function renderTrip() {
  if (pinned && expired(pinned)) { pinned = null; saveTrip(); }
  const top = tripEl.querySelector('.go-sheet')?.scrollTop || 0;
  const view = picker ? renderPicker() : pinned && !pinned.small ? renderItinerary() : [renderBar()];
  const same = tripEl.dataset.view === (picker ? 'pick' : pinned && !pinned.small ? 'trip' : 'bar');
  tripEl.dataset.view = picker ? 'pick' : pinned && !pinned.small ? 'trip' : 'bar';
  tripEl.classList.toggle('still', same); // only slide in when it opens
  tripEl.replaceChildren(...view);
  const el = tripEl.querySelector('.go-sheet');
  if (el && same) el.scrollTop = top;
}

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (picker) { picker = null; renderTrip(); } else if (pinned && !pinned.small) setTrip({ ...pinned, small: true });
});

renderTrip();
followTrip();
setInterval(renderTrip, 10_000);
setInterval(() => { if (!document.hidden) followTrip(); }, REFRESH_MS);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { renderTrip(); followTrip(); } });

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
