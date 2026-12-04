# Trip Timing exception time approved by OTP — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the browser-only Exception time of Trip Timing (PR 210) with server-kept breakfast times and daily stops, finalised by a Telegram OTP from Dhruv or Mohit and applied for everyone by the server's step worker.

**Architecture:** A new table and four routes (`server/routes/trip-exceptions.mjs`) keep requests and approvals, following the meter-fault OTP routes. `POST /api/reports/timing/steps` reads the approved times itself and passes them as `press.rules` to the existing worker, which runs `withExceptionTime` (rule matching rewritten to site + date + shift code). The Trip Timing screen sends only a view (`approved` / `standard`); a new MIS page, Trip Exception Time, sends requests and takes the code.

**Tech Stack:** Node 20 ES modules, Express 5, PostgreSQL (`pg`; tests on `@electric-sql/pglite`), React (no test DOM: screens are tested by compiling the JSX, as `test/timing-steps-screens.test.mjs` does), `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-03-trip-timing-exception-otp-design.md` (approved by the owner 4 Dec 2026). Read it first; this plan argues from it.

## Global Constraints

- Work only in `C:\caliber-mis-trip-exception-otp`, branch `feat/trip-exception-otp`. Fetch main before starting and before the PR; list PRs merged since 5fb6f96c.
- Write code and SQL with the Write/Edit tools, never through bash-quoted scripts (`$1` and backslashes get stripped). Files are CRLF in places: match exactly.
- Approvers: `[{login:'dhruv',name:'Dhruv Chachra'},{login:'mohitchadda',name:'Mohit Chadda'}]`; short name = first word ("Dhruv", "Mohit").
- OTP: 6 digits, hash only (`hashOtp`), 10 minutes, 5 wrong tries in all, send again after 60 s (`shared/otp-approval.mjs`). One code per approver.
- **Telegram only.** No WhatsApp sender. An approver without Telegram is skipped. Neither reached: nothing saved, 409.
- An OTP code never appears in an API response, audit detail, log line, Telegram channel copy or summary.
- Shifts: A/B/C = card codes `I`/`II`/`III` (`normalizeCardShift`); labels "Shift A/B/C" on screen. Sites by OC name (`displaySiteName`), matched by `canonicalSiteName`.
- Dates: today (IST, `systemBookDate()`) or up to 30 days back; never future. Shift C after midnight belongs to the start date.
- Reasons: `Breakfast` (breakfast sets only), `Blasting`, `Strike`, `Other` (needs a note of ≥3 chars). Note ≤80 chars. ≤6 stops per shift on a day sheet.
- Each stop lies wholly inside that site's Shift Master window for that shift and date; no 8-hour cap.
- History on the page: last 60 days.
- Every new `/api` route goes into `misRequestAllowed` (`shared/mis-application-access.mjs`).
- Automation Centre line: code `A32`, key `trip-exception-otp`, ON by default; OFF stops new codes only.
- Copy fixed by the spec (use verbatim):
  - `"<Site> has no Shift Master time for Shift X. Ask the MIS administrator to add it."`
  - `"The OTP could not reach Dhruv or Mohit: neither has connected Telegram."`
  - `"OTP sent to Mohit only (Dhruv has not connected Telegram)"` (and the mirror)
  - `"Trip exception OTP is switched off in the Automation Centre."`
  - `"No approved exception time yet for these dates."`
- Report pages keep the app's look: Step headings, sticky bold headings, one-click sorting (shared sort helper), Smart Print.

## Review Focus

1. **Shift C stop after midnight** (entered under the start date, e.g. 3 Dec Shift C 01:00–01:30) must take minutes from that Shift C card's 01:10 trip and from no Shift A trip of 4 Dec. → Task 2 test `shift C after midnight`.
2. **Two people send for the same site and date** (or one presses Send again): only the newest waiting request can be approved; an old code then fails with the cancelled message. → Task 3 test `send again cancels the waiting request for the same site and date`.
3. **A stop approved while someone has the report open**: their next press shows the new figures without re-reading trips. → Task 5 test `a new approval changes the next press`.
4. **A site login reaching another site**: sending for, reading, or receiving approved rules of a site outside its login is refused or left out. → Task 3 test `site scope` and Task 5 test `approved rules only for the caller's sites`.
5. **Shift Master gaps**: no row, an inactive row, or a row whose effective dates exclude the date gives the fixed refusal, never a guessed window. → Task 1 test `shift master gaps`.

---

### Task 1: Request rules and messages (shared)

**Files:**
- Create: `shared/trip-exception-rules.mjs`
- Test: `test/trip-exception-rules.test.mjs`

**Interfaces:**
- Produces:
  - `TRIP_EXCEPTION_APPROVERS` (array above), `STOP_REASONS=['Blasting','Strike','Other']`, `MAX_STOPS_PER_SHIFT=6`, `MAX_NOTE=80`, `BACK_DAYS=30`, `HISTORY_DAYS=60`, `TRIP_EXCEPTION_EVENT='trip-exception-otp'`.
  - `shiftWindowFor(shiftRows, site, shift, date) -> {start:'HH:MM', end:'HH:MM', minutes:number} | null` — `shiftRows` are Shift Master `record_data` objects (`site|siteName`, `shiftCode|shiftName`, `startTime|start`, `endTime|end`, `status`, `effectiveFrom`, `effectiveTo`); site by `canonicalSiteName`, shift by `normalizeCardShift`; skips `status` other than empty/Active and rows whose effective dates exclude `date`.
  - `requestProblem(request, {today, shiftRows}) -> string` ('' when fine). `request = {kind:'breakfast'|'day', site, date?, effectiveFrom?, items:[{shift, from, to, reason, note}]}`. Breakfast: at most one item per shift, reason forced to `Breakfast`, `effectiveFrom` in the date window. Day: `date` in the window; items may be empty (removes every stop).
  - `cleanItems(items) -> items` — trims, `HH:MM`, shift → `I|II|III`, drops unknown keys.
  - `rulesFromApproved({breakfasts, days}) -> Rule[]` — `breakfasts`: approved breakfast requests of one or more sites `{site, effectiveFrom, items, verifiedBy, verifiedAt}`; `days`: approved day sheets `{site, date, items, verifiedBy, verifiedAt}`. Breakfast versions of a site become rules with `since=effectiveFrom`, `until` = the next version's `effectiveFrom` (or `null`).
  - `Rule = {kind:'breakfast'|'stop', site:<canonical>, siteLabel, shift:'I'|'II'|'III', from, to, date?:string, since?:string, until?:string|null, reason, note, approvedBy:<login>, approverName:<short>, approvedAt:<ISO>}`.
  - `exceptionOtpMessage({kind, siteLabel, date, effectiveFrom, items, breakfastItems, replaces, requestedName, requestedLogin, otp}) -> string` — the spec's message text (5.3), verbatim layout; minutes per stop worked out from From–To; `breakfastItems` shown on a day sheet as "(fixed)"; `replaces` is `{verifiedAt, approverName}` or `null` (the "Replaces:" line only when given); empty day sheet line "Removes every stop of this date".

Test fixture for Tasks 1–3: Shift Master for Majri A 05:00–13:00, B 13:00–21:00, C 21:00–05:00 (so the spec's example fits); `<Majri>` below means `displaySiteName('Majri')`.

- [ ] **Step 1: Write the failing tests** in `test/trip-exception-rules.test.mjs`:
  - `inside the shift`: a day sheet with B 12:40–13:10 → `'Shift B: 12:40–13:10 is outside <Majri> Shift B (13:00–21:00).'`; C 01:00–01:30 → `''`; C 04:30–05:30 → outside.
  - `shift master gaps` (Review Focus 5): no row for Shift C, a row with `status:'Inactive'`, a row with `effectiveTo:'2026-11-30'` for date `2026-12-03` → each gives exactly `'<Majri> has no Shift Master time for Shift C. Ask the MIS administrator to add it.'`.
  - `date window`: today `2026-12-04`: `2026-11-04` ok, `2026-11-03` → `'Choose a date from 04-11-26 to 04-12-26.'`, `2026-12-05` → same text.
  - `limits`: 7 stops in Shift B → `'Shift B can have at most 6 stops.'`; `Other` without note → `'Write a note for "Other" (at least 3 characters).'`; note of 81 chars is cut to 80 by `cleanItems`; From = To → `'From and To are the same time. Enter the start and the end of the stop.'`.
  - `breakfast set`: two Shift A items → `'Enter one breakfast time per shift.'`; reason in result items is `Breakfast`.
  - `rules from approved`: two breakfast versions of Majri (from `2026-12-01` and `2026-12-10`) give rules with `since/until` `['2026-12-01','2026-12-10']` and `['2026-12-10',null]`; a day sheet gives `kind:'stop'` rules with `date`; `approverName` `'Dhruv'` for `dhruv`.
  - `message`: for the spec's Majri example (03-12-26, A breakfast 09:00–09:30, B Blasting 13:10–13:40, C Strike 22:00–23:30 "union meeting", OTP 482913) the text contains each spec line in order; an empty day sheet contains `Removes every stop of this date`; the text never contains a second 6-digit number.
- [ ] **Step 2: Run to verify they fail** — `node --test test/trip-exception-rules.test.mjs` → FAIL (module not found).
- [ ] **Step 3: Implement `shared/trip-exception-rules.mjs`** with the signatures above. Times on the shift's own line: a stop is inside when `(from-start+1440)%1440 + length <= window minutes`, length forward through midnight. Error texts as in Step 1.
- [ ] **Step 4: Run to verify they pass** — same command → PASS.
- [ ] **Step 5: Commit** — `git add shared/trip-exception-rules.mjs test/trip-exception-rules.test.mjs` / `git commit -m "Trip exception rules: shift window, dates, limits, approved rules, OTP message"`.

### Task 2: Report matching by site, date and shift code

**Files:**
- Modify: `shared/trip-timing-report.mjs` (`tripEntries` around line 105; exception block lines 262–323; `entryRemark` line 258)
- Test: `test/trip-timing-report.test.mjs` (rewrite tests at lines 125, 143, 156 to the new rule shape; leave line 168 and 191 for Task 6), `test/trip-timing-steps.test.mjs:44`, `test/timing-steps-worker.test.mjs:50` (build rules with the new shape)

**Interfaces:**
- Consumes: `Rule` from Task 1 (only its fields; no import needed).
- Produces:
  - every entry of `tripEntries` gains `shiftCode` = `normalizeCardShift(r.cardShift)||normalizeCardShift(r.bookShiftCode)||normalizeCardShift(r.shiftName)` (`''` when none). Check `server/rules/timing-card-fields.mjs` keeps `cardShift` and `bookShiftCode`; add them if dropped.
  - `withExceptionTime(entries, rules)` — same return contract as today (`minutes`, `band`, `rawMinutes`, `rawBand`, `excepted`), plus `m.stops=[{reason, from, to, approverName, kind}]` for the rules that took minutes. A rule applies to an entry when `canonicalSiteName(e.site)===rule.site` and the date fits (`rule.date===e.date`, or `rule.since<=e.date && (!rule.until||e.date<rule.until)`) and the shift fits (`rule.shift===e.shiftCode`; an entry with `shiftCode` `Day` or `Night` takes rules of every shift of that site and date). The 24-hour minute arithmetic (`minutesInside`) stays.
  - `entryRemark` line per timing: `"<Reason> <from>–<to> (approved by <Name>): X of Y min not counted (<what>)"`; breakfast: `"Breakfast <from>–<to> (fixed): …"`; several stops joined by `" + "`.
  - The PR 210 browser helpers (`cleanExceptionRules`, `addExceptionRule`, `exceptionRulesFor`, `exceptionSiteKey`, `exceptionStorageKey`, `readExceptionView`, `storeExceptionView`, `exceptionPeriodProblem`, `EXCEPTION_MAX_*`) stay exported until Task 6 deletes them; `withExceptionTime` no longer calls `cleanExceptionRules`.

- [ ] **Step 1: Write the failing tests** (rewrite the three tests named above on the existing `blastEntries` fixture, rules in the new shape):
  - `approved stop: minutes inside are not counted` — rule `{kind:'stop',site:canonicalSiteName('Site A'),shift:'I',date:<fixture date>,from:'06:00',to:'07:00',reason:'Blasting',approverName:'Dhruv'}`: Site A Shift A trips get today's numbers (`[[10,'ok'],[30,'b2'],…]` as in the old test for Site A only); Site B and Shift B entries unchanged; remark matches `/Blasting 06:00–07:00 \(approved by Dhruv\): 45 of 55 min not counted \(loading to unloading\)/`.
  - `breakfast applies from its from date until the next version` — same window as `kind:'breakfast'` with `since` = fixture date: applies; with `since` = next day: not; with `until` = fixture date: not; remark `Breakfast 06:00–07:00 (fixed)`.
  - `shift C after midnight` (Review Focus 1) — a Shift C card of `2026-12-03` with a trip 00:50–01:20, a Shift A card of `2026-12-04` with a trip 01:00–01:30 (a misdated card; the clock overlaps on purpose), one rule Shift C `2026-12-03` 01:00–01:30: the Shift C trip loses 20 min; the 4 Dec Shift A trip loses nothing.
  - `overlapping stops count once` and `a Day card takes every shift's stops of its date` (rule on Shift B 13:00–13:30, Day card trip 12:50–13:40 → 30 min out).
  - `standard entries untouched` — `withExceptionTime(entries, [])` returns the same array object.
- [ ] **Step 2: Run** `node --test test/trip-timing-report.test.mjs test/trip-timing-steps.test.mjs test/timing-steps-worker.test.mjs` → the rewritten tests FAIL.
- [ ] **Step 3: Implement** the matching, `shiftCode`, `stops` and remark in `shared/trip-timing-report.mjs` as specified in Interfaces.
- [ ] **Step 4: Run** the same command → PASS (the line-168/191 tests still pass: Task 6 changes them).
- [ ] **Step 5: Commit** — `git commit -m "Trip Timing: exception rules match site, date and shift code; remark names the approved stop"`.

### Task 3: Requests, OTP and approval routes

**Files:**
- Create: `server/routes/trip-exceptions.mjs`
- Test: `test/trip-exceptions.test.mjs` (PGlite harness copied from `test/dec-meter-fault.test.mjs:27-39`, plus a `master_records` 'Shift Master' row set)

**Interfaces:**
- Consumes: Task 1 (`requestProblem`, `cleanItems`, `rulesFromApproved`, `exceptionOtpMessage`, `TRIP_EXCEPTION_APPROVERS`, `HISTORY_DAYS`); `shared/otp-approval.mjs`; `requireLogBookSite`, `siteAllowed` (`shared/log-book-access.mjs`); `automationOnForEventKey` (`server/services/automation-switches.mjs`); `displaySiteName`, `canonicalSiteName`; `systemBookDate`.
- Produces:
  - `TRIP_EXCEPTION_SCHEMA` — the spec's table `mis_trip_exception_requests` (5.8) and its two indexes.
  - `approvedExceptionRules(db, {from, to, scope}) -> Rule[]` — approved day sheets with `book_date` in range and every approved breakfast version that is in force for any date of the range (`effective_from<=to`), kept only where `siteAllowed(scope, row.site)` (`scope` = a `logBookScope`; `{sites:null}` = all); returns `rulesFromApproved(...)`.
  - `registerTripExceptions(app, {pool, protect, deliver, switchOn=()=>automationOnForEventKey(TRIP_EXCEPTION_EVENT), now=()=>Date.now(), today=()=>systemBookDate()}) -> {ensure}` with routes:
    - `GET /api/log-books/trip-exceptions/site?site=&date=` → `{site, siteLabel, date, windows:{I,II,III}, breakfast:{current, versions}, day:{approved, waiting}, history}`; `waiting` has `{id, sentTo, expiresAt}` only.
    - `POST /api/log-books/trip-exceptions` body `{kind, site, date|effectiveFrom, items}` → `{id, sentTo:[names], expiresInMinutes:10, note}`; `note` is the "sent to X only" text when one approver was skipped.
    - `POST /api/log-books/trip-exceptions/:id/verify` body `{otp}` → `{approved:{id, approverName, verifiedAt}}`.
  - Status values: `sent`, `approved`, `replaced`, `expired`, `cancelled`. Expired is written lazily (no sweep): a `sent` row past `expires_at` is shown and stored as `expired` when the site read or a verify meets it.

- [ ] **Step 1: Write the failing tests** in `test/trip-exceptions.test.mjs` (fake `deliver` records requests and returns `{sentTo: logins.filter(l=>linked.has(l)), channels:['telegram']}`):
  - `a day sheet goes to both approvers with different codes and either code approves` — `sent` has two entries with one login each; codes differ; DB row has `otp_hashes` with two keys and no 6-digit value anywhere in `JSON.stringify(row)`; typing Mohit's code → 200, `verified_by='mohitchadda'`, `approverName:'Mohit'`; the same code again → 400.
  - `only Mohit linked` → 200 with `note:'OTP sent to Mohit only (Dhruv has not connected Telegram)'`; `nobody linked` → 409 `'The OTP could not reach Dhruv or Mohit: neither has connected Telegram.'` and no row.
  - `five wrong tries cancel` — 5 wrong codes → 5th answer `'Too many wrong attempts. Request a new OTP.'`; the right code then → 400.
  - `expired` — `now` moved 11 min → `'This OTP has expired. Request a new OTP.'` and status `expired`.
  - `send again cancels the waiting request for the same site and date` (Review Focus 2) — a second login sends for the same site/date after 61 s: first row `cancelled`; first code → 400 `'This OTP was cancelled. Request a new OTP.'`; within 60 s the same login gets 429 `'Wait a minute before asking again.'`.
  - `approval replaces the earlier approved sheet` — approve sheet 1, then sheet 2 for the same site/date: sheet 1 `replaced`, sheet 2 `replaces=<sheet 1 id>`; `approvedExceptionRules` returns only sheet 2's stops; an approved empty sheet leaves no stop rule.
  - `breakfast versions` — approve from `2026-12-01`, then from `2026-11-28`: both in force with `until` cut at `2026-12-01`; a second approval with the same from date marks the first `replaced`.
  - `site scope` (Review Focus 4) — scope `{sites:['Majri']}`: POST for Sasti → 403; GET site for Sasti → 403; `approvedExceptionRules(db,{…,scope:{sites:['Majri']}})` has no Sasti rule.
  - `rules refused` — a stop outside the shift → 400 with Task 1's text and no delivery.
  - `switched off` — `switchOn:async()=>false` → 409 `'Trip exception OTP is switched off in the Automation Centre.'`, no delivery, no row; an already approved sheet still comes back from `approvedExceptionRules`.
- [ ] **Step 2: Run** `node --test test/trip-exceptions.test.mjs` → FAIL (module not found).
- [ ] **Step 3: Implement `server/routes/trip-exceptions.mjs`** following `server/routes/vlb-meter-fault.mjs`: lazy `ensure()`, `wrap`, `fail`. Send: `switchOn()` first, then access and rules, `resendTooSoon` on the requester's last request for the same key, one `generateOtp()` per approver, deliver each with `{logins:[login], message, otp, eventKey:TRIP_EXCEPTION_EVENT+':'+id}`, keep only reached approvers' hashes (`hashOtp(id+':'+login, otp)`), then cancel waiting rows for the same site + date (day) or site + effective_from (breakfast) and insert. Verify: transaction, `SELECT … FOR UPDATE`, expiry/status/tries as `checkOtpAttempt` (same messages), match against each hash with `otpMatches`, on success set approved, `verified_by`, clear `otp_hashes`, mark the earlier approved row for the same key `replaced`, set `replaces`. `req.audit` on send and approve with `{site, kind, date, items:n, approver}`.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** — `git commit -m "Trip exception requests: OTP to Dhruv and Mohit, verify, replace, approved rules"`.

### Task 4: Wiring — Telegram-only delivery, registration, allow-list, Automation Centre

**Files:**
- Modify: `server.mjs` (next to `approvalOtpDelivery`, line ~8145; `registerLogBooks(...)` call)
- Modify: `server/routes/log-book.mjs` (`registerLogBooks` options, line 392; register next to `registerMeterFault`, line 414)
- Modify: `shared/mis-application-access.mjs` (next to the meter-fault lines 202–203)
- Modify: `server/services/automation-switches.mjs` (`EVENT_PREFIX`), `server/rules/automation-catalogue.mjs` (after A31)
- Test: `test/trip-exceptions.test.mjs` (add); `test/automation-switches.test.mjs` and `test/automation-channels.test.mjs` (update any line count they assert)

**Interfaces:**
- Consumes: `registerTripExceptions` (Task 3).
- Produces: `registerLogBooks(app, {…, tripExceptionOtp:{deliver}})`; `server.mjs` builds `tripExceptionOtpDelivery=createOtpDelivery({pool, telegram:telegramOutboxSender(pool,{drain:…, inChannel:…})})` (no `whatsapp`) and passes `{deliver:request=>tripExceptionOtpDelivery.send(request)}`.

- [ ] **Step 1: Write the failing tests:**
  - `site MIS logins reach the trip exception routes with VLB, Trip Card Bulk Scan or Reports` — for each of the three pages, `misRequestAllowed` true for `GET /api/log-books/trip-exceptions/site`, `POST /api/log-books/trip-exceptions`, `POST /api/log-books/trip-exceptions/<uuid>/verify`; false for a login with only `Equipment Log Book`.
  - `the OTP has its own Automation Centre line` (shape as `test/employee-site-move.test.mjs:308`) — `automationForEventKey('trip-exception-otp:<uuid>')==='trip-exception-otp'`; `AUTOMATIONS` entry `code:'A32'`, `category:'Approvals'`, `people:'Dhruv and Mohit'`, `whatsapp()` returns `null`.
  - `no WhatsApp for trip exception codes` — read `server.mjs` source: the `createOtpDelivery({…})` that feeds `tripExceptionOtp` has no `whatsapp:` key (regex on the statement).
- [ ] **Step 2: Run** `node --test test/trip-exceptions.test.mjs` → new tests FAIL.
- [ ] **Step 3: Implement** the wiring. Catalogue entry: `{code:'A32',key:'trip-exception-otp',name:'Trip exception time approval code',category:'Approvals',rule:'A site sends its breakfast times or a day\'s stop times (blasting, strike, other) for Trip Timing',trigger:'At once, on request',people:'Dhruv and Mohit',format:'6-digit code with the site, date and stop times',controlledIn:'This page',telegram:context=>state(misBot(context)),whatsapp:()=>null,popup:()=>null,count:{outbox:['trip-exception-otp']},why:context=>[misBotWhy(context)],offWarning:CODE_WARNING}` (copy the helper names the A-codes next to it use). The switch check itself is Task 3's `switchOn` default; here only `EVENT_PREFIX['trip-exception-otp']='trip-exception-otp'` makes it resolve.
- [ ] **Step 4: Run** the same command, then `node --test test/dec-meter-fault.test.mjs test/automation-switches.test.mjs test/automation-channels.test.mjs test/employee-site-move.test.mjs` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "Trip exception OTP: Telegram-only delivery, routes registered, allow-list, Automation Centre A32"`.

### Task 5: The steps route applies approved times; the screen sends a view

**Files:**
- Modify: `server/routes/timing-steps-api.mjs` (options of `registerTimingSteps`, line 41; `press` built at line ~104; meta of `sendJsonWithBody`)
- Modify: `server/routes/log-book.mjs:497` (pass `approvedRules`)
- Modify: `src/timing-steps-client.mjs` (`timingStepsBody`, `EMPTY`, `createStepsAsker` `set`, `useTimingSteps`)
- Modify: `src/operations-reports.jsx:136-139` (lifted `{state, view}`)
- Test: `test/timing-steps-api.test.mjs`, `test/timing-steps-client.test.mjs`

**Interfaces:**
- Consumes: `approvedExceptionRules` (Task 3).
- Produces:
  - `registerTimingSteps(app, {…, approvedRules=async()=>[]})`; called as `approvedRules:({from,to,scope})=>approvedExceptionRules(pool,{from,to,scope})` with `scope=req.logBookScope`.
  - Body field `view`: `'standard'` or absent (= approved). Body `rules` is ignored.
  - Response gains `exceptions: Rule[]` (the rules applied, `[]` in standard view); `createStepsAsker` keeps `exceptions` (EMPTY has `exceptions:[]`).
  - `timingStepsBody({id, filters, state, view='approved', options, fresh})` sends `view:'standard'` only for Trip Timing in standard view. `useTimingSteps({…, view})`; `onState({state, view})`.

- [ ] **Step 1: Write the failing tests:**
  - `api: body rules are ignored and approved rules are applied` — `setup` with `approvedRules` returning one stop rule for a fixture site/date/shift: a press with `rules:[{from:'00:00',to:'23:59'}]` gives the same view as a press without; `exceptions` has the one rule; a press with `view:'standard'` gives `exceptions:[]` and the standard counts.
  - `api: approved rules only for the caller's sites` (Review Focus 4) — `approvedRules` receives the request's own `logBookScope` object (`{sites:['Majri']}` for a site login, `{sites:null}` for an administrator); filtering itself is tested in Task 3.
  - `api: a new approval changes the next press` (Review Focus 3) — `approvedRules` returns `[]` then one rule: second press has `exceptions.length===1`, changed counts, and `reads()` still 1.
  - `client: view` — `timingStepsBody({id:'timing',…,view:'standard'}).view==='standard'`; default has no `view` and no `rules`; `id:'loading'` never has `view`; asker keeps `answer.exceptions`.
- [ ] **Step 2: Run** `node --test test/timing-steps-api.test.mjs test/timing-steps-client.test.mjs` → new tests FAIL.
- [ ] **Step 3: Implement** in the files above. In the route: `const view=b.view==='standard'?'standard':'approved'; const rules=id==='timing'&&view==='approved'?await approvedRules({from,to,scope:req.logBookScope}):null;` then `press.rules=rules?.length?rules:null`; add `exceptions:press.rules||[]` to the meta object. Keep the 4 a.m. `prime` as it is.
- [ ] **Step 4: Run** the same command plus `node --test test/timing-steps-worker.test.mjs` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "Trip Timing steps: the server applies approved exception times; the screen sends only its view"`.

### Task 6: Trip Timing screen — approved view, panel, old box removed

**Files:**
- Modify: `src/trip-timing-report.jsx` (state lines ~196–204, `exceptionPanel` lines ~242–275, columns `summaryColumns`/`delayedColumns`, manual lines ~323–324)
- Modify: `src/trip-timing-report.css` (`.tt-exception*`)
- Modify: `shared/trip-timing-report.mjs` (delete the PR 210 browser helpers listed in Task 2; `EXCEPTION_LABEL='Approved exception'`)
- Test: `test/trip-timing-report.test.mjs` (replace tests at lines 168 and 191), `test/timing-steps-screens.test.mjs` (lines 12, 99–107), `test/trip-timing-steps.test.mjs`, `test/timing-steps-worker.test.mjs` (drop `addExceptionRule` imports)

**Interfaces:**
- Consumes: Task 5 (`served.exceptions`, `onState({state, view})`); Task 2 (`withExceptionTime`, `entryRemark`).
- Produces: `TripTimingReport({…, approvedRules=[]})` — `approvedRules` used only on the local path (no `onState`, the tests).
- The Dashboard Sr 2 panel (`src/log-book-dashboard.jsx:193`) mounts `OperationsReports reportId="timing"`, so it gets the approved view with no change of its own; Task 8 checks it in the preview.

- [ ] **Step 1: Write the failing tests:**
  - `the screen opens with approved exceptions and offers Standard view` (replaces line 191) — source/compiled checks: buttons `With approved exceptions` and `Standard view · as written`; initial view `approved`; no `localStorage` write; the text `Add exception time` and `Personalised view` no longer appear; the old key `caliber:trip-timing-exception:v1:` is removed on load (a stubbed storage sees `removeItem`).
  - `the panel lists the approved stops touching the open step` — compiled screen with `served.exceptions` = a Majri B Blasting rule and a Majri A breakfast rule, open step Majri · 03-12-26 · Shift B: panel shows `Blasting 13:10–13:40 · approved by Dhruv` and not the Shift A breakfast; with `exceptions:[]` it shows `No approved exception time yet for these dates.`; a link `Ask for an exception time` with `href="?page=trip-exception-time"`.
  - `timing-steps-screens`: the walk at line 99–107 runs with `view` `approved`/`standard` and rules from Task 1's shape fed as `approvedRules` (local) and through the fake server (`rules` passed by the test's engine call): server page equals local page.
- [ ] **Step 2: Run** `node --test test/trip-timing-report.test.mjs test/timing-steps-screens.test.mjs` → FAIL.
- [ ] **Step 3: Implement** the screen: `const [view,setView]=useState('approved')`; `onState({state:…, view})`; local path `entries=view==='approved'?withExceptionTime(raw,approvedRules):raw`; `exception=view==='approved'` drives the existing extra columns; the panel (list, empty text, link, view buttons) replaces the form; titles append ` · With approved exceptions` / ` · Standard view`; manual lines rewritten to the new rule (who approves, minutes rule with the 06:00–07:00 example, Standard view). Delete the PR 210 helpers from `shared/trip-timing-report.mjs` and their imports.
- [ ] **Step 4: Run** `node --test test/trip-timing-report.test.mjs test/timing-steps-screens.test.mjs test/trip-timing-steps.test.mjs test/timing-steps-worker.test.mjs` → PASS.
- [ ] **Step 5: Commit** — `git commit -m "Trip Timing: opens with approved exceptions, Standard view one press away; personal exception box removed"`.

### Task 7: Trip Exception Time page

**Files:**
- Create: `src/trip-exception-time.jsx`, `src/trip-exception-time.css`
- Modify: `src/main.jsx` (lazy feature near line 236; `canOpenAdminPage` near line 11733; render chain near line 12099; MIS sidebar group near line 12256), `src/mis-navigation.mjs` (`'trip-exception-time':'Trip Exception Time'`), `shared/mis-application-access.mjs` (`misPageAllowed`)
- Test: `test/trip-exception-time-page.test.mjs`

**Interfaces:**
- Consumes: Task 3 routes; Task 1 constants (`STOP_REASONS`, `MAX_STOPS_PER_SHIFT`, `MAX_NOTE`, `BACK_DAYS`).
- Produces: page name `'Trip Exception Time'`, slug `trip-exception-time`, default export `TripExceptionTime({session, ReportSection})`.

- [ ] **Step 1: Write the failing tests:**
  - `who opens the page` — `misPageAllowed` true for logins with `Vehicle Log Book`, `Trip Card Bulk Scan` or `Reports`; false with only `Equipment Log Book`; `src/main.jsx` source has the same rule for `'Trip Exception Time'`, the lazy import, the render branch and the MIS group entry `{label:'Trip Exception Time',page:'Trip Exception Time'}`; `mis-navigation.mjs` maps the slug.
  - `the page sends the whole day sheet and the code` — compile `src/trip-exception-time.jsx` the way `test/timing-steps-screens.test.mjs:28-41` does, with a stub `fetch`: after Send OTP the body is `{kind:'day',site,date,items:[…all rows…]}`; the code box posts to `/verify`; the waiting status text shows `Waiting for OTP — sent to Dhruv, Mohit` and the `note` when one was skipped; dates outside 30 days are not offered.
- [ ] **Step 2: Run** `node --test test/trip-exception-time-page.test.mjs` → FAIL.
- [ ] **Step 3: Implement** the page per spec 5.4: site picker (login's sites), Step 1 Breakfast (current set, Change breakfast form with from date and A/B/C From–To), Step 2 Daily stops (date picker, rows with shift/From/To/reason/note, Add stop, Send OTP, code box, Send again after 60 s), Step 3 History (60 days, `ReportSection`, sortable, Smart Print). Shift Master windows shown beside each shift. Errors shown as the server words them.
- [ ] **Step 4: Run** the same command → PASS.
- [ ] **Step 5: Commit** — `git commit -m "Trip Exception Time page: breakfast, daily stops, OTP, history"`.

### Task 8: Whole-branch checks and PR

**Files:** none new.

- [ ] **Step 1: Full test run** — `npm test` (`node --test`). Expected: all pass except the known `production-release-package` symlink EPERM on this PC; report any other failure, do not skip it.
- [ ] **Step 2: Local preview** (no test platform; never click through live scan batches): vite rooted at the worktree with stubbed fetch, per the local-screen-preview memory. Check the new page (light and night theme), Trip Timing with and without approved stops, and Dashboard Sr 2 with approved stops; screenshot each.
- [ ] **Step 3: Speed** — time 10 presses of the steps route on the PR 726 test reading with `approvedRules` returning `[]` and returning 20 rules; state both averages in the PR.
- [ ] **Step 4: Fetch main again**; rebase if it moved; re-run Step 1.
- [ ] **Step 5: Push and open the PR** with a body that lists: what the owner decided (spec section 2), the release steps (spec 7: Shift Master check, Dhruv's Telegram, breakfast per site after release), and the test/speed numbers. Do not merge: merging needs the owner's yes naming the PR number.
