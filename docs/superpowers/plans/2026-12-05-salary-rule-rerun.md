# Re-run Salary for the Month with One OTP — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One OTP to Mohit / Manish Chadda re-runs a month's Final Attendance Roster lock and salary sheets for every site with today's rules and sanctioned fixes, after a preview that changes nothing; and the reconciliation fixes may be made while a roster is locked, waiting for that re-run.

**Architecture:** A new server module `server/routes/salary-rerun.mjs` runs a background preview and, after the OTP, a background run, one site at a time. It reuses the roster build (`liveRoster`) and the salary sheet (`calculate`'s body), works everything out first, then writes each site in one transaction (relock + replace sheets). Pure rules live in `shared/salary-rerun.mjs`. The roster, salary and approval modules each expose a few small functions the job calls inside its transaction.

**Tech Stack:** Node 20 ES modules, Express 5, Postgres (`pg`; tests on `@electric-sql/pglite` 0.5.8), React (Vite) screens, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-05-salary-rule-rerun-design.md` (approved by the owner 5 Dec 2026). Read it before any task.

## Global Constraints

- OTP: to `CORRECTION_OTP_LOGINS` (`mohitchadda`, `manishchadda`) only; six digits, `OTP_TTL_MINUTES` (10) from `shared/otp-approval.mjs`, single use, five wrong attempts, one request a minute (`resendTooSoon`), reason at least 10 letters. Entered by the person who asked or by one it was sent to.
- Never write `mis_log_books`, batches, `mis_attendance_days`, `mis_shift_attendance`, `mis_hr_attendance_changes`, or any Employee Master table.
- Never change a formula in `shared/salary-calc.mjs` or a rule in `shared/final-roster.mjs`.
- A re-run sheet is saved at status `saved` (with RHR) whatever stage the old sheet was at (owner, 5 Dec 2026: "Yes, approve again").
- A site whose bank file was exported (any scheme, that month) is never re-run, and a fix for that month is refused.
- One site = one transaction; a failure leaves that site exactly as it was. Never hold a pool connection while building a roster or a sheet; never `await` Telegram or a PDF send inside a transaction.
- Salary figures go only in personal Telegram messages, never a channel.
- Every new `/api` route is added to `misRequestAllowed` in `shared/mis-application-access.mjs` (memory: new routes need the MIS allow-list).
- Before opening the PR: `git fetch origin` and merge `origin/main`; run every test file that names a touched file (`grep -lE "final-roster|salary|leave-master|ph-master|mis-application-access|pay-list-pdf|sanction-results" test/*.test.mjs`). Three tests fail on this PC for their own reasons: `gemini-config-deployment`, `ocr-security-compatibility`, `production-release-package`.
- Merge only on the owner's yes naming the PR number; production deploys on merge in the next IST window.

## Review Focus

1. **The server restarts mid-run.** Expect: sites already committed stay re-run, the others untouched, the request shows "stopped" with the per-site list, and a new preview can start. → test in Task 6 (`recover`).
2. **Two people press Preview or enter the OTP at the same moment.** Expect: one job at a time; the second is told who is running it. → test in Task 6.
3. **RHR passes or the Director approves a sheet between the preview and the OTP.** Expect: the site's signature moved (status is in it), the site is skipped "Changed since the preview". → test in Task 6.
4. **HR Pulse (loans, leave, punches) does not answer during the run.** Expect: that site is skipped with the reason, nothing written; other sites go ahead. → test in Task 6.
5. **A person moved from HPC to Non-HPC since the old sheets were saved.** Expect: both schemes replaced in one transaction without the "already in the other scheme's calculation" refusal, and the person paid once. → test in Task 6.

---

### Task 1: Re-run rules (pure)

**Files:**
- Create: `shared/salary-rerun.mjs`
- Test: `test/salary-rerun-rules.test.mjs`

**Interfaces:**
- Consumes: `CORRECTION_OTP_LOGINS`, `CORRECTION_OTP_NAME` (`shared/roster-correction.mjs`); `monthLabel` (`shared/final-roster.mjs`); `RUN_SCHEME_LABEL` (`shared/salary-calc.mjs`).
- Produces:
  - `RERUN_REASON_MIN = 10`, `RERUN_PREVIEW_MINUTES = 30`, `RERUN_OTP_LOGINS` (= `CORRECTION_OTP_LOGINS`)
  - `RERUN_FIELDS = ['payableDays','otDays','phDays','phWorkedDays','present','holidays','od','paidLeave','absent','gross','mess','deductions','net','exGratia','toPay']`
  - `personChanges(oldLines: Line[], newLines: Line[]) -> Array<{number:string, employeeId:string, name:string, change:'changed'|'added'|'removed', fields:Array<{field:string, from:number|null, to:number|null}>}>` — joined by `String(number)`; a field counts as changed when both are numbers differing by more than 0.005 or one side is missing; fields absent on both sides are ignored; sorted by name.
  - `schemeAction({run:{status,calcNo,lines}|null, newLines, problems:number, hrLoansProblem:string}) -> {action:'replace'|'keep'|'none'|'stop', takeBack:boolean, reason:string}`
  - `siteDecision({locked:boolean, refusal:string, exported:string, combined:string, rosterChanged:boolean, schemes:Array<{scheme, ...schemeAction}>}) -> {action:'rerun'|'skip'|'no-change'|'not-locked', reason:string, schemes}`
  - `rerunOtpText({month, sites:string[], people:number, difference:number, requestedBy, reason, otp, minutes}) -> string`
  - `rerunResultFileName(record) -> string`, `rerunResultCaption(record) -> string`

- [ ] **Step 1: Write the failing tests** in `test/salary-rerun-rules.test.mjs`:
  - `personChanges`: old `[{number:'8812',name:'Ramesh',otDays:0,toPay:30000},{number:'1721',name:'Gopal',toPay:20000}]`, new `[{number:'8812',name:'Ramesh',otDays:3,toPay:33000},{number:'2602',name:'Anita',toPay:25000}]` → `8812` changed with fields `[{field:'otDays',from:0,to:3},{field:'toPay',from:30000,to:33000}]`, `2602` added, `1721` removed; `30000` vs `30000.004` is not a change.
  - `schemeAction`: `run:null` → `none`; run with `problems:2` → `stop` with reason matching `/2 employees .* salary master/`; `hrLoansProblem:'HR Pulse did not answer'` → `stop`; `newLines:[]` with a run → `stop`; identical lines → `keep`; changed lines at `approved` → `{action:'replace', takeBack:true}`; at `rhr_passed` → `takeBack:false`.
  - `siteDecision` order: not locked → `not-locked`; `exported:'BF-0004'` → `skip` with `/BF-0004/`; `combined:'SC-0002'` → `skip` with `/Delete the combined sheet/`; `refusal:'Roster 2 …'` → `skip`; one scheme `stop` → whole site `skip` naming the scheme label; all `keep`/`none` and `rosterChanged:false` → `no-change`; `rosterChanged:true` with no sheet → `rerun`.
  - `rerunOtpText` contains `'Re-run salary'`, `'Nov 2026'`, both site names, `'412 people'`, the OTP, `'10 minutes'`, the reason; `rerunResultCaption` ends with `'For information: the work is done.'` (as `shared/sanction-results.mjs`).
- [ ] **Step 2: Run** `node --test test/salary-rerun-rules.test.mjs` — expected FAIL: cannot find module.
- [ ] **Step 3: Implement** `shared/salary-rerun.mjs` with the exports above. Reason texts: exported → ``The bank file ${exported} of this month went to the bank. A month paid is not re-run.``; combined → ``${combined} holds both schemes (saved before the split). Delete the combined sheet and save HPC and Non-HPC first.``; stop → ``${RUN_SCHEME_LABEL[scheme]}: ${reason}``.
- [ ] **Step 4: Run** the test — expected PASS.
- [ ] **Step 5: Commit** `git add shared/salary-rerun.mjs test/salary-rerun-rules.test.mjs && git commit -m "Re-run salary: the rules of a site's re-run, pure"`

### Task 2: Roster rebuilt for a re-run, and locked again in place

**Files:**
- Modify: `server/routes/final-roster.mjs` (`liveRoster` ~line 249, `lock` ~line 550, return object ~line 797)
- Test: `test/final-roster-rerun.test.mjs` (copy the `createFinalRoster` fixture of `test/final-roster.test.mjs:224`)

**Interfaces:**
- Consumes: `personChanges` (Task 1); `salaryLines`, `lockRefusal` (`shared/final-roster.mjs`).
- Produces (on the object `createFinalRoster` returns):
  - `rerunRoster({site, month}) -> null | {site, siteKey, month, lockedAt, old, live, salary, refusal, changed}` — `null` when the month is not locked. `live` = `liveRoster(at, {keep: old.people})`; `salary` = `salaryLines(live)`; `refusal` = `punchRefusal(live) || lockRefusal({roster1, roster2, lockedAt:null}, live.summary)`; `changed` = `personChanges(old.salary, salary).length > 0`.
  - `relockForRerun(client, {site, month, live, expectLockedAt, by:{login,name}, rerunId}) -> {lockedAt}` — `FOR UPDATE` read; 409 ``The roster of ${site} for ${monthLabel} was unlocked or locked again since the preview.`` when `locked_at` ≠ `expectLockedAt`; keeps `roster1` / `roster2`; new snapshot; trail entry `{action:'re-run', by, name, at, rerunId, wasLockedAt, people, payableDays, otDays}`.
  - `liveRoster(at, {keep=[]}={})`: `keep` people (`{number,name,designation}`) are added to the listed people when missing and are never dropped by `settledElsewhere`.
- Extract `snapshotOf(live, lockedAt, label)` and use it in both `lock` and `relockForRerun`, so the two snapshots have one shape.

- [ ] **Step 1: Write the failing tests:** `rerunRoster` on an unlocked month → `null`; on a locked month where `readIndex` no longer lists staff `2602` (transferred) → `live.people` still has `2602`; a correction made after the lock shows in `salary` and `changed === true`; `relockForRerun` keeps `roster1`/`roster2`, sets a new `lockedAt`, `trail.at(-1).action === 're-run'`, and `siteRoster` then returns `salary` equal to `salaryLines(live)`; a wrong `expectLockedAt` → 409 `/since the preview/`.
- [ ] **Step 2: Run** `node --test test/final-roster-rerun.test.mjs` — expected FAIL (`rerunRoster is not a function`).
- [ ] **Step 3: Implement** the three changes and `snapshotOf`.
- [ ] **Step 4: Run** the new test and `node --test test/final-roster.test.mjs` — expected PASS (the lock snapshot is unchanged).
- [ ] **Step 5: Commit** `"Final Attendance Roster: rebuild a locked month for a re-run and lock it again in place"`

### Task 3: Reconciliation fixes wait while a roster is locked

**Files:**
- Modify: `server/routes/final-roster.mjs` (`sanction` ~314, `correct` ~581, `correctMany` ~615, `verifyCorrection` ~664, `holidayHeld`/`lockedUnder` ~371, `siteRoster` ~300, factory parameters ~111)
- Modify: `server/routes/leave-master.mjs` (parameter `monthLocked` → `monthPaid`, ~lines 17, 58, 61, 106)
- Modify: `server/routes/salary-bank.mjs` (add `paidFor`)
- Modify: `server.mjs` (~8196 `createLeaveMaster`, ~8198 `createFinalRoster`)
- Test: update `test/final-roster.test.mjs:307,309,310`, `test/final-roster-correction.test.mjs:113-114`, `test/ph-master.test.mjs:116`, `test/leave-master.test.mjs:131,196-198`; new cases in `test/final-roster-rerun.test.mjs`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces:
  - `createFinalRoster({..., monthPaid = async () => ''})` — `monthPaid({site, month}) -> string` reason or `''`.
  - roster methods `monthPaid({site,month})` (passes the injected one through, for the Leave Master) and `waitingForRerun({site, month}) -> Array<{kind:'correction'|'single punch'|'holiday'|'leave', number, name, date, what, by, at, sanctionedBy, takenBack:boolean}>` — rows changed after the snapshot's `locked_at`: `mis_roster_day_corrections` (`requested_at`, `used_at` or `replaced_at` after), `mis_roster_punch_sanctions` (`decided_at` or `replaced_at`), `mis_public_holidays` covering the site with a date in the month (`created_at` or `deleted_at`), `mis_leave_records` of the site overlapping the month (`created_at` or `deleted_at`). Empty for an unlocked month.
  - `siteRoster` of a locked month also returns `waiting: waitingForRerun(...)`.
  - `salaryBank.paidFor({site, month}) -> string` — first exported file of any scheme: ``The bank file ${fileNo} of ${site} for ${monthLabel} went to the bank. A fix for this month cannot reach pay.``, else `''`.
- The four fixes call `refusePaid(site, month)` (423 with that reason) where they called `refuseLocked`; `holidayHeld` refuses only sites whose month is paid. `staffOt` and `markFinal` keep refusing a locked month.
- `server.mjs`: `createFinalRoster({..., monthPaid: place => salaryBank.paidFor(place)})` (lazy, as `salaryApproved` is) and `createLeaveMaster({..., monthPaid: place => finalRoster.monthPaid(place)})`.

- [ ] **Step 1: Change the existing refusal tests** to the new rule: on a locked month the single-punch decision, the correction (A and P), the PH Master add / remove / verify and the Leave Master add / remove succeed; the locked `siteRoster(...).people` marks and `salary(...)` employees are unchanged; `waiting` lists each fix with its kind. Keep `staffOt` and `markFinal` at 423. Add: with `monthPaid` answering `'The bank file BF-0001 …'` every fix → 423 `/BF-0001/`; a correction taken back after the lock shows `takenBack:true`.
- [ ] **Step 2: Run** `node --test test/final-roster.test.mjs test/final-roster-correction.test.mjs test/ph-master.test.mjs test/leave-master.test.mjs test/final-roster-rerun.test.mjs` — expected FAIL on the changed cases.
- [ ] **Step 3: Implement** the interfaces above; update the comments that say a locked month refuses these fixes.
- [ ] **Step 4: Run** the same command plus `node --test test/attendance-approval.test.mjs test/payroll-dashboard.test.mjs test/payroll-more-steps.test.mjs test/salary.test.mjs` — expected PASS (day reopen still refused by `salaryLocked`).
- [ ] **Step 5: Commit** `"Fixes found while checking salary are made on a locked roster and wait for the re-run (owner, 5 Dec 2026)"`

### Task 4: Salary sheet without writes; a run written inside a given transaction

**Files:**
- Modify: `server/routes/salary.mjs` (`calculate` ~512, `save` ~579, return object)
- Test: `test/salary.test.mjs` (new cases)

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces (on the object `createSalary` returns):
  - `sheetOf({site, month, scheme, people, locked, rosterLockedAt, write = true, ignoreOtherSchemes = false}) -> same shape as calculate()` — `calculate` becomes `allow` + `ensure` + `siteRoster` + `sheetOf(write:true)`. With `write:false` the master comes from `planBuild` (`partial`, then planned writes, then existing, as `masterPeek` does) and nothing is written. With `ignoreOtherSchemes:true` the other scheme's live run is not read for `elsewhere` (each person goes by the scheme on their salary master only); the re-run uses it because it replaces both schemes together. `saved` and `combined` still come from the live runs.
  - `writeRun(client, {site, siteKey, month, scheme, payDate, sheet, by:{login,name}, old, rerun = null}) -> {calcNo, replaced}` — the body of `save`'s transaction after its checks: replace `old`, insert, `calc_no`, `notices.queue(... kind:'saved', details:{..., ...(rerun ? {rerun:true, reason:rerun.reason} : {})})`. `save` keeps its advisory lock and checks and calls it.
  - `moveRunLock(client, {runId, rosterLockedAt}) -> void`.
  - `liveRunsFor(db, siteKey, month, forUpdate) -> rows` (the existing `liveRuns`).

- [ ] **Step 1: Write the failing tests:** `sheetOf({..., write:false})` for a person with no master line returns the same `lines` as `calculate` would and leaves `SELECT count(*) FROM mis_salary_master` and `mis_salary_master_log` unchanged; a person on the live HPC run whose master now says FIX is in `elsewhere` of the FIX sheet by default and on its `lines` with `ignoreOtherSchemes:true`; `writeRun` inside a `BEGIN … ROLLBACK` leaves no run; `moveRunLock` sets `roster_locked_at`.
- [ ] **Step 2: Run** `node --test test/salary.test.mjs` — expected FAIL on the new cases.
- [ ] **Step 3: Implement** the extraction; no change in what `calculate` or `save` answer.
- [ ] **Step 4: Run** `node --test test/salary.test.mjs test/salary-approval.test.mjs test/salary-bank.test.mjs test/salary-notices.test.mjs` — expected PASS.
- [ ] **Step 5: Commit** `"Salary: a sheet worked out without writing, and a run written inside a given transaction"`

### Task 5: Approval side of a re-run: take back an approved sheet, trail and notice

**Files:**
- Modify: `server/routes/salary-approval.mjs` (return object; reuse the `reopen` branch ~line 338)
- Modify: `shared/salary-approval.mjs` (`TRAIL` ~line 23), `shared/salary-notices.mjs` (`saved` text ~line 43)
- Test: `test/salary-approval.test.mjs`, `test/salary-notices.test.mjs`

**Interfaces:**
- Produces (on the object `createSalaryApproval` returns):
  - `takeBackForRerun(client, run, {at, by:{login,name}, reason, rerunId}) -> void` (`at` = the time) — only for `run.status === 'approved'`: 409 when `bank.exportedFor(client, {siteKey: run.site_key, month: run.month, scheme: run.scheme})` names a file; else `bank.onReopened`, `loanSync(client, run, 'withdraw')`, `note(... action:'reopened', role:'Re-run OTP', details:{rerunId})`. It does not change the status (the run is replaced right after).
  - `noteRerun(client, run, {by, at, remark, details}) -> void` — `note(... action:'re-run', role:'Re-run OTP')`.
- `TRAIL['re-run'] = 'Replaced by the re-run of the month (OTP of Mohit / Manish Chadda)'`.
- `saved` notice with `d.rerun`: ``${head}: saved again by the re-run of the month (${d.reason}) · …`` then the usual employees / to pay / "Waiting for your review" text.

- [ ] **Step 1: Write the failing tests:** in the salary-approval fixture with a bank stub `{exportedFor:async()=>exported, onReopened:async(c,run)=>calls.push(run.calc_no)}`: an approved sheet → `takeBackForRerun` calls `onReopened` once with its calc no. and writes trail `reopened` with `details.rerunId`; `exported='BF-0001'` → 409 `/BF-0001/`; `noteRerun` writes trail action `re-run` shown with the TRAIL label. In `test/salary-notices.test.mjs`: a `saved` item with `{rerun:true, reason:'OT hard rule'}` reads `/saved again by the re-run of the month \(OT hard rule\)/`.
- [ ] **Step 2: Run** `node --test test/salary-approval.test.mjs test/salary-notices.test.mjs` — expected FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same — expected PASS.
- [ ] **Step 5: Commit** `"Salary approval: an approved sheet taken back for a re-run, the re-run trail and notice"`

### Task 6: The re-run job: preview, OTP, run, result PDF, routes

**Files:**
- Create: `server/routes/salary-rerun.mjs`
- Modify: `server/services/pay-list-pdf.mjs` (add `buildRerunResultPdf`), `shared/sanction-results.mjs` (`sanctionResultLogins` option `siteHr = true`), `shared/mis-application-access.mjs` (~line 118), `server.mjs` (after `registerSalaryApproval` ~line 8227)
- Test: `test/salary-rerun.test.mjs` (PGlite; copy the `fixture` of `test/salary-approval.test.mjs` and give it a stub roster with `siteRoster`, `monthLocked`, `rerunRoster`, `relockForRerun`, `waitingForRerun`)

**Interfaces:**
- Consumes: Task 1 (all), Task 2 `rerunRoster` / `relockForRerun`, Task 3 `waitingForRerun`, Task 4 `sheetOf` / `writeRun` / `moveRunLock` / `liveRunsFor`, Task 5 `takeBackForRerun` / `noteRerun`; `bank.exportedFor`; `generateOtp`, `hashOtp`, `otpExpiresAt`, `checkOtpAttempt`, `resendTooSoon`, `OTP_TTL_MINUTES`.
- Produces:
  - Table `mis_salary_reruns(id UUID PRIMARY KEY, month TEXT NOT NULL, sites TEXT[] NOT NULL, status TEXT NOT NULL CHECK(status IN ('previewing','previewed','sent','running','done','stopped','lapsed')), preview JSONB, progress JSONB NOT NULL DEFAULT '{}'::jsonb, result JSONB, reason TEXT, requested_by TEXT NOT NULL, requested_name TEXT, requested_at TIMESTAMPTZ NOT NULL, previewed_at TIMESTAMPTZ, sent_to TEXT[] NOT NULL DEFAULT '{}', channels TEXT[] NOT NULL DEFAULT '{}', otp_hash TEXT, expires_at TIMESTAMPTZ, attempts INTEGER NOT NULL DEFAULT 0, used_at TIMESTAMPTZ, used_by TEXT, finished_at TIMESTAMPTZ)`.
  - `createSalaryRerun({pool, roster, salary, approval, bank, approvers, deliverOtp, sendPdf = null, buildPdf = buildRerunResultPdf, now}) -> {ensure, startPreview, status, requestOtp, verifyOtp, recover}`:
    - `startPreview({month, sites = [], user}) -> {id, status:'previewing', done:Promise}` — 409 while any row is `previewing` or `running` (naming who and when); sites = the login's salary sites (`allow` view) with the asked ones kept; per site, in order: `rerunRoster` → for each of `HPC`, `FIX`, `SITE`: `sheetOf({..., people: r.salary, locked:true, write:false, ignoreOtherSchemes:true})` (the run uses the same with `write:true`), the live run, `schemeAction`; `exportedFor` per scheme; `siteDecision`; `personChanges` per scheme; `waitingForRerun`; later months (`mis_final_roster_months` locked, or a live run, with `month > M` for the site); `signature` = sha256 of `{oldLockedAt, runs:[[scheme,calcNo,status]], lines:{scheme:[number + RERUN_FIELDS]}}`. Progress written after each site; at the end `preview`, `previewed_at`, status `previewed`.
    - `status({id, month, user})` → the row (by id, or the newest of the month), with only the sites the login may view.
    - `requestOtp({id, reason, user})` → the login prepares salary or is a Director at every `rerun` site, else 403; reason ≥ `RERUN_REASON_MIN`; 409 when `previewed_at` is older than `RERUN_PREVIEW_MINUTES` ("Preview again") or no site is `rerun`; `deliverOtp({logins: RERUN_OTP_LOGINS, message: rerunOtpText(...), otp, eventKey:'salary-rerun-otp:'+id})`; status `sent`.
    - `verifyOtp({id, otp, user})` → as the roster unlock's `verifyUnlock` rules; on success status `running` and the run starts in the background; returns `{id, status:'running', done:Promise}`.
    - Run, per `rerun` site, sequentially: rebuild (`rerunRoster`, `sheetOf(write:true)`), recompute the signature (differs → site result `skipped: 'Changed since the preview. Preview again.'`); then one transaction: `pg_advisory_xact_lock(hashtext('salary-run:'+siteKey+':'+month))`, runs `FOR UPDATE`, exported checked again, `relockForRerun` → `takeBackForRerun` for `takeBack` schemes → `noteRerun` on each replaced run → `writeRun` for every `replace` scheme with `sheet.rosterLockedAt = lockedAt`, `payDate = old.pay_date`, `rerun:{id, reason}` → `moveRunLock` for `keep` schemes. Replace both schemes' old runs before inserting new ones, so a person who moved scheme is not refused. A thrown error → that site `failed: message`, rolled back. After all sites: status `done`, `result`, `finished_at`; then (outside any transaction) `sendPdf` of `buildPdf(record)` to `sanctionResultLogins(approvers, sitesDone, {askedBy, siteHr:false})`; a failed send is recorded, never undoes the run.
    - `recover()` (called once from `ensure`): rows `previewing` / `running` → `stopped`, `result.note = 'The server restarted during the run. Sites listed as done were re-run; the others were not.'`.
  - `registerSalaryRerun(app, {rerun, requireSession})`: `POST /api/salary/rerun/preview` `{month, sites}` (202), `GET /api/salary/rerun?id=|month=`, `POST /api/salary/rerun/otp` `{id, reason}`, `POST /api/salary/rerun/otp/verify` `{id, otp}`; each with an `audit` (module `Salary re-run`).
  - `misRequestAllowed`: `GET /api/salary/rerun` read; the three POSTs `POST` only.
  - `server.mjs`: `const salaryRerun=createSalaryRerun({pool,roster:finalRoster,salary,approval:salaryApproval,bank:salaryBank,approvers:()=>attendanceApproval.approvers(),deliverOtp:request=>approvalOtpDelivery.send(request),sendPdf:sendSanctionResultPdf});` and `registerSalaryRerun(app,{rerun:salaryRerun,requireSession});`
  - `buildRerunResultPdf(record) -> Buffer` — the sanction PDF look (`buildCorrectionResultPdf`): heading "Salary re-run · <Month>", sanction box (asked by, reason, OTP by, when), then Sr-wise per site: old SC → new SC per scheme, people changed, to pay old / new / difference, then the person lines; skipped sites with their reason.

- [ ] **Step 1: Write the failing tests** (`test/salary-rerun.test.mjs`), each awaiting `done`:
  1. Preview writes nothing: counts of `mis_salary_runs`, `mis_salary_master`, `mis_salary_master_log`, `mis_salary_trail` and the stub roster's lock time unchanged; the site is `rerun` with person `2602` `otDays 0 → 2` and its `toPay` difference.
  2. OTP: maker → 403; reason `'short'` → 400; preview 31 minutes old → 409 `/Preview again/`; OTP sent to exactly `['mohitchadda','manishchadda']`; five wrong OTPs → `lapsed`; a second request inside a minute → 429.
  3. Stage table: old sheet at `saved`, `returned`, `rhr_passed` and `approved` → each replaced (old `replaced_at` set, new run `status:'saved'`, trail `re-run` on the old); `approved` also calls `takeBackForRerun`; identical scheme → same calc no., `roster_locked_at` = new lock time; exported → site skipped, nothing written; no difference anywhere → `no-change`, nothing written, lock time unchanged.
  4. A master line changed between preview and OTP → `Changed since the preview`; a run passed by RHR in between → same.
  5. `startPreview` while one is `running` → 409 naming the asker.
  6. A hold on `2602` and the month's other income stay; the new run's line of `2602` carries the adjustment.
  7. `relockForRerun` throws for site A → site A unchanged, site B re-run, result lists A `failed`.
  8. HR loans answering `problem` → site skipped `/Non-HPC|HPC/`, nothing written.
  9. Person `8812` HPC in the old run, FIX now → both schemes replaced, `8812` on the FIX run only.
  10. `recover()` turns a `running` row into `stopped` with the note.
  11. Wiring: the four routes and `requireSession`; the allow-list answers; `server.mjs` contains both lines above; `sanctionResultLogins(..., {siteHr:false})` leaves out Level 1 and keeps Level 2, 3 and the named three.
- [ ] **Step 2: Run** `node --test test/salary-rerun.test.mjs` — expected FAIL (module missing).
- [ ] **Step 3: Implement** the module, the PDF builder, the recipients option, the allow-list lines and the wiring.
- [ ] **Step 4: Run** `node --test test/salary-rerun.test.mjs test/salary-rerun-rules.test.mjs test/sanction-results.test.mjs test/pay-list-pdf.test.mjs` (the last two if present) — expected PASS.
- [ ] **Step 5: Commit** `"Re-run salary for the month with one OTP: preview, OTP to Mohit / Manish Chadda, run site by site, result PDF"`

### Task 7: Screens

**Files:**
- Create: `src/salary-rerun.jsx`
- Modify: `src/salary-processing.jsx` (header tools ~line 120, above Step 1), `src/final-roster.jsx` (locked site view), `src/final-roster.css` if a style is needed
- Test: `test/salary-rerun-screen.test.mjs`

**Interfaces:**
- Consumes: the Task 6 routes and answers.
- Produces: `export default function SalaryRerun({ask, month, ReportSection, onChanged})`.
  - Button **Re-run salary for the month** in Salary Processing's header tools, shown when any listed site has `role.view`; it opens the panel above Step 1.
  - Step R1 · Sites (Sr, Site, Roster locked, Sheets now, What the re-run does / why skipped, People changed, To pay now, To pay after, Difference); Step R2 · People of the picked site (Employee ID, Name, Scheme, each changed field as "OT days 0 → 2", To pay now / after); Step R3 · Cannot be fixed by the re-run, Waiting fixes, Later months ("re-run it next"). Each a `ReportSection` (sticky step headings, sorting, Back button come with it).
  - **Preview re-run** → `POST …/preview`, then `GET …/rerun?id=` every 3 s while `previewing` / `running`, showing "Site 3 of 8 · Majri OC".
  - Reason box + **Send OTP to Mohit / Manish Chadda**; OTP box + **Re-run now**; the result per site with the new SC numbers; `onChanged()` after `done`.
  - Final Attendance Roster, locked site: a **Waiting for re-run (N)** list from `waiting` (kind, Employee ID, name, date, what, by, when, sanctioned by, taken back).
  - The fixes that now wait (Task 3) are offered on a locked roster too: `src/final-roster.jsx` single-punch form (today hidden by `!locked`, ~line 236) and `CorrectDay` (today returns the "locked for salary … A Director unlocks it" note, ~line 270) show their forms, each with the note "This roster is locked for salary. The change is saved now and reaches pay only when Mohit / Manish Chadda re-run the month's salary with an OTP."; the PH Master note "Nothing changes in a month that is locked for salary." (~line 517) becomes "In a month locked for salary the holiday waits for the re-run of the month's salary." The staff OT day editor (~line 348, "then days can be changed") stays as it is.
- [ ] **Step 1: Write the failing test** (source checks, as `test/salary-approval.test.mjs` does for its page): `src/salary-processing.jsx` contains `<SalaryRerun ` and `'Re-run salary for the month'`; `src/salary-rerun.jsx` contains `'Preview re-run'`, `'Send OTP to Mohit / Manish Chadda'`, `'/api/salary/rerun/preview'`, `'/api/salary/rerun/otp/verify'`, `'re-run it next'`; `src/final-roster.jsx` contains `'Waiting for re-run'`.
- [ ] **Step 2: Run** `node --test test/salary-rerun-screen.test.mjs` — expected FAIL.
- [ ] **Step 3: Implement** the component and the two page changes.
- [ ] **Step 4: Run** the test, `npm run build`, and click it through in the local preview harness (memory "Local screen preview without a test platform": real routes on PGlite, stub roster, OTPs read from `/preview/otps`); take a screenshot of the preview, OTP and result.
- [ ] **Step 5: Commit** `"Re-run salary for the month: the screen, and Waiting for re-run on a locked roster"`

### Task 8: AGENTS.md and the team guide

**Files:**
- Modify: `AGENTS.md` (new section after "Finance bank file and hold salary ledger"; the "While a month is locked for salary nothing under it changes" bullet of "Final Attendance Roster, for salary"; the Leave Master section's locked-month line)
- Create: `docs/Salary-Re-run-Team-Guide-<date>-English.html/.pdf` and `-Hindi.html/.pdf`

- [ ] **Step 1:** Write the AGENTS.md section "Re-run salary for the month with one OTP" from the spec's rule (numbered as the spec's "The rule"), the owner's two rulings quoted with dates, the files (`shared/salary-rerun.mjs`, `server/routes/salary-rerun.mjs`, `src/salary-rerun.jsx`) and tests; change the locked-month bullet to say the four fixes wait for the re-run, staff OT and day reopen stay refused.
- [ ] **Step 2:** Write the team guide Sr-wise at minute detail (memory "Team rule documents: minute detail"), English and Hindi, with screenshots from Task 7; print to PDF with Edge headless and check every page renders (memory "PDF print and check on this PC").
- [ ] **Step 3: Run** the full touched-file test set from Global Constraints — expected PASS except the three known PC failures.
- [ ] **Step 4: Commit** `"AGENTS.md and team guide: re-run salary for the month with one OTP"`
