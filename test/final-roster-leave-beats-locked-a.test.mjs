// Approved leave wins over a locked A (hard rule, owner, 5 Dec 2026, "plz put a hard rule"). Found on Gauri Pauni OC's
// November roster: CMLL18726's leave of 1–10 Nov was approved in HR Pulse, yet HR Pulse's Final Attendance had locked the
// ten days as A (two Employee Master lines shared his number, so HR Pulse read no leave for him), and the roster kept the A.
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRoster,leaveBeatsLockedA} from '../shared/final-roster.mjs';

const people=[{number:'18726',name:'Staff One',designation:'SUPERVISOR'}];
const OFF={FINAL_ROSTER_PRESENT_UNTIL:'off',FINAL_ROSTER_CLOSE_ON:'off',FINAL_ROSTER_PL_BALANCE_FROM:'off'};
const hrLeave=(from,to,extra={})=>({id:'hr:1',number:'18726',from,to,reason:'HR Pulse',source:'hr',paid:'Yes',asWorking:true,...extra});
const range=(from,to,month='2026-11')=>{const out=[];for(let d=from;d<=to;d++)out.push(month+'-'+String(d).padStart(2,'0'));return out;};
const locked=(from,to,status='A',month='2026-11')=>range(from,to,month).map(date=>({number:'18726',date,status}));
const roster=(extra={})=>buildRoster({site:'Gauri Pauni OC (2nd)',month:'2026-11',today:'2026-12-05',people,holidays:[],env:OFF,...extra}).people[0];
const marks=(row,from,to,month)=>range(from,to,month).map(d=>row.days[d].mark);

test('leave of 1–10 Nov approved in HR Pulse, the ten days locked as A: all ten are PL and paid',()=>{
 const row=roster({finalAttendance:locked(1,30),leaves:[hrLeave('2026-11-01','2026-11-10')]});
 assert.deepEqual(marks(row,1,10),Array(10).fill('L'));
 assert.deepEqual(marks(row,11,13),['A','A','A'],'no leave on these dates: the locked A stays');
 const first=row.days['2026-11-01'];
 assert.equal(first.leaveOverLockedA,true);
 assert.match(first.note,/Final Attendance from HR Pulse: A · leave approved in HR Pulse \(HR Pulse\) wins over the locked A/);
 assert.equal(row.counts.L,10);
 assert.equal(row.payableDays,10);
});

test('without an approved leave the locked A stays A',()=>{
 const row=roster({finalAttendance:locked(1,10)});
 assert.deepEqual(marks(row,1,10),Array(10).fill('A'));
 assert.equal(row.days['2026-11-01'].leaveOverLockedA,undefined);
});

test('the 10 PL days of the month still apply: leave 1–13 over locked A is 10 PL and 3 A',()=>{
 const row=roster({finalAttendance:locked(1,13),leaves:[hrLeave('2026-11-01','2026-11-13')]});
 assert.deepEqual(marks(row,1,13),[...Array(10).fill('L'),'A','A','A']);
 assert.match(row.days['2026-11-11'].note,/beyond 10 days of PL in the month/);
 assert.equal(row.payableDays,10);
});

test('a holiday inside the leave, locked as A, is a PL day of the leave and counts in the 10',()=>{
 const holidays=[{date:'2026-11-09',name:'Deepawali',scope:'*'}];
 const row=roster({holidays,finalAttendance:locked(1,11),leaves:[hrLeave('2026-11-01','2026-11-11')]});
 assert.deepEqual(marks(row,1,11),[...Array(10).fill('L'),'A']);
 assert.equal(row.days['2026-11-09'].mark,'L');
 assert.equal(row.counts.PH||0,0);
});

test('leave waiting for approval, a half day and an unpaid type leave the locked A',()=>{
 for(const extra of [{pending:true},{halfDay:true},{asWorking:false,paid:'No'}]){
  const row=roster({finalAttendance:locked(1,3),leaves:[hrLeave('2026-11-01','2026-11-03',extra)]});
  assert.deepEqual(marks(row,1,3),['A','A','A'],JSON.stringify(extra));
  assert.equal(row.days['2026-11-01'].leaveOverLockedA,undefined);
 }
});

test('a comp off approved in HR Pulse wins over the locked A too',()=>{
 const row=roster({finalAttendance:locked(5,5),leaves:[hrLeave('2026-11-05','2026-11-05',{compOff:true,asWorking:false})]});
 assert.equal(row.days['2026-11-05'].mark,'L');
 assert.match(row.days['2026-11-05'].note,/comp off approved in HR Pulse/);
});

test('a day HR Pulse locked as worked inside the leave stays worked',()=>{
 const finalAttendance=[...locked(1,4),...locked(5,5,'P'),...locked(6,10)];
 const row=roster({finalAttendance,leaves:[hrLeave('2026-11-01','2026-11-10')]});
 assert.deepEqual(marks(row,1,10),['L','L','L','L','P','L','L','L','L','L']);
});

test('a Leave Master entry made in Pulse-II does not touch a locked A',()=>{
 const row=roster({finalAttendance:locked(1,3),leaveRule:{perYear:50,maxAtOnce:12},leaveOpening:new Map([['18726',{balance:5,earned:5,paidTaken:0}]]),
  leaves:[{id:7,number:'18726',from:'2026-11-01',to:'2026-11-03',reason:'Family function'}]});
 assert.deepEqual(marks(row,1,3),['A','A','A']);
});

test('on the PL balance (December 2026): paid from the balance, A beyond it, A with no balance',()=>{
 const ON={...OFF,FINAL_ROSTER_PL_BALANCE_FROM:'2026-12'};
 const base={month:'2026-12',today:'2027-01-02',env:ON,finalAttendance:locked(1,10,'A','2026-12'),leaves:[hrLeave('2026-12-01','2026-12-10')]};
 const five=roster({...base,plBalances:new Map([['18726',{allocated:5,type:'PL Paid Leave',period:'LEAVE YEAR 2026'}]])});
 assert.deepEqual(marks(five,1,10,'2026-12'),[...Array(5).fill('L'),...Array(5).fill('A')]);
 assert.equal(five.days['2026-12-06'].plBeyond,true);
 const none=roster({...base,plBalances:new Map(),plBalancesRead:true});
 assert.deepEqual(marks(none,1,10,'2026-12'),Array(10).fill('A'));
 assert.match(none.days['2026-12-01'].note,/no PL balance in HR Pulse Leave Allocation/);
});

test('leaveBeatsLockedA: only a whole-day approved leave of a paid kind from HR Pulse',()=>{
 assert.equal(leaveBeatsLockedA(hrLeave('2026-11-01','2026-11-02')),true);
 assert.equal(leaveBeatsLockedA(hrLeave('2026-11-01','2026-11-02',{compOff:true})),true);
 assert.equal(leaveBeatsLockedA(hrLeave('2026-11-01','2026-11-02',{pending:true})),false);
 assert.equal(leaveBeatsLockedA(hrLeave('2026-11-01','2026-11-02',{halfDay:true})),false);
 assert.equal(leaveBeatsLockedA(hrLeave('2026-11-01','2026-11-02',{paid:'No'})),false);
 assert.equal(leaveBeatsLockedA({id:7,number:'18726',from:'2026-11-01',to:'2026-11-02'}),false);
 assert.equal(leaveBeatsLockedA(null),false);
});
