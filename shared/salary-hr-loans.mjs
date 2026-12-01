// HR Pulse's loans and salary advances in Pulse-II's Salary Processing (owner, 1 Dec 2026: "add loan deduction to Pulse-II
// salary processing"). HR Pulse keeps the loans (caliber-hr Payroll Management › Loan and Advances, server/mis-loan-dues.mjs).
// The owner chose:
//  - a person with a loan in HR Pulse has the Salary advance and Loan advance of the month filled from HR Pulse, read only
//    here (people without one keep typing them as before);
//  - the full due every month: Pulse-II never skips or reduces it (changes are made in HR Pulse, e.g. Change EMI);
//  - HR Pulse counts it recovered when the Director approves the salary (a held salary when it is released from the hold
//    salary ledger); opening the approved sheet again takes it back until it is approved again.
// Pure rules; the HR Pulse calls and the queue are server/routes/salary-hr-loans.mjs.

export const HR_LOANS_LABEL = 'HR Pulse › Loan and Advances';

const text = value => String(value ?? '').trim();
const number = value => text(value).toUpperCase().replace(/^(CMPL|CMLL)/, '').replace(/^0+/, '');

/**
 * The month's dues by employee number, from HR Pulse's loan-dues answer ({people:[{number,lines:[{loanId,type,amount}]}]}).
 * Each loan is rounded to whole rupees, as the sheet pays; a loan that rounds to nothing is left out.
 */
export function duesByNumber(body) {
  const dues = new Map();
  for (const person of Array.isArray(body?.people) ? body.people : []) {
    const key = number(person?.number);
    if (!key) continue;
    const lines = (Array.isArray(person.lines) ? person.lines : [])
      .map(line => ({loanId: text(line?.loanId), type: text(line?.type), purpose: text(line?.purpose).slice(0, 80), amount: Math.round(Number(line?.amount) || 0)}))
      .filter(line => line.loanId && line.amount > 0);
    if (!lines.length) continue;
    const sum = kind => lines.filter(line => (line.type === 'Salary Advance') === kind).reduce((total, line) => total + line.amount, 0);
    dues.set(key, {salaryAdvance: sum(true), loanAdvance: sum(false), lines});
  }
  return dues;
}

/** A person's entries of the month with HR Pulse's dues in place of the typed Salary advance and Loan advance. */
export function withHrLoans(adjust = {}, due = null) {
  if (!due) return adjust;
  return {...adjust, salaryAdvance: due.salaryAdvance, loanAdvance: due.loanAdvance, hrLoans: due.lines,
    typedAdvance: Number(adjust.salaryAdvance || 0) + Number(adjust.loanAdvance || 0)};
}

/** The loan lines a saved sheet deducted, for HR Pulse: every person's, except the numbers in `skip` (salaries on hold). */
export function recoveryLines(lines = [], {skip = new Set()} = {}) {
  const out = [];
  for (const line of lines || []) {
    if (skip.has(String(line?.number))) continue;
    for (const loan of Array.isArray(line?.hrLoans) ? line.hrLoans : [])
      if (loan?.loanId && Number(loan.amount) > 0) out.push({number: String(line.number), loanId: loan.loanId, amount: Number(loan.amount)});
  }
  return out;
}

/** Office HR typing a salary advance or loan advance for a person whose dues come from HR Pulse: the refusal, or ''. */
export function typedAdvanceRefusal(entry = {}, due = null, name = '') {
  if (!due || !(Number(entry.salaryAdvance) > 0 || Number(entry.loanAdvance) > 0)) return '';
  const rupees = value => '₹' + Math.round(Number(value) || 0).toLocaleString('en-IN');
  return `${name || 'This employee'} has a loan in ${HR_LOANS_LABEL}: this month's salary advance ${rupees(due.salaryAdvance)} and loan advance ${rupees(due.loanAdvance)} come from there. Leave the two boxes at 0; change the loan in HR Pulse.`;
}
