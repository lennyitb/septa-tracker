// Go: door-to-door trips between the areas in config.js.
//
// plan() finds the ways to make a trip right now. follow() takes the trip a
// phone has pinned and brings it up to date: it keeps the same vehicles even
// after they leave, and only re-plans a later leg when its connection can no
// longer be made. The server keeps no state; the phone sends its trip along.

const MIN = 60_000;
const ASK = 20;          // scheduled departures to request per stop (the API's most)
const WINDOW = 60 * MIN;  // list every departure this far ahead
const MAX_OPTIONS = 40;
const TOO_LATE = 60 * MIN; // past the window, options this much slower than the best aren't listed

// Ways are ranked by when they arrive, with each minute on foot counting as
// half a minute more: a bus at the door beats a train that is a long walk away
// unless the train is clearly sooner. Each change of vehicle costs a little too.
const WALK_COST = 0.5;
const CHANGE_COST = 3;
const effort = (arrive, walkMin, changes = 0) => arrive + (walkMin * WALK_COST + changes * CHANGE_COST) * MIN;
// A ride taken only to spare a walk is listed up to this much later than walking.
const SPARE_LIMIT = 10 * MIN;
const SPARE_AHEAD = 25 * MIN; // and a 43 this long before the train is no help

function createTrips(ctx) {
  const { services, tripOptions, firstWalk, runMin, routeStopId, detouredStops, detourExtraMs, patco } = ctx;

  // The stop a ride ends at, when some service on the page is anchored there:
  // detours are worked out per anchor, so this finds the ones that move it.
  const anchoredAt = (svc, stopId) => Object.keys(services).find((id) => services[id].anchor === stopId && services[id].routes.some((r) => svc.routes.includes(r)));

  // Where a detour moves a service's anchor stop to, or null.
  function moved(id, rr) {
    if (!id || !rr[id]) return null;
    const s = detouredStops(services[id], rr[id]).find((x) => x.id === services[id].anchor);
    return s?.moved ? s.name : null;
  }

  // Everything a request needs once: live feed, detours, departures per ride.
  async function session(walks = {}) {
    const [rt, rr] = await Promise.all([ctx.realtime(), ctx.reroutes().catch(() => ({}))]);
    const lists = new Map();
    const deps = (leg) => {
      const key = `${leg.service}@${leg.board || ''}`;
      if (!lists.has(key)) {
        const svc = services[leg.service];
        const shift = moved(leg.service, rr) ? detourExtraMs : 0;
        const list = svc.source === 'patco'
          ? patco.departuresAt(leg.board || svc.anchor, svc.dir, ctx.localMidnight, 60)
          : ctx.departures(svc, ASK, ASK);
        lists.set(key, list.then((l) => l.map((d) => (shift ? { ...d, t: d.t + shift, approx: true } : d))).catch(() => []));
      }
      return lists.get(key);
    };
    return { now: Date.now(), rt, rr, deps, walks };
  }

  const walkBefore = (s, opt, i) => (i === 0
    ? { min: s.walks[opt.legs[0].service] ?? firstWalk[opt.legs[0].service] ?? 0, note: null }
    : opt.legs[i].transfer);

  async function arrival(s, leg, dep) {
    const svc = services[leg.service];
    if (svc.source === 'patco') return patco.timeAt(dep, leg.off);
    if (!routeStopId(svc, dep.route, leg.off)) return null;
    const t = await ctx.timeAtStop(svc, dep, leg.off, s.rt, ASK);
    return t && moved(anchoredAt(svc, leg.off), s.rr) ? t + detourExtraMs : t;
  }

  // The words for a ride, which don't depend on the time.
  function describe(s, leg) {
    const svc = services[leg.service];
    const to = moved(leg.service, s.rr), offTo = moved(anchoredAt(svc, leg.off), s.rr);
    const board = (leg.board && patco.stopName(leg.board)) || svc.stopName;
    const off = leg.offName || patco.stopName(leg.off);
    return {
      service: leg.service, routeLabel: svc.routeLabel || svc.routes[0], color: svc.color, label: svc.label, towards: svc.towards,
      board: to || board, usualBoard: to ? board : null, off: offTo || off, usualOff: offTo ? off : null,
    };
  }

  const makeWalk = (w, from, leave) => {
    const run = runMin(w.min);
    return { min: w.min, runMin: run, note: w.note || null, run: leave < from + w.min * MIN };
  };

  async function rideOn(s, opt, i, dep, from) {
    const arrive = await arrival(s, opt.legs[i], dep);
    if (!arrive || arrive <= dep.t) return null;
    return {
      ...describe(s, opt.legs[i]), trip: dep.trip, route: dep.route, dest: dep.dest || null, live: !!dep.live, approx: !!dep.approx,
      leave: dep.t, arrive, walk: makeWalk(walkBefore(s, opt, i), from, dep.t),
    };
  }

  // Rides from leg i on, taking the first departure that can be made each time.
  async function chain(s, opt, i, from, { run = false, ok = () => true } = {}) {
    const out = [];
    for (; i < opt.legs.length; i++) {
      const w = walkBefore(s, opt, i);
      const ready = from + (run ? runMin(w.min) : w.min) * MIN;
      let leg = null;
      const candidates = (await s.deps(opt.legs[i])).filter((d) => d.t >= ready && (out.length || ok(d)));
      for (const d of candidates.slice(0, 3)) if ((leg = await rideOn(s, opt, i, d, from))) break;
      if (!leg) return null;
      out.push(leg);
      from = leg.arrive;
    }
    return out;
  }

  const footMin = (w) => (w.run ? w.runMin : w.min);
  function itinerary(opt, legs) {
    const arrive = legs[legs.length - 1].arrive + opt.end.min * MIN;
    return {
      option: opt.id, legs, end: { min: opt.end.min }, arrive,
      start: legs[0].leave - footMin(legs[0].walk) * MIN, // out the door
      score: effort(arrive, opt.end.min + legs.reduce((sum, l) => sum + footMin(l.walk), 0), legs.length - 1),
    };
  }

  // The same trip with running allowed at the transfers after leg i, when
  // that gets there sooner.
  async function runAlt(s, opt, legs, i, arrive) {
    if (i + 1 >= legs.length) return null;
    const rest = await chain(s, opt, i + 1, legs[i].arrive, { run: true });
    if (!rest) return null;
    const alt = [...legs.slice(0, i + 1), ...rest];
    const at = alt[alt.length - 1].arrive + opt.end.min * MIN;
    return at <= arrive - MIN ? { legs: alt, arrive: at } : null;
  }

  // For each connection still ahead, the same trip on the next departure after
  // the one it uses, so it can be moved by hand (a train running late with no
  // live times, a stop for coffee). Once moved, the one before is offered too.
  // A connection moved by hand is `held`: it isn't pulled back to a sooner one.
  async function movesFor(s, opt, legs) {
    const out = [];
    for (let i = 1; i < legs.length; i++) {
      if (legs[i].leave <= s.now || legs[i].canceled) continue;
      const from = legs[i - 1].arrive, soonest = from + runMin(walkBefore(s, opt, i).min) * MIN;
      const deps = (await s.deps(opt.legs[i])).filter((d) => d.trip !== legs[i].trip && d.t > s.now);
      const usual = (await chain(s, opt, i, from))?.[0].trip;
      const offer = async (dir, list) => {
        for (const d of list.slice(0, 3)) {
          const ride = await rideOn(s, opt, i, d, from);
          const rest = ride && await chain(s, opt, i + 1, ride.arrive);
          if (!rest) continue;
          if (d.trip !== usual) ride.held = true;
          out.push({ leg: i, dir, trip: itinerary(opt, [...legs.slice(0, i), ride, ...rest]) });
          return;
        }
      };
      if (legs[i].held) await offer('earlier', deps.filter((d) => d.t < legs[i].leave && d.t >= soonest).reverse());
      await offer('later', deps.filter((d) => d.t > legs[i].leave));
    }
    return out;
  }

  const better = (a, b) => a.score - b.score || b.start - a.start;

  // Every departure of an option in the next hour, or just its next one when
  // there are none. Of several rides that make the same connection, only the
  // last to leave is kept. Ones that can only be made by running are marked.
  async function departuresOf(s, opt) {
    const w = walkBefore(s, opt, 0);
    const firsts = (await s.deps(opt.legs[0])).filter((d) => d.t >= s.now + runMin(w.min) * MIN);
    const out = new Map();
    for (const d of firsts) {
      if (d.t > s.now + WINDOW && out.size) break;
      const first = await rideOn(s, opt, 0, d, s.now);
      const rest = first && await chain(s, opt, 1, first.arrive);
      if (!rest) continue;
      const x = itinerary(opt, [first, ...rest]);
      const last = x.legs[x.legs.length - 1].trip;
      if (!out.has(last) || out.get(last).legs[0].leave <= first.leave) out.set(last, x);
    }
    return [...out.values()];
  }

  // Whether walking, leaving no earlier, gets there well before x does.
  const tooSlow = (x, walking) => walking.some((o) => o.start >= x.start && o.arrive < x.arrive - SPARE_LIMIT);

  // The best way first (see WALK_COST; never one that needs a run), then the rest in the
  // order they leave.
  async function waysNow(s, key) {
    const night = await ctx.bClosedNow();
    const lists = await Promise.all(tripOptions[key].filter((o) => !o.night || night).map((o) => departuresOf(s, o)));
    const everything = lists.flat();
    const spares = (x) => tripOptions[key].find((o) => o.id === x.option).spares;
    const all = everything.filter((x) => !spares(x) || !tooSlow(x, everything.filter((o) => o.option === spares(x))));
    const best = all.slice().sort((a, b) => a.legs[0].walk.run - b.legs[0].walk.run || better(a, b))[0];
    if (!best) return [];
    const rest = all.filter((x) => x !== best && (x.legs[0].leave <= s.now + WINDOW || x.arrive <= best.arrive + TOO_LATE))
      .sort((a, b) => a.legs[0].leave - b.legs[0].leave || a.arrive - b.arrive);
    return [best, ...rest].slice(0, MAX_OPTIONS);
  }

  // For a trip on the B to or from home: the same trip on the same B train with
  // the 43 in place of the walk, or the walk in place of the 43. `kind` says
  // which side of the B it is on; `late` that the walk can't make that train.
  async function swapFor(s, key, opt, legs) {
    const by43 = opt.spares ? opt : tripOptions[key].find((o) => o.spares === opt.id);
    const onFoot = by43 && tripOptions[key].find((o) => o.id === by43.spares);
    if (!onFoot) return null;
    const riding = opt === by43;
    if (by43.legs[0].service !== onFoot.legs[0].service) { // the 43 comes first
      const b = legs[riding ? 1 : 0];
      if (legs[0].leave <= s.now) return null;
      if (riding) {
        const w = walkBefore(s, onFoot, 0);
        const leg = { ...b, walk: makeWalk(w, s.now, b.leave) };
        return { kind: 'to', late: s.now + leg.walk.min * MIN > b.leave, trip: itinerary(onFoot, [leg, ...legs.slice(2)]) };
      }
      const walk = walkBefore(s, by43, 0).min, transfer = by43.legs[1].transfer;
      const buses = (await s.deps(by43.legs[0])).filter((d) => d.t >= s.now + walk * MIN && d.t < b.leave && d.t > b.leave - SPARE_AHEAD);
      for (const d of buses.reverse()) {
        const bus = await rideOn(s, by43, 0, d, s.now);
        if (!bus || bus.arrive + transfer.min * MIN > b.leave) continue;
        return { kind: 'to', trip: itinerary(by43, [bus, { ...b, walk: makeWalk(transfer, bus.arrive, b.leave) }, ...legs.slice(1)]) };
      }
      return null;
    }
    const k = onFoot.legs.length - 1; // the B, with the 43 after it
    if (riding) return legs[k + 1].leave <= s.now ? null : { kind: 'from', trip: itinerary(onFoot, legs.slice(0, k + 1)) };
    if (s.now > legs[k].arrive + 3 * MIN) return null;
    const rest = await chain(s, by43, k + 1, legs[k].arrive);
    const trip = rest && itinerary(by43, [...legs, ...rest]);
    return trip && trip.arrive <= legs[k].arrive + opt.end.min * MIN + 2 * SPARE_LIMIT ? { kind: 'from', trip } : null;
  }

  async function plan({ key, walks }) {
    const s = await session(walks);
    const options = await waysNow(s, key);
    const [best] = options;
    if (best) {
      const opt = tripOptions[key].find((o) => o.id === best.option);
      best.alt = await runAlt(s, opt, best.legs, 0, best.arrive);
      best.swap = await swapFor(s, key, opt, best.legs);
      best.moves = await movesFor(s, opt, best.legs);
    }
    return { now: s.now, options };
  }

  // Latest times for a pinned ride. Stops a vehicle has passed drop out of the
  // live feed, so whatever the phone last knew stands.
  function refreshRide(s, leg, known) {
    const svc = services[leg.service];
    const out = { ...describe(s, leg), ...known, approx: false };
    const trip = svc.mode === 'subway' ? null : s.rt?.trips.get(known.trip);
    if (moved(leg.service, s.rr)) out.approx = true;
    if (!trip) return out;
    if (trip.canceled) return { ...out, canceled: known.leave > s.now };
    if (!trip.stops.size) return out;
    out.live = true;
    const at = trip.stops.get(svc.anchor), off = trip.stops.get(leg.off);
    if (at) out.leave = at + (out.approx ? detourExtraMs : 0);
    else out.leave = Math.min(known.leave, s.now); // already gone by
    if (off) out.arrive = off + (moved(anchoredAt(svc, leg.off), s.rr) ? detourExtraMs : 0);
    return out;
  }

  // Other ways to finish from the ride she is on or has just left: the same
  // vehicles so far, then maybe getting off somewhere else (PATCO to the 2, the
  // B or the 33) or going on differently from the same stop (the 43 or a walk).
  async function otherWays(s, key, opt, legs) {
    const out = [];
    const night = await ctx.bClosedNow();
    const k = legs.filter((l) => l.leave <= s.now).length - 1; // the latest ride boarded
    const on = legs[k], off = on.arrive <= s.now;
    for (const o of tripOptions[key]) {
      if (o === opt || (o.night && !night) || o.legs.length <= k) continue;
      if (!o.legs.slice(0, k + 1).every((l, i) => l.service === opt.legs[i].service && (i === k || l.off === opt.legs[i].off))) continue;
      let ride = on;
      if (o.legs[k].off !== opt.legs[k].off) {
        if (off) continue;
        const dep = { trip: on.trip, route: on.route, live: on.live, t: on.leave, dest: on.dest };
        if (services[o.legs[k].service].source === 'patco') {
          const d = dep.trip.split(':')[0];
          dep.base = ctx.localMidnight(+d.slice(0, 4), +d.slice(4, 6), +d.slice(6, 8));
        }
        ride = await rideOn(s, o, k, dep, s.now);
        if (!ride || ride.arrive <= s.now) continue;
        ride.walk = on.walk;
      }
      // Walking from here is no news once she has been off for a few minutes.
      if (o.legs.length === k + 1 && s.now > ride.arrive + 3 * MIN) continue;
      const rest = await chain(s, o, k + 1, ride.arrive);
      if (rest) out.push(itinerary(o, [...legs.slice(0, k), ride, ...rest]));
    }
    const walkOnly = itinerary(opt, legs);
    return out.filter((x) => {
      const by = tripOptions[key].find((o) => o.id === x.option).spares;
      return !by || !tooSlow(x, [walkOnly, ...out].filter((o) => o.option === by));
    }).sort(better);
  }

  async function follow({ key, option, legs: known, walks, miss }) {
    const s = await session(walks);
    const opt = tripOptions[key].find((o) => o.id === option);
    const legs = opt.legs.map((leg, i) => refreshRide(s, leg, known[i]));
    const notes = [];
    const said = (l) => (l.routeLabel === 'PATCO' ? 'PATCO train' : l.routeLabel);

    // Swap leg i and everything after it for the next that can be made.
    const replan = async (i, from, ok, why) => {
      const rest = await chain(s, opt, i, from, { ok });
      if (!rest) return false;
      if (i === 0) rest[0].walk = known[0].walk;
      legs.splice(i, legs.length, ...rest);
      notes.push({ why, leg: i, route: said(rest[0]), leave: rest[0].leave });
      return true;
    };

    const improve = async (i, from) => {
      if (legs.slice(i).some((l) => l.held)) return; // chosen by hand
      const rest = await chain(s, opt, i, from);
      if (!rest || rest[0].trip === legs[i].trip || rest[rest.length - 1].arrive > legs[legs.length - 1].arrive - MIN) return;
      legs.splice(i, legs.length, ...rest);
      notes.push({ why: 'sooner', leg: i, route: said(rest[0]), leave: rest[0].leave });
    };

    for (let i = 0; i < legs.length; i++) {
      const w = walkBefore(s, opt, i);
      const from = i ? legs[i - 1].arrive : s.now - w.min * MIN; // at the stop already
      const old = legs[i];
      let ok = true;
      if (miss === i) ok = await replan(i, Math.max(from, s.now - w.min * MIN), (d) => d.trip !== old.trip && d.t > old.leave, 'missed');
      else if (old.canceled) ok = await replan(i, from, (d) => d.trip !== old.trip, 'canceled');
      else if (i && old.leave > s.now && from + runMin(w.min) * MIN > old.leave) ok = await replan(i, from, undefined, 'late');
      // Until she gets to the transfer, a sooner connection that opens up is
      // taken. After that nothing moves unless she says so.
      else if (i && miss == null && legs[i - 1].arrive > s.now) await improve(i, from);
      if (!ok) legs[i].broken = true;
      if (i) legs[i].walk = makeWalk(w, legs[i - 1].arrive, legs[i].leave);
    }

    const out = itinerary(opt, legs);
    // The ride she is on or waiting for; running can still help after it.
    let cur = legs.findIndex((l) => l.arrive > s.now);
    if (cur < 0) cur = legs.length - 1;
    // Between two rides the choice is about the next one, which starts at the last arrival.
    if (cur > 0 && legs[cur].leave > s.now) cur -= 1;
    out.alt = legs.slice(cur + 1).some((l) => l.held) ? null : await runAlt(s, opt, legs, cur, out.arrive);
    out.swap = await swapFor(s, key, opt, legs);
    out.moves = await movesFor(s, opt, legs);
    const others = legs[0].leave > s.now ? (await waysNow(s, key)).filter((x) => x.legs.some((l, i) => l.trip !== legs[i]?.trip) || x.option !== out.option)
      : await otherWays(s, key, opt, legs);
    return { now: s.now, trip: out, notes, options: others };
  }

  // ---- request parsing: everything from the phone is checked here

  const num = (x, lo, hi) => (Number.isFinite(x) && x >= lo && x <= hi ? x : null);

  function parseWalks(str) {
    const out = {};
    for (const part of (str || '').split(',')) {
      const [id, m] = part.split(':');
      const n = m ? num(+m, 0, 90) : null;
      if (Object.hasOwn(firstWalk, id) && n != null) out[id] = Math.round(n);
    }
    return out;
  }

  // ?from=home&to=temple&walks=school-2-nb:3 plans; adding option= and
  // legs=[{trip, route, leave, arrive, ...}] follows a pinned trip.
  function parseQuery(params) {
    const key = `${params.get('from')}>${params.get('to')}`;
    if (!Object.hasOwn(tripOptions, key)) return null;
    const q = { key, walks: parseWalks(params.get('walks')) };
    if (!params.has('legs')) return q;
    const opt = tripOptions[key].find((o) => o.id === params.get('option'));
    let raw;
    try { raw = JSON.parse(params.get('legs')); } catch { return null; }
    if (!opt || !Array.isArray(raw) || raw.length !== opt.legs.length) return null;
    const day = 24 * 60 * MIN, now = Date.now();
    const legs = raw.map((l, i) => {
      const svc = services[opt.legs[i].service];
      const leave = num(l?.leave, now - day, now + day), arrive = num(l?.arrive, now - day, now + day);
      if (leave == null || arrive == null || !svc.routes.includes(l.route) || typeof l.trip !== 'string' || l.trip.length > 80) return null;
      const walk = num(l.walk, 0, 90) ?? firstWalk[opt.legs[0].service] ?? 0;
      return {
        trip: l.trip, route: l.route, leave, arrive, live: !!l.live, held: l.held === true, dest: typeof l.dest === 'string' ? l.dest.slice(0, 80) : null,
        walk: { min: walk, runMin: runMin(walk), note: null, run: !!l.run },
      };
    });
    if (legs.includes(null)) return null;
    if (services[opt.legs[0].service].source === 'patco' && !/^\d{8}:/.test(legs[0].trip)) return null;
    const miss = params.has('miss') ? num(+params.get('miss'), 0, legs.length - 1) : null;
    return { ...q, follow: true, option: opt.id, legs, miss };
  }

  // The services each trip can start with, so the phone can time the walks.
  const firstServices = () => Object.fromEntries(Object.entries(tripOptions).map(([k, os]) => [k, [...new Set(os.map((o) => o.legs[0].service))]]));

  return { plan, follow, parseQuery, firstServices };
}

module.exports = { createTrips, effort };
