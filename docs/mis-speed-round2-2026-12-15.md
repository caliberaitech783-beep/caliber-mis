# MIS speed comparison · second local round · 15 December 2026

The same local HTTP sequence ran three times per version with 40 cards, synthetic OCR and ten days of history. The original source tree matched b437b54a. Round 1 was the saved working copy before this follow-up. Round 2 is the final local change. No deployment or live-data writes were made.

## Results

Milliseconds are medians. Negative percentages mean less time than Round 1, calculated before rounding. SQL and response size columns use original / Round 1 / Round 2. Bytes are serialized JSON sizes. Burst rows use the median of three within-burst p95 values and total statements per burst.

| Operation | Original ms | Round 1 ms | Round 2 ms | vs Round 1 | SQL statements | Response bytes |
|---|---:|---:|---:|---:|---:|---:|
| List | 244 | 204 | 185 | -9% | 3 / 3 / 3 | 45556 / 45556 / 45556 |
| Scan | 165 | 166 | 133 | -20% | 15 / 15 / 14 | 147371 / 147344 / 147372 |
| Open | 151 | 138 | 90 | -35% | 29 / 25 / 21 | 20872 / 20872 / 17456 |
| Report | 15 | 16 | 17 | 5% | 6 / 6 / 6 | 20872 / 20872 / 17456 |
| Save | 176 | 166 | 193 | 17% | 48 / 43 / 43 | 1914 / 1933 / 1933 |
| Retry | 45 | 40 | 50 | 25% | 16 / 13 / 13 | 1799 / 1818 / 1818 |
| Refresh | 156 | 60 | 65 | 9% | 15 / 5 / 5 | 149153 / 16952 / 16952 |
| Close | 353 | 231 | 280 | 21% | 68 / 49 / 49 | 177413 / 139 / 139 |
| Report x10 | 276 | 200 | 220 | 10% | 79 / 67 / 46 | — |
| Report x25 | 420 | 372 | 365 | -2% | 150 / 150 / 100 | — |
| Report x50 | 848 | 741 | 739 | 0% | 300 / 300 / 200 | — |
| Correction | 42 | 40 | 47 | 16% | 13 / 13 / 12 | 2140 / 2140 / 2140 |
| Reopen | 128 | 125 | 141 | 13% | 37 / 37 / 36 | 178221 / 178221 / 109811 |

## How to interpret the measurements

- The fixture performs normal log book initialization before timing the first click in all three versions. Round 2 also runs the new batch schema startup hook. This moves work to process startup. It does not eliminate the startup cost. Earlier results in the first report included initialization during the first request, so use only the rows above for direct comparisons.
- Open means the first vehicle log book board read. Report is the subsequent report read with a warm board. The report bursts use simultaneous calls under one login after closure. These are not independent users. The reader uses PGlite with serialized checkouts, without real network, browser rendering, external services, gateway or physical scanners.
- The save posts one card. Refresh is the follow-up read. They do not measure a complete interactive Save & Next click. Close measures committed confirmation in both optimized versions and a full response in the original. A full report can still load separately. Correction changes a saved card in a closed batch. Reopen follows that correction and verifies its cards and audit against the full response.
- The original test fixture logged a retention cleanup callback against a disposed in-memory database between rounds. All timed calls returned HTTP 200. Both optimized copies stop that timer at teardown.
- The first experimental duplicate lookup was discarded. The final implementation probes for earlier matching hashes, applies all normal visibility and deletion checks when a match is possible, and skips fetching duplicate details only when the query confirms none exist. Closed batches skip waiting scans. The batch UI omits redundant new-card audit payloads while retaining before/after comparisons and the full default response. Database audit rows remain unchanged.
- Three rounds are insufficient for a statistically reliable production latency estimate or a 95th-percentile guarantee. This run tests local database work and API timing. Use a staging trial with real network conditions before relying on these figures.

## Reproduction

Use the same benchmark fixture on all three revisions. Set MIS_LOCAL_BENCH=1, BENCH_BOOT=1, BENCH_ROUNDS=3, and BENCH_DELTA=0 for original or 1 for either optimized version. Run `node test/speed-gate.test.mjs` in separate processes. Use the final JSON line from each run. Raw measurements are in the sibling mis-speed-results-1215 directory as original.json, first.json and final.json.

## Twelve consecutive corrections and reopens

A second workload used BENCH_CYCLES=12 and BENCH_ROUNDS=1 on each optimized revision. After the initial reopen, it repeated close, correction and reopen on the same 40-card batch. Each correction had a new request key. The fixture checked that each revision advanced once, that all 40 records came back, and that the reopened board contained the corrected reading. Times below are milliseconds.

| Action | Round 1 median | Round 2 median | Round 1 range | Round 2 range |
|---|---:|---:|---:|---:|
| Repeat close | 114 | 116 | 109–193 | 104–130 |
| Repeat correction | 41 | 40 | 37–62 | 36–47 |
| Repeat reopen | 156 | 145 | 140–202 | 139–170 |

The board now refreshes only the picker after a successful reopen, since the POST already returns the full board. This avoids a second immediate GET. The next visible polling tick still verifies the state. The numbers above time the API call alone and exclude that browser-side saving.

The local production build passed. The regression run passed 186 tests with no skips. The picker suite passed seven tests, including the new check on reopening. The runs overlap. No production deployment was performed.
