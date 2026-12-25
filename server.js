// SEPTA commute board: a tiny zero-dependency Node server.
//
// Data sources (all public, no API key):
//  - GTFS-realtime TripUpdates for buses/trolleys: predicted times at every
//    remaining stop of every active trip.
//    https://www3.septa.org/gtfsrt/septa-pa-us/Trip/rtTripUpdates.pb
//  - BusSchedules JSON API: the next scheduled departures at a stop, with
//    trip ids that match the realtime feed. Used for trips that are not
//    running yet, and for the Broad Street Line, which has no realtime feed.
//    https://www3.septa.org/api/BusSchedules/index.php?req1=<stop>&req2=<route>&req6=<n>

const http = require('http');
const fs = require('fs');
const path = require('path');
const { services, sections, commuteWatch, crossStreets, avenues, SERVICE_NAMES, patcoPlan, fromPatcoPlan, places, boardAt, firstWalk, tripOptions } = require('./config');
const patco = require('./patco');
const { createTrips, effort } = require('./trips');

const PORT = Number(process.env.PORT) || 8080;
const TZ = 'America/New_York';
const RT_URL = 'https://www3.septa.org/gtfsrt/septa-pa-us/Trip/rtTripUpdates.pb';
const SCHED_URL = 'https://www3.septa.org/api/BusSchedules/index.php';
const ALERTS_URL = 'https://www3.septa.org/api/v2/alerts/';
const RT_TTL = 20_000;
const SCHED_TTL = 60_000;
const ALERTS_TTL = 120_000;
// The B counts as closed when no B1 train is due within this long.
const B_CLOSED_GAP_MS = 40 * 60_000;
// While it's closed, other rows show only if something leaves within this long.
const NIGHT_WINDOW_MS = 60 * 60_000;

// ---------------------------------------------------------------- protobuf
// Minimal protobuf reader, enough for GTFS-realtime TripUpdates.

function readFields(buf, start = 0, end = buf.length) {
  const out = {};
  let p = start;
  const varint = () => {
    let v = 0, mul = 1, b;
    do { b = buf[p++]; v += (b & 0x7f) * mul; mul *= 128; } while (b & 0x80);
    return v;
  };
  while (p < end) {
    const key = varint();
    const field = Math.floor(key / 8), wire = key & 7;
    let val;
    if (wire === 0) val = varint();
    else if (wire === 2) { const len = varint(); val = [p, p + len]; p += len; }
    else if (wire === 1) { val = null; p += 8; }
    else if (wire === 5) { val = null; p += 4; }
    else throw new Error('unsupported wire type ' + wire);
    (out[field] ||= []).push(val);
  }
  return out;
}
const str = (buf, r) => (r ? buf.toString('utf8', r[0], r[1]) : undefined);
const sub = (buf, r) => (r ? readFields(buf, r[0], r[1]) : {});
const int64 = (v) => (v >= 2 ** 63 ? v - 2 ** 64 : v); // int64 is two's complement on the wire

function parseTripUpdates(buf) {
  const msg = readFields(buf);
  const header = sub(buf, msg[1]?.[0]);
  const trips = new Map();
  for (const er of msg[2] || []) {
    const ent = sub(buf, er);
    if (!ent[3]) continue;
    const tu = sub(buf, ent[3][0]);
    const td = sub(buf, tu[1]?.[0]);
    const tripId = str(buf, td[1]?.[0]);
    if (!tripId) continue;
    const veh = sub(buf, tu[3]?.[0]);
    const stops = new Map();
    for (const sr of tu[2] || []) {
      const s = sub(buf, sr);
      if ((s[5]?.[0] || 0) === 1) continue; // SKIPPED
      const stopId = str(buf, s[4]?.[0]);
      const arr = sub(buf, s[2]?.[0]);
      const dep = sub(buf, s[3]?.[0]);
      const t = int64(dep[2]?.[0] || 0) || int64(arr[2]?.[0] || 0);
      if (stopId && t) stops.set(stopId, t * 1000);
    }
    trips.set(tripId, {
      tripId,
      route: str(buf, td[5]?.[0]),
      canceled: (td[4]?.[0] || 0) === 3,
      vehicle: str(buf, veh[2]?.[0]) || str(buf, veh[1]?.[0]),
      stops,
    });
  }
  return { timestamp: (header[3]?.[0] || 0) * 1000, trips };
}

// ---------------------------------------------------------------- fetching

async function fetchWithTimeout(url, ms = 10_000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { 'User-Agent': 'septa-commute-board/1.0' } });
    if (!res.ok) throw new Error(`${res.status} from ${url}`);
    return res;
  } finally { clearTimeout(timer); }
}

// Cache with in-flight de-duplication; serves the last good value on error.
const cache = new Map();
async function cached(key, ttl, load) {
  const now = Date.now();
  let e = cache.get(key);
  if (e && e.value !== undefined && now - e.at < ttl) return e.value;
  if (e?.pending) return e.pending;
  e ||= {};
  cache.set(key, e);
  e.pending = load().then(
    (value) => { e.value = value; e.at = Date.now(); e.pending = null; return value; },
    (err) => {
      e.pending = null;
      console.error(new Date().toISOString(), key, err.message);
      if (e.value !== undefined) return e.value;
      throw err;
    });
  return e.pending;
}

const getRealtime = () => cached('rt', RT_TTL, async () => {
  const res = await fetchWithTimeout(RT_URL);
  return parseTripUpdates(Buffer.from(await res.arrayBuffer()));
});

// Wall-clock time in Philadelphia -> epoch ms.
const tzFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
});
function tzOffset(ts) {
  const p = Object.fromEntries(tzFmt.formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ts;
}
function localToEpoch(y, mo, d, h, mi, sec = 0) {
  const guess = Date.UTC(y, mo - 1, d, h, mi, sec);
  let ts = guess - tzOffset(guess);
  ts = guess - tzOffset(ts);
  return ts;
}
// "12/18/26 06:50 pm"
function parseSeptaDate(s) {
  const m = /^(\d+)\/(\d+)\/(\d+)\s+(\d+):(\d+)\s*([ap])m$/i.exec((s || '').trim());
  if (!m) return null;
  let h = +m[4] % 12;
  if (m[6].toLowerCase() === 'p') h += 12;
  return localToEpoch(2000 + +m[3], +m[1], +m[2], h, +m[5]);
}

function getSchedule(stopId, route, n = 8) {
  return cached(`s:${stopId}:${route}:${n}`, SCHED_TTL, async () => {
    const url = `${SCHED_URL}?req1=${encodeURIComponent(stopId)}&req2=${encodeURIComponent(route)}&req6=${n}`;
    const data = await (await fetchWithTimeout(url)).json();
    const list = Array.isArray(data) ? [] : (data[route] || []);
    return list
      .map((x) => ({ trip: String(x.trip_id), route, t: parseSeptaDate(x.DateCalender), dest: x.DirectionDesc }))
      .filter((x) => x.t);
  });
}

// ---------------------------------------------------------------- alerts
// SEPTA's v2 alerts API returns alerts, advisories and detours for every
// mode, each tagged with the route ids it applies to. Times are Philly local.

// "2026-12-18 18:07:00.000"
function parseAlertTime(s) {
  const m = /^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)(?::(\d\d))?/.exec(s || '');
  return m ? localToEpoch(+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] || 0)) : null;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…' };
function htmlToText(html) {
  return (html || '')
    .replace(/<\s*(br|\/p|\/li|\/h\d|\/div)[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
      if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1));
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
}

// Compile the "near her stops" word lists once.
const watch = Object.fromEntries(Object.entries(commuteWatch).map(([route, w]) => [route, {
  near: new RegExp(`\\b(${w.near.join('|')})\\b`, 'i'),
  disruptive: new Set(w.disruptive),
}]));

// ---- detour headlines
// SEPTA detour text reads like "24/7 until 11:59pm, on 12/31/26, SB via 17th,
// Left on Diamond, Right on Broad, Right on Fairmount, Reg Rte". Pull out the
// direction, the street the bus leaves, where it turns off, and the streets it
// uses instead; then check that against each service's stops to say whether
// the stop on the page is skipped.
const DIR_WORD = { NB: 'Northbound', SB: 'Southbound', EB: 'Eastbound', WB: 'Westbound' };
const DAILY = new Set(sections.flatMap((sec) => sec.groups[0].services));
const cleanStreet = (x) => x.replace(/\b(St|Street|Ave?|Avenue|Blvd)\b\.?/gi, '').replace(/\s+/g, ' ').trim();
const listJoin = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

function parseDetour(text) {
  const m = /\b(NB|SB|EB|WB)\s+via\s+([^,]+),((?:\s*(?:Left|Right)\s+on\s+[^,]+,?)+)/i.exec(text || '');
  if (!m) return null;
  const turns = [...m[3].matchAll(/(?:Left|Right)\s+on\s+([^,]+)/gi)].map((x) => cleanStreet(x[1])).filter(Boolean);
  if (!turns.length) return null;
  return { dir: DIR_WORD[m[1].toUpperCase()], from: cleanStreet(m[2]), at: turns[0], via: turns.slice(1) };
}

const norm = (x) => x.toLowerCase().replace(/\./g, '').replace(/\bmount\b/, 'mt').replace(/\s+/g, ' ').trim();
const gridIdx = (street) => crossStreets.findIndex((c) => norm(c) === norm(street));
const isAvenue = (street) => avenues.some((x) => norm(x) === norm(street));
const blocks = (n) => `${n} block${n === 1 ? '' : 's'}`;

// For a service whose stop the detour skips: where to catch the bus instead,
// and how far the turns are from the usual stop, in blocks.
function explainSkip(d, svc) {
  const anchorName = svc.window.find(([sid]) => sid === svc.anchor)[1];
  const cross = anchorName.split('&')[1]?.trim();
  const iStop = cross ? gridIdx(cross) : -1;
  const iTurn = gridIdx(d.at);
  const [parallel, back] = d.via;
  const iBack = back ? gridIdx(back) : -1;
  if (iStop < 0 || iTurn < 0 || !parallel || !isAvenue(parallel)) return null;
  const southbound = d.dir === 'Southbound';
  const before = southbound ? 'north' : 'south';
  const after = southbound ? 'south' : 'north';
  const turn = `turns off ${d.from} at ${d.at}, ${blocks(Math.abs(iStop - iTurn))} ${before} of ${cross}`;
  const passes = iBack >= 0 && (southbound ? iTurn < iStop && iStop < iBack : iTurn > iStop && iStop > iBack);
  if (!passes) return { pickup: null, reroute: null, detail: `It ${turn}.` };
  return {
    pickup: `${parallel} & ${cross}`,
    reroute: { from: d.from, at: d.at, parallel, back, southbound },
    detail: `It ${turn}, then runs down ${parallel} until ${back}, ${blocks(Math.abs(iBack - iStop))} ${after} of ${cross}.`.replace('runs down', southbound ? 'runs down' : 'runs up'),
  };
}

function detourInfo(a) {
  const d = a.type === 'DETOUR' ? parseDetour(a.text) : null;
  if (!d) return null;
  const route = a.routes.map((r) => (r === 'B1' ? 'BSL' : r)).join('/');
  const impacts = {};
  for (const [id, svc] of Object.entries(services)) {
    if (!svc.routes.some((r) => a.routes.includes(r)) || svc.label !== d.dir) continue;
    const anchor = svc.window.findIndex(([sid]) => sid === svc.anchor);
    const leave = svc.window.findIndex(([, name]) => {
      const n = name.toLowerCase();
      return n.includes(d.from.toLowerCase()) && n.includes(d.at.toLowerCase());
    });
    if (leave < 0 || leave > anchor) continue;
    const ex = explainSkip(d, svc);
    impacts[id] = {
      skipped: true,
      pickup: ex?.pickup || null,
      reroute: ex?.reroute || null,
      detail: ex?.detail || null,
      text: ex?.pickup ? `Detour: catch it at ${ex.pickup}` : `Detour: skips this stop (leaves ${d.from} at ${d.at})`,
    };
  }
  const hit = Object.keys(impacts).find((id) => DAILY.has(id)) || Object.keys(impacts)[0];
  const imp = hit && impacts[hit];
  const via = d.via.length ? ` and runs via ${listJoin(d.via)}` : '';
  let headline, detail = null;
  if (imp?.pickup) {
    headline = `${d.dir} ${route}: catch it at ${imp.pickup}, not ${services[hit].stopName}.`;
    detail = imp.detail;
  } else if (imp) {
    headline = `${d.dir} ${route} skips ${services[hit].stopName}.`;
    detail = imp.detail || `It turns off ${d.from} at ${d.at}${via}.`;
  } else {
    headline = `${d.dir} ${route} detoured off ${d.from} at ${d.at}${via}.`;
  }
  return { headline, detail, impacts };
}

// While a detour moves a service onto a parallel street, its stops on the page
// move too: 17th & Norris becomes Broad & Norris. SEPTA's predictions still
// follow the regular route, so times there are estimated from the time at the
// same cross street on the regular route plus a couple of minutes for the jog.
const DETOUR_EXTRA_MS = 2 * 60_000;

function detouredStops(svc, rr) {
  const iTurn = gridIdx(rr.at), iBack = gridIdx(rr.back);
  return svc.window.map(([sid, name]) => {
    const cross = name.split('&')[1]?.trim();
    const i = cross ? gridIdx(cross) : -1;
    if (i < 0) return { id: sid, name, moved: false };
    if (i === iTurn) return { id: sid, name, moved: false, note: 'detour turns here' };
    const between = rr.southbound ? iTurn < i && i < iBack : iBack < i && i < iTurn;
    return between ? { id: sid, name: `${rr.parallel} & ${cross}`, moved: true } : { id: sid, name, moved: false };
  });
}

async function reroutes() {
  const list = await alerts().catch(() => []);
  const out = {};
  for (const a of list) for (const [id, imp] of Object.entries(a.impacts)) if (imp.reroute && !out[id]) out[id] = imp.reroute;
  return out;
}

// Why an alert is high priority for the commute, or null.
function priorityReason(a) {
  if (Object.keys(a.impacts || {}).some((id) => DAILY.has(id))) return 'skips her stop';
  for (const r of a.routes) {
    const w = watch[r];
    if (!w) continue;
    if (a.type === 'ALERT' || a.severity === 'SEVERE' || w.disruptive.has(a.effect)) return 'disruption';
    const m = w.near.exec(`${a.title || ''}\n${a.text}`);
    if (m) return `mentions ${m[1]}`;
  }
  return null;
}

const PAGE_ROUTES = new Set(Object.values(services).flatMap((s) => s.routes));
const TYPE_ORDER = { ALERT: 0, DETOUR: 1, ADVISORY: 2 };
const SEVERITY_ORDER = { SEVERE: 0, WARNING: 1 };

const getAllAlerts = () => cached('alerts', ALERTS_TTL, async () => {
  const data = await (await fetchWithTimeout(ALERTS_URL)).json();
  return Array.isArray(data) ? data : [];
});

async function alerts() {
  const now = Date.now();
  const list = await getAllAlerts();
  return list
    .map((a) => ({
      id: String(a.alert_id),
      type: a.type === 'DETOUR' || a.effect === 'DETOUR' ? 'DETOUR' : (a.type || 'ADVISORY'),
      severity: a.severity,
      effect: a.effect,
      routes: (a.routes || []).filter((r) => PAGE_ROUTES.has(r)),
      allRoutes: (a.routes || []).length,
      title: htmlToText(a.subject) || null,
      text: htmlToText(a.message),
      start: parseAlertTime(a.start),
      end: parseAlertTime(a.end),
    }))
    .filter((a) => a.routes.length && (!a.start || a.start <= now) && (!a.end || a.end > now))
    .map((a) => {
      const det = detourInfo(a);
      const b = { ...a, headline: det?.headline || null, headlineDetail: det?.detail || null, impacts: det?.impacts || {} };
      return { ...b, priority: priorityReason(b) };
    })
    .sort((x, y) => (TYPE_ORDER[x.type] ?? 3) - (TYPE_ORDER[y.type] ?? 3)
      || (SEVERITY_ORDER[x.severity] ?? 2) - (SEVERITY_ORDER[y.severity] ?? 2)
      || (y.start || 0) - (x.start || 0));
}

// ---------------------------------------------------------------- logic

// Next departures at a service's anchor stop, merging realtime + schedule.
const localMidnight = (y, m, d) => localToEpoch(y, m, d, 0, 0);
const clockText = (t) => new Date(t).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).replace(/\s?([AP])M/, (_, a) => a.toLowerCase());

// `ask` is how many scheduled trips to request per route.
async function departures(svc, limit = 4, ask = 8) {
  if (svc.source === 'patco') return patco.departuresAt(svc.anchor, svc.dir, localMidnight, limit);
  const now = Date.now();
  const [rt, ...scheds] = await Promise.all([
    svc.mode === 'subway' ? null : getRealtime().catch(() => null),
    ...svc.routes.map((r) => getSchedule(svc.anchor, r, ask).catch(() => [])),
  ]);
  const out = [];
  if (rt) {
    for (const trip of rt.trips.values()) {
      if (!svc.routes.includes(trip.route) || trip.canceled) continue;
      const t = trip.stops.get(svc.anchor);
      if (t) out.push({ trip: trip.tripId, route: trip.route, t, live: true, vehicle: trip.vehicle });
    }
  }
  const dest = {};
  for (const list of scheds) {
    for (const s of list) {
      dest[s.trip] = s.dest;
      // A tracked trip in the realtime feed is either already counted or has
      // passed this stop, and a canceled one isn't coming: in those cases the
      // schedule is moot. Trips listed with no predictions yet keep it.
      const rtTrip = rt?.trips.get(s.trip);
      if (rtTrip && (rtTrip.canceled || rtTrip.stops.size)) continue;
      out.push({ trip: s.trip, route: s.route, t: s.t, live: false });
    }
  }
  for (const d of out) {
    if (dest[d.trip]) d.dest = dest[d.trip];
  }
  const upcoming = out.filter((d) => d.t > now - 30_000).sort((a, b) => a.t - b.t);
  for (const d of upcoming) if (SERVICE_NAMES[d.route]) d.service = SERVICE_NAMES[d.route];
  // Split services (local + express) keep the next few of each route.
  if (svc.split) return svc.routes.flatMap((r) => upcoming.filter((d) => d.route === r).slice(0, limit)).sort((a, b) => a.t - b.t);
  return upcoming.slice(0, limit);
}

// ---- best way to PATCO from home
// For the next few 2 and B departures from home: when each reaches its
// Center City transfer stop, plus the walk, and which PATCO train that makes.
// The best is the one that makes the earliest train, leaving as late as
// possible; the other mode's best is shown beside it.
async function timeAtStop(svc, dep, stopId, rt, ask = 12) {
  if (dep.live) return rt?.trips.get(dep.trip)?.stops.get(stopId) ?? null;
  const sid = routeStopId(svc, dep.route, stopId);
  if (!sid) return null;
  const list = await getSchedule(sid, dep.route, ask).catch(() => []);
  return list.find((x) => x.trip === dep.trip)?.t ?? null;
}

// Hurrying (running the block, taking stairs fast) roughly halves a walk.
const runMin = (walkMin) => Math.min(walkMin, Math.max(2, Math.ceil(walkMin / 2)));

async function planPatco() {
  const now = Date.now();
  const rt = await getRealtime().catch(() => null);
  const trainsAt = {};
  for (const o of patcoPlan.options) trainsAt[o.patcoStop] ||= await patco.departuresAt(o.patcoStop, patcoPlan.dir, localMidnight, 40);
  const options = [];
  for (const o of patcoPlan.options) {
    const trains = trainsAt[o.patcoStop];
    const svc = services[o.service];
    const deps = (await departures(svc, 4)).filter((d) => d.t >= now - 30_000);
    for (const d of deps) {
      const arrive = await timeAtStop(svc, d, o.transferStop, rt);
      if (!arrive) continue;
      const ready = arrive + o.walkMin * 60_000;
      const train = trains.find((t) => t.t >= ready);
      if (!train) continue;
      const run = runMin(o.walkMin);
      const runTrain = trains.filter((t) => t.t >= arrive + run * 60_000 && t.t < ready).pop();
      options.push({
        service: o.service, route: d.route, routeLabel: svc.routeLabel || d.route, color: svc.color,
        serviceName: d.service || null, leave: d.t, live: d.live, approx: !!d.approx,
        transferName: o.transferName, arrive, patco: train.t, walkMin: o.walkMin, walk: o.walk,
        station: patco.stopName(o.patcoStop),
        hf: patco.timeAt(train, patcoPlan.destStop),
        alt: runTrain ? { runMin: run, patco: runTrain.t, hf: patco.timeAt(runTrain, patcoPlan.destStop) } : null,
        compare: patco.timeAt(train, patcoPlan.compareStop) ?? train.t,
      });
    }
  }
  // Same ranking as the Go trips: walking counts against a way.
  const walk = (o) => (firstWalk[o.service] || 0) + o.walkMin;
  const start = (o) => o.leave - (firstWalk[o.service] || 0) * 60_000;
  const better = (a, b) => effort(a.compare, walk(a)) - effort(b.compare, walk(b)) || start(b) - start(a);
  const bestOf = (list) => list.slice().sort(better)[0] || null;
  const best = bestOf(options);
  const others = patcoPlan.options.map((o) => o.service).filter((id) => id !== best?.service)
    .map((id) => bestOf(options.filter((x) => x.service === id))).filter(Boolean);
  return { best, others };
}

// Off the next westbound PATCO from Haddonfield: which of the 2, the B or the
// 33 gets home first, counting the walk from the stop to the door.
async function planFromPatco() {
  const now = Date.now();
  const rt = await getRealtime().catch(() => null);
  // The next westbound train still due at the end of its route, whether or
  // not it has left Haddonfield yet; each option gets off at its own Center
  // City station.
  const [train] = await patco.departuresAt(fromPatcoPlan.endStop, fromPatcoPlan.dir, localMidnight, 1);
  if (!train) return null;
  const board = patco.timeAt(train, fromPatcoPlan.originStop);
  const options = [];
  for (const o of fromPatcoPlan.options) {
    const svc = services[o.service];
    const off = patco.timeAt(train, o.patcoStop);
    if (!off || off < now - 30_000) continue; // already past this station
    const ready = off + o.walkMin * 60_000;
    const run = runMin(o.walkMin);
    const all = await departures(svc, 6);
    // A departure you only make by running from the train.
    let alt = null;
    const runDep = all.filter((d) => d.t >= off + run * 60_000 && d.t < ready).pop();
    if (runDep) {
      const home = await timeAtStop(svc, runDep, o.homeStop, rt);
      if (home) alt = { runMin: run, leave: runDep.t, home, door: home + o.homeWalkMin * 60_000 };
    }
    const deps = all.filter((d) => d.t >= ready);
    for (const d of deps) {
      const home = await timeAtStop(svc, d, o.homeStop, rt);
      if (!home) continue;
      options.push({
        service: o.service, route: d.route, serviceName: d.service || null, leave: d.t, home, homeName: o.homeName,
        homeWalkMin: o.homeWalkMin, door: home + o.homeWalkMin * 60_000, board,
        off, station: patco.stopName(o.patcoStop), walkMin: o.walkMin, walk: o.walk, boardName: svc.stopName, approx: !!d.approx, alt,
      });
      break;
    }
  }
  const best = options.sort((a, b) => effort(a.door, a.walkMin + a.homeWalkMin) - effort(b.door, b.walkMin + b.homeWalkMin))[0] || null;
  return { train: train.t, best, options };
}

async function board() {
  const ids = Object.keys(services);
  const [alertList, plan, fromPlan, ...results] = await Promise.all([
    alerts().catch(() => null),
    planPatco().catch((e) => { console.error('patco plan', e.message); return null; }),
    planFromPatco().catch((e) => { console.error('from patco plan', e.message); return null; }),
    ...ids.map((id) => departures(services[id]).catch(() => null)),
  ]);
  const deps = Object.fromEntries(ids.map((id, i) => [id, results[i]]));
  const impacts = {};
  for (const a of alertList || []) for (const [id, imp] of Object.entries(a.impacts)) impacts[id] ||= imp.text;
  const rr = {};
  for (const a of alertList || []) for (const [id, imp] of Object.entries(a.impacts)) if (imp.reroute) rr[id] ||= imp.reroute;

  // Overnight, once the B has closed: show the night-only rows (Owl bus, 4/16
  // on Broad) and hide anything else that isn't running. B rows always stay.
  const now = Date.now();
  const soon = (id) => (deps[id] || []).some((d) => d.t < now + NIGHT_WINDOW_MS);
  const isB = (id) => services[id].routes.some((r) => r === 'B1' || r === 'B2');
  const bIds = ids.filter((id) => services[id].routes.includes('B1'));
  const bClosed = bIds.length > 0 && bIds.every((id) => !(deps[id] || []).some((d) => d.route === 'B1' && d.t < now + B_CLOSED_GAP_MS));
  const shown = (id) => (services[id].nightOnly ? bClosed && soon(id) : !bClosed || isB(id) || soon(id));
  return {
    bClosed,
    patcoPlan: plan,
    fromPatcoPlan: fromPlan,
    now: Date.now(),
    alerts: alertList || [],
    alertsError: alertList === null,
    sections: sections.map((sec) => ({
      ...sec,
      groups: sec.groups.map((g) => ({
        title: g.title,
        services: g.services.filter(shown).map((id) => ({
          ...patcoBadge(id, plan, fromPlan), ...publicService(id, shiftForDetour(id, deps[id], rr[id])), impact: rr[id] ? `Detour stop (usually ${services[id].stopName})` : (impacts[id] || null), ...(rr[id] ? { stopName: anchorName(id, rr[id]), usualStop: services[id].stopName } : {}) })),
      })),
    })),
  };
}

// The PATCO transfer badge for a row, plus the details its expanded view shows.
// Transfer time is from stepping off one vehicle to the other one leaving.
function patcoBadge(id, plan, fromPlan) {
  const minsBetween = (a, b) => Math.max(0, Math.round((b - a) / 60_000));
  const b = plan?.best;
  if (b?.service === id) {
    const gap = minsBetween(b.arrive, b.patco);
    return {
      badge: { text: 'Best for PATCO', detail: `${clockText(b.patco)} train · ${gap} min transfer`, tight: b.alt ? `run for ${clockText(b.alt.patco)}` : null },
      transfer: {
        dir: 'to', leave: b.leave, getOff: b.transferName, arrive: b.arrive, approx: b.approx,
        walkMin: b.walkMin, walk: b.walk, station: b.station, train: b.patco, gap, spare: gap - b.walkMin,
        hf: b.hf, destWalkMin: patcoPlan.destWalkMin, dest: b.hf && b.hf + patcoPlan.destWalkMin * 60_000,
        alt: b.alt && {
          runMin: b.alt.runMin, train: b.alt.patco, spare: minsBetween(b.arrive, b.alt.patco) - b.alt.runMin,
          hf: b.alt.hf, dest: b.alt.hf && b.alt.hf + patcoPlan.destWalkMin * 60_000,
        },
      },
    };
  }
  const f = fromPlan?.best;
  if (f?.service === id) {
    const gap = minsBetween(f.off, f.leave);
    return {
      badge: { text: 'Best from PATCO', detail: `${gap} min transfer · home ${clockText(f.door)}`, tight: f.alt ? `run for ${clockText(f.alt.leave)}` : null },
      transfer: {
        dir: 'from', station: f.station, off: f.off, walkMin: f.walkMin, walk: f.walk, boardName: f.boardName,
        leave: f.leave, approx: f.approx, home: f.home, homeName: f.homeName, gap, spare: gap - f.walkMin,
        board: f.board, homeWalkMin: f.homeWalkMin, door: f.door,
        alt: f.alt && { runMin: f.alt.runMin, leave: f.alt.leave, home: f.alt.home, door: f.alt.door, spare: minsBetween(f.off, f.alt.leave) - f.alt.runMin },
      },
    };
  }
  return { badge: null };
}

function anchorName(id, rr) {
  const svc = services[id];
  return detouredStops(svc, rr).find((x) => x.id === svc.anchor).name;
}

// Departures at a stop the detour moved: shift the estimate and mark it.
function shiftForDetour(id, deps, rr) {
  if (!deps || !rr) return deps;
  const svc = services[id];
  if (!detouredStops(svc, rr).find((x) => x.id === svc.anchor).moved) return deps;
  return deps.map((d) => ({ ...d, t: d.t + DETOUR_EXTRA_MS, approx: true }));
}

function publicService(id, deps) {
  const s = services[id];
  return {
    id, routes: s.routes, split: !!s.split, routeLabel: s.routeLabel || s.routes.join('/'), mode: s.mode, color: s.color,
    label: s.label, towards: s.towards, stopName: s.stopName,
    error: deps === null,
    deps: deps || [],
  };
}

// Times at the stops around the anchor for the next few trips.
// The id a route uses for a window stop; null when that route skips it.
function routeStopId(svc, route, sid) {
  const map = svc.routeStops?.[route];
  return map ? (map[sid] ?? null) : sid;
}

async function detail(id) {
  const svc = services[id];
  if (!svc) return null;
  const rr = (await reroutes())[id] || null;
  const stopList = rr ? detouredStops(svc, rr) : svc.window.map(([sid, name]) => ({ id: sid, name, moved: false }));
  const deps = (await departures(svc, 3)).slice(0, 3);
  const rt = deps.some((d) => d.live) ? await getRealtime().catch(() => null) : null;
  const anchorIdx = svc.window.findIndex(([sid]) => sid === svc.anchor);
  const needSched = svc.source !== 'patco' && deps.some((d) => !d.live);
  const schedAt = {};
  if (needSched) {
    await Promise.all(svc.window.flatMap(([sid]) => svc.routes.map(async (r) => {
      const rsid = routeStopId(svc, r, sid);
      if (!rsid) return;
      const list = await getSchedule(rsid, r, 10).catch(() => []);
      for (const s of list) (schedAt[sid] ||= {})[s.trip] = s.t;
    })));
  }
  const trips = deps.map((d) => {
    if (svc.source === 'patco') {
      const times = svc.window.map(([sid], i) => patco.timeAt(d, sid) ?? (i < anchorIdx ? 'passed' : null));
      return { trip: d.trip, route: d.route, service: null, live: false, dest: d.dest, times };
    }
    const times = svc.window.map(([sid], i) => {
      if (!routeStopId(svc, d.route, sid)) return 'skip';
      let t = null;
      if (d.live) t = rt?.trips.get(d.trip)?.stops.get(sid) ?? null;
      else t = schedAt[sid]?.[d.trip] ?? null;
      if (t === null && i < anchorIdx) return 'passed';
      return t !== null && stopList[i].moved ? t + DETOUR_EXTRA_MS : t;
    });
    return { trip: d.trip, route: d.route, service: d.service || null, live: d.live, dest: d.dest, vehicle: d.vehicle, times };
  });
  return {
    now: Date.now(),
    service: publicService(id, shiftForDetour(id, deps, rr)),
    detour: rr ? `Detour: ${rr.parallel} stops replace ${rr.from} between ${rr.at} and ${rr.back}. SEPTA's predictions follow the regular route, so times marked ~ are estimates.` : null,
    stops: stopList.map((x) => ({ id: x.id, name: x.name, note: x.note || null, approx: x.moved, anchor: x.id === svc.anchor })),
    trips,
  };
}

// ---- Go: door-to-door trips (trips.js)

// No B1 train due soon in either direction at Spring Garden.
async function bClosedNow() {
  const lists = await Promise.all(['school-bsl-nb', 'school-bsl-sb'].map((id) => departures(services[id]).catch(() => [])));
  const by = Date.now() + B_CLOSED_GAP_MS;
  return !lists.flat().some((d) => d.route === 'B1' && d.t < by);
}

const trips = createTrips({
  services, tripOptions, firstWalk, runMin, routeStopId, detouredStops, detourExtraMs: DETOUR_EXTRA_MS,
  departures, timeAtStop, reroutes, bClosedNow, patco, localMidnight,
  realtime: () => getRealtime().catch(() => null),
});

// ---------------------------------------------------------------- http

const PUBLIC = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/healthz') return sendJson(res, 200, { ok: true });
    if (url.pathname === '/api/board') return sendJson(res, 200, await board());
    if (url.pathname === '/api/detail') {
      const d = await detail(url.searchParams.get('id'));
      return d ? sendJson(res, 200, d) : sendJson(res, 404, { error: 'unknown service' });
    }
    if (url.pathname === '/api/places') return sendJson(res, 200, { places, boardAt, ways: trips.firstServices() });
    if (url.pathname === '/api/trip') {
      const q = trips.parseQuery(url.searchParams);
      return q ? sendJson(res, 200, q.follow ? await trips.follow(q) : await trips.plan(q)) : sendJson(res, 400, { error: 'bad trip' });
    }
    let file = url.pathname === '/' ? '/index.html' : url.pathname;
    file = path.normalize(file).replace(/^(\.\.[/\\])+/, '');
    const full = path.join(PUBLIC, file);
    if (!full.startsWith(PUBLIC + path.sep)) return sendJson(res, 404, { error: 'not found' });
    fs.readFile(full, (err, data) => {
      if (err) return sendJson(res, 404, { error: 'not found' });
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(full)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      res.end(data);
    });
  } catch (err) {
    console.error(err);
    sendJson(res, 502, { error: 'upstream error' });
  }
});

if (require.main === module) {
  server.listen(PORT, () => console.log(`listening on :${PORT}`));
}

module.exports = { planFromPatco, planPatco, parseTripUpdates, parseSeptaDate, departures, detail, board, alerts, htmlToText };
