// HR Pulse's salary increment arrears for Salary Processing (owner, 9 Dec 2026). Rules: shared/salary-hr-increments.mjs.
// HR Pulse's side: caliber-hr server/salary-increments.mjs (misIncrementArrears).
//
// arrears(month): the month's arrears by employee number (read at most once a minute a month); null where HR Pulse is not
// connected. Nothing is written back: HR Pulse's increment is already approved, the arrear is only paid here.
import {incrementArrearsByNumber} from '../../shared/salary-hr-increments.mjs';

const fail = (status, message) => Object.assign(new Error(message), {status});

// hr: the HR Pulse connection (server/services/hr-employee-sync.mjs): configured(), incrementArrears(month).
export function createSalaryHrIncrements({hr = null, now = () => Date.now(), cacheMs = 60_000} = {}) {
  const cache = new Map();
  const connected = () => Boolean(hr?.configured?.());
  async function arrears(month) {
    if (!connected()) return null;
    const hit = cache.get(month);
    if (hit && now() - hit.at < cacheMs) return hit.promise;
    const promise = hr.incrementArrears(month).then(incrementArrearsByNumber);
    cache.set(month, {at: now(), promise});
    promise.catch(() => cache.delete(month));
    try { return await promise; } catch (error) { throw fail(502, error?.message || 'HR Pulse did not answer.'); }
  }
  return {arrears};
}
