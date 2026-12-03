# Every report ready at 4 a.m. (Pulse-II MIS, then HR Pulse)

Date: 3 Dec 2026. Asked by the owner (Mohit Chadda). Status: design, waiting for his approval. Nothing is built.

## 1. What he asked, in his words

"Now, since we have freezed the date, I would like you to fetch the data every day at 4 a.m. So whenever somebody logs
in, so this data has to be pre-applied, so it will not take much of the time to open, and make this in each and every
report, whichever is there, in complete MIS with the same rule of 10 days and complete HR. Please do complete detailed
drilling."

His photo: dashboard Sr 2 Trip Timing & Gap, 22-11-2026 to 02-12-2026, "Loading complete report data... 5 s · the server
is reading 11 days of log books · last time it took 35 s".

"Freezed the date" = PR 716 (3 Dec 2026): every dashboard Sr No opens on To = yesterday, From = 10 days before To, and
follows the top dates.

Asked whether a card a site saves after 4 a.m. must show at once or may wait for the next morning, he chose
**"Show at once"**.

The 18 Nov 2026 note in `server/services/operations-day-store.mjs` already carries an earlier wish of his for the same
thing ("pre-buffer it … if a batch is recreated or modified … again it should buffer … every day morning 4 a.m."). It was
built only for closed days of the 14 Step reports.

## 2. Why (my reading)

A report is opened many times a day on the same 11 days. Today every open does the whole work again (Trip Timing reads
every card with its trip rows: 35 s for 11 days). The work can be done once at night, when nobody is waiting, and only
the part a site changed since then needs doing again during the day.

## 3. Goals

1. Every date-range report in Pulse-II MIS opens on yesterday and the 10 days before (the dashboard rule), from the
   dashboard and from the Reports menu.
2. At 04:00 IST the server works out every such report's figures for those days and keeps them in the database.
3. When a report is opened, what was worked out at 4 a.m. is used for every mine-day that has not changed since; a
   mine-day a site changed (card saved, corrected, deleted, batch locked or reopened) is worked out again at once, so the
   report always matches the cards as they are now ("Show at once").
4. Every step of every report opens quickly, down to the last drill-down: the server sends only what the step on the
   screen shows, never the whole reading.
5. A login limited to some mines sees exactly what it sees today: no other mine's figures, names or doors.
6. Then the same for HR Pulse's heavy reports (stage 4, needs two answers from him, see section 10).

Targets (to measure on live, not promises): a Sr No or report opened on the default dates, nothing changed since the
last build: answer at the server in about 3 s or less; each step press after that under 1 s. Each changed mine-day adds
its own build time (a few seconds), once; the next person gets it ready.

## 4. Not in this build

- Any change to a report's figures, rules, columns, steps or look. Every table must come out the same as a live build.
- Reports that show the state right now and have no dates: Fleet Capacity, Equipment Deployment, BD Ageing, the
  6/12/24 h panel, live batch board. They stay as they are.
- Reports that need an upload (Sheet Mismatch, Site Sheet vs Trip Card, Trip Card vs Bio-punch) and the Commercial group
  (no data).
- Payroll pages (Payroll Dashboard, Salary Tracker, Final Attendance Roster, Salary Processing): they work by month.
- Keeping anything in the browser between logins. The work is kept on the server only.

## 5. What must never happen (anti-goals)

- A report showing an old figure for a mine-day that changed after 4 a.m. (he chose "Show at once").
- A login seeing another mine's data because a ready answer was built for all mines.
- The 4 a.m. work, or the day-time catch-up, slowing the server while people work (scanning, VLB entry). Releases and
  restarts must not lose the night's work.
- A report's figure differing from what the same report shows without the ready pieces.

## 6. What exists today (origin/main 102a3de, 3 Dec 2026)

| Report | Opens on | Kept today |
|---|---|---|
| Dashboard cards | dashboard dates | nothing |
| Sr 1 Batch Status & Turnaround | dashboard dates (menu: 1st of month to today) | nothing (build uses the time now) |
| Sr 1 Caliber ID re-check | 1 Nov to today, one ask per day | browser only, 5 min |
| Sr 2 Trip Timing & Gap, Sr 4 Loading (Chart), BD-hours tabs | dashboard dates / month | nothing: every card with trip rows read on every open (`/api/reports/operations?parts=logbooks`) |
| Sr 3 OT & Multiple Duties, MIS-HR OT (Live) | dashboard dates / month | packed date pieces in memory 3 h; yesterday and today never kept |
| Sr 5 Attendance Month-wise, Batch-wise, MIS-HR OT (Payroll) | dashboard dates / month | `mis_attendance_day_cards` (locked days), weeks/answers in memory 30 min |
| Sr 6 Shift-wise, Manpower by Category, Reconciliation, Shift Performance | dashboard dates / month | nothing but kept masters |
| 14 Step reports (Daily, registers, Vehicle-wise Trip, Shift, Utilisation, Breakdown, Meters, Missing, Site/WO, Trends, Scans) | 1st of month to today | `mis_operations_day_records` (locked days only, sweep 5 min, nightly 04:30), server-built steps held 3 min |
| VLB / ELB Reports | last 31 days | all batches read, shared 3 s |
| Meter Continuity, Door/Machine production | month / today, read on Run | nothing |
| Biometric integration, Mismatch attendance, Late come / early going, Miss punch (MIS pages) | 1st of month to today | attendance caches |

Every memory store above is emptied by each release (several a day) and is per server.

## 7. Approaches considered

1. **Ready pieces in the database, one per mine per day (chosen).** At 4 a.m. each report family's work for each
   mine-day is done and stored with a fingerprint of that mine-day's cards and batches. An open reads the fingerprints
   (one grouped query), takes the pieces that still match, works out only the mine-days that changed (and stores them),
   joins them, and answers step by step. Survives releases. Stays fast after a site saves cards, because only that
   mine-day is redone. Builds on what the 14 Step reports, the attendance store and the OT date pieces already do.
2. One ready answer per report, built at 4 a.m. Simple, but one saved card in any of the 11 days spoils the whole
   answer; sites save cards all day, so after about 9 a.m. it would almost never be used. Rejected.
3. Warm the memory stores at 4 a.m. Cheap, but releases wipe them, Trip Timing has none, and keys change with any card.
   Rejected.

He was told the three and that I would go with 1 unless he said otherwise.

## 8. The design (Pulse-II MIS)

### 8.1 Dates

- One rule for every date-range report: To = yesterday (IST), From = 10 days before To. The dashboard already has it
  (`defaultDashboardRange` in `src/log-book-dashboard.jsx`); the Reports menu reports, VLB / ELB Reports, Meter
  Continuity and the MIS attendance pages take it from the same shared function instead of `monthStartDate(today)`.
- **His answer (3 Dec 2026, "Keep them on month"):** the reports that work by salary month keep the month: Attendance
  Month-wise and MIS-HR OT (Payroll) from the menu; the MIS attendance pages Mismatch, Miss punch, Late come / early
  going, Biometric integration; Meter Continuity; and HR Pulse's Manual Biometric, Rectification, Final Report. They
  open on the 1st of the month to yesterday (today they run to today). The 4 a.m. run makes those days ready for them
  too (up to 31 days per scope), after the 11 days.
- My call: on the 1st of a month, when "1st to yesterday" would be empty, they open on the whole previous month.
- People can still choose any dates. Other dates use the same pieces when they lie in the kept days (8.2), otherwise they
  are read live as today.
- The OT drivers tally ("Red in month / year", `/api/reports/manpower/ot-drivers`) reads the whole year for one site on
  each press; it is left as it is (outside the kept 45 days).
- Door/Machine production (one date) opens on yesterday.

### 8.2 The piece store

- One table `mis_report_pieces`: family (`timing`, `ops`, `ot`, `attendance`, `manpower`, `batch-status`, …), scope (the
  mine list it was built for, sorted, `*` = per-mine piece), site, book_date, form (version of the stored shape; raising
  it rebuilds everything of that family), fingerprint, piece (gzip-packed JSON, `server/rules/packed-json.mjs`), built_at,
  build_ms, bytes. Primary key (family, scope, site, book_date).
- Same row security policy as `mis_log_books` (the restrictive site policy of `row-security.mjs`).
- Kept for the last 45 days (as the existing stores); older rows are deleted by the nightly run.
- The existing `mis_operations_day_records` either moves into this table (family `ops`) or stays and gains the same
  rules (unlocked days, 04:00). Builder's call; one store is preferred.

### 8.3 Fingerprints ("has this mine-day changed since?")

- Per mine-day: count, sum of ids and sum of revisions of its cards, and each batch's `id@closure_revision` with the open
  mark (`operationsDaySignatures` / `cardSignatures` already compute this in one grouped query).
- Plus whatever else the family's figures read, each family listing its inputs in one place: the master lists it uses
  (Shift Master, Equipment master, Employee Master, A Form …), HR absences and corrected duty times (OT / attendance), the
  Pulse BD copy (BD-hours tabs, Loading), biometric punches (attendance).
- Many of these change all day on live: the Employee Master is copied from HR Pulse every minute, Equipment / Shift /
  Users masters from Pulse every hour, the Pulse BD copy every minute, punches on every attendance open. A mark over all
  masters together (today's `MASTERS_MARK_SQL` / `mastersKey`) would make every piece stale at every edit. So (my call,
  following "Show at once": a report always matches the data as it is now, cards or not):
  - a family's fingerprint holds marks of only the lists it reads, each mark made from the content (sorted), not from row
    versions, so a copy that rewrites an unchanged row does not count as a change;
  - inputs that change all day and are cheap to apply per person or per machine (punches, BD copy, where it is cheap the
    Employee Master matching) are applied at the join, not stored in the piece;
  - every rebuild records which input made it necessary (as `builtAgain` does for OT today), so the first days on live
    show how often each input really changes; if one input still spoils too many pieces, it moves to the join.
- Unlocked and open days are stored too (today's stores keep only locked days); the open mark in the fingerprint makes
  them be redone when the batch changes.
- Every list put into a fingerprint is sorted first (lesson of PR 605: live returns rows in another order).
- Rule changes in a release (my call, same principle): each family's fingerprint also holds a hash of the rule code that
  builds it (its shared modules' text, worked out once at start). A release that changes a family's rules makes its
  pieces stale by itself; nobody has to remember to raise a version. Right after such a release the catch-up redoes that
  family's default 11 days first, newest first. Until it has, opens of that family work as today (slower), never with
  old figures. A release that does not touch a family keeps all its pieces.

### 8.4 The 4 a.m. run

- 04:00 IST every day (the existing 04:30 nightly of the Step reports moves to 04:00 too).
- One run for the whole database: an advisory lock plus a claim row for the date in `app_settings` (survives a restart:
  a run cut by a restart carries on from what is missing; nothing is done twice). Runs on the live slot only.
- Order: the default 11 days for every family first, newest day first, then the month-to-yesterday days of the salary-month
  reports, then the rest of the 45 days.
- Work goes through the existing build workers (`report-build-pool.mjs`), a few mine-days at a time, so the server
  stays responsive. It stops before 07:00 IST if not finished; the rest is done by the day-time catch-up.
- `/api/health` gets `performance.prebuild`: when the last run started and ended, pieces built per family, failures,
  total size.
- `REPORT_PREBUILD=0` turns off the run, the catch-up and the use of pieces (everything read live, as today).

### 8.5 Day-time catch-up

- Every 10 minutes, within the default 11 days, mine-days whose fingerprint no longer matches are redone and stored, at
  most a fixed number per pass, only while the report lane is not busy. So a day a site just saved is usually ready
  before anyone opens it.
- An open never waits for the catch-up: it redoes what it needs itself and stores it.

### 8.6 Opening a report

1. Read the fingerprints of the asked dates and mines (one query).
2. Take the matching pieces from the store; work out the missing or changed mine-days now (through the workers) and
   store them.
3. Join the pieces. Everything that spans cards, mines or days is done at the join, not in a piece, so the result is the
   same as a whole build: for example the site spelling chosen across all cards, overlaps between cards, a person's
   two-site OT marks, neighbouring days of the OT rule.
4. Keep the joined reading in the worker while its fingerprints stay the same (not just 3 minutes), so step presses and
   the second person opening the same dates do no reading at all.
5. Answer only the step on the screen (the pattern of `GET /api/reports/operations/steps`).

The loading line keeps starting "Loading" (the dashboard waits on it) and says what happened, for example
"ready since 04:00 · 2 mine-days updated now".

### 8.7 Mines a login may see

- Families whose figures are per card (Trip Timing, Loading, Step reports, Batch Status, VLB / ELB): pieces per mine;
  the join uses only the login's mines. Same answer as today's per-card filter.
- Families with rules across mines (OT & Multiple Duties two-site marks, attendance "other sites" of a person, Manpower
  views): today they are built only from the login's own mines. Pieces are kept per mine list ("scope"): all mines, plus
  every mine list used by an active login. The 4 a.m. run builds every scope in use; a new scope is built on its first
  open and stored.
- Parts that belong to one login (dashboard kinds and drafts count, re-check Apply rights, Trip Timing personal exception
  rules) are never stored; they are applied at the join.

### 8.8 Families, in build order

**Stage 1 — the 4 a.m. run, the store, Trip Timing & Gap and Loading (Chart) (Sr 2, Sr 4, their menu reports, BD-hours
tabs).**
- Today the browser downloads every card with its trip rows (about 15 MB a day) and works the report out
  (`shared/trip-timing-report.mjs`, `shared/loading-machine-report.mjs`, already shared code).
- New: the server works it out with the same shared code; a piece = that mine-day's trip entries before the cross-card
  marks; the join adds site spellings and overlaps; personal exception rules are sent with the request and applied at
  the join. New routes under `/api/reports/…` (covered by the Reports right in `shared/mis-application-access.mjs`; a test
  proves a site MIS login can call them).
- The two screens keep their look and steps but ask the server per step.

**Stage 2 — OT & Multiple Duties, Attendance Month-wise / Batch-wise / Shift-wise, Manpower by Category /
Reconciliation / Shift Performance, MIS-HR OT (Live and Payroll), the HR feed of HR Pulse.**
- The packed date pieces that live in memory today (`otDates`, `attendanceDayPieces`, weeks) are kept in the store
  instead, yesterday and today included, per scope.
- The 143 MB OT answer becomes step answers (only the step on screen).
- HR Pulse's trip-card reads of Pulse-II (`/api/integrations/hr/attendance`) use the same stored pieces, so HR's trip
  card screens get faster without HR keeping a copy.

**Stage 3 — the rest.** The 14 Step reports (store unlocked days too, 04:00), Batch Status & Turnaround (pieces for
closed batches; open batches' age worked out at the time of asking), dashboard cards, Caliber ID re-check day answers,
VLB / ELB Reports (read only the batches of the dates), Meter Continuity, the MIS attendance pages, and the Reports menu
dates (8.1).

**Stage 4 — HR Pulse** (section 10).

### 8.9 Proof before each release

- For every family: a test that builds many date ranges, mine lists and filters both ways (joined pieces vs one whole
  build) and expects the same tables, with the database rows in a shuffled order (pattern:
  `test/ot-day-pieces.test.mjs`, `test/hr-attendance-day-pieces.test.mjs`).
- A test that a changed card and a relocked batch each make exactly their mine-day be redone, that a master edit makes
  exactly the pieces that read that list be redone, that a copy rewriting unchanged master rows makes nothing be redone,
  and that a change to a family's rule code makes only that family be redone.
- A database test on a local PostgreSQL for the store, row security and the claim row.
- A cache change is not done until a hit is seen on live: after release read `performance.prebuild` and the family's
  read figures, from users' own opens; no test loads on live in working hours.

### 8.10 Release

- One PR per stage. Each needs his yes naming the PR number; releases go through the Telegram Approve path.
- First 4 a.m. run after a release: read `/api/health` the same morning and tell him what was built and how long it took.

## 9. Size and cost (estimates, to be measured)

- Trip Timing pieces: about 31,000 trip rows a day for all mines; packed maybe 1 to 3 MB a day. OT date pieces were
  measured at about 1.3 MB a date packed. 45 days of every family: a few hundred MB in the database. If the first night
  shows more than about 1 GB in all, keep fewer days for the biggest family.
- 4 a.m. run: Trip Timing was 35 s for 11 days in working hours; OT about 75 s cold for a month. The whole run is
  expected to take well under an hour; to be read from `performance.prebuild`.

## 10. Stage 4 — HR Pulse (two answers needed from him)

What HR Pulse is like today (caliber-hr, read 3 Dec 2026):
- The heavy reports read HR Pulse's own punches: Manual Biometric › Attendance and Other Staff (`attendance/dat/register`),
  Rectification, Final Report, the employee attendance card. They open on the 1st of the month to today. Locked days of
  the Final Report are already stored (`hr_dat_final`).
- The trip card screen (Trip card and logbook) reads Pulse-II live for today; it gets faster through stage 2 on the
  Pulse-II side.
- The HR API has no timed jobs of this kind, 5 database connections and a 5-second limit per statement, so the run has
  to work in small pieces and never hold a connection while it waits.
- Its rules file (`AGENTS.md`) says "Never add another stored copy of trip card attendance". The HR server also cannot
  read Pulse-II at 4 a.m. (it reads with the signed-in user's own sign-in).
- Several register screens (Monthly, Weekly/Daily, Site-wise, Miss punch, Gate pass, Late come / early going) always come
  back empty today because their tables are emptied on every start; that is not part of this work.

Proposed: the same pieces idea for the DAT reads (per site-day, fingerprint of that site-day's punches and the masters
they use), built at 04:00 by the HR API, used by the four reports above. No stored copy of trip card attendance in HR.

His answers:
1. The reports that work by salary month, in both apps (listed in 8.1): **keep the month** (3 Dec 2026), 1st of the month
   to yesterday, ready at 4 a.m.
2. Still to confirm: keep the rule "never add another stored copy of trip card attendance" (my pick: keep it; the Pulse-II side does the
   work)?

## 11. Calls I made (for him to check)

- The Caliber ID re-check keeps its own range (1 Nov to today): it is a list of cards waiting for a correction, not a
  report; a 10-day range would hide older waiting cards. Its day answers are still made ready at 4 a.m.
- Reports with no dates (Fleet Capacity, Equipment Deployment, BD Ageing, 6/12/24 h, live board) are left as they are.
- Door/Machine production opens on yesterday instead of today.
- Pieces are kept 45 days, so changing the dates within the last 45 days is also fast.
- The day-time catch-up every 10 minutes (8.5).
- Masters, punches and the Pulse BD copy count as changes too ("Show at once" for everything, not only cards), with the
  fast-changing ones applied at the join (8.3).
- A release that changes a report's rules makes that report's pieces be redone by itself; that report is slower for a
  few minutes after such a release, never wrong (8.3).
- The OT drivers year tally is left as it is.
- Four stages, Pulse-II first, Trip Timing first of all.

## 12. Left to the builder

- Whether `mis_operations_day_records` moves into the new table or stays beside it.
- The exact piece shape of each family and what is done at the join, proven by the tests of 8.9.
- Per-pass limits of the catch-up and the number of mine-days built at once at 4 a.m.
- The exact words of the loading line.
