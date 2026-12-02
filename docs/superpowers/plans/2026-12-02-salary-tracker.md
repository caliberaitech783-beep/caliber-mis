# Salary Tracker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One read-only screen that shows, per site and month, where the salary stands across payroll Sr 1 to 13, who it waits with, whether those people are signed in and acting, and which payroll actions were refused or failed.

**Architecture:** A pure rule (`shared/salary-tracker.mjs`) turns plain facts into Sr states, the site line, people rows and problem rows. A route module (`server/routes/salary-tracker.mjs`) reads those facts with SELECTs only from the tables the payroll modules already keep, and answers two GET routes. A React page (`src/salary-tracker.jsx`) draws Step 1 / 2 / 3 with the app's `ReportSection`.

**Tech Stack:** Node ESM, Express, PostgreSQL (`pg` pool; PGlite in tests), React 18, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-02-salary-tracker-design.md`

## Global Constraints

- Read-only: no INSERT / UPDATE / DELETE / CREATE in `server/routes/salary-tracker.mjs`; it never calls `salary.masterList`, `salary.calculate`, `salary.readiness`, `attendanceApproval.overview` or `roster.siteRoster`.
- Reads run one after another on the pool (never `Promise.all` over queries): the live pool has been starved before.
- A table that does not exist yet (SQLSTATE `42P01`) reads as no rows.
- Never return `account_no`, `ifsc`, `lines` of a salary run, or any per-employee salary figure.
- Words on screen: "Signed in now" (seen in the last 15 minutes), "Last payroll action"; never "working".
- Sr titles, verbatim: 1 Trip card attendance (drivers and operators) · 2 Biometric attendance (other staff) · 3 Day-wise final roster and closing · 4 Salary sheet passes approvals before payment · 5 Salary from locked attendance · 6 Other income and deductions (optional) · 7 Office HR calculates and saves · 8 Salary sheet, PF report and TDS report · 9 RHR reviews and holds only the exceptions · 10 Director approves and decides every hold · 11 Finance gets only the bank file, matched to approval · 12 RHR releases held salaries only with a Director's OTP · 13 Finance pays released hold salaries in a separate bank file.
- Every new `/api` route is listed in `misRequestAllowed` and the page in `misPageAllowed` (`shared/mis-application-access.mjs`).
- Step tables are titled `Step N · …` and stay stacked (`AGENTS.md` "Report step style").
- Site keys: salary and roster tables use `canonicalSiteName(site)`; `mis_attendance_days` may also hold `siteKey(site)` of `shared/attendance-approval.mjs`. Read both, count a date once (highest level wins).

## Review Focus

1. A site with nothing saved anywhere and no approver named (Lalpeth OC): the line must read Sr 1 stopped with "No Site HR is named", not crash or show blank. → Task 1 test "an empty site".
2. A sheet saved before the roster was unlocked (Majri OC on 2 Dec): Sr 7 must be `stop` with "saves it again", and the site must stand at Sr 3 or earlier, never at Sr 9. → Task 1 test "out-of-date sheet".
3. A legacy sheet with scheme `ALL` and a site with only one scheme saved: both count as saved sheets without a missing-scheme error. → Task 1 test "sheets".
4. A failed request with no actor (expired sign-in, 401) or by a login outside the site's people must not appear as a person's problem; a problem naming another site is left out. → Task 2 test "problems".
5. A fresh database where the approval, bank or roster tables were never made: both routes answer 200 with every site at Sr 1. → Task 3 test "missing tables".

---

### Task 1: The rule — Sr states and the site line

**Files:**
- Create: `shared/salary-tracker.mjs`
- Test: `test/salary-tracker.test.mjs`

**Interfaces:**
- Consumes: `STAGE`, `staleRefusal` (`shared/salary-approval.mjs`); `APPROVAL_LEVELS`, `LOCKED_LEVEL` (`shared/attendance-approval.mjs`); `monthLabel`, `ROSTER_FIRST_MONTH` (`shared/final-roster.mjs`).
- Produces:
  - `TRACKER_STEPS`: 13 × `{sr,title,page}`; `page` is `attendance-approval` for Sr 1, `final-attendance-roster` for 2 and 3, `salary-processing` for 4 to 13.
  - `CHAIN=[1,2,3,5,7,9,10,11,12,13]`; states `'done'|'work'|'stop'|'none'|'optional'`.
  - `daysFacts(rows,dates)` → `{total,locked,waiting:{1,2,3,4},notReady,sentBack,unlocked,notStarted,lastAt,byDate:[{date,level,status}]}`; `rows` are `{date,level,status,updatedAt}`, a date may repeat.
  - `siteSteps(facts)` → 13 × `{sr,title,page,state,text,stops:[string],by,at}`.
  - `siteLine(facts)` → `{site,steps:[{sr,state}],standsAt:{sr,title,state}|null,waitingWith:string,turn:[roleKey],stops:[string],lastMovementAt}`.
  - `defaultTrackerMonth(today)` → the month before `today` (`YYYY-MM-DD`), never before `ROSTER_FIRST_MONTH`.
  - `facts` shape: `{site,month,monthEnded,days,roster:{roster1,roster2,lockedAt,lockedBy,trail},sheets:[{calcNo,scheme,schemeLabel,status,savedBy,savedAt,rosterLockedAt,employees,toPay,sentBack,rhr,director}],holds:{onHold,byRhr,byDirector,bySystem,amount,released},bank:{files:[{fileNo,kind,calcNo,employees,total,exportedBy,exportedAt}],waitingMain:{count,amount},waitingRelease:{count,amount}},adjustments,lastTrailAt,roles:{siteHr,officeHr,rhr,director,finance},master?:{payable,noDetails,noBank}}`. Role keys: `siteHr`, `officeHr`, `rhr`, `director`, `finance`.

State rules (the test pins each):
- Sr 1: `done` when `roster.roster1` or `roster.lockedAt`. Else text `"<locked> of <total> days locked by the Directors"` plus where the rest wait; `stop` when a level holds days and its role list is empty (stop text `No <Site HR|Office HR|RHR|Directors> is named for this site`), `sentBack`, `unlocked` and `notReady` days count as Site HR's; else `work`. All days locked → text ends `Roster 1 is to be marked final by HR.`
- Sr 2: `done` when `roster.roster2` or locked; else `work`.
- Sr 3: `done` when locked; `work` when both rosters are final; else `none`. Unlock entries of the trail are told in the text (count, last reason).
- Sr 5: `none` until locked; with `master`: `stop` when `noDetails>0`, else `done`; without `master`: `done` when Sr 7 is done, else `work`.
- Sr 6: always `optional`.
- Sr 7: no sheet → `work` when locked, else `none`. A sheet not approved for which `staleRefusal({savedLock:rosterLockedAt,liveLock:roster.lockedAt})` is not empty → `stop`. A sheet `returned` → `work` with who sent it back and the remark. Else `done`.
- Sr 8: `done` when Sr 7 is done, else `none`.
- Sr 9: `none` unless Sr 7 is done; `work` while a sheet is `saved`; else `done`.
- Sr 10: `none` unless Sr 9 is done; `work` while a sheet is `rhr_passed`; `done` when every sheet is `approved`.
- Sr 4: `none` with no sheet; `done` when every sheet is approved; else `work`.
- Sr 11: `none` with no approved sheet; `waitingMain.count>0` → `stop` when `roles.finance` is empty (`No Finance login is named for this site`), else `work`; else `done`.
- Sr 12: `none` with no approved sheet; `work` while `holds.onHold>0`; else `done`.
- Sr 13: `none` with no approved sheet or while salaries are on hold and none waits; `waitingRelease.count>0` → `stop` / `work` as Sr 11; else `done`.
- Stands at: first Sr of `CHAIN` not `done`; `null` when all are done.
- `turn`: Sr 1 → the level keys that hold days (`siteHr` for sent back / opened again / batch open / no batch), or `officeHr` when all days are locked; Sr 2, 3, 5, 7 → `officeHr`; 9 → `rhr`; 10 → `director`; 11, 13 → `finance`; 12 → `rhr`,`director`.

- [ ] **Step 1: Write the failing tests** in `test/salary-tracker.test.mjs`: "an empty site" (no rows, no roles: Sr 1 `stop`, stands at 1, 13 steps, other chain steps `none` except Sr 2 `work`); "days" (`daysFacts` with a date under two spellings counts once at the higher level; 17 at level 1 and 3 at level 4 give `waitingWith` `Site HR 17 days · Directors 3 days`); "rosters and lock"; "out-of-date sheet" (sheets `saved`, roster unlocked → Sr 7 `stop`, stands at Sr 1); "sheets" (HPC `saved` + FIX `rhr_passed` → Sr 9 `work`, Sr 10 `none`; one `ALL` sheet approved → Sr 10 `done`); "returned"; "bank and holds" (approved, 2 waiting main, no finance → Sr 11 `stop`; with finance → `work`; nothing waiting and 3 on hold → Sr 12 `work`; all clear → `standsAt===null`); "defaultTrackerMonth" (`2026-12-02` → `2026-11`, `2026-11-15` → `2026-11`, `2027-01-05` → `2026-12`).
- [ ] **Step 2: Run** `node --test test/salary-tracker.test.mjs` — expected: fails, module not found.
- [ ] **Step 3: Implement** the exports above in `shared/salary-tracker.mjs`.
- [ ] **Step 4: Run** the same command — expected: all pass.
- [ ] **Step 5: Commit** `feat: salary tracker rule for Sr 1 to 13`.

### Task 2: The rule — people, problems, who may see

**Files:**
- Modify: `shared/salary-tracker.mjs`
- Test: `test/salary-tracker.test.mjs`

**Interfaces:**
- Consumes: `approversFor`, `scopeCovers` (`shared/attendance-approval.mjs`); `NAMED_RHR`, `NAMED_DIRECTORS`, `FINANCE_LEVEL` (`shared/salary-approval.mjs`); `canonicalSiteName` (`shared/site-location.mjs`).
- Produces:
  - `SIGNED_IN_MINUTES=15`, `PROBLEM_DAYS=7`, `PAYROLL_PATHS=['/api/attendance-approval','/api/final-roster','/api/salary']`.
  - `siteRoles({approvers,finance,site})` → `{siteHr,officeHr,rhr,director,finance}` (lower-case logins; `rhr` and `director` include the named ones).
  - `trackerSites({sites,approvers,login,administrator})` → the sites the login may see: all for an administrator, a named RHR or a named Director; else the sites where it is Level 3 or 4.
  - `peopleRows({roles,turn,names,sessions,actions,problems})` → `[{login,name,roles:[label],signedIn,lastSeenAt,lastAction:{what,at}|null,problems,turn}]`, one row per login, ordered Site HR, Office HR, RHR, Directors, Finance, then name. `names`: `Map(login→name)`; `sessions`: `Map(login→{lastSeenAt,signedIn})`; `actions`: `[{login,what,at}]`; `problems`: rows of `siteProblems`.
  - `problemSite(event)` → the site a failed request named (`changedFields` entry `site`), or `''`.
  - `requestWords(method,path)` → plain words for a payroll request (`POST /api/salary/save` → `Save the salary calculation`; unknown paths → `method path`).
  - `siteProblems(events,{site,logins,names})` → `[{id,at,login,name,what,message,siteNamed}]`, newest first; an event with no actor, an actor outside `logins`, or naming another site is left out.
  - `trailWords(action)` → plain words for a day, roster or salary trail action.

- [ ] **Step 1: Write the failing tests**: "roles" (a Level 4 approver who is also named is one Director; Finance by region); "who may see" (administrator all; `rhr.wcl` only WCL sites; a Level 2 login none; `mohitchadda` all); "people" (one row for a login with two roles, `turn` true for the role in `turn`, `lastAction` is the newest of its actions, `signedIn` from `sessions`); "problems" (the four cases of Review Focus 4, and `message` is the event's `reason`).
- [ ] **Step 2: Run** `node --test test/salary-tracker.test.mjs` — expected: the new tests fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — expected: all pass.
- [ ] **Step 5: Commit** `feat: salary tracker people and problems rule`.

### Task 3: The reads and the routes

**Files:**
- Create: `server/routes/salary-tracker.mjs`
- Modify: `server.mjs` (import; create and register after `registerSalaryHoldHr`), `shared/mis-application-access.mjs`
- Test: `test/salary-tracker-routes.test.mjs`

**Interfaces:**
- Consumes: Task 1 and 2 exports; `rosterRange`, `monthDays`, `monthEnded`, `monthLabel`, `validMonth` (`shared/final-roster.mjs`); `REGION_DATA`; `masterProblem` (`shared/salary-calc.mjs`); `isMisAdministrator`.
- Produces:
  - `createSalaryTracker({pool,approvers,finance,loginNames,now=()=>Date.now(),env=process.env})` → `{overview({month,user}),site({site,month,user})}`; `user` is `{login,name,administrator}`.
  - `registerSalaryTracker(app,{tracker,requireSession,isAdministrator})`: `GET /api/salary/tracker?month=YYYY-MM`, `GET /api/salary/tracker/site?site=&month=`; `Cache-Control: no-store`; `req.audit=false` on success.
  - `overview` answer: `{month,monthLabel,range:{from,to,closesOn},readAt,steps:TRACKER_STEPS,sites:[{...siteLine,region,signedIn,people,problems24h}]}`.
  - `site` answer: `{site,month,monthLabel,readAt,line,steps:[siteSteps],days:byDate,people:[peopleRows],problems:[siteProblems, 7 days],actions:[{login,name,what,at}]}` (newest first, at most 300).
  - Errors: bad month 400 `Choose a month from November 2026.`; unknown site 400; a site outside `trackerSites` 403 `The Salary Tracker of <site> is not given to your login.`; a login with no site gets `sites:[]`.

Reads (one at a time; all by `month`, none per employee except the master check):
`mis_attendance_days` (date, level, status, updated_at, trail only for the pressed site), `mis_final_roster_months` (no `snapshot` except the pressed, locked site's `snapshot->'salary'` numbers and payable days), `mis_salary_runs` live (`replaced_at IS NULL AND calc_no IS NOT NULL`, no `lines`), `mis_salary_trail` (newest `saved` / `rhr-passed` / `approved` / `sent-back` per sheet; last time per site; for the pressed site its entries), `mis_salary_holds`, `mis_salary_bank_files`, `mis_salary_payments` (`file_id IS NULL AND cancelled_at IS NULL`), `mis_salary_adjustments` (`replaced_at IS NULL`), `auth_sessions` (seen in 15 minutes), `user_login_history` (last seen), `audit_events` (`outcome='Failed'`, the payroll paths, not `/api/salary/tracker`; 24 hours for the overview count, 7 days for the pressed site), `mis_salary_master` (scheme, skill, fixed_salary, whether account and IFSC are filled).

- [ ] **Step 1: Write the failing tests** on PGlite with the tables made by hand from the columns above: "missing tables" (empty database → 200, 8 sites, each stands at Sr 1); "a site through the stages" (rows for one site: 20 locked days, both rosters final, locked, HPC sheet `rhr_passed` → stands at Sr 10, `waitingWith` `Directors`; a failed `POST /api/salary/review/approve` by its Director is in `problems` with its reason and counts in `problems24h`); "access" (403 for an Office HR login; `sites:[]` in the overview); "never writes" (the source has no `INSERT|UPDATE|DELETE|CREATE|ALTER` and no `masterList|calculate|readiness`); "allow-list" (`misRequestAllowed` passes both GET routes and refuses POST; `misPageAllowed` passes `Salary Tracker`).
- [ ] **Step 2: Run** `node --test test/salary-tracker-routes.test.mjs` — expected: fails, module not found.
- [ ] **Step 3: Implement** the module, the `server.mjs` wiring (`approvers:()=>attendanceApproval.approvers()`, `finance:()=>salaryBank.financeList()`, `loginNames:()=>attendanceApproval.loginNames()`) and the access lines.
- [ ] **Step 4: Run** the test file and `node --test test/salary.test.mjs test/salary-bank.test.mjs test/salary-approval.test.mjs test/final-roster.test.mjs` — expected: all pass.
- [ ] **Step 5: Commit** `feat: salary tracker reads and routes`.

### Task 4: The screen

**Files:**
- Create: `src/salary-tracker.jsx`, `src/salary-tracker.css`
- Modify: `src/main.jsx` (lazy feature, `canOpenAdminPage`, page branch), `src/mis-navigation.mjs` (`'salary-tracker':'Salary Tracker'`), `AGENTS.md` (section "Salary Tracker")
- Test: `test/salary-tracker.test.mjs`

**Interfaces:**
- Consumes: the two routes of Task 3; `TRACKER_STEPS`, `defaultTrackerMonth`; `ReportSection` passed as a prop (as `FinalRoster` takes it).
- Produces: `export default function SalaryTracker({session,ReportSection})`.

Screen:
- Header: title, month input (min `2026-11`), Refresh, "Read at".
- Legend of the four colours.
- `Step 1 · Sites · <month>`: Site · Sr 1 to 13 (one cell: 13 numbered boxes, `title` = the Sr title) · Stands at · Waiting with · Last movement (date, time, "idle N d H h") · Signed in now ("x of y") · Problems (24 h). Must fit 900 px wide without sideways scroll. Pressing a line opens Step 2 under it; the line is `report-row-picked`.
- `Step 2 · <site> · Where it stands`: Sr · Step · State · Detail (stops in red) · By · When · Open (link `/?page=<page>`).
- `Step 2 · <site> · People`: Role · Name · Signed in now · Last seen · Last payroll action · When · Problems (7 days) · Turn. Pressing a person opens Step 3.
- `Step 2 · <site> · Problems faced (7 days)`: When · Who · Tried to · Message.
- `Step 3 · <person>`: their payroll actions and problems, newest first.
- New `useState` calls only inside this file.

- [ ] **Step 1: Write the failing tests** (source checks, as the other screens have): `main.jsx` has the lazy feature, `renderedActive==='Salary Tracker'` and the `canOpenAdminPage` line; `mis-navigation.mjs` has the key; the screen never sends `method:'POST'` and titles its tables `Step 1 ·`, `Step 2 ·`, `Step 3 ·`; `AGENTS.md` has the section.
- [ ] **Step 2: Run** `node --test test/salary-tracker.test.mjs` — expected: the new tests fail.
- [ ] **Step 3: Implement** the screen, CSS, wiring and the `AGENTS.md` section.
- [ ] **Step 4: Run** `node --test test/salary-tracker.test.mjs test/report-step-style.test.mjs test/mis-return-page.test.mjs test/mis-report-controls.test.mjs` and `npm run build` — expected: pass, build succeeds.
- [ ] **Step 5: Commit** `feat: Salary Tracker screen`.

### Task 5: Look at it, full check, pull request

- [ ] **Step 1:** Preview harness in `.local/preview/` (gitignored): vite rooted at this worktree, the real routes on PGlite with sample rows for eight sites at different stages; open at 900 px and 1280 px; check Step 1 fits, Step 2 and 3 open, no console error.
- [ ] **Step 2:** `git fetch origin main`, merge if it moved, `node --test` (whole suite) — expected: no new failure against a clean `origin/main`.
- [ ] **Step 3:** Push, open the PR, bind it, wait for the check.
