# SEPTA commute board

A small mobile page with live SEPTA departures for a commute between
17th & Spring Garden and Temple's Beasley School of Law. Live at
https://septa.lenny.zone.

- Two sections on one page: **From home** (17th & Spring Garden) and **From Temple** (Beasley School of Law) ("From home" stays on top until Temple Law's spring classes start on Jan 11, 2027; after that, whichever fits the time of day comes first).
- Each section has **Daily drivers** (Route 2 and the BSL) and **Other departures**
  (the 43 on Spring Garden, the 33 on 19th/20th, the 4/16 on Broad, and the 2/BSL going the other way).
- High-priority alerts sit at the very top: ones on the 2 or BSL that name a street or station near her stops at either end, or that are line-wide disruptions (rules in `commuteWatch` in `config.js`). Every other active alert, detour or advisory is a small ⚠ on the affected rows (red if serious), with the full text when the row is tapped. Alerts that say NB/SB only mark rows going that way. Detour text ("SB via 17th, Left on Diamond, Right on Broad, …") is parsed into a one-line headline, and when the turn-off is at or before a stop on the page that row says it is skipped.
- Pull down from the top to refresh (works when saved to the home screen, where Safari's own pull-to-refresh is missing). It also refreshes every 30 s and whenever the app is reopened.
- Overnight, once the B has closed (no B1 train within 40 min), "From home" adds the B Owl bus and the 4/16 on Broad & Spring Garden in both directions, and any other row with nothing leaving in the next hour is hidden. B rows always stay.
- **Best for PATCO** badge (From home): on the 2 or B southbound row, whichever of the next few departures makes the earliest eastbound PATCO at 15-16th & Locust (the 2 via 17th & Locust or the B via Walnut-Locust to 12-13th & Locust, or the 33 via Market & 8th to 8th & Market; plus a short walk; trains compared at 8th & Market), leaving latest. **Best from PATCO** (Center City): off the next westbound PATCO, whichever of the 2 north, B north or 33 (from 8th & Market) gets home to Spring Garden first.
- Each PATCO badge shows the transfer time (from stepping off one vehicle to the other leaving). Expanding the badged row shows the connection step by step: where to get off and when, the walk (minutes and a one-line direction, set per transfer in `config.js`), the wait, and when the train or bus leaves.
- Tight connections: when an earlier train or bus is only catchable by hurrying (about half the walk time, at least 2 min), the badge adds “run for <time>” and the expanded steps gain an italic “If you run” column.
- The steps run door to door: to PATCO they continue to the Haddonfield arrival plus a 6-minute walk; from PATCO they start with the train leaving Haddonfield and end with the walk home from the stop (7 min from Broad & Spring Garden; 2 min from 16th and 7 min from 20th are estimates). "Best from PATCO" follows the next westbound train still due at 15-16th & Locust (even if it already left Haddonfield) and picks the line that gets you to the door first.
- **From Center City**: 2 north at 16th & Locust, B north from Walnut-Locust (local and express), 33 at Market & 8th, PATCO east; others are the L both ways and westbound trolleys at 15th St/City Hall.
- **From Haddonfield**: PATCO westbound.
- The big number is minutes until the next departure at the stop she uses. Tap a row to see
  times at three stops before and after it for the next three trips.

## Go

The green **Go** button plans a door-to-door trip between the four areas (Home, School, Center City,
Haddonfield). The phone's location picks the start if it is inside one of them (`places` in `config.js`);
otherwise it asks. The location itself never leaves the phone: it only sends walking minutes to each stop.

- The ways to make each trip are listed by hand in `tripOptions` in `config.js`; `trips.js` finds the
  departures. There is no general routing.
- "Best way" is the soonest arrival with each minute of walking counted as half a minute more (`WALK_COST` in
  `trips.js`); the PATCO badges rank the same way. Durations are door to door.
  Each change of vehicle counts as 3 minutes.
- The 43 between home and the B is offered next to walking it, unless it gets there over 10 minutes later. A trip
  shows the two side by side for the same B train.
- A trip keeps its vehicles after they leave. Times keep updating; a later ride changes only if its
  connection breaks (late or canceled), if a sooner one opens up before the transfer, or if
  "Missed it" / "I made the …" is tapped, or a connection is moved with its "Later" / "Earlier" button (it then stays put).
- It is saved on the phone (`localStorage`) for 2 hours, or 30 minutes past arrival if that is later. It can be
  minimized to a bar or ended with ✕. `sw.js` keeps a copy of the page so it reopens without signal.

## Data

No API key needed.

- Buses: SEPTA's GTFS-realtime TripUpdates feed (`/gtfsrt/septa-pa-us/Trip/rtTripUpdates.pb`),
  which has GPS-based predictions for every remaining stop of every running trip. Shown with a green dot.
- Alerts and detours: the v2 alerts API (`/api/v2/alerts/`), filtered to the page's routes and to what is active now, cached 2 min.
- Trips that have not started yet, and the whole Broad Street Line (SEPTA publishes no realtime
  feed for it), come from the BusSchedules API and are marked "s" for scheduled.

The server (`server.js`, no dependencies) caches the realtime feed for 20 s and schedules for 60 s.
Stops are configured in `config.js`; ids come from `route_stops.txt` in SEPTA's GTFS
(https://www3.septa.org/developer/gtfs_public.zip).

PATCO publishes no realtime data, so its times come from its GTFS schedule
(`patco.js`, downloaded daily, with a bundled copy in `data/` as a fallback).

## Run

    node server.js        # http://localhost:8080
    npm test

## Deploy

Runs on lenny.zone through the container dispenser as the `septa` app: a stock
`node:22-alpine` container that downloads this repo at a pinned commit and starts
`server.js` (see `deploy/start.sh`). To ship a new version, redeploy with `REF` set to the new commit.
The `Dockerfile` builds the same thing as an image if that is ever preferred.
