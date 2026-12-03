# Payroll Dashboard: drill-down to the end, and the exceptions — design

Date: 3 Dec 2026. Asked by the owner (Mohit Chadda). Status: design, checked by a builder (section 15), waiting for his approval. Nothing is built.

## 1. What he asked, in his words

With a photo of Sr 1 · Step 2 · Days of Majri OC · November 2026 (20 dates, every one reading only "Locked" and "—"):

"plz give me drill down option till the end and give me all the details step wise and also give me a note serial no
wise where r we making some exceptions also"

Asked which exceptions he means — what was done differently this month (a live list), or where the rules themselves
are relaxed (a written note) — he chose **"Both"**.

## 2. Why (my reading, not his words)

Sr 1 tells him where a site stands, and stops one press in. For a locked day it says "Locked" and nothing of how it got
there: who approved it at each level, when, what the day held, who was on duty. To trust a month's salary he wants to
walk from the site's line down to the single trip card without leaving the page, and to see in one numbered list every
place where the month did not go the straight way.

## 3. Goals

1. **Sr 1 opens to the end.** Every figure of Step 1 opens a Step 2; every line of a step that has something kept
   behind it opens the next step under it, until the last thing kept: the trip card of one person on one day, the
   history of one salary sheet, or one person's month day by day.
2. **All the details at each step.** A step shows what is kept about its line: who, when, from where, why.
3. **Sr 3 · Exceptions, site-wise**: a live, numbered list per site and month of everything on the payroll path that
   did not go the straight way.
4. A **written note**, payroll Sr 1 to 13 wise, of where the rules themselves run differently from the normal rule
   (section 9). It is a document for him, not a screen.

## 4. Not in this work

- Any change to a payroll rule, a gate, who may approve, or what any other screen shows.
- Any button that changes something. The dashboard still only reads.
- Rupee amounts and bank details in Sr 1 and Sr 3 (the rule of the dashboard: no amount and no bank detail leaves its
  routes). A salary sheet's lines per person stay on Salary Processing.
- Sr 2 (Salary Tracker): not changed.
- Card corrections outside the payroll path in the exceptions list (Caliber ID Re-check picks, a site move with an OTP
  on a card, Save shift, Employee Master door openings, leave rule changes). They can be added as kinds later.
- A Telegram message, a team guide, a change in HR Pulse's menu (the page is the same page).

## 5. What must never happen (anti-goals)

- Opening or pressing anything on the dashboard **writes** anything, or calls a read that writes
  (`GET /api/salary/master`, `masterList`, `calculate`, `readiness`).
- A step shows a count or a person that the owning screen would show differently at that moment with no reason given.
  No second rule is written for attendance, roster marks or salary stages: each step asks the code that owns the rule.
- The live roster build (about 13 seconds for one site) is called from the dashboard.
- A bank account number, IFSC, PAN, UAN, Aadhaar digit or a rupee amount leaves the dashboard's routes.
- A login is shown a site whose salary it may not see (`salaryRole(...).view`), at any step.
- A step replaces the one above it. Steps stay stacked (`level>=N`), the pressed line outlined.

## 6. Approaches

- **A. Open everything on the dashboard itself. Picked** (he handed me the how). Each press opens the next step under
  the last, from the saved facts and the owning code's own reads. One page, one set of sites, figures that agree.
- B. Jump to the owning screen on a press. Not picked: he leaves the dashboard, those screens are heavier and list
  sites by other rules, and the jump buttons were ruled out on 2 Dec (design of 2 Dec, section 16 point 2).
- C. A nightly PDF pack with everything expanded. Not picked: nothing to press, stale between sends.

**How the people of a day are read** (my call):

- 1. The attendance register's own answer for that site and date (`attendanceRead`, the read the Final Attendance
  Roster uses). **Picked**: the people and duties are exactly the register's, HR Pulse changes included.
- 2. Read the cards of the date and judge them here. Not picked: a second attendance rule.
- 3. The register's read without its wait for the biometric punches. Not picked: a card left out for an ID mix-up
  counts when its Caliber ID punched ("Card + punch", 24 Nov 2026), so the people could differ from the register's.

What this costs (builder check): the register's read first asks who punched. HR Pulse is asked once per block of
dates every few minutes and waited for at most 10 seconds; when it does not answer the register goes on with the
imported punches, as it always does. The read then takes a place in the report lane the register and the roster share.
So People on duty is the one step of the dashboard that can take some seconds. It is read on its own, after the
Approvals step is already on screen. Every other step, and all of Sr 3, still never waits for HR Pulse.

## 7. Part A · Sr 1, step by step

Step titles follow `AGENTS.md` "Report step style": `Step N · …`, built with `ReportSection`, stacked, one-click
sorting, Smart Print on every step.

### 7.1 Step 1 · Sites (as today) — what each figure opens

| Sr | Pressed | Opens |
|---|---|---|
| 1 | The line, Days locked, Days waiting | Step 2 · Days (today's, with more columns: 7.2) |
| 2 | The month's roster | Step 2 · Roster (7.3) — new |
| 3 | The month's salary | Step 2 · Salary sheets (7.4) — new |
| 4 | People, With scheme | Step 2 · People (7.5) — new |
| 5 | Not on master, No bank details | Step 2 · People, narrowed (today's lists, same columns as 7.5) |
| 6 | Waiting with | nothing: who is behind those words is Sr 2 |

### 7.2 The days

**Step 2 · Days of SITE · MONTH** — today's table with five columns added, so a locked day no longer reads only
"Locked":

```
Sr | Date | Day | Stands at | Batches | Locked on | Locked by | Who can approve | Counted in attendance | Done differently
1 | 01-11-26 | Sun | Locked | 3 (A, B, C) | 29-11-2026 18:20 | NAME | — | Yes | —
8 | 08-11-26 | Sun | Locked | 3 (A, B, C) | 30-11-2026 11:05 | NAME | — | Yes | Reopened by OTP once · corrected
9 | 09-11-26 | Mon | Locked | 1 (A) | 30-11-2026 11:20 | NAME | — | No: its shifts do not make the whole day | —
15 | 15-11-26 | Sun | Locked · No work at site | none | 30-11-2026 16:40 | NAME | — | No work at site | No work at site
```

"Locked by" is the name on the day's last Directors approval, "Locked on" its time.

"Counted in attendance" is the register's own rule (`lockedSiteDays`, `server/rules/manpower-report.mjs`), asked, not
written again: a site's date is in the attendance register only when every batch is closed **and** the closed shifts
make the whole day (Shift 1, 2 and 3; Day and Night; every shift the Shift Master lists for the site; or 23½ hours
covered). The approval levels ask only that every batch is closed, so the Directors can lock a date the register still
leaves out. Such a date reads "No: its shifts do not make the whole day"; a date with a batch open reads "No: a batch
is open".

"Done differently" names what the day's own trail holds besides straight approvals: No work at site, sent back,
reopened by OTP, a batch reopened or changed after closing (the kinds of section 8). Empty when the day went straight.

Pressing a date opens the two steps below together (my call; the Salary Tracker's Step 2 also opens several tables).

**Step 3 · SITE · DATE · Approvals** — the day's trail, one line per thing done:

```
Sr | Level | What | By | When | From | Reason
1 | Site HR | Approved | NAME | 28-11-2026 10:02 | Telegram |
2 | Office HR | Approved | NAME | 28-11-2026 12:40 | MIS |
3 | RHR | Approved | NAME | 29-11-2026 09:15 | Telegram (Approve all) |
4 | Directors | Approved | NAME | 29-11-2026 18:20 | Telegram |
```

Above the table, in words: the batches (shift, closed or open and when it was closed, made by), the cards (VLB, ELB,
LMV), duties present, people, VTC Training, OD; for a "No work at site" date who marked it, when and why. These are the
words of the Attendance approval screen's Step 3 (`dayDetail`, `daySummary`).

From the builder check:

- The trail is not in `dayDetail`. It is read from the day's own saved line (`mis_attendance_days.trail`), so a date
  whose "No work at site" mark was later reopened with an OTP (the mark is taken off and the date leaves the approval
  screen's list) still shows its whole history, with the mark's own line (`mis_attendance_no_work`: marked by, when,
  why; taken off by, when, why).
- A batch's closing time is not in `dayDetail` today (closed yes / no only): the dashboard's read adds it from the same
  batch line.
- "Batch reopened" and "Batches changed" keep no name in the trail. "By" reads "at the site (name not kept)"; nothing
  is guessed.
- `dayDetail` refuses a date with no batch and no mark. For such a date, one outside the approval window, or one not
  due yet, the step says so in one line and does not ask.

**Step 4 · SITE · DATE · People on duty** — one line per duty, from the attendance register's answer:

```
Sr | Emp. ID | Employee | Shift | Came from | Machine | Trips | Entered | Batch
1 | CMPL8812 | NAME | Shift A | VLB card | DOOR NO | 14 | Scanned | Shift A, closed 09-11 06:10
2 | CMPL1721 | NAME | Shift A | Present — 0 trips | DOOR NO | 0 | Manual |
3 | CMPL3040 | NAME | — | VTC Training | | | |
… | All: 212 duties · 198 people
```

A person HR Pulse marked absent with an OTP is listed with "Not counted: marked absent in HR Pulse with OTP" (the
register's `hrChanges`).

The step is read on its own after Step 3 is on screen and says "Reading the attendance register…" until it has its
answer (section 6: the one step that can wait for HR Pulse). A date the register leaves out (a batch open, or closed
shifts that do not make the whole day, even when the Directors locked it) has no people there: the step gives the
reason in one line, the same words as "Counted in attendance" in Step 2, and the card counts of Step 3. No people are
worked out here for such a date.

Pressing a person opens:

**Step 5 · EMPLOYEE · DATE · Cards** — each trip card of that person on that date at the site, as saved: book (VLB,
ELB, LMV), card number, shift, machine, start and end or hours, trips, how it came in (scan or manual), who saved it and
when, its batch. A review line ("Attendance not counted: …") is not kept on the card: the register works it out, so
the step takes it from the register's answer of that date (its `exceptions`, already read for Step 4) and shows it on
the card it belongs to. A Present — 0 trips, VTC or OD line has no card: the step shows the entry (reason, by, when).
**This is the end of the days.**

### 7.3 The roster

**Step 2 · Roster of SITE · MONTH** — the roster's history from `mis_final_roster_months` (the two final marks and the
trail), oldest first:

```
Sr | What | By | When | Reason | At that moment
1 | Roster 1 marked final | NAME | 30-11-2026 15:10 | |
2 | Roster 2 marked final | NAME | 30-11-2026 15:40 | |
3 | Locked for salary | NAME | 30-11-2026 16:31 | | 812 people · 14,206 payable days
4 | Unlocked with a Director's OTP | NAME | 02-12-2026 13:14 | "two people left out" |
5 | Locked for salary | NAME | 02-12-2026 17:02 | | 814 people · 14,230 payable days
```

Pressing the live "Locked for salary" line opens:

**Step 3 · SITE · People of the locked roster** — one line per person from the roster as it was locked (the stored
roster's salary lines): Emp. ID, Employee, Designation, Driver / operator or Other staff, Present, Public holiday
worked, OD, VTC, Paid leave, Unpaid leave, Half days, Public holidays, Absent, Gate pass cut (days), Payable days; a
total line. Payable days are kept after the gate pass cut, so the cut has its own column and the line adds up. OT days
are shown only while OT is calculated (`OT_PAID`).

Pressing a person opens:

**Step 4 · EMPLOYEE · MONTH, day by day** — Date, Day, Mark (P, A, OD, L, LWP, PH, PH-W, HD, MP), and the note the
roster wrote on the day (the cards, the punch times, the holiday, the leave, a gate pass). Read from the stored roster
for that one person.

Pressing a day of a driver or operator opens **Step 5 · Cards** (as 7.2). **This is the end of the roster.**

A roster that is not locked shows Step 2 only; under it one line: "The people open once the roster is locked for
salary." (The live roster is not built from the dashboard.)

### 7.4 The salary

**Step 2 · Salary sheets of SITE · MONTH** — one line per live sheet: SC number, Scheme, Stage, Employees, Saved by,
Saved on, Passed by RHR (who, when), Approved by Director (who, when), On hold now (count), Bank file (number,
exported on). A sheet saved before the roster was unlocked reads "out of date, to be saved again", as in Step 1.
`salary.monthRuns` gives neither who saved a sheet nor how many employees it holds: the dashboard reads those two from
`mis_salary_runs` itself (the count only, never a line of the sheet).

Pressing a sheet opens:

**Step 3 · SC-000N · History** — every step kept for that sheet: its saves (from `mis_salary_runs`, the replaced ones
too) and its trail (`mis_salary_trail`: held, hold taken off, OTP asked, released, passed, sent back, approved, opened
again, put on hold by the system, bank file exported or downloaded), in the words of `TRAIL`: What, By, Role, When,
Employee (when the step is about one salary), Remark. No amount: the trail's `details` hold rupee figures and are
never read by the dashboard (named columns only). **This is the end of the salary.**

### 7.5 The people

**Step 2 · People of SITE** (all listed people; or With scheme, Not on master, No bank details): Emp. ID, Employee,
Designation, Department, Scheme, On the salary master (yes, or what is missing), Bank details (yes / no). From
`masterGlance`, as today.

Pressing a person opens **Step 3 · EMPLOYEE · MONTH, day by day** (as 7.3 Step 4) when the site's roster is locked,
and from a day **Step 4 · Cards**. When the roster is not locked: "The days open once the roster is locked for salary."

## 8. Part B · Sr 3 · Exceptions, site-wise (live)

`PAYROLL_PANELS` gets `{sr:3,name:'Exceptions, site-wise'}`. For the page's month, for the sites the login sees in Sr 1.

**What counts as an exception** (my call; he rules): anything on the payroll path that did not go the straight way.

| Sr | Kind | Payroll Sr | Read from |
|---|---|---|---|
| 1 | Date locked as "No work at site" (no batch) | 1 | day trail `no_work_marked`, `mis_attendance_no_work` |
| 2 | Day reopened with a Director's OTP (or RHR's, before 29 Nov) | 1 | day trail `unlocked` |
| 3 | Day sent back by Site HR; taken back as it is | 1 | day trail `sent_back`, `taken_back` |
| 4 | Batches changed after an approval, with no OTP and no send-back before it | 1 | day trail `batch_reopened`, `batches_changed` at a level above Site HR that follow no send-back and no OTP |
| 5 | Attendance changed from HR Pulse with an OTP (present, absent, as the card says, duty times) | 1 | `mis_hr_attendance_changes`, the ones the OTP made |
| 6 | Single punch decided by HR (Present, Half day, Absent) | 2 | `mis_roster_punch_sanctions` |
| 7 | OT days of other staff entered by HR | 2 | `mis_roster_staff_ot` |
| 8 | A final mark taken back | 3 | roster trail `roster1-taken-back`, `roster2-taken-back` |
| 9 | Roster unlocked with a Director's OTP | 3 | roster trail `unlocked` |
| 10 | Salary sheet saved again, or deleted | 7 | `mis_salary_runs` with `replaced_at` |
| 11 | Salary sheet sent back | 4, 9, 10 | salary trail `sent-back` |
| 12 | Approved sheet opened again with a Director's OTP | 4 | salary trail `reopened` |
| 13 | Salary put on hold (by RHR, a Director, or the system for no bank details) | 9, 10 | salary trail `held`, `auto-held` |
| 14 | Hold taken off; hold released with a Director's OTP | 9, 10, 12 | salary trail `hold-removed`, `released`, `ledger-released` |
| 15 | A locked date the attendance register leaves out: its shifts do not make the whole day | 1 | `lockedSiteDays` against the locked days (7.2) |

**How it is counted** (my call, after the builder check):

- One line is one thing somebody did (kinds 1 to 14) or one date (kind 15). A figure of Step 1 is the number of lines
  Step 2 opens for it, never a number of days: a date reopened twice is two lines.
- A reopening or a send-back is one line. The site's correction that follows it (the batch reopened and closed again,
  which the trail keeps as `batch_reopened` and `batches_changed` until the next approval) is part of that line, said in
  its words ("… then the batch was reopened 29-11 14:40 and closed again 29-11 15:10"), not a line of its own. So one
  reopened date is one exception, not three. Kind 4 is only a batch change nobody sanctioned first: reopened and closed
  again is one line.
- Found while building: the trail also records `batch_reopened` and `batches_changed` for a site's ordinary work before
  Site HR's first approval (it closes Shift A, then makes Shift B; `reconcileDay` logs both at level 1). That is not an
  exception. Kind 4 therefore counts only such an entry at a level above Site HR; the ordinary ones stay in the day's
  history (Step 3) and in no count. Days are frozen from Site HR's approval, so kind 4 should stay at zero: a line
  there is worth a look.
- Every kind is in "All", and the columns of Step 1 add up to "All".
- The day lines are read from `mis_attendance_days` and `mis_attendance_no_work` themselves, not from the approval
  screen's list: a "No work at site" date that was reopened leaves that list together with its history.
- A sheet saved again is a run with `replaced_at` whose `replaced_by` is a login; a deleted one has `replaced_by`
  starting "deleted by". An HR Pulse change counts once the OTP made it (status `used`).

**Step 1 · Sites · exceptions · MONTH** — one line per site, a count of lines for each group, a total, and the line
of all sites (the kinds of each column in brackets):

Site | No work at site (1) | Reopened by OTP (2) | Sent back or taken back (3) | Batches changed after approval (4) |
Locked, not counted (15) | Changed from HR Pulse (5) | Punch and OT decided by HR (6, 7) | Roster taken back or
unlocked (8, 9) | Sheets saved again, sent back, reopened (10, 11, 12) | Holds put and taken off (13, 14) | All.

Above it, as a note, the standing exceptions that are not events (they are in the written note): for example "Days are
approved for 01-11-26 to 20-11-26 only; salary divides by the month's 30 days."

**Step 2 · Exceptions of SITE · MONTH** (press a line for all, a figure for that kind), oldest first:

```
Sr | Date | Payroll Sr | What was done differently | Employee | By | When | Reason
1 | 08-11-26 | 1 | Marked present from HR Pulse with OTP | CMPL8812 NAME | NAME | 28-11-2026 11:02 | "card missed at the site"
2 | 12-11-26 | 1 | Day reopened with a Director's OTP | | NAME | 29-11-2026 14:30 | "wrong driver on a card"
3 | 15-11-26 | 1 | Locked as "No work at site" | | NAME | 30-11-2026 16:40 | "mine closed, heavy rain"
4 | Nov 2026 | 3 | Roster unlocked with a Director's OTP | | NAME | 02-12-2026 13:14 | "two people left out"
```

Pressing a line about a date opens **Step 3 · SITE · DATE · Approvals** (the same view as 7.2). Other lines end at
Step 2.

## 9. Part C · the written note (outside the build)

"Where the rules run differently", payroll Sr 1 to 13 wise: Sr, payroll step, the normal rule, the exception running
now, who decided it and when (his ruling with its date, or "the build's choice, not ruled"). Written from `AGENTS.md`
and the constants in the code, given to him as a PDF. It is not a screen and has no release. Its standing lines are
also the note above Sr 3 · Step 1.

## 10. The server

All new reads are `GET`, need a session, check `salaryRole(...).view` for the site, set `Cache-Control: no-store`, and
are added to `misRequestAllowed` (`shared/mis-application-access.mjs`). A refused one is recorded by the existing
`/api/payroll-dashboard` rule of `auditPayrollRefusal`.

| Sr | Read | Serves | From |
|---|---|---|---|
| 1 | `/api/payroll-dashboard/site?list=days` (changed) | 7.2 Step 2 | the kept month facts (`approval.overview`): adds batches, shifts, locked on / by, done differently; "Counted in attendance" from `lockedSiteDays` with the Shift Master |
| 2 | `/api/payroll-dashboard/day?site=&date=` | 7.2 Step 3 | `approval.dayDetail` when the date has a batch or a mark; the trail from `mis_attendance_days`; the mark from `mis_attendance_no_work`; the batches' closing times |
| 2a | `/api/payroll-dashboard/day-people?site=&date=` | 7.2 Step 4 | the register's answer for one site and date (`attendanceRead`, handed in as the roster gets it); asked on its own so Step 3 never waits for it |
| 3 | `/api/payroll-dashboard/cards?site=&date=&employee=` | Step 5 | the saved cards and Present entries of that person, site and date (`mis_log_books`, `mis_shift_attendance`), read only |
| 4 | `/api/payroll-dashboard/site?list=roster\|sheets\|people\|with-scheme` (new lists) | 7.3, 7.4, 7.5 Step 2 | the kept month facts; `mis_salary_runs`, `mis_salary_trail`, `mis_salary_holds`, `mis_salary_bank_files` for the sheets |
| 5 | `/api/payroll-dashboard/roster-people?site=&month=` | 7.3 Step 3 | the stored roster's salary lines (`snapshot->'salary'`) |
| 6 | `/api/payroll-dashboard/person?site=&month=&employee=` | day by day | one person of the stored roster (`snapshot->'people'`, by number) |
| 7 | `/api/payroll-dashboard/sheet?site=&month=&calc=` | 7.4 Step 3 | `mis_salary_runs` and `mis_salary_trail` of that sheet |
| 8 | `/api/payroll-dashboard/exceptions?month=` and `/exceptions/site?site=&month=&kind=` | Sr 3 | the tables of section 8, grouped reads for all sites, kept 60 seconds like Sr 1 |

- Pure rules (what a trail entry is called, which entries are exceptions, the "Done differently" words, the counts) go
  in `shared/payroll-dashboard.mjs` or a new `shared/payroll-exceptions.mjs`, tested without a database. The names of
  trail steps reuse `trailWords` (`shared/salary-tracker.mjs`) and `TRAIL`.
- Reads run one after another; none loops over sites with a slow read. The register's answer for one site and date is
  kept for 60 seconds per site and date.
- Target on live: a Step 2 or Step 3 in under 1 second; People on duty of a day in under 3 seconds when the punches
  are already held, and up to the register's own wait (10 seconds for HR Pulse, then the lane) when they are not;
  measured after release through `/api/diagnostics/performance`.
- `AGENTS.md` says of the dashboard "It never waits for HR Pulse" (about the salary details). The build rewrites that
  line: every step but People on duty never waits for HR Pulse; People on duty is the register's answer and waits as
  the register does.
- Each new route gets its own line in `misRequestAllowed`. Refusals are already recorded by the
  `/api/payroll-dashboard` prefix.

## 11. Tests

- Rules: each trail action's words; each exception kind found and counted, and a straight approval never counted; "Done
  differently" for a day with each kind; the roster history order; a stale sheet's words.
- Routes: a login sees only its sites at every new read; another site is refused 403; no bank field and no amount in any
  answer (assert on the JSON text); nothing written (count the tables before and after).
- People on duty equal the register's answer for the same data; an HR Pulse absent is listed as not counted.
- `misRequestAllowed` allowed and refused for every new route.
- Screen: each chain opens step under step and keeps the steps above (`test/report-step-style.test.mjs`), Sr 3 in the
  strip, Smart Print on each step.

## 12. Release

Two pull requests to Pulse-II, each after a local preview and a screenshot sent to him; merged only on his yes naming
the PR number; made live through the Telegram Approve.

1. **PR 1:** the days to the end (7.2) and Sr 3 · Exceptions (section 8). This is what his photo shows.
2. **PR 2:** the roster, the salary sheets and the people to the end (7.3, 7.4, 7.5).

After each release: read the live page for November 2026 and set three days, one roster and one sheet against the
owning screens.

## 13. Calls I made (he has not ruled on these)

1. Pressing a date opens Approvals and People on duty together.
2. Step 2 · Days gets Batches, Locked on, Locked by, Done differently.
3. The people of a day are the attendance register's; a day with a batch still open shows card counts only.
4. Roster people and a person's days open only for a roster locked for salary.
5. No rupee amount anywhere in Sr 1 and Sr 3; a hold line names the person and the remark, not the amount.
6. What counts as an exception: the 14 kinds of section 8. Other income and deductions, arrears, card corrections and
   Employee Master door openings are not counted.
7. Sr 3 is seen by the logins that see the site in Sr 1.
8. Two releases, the days and the exceptions first.
9. Every step can be printed and exported by Smart Print, like every report step.
10. People on duty are exactly the register's, so that one step may take some seconds when HR Pulse is slow. Exact
    before fast.
11. A reopening or send-back is one exception line; the correction that follows is inside it. A figure of Sr 3 counts
    lines, not days.
12. Step 2 · Days says whether the date is counted in attendance, and Sr 3 lists a locked date that is not (kind 15).
    This was not asked for; it came out of the builder check and can be struck.
13. A batch reopened or changed at the site shows no name, because none is kept.
14. The locked roster's people show the gate pass cut in its own column.

## 14. Left to the builder

File names; the exact columns a trip card shows in Step 5 (the card's own fields, as the Log Book page names them);
how the day's trail is carried to the screen (with the days list or on the press); the colours (reuse `pd-state`);
the wording of empty and error lines; whether Sr 3 lives in `src/payroll-dashboard.jsx` or a file of its own.

## 15. Builder check (3 Dec 2026)

A second reader went through this design against the code on `main` (after pull request 699) as the one who would
build it. Two questions, both settled as my calls (section 13, points 10 and 11), and seven places where the design did
not match the code, all corrected above:

1. The register also leaves out a date whose closed shifts do not make the whole day (7.2, kind 15).
2. `dayDetail` holds no trail and no closing time, and refuses a date with no batch or mark (7.2 Step 3).
3. A reopened "No work at site" date leaves the approval screen's list with its history (7.2 Step 3, section 8).
4. "Batch reopened" and "Batches changed" keep no name (7.2 Step 3).
5. A review line is worked out by the register, not kept on the card (Step 5).
6. `monthRuns` has no saved-by and no employee count; the salary trail's `details` hold amounts (7.4).
7. Payable days are net of the gate pass cut (7.3 Step 3).

Confirmed by the same check: `attendanceRead` writes nothing and takes one site and one date; `approval.overview`
already carries each day's batches, shifts, trail and locking time; the roster's stored copy exists only while it is
locked; punch decisions, staff OT, HR Pulse changes and salary steps each keep who, when and why.
