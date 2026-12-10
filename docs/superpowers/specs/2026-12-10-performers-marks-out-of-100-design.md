# Performers · Marks out of 100 (Dashboard Sr 10)

Date: 10 December 2026

## What the owner asked, in his words

- "can we give them nos out of 100 and how will that 100 nos be judged and also we need a stite wise selected dates like 10 days worst to good perfomers and their nos out of 100"
- "rather only making it for machines only, the steps should be as below. 1) select site 2) from date to date 3) then show category as per p-1, in p-1 only 2 are showing, but we need to cover all in ours like dozer and grader all 4) then upon clicking any category then top 200 good and top 200 bad perfomers in each category"
- "Volvo and Scania tippers are same category and same size vehicles, so that in this report both will be counted as one. So you have to write Volvo and Scania tippers, a single category."
- After the sample screen (Steps 1 to 5 with made-up figures): "make this sr no 9 on the mis dashboard and merge and make it live".

## Why

The Shift Chart ranks loading machines of one shift by idle time only. He wants every person of a site, in every equipment category, given marks out of 100 over dates he picks, with the best and the worst listed.

## What is decided by him

- The steps: site, from date to date, every equipment category, then the top 200 good and the top 200 bad performers of the category pressed.
- Every category is covered, not only loading machines.
- Volvo Tippers and Scania Tippers are one category: "Volvo and Scania Tippers".
- A place on the MIS Dashboard. He said Sr No 9; it went in as Sr 10, because Drivers from Other Sites (which he also asked for as number 9) reached main first the same evening and holds Sr 9.

## What is the build's call (he saw these in the sample, he did not rule on each)

He was asked what the marks will be used for and did not answer. Research (reports/Loading machine score out of 100.md) found no mining software that publishes its formula. So every figure below is the build's, written as one constant each in `shared/performance-marks-report.mjs`, and every one is shown on screen in Step 5 and under "How the marks are judged".

- A performer is a person (driver or operator, by Caliber ID), ranked only against people of the same category at the same site.
- Marks = points earned ÷ points that could be judged × 100. A part the cards cannot judge is left out of both, it is never counted as zero.
- Tipper categories (cards with trips): trips against the best tenth of the same category in the same shift 40; loading to unloading within 15 minutes 25; unloading to next loading within 15 minutes 15; shift started and finished on time 20.
- Loading machines (machines named on tipper cards): loadings without an idle stop above 5 minutes 35; no tipper kept waiting 30; hours worked of hours available, against the best tenth of the category at the site 15; shift started and finished on time 20.
- Every other category (dozer, grader, water tanker and the rest; drill machines entered in DLB and LMV are not reached by the download yet, see AGENTS.md): hours worked of hours available, against the best tenth 50; available shifts worked 30; attendance (duty days against six days a week) 20.
- The limits already ruled by him are reused, not new ones: 15 minutes for a trip and a gap (Trip Timing), 5 minutes for an idle stop (Loading Chart).
- On time: the first loading within 45 minutes of the shift start, the last unloading (tipper) or loading (machine) within 45 minutes of the shift end.
- Never cut: breakdown in Pulse, approved exception time (breakfast, blasting), a gap in which the loading machine was in breakdown, a machine "not in use".
- Marks of the dates come from the totals of the dates, not from an average of daily marks.
- Ranked only with 5 shifts or more in the dates (half the days when the dates are fewer than 10) and at least 50 of the 100 points judged. The others are listed as not ranked, with the reason.
- Bands: 90 and above, 75 to 89, 60 to 74, below 60.
- With fewer than 400 ranked people the two lists are cut at the middle, so nobody is in both.
- Eicher Tippers stay a category of their own.
- Step 5 (one person): how the 100 marks were judged, and the person's shifts.

## Not in this build

- The rank change against the earlier dates (the "Change" column of the sample): it needs a second download of the earlier dates.
- Tonnes, bucket fill, fuel, route length: the log books do not hold them. A longer haul is not allowed for.
- A ranking across sites.

## Approaches considered

1. Marks worked out in the browser from the download Loading (Chart) and Shift Chart already read. No new server route, no new database reading, the figures agree with those two reports. Dates up to a month. Chosen.
2. A server route that works the marks out. Needed only for dates longer than a month; more to build and to protect with the site wall. Not now.
3. Marks stored every night. Fast, but a card saved late (sites enter shifts about a week late) would leave stale marks. Not now.

## How it is built

- `shared/performance-marks-report.mjs`: pure rules. It reuses `tripEntries` and `withExceptionTime` (Trip Timing), `machineShifts` (Loading Chart) and `exceptionPeriods` (Shift Chart).
- `src/performance-marks-report.jsx`: the screen, every table a `ReportSection`, steps one under the other.
- Report id `marks` in the Operations reports list (Trips & Productivity), worked out in the browser only, like Shift Chart.
- `DASHBOARD_PANELS` gets `{sr:10}`, after `{sr:9}` Drivers from Other Sites. There is no Sr 8.

## Tests

`test/performance-marks-report.test.mjs` (rules), `test/performance-marks-screen.test.mjs` (screen), and the Dashboard and report-list tests that name every report.
