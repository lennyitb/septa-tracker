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
const sameLegs = (a, b) => a.legs.length === b.legs.length && a.legs.every((l, i) => l.trip === b.legs[i]?.trip);
const altFrom = (trip) => trip.legs.findIndex((l, i) => l.trip !== trip.alt?.legs[i]?.trip);

async function followTrip(miss) {
  const mine = pinned;
  if (!mine || now() > mine.trip.arrive + 5 * 60_000) return;
  const legs = mine.trip.legs.map((l) => ({ trip: l.trip, route: l.route, leave: l.leave, arrive: l.arrive, live: l.live, held: l.held, dest: l.dest, walk: l.walk.min, run: l.walk.run }));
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
  const text = broken ? `Couldn’t find another ${theRoute(broken).replace(/^the /, '')} for this. Other ways are below.`
    : n?.why === 'late' ? `Running late, so your connection is now the ${clock(n.leave)} ${n.route}.`
      : n?.why === 'canceled' ? `That one was canceled. This now uses the ${clock(n.leave)} ${n.route}.`
        : n?.why === 'sooner' ? `You can make a sooner connection now: the ${clock(n.leave)} ${n.route}.`
          : n?.why === 'missed' ? `Moved to the ${clock(n.leave)} ${n.route}.` : null;
  return text && { text, at: now() };
}

function swapTrip(trip) {
  setTrip({ ...pinned, trip, options: [pinned.trip, ...pinned.options].filter((o) => !sameTrip(o, trip)), note: null });
  tripEl.querySelector('.go-sheet')?.scrollTo(0, 0);
  followTrip();
}
// Move a connection to the departure after (or before) the one it uses. The
// server sends both along with the trip, so this works without signal too.
function moveTrip({ leg, dir, trip }) {
  const back = { leg, dir: dir === 'later' ? 'earlier' : 'later', trip: { ...pinned.trip, moves: null, alt: null, swap: null } };
  setTrip({ ...pinned, trip: { ...trip, moves: [back] }, note: null });
  followTrip();
}
const madeAlt = () => swapTrip({ ...pinned.trip, legs: pinned.trip.alt.legs, arrive: pinned.trip.alt.arrive, score: null, alt: null, swap: null });

// ---- steps ---------------------------------------------------------------

const placeName = { home: 'home', temple: 'school', center: 'Center City', haddonfield: 'your destination' };
const tripName = { home: 'Trip home', temple: 'Trip to school', center: 'Trip to Center City', haddonfield: 'Trip to Haddonfield' };
const theRoute = (l) => (l.routeLabel === 'PATCO' ? 'PATCO' : l.routeLabel === 'OWL' ? 'the Owl bus' : `the ${l.route}`);
const about = (l, t) => (l.approx ? '~' : '') + clock(t);
const inMins = (t) => (mins(t) < 1 ? 'now' : mins(t) >= 60 ? `at ${clock(t)}` : `in ${mins(t)} min`);

const legBadge = (l) => routeBadge(l.routeLabel === 'OWL' ? 'OWL' : l.route, l.color);
// Stations are signed for the line (B), whichever train is next; only the
// train itself is a B1 or B2.
const stopBadge = (l) => (isB(l) ? routeBadge('B', l.color) : legBadge(l));
const goTo = (l) => ['Go to ', stopBadge(l), ' ', l.board];
// Minutes left to stand around once the walk is taken off.
const slack = (l, walkMin) => mins(l.leave) - walkMin;

// "in 9 min · 8:12p"
const countdown = (l) => (mins(l.leave) >= 60 ? `at ${about(l, l.leave)}` : `${inMins(l.leave)} · ${about(l, l.leave)}`);
const isB = (l) => /^B[12]$/.test(l.route);
// On the 43 to the B, it's the B that matters: when that leaves.
function nextB(trip, i) {
  const b = trip.legs[i + 1];
  return trip.legs[i].route === '43' && b && isB(b) ? [legBadge(b), ` leaves ${countdown(b)}`] : null;
}

// One entry per step. `until` is when it's over; `now` is the headline while
// it's the current one, with `when` and `more` in smaller lines under that.
function stepsOf(trip, to) {
  const out = [];
  trip.legs.forEach((l, i) => {
    const w = l.walk, before = trip.legs[i - 1];
    const walkMin = w.run ? w.runMin : w.min;
    const there = !before || now() >= before.arrive; // on foot (or about to be) for this one
    const spare = there ? Math.max(0, slack(l, walkMin)) : Math.max(0, Math.round((l.leave - before.arrive) / 60_000) - walkMin);
    out.push({
      of: i, until: l.leave, label: goTo(l), sub: before ? w.note : l.usualBoard && `Detour stop, usually ${l.usualBoard}`,
      times: [[icon(w.run ? 'run' : 'walk'), `${walkMin} min`], ...(now() < l.leave ? [[icon('wait'), `${spare} min`]] : [])],
      now: goTo(l),
      when: `Leaves ${countdown(l)}${w.run ? ', if you run' : ''}`,
      more: nextB(trip, i) || (spare > 0 && walkMin > 0 ? `${spare} min wait less walking time` : null),
    });
    out.push({ of: i, leg: i, until: l.leave, label: [legBadge(l), ' leaves'], sub: [`${l.label} to ${l.dest || l.towards}`, l.live && ' · live'], live: l.live, times: about(l, l.leave) });
    out.push({ of: i, until: l.arrive, label: `Get off at ${l.off}`, sub: l.usualOff && `Detour stop, usually ${l.usualOff}`, times: about(l, l.arrive), now: [legBadge(l), ` Get off at ${l.off}`], when: `${about(l, l.arrive)}${mins(l.arrive) < 60 ? `, ${inMins(l.arrive)}` : ''}`, more: nextB(trip, i) });
  });
  if (trip.end.min) {
    const where = to === 'home' ? 'Go home' : `Go to ${placeName[to]}`;
    out.push({ until: trip.arrive, label: where, times: [[icon('walk'), `${trip.end.min} min`], clock(trip.arrive)], now: where, when: `There ${inMins(trip.arrive)}` });
  }
  return out;
}

// The current step in a line, with its timing under it.
function headline(p) {
  const step = stepsOf(p.trip, p.to).find((s) => s.until > now());
  return step ? { now: step.now, when: step.when, more: step.more } : { now: 'You should be there', when: null };
}

// Lower is better: arrival time plus something for the walking (trips.js).
const score = (o) => o.score ?? o.arrive;
const footMin = (l) => (l.walk.run ? l.walk.runMin : l.walk.min);
const outTheDoor = (o) => o.legs[0].leave - footMin(o.legs[0]) * 60_000;
// The best of the ways that don't start with a run.
const bestWay = (list) => list.filter((o) => !o.legs[0].walk.run).sort((a, b) => score(a) - score(b) || outTheDoor(b) - outTheDoor(a))[0];

// Whether the pinned trip is the best way, or is beaten by one that doesn't
// even leave earlier. Choosing to leave later is not worth a remark.
function verdict(p) {
  const best = bestWay([p.trip, ...p.options]);
  if (!best || p.trip.legs.some((l) => l.held) || p.options.length === 0 || now() >= p.trip.arrive) return null;
  if (best === p.trip) return h('span', { class: 'go-best' }, 'Best way');
  const by = Math.round((p.trip.arrive - best.arrive) / 60_000);
  if (by < 1 || outTheDoor(best) < outTheDoor(p.trip)) return null;
  return h('span', { class: 'go-slower' }, chips(best.legs), ` is ${by} min sooner`);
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
      const moves = l && now() < l.leave ? (trip.moves || []).filter((m) => m.leg === s.leg && m.trip.legs[m.leg].leave > now()) : [];
      const canMiss = l && !moves.length && now() > l.leave - 2 * 60_000 && now() < Math.min(l.arrive, l.leave + 10 * 60_000);
      const canMake = l && s.leg === j && now() > trip.legs[j - 1].arrive - 60_000 && now() < l.leave;
      // The second column starts where the two part ways, and names the train
      // when it's a different one (a B1 instead of the B2).
      let altTimes = altSteps && (s.of == null || s.of >= j) ? altSteps[i]?.times : null;
      if (altTimes && l && trip.alt.legs[s.leg].route !== l.route) altTimes = [altTimes, legBadge(trip.alt.legs[s.leg])];
      return h('li', { class: 'xfer-line' + (altSteps ? ' two' : '') + (Array.isArray(s.times) || Array.isArray(altTimes) ? ' tall' : '') + (current < 0 || i < current ? ' done' : i === current ? ' current' : ''), 'aria-current': i === current ? 'step' : null },
        h('div', null, s.label, s.sub && h('div', { class: 'xfer-sub' }, s.live && h('span', { class: 'live-dot' }), s.sub),
          (canMiss || canMake || moves.length > 0) && h('div', { class: 'go-fix' },
            canMake && h('button', { onclick: madeAlt }, `I made the ${clock(trip.alt.legs[j].leave)}`),
            moves.map((m) => {
              const d = m.trip.legs[m.leg];
              return h('button', { onclick: () => moveTrip(m) }, m.dir === 'later' ? 'Later ' : 'Earlier ', d.route !== l.route && [legBadge(d), ' '], about(d, d.leave));
            }),
            canMiss && h('button', { onclick: () => followTrip(s.leg) }, 'Missed it, find the next'))),
        h('div', { class: 'xfer-times' }, col(s.times, 'plan'), altSteps && (altTimes ? col(altTimes, 'alt') : h('div', { class: 'alt' }))));
    })));
}

// ---- rendering -----------------------------------------------------------

// Yellow minimizes, red closes.
const dot = (kind, label, onclick) => h('button', { class: `go-dot ${kind}`, 'aria-label': label, onclick }, h('span'));
const chips = (legs) => h('span', { class: 'go-chips' }, legs.map(legBadge));

const sameTrip = (a, b) => a.option === b.option && sameLegs(a, b);

function renderOption(o, best) {
  const first = o.legs[0], mine = o === pinned.trip, gone = first.leave <= now();
  return h('button', { class: 'go-way' + (mine ? ' mine' : ''), 'aria-current': mine ? 'true' : null, onclick: () => { if (!mine) swapTrip(o); } },
    h('span', { class: 'go-way-line' },
      h('span', { class: 'go-way-leave' }, about(first, first.leave)),
      h('span', { class: 'go-way-what' }, chips(o.legs),
        !gone && h('i', null, icon(first.walk.run ? 'run' : 'walk'), first.walk.run ? 'if you run' : `${first.walk.min}m`),
        o === best && h('span', { class: 'go-best' }, 'Best way')),
      h('b', null, clock(o.arrive))),
    h('span', { class: 'go-way-line sub' },
      h('span', { class: 'go-way-leave' }, gone ? '' : inMins(first.leave)),
      h('span', { class: 'go-way-what' }, !gone && first.route === '43' && isB(o.legs[1]) ? `${o.legs[1].route} leaves ${inMins(o.legs[1].leave)}` : first.board),
      h('span', null, `arrive • ${Math.round((o.arrive - outTheDoor(o)) / 60_000)}m duration`)));
}

// Before leaving: everything in the next hour, this trip included, in the
// order it leaves. On the way: other ways to finish.
function renderOptions(p) {
  const head = (text) => h('div', { class: 'go-list-head' }, h('span', { class: 'go-label' }, text), h('button', { onclick: openPicker }, 'New trip'));
  if (now() >= p.trip.arrive) return head('');
  const waiting = p.trip.legs[0].leave > now();
  const others = p.options.filter((o) => !sameTrip(o, p.trip) && (!waiting || o.legs[0].leave > now()));
  if (!others.length) return head('');
  const list = waiting ? [p.trip, ...others].sort((a, b) => a.legs[0].leave - b.legs[0].leave || a.arrive - b.arrive) : others;
  const best = bestWay([p.trip, ...others]);
  const title = !waiting ? 'Other ways' : list.some((o) => mins(o.legs[0].leave) > 60) ? 'Next departures' : 'Leaving in the next hour';
  return [head(title), list.map((o) => renderOption(o, best))];
}

// The 43 or the walk, side by side, for the same B train. Tap one to use it.
function swapWays(p) {
  const { swap } = p.trip;
  if (!swap) return null;
  const ride43 = (t) => t.legs.find((l) => l.route === '43');
  const bus = ride43(p.trip) ? p.trip : swap.trip, foot = bus === p.trip ? swap.trip : p.trip;
  const l43 = ride43(bus), to = swap.kind === 'to';
  const b = to ? foot.legs[0] : foot.legs[foot.legs.length - 1];
  return l43.leave <= now() || (to && b.leave <= now()) ? null : { bus, foot, l43, b, to };
}

function renderSwap(p) {
  const ways = swapWays(p);
  if (!ways) return null;
  const { bus, foot, l43, b, to } = ways;
  const pick = (t) => { if (t !== p.trip) swapTrip({ ...t, swap: { ...p.trip.swap, trip: { ...p.trip, swap: null, alt: null } } }); };
  const row = (t, lead, title, sub, time, note, off) => h('button', { class: 'go-swap-row' + (t === p.trip ? ' mine' : ''), 'aria-pressed': String(t === p.trip), disabled: off ? '' : null, onclick: () => pick(t) },
    h('span', { class: 'go-swap-lead' }, lead),
    h('span', { class: 'go-swap-what' }, title, sub && h('small', null, sub)),
    h('span', { class: 'go-swap-time' }, time, h('small', null, note)));
  const rideMin = Math.max(1, Math.round((l43.arrive - l43.leave) / 60_000));
  const box = (title, ...rows) => h('div', { class: 'go-swap' }, h('div', { class: 'go-label' }, title, ' ', routeBadge('B', b.color)), rows);
  if (!to) {
    const wait = Math.max(0, Math.round((l43.leave - Math.max(b.arrive, now())) / 60_000));
    return box('Home from the',
      row(foot, icon('walk'), `${foot.end.min} min walk`, null, clock(foot.arrive), 'home'),
      row(bus, legBadge(l43), `${wait} min wait · leaves ${about(l43, l43.leave)}`, `${Math.max(1, Math.round((bus.arrive - l43.leave) / 60_000))} minute journey`, clock(bus.arrive), 'home'));
  }
  // Both rows in the same terms: the wait once walking is taken off, and the
  // latest time out the door.
  const door = (l, walkMin) => [slack(l, walkMin), clock(l.leave - walkMin * 60_000)];
  const walk = foot.legs[0].walk.min, walk43 = l43.walk.min;
  const [spare, by] = door(b, walk), [spare43, by43] = door(l43, walk43);
  return box('Getting to the',
    row(foot, icon('walk'), `${walk} min walk`, spare < 0 ? 'misses this train' : `${spare} min wait less walking time`, by, 'leave by', spare < 0 && foot !== p.trip),
    row(bus, legBadge(l43), `${walk43} min walk, ${rideMin} min ride`, `${Math.max(0, spare43)} min wait less walking time`, by43, 'leave by'));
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
    h('div', { class: 'go-head' }, h('h3', null, 'Where are you going?'), dot('red', 'Close', close)),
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
  const head = headline(p);
  return sheet('Your trip', small,
    h('div', { class: 'go-head' },
      h('div', null, h('h3', null, tripName[p.to]), h('div', { class: 'go-arrive' }, 'Arrive ', h('b', null, clock(p.trip.arrive)))),
      dot('yellow', 'Minimize', small),
      dot('red', 'End trip', () => setTrip(null))),
    h('div', { class: 'go-route' }, chips(p.trip.legs), verdict(p)),
    h('div', { class: 'go-now' }, h('b', null, head.now), head.when && h('span', null, head.when), head.more && !(typeof head.more === 'string' && swapWays(p)?.to) && h('span', null, head.more)),
    renderSwap(p),
    p.note && now() - p.note.at < NOTE_MS && h('p', { class: 'go-note', role: 'status' }, p.note.text),
    renderSteps(p),
    age > 90_000 && now() < p.trip.arrive && h('p', { class: 'go-status' }, `No signal. Times are from ${clock(p.at + skew)}.`),
    renderOptions(p));
}

function renderBar() {
  if (!pinned) return h('button', { class: 'go-button', onclick: openPicker }, 'Go');
  const head = headline(pinned);
  const nextUp = Array.isArray(head.more) ? head.more : null; // the B, while heading for the 43
  return h('div', { class: 'go-bar' },
    h('button', { class: 'go-bar-main', 'aria-label': 'Open your trip', onclick: () => { setTrip({ ...pinned, small: false }); followTrip(); } },
      h('b', null, head.now), h('span', null, head.when || tripName[pinned.to]), nextUp && h('span', null, nextUp)),
    dot('red', 'End trip', () => setTrip(null)));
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
