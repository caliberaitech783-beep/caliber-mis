# Re-run salary for the month with one OTP — design

Owner (Mohit Chadda), 5 Dec 2026: "our system that we do batch log, and after batch log, when we are processing the salary,
then there are some PH rule error, some OT rule error, and there might be any rule error. In this scenario, we will have to
open all the batches and rerun it again. So instead of doing that, if you give Mohit Chadda an OTP option wherein he runs all
the batches together, and whatever are the mismatch that are sorted through reconciliation, and one single OT[P] will
override all the batches from internally. Please discuss and give me a rule for it."

Asked whether a re-run sheet that was already approved goes back through RHR and Director, or his OTP counts as the
approval, he answered: **"Yes, approve again"** (5 Dec 2026). A re-run sheet always climbs RHR → Director again.

## Why

- Pay rules change after rosters are locked and sheets saved: the OT hard rule (PR 752), the PH final rule (PR 757), PH
  inside PL (PR 758), mess on a PH only when worked (PR 735), all on 4–5 Dec 2026. A locked roster keeps its snapshot, so
  none of these reach a locked month by themselves.
- Today each site is redone by hand, five steps a site: a Director's OTP to unlock the Final Attendance Roster → HR marks
  Roster 1 final → Roster 2 final → Lock for salary → Office HR presses Prepare for all for HPC, then for Non-HPC. Majri OC
  went through this on 5 Dec 2026 for the OT hard rule. Eight sites ≈ 8 OTPs and 40 clicks, by four different people.
- The team calls this "opening the batches". **No batch has to be opened for a rule change**: the trip cards are right, only
  the counting changed. Only the roster lock and the salary save have to be done again.

## What exists today (main 00fcbc1a)

- `server/routes/final-roster.mjs`: `lock()` builds `liveRoster(at)` and stores it as `snapshot` (with `salary:
  salaryLines(live)`) on `mis_final_roster_months`. `requestUnlock` / `verifyUnlock`: Director (Level 4) OTP, clears both
  final marks and the snapshot. Unlock is refused while a sheet of the month is approved (`salaryApproved`).
- While a month is locked, the roster-level fixes are refused with 423 (`refuseLocked`, `holidayHeld`): Present ↔ Absent
  corrections, PH Master add / remove, single-punch decisions, Leave Master changes, staff OT.
- `server/routes/salary.mjs` `save()`: reads the locked roster through `calculate()`, refuses while the live sheet of the
  scheme has moved past Office HR (`refuseAfterSave`, `OFFICE_MAY_SAVE` = saved, returned), replaces the old run
  (`replaced_at`), writes a new `SC-…`, queues the A30 notice to RHR. One live run per site, month and scheme.
- `server/routes/salary-approval.mjs`: an approved sheet reopens only with a Director's OTP and goes back to the Director
  (`rhr_passed`); a sheet whose bank file Finance exported never reopens (`checkReopen`). Holds belong to the person, site
  and month (`mis_salary_holds`) and stand across saves. A sheet saved from an earlier roster lock is stale
  (`staleRefusal`) and cannot be passed or approved.
- `shared/roster-correction.mjs` `CORRECTION_OTP_LOGINS` = mohitchadda, manishchadda (the critical-OTP rule, PR 748).
  `shared/sanction-results.mjs` sends a result PDF after a critical sanction.
- Arrears (`arrearMonth`, `arrearsFor`): the salary of a saved month **on the same paid, OT and PH days**, at today's
  master, less what was paid. It does not pay days that a rule change adds.

## Goals

1. **One OTP re-runs a month.** "Re-run salary for the month": a month, all sites (or the sites picked), every scheme (HPC, Non-HPC (Fixed), Site Staff). One
   OTP to Mohit Chadda and Manish Chadda (either gives it). Then, for every site whose Final Attendance Roster of that
   month is locked, the system by itself: builds the roster again from the same Director-locked days with today's rules
   and every correction already sanctioned, locks it again with that new snapshot, and saves every scheme's sheet again
   (new SC numbers; old ones kept as replaced).
2. **Preview first, nothing changes.** Before the OTP, a reconciliation per site and per person, old against new:
   payable days, OT days, PH, PH-W, PL / leave, mess, gross, to pay; and the rule or correction that made each difference
   where it can be named. Totals per site and for the month.
3. **What the re-run cannot fix is listed, not hidden**: a site it will skip and why (see the stage table), people with
   payable days and no usable salary master line, single punches still undecided, corrections still waiting for their OTP,
   HR Pulse loans not answering.
4. **Fixes found while checking salary go in with the re-run** (owner, 5 Dec 2026: "Yes, let them wait"): Present ↔
   Absent, PH Master, single-punch and leave fixes may be made while the roster is locked and wait for the re-run (section
   below).
5. **A site either finishes every step or stays exactly as it was.** Everything is worked out first, then written in one
   transaction per site. A site that fails is listed with the reason; the other sites go ahead.
6. **The re-run sheet climbs RHR → Director again** (owner's ruling, 5 Dec 2026), whatever stage the old sheet was at.
7. **Everyone who has to act or know is told**: the A30 stage notice to the site's RHR for each new sheet; a result PDF
   after the run.
8. **A full trail**: who asked, why, who gave the OTP, when; per site the old lock time, old SC numbers, new lock time, new
   SC numbers, the old and new totals. In the roster trail, the salary trail and the audit log.

## Non-goals

- Changing a trip card, a batch, an attendance approval, a frozen day or an HR Pulse attendance change. A wrong card (wrong
  driver ID, wrong shift, missing card) is a data error: the day is reopened with a Director's OTP and the batch makers
  correct the card (owner, 29 Nov 2026). A day of a month locked for salary cannot be reopened (`salaryLocked` in
  attendance approval): the Director unlocks that site's roster first and the site is redone by hand, as today. This
  build does not change that path.
- Changing any pay rule or formula. The re-run applies the rules that are live.
- Re-running a site whose roster is not locked for that month: its roster and preview already show today's rules.
- Paying a rule change for a month already sent to the bank (see "Paid months").
- A schedule or automatic re-run. It runs only on the OTP.

## Anti-goals (a failure even if it works)

- A site left unlocked, half-locked or with one scheme saved and the other stale.
- Pay changing on a sheet without RHR and the Director approving it again.
- Figures different from the preview Mohit sanctioned.
- A run that holds database connections long enough to slow card saving at the sites (see `auto-save-slow` history:
  `GET /api/vlb-batches` starved the pool once).

## The rule (for AGENTS.md)

1. **Where**: Salary Processing (opened from HR Pulse › Payroll Management), a section **Re-run salary for the month**
   above the location choice. Seen by the logins that handle salary (`allow`: Office HR, RHR, Directors, MIS
   administrators), each for the sites they handle.
2. **Preview**: pick the month and the sites (default: every site of the login with a locked roster that month). Press
   **Preview re-run**. Nothing changes. One line per site (Step 1), the site's people whose figures change (Step 2, old →
   new), the person's lines (Step 3), and what the re-run cannot fix.
3. **OTP**: a login that prepares salary (Office HR, MIS administrator) or a Director writes why (at least 10 letters) and
   presses **Send OTP to Mohit / Manish Chadda**. Six digits, 10 minutes, single use, five wrong attempts, one request a
   minute, Telegram (WhatsApp when Telegram is not connected). The message names the month, the sites, the people whose
   pay changes and the total difference. The OTP is entered by the person who asked or by Mohit / Manish.
4. **Run**, one site at a time, in the background, with progress on the screen:
   - work out the new roster (`liveRoster`) and every scheme's new sheet (`calculate` on the new roster);
   - compare with the preview the OTP was asked on; a site whose figures moved since then is skipped ("changed since the
     preview, preview again");
   - in one transaction: store the new snapshot (the roster stays locked, new lock time, final marks kept), replace each
     live sheet with a new SC number at status `saved` (RHR), write the trails, queue the notices.
5. **What the rebuild reads** (my calls, from the builder check):
   - **Rules**: the ones live at the re-run.
   - **Days**: the month as `rosterRange` gives it today (November = 1 to 30 Nov since the owner's 3 Dec 2026 ruling). A
     roster locked on the 1 to 20 Nov copy is rebuilt over the whole month.
   - **People**: everyone on the old snapshot stays on, joined with today's Employee Master list of the site and the people
     on its cards (`everyone` in `buildRoster` plus the old snapshot's numbers). Nobody drops off a month because of a
     transfer or exit after it; `settledElsewhere` must not then count them at a second site.
   - **Everything else as it stands at the re-run**: sanctioned corrections, HR Pulse leave, OD, joining dates, PL
     balances, machine punches, salary master, HR Pulse loans, No-PH and Mess lists. This is how the fixes sorted in
     reconciliation get in. The preview names the source of each difference where it can (rule, correction, leave / OD,
     punch, salary master).
   - **Lock checks**: the rebuilt roster must pass today's checks (every day locked by the Directors, no miss punch left,
     HR Pulse punches and leave read). Otherwise the site is skipped with the reason; it is never locked anyway.
   - **Preview writes nothing**: not even the salary master lines that opening the salary master builds today
     (`autoBuild`).
6. **Stage of the old sheet → what the re-run does** (per site; one skip skips the whole site):

   | Old sheet of the month | Re-run |
   |---|---|
   | No figure of the site changes | **Site skipped**, "no change". Nothing is written, no new lock time. |
   | A scheme whose lines come out identical | Its sheet keeps its SC number and stage; its `roster_locked_at` moves to the new lock time so it is not stale (trail notes it). Only changed schemes get a new SC and go to RHR. |
   | None saved yet (roster locked) | Roster locked again with today's rules. No sheet is made; Office HR saves as usual. |
   | `saved` (with RHR) or `returned` (with Office HR) | Replaced by a new SC, to RHR. |
   | `rhr_passed` (with the Director) | Replaced by a new SC, to RHR. |
   | `approved`, bank file not exported | Replaced by a new SC, to RHR. The OTP stands for the approved sheet's reopen OTP, with its effects (`onReopened`): the waiting bank lines are withdrawn and HR Pulse loan recoveries taken back until the Director approves again. |
   | `approved`, bank file exported (either scheme) | **Site skipped.** Listed with the person-wise difference (see Paid months). |
   | Pre-split `ALL` sheet | **Site skipped.** "Delete the combined sheet and save HPC and Non-HPC first." |
   | A scheme that cannot be saved now (missing salary master lines, HR Pulse loans not answering) | **Site skipped**, with the reason, so no scheme is left stale. |

7. **Later months**: a later month of the site already locked or saved read this month's old figures (leave opening from
   the snapshot, TDS from the saved runs, `leaveOpening`, `priorPaid`). The re-run still goes ahead; the preview and the
   result name each such later month: "re-run it next".
8. **What stays**: holds (they belong to the person, site and month), the system's "No bank details" holds, other income
   and deductions, the month's arrear (AR), the pay date of the old sheet (used for the new one).
9. **What it never touches**: trip cards, batches, attendance approvals and frozen days, HR Pulse attendance changes,
   rosters not locked, months whose bank file went out.
10. **Told**: each new sheet sends the A30 "saved" notice to the site's RHR, marked "re-run". After the run one result PDF
   (Sr-wise per site: old SC → new SC, people changed, old and new to pay, difference; person-wise lines) goes to Mohit,
   Manish, Rohit Karade and, for each site re-run, its Office HR (Level 2) and RHR (Level 3). Personal Telegram messages
   only, never a channel.
11. **One re-run at a time** for the whole system; a second request while one runs is refused.

## Screen sketch (made-up figures)

```
Re-run salary for the month                         Month [Nov 2026 ▾]   Sites [All 8 ▾]   [Preview re-run]

Step 1 · Sites
Sr  Site            Roster locked      Sheets now                  People changed  To pay now    To pay after  Difference
1   Majri OC        05-12 14:10 Anoop  SC-0011 HPC · RHR           412             ₹1,02,40,000  ₹1,18,10,000  +₹15,70,000
                                       SC-0012 FIX · RHR
2   Sasti OC        —                  not locked: already on today's rules
3   Jayant OC       04-12 18:02        SC-0013 HPC · approved      skipped: bank file BF-0004 exported
…
Cannot be fixed by the re-run: 3 people with payable days not on the salary master (Gauri Pauni) · 2 corrections waiting for OTP

Reason [............................................]   [Send OTP to Mohit / Manish Chadda]
```

## Paid months

A month whose bank file went out is not re-run (money that went to the bank is not taken back; build safeguard of PR 625).
The preview lists its person-wise difference. **My call:** paying that difference (an arrear on the new days) is not part
of this build: no November bank file exists yet, and today's arrear pays rate changes on the same days only. It is built
when the owner asks for it.

## Reconciliation fixes while a month is locked: they wait for the re-run

Asked (5 Dec 2026) whether the reconciliation fixes found while checking salary may be made while the roster is locked,
or stay refused until a Director unlocks the site, the owner answered **"Yes, let them wait"**.

- The four roster-level fixes are no longer refused (423) while the site's roster of that month is locked for salary:
  1. Present ↔ Absent corrections, one person and many (`correction`, `correction/many`, `correction/verify`);
  2. PH Master add / remove, for a site, a region or all sites (`holidays`, `holidays/verify`, `holidayHeld`);
  3. single-punch decisions (`sanction`);
  4. Leave Master changes (`monthLocked`).
- Each keeps its own rules exactly as today: who may make it, its OTP (A → P and PH Master to Mohit / Manish; P → A at
  once), its reason, its result PDF.
- A fix made while locked is saved but **waits**: the locked snapshot does not change and payroll still reads the snapshot.
  The roster page of a locked month shows a **Waiting for re-run** list (who, what, when, sanctioned by); the re-run
  preview counts them per site and names them as the source of the differences they make; the re-run takes them in.
- A fix taken back before the re-run simply drops out.
- Still refused while locked: reopening a day (cards are fixed after a Director unlocks the site's roster, as today) and
  staff OT days (still off, `STAFF_OT_PAID`).
- **My call:** a fix for a month whose bank file Finance exported (either scheme of the site) stays refused, with the
  reason, because the re-run will never take that month in (Paid months).

## My calls (not ruled by the owner)

- OTP to Mohit and Manish (the critical-OTP rule of 5 Dec 2026), not Mohit alone.
- Who may ask: logins that prepare salary and Directors; the preview for every salary login.
- A site with no sheet saved is locked again only; no sheet is made for it.
- A site is all or nothing (stage table).
- The result PDF goes to Office HR and RHR, not Site HR (Level 1 does not handle salary).
- Figures must match the preview the OTP was asked on, site by site.
- Paid months: listed, not paid (above).
- No feature switch: nothing changes until someone presses the button.
- Card fixes keep today's path (Director unlocks the site's roster, then the day); the re-run never reopens a day.
- The rebuild reads today's rules, days, corrections and HR data, but keeps every person of the old snapshot (rule 5).
- A rebuilt roster that fails today's lock checks skips the site; it is never locked anyway.
- A site with no change is skipped; a scheme with identical lines keeps its sheet and stage (rule 6). Only a sheet whose
  figures change goes back to RHR and the Director.
- Later months already locked or saved are named "re-run it next", not refused and not re-run by themselves (rule 7).
- A reconciliation fix for a month whose bank file went out stays refused (it could never reach pay).

## Approaches considered

- **A. Server job reusing the roster and salary code, work out first, write once per site (chosen).** Same rules and
  refusals as the hand path; one OTP; a site cannot be left half done.
- **B. The screen clicks through today's steps for each site.** Needs a Director's OTP per site (today's unlock), can leave
  a site unlocked when a later step fails, cannot take back an approved sheet. Does not give "one OTP".
- **C. Rules apply live to locked rosters (no snapshot).** Pay would change after lock and approval without anyone acting,
  against the owner's "nothing changes after lock" and "changes after approval need re-approval" rulings.

## Left to the builder

- Table names for the re-run request, its OTP and its per-site results; the preview signature (per site: the old snapshot's
  lock time, each live run's calc no. and status, and a hash of the new lines).
- How the background job reports progress (the report-build worker pool or a plain timer); keep each site's database
  transaction short and never hold a connection while building (`liveRoster` takes about 13 s a site on live).
- The PDF layout (the sanction PDF look of PR 747 / 748).
- Whether "Approve again" of a re-run sheet needs anything new on the review screen (a "re-run" badge and the old → new
  figures per person are recommended).
- Tests: the stage table row by row; all-or-nothing on a failure inside the transaction; holds, adjustments and the arrear
  carried; a site skipped for an exported bank file; figures moved since the preview; one run at a time; the OTP rules;
  each of the four fixes accepted while locked without changing the snapshot or payroll's read, then taken in by the
  re-run; a fix taken back before the re-run drops out; a fix for a paid month refused.
- How the four routes tell "waiting for re-run" apart from a fix already in the snapshot (for example the snapshot's lock
  time against the fix's sanction time).
- AGENTS.md section "Re-run salary for the month with one OTP" and an English + Hindi team guide.
