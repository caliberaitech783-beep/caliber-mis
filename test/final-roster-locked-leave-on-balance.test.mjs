// A leave day HR Pulse's Final Attendance locked as "L" is paid from the PL balance like every other leave day
// (owner, 5 Dec 2026: "YES NO BALANCE= ABSENT ... MAKE IT VERY SIMPLE IF A PERSON HAS 15 LEAVE BALANCE AND HE USES 12 THEN
// NO ABSENT TO HIM AND POST 12 BEING USED, 3 WILL BE BALANCE").
// Found on the live rosters the night the rule went live (6 Dec 2026, read only): Gauri Pauni OC (236 days) and Dudhichua
// East OC (152 days) kept every staff leave day that HR Pulse had locked as "L" as paid PL, with no balance, no 10-day
// limit and nothing taken from the balance, while the six other sites showed A for a person with no balance. HR Pulse
// locked approved leave as "L" before it had the "PL" mark; the balance looked only at "PL".
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRoster} from '../shared/final-roster.mjs';

const people=[{number:'5001',name:'Staff One',designation:'CLERK'}];
const ON={FINAL_ROSTER_PRESENT_UNTIL:'off',FINAL_ROSTER_CLOSE_ON:'off',FINAL_ROSTER_PL_BALANCE_FROM:'2026-11'};
const OFF={...ON,FINAL_ROSTER_PL_BALANCE_FROM:'off'};
const balance=allocated=>new Map([['5001',{allocated,type:'PL Paid Leave',period:'LEAVE YEAR 2026'}]]);
const range=(from,to)=>{const out=[];for(let d=from;d<=to;d++)out.push('2026-11-'+String(d).padStart(2,'0'));return out;};
const locked=(from,to,status='L')=>range(from,to).map(date=>({number:'5001',date,status}));
const roster=(extra={})=>buildRoster({site:'Gauri Pauni OC (2nd)',month:'2026-11',today:'2026-12-06',people,holidays:[],env:ON,plBalancesRead:true,...extra}).people[0];
const marks=(row,from,to)=>range(from,to).map(d=>row.days[d].mark);

test('balance 15, 12 days locked as L: all 12 are PL and paid, 3 are left',()=>{
 const row=roster({plBalances:balance(15),finalAttendance:locked(1,12)});
 assert.deepEqual(marks(row,1,12),Array(12).fill('L'));
 assert.match(row.days['2026-11-01'].note,/Final Attendance from HR Pulse: L · paid from the PL balance; 14 left/);
 assert.match(row.days['2026-11-12'].note,/paid from the PL balance; 3 left/);
 assert.equal(row.leave.balance,3);
 assert.equal(row.payableDays,12);
});

test('no balance in HR Pulse: every day locked as L is A',()=>{
 const row=roster({plBalances:new Map(),finalAttendance:locked(1,12)});
 assert.deepEqual(marks(row,1,12),Array(12).fill('A'));
 assert.match(row.days['2026-11-01'].note,/Final Attendance from HR Pulse: L · no PL balance in HR Pulse Leave Allocation: A, not paid/);
 assert.equal(row.days['2026-11-01'].plBeyond,true);
 assert.equal(row.payableDays,0);
});

test('balance 5, 8 days locked as L: 5 PL, then 3 A beyond the balance',()=>{
 const row=roster({plBalances:balance(5),finalAttendance:locked(1,8)});
 assert.deepEqual(marks(row,1,8),[...Array(5).fill('L'),'A','A','A']);
 assert.match(row.days['2026-11-06'].note,/beyond the PL balance \(5 in HR Pulse Leave Allocation\)/);
 assert.equal(row.leave.balance,0);
});

test('days locked as L and days locked as PL draw on one balance, in date order',()=>{
 const row=roster({plBalances:balance(6),finalAttendance:[...locked(1,4),...locked(5,8,'PL')]});
 assert.deepEqual(marks(row,1,8),['L','L','L','L','L','L','A','A']);
});

test('a comp off HR Pulse locked (CO) is not leave from the balance: it stays, with or without a balance',()=>{
 const none=roster({plBalances:new Map(),finalAttendance:locked(3,3,'CO')});
 assert.equal(none.days['2026-11-03'].mark,'L');
 const some=roster({plBalances:balance(4),finalAttendance:[...locked(3,3,'CO'),...locked(4,5)]});
 assert.deepEqual(marks(some,3,5),['L','L','L']);
 assert.equal(some.leave.balance,2,'only the two leave days are taken from the balance');
});

test('balance rule switched off: days locked as L keep the 10 PL days a month, as before',()=>{
 const row=roster({env:OFF,plBalances:balance(15),finalAttendance:locked(1,12)});
 assert.deepEqual(marks(row,1,12),[...Array(10).fill('L'),'A','A']);
 assert.match(row.days['2026-11-11'].note,/beyond 10 days of PL in the month/);
});
