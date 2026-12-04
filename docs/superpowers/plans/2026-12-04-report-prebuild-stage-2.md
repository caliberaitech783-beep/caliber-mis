# Reports ready at 4 a.m. — Stage 2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** OT & Multiple Duties, Attendance Month-wise / Batch-wise / Shift-wise, Manpower by Category / Reconciliation /
Shift Performance, MIS-HR OT (Live, Payroll) and the HR feed open from work kept in the database, made ready at 04:00 for
every set of mines in use, yesterday and today included, surviving releases.

**Architecture:** These reads already keep their work in memory by keys made of everything a piece is built from
(`otDates`, `otDayCards`, `attendanceDayPieces`, register weeks). Stage 2 puts a database tier behind those stores
(`mis_report_kept`, one row per key, the newest per slot), adds a clock mark to the keys so yesterday and today can be
kept too, gives the four Manpower views the same week keys, and lets the 4 a.m. run call the reads themselves for the
default dates of every scope seen in use. The answers are the same code as today; only where the pieces come from changes.

**Tech Stack:** Node ESM, Express, PostgreSQL (row security), worker threads (`report-build-pool.mjs`), node:test, PGlite /
embedded PostgreSQL for database tests.

**Spec:** `docs/superpowers/specs/2026-12-03-4am-report-prebuild-design.md` (sections 8.2–8.8, Stage 2).

## Global Constraints

- Every table must come out the same as a live build ("Not in this build": no change to figures, rules, columns, steps, look).
- "Show at once": a stored piece is used only while its key (everything it is built from) is unchanged.
- A login limited to some mines never reads another mine's piece: row security on the store, keys include the scope.
- `REPORT_PREBUILD=0` turns off the database tier and the 4 a.m. warm (memory stores work as before).
- The 4 a.m. work stops at 07:00 IST; the day-time warm runs only while the report lane is not busy.
- Pieces kept 45 days; every list in a key in one fixed order (lesson of PR 605).
- New `/api` routes: none in this stage. HR keeps its rule "never add another stored copy of trip card attendance": the
  work is stored on the Pulse-II side only.

## Review Focus

1. A piece built at 05:50 for yesterday must not be used at 06:10 after Shift C ended (clock mark).
2. A scoped login (Sasti only) must not get a piece built for all sites, nor write one (row security on `sites`).
3. Two reads of the same slot at different snapshots: the later write wins, the other is only a miss later.
4. The database tier failing (table missing, write refused) must never fail a read: it falls back to building.
5. The 4 a.m. warm must not keep the pool busy at 07:00 or run on the staging slot.

---

### Task 1: The kept store (`mis_report_kept`)

**Files:** Create `server/services/report-kept.mjs`; modify `server/services/row-security.mjs`,
`server/routes/log-book.mjs` (schema in `ensure`), `server/services/attendance-answer-cache.mjs` (`has` on text caches).
Tests: `test/report-kept.test.mjs` (PGlite), `test/report-prebuild-postgres.test.mjs` (row security on a real database).

**Produces:**
- `REPORT_KEPT_SCHEMA` (table: key TEXT PK, family, slot, book_date DATE, sites TEXT[] NULL = all, piece BYTEA, bytes,
  built_at; indexes on slot and (family, book_date)).
- `createKeptPieces({pool,memory,family,enabled,log})` → `{load(client,keys), get(key), set(key,value,keepMs,{slot,date,sites}), flush(), stats()}`.
  `load` reads keys missing from memory in one query and puts them in memory; a failed read is logged and ignored.
  `set` puts the value in memory and queues one database write (insert or touch, then delete other keys of the slot);
  strings are packed for the database; a loaded string piece comes back packed (the workers unpack both).
- `purgeKept(client,before)`.
- Row security: `mis_security.sites_allowed(text[])` — NULL means every site (allowed only to an all-sites or trusted
  scope); otherwise every listed site must be allowed. Restrictive policy on the table, same backend policy as the others.

Tests: load/get/set round trip (bytes and text); the newest key replaces the slot's older one; `enabled:false` never
touches the database; a failed write does not throw; with row security a Sasti login reads its own row, not a NULL-sites
row nor a Jayant row, and cannot write a NULL-sites row.

### Task 2: The clock mark

**Files:** `server/rules/manpower-report.mjs` (export `clockMark(shifts,dates,now)`), `server/rules/attendance-read.mjs`,
`server/rules/manpower-week.mjs` (thread `now` from the input into `buildManpowerReport`). Test: `test/report-clock-mark.test.mjs`.

`clockMark` returns, per date, `[date<today(IST), count of Shift Master end instants of that date that are ≤ now]`, built
from every Shift Master time pair (a superset of the windows the build uses, so it can only change more often, never
less). For a date two or more days back it is constant.

Tests: the mark changes exactly when a shift end passes and at midnight; constant for a date two days back; a build given
`now` before and after a shift end gives `not_due` then `none`, and the marks differ.

### Task 3: OT & Multiple Duties from the store

**Files:** `server/routes/manpower-report-api.mjs` (`readOtWeeks`), `server/services/attendance-answer-cache.mjs`.
Tests: `test/manpower-report.test.mjs`, `test/manpower-report-postgres.test.mjs`.

- Every date kept (yesterday and today too); `otDateKey` gets the clock mark of its date; the build gets the read's `now`.
- `otDates` and `otDays` become kept stores (family `ot` slot = the existing slot; family `ot-cards`, sites = the card
  site, slot = site|date|fields); `load` before the plans are read.
- `readOtWeeks(req,filters,timing,{piecesOnly})`: with `piecesOnly` it stops after the pieces are built (no answer).

Tests: a second server (fresh memory, same database) finds every date in the database and builds none; the answer equals
the first; yesterday is kept and is built again after a shift end passes.

### Task 4: Attendance register and HR feed from the store

**Files:** `server/routes/manpower-report-api.mjs` (`readAttendance`). Tests as Task 3 plus
`test/hr-attendance-day-pieces.test.mjs`.

- HR feed day pieces and register weeks: every date / week kept; keys get the clock marks of their dates; slot
  = scope + dates (+ hr flag); the build gets `now`. Answers stay in memory only.

Tests: second server finds the days / weeks; same answer; a recent week rebuilt after a shift end.

### Task 5: The four Manpower views keep their weeks

**Files:** `server/routes/manpower-report-api.mjs` (`readWeeks`), `server/rules/manpower-week.mjs` (packed week, join on the
worker: `manpowerViewsAnswerJson`), `server/services/report-builds.mjs`.

- Each week of a view gets a key like the register's (view, scope, sites, range with filters, masters, site names, the
  week's batches, card fingerprints and batch links of its days, entries, HR absences, clock mark) and a stored piece
  (family `manpower-<view>`); the week build returns packed JSON; the join, the Category counts and the site cut run on
  the worker and return the JSON text that is sent.

Tests: the existing view-vs-full-report checks still hold; second server finds the weeks; a changed card rebuilds only its
week.

### Task 6: Scopes in use and the 4 a.m. warm

**Files:** `server/services/report-scopes.mjs` (new), `server/services/report-prebuild.mjs`, `server/routes/manpower-report-api.mjs`
(return `warm`), `server/routes/log-book.mjs` / server start (wire), `server/services/health-report.mjs` if needed.
Tests: `test/report-prebuild.test.mjs`, `test/report-scopes.test.mjs`.

- Each Stage 2 read notes its scope (sorted canonical sites or null) in `app_settings` `report_prebuild_scopes`, at most
  once an hour per scope per server; scopes not seen for 14 days drop out.
- After the log book days, the nightly warms for each scope seen: OT, register and Shift-wise for yesterday−10..yesterday;
  register for the month to yesterday (whole previous month on the 1st); the HR feed (all sites) for the month to
  yesterday. Same stop at 07:00 and claim row; counts per family in `performance.prebuild` (`warm`).
- Day-time: once an hour, only while the lane is idle, the same default-day warm for scopes seen in the last day.

Tests: the nightly calls each warm with the right dates and scopes; stops at 07:00; skips when the lane is busy;
a failed warm is counted and the rest goes on.

### Task 7: Whole check and PR

Full suite, Postgres tests, whole-branch review, PR with the owner's yes by number, release, read `/api/health` next morning.

## Rulings

- Answers stay in memory only: they change with any card of the range, are up to 50 MB of text, and are joined in a few
  seconds from stored pieces.
- OT step answers (the 143 MB answer) move to a following PR (Stage 2b), after the live figures of this stage show how
  much of an open the answer still is.
