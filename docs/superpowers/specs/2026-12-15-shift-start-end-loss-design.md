# Shift Start & End Loss — design (15 December 2026)

Dashboard Sr 12 · report id `shift-edge` · Trips & Productivity.

## What the owner asked

On the Shift Chart (Sr 7) of Dhoptala OC (2nd), 04-12-26, Shift A, 15 December 2026:

- "the last loading time of some of the machines is 12:40, some is 12:39, some is 12:30, and their shift closing time is 1 p.m. So this shows that the machines operators are not working in efficiency."
- "from date to date ... first loading time, last loading time, and the start of the loading time versus the start of the shift time ... 5 a.m. is the start time, and the operator starts at 5:20. So he has been inefficient by 20 minutes at the start, and if he stops at 12:40, he is inefficient at the end by 20 minutes."
- "in some cases the shift timing can be 4 to 12. So in that 4 to 12, if he is doing at 11:30, then he is inefficient by 30 minutes."
- "Early start and [early stop] for each machine should show and also shift wise, operator wise, ranking also should come."
- Sent the Tipper Match Report proposal (another session's PDF, proposed for Sr 8) and said: "read the PDF, make an in-depth report in serial number 12 or whichever is the serial number left on the dashboard". Read as: build this report, at Sr 12, using that proposal's rule for a tipper due back.

He was sent a four-page English and Hindi proposal the same day and did not rule on its open points.

## What is measured

Per loading machine, per shift (the machine shifts of Loading Equipment-wise Report (Chart)):

| Figure | Rule |
|---|---|
| Shift timing | The Shift Master start saved on the cards of the shift and their shift hours (`axis` of `machineShifts`); without one, 05:00 / 13:00 / 21:00. |
| Late start | First timed loading − shift start. |
| Early start | Shift start − first loading, when the first loading is before the shift. Shown; takes nothing off. |
| Early stop | Shift end − last timed loading. |
| Lost minutes | Late start + early stop, after breakdown in Pulse and approved exception time inside them are taken out (a minute in both once, as breakdown). |
| No tipper due | The part of the early stop before the first tipper was due back (below). |
| Counted minutes | Lost minutes − no tipper due. The rankings use this. |
| Lost trips (about) | Lost minutes × the machine's own trips per hour between its first and last loading. |

## The tipper due back (from the Tipper Match proposal, rule 3)

After the last loading, a tipper this machine loaded and that was not loaded again in the shift is due back at its unloading + usual return + 5 minutes. The usual return is the median unloading-to-loading time of the tippers the machine loaded in the shift (of the whole shift when the machine has fewer than 3). The earliest such time after the last loading splits the early stop: before it nobody could be loaded ("no tipper due"); after it the minutes are counted.

What the cards cannot say, and the screen says so:

- At the shift start no tipper has an unloading yet, so the late start is not split.
- After a tipper was due back, the cards do not say whether it came. The minutes are counted, though the tipper too may have stopped.

## The build's calls (not the owner's words)

Each is one constant or one function in `shared/shift-edge-report.mjs` and one line in the notes on the screen.

- `EDGE_ALLOWANCE` 10 minutes: only the colour (green on time, orange up to 10, red above) and the "above 10 min" counts. The full minutes are always shown and added. Performers · Marks out of 100 keeps its own 45 minutes.
- `RETURN_ALLOWANCE` 5 minutes, `MIN_RETURNS` 3, `MIN_RATE_MINUTES` 60.
- Rankings: highest average of counted minutes per judged shift first, then most counted minutes.
- A shift with two operators on the machine counts to both: the cards hold a handover HMR, not a handover time.
- Not judged: machine in BD or with no hours, no timed loading, more loadings without a time than with, no saved shift start on a 12-hour Day / Night shift.

## Screen

Step 1 sites · Step 2 date by shift (boxes: late start above 10, early stop above 10, on time) and the ranking of the dates with three buttons (operator-wise, machine-wise, shift-wise) · Step 3 every machine of the shift pressed, or the shifts behind the ranking line pressed · Step 4 the machine's time-line and every loading · Step 5 the trip card.

Worked out in the browser from the same download as Loading (Chart); a month of dates at most; no new route, table or setting.

## Not built

- A split of the late start (needs a time the tipper reached the face, which no card holds).
- Late start and early stop in the Sr 7 AI commentary.
- The Tipper Match Report itself (match factor, tipper queue, tipper moves): a separate proposal, for Sr 8.
- No trial on live figures before release: the made-up cards of `test/shift-edge-report.test.mjs` only.
