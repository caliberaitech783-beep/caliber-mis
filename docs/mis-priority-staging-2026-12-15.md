# MIS save priority and isolated staging results

15 December 2026 · Local only

The Azure staging slot was stopped when inspected. Its hosting plan and database setting match production. No Azure app was started, changed or deployed. Two disposable PostgreSQL databases on loopback were used for the HTTP comparison. Neither the tests nor this report contain production data.

## Real card-save route

Each database ran 21 independent single-card scan entries using the Express auto-save handler, a 10-connection PostgreSQL pool, 25 concurrent background SQL sleeps per save and a simulated 130 ms archive callback. The first card warmed the environment. Each variant had 20 timed saves. Both used local fixtures for authorization, scan data and breakdown hours.

| HTTP measurement | Previous scheduling and inline archive wait | Priority scheduling and queued archive |
|---|---:|---:|
| Median | 453 ms | 188 ms |
| 95th percentile | 475 ms | 207 ms |

The test checked that each variant wrote 21 log books. The optimized run also checked that all 21 archive jobs completed and the queue emptied, by advancing the job due times and running the worker. The improvement combines prioritization with moving the archive wait off the request. This deliberately stressed last-card scenario does not predict the same improvement for every card. It excludes browser rendering, live OCR, live cloud file transfers, external network latency and the time until an archive becomes available.

## Mixed PostgreSQL load

Five bursts ran against a 10-connection pool. These requests used simulated database work and real checkouts, with no production traffic. Results cover the pool scheduler separately from the HTTP fixture.

| Priority | Requests | Previous p95 | New p95 |
|---|---:|---:|---:|
| Highest · saves and corrections | 40 | 168 ms | 49 ms |
| High · batch operations | 30 | 152 ms | 79 ms |
| Normal · reports and dashboard reads | 60 | 150 ms | 110 ms |
| Background · simulated document work | 100 | 97 ms | 303 ms |

All 230 operations completed per variant. Background waiting increased by design. These figures measure simulated work and do not time an actual PDF export, backup or correction.

## Operating rules

- The queue schedules new database checkouts within each server process. Existing statements and transactions run to completion. It does not prioritize CPU, disk or network transfers and does not coordinate separate Azure processes.
- With a pool of ten, new highest-priority work can use all ten slots. Batch actions initially use up to nine, normal reads eight and background jobs three, measured against total active checkouts. Reservations relax after 250 ms. After 1.5 seconds older requests can move ahead of newer high-priority requests. The queue times out using the configured connection timeout. The database driver still enforces its own connection timeout.
- The queue captures the request context before it waits. Diagnostics include checkouts waiting in the scheduler and per-tier counts, longest wait and timeout totals. MIS_WORK_PRIORITY=off at process startup bypasses the priority scheduler.
- Save & Next and automatic posting request deferred archiving. The archive intent and card commit together when archiving is configured. The worker checks readiness, retries failures and protects newer generations. A successful save confirms the database commit. It does not certify that archival storage has finished. Legacy callers retain their immediate archive path. The scheduler switch does not disable deferred archiving.
- To repeat locally, run the priority tests with LOAD_TEST_DATABASE_URL set to a dedicated disposable local PostgreSQL database. The HTTP test requires two empty databases named mis_priority_test and mis_priority_test_after and MIS_LOCAL_PRIORITY_URL pointing to the first at 127.0.0.1. Run node --test --test-concurrency=1 test/mis-local-save-load.test.mjs test/mis-priority.test.mjs. Use fresh disposable databases for each new run.

No production deployment is authorized by these test results.
