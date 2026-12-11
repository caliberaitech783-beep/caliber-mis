# Scan startup reliability — 11 December 2026

Production startup logs showed PostgreSQL deadlocks (`40P01`) in
`bulkScanning.start()` at 09:48 and 09:49 UTC. Startup retried after 30 seconds,
while Azure had already accepted the HTTP listener as ready. Requests during
this interval could fail with “Database security is initializing.” A health
query also marked the database ready without proving initialization completed.

Log-book, row-security and scan schemas now use separate fingerprints in
`app_metadata`, with the shared transactional migration lock and a two-second
lock timeout. Unchanged restarts skip DDL. Changed schemas and their fingerprints
commit together; a blocked or failed migration rolls back. Site policies and the
restricted-role requirement remain enforced.

The HTTP listener starts only after database initialization, site security and
scan services complete. A connection probe cannot declare startup ready. Azure
therefore cannot accept a partially initialized replacement merely because it
answered an HTTP request. Startup verification waits up to two minutes for this
complete initialization, using an isolated local database.

The scan screen retries temporary GET failures with bounded backoff. It never
replays writes through this retry helper. Until a full entry read succeeds,
background recovery requests full details rather than accepting a progress-only
snapshot as the entry. Refreshing the entry list does not block opening a card.

Regression checks: `test/schema-migration.test.mjs`, `test/row-security.test.mjs`,
`test/scan-startup-recovery.test.mjs`, scan refresh, bulk scanning and log-book
tests. A disposable PostgreSQL check also verified concurrent startup, rollback
on busy-table locks, and fresh startup/restart with a restricted role and RLS.

This fixes the observed startup failure. A database outage or a future schema
change can still delay availability; readiness must remain closed in that case,
and the browser retries reads without weakening access or save validation.
