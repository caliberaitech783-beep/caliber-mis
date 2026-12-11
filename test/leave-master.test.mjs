// Leave Master, for other staff (owner, 28 Nov 2026): "for OB staff apart from driver / operater staff on a pro data basis
// ... 50 in total as 365/50 ... as per the attendence. and the user can take at a time 12 leave, more than 12 will be
// consider as leave", "It can be any category", "create the master for it in OB/coal and build it".
//   - the rule is kept for OB and Coal; OB is 50 a year and 12 at one time, Coal has no paid leave until entered;
//   - leave is earned on attendance (50 ÷ 365 a day present) and a leave day is paid only from what was earned before it;
//   - at most 12 days of one leave are paid; the rest, and any day with no whole leave in the balance, are unpaid (LWP);
//   - the Final Attendance Roster works it out, so a paid leave day (L) is a payable day there;
//   - the leave year is the calendar year; a person moved to another site takes the balance along;
//   - the rule and a site's work type change only with a Director's OTP.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {WORK_TYPES,DEFAULT_RULES,checkRule,ruleFor,ruleText,leaveYear,carryFrom,earnShare,earnedLeave,checkLeaveEntry,leaveMonths,leaveAccount,previewSplit} from '../shared/leave-master.mjs';
import {buildRoster,payableDays,salaryLines} from '../shared/final-roster.mjs';
import {createLeaveMaster,registerLeaveMaster} from '../server/routes/leave-master.mjs';
import {createFinalRoster} from '../server/routes/final-roster.mjs';
import {misPageAllowed,misRequestAllowed} from '../shared/mis-application-access.mjs';
// These tests use the whole of November 2026; the testing close on 20 Nov is checked in final-roster-close.test.mjs.
process.env.FINAL_ROSTER_CLOSE_ON='off';
// These tests check the Leave Master in November and December 2026; from November 2026 the PL balance replaces it
// (test/final-roster-pl-balance.test.mjs), so it is switched off here.
process.env.FINAL_ROSTER_PL_BALANCE_FROM='off';

const source=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const OB={perYear:50,maxAtOnce:12};
const month=(ym,length)=>Array.from({length},(_,i)=>ym+'-'+String(i+1).padStart(2,'0'));
const fullPunch=(number,date)=>({caliberCode:number,date,inTime:'09:00',outTime:'18:00'});

test('the rule is kept for OB and Coal: OB 50 a year and 12 at one time, Coal none until it is entered',()=>{
 assert.deepEqual(WORK_TYPES,['OB','Coal']);
 assert.deepEqual([ruleFor('OB'),ruleFor('Coal')],[OB,null]);
 assert.deepEqual(ruleFor('Coal',{Coal:{perYear:30,maxAtOnce:10}}),{perYear:30,maxAtOnce:10});
 assert.equal(ruleFor('OB',{OB:{perYear:0,maxAtOnce:0}}),null,'0 a year switches paid leave off');
 assert.equal(DEFAULT_RULES.Coal,null);
 assert.equal(ruleText(OB),'50 a year · 12 at one time · 1 leave for 7.3 days present');
 assert.equal(ruleText(null),'No paid leave');
 assert.deepEqual(checkRule({workType:'coal',perYear:30,maxAtOnce:10}),{workType:'Coal',perYear:30,maxAtOnce:10});
 assert.match(checkRule({workType:'Gold',perYear:30,maxAtOnce:10}).error,/OB or Coal/);
 assert.match(checkRule({workType:'OB',perYear:400,maxAtOnce:10}).error,/0 to 365/);
 assert.match(checkRule({workType:'OB',perYear:50,maxAtOnce:60}).error,/at one time/);
 assert.deepEqual(checkRule({workType:'OB',perYear:0,maxAtOnce:5}),{workType:'OB',perYear:0,maxAtOnce:0});
});

test('leave is earned on attendance: 50 ÷ 365 for a day present, half for a half day, in a calendar year',()=>{
 assert.deepEqual(['P','PH-W','OD','HD','L','LWP','A','PH','VTC','MP'].map(earnShare),[1,1,1,0.5,0,0,0,0,0,0]);
 assert.equal(Math.round(earnedLeave(365,OB)),50);
 assert.equal(earnedLeave(7.3,OB).toFixed(2),'1.00');
 assert.equal(earnedLeave(100,null),0);
 assert.deepEqual(leaveYear('2026-11'),{from:'2026-11',to:'2026-12',label:'January to December 2026'},'the first leave year starts with the roster');
 assert.deepEqual(leaveYear('2027-04'),{from:'2027-01',to:'2027-12',label:'January to December 2027'});
 assert.deepEqual([carryFrom('2026-11'),carryFrom('2026-12'),carryFrom('2027-01'),carryFrom('2027-02'),carryFrom('2027-04'),carryFrom('2027-12')],['','2026-11','','2027-01','2027-03','2027-11'],'January opens a new leave year at zero');
});

test('a leave as entered: dates, at most 92 days, a reason',()=>{
 const today='2026-11-28';
 assert.deepEqual(checkLeaveEntry({fromDate:'2026-11-16',toDate:'2026-11-20',reason:'Family function'},{today}),{from:'2026-11-16',to:'2026-11-20',days:5,reason:'Family function'});
 assert.match(checkLeaveEntry({fromDate:'2026-11-20',toDate:'2026-11-16',reason:'Family function'},{today}).error,/before From/);
 assert.match(checkLeaveEntry({fromDate:'2026-10-30',toDate:'2026-11-02',reason:'Family function'},{today}).error,/1 November 2026/);
 assert.match(checkLeaveEntry({fromDate:'2026-11-16',toDate:'2027-03-01',reason:'Family function'},{today}).error,/60 days ahead/);
 assert.match(checkLeaveEntry({fromDate:'2026-11-16',toDate:'2026-11-20',reason:'x'},{today}).error,/reason/);
 assert.deepEqual(leaveMonths({from:'2026-11-28',to:'2026-12-03'}),['2026-11','2026-12']);
 assert.deepEqual(previewSplit({days:15,balance:24,rule:OB}),{paid:12,unpaid:3});
 assert.deepEqual(previewSplit({days:5,balance:2.05,rule:OB}),{paid:2,unpaid:3});
 assert.deepEqual(previewSplit({days:5,balance:9,rule:null}),{paid:0,unpaid:5});
});

test('a leave day is paid only from what was earned before it, and at most 12 days of one leave are paid',()=>{
 const account=leaveAccount(OB,{earnedDays:219,paidTaken:6,spellPaid:{}});
 const marks=Array.from({length:15},()=>account.decide(9).mark);
 assert.deepEqual([marks.filter(m=>m==='L').length,marks.filter(m=>m==='LWP').length,marks.indexOf('LWP')],[12,3,12],'the first 12 days are paid, the rest are not');
 assert.deepEqual([account.closing().paidTaken,account.closing().balance,account.closing().spellPaid],[18,12,{9:12}]);
 assert.equal(account.decide(10).mark,'L','another leave starts its own count of 12');
 // Nothing earned yet: unpaid, and the reason is written on the day.
 const fresh=leaveAccount(OB);
 assert.deepEqual([fresh.decide(1).mark,fresh.decide(1).why],['LWP','no whole leave in the balance (0)']);
 for(let i=0;i<8;i++)fresh.present('P');
 assert.equal(fresh.decide(1).mark,'L','8 days present earn the first leave');
 assert.equal(fresh.decide(1).mark,'LWP');
 // A leave that crossed the month: the days already paid count towards the 12.
 const carried=leaveAccount(OB,{earnedDays:300,paidTaken:10,spellPaid:{4:10}});
 assert.deepEqual([carried.decide(4).mark,carried.decide(4).mark,carried.decide(4).mark],['L','L','LWP']);
 assert.equal(leaveAccount(null,{earnedDays:300}).decide(1).mark,'LWP','no rule for the work type: unpaid');
});

const STAFF_PEOPLE=[{number:'2602',name:'Anita Wankhede',designation:'Store keeper'},{number:'8812',name:'Ramesh Yadav',designation:'Dumper Operator'}];

test('the roster marks a leave day L or LWP for other staff, and a paid leave day is a payable day',()=>{
 const nov=month('2026-11',30);
 const roster=buildRoster({site:'Majri OC',month:'2026-11',today:'2026-12-02',people:STAFF_PEOPLE,punches:[...nov.slice(0,15).map(d=>fullPunch('2602',d)),fullPunch('2602','2026-11-19')],
  holidays:[{date:'2026-11-20',name:'Local fair',scope:'Majri OC'}],leaveRule:OB,
  leaves:[{id:7,number:'2602',from:'2026-11-16',to:'2026-11-21',reason:'Family function'},{id:8,number:'8812',from:'2026-11-16',to:'2026-11-18',reason:'Not for drivers'}]});
 const anita=roster.people.find(p=>p.number==='2602'),ramesh=roster.people.find(p=>p.number==='8812');
 assert.deepEqual(['2026-11-15','2026-11-16','2026-11-17','2026-11-18','2026-11-19','2026-11-20','2026-11-21','2026-11-22'].map(d=>anita.days[d].mark),['P','L','L','LWP','P','A','LWP','A'],
  '15 days present earn 2 leaves; a day with a punch stays worked; the holiday inside the leave with no PL balance left is A (owner, 5 Dec 2026)');
 assert.match(anita.days['2026-11-16'].note,/Leave: Family function · paid leave 1 of this leave/);
 assert.match(anita.days['2026-11-18'].note,/no whole leave in the balance/);
 assert.deepEqual([anita.counts.P,anita.counts.L,anita.counts.LWP,anita.payableDays],[16,2,2,18]);
 assert.equal(payableDays({P:16,L:2,LWP:2,PH:1,A:9}),18);
 // The holiday inside the leave is a leave day of the account (owner, 5 Dec 2026, evening): unpaid (A) here, so 3.
 assert.deepEqual(anita.leave,{earnedDays:16,earned:2.19,paidTaken:2,balance:0.19,monthPaid:2,monthUnpaid:3,spellPaid:{7:2}});
 assert.equal(ramesh.leave,undefined,'a driver or operator has no leave account');
 assert.ok(!Object.values(ramesh.days).some(d=>d.mark==='L'||d.mark==='LWP'),'and takes no leave here');
 assert.deepEqual([roster.summary.paidLeave,roster.summary.unpaidLeave],[2,2]);
 const line=salaryLines(roster).find(l=>l.number==='2602');
 assert.deepEqual([line.paidLeave,line.unpaidLeave,line.payableDays],[2,2,18]);
 // The next month starts from what November left.
 const december=buildRoster({site:'Majri OC',month:'2026-12',today:'2027-01-02',people:STAFF_PEOPLE,punches:month('2026-12',31).slice(0,10).map(d=>fullPunch('2602',d)),leaveRule:OB,
  leaves:[{id:11,number:'2602',from:'2026-12-11',to:'2026-12-14',reason:'Sister\'s wedding'}],leaveOpening:new Map([['2602',anita.leave]])});
 const next=december.people.find(p=>p.number==='2602');
 assert.deepEqual(['2026-12-11','2026-12-12','2026-12-13'].map(d=>next.days[d].mark),['L','LWP','LWP'],'16 + 10 days present = 3 earned, 2 taken in November: one more is paid');
 assert.deepEqual([next.leave.earnedDays,next.leave.paidTaken,next.leave.balance],[26,3,0.56]);
 // Without a rule (a Coal site before its rule is entered) every leave day is unpaid.
 const coal=buildRoster({site:'Majri OC',month:'2026-11',today:'2026-12-02',people:STAFF_PEOPLE,punches:nov.slice(0,15).map(d=>fullPunch('2602',d)),leaveRule:null,leaves:[{id:7,number:'2602',from:'2026-11-16',to:'2026-11-17',reason:'Family function'}]});
 assert.deepEqual(['2026-11-16','2026-11-17'].map(d=>coal.people.find(p=>p.number==='2602').days[d].mark),['LWP','LWP']);
});

const fixture=async()=>{
 const db=new PGlite(),paid={reason:''};
 await db.exec('CREATE TABLE mis_attendance_days(site_key TEXT NOT NULL,book_date DATE NOT NULL,site TEXT,level SMALLINT NOT NULL DEFAULT 1,status TEXT,PRIMARY KEY(site_key,book_date));');
 const query=(sql,params)=>!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);
 const pool={query,connect:async()=>({query,release(){}})};
 const clock={now:Date.parse('2026-12-02T06:00:00Z')},punches=[...month('2026-11',30).slice(0,15),...month('2026-12',31).slice(0,1)].map(d=>fullPunch('2602',d));
 // siteOf: where Employee Master holds each person now; a test moves a person by changing it.
 const siteOf={2602:'majri ob',8812:'majri ob'},otps=[];
 const readIndex=async()=>({byNumber:new Map(STAFF_PEOPLE.map(p=>[p.number,[{...p,master:'Employee master',listed:true,siteKeys:[siteOf[p.number]]}]]))});
 let roster=null;
 const leave=createLeaveMaster({pool,readIndex,now:()=>clock.now,monthPaid:place=>roster.monthPaid(place),approvers:async()=>[{level:4,scope:'*',login:'director.one'},{level:3,scope:'WCL',login:'rhr.wcl'}],
  deliverOtp:async({logins,message,otp,eventKey})=>{otps.push({logins,message,otp,eventKey});return {sentTo:logins,channels:['telegram'],failures:[]};}});
 // A change of the rule or of a site's work type, made the only way there is: asked, then the Director's OTP entered.
 const change=async(body,by={login:'hr.one',name:'HR One'})=>{clock.now+=61_000;const request=await leave.requestChange({body,...by});return leave.verifyChange({id:request.id,otp:otps.at(-1).otp,...by});};
 roster=createFinalRoster({pool,now:()=>clock.now,monthPaid:async()=>paid.reason,readIndex,leaveFor:place=>leave.forSite(place),attendanceRead:async()=>({otDuties:[],attendanceEquipment:[]}),
  readPunches:async({from,to})=>({days:punches.filter(p=>p.date>=from&&p.date<=to).map(p=>({...p,site:'Majri OC',source:'machine'})),machine:{asked:true,connected:true,error:''},imported:{asked:true,lines:0}}),
  hrFinal:async()=>({attendance:[]}),hrLeaveOd:async()=>({leaves:[],ods:[]}),
  approvers:async()=>[{level:4,scope:'*',login:'director.one'}],deliverOtp:async({logins})=>({sentTo:logins,channels:['telegram'],failures:[]})});
 return {db,pool,leave,roster,clock,siteOf,otps,change,paid,hr:{login:'hr.one',name:'HR One'}};
};
const refused=(promise,status,pattern)=>assert.rejects(promise,error=>{assert.equal(error.status,status,error.message);if(pattern)assert.match(error.message,pattern);return true;});

test('a leave is entered for other staff, the roster pays what was earned, a locked month takes the leave and it waits for the re-run',async t=>{
 const {db,leave,roster,clock,otps,change,paid,hr}=await fixture();
 t.after(()=>db.close());
 const all={sites:null};
 const start=await leave.overview({month:'2026-11',scope:{sites:['majri ob','sasti ob']}});
 assert.deepEqual(start.workTypes.map(w=>[w.workType,w.ruleText,w.sites]),[['OB','50 a year · 12 at one time · 1 leave for 7.3 days present',2],['Coal','No paid leave',0]],'every site is OB until an administrator says otherwise');
 assert.equal(start.leaveYear.label,'January to December 2026');
 assert.deepEqual((await leave.people({site:'Majri OB'})).people.map(p=>[p.employeeId,p.name]),[['CMPL2602','Anita Wankhede']],'other staff only');
 const body={fromDate:'2026-11-16',toDate:'2026-11-20',reason:'Family function'};
 await refused(leave.add({site:'Majri OC',number:'8812',body,...hr}),409,/driver or operator is judged by the trip card/);
 await refused(leave.add({site:'Majri OC',number:'2602',body:{...body,reason:'x'},...hr}),400,/reason/);
 const saved=await leave.add({site:'Majri OC',number:'CMPL2602',body,...hr});
 assert.deepEqual([saved.employeeId,saved.name,saved.from,saved.to,saved.days,saved.by],['CMPL2602','Anita Wankhede','2026-11-16','2026-11-20',5,'HR One']);
 await refused(leave.add({site:'Majri OC',number:'2602',body:{fromDate:'2026-11-20',toDate:'2026-11-22',reason:'More days'},...hr}),409,/already has leave from 2026-11-16 to 2026-11-20/);
 const november=await roster.siteRoster({site:'Majri OC',month:'2026-11'});
 const anita=november.people.find(p=>p.number==='2602');
 assert.deepEqual(['2026-11-16','2026-11-17','2026-11-18','2026-11-19','2026-11-20'].map(d=>anita.days[d].mark),['L','L','LWP','LWP','LWP']);
 assert.deepEqual([anita.payableDays,anita.leave.balance,november.leaveRule],[17,0.05,{workType:'OB',rule:OB}]);
 assert.deepEqual((await leave.overview({month:'2026-11',scope:all})).sites.find(s=>s.site==='Majri OC').entries,1);
 assert.equal((await leave.overview({month:'2026-11',scope:{sites:['sasti ob']}})).records.length,0,'only the sites of the login');
 // December starts from what November left, read as it stands (November is not locked yet).
 await leave.add({site:'Majri OC',number:'2602',body:{fromDate:'2026-12-02',toDate:'2026-12-02',reason:'Bank work'},...hr});
 const december=(await roster.siteRoster({site:'Majri OC',month:'2026-12'})).people.find(p=>p.number==='2602');
 assert.deepEqual([december.days['2026-12-01'].mark,december.days['2026-12-02'].mark,december.leave.earnedDays,december.leave.paidTaken],['P','LWP',16,2],'15 + 1 days present earn 2.19: both already taken');
 // The rule changes only with a Director's OTP, and then applies to the months not locked yet.
 await refused(leave.requestChange({body:{what:'rule',workType:'OB',perYear:60,maxAtOnce:12,reason:'short'},...hr}),400,/at least 10 letters/);
 await refused(leave.requestChange({body:{what:'rule',workType:'OB',perYear:60,maxAtOnce:70,reason:'More than the year'},...hr}),400,/at one time/);
 const asked=await leave.requestChange({body:{what:'rule',workType:'OB',perYear:73,maxAtOnce:3,reason:'Trial of a new rule'},...hr});
 assert.deepEqual([asked.sentTo,asked.summary,otps.length],[['director.one'],'leave rule of OB: 50 a year · 12 at one time · 1 leave for 7.3 days present → 73 a year · 3 at one time · 1 leave for 5 days present',1],'the OTP goes to the Directors only');
 assert.match(otps[0].message,/LEAVE MASTER CHANGE[\s\S]*HR One asks to change the leave rule of OB[\s\S]*Reason: Trial of a new rule/);
 assert.match(otps[0].eventKey,/^leave-master-change-otp:/);
 assert.deepEqual((await leave.overview({month:'2026-11',scope:all})).workTypes[0].rule,OB,'asking changes nothing');
 await refused(leave.requestChange({body:{what:'rule',workType:'OB',perYear:73,maxAtOnce:3,reason:'Trial of a new rule'},...hr}),429,/less than a minute ago/);
 await refused(leave.verifyChange({id:asked.id,otp:otps[0].otp,login:'someone.else'}),403,/person who asked, or a Director/);
 await refused(leave.verifyChange({id:asked.id,otp:otps[0].otp==='000000'?'111111':'000000',...hr}),400,/Wrong OTP\. 4 attempts left/);
 assert.deepEqual((await leave.overview({month:'2026-11',scope:all})).workTypes[0].rule,OB,'a wrong OTP changes nothing');
 const changed=await leave.verifyChange({id:asked.id,otp:otps[0].otp,login:'director.one'});
 assert.deepEqual([changed.before,changed.rule,changed.directors],[OB,{perYear:73,maxAtOnce:3},['director.one']]);
 await refused(leave.verifyChange({id:asked.id,otp:otps[0].otp,...hr}),400,/already used/);
 const trial=(await roster.siteRoster({site:'Majri OC',month:'2026-11'})).people.find(p=>p.number==='2602');
 assert.deepEqual(['2026-11-16','2026-11-17','2026-11-18','2026-11-19'].map(d=>trial.days[d].mark),['L','L','L','LWP'],'15 days present earn 3 at 73 a year, and 3 at one time');
 await change({what:'rule',workType:'OB',perYear:50,maxAtOnce:12,reason:'Back to the owner\'s rule'});
 // A Coal site has no paid leave until its rule is entered. A site's work type also needs the Director's OTP.
 await refused(leave.requestChange({body:{what:'site-type',site:'Majri OC',workType:'OB',reason:'Nothing to change'},...hr}),409,/already OB/);
 const toCoal=await change({what:'site-type',site:'Majri OB',workType:'coal',reason:'Coal contract from November'});
 assert.deepEqual([toCoal.site,toCoal.before,toCoal.workType,toCoal.summary],['Majri OC','OB','Coal','work type of Majri OC: OB → Coal']);
 const coal=(await roster.siteRoster({site:'Majri OC',month:'2026-11'})).people.find(p=>p.number==='2602');
 assert.deepEqual([coal.days['2026-11-16'].mark,coal.leave.earned],['LWP',0]);
 await change({what:'site-type',site:'Majri OC',workType:'OB',reason:'It is an OB contract'});
 const log=(await db.query('SELECT what,reason,by_login FROM mis_leave_rule_log ORDER BY id')).rows;
 assert.deepEqual([log.length,log[0].what,log[0].reason,log[0].by_login],[4,'rule','Trial of a new rule · OTP of director.one','hr.one'],'every change is kept with who asked and whose OTP made it');
 // Locked for salary: a leave of that month is still entered or removed (owner, 5 Dec 2026); it waits for the re-run.
 await db.query("INSERT INTO mis_attendance_days(site_key,book_date,site,level,status) SELECT 'majri ob',d::date,'Majri OC',5,'locked' FROM generate_series('2026-11-01'::date,'2026-11-30'::date,interval '1 day') AS d");
 for(const which of [1,2])await roster.markFinal({site:'Majri OC',month:'2026-11',roster:which,final:true,...hr});
 await roster.lock({site:'Majri OC',month:'2026-11',...hr});
 const salary=(await roster.salary({site:'Majri OC',month:'2026-11'})).employees.find(e=>e.number==='2602');
 assert.deepEqual([salary.present,salary.paidLeave,salary.unpaidLeave,salary.payableDays],[15,2,3,17]);
 clock.now+=61_000;
 assert.equal((await leave.remove({id:saved.id,reason:'Entered by mistake',...hr,scope:all})).removed,true);
 const late=await leave.add({site:'Majri OC',number:'2602',body:{fromDate:'2026-11-25',toDate:'2026-11-26',reason:'Late entry'},...hr});
 const waiting=(await roster.siteRoster({site:'Majri OC',month:'2026-11',waiting:true})).waiting;
 assert.deepEqual(waiting.map(w=>[w.kind,w.number,w.what,w.takenBack]).sort(),[['leave','2602','Leave added: 2026-11-25 to 2026-11-26',false],['leave','2602','Leave removed: 2026-11-16 to 2026-11-20',false]]);
 assert.deepEqual((await roster.salary({site:'Majri OC',month:'2026-11'})).employees.find(e=>e.number==='2602'),salary,'what payroll reads is unchanged until the re-run');
 // A bank file that went to the bank closes the month to the leave.
 paid.reason='The bank file BF-0001 of Majri OC for November 2026 went to the bank. A fix for this month cannot reach pay.';
 await refused(leave.remove({id:late.id,reason:'Entered by mistake',...hr,scope:all}),423,/BF-0001/);
 await refused(leave.add({site:'Majri OC',number:'2602',body:{fromDate:'2026-11-29',toDate:'2026-12-01',reason:'Crosses the paid month'},...hr}),423,/BF-0001/);
 paid.reason='';
 // December still reads November, now as it was locked.
 const after=(await roster.siteRoster({site:'Majri OC',month:'2026-12'})).people.find(p=>p.number==='2602');
 assert.deepEqual([after.leave.earnedDays,after.leave.paidTaken],[16,2]);
 // A leave of a month that is not locked is removed with a reason, and kept.
 const dec=(await leave.overview({month:'2026-12',scope:all})).records[0];
 await refused(leave.remove({id:dec.id,reason:'no',...hr,scope:all}),400);
 await refused(leave.remove({id:dec.id,reason:'Entered by mistake',...hr,scope:{sites:['sasti ob']}}),403);
 assert.equal((await leave.remove({id:dec.id,reason:'Entered by mistake',...hr,scope:all})).removed,true);
 assert.deepEqual((await db.query('SELECT delete_reason,deleted_by FROM mis_leave_records WHERE id=$1',[dec.id])).rows[0],{delete_reason:'Entered by mistake',deleted_by:'hr.one'});
 clock.now+=1;
});

test('a person moved to another site takes the leave balance, and the leave, along',async t=>{
 const {db,leave,roster,siteOf,hr}=await fixture();
 t.after(()=>db.close());
 for(const key of ['majri ob','sasti ob'])await db.query("INSERT INTO mis_attendance_days(site_key,book_date,site,level,status) SELECT $1,d::date,$1,5,'locked' FROM generate_series('2026-11-01'::date,'2026-11-30'::date,interval '1 day') AS d",[key]);
 // November at Majri: 15 days present, a leave of two days (both paid), locked for salary there.
 await leave.add({site:'Majri OC',number:'2602',body:{fromDate:'2026-11-16',toDate:'2026-11-17',reason:'Family function'},...hr});
 await leave.add({site:'Majri OC',number:'2602',body:{fromDate:'2026-12-02',toDate:'2026-12-02',reason:'Bank work'},...hr});
 for(const which of [1,2])await roster.markFinal({site:'Majri OC',month:'2026-11',roster:which,final:true,...hr});
 await roster.lock({site:'Majri OC',month:'2026-11',...hr});
 const atMajri=(await roster.siteRoster({site:'Majri OC',month:'2026-11'})).people.find(p=>p.number==='2602');
 assert.deepEqual([atMajri.leave.earnedDays,atMajri.leave.paidTaken,atMajri.leave.balance],[15,2,0.05]);
 // HR moves the person to Sasti.
 siteOf[2602]='sasti ob';
 assert.ok(!(await roster.siteRoster({site:'Majri OC',month:'2026-12'})).people.some(p=>p.number==='2602'),'Majri no longer lists the person');
 const november=await roster.siteRoster({site:'Sasti OC',month:'2026-11'});
 assert.ok(!november.people.some(p=>p.number==='2602'),'November is settled at Majri, which locked it: it is not counted again at Sasti');
 const december=(await roster.siteRoster({site:'Sasti OC',month:'2026-12'})).people.find(p=>p.number==='2602');
 assert.deepEqual([december.leave.earnedDays,december.leave.paidTaken,december.leave.balance],[16,2,0.19],'the 15 days and the 2 leaves of Majri came along; one more day was earned at Sasti');
 assert.deepEqual([december.days['2026-12-01'].mark,december.days['2026-12-02'].mark,december.days['2026-12-02'].leaveId!==undefined],['P','LWP',true],'the leave entered at Majri is still the person\'s leave at Sasti');
 // A person new to the site with nothing locked anywhere starts from zero.
 assert.equal((await roster.siteRoster({site:'Sasti OC',month:'2026-12'})).people.filter(p=>p.leave).length,1);
});

test('Leave Master: off the Masters menu (owner, 30 Nov 2026), the routes kept for the roster, a rule changed only with an OTP of a Director',async()=>{
 const login=(pages,extra={})=>({permissions:{separateMisCredentials:true,misDesktopAccess:pages,misAccess:pages,...extra}});
 assert.equal(misPageAllowed(login(['Employee master']),'Leave Master','desktop'),true);
 assert.equal(misPageAllowed(login(['Reports']),'Leave Master','desktop'),false);
 const allowed=(method,path,pages=['Employee master'])=>misRequestAllowed(login(pages),{method,path});
 assert.equal(allowed('GET','/api/leave-master'),true);
 assert.equal(allowed('POST','/api/leave-master'),true);
 assert.equal(allowed('GET','/api/leave-master/people'),true);
 assert.equal(allowed('DELETE','/api/leave-master/12'),true);
 assert.equal(allowed('PUT','/api/leave-master/12'),false);
 assert.equal(allowed('POST','/api/leave-master/change'),true);
 assert.equal(allowed('POST','/api/leave-master/change/verify'),true);
 assert.equal(allowed('PUT','/api/leave-master/rule'),false,'no route changes a rule without the Director\'s OTP');
 assert.equal(allowed('GET','/api/leave-master',['Reports']),false);
 const routes={},add=method=>(path,...steps)=>{routes[method+' '+path]=steps;};
 const requireSession=()=>{},requireAdministrator=()=>{};
 const calls=[];
 registerLeaveMaster({get:add('GET'),post:add('POST'),put:add('PUT'),delete:add('DELETE')},{requireSession,requireAdministrator,getSiteScope:async()=>({sites:['majri ob']}),isAdministrator:session=>session.login==='mis.admin',
  leave:{people:async({site})=>({site,people:[]}),requestChange:async input=>{calls.push(input);return {id:'x',summary:'leave rule of OB',sentTo:['director.one'],channels:['telegram']};}}});
 assert.deepEqual(Object.keys(routes).sort(),['DELETE /api/leave-master/:id','GET /api/leave-master','GET /api/leave-master/people','POST /api/leave-master','POST /api/leave-master/change','POST /api/leave-master/change/verify']);
 assert.ok(!Object.keys(routes).some(key=>key.startsWith('PUT ')),'no direct change of a rule or work type');
 for(const steps of Object.values(routes))assert.deepEqual(steps.slice(0,2),[requireSession,requireAdministrator]);
 const call=async(key,req)=>{const out={};const res={set(){return res;},status(code){out.status=code;return res;},json(body){out.body=body;return res;}};await routes[key].at(-1)({session:{login:'hr.one'},query:{},body:{},...req},res,error=>{out.error=error;});return out;};
 assert.deepEqual((await call('GET /api/leave-master/people',{query:{site:'Majri OB'}})).body,{site:'Majri OC',people:[]});
 assert.equal((await call('GET /api/leave-master/people',{query:{site:'Sasti OC'}})).status,403);
 assert.deepEqual((await call('POST /api/leave-master/change',{body:{what:'rule',workType:'OB',perYear:60,maxAtOnce:12,reason:'A new rule for OB'}})).body.request.sentTo,['director.one']);
 assert.equal((await call('POST /api/leave-master/change',{body:{what:'site-type',site:'Sasti OC',workType:'Coal',reason:'Not a site of this login'}})).status,403,'a site\'s work type is asked only for a site of the login');
 assert.equal(calls.length,1);
 const server=source('server.mjs'),main=source('src/main.jsx');
 assert.ok(server.includes('const leaveMaster=createLeaveMaster({pool,monthPaid:place=>finalRoster.monthPaid(place),approvers:()=>attendanceApproval.approvers(),deliverOtp:request=>approvalOtpDelivery.send(request)});'));
 assert.ok(server.includes('leaveFor:place=>leaveMaster.forSite(place)'));
 assert.doesNotMatch(main,/'Leave Master'|<LeaveMaster /);
 assert.doesNotMatch(source('src/mis-navigation.mjs'),/leave-master/);
});
