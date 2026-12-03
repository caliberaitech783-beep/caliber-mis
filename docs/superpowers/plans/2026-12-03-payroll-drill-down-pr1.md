# Payroll Dashboard drill-down, release 1 (days to the end + Sr 3 · Exceptions) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On the Payroll Dashboard, Sr 1's days open down to one person's trip cards, and a new Sr 3 lists every exception of the month, site-wise.

**Architecture:** Pure rules in `shared/` (words, counting), read-only routes under `/api/payroll-dashboard/`, screens built with `ReportSection` in stacked steps. Each step asks the code that owns the rule (attendance approval, the attendance register, the tables that keep the trails); nothing is decided or written here.

**Tech Stack:** Node 22 ESM, Express, PostgreSQL (PGlite in tests), React, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-03-payroll-drill-down-exceptions-design.md` (sections 7.1, 7.2, 8, 10, 11). Release 2 (7.3, 7.4, 7.5) gets its own plan after this one is live.

## Global Constraints

- Every new route is `GET`, behind `requireSession`, sets `Cache-Control: no-store`, refuses a site with 403 unless `salary.rolesFor(user)(site).view`, and has its own line in `misRequestAllowed` (`shared/mis-application-access.mjs`).
- Nothing writes. Never call `GET /api/salary/master`, `masterList`, `calculate`, `readiness`, or the live roster build.
- No bank account number, IFSC, PAN, UAN, Aadhaar digit or rupee amount in any answer. `mis_salary_trail.details`, `mis_salary_runs.lines` / `totals` and `mis_salary_holds.to_pay` are never selected.
- Only People on duty (`day-people`) and Cards may wait for HR Pulse (through the register's own read). Every other read never does.
- Steps are stacked `ReportSection`s titled `Step N · …`; the pressed line carries `report-row-picked`; no search box or toolbar of its own.
- A missing table (`42P01`) reads as no rows; any other database error is thrown.
- Dates are shown `DD-MM-YY`, times with `istTime` (`shared/attendance-approval.mjs`).

## Review Focus

1. A date with no saved day, no batch and no mark (outside the window, not due): `/day` answers 200 with `trail:[]` and words saying so; it does not call `dayDetail`.
2. A "No work at site" date reopened by OTP: its history still shows in `/day` and Sr 3 (read from `mis_attendance_days`, marks from `mis_attendance_no_work` including removed ones).
3. A locked date whose shifts do not make the whole day: Step 2 says "No: its shifts do not make the whole day", `/day-people` answers `counted:false` with the reason and no people, Sr 3 lists it as kind 15.
4. A trail with `unlocked` → `batch_reopened` → `batches_changed` → approvals: one exception line (kind 2), not three; the same pair with no sanction before it: one line of kind 4.
5. A login of another site asking any new route with that site: 403, and the answer of `/exceptions` holds no line of that site.

---

### Task 1: The words and the counting (pure)

**Files:**
- Create: `shared/payroll-exceptions.mjs`
- Modify: `shared/payroll-dashboard.mjs` (`PAYROLL_PANELS`, `dayBoxes`)
- Test: `test/payroll-exceptions.test.mjs`, `test/payroll-dashboard.test.mjs` (panel list)

**Interfaces (Produces):**
- `EXCEPTION_KINDS`: `{1..15: {payrollSr:string, group:string}}`; `EXCEPTION_GROUPS`: ordered `[{key,label,kinds:number[]}]` with keys `noWork, reopened, sentBack, batches, notCounted, hrPulse, punchOt, roster, sheets, holds` and the labels of spec section 8 Step 1.
- `dayTrailLines(trail) → [{level,what,by,at,from,reason}]`: `level` is the level's label (`levelInfo`), `what` one of `Approved`, `Sent back`, `Taken back as it is`, `Reopened with an OTP`, `Batch reopened or added at the site`, `Batches changed: the day starts again at Site HR`, `Marked "No work at site"`; `by` is `entry.name||entry.by`, and `at the site (name not kept)` for the two batch actions.
- `dayExceptions({siteKey,date,trail}) → [{siteKey,kind,date,what,by,at,reason,opensDay:true}]` by the rule of Review Focus 4. A sanction line's `what` ends with ` · then the batch was reopened DD-MM HH:MM and closed again DD-MM HH:MM` when the pair follows it.
- `doneDifferently(trail) → string`: the kinds of the day joined with ` · ` (`No work at site`, `Reopened by OTP once|N times`, `Sent back once|N times`, `Taken back as it is`, `Batches changed at the site`), `''` when straight.
- `lockedBy(trail) → string`: the name on the last `approved` entry of level 4.
- `countedWords({locked,noWork,open,batches,inRegister}) → {counted:'yes'|'no-work'|'no-open'|'no-shifts'|'', label}` with labels `Yes`, `No work at site`, `No: a batch is open`, `No: its shifts do not make the whole day`, `''` (no batch).
- `monthExceptions({days,noWorkLive,registerDays,hrChanges,punches,staffOt,rosters,replacedRuns,salaryTrail}) → lines` sorted by `at`; each `{siteKey,kind,date,payrollSr,what,employee,by,at,reason,opensDay}`. Row shapes are the column names of Task 3's reads.
- `exceptionCounts(lines) → {groupKey:number,…,all:number}`; `exceptionTotal(siteLines)`.
- `dayBoxes({…,registerDays=null})`: every box gains `batches`, `shifts`, `lockedAt`, `lockedBy`, `counted`, `countedLabel`, `different`, `opens`.
- `PAYROLL_PANELS` gains `{sr:3,name:'Exceptions, site-wise'}`.

- [ ] Step 1: tests for each function with the values above (one trail per kind, the pairing rule, a straight day → `''` and no line, counts adding up to `all`).
- [ ] Step 2: run `node --test test/payroll-exceptions.test.mjs` → fails (module missing).
- [ ] Step 3: implement.
- [ ] Step 4: run both test files → pass. Commit.

### Task 2: The day reads (server)

**Files:**
- Modify: `server/routes/payroll-dashboard.mjs`, `server.mjs` (hand in `attendanceRead:read=>logBooks.attendanceRead(read)`), `shared/mis-application-access.mjs`
- Test: `test/payroll-drill-routes.test.mjs`

**Interfaces (Produces):**
- `createPayrollDashboard({…,attendanceRead=null})` adds `day`, `dayPeople`, `cards`.
- `GET /api/payroll-dashboard/site?list=days`: boxes as Task 1 (register days from `lockedSiteDays(shifts,batches)` of `server/rules/manpower-report.mjs`, with the Shift Master rows and the window's batches; kept with the month's facts).
- `GET /api/payroll-dashboard/day?site=&date=` → `{site,siteKey,date,stands,trail,batches:[{shift,closed,closedAt,createdBy}],summary|null,marks:[{reason,by,at,removedAt,removedBy,removedReason}],counted,countedLabel,words:[string]}`.
- `GET /api/payroll-dashboard/day-people?site=&date=` → `{site,date,counted,reason,lines:[{key,employeeKey,employeeId,employeeName,shift,cameFrom,machine,trips,hours,entered,batch,note,review}],duties,people}`; the register's answer for the site and date is kept 60 s.
- `GET /api/payroll-dashboard/cards?site=&date=&employee=` → `{site,date,employeeId,employeeName,cards:[{cardNo,book,shift,machine,openingHmr,closingHmr,openingKmr,closingKmr,trips,entered,savedBy,savedAt,changedAt,revision,batch,review}],entries:[{what,shift,machine}]}`.

- [ ] Step 1: route tests on PGlite with stand-in `approval`, `roster`, `salary`, `attendanceRead`: the five Review Focus lines that belong here, "nothing written" (row counts before and after), no bank or amount key in any JSON, `misRequestAllowed` true for each new route and false for a made-up one.
- [ ] Step 2: run → fail. Step 3: implement. Step 4: run → pass. Commit.

### Task 3: The exceptions reads (server)

**Files:**
- Modify: `server/routes/payroll-dashboard.mjs` (or a new `server/routes/payroll-exceptions.mjs` it calls), `shared/mis-application-access.mjs`
- Test: `test/payroll-drill-routes.test.mjs`

**Interfaces (Produces):**
- `GET /api/payroll-dashboard/exceptions?month=` → `{month,monthLabel,asOf,groups,standing:[string],sites:[{site,siteKey,counts,all}],total|null}`.
- `GET /api/payroll-dashboard/exceptions/site?site=&month=&group=` (`group` empty = all) → `{site,month,group,lines}`.
- Reads (named columns only): `mis_attendance_days`, live `mis_attendance_no_work`, `mis_hr_attendance_changes` (`status='used'`), `mis_roster_punch_sanctions`, `mis_roster_staff_ot`, `mis_final_roster_months.trail`, `mis_salary_runs` with `replaced_at` (never `lines`, `totals`), `mis_salary_trail` (never `details`). One reading of all sites kept 60 s.

- [ ] Step 1: tests: one seeded row per kind gives one line in the right group with who, when, why; another site's login gets 403 and none of its lines; no `details`, `lines`, `totals`, `to_pay` key in the JSON. Step 2: fail. Step 3: implement. Step 4: pass. Commit.

### Task 4: The screens

**Files:**
- Create: `src/payroll-day-steps.jsx` (`DayStepsView`, `DaySteps`), `src/payroll-exceptions.jsx` (`ExceptionsView`, `ExceptionsPanel`)
- Modify: `src/payroll-dashboard.jsx` (Step 2 · Days columns and press; `PANEL_VIEWS[3]`), `src/payroll-dashboard.css`
- Test: `test/payroll-drill-screen.test.mjs`, `test/payroll-dashboard-screen.test.mjs` (stand-ins for the two new imports), `test/report-step-style.test.mjs` if it lists screens

- [ ] Step 1: screen tests with `renderToStaticMarkup`: Step 2 · Days headings and a line; pressing state draws `Step 3 · SITE · DATE · Approvals`, `Step 4 · … · People on duty` (and its "Reading the attendance register…" line while it waits, and the reason line when not counted), `Step 5 · EMPLOYEE · DATE · Cards`; Sr 3 Step 1 headings in the order of `EXCEPTION_GROUPS`, Step 2 headings `Date, Payroll Sr, What was done differently, Employee, By, When, Reason`; steps above stay drawn.
- [ ] Step 2: fail. Step 3: implement. Step 4: `node --test` for the four payroll test files and `test/report-step-style.test.mjs` → pass. Commit.

### Task 5: Rule book, whole suite, preview

**Files:** Modify `AGENTS.md` ("Payroll Dashboard, Sr No wise": the drill-down, Sr 3, and the rewritten "never waits for HR Pulse" line).

- [ ] Step 1: `node --test` (whole suite) and `npm run build` → pass.
- [ ] Step 2: local preview (`npm run local:backend`, `npm run local:ui`), open `?page=payroll-dashboard`, press through each chain, screenshot.
- [ ] Step 3: commit, push, open the pull request.
