# Report pre-build, Stage 1 (4 a.m. run + Trip Timing & Gap + Loading (Chart)) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Trip Timing & Gap and Loading Equipment-wise (Chart) open in a few seconds on the default dates, from mine-day
pieces of saved cards made ready at 04:00 IST and kept current during the day, with every step worked out on the server.

**Architecture:** A generic piece store (`mis_report_pieces`) holds, per family / mine / date, a packed piece and the
fingerprint of what it was made from. Family `logbooks` = that mine-day's saved VLB/ELB cards exactly as the
`parts=logbooks` reading reads them. A worker thread joins the pieces into the same reading the browser gets today and
answers each step from a pure view function extracted from the two screens. A 04:00 IST run and a 10-minute catch-up
keep the pieces current.

**Tech Stack:** Node 22 ESM, Express, PostgreSQL (`pg`), `node:worker_threads`, React 18, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-03-4am-report-prebuild-design.md`

## Global Constraints

- Default dates are not changed in Stage 1 (dashboard already yesterday-10..yesterday; menu dates change in Stage 3).
- Figures, steps, columns and words of both reports must stay exactly as today ("A report's figure differing from what
  the same report shows without the ready pieces" is an anti-goal).
- A login limited to some mines sees only its mines: pieces are per mine; every record is filtered with
  `siteAllowed(scope, data.location)` after the join, as `/api/reports/operations` does.
- Personal exception rules (Trip Timing) are per login and never stored on the server; they come with each request.
- `REPORT_PREBUILD=0` turns off the run, the catch-up and the use of pieces (everything read live).
- New routes live under `/api/reports/…` (Reports right in `misRequestAllowed`); a test proves a site MIS login can call them.
- The loading line keeps starting "Loading" while a first answer is awaited (the dashboard waits on it, `PANEL_OPEN_WAIT_MS`).
- Every list put into a fingerprint or key is sorted first (PR 605 lesson); fake-database tests shuffle row order.
- 04:00 IST nightly, 45 days kept, catch-up every 10 min within yesterday-10..yesterday, stop the nightly before 07:00 IST.
- `/api/health` → `performance.prebuild` with last run start/end, pieces built, failures, bytes.
- Owner comment style: plain English, dated owner rules, explain why.

## Review Focus

1. A card saved, corrected or deleted after 04:00 → its mine-day is rebuilt on the next open; figures equal a live build.
2. A trip handed over to the next shift's card (half trips) → linked exactly as today, also when the partner card lies
   outside the dates (linking stays live at the join).
3. A site login (one mine) opening the report → no other mine's rows, options, totals or overlaps.
4. A release / restart in the middle of the 04:00 run → the run continues with what is missing; nothing runs twice on the
   same date across the two slots.
5. "All sites → All dates → All categories → All delays" (the largest step) still answers, as today, with every row.

---

### Task 1: The piece store

**Files:**
- Create: `server/services/report-pieces.mjs`
- Modify: `server/services/row-security.mjs` (policy for `mis_report_pieces`, as for `mis_operations_day_records`)
- Modify: the schema list that runs `OPERATIONS_DAY_STORE_SCHEMA` (same place)
- Test: `test/report-pieces.test.mjs`

**Interfaces:**
- Produces:
  - `REPORT_PIECES_SCHEMA` (SQL): table `mis_report_pieces(family TEXT, scope TEXT, site TEXT, book_date DATE, fingerprint TEXT,
    piece BYTEA, rows INTEGER, bytes INTEGER, build_ms INTEGER, built_at TIMESTAMPTZ DEFAULT NOW(), PRIMARY KEY(family,scope,site,book_date))`.
  - `reportPrebuildEnabled(env=process.env) → boolean` (`env.REPORT_PREBUILD!=='0'`).
  - `readPieces(client,{family,scope='*',from,to}) → Map<'site|date',{fingerprint,piece:Buffer}>`
  - `writePieces(client,family,list:[{scope='*',site,date,fingerprint,value,rows,buildMs}]) → {written,bytes}` (packs `value` with `packJson`).
  - `unpackPiece(buffer) → any` (wraps `unpackJson`).
  - `purgePieces(client,{family,before}) → number`
  - `pieceKey(site,date) → string` (`site+'|'+date`, site as written on the card).

- [ ] **Step 1:** Test `writePieces then readPieces returns the same value and fingerprint` (fake client storing rows), `readPieces keeps only the dates asked`, `purgePieces deletes rows before the date`.
- [ ] **Step 2:** Run `node --test test/report-pieces.test.mjs` → FAIL (module missing).
- [ ] **Step 3:** Implement with `packJson`/`unpackJson` from `server/rules/packed-json.mjs`; `INSERT … ON CONFLICT (family,scope,site,book_date) DO UPDATE`.
- [ ] **Step 4:** Add the RLS policy line beside `mis_operations_day_records` in `row-security.mjs`; extend its test if it lists tables.
- [ ] **Step 5:** Run the test file and `test/row-security*.test.mjs` → PASS. Commit.

### Task 2: Family `logbooks` (pieces of saved cards)

**Files:**
- Create: `server/services/logbook-pieces.mjs`
- Modify: `server/routes/log-book.mjs:442-490` (the reading body moves into a function the route and Task 4 share)
- Test: `test/logbook-pieces.test.mjs`

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - `LOGBOOK_PIECE_FORM` = `'logbooks-v1|'+sha1(sorted TIMING_UNUSED_CARD_FIELDS)` (fields cut change → every piece rebuilt).
  - `logbookDaySignatures(client,{from,to}) → Map<pieceKey,{site,date,fingerprint}>`: one grouped query on `mis_log_books`
    (`book_type IN ('vehicle','equipment')`, not deleted, ≥ 2026-11-01) by `site, book_date`: `count, sum(id), sum(revision)`,
    fingerprint = `FORM|n:ids:revs`.
  - `readLogbookRows(client,{from,to},{useStore,store=true}) → {rows,stats:{stored,built,ms}}`: rows = exactly
    `SELECT id,book_no,book_type,data - $fields AS data … ORDER BY book_date,id` for the dates; matching pieces come from
    the store, the other site-days are read live (one query for all of them) and written back as pieces when `store`.
  - `buildLogbookPieces(client,days:[{site,date,fingerprint}]) → {written,bytes}` (used by the nightly run, Task 6).
  - `timingReading(client,{from,to,scope,login},deps) → {records,assets,shifts,batches,fleet,pulseBreakdowns,pulseBreakdownsError,stats}`:
    the body of today's route for `parts=logbooks` with `sourceRecords` from `readLogbookRows`; linking
    (`withVlbTripHandovers`), `logBooksForTiming`, masters, batches, fleet and Pulse BD stay live, unchanged.

- [ ] **Step 1:** Test `readLogbookRows from pieces equals a live read` — fake client with 3 sites × 4 days of cards in shuffled
  order; first call stores pieces, second call reads all from pieces; `rows` deep-equal the live query's rows in `book_date,id` order.
- [ ] **Step 2:** Test `a card changed after the pieces were stored is read live and stored again` (revision +1 on one card → stats `{stored:11,built:1}` for 12 site-days).
- [ ] **Step 3:** Test `a deleted card and a new card each rebuild only their site-day`.
- [ ] **Step 4:** Test `REPORT_PREBUILD=0 reads everything live and writes nothing`.
- [ ] **Step 5:** Run → FAIL. Implement. Run → PASS.
- [ ] **Step 6:** Move the route body into `timingReading`; `/api/reports/operations?parts=logbooks` calls it (answer unchanged);
  run `node --test test/trip-timing-reading.test.mjs test/loading-machine-report.test.mjs test/operations-steps-api.test.mjs` → PASS. Commit.

### Task 3: Step views as pure functions

**Files:**
- Create: `shared/trip-timing-steps.mjs`, `shared/loading-machine-steps.mjs`
- Modify: `src/trip-timing-report.jsx` (inline derivations → `timingView` / `overlapView`), `src/loading-machine-report.jsx` (→ `loadingView`)
- Test: `test/trip-timing-steps.test.mjs`, `test/loading-machine-steps.test.mjs`

**Interfaces:**
- Produces:
  - `timingView(entries,{mode,site,slot,category,group,item,band,card,loading}) → {level,sites,shifts,shiftsListed,categories,categoriesListed,lines,listed,delayed,delayedCounts,cardEntries}`
    — exactly the values `TripTimingReport` computes today between `const sites=` and `const level=` (entries = after
    exception time; `loading` = machine filter; `delayedCounts` = `{all, b1, b2, b3, given}` for the Step 5 chips).
  - `overlapView(entries,{matches,site,slot,box,pairId}) → {level,sites,slots,slotPairs,listed,pair,cardRows,slotTotal}` — the values `OverlapSteps` computes.
  - `loadingView(entries,{site,slot,category,item,strip,only,band,upper,card,bdShift,bdRequest,chartAll},records) → {…}` — every value
    `LoadingMachineReport` and `BdHoursReport` derive from `entries`/`records` for the open steps (names as in the component).
  - Values must be JSON-safe (no functions, Maps or Sets) so the server can send them.

- [ ] **Step 1:** Tests compare the view functions with a reference copy of today's inline code (kept in the test file) for
  every level 1–6, both modes, three groups, each band, `EVERY` at each level, exception on/off, loading filter on/off, on a
  made-up reading of 3 sites × 3 days with overlaps and half trips.
- [ ] **Step 2:** Run → FAIL. Extract the functions; the screens call them (no visible change).
- [ ] **Step 3:** Run the new tests plus `test/trip-timing-report.test.mjs test/trip-timing-identity-overlap.test.mjs test/loading-machine-report.test.mjs test/bd-hours-report.test.mjs test/step-heading-back.test.mjs test/report-step-style.test.mjs` → PASS. Commit.

### Task 4: The timing steps engine and route

**Files:**
- Create: `server/services/timing-steps-engine.mjs`, `server/services/timing-steps-worker.mjs`, `server/routes/timing-steps-api.mjs`
- Modify: `server/routes/log-book.mjs` (register next to `registerOperationsSteps`)
- Test: `test/timing-steps-api.test.mjs`, `test/timing-steps-worker.test.mjs`

**Interfaces:**
- Consumes: Task 2 `timingReading`, Task 3 view functions, `tripEntries`, `withExceptionTime`, `machineShifts`,
  `normalise`, `filterRecords`, `reportRecords`, `buildOperationReport`, `operationFilterOptions`.
- Produces:
  - `POST /api/reports/timing/steps` body `{id:'timing'|'loading', from, to, filters:{site,shift,asset,employee,workOrder,loading},
    state:{…view state}, rules?:[…] (timing, exception view on), options?:boolean, rows?:boolean, fresh?:boolean}` →
    `{id, range, view, totals:{logbooks,assets,trips,reportRows}, options?, rows?:{columns,rows}, pulseBreakdownsError, stats:{stored,built,readMs,buildMs,ms,held:boolean,readySince}}`.
  - Reading key = `JSON.stringify([from,to,scopeSites sorted,piece fingerprints sorted,mastersMark])`; a held reading is
    used while its key is the same (no 3-minute limit), at most 3 readings, oldest dropped.
  - `createTimingRunner()` like `createStepsRunner` (worker, fallback to this thread, `TIMING_STEPS_WORKER=0` off).
  - `prime({from,to})` → loads the all-mines reading (used by Task 6 after the nightly run).

- [ ] **Step 1:** Route tests (fake pool + stub reading): first press loads once, second press with another state reads
  nothing; a site login gets only its mine's rows and options; `fresh` reads again; 400 on bad dates; loading answer carries
  `pulseBreakdownsError`; `misRequestAllowed(siteLogin(['Reports']),{path:'/api/reports/timing/steps',method:'POST'})` is true
  and false without Reports.
- [ ] **Step 2:** Worker test: the answer of every state equals `timingView`/`loadingView` run on the same reading in the test.
- [ ] **Step 3:** Run → FAIL. Implement. Run → PASS. Commit.

### Task 5: Screens ask the server per step

**Files:**
- Create: `src/timing-steps-client.mjs`
- Modify: `src/operations-reports.jsx` (ids `timing`, `loading`), `src/trip-timing-report.jsx`, `src/loading-machine-report.jsx`
- Test: `test/timing-steps-client.test.mjs`, existing screen tests

**Interfaces:**
- Consumes: Task 4 route.
- Produces: `useTimingSteps({id,filters,state,rules,token,reload,enabled}) → {view,totals,options,busy,error,startedAt,stats}`;
  `fetchTimingRows(...)` for the "All trip rows" / "All machines list" tab (asked only when that tab is pressed).
- Screens take `view` (server) or `records` (local, as today, kept for tests); one rendering path.
- Loading line while the first answer is awaited: "Loading the report… N s" (starts with "Loading"); after: header says
  "loaded in N s · ready since HH:MM" or "· M mine-days updated now".

- [ ] **Step 1:** Client test: a state change aborts the older request; the previous view stays on screen while the next loads; an error shows the server's words.
- [ ] **Step 2:** Screen tests: with a stubbed `fetch`, Step 1→6 presses render the same tables as local mode for the same reading.
- [ ] **Step 3:** Run → FAIL. Implement. Run the screen tests listed in Task 3 → PASS. Commit.

### Task 6: The 04:00 run and the catch-up

**Files:**
- Create: `server/services/report-prebuild.mjs`
- Modify: `server.mjs` (start beside `operationsDayStoreSweep`; health `performance.prebuild`)
- Test: `test/report-prebuild.test.mjs`

**Interfaces:**
- Consumes: Task 2 `logbookDaySignatures`, `buildLogbookPieces`; Task 1 `readPieces`, `purgePieces`; Task 4 `prime`.
- Produces: `reportPrebuild({pool,ensure,now,log,runner,intervalMs=10*60000,nightlyMinutes=4*60,stopMinutes=7*60,keepDays=45,perPass=40,isLive}) → {start,stop,runOnce,stats}`;
  claim row in `app_settings` key `report_prebuild_nightly` `{date,startedAt,doneAt,built,failed,bytes}`; advisory lock
  `hashtext('mis_report_pieces')`.

- [ ] **Step 1:** Tests (fake clock and fake store): at 03:59 IST nothing; at 04:00 builds yesterday-10..yesterday newest first,
  then the rest of 45 days; a second server at 04:00 skips (claim taken); restart at 04:20 continues with what is missing
  and does not rebuild what matches; at 07:00 the nightly stops; catch-up at 10:10 rebuilds only changed site-days of the 11
  days, at most `perPass`; rows older than 45 days purged; `REPORT_PREBUILD=0` does nothing; not on the staging slot.
- [ ] **Step 2:** Run → FAIL. Implement. Run → PASS.
- [ ] **Step 3:** Health test: `/api/health` shows `performance.prebuild`. Commit.

### Task 7: Whole check and PR

- [ ] Local PostgreSQL run (runner in `.local/run-pg-test.mjs`, see memory note): store, RLS for a site scope, claim row.
- [ ] Full test suite in batches (`xargs -n 60`); the 3 known PC-only failures are not counted.
- [ ] Local screen preview (vite + stubbed fetch) of Sr 2 and Sr 4: Step 1→6, overlaps, personalised view, All trip rows.
- [ ] `npm run build` passes.
- [ ] Open the PR (Stage 1) with the measured local timings; merge only on his yes naming the PR number.
