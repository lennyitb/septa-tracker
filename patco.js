// PATCO schedule from its published GTFS (PATCO has no realtime feed).
// The zip is small (~80 KB); it is fetched at startup and once a day, and
// read with a tiny zip reader so the app keeps zero dependencies.

const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

const GTFS_URL = 'https://rapid.nationalrtap.org/GTFSFileManagement/UserUploadFiles/13562/PATCO_GTFS.zip';
const REFRESH_MS = 24 * 3600_000;
// A copy kept in the repo (feed valid through 2027-12-31), used when the
// download fails.
const BUNDLED = path.join(__dirname, 'data', 'PATCO_GTFS.zip');
const TZ = 'America/New_York';

function unzip(buf) {
  // End of central directory record.
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error('not a zip');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = {};
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const dataStart = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(dataStart, dataStart + size);
    files[name.replace(/^.*\//, '')] = method === 8 ? zlib.inflateRawSync(raw) : raw;
    p += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

function csv(buf) {
  const lines = buf.toString('utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
  const split = (l) => l.split(',').map((x) => x.replace(/^"|"$/g, '').trim());
  const head = split(lines[0]);
  return lines.slice(1).map((l) => Object.fromEntries(split(l).map((v, i) => [head[i], v])));
}

const secs = (hms) => { const [h, m, s] = hms.split(':').map(Number); return h * 3600 + m * 60 + (s || 0); };

let feed = null; // { trips: Map(trip_id -> {service, dir, headsign, stops: Map(stop -> secs)}), calendar, dates, names }
let loadedAt = 0;
let loading = null;

async function download() {
  const res = await fetch(GTFS_URL, { headers: { 'User-Agent': 'septa-commute-board/1.0' } });
  if (!res.ok) throw new Error(`PATCO GTFS ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function load() {
  let buf;
  try { buf = await download(); } catch (e) {
    console.error('PATCO download failed, using bundled schedule:', e.message);
    buf = fs.readFileSync(BUNDLED);
  }
  const f = unzip(buf);
  const trips = new Map();
  for (const t of csv(f['trips.txt'])) trips.set(t.trip_id, { service: t.service_id, dir: t.direction_id, headsign: t.trip_headsign, stops: new Map() });
  for (const st of csv(f['stop_times.txt'])) trips.get(st.trip_id)?.stops.set(st.stop_id, secs(st.departure_time || st.arrival_time));
  const calendar = csv(f['calendar.txt']);
  const dates = f['calendar_dates.txt'] ? csv(f['calendar_dates.txt']) : [];
  const names = Object.fromEntries(csv(f['stops.txt']).map((s) => [s.stop_id, s.stop_name]));
  feed = { trips, calendar, dates, names };
  loadedAt = Date.now();
}

async function ensure() {
  if (feed && Date.now() - loadedAt < REFRESH_MS) return feed;
  loading ||= load().catch((e) => { console.error('PATCO', e.message); }).finally(() => { loading = null; });
  await loading;
  if (!feed) throw new Error('PATCO schedule unavailable');
  return feed;
}

// Service date parts in Philadelphia, `days` days from the given time.
const dateFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'long' });
function serviceDay(ts, days) {
  const d = new Date(ts + days * 86400_000);
  const p = Object.fromEntries(dateFmt.formatToParts(d).map((x) => [x.type, x.value]));
  return { ymd: `${p.year}${p.month}${p.day}`, weekday: p.weekday.toLowerCase(), y: +p.year, m: +p.month, d: +p.day };
}

function activeServices(day) {
  const on = new Set(feed.calendar.filter((c) => c[day.weekday] === '1' && c.start_date <= day.ymd && day.ymd <= c.end_date).map((c) => c.service_id));
  for (const x of feed.dates) {
    if (x.date !== day.ymd) continue;
    if (x.exception_type === '1') on.add(x.service_id);
    else on.delete(x.service_id);
  }
  return on;
}

// Upcoming trips at a stop. dir: '1' eastbound (to Lindenwold), '0' westbound.
// localMidnight(y, m, d) -> epoch ms of that date's midnight in Philadelphia.
async function departuresAt(stopId, dir, localMidnight, limit = 4, now = Date.now()) {
  await ensure();
  const out = [];
  for (const days of [-1, 0, 1]) {
    const day = serviceDay(now, days);
    const services = activeServices(day);
    const base = localMidnight(day.y, day.m, day.d);
    for (const [id, t] of feed.trips) {
      if (t.dir !== dir || !services.has(t.service) || !t.stops.has(stopId)) continue;
      const at = base + t.stops.get(stopId) * 1000;
      if (at > now - 30_000) out.push({ trip: `${day.ymd}:${id}`, route: 'PATCO', t: at, live: false, dest: t.headsign, base });
    }
  }
  return out.sort((a, b) => a.t - b.t).slice(0, limit);
}

// Time a departure (from departuresAt) reaches another stop, or null.
function timeAt(dep, stopId) {
  const t = feed?.trips.get(dep.trip.split(':').slice(1).join(':'));
  const s = t?.stops.get(stopId);
  return s == null ? null : dep.base + s * 1000;
}

// Station name from the GTFS, shortened to how riders say it.
function stopName(stopId) {
  const n = feed?.names?.[stopId];
  return n ? n.replace(/\s+Station$/i, '').replace(/\s*\/\s*/g, '-').replace(/ and /g, ' & ') : null;
}

module.exports = { departuresAt, timeAt, ensure, stopName };
