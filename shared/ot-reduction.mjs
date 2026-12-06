// Driver / operator OT days reduced by hand on the Final Attendance Roster, with the RHR's OTP (owner, 6 Dec 2026).
// Asked how, he chose: the RHR of the site's region gives the OTP; reduce only (never more OT than the trip card shifts
// give); per person and date.
//   The shifts of the trip cards still decide OT first (shared/final-roster.mjs otDaysOf, the 5 Dec 2026 hard rule). A
//   reduction only lowers one date's OT days to a number below what the shifts give (0 rejects the OT of that date).
//   Asking for the shifts' own number takes a live reduction back ("Back to the shifts").
//   An OTP goes to the RHR (Masters › Attendance Approval, Level 3) of the site: six digits, 10 minutes, single use,
//   five wrong tries. The person who asked or an RHR it went to enters it. Nothing changes before the OTP.
//   One live reduction per person and date; every earlier one is kept for audit. A reduction whose date now gives no
//   more OT than it says (a card changed since) changes nothing.
//   Refused on a roster locked for salary: a Director unlocks it with an OTP first.
const text=value=>String(value??'').trim();
export const OT_REDUCTION_REASON_MIN=10;
// The most OT days one date can give: three shifts (A + B + C) are P + 2 OT days.
export const OT_REDUCTION_MAX_DAY=2;

// What stops a request to set one date's OT days to `days`, or ''. shiftOt: what the shifts give; reduced: a live reduction.
export function otReductionRefusal({shiftOt,days,reason,reduced=null}){
 const count=Number(days),from=Number(shiftOt)||0;
 if(!(from>0))return 'This date gives no OT from the trip card shifts, so there is nothing to reduce.';
 if(!Number.isInteger(count)||count<0)return 'OT days are a whole number from 0.';
 if(count>from)return `OT can only be reduced: the shifts of this date give ${from} OT day${from===1?'':'s'}.`;
 if(count===from&&!reduced)return `This date already has the ${from} OT day${from===1?'':'s'} of its shifts. Choose a smaller number.`;
 if(reduced&&Number(reduced.days)===count)return `This date is already reduced to ${count} OT day${count===1?'':'s'}.`;
 if(text(reason).length<OT_REDUCTION_REASON_MIN)return `Write why (at least ${OT_REDUCTION_REASON_MIN} letters). It is kept for audit.`;
 return '';
}

// The roster's day with its live reduction {days,reason,by,name,at,approvedBy}. Only a smaller number than the shifts
// give changes the day; the day keeps the shifts' number in shiftOt.
export function reducedDay(day,fix){
 if(!day||!fix)return day;
 const from=Number(day.ot)||0,to=Number(fix.days);
 if(!(from>0)||!Number.isInteger(to)||to<0||to>=from)return day;
 const who=text(fix.name)||text(fix.by),rhr=(fix.approvedBy||[]).filter(Boolean).join(', ');
 return {...day,ot:to,shiftOt:from,otReduced:{from,to,reason:text(fix.reason),by:who,at:fix.at||null,approvedBy:fix.approvedBy||[]},
  note:`${text(day.note)} · OT reduced ${from} → ${to} by ${who} with the RHR's OTP${rhr?` (${rhr})`:''}: ${text(fix.reason)}`.replace(/^ · /,'')};
}

const dmy=date=>`${date.slice(8,10)}-${date.slice(5,7)}-${date.slice(0,4)}`;
export const otReductionOtpText=({site,date,employee,from,to,requestedBy,reason,otp,minutes})=>
 ['Pulse-II Final Attendance Roster',to===from?`OT back to the shifts · ${from} OT day${from===1?'':'s'}`:`OT reduced · ${from} → ${to} OT day${to===1?'':'s'}`,
  `${site} · ${dmy(date)}`,employee,`Asked by: ${requestedBy}`,`Reason: ${reason}`,'',`OTP: ${otp}`,
  `Valid ${minutes} minutes, single use. Give it only if this date's OT should be ${to} day${to===1?'':'s'}.`].join('\n');
