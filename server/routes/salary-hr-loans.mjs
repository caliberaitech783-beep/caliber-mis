// HR Pulse's loans in Salary Processing (owner, 1 Dec 2026): the month's dues read from HR Pulse, and what approved salaries
// deducted told back to it. Rules: shared/salary-hr-loans.mjs. HR Pulse's side: caliber-hr server/mis-loan-dues.mjs.
//
// dues(month): the dues by employee number (read at most once a minute a month); null where HR Pulse is not connected.
// queue(db,{run,calcNo,site,month,action,lines}): written in the approval's own transaction (approve, ledger release,
//   reopen), then sent by sendDue: right away, and every two minutes while a line waits (HR Pulse may be down). The lines
//   of one salary run go in the order they were queued, so a reopen's withdraw never overtakes the record before it.
//   HR Pulse takes a record twice as "already", so sending again is harmless.
import {duesByNumber} from '../../shared/salary-hr-loans.mjs';

export const SALARY_HR_LOANS_SCHEMA = `
 CREATE TABLE IF NOT EXISTS mis_salary_hr_loan_sync(id BIGSERIAL PRIMARY KEY,run TEXT NOT NULL,calc_no TEXT NOT NULL DEFAULT '',site TEXT NOT NULL DEFAULT '',
  month TEXT NOT NULL,action TEXT NOT NULL CHECK(action IN ('record','withdraw')),lines JSONB NOT NULL DEFAULT '[]'::jsonb,status TEXT NOT NULL DEFAULT 'due',
  attempts INTEGER NOT NULL DEFAULT 0,last_error TEXT NOT NULL DEFAULT '',result JSONB,queued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),done_at TIMESTAMPTZ);
 CREATE INDEX IF NOT EXISTS mis_salary_hr_loan_sync_due ON mis_salary_hr_loan_sync(id) WHERE status='due';`;

const fail = (status, message) => Object.assign(new Error(message), {status});

// hr: the HR Pulse connection (server/services/hr-employee-sync.mjs): configured(), loanDues(month), sendLoanRecoveries(body).
export function createSalaryHrLoans({pool, hr = null, now = () => Date.now(), live = true, cacheMs = 60_000}) {
  let schema = null, timer = null, sending = null;
  const ensure = () => schema ??= pool.query(SALARY_HR_LOANS_SCHEMA).catch(error => { schema = null; throw error; });
  const connected = () => Boolean(hr?.configured?.());
  const cache = new Map();
  async function dues(month) {
    if (!connected()) return null;
    const hit = cache.get(month);
    if (hit && now() - hit.at < cacheMs) return hit.promise;
    const promise = hr.loanDues(month).then(duesByNumber);
    cache.set(month, {at: now(), promise});
    promise.catch(() => cache.delete(month));
    try { return await promise; } catch (error) { throw fail(502, error?.message || 'HR Pulse did not answer.'); }
  }
  async function queue(db, {run, calcNo = '', site = '', month, action, lines = []}) {
    if (!connected() || (action === 'record' && !lines.length)) return;
    await db.query('INSERT INTO mis_salary_hr_loan_sync(run,calc_no,site,month,action,lines) VALUES($1,$2,$3,$4,$5,$6::jsonb)',
      [String(run), calcNo, site, month, action, JSON.stringify(lines)]);
  }
  async function send() {
    if (!connected()) return {sent: 0, failed: 0};
    await ensure();
    const {rows} = await pool.query("SELECT * FROM mis_salary_hr_loan_sync WHERE status='due' ORDER BY id LIMIT 50");
    const stopped = new Set();
    let sent = 0, failed = 0;
    for (const row of rows) {
      if (stopped.has(row.run)) continue;
      try {
        const result = await hr.sendLoanRecoveries({action: row.action, run: row.run, calcNo: row.calc_no, site: row.site, month: row.month, lines: row.lines || []});
        await pool.query("UPDATE mis_salary_hr_loan_sync SET status='done',attempts=attempts+1,result=$2::jsonb,done_at=NOW(),last_error='' WHERE id=$1", [row.id, JSON.stringify(result || {})]);
        sent++;
      } catch (error) {
        await pool.query('UPDATE mis_salary_hr_loan_sync SET attempts=attempts+1,last_error=$2 WHERE id=$1', [row.id, String(error?.message || error).slice(0, 300)]);
        stopped.add(row.run);
        failed++;
      }
    }
    return {sent, failed};
  }
  // One sending at a time; a call while one runs waits for it.
  const sendDue = () => sending ??= send().finally(() => { sending = null; });
  const tick = () => sendDue().catch(() => {});
  return {
    ensure, dues, queue, sendDue,
    /** Right after an approval's transaction: send what it queued, without making the Director wait. */
    kick() { if (connected()) setTimeout(() => void tick(), 0).unref?.(); },
    /** What still waits for HR Pulse (for the status page). */
    async waiting() { if (!connected()) return 0; await ensure(); return Number((await pool.query("SELECT count(*) n FROM mis_salary_hr_loan_sync WHERE status='due'")).rows[0].n); },
    start({everyMs = 120_000, firstMs = 60_000} = {}) { if (timer || !live || !connected()) return; setTimeout(() => void tick(), firstMs).unref?.(); timer = setInterval(() => void tick(), everyMs); timer.unref?.(); },
  };
}
