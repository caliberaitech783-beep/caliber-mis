# Critical OTPs to Mohit + Manish Chadda, and the sanction result to the site's HR people — design

Owner (Mohit Chadda), 5 Dec 2026, after the Majri OC Mess exemption (403) and No-PH (42) lists were sanctioned:
"add Manish Chadda no along with my no for all the critical OTPs and once sanctioned all the RHR and Rohit should get the
result of the message like the attached" (the two list PDFs that PR 747 sends him on Telegram). Then: the RHRs and Rohit are
told the task is completed, as information; "the message should reach their respective HR head also as information the work
is done, but OTP to Mohit and Manish only". HR head = **both** the site's Site HR and Office HR. Approach: option 1 (fixed
rules in code, people from Masters). "Merge with OTP and make it live, and after it is live send the messages to all in
option 1 for No-PH and Mess" (the two Majri OC lists sanctioned today).

## Why

- Today every critical OTP reaches Mohit Chadda alone; when he is not free nothing can be sanctioned. Manish Chadda gives the
  same OTP.
- Today nobody but Mohit learns that a list, a holiday or an Absent → Present change was sanctioned. The site's HR people
  (who run attendance and check the salary figures), the RHR and Rohit Karade should be told the work is done.

## Goals

1. **Critical OTPs go to Mohit Chadda and Manish Chadda only** (logins `mohitchadda`, `manishchadda`). One OTP, sent to
   both; either may give it. The five critical OTPs (all read `CORRECTION_OTP_LOGINS` today, `shared/roster-correction.mjs`):
   - Final Attendance Roster, Absent → Present: one person (`final-roster.mjs` correction) and many people (batch).
   - HR Pulse attendance change, Absent → Present (`hr-attendance-change.mjs`, `toPresent`).
   - PH Master: add or remove a holiday (`final-roster.mjs` holiday requests).
   - Mess exemption list (`pay-lists.mjs`, `otp:'owner'`).
   - No-PH list (`pay-lists.mjs`). **Change:** its OTP no longer goes to the site's RHR (today RHR + Mohit, since PR 747). The
     RHR gets the result instead. The "No RHR is set for the site" stop goes away for the OTP.
2. **After any of the five is sanctioned, a result goes out as information**, one personal Telegram message from the MIS bot
   to each of:
   - Mohit Chadda and Manish Chadda;
   - Rohit Karade (`rohitkarade`), for every site;
   - for **each site the sanction touches**: its Site HR (Level 1), Office HR (Level 2) and RHR (Level 3) from Masters ›
     Attendance Approval (Trip Cards) (`approversFor(list, site, level)`), read at send time.
   Not sent to: Rahul Chadda; the person who asked (they see the result on screen); HR people of sites the sanction does
   not touch. Each person gets one message per sanction, even when they hold two roles.
3. **The result is a PDF like the attached ones** (PR 747 `buildPayListPdf` look: navy heading, sanction box, then the
   rows), sent as a Telegram document with a short caption. One look for every kind:
   - Mess exemption / No-PH list: as PR 747 today (people on the list after the change, added / removed).
   - PH Master: the holiday name, date(s), add or remove, the sites it covers, the reason (removal).
   - Absent → Present (roster, one or many): site, date, Employee ID, name, A → P, reason / remark.
   - HR Pulse Absent → Present: site, date, shift, Employee ID, name, duty times when given, reason.
   Sanction box on every PDF: sanctioned by (the OTP people it was sent to), sanctioned on (IST), OTP entered by, asked by
   and when, what changed, reference id.
4. **Send the result again** for a sanctioned Mess exemption / No-PH list change: a "Send result" button on each row of the
   Sanctioned changes table, shown to and allowed for Mohit Chadda and Manish Chadda only. It sends the same PDF to the
   goal-2 people as Masters holds them now. Used once after release for the two Majri OC changes of 5 Dec (Mess 403,
   request `d5eb2a48-5a22-4652-97eb-649da5f1858e`; No-PH 42, `1f009c47-4f27-4c3c-9b02-db0f90020ab3`).
5. Texts that name the OTP person read right: screens, OTP messages, refusals ("Only the person who asked, or Mohit Chadda /
   Manish Chadda, can enter this OTP"), the PDF, the stored `sanctioned_by` of new holidays and list people.
6. The 4 Dec 2026 user guide (English + Hindi, `docs/Roster-Changes-PH-Master-Pay-Lists-User-Guide-2026-12-04-*`) updated
   for who gets the OTP and who gets the result.

## Non-goals

- Option 2 (a settings screen for the people) and option 3 (one Telegram channel): not now. A reminder about option 3 is set
  for 16 Dec 2026 10:00 IST (scheduled task `remind-option-3-sanction-channel`).
- Director OTPs (reopen locked attendance, roster unlock, Leave Master change, salary steps): already go to every Level 4
  Director on Masters (Mohit, Manish, Rahul Chadda, Rohit Karade). Unchanged.
- Release Approve buttons, Employee Master door buttons, trip exception approvers, remember-device and other owner-only
  rules that are not these five OTPs: unchanged, Mohit only.
- HR Pulse's other attendance changes (absent, times, card) whose OTP goes to the RHR: unchanged, including their existing
  text notice to the sender list + Site HR.
- "Send result" for PH Master and Absent → Present: not built (only the two lists need it now).
- HR Pulse (caliber-hr) and Pulse (pulse.cmll.in) repos: not changed.

## Anti-goals (would be a failure even if it works)

- An OTP reaching anyone other than Mohit Chadda or Manish Chadda.
- A result that cannot be made or sent undoing, delaying or blocking the sanction. The change is saved and committed first;
  the result goes after, its failure only logged (PR 747 rule).
- A Site HR / Office HR / RHR receiving another site's results.
- A stream: more than one message per person per sanction (a batch of many Absent → Present is one sanction, one PDF).

## Constraints

- Production deploys on merge to main; no test platform. Merge only through the owner's Telegram Approve for this PR
  number (`merge-and-release.yml`), inside a release window (06/09/12/15/18/21/00 IST).
- MIS Telegram outbox (`mis_telegram_outbox`, document BYTEA since PR 747) and `telegramOutboxSender(...).send(login,
  message, eventKey, {document})`. A person with no MIS bot link gets nothing (all goal-2 people are linked today).
  Event-key prefixes not mapped in `automation-switches.mjs` are always on (as `pay-list-pdf` is).
- A new `/api` route must be added to the MIS allow-list (`shared/mis-application-access.mjs`).
- Owner's Telegram rule "never above the head": he has explicitly asked for results to reach the Directors here; this is
  his exception for these five.
- Tests: `node --test`, PGlite; PDF text read back with pdfjs-dist; screens compile (Oxc).

## Approaches

1. **Fixed rules in code, people from Masters (chosen).** OTP people in one constant; result readers = OTP people + Rohit
   Karade (constant) + Levels 1-3 of the touched sites from Masters at send time. Least work; Masters keeps the HR people
   current; adding a named person needs a release.
2. Same plus a settings screen for the named people. Rejected for now: one more screen, and a screen that could add people
   to OTPs is a risk.
3. One Telegram channel for all results. Rejected for now: every Site HR would see every site; channel membership to manage;
   does not fit "their respective HR head". Reminder 16 Dec.

## Decided

- `CORRECTION_OTP_LOGINS` = `['mohitchadda','manishchadda']`; it remains the single source for the five (PH Master and pay
  lists already reuse it). Display name `Mohit Chadda / Manish Chadda`.
- No-PH list OTP = the same two people (no RHR). A request waiting from before the release keeps its stored `sent_to` and
  can still be entered by those people.
- Result readers as in goal 2; HR head = Site HR + Office HR; sites touched: the request's site; for PH Master each item's
  scope (`*` = every site, a region code = its sites, a site = that site).
- One PDF per sanction, built once, sent per person with event key `<kind>-result:<id>:<login>` (unique per send of a
  "Send result" press, e.g. with a time part, so a resend is not swallowed by `ON CONFLICT(event_key) DO NOTHING`).
- For HR Pulse Absent → Present the PDF result replaces today's text notice (no double message); other HR change marks keep
  the text notice.
- "Send result" allowed only for the two OTP people; at most one press per change per minute.
- After release the build session presses "Send result" for the two Majri OC changes from the owner's signed-in Pulse-II
  (he asked for it: "after it is live send the messages to all"). No one-off server job.

## Builder's calls (settled after the builder check, owner may change)

- **The asker vs the named readers:** Mohit Chadda, Manish Chadda and Rohit Karade always get the result, even when they
  asked (Mohit asked for "a PDF of every such OTP passed"). The person who asked is skipped only when they are not one of
  those three. For HR Pulse changes the asker is skipped only if the HR Pulse identity equals an MIS login; no mapping.
- **Levels 1 and 2 count only Masters lines that name the site** (not "All sites" or a region line), so a Site HR or Office
  HR never gets another site's result. Level 3 (RHR) keeps `approversFor`, region lines included, since RHRs are set up by
  region. Live Masters on 5 Dec: every Level 1-3 line names a site, so this changes nobody today. Level 4 is not read.

## Left to the builder

- How to share one PDF builder across kinds (one generic builder with a sanction box + a table, or one per kind).
- Caption wording (short, plain; site, what, sanctioned when, by whom).
- Where the recipient resolver lives (a shared module used by both route files is expected).
- Exact screen placement of "Send result" and its notice.
- Test layout.
