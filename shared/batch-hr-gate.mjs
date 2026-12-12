// MIS may be at most 10 days ahead of HR. Owner, 7 Dec 2026, "MIS Discussion Points & Solutions", "Hard Rule to Be
// Implemented": "In the month of November, we found one problem: there was a lot of mismatch between the manually
// maintained Excel and the actual batch-wise trip card maintenance. So now we need to make another hard rule. The hard
// rule is that 10 days means 30 batches, or 30 shifts. ... If those 3 batches are not closed by the HR department, the
// mismatch is closed by taking the Director's approval OTP, and then they move ahead. The 31st batch will not be opened
// by the MIS users until the first 3 batches are closed, and the rule will follow in this way for the month. ... if 30
// batches, that is 10 days, are completed by the MIS department, then until HR completes shifts 1, 2 and 3, the system
// will not allow MIS to move ahead. Please make this a very hard rule."
// His rulings of 8 Dec 2026: "closed by HR" = Site HR has approved the day (Level 1 of Attendance approval, the day is
// frozen); the rule rolls by days (a batch of day 11 opens only when day 1 is closed by HR, day 12 needs day 2);
// the OTP is Mohit Chadda / Manish Chadda's; it counts from 1 December 2026 and December goes through approval.
export const HR_GATE_DAYS=10;
export const HR_GATE_FROM='2026-12-01';
export const HR_GATE_REASON_MIN=10;
// Owner, 12 Dec 2026: "mis ka jo trip card har din bante hai 3 shift ka, use mujhe har 2 din me lock karna hai ... 1 tarik
// ka lock 3 ko hona hi chhiye ... tabhi 4 tarik ka shift ban payega", then "ye mujhe 18 tarik se lagu karo". Asked, he
// chose: the lock is the Directors' lock (the last approval level), Office HR stays, and Mohit / Manish Chadda's OTP
// still lets a day pass. So a batch of date D opens only when every date from 18 Dec 2026 up to D-3 is locked by the
// Directors. A date with no batch counts too (Site HR marks it "No work at site" and it climbs the levels): the build's
// choice, told to him. Dates before 18 Dec keep the 10-day rule above (approved by Site HR).
export const LOCK_GATE_DAYS=3;
export const LOCK_GATE_FROM='2026-12-18';
const OFF=['0','off','false','no'];
const isDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value||''));

// The first report date that counts. The Azure setting BATCH_HR_GATE_FROM=YYYY-MM-DD moves it, =off switches the stop off.
export function hrGateFrom(env=typeof process==='undefined'?{}:process.env){
 const value=String(env?.BATCH_HR_GATE_FROM||'').trim();
 if(OFF.includes(value.toLowerCase()))return null;
 return isDate(value)?value:HR_GATE_FROM;
}
// The first date the Directors must lock. SWITCHED OFF by default (owner, 12 Dec 2026, the same day it was built:
// "abhi ke liye aap lock mat karo"): only the 10-day rule runs. The Azure setting BATCH_LOCK_GATE_FROM=on starts it from
// 18 Dec 2026, =YYYY-MM-DD from that date. BATCH_HR_GATE_FROM=off switches both off.
export function lockGateFrom(env=typeof process==='undefined'?{}:process.env){
 if(!hrGateFrom(env))return null;
 const value=String(env?.BATCH_LOCK_GATE_FROM||'').trim();
 if(OFF.includes(value.toLowerCase()))return null;
 return isDate(value)?value:value.toLowerCase()==='on'?LOCK_GATE_FROM:null;
}
export const addDays=(date,days)=>{const at=new Date(date+'T00:00:00Z');at.setUTCDate(at.getUTCDate()+days);return at.toISOString().slice(0,10);};
// The last date HR must have closed before a batch of `date` opens: 10 days before it.
export const hrGateLastDate=date=>isDate(date)?addDays(date,-HR_GATE_DAYS):null;
// The last date the Directors must have locked before a batch of `date` opens: 3 days before it (1st locked by the 3rd, for the 4th).
export const lockGateLastDate=date=>isDate(date)?addDays(date,-LOCK_GATE_DAYS):null;

// The dates a new batch of `date` waits for under the 10-day rule, oldest first.
// batchDates: the site's dates that have a batch; closedDates: the dates Site HR has approved (frozen or locked);
// passedDates: the dates an OTP let pass; until: the last date that goes through attendance approval.
// A date with no batch has nothing for HR to verify and is not waited for; a date after `until` cannot reach HR.
// A date from the first locked-rule date on belongs to lockGateWaiting, not here.
export function hrGateWaiting({date,batchDates=[],closedDates=[],passedDates=[],until=null,env}={}){
 const from=hrGateFrom(env),last=hrGateLastDate(date),lockFrom=lockGateFrom(env);
 if(!from||!last||last<from)return [];
 const closed=new Set(closedDates),passed=new Set(passedDates);
 return [...new Set(batchDates)].filter(day=>isDate(day)&&day>=from&&day<=last&&(!lockFrom||day<lockFrom)&&(!until||day<=until)&&!closed.has(day)&&!passed.has(day)).sort();
}
// The dates a new batch of `date` waits for under the locked rule, oldest first: every calendar date from the first
// locked-rule date up to 3 days before the batch, with or without a batch, that the Directors have not locked
// (lockedDates) and no OTP let pass. A date after `until` cannot reach approval and is not waited for.
export function lockGateWaiting({date,lockedDates=[],passedDates=[],until=null,env}={}){
 const from=lockGateFrom(env),last=lockGateLastDate(date);
 if(!from||!last||last<from)return [];
 const locked=new Set(lockedDates),passed=new Set(passedDates),out=[];
 for(let day=from;day<=last&&(!until||day<=until);day=addDays(day,1))if(!locked.has(day)&&!passed.has(day))out.push(day);
 return out;
}

const dmy=date=>date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(0,4);
export const hrGateDates=dates=>dates.length>6?dates.slice(0,6).map(dmy).join(', ')+' and '+(dates.length-6)+' more':dates.map(dmy).join(', ');
// waiting: every day the batch waits for; notLocked: those of them that wait for the Directors' lock.
export function hrGateMessage({site,date,waiting,notLocked=[]}){
 if(!waiting?.length)return '';
 const lock=new Set(notLocked),early=waiting.filter(day=>!lock.has(day)),late=waiting.filter(day=>lock.has(day)),parts=[];
 if(early.length)parts.push(`HR has not verified ${site||'this site'} for ${hrGateDates(early)}. A batch of ${dmy(date)} opens only when every day up to ${dmy(hrGateLastDate(date))} is approved by Site HR: MIS may be at most ${HR_GATE_DAYS} days (30 shifts) ahead of HR. Site HR approves ${early.length>1?'these days':'this day'} on Masters › Attendance Approval (Trip Cards); a day whose batch is still open is closed first.`);
 if(late.length)parts.push(`${site||'This site'} is not locked for ${hrGateDates(late)}. A batch of ${dmy(date)} opens only when every day up to ${dmy(lockGateLastDate(date))} is locked by the Directors: a day is locked within 2 days. Close every batch of the day; then Site HR, Office HR, RHR and the Directors approve it on Masters › Attendance Approval (Trip Cards). A day with no batch is marked "No work at site" there by Site HR.`);
 parts.push(`Otherwise Mohit Chadda / Manish Chadda let ${waiting.length>1?'them':'it'} pass with an OTP.`);
 return parts.join(' ');
}
export const hrGateOtpText=({site,date,waiting,notLocked=[],requestedBy,reason,otp})=>{
 const lock=new Set(notLocked),early=waiting.filter(day=>!lock.has(day)),late=waiting.filter(day=>lock.has(day));
 const count=list=>`(${list.length} day${list.length===1?'':'s'}): `;
 return [
  'MIS ahead of HR: OTP to open a new batch',
  'Site: '+site,
  'New batch of: '+dmy(date),
  ...(early.length?['Not verified by Site HR '+count(early)+hrGateDates(early)]:[]),
  ...(late.length?['Not locked by the Directors '+count(late)+hrGateDates(late)]:[]),
  'Asked by: '+requestedBy,
  'Why: '+reason,
  '',
  'OTP: '+otp,
  'With this OTP these days are let pass for new batches; they still wait on Attendance approval.',
 ].join('\n');
};
