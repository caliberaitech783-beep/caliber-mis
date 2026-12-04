# Trip Timing exception time, approved by OTP — design

Date: 3 Dec 2026, updated 4 Dec 2026 for PR 726. Status: written for the owner's approval; nothing built.
Replaces the browser-only Exception time of PR 210 (live since 14 Nov 2026). Based on main 5fb6f96c, after PR 726
(live 4 Dec 01:52 IST), which moved Trip Timing's steps to a server worker (see 4 and 5.5).

## 1. Why

On Reports → Trips & Productivity → Trip Timing & Gap Report (and the Dashboard Sr 2 panel, which mounts the same
screen), every vehicle stands during breakfast, blasting or a strike, so those trips show as 20+ or 30+ minute delays.
PR 210 let each person type a stop time into their own browser. That copy is private to one login on one device,
has no record of who added it, and nobody approves it.

The owner asked (3 Dec 2026) to make it again: "give otp option to dhruv and mohit over telegram to finalise the
exception timing site wise and shift wise". His rule, in his words: "daily, shift wise, the exceptions will be
different. Like breakfast timing is okay, that will be mandatory. Blasting timing will change. There can be sometimes
strikes also ... So only freeze the breakfast timing of all the shifts. And apart from that, the timing will change,
and upon Telegram OTP, you will make specific changes to it."

Success: the delay figures that everyone sees leave out only the stop times that Dhruv or Mohit approved, each stop
carries who asked and who approved it, and the figures as written stay one press away.

## 2. Decisions taken in the discussion

Owner's answers (3 Dec 2026, in order):

| Question | Answer |
|---|---|
| How does an exception repeat? | Breakfast is one fixed time per site and shift, every day. Everything else (blasting, strike, other) is for one site, one date, one shift, and changes daily. |
| Who enters the daily times? | **Site staff (A).** Dhruv or Mohit approve. |
| OTP code or an Approve button in Telegram? | **OTP code.** (I recommended the button; he chose the code. Do not switch.) |
| What does Trip Timing show first? | **Exceptions applied (A).** Standard view (as written) is one press away. |
| Build approach | **Way 1**: approved times kept on the server; the report applies them with today's rule. (Since PR 726 the report's steps are worked out by the server's step worker, so "the report applies them" now happens there; see 5.5.) |
| WhatsApp? (4 Dec) | "no whatsapp, only telegram and if some one doesnot have telegram then skip him". |

My proposals, put to him in the discussion and not objected to (he answered the question that followed each set
without changing them). They are mine, not his words; the builder treats them as decided unless he changes them:

1. Breakfast times are themselves set and changed only through the same OTP.
2. Shift C's night meal sits in the same fixed "breakfast" slot, so every shift has one fixed break.
3. Daily stop reasons: Blasting, Strike, Other (with a note). More than one stop per shift is allowed.
4. A stop must lie inside that site's shift as the Shift Master gives it; the old 8-hour cap goes.
5. Dates up to 30 days back are allowed (sites enter shifts about a week late); no future dates.
6. Approved exceptions apply for everyone, on both Trip Timing views and the Dashboard Sr 2 panel; each affected trip
   names the stop and its approver.
7. Changing or removing an approved stop needs a new OTP; the old approval stays in history marked Replaced.
8. The Telegram message names everything being approved.
9. Dhruv must connect Telegram (not connected as of 16 Nov 2026); until he does, only Mohit's code goes out.
10. Periods saved in browsers under PR 210 are dropped, not imported.
11. One request covers one site and one date with all its shifts.
12. Dhruv and Mohit each get their own code; the code typed in records who approved.
13. No Reject: an approver who disagrees does not give the code, and the request shows Expired.
14. A Shift C stop after midnight belongs to the date the shift started.
15. Scope: both Trip Timing views (Loading → Unloading, Unloading → next Loading) and the Dashboard Sr 2 panel. The
    Loading machine idle report is left out for now.
16. Minutes inside a stop are taken out of a trip or gap and the band is judged on what is left (today's rule, PR 210).
17. Ship switched off; turn on once Dhruv has Telegram and sites have entered breakfast. **Changed after the builder
    check (my call, told to the owner at hand-over):** with the switch off no code could go out, so no breakfast could
    ever be approved. The switch now ships ON like every Automation Centre line and only stops new codes; see 5.3 and 7.
18. Codes go by Telegram only; an approver without Telegram is skipped. Owner's words, 4 Dec 2026: "no whatsapp, only
    telegram and if some one doesnot have telegram then skip him". (The builder check had also found that the WhatsApp
    fallback of the existing OTP delivery sends only the bare code on the password-reset template, `server.mjs` around
    line 8145, so an approver reached that way would not see what they approve.)

## 3. Goals, non-goals, anti-goals

Goals
- A site's breakfast time per shift, set once with an OTP, taken out of every day's trips from its start date.
- Daily stops for one site and date, all shifts on one request, finalised by a 6-digit OTP from Dhruv or Mohit.
- Trip Timing (and Dashboard Sr 2) opens with approved stops taken out for everyone; Standard view shows trips as written.
- A history of every request: what was asked, by whom, who approved, when, and what replaced it.

Non-goals
- Telegram Approve / Reject buttons. Reject of any kind.
- Applying stops to any report other than Trip Timing (Loading machine idle, Production, OT and others stay as they are).
- Importing PR 210 browser periods.
- Future-dated stops; stops more than 30 days back.
- A Telegram summary of approvals to anyone.

Anti-goals (it would be a failure even if it worked)
- A site can widen breakfast or add a stop without an approver's code.
- Figures for older dates change silently (any change to a past date needs its own OTP and shows in history).
- An OTP code reaches a Telegram channel, a summary, a log line or an audit detail.
- The figures as written can no longer be seen.

## 4. Approaches considered

1. **Server keeps the approved times; the report applies them with the existing subtraction (chosen).** New tables and
   routes; the existing subtraction (`withExceptionTime` in `shared/trip-timing-report.mjs`) does the sum. Smallest
   change to a live report; reuses the meter-fault OTP parts; Dashboard Sr 2 gets it for free.
   *Update 4 Dec:* when this was chosen (3 Dec) the report worked its steps out in the browser. PR 726 (live 4 Dec
   01:52 IST) moved them to the server: `POST /api/reports/timing/steps` (`server/routes/timing-steps-api.mjs`) answers
   each press from a worker (`server/services/timing-steps-engine.mjs`), which already runs `withExceptionTime` on the
   `rules` the screen sends. So the approved times are now read and applied on the server, inside that route, and the
   screen no longer sends any times of its own. This keeps the chosen approach (same tables, same OTP, same
   subtraction, no rework of the trip reading) and removes its one trade-off: every screen gets the same figures from
   one place, and nobody can send their own times.
2. **Server subtracts the minutes while reading the trips.** Was: one place does the sum, but it reworks the trip
   reading and Standard view needs raw times too. Not chosen; after PR 726 approach 1 gives the same single place
   without touching the reading.
3. **Keep the times in the existing master lists (`master_records`).** Rejected: no place for code hashes, tries,
   expiry and history without bolting them on.

## 5. How it works

### 5.1 Words used

- **Breakfast set**: one site's fixed break times, one per shift (A, B, C), with a "from date". A shift may be left blank
  (no fixed break in that shift).
- **Day sheet**: one site's stops for one date, across its shifts. Each stop: shift, From, To, reason, note.
- **Request**: a breakfast set or a day sheet sent for approval. One request = one OTP round.

### 5.2 Rules

Shifts: A, B, C (card codes I, II, III, `shared/trip-card-rules.mjs` `normalizeCardShift`). Day / Night cards: see 5.6.

Times: 24-hour HH:MM. A stop runs forward from From to To, through midnight if need be (Shift C). From ≠ To.

Inside the shift: each stop (and each breakfast) must lie wholly inside that site's Shift Master window for that shift
on that date (`master_records` where `master_name='Shift Master'`; fields `site`/`siteName`, `shiftCode` or
`shiftName`, `startTime`, `endTime`, `status`, `effectiveFrom`, `effectiveTo`; see how `server/routes/log-book.mjs`
reads them around line 509). If the site has no Shift Master time for that shift, the request is refused with
"<Site> has no Shift Master time for Shift X. Ask the MIS administrator to add it." (my call: refusing is safer than
guessing; the builder checks real Shift Master rows for the seven Trip Timing sites before release and reports any gap).

Dates: a day sheet's date, and a breakfast set's from date, must be today (IST, `systemBookDate()`) or up to 30 days
back. Shift C stops after midnight are entered under the date the shift started.

Limits (my call): up to 6 stops per shift on one day sheet; note up to 80 characters; reason Other needs a note of at
least 3 characters.

Overlaps: stops of one shift may overlap each other or the breakfast; overlapping minutes count once (today's
`minutesInside` already does this).

What counts on a date: for site S, date D, shift X, the stops in force are
- the breakfast of shift X from the latest approved breakfast set of S whose from date ≤ D, plus
- the stops for shift X on the latest approved day sheet of S for D.
A newly approved day sheet for S and D replaces the previous approved one for S and D whole (so removing all stops of a
date = approving an empty day sheet). A newly approved breakfast set adds a new version from its from date; earlier
versions stay in force for earlier dates. Two breakfast sets with the same site and from date: the later approval wins
and the earlier is marked Replaced.

### 5.3 Approval by OTP

1. A site person fills the breakfast set or the day sheet and presses **Send OTP**.
2. The server checks the rules (5.2) and the person's access (5.7), then makes **one code per approver**: Dhruv
   (login `dhruv`) and Mohit (login `mohitchadda`) each get a different 6-digit code, at the same time, on Telegram.
   Approvers are a fixed list in a shared module (`TRIP_EXCEPTION_APPROVERS`), like `METER_FAULT_APPROVERS` in
   `shared/meter-fault.mjs`; logins are not looked up from names.
3. Delivery is **Telegram only**. Use `createOtpDelivery` (`server/services/otp-delivery.mjs`) with the same
   `telegramOutboxSender` that `server.mjs` gives `approvalOtpDelivery` (around line 8145) but **no `whatsapp` sender**,
   and pass it to the new routes the way `registerMeterFault` gets `deliver` (`server/routes/log-book.mjs` line 420).
   Reason: the shared delivery falls back to WhatsApp with only the bare code on the password-reset template, so the
   approver would not see the site, date or times. Event key `trip-exception-otp:<requestId>`; the sender adds
   `:<login>`. If neither approver has connected Telegram, the request is not saved and the page says "The OTP could
   not reach Dhruv or Mohit: neither has connected Telegram." If only one is reached, the page says "OTP sent to Mohit
   only (Dhruv has not connected Telegram)" (or the other way round).
4. The site person calls an approver, who checks the details in the message and reads out their code. The site person
   types it in within 10 minutes.
5. The server checks the code against both approvers' hashes. A match approves the request and records that approver
   (`verified_by`). Five wrong tries in all cancel the request. "Send again" is allowed after 1 minute; it cancels the
   waiting request for the same site and date (or same site's breakfast) and sends new codes.
6. On approval the request becomes Approved and, at once, applies in the report for everyone. The earlier approved day
   sheet for that site and date (or breakfast set with the same from date) becomes Replaced.

Code rules come from `shared/otp-approval.mjs`: `generateOtp`, `hashOtp` (hash only, never the code),
`otpExpiresAt` (10 min), `OTP_MAX_ATTEMPTS` (5), `resendTooSoon` (60 s). `checkOtpAttempt` takes one hash; the builder
either calls `otpMatches` per approver hash with the same expiry and tries rules, or extends the helper; either way the
row is locked (`SELECT ... FOR UPDATE`) during the check, as `server/routes/vlb-meter-fault.mjs` does.

Message (Telegram text, one per approver, with that approver's code):

```
⏱ Trip Timing exception — approval
Site: Majri
Date: 03-12-26
Shift A: 09:00–09:30 Breakfast (fixed)
Shift B: 13:10–13:40 Blasting (30 min)
Shift C: 22:00–23:30 Strike (90 min) — union meeting
Replaces: the day sheet approved 03-12-26 14:02 by Dhruv   (only when it replaces one)
Asked by: <name> (<login>)

OTP: 482913
Valid for 10 minutes. Share it only if these stop times are right. Minutes inside them will not count as delay for
every trip of this site, date and shift.
```

A breakfast set message lists Shift A / B / C breakfast times and "From date: 03-12-26", and says it applies every day
from that date. The breakfast lines shown on a day sheet message are for the approver's information only (marked
"(fixed)"); they are not part of what the day sheet approves. An empty day sheet says "Removes every stop of this date".

Never: the code in a channel copy, an audit detail, a log line, a summary, or the API response. Approval codes have no
channel (`telegramOutboxSender` already says so); the builder confirms the new event key gets no channel copy.

Switch: a new Automation Centre line **"Trip exception OTP"**, key `trip-exception-otp`, mapped in
`server/services/automation-switches.mjs` `EVENT_PREFIX` (new automations need a key mapping, PR 292). It is ON by
default like every line. It controls only new codes: while OFF, Send OTP answers "Trip exception OTP is switched off
in the Automation Centre." and nothing is saved; stops already approved keep applying in the report, and the page and
the report work as usual. No other part of the feature has a switch.

### 5.4 The new page: Trip Exception Time

In the VLB / ELB menu, next to the card pages (menu in `src/mis-navigation.mjs`, page rule in
`shared/mis-application-access.mjs` `misPageAllowed`). Sketch:

```
Trip Exception Time                                    Site: [Majri ▾]
───────────────────────────────────────────────────────────────────────
Breakfast (fixed, every day)                 approved 01-12-26 by Mohit
  Shift A 09:00–09:30 · Shift B 16:00–16:30 · Shift C 01:00–01:30
  [Change breakfast]   → form: from date, A / B / C From–To, Send OTP
───────────────────────────────────────────────────────────────────────
Daily stops                                   Date: [03-12-26 ▾]
  Shift  From   To     Reason     Note
  B      13:10  13:40  Blasting
  C      22:00  23:30  Strike     union meeting
  [+ Add stop]                                       [Send OTP]
  Status: Waiting for OTP — sent to Dhruv, Mohit at 14:00 (valid till 14:10)
          OTP [______] [Approve]   [Send again]
───────────────────────────────────────────────────────────────────────
History (this site, last 60 days)
  Date      What                Status     Asked by   Approved by  When
  03-12-26  Day sheet (2 stops) Approved   …          Dhruv        14:02
  02-12-26  Day sheet (1 stop)  Replaced   …          Mohit        …
  01-12-26  Breakfast from 01-12 Approved  …          Mohit        …
```

- Opening a date shows its current approved day sheet ready to change; Send OTP sends the whole sheet for that date.
- A waiting request changes nothing in the report.
- Statuses: Waiting, Approved, Replaced, Expired, Cancelled (5 wrong tries, or sent again).
- The page follows the app's report look: Step-style headings, sticky bold headings, one-click sorting on the history
  table (shared sort helper, PR 459), Smart Print where tables print. Site names by OC name (PR 432); Shift A/B/C labels.

### 5.5 Trip Timing changes

`src/trip-timing-report.jsx`, `src/timing-steps-client.mjs`, `server/routes/timing-steps-api.mjs`,
`server/services/timing-steps-engine.mjs` and `shared/trip-timing-report.mjs`.

How PR 726 works today: the screen tells the server what is open (`onState({state, rules})` →
`useTimingSteps` → `timingStepsBody`), and `POST /api/reports/timing/steps` passes `press.rules` to the worker, where
`tripsOf` runs `withExceptionTime(raw.entries, rules)` and keeps the result per rules set (`'rules|'+JSON.stringify`).

- **The screen sends a view, not times.** `TripTimingReport` sends `view: 'approved'` (default) or `'standard'`
  instead of `rules`; `timingStepsBody` sends that field. The route **ignores any `rules` in the body** (an old browser
  tab still sending PR 210 periods gets the approved view, not its own times).
- **The route reads the approved times.** For `id:'timing'` and view `approved`, the route reads the approved
  breakfast versions and day sheets for `from`..`to` and the caller's sites (`req.logBookScope`), turns them into rules
  and puts them in `press.rules`. One small indexed query per press; the builder may hold the answer until the next
  approval (a mark such as the latest `verified_at`). View `standard` sends `press.rules = null`. The worker's per-rules
  cache key already changes when approvals change, so the trip reading itself is not read again.
- **The 4 a.m. run** (`prime` in `timing-steps-api.mjs`) is unchanged: it primes the trip reading, not a view.
- **The tests' local path** (no `onState`: the screen works the steps out from `records`) takes the approved rules as a
  prop, so the shared tests and the screen tests can still run without a server.
- The answer carries the approved stops that touch the open step (site, or date + shift) with reason, time, approver and
  approval time, for the panel below; the builder decides whether they ride in the steps answer or a separate read.
- Matching changes from the PR 210 "slot" (date + shift label text) to **site + book date + shift code**: each entry
  gets a `shiftCode` (`normalizeCardShift` of the card's shift) so "Shift A", "I" and "A" match one rule. Breakfast
  rules match by site + shift code for every date ≥ the set's from date (and before the next version).
- Each entry records which stops took minutes out (reason, From–To, approver) so the remark can say
  "Blasting 13:10–13:40 (approved by Dhruv): 25 of 50 min not counted". Breakfast: "Breakfast 09:00–09:30 (fixed)".
- View: opens **With approved exceptions** for everyone (no per-login memory of the view; my call, so nobody is stuck in
  Standard without knowing). Buttons: "With approved exceptions" / "Standard view · as written". Step titles keep the
  view name, so prints and Excel files say which view they are.
- The add form, the Remove buttons and the browser storage go. On first load the old key
  `caliber:trip-timing-exception:v1:<login>` is deleted from the browser (my call).
- The exception panel shows the approved stops touching what is on screen (site, or date + shift), each with reason,
  time, approver and approval time, and a link "Ask for an exception time" to the new page for logins that may use it.
- If no approved exception touches the screen, the With view equals Standard; the panel says so.
- The "Exception given" column and chip keep their meaning (trips moved to a lower band), now named "Approved exception".
- The manual lines at the bottom of the screen (around line 323) are rewritten to the new rule.
- The 8-hour `EXCEPTION_MAX_MINUTES` check and `EXCEPTION_MAX_RULES` (browser limits) go; the server rules in 5.2 apply.
  `cleanExceptionRules` must not drop a valid approved stop: a Shift C or Strike stop can be longer than 8 hours only if
  the Shift Master shift is, so the cap moves to "inside the shift" (5.2).
- The Dashboard Sr 2 panel mounts the same screen through `OperationsReports reportId="timing"`, so it follows.
- Speed: PR 726 measured the press path; the approved-times read must not add a noticeable wait. The builder times a
  press with and without approved stops on a local copy and states the numbers in the PR.

### 5.6 Day / Night cards

Trip Timing also reads Day / Night (12-hour) cards. My call: such a card takes every stop of its site and book date,
of any shift, whose time falls inside the card's own clock window (`shiftWindowOf` in `shared/shift-clock.mjs`), plus
the breakfasts of the shifts its window covers. The builder writes a test for a Day card and a Night card, and if real
data shows no Day / Night cards in Trip Timing for the seven sites since 1 Dec, says so and keeps the rule simple.

### 5.7 Who may do what

- See the page and send a request: an MIS login with Vehicle Log Book, Trip Card Bulk Scan or Reports rights, for the
  sites of that login only (`requireLogBookSite(req.logBookScope, site)`, as meter-fault). MIS administrators: all sites.
- Read approved exceptions (for the report): any login that can open Trip Timing; answers only for its sites.
- Approve: only by typing a code that went to `dhruv` or `mohitchadda`. Nobody approves from the page itself, Dhruv and
  Mohit included: they too type the code they received (keeps one path).
- Every new `/api` route goes into `misRequestAllowed` in `shared/mis-application-access.mjs` with the rights above,
  or site MIS logins are refused.

### 5.8 Server

New route file `server/routes/trip-exceptions.mjs`, registered from `server/routes/log-book.mjs` next to
`registerMeterFault`, with the same `protect` and the same `deliver`. Lazily created schema (`ensure()`), as meter-fault.

Routes (names are the builder's call; these are mine):
- (No separate read for the report: `POST /api/reports/timing/steps` reads the approved times itself, 5.5. A shared
  function such as `approvedExceptionRules(pool, {from, to, sites})` serves it, and the page below.)
- `GET  /api/log-books/trip-exceptions/site?site=&date=` — for the page: the site's breakfast versions, the date's
  current approved day sheet, any waiting request, Shift Master windows for the date, and history (60 days).
- `POST /api/log-books/trip-exceptions` — send a request (kind `breakfast` or `day`), make and deliver codes.
- `POST /api/log-books/trip-exceptions/:id/verify` — the code typed in.

Tables (my sketch; the builder may reshape):

```
mis_trip_exception_requests(
  id UUID PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('breakfast','day')),
  site TEXT NOT NULL,            -- canonicalSiteName
  site_label TEXT NOT NULL,      -- display (OC) name
  book_date DATE,                -- day sheet date; NULL for breakfast
  effective_from DATE,           -- breakfast from date; NULL for day
  items JSONB NOT NULL,          -- [{shift:'I'|'II'|'III', from:'HH:MM', to:'HH:MM', reason, note}]
  replaces UUID,                 -- the approved request this one replaced, set on approval
  requested_by TEXT NOT NULL, requested_name TEXT,
  sent_to TEXT[] NOT NULL DEFAULT '{}', channels TEXT[] NOT NULL DEFAULT '{}',
  otp_hashes JSONB NOT NULL,     -- {login: sha256} one per approver reached; cleared after approval
  expires_at TIMESTAMPTZ NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'sent',  -- sent | approved | replaced | expired | cancelled
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), verified_at TIMESTAMPTZ, verified_by TEXT)
index (site, kind, book_date, status), (site, kind, effective_from, status)
```

Approving runs in one transaction: lock the request, check the code, mark Approved, mark the earlier approved request
for the same site + date (day) or site + from date (breakfast) Replaced. Expired is written when a check finds the time
passed, and shown on the page for a waiting request past its time.

Audit: each send and each approval writes an audit event (`req.audit`, as other routes) with site, date, kind, item
count and approver; never the code.

Speed: the approved-times read is one small indexed query for the date range and sites; it must not slow the Trip
Timing press (5.5). Do not add columns to the session read (memory rule from sign-in location capture).

## 6. Testing

- Shared rules (`test/trip-timing-report.test.mjs`): matching by site + date + shift code; breakfast versions by from
  date; day sheet replaces whole; Shift C after midnight; overlap counted once; Day / Night cards (5.6); remark text;
  Standard view unchanged.
- Request rules: inside the Shift Master window, back 30 days / no future, limits, empty day sheet.
- Server (embedded Postgres, port 55440, as other route tests): send → two hashes stored, no code stored; right code
  from either approver approves and records that approver; wrong code ×5 cancels; expired; send again cancels the
  waiting one; replacement on approval; site scope refused for another site; switch OFF refuses.
- Steps route: `rules` in the body are ignored; view `approved` passes the approved rules for the caller's sites only;
  view `standard` passes none; a new approval changes the next press's answer without re-reading the trips.
- Access: every new route present in `misRequestAllowed` (the existing allow-list test pattern).
- Delivery: the message text for a day sheet, a breakfast set and an empty day sheet; no code in the audit details;
  an approver without Telegram is "not reached" (no WhatsApp try); one approver reached gives the "sent to X only" text.
- Local screen preview with a stubbed fetch (no test platform; opening a live scan batch auto-saves cards, so do not
  click through live pages): the page, and Trip Timing with and without approved stops, light and night theme.

## 7. Release

- Production deploys on merge; merge needs the owner's yes naming the PR number; release approved on Telegram.
- Before release: Shift Master times checked for every site and shift of the seven Trip Timing sites (report gaps to
  the owner); check on the Telegram Integration page's linked list whether `dhruv` has connected Telegram.
- Release day: everyone's default figures do not change, because nothing is approved yet (the With view equals
  Standard). Only people who used PR 210 personal periods lose them (decision 10). The Trip Timing panel says
  "No approved exception time yet for these dates."
- After release: each of the seven sites enters its breakfast set and gets it approved (by Mohit alone until Dhruv
  connects Telegram); daily stops follow from then on. Tell the owner which sites have no approved breakfast after
  the first few days.
- After release, check `/api/health` shows the commit, then open Trip Timing signed in (without reloading a signed-in
  Pulse-II pane tab) and confirm the figures equal Standard view while no exception is approved.

## 8. Left to the builder

- Exact route and table names, the per-approver hash check, how the OFF default is made, menu position, file split.
- Whether waiting/expired state is written lazily or by a sweep.
- Wording of messages and empty states, within the rules above and the app's plain-English style.
