// The headcount stop of Salary Processing (owner, 30 Dec 2026: "now build the stop in Pulse-II salary processing").
// HR Pulse keeps Payroll Management › Salary Headcount Reconciliation (caliber-hr server/salary-reconciliation.mjs): last
// month's paid people are matched with this month's roster, the Site HR gives every difference a reason and the RHR of the
// region passes the site. Until the site is passed there, its salary sheet of the month cannot be saved here.
//  - Only the seven mines HR Pulse reconciles are stopped; an office or any other site is never stopped.
//  - A month before HR Pulse's first month is answered `needed: false` and is never stopped.
//  - The sheet can still be opened and read; only Save is refused.
// Pure rules; the HR Pulse read is server/routes/salary-hr-headcount.mjs.

export const HR_HEADCOUNT_LABEL = 'HR Pulse › Payroll Management › Salary Headcount Reconciliation';

// HR Pulse's site code of a site as it is written here; '' when HR Pulse does not reconcile it. Keep as caliber-hr hrSiteCode.
export function headcountSiteCode(site) {
  const name = String(site ?? '').trim().toLowerCase();
  if (!name) return '';
  if (name.includes('dudhichua')) return name.includes('east') ? 'NCL-DUDE' : 'NCL-DUDW';
  if (name.includes('jayant')) return 'NCL-JAYANT';
  if (name.includes('dhoptala')) return 'WCL-DHOPTALA';
  if (name.includes('gauri') || name.includes('gouri')) return 'WCL-GAURI';
  if (name.includes('majri')) return 'WCL-MAJRI';
  if (name.includes('sasti')) return 'WCL-SASTI';
  return '';
}

// The site's line of HR Pulse's answer ({month, sites: [{code, status, needed, passed, passedBy}]}), or null.
export function headcountLine(feed, site) {
  const code = headcountSiteCode(site);
  return code ? (Array.isArray(feed?.sites) ? feed.sites : []).find(one => one?.code === code) || null : null;
}

// Why the salary is stopped, or '' when it is not.
export function headcountStop(line, site, month) {
  if (!line || line.needed === false || line.passed) return '';
  const state = line.status === 'SENT' ? 'The Site HR has cleared it; it waits for the RHR to pass it.' : 'The Site HR has not cleared every difference yet.';
  return `The salary of ${site} for ${month} is stopped: its headcount is not reconciled in ${HR_HEADCOUNT_LABEL}. ${state}`;
}
