# Kept report pieces survive HR edits (masters key from the fields the reports read)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a kept OT, register, view or HR-feed piece is thrown away only when a master field the reports read changes, not on every HR edit.

**Architecture:** `createKeptMasters` (server/routes/manpower-report-api.mjs) keeps the master text until the row mark changes. Today it then re-reads the whole text (3–10 s on live) and keys every piece on a hash of all of it. The fix:
- When the mark moves, ask Postgres for a hash of each list, built from only the fields the build reads, the row ids and their order. Shift Master is hashed whole.
- If the hashes are unchanged, keep the text and the key (and skip the re-read).
- If they changed, read the text again, and make the key from the hashes.

**Tech Stack:** Node ESM, PostgreSQL (jsonb_each, md5), node:test, embedded Postgres via `.local/run-pg-test.mjs`.

**Spec:** docs/superpowers/specs/2026-12-03-4am-report-prebuild-design.md: §8.3 (marks per list; fast-changing lists must not throw away pieces) and §5 (never an old figure for a changed mine-day).

## Why now (live, 4 Dec 2026, after Stage 2 went live at 15:55 IST)

- `performance.prebuild.kept`:
  - families keyed with the masters were almost never found: `ot` asked 176, found 0; `attendance-day` asked 90, found 0;
  - `ot-cards`, whose key has no masters, was found 397 of 495 times.
- Cause: server/services/hr-employee-minute-copy.mjs copies HR Pulse's changes every minute.
  - Every copied person gets `hrCopiedAt` and `employeeMasterRevision+1`, so any HR edit changes the whole-text hash.
  - Any HR edit also makes the next report read spend 3–10 s reading the masters again (`otReads` `masters` step 3,443 ms and 10,555 ms).

## Global Constraints

- **No figure changes.** The build input stays the master text as read. Only the key and the re-read decision change.
- **When a narrowed key is unchanged, the old text may be reused.** That is safe because the build reads only the listed fields, line ids and line order, as traced through the 43 files on 4 Dec 2026:
  - employees: `identityIndex` in server/rules/manpower-report.mjs, and shared/employee-identity.mjs;
  - assets: manpower-report.mjs, shared/equipment-door.mjs, shared/equipment-kind.mjs, shared/surface-miner-hmr.mjs, and `fleetAssetKind` / `assetIdentity` in server/rules/fleet-reconciliation.mjs;
  - shifts: read whole.
- **Employee fields:** caliberId, employeeId, caliberCode, empId, employeeCode, idNo, erpEmployeeCode, empCode, code, name, employee, login, currentDesignationName, designationName, designation.
  - The line's list (sourceMaster) comes from master_name.
- **Equipment fields:** door, doorNo, lmvDoor, reg, registration, registrationNumber, chassisNo, chassis, manufacturerSerialNo, engineNo, equipmentName, equipment, name, model, modelNo, modelName, itemName, group, equipmentGroup, category, equipmentCategory, kind, lmv, make, makeName, currentLocation, site, location, sourceMissing.
- **Database without the hash query** (test fakes): the key stays fingerprint(mastersJson), as before.
- No new /api routes. Commits end with the Co-Authored-By line; the PR body ends with the Claude Code line.

## Review Focus

1. A field the build reads but the lists leave out: a change in it would keep an old piece. The equivalence test (Task 3) scrambles every field outside the lists and expects identical answers.
2. Line order and existence: insert, delete, the id order across lists, and a line moved between employee lists must each change the key.
3. Snapshot: the hash is asked inside the read's own snapshot, like the mark.
4. The hash query's cost on 21,000 employees runs once per mark change. Measure it on the local database.
5. A key unchanged after a mark change must hand back the held text, the held shifts and the held key.

---

### Task 1: The narrowed list hashes

**Files:**
- Modify: server/routes/manpower-report-api.mjs (next to MASTERS_MARK_SQL)
- Test: test/manpower-report-postgres.test.mjs

**Interfaces:**
- Produces:
  - `export const REPORT_EMPLOYEE_FIELDS`, `REPORT_ASSET_FIELDS` (string arrays, values above)
  - `export const MASTERS_KEY_SQL`, params `[MASTER_NAMES, REPORT_ASSET_FIELDS, REPORT_EMPLOYEE_FIELDS]`, rows `{master_name, hash}`, one per list present, ordered by master_name.

- [ ] Write the failing database test: "the masters key moves only with the fields the reports read, the lines and their order".
  - Same hashes after:
    - HR's copy marks (`hrCopiedAt`, `employeeMasterRevision`), `hrContact`, an employee's `site`, `passwordHash` on a Users line;
    - an equipment field outside the list (`pulseSyncedAt`);
    - a row in a list the reports do not read.
  - New hashes after:
    - an employee's name, designation or caliberId;
    - an equipment door or category;
    - any Shift Master field;
    - an insert or a delete;
    - a line moved from ERP Employee master to Employee master.
- [ ] Run `node .local/run-pg-test.mjs test/manpower-report-postgres.test.mjs`. Expected: FAIL (MASTERS_KEY_SQL undefined).
- [ ] Implement MASTERS_KEY_SQL. Each line is `id:` followed by the canonical jsonb text of the listed fields (Shift Master: the whole record_data), joined in id order with md5 per master_name.
- [ ] Run again. Expected: PASS. Time the query on 21,000 generated employee lines and note the figure in the ledger.
- [ ] Commit.

### Task 2: createKeptMasters uses the hashes

**Files:**
- Modify: server/routes/manpower-report-api.mjs (createKeptMasters)
- Test: test/manpower-report.test.mjs, test/manpower-report-postgres.test.mjs

**Interfaces:**
- Produces: `createKeptMasters({read, keySql=true})`, which returns `async client => {shifts, mastersJson, mastersKey, kept, changed}`.
  - `changed`: the list names whose hash moved, `[]` when kept.
- Also produces a `.stats()` on the returned function: `{marks, sameKey, reads, lastChange:{at, lists}|null}`.

- [ ] Write failing unit tests:
  - When the mark moves and the hashes are the same: `kept:true`, the text is not read, and the held text, shifts and key come back. `stats().sameKey` is 1.
  - When the hashes move: the text is read, the key changes, and `changed` names the list.
  - When the database gives no hashes: the key is fingerprint(mastersJson), as before.
- [ ] Extend the database test: an `hrCopiedAt` edit keeps `kept:true` with the same `mastersKey`; a name edit gives `kept:false` with a new key.
- [ ] Implement, run both test files, and commit.

### Task 3: The lists cover what the build reads

**Files:**
- Test: test/manpower-report.test.mjs

- [ ] Write the test "a master field outside the report lists changes no answer":
  - Build OT, the attendance register and the Shift-wise view from the fixtures twice: once as they are, once with every field outside REPORT_EMPLOYEE_FIELDS / REPORT_ASSET_FIELDS changed or removed (ids, order and lists kept).
  - Expect equal answers.
- [ ] Mutation check: remove `designation` from REPORT_EMPLOYEE_FIELDS and scramble it as an unlisted field. The test must fail. Then restore.
- [ ] Commit.

### Task 4: The health page names the changes

**Files:**
- Modify: server/routes/manpower-report-api.mjs (return `kept:{flush, stats, masters}`), server/services/report-prebuild.mjs (stats `masters`), server/services/report-kept.mjs (stats `lastError`)
- Test: test/report-prebuild.test.mjs, test/report-kept.test.mjs

- [ ] Failing tests:
  - `run.stats().masters` shows the masters stats.
  - A failed kept write shows `lastError` as its code or first 120 characters.
- [ ] Implement, run the related files, and commit.

### Task 5: Whole check and PR

- Full suite with a database, then a whole-branch review by a fresh reviewer.
- PR, the owner's yes by number, release.
- Read `performance.prebuild.kept`: found should climb for `ot`, `attendance-week`, `attendance-day`. Also read `masters` (sameKey against reads).
