// Public holidays in Attendance Month-wise (owner, 3 Dec 2026, Majri OC, CMPL21365 ABDUL MAJID): Salary Processing paid
// 23 days (22 duties from 9 to 30 Nov and the PH of 8 Nov, Rule 2); the register showed only 22. He chose "23 is right",
// so the register shows the PH the salary pays, with the Final Attendance Roster's rule.
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildAttendanceRegister} from '../src/attendance-register-model.mjs';
import {createRegisterHolidays,holidaysOfScope,joiningsOfScope,registerRegisterHolidays} from '../server/routes/register-holidays.mjs';

const MAJRI='majri ob';
const duty=(who,date,shift='S1')=>({id:[who,date,shift].join('|'),date,shift,site:'Majri OC',siteKey:MAJRI,employeeKey:'CMLL'+who,employeeId:'CMLL'+who,caliberCode:'CMLL'+who,
 employeeName:'Driver '+who,category:'Tipper Driver',equipment:'Tipper',doors:'T-'+who,logBook:'VLB',flag:'normal',flagLabel:'Normal duty',hours:8,trips:10,km:50,books:'B'});
const dates=['2026-11-06','2026-11-07','2026-11-08','2026-11-09','2026-11-10'];
const sites=[{siteKey:MAJRI,site:'Majri OC'}];
const diwali=[{date:'2026-11-08',name:'Diwali',scope:'Majri OC'}];
const build=({duties,holidays=diwali,locked=dates})=>buildAttendanceRegister({duties,sites,from:dates[0],to:dates.at(-1),today:'2026-12-03',
 lockedDays:locked.map(d=>MAJRI+'|'+d),holidays}).register(MAJRI);
const person=(rows,who)=>rows.find(p=>p.caliberCode==='CMLL'+who);
const codes=p=>p.cells.map(c=>c.code).join(' ');

test('Rule 2: absent before, PH not worked, present after → PH-P, the register counts what the salary pays (CMPL21365)',()=>{
 const p=person(build({duties:[duty('21365','2026-11-09'),duty('21365','2026-11-10')]}),'21365');
 assert.equal(codes(p),'A A PH-P P1 P1');
 assert.equal(p.present,2);assert.equal(p.phPaid,1);assert.equal(p.payable,3);assert.equal(p.absent,2,'the holiday is no longer an absent day');
 assert.match(p.cells[2].paidBy,/2026-11-09/);
});

test('joined 9 Nov (owner, 4 Dec 2026): the 8 Nov holiday is before the first working day, PH not paid, as the salary pays it',()=>{
 const rows=buildAttendanceRegister({duties:[duty('21365','2026-11-09'),duty('21365','2026-11-10')],sites,from:dates[0],to:dates.at(-1),today:'2026-12-03',
  lockedDays:dates.map(d=>MAJRI+'|'+d),holidays:diwali,joinings:[{number:'21365',date:'2026-11-09'}]}).register(MAJRI);
 const p=person(rows,'21365');
 assert.equal(codes(p),'A A A P1 P1','not paid: shown A (owner, 6 Dec 2026)');assert.equal(p.cells[2].holiday,'Diwali');assert.equal(p.phPaid,0);assert.equal(p.payable,2);
 const other=buildAttendanceRegister({duties:[duty('7','2026-11-09')],sites,from:dates[0],to:dates.at(-1),today:'2026-12-03',
  lockedDays:dates.map(d=>MAJRI+'|'+d),holidays:diwali,joinings:[{number:'21365',date:'2026-11-09'}]}).register(MAJRI);
 assert.equal(codes(person(other,'7')),'A A PH-P P1 A','another person\'s joining date changes nothing');
});

test('the joining dates: HR Pulse\'s are read with the holidays and only the login\'s sites are sent',async()=>{
 const pool={query:async sql=>/to_regclass/.test(sql)?{rows:[{ok:false}]}:{rows:[]}};
 const reader=createRegisterHolidays({pool,hrLeaveOd:async()=>({holidays:[],joinings:[{employeeCode:'CMPL21365',number:'21365',date:'2026-11-09',site:'Majri OC'},
  {number:'4444',date:'2026-11-10',site:'Jayant OC'},{number:'',date:'2026-11-10',site:'Majri OC'},{number:'5',date:'9 Nov',site:'Majri OC'}]})});
 const answer=await reader.read({from:'2026-11-01',to:'2026-11-30'});
 assert.deepEqual(answer.joinings.map(j=>j.number),['21365','4444']);
 assert.deepEqual(joiningsOfScope(answer.joinings,{sites:['majri ob']}),[{number:'21365',date:'2026-11-09'}]);
 assert.deepEqual(joiningsOfScope([{number:'1',date:'2026-11-09',site:''}],{sites:null}),[],'a joining date with no site is not sent');
});

test('Rule 2 the other way: present the day before only → PH-P',()=>{
 const p=person(build({duties:[duty('7','2026-11-06'),duty('7','2026-11-07')]}),'7');
 assert.equal(codes(p),'P1 P1 PH-P A A');assert.equal(p.payable,3);
});

test('Rule 3: absent on both sides → not paid, shown A (owner, 6 Dec 2026: "do not show PH if not paid, show A")',()=>{
 const p=person(build({duties:[duty('8','2026-11-06')]}),'8');
 assert.equal(codes(p),'P1 A A A A');assert.equal(p.phPaid,0);assert.equal(p.payable,1);assert.equal(p.holiday,0);assert.equal(p.cells[2].unpaidHoliday,true);
 const open=person(build({duties:[duty('8','2026-11-06')],locked:dates.filter(d=>d!=='2026-11-09')}),'8');
 assert.equal(open.cells[2].code,'PH','the day after is not locked yet: the holiday stays PH');
});

test('Rule 1: worked on the PH stays a duty day (PH worked), not counted twice here',()=>{
 const p=person(build({duties:[duty('9','2026-11-08','S2')]}),'9');
 assert.equal(codes(p),'A A P2 A A');assert.equal(p.cells[2].holidayWorked,'Diwali');assert.equal(p.payable,1);
});

test('a holiday not locked yet stays ?; another site\'s holiday and no holiday list change nothing',()=>{
 assert.equal(codes(person(build({duties:[duty('1','2026-11-09')],locked:dates.filter(d=>d!=='2026-11-08')}),'1')),'A A ? P1 A');
 assert.equal(codes(person(build({duties:[duty('1','2026-11-09')],holidays:[{date:'2026-11-08',name:'Local',scope:'Jayant OC'}]}),'1')),'A A A P1 A');
 const p=person(build({duties:[duty('1','2026-11-09')],holidays:[]}),'1');
 assert.equal(codes(p),'A A A P1 A');assert.equal(p.payable,1);
});

test('the holidays read: Pulse-II calendar and HR Pulse Holiday Master, kept a while; HR not answering only leaves HR out',async()=>{
 let hrCalls=0,fail=false;
 const pool={query:async sql=>/to_regclass/.test(sql)?{rows:[{ok:true}]}:{rows:[{date:'2026-11-08',name:'Diwali',scope:'*'}]}};
 const reader=createRegisterHolidays({pool,hrLeaveOd:async()=>{hrCalls++;if(fail)throw new Error('HR did not answer.');return {holidays:[{date:'2026-11-08',name:'Diwali',site:'Majri OC'},{date:'bad',site:'x'}]};}});
 const first=await reader.read({from:'2026-11-01',to:'2026-11-30'});
 assert.deepEqual(first.holidays.map(h=>h.scope),['*','Majri OC']);assert.equal(first.hrRead,true);
 await reader.read({from:'2026-11-01',to:'2026-11-30'});assert.equal(hrCalls,1,'kept');
 fail=true;const other=await reader.read({from:'2026-12-01',to:'2026-12-02'});
 assert.equal(other.hrRead,false);assert.deepEqual(other.holidays.map(h=>h.scope),['*']);
 assert.deepEqual(holidaysOfScope([{scope:'*'},{scope:'WCL'},{scope:'Majri OC'},{scope:'Jayant OC'}],{sites:['majri ob']}).map(h=>h.scope).includes('Jayant OC'),false);
});

test('the route refuses bad dates and gives the login its sites\' holidays',async()=>{
 const routes={};const app={get:(path,...handlers)=>{routes[path]=handlers;}};
 registerRegisterHolidays(app,{pool:null,protect:[],holidays:{read:async()=>({holidays:[{date:'2026-11-08',name:'Diwali',scope:'Majri OC'},{date:'2026-11-08',name:'X',scope:'Jayant OC'}],hrRead:true,error:''})}});
 const call=async query=>{let status=200,body;const res={set(){return res;},status(code){status=code;return res;},json(b){body=b;return res;}};
  await routes['/api/reports/manpower/holidays'].at(-1)({query,logBookScope:{sites:['majri ob']}},res,e=>{throw e;});return {status,body};};
 assert.equal((await call({from:'2026-11-01',to:'2026-12-15'})).status,400);
 const ok=await call({from:'2026-11-01',to:'2026-11-30'});
 assert.equal(ok.status,200);assert.deepEqual(ok.body.holidays.map(h=>h.name),['Diwali']);
});
