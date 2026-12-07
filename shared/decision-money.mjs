// The tentative profit or loss of a decision that changes pay, written beside the decision (owner, 7 Dec 2026: "everybody
// will see the loss or profit on their screen ... the person who is taking the decision should know whether it to take the
// decision or not ... they have been put to a scheme, and that scheme you can check and calculate a tentative ... profit or
// loss"). One day is the person's own per-day rate of the month from the salary master (HPC: the wage rate of the skill;
// Non-HPC and Site Staff: fixed salary ÷ the month's days). PF, OT, ex-gratia and deductions are never counted, so every
// figure is called tentative.
export const moneyRupees=amount=>'₹'+Math.round(Number(amount)||0).toLocaleString('en-IN');
const many=(count,one,more=one+'s')=>`${count} ${count===1?one:more}`;

// A public holiday added (a loss) or removed (a profit). It is an upper figure: who is paid depends on the days around the
// holiday, and a holiday worked is paid once more as ex-gratia. money: {people, amount, unknown, siteStaff} or null.
export function holidayMoneyWords(action,money){
 if(!money||(!money.people&&!money.unknown))return '';
 const remove=action==='remove';
 return [`Tentative ${remove?'profit':'loss'} to the company, at most ${moneyRupees(money.amount)}: one day's pay of ${many(money.people,'person','people')} at ${remove?'the site':'these sites'}`,
  ...(money.siteStaff?[`${many(money.siteStaff,'Site Staff person','Site Staff people')} get no public holiday, not counted`]:[]),
  ...(money.unknown?[`${many(money.unknown,'person','people')} with no salary line, not counted`]:[])].join(' · ');
}
export const HOLIDAY_MONEY_NOTE='An upper figure: a person absent on the days around the holiday is not paid for it, and a holiday worked is paid once more as ex-gratia. PF is not counted.';

// The No-PH list and the Mess exemption list. money: {added:{people,amount,unknown}, removed:{…}} or null.
//  no-ph        added: no holiday pay any more (a profit, per public holiday); removed: holiday pay again (a loss).
//  mess-exempt  added: no mess deducted any more (a loss, per month); removed: mess deducted again (a profit).
export function payListMoneyWords(kind,money){
 if(!money)return '';
 const noPh=kind==='no-ph',side=(part,gain,what)=>part?.people?[`tentative ${gain?'profit':'loss'} ${moneyRupees(part.amount)} (${what}: ${part.people})`]:[];
 const parts=[...side(money.added,noPh,'added'),...side(money.removed,!noPh,'removed')];
 const unknown=(money.added?.unknown||0)+(money.removed?.unknown||0);
 if(!parts.length&&!unknown)return '';
 return [(noPh?'For each public holiday':'For each month')+(parts.length?': '+parts.join(' · '):''),...(unknown?[`${many(unknown,'person','people')} with no ${noPh?'salary line':'mess amount on the salary master'}, not counted`]:[])].join(' · ');
}
export const PAY_LIST_MONEY_NOTE={'no-ph':'One day\'s pay of each person, at most: a holiday is paid only when the person was present the day before or after. PF is not counted.',
 'mess-exempt':'The mess of a full month from the salary master (a per-day mess for every day of the month), at most.'};

// One day of one person made Absent (a profit), or a single punch made Present (a loss).
export const dayMoneyWords=(gain,rate,days=1)=>rate>0?`Tentative ${gain?'profit':'loss'} to the company: ${moneyRupees(rate*days)} for ${many(days,'day')}`:'';
