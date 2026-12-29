// The Attendance register read (Batch-wise, Month-wise, Site Sheet vs Trip Card, Trip Card vs Bio-punch, the biometric
// punch check) and the HR feed, built away from the server's main thread (24 Nov 2026).
//
// On 24 Nov the live server stopped answering for up to 8 s at a time while people opened these screens: one read of a
// month took 25 s on average (106 s at worst), and each week's cards were unpacked and built on the main thread, so card
// saves, auto-saves and every page waited behind it. Now the database hands over each week's cards as JSON text, a report
// worker (report-build-pool.mjs) unpacks and builds the week, and the worker also joins the weeks and writes the answer as
// JSON text. The main thread only passes text along. The figures are the same as before; only where the work runs changed.
import {packJson,unpackJson} from './packed-json.mjs';
import {buildManpowerReport,joinAttendanceReports,pendingSiteDays,manpowerFilters,TWO_SITE_FLAGS} from './manpower-report.mjs';
import {linkVlbTripHandovers} from '../../shared/vlb-trip-handover.mjs';
import {siteAllowed} from '../../shared/log-book-access.mjs';
import {hrDaySignatures,hrDutyTimes,dutyToken,timesWindow} from '../../shared/hr-attendance-change.mjs';
import {cutHrAnswerToSite,HR_FEED_SUPPORTS} from '../../shared/hr-site-cut.mjs';
import {cutAnswerToSheet} from '../../shared/site-sheet-cut.mjs';
import {tracedIdentity,peopleDigests,peopleDigest,keptIdentityIndex} from './attendance-week-people.mjs';
import {sheetWeekMark} from './site-sheet-week.mjs';
// duty-times: HR Pulse may ask for corrected duty times with an OTP (mark times / card-times), 28 Nov 2026.
const FEED_SUPPORTS=[...HR_FEED_SUPPORTS,'duty-times'];

// What the register reads of a duty line and of a presence line.
const DUTY_FIELDS=['id','date','shift','site','siteKey','employeeKey','employeeId','caliberCode','employeeName','category','equipment','doors','makeModel','logBook','flag','flagLabel','hours','trips','km','books'];
// The log book, how the duty came in (scanned, manual, zero-trip entry) and its batches: Site Sheet vs Trip Card and
// Trip Card vs Bio-punch filter and count by them. machineBook: the log book of a zero-trip entry's machine (it has no card).
// twelve: a 12 Hrs card under Shift A / B / C from 1 Dec 2026 (shared/duty-shift.mjs), for the roster and the MIS-HR OT
// report. The HR feed lines do not carry it.
const CARD_FIELDS=['logBooks','source','batches','machineBook','twelve'];
const PRESENCE_FIELDS=['date','shift','site','siteKey','employeeKey','employeeId','caliberCode','employeeName','equipment','doors','makeModel','flag','flagLabel','trips','actual'];
const pick=(row,fields)=>Object.fromEntries(fields.map(k=>[k,row[k]]));

// One week: its cards (rows, or cardsJson = JSON texts of card arrays), the batches of each card (links, or linksJson =
// {card id: batches}; the HR feed has none), the masters (or mastersJson), the week's zero-trip entries and the batches.
// scope: the caller's site access ({sites}), so a card of another site is left out as before.
// punched: who punched the biometric machine in the week (server/services/attendance-punches.mjs).
// now: the time of the read that keyed the week or day (none: the time it is built), as in buildManpowerWeek.
// trace: an object to fill with the people the week asks the Employee master for (attendance-week-people.mjs); none: the
// build reads the masters as before.
// sheet (6 Dec 2026): {site, numbers} of a Site Sheet vs Trip Card check; the week is built for that check's own site
// (server/rules/site-sheet-week.mjs) and holds only its lines. Never with the HR feed.
export function buildAttendanceWeek({cards,cardsJson=[],links,linksJson,masters,mastersJson,attendance=[],batches=[],filters,hr=false,scope,punched=[],hrChanges=[],build=buildManpowerReport,now,trace=null,sheet=null}){
 // hrChanges: the live "absent" changes HR Pulse made with an OTP (shared/hr-attendance-change.mjs).
 const rows=(cards??cardsJson.flatMap(text=>JSON.parse(text))).filter(r=>siteAllowed(scope,r.site));
 const of=links??(linksJson?JSON.parse(linksJson):null);
 const withBatches=hr||!of?rows:rows.map(r=>Object.hasOwn(of,String(r.id))?{...r,batches:of[String(r.id)]}:r);
 masters??=JSON.parse(mastersJson);
 const vehicles=linkVlbTripHandovers(withBatches.filter(r=>r.book_type==='vehicle'));
 const records=[...vehicles,...withBatches.filter(r=>r.book_type!=='vehicle')];
 return build({records,attendance,...masters,batches,filters,parts:hr?'hr-attendance':'attendance',lockedOnly:true,punched,hrChanges,now,...(trace?{identity:tracedIdentity(trace,records,attendance,keptIdentityIndex(mastersJson))}:{}),...(sheet&&!hr?{sheet}:{})});
}

// The answer of the register (hr=false) or of the HR feed (hr=true) from the joined weeks.
// locked: the locked site-days ("siteKey|date") of the whole range, as a Set or an array.
// The HR feed also carries (owner, 27 Nov 2026: Pulse-II is the master of trip card attendance, shared/hr-attendance-change.mjs):
//  days: one signature per locked site-day of the dates, of exactly the duty and presence lines sent for it. HR Pulse keeps
//        a saved day only while its signature is the one given now. only:'days' sends just this list, for that check.
//  hrChanges: what HR Pulse changed with an OTP in these dates (absent: the card is kept; present: a Present entry).
//  supports: what the feed can do (shared/hr-site-cut.mjs), so HR Pulse asks for a cut only once Pulse-II gives it.
// site (the HR feed, 28 Nov 2026): HR Pulse's name of the one site its roster shows; the answer is cut to it
// (shared/hr-site-cut.mjs). The signatures are made before the cut, so a site's day is signed the same either way.
// hrTimes (HR feed, 28 Nov 2026): the live duty times HR Pulse corrected with an OTP (readHrTimes). A duty they belong to
// carries hrTimes {id,start,end,window:{start,end},by,reason,at}, which is part of the day's signature, so a saved day in
// HR Pulse is read again after a times change. performance keeps the Shift Master times: HR Pulse reads two different
// times in one shift there as a Shift Master conflict and would hold the whole shift's attendance and OT.
// otPay (MIS-HR OT Report, Payroll tab, 28 Nov 2026): the register answer also carries each duty's Shift Master times
// (sched), HR's corrected duty times (hrTimes) and the locked days from the day before the dates, so an OT shift gets its
// hours and an overnight Shift C → Shift A at the first date is judged only once both days are locked.
// sheet (Site Sheet vs Trip Card, 6 Dec 2026): {site, numbers}; the register answer is cut to what that check reads
// (shared/site-sheet-cut.mjs): one site and the sheet's people, not every site of the login.
export function attendanceAnswer({parts,filters,hr=false,scope,locked,only='',site='',hrTimes=[],otPay=false,sheet=null,generatedAt=new Date().toISOString()}){
 const lockedSet=locked instanceof Set?locked:new Set(locked||[]);
 // A week built for one sheet's site holds that check's lines only: it answers that sheet's check and nothing else.
 const forSheet=parts.filter(part=>part?.report?.sheetWeek);
 if(forSheet.length&&(hr||otPay||!sheet||forSheet.some(part=>part.report.sheetWeek.mark!==sheetWeekMark(sheet))))throw new Error('A week built for one attendance sheet was given to another read.');
 const report=joinAttendanceReports(parts,filters);
 const times=hrDutyTimes(hrTimes),timesOf=row=>times.size&&row.employeeKey&&row.shift?times.get(dutyToken(row)):undefined;
 const timesLine=(row,t)=>({id:String(t.id),start:t.start,end:t.end,window:timesWindow(row.date,t.start,t.end),by:String(t.by||''),reason:String(t.reason||''),at:String(t.at||'')});
 if(hr){
  const inDates=k=>{const cut=k.lastIndexOf('|'),date=k.slice(cut+1);return date>=filters.from&&date<=filters.to&&siteAllowed(scope,k.slice(0,cut));};
  const presence=report.attendanceEquipment.map(row=>pick(row,[...PRESENCE_FIELDS,'status','reason','remarks','logBooks'])),duties=report.otDuties.map(row=>{const line=pick(row,[...DUTY_FIELDS,'logBooks']),t=timesOf(row);return t?{...line,hrTimes:timesLine(row,t)}:line;});
  const days=hrDaySignatures([...presence,...duties],[...lockedSet].filter(inDates));
  // Only locked site-days are sent. These are the days left out because a shift is still open, reopened or has no batch;
  // nobody is absent on them, the figures come once the day is locked.
  const pendingDays=pendingSiteDays(report.attendanceShifts.filter(row=>siteAllowed(scope,row.siteKey)),lockedSet);
  if(only==='days')return {days,pendingDays,supports:FEED_SUPPORTS,generatedAt};
  const answer={
  attendanceEquipment:presence,
  attendanceShifts:report.attendanceShifts.filter(row=>siteAllowed(scope,row.siteKey)),
  otDuties:duties,days,hrChanges:report.hrChanges,
  performance:report.otDuties.map(row=>pick(row,['date','site','siteKey','shift','employeeId','employeeName','start','end','km'])),
  details:report.otDuties.filter(row=>row.scanned).map(row=>({...pick(row,['date','site','siteKey','shift','employeeId','employeeName']),batchStatus:'Saved scan'})),
  exceptions:report.exceptions.map(row=>pick(row,['date','site','siteKey','shift','employeeId','employeeName','reason'])),
  // The HR weeks are built without the two-site (yellow) cases; yellow is not OT for HR, so none is ever sent here.
  ot:report.ot.filter(row=>!TWO_SITE_FLAGS.includes(row.severity)).map(row=>pick(row,['site','siteKey','employeeId','schedule'])),
  pendingDays,supports:FEED_SUPPORTS
  };
  return site?cutHrAnswerToSite(answer,site):answer;
 }
 const dutyKey=d=>[d.employeeKey,d.siteKey,d.date,d.shift].join('|'),held=new Set(report.otDuties.map(dutyKey));
 // The locked site-days of the selected dates, so the register marks a day ? or counts it by the same rule as the server.
 const firstDay=otPay&&filters.contextFrom?filters.contextFrom:filters.from;
 const lockedDays=[...lockedSet].filter(k=>{const date=k.slice(k.lastIndexOf('|')+1);return date>=firstDay&&date<=filters.to&&siteAllowed(scope,k.slice(0,k.lastIndexOf('|')));}).sort();
 // Every duty line carries its Shift Master times (sched; owner, 2 Dec 2026): the Final Attendance Roster's OT and the
 // register's double-duty days tell a Day / Night card over a Shift A / B / C card (same work) from a separate duty by them
 // (shared/duty-overlap.mjs). Before, only the OT pay read had them, so both always took the no-times fallback.
 const dutyLine=otPay?d=>{const line=pick(d,[...DUTY_FIELDS,...CARD_FIELDS,'sched']),t=timesOf(d);return t?{...line,hrTimes:timesLine(d,t)}:line;}:d=>pick(d,[...DUTY_FIELDS,...CARD_FIELDS,'sched']);
 const answer={filters:report.filters,lockedDays,otDuties:report.otDuties.map(dutyLine),
  // Only presence the duty lines do not already hold: a zero-trip entry without a card, or the second operator of a card.
  attendanceEquipment:report.attendanceEquipment.filter(r=>r.actual&&r.employeeKey&&r.shift&&!held.has(dutyKey(r))).map(r=>pick(r,[...PRESENCE_FIELDS,...CARD_FIELDS])),
  attendanceShifts:report.attendanceShifts.filter(s=>siteAllowed(scope,s.siteKey)),
  otSites:report.otSites.filter(s=>siteAllowed(scope,s.site)),attendanceSites:report.attendanceSites.filter(s=>siteAllowed(scope,s.site)),
  exceptions:report.exceptions,hrChanges:report.hrChanges,notes:report.notes,generatedAt};
 return sheet?cutAnswerToSheet(answer,sheet):answer;
}

// A week keeps only what the join and both answers read (24 Nov 2026: 22.7 MB a week of every site before, kept in the
// answer cache). Duty and presence lines keep the fields the answers pick or filter by; the other tables are not used.
const WEEK_DUTY_FIELDS=[...new Set([...DUTY_FIELDS,...CARD_FIELDS,'logBooks','start','end','km','scanned','sched'])];
const WEEK_PRESENCE_FIELDS=[...new Set([...PRESENCE_FIELDS,...CARD_FIELDS,'status','reason','remarks','logBooks','actual'])];
export function trimAttendanceWeek(report){
 return {filters:report.filters,...(report.sheetWeek?{sheetWeek:report.sheetWeek}:{}),otDuties:report.otDuties.map(row=>pick(row,WEEK_DUTY_FIELDS)),attendanceEquipment:report.attendanceEquipment.map(row=>pick(row,WEEK_PRESENCE_FIELDS)),
  attendanceShifts:report.attendanceShifts,exceptions:report.exceptions,hrChanges:report.hrChanges||[],ot:report.ot,otSites:report.otSites,attendanceSites:report.attendanceSites,notes:report.notes};
}

// The two worker builds (report-builds.mjs). Each hands back JSON text: a week the main thread only holds until the join
// (or keeps in the answer cache), and the answer it only sends.
// people (6 Dec 2026): the week is to be kept by the people it names. The build then hands back {json, people}: people is
// {questions (JSON text of the week's list), digest (the mark of their answers)}, or null when the build asked for somebody
// outside its list. Without it the text alone, as before.
export const attendanceWeekJson=({people=false,...input})=>{
 if(!people)return JSON.stringify(trimAttendanceWeek(buildAttendanceWeek(input)));
 const trace={},json=JSON.stringify(trimAttendanceWeek(buildAttendanceWeek({...input,trace})));
 return {json,people:trace.questions&&!trace.outside?{questions:JSON.stringify(trace.questions),digest:trace.digest}:null};
};
// The marks of kept weeks' people against the masters as they are now: lists holds each week's questions as kept (JSON
// text, or packed when it came from the database). One mark per list, in the same order.
// 29 Dec 2026: the index of the employee lists is kept between checks (keptIdentityIndex), and with it the text is not
// unpacked again: only a changed masters text is unpacked and indexed.
export const attendancePeopleMarks=({masters,mastersJson,lists=[]})=>{
 const questions=lists.map(list=>JSON.parse(unpackJson(list)));
 if(masters)return peopleDigests(masters.employees,questions);
 const resolve=keptIdentityIndex(mastersJson)();
 return questions.map(list=>peopleDigest(list,resolve));
};
// Built days (owner, 28 Nov 2026: "Yes, build it", for sharing built work between neighbouring days of the HR feed).
//
// HR Pulse's roster asks for one day at a time, each with the day before and after (it needs them for its own OT rule),
// so a month was 28 builds of three days of every site: the work of 84 days. Measured on live after the first speed
// change (PR 593), the build was 3.9 of the 5.2 seconds of such a read.
// A build of several dates is now cut into one piece per date, and each piece is kept by a key made of everything that
// date's lines come from. The read of the next day finds two of its three dates already built and builds only what is
// missing. The saved-days check (only=days) and the nightly check read the same pieces.
//
// Why a date's piece is the same whichever dates it was built with: every line carries its date, and what a line says
// comes from its own date and at most the day before and after (a duty's OT colour looks at the same person's duties of
// the same date and at Shift C followed by the next day's Shift A; presence, batch boxes and review notes are of their
// own date). A build always reads one day on either side of its dates, so each of its dates has what it needs. This is
// tested against one build of the dates asked, line for line (test/hr-attendance-day-pieces.test.mjs).
// Two things are listed in another order than one build gives them; the lines themselves are the same:
//  - the review notes come date by date (within a date in the same order), because a piece holds its own date's notes.
//    HR Pulse reads them per duty.
//  - OT cases of one person on the same dates at two sites: a build lists them in the order it first met that person at
//    each site, which depends on the dates built together. A piece lists them in one fixed order (by the case's id).
//    HR Pulse reads each case by its own site and duty.
export function sliceAttendanceDay(report,date){
 const on=row=>row.date===date;
 // filters and otSites are the piece's own (its date, the bare site list), not those of the build it was cut from: the
 // HR answer reads neither, and a piece must not carry anything of its neighbours.
 return {filters:manpowerFilters({from:date,to:date}),otDuties:report.otDuties.filter(on),attendanceEquipment:report.attendanceEquipment.filter(on),
  attendanceShifts:report.attendanceShifts.filter(on),exceptions:report.exceptions.filter(on),hrChanges:(report.hrChanges||[]).filter(on),
  // An OT case belongs to every date it has a duty on, as a build of that one date would list it; the join keeps it once.
  ot:(report.ot||[]).filter(event=>(event.dutyDates||[]).includes(date)).sort((a,b)=>a.dates.localeCompare(b.dates)||a.employeeId.localeCompare(b.employeeId)||String(a.id).localeCompare(String(b.id))),otSites:(report.otSites||[]).map(({site,siteKey})=>({site,siteKey})),attendanceSites:report.attendanceSites,notes:report.notes};
}
// The dates of input.days, each as its piece's JSON text ({date: text}). The worker build is attendanceDaysPacked below.
export const attendanceDaysJson=({days,...input})=>{
 const report=trimAttendanceWeek(buildAttendanceWeek(input));
 return Object.fromEntries(days.map(date=>[date,JSON.stringify(sliceAttendanceDay(report,date))]));
};
// A built day is kept packed (29 Nov 2026; see server/services/attendance-answer-cache.mjs). Both ways run on the report
// worker: the build hands the days over packed, and the answer unpacks the days it is given. Level 1: the fastest, and
// a day of every site still packs to about a sixteenth. A week of the register stays text and is passed through as it is.
export const packDay=packJson,unpackDay=unpackJson;
export const attendanceDaysPacked=input=>Object.fromEntries(Object.entries(attendanceDaysJson(input)).map(([date,text])=>[date,packDay(text)]));
export const attendanceAnswerJson=({weeks,...rest})=>JSON.stringify(attendanceAnswer({...rest,parts:weeks.map(({window,json})=>({window,report:JSON.parse(unpackDay(json))}))}));
