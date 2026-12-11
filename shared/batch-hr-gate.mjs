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
const OFF=['0','off','false','no'];
const isDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value||''));

// The first report date that counts. The Azure setting BATCH_HR_GATE_FROM=YYYY-MM-DD moves it, =off switches the stop off.
export function hrGateFrom(env=typeof process==='undefined'?{}:process.env){
 const value=String(env?.BATCH_HR_GATE_FROM||'').trim();
 if(OFF.includes(value.toLowerCase()))return null;
 return isDate(value)?value:HR_GATE_FROM;
}
export const addDays=(date,days)=>{const at=new Date(date+'T00:00:00Z');at.setUTCDate(at.getUTCDate()+days);return at.toISOString().slice(0,10);};
// The last date HR must have closed before a batch of `date` opens: 10 days before it.
export const hrGateLastDate=date=>isDate(date)?addDays(date,-HR_GATE_DAYS):null;

// The dates a new batch of `date` waits for, oldest first.
// batchDates: the site's dates that have a batch; closedDates: the dates Site HR has approved (frozen or locked);
// passedDates: the dates an OTP let pass; until: the last date that goes through attendance approval.
// A date with no batch has nothing for HR to verify and is not waited for; a date after `until` cannot reach HR.
export function hrGateWaiting({date,batchDates=[],closedDates=[],passedDates=[],until=null,env}={}){
 const from=hrGateFrom(env),last=hrGateLastDate(date);
 if(!from||!last||last<from)return [];
 const closed=new Set(closedDates),passed=new Set(passedDates);
 return [...new Set(batchDates)].filter(day=>isDate(day)&&day>=from&&day<=last&&(!until||day<=until)&&!closed.has(day)&&!passed.has(day)).sort();
}

const dmy=date=>date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(0,4);
export const hrGateDates=dates=>dates.length>6?dates.slice(0,6).map(dmy).join(', ')+' and '+(dates.length-6)+' more':dates.map(dmy).join(', ');
export function hrGateMessage({site,date,waiting}){
 if(!waiting?.length)return '';
 const many=waiting.length>1;
 return `HR has not verified ${site||'this site'} for ${hrGateDates(waiting)}. A batch of ${dmy(date)} opens only when every day up to ${dmy(hrGateLastDate(date))} is approved by Site HR: MIS may be at most ${HR_GATE_DAYS} days (30 shifts) ahead of HR. Site HR approves ${many?'these days':'this day'} on Masters › Attendance Approval (Trip Cards); a day whose batch is still open is closed first. Otherwise Mohit Chadda / Manish Chadda let ${many?'them':'it'} pass with an OTP.`;
}
export const hrGateOtpText=({site,date,waiting,requestedBy,reason,otp})=>[
 'MIS ahead of HR: OTP to open a new batch',
 'Site: '+site,
 'New batch of: '+dmy(date),
 `Not verified by Site HR (${waiting.length} day${waiting.length===1?'':'s'}): `+hrGateDates(waiting),
 'Asked by: '+requestedBy,
 'Why: '+reason,
 '',
 'OTP: '+otp,
 'With this OTP these days are let pass for new batches; they still wait for Site HR on Attendance approval.',
].join('\n');
