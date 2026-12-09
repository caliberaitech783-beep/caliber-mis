// HR Pulse's salary increment arrears for Salary Processing (owner, 9 Dec 2026). Rules: shared/salary-hr-increments.mjs.
// HR Pulse's side: caliber-hr server/salary-increments.mjs (misIncrementArrears).
//
// arrears(month): the month's arrears by employee number (read at most once a minute a month); null where HR Pulse is not
// connected. claim / release: the arrears a saved sheet pays are taken in HR Pulse (paid once: HR Pulse's payroll then leaves
// them out, and an arrear an HR Pulse payslip already paid is refused here); a deleted sheet gives them back.
import {incrementArrearsByNumber} from '../../shared/salary-hr-increments.mjs';

const fail = (status, message) => Object.assign(new Error(message), {status});

// hr: the HR Pulse connection (server/services/hr-employee-sync.mjs): configured(), incrementArrears(month), claimIncrementArrears(body).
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
  // ref: the sheet's place (site, month, scheme), the same for every save and re-run of it.
  const claim = ({ref, month, ids}) => { cache.delete(month); return hr.claimIncrementArrears({action: 'claim', calcNo: ref, month, ids}); };
  // release: {ids} frees those lines, {keep} every line of the sheet but those.
  const release = ({ref, month, ids, keep}) => { cache.delete(month); return hr.claimIncrementArrears({action: 'release', calcNo: ref, month, ...(ids ? {ids} : {keep: keep || []})}); };
  return {arrears, claim, release, connected};
}
