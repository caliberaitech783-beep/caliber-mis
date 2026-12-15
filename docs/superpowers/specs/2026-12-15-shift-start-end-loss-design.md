# Shift Loss & Tipper Match — design (15 December 2026)

Dashboard Sr 12 · report id `shift-edge` · Trips & Productivity. Rules `shared/shift-edge-report.mjs`, screen `src/shift-edge-report.jsx`.

## What the owner asked

On the Shift Chart (Sr 7) of Dhoptala OC (2nd), 04-12-26, Shift A, 15 December 2026:

- "the last loading time of some of the machines is 12:40, some is 12:39, some is 12:30, and their shift closing time is 1 p.m. So this shows that the machines operators are not working in efficiency."
- "from date to date ... first loading time, last loading time, and the start of the loading time versus the start of the shift time ... 5 a.m. is the start time, and the operator starts at 5:20. So he has been inefficient by 20 minutes at the start, and if he stops at 12:40, he is inefficient at the end by 20 minutes."
- "in some cases the shift timing can be 4 to 12. So in that 4 to 12, if he is doing at 11:30, then he is inefficient by 30 minutes."
- "Early start and [early stop] for each machine should show and also shift wise, operator wise, ranking also should come."
- He sent the Tipper Match Report proposal (proposed elsewhere for Sr 8), then a corrected copy: "I have made some corrections. Please rediscuss this file along with the old one."
- "Make this complete one in fresh called serial number 12, and after that, if required, we will merge this with another serial number." · "yes go ahead and build it in serial number 12" · "Once it is made, merge it and make it live."

The first build of the day (shift start and end only) was never released; this design replaces it.

## The whole shift of a machine

Per loading machine, per shift (the machine shifts of Loading Equipment-wise Report (Chart)). Breakdown in Pulse and approved exception time are taken out of everything first; a minute in both is breakdown. Every minute is then in one line, and the lines add up to the shift:

| Line | Rule | Side |
|---|---|---|
| Loading | Gaps between two loadings of up to 5 minutes. | |
| Late start | Shift start to first loading. An early start is shown and takes nothing off. | Machine-side |
| Early stop · no tipper due | Last loading to the first tipper due back (among the tippers not loaded again in the shift). | Short of tippers |
| Early stop · tipper due | From that time to the shift end. Whole early stop when no tipper time is known. | Machine-side |
| Idle · short of tippers | An idle stop (gap above 5 minutes) before the first tipper due. | Short of tippers |
| Idle · tipper due, not loaded | The idle stop after that time. | Machine-side |
| Idle · tipper time not known | An idle stop with no unloading to go by. | Neither |
| Idle · common stop | Idle minutes inside a stop most machines of the shift stood in together (Shift Chart's rule). | Neither |
| Breakdown, Exception time | Pulse breakdown; approved exception time. | |

A tipper is due at its unloading + usual return + 5 minutes (`RETURN_ALLOWANCE`). Usual return: the median unloading-to-next-loading time of the machine's tippers in the shift; of the whole shift with fewer than 3. For an idle stop the tippers looked at are those loaded when the stop ended or within three hours after it that had unloaded before it ended.

"Due" is not "present": the cards do not say a tipper stood at the machine. The screen says so.

## Tipper match (the corrected proposal)

| Figure | Rule |
|---|---|
| Loading interval | Median gap between two loadings when the machine was not idle; of the whole shift with fewer than 3 such gaps. |
| Fastest-quarter return | The return time a quarter of the machine's tipper returns in the shift were as quick as or quicker than; of the whole shift with fewer than 3 (owner, 16 Dec 2026: "Use the fastest quarter of returns for the match factor"). |
| Tipper cycle | Median loading-to-unloading + fastest-quarter return. |
| Tippers attached | Sum over its tippers of (timed loadings here ÷ the card's timed loadings in the shift) × (part of the machine's loading time the tipper was on the round). |
| Match factor | Tippers attached × loading interval ÷ tipper cycle. Matched 0.95 to 1.10; amber to 0.85 / 1.25; red outside. |
| Tippers needed | Tipper cycle ÷ loading interval, rounded. |
| Tipper queue | Per trip, the wait above usual return + 5, only while the machine went on loading others. |
| Waiting for machine in BD | The part of that wait inside a breakdown of the machine. |
| Tipper move | One tipper from a machine above 1.10 to one below 0.95 of the same shift, when it brings both nearer to 1. To consider, not an order. |

No match factor with fewer than 10 timed loadings or while the VLB of the shift is open.

**Why the fastest quarter.** The usual return is a median of what happened, so where tippers queue it is itself long and "too many tippers" was under-reported. The owner was told and ruled on 16 December 2026 that the match factor takes the fastest quarter of the returns. A tipper is still due at the usual (median) return + 5, and the queue is still measured against it, so the queue reads low where tippers queue the whole shift. Where every trip queues about equally, even the fastest quarter holds some queue.

## The build's calls (not the owner's words)

`EDGE_ALLOWANCE` 10 (colour only), `MIN_RETURNS` 3, `MIN_RATE_MINUTES` 60, how a tipper counts as attached, the shift's figure for a machine with too few of its own, the late start machine-side whole, the order of the rankings (operators: average machine-side minutes per judged shift; machines and shifts: average minutes not loading), two operators on a machine both counted, lost trips for the two ends only, and when a move is suggested.

Not judged: a machine in BD or with no hours, no timed loading, more loadings without a time than with, a 12-hour Day / Night shift with no saved start.

## Screen

Step 1 sites · Step 2 date by shift (boxes: late start above 10, early stop above 10, on time, too few tippers, too many tippers) and the ranking with three buttons · Step 3 "Where the shift went" and "Tipper match" for every machine of the shift, with the move lines, or the shifts behind a ranking line · Step 4 the shift as one bar, every stop with its split, the machine's tippers, the Loading (Chart) time-line and every loading · Step 5 the trip card.

Worked out in the browser from the same download as Loading (Chart); a month of dates at most; no new route, table or setting.

## Not built

- The proposal's phase 2: queue beside the driver's delay in Sr 2, tipper moves in the Sr 7 AI commentary.
- Usual return per hour (a dump or haul change in the middle of a shift).
- Anything at Sr 8.
- No trial on live cards before release: the made-up cards of `test/shift-edge-report.test.mjs` only.
