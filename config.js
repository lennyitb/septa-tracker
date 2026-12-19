// Which services show up on the page, and where.
//
// Stop ids come from SEPTA's GTFS feed (route_stops.txt in google_bus.zip,
// https://www3.septa.org/developer/gtfs_public.zip). Each service has an
// `anchor` stop (the one the big "N min" number is for) and a `window` of
// stops around it, in travel order, shown when the service is tapped.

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
    label: 'Northbound', towards: 'Fern Rock', stopName: 'Spring Garden',
    anchor: '32143',
    window: [
      ['32140', 'Walnut-Locust'], ['33030', 'City Hall'], ['32142', 'Race-Vine'],
      ['32143', 'Spring Garden'],
      ['32146', 'Fairmount'], ['32147', 'Girard'], ['32148', 'Cecil B. Moore'],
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
    label: 'Southbound', towards: 'NRG', stopName: 'Spring Garden',
    anchor: '1279',
    window: [
      ['1277', 'Cecil B. Moore'], ['20966', 'Girard'], ['1278', 'Fairmount'],
      ['1279', 'Spring Garden'],
      ['1280', 'Race-Vine'], ['33029', 'City Hall'], ['1282', 'Walnut-Locust'],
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
    routes: ['B1_OWL'], mode: 'bus', color: BSL, routeLabel: 'B Owl', nightOnly: true,
    label: 'Northbound', towards: 'Fern Rock', stopName: 'Broad & Spring Garden',
    anchor: '17265',
    window: [
      ['10266', 'Market & 15th'], ['17262', 'Broad & Race'], ['17263', 'Broad & Vine'],
      ['17265', 'Broad & Spring Garden'],
      ['17268', 'Broad & Ridge'], ['164', 'Broad & Girard'], ['17277', 'Broad & Cecil B Moore'],
    ],
  },
  'school-owl-sb': {
    routes: ['B1_OWL'], mode: 'bus', color: BSL, routeLabel: 'B Owl', nightOnly: true,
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
      ['142', 'Allegheny'], ['2439', 'North Philadelphia'], ['1276', 'Susquehanna-Dauphin'],
      ['1277', 'Cecil B. Moore'],
      ['20966', 'Girard'], ['1278', 'Fairmount'], ['1279', 'Spring Garden'],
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
      ['32143', 'Spring Garden'], ['32146', 'Fairmount'], ['32147', 'Girard'],
      ['32148', 'Cecil B. Moore'],
      ['32149', 'Susquehanna-Dauphin'], ['32150', 'North Philadelphia'], ['32151', 'Allegheny'],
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

const sections = [
  {
    id: 'school', title: 'From home',
    groups: [
      { title: 'Daily drivers', services: ['school-2-nb', 'school-bsl-nb'] },
      { title: 'Other departures', services: ['school-owl-nb', 'school-owl-sb', 'school-broad-nb', 'school-broad-sb', 'school-43-eb', 'school-43-wb', 'school-33-sb', 'school-33-nb', 'school-2-sb', 'school-bsl-sb'] },
    ],
  },
  {
    id: 'home', title: 'From Temple',
    groups: [
      { title: 'Daily drivers', services: ['home-2-sb', 'home-bsl-sb'] },
      { title: 'Other departures', services: ['home-broad-sb', 'home-bsl-nb'] },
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

module.exports = { services, sections, commuteWatch, crossStreets, avenues, SERVICE_NAMES };
