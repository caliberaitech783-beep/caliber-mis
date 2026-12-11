# Shift Chart (All Machines) with AI commentary — short design (9 Dec 2026)

## What the owner asked (his words, 9 Dec 2026)
- "I need one report exclusively for charts of the batches or shift. In that chart, we will only see all the machines together."
- "We need an AI commentary on that. Which are the worst performers to top performers?"
- "Add one serial number to the dashboard. And whenever we click a shift, we need AI commentary also ... worst to good performer in that shift."
- His photo: one machine's 8-hour strip with a 79-minute red stop.
- He approved the design below with "Yes, build it".

## Why
A big stop (79 minutes) is found today only after opening site, shift, category and machine. He wants one screen per shift
that shows every loading machine at once, says who did worst and who did best, and puts it in words.

## Goals
- New report "Shift Chart (All Machines)" in Reports > Trips & Productivity, and Dashboard Sr 7 (follows the top dates).
- Step 1 sites; Step 2 date by shift grid; Step 3 the shift: AI commentary, ranking table worst to best, then every
  machine's strip one under the other in ranking order. Pressing a strip shows that machine's loadings (Step 4) and a
  loading its trip card (Step 5).
- The ranking is worked out by the app's rules, never by the AI.
- The commentary is written once for the figures of a shift and kept; "Write again" writes it afresh.

## Non-goals
- No change to Loading Equipment-wise Report (Chart) or its rules (5-minute start, bands, BD out of idle).
- The AI changes nothing and proposes no action button.
- No Telegram message, no scheduled run.

## Anti-goals
- A figure in the commentary that the tables do not hold. The AI is given only the worked-out figures and told to use
  only them; lines naming a machine that is not in the ranking are dropped before they are shown.
- A machine in breakdown or with no hours named "worst". They are listed apart.

## Approaches considered
1. A tick inside the existing report (exists since 17 Nov: one category at a time, three steps deep). Not "exclusively
   for charts", and it has no ranking.
2. **Chosen:** a new report on the same download and the same machine-shift rules (`machineShifts`, `Strip`), with its
   own ranking rules and one Claude call per shift through the Anthropic key the server already has (Ask Claude, 6 Dec).
3. The server works the ranking out and calls Claude itself from the stored reading. More plumbing, and the browser
   already holds the cards of the dates; rejected for now.

## Rules (shared/shift-chart-report.mjs) — my calls, told to the owner in the approved design
- Ranked: machines that ran and have at least one timed gap between two loadings.
- For each idle stop (gap minus breakdown, as today), the minutes inside an approved exception time (breakfast or a
  stop approved by OTP for that site, date and shift) are taken out and the stop is judged again.
- Red minutes of a stop = minutes above 20. Idle minutes = the whole stop when it is above 5.
- Order: most red minutes first, then most idle minutes, then the longest stop, then the door number.
- Not ranked, listed apart: in BD; no hours; ran but without two timed loadings.
- Common stop: a period of 10 minutes or more in which at least 60% of the ranked machines (and at least 3) stood in
  a stop of 15 minutes or more. Given to the AI as a likely blasting / meal break, and shown in the commentary.

## AI commentary
- `POST /api/reports/shift-chart/commentary` `{site,date,shift,digest,fresh}`; allowed to a login with the Reports page
  (the existing rule for /api/report…). The route reads no card: the digest is the figures on the caller's screen.
- Kept in `mis_shift_chart_commentary` by the SHA-256 of the digest, so the same figures get the same kept commentary
  and changed figures (a card saved later) get a new one. Up to 30 new commentaries an hour per login.
- Model: `SHIFT_CHART_COMMENTARY_MODEL` or the Ask Claude model. Without `ANTHROPIC_API_KEY` the screen says the
  commentary is not switched on; chart and ranking still show.
- Sent to Claude: site, date, shift, and per machine the door, machine name, operator name, trips, hours, loadings,
  first and last loading, stops, idle and red minutes, the big stops with clock times, breakdown minutes. No ID numbers.

## Left to the builder
Wording, column order, CSS. Dates longer than a month are refused with a line (the browser cannot hold them).
