# Payroll Dashboard, Sr No wise — Sr 1: Salary status, site-wise (live)

Date: 2 Dec 2026. Asked by the owner (Mohit Chadda). Status: design, waiting for his approval. Nothing is built.

## 1. What he asked, in his words

"Please guide how we can make a dashboard serial number wise. And in serial number one, I need a report like photo
number one, wherein we get the live status of what is the salary status for the month of November."

Photo one is the table from `docs/Pulse-II-Payroll-Sr-1-to-13-Where-We-Can-Add-2026-12-02.pdf`: one line per site with
Days locked (of 20), Days waiting, November roster, November salary, People, With scheme, Not on master, No bank
details, and a total line. That table was made by hand from four separate reads. No screen shows it today.

Asked where the dashboard should sit, he chose **"New payroll dashboard"** (a page of its own), not a tab on the
Pulse-II dashboard.

## 2. Why (my reading, not his words)

Salary of a month passes a chain of steps held by different people at each site. Today nobody can see on one screen
where each site stands and who holds the next step; he has to ask for a note. The dashboard answers that at a glance,
and the Sr No strip lets more payroll panels be added later without loading the site.

## 3. Goals

1. A new page **Payroll Dashboard** with the Sr No strip of the Pulse-II dashboard: only the chosen Sr No reads.
2. **Sr 1 · Salary status, site-wise**: the table of photo one, read live, for a chosen month.
3. One extra column that says the next step of each site and who holds it.
4. A click on a figure opens what is behind it (Step 2), in the report step style.
5. Each login sees only the sites whose salary it may see.

## 4. Not in this build

- Sr 2 to Sr 6 (proposed below). The strip shows only the Sr Nos that exist; a tab is added when its panel is built.
- Any change to a payroll rule, a gate, the approval window, or who may approve.
- Rupee amounts. Sr 1 holds counts, sheet numbers and stages only.
- Telegram messages, a team guide, a Pulse-II sidebar entry.

## 5. What must never happen (anti-goals)

- Opening or refreshing the dashboard **writes** anything. (Today `GET /api/salary/master` builds and saves missing
  master lines from HR Pulse; the dashboard must not call it.)
- A bank account number, IFSC, PAN, UAN or Aadhaar digit leaves the server through the dashboard.
- The dashboard holds database connections long or reads site by site in a loop of slow reads
  (`/api/final-roster/site` takes about 13 s for one site: never used here).
- A figure on the dashboard that the same login would see differently on the screen that owns it, with no reason given.
- A figure shown with no time of reading.

## 6. Approaches

**Where it sits**

- A. A new Payroll Dashboard page with its own Sr 1…n. **Picked by the owner.**
- B. Sr 7 on the Pulse-II dashboard. Less to build, but mixed with trip reports and it could not be "serial number
  one". Not picked.

**How Sr 1 gets its figures** (my call; he handed me the how)

- 1. One new server read that gathers everything for all sites in one answer. **Picked.** One request, no writes,
  no bank details in the answer, and the answer can be kept for a minute for everybody.
- 2. The browser calls the existing reads (attendance approval, final roster, salary, salary master per site). Not
  picked: 11 requests, the salary master read writes lines and carries bank details, and attendance approval shows a
  login only the days it approves, which is a different rule from who may see salary.
- 3. A stored snapshot refreshed by a timer. Not picked: more moving parts than 8 sites need, and "live" becomes
  "as of the last timer run".

## 7. Where the page sits

- The page runs in **Pulse-II** (repo `caliber-mis`), like Final Attendance Roster and Salary Processing, because
  every figure is Pulse-II's. Address: `?page=payroll-dashboard`. No sidebar entry in Pulse-II (owner, 30 Nov 2026:
  payroll pages are HR's).
- It is opened from **HR Pulse › Payroll Management › Payroll Dashboard** (repo `caliber-hr`,
  `HR-Pulse-Full-Project/src/PulseIIPayrollPages.tsx` and the Payroll Management list in `src/Workspace.tsx`), shown
  in the frame like the other two pages. It is the **first** entry of that menu (my call).
- Any signed-in login may open the page (same as Salary Processing). A login with no site sees one line: "No site's
  salary is given to your login."

## 8. The page

```
Payroll Dashboard                                   Month [ November 2026 v ]
[ Sr 1 · Salary status, site-wise ]

As of 02-12-2026 19:42 · Refresh · Smart Print
Approval window 01-11-2026 to 20-11-2026: 20 of November's 30 days can be approved. 10 days are outside the window.

Step 1 · Sites
Site | Days locked (of 20) | Days waiting | Roster | Salary | People | With scheme | Not on master | No bank details | Next step
Sasti OC | 20 | none | not final | not saved | 1,067 | 1,030 | 37 | 1,030 | Office HR: mark Roster 1 final
…
All 8 sites | 60 of 140 | 80 waiting | 0 locked | 2 sheets, 1 site | 9,363 | 4,928 | 4,435 | 3,871 |

Step 2 · (opens under Step 1 when a figure is clicked)
```

- **Sr No strip:** same behaviour and look as `DASHBOARD_PANELS` in `src/log-book-dashboard.jsx` (a panel reads the
  first time its tab opens, is hidden, not removed, when another is chosen; "All" opens them one after another). With
  one panel, "All" is not shown.
- **Month:** months from November 2026 up to the current month. Opens on the **previous calendar month** (salary is
  made for the month that ended) — my call.
- **Live:** reads when Sr 1 opens; shows "As of" (India time); a Refresh button; refreshes by itself every 5 minutes
  only while Sr 1 is on screen and the browser tab is visible.
- **Step style:** Step 1 and Step 2 follow `AGENTS.md` "# Report step style" (titles `Step N · …`, no search row or
  toolbar, the opening line marked picked, steps stacked, headings sticky and bold, one-click sorting).
- **Smart Print and Excel** through the shared Smart Print menu, A3 layout rule, as on every report.

### Step 1 columns (one line per site, then the total line)

| Sr | Column | What it says |
|---|---|---|
| 1 | Site | The site's one name (OC name), in the app's usual site order. |
| 2 | Days locked (of N) | Dates of the month locked by the Directors. N = dates of the month inside the approval window (`APPROVAL_FROM` to `approvalUntil`), read from the server, never typed. A "No work at site" date that is locked counts as locked. |
| 3 | Days waiting | "none", or the count at each level in level order: "17 at Site HR, 3 at Directors". Dates with no batch and no "No work at site" mark are said apart: "20 dates with no batch, none marked 'No work at site'". |
| 4 | Roster | "not final" · "Roster 1 final" · "Roster 1 + 2 final" · "locked for salary 30 Nov 16:31 · NAME" · "unlocked 2 Dec 13:14" when the last change was a Director's unlock (the verified unlock is in `mis_final_roster_unlock_otps`). |
| 5 | Salary | "not saved", or each live sheet: number, scheme, and the stage in the words of `STAGE` in `shared/salary-approval.mjs` ("SC-0002 HPC · With RHR for review"). |
| 6 | People | Employee Master's listed people of the site (the same people the Salary master screen lists). |
| 7 | With scheme | People whose salary master line has a scheme (HPC or Non-HPC). |
| 8 | Not on master | People − With scheme. |
| 9 | No bank details | People with a usable master line whose account no. or IFSC is missing (`bankProblem`). |
| 10 | Next step | The first step of the chain below that is not done, and who holds it. |

Total line: sums of the counts; Roster = "N locked"; Salary = "N sheets, M sites".

**Figures 6 to 9 must equal what the Salary master screen would show for that site if it were opened at that
moment**, without saving anything. Today that screen's read (`masterList` → `autoBuild` in `server/routes/salary.mjs`)
computes the lines from HR Pulse's details and the designation rules and writes them. The dashboard needs the same
computing with the writing left out, and both must count through the same code so the two can never disagree. HR
Pulse's details come from the copy the server already keeps (`hrPeople`); if HR Pulse did not answer, the dashboard
says so in one line under the table, as the screen does.

### Next step (one pure function, tested line by line)

First that applies:

1. Dates with no batch and no mark → "Site HR: N dates have no batch (create the batch or mark 'No work at site')".
2. Days waiting → the lowest level that holds days: "Site HR: 17 days" / "Office HR: …" / "RHR: …" / "Directors: 3 days".
3. Roster 1 not final → "Office HR: mark Roster 1 final".
4. Roster 2 not final → "Office HR: mark Roster 2 final".
5. Roster not locked → "Office HR: Lock for salary".
6. No live sheet → "Office HR: save the salary sheet" (+ " · N people not on the salary master" when N > 0).
7. A sheet returned → "Office HR: SC-… was sent back".
8. A sheet with RHR → "RHR: review SC-…".
9. A sheet with the Director → "Director: approve SC-…".
10. Every live sheet approved → "Finance: bank file".

The words for who holds a step are the level names of `APPROVAL_LEVELS`. The function reports only; it stops nothing.

### Step 2 (under Step 1, for the site whose figure was clicked)

| Clicked | Step 2 shows |
|---|---|
| Days locked or Days waiting | "Step 2 · Days of SITE": one box per date of the month, coloured: locked, waiting (with the level's name), no batch, "No work at site", outside the approval window. Under it, for each level that holds days, the names of that level's approvers of the site. |
| Not on master | "Step 2 · Not on the salary master, SITE": Employee ID, Name, Designation, Department, What is missing (the words of `masterProblem`). |
| No bank details | "Step 2 · No bank details, SITE": Employee ID, Name, Designation, Department. No account figures. |
| Roster or Salary | A button that opens Final Attendance Roster or Salary Processing (the page that owns the step) in place. |

People, With scheme and Next step are not clickable.

## 9. The server

- `GET /api/payroll-dashboard/status?month=YYYY-MM` → `{month, monthLabel, asOf, window:{from, until, daysInMonth,
  daysInWindow}, hrWarning, sites:[…one object per site with the Step 1 figures and nextStep…], total}`.
- `GET /api/payroll-dashboard/site?site=&month=&list=days|not-on-master|no-bank` → the Step 2 list of one site.
- Read only. Both need a session. **Sites allowed to a login:** those where `salaryRole(…)` gives `view` or `finance`
  (the rule of `GET /api/salary`). Site HR (Level 1) alone does not see the dashboard — my call, he can change it.
- The all-sites answer is computed once and kept on the server for 60 seconds per month; each login's answer is cut
  from it by its sites. Step 2 lists are read on the click.
- Reads to use: the day state from the attendance approval service (batches of the window, "No work" marks, saved
  days — the same data as its `overview`, counted per site without the per-login filter); `roster.overview` (one
  query); the live rows of `mis_salary_runs` for the month; Employee Master's index; one read of `mis_salary_master`
  for all the people; the designation rules; the kept HR Pulse details.
- Both routes go into `misRequestAllowed` in `shared/mis-application-access.mjs` the way `/api/salary` is, and the
  page into `misPageAllowed`, `src/mis-navigation.mjs` (`'payroll-dashboard':'Payroll Dashboard'`) and the page
  switch in `src/main.jsx`.
- Target: the first read answers in under 3 seconds on live; a kept answer in under 300 ms. Measured on live after
  release through `/api/diagnostics/performance`.

## 10. Tests

- Next-step function: one case per line of the chain.
- Day counting: locked, each waiting level, no batch, "No work at site", dates outside the window, a month with no
  date in the window (December today: "0 of 0", note "no December day is in the approval window").
- Master counting: equal to `masterList`'s answer for the same data, and **no row written** (count the table and the
  log before and after).
- Routes: a login sees only its sites; a login with none gets an empty list; Step 2 of another site is refused; no
  bank field in either answer (assert on the JSON text).
- `misRequestAllowed` allowed and refused for both routes.
- Screen: strip, Step 1, each Step 2, the step-style test (`test/report-step-style.test.mjs`), Smart Print.
- HR Pulse: the menu entry and its address.

## 11. Release

1. Pulse-II PR (`feat/payroll-dashboard`): the page and the two reads. Merge only on the owner's yes naming the PR
   number; release in a fixed window through the Telegram Approve.
2. HR Pulse PR: the menu entry. It deploys on merge; merged after Pulse-II's release is live.
3. Before the PRs: a local preview (vite + stubbed fetch) and a screenshot sent to the owner.
4. After release: read the live page with November 2026 and compare each site's line with the owning screens.

## 12. Sr Nos proposed for later (not approved, not in this build)

Sr 2 Attendance days, date-wise · Sr 3 Roster 1, Roster 2 and Lock for salary · Sr 4 Salary master gaps by
designation · Sr 5 Salary sheets: stage and amount to pay · Sr 6 Bank file and hold salary ledger.

## 13. Calls I made (the owner has not ruled on these)

1. First build = the page + Sr 1 only; Sr 2 to 6 follow one by one.
2. Opened from HR Pulse › Payroll Management as its first entry; no Pulse-II sidebar entry.
3. Seen by the logins that may see a site's salary (Office HR, RHR, Directors, MIS administrators, Finance); not by
   Site HR alone.
4. The month opens on the previous calendar month.
5. One extra column "Next step".
6. Refresh every 5 minutes while on screen; the server keeps an answer for 60 seconds.
7. Master figures as the Salary master screen would compute them now, nothing saved by the dashboard.

## 14. Left to the builder

File names, how `autoBuild` is split into computing and writing, the cache's shape, the colours of the date boxes
(reuse the app's existing status colours), the exact wording of empty and error lines, and whether Step 2's date boxes
reuse `src/date-shift-grid.jsx` or a small strip of their own.

## 15. Known open point outside this build

The approval window ends on 20 Nov 2026 and the roster holds 1 to 20 Nov, while salary divides by 30 days. The
dashboard shows this as it is (the note above Step 1); the decision is one of the eight asked in the 2 Dec note.

## 16. Decisions after the review (2 Dec 2026) — these override the sections above where they differ

The owner's ruling, after a parallel session was found building a "Salary Tracker": **"Yes, Sr 1 + Sr 2"**. One Payroll Dashboard page and one menu entry hold both. Sr 1 is his photo's table (this build). Sr 2 is the Salary Tracker (the other session's build), mounted as a panel: `{sr:2,name:'Salary Tracker'}` in `PAYROLL_PANELS` and a line in `PANEL_VIEWS`.

Calls I made on the reviewer's eight questions (the owner has not ruled on these):

1. **No "Next step" column and no chain in this build** (sections 8 "Next step" and the Step 1 column of that name are dropped). "Stands at / waiting with" comes only from the Salary Tracker's shared rule, so the two reports can never disagree; Sr 1 gets the column once that rule is merged.
2. **The Roster and Salary cells are not clickable.** Step 2 opens for three things only: the days of a site, the people not on the salary master, the people without bank details. Pressing a line opens its days.
3. **HR Pulse is never waited for.** The dashboard uses the copy of HR Pulse's salary details the server already holds, asks for a fresh one behind, and says so on the page when none has been read yet. One reading judges every site by the same copy.
4. **Who sees a site:** MIS administrator, Office HR, RHR and Director of the site (`salaryRole(...).view`). A Finance-only login does not see Sr 1; Site HR alone and card makers see no site.
5. **Days are counted exactly as the Attendance approval screen counts them**: locked, sent back, batch not closed, or at a level; a day reopened by OTP sits at its level. Dates with no batch and no "No work at site" mark are said apart.
6. **"Not on master" is the Salary master screen's "missing"** (no line, or a line that cannot be used yet); "With scheme" is People less that. Both screens use one rule (`masterTally`).
7. **The line of all sites adds up every site's window dates** (160 for 8 sites of 20 dates; the photo's 140 had left one site out).
8. **Step 2 · Days is a table, one line per date** (Date, Day, Stands at, Who can approve), not a strip of boxes: it sorts, prints and exports like every other step.

## 17. "Waiting with" in Sr 1 (2 Dec 2026, after Sr 1 went live)

The owner's words: **"add waiting with column in Sr 1"**. Nothing else was said, so the points below are calls I made (the owner has not ruled on these).

1. **Where:** the last column of Step 1, after "No bank details" (the place section 8 had kept for "Next step").
2. **What it says:** the Salary Tracker's own "Waiting with" words for the site, exactly as Sr 2 · Step 1 shows them. Sr 1 works nothing out. The server gives the dashboard the tracker's Step 1 line of each site (`tracker.places`), read with the dashboard's other facts and kept with them for a minute.
3. **Who sees it:** every login that sees the site in Sr 1, Office HR included. The tracker's own page lists sites for MIS administrators, the named RHR and Directors and Level 3/4 approvers only; the words carry roles and day counts, no name and no login, so they are shown wherever the site's line is shown.
4. **The line of all sites** leaves the cell empty: all sites together wait with nobody in particular.
5. **When the tracker cannot be read**, the column is empty, the page says so ("Waiting with" could not be read just now ...), and every other column stands. The next reading tries again.
6. **Two columns, two wordings:** "Days waiting" stays as the Attendance approval screen counts the days (each date at its level). "Waiting with" is the tracker's view of who has to move next, and it gives a reopened, sent-back, open-batch or no-batch date to the site itself. Both are kept; neither is changed to match the other. *(Changed the same night for the reopened days: section 18.)*
7. **No Step 2 behind the cell.** Who exactly is behind the words (names, signed in or not, problems met) is the Salary Tracker's Step 2, on Sr 2.

Order of release: the column needs the Salary Tracker's rule, so it goes to `main` only after the Salary Tracker (PR 691).

## 18. Days reopened by OTP, shown apart in "Days waiting" (2 Dec 2026, after "Waiting with" went live)

**What was seen on the live site** (2 Dec 2026, about 23:48 IST, November 2026): for all 8 sites "Waiting with" in Sr 1 was word for word Sr 2's. But two sites read oddly side by side:

| Sr | Site | Days reopened by OTP | "Days waiting" said | "Waiting with" said |
|---|---|---|---|---|
| 1 | Dudhichua OC | 15 | 20 at Site HR | Site (cards and batches) 15 days · Site HR 5 days |
| 2 | Dhoptala OC (2nd) | 8 | 17 at Site HR, 3 at Directors | Site (cards and batches) 8 days · Site HR 9 days · Directors 3 days |

**Asked:** should "Days waiting" show the days reopened by OTP apart (for example "5 at Site HR, 15 reopened by OTP"), so the two columns agree? **The owner's words: "Yes, show apart".**

**Why it is also the truer count:** a day reopened with an OTP (status `unlocked`) is at no approval level. Site HR cannot approve it: the approval refuses with "It waits for the batch to be reopened and closed again" (`shared/attendance-approval.mjs`). Counting it "at Site HR" named a person who could not move it.

**What changes** (this supersedes section 16 point 5 and section 17 point 6 for the reopened days only):

1. **Step 1 · "Days waiting"** counts a reopened day apart, after the levels: "5 at Site HR, 15 reopened by OTP"; "9 at Site HR, 3 at Directors, 8 reopened by OTP". The order of the words: the levels, reopened by OTP, sent back, a batch not closed, no batch.
2. **The line of all sites** still counts a reopened day as a day that waits ("40 waiting").

The points below are calls I made (the owner ruled on the column only):

3. **Step 2 · Days follows the column**, or the click would contradict the cell: a reopened day's line reads "Reopened by OTP · for a correction at the site" (before: "With Site HR · reopened by OTP"), "Who can approve" is empty for it, and the heading counts it after the levels: "Waiting: 5 at Site HR (names); 15 reopened by OTP, for a correction at the site."
4. **Its colour** is the colour of a day sent back: both wait for the site.
5. **The words do not say whose OTP** (a Director's, or RHR's): the Attendance approval screen tells that on the day itself.
6. **The Attendance approval screen is not changed.** Its site line still counts a reopened day in its Site HR column. Whether that screen should show it apart too is a separate question for the owner.
7. **"Waiting with" is not touched.** The tracker still adds the reopened, sent-back, open-batch and no-batch dates into one figure for the site; the figure at each level is now the same in both columns.

Counting order, the same as the tracker's `daysFacts`: locked, sent back, reopened, batch not closed, then the level.
