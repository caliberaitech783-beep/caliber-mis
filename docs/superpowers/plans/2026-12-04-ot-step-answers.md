# OT & Multiple Duties step answers (Stage 2b) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The OT & Multiple Duties screen (both sub-tabs, and dashboard Sr 3) stops downloading the whole OT answer (about 143 MB on live for a month of every site). The browser asks the server for the steps on screen, and the server answers from a joined reading it keeps.

**Architecture:** The step arithmetic that lives in `otOverview` / `otShiftOverview` (src/manpower-reports.jsx) moves unchanged into a pure module, `shared/ot-steps.mjs`. A step worker (`ot-steps-engine.mjs`, built like `timing-steps-engine.mjs`) keeps the joined OT reading. The reading is joined from the kept date pieces of Stage 2, and its key is made of the dates' own keys. The worker answers each press with that module. The screen renders the rows it is sent. The old `GET /api/reports/manpower?view=ot` stays for MIS-HR OT (Live).

**Tech Stack:** Node 22 ESM, Express, `node:worker_threads`, React (no new dependency), `node:test`.

**Spec:** docs/superpowers/specs/2026-12-03-4am-report-prebuild-design.md: line 216 ("The 143 MB OT answer becomes step answers (only the step on screen)"), §8.6 and §8.9. §12 leaves the piece shapes to the builder.

## Global Constraints

- **No figure changes.** Every row, count, percentage, order and label on both sub-tabs must stay as the screen computes them today. The model is moved code, not rewritten code.
- **Same sites as today.** A press answers only inside the caller's sites (`req.logBookScope`).
  - The reading is built with `site:''`, as the screen's query is today.
  - The Site selection narrows the sites list, as `otSites` does in the container today.
- **Every new `/api` route must pass `misRequestAllowed`.** `/api/reports/...` passes through the `'/api/report'` prefix rule ('Reports'); a test pins this.
- **The press is a `POST` with a JSON body,** as `/api/reports/timing/steps`.
- **One press at a time on the screen.** A new press aborts the one before it; only the newest answer is kept.
- **The step worker:**
  - Off the main thread. `OT_STEPS_WORKER=0` runs the engine on the main thread.
  - Heap `OT_STEPS_WORKER_MB` (default 1536).
  - Readings `OT_STEPS_READINGS_MB` (default 300, counted in bytes of the date pieces' unpacked text).
  - At most 3 readings. A reading unused for 4 h is let go.
  - A worker that ran out of memory fails its presses with 503 and is not replaced by the main thread.
- **Freshness as today.** The plan of a press (the date keys) is shared and kept 15 s by the report lane. Refresh (`fresh`) plans again without the lane's kept result. A changed card changes a date key, so the next press after 15 s gets a new reading ("Show at once").
- **`scopes.note(sites)` is called at every press,** so the 4 a.m. warm keeps building OT pieces for that site list.
- **`REPORT_PREBUILD=0` still works.** Every date gets a key (`plan.key`), kept or not; only kept dates are stored.
- **MIS-HR OT (Live) keeps the whole answer in this PR.** Its Excel needs the whole model; its own step answer is a later stage.
- **House rules:**
  - Write SQL and regex that hold `$` with Edit/Write, never through bash quoting.
  - Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
  - Code comments follow the file's style: why, with the owner's words and dates where they exist.

## Review Focus

1. **Two-site cases.** Shift-wise Step 3 (`pairsOf`), Step 6 (`caseDuties`) and the review dialog read duties at another site. With one site open, those rows must still carry the other site's shift, door and card numbers.
2. **A one-site login.** No answer may hold a duty, case, exception or site of another site. This includes the review dialog's linked duties, Dhruv lines and the "All sites" line.
3. **A quick second press.** The answer of an older press never replaces a newer one. A mode or log-book switch never shows Step 1 of one choice with Step 2 of another.
4. **Thread failures.** A worker restart or a let-go reading means the press reads again (`missing`). Out of memory means 503 with words, and the next press starts a new worker.
5. **Refresh and a card saved since.** Refresh plans again. A changed date key gives a new reading. An unchanged key reuses the held reading, so no join is done again.

---

### Task 1: The OT step model (`shared/ot-steps.mjs`)

**Files:**
- Create: `shared/ot-steps.mjs`
- Modify: `src/ot-review-dialog.jsx` (`linkedDuties` / `linkedBooks` move to the model and are re-exported here)
- Test: `test/ot-steps-model.test.mjs`

**Interfaces:**
- Produces (all pure, plain JSON out):
  - `EVERY='*'`, `noOtPick`, `noOsPick` (the same shapes as in manpower-reports.jsx).
  - `otSiteList(report, siteFilter) -> [{site, siteKey}]`: `report.otSites`, narrowed by `canonicalSiteName(siteFilter)` when set.
  - `otDateSteps(report, {from, to, logBook, pick, sites, resolved}) -> view`, where `resolved` is a `Map` dutyKey → resolution. `view` holds:
    - the step choices it settled: `siteKey, filter, scope, date, shift, open, flag`;
    - the grid: `strip` ([{equipment, n}]), `inSite` (the count), `gridDates, gridShifts, oneDate, dateRows`;
    - Step 3: `categories, everyCategory`;
    - Step 4: `listed` (duty rows with `driverId` and `reviewResolved`; no month or year counts) and `listedCases`;
    - Step 1: `siteRows`;
    - the notice: `notice: {otCases, drivers, rows, unitsLine, twoSiteCases}`.
  - `otShiftSteps(report, {from, to, logBook, pick, sites}) -> view` holds:
    - the step choices: `siteKey, shift, flag, equipment`;
    - the strip: `strip` ([{equipment, drivers}]) and `stripAll`;
    - the rows: `siteRows, shiftRows, shifts, drivers` (each with `pairs`; no month or year counts);
    - the open driver and duty: `driver` (an id or ''), `otDays, duty` (an id or ''), `caseRows, caseDuties`.
  - `otDayFile(report, {from, to, logBook, pick, sites, resolved}) -> {lines, dates}`: Step 2's `shown` lines and `gridDates`, for Dhruv-1 and Dhruv-2.
  - `linkedDuties(row, lines)`, `linkedBooks(duties)`: moved unchanged.
  - `otExceptions(report, siteFilter)`: the container's `exceptions` rule for `reportId==='ot'`.
  - `otStepsAnswer(report, press) -> {mode, sites, view, exceptionCount, exceptions?, dayFile?, linked?}`.
    - `press = {mode:'dates'|'shift', from, to, site, logBook, pick, resolved:[[dutyKey,row]], exceptions:bool, dayFile:bool, linked:dutyId}`.
    - `linked` is `linkedDuties(row, report.otDuties)` for the duty of that id, `[]` when the id is not in the reading.

- [ ] **Step 1: Write the failing tests** in `test/ot-steps-model.test.mjs`.
  - Reuse the fixtures of `test/ot-shift-drivers.test.mjs` (`otDuties`, `ot`, two sites) and of `test/mis-report-controls.test.mjs` 203–321 (Date by shift).
  - Assert the same rows those screen tests assert, through the model:
    - `otShiftSteps` Step 1: `[['Jayant OC',3,2,1,1,7,9],['Sasti OC',0,0,0,0,0,0],['All sites',3,2,1,1,7,9]]`.
    - Shift-wise Step 2 rows, Step 3 drivers `[['E1',1,1,0,2,2,'01-11-26, 02-11-26'],['E3',0,0,1,1,1,'02-11-26']]`, and the Orange-only Step 3.
    - Date by shift: Step 1, the Step 2 `dateRows` cell counts (`S1_duties`, `S1_red` …), Step 3 categories, Step 4 `listed` order, and "each case".
  - `test('a two-site case keeps the other site in the pairs and the case cards with one site open')`: a two-site fixture (`twoSites`, `dutyKeys`, the id ending in `@siteKey`). Assert:
    - `drivers[0].pairs` names the other site;
    - `caseDuties` holds the other site's duty.
  - `test('a resolved REVIEW row carries its resolution into the units and Step 4')`: `resolved` with one dutyKey. Assert:
    - `listed` row `.reviewResolved.by`;
    - `notice.unitsLine` contains "1 checked and resolved".
  - `test('a pick naming nothing in the reading falls back as the screen did')`: an unknown `filter`, `date` or `equipment` gives `''`.
  - `test('otStepsAnswer sends the exceptions, Dhruv lines and linked duties only when asked')`.

- [ ] **Step 2: Run** `node --test test/ot-steps-model.test.mjs`. Expected: FAIL, module not found.

- [ ] **Step 3: Move the code.**
  - Copy the non-JSX lines of `otOverview` (143–234) and `otShiftOverview` (280–380) into the two functions.
  - `percent`, `FLAG_ORDER`, `OT_LEVELS`, `TWO_SITES`, `isOt`, `otFlags` ids, `groups`, `openSite`, `shortDate` and `nextDay` come as they are.
  - The model returns data only: no setters, no JSX, no `reader` (the month and year counts stay on the screen).
  - `cell` reads its counts from the row of `dateRows` (`row[code+'_duties']`, `row[code+'_'+flag]`). Those are the same filters over the same lines.

- [ ] **Step 4: Run** `node --test test/ot-steps-model.test.mjs test/ot-review-dialog*.test.mjs test/dec-ot-review.test.mjs`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: OT step model shared by the screen and the server`.

### Task 2: The step worker (`ot-steps-engine.mjs`)

**Files:**
- Modify: `server/rules/manpower-week.mjs`. Add `otAnswerOf` (the object); `otAnswerJson` becomes `JSON.stringify(otAnswerOf(…))`.
- Create: `server/services/ot-steps-engine.mjs`, `server/services/ot-steps-worker.mjs`.
- Modify: `server/services/timing-steps-engine.mjs`. `createTimingRunner` takes `engine` (default `createTimingEngine`) and `name` (default `'Timing'`, used in the log line). No other change.
- Test: `test/ot-steps-engine.test.mjs`.

**Interfaces:**
- Consumes: `otStepsAnswer` (Task 1).
- Produces:
  - `createOtStepsEngine({now, limits}) -> {respond(press), loadAnswer({key, slot, seq, days:[{date,json}], filters, scope, press}), prune(), held(), stats()}`.
    - `respond` gives `{missing:true}` or `{meta, body:Uint8Array}`.
    - The reading keeps `otDuties, ot, otSites, attendanceSites, exceptions, notes, options, filters, generatedAt`, and drops `attendanceEquipment, attendanceShifts, hrChanges`.
    - The body is `{mode, sites, view, exceptionCount, generatedAt, notes, options?, exceptions?, dayFile?, linked?}`.
  - `createOtStepsRunner(options)`: `createTimingRunner` with the OT worker URL, `otWorkerOptions()` (`OT_STEPS_WORKER_MB`, 1536), `useWorker: env.OT_STEPS_WORKER!=='0'`, `engine: createOtStepsEngine`, `name: 'OT'`.
  - `otStepsLimits(env)`: `{readingBytes: OT_STEPS_READINGS_MB or 300e6, readingIdleMs: 4h}`.

- [ ] **Step 1: Write the failing tests:**
  - `test('the joined reading answers like the whole answer: otAnswerOf equals JSON.parse(otAnswerJson)')`.
  - `test('a press on a reading not held says missing; loadAnswer joins, keeps and answers in one step')`.
  - `test('the same key is joined once: a second loadAnswer and every respond use the held reading')`: count the joins through an injected `join`.
  - `test('a newer reading of the same slot replaces the older one, and an older seq never replaces a newer')`.
  - `test('readings are let go oldest-unused first beyond 3 or beyond the bytes allowed, and after 4 hours unused')`.
  - `test('the answer leaves as bytes and holds no field of attendanceEquipment, attendanceShifts or hrChanges')`.
  - `test('the runner fails presses with 503 when the OT worker stops, and with the memory words when it runs out of memory')`: a fake `createWorker`, as the timing runner tests do.
- [ ] **Step 2: Run** `node --test test/ot-steps-engine.test.mjs test/timing-steps-worker.test.mjs`. Expected: the new tests FAIL; the timing tests PASS.
- [ ] **Step 3: Implement** the engine and worker on the pattern of `timing-steps-engine.mjs` and `timing-steps-worker.mjs`. Add the two `createTimingRunner` options.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat: OT step worker keeps the joined reading`.

### Task 3: The press route (`POST /api/reports/manpower/ot-steps`)

**Files:**
- Modify: `server/routes/manpower-report-api.mjs`.
  - `readOtWeeks(…, {reading:true})` returns `{key, slot, days:[{date,json}], filters, scope}` and puts no answer together. Its own lane name is `'manpower-ot-reading'`, with `cache:false` when `fresh`.
  - `plan.key` is made for every date (stored only when `plan.kept`).
  - `keptOt.load` is given only the kept dates' keys.
  - The reading key is `fingerprint('ot-reading', plans.map(p=>p.key))`; the slot is `fingerprint('ot-reading-slot', scope.sites, sites, filters)`.
  - Return `otReading(req, filters, {fresh})` from `registerManpowerReports`.
- Modify: `server/routes/ot-review.mjs`. Extract `validResolutions(pool, {from, to, scope}) -> [{dutyKey, …, valid}]` (the body of the GET route); the route uses it.
- Create: `server/routes/ot-steps-api.mjs`, `registerOtSteps(app, {protect, ensure, readReading, readResolutions, noteScope, now, runner})`.
- Modify: `server/routes/log-book.mjs`. Register it after `registerManpowerReports`.
- Test: `test/ot-steps-api.test.mjs`; extend `apiHarness` in `test/manpower-report.test.mjs` only if a shared fixture is needed (prefer importing nothing from it).

**Interfaces:**
- Consumes: Task 2's runner; `otReading`; `validResolutions`.
- Produces:
  - Body: `{from, to, filters:{site, shift, batch, employee, asset}, mode, logBook, pick, options, fresh, exceptions, dayFile, linked}`.
  - Answer: `{range, mode, sites, view, exceptionCount, generatedAt, notes, options?, exceptions?, dayFile?, linked?, stats:{held, ms, readySince, worker}}`.
  - 400 for a bad range (more than 31 days, before 1 Nov 2026), a bad mode or a bad log book. 503 when the reading cannot be kept.

- [ ] **Step 1: Write the failing tests:**
  - `test('the steps of a month are the steps of one build of every saved card')` (§8.9).
    - Build the dates through `registerManpowerReports` with the `apiHarness` cards of the 212 test.
    - Answer presses of both modes through the real engine with the cards shuffled.
    - Each must deep-equal `otStepsAnswer(oneBuild, press)`, where `oneBuild` is `buildManpowerReport` of all cards, cut as `otAnswerOf` cuts it.
  - `test('a one-site login gets only its site in sites, rows, exceptions, Dhruv lines and linked duties')`.
  - `test('a repeat press within 15 s plans once; Refresh plans again; an unchanged key joins nothing again')`.
  - `test('a changed card gives a new reading key at the next plan')`.
  - `test('Date by shift reads the valid resolutions of the dates for the caller; Shift-wise reads none')`.
  - `test('bad dates, mode or log book answer 400; a reading that cannot be kept answers 503')`.
  - `test('the press notes the site list for the 4 a.m. warm')`.
  - `test('misRequestAllowed lets a Reports login POST /api/reports/manpower/ot-steps and refuses one without Reports')`.
- [ ] **Step 2: Run** `node --test test/ot-steps-api.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** the route on the pattern of `timing-steps-api.mjs`:
  - `ready` → `respond` → on `missing`, `loadAnswer` with the plan's days → `sendJsonWithBody`.
  - Several presses for one key share one load (`once`).
- [ ] **Step 4: Run** `node --test test/ot-steps-api.test.mjs test/manpower-report.test.mjs test/dec-ot-review.test.mjs test/ot-day-pieces.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: OT steps answered by the server`.

### Task 4: The screen asks for its steps

**Files:**
- Create: `src/ot-steps-client.mjs`:
  - `otStepsBody(…)`, `askOtSteps(body, {token, signal, fetchImpl})`;
  - `createOtAsker` (one press at a time, as `createStepsAsker`);
  - `useOtSteps({filters, mode, logBook, pick, token, reload, enabled, exceptions})` returns `{answer, busy, error, current, loadMs}`.
- Modify: `src/manpower-reports.jsx`.
  - `reportId==='ot'` no longer fetches `/api/reports/manpower?…view=ot`.
  - It calls `useOtSteps` (called on every render, with `enabled` off for the other tabs).
  - `otOverview` / `otShiftOverview` render from `answer.view`. The month and year counts are still added on the screen from `tally`.
  - The Dhruv buttons ask `dayFile`. The review dialog opens once `linked` has come for its row. The Manpower Data Review list asks `exceptions` when opened.
  - New state goes after the existing slots: `otExceptionsOpen`, `reviewLinked`.
- Modify: `test/ot-shift-drivers.test.mjs` and `test/mis-report-controls.test.mjs` (OT part).
  - Their environment gains `useOtSteps`, a stub that answers synchronously with `otStepsAnswer(payload, press)`.
  - Every existing assertion stays as it is.
- Test: `test/ot-steps-client.test.mjs`.

- [ ] **Step 1: Write the failing tests:**
  - `test('the body carries the dates, filters, mode, log book and pick, and asks options once per filters')`.
  - `test('a newer press aborts the older; the older answer is never kept')`.
  - `test('the OT tab asks for no whole answer')`: the source of `manpower-reports.jsx` builds no `/api/reports/manpower?` fetch for `reportId==='ot'`. Render with a `fetch` spy and assert no call.
  - Change the two screen harnesses to the stub. Their existing tests must still pass.
- [ ] **Step 2: Run** the screen and client tests. Expected: the new client tests FAIL. The screen tests FAIL with "useOtSteps is not defined" until the screen uses it.
- [ ] **Step 3: Implement** the client module and the screen changes.
- [ ] **Step 4: Run:**
  `node --test test/ot-steps-client.test.mjs test/ot-shift-drivers.test.mjs test/mis-report-controls.test.mjs test/dashboard-sr-tabs.test.mjs test/ot-two-sites.test.mjs test/report-step-style.test.mjs test/step-heading-back*.test.mjs test/sorting-tables-group-a.test.mjs test/report-column-widths.test.mjs test/smart-print-everywhere.test.mjs test/ot-day-sheets.test.mjs`
  Expected: PASS. Then `npm run build`. Expected: the build succeeds.
- [ ] **Step 5: Commit** `feat: OT & Multiple Duties asks the server for the open steps`.

### Task 5: Ready at 4 a.m., and health

**Files:**
- Modify: `server/routes/ot-steps-api.mjs`. Add `prime({from, to})`: the all-sites reading of the dates, loaded and not answered.
- Modify: `server/routes/manpower-report-api.mjs` (`warm.ot`) or `log-book.mjs`. After the all-sites (`sites:null`) OT pieces are built, prime that reading.
- Modify: the health builder, where `performance.prebuild` is read. Add `otSteps: {held, worker, waiting, loads, lastLoadMs, failures}`.
- Test: `test/ot-steps-api.test.mjs`, `test/report-prebuild.test.mjs`.

- [ ] **Step 1: Write the failing tests:**
  - `test('the 4 a.m. warm primes the all-sites OT reading, so the first press is held')`;
  - `test('a site list warm primes nothing')`;
  - `test('health shows the OT step reading')`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `node --test test/ot-steps-api.test.mjs test/report-prebuild.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: the OT step reading is ready at 4 a.m.`.

### After the tasks

- `node .local/run-pg-test.mjs` (full suite). The three known failures on this PC are Azure Gemini settings, the patched OCR image library and the release package. No other failure is allowed.
- A fresh reviewer on the whole branch, with the Review Focus above.
- PR. After release, read `/api/health` `performance.otSteps` and the press times on live, outside working hours.
