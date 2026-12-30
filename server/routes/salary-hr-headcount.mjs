// The headcount stop of Salary Processing (owner, 30 Dec 2026). Rules: shared/salary-hr-headcount.mjs.
// HR Pulse's side: caliber-hr server/salary-reconciliation.mjs (misSalaryReconciliation).
//
// status(site, month): the site's line of HR Pulse's answer for the month (read at most once in 20 seconds a month), or null
// where nothing is to be stopped: HR Pulse not connected, the stop switched off (SALARY_HEADCOUNT_STOP=off), or a site
// HR Pulse does not reconcile. It throws when HR Pulse cannot be read: the save then waits, as it does for the loans.
import {headcountLine, headcountSiteCode} from '../../shared/salary-hr-headcount.mjs';

const fail = (status, message) => Object.assign(new Error(message), {status});

// hr: the HR Pulse connection (server/services/hr-employee-sync.mjs): configured(), salaryReconciliation(month).
export function createSalaryHrHeadcount({hr = null, now = () => Date.now(), cacheMs = 20_000, enabled = () => String(process.env.SALARY_HEADCOUNT_STOP || '').trim().toLowerCase() !== 'off'} = {}) {
  const cache = new Map();
  const connected = () => Boolean(enabled() && hr?.configured?.());
  async function status(site, month) {
    if (!connected() || !headcountSiteCode(site)) return null;
    const hit = cache.get(month);
    let promise = hit && now() - hit.at < cacheMs ? hit.promise : null;
    if (!promise) {
      promise = hr.salaryReconciliation(month);
      cache.set(month, {at: now(), promise});
      promise.catch(() => cache.delete(month));
    }
    try { return headcountLine(await promise, site); } catch (error) { throw fail(502, error?.message || 'HR Pulse did not answer.'); }
  }
  return {status, connected};
}
