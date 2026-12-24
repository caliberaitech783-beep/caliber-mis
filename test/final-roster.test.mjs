// Final Attendance Roster, for salary (owner, 28 Nov 2026): Roster 1 from the trip cards of the days the Directors
// locked, Roster 2 from the biometric punches, the Public Holiday calendar and the OD Master common to both.
//   - present days only: payable days = P + PH-W + OD + half of HD; there is no weekly off; a VTC training day is OD (1 Dec 2026);
//   - a single punch is MP until HR decides it, and every decision is kept user-wise for audit;
//   - OT is in days, and no OT for a VLB shift with 0 trips or an ELB shift with no hours;
//   - a roster locked for salary is unlocked only with a Director's OTP.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {CORRECTION_REASONS} from '../shared/roster-correction.mjs';
import {leaveDecision,MARKS,payableDays,dutyShowsWork,otDaysOf,driverDay,staffDay,finalStaffDay,punchHours,punchMark,checkHoliday,holidayOn,buildRoster,finalRefusal,lockRefusal,salaryLines,sanctionReport,monthEnded,openMissPunches,validMonth,unlockOtpText} from '../shared/final-roster.mjs';
import {gatePassCut,paidShare,personalPass,creditHolidays,lastDayBefore} from '../shared/final-roster.mjs';
import {createFinalRoster,registerFinalRoster,VIEW_KEEP_MS,VIEW_FRESH_MS} from '../server/routes/final-roster.mjs';
import {cleanDeputations} from '../shared/hr-deputations.mjs';
import {createAttendanceApproval} from '../server/routes/attendance-approval.mjs';
import {misPageAllowed,misRequestAllowed} from '../shared/mis-application-access.mjs';
import {setStaffOtPaid} from '../shared/ot-switch.mjs';
// These tests check the ordinary rules; November 2026's MP / HD / OD as present has its own test (final-roster-november-present).
// HD as present (every month, 3 Dec 2026) has its own test too (final-roster-half-day-present).
process.env.FINAL_ROSTER_PRESENT_UNTIL='off';
process.env.FINAL_ROSTER_HD_PRESENT='off';
// Leave here is checked under the Leave Master; the PL balance is on from November 2026 by default and has its own test
// (final-roster-pl-balance), so it is switched off here.
process.env.FINAL_ROSTER_PL_BALANCE_FROM='off';
// Shift OT is always paid (shared/ot-switch.mjs, test/ot-pay-hard-rule.test.mjs). These tests also check HR's OT days
// for other staff, which are off on live, so they are switched on here.
setStaffOtPaid(true);
// These tests use the whole of November 2026; the testing close on 20 Nov is checked in final-roster-close.test.mjs.
process.env.FINAL_ROSTER_CLOSE_ON='off';

const source=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const vlb=(date,shift,trips,code='CMPL8812')=>({caliberCode:code,employeeName:'Ramesh Yadav',date,shift,site:'Majri OC',siteKey:'majri ob',logBooks:['VLB'],logBook:'VLB',trips,hours:8});
const elb=(date,shift,hours,code='CMPL8812')=>({caliberCode:code,employeeName:'Ramesh Yadav',date,shift,site:'Majri OC',siteKey:'majri ob',logBooks:['ELB'],logBook:'ELB',trips:null,hours});

test('present days only: what each mark pays, with no weekly off and VTC not counted',()=>{
 assert.deepEqual(MARKS.filter(m=>m.paid).map(m=>[m.mark,m.paid]),[['P',1],['PH-W',1],['PH-P',1],['OD',1],['L',1],['HD',0.5]],'L is the paid leave of other staff (Leave Master)');
 assert.ok(!MARKS.some(m=>m.mark==='WO'),'weekly off is not applicable');
 assert.equal(payableDays({P:20,'PH-W':1,OD:2,HD:3,PH:1,VTC:3,A:4,MP:2,'?':1}),24.5);
 assert.equal(validMonth('2026-10'),false);assert.equal(validMonth('2026-11'),true);
 assert.equal(monthEnded('2026-11','2026-11-30'),false);assert.equal(monthEnded('2026-11','2026-12-01'),true);
});

test('OT is in days: no OT for a VLB shift with 0 trips or an ELB shift with no hours',()=>{
 assert.equal(dutyShowsWork(vlb('2026-11-02','S1',5)),true);
 assert.equal(dutyShowsWork(vlb('2026-11-02','S2',0)),false,'a VLB card with hours but 0 trips shows no work');
 assert.equal(dutyShowsWork(elb('2026-11-02','S1',6)),true);
 assert.equal(dutyShowsWork(elb('2026-11-02','S2',0)),false);
 assert.equal(dutyShowsWork({logBooks:['LMV'],hours:null}),false,'an LMV duty with no reading gives no OT');
 assert.equal(otDaysOf([vlb('d','S1',5)]),0,'one shift is the day itself');
 assert.equal(otDaysOf([vlb('d','S1',5),vlb('d','S2',4)]),1);
 assert.equal(otDaysOf([vlb('d','S1',5),vlb('d','S2',0)]),0,'the second shift had 0 trips');
 assert.equal(otDaysOf([vlb('d','S1',0),vlb('d','S2',6)]),0,'present by the shift that worked; the other gives no OT');
 assert.equal(otDaysOf([elb('d','S1',7),elb('d','S2',6),elb('d','S3',5)]),2);
 const two=driverDay({state:'locked',duties:[vlb('d','S1',5),vlb('d','S2',0)]});
 assert.deepEqual([two.mark,two.ot],['P',0]);assert.match(two.note,/0 trips or 0 hours gives no OT/);
});

test('OT: a 12-hour Day / Night card over a Shift A / B / C card is the same work (owner, 2 Dec 2026, Majri OC CMLL1721)',()=>{
 // Majri OC's Shift Master: A 04–12, B 12–20, C 20–04; the water tanker's Day 08–20 and Night 20–08.
 const at=(date,h)=>Date.parse(date+'T00:00:00+05:30')+h*3600000;
 const on=(duty,from,to)=>({...duty,sched:[at(duty.date,from),at(duty.date,to)]});
 const d='2026-11-03',A=on(vlb(d,'S1',5),4,12),B=on(vlb(d,'S2',4),12,20),C=on(vlb(d,'S3',3),20,28);
 const day=on({...elb(d,'D',12),logBooks:['LMV'],logBook:'LMV'},8,20),night=on({...elb(d,'N',12),logBooks:['LMV'],logBook:'LMV'},20,32);
 assert.equal(otDaysOf([day,A]),0,'PD+1: the water tanker entry is his Shift A');
 assert.equal(otDaysOf([night,C]),0,'PN+3: one night on two cards');
 assert.equal(otDaysOf([day,A,B]),1,'PD+1+2: Shift A and B back to back stay one OT day');
 assert.equal(otDaysOf([night,A,C]),1,'PN+1+3: Shift A and C stay one OT day');
 assert.equal(otDaysOf([on(elb(d,'D',12),8,20),C]),1,'a Day duty that ends when Shift C starts is separate work');
 assert.equal(otDaysOf([elb(d,'D',12),vlb(d,'S1',5)]),0,'no Shift Master times: a 12-hour and an 8-hour duty are taken as one');
 assert.equal(otDaysOf([vlb(d,'S1',5),vlb(d,'S2',4)]),1,'two 8-hour shifts without times keep their OT');
 const one=driverDay({state:'locked',duties:[day,A]});
 assert.deepEqual([one.mark,one.ot],['P',0]);
 assert.match(one.note,/12-hour Day \/ Night card over a Shift A \/ B \/ C card is the same work: no OT/);
 assert.doesNotMatch(one.note,/0 trips or 0 hours/);
});

test('HR Holiday Master applies to drivers/operators and Other Staff; each keeps its PH calculation',()=>{
 const hrHoliday={date:'2026-11-09',name:'Deepawali',scope:'Majri OC',hr:true};
 assert.equal(driverDay({state:'locked',holiday:hrHoliday}).mark,'PH');
 assert.equal(driverDay({state:'locked',duties:[vlb('2026-11-09','S1',5)],holiday:hrHoliday}).mark,'PH-W','owner, 3 Dec 2026: duty on an HR holiday is PH-W (paid + ex-gratia)');
 const roster=buildRoster({site:'Majri OC',month:'2026-11',today:'2026-12-01',people:[
  {number:'8812',name:'Driver',designation:'Tipper Driver'},{number:'9001',name:'Clerk',designation:'Clerk'}],
  duties:[vlb('2026-11-08','S1',5)],locked:new Set(['2026-11-08','2026-11-09']),driverHolidays:[hrHoliday]});
 const driver=roster.people.find(p=>p.number==='8812'),staff=roster.people.find(p=>p.number==='9001');
 assert.equal(driver.days['2026-11-09'].mark,'PH-P','present on 8 Nov, the day before: the holiday is paid');
 assert.deepEqual([staff.days['2026-11-09'].mark,staff.days['2026-11-09'].phMark],['A','PH'],'HR public holiday also reaches Other Staff; absent on both sides: not paid, shown A (owner, 6 Dec 2026)');
});

test('Roster 1: a driver or operator day comes from the trip card of a day the Directors locked',()=>{
 const holiday={name:'Guru Nanak Jayanti'};
 assert.equal(driverDay({state:'future'}).mark,'');
 assert.equal(driverDay({state:'pending',duties:[vlb('d','S1',5)]}).mark,'?','nothing counts before the Directors lock the day');
 assert.deepEqual(driverDay({state:'pending',duties:[vlb('d','S1',5)]}).provisional,{mark:'P',shifts:['S1']},'the trip cards of a day not locked yet are shown, not counted');
 assert.match(driverDay({state:'pending',duties:[vlb('d','S1',5)]}).note,/trip cards give P, not counted until the day is locked/);
 assert.equal(driverDay({state:'pending'}).provisional,undefined,'no card at the site on the day: nothing is shown before the lock');
 assert.deepEqual(driverDay({state:'pending',cardsIn:true}).provisional,{mark:'A'},'the day has trip cards and this person has none: A is shown, not counted');
 assert.equal(driverDay({state:'pending',cardsIn:true}).mark,'?');
 assert.match(driverDay({state:'pending',cardsIn:true}).note,/No trip card of this person on the day/);
 assert.equal(driverDay({state:'pending',cardsIn:true,duties:[vlb('d','S1',5)]}).provisional.mark,'P','a card that comes before the lock turns it to P');
 assert.equal(driverDay({state:'pending',cardsIn:true,holiday:{name:'Holiday'}}).provisional,undefined,'a holiday not worked is not shown early');
 assert.equal(driverDay({state:'pending',hrOd:true}).provisional.mark,'OD');
 assert.equal(driverDay({state:'locked',duties:[vlb('d','S1',5)]}).mark,'P');
 const noCard=driverDay({state:'locked',presence:[{flag:'zero',caliberCode:'CMLL6770',recordedBy:'sitehr'}]});
 assert.equal(noCard.mark,'A','a standalone Present — 0 trips entry is not a saved job/trip/logbook card');
 assert.match(noCard.note,/standalone Present — 0 trips ignored.*CMLL6770.*sitehr/);
 assert.equal(driverDay({state:'locked',presence:[{flag:'zero',logBooks:['VLB'],books:'CAL\/VLB\/001',batches:'S1\/B01',caliberCode:'CMLL6770'}]}).mark,'P','a saved zero-trip card is present');
 const approved=driverDay({state:'locked',presence:[{flag:'zero',reason:'Marked present in HR Pulse',remarks:'OTP from RHR',caliberCode:'CMLL6770'}]});
 assert.equal(approved.mark,'P','an HR OTP correction is an authorised no-card exception');
 assert.match(approved.note,/HR attendance correction \(OTP\).*CMLL6770.*OTP from RHR/);
 assert.equal(driverDay({state:'locked',presence:[{flag:'training'}]}).mark,'OD','owner, 1 Dec 2026: a VTC day is OD');
 assert.equal(driverDay({state:'locked',presence:[{flag:'od'}]}).mark,'OD');
 assert.equal(driverDay({state:'locked'}).mark,'A');
 assert.equal(driverDay({state:'locked',duties:[vlb('d','S1',5)],holiday}).mark,'PH-W');
 assert.equal(driverDay({state:'locked',holiday}).mark,'PH');
 // Owner, 4 Dec 2026: OD or VTC on a PH counts like the PH worked: a working day and the PH day.
 assert.equal(driverDay({state:'locked',presence:[{flag:'training'}],holiday}).mark,'PH-W','VTC on a holiday is the PH worked');
 assert.equal(driverDay({state:'locked',presence:[{flag:'od'}],holiday}).mark,'PH-W');
});

// Owner, 1 Dec 2026: "i need the od master working for Driver/ Operator category also ... it should fetch the details in
// final attendence roaster". An OD approved in HR Pulse counts for a driver or operator as for other staff.
test('Roster 1: an OD approved in HR Pulse makes a driver\'s locked day with no trip card OD; a day worked stays P',()=>{
 assert.equal(driverDay({state:'locked',hrOd:true}).mark,'OD');
 assert.equal(driverDay({state:'locked',hrOd:true}).note,'On Duty (OD)');
 assert.equal(driverDay({state:'locked',duties:[vlb('d','S1',5)],hrOd:true}).mark,'P','a trip card of the day comes first');
 assert.equal(driverDay({state:'locked',hrOd:true,holiday:{name:'Diwali'}}).mark,'PH-W','OD on a PH is the PH worked (owner, 4 Dec 2026)');
 assert.equal(driverDay({state:'pending',hrOd:true}).mark,'?','still nothing counts before the Directors lock the day');
 assert.match(driverDay({state:'pending',hrOd:true}).note,/On Duty \(OD\) approved in HR Pulse/);
 const roster=buildRoster({site:'Majri OC',month:'2026-11',today:'2026-12-02',people:PEOPLE,duties:DUTIES,presence:PRESENCE,locked:new Set(allNovember),punches:PUNCHES,
  odStaff:[{number:'8812',from:'2026-11-02',to:'2026-11-02',source:'hr'},{number:'8812',from:'2026-11-06',to:'2026-11-08',source:'hr'}]});
 const ramesh=roster.people.find(p=>p.number==='8812');
 assert.equal(ramesh.category,'driver');
 assert.deepEqual(['2026-11-02','2026-11-06','2026-11-07','2026-11-08','2026-11-10'].map(d=>ramesh.days[d].mark),['P','OD','OD','OD','A'],
  'a trip card day stays P, the OD days without a card are OD, after the OD it is A again');
 assert.equal(ramesh.counts.OD,5,'with the OD of 5 Nov and the VTC day of 4 Nov from the trip card');
});

test('Roster 2: the biometric punch is final; a single punch is MP until HR decides it',()=>{
 const day=(punch,more={})=>staffDay({date:'2026-11-10',today:'2026-11-28',punch,...more});
 assert.equal(punchHours({inTime:'09:00',outTime:'18:00'}),9);
 assert.equal(punchHours({inTime:'22:00',outTime:'06:30'}),8.5,'an Out before the In is the next morning');
 assert.equal(punchMark({inTime:'09:00',outTime:'18:00'}),'P');
 assert.equal(punchMark({inTime:'09:00',outTime:'14:00'}),'HD');
 assert.equal(punchMark({inTime:'09:00',outTime:''}),'MP');
 assert.equal(punchMark({inTime:'',outTime:'',presentByHr:true}),'P');
 assert.equal(day({inTime:'09:00',outTime:'18:00'}).mark,'P');
 assert.equal(day({inTime:'09:00',outTime:'13:30'}).mark,'HD');
 assert.equal(day(null).mark,'A');
 const single=day({inTime:'09:10',outTime:''});
 assert.deepEqual([single.mark,single.single,single.inTime],['MP',true,'09:10']);
 const decided=day({inTime:'09:10',outTime:''},{sanction:{decision:'P',by:'hr.one',name:'HR One'}});
 assert.deepEqual([decided.mark,decided.sanctioned],['P',true]);assert.match(decided.note,/decided P by HR One/);
 assert.equal(day({inTime:'09:10',outTime:''},{sanction:{decision:'A',by:'hr.one'}}).mark,'A');
 assert.equal(day({inTime:'09:10',outTime:'18:30'},{sanction:{decision:'A',by:'hr.one'}}).mark,'P','a decision counts only while the punch is single');
 assert.equal(day({inTime:'09:00',outTime:'18:00'},{holiday:{name:'H'}}).mark,'PH-W');
 assert.equal(day(null,{holiday:{name:'H'}}).mark,'PH');
 assert.equal(day(null,{od:true}).mark,'OD');
 assert.equal(day({inTime:'09:00',outTime:''},{od:true}).mark,'OD','OD needs no decision');
 assert.equal(staffDay({date:'2026-11-29',today:'2026-11-28'}).mark,'');
});

test('Roster 2 uses HR Final Attendance instead of recalculating a locked day from punches',()=>{
 assert.deepEqual(finalStaffDay({date:'2026-11-09',today:'2026-11-30',attendance:{status:'A'}}),{mark:'A',final:true,hrMark:'A',note:'Final Attendance from HR Pulse: A'});
 const roster=buildRoster({site:'Majri OC',month:'2026-11',today:'2026-11-30',people:[{number:'3417',name:'Mahesh Kumar',designation:'Welder'}],
  punches:[{caliberCode:'3417',date:'2026-11-09',inTime:'09:00',outTime:''}],finalAttendance:[{caliberCode:'CMPL3417',date:'2026-11-09',status:'A'}]});
 const day=roster.people[0].days['2026-11-09'];
 assert.deepEqual([day.mark,day.final,day.hrMark],['A',true,'A'],'HR Final Attendance A replaces the raw-punch MP');
});

test('the Public Holiday calendar: one site, a region or all sites',()=>{
 assert.deepEqual(checkHoliday({date:'2026-11-09',name:'Guru Nanak Jayanti',scope:'*'}),{date:'2026-11-09',name:'Guru Nanak Jayanti',scope:'*',wide:true});
 assert.equal(checkHoliday({date:'2026-11-09',name:'Regional',scope:'wcl'}).scope,'WCL');
 assert.deepEqual([checkHoliday({date:'2026-11-09',name:'Local fair',scope:'majri ob'}).scope,checkHoliday({date:'2026-11-09',name:'Local fair',scope:'majri ob'}).wide],['Majri OC',false]);
 assert.match(checkHoliday({date:'2026-11-31',name:'Bad date',scope:'*'}).error,/date/);
 assert.match(checkHoliday({date:'2026-10-02',name:'Too early',scope:'*'}).error,/November 2026/);
 assert.match(checkHoliday({date:'2026-11-09',name:'x',scope:'*'}).error,/name/);
 assert.match(checkHoliday({date:'2026-11-09',name:'Somewhere',scope:'nowhere'}).error,/site/);
 const list=[{date:'2026-11-09',name:'All',scope:'*'},{date:'2026-11-09',name:'WCL day',scope:'WCL'},{date:'2026-11-24',name:'Majri fair',scope:'Majri OC'}];
 assert.equal(holidayOn(list,'Majri OC','2026-11-09').name,'WCL day');
 assert.equal(holidayOn(list,'Jayant OC','2026-11-09').name,'All');
 assert.equal(holidayOn(list,'Sasti OC','2026-11-24'),null);
});

const PEOPLE=[{number:'8812',name:'Ramesh Yadav',designation:'Dumper Operator'},{number:'2602',name:'Anita Wankhede',designation:'Store keeper'},{number:'2711',name:'Santosh Kumbhare',designation:'Security'}];
const DUTIES=[vlb('2026-11-02','S1',5),vlb('2026-11-02','S2',4),elb('2026-11-03','S1',7),elb('2026-11-03','S2',0),vlb('2026-11-09','S1',4),{...vlb('2026-11-10','S1',6,'CMPL7002'),employeeName:'Visiting Driver'}];
const PRESENCE=[{caliberCode:'CMPL8812',date:'2026-11-04',flag:'training',site:'Majri OC',siteKey:'majri ob'},{caliberCode:'CMPL8812',date:'2026-11-05',flag:'od',site:'Majri OC',siteKey:'majri ob'}];
const PUNCHES=[{caliberCode:'2602',date:'2026-11-02',inTime:'09:00',outTime:'18:00'},{caliberCode:'2602',date:'2026-11-03',inTime:'09:00',outTime:'14:00'},{caliberCode:'2602',date:'2026-11-04',inTime:'09:00',outTime:''},
 {caliberCode:'2602',date:'2026-11-09',inTime:'09:00',outTime:'18:00'},{caliberCode:'2711',date:'2026-11-02',inTime:'21:00',outTime:'05:30'}];
const allNovember=Array.from({length:30},(_,i)=>'2026-11-'+String(i+1).padStart(2,'0'));

test('the roster of a site and month: one line per employee, one mark per day, payable days and OT days',()=>{
 const roster=buildRoster({site:'Majri OC',month:'2026-11',today:'2026-12-02',people:PEOPLE,duties:DUTIES,presence:PRESENCE,locked:new Set(allNovember),punches:PUNCHES,
  holidays:[{date:'2026-11-09',name:'Guru Nanak Jayanti',scope:'*'}],odStaff:[{number:'2711',from:'2026-11-05',to:'2026-11-06'}],staffOt:[{number:'2602',days:2,by:'hr.one',reason:'Stock taking nights'}]});
 assert.equal(roster.days.length,30);
 const [ramesh,visitor,anita,santosh]=roster.people;
 assert.deepEqual([ramesh.category,visitor.category,anita.category,santosh.category],['driver','driver','staff','staff'],'drivers and operators first; a person on a trip card here is one');
 assert.deepEqual([visitor.number,visitor.listed,visitor.name,visitor.payableDays],['7002',false,'Visiting Driver',2],'a driver of another site is listed for the days driven here (10 Nov driven, so the PH of 9 Nov is PH-P)');
 assert.deepEqual(['2026-11-02','2026-11-03','2026-11-04','2026-11-05','2026-11-06','2026-11-09'].map(d=>ramesh.days[d].mark),['P','P','OD','OD','A','PH-W']);
 assert.deepEqual([ramesh.counts.P,ramesh.counts['PH-W'],ramesh.counts.OD,ramesh.counts.VTC||0,ramesh.payableDays,ramesh.otDays,ramesh.phWorkedDays],[2,1,2,0,5,1,1],'VTC is OD and paid; the 0-hour ELB shift gives no OT');
 assert.deepEqual(['2026-11-02','2026-11-03','2026-11-04','2026-11-05','2026-11-09'].map(d=>anita.days[d].mark),['P','HD','MP','A','PH-W']);
 assert.deepEqual([anita.payableDays,anita.otDays,anita.openIssues],[2.5,2,1],'staff OT days are the ones HR entered');
 assert.deepEqual([santosh.days['2026-11-02'].mark,santosh.days['2026-11-05'].mark,santosh.days['2026-11-06'].mark,santosh.days['2026-11-09'].mark],['P','OD','OD','A']);
 assert.equal(santosh.days['2026-11-01'].mark,'A','a Sunday is a working day: there is no weekly off');
 assert.deepEqual([roster.summary.drivers,roster.summary.staff,roster.summary.missPunch,roster.summary.pendingDays,roster.summary.monthEnded],[2,2,1,0,true]);
 assert.equal(roster.summary.payableDays,ramesh.payableDays+visitor.payableDays+anita.payableDays+santosh.payableDays);
 assert.match(finalRefusal(2,{},roster.summary),/1 miss punch is still to be decided/);
 assert.equal(finalRefusal(1,{},roster.summary),'');
 assert.match(lockRefusal({roster1:{by:'a'}},roster.summary),/Roster 2 .* not marked final/);
 const line=salaryLines(roster).find(l=>l.number==='8812');
 assert.deepEqual([line.employeeId,line.payableDays,line.otDays,line.phWorkedDays],['CMPL8812',5,1,1],'the VTC day of 4 Nov is OD and paid');
 // Before the Directors lock a day nothing of it counts for a driver, and Roster 1 cannot be final.
 const early=buildRoster({site:'Majri OC',month:'2026-11',today:'2026-12-02',people:PEOPLE,duties:DUTIES,presence:PRESENCE,locked:new Set(allNovember.slice(0,20)),punches:PUNCHES});
 assert.equal(early.people[0].days['2026-11-21'].mark,'?');
 assert.match(finalRefusal(1,{},early.summary),/10 days are not locked by the Directors yet/);
 assert.match(finalRefusal(1,{},{...roster.summary,monthEnded:false}),/month has not ended/);
 assert.match(finalRefusal(1,{lockedAt:'x'},roster.summary),/Director unlocks it with an OTP/);
});

test('the audit report of single-punch decisions is user-wise',()=>{
 const users=sanctionReport([{by:'hr.one',name:'HR One',decision:'P'},{by:'hr.one',name:'HR One',decision:'A',replaced:true},{by:'hr.two',name:'HR Two',decision:'HD'}]);
 assert.deepEqual(users.map(u=>[u.login,u.decisions,u.present,u.halfDay,u.absent,u.replaced,u.lines.length]),[['hr.one',2,1,0,1,1,2],['hr.two',1,0,1,0,0,1]]);
 assert.match(unlockOtpText({site:'Majri OC',month:'2026-11',requestedBy:'HR One',reason:'A card was wrong',otp:'123456',minutes:10}),/SALARY ROSTER UNLOCK[\s\S]*Majri OC · November 2026[\s\S]*OTP: 123456/);
});

const fixture=async()=>{
 const db=new PGlite();
 await db.exec(`
  CREATE TABLE mis_attendance_days(site_key TEXT NOT NULL,book_date DATE NOT NULL,site TEXT,level SMALLINT NOT NULL DEFAULT 1,status TEXT,PRIMARY KEY(site_key,book_date));
  CREATE TABLE mis_attendance_masters(id BIGSERIAL PRIMARY KEY,kind TEXT,site TEXT,caliber_code TEXT,book_kind TEXT,from_date DATE,to_date DATE,deleted_at TIMESTAMPTZ);
  INSERT INTO mis_attendance_masters(kind,site,caliber_code,book_kind,from_date,to_date) VALUES('od','Majri OC','CMPL2711','staff','2026-11-05','2026-11-06'),('od','Majri OC','CMPL8812','vehicle','2026-11-05','2026-11-05');
  INSERT INTO mis_attendance_days(site_key,book_date,site,level,status) SELECT 'majri ob',d::date,'Majri OC',5,'locked' FROM generate_series('2026-11-01'::date,'2026-11-29'::date,interval '1 day') AS d;`);
 // node-postgres runs a parameterless text of several statements at once (the schema); PGlite's query does not.
 const query=(sql,params)=>!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);
 const pool={query,connect:async()=>({query,release(){}})};
 const erpDates=new Map(),clock={now:Date.parse('2026-12-02T06:00:00Z')},extraPunches=[],otps=[],reads=[],machine={asked:true,connected:true,error:''},salarySheet={approved:''},paid={reason:''},hrLeave={leaves:[],ods:[],vtc:undefined,gatePasses:undefined,gatePassRule:undefined,fail:'',asked:[]},dep={list:[]};
 const roster=createFinalRoster({pool,now:()=>clock.now,deputations:async()=>dep.list,salaryApproved:async()=>salarySheet.approved,monthPaid:async()=>paid.reason,
  attendanceRead:async read=>{reads.push(read);return {otDuties:[...DUTIES,{...vlb('2026-11-12','S1',9),site:'Sasti OC',siteKey:'sasti ob'}],attendanceEquipment:PRESENCE};},
  readIndex:async()=>({byNumber:new Map([...PEOPLE.map(p=>[p.number,[{...p,master:'Employee master',listed:true,siteKeys:['majri ob'],...(erpDates.has(p.number)?{joinedOn:erpDates.get(p.number)}:{})}]]),['9999',[{number:'9999',name:'Left Person',designation:'Helper',master:'Employee master',listed:false,siteKeys:['majri ob']}]]])}),
  readPunches:async()=>({days:[...PUNCHES,...extraPunches].map(p=>({...p,site:'Majri OC',source:'machine'})),machine,imported:{asked:true,lines:0}}),
  hrFinal:async()=>({attendance:[]}),
  hrLeaveOd:async range=>{hrLeave.asked.push(range);if(hrLeave.fail)throw new Error(hrLeave.fail);return {leaves:hrLeave.leaves,ods:hrLeave.ods,vtc:hrLeave.vtc,gatePasses:hrLeave.gatePasses,gatePassRule:hrLeave.gatePassRule,holidays:hrLeave.holidays,joinings:hrLeave.joinings};},
  approvers:async()=>[{level:4,scope:'*',login:'director.one'},{level:3,scope:'WCL',login:'rhr.wcl'}],
  deliverOtp:async({logins,message,otp,eventKey})=>{otps.push({logins,message,otp,eventKey});return {sentTo:logins,channels:['telegram'],failures:[]};}});
 return {db,pool,roster,clock,extraPunches,otps,reads,machine,salarySheet,paid,hrLeave,erpDates,dep,hr:{login:'hr.one',name:'HR One'}};
};
// PH Master (owner, 4 Dec 2026): a holiday enters the calendar only with the OTP sent to Mohit Chadda.
const oneHoliday=body=>({name:body.name,items:[{scope:body.scope,date:body.date}]});
const sanctionHoliday=async(roster,otps,args)=>{const {waiting}=await roster.requestHolidays({...args,body:oneHoliday(args.body)});return (await roster.verifyHoliday({id:waiting.id,otp:otps.at(-1).otp,login:args.login,name:args.name})).holidays[0];};
const refused=(promise,status,pattern)=>assert.rejects(promise,error=>{assert.equal(error.status,status,error.message);if(pattern)assert.match(error.message,pattern);return true;});

test('a site and month is read live, decided, marked final, locked for salary and kept as locked',async t=>{
 const {db,roster,clock,reads,machine,hrLeave,hr,otps,paid}=await fixture();
 t.after(()=>db.close());
 const live=await roster.siteRoster({site:'majri ob',month:'2026-11'});
 assert.deepEqual([live.site,live.locked,live.people.length],['Majri OC',false,4]);
 assert.deepEqual(reads[0],{from:'2026-11-01',to:'2026-11-30',scope:{sites:['majri ob']}},'one site of the register is read');
 assert.ok(!live.people.some(p=>p.number==='9999'),'a person HR does not list is not on the roster');
 assert.ok(!live.people.some(p=>p.days['2026-11-12']?.mark==='P'&&p.category==='driver'&&p.number==='8812'),'a duty at another site is not counted here');
 assert.equal(live.people.find(p=>p.number==='2711').days['2026-11-05'].mark,'OD','a staff OD comes from the OD Master');
 assert.deepEqual(live.pendingDates,['2026-11-30']);
 assert.match(live.refusals.roster1,/1 day is not locked by the Directors yet/);
 assert.match(live.refusals.roster2,/1 miss punch is still to be decided/);
 await refused(roster.markFinal({site:'Majri OC',month:'2026-11',roster:1,final:true,...hr}),409,/not locked by the Directors/);
 // A single punch: HR decides it, with a reason kept for audit.
 await refused(roster.sanction({site:'Majri OC',date:'2026-11-04',number:'2602',decision:'P',reason:'short',...hr}),400,/at least 10 letters/);
 await refused(roster.sanction({site:'Majri OC',date:'2026-11-02',number:'2602',decision:'P',reason:'Forgot to punch out',...hr}),409,/no single punch/);
 await refused(roster.sanction({site:'Majri OC',date:'2026-11-04',number:'8812',decision:'P',reason:'Forgot to punch out',...hr}),409,/judged by the trip card/);
 assert.deepEqual(await roster.sanction({site:'Majri OC',date:'2026-11-04',number:'CMPL2602',decision:'A',reason:'Left without telling anyone',...hr}),{site:'Majri OC',date:'2026-11-04',number:'2602',name:'Anita Wankhede',decision:'A',before:'MP'});
 // Absent to Present needs the OTP of Mohit / Manish Chadda on every path (owner, 4 Dec 2026): not by deciding the punch again.
 await refused(roster.sanction({site:'Majri OC',date:'2026-11-04',number:'2602',decision:'P',reason:'Machine was down at closing time',login:'hr.two',name:'HR Two'}),409,/Absent to Present needs the OTP of Mohit Chadda \/ Manish Chadda/);
 await refused(roster.sanction({site:'Majri OC',date:'2026-11-04',number:'2602',decision:'HD',reason:'Machine was down at closing time',login:'hr.two',name:'HR Two'}),409,/Absent to Present needs the OTP of Mohit Chadda \/ Manish Chadda/);
 const present=await roster.correct({site:'Majri OC',date:'2026-11-04',number:'2602',to:'P',reason:CORRECTION_REASONS.P[2],remark:'Machine was down at closing time',login:'hr.two',name:'HR Two'});
 assert.deepEqual(otps.at(-1).logins,['mohitchadda','manishchadda']);
 await roster.verifyCorrection({id:present.correction.id,otp:otps.at(-1).otp,login:'hr.two'});
 const audit=await roster.sanctions({month:'2026-11',scope:{sites:null}});
 assert.equal(audit.decisions,1);
 assert.deepEqual(audit.users.map(u=>[u.login,u.decisions,u.present,u.absent,u.replaced]),[['hr.one',1,0,1,0]]);
 assert.deepEqual([audit.users[0].lines[0].employeeId,audit.users[0].lines[0].inTime,audit.users[0].lines[0].reason],['CMPL2602','09:00','Left without telling anyone']);
 assert.equal((await roster.sanctions({month:'2026-11',scope:{sites:['sasti ob']}})).decisions,0,'only the sites of the login');
 // OT days of other staff are entered by HR; a driver's come from the cards.
 await refused(roster.staffOt({site:'Majri OC',month:'2026-11',number:'8812',days:2,reason:'Extra night work',...hr}),409,/only for other staff/);
 await refused(roster.staffOt({site:'Majri OC',month:'2026-11',number:'2602',days:1.5,reason:'Extra night work',...hr}),400,/whole number/);
 assert.equal((await roster.staffOt({site:'Majri OC',month:'2026-11',number:'2602',days:2,reason:'Stock taking nights',...hr})).days,2);
 // The Public Holiday calendar.
 await refused(roster.requestHolidays({body:oneHoliday({date:'2026-11-09',name:'Guru Nanak Jayanti',scope:'*'}),...hr,scope:{sites:['majri ob']},administrator:false}),403,/MIS administrator/);
 await refused(roster.requestHolidays({body:oneHoliday({date:'2026-11-24',name:'Local fair',scope:'Sasti OC'}),...hr,scope:{sites:['majri ob']},administrator:false}),403);
 const holiday=await sanctionHoliday(roster,otps,{body:{date:'2026-11-09',name:'Guru Nanak Jayanti',scope:'*'},...hr,scope:{sites:null},administrator:true});
 await refused(roster.requestHolidays({body:oneHoliday({date:'2026-11-09',name:'Again',scope:'*'}),...hr,scope:{sites:null},administrator:true}),409,/already has a holiday/);
 const decided=await roster.siteRoster({site:'Majri OC',month:'2026-11'});
 const anita=decided.people.find(p=>p.number==='2602');
 assert.deepEqual([anita.days['2026-11-04'].mark,anita.days['2026-11-09'].mark,anita.otDays,anita.payableDays],['P','PH-W',2,3.5]);
 assert.equal(decided.refusals.roster2,'');
 // Roster 1 waits for the Directors; then both are marked final and the roster is locked.
 await db.query("INSERT INTO mis_attendance_days(site_key,book_date,site,level,status) VALUES('majri ob','2026-11-30','Majri OC',5,'locked')");
 await refused(roster.lock({site:'Majri OC',month:'2026-11',...hr}),409,/Roster 1 .* not marked final/);
 assert.equal((await roster.markFinal({site:'Majri OC',month:'2026-11',roster:1,final:true,...hr})).final,true);
 await refused(roster.markFinal({site:'Majri OC',month:'2026-11',roster:1,final:true,...hr}),409,/already marked final/);
 await refused(roster.markFinal({site:'Majri OC',month:'2026-11',roster:1,final:false,reason:'no',...hr}),400,/at least 10 letters/);
 await roster.markFinal({site:'Majri OC',month:'2026-11',roster:1,final:false,reason:'A card of 12 Nov is being corrected',...hr});
 await roster.markFinal({site:'Majri OC',month:'2026-11',roster:1,final:true,...hr});
 // Machine punches that could not be read would show staff absent: Roster 2 cannot be final then.
 machine.connected=false;machine.error='HR Pulse did not answer.';clock.now+=61_000;
 await refused(roster.markFinal({site:'Majri OC',month:'2026-11',roster:2,final:true,...hr}),409,/machine punches could not be read/);
 machine.connected=true;machine.error='';clock.now+=61_000;
 // Leave and OD approved in HR Pulse that could not be read would show staff absent too (owner, 1 Dec 2026).
 hrLeave.fail='HR did not answer. Existing data retained.';
 await refused(roster.markFinal({site:'Majri OC',month:'2026-11',roster:2,final:true,...hr}),409,/leave and OD approved in HR Pulse could not be read/);
 hrLeave.fail='';
 await roster.markFinal({site:'Majri OC',month:'2026-11',roster:2,final:true,...hr});
 await refused(roster.salary({site:'Majri OC',month:'2026-11'}),409,/not locked for salary yet/);
 const locked=await roster.lock({site:'Majri OC',month:'2026-11',...hr});
 assert.deepEqual([locked.locked,locked.people],[true,4]);
 // Locked: kept exactly as locked, and nothing under it changes.
 const kept=await roster.siteRoster({site:'Majri OC',month:'2026-11'});
 assert.deepEqual([kept.locked,kept.lockedBy,kept.people.length,kept.directors],[true,'HR One',4,['director.one']]);
 assert.deepEqual(kept.state.trail.map(e=>e.action),['roster1-final','roster1-taken-back','roster1-final','roster2-final','locked']);
 const salary=await roster.salary({site:'Majri OC',month:'2026-11'});
 assert.deepEqual(salary.employees.find(e=>e.number==='2602'),{employeeId:'CMPL2602',number:'2602',name:'Anita Wankhede',designation:'Store keeper',category:'staff',present:2,phWorked:1,phPaid:0,od:0,paidLeave:0,unpaidLeave:0,halfDays:1,holidays:0,vtc:0,absent:26,payableDays:3.5,gatePassMinutes:0,gatePassCut:0,otDays:2,phWorkedDays:1});
 // Owner, 5 Dec 2026: a fix is made on a locked roster and waits for the re-run; the locked snapshot and the salary lines do not change.
 const lockedSalary=await roster.salary({site:'Majri OC',month:'2026-11'});
 clock.now+=61_000;
 assert.equal((await roster.sanction({site:'Majri OC',date:'2026-11-04',number:'2602',decision:'A',reason:'Changed my mind later',...hr})).decision,'A');
 await refused(roster.staffOt({site:'Majri OC',month:'2026-11',number:'2602',days:5,reason:'Changed my mind later',...hr}),423,/locked for salary/);
 clock.now+=61_000;
 const removal=(await roster.requestHolidayRemoval({id:holiday.id,reason:'Entered by mistake',...hr,scope:{sites:null},administrator:true})).waiting;
 assert.equal((await roster.verifyHoliday({id:removal.id,otp:otps.at(-1).otp,...hr})).holidays[0].removed,true);
 clock.now+=61_000;
 const fair=await sanctionHoliday(roster,otps,{body:{date:'2026-11-24',name:'Local fair',scope:'Majri OC'},...hr,scope:{sites:null},administrator:true});
 const waitingFixes=(await roster.siteRoster({site:'Majri OC',month:'2026-11',waiting:true})).waiting;
 assert.deepEqual(waitingFixes.map(w=>[w.kind,w.what,w.takenBack]).sort(),[['holiday','Holiday added',false],['holiday','Holiday removed',false],['single punch','Single punch decided Absent (taken back)',false],['single punch','Single punch decided Absent',false]]);
 // the decision that stood at the lock and was replaced since is a waiting change (its undo changes pay), not takenBack
 assert.deepEqual([waitingFixes.find(w=>w.what==='Holiday added').name,waitingFixes.find(w=>w.kind==='single punch').number,waitingFixes[0].by],['Local fair','2602','HR One']);
 assert.deepEqual(await roster.waitingForRerun({site:'Majri OC',month:'2026-11'}),waitingFixes);
 assert.deepEqual(await roster.salary({site:'Majri OC',month:'2026-11'}),lockedSalary,'what payroll reads is unchanged until the re-run');
 assert.equal((await roster.siteRoster({site:'Majri OC',month:'2026-11'})).people.find(p=>p.number==='2602').days['2026-11-04'].mark,'P','the locked marks are unchanged');
 assert.deepEqual(await roster.waitingForRerun({site:'Sasti OC',month:'2026-11'}),[]);
 // A month whose bank file went to the bank is closed to every fix.
 paid.reason='The bank file BF-0001 of Majri OC for November 2026 went to the bank. A fix for this month cannot reach pay.';
 clock.now+=61_000;
 await refused(roster.sanction({site:'Majri OC',date:'2026-11-04',number:'2602',decision:'A',reason:'Changed my mind again',...hr}),423,/BF-0001/);
 await refused(roster.requestHolidayRemoval({id:fair.id,reason:'Entered by mistake',...hr,scope:{sites:null},administrator:true}),423,/BF-0001/);
 await refused(roster.requestHolidays({body:oneHoliday({date:'2026-11-25',name:'Another fair',scope:'Majri OC'}),...hr,scope:{sites:null},administrator:true}),423,/BF-0001/);
 paid.reason='';
 await refused(roster.markFinal({site:'Majri OC',month:'2026-11',roster:1,final:false,reason:'Trying to take it back',...hr}),423);
 await refused(roster.lock({site:'Majri OC',month:'2026-11',...hr}),409,/already locked/);
 assert.match(await roster.salaryLocked({site:'MAJRI OB',date:'2026-11-18'}),/locked for salary\. A Director unlocks the roster first/);
 assert.equal(await roster.salaryLocked({site:'Majri OC',date:'2026-12-01'}),'');
 const overview=await roster.overview({month:'2026-11',scope:{sites:['majri ob','sasti ob']}});
 assert.deepEqual(overview.sites.map(s=>[s.site,Boolean(s.lockedAt),s.summary?.people??null]).sort(),[['Majri OC',true,4],['Sasti OC',false,null]]);
});

test('a roster locked for salary is unlocked only with a Director\'s OTP, and then both rosters are marked final again',async t=>{
 const {db,roster,clock,otps,salarySheet,hr}=await fixture();
 t.after(()=>db.close());
 await db.query("INSERT INTO mis_attendance_days(site_key,book_date,site,level,status) VALUES('majri ob','2026-11-30','Majri OC',5,'locked')");
 await refused(roster.requestUnlock({site:'Majri OC',month:'2026-11',reason:'A card of 12 Nov was wrong',...hr}),409,/not locked/);
 await roster.sanction({site:'Majri OC',date:'2026-11-04',number:'2602',decision:'P',reason:'Machine was down at closing time',...hr});
 for(const which of [1,2])await roster.markFinal({site:'Majri OC',month:'2026-11',roster:which,final:true,...hr});
 await roster.lock({site:'Majri OC',month:'2026-11',...hr});
 await refused(roster.requestUnlock({site:'Majri OC',month:'2026-11',reason:'short',...hr}),400,/at least 10 letters/);
 // Nothing changes after the Director approved the salary sheet: the sheet is opened again first (owner's deck, step 4).
 salarySheet.approved='The salary of Majri OC for November 2026 is approved for payment (SC-0001).';
 await refused(roster.requestUnlock({site:'Majri OC',month:'2026-11',reason:'A card of 12 Nov was wrong',...hr}),423,/approved for payment \(SC-0001\)/);
 assert.equal(otps.length,0,'no OTP goes out for a roster whose salary is approved');
 salarySheet.approved='';
 const request=await roster.requestUnlock({site:'Majri OC',month:'2026-11',reason:'A card of 12 Nov was wrong',...hr});
 assert.deepEqual([request.sentTo,request.channels,otps.length],[['director.one'],['telegram'],1],'the OTP goes to the Directors, not to RHR');
 assert.match(otps[0].message,/HR One asks to unlock the Final Attendance Roster of Majri OC · November 2026/);
 assert.match(otps[0].eventKey,/^final-roster-unlock-otp:/);
 await refused(roster.requestUnlock({site:'Majri OC',month:'2026-11',reason:'A card of 12 Nov was wrong',...hr}),429,/less than a minute ago/);
 assert.equal((await roster.siteRoster({site:'Majri OC',month:'2026-11'})).unlockRequest.id,request.id);
 await refused(roster.verifyUnlock({id:request.id,otp:otps[0].otp,login:'someone.else',name:'Someone'}),403,/person who asked, or a Director/);
 const wrong=otps[0].otp==='000000'?'111111':'000000';
 await refused(roster.verifyUnlock({id:request.id,otp:wrong,...hr}),400,/Wrong OTP\. 4 attempts left/);
 assert.equal((await roster.siteRoster({site:'Majri OC',month:'2026-11'})).locked,true,'a wrong OTP opens nothing');
 const opened=await roster.verifyUnlock({id:request.id,otp:otps[0].otp,login:'director.one',name:'Director One'});
 assert.deepEqual([opened.unlocked,opened.site,opened.directors],[true,'Majri OC',['director.one']]);
 await refused(roster.verifyUnlock({id:request.id,otp:otps[0].otp,...hr}),400,/already used/);
 const after=await roster.siteRoster({site:'Majri OC',month:'2026-11'});
 assert.deepEqual([after.locked,after.state.roster1,after.state.roster2],[false,null,null]);
 const last=after.state.trail.at(-1);
 assert.deepEqual([last.action,last.by,last.reason,last.source,last.approvedBy,last.enteredBy],['unlocked','hr.one','A card of 12 Nov was wrong','OTP from a Director',['director.one'],'Director One']);
 assert.equal(await roster.salaryLocked({site:'Majri OC',date:'2026-11-18'}),'');
 await refused(roster.salary({site:'Majri OC',month:'2026-11'}),409);
 // With no Director set for the site the OTP cannot be sent.
 const alone=await fixture();t.after(()=>alone.db.close());
 await alone.db.query("INSERT INTO mis_attendance_days(site_key,book_date,site,level,status) VALUES('majri ob','2026-11-30','Majri OC',5,'locked')");
 await alone.db.query("INSERT INTO mis_final_roster_months(site_key,month,site,locked_at,locked_by,snapshot) VALUES('majri ob','2026-11','Majri OC',NOW(),'hr.one','{}'::jsonb)").catch(async()=>{await alone.roster.ensure();await alone.db.query("INSERT INTO mis_final_roster_months(site_key,month,site,locked_at,locked_by,snapshot) VALUES('majri ob','2026-11','Majri OC',NOW(),'hr.one','{}'::jsonb)");});
 const noDirector=createFinalRoster({pool:alone.pool,attendanceRead:async()=>({}),readIndex:async()=>({byNumber:new Map()}),readPunches:async()=>({days:[]}),hrFinal:async()=>({attendance:[]}),hrLeaveOd:async()=>({leaves:[],ods:[]}),approvers:async()=>[],deliverOtp:async()=>({sentTo:[]}),now:()=>clock.now});
 await refused(noDirector.requestUnlock({site:'Majri OC',month:'2026-11',reason:'A card of 12 Nov was wrong',...hr}),409,/No Director is set for Majri OC/);
});

// The attendance day is reopened with a Director's OTP since 29 Nov 2026 (it was RHR's).
test('no OTP reopens a day of a month that is locked for salary',async t=>{
 const db=new PGlite();
 t.after(()=>db.close());
 await db.exec(`CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB);
  CREATE TABLE mis_telegram_links(login_name TEXT,chat_id TEXT);
  CREATE TABLE mis_vlb_batches(id TEXT PRIMARY KEY,site TEXT,book_date DATE,shift TEXT,closed_at TIMESTAMPTZ,closure_revision INT DEFAULT 0,creator_login TEXT,created_by TEXT,amendment_by TEXT,deleted_at TIMESTAMPTZ,archived_at TIMESTAMPTZ);`);
 const query=(sql,params)=>/pg_(try_)?advisory/.test(sql)?Promise.resolve({rows:[{ok:true}]}):!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);
 const pool={query,connect:async()=>({query,release(){}})};
 let salary='The Final Attendance Roster of Sasti OC for November 2026 is locked for salary. A Director unlocks the roster first (Masters › Final Attendance Roster).';
 const asked=[],sent=[];
 const approval=createAttendanceApproval({pool,env:{},log:()=>{},now:()=>Date.parse('2026-12-02T06:00:00Z'),salaryLocked:async day=>{asked.push(day);return salary;},
  deliverOtp:async request=>{sent.push(request);return {sentTo:request.logins,channels:['telegram'],failures:[]};}});
 await approval.ensure();
 await db.query("INSERT INTO mis_attendance_approvers(level,scope,login) VALUES(3,'WCL','rhr.wcl'),(4,'*','director.one')");
 await db.query("INSERT INTO mis_attendance_days(site_key,book_date,site,level,status,signature) VALUES('sasti ob','2026-11-18','Sasti OC',5,'locked','x')");
 await refused(approval.requestUnlock({site:'Sasti OC',date:'2026-11-18',reason:'Shift III card has the wrong driver',login:'maker1',name:'Maker'}),423,/locked for salary/);
 assert.deepEqual([asked[0],sent.length],[{site:'Sasti OC',date:'2026-11-18'},0],'no OTP goes to a Director');
 salary='';
 assert.deepEqual((await approval.requestUnlock({site:'Sasti OC',date:'2026-11-18',reason:'Shift III card has the wrong driver',login:'maker1',name:'Maker'})).sentTo,['director.one']);
});

test('Masters › Final Attendance Roster: the people of Caliber ID Re-check, the routes listed, wired into the server and the menu',async()=>{
 const login=pages=>({permissions:{separateMisCredentials:true,misDesktopAccess:pages}});
 assert.equal(misPageAllowed(login(['Employee master']),'Final Attendance Roster','desktop'),true);
 assert.equal(misPageAllowed(login(['Vehicle Log Book']),'Final Attendance Roster','desktop'),true);
 assert.equal(misPageAllowed(login(['Reports']),'Final Attendance Roster','desktop'),false);
 const allowed=(method,path,pages=['Employee master'])=>misRequestAllowed({...login(pages),permissions:{...login(pages).permissions,misAccess:pages}},{method,path});
 for(const path of ['/api/final-roster','/api/final-roster/site','/api/final-roster/sanctions','/api/final-roster/corrections','/api/final-roster/salary','/api/final-roster/holidays'])assert.equal(allowed('GET',path),true,path);
 for(const path of ['/api/final-roster/sanction','/api/final-roster/final','/api/final-roster/lock','/api/final-roster/unlock','/api/final-roster/unlock/verify','/api/final-roster/correction','/api/final-roster/correction/many','/api/final-roster/correction/verify','/api/final-roster/holidays','/api/final-roster/holidays/verify','/api/final-roster/ot-edit'])assert.equal(allowed('POST',path),true,path);
 assert.equal(allowed('PUT','/api/final-roster/staff-ot'),true);
 assert.equal(allowed('DELETE','/api/final-roster/holidays/12'),true);
 assert.equal(allowed('DELETE','/api/final-roster/site'),false);
 assert.equal(allowed('POST','/api/final-roster/salary'),false);
 assert.equal(allowed('GET','/api/final-roster',['Reports']),false);
 // Every route answers through the two checks and the site of the login.
 const routes={};
 const add=method=>(path,...steps)=>{routes[method+' '+path]=steps;};
 const requireSession=()=>{},requireAdministrator=()=>{};
 registerFinalRoster({get:add('GET'),post:add('POST'),put:add('PUT'),delete:add('DELETE')},{roster:{siteRoster:async({site,month})=>({site,month})},requireSession,requireAdministrator,getSiteScope:async()=>({sites:['majri ob']})});
 assert.deepEqual(Object.keys(routes).sort(),['DELETE /api/final-roster/holidays/:id','GET /api/final-roster','GET /api/final-roster/corrections','GET /api/final-roster/holidays','GET /api/final-roster/salary','GET /api/final-roster/sanctions','GET /api/final-roster/site','GET /api/reports/manpower/ot-roster-difference',
  'POST /api/final-roster/correction','POST /api/final-roster/correction/cancel','POST /api/final-roster/correction/many','POST /api/final-roster/correction/pay','POST /api/final-roster/correction/resend','POST /api/final-roster/correction/verify','POST /api/final-roster/final','POST /api/final-roster/holidays','POST /api/final-roster/holidays/resend','POST /api/final-roster/holidays/verify','POST /api/final-roster/lock','POST /api/final-roster/ot-edit','POST /api/final-roster/sanction','POST /api/final-roster/unlock','POST /api/final-roster/unlock/verify','PUT /api/final-roster/staff-ot']);
 for(const steps of Object.values(routes))assert.deepEqual(steps.slice(0,2),[requireSession,requireAdministrator]);
 const call=async(key,req)=>{const out={};const res={set(){return res;},status(code){out.status=code;return res;},json(body){out.body=body;return res;}};await routes[key].at(-1)({session:{login:'hr.one'},query:{},body:{},...req},res,error=>{out.error=error;});return out;};
 assert.deepEqual((await call('GET /api/final-roster/site',{query:{site:'Majri OB',month:'2026-11'}})).body,{site:'Majri OC',month:'2026-11'});
 assert.deepEqual(await call('GET /api/final-roster/site',{query:{site:'Sasti OC',month:'2026-11'}}),{status:403,body:{error:'This location is not assigned to your login.'}});
 assert.equal((await call('GET /api/final-roster/site',{query:{site:'Nowhere',month:'2026-11'}})).status,400);
 const server=source('server.mjs'),main=source('src/main.jsx');
 assert.ok(server.includes("registerFinalRoster(app,{roster:finalRoster,requireSession,requireAdministrator,getSiteScope:logBookScope});"));
 assert.ok(server.includes('salaryLocked:day=>finalRoster.salaryLocked(day)'));
 assert.doesNotMatch(main.match(/\{name:'Masters',pages:[^\n]*/)[0],/'Final Attendance Roster'|'Salary Processing'/,'moved to HR Pulse › Payroll Management (owner, 30 Nov 2026)');
 assert.match(main,/renderedActive==='Final Attendance Roster' \? \(<FinalRoster /);
 assert.match(source('src/mis-navigation.mjs'),/'final-attendance-roster':'Final Attendance Roster'/);
});

// Owner, 30 Nov 2026: "15 miss punches are still to be decided" must show who they are, down to the day to decide.
test('the open miss punches that stop Roster 2 are listed one per day, the same count as the refusal, each opening Step 3',()=>{
 const person=(number,name,category,days)=>({number,employeeId:'CMPL'+number,name,designation:'Supervisor',category,days});
 const people=[
  person('20','Zeba','staff',{'2026-11-03':{mark:'MP',inTime:'08:10',outTime:'',note:'In 08:10 · Majri OC'},'2026-11-04':{mark:'P'},'2026-11-05':{mark:'MP',inTime:'',outTime:'19:00',note:'Out 19:00'}}),
  person('7','Amit','staff',{'2026-11-09':{mark:'MP',inTime:'09:00',outTime:''},'2026-11-10':{mark:'A',single:true,sanctioned:true}}),
  person('8812','Ramesh','driver',{'2026-11-03':{mark:'MP'}})];
 const open=openMissPunches(people);
 assert.deepEqual(open.map(r=>[r.employeeId,r.date,r.inTime,r.outTime]),[['CMPL7','2026-11-09','09:00',''],['CMPL20','2026-11-03','08:10',''],['CMPL20','2026-11-05','','19:00']],
  'other staff only, by name then date; a decided single punch is not open');
 assert.equal(open.length,3);
 const ui=source('src/final-roster.jsx');
 for(const piece of ['openMissPunches(people)','Show who they are','onRowClick={r=>openPerson(r.number,r.date)}','single.includes(startDate)?startDate'])
  assert.ok(ui.includes(piece),piece);
});

// Owner, 1 Dec 2026: VTC, leave and OD left Pulse-II's Masters menu on 30 Nov 2026 and are kept in HR Pulse; the roster
// reads the leave and OD approved there (caliber-hr server/mis-leave-od.mjs).
test('leave approved in HR Pulse: paid types by the site rule, unpaid types LWP, comp off paid outside the balance, half day not a whole day',()=>{
 const account={decided:[],decide(id){this.decided.push(id);return {mark:'L',why:'paid by the rule'};}};
 assert.deepEqual(leaveDecision({id:'hr:1',source:'hr',paid:'Yes'},account),{mark:'L',why:'paid by the rule'});
 assert.equal(leaveDecision({id:'hr:2',source:'hr',paid:''},account).mark,'L','a type with Paid not set follows the rule');
 assert.equal(leaveDecision({id:'hr:3',source:'hr',paid:'No'},account).mark,'LWP');
 assert.equal(leaveDecision({id:'hr:4',source:'hr',paid:'',compOff:true},account).mark,'L');
 assert.equal(leaveDecision({id:'hr:5',source:'hr',paid:'Yes',halfDay:true},account),null);
 assert.deepEqual(leaveDecision({id:'hr:6',source:'hr',paid:'Yes',asWorking:true},account),{mark:'L',why:'approved leave paid as working in HR Pulse, not from the leave balance'},'paid as working never uses the balance');
 assert.equal(leaveDecision({id:7,reason:'Leave Master entry'},account).mark,'L','a Leave Master record still follows the rule');
 assert.deepEqual(account.decided,['hr:1','hr:2',7],'only rule-paid leave uses the balance');
 const roster=buildRoster({site:'Majri OC',month:'2026-11',today:'2026-12-02',people:PEOPLE,locked:new Set(allNovember),punches:PUNCHES,leaveRule:{perYear:60,maxAtOnce:12},
  leaveOpening:new Map([['2711',{earnedDays:100,paidTaken:0,spellPaid:{}}]]),
  odStaff:[{number:'2711',from:'2026-11-20',to:'2026-11-20',source:'hr'}],
  leaves:[{id:'hr:a',number:'2711',from:'2026-11-16',to:'2026-11-16',reason:'HR Pulse · CL Casual Leave',source:'hr',paid:'Yes'},
   {id:'hr:b',number:'2711',from:'2026-11-17',to:'2026-11-17',reason:'HR Pulse · LWP Leave Without Pay',source:'hr',paid:'No'},
   {id:'hr:c',number:'2711',from:'2026-11-18',to:'2026-11-18',reason:'HR Pulse · CO Comp Off',source:'hr',paid:'',compOff:true},
   {id:'hr:d',number:'2711',from:'2026-11-19',to:'2026-11-19',reason:'HR Pulse · CL Casual Leave',source:'hr',paid:'Yes',halfDay:true},
   {id:'hr:e',number:'2711',from:'2026-11-02',to:'2026-11-02',reason:'HR Pulse · CL Casual Leave',source:'hr',paid:'Yes'}]});
 const santosh=roster.people.find(p=>p.number==='2711');
 assert.deepEqual(['2026-11-16','2026-11-17','2026-11-18','2026-11-19','2026-11-20','2026-11-02'].map(d=>santosh.days[d].mark),['L','LWP','L','A','OD','P'],'a day worked keeps P');
 assert.match(santosh.days['2026-11-16'].note,/^Leave: HR Pulse · CL Casual Leave · paid leave 1/);
 assert.match(santosh.days['2026-11-19'].note,/half-day leave approved in HR Pulse .*the day stays A/);
 assert.equal(santosh.leave.paidTaken,1,'comp off does not use the leave balance');
});

test("the live roster reads HR Pulse leave and OD for the site's people only, by employee number",async t=>{
 const {db,roster,hrLeave}=await fixture();
 t.after(()=>db.close());
 hrLeave.leaves=[{id:'l1',employeeCode:'CMLL02711',number:'2711',from:'2026-11-16',to:'2026-11-17',type:'CO Comp Off',paid:'',compOff:true,halfDay:false},
  {id:'l2',employeeCode:'CMPL4444',number:'4444',from:'2026-11-16',to:'2026-11-16',type:'CL',paid:'Yes',compOff:false,halfDay:false}];
 hrLeave.ods=[{id:'o1',employeeCode:'CMPL2711',number:'2711',from:'2026-11-20',to:'2026-11-20'},{id:'o2',employeeCode:'CMPL2602',number:'',from:'2026-11-21',to:'2026-11-21'}];
 const live=await roster.siteRoster({site:'Majri OC',month:'2026-11'});
 assert.deepEqual(hrLeave.asked.at(-1),{from:'2026-11-01',to:'2026-11-30'});
 const santosh=live.people.find(p=>p.number==='2711'),anita=live.people.find(p=>p.number==='2602');
 assert.deepEqual(['2026-11-16','2026-11-17','2026-11-20','2026-11-05'].map(d=>santosh.days[d].mark),['L','L','OD','OD'],'HR Pulse leave and OD, and the OD Master records saved before');
 assert.equal(anita.days['2026-11-21'].mark,'OD','an OD sent with the code alone is matched by the code');
 assert.deepEqual(live.hrLeave,{read:true,error:'',leaves:1,ods:2,vtc:0,gatePasses:0,holidays:0,joinings:0,plBalances:0},'the leave of a person of another site is not taken; an HR Pulse that sends no VTC, gate pass, holiday or joining date gives none');
 hrLeave.fail='HR did not answer. Existing data retained.';
 const unread=await roster.siteRoster({site:'Majri OC',month:'2026-11'});
 assert.deepEqual([unread.hrLeave.read,unread.people.find(p=>p.number==='2711').days['2026-11-16'].mark],[false,'A']);
 assert.match(unread.refusals.roster2,/leave and OD approved in HR Pulse could not be read just now/);
 assert.match(unread.refusals.lock,/leave and OD approved in HR Pulse could not be read just now/);
});

test('the live roster reads the joining dates HR Pulse sends: a holiday before the first working day is not paid (owner, 4 Dec 2026)',async t=>{
 const {db,roster,hrLeave}=await fixture();
 t.after(()=>db.close());
 hrLeave.holidays=[{date:'2026-11-01',name:'Holiday',site:'Majri OC'}];
 const before=await roster.siteRoster({site:'Majri OC',month:'2026-11'});
 assert.equal(before.people.find(p=>p.number==='2602').days['2026-11-01'].mark,'PH-P','no joining date sent: present on 2 Nov pays the 1 Nov holiday');
 hrLeave.joinings=[{employeeCode:'CMPL2602',number:'2602',date:'2026-11-02'},{employeeCode:'CMPL4444',number:'4444',date:'2026-11-09'},{number:'2711',date:'bad'}];
 const live=await roster.siteRoster({site:'Majri OC',month:'2026-11'});
 const anita=live.people.find(p=>p.number==='2602');
 assert.deepEqual([anita.days['2026-11-01'].mark,anita.joinedOn],['A','2026-11-02'],'joined 2 Nov: the 1 Nov holiday is not paid');
 assert.match(anita.days['2026-11-01'].note,/before the first working day 2026-11-02 \(joined 2026-11-02, HR Pulse\): not paid/);
 assert.equal(live.hrLeave.joinings,1,'a person of another site and a date that is not a date are left out');
 assert.equal(live.people.find(p=>p.number==='8812').days['2026-11-01'].mark,'PH-P','the driver, with no joining date sent: his duty of 2 Nov pays the holiday, as before');
});

// Owner, 4 Dec 2026: the joining date comes only from HR Pulse; with none, 1 Nov 2026 is assumed. An old ERP Date Of
// Joining on Pulse-II's own line is never read.
test("the live roster never reads an old ERP joining date on Pulse-II's line: HR Pulse holds none, so 1 Nov is assumed",async t=>{
 const {db,roster,hrLeave,erpDates}=await fixture();
 t.after(()=>db.close());
 hrLeave.holidays=[{date:'2026-11-01',name:'Holiday',site:'Majri OC'}];
 erpDates.set('2602','02-11-2026');
 const live=await roster.siteRoster({site:'Majri OC',month:'2026-11'});
 const anita=live.people.find(p=>p.number==='2602'),santosh=live.people.find(p=>p.number==='2711');
 assert.deepEqual([anita.days['2026-11-01'].mark,anita.joinedOn,anita.joinedFrom],['PH-P','2026-11-01','assumed']);
 assert.deepEqual([santosh.joinedOn,santosh.joinedFrom],['2026-11-01','assumed']);
 assert.notEqual(santosh.days['2026-11-01'].beforeJoining,true,'joined 1 Nov assumed: the 1 Nov holiday is not before it');
});

// Owner, 1 Dec 2026 ("Yes, build it"): VTC training and gate passes approved in HR Pulse reach the roster and salary.
// Owner, 1 Dec 2026, later the same day ("put the VTC user to OD"): a VTC training day is OD, paid.
test('VTC training approved in HR Pulse is OD (paid) for drivers and staff; a day worked stays P',()=>{
 assert.deepEqual([driverDay({state:'locked',hrVtc:true}).mark,driverDay({state:'locked',hrVtc:true}).note],['OD','On Duty (OD): VTC training']);
 assert.equal(driverDay({state:'locked',hrVtc:true,duties:[vlb('d','S1',5)]}).mark,'P');
 assert.equal(driverDay({state:'locked',hrVtc:true,hrOd:true}).mark,'OD');
 assert.match(driverDay({state:'pending',hrVtc:true}).note,/VTC training approved in HR Pulse/);
 assert.equal(staffDay({date:'2026-11-10',today:'2026-12-02',vtc:true}).mark,'OD');
 assert.equal(staffDay({date:'2026-11-09',today:'2026-12-02',vtc:true,holiday:{name:'Guru Nanak Jayanti'}}).mark,'PH-W','VTC on a PH is the PH worked (owner, 4 Dec 2026)');
 assert.equal(staffDay({date:'2026-11-10',today:'2026-12-02',vtc:true,punch:{inTime:'08:00',outTime:'17:00'}}).mark,'P');
 assert.equal(staffDay({date:'2026-11-10',today:'2026-12-02',vtc:true,od:true}).mark,'OD');
 assert.equal(finalStaffDay({date:'2026-11-10',today:'2026-12-02',attendance:{status:'VTC'}}).mark,'OD','a VTC day HR Pulse locked is OD');
 assert.equal(paidShare('VTC'),0,'VTC of a roster saved before stays not paid');
});

test('a gate pass above the free minutes cuts the full time out from a worked day, at a day per 8 hours',()=>{
 const rule={freeMinutes:60,hoursPerDay:8};
 assert.deepEqual([gatePassCut('P',60,rule),gatePassCut('P',90,rule),gatePassCut('P',240,rule),gatePassCut('HD',600,rule),gatePassCut('A',300,rule),gatePassCut('P',300,null)],[0,0.19,0.5,0.5,0,0]);
 const base={site:'Majri OC',month:'2026-11',today:'2026-12-02',people:PEOPLE,duties:DUTIES,presence:PRESENCE,locked:new Set(allNovember),punches:PUNCHES};
 const before=buildRoster(base);
 const after=buildRoster({...base,gatePassRule:rule,vtcDays:[{number:'8812',from:'2026-11-10',to:'2026-11-10',centre:'VTC Nagpur'}],
  gatePasses:[{number:'2711',date:'2026-11-02',minutes:120,out:'10:00',back:'12:00',type:'Personal'},{number:'2711',date:'2026-11-02',minutes:180,out:'13:00',back:'16:00',type:'Official duty',cut:false},
   {number:'2711',date:'2026-11-03',minutes:45,out:'15:00',back:'15:45',type:'Personal'},{number:'2711',date:'2026-11-04',minutes:300,out:'09:00',back:'14:00',type:'Medical'}]});
 const ramesh=after.people.find(p=>p.number==='8812'),santosh=after.people.find(p=>p.number==='2711'),old=before.people.find(p=>p.number==='2711');
 assert.equal(ramesh.days['2026-11-10'].mark,'OD');
 assert.equal(ramesh.payableDays,before.people.find(p=>p.number==='8812').payableDays+1,'an A day turned VTC is OD and paid');
 assert.deepEqual(santosh.days['2026-11-02'].gatePass,{minutes:120,cut:0.25});
 assert.match(santosh.days['2026-11-02'].note,/Gate pass 10:00–12:00, 13:00–16:00 Official duty, not cut \(120 min Personal\): 0\.25 day cut/);
 assert.deepEqual(santosh.days['2026-11-04'].gatePass,{minutes:0,cut:0},'owner, 1 Dec 2026: only a Personal pass is cut; Medical is not');
 assert.deepEqual([santosh.gatePassMinutes,santosh.gatePassCut,santosh.payableDays],[165,0.25,old.payableDays-0.25],'45 minutes on 3 Nov is free');
 assert.deepEqual([personalPass({type:'Personal'}),personalPass({type:'Official duty'}),personalPass({type:'Personal',cut:false}),personalPass({type:'Medical',cut:true})],[true,false,false,true]);
 assert.equal(after.summary.gatePassCut,0.25);
 const line=salaryLines(after).find(l=>l.number==='2711');
 assert.deepEqual([line.payableDays,line.gatePassCut,line.gatePassMinutes],[santosh.payableDays,0.25,165]);
});

test('the live roster takes VTC and gate passes from HR Pulse for the site\'s people',async t=>{
 const {db,roster,hrLeave}=await fixture();
 t.after(()=>db.close());
 hrLeave.vtc=[{id:'v1',employeeCode:'CMPL8812',number:'8812',from:'2026-11-10',to:'2026-11-10',centre:'VTC Nagpur'},{id:'v2',number:'4444',from:'2026-11-10',to:'2026-11-10'}];
 hrLeave.gatePasses=[{id:'g1',number:'2711',date:'2026-11-02',minutes:120,out:'10:00',back:'12:00',type:'Personal'},{id:'g2',number:'2711',date:'bad',minutes:120}];
 hrLeave.gatePassRule={freeMinutes:60,hoursPerDay:8};
 const live=await roster.siteRoster({site:'Majri OC',month:'2026-11'});
 assert.equal(live.people.find(p=>p.number==='8812').days['2026-11-10'].mark,'OD');
 assert.equal(live.people.find(p=>p.number==='2711').gatePassCut,0.25);
 assert.deepEqual([live.hrLeave.vtc,live.hrLeave.gatePasses],[1,1],'another site\'s person and a broken date are left out');
});

// Owner, 1 Dec 2026: "if PL means paid, if L not paid"; every approved leave is paid, leave waiting for approval is not.
test('leave codes: paid leave shows PL, leave without pay shows L; pending HR leave is not paid; HR final PL / LWP are read',async()=>{
 const {showMark}=await import('../shared/final-roster.mjs');
 assert.deepEqual(['L','LWP','P','A',''].map(showMark),['PL','L','P','A','']);
 const account={decided:[],decide(id){this.decided.push(id);return {mark:'L',why:'paid by the rule'};}};
 assert.deepEqual(leaveDecision({id:'hr:p',source:'hr',paid:'No',pending:true},account),{mark:'LWP',why:'leave waiting for approval in HR Pulse: not paid'});
 assert.deepEqual(account.decided,[],'a pending leave never uses the balance');
 assert.equal(finalStaffDay({date:'2026-11-03',today:'2026-12-02',attendance:{status:'LWP'}}).mark,'LWP');
 assert.equal(finalStaffDay({date:'2026-11-03',today:'2026-12-02',attendance:{status:'PL'}}).mark,'L');
 assert.equal(finalStaffDay({date:'2026-11-03',today:'2026-12-02',attendance:{status:'L'}}).mark,'L');
});

test('PH is paid from the days around it (owner, 3 Dec 2026: Day 25, Day 26 PH, Day 27)',()=>{
 const days=['2026-11-25','2026-11-26','2026-11-27'];
 const run=(...marks)=>creditHolidays(Object.fromEntries(days.map((d,i)=>[d,{mark:marks[i],note:'n'}])),days)['2026-11-26'].mark;
 assert.equal(run('A','PH-W','A'),'PH-W','Rule 1: worked on the PH');
 assert.equal(run('P','PH','A'),'PH-P','Rule 2: present the day before');
 assert.equal(run('A','PH','P'),'PH-P','Rule 2: present the day after only');
 assert.equal(run('OD','PH','A'),'PH-P');
 assert.equal(run('HD','PH','A'),'PH-P');
 assert.equal(run('A','PH','A'),'PH','Rule 3: absent on both days');
 assert.equal(run('L','PH','A'),'PH-P','owner, 3 Dec 2026: paid leave (L) counts as present');
 assert.equal(run('LWP','PH','LWP'),'PH','leave without pay is not present');
 assert.equal(run('?','PH','MP'),'PH');
 assert.equal(paidShare('PH-P'),1);
 assert.equal(payableDays({P:1,'PH-P':1,PH:1}),2,'Rule 2 gives 2 days with the day present');
 const four=['2026-11-01','2026-11-02','2026-11-03','2026-11-04'];
 const both=creditHolidays({'2026-11-01':{mark:'P'},'2026-11-02':{mark:'PH'},'2026-11-03':{mark:'PH'},'2026-11-04':{mark:'A'}},four);
 assert.deepEqual([both['2026-11-02'].mark,both['2026-11-03'].mark],['PH-P','PH-P'],'holidays next to each other look past each other');
 assert.match(both['2026-11-03'].note,/present on 2026-11-01 \(P\)/);
 const roster=buildRoster({site:'Majri OC',month:'2026-11',today:'2026-12-02',people:PEOPLE,duties:DUTIES,presence:PRESENCE,locked:new Set(allNovember),punches:PUNCHES,
  holidays:[{date:'2026-11-03',name:'Test holiday',scope:'*'}]});
 const santosh=roster.people.find(p=>p.number==='2711');
 assert.equal(santosh.days['2026-11-03'].mark,'PH-P','staff punched on 2 Nov: Roster 2 follows the same rule');
 assert.equal(roster.summary.phPaid,roster.people.reduce((n,p)=>n+(p.counts['PH-P']||0),0));
});

test('a PH on the 1st looks back into the month before (owner, 3 Dec 2026: "Pichhle mahine ka din bhi dekho")',()=>{
 const dec=['2026-12-01','2026-12-02'];
 const marks={'2026-12-01':{mark:'PH',note:'n'},'2026-12-02':{mark:'A'}};
 assert.equal(creditHolidays(marks,dec)['2026-12-01'].mark,'PH','nothing known of November: unpaid');
 assert.equal(creditHolidays(marks,dec,{date:'2026-11-30',day:{mark:'P'}})['2026-12-01'].mark,'PH-P');
 assert.match(creditHolidays(marks,dec,{date:'2026-11-30',day:{mark:'P'}})['2026-12-01'].note,/present on 2026-11-30 \(P\)/);
 assert.equal(creditHolidays(marks,dec,{date:'2026-11-30',day:{mark:'A'}})['2026-12-01'].mark,'PH');
 const nov={days:['2026-11-28','2026-11-29','2026-11-30'],people:[
  {number:'1',days:{'2026-11-28':{mark:'P'},'2026-11-29':{mark:'PH-P'},'2026-11-30':{mark:'PH'}}},
  {number:'2',days:{'2026-11-28':{mark:'P'},'2026-11-29':{mark:'A'},'2026-11-30':{mark:'A'}}}]};
 const before=lastDayBefore(nov,'2026-12-01');
 assert.deepEqual(before.get('1'),{date:'2026-11-28',day:{mark:'P'}},'holidays at the end of November are passed over');
 assert.equal(before.get('2').day.mark,'A');
 assert.equal(lastDayBefore(nov,'2026-12-02').size,0,'a month before that does not end the day before is not read');
 const roster=buildRoster({site:'Majri OC',month:'2026-12',today:'2026-12-03',people:[{number:'2711',name:'Santosh',designation:'Security'},{number:'2712',name:'Ravi',designation:'Security'}],
  holidays:[{date:'2026-12-01',name:'Test holiday',scope:'*'}],monthBefore:new Map([['2711',{date:'2026-11-30',day:{mark:'P'}}],['2712',{date:'2026-11-30',day:{mark:'A'}}]])});
 const mark=number=>roster.people.find(p=>p.number===number).days['2026-12-01'].mark;
 assert.deepEqual([mark('2711'),mark('2712')],['PH-P','A'],'present on 30 Nov: paid; absent on 30 Nov and 2 Dec: not paid');
});

test('the live roster of December reads 30 November for a PH on 1 December, and only then',async t=>{
 const {db,roster,clock,extraPunches,reads,hr,otps}=await fixture();
 t.after(()=>db.close());
 clock.now=Date.parse('2026-12-03T06:00:00Z');
 extraPunches.push({caliberCode:'2602',date:'2026-11-30',inTime:'09:00',outTime:'18:00'});
 await roster.siteRoster({site:'Majri OC',month:'2026-12'});
 assert.ok(!reads.some(r=>r.from==='2026-11-01'),'no holiday on 1 Dec: November is not read');
 await sanctionHoliday(roster,otps,{body:{date:'2026-12-01',name:'Test holiday',scope:'*'},...hr,scope:{sites:null},administrator:true});
 const live=await roster.siteRoster({site:'Majri OC',month:'2026-12'});
 assert.ok(reads.some(r=>r.from==='2026-11-01'),'November is read, live while it is not locked');
 const mark=number=>live.people.find(p=>p.number===number).days['2026-12-01'].mark;
 assert.deepEqual([mark('2602'),mark('2711')],['PH-P','A'],'Anita punched on 30 Nov: paid; Santosh did not: not paid');
});

test('working at another site (HR Pulse, 8 Dec 2026): the duty at the work site counts at home on the dates of the entry, and is left out of the work site',async t=>{
 const {db,roster,reads,dep}=await fixture();
 t.after(()=>db.close());
 const before=await roster.siteRoster({site:'Majri OC',month:'2026-11'});
 assert.equal(before.people.find(p=>p.number==='8812').days['2026-11-12'].mark,'A','with no entry a duty at Sasti does not count at Majri');
 const sastiBefore=await roster.siteRoster({site:'Sasti OC',month:'2026-11'});
 assert.ok(sastiBefore.people.some(p=>p.number==='8812'),'with no entry Sasti lists him for the day driven there');
 dep.list=cleanDeputations([{number:'8812',employeeCode:'CMLL8812',name:'Ramesh Yadav',homeSite:'Majri OB',workSite:'Sasti OB',from:'2026-11-12',to:'2026-11-12'}]);
 reads.length=0;
 const home=await roster.siteRoster({site:'Majri OC',month:'2026-11'});
 assert.deepEqual(reads[0].scope,{sites:['majri ob','sasti ob']},'the cards of the work site are read too');
 const ramesh=home.people.find(p=>p.number==='8812');
 assert.equal(ramesh.days['2026-11-12'].mark,'P','his Sasti duty of 12 Nov counts at Majri');
 assert.equal(ramesh.days['2026-11-02'].mark,'P','his own duties are as before');
 const work=await roster.siteRoster({site:'Sasti OC',month:'2026-11'});
 assert.ok(!work.people.some(p=>p.number==='8812'),'Sasti leaves his duty of 12 Nov out');
 // An entry of other dates changes nothing on 12 Nov.
 dep.list=cleanDeputations([{number:'8812',homeSite:'Majri OB',workSite:'Sasti OB',from:'2026-11-13',to:'2026-11-20'}]);
 assert.equal((await roster.siteRoster({site:'Majri OC',month:'2026-11'})).people.find(p=>p.number==='8812').days['2026-11-12'].mark,'A');
});

// The roster page's kept view (owner, 21 Dec 2026: the roster took too long to open and often did not open at all).
test('the page view of an unlocked month is built once, shared, kept a few minutes and dropped by a change',async t=>{
 const {db,roster,clock,reads,hr}=await fixture();
 t.after(()=>db.close());
 const ask=(fresh=false)=>roster.viewRoster({site:'Majri OC',month:'2026-11',fresh});
 const [one,two]=await Promise.all([ask(),ask()]);
 assert.equal(reads.length,1,'two people opening the same site and month share one build');
 assert.equal(one,two);
 assert.ok(one.builtAt&&!one.locked);
 assert.deepEqual(one.people,(await roster.siteRoster({site:'Majri OC',month:'2026-11',waiting:true})).people,'the kept view is the roster itself');
 const built=reads.length;
 clock.now+=30_000;await ask(true);
 assert.equal(reads.length,built,'Refresh just after a build takes that build');
 clock.now+=VIEW_FRESH_MS;await ask();
 assert.equal(reads.length,built,'opening the site again within the keep takes the kept one');
 await ask(true);
 assert.equal(reads.length,built+1,'Refresh after a minute builds again');
 clock.now+=VIEW_KEEP_MS;await ask();
 assert.equal(reads.length,built+2,'after the keep it is built again');
 await roster.sanction({site:'Majri OC',date:'2026-11-04',number:'2602',decision:'P',reason:'Machine was down, the supervisor confirmed',...hr});
 const after=reads.length;await ask();
 assert.equal(reads.length,after+1,'a change drops the kept view');
 await assert.rejects(roster.viewRoster({site:'Nowhere',month:'2026-11'}),error=>error.status===400);
});
