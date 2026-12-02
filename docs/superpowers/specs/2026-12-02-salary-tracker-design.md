# Salary Tracker — design

Date: 2 December 2026
Owner: Mohit Chadda. He approved the design below with "Yes, build it"; items marked "my call" are mine.
Source request: "create a HR dashboard … we have made multiple serial numbers … keep a track on the November salary site wise … upon clicking the site, it should show where it is standing right now. Is the user working? Are they facing any issues?"

## 1. Intent and why

Payroll runs through his Sr 1 to 13. Each Sr has its own screen, so nobody sees in one place which site is at which Sr, who it is waiting with, and whether that person is at work or stuck. He wants one screen for the month's salary (November 2026 first), one line per site, that answers three questions for a pressed site: where does it stand, are its people working, what trouble are they hitting.

## 2. Goals

- One read-only screen, **Salary Tracker**, opened as `?page=salary-tracker` (HR Pulse › Payroll Management links to it, like Final Attendance Roster and Salary Processing).
- **Step 1 · one line per site**: a coloured box for each Sr 1 to 13, "Stands at", "Waiting with", "Last movement" and how long ago, people signed in now, problems in the last 24 hours.
- **Step 2 · the pressed site**, three tables under it:
  1. Where it stands: each Sr, its state, who did it and when, and in plain words what stops the next one.
  2. People of the site (Site HR, Office HR, RHR, Directors, Finance): signed in now or last seen, last payroll action and when, problems, and whose turn it is.
  3. Problems faced: each refused or failed payroll action of the last 7 days, who, when, and the message they saw.
- **Step 3**: press a person for their actions and problems.
- Month picker from November 2026; default the current month's previous month while it is not paid (my call: default November 2026 until December has a locked roster; simply the month before today's).

## 3. Non-goals

- No button that changes anything: no approve, lock, save, remind or OTP here. Each line links to the screen where the work is done.
- No new entry by the sites and no new tracking of people. It reads what is already kept.
- No live roster build (the 13-second read), no salary calculation, no salary master build from this screen.
- No Telegram summary in this build (can follow).
- No salary figures per employee; site totals of a saved sheet only (employees, to pay), as the Salary Processing overview already shows.

## 4. Anti-goals

- Opening the tracker writes anything. In particular it must never call `salary.masterList`, `calculate` or `readiness` (they build missing master lines) or `attendanceApproval.overview` (it reconciles days).
- It slows the live server: Step 1 must be a handful of grouped reads; nothing per employee except the people with work in a locked roster, read from the stored roster once for each lock and kept (changed 2 Dec 2026 at the final review: the snapshot was opened for every locked site on every reading).
- It shows a wrong "done": a sheet saved before the roster was unlocked must show as "save again", not as done.
- It shows bank account numbers, IFSC or any salary line.
- It says a person "is working" when all it knows is that a browser is signed in. Words used: "Signed in now" (seen in the last 15 minutes, the User Sessions rule) and "Last payroll action".

## 5. The 13 Sr Nos and how each is read

Titles are his (payroll note of 29 Nov 2026). States: **done**, **work** (someone's turn), **stop** (cannot move until something named is fixed), **none** (not reached), **optional**.

| Sr | Title | Read from | Done when |
|---|---|---|---|
| 1 | Trip card attendance (drivers and operators) | `mis_attendance_days` of the roster's days; `roster1` on `mis_final_roster_months` | Roster 1 marked final |
| 2 | Biometric attendance (other staff) | `roster2` | Roster 2 marked final |
| 3 | Day-wise final roster and closing | `locked_at`, `trail` | locked for salary |
| 4 | Salary sheet passes approvals before payment | sheet status of every live sheet | every sheet approved |
| 5 | Salary from locked attendance | every locked site, on Step 1 and for the pressed site alike (changed 2 Dec 2026 after the preview: read for the pressed site only, Step 1 and Step 2 named different steps for one site): the locked snapshot's people with payable days or OT days, judged by Salary Processing itself (`salary.masterPeek`, which writes nothing), counts for each scheme (changed 2 Dec 2026 at the final review: the tracker judged the master itself, for both schemes as one) | for each scheme, its sheet is saved or none of its working people lacks a usable line; people with no scheme are told in red at every stage |
| 6 | Other income and deductions (optional) | `mis_salary_adjustments` count | optional, never blocks |
| 7 | Office HR calculates and saves | live `mis_salary_runs` (SC no., scheme, saved by, at) | every scheme with working people has its sheet saved, and none is out of date or sent back (changed 2 Dec 2026 at the final review: one saved sheet used to count for both schemes) |
| 8 | Salary sheet, PF report and TDS report | follows Sr 7 | sheets saved |
| 9 | RHR reviews and holds only the exceptions | status `saved` = with RHR | no sheet waits at RHR |
| 10 | Director approves and decides every hold | status `rhr_passed` = with Director | every sheet approved |
| 11 | Finance gets only the bank file | `mis_salary_bank_files` kind main, `mis_salary_payments` waiting, `mis_salary_finance` | bank file exported for every approved sheet |
| 12 | RHR releases held salaries only with a Director's OTP | `mis_salary_holds` | approved and nobody on hold |
| 13 | Finance pays released hold salaries in a separate bank file | payments kind release waiting, files kind release | approved, nobody on hold, no released salary waiting |

"Stands at" is the first Sr of 1, 2, 3, 5, 7, 9, 10, 11, 12, 13 that is not done. "Waiting with" is the role of that Sr (for Sr 1: the approval levels that hold days). Stops found from light reads: no approver named at the level that holds days, no Finance login named, a sheet out of date (`staleRefusal`), a sheet sent back, a day opened again after both rosters were marked final (Lock for salary is refused until it is locked again), and a scheme whose working people have no usable salary master line.

## 6. People and problems

- People of a site: `mis_attendance_approvers` levels 1 to 4 covering the site, `NAMED_RHR`, `NAMED_DIRECTORS`, and `mis_salary_finance`.
- Signed in now: an `auth_sessions` row of the login seen in the last 15 minutes. Last seen: `user_login_history`.
- Last payroll action: the newest of the roster trail, the salary trail, the attendance day trail and a successful `audit_events` line on a payroll path.
- Problems: `audit_events` with outcome `Failed` on `/api/attendance-approval…`, `/api/final-roster…`, `/api/salary…`, by a login of the site's people. `reason` holds the message the person saw. The payroll routes answer a refusal themselves, so those lines exist only because of the rule added with the tracker (`auditPayrollRefusal`, `server/rules/audit-trail.mjs`): a refused or failed payroll request of a signed-in person is recorded, the same one once in ten minutes, and so also shows on the Audit Trail screen. A problem whose request names another site is left out; one that names no site is shown for every site of that person (marked "site not named").

## 7. Who sees it (my call)

MIS administrators and super administrators: all sites. Directors (Level 4 or named): all their sites. RHR (Level 3 or named): their sites. Nobody else. The route checks it; the page is open to every login like Salary Processing and lists nothing for others.

## 8. Approaches

1. **A read-only tracker in Pulse-II reading the saved state (chosen).** All the data is here; no copy, no new entry. Cost: a second place that knows the stage rules, kept honest by reusing `STAGE`, `staleRefusal`, `approversFor`, `salaryRole`, `rosterRange`.
2. Build it inside Caliber HR. Dropped: HR Pulse would need a feed of every stage table, and its API pool is small (5 connections, 5-second limit).
3. A daily Telegram or PDF status note only. Dropped as the main thing: no drill-down and stale between sends. Can be added later on top of the same rule.

## 9. Parts

- `shared/salary-tracker.mjs`: the rule (facts in, Step 1 line / Step 2 tables out). Pure, tested with `node --test`.
- `server/routes/salary-tracker.mjs`: the reads and `GET /api/salary/tracker`, `GET /api/salary/tracker/site`. SELECT only; a missing table reads as empty.
- `src/salary-tracker.jsx` + `src/salary-tracker.css`: the screen, in the Step look (`ReportSection`).
- Wiring: `server.mjs`, `src/main.jsx`, `src/mis-navigation.mjs`, `shared/mis-application-access.mjs`, `AGENTS.md`.
- Later, separate repo: the menu link in HR Pulse › Payroll Management (caliber-hr), after this is live.

## 9a. After approval: Sr 2 of the Payroll Dashboard

On 2 December 2026 the owner ruled, in the session that built the Payroll Dashboard (PR 689): "Yes, Sr 1 + Sr 2". One Payroll Dashboard page holds every payroll report; Sr 1 is the site-wise salary status of his photo, Sr 2 is this tracker. So the screen is mountable: `embedded` (the page has the heading), `month` (the page's month; the tracker's own picker is hidden) and `fetcher` (the page's reader). `PAYROLL_PANELS` names `{sr:2,name:'Salary Tracker'}` and `PANEL_VIEWS` draws it. `?page=salary-tracker` stays as a direct address (my call). Who sees a site is unchanged from section 7, so Office HR sees its sites in Sr 1 and none in Sr 2 (my call, to be confirmed by him).

## 10. Left to the builder

Column widths, colours of the boxes within the app's palette, the exact wording of each stop, and the size of the action lists in Step 3.
