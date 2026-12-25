// Which services show up on the page, and where.
//
// Stop ids come from SEPTA's GTFS feed (route_stops.txt in google_bus.zip,
// https://www3.septa.org/developer/gtfs_public.zip). Each service has an
// `anchor` stop (the one the big "N min" number is for) and a `window` of
// stops around it, in travel order, shown when the service is tapped.
// Stations use SEPTA's official names, as in the GTFS feed.

const BUS = '#2a2a2a';
const BSL = '#F26100';
// Broad Street Line: B1 is the local, B2 the express (weekday peaks only).
const SERVICE_NAMES = { B1: 'Local', B2: 'Express' };

const services = {
  // ---- Going to school: around 17th & Spring Garden ----
  'school-2-nb': {
    routes: ['2'], mode: 'bus', color: BUS,
    label: 'Northbound', towards: 'Pulaski-Hunting Park', stopName: '16th & Spring Garden',
    anchor: '13188',
    window: [
      ['3057', '16th & Race'], ['2657', '16th & Callowhill'], ['3036', '16th & Hamilton'],
      ['13188', '16th & Spring Garden'],
      ['31769', '16th & Green'], ['3035', '16th & Mt Vernon'], ['26148', '16th & Wallace'],
    ],
  },
  'school-bsl-nb': {
    // Spring Garden is an express stop: show the local (B1) and express (B2).
    routes: ['B1', 'B2'], split: true,
    // Window stop -> that route's stop id; a stop missing here is skipped.
    routeStops: { B2: { '32140': '32140', '33030': '32141', '32142': '32142', '32143': '32143', '32147': '32147' } }, mode: 'subway', color: BSL, routeLabel: 'B',
    label: 'Northbound', towards: 'Fern Rock', stopName: 'Broad-Spring Garden',
    anchor: '32143',
    window: [
      ['32140', 'Walnut-Locust'], ['33030', '15th St/City Hall'], ['32142', 'Race-Vine'],
      ['32143', 'Broad-Spring Garden'],
      ['32146', 'Fairmount'], ['32147', 'Broad-Girard'], ['32148', 'Cecil B. Moore'],
    ],
  },
  'school-2-sb': {
    routes: ['2'], mode: 'bus', color: BUS,
    label: 'Southbound', towards: '20th-Johnston', stopName: '17th & Spring Garden',
    anchor: '33',
    window: [
      ['31592', '17th & North'], ['2727', '17th & Wallace'], ['2681', '17th & Green'],
      ['33', '17th & Spring Garden'],
      ['2682', '17th & Hamilton'], ['3081', '17th & Callowhill'], ['24172', '17th & Franklin Town Blvd'],
    ],
  },
  'school-bsl-sb': {
    routes: ['B1', 'B2'], split: true,
    routeStops: { B2: { '20966': '20966', '1279': '1279', '1280': '1280', '33029': '1281', '1282': '1282' } }, mode: 'subway', color: BSL, routeLabel: 'B',
    label: 'Southbound', towards: 'NRG', stopName: 'Broad-Spring Garden',
    anchor: '1279',
    window: [
      ['1277', 'Cecil B. Moore'], ['20966', 'Broad-Girard'], ['1278', 'Fairmount'],
      ['1279', 'Broad-Spring Garden'],
      ['1280', 'Race-Vine'], ['33029', '15th St/City Hall'], ['1282', 'Walnut-Locust'],
    ],
  },
  'school-43-eb': {
    routes: ['43'], mode: 'bus', color: BUS,
    label: 'Eastbound', towards: 'Richmond-Cumberland', stopName: 'Spring Garden & 17th',
    anchor: '22020',
    window: [
      ['22017', 'Spring Garden & 20th'], ['22019', 'Spring Garden & 19th'], ['22018', 'Spring Garden & 18th'],
      ['22020', 'Spring Garden & 17th'],
      ['22021', 'Spring Garden & 16th'], ['22022', 'Spring Garden & 15th'], ['681', 'Spring Garden & Broad'],
    ],
  },
  'school-43-wb': {
    routes: ['43'], mode: 'bus', color: BUS,
    label: 'Westbound', towards: '50th-Parkside', stopName: 'Spring Garden & 18th',
    anchor: '22051',
    window: [
      ['22048', 'Spring Garden & 15th'], ['22049', 'Spring Garden & 16th'], ['20412', 'Spring Garden & 17th'],
      ['22051', 'Spring Garden & 18th'],
      ['22052', 'Spring Garden & 19th'], ['22053', 'Spring Garden & 20th'], ['22054', 'Spring Garden & 21st'],
    ],
  },

  'school-33-sb': {
    routes: ['33'], mode: 'bus', color: BUS,
    label: 'Southbound', towards: '5th-Market', stopName: '19th & Spring Garden',
    anchor: '2780',
    window: [
      ['2751', '19th & Fairmount'], ['14910', '19th & Wallace'], ['2754', '19th & Green'],
      ['2780', '19th & Spring Garden'],
      ['2755', '19th & Hamilton'], ['2743', '19th & Callowhill'], ['2784', '19th & Vine'],
    ],
  },
  'school-33-nb': {
    routes: ['33'], mode: 'bus', color: BUS,
    label: 'Northbound', towards: '23rd-Venango', stopName: '20th & Spring Garden',
    anchor: '14920',
    window: [
      ['14917', '20th & Wood'], ['2802', '20th & Callowhill'], ['2812', '20th & Hamilton'],
      ['14920', '20th & Spring Garden'],
      ['2811', '20th & Green'], ['14921', '20th & Wallace'], ['2807', '20th & Fairmount'],
    ],
  },

  // ---- Overnight, while the B is closed: buses on Broad at Spring Garden ----
  'school-owl-nb': {
    routes: ['B1_OWL'], mode: 'bus', color: BSL, routeLabel: 'OWL', nightOnly: true,
    label: 'Northbound', towards: 'Fern Rock', stopName: 'Broad & Spring Garden',
    anchor: '17265',
    window: [
      ['10266', 'Market & 15th'], ['17262', 'Broad & Race'], ['17263', 'Broad & Vine'],
      ['17265', 'Broad & Spring Garden'],
      ['17268', 'Broad & Ridge'], ['164', 'Broad & Girard'], ['17277', 'Broad & Cecil B Moore'],
    ],
  },
  'school-owl-sb': {
    routes: ['B1_OWL'], mode: 'bus', color: BSL, routeLabel: 'OWL', nightOnly: true,
    label: 'Southbound', towards: 'NRG', stopName: 'Broad & Spring Garden',
    anchor: '17168',
    window: [
      ['17162', 'Broad & Cecil B Moore'], ['143', 'Broad & Girard'], ['17165', 'Broad & Ridge'],
      ['17168', 'Broad & Spring Garden'],
      ['31123', 'Broad & Vine'], ['17170', 'Broad & Race'], ['31564', '15th & Market'],
    ],
  },
  'school-broad-nb': {
    routes: ['4', '16'], mode: 'bus', color: BUS, routeLabel: '4/16', nightOnly: true,
    label: 'Northbound', towards: 'Fern Rock / Cheltenham-Ogontz', stopName: 'Broad & Spring Garden',
    anchor: '17265',
    window: [
      ['17262', 'Broad & Race'], ['17263', 'Broad & Vine'], ['17264', 'Broad & Callowhill'],
      ['17265', 'Broad & Spring Garden'],
      ['17266', 'Broad & Green'], ['17267', 'Broad & Wallace'], ['17268', 'Broad & Ridge'],
    ],
  },
  'school-broad-sb': {
    routes: ['4', '16'], mode: 'bus', color: BUS, routeLabel: '4/16', nightOnly: true,
    label: 'Southbound', towards: 'City Hall / Broad-Pattison', stopName: 'Broad & Spring Garden',
    anchor: '17168',
    window: [
      ['17165', 'Broad & Ridge'], ['17166', 'Broad & Wallace'], ['17167', 'Broad & Green'],
      ['17168', 'Broad & Spring Garden'],
      ['17169', 'Broad & Callowhill'], ['31123', 'Broad & Vine'], ['17170', 'Broad & Race'],
    ],
  },

  // ---- Going home: around Broad & Montgomery (Beasley School of Law) ----
  'home-2-sb': {
    routes: ['2'], mode: 'bus', color: BUS,
    label: 'Southbound', towards: '20th-Johnston', stopName: '17th & Montgomery',
    anchor: '2697',
    window: [
      ['2672', '17th & Diamond'], ['2701', '17th & Norris'], ['3079', '17th & Berks'],
      ['2697', '17th & Montgomery'],
      ['2665', '17th & Cecil B Moore'], ['2704', '17th & Oxford'], ['2686', '17th & Jefferson'],
    ],
  },
  'home-bsl-sb': {
    routes: ['B1'], mode: 'subway', color: BSL, routeLabel: 'B',
    label: 'Southbound', towards: 'NRG', stopName: 'Cecil B. Moore',
    anchor: '1277',
    window: [
      ['142', 'Broad-Allegheny'], ['2439', 'North Philadelphia'], ['1276', 'Susquehanna-Dauphin'],
      ['1277', 'Cecil B. Moore'],
      ['20966', 'Broad-Girard'], ['1278', 'Fairmount'], ['1279', 'Broad-Spring Garden'],
    ],
  },
  'home-2-nb': {
    routes: ['2'], mode: 'bus', color: BUS,
    label: 'Northbound', towards: 'Pulaski-Hunting Park', stopName: '16th & Montgomery',
    anchor: '3047',
    window: [
      ['3038', '16th & Jefferson'], ['3053', '16th & Oxford'], ['2659', '16th & Cecil B Moore'],
      ['3047', '16th & Montgomery'],
      ['2655', '16th & Berks'], ['3051', '16th & Norris'], ['3028', '16th & Diamond'],
    ],
  },
  'home-bsl-nb': {
    routes: ['B1'], mode: 'subway', color: BSL, routeLabel: 'B',
    label: 'Northbound', towards: 'Fern Rock', stopName: 'Cecil B. Moore',
    anchor: '32148',
    window: [
      ['32143', 'Broad-Spring Garden'], ['32146', 'Fairmount'], ['32147', 'Broad-Girard'],
      ['32148', 'Cecil B. Moore'],
      ['32149', 'Susquehanna-Dauphin'], ['32150', 'North Philadelphia'], ['32151', 'Broad-Allegheny'],
    ],
  },
  'home-broad-sb': {
    routes: ['4', '16'], mode: 'bus', color: BUS, routeLabel: '4/16',
    label: 'Southbound on Broad', towards: 'City Hall / Broad-Pattison', stopName: 'Broad & Montgomery',
    anchor: '17161',
    window: [
      ['17158', 'Broad & Diamond'], ['17159', 'Broad & Norris'], ['17160', 'Broad & Berks'],
      ['17161', 'Broad & Montgomery'],
      ['17162', 'Broad & Cecil B Moore'], ['5273', 'Broad & Oxford'], ['17163', 'Broad & Jefferson'],
    ],
  },
};

// ---- Center City and Haddonfield ----
const PATCO = '#BC0035';
const L_BLUE = '#0097D6';
const TROLLEY = '#5A960A';
const patcoEast = [['14', '15-16th & Locust'], ['13', '12-13th & Locust'], ['12', '9-10th & Locust'], ['11', '8th & Market'], ['10', 'Franklin Square'], ['9', 'City Hall (Camden)'], ['8', 'Broadway'], ['7', 'Ferry Avenue'], ['6', 'Collingswood'], ['5', 'Westmont'], ['4', 'Haddonfield'], ['3', 'Woodcrest'], ['2', 'Ashland'], ['1', 'Lindenwold']];
const patcoWest = [...patcoEast].reverse();
const around = (list, anchor, before = 3, after = 3) => {
  const i = list.findIndex(([id]) => id === anchor);
  return list.slice(Math.max(0, i - before), i + after + 1);
};

Object.assign(services, {
  'cc-2-nb': {
    routes: ['2'], mode: 'bus', color: BUS,
    label: 'Northbound', towards: 'Pulaski-Hunting Park', stopName: '16th & Locust',
    anchor: '3042',
    window: [
      ['15404', '16th & Lombard'], ['43', '16th & Pine'], ['3064', '16th & Spruce'],
      ['3042', '16th & Locust'],
      ['3069', '16th & Walnut'], ['2660', '16th & Chestnut'], ['21213', '16th & Market'],
    ],
  },
  'cc-bsl-nb': {
    routes: ['B1', 'B2'], split: true, mode: 'subway', color: BSL, routeLabel: 'B',
    label: 'Northbound', towards: 'Fern Rock', stopName: 'Walnut-Locust',
    anchor: '32140',
    routeStops: { B2: { '32140': '32140', '33030': '32141', '32142': '32142', '32143': '32143' } },
    window: [
      ['32138', 'Ellsworth-Federal'], ['32139', 'Lombard-South'],
      ['32140', 'Walnut-Locust'],
      ['33030', '15th St/City Hall'], ['32142', 'Race-Vine'], ['32143', 'Broad-Spring Garden'], ['32146', 'Fairmount'],
    ],
  },
  'cc-33-nb': {
    routes: ['33'], mode: 'bus', color: BUS,
    label: 'Northbound', towards: '23rd-Venango', stopName: 'Market & 8th',
    anchor: '10338',
    window: [['638', '5th & Market'], ['10338', 'Market & 8th'], ['10341', 'Market & 9th'], ['10257', 'Market & 10th'], ['10258', 'Market & 11th']],
  },
  'cc-patco-eb': {
    routes: ['PATCO'], source: 'patco', dir: '1', mode: 'subway', color: PATCO, routeLabel: 'PATCO',
    label: 'Eastbound', towards: 'Lindenwold', stopName: '15-16th & Locust',
    anchor: '14', window: around(patcoEast, '14', 0, 6),
  },
  'cc-l-eb': {
    routes: ['L1'], mode: 'subway', color: L_BLUE, routeLabel: 'L',
    label: 'Eastbound', towards: 'Frankford', stopName: '15th St/City Hall',
    anchor: '1392',
    window: [['2452', '40th St'], ['2453', '34th St'], ['21532', 'Drexel Station at 30th St'], ['1392', '15th St/City Hall'], ['2455', '13th St'], ['2457', '8th-Market']],
  },
  'cc-l-wb': {
    routes: ['L1'], mode: 'subway', color: L_BLUE, routeLabel: 'L',
    label: 'Westbound', towards: '69th St', stopName: '15th St/City Hall',
    anchor: '32175',
    window: [['32172', '8th-Market'], ['32174', '13th St'], ['32175', '15th St/City Hall'], ['32176', 'Drexel Station at 30th St'], ['32177', '34th St'], ['32178', '40th St']],
  },
  'cc-trolley-wb': {
    routes: ['T1', 'T2', 'T3', 'T4', 'T5'], mode: 'bus', color: TROLLEY, routeLabel: 'T',
    label: 'Westbound', towards: 'West Philly / Darby', stopName: '15th St/City Hall',
    anchor: '20659',
    window: [['283', '13th St'], ['20659', '15th St/City Hall'], ['20660', '19th St'], ['20661', '22nd St']],
  },
  'hf-patco-wb': {
    routes: ['PATCO'], source: 'patco', dir: '0', mode: 'subway', color: PATCO, routeLabel: 'PATCO',
    label: 'Westbound', towards: 'Philadelphia', stopName: 'Haddonfield',
    anchor: '4', window: around(patcoWest, '4'),
  },
});

// "Best way to PATCO" from home: ride the 2 or the B into Center City and
// walk to the 15-16th & Locust PATCO platform.
// Trains are compared by their time at 8th & Market ('11'), which every
// option's train passes, so boarding at different stations is fair.
const patcoPlan = {
  dir: '1', compareStop: '11',
  // Ride on to Haddonfield, then walk to the destination.
  destStop: '4', destWalkMin: 6,
  options: [
    { service: 'school-2-sb', transferStop: '15400', transferName: '17th & Locust', patcoStop: '14', walkMin: 4, walk: 'Walk 1 block East down Locust St' },
    { service: 'school-bsl-sb', transferStop: '1282', transferName: 'Walnut-Locust', patcoStop: '13', walkMin: 5, walk: 'Walk 1 block East down Locust St' },
    { service: 'school-33-sb', transferStop: '18457', transferName: 'Market & 8th', patcoStop: '11', walkMin: 3, walk: 'Same corner, stairs down' },
  ],
};

// "Best from PATCO" in Center City: off the next westbound PATCO train at
// 15-16th & Locust, walk to the 2 or the B and ride home to Spring Garden.
const fromPatcoPlan = {
  dir: '0', compareStop: '11',
  // Board at Haddonfield; homeWalkMin is the walk from the home stop to the door.
  originStop: '4',
  // The badge follows the next westbound train still due at the end of the
  // line (15-16th & Locust), even if it already left Haddonfield.
  endStop: '14',
  options: [
    { service: 'cc-2-nb', patcoStop: '14', walkMin: 4, walk: 'Best exit is 16th St SE', homeStop: '13188', homeName: '16th & Spring Garden', homeWalkMin: 2 },
    { service: 'cc-bsl-nb', patcoStop: '13', walkMin: 5, walk: 'Walk 1 block West up Locust St', homeStop: '32143', homeName: 'Broad-Spring Garden', homeWalkMin: 7 },
    { service: 'cc-33-nb', patcoStop: '11', walkMin: 3, walk: 'Best exit is 8th & Market NE, stop is 150 ft East', homeStop: '14920', homeName: '20th & Spring Garden', homeWalkMin: 7 },
  ],
};

// ---- Go: door-to-door trips between the four areas ----
// Rows that only trips use (they are not in any section).
services['cc-owl-nb'] = {
  routes: ['B1_OWL'], mode: 'bus', color: BSL, routeLabel: 'OWL', nightOnly: true,
  label: 'Northbound', towards: 'Fern Rock', stopName: 'Broad & Locust',
  anchor: '5229',
  window: [['5229', 'Broad & Locust'], ['15941', 'Broad & Walnut'], ['10266', 'Market & 15th'], ['17265', 'Broad & Spring Garden']],
};
services['broad-43-wb'] = {
  ...services['school-43-wb'], stopName: 'Spring Garden & Broad', anchor: '689',
  window: [['689', 'Spring Garden & Broad'], ['22048', 'Spring Garden & 15th'], ['22049', 'Spring Garden & 16th'], ['20412', 'Spring Garden & 17th']],
};

// The areas a trip can start or end in. The phone checks its location against
// these; when circles overlap, the relatively closest center wins.
const places = [
  { id: 'home', name: 'Home', sub: '17th & Spring Garden', lat: 39.9630, lon: -75.1662, radius: 800 },
  { id: 'temple', name: 'School', sub: 'Temple Law', lat: 39.9806, lon: -75.1572, radius: 1000 },
  { id: 'center', name: 'Center City', sub: 'Around Broad & Locust', lat: 39.9500, lon: -75.1630, radius: 1300 },
  { id: 'haddonfield', name: 'Haddonfield', sub: 'PATCO station', lat: 39.8976, lon: -75.0371, radius: 2000 },
];

// Where each service is boarded, for estimating the first walk from the phone's location.
const boardAt = {
  'school-2-nb': [39.962702, -75.164623], 'school-bsl-nb': [39.962374, -75.161388],
  'school-2-sb': [39.963223, -75.166334], 'school-bsl-sb': [39.962392, -75.161471],
  'school-33-sb': [39.963604, -75.169450], 'school-43-eb': [39.962937, -75.166406],
  'school-owl-nb': [39.961990, -75.161366], 'school-owl-sb': [39.962579, -75.161494],
  'home-2-sb': [39.980966, -75.162429], 'home-bsl-sb': [39.978672, -75.157925], 'home-broad-sb': [39.980305, -75.157647],
  'temple-owl-sb': [39.978761, -75.157972],
  'cc-2-nb': [39.948535, -75.167698], 'cc-bsl-nb': [39.948734, -75.164368], 'cc-33-nb': [39.951191, -75.153365],
  'cc-owl-nb': [39.948082, -75.164453], 'cc-patco-eb': [39.948634, -75.167792], 'hf-patco-wb': [39.897640, -75.037141],
};
services['temple-owl-sb'] = {
  ...services['school-owl-sb'], stopName: 'Broad & Cecil B Moore', anchor: '17162',
  window: [['17162', 'Broad & Cecil B Moore'], ['143', 'Broad & Girard'], ['17165', 'Broad & Ridge'], ['17168', 'Broad & Spring Garden']],
};

// Walking minutes from the middle of each area to where a service is boarded,
// used when the phone's location isn't. The walks at home and in Haddonfield
// match patcoPlan / fromPatcoPlan.
const firstWalk = {
  'school-2-nb': 2, 'school-bsl-nb': 7, 'school-2-sb': 1, 'school-bsl-sb': 7, 'school-33-sb': 5, 'school-43-eb': 1, 'school-owl-nb': 7, 'school-owl-sb': 7,
  'home-2-sb': 7, 'home-bsl-sb': 4, 'home-broad-sb': 2, 'temple-owl-sb': 4,
  'cc-2-nb': 3, 'cc-bsl-nb': 2, 'cc-33-nb': 14, 'cc-owl-nb': 2, 'cc-patco-eb': 3, 'hf-patco-wb': patcoPlan.destWalkMin,
};

// A ride: board `service` at its anchor (or at `board`), get off at `off`.
const ride = (service, off, offName, extra = {}) => ({ service, off, offName, ...extra });
const last = (min) => ({ min });
const toCenter = {
  2: (svc) => ride(svc, '15400', '17th & Locust'),
  B: (svc) => ride(svc, '1282', 'Walnut-Locust'),
  OWL: (svc) => ride(svc, '15187', 'Broad & Locust'),
};
const walkTo = (service) => patcoPlan.options.find((o) => o.service === service);
const walkFrom = (service) => fromPatcoPlan.options.find((o) => o.service === service);
// Second leg out to Haddonfield, with the transfer walk before it.
const patcoOut = (like) => {
  const o = walkTo(like);
  return ride('cc-patco-eb', '4', 'Haddonfield', { board: o.patcoStop, transfer: { min: o.walkMin, note: o.walk } });
};
const patcoIn = (like) => ride('hf-patco-wb', walkFrom(like).patcoStop, null);
const offPatco = (like, leg) => ({ ...leg, transfer: { min: walkFrom(like).walkMin, note: walkFrom(like).walk } });
const owlOut = ride('cc-patco-eb', '4', 'Haddonfield', { board: '14', transfer: { min: 4, note: 'Walk 1 block West up Locust St' } });
const owlIn = (off, offName) => ride('cc-owl-nb', off, offName, { transfer: { min: 4, note: 'Walk 1 block East down Locust St' } });
const hfWalk = last(patcoPlan.destWalkMin);

// The 43 along Spring Garden St instead of the walk between home and the B.
// `spares` names the way that walks it: the 43 is listed only when it doesn't
// get there much later than that.
const BY_43 = { spares: 'B' };
const to43 = (leg) => [ride('school-43-eb', '681', 'Spring Garden & Broad'), { ...leg, transfer: { min: 2, note: null } }];
const from43 = (leg) => [leg, ride('broad-43-wb', '20412', 'Spring Garden & 17th', { transfer: { min: 2, note: null } })];

// Every way to make each trip. `night` ones count only while the B is closed.
const tripOptions = {
  'home>temple': [
    { id: '2', legs: [ride('school-2-nb', '3047', '16th & Montgomery')], end: last(5) },
    { id: 'B', legs: [ride('school-bsl-nb', '32148', 'Cecil B. Moore')], end: last(4) },
    { id: '43B', ...BY_43, legs: to43(ride('school-bsl-nb', '32148', 'Cecil B. Moore')), end: last(4) },
    { id: 'OWL', night: true, legs: [ride('school-owl-nb', '17277', 'Broad & Cecil B Moore')], end: last(4) },
  ],
  'temple>home': [
    { id: '2', legs: [ride('home-2-sb', '33', '17th & Spring Garden')], end: last(1) },
    { id: 'B', legs: [ride('home-bsl-sb', '1279', 'Broad-Spring Garden')], end: last(7) },
    { id: 'B43', ...BY_43, legs: from43(ride('home-bsl-sb', '1279', 'Broad-Spring Garden')), end: last(1) },
    { id: '4/16', legs: [ride('home-broad-sb', '17168', 'Broad & Spring Garden')], end: last(7) },
    { id: 'OWL', night: true, legs: [ride('temple-owl-sb', '17168', 'Broad & Spring Garden')], end: last(7) },
  ],
  'home>center': [
    { id: '2', legs: [toCenter[2]('school-2-sb')], end: last(0) },
    { id: 'B', legs: [toCenter.B('school-bsl-sb')], end: last(0) },
    { id: '43B', ...BY_43, legs: to43(toCenter.B('school-bsl-sb')), end: last(0) },
    { id: 'OWL', night: true, legs: [toCenter.OWL('school-owl-sb')], end: last(0) },
  ],
  'temple>center': [
    { id: '2', legs: [toCenter[2]('home-2-sb')], end: last(0) },
    { id: 'B', legs: [toCenter.B('home-bsl-sb')], end: last(0) },
    { id: 'OWL', night: true, legs: [toCenter.OWL('temple-owl-sb')], end: last(0) },
  ],
  'center>home': [
    { id: '2', legs: [ride('cc-2-nb', '13188', '16th & Spring Garden')], end: last(2) },
    { id: 'B', legs: [ride('cc-bsl-nb', '32143', 'Broad-Spring Garden')], end: last(7) },
    { id: 'B43', ...BY_43, legs: from43(ride('cc-bsl-nb', '32143', 'Broad-Spring Garden')), end: last(1) },
    { id: '33', legs: [ride('cc-33-nb', '14920', '20th & Spring Garden')], end: last(7) },
    { id: 'OWL', night: true, legs: [ride('cc-owl-nb', '17265', 'Broad & Spring Garden')], end: last(7) },
  ],
  'center>temple': [
    { id: '2', legs: [ride('cc-2-nb', '3047', '16th & Montgomery')], end: last(5) },
    { id: 'B', legs: [ride('cc-bsl-nb', '32148', 'Cecil B. Moore')], end: last(4) },
    { id: 'OWL', night: true, legs: [ride('cc-owl-nb', '17277', 'Broad & Cecil B Moore')], end: last(4) },
  ],
  'center>haddonfield': [{ id: 'PATCO', legs: [ride('cc-patco-eb', '4', 'Haddonfield')], end: hfWalk }],
  'haddonfield>center': [{ id: 'PATCO', legs: [ride('hf-patco-wb', '14', null)], end: last(0) }],
  'home>haddonfield': [
    { id: '2', legs: [toCenter[2]('school-2-sb'), patcoOut('school-2-sb')], end: hfWalk },
    { id: 'B', legs: [toCenter.B('school-bsl-sb'), patcoOut('school-bsl-sb')], end: hfWalk },
    { id: '43B', ...BY_43, legs: [...to43(toCenter.B('school-bsl-sb')), patcoOut('school-bsl-sb')], end: hfWalk },
    { id: '33', legs: [ride('school-33-sb', '18457', 'Market & 8th'), patcoOut('school-33-sb')], end: hfWalk },
    { id: 'OWL', night: true, legs: [toCenter.OWL('school-owl-sb'), owlOut], end: hfWalk },
  ],
  'temple>haddonfield': [
    { id: '2', legs: [toCenter[2]('home-2-sb'), patcoOut('school-2-sb')], end: hfWalk },
    { id: 'B', legs: [toCenter.B('home-bsl-sb'), patcoOut('school-bsl-sb')], end: hfWalk },
    { id: 'OWL', night: true, legs: [toCenter.OWL('temple-owl-sb'), owlOut], end: hfWalk },
  ],
  'haddonfield>home': [
    { id: '2', legs: [patcoIn('cc-2-nb'), offPatco('cc-2-nb', ride('cc-2-nb', '13188', '16th & Spring Garden'))], end: last(2) },
    { id: 'B', legs: [patcoIn('cc-bsl-nb'), offPatco('cc-bsl-nb', ride('cc-bsl-nb', '32143', 'Broad-Spring Garden'))], end: last(7) },
    { id: 'B43', ...BY_43, legs: [patcoIn('cc-bsl-nb'), ...from43(offPatco('cc-bsl-nb', ride('cc-bsl-nb', '32143', 'Broad-Spring Garden')))], end: last(1) },
    { id: '33', legs: [patcoIn('cc-33-nb'), offPatco('cc-33-nb', ride('cc-33-nb', '14920', '20th & Spring Garden'))], end: last(7) },
    { id: 'OWL', night: true, legs: [ride('hf-patco-wb', '14', null), owlIn('17265', 'Broad & Spring Garden')], end: last(7) },
  ],
  'haddonfield>temple': [
    { id: '2', legs: [patcoIn('cc-2-nb'), offPatco('cc-2-nb', ride('cc-2-nb', '3047', '16th & Montgomery'))], end: last(5) },
    { id: 'B', legs: [patcoIn('cc-bsl-nb'), offPatco('cc-bsl-nb', ride('cc-bsl-nb', '32148', 'Cecil B. Moore'))], end: last(4) },
    { id: 'OWL', night: true, legs: [ride('hf-patco-wb', '14', null), owlIn('17277', 'Broad & Cecil B Moore')], end: last(4) },
  ],
};

const sections = [
  {
    id: 'school', title: 'From home',
    groups: [
      { title: 'Daily drivers', services: ['school-2-nb', 'school-bsl-nb'] },
      { title: 'Other departures', services: ['school-owl-nb', 'school-owl-sb', 'school-broad-nb', 'school-broad-sb', 'school-43-eb', 'school-43-wb', 'school-33-sb', 'school-2-sb', 'school-bsl-sb'] },
    ],
  },
  {
    id: 'home', title: 'From Temple',
    groups: [
      { title: 'Daily drivers', services: ['home-2-sb', 'home-bsl-sb'] },
      { title: 'Other departures', services: ['home-broad-sb', 'home-bsl-nb'] },
    ],
  },
  {
    id: 'center', title: 'From Center City',
    groups: [
      { title: 'Daily drivers', services: ['cc-2-nb', 'cc-bsl-nb', 'cc-33-nb', 'cc-patco-eb'] },
      { title: 'Other departures', services: ['cc-l-eb', 'cc-l-wb', 'cc-trolley-wb'] },
    ],
  },
  {
    id: 'haddonfield', title: 'From Haddonfield',
    groups: [
      { title: 'Daily drivers', services: ['hf-patco-wb'] },
    ],
  },
];

// Which alerts are "high priority": ones that touch the ends of the daily
// commute on the daily-driver routes. An alert on one of these routes is
// high priority when its text names a street or station near her stops, or
// when it is a line-wide disruption (a suspension, severe delays, shuttle
// buses). Everything else is shown as a caution triangle on the route.
const commuteWatch = {
  '2': {
    // 16th/17th St near Spring Garden, and near Montgomery (Temple).
    near: ['Spring Garden', 'Green', 'Hamilton', 'Callowhill', 'Mt\\.? Vernon', 'Mount Vernon',
      'Montgomery', 'Cecil B\\.? Moore', 'Berks', 'Oxford', 'Norris', 'Diamond'],
    disruptive: ['NO_SERVICE', 'REDUCED_SERVICE', 'SIGNIFICANT_DELAYS'],
  },
  B1: {
    near: ['Spring Garden', 'Cecil B\\.? Moore'],
    disruptive: ['NO_SERVICE', 'REDUCED_SERVICE', 'SIGNIFICANT_DELAYS', 'DETOUR'],
  },
};

// East-west cross streets in north-to-south order along the 16th/17th/Broad
// corridor (from SEPTA's stop lists for the 2 and the 4). Used to explain
// detours in blocks: "turns at Diamond, 3 blocks north of Montgomery".
const crossStreets = [
  'Lehigh', 'Huntingdon', 'Cumberland', 'York', 'Dauphin', 'Susquehanna', 'Diamond', 'Norris', 'Berks',
  'Montgomery', 'Cecil B Moore', 'Oxford', 'Jefferson', 'Master', 'Thompson', 'Girard', 'Poplar', 'Parrish',
  'Brown', 'Fairmount', 'Wallace', 'Mt Vernon', 'Green', 'Spring Garden', 'Hamilton', 'Callowhill', 'Vine',
];
// Streets that run north-south through that corridor.
const avenues = ['Broad', '15th', '16th', '17th', '18th', '19th', '20th'];

module.exports = { services, sections, commuteWatch, crossStreets, avenues, SERVICE_NAMES, patcoPlan, fromPatcoPlan, places, boardAt, firstWalk, tripOptions };
