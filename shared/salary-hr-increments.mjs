// HR Pulse's salary increment arrears in Pulse-II's Salary Processing (owner, 9 Dec 2026). HR Pulse keeps the increments
// (caliber-hr Payroll Management › Salary Increment, server/salary-increments.mjs): Office HR → RHR → Director, and once the
// Director approves, the arrear of each line is due in its Arrear pay month. Pulse-II reads them at
// GET /api/integrations/mis/increment-arrears?month= and pays them in the sheet's Arrear column of that month.
//  - Matched by employee number (CMPL = CMLL = leading zeros), as the loans are.
//  - The arrear's EPF (12%, as HR Pulse works it out) goes with it, only where the person's master has PF (salaryLine).
//  - A person with an HR Pulse increment arrear in the month is paid that arrear in place of an arrear prepared here for
//    the same month, so one revision is never paid twice; the line names both.
// Pure rules; the HR Pulse read is server/routes/salary-hr-increments.mjs.

export const HR_INCREMENTS_LABEL = 'HR Pulse › Salary Increment';

const text = value => String(value ?? '').trim();
const number = value => text(value).toUpperCase().replace(/^(CMPL|CMLL)/, '').replace(/^0+/, '');
const rupees = value => Math.round((Number(value) || 0) * 100) / 100;

/**
 * The month's increment arrears by employee number, from HR Pulse's answer ({arrears:[{number,no,amount,pf,arrearFrom,effectiveMonth}]}).
 * One person may have more than one approved increment paid in the month: they are added.
 */
export function incrementArrearsByNumber(body) {
  const out = new Map();
  for (const row of Array.isArray(body?.arrears) ? body.arrears : []) {
    const key = number(row?.number), amount = rupees(row?.amount), id = text(row?.id).slice(0, 36);
    // Without its line id an arrear cannot be taken in HR Pulse, so it is not paid here (paid once).
    if (!key || !id || !(amount > 0)) continue;
    const line = {id, no: text(row.no).slice(0, 40), amount, pf: rupees(row.pf), arrearFrom: text(row.arrearFrom).slice(0, 10), effectiveMonth: text(row.effectiveMonth).slice(0, 7)};
    const had = out.get(key) || {amount: 0, pf: 0, lines: []};
    out.set(key, {amount: rupees(had.amount + line.amount), pf: rupees(had.pf + line.pf), lines: [...had.lines, line]});
  }
  return out;
}

/** A person's entries of the month with HR Pulse's increment arrear as the month's arrear. */
export function withHrIncrementArrear(adjust = {}, due = null) {
  if (!due) return adjust;
  const nos = due.lines.map(line => line.no).filter(Boolean).join(', ');
  const replaced = Number(adjust.arrear) > 0 ? `; arrear prepared here (${adjust.arrearMonths || 'earlier months'}) not paid` : '';
  return {...adjust, arrear: due.amount, arrearEpf: due.pf, arrearMonths: `${HR_INCREMENTS_LABEL} ${nos}${replaced}`.trim(), hrIncrements: due.lines};
}
