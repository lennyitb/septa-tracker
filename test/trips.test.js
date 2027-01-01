const test = require('node:test');
const assert = require('node:assert/strict');
const { createTrips } = require('../trips');
const config = require('../config');

const MIN = 60_000;
const NOW = Date.now();
const at = (m) => NOW + m * MIN;

// home > Haddonfield by the 2: bus at +5, off at +15, 4 min walk (2 running),
// PATCO from 15-16th at +18, +25 and +40, 19 minutes to Haddonfield.
function setup({ rt = null, buses = [['bus1', 5], ['bus2', 20]], trains = [18, 25, 40] } = {}) {
  const live = rt && { trips: new Map(Object.entries(rt).map(([id, x]) => [id, { canceled: !!x.canceled, stops: new Map(Object.entries(x.stops || {}).map(([k, m]) => [k, at(m)])) }])) };
  const busOff = Object.fromEntries(buses.map(([id, m]) => [id, at(m + 10)]));
  return createTrips({
    services: config.services, firstWalk: config.firstWalk, detourExtraMs: 2 * MIN,
    tripOptions: { ...config.tripOptions, 'home>haddonfield': config.tripOptions['home>haddonfield'].filter((o) => o.id === '2') },
    runMin: (m) => Math.min(m, Math.max(2, Math.ceil(m / 2))),
    routeStopId: (svc, route, sid) => sid, detouredStops: () => [],
    departures: async () => buses.map(([trip, m]) => ({ trip, route: '2', t: at(m), live: false })).sort((a, b) => a.t - b.t),
    timeAtStop: async (svc, dep) => busOff[dep.trip],
    reroutes: async () => ({}), bClosedNow: async () => false, localMidnight: () => 0,
    realtime: async () => live,
    patco: {
      departuresAt: async () => trains.map((m) => ({ trip: `20260101:T ${m}`, route: 'PATCO', t: at(m) })),
      timeAt: (dep) => dep.t + 19 * MIN, stopName: (id) => `PATCO ${id}`,
    },
  });
}
const follow = (trips, trip, more = {}) => trips.follow(trips.parseQuery(new URLSearchParams({
  from: 'home', to: 'haddonfield', option: trip.option, ...more,
  legs: JSON.stringify(trip.legs.map((l) => ({ trip: l.trip, route: l.route, leave: l.leave, arrive: l.arrive, held: l.held, walk: l.walk.min }))),
})));
const planned = async (trips) => (await trips.plan({ key: 'home>haddonfield', walks: {} })).options[0];

test('plans door to door and offers the train you can run for', async () => {
  const trip = await planned(setup());
  assert.deepEqual(trip.legs.map((l) => l.trip), ['bus1', '20260101:T 25']);
  assert.equal(trip.arrive, at(25 + 19 + 6));
  assert.equal(trip.alt.legs[1].trip, '20260101:T 18');
});

test('lists the next hour in order, keeping the last bus that makes each train', async () => {
  // a and b both make the +40 train; e leaves after the hour is up.
  const { options } = await setup({ buses: [['a', 20], ['b', 24], ['c', 5], ['d', 50], ['e', 70]], trains: [25, 40, 90, 120] }).plan({ key: 'home>haddonfield', walks: {} });
  assert.deepEqual(options.map((o) => o.legs[0].trip), ['c', 'b', 'd']);
});

test('keeps the same vehicles after they have left every feed', async () => {
  const trip = await planned(setup());
  const later = { ...trip, legs: trip.legs.map((l) => ({ ...l, leave: l.leave - 30 * MIN, arrive: l.arrive - 30 * MIN })) };
  const r = await follow(setup({ buses: [], trains: [] }), later);
  assert.deepEqual(r.trip.legs.map((l) => [l.trip, l.leave]), later.legs.map((l) => [l.trip, l.leave]));
  assert.equal(r.notes.length, 0);
});

test('moves a connection the late bus would miss', async () => {
  const trip = await planned(setup());
  const r = await follow(setup({ rt: { bus1: { stops: { 33: 14, 15400: 24 } } } }), trip);
  assert.equal(r.trip.legs[0].leave, at(14));
  assert.equal(r.trip.legs[1].trip, '20260101:T 40');
  assert.equal(r.notes[0].why, 'late');
});

test('takes a sooner connection when the bus makes up time', async () => {
  const trip = await planned(setup());
  const r = await follow(setup({ rt: { bus1: { stops: { 33: 3, 15400: 13 } } } }), trip);
  assert.equal(r.trip.legs[1].trip, '20260101:T 18');
  assert.equal(r.notes[0].why, 'sooner');
});

test('replaces a canceled bus and what follows it', async () => {
  const trip = await planned(setup());
  const r = await follow(setup({ rt: { bus1: { canceled: true } } }), trip);
  assert.deepEqual(r.trip.legs.map((l) => l.trip), ['bus2', '20260101:T 40']);
  assert.equal(r.notes[0].why, 'canceled');
});

test('"missed it" moves that ride to the next one', async () => {
  const trip = await planned(setup());
  const r = await follow(setup(), trip, { miss: 1 });
  assert.deepEqual(r.trip.legs.map((l) => l.trip), ['bus1', '20260101:T 40']);
});

test('a connection can be moved to the next departure, and stays there', async () => {
  const trips = setup();
  const trip = await planned(trips);
  assert.deepEqual(trip.moves.map((m) => [m.leg, m.dir, m.trip.legs[1].trip]), [[1, 'later', '20260101:T 40']]);
  const r = await follow(trips, trip.moves[0].trip);
  assert.equal(r.trip.legs[1].trip, '20260101:T 40'); // not pulled back to the +25
  assert.equal(r.notes.length, 0);
  assert.equal(r.trip.alt, null);
  assert.deepEqual(r.trip.moves.map((m) => [m.dir, m.trip.legs[1].trip]), [['earlier', '20260101:T 25']]);
  assert.ok(!r.trip.moves[0].trip.legs[1].held); // back to normal
});

// Every service leaves at the given minutes and takes `ride` minutes.
function board(key, leaves, { trains = [], ids = null, ride = {} } = {}) {
  const idOf = (svc) => Object.keys(config.services).find((k) => config.services[k] === svc);
  return createTrips({
    services: config.services, firstWalk: config.firstWalk, detourExtraMs: 0,
    tripOptions: { [key]: config.tripOptions[key].filter((o) => !ids || ids.includes(o.id)) },
    runMin: (m) => Math.min(m, Math.max(2, Math.ceil(m / 2))), routeStopId: (svc, route, sid) => sid, detouredStops: () => [],
    departures: async (svc) => (leaves[idOf(svc)] || []).map((m) => ({ trip: `${idOf(svc)}.${m}`, route: svc.routes[0], t: at(m), live: false })),
    timeAtStop: async (svc, dep) => dep.t + (ride[idOf(svc)] ?? 5) * MIN,
    reroutes: async () => ({}), bClosedNow: async () => false, localMidnight: () => 0, realtime: async () => null,
    patco: { departuresAt: async () => trains.map((m) => ({ trip: `20260101:${m}`, route: 'PATCO', t: at(m) })), timeAt: (d) => d.t + 18 * MIN, stopName: (id) => id },
  });
}

test('of two ways to the same train, the one with less walking is best', async () => {
  // Lenny's case: the 2 leaves before the B but its stop is at the door.
  const trips = board('home>haddonfield', { 'school-2-sb': [5], 'school-bsl-sb': [9] }, { trains: [20], ids: ['2', 'B'] });
  const { options } = await trips.plan({ key: 'home>haddonfield', walks: {} });
  assert.equal(options[0].arrive, options[1].arrive);
  assert.deepEqual(options.map((o) => o.option), ['2', 'B']);
});

test('offers the 43 to the B, but walking stays best on a tie', async () => {
  const trips = board('home>temple', { 'school-43-eb': [4], 'school-bsl-nb': [9, 16] }, { ride: { 'school-43-eb': 2 } });
  const { options } = await trips.plan({ key: 'home>temple', walks: {} });
  assert.equal(options[0].option, 'B');
  const via43 = options.find((o) => o.option === '43B');
  assert.deepEqual(via43.legs.map((l) => l.trip), ['school-43-eb.4', 'school-bsl-nb.9']);
  assert.equal(via43.arrive, options[0].arrive);
});

test('leaves out a 43 that is much slower than walking', async () => {
  const leaves = (m) => ({ 'home-bsl-sb': [5], 'broad-43-wb': [m] });
  const has = async (m) => (await board('temple>home', leaves(m), { ride: { 'broad-43-wb': 2 } }).plan({ key: 'temple>home', walks: {} })).options.some((o) => o.option === 'B43');
  assert.equal(await has(14), true);  // home at +17, walking is also +17
  assert.equal(await has(24), true);  // 10 minutes later
  assert.equal(await has(25), false);
});

test('on the B, both the 43 and the walk stay on offer', async () => {
  const trips = board('temple>home', { 'home-bsl-sb': [], 'broad-43-wb': [8] }, { ride: { 'broad-43-wb': 2 } });
  const riding = [{ trip: 'x', route: 'B1', leave: at(-2), arrive: at(3), walk: 4 }];
  const go = (option, legs) => trips.follow(trips.parseQuery(new URLSearchParams({ from: 'temple', to: 'home', option, legs: JSON.stringify(legs) })));
  const walking = await go('B', riding);
  assert.deepEqual(walking.options.map((o) => o.option), ['B43']);
  const bus = await go('B43', walking.options[0].legs.map((l) => ({ ...l, walk: l.walk.min })));
  assert.deepEqual(bus.options.map((o) => o.option), ['B']);
});

test('puts the 43 and the walk side by side for the same B', async () => {
  const trips = board('home>temple', { 'school-43-eb': [4], 'school-bsl-nb': [9] }, { ride: { 'school-43-eb': 2 } });
  const best = (await trips.plan({ key: 'home>temple', walks: {} })).options[0];
  assert.equal(best.option, 'B');
  assert.equal(best.swap.kind, 'to');
  assert.deepEqual(best.swap.trip.legs.map((l) => l.trip), ['school-43-eb.4', 'school-bsl-nb.9']);
  const legs = best.swap.trip.legs.map((l) => ({ ...l, walk: l.walk.min }));
  const r = await trips.follow(trips.parseQuery(new URLSearchParams({ from: 'home', to: 'temple', option: '43B', legs: JSON.stringify(legs) })));
  assert.equal(r.trip.swap.trip.option, 'B');
  assert.equal(r.trip.swap.trip.legs[0].trip, 'school-bsl-nb.9');
  assert.equal(r.trip.swap.late, false);
});

test('rejects malformed trips', () => {
  const t = setup();
  const q = (o) => t.parseQuery(new URLSearchParams(o));
  assert.equal(q({ from: 'home', to: 'home' }), null);
  assert.equal(q({ from: '__proto__', to: 'x' }), null);
  assert.equal(q({ from: 'home', to: 'haddonfield', option: '2', legs: '[null,null]' }), null);
  assert.equal(q({ from: 'home', to: 'haddonfield', option: '2', legs: 'x' }), null);
});

test('every trip is wired to real services with a known walk and location', () => {
  for (const [key, options] of Object.entries(config.tripOptions)) for (const o of options) {
    for (const l of o.legs) assert.ok(config.services[l.service], `${key} ${o.id}`);
    assert.ok(o.legs[0].service in config.firstWalk && o.legs[0].service in config.boardAt, `${key} ${o.id}`);
    for (const l of o.legs.slice(1)) assert.ok(l.transfer, `${key} ${o.id}`);
  }
});
