// Final Attendance Roster, for salary (owner, 28 Nov 2026): Roster 1 from the trip cards of the days the Directors
// locked, Roster 2 from the biometric punches, the Public Holiday calendar and the OD Master common to both.
//   - present days only: payable days = P + PH-W + OD + half of HD; there is no weekly off; VTC is not counted;
//   - a single punch is MP until HR decides it, and every decision is kept user-wise for audit;
//   - OT is in days, and no OT for a VLB shift with 0 trips or an ELB shift with no hours;
//   - a roster locked for salary is unlocked only with a Director's OTP.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {MARKS,payableDays,dutyShowsWork,otDaysOf,driverDay,staffDay,punchHours,punchMark,checkHoliday,holidayOn,buildRoster,finalRefusal,lockRefusal,salaryLines,sanctionReport,monthEnded,openMissPunches,findPeople,PEOPLE_SHOW,validMonth,unlockOtpText} from '../shared/final-roster.mjs';
import {createFinalRoster,registerFinalRoster} from '../server/routes/final-roster.mjs';
import {createAttendanceApproval} from '../server/routes/attendance-approval.mjs';
import {misPageAllowed,misRequestAllowed} from '../shared/mis-application-access.mjs';
// These tests use the whole of November 2026; the testing close on 20 Nov is checked in final-roster-close.test.mjs.
process.env.FINAL_ROSTER_CLOSE_ON='off';

const source=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const vlb=(date,shift,trips,code='CMPL8812')=>({caliberCode:code,employeeName:'Ramesh Yadav',date,shift,site:'Majri OC',siteKey:'majri ob',logBooks:['VLB'],logBook:'VLB',trips,hours:8});
const elb=(date,shift,hours,code='CMPL8812')=>({caliberCode:code,employeeName:'Ramesh Yadav',date,shift,site:'Majri OC',siteKey:'majri ob',logBooks:['ELB'],logBook:'ELB',trips:null,hours});

test('present days only: what each mark pays, with no weekly off and VTC not counted',()=>{
 assert.deepEqual(MARKS.filter(m=>m.paid).map(m=>[m.mark,m.paid]),[['P',1],['PH-W',1],['OD',1],['L',1],['HD',0.5]],'L is the paid leave of other staff (Leave Master)');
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

test('Roster 1: a driver or operator day comes from the trip card of a day the Directors locked',()=>{
 const holiday={name:'Guru Nanak Jayanti'};
 assert.equal(driverDay({state:'future'}).mark,'');
 assert.equal(driverDay({state:'pending',duties:[vlb('d','S1',5)]}).mark,'?','nothing counts before the Directors lock the day');
 assert.equal(driverDay({state:'locked',duties:[vlb('d','S1',5)]}).mark,'P');
 assert.equal(driverDay({state:'locked',presence:[{flag:'zero'}]}).mark,'P','Present — 0 trips is present');
 assert.equal(driverDay({state:'locked',presence:[{flag:'training'}]}).mark,'VTC');
 assert.equal(driverDay({state:'locked',presence:[{flag:'od'}]}).mark,'OD');
 assert.equal(driverDay({state:'locked'}).mark,'A');
 assert.equal(driverDay({state:'locked',duties:[vlb('d','S1',5)],holiday}).mark,'PH-W');
 assert.equal(driverDay({state:'locked',holiday}).mark,'PH');
 assert.equal(driverDay({state:'locked',presence:[{flag:'training'}],holiday}).mark,'PH','VTC on a holiday is the holiday, not paid either way');
 assert.equal(driverDay({state:'locked',presence:[{flag:'od'}],holiday}).mark,'OD');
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
 assert.deepEqual([visitor.number,visitor.listed,visitor.name,visitor.payableDays],['7002',false,'Visiting Driver',1],'a driver of another site is listed for the days driven here');
 assert.deepEqual(['2026-11-02','2026-11-03','2026-11-04','2026-11-05','2026-11-06','2026-11-09'].map(d=>ramesh.days[d].mark),['P','P','VTC','OD','A','PH-W']);
 assert.deepEqual([ramesh.counts.P,ramesh.counts['PH-W'],ramesh.counts.OD,ramesh.counts.VTC,ramesh.payableDays,ramesh.otDays,ramesh.phWorkedDays],[2,1,1,1,4,1,1],'VTC is not paid; the 0-hour ELB shift gives no OT');
 assert.deepEqual(['2026-11-02','2026-11-03','2026-11-04','2026-11-05','2026-11-09'].map(d=>anita.days[d].mark),['P','HD','MP','A','PH-W']);
 assert.deepEqual([anita.payableDays,anita.otDays,anita.openIssues],[2.5,2,1],'staff OT days are the ones HR entered');
 assert.deepEqual([santosh.days['2026-11-02'].mark,santosh.days['2026-11-05'].mark,santosh.days['2026-11-06'].mark,santosh.days['2026-11-09'].mark],['P','OD','OD','PH']);
 assert.equal(santosh.days['2026-11-01'].mark,'A','a Sunday is a working day: there is no weekly off');
 assert.deepEqual([roster.summary.drivers,roster.summary.staff,roster.summary.missPunch,roster.summary.pendingDays,roster.summary.monthEnded],[2,2,1,0,true]);
 assert.equal(roster.summary.payableDays,ramesh.payableDays+visitor.payableDays+anita.payableDays+santosh.payableDays);
 assert.match(finalRefusal(2,{},roster.summary),/1 miss punch is still to be decided/);
 assert.equal(finalRefusal(1,{},roster.summary),'');
 assert.match(lockRefusal({roster1:{by:'a'}},roster.summary),/Roster 2 .* not marked final/);
 const line=salaryLines(roster).find(l=>l.number==='8812');
 assert.deepEqual([line.employeeId,line.payableDays,line.otDays,line.phWorkedDays],['CMPL8812',4,1,1]);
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
 const clock={now:Date.parse('2026-12-02T06:00:00Z')},otps=[],reads=[],machine={asked:true,connected:true,error:''},salarySheet={approved:''};
 const roster=createFinalRoster({pool,now:()=>clock.now,salaryApproved:async()=>salarySheet.approved,
  attendanceRead:async read=>{reads.push(read);return {otDuties:[...DUTIES,{...vlb('2026-11-12','S1',9),site:'Sasti OC',siteKey:'sasti ob'}],attendanceEquipment:PRESENCE};},
  readIndex:async()=>({byNumber:new Map([...PEOPLE.map(p=>[p.number,[{...p,master:'Employee master',listed:true,siteKeys:['majri ob']}]]),['9999',[{number:'9999',name:'Left Person',designation:'Helper',master:'Employee master',listed:false,siteKeys:['majri ob']}]]])}),
  readPunches:async()=>({days:PUNCHES.map(p=>({...p,site:'Majri OC',source:'machine'})),machine,imported:{asked:true,lines:0}}),
  approvers:async()=>[{level:4,scope:'*',login:'director.one'},{level:3,scope:'WCL',login:'rhr.wcl'}],
  deliverOtp:async({logins,message,otp,eventKey})=>{otps.push({logins,message,otp,eventKey});return {sentTo:logins,channels:['telegram'],failures:[]};}});
 return {db,pool,roster,clock,otps,reads,machine,salarySheet,hr:{login:'hr.one',name:'HR One'}};
};
const refused=(promise,status,pattern)=>assert.rejects(promise,error=>{assert.equal(error.status,status,error.message);if(pattern)assert.match(error.message,pattern);return true;});

test('a site and month is read live, decided, marked final, locked for salary and kept as locked',async t=>{
 const {db,roster,clock,reads,machine,hr}=await fixture();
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
 const second=await roster.sanction({site:'Majri OC',date:'2026-11-04',number:'2602',decision:'P',reason:'Machine was down at closing time',login:'hr.two',name:'HR Two'});
 assert.equal(second.before,'A');
 const audit=await roster.sanctions({month:'2026-11',scope:{sites:null}});
 assert.equal(audit.decisions,2);
 assert.deepEqual(audit.users.map(u=>[u.login,u.decisions,u.present,u.absent,u.replaced]),[['hr.one',1,0,1,1],['hr.two',1,1,0,0]]);
 assert.deepEqual([audit.users[1].lines[0].employeeId,audit.users[1].lines[0].inTime,audit.users[1].lines[0].reason],['CMPL2602','09:00','Machine was down at closing time']);
 assert.equal((await roster.sanctions({month:'2026-11',scope:{sites:['sasti ob']}})).decisions,0,'only the sites of the login');
 // OT days of other staff are entered by HR; a driver's come from the cards.
 await refused(roster.staffOt({site:'Majri OC',month:'2026-11',number:'8812',days:2,reason:'Extra night work',...hr}),409,/only for other staff/);
 await refused(roster.staffOt({site:'Majri OC',month:'2026-11',number:'2602',days:1.5,reason:'Extra night work',...hr}),400,/whole number/);
 assert.equal((await roster.staffOt({site:'Majri OC',month:'2026-11',number:'2602',days:2,reason:'Stock taking nights',...hr})).days,2);
 // The Public Holiday calendar.
 await refused(roster.addHoliday({body:{date:'2026-11-09',name:'Guru Nanak Jayanti',scope:'*'},...hr,scope:{sites:['majri ob']},administrator:false}),403,/MIS administrator/);
 await refused(roster.addHoliday({body:{date:'2026-11-24',name:'Local fair',scope:'Sasti OC'},...hr,scope:{sites:['majri ob']},administrator:false}),403);
 const holiday=await roster.addHoliday({body:{date:'2026-11-09',name:'Guru Nanak Jayanti',scope:'*'},...hr,scope:{sites:null},administrator:true});
 await refused(roster.addHoliday({body:{date:'2026-11-09',name:'Again',scope:'*'},...hr,scope:{sites:null},administrator:true}),409,/already has a holiday/);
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
 await roster.markFinal({site:'Majri OC',month:'2026-11',roster:2,final:true,...hr});
 await refused(roster.salary({site:'Majri OC',month:'2026-11'}),409,/not locked for salary yet/);
 const locked=await roster.lock({site:'Majri OC',month:'2026-11',...hr});
 assert.deepEqual([locked.locked,locked.people],[true,4]);
 // Locked: kept exactly as locked, and nothing under it changes.
 const kept=await roster.siteRoster({site:'Majri OC',month:'2026-11'});
 assert.deepEqual([kept.locked,kept.lockedBy,kept.people.length,kept.directors],[true,'HR One',4,['director.one']]);
 assert.deepEqual(kept.state.trail.map(e=>e.action),['roster1-final','roster1-taken-back','roster1-final','roster2-final','locked']);
 const salary=await roster.salary({site:'Majri OC',month:'2026-11'});
 assert.deepEqual(salary.employees.find(e=>e.number==='2602'),{employeeId:'CMPL2602',number:'2602',name:'Anita Wankhede',designation:'Store keeper',category:'staff',present:2,phWorked:1,od:0,paidLeave:0,unpaidLeave:0,halfDays:1,holidays:0,vtc:0,absent:26,payableDays:3.5,otDays:2,phWorkedDays:1});
 await refused(roster.sanction({site:'Majri OC',date:'2026-11-04',number:'2602',decision:'A',reason:'Changed my mind later',...hr}),423,/locked for salary/);
 await refused(roster.staffOt({site:'Majri OC',month:'2026-11',number:'2602',days:5,reason:'Changed my mind later',...hr}),423);
 await refused(roster.removeHoliday({id:holiday.id,reason:'Entered by mistake',...hr,scope:{sites:null},administrator:true}),423,/Majri OC .* locked for salary/);
 await refused(roster.addHoliday({body:{date:'2026-11-24',name:'Local fair',scope:'Majri OC'},...hr,scope:{sites:null},administrator:true}),423);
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
 const noDirector=createFinalRoster({pool:alone.pool,attendanceRead:async()=>({}),readIndex:async()=>({byNumber:new Map()}),readPunches:async()=>({days:[]}),approvers:async()=>[],deliverOtp:async()=>({sentTo:[]}),now:()=>clock.now});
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
 for(const path of ['/api/final-roster','/api/final-roster/site','/api/final-roster/sanctions','/api/final-roster/salary','/api/final-roster/holidays'])assert.equal(allowed('GET',path),true,path);
 for(const path of ['/api/final-roster/sanction','/api/final-roster/final','/api/final-roster/lock','/api/final-roster/unlock','/api/final-roster/unlock/verify','/api/final-roster/holidays'])assert.equal(allowed('POST',path),true,path);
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
 assert.deepEqual(Object.keys(routes).sort(),['DELETE /api/final-roster/holidays/:id','GET /api/final-roster','GET /api/final-roster/holidays','GET /api/final-roster/salary','GET /api/final-roster/sanctions','GET /api/final-roster/site',
  'POST /api/final-roster/final','POST /api/final-roster/holidays','POST /api/final-roster/lock','POST /api/final-roster/sanction','POST /api/final-roster/unlock','POST /api/final-roster/unlock/verify','PUT /api/final-roster/staff-ot']);
 for(const steps of Object.values(routes))assert.deepEqual(steps.slice(0,2),[requireSession,requireAdministrator]);
 const call=async(key,req)=>{const out={};const res={set(){return res;},status(code){out.status=code;return res;},json(body){out.body=body;return res;}};await routes[key].at(-1)({session:{login:'hr.one'},query:{},body:{},...req},res,error=>{out.error=error;});return out;};
 assert.deepEqual((await call('GET /api/final-roster/site',{query:{site:'Majri OB',month:'2026-11'}})).body,{site:'Majri OC',month:'2026-11'});
 assert.deepEqual(await call('GET /api/final-roster/site',{query:{site:'Sasti OC',month:'2026-11'}}),{status:403,body:{error:'This location is not assigned to your login.'}});
 assert.equal((await call('GET /api/final-roster/site',{query:{site:'Nowhere',month:'2026-11'}})).status,400);
 const server=source('server.mjs'),main=source('src/main.jsx');
 assert.ok(server.includes("registerFinalRoster(app,{roster:finalRoster,requireSession,requireAdministrator,getSiteScope:logBookScope});"));
 assert.ok(server.includes('salaryLocked:day=>finalRoster.salaryLocked(day)'));
 assert.match(main,/'VTC Master','OD Master','Final Attendance Roster',(?:'Leave Master',(?:'Salary Processing',)?)?'Capacity master'/);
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

test('Step 2 smart search: ID with or without CMPL / CMLL and zeros, name words in any order, and Show',()=>{
 const people=[
  {number:'21959',employeeId:'CMPL21959',name:'ZADE SUNDAR LAL',designation:'TYRE HELPER',category:'staff',days:{'2026-11-01':{mark:'A'}}},
  {number:'5982',employeeId:'CMPL5982',name:'SAGAR KORAM',designation:'MAINTENANCE INCHARGE',category:'staff',days:{'2026-11-06':{mark:'MP'}}},
  {number:'19880',employeeId:'CMPL19880',name:'AAR MOHAMMAD',designation:'TIPPER DRIVER',category:'driver',days:{'2026-11-01':{mark:'P'}}}];
 const ids=(query,show)=>findPeople(people,{query,show}).map(p=>p.number);
 assert.deepEqual(ids(''),['21959','5982','19880']);
 assert.deepEqual(ids('cmll5982'),['5982']);
 assert.deepEqual(ids('CMPL05982'),['5982']);
 assert.deepEqual(ids('598'),['5982']);
 assert.deepEqual(ids('koram sagar'),['5982']);
 assert.deepEqual(ids('tyre'),['21959']);
 assert.deepEqual(ids('helper 5982'),[]);
 assert.deepEqual(ids('','open'),['5982']);
 assert.deepEqual(ids('','driver'),['19880']);
 assert.deepEqual(ids('','staff'),['21959','5982']);
 assert.deepEqual(PEOPLE_SHOW.map(o=>o.key),['all','open','staff','driver']);
});
