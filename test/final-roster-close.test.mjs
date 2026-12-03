// Close of the Final Attendance Roster. From 30 Nov 2026 the November 2026 roster closed on 20 Nov for testing; on
// 3 Dec 2026 the owner made the November muster the whole month (1 to 30 Nov), so no month closes early by default.
// FINAL_ROSTER_CLOSE_ON=YYYY-MM-DD still closes that date's month on that date, =off gives every month whole.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ROSTER_CLOSE_DEFAULT,rosterCloseDay,rosterRange,monthDays,monthEnded,buildRoster,finalRefusal,lockRefusal} from '../shared/final-roster.mjs';

test('November 2026 is the whole month by default',()=>{
 assert.equal(ROSTER_CLOSE_DEFAULT,'');
 const env={};
 assert.equal(rosterCloseDay(env),'');
 assert.deepEqual(rosterRange('2026-11',env),{from:'2026-11-01',to:'2026-11-30'});
 assert.equal(monthDays('2026-11',env).length,30);
 assert.equal(monthEnded('2026-11','2026-11-21',env),false,'21 to 30 Nov belong to the November muster');
 assert.equal(monthEnded('2026-11','2026-11-30',env),false);
 assert.equal(monthEnded('2026-11','2026-12-01',env),true,'final and lock open from 1 Dec');
});

test('other months stay whole; the setting closes a month early or keeps it whole',()=>{
 assert.deepEqual(rosterRange('2026-12',{}),{from:'2026-12-01',to:'2026-12-31'});
 assert.equal(rosterRange('2026-11',{FINAL_ROSTER_CLOSE_ON:'off'}).to,'2026-11-30');
 assert.equal(monthEnded('2026-11','2026-11-30',{FINAL_ROSTER_CLOSE_ON:'OFF'}),false);
 assert.deepEqual(rosterRange('2026-11',{FINAL_ROSTER_CLOSE_ON:'2026-11-20'}),{from:'2026-11-01',to:'2026-11-20',closesOn:'2026-11-20'});
 assert.deepEqual(rosterRange('2026-12',{FINAL_ROSTER_CLOSE_ON:'2026-12-15'}),{from:'2026-12-01',to:'2026-12-15',closesOn:'2026-12-15'});
 assert.equal(rosterRange('2026-11',{FINAL_ROSTER_CLOSE_ON:'2026-12-15'}).to,'2026-11-30');
 assert.equal(rosterRange('2026-11',{FINAL_ROSTER_CLOSE_ON:'2026-11-30'}).closesOn,undefined,'the last day is the whole month');
 assert.equal(rosterCloseDay({FINAL_ROSTER_CLOSE_ON:'junk'}),'');
});

test('with the setting at 20 Nov, a roster of 1 to 20 Nov with every day locked can be marked final and locked on 30 Nov',()=>{
 const saved=process.env.FINAL_ROSTER_CLOSE_ON;process.env.FINAL_ROSTER_CLOSE_ON='2026-11-20';
 try{
  const days=Array.from({length:20},(_,i)=>`2026-11-${String(i+1).padStart(2,'0')}`);
  const roster=buildRoster({site:'Majri OC',month:'2026-11',today:'2026-11-30',people:[{number:'8812',name:'Driver',designation:'Dumper Operator'}],
   duties:days.map(date=>({employeeId:'CMPL8812',date,bookType:'vehicle',trips:4,workingHours:8})),locked:new Set(days)});
  assert.deepEqual(roster.days,days,'the roster holds 1 to 20 Nov only');
  assert.deepEqual(roster.pendingDates,[],'21 to 30 Nov are not waiting for the Directors');
  assert.equal(roster.summary.monthEnded,true);
  assert.equal(finalRefusal(1,{},roster.summary),'');
  assert.equal(finalRefusal(2,{},roster.summary),'');
  assert.equal(lockRefusal({roster1:{by:'hr'},roster2:{by:'hr'}},roster.summary),'');
 }finally{if(saved===undefined)delete process.env.FINAL_ROSTER_CLOSE_ON;else process.env.FINAL_ROSTER_CLOSE_ON=saved;}
});

test('by default the whole of November must be locked by the Directors before Roster 1 is final',()=>{
 const saved=process.env.FINAL_ROSTER_CLOSE_ON;delete process.env.FINAL_ROSTER_CLOSE_ON;
 try{
  const days=Array.from({length:20},(_,i)=>`2026-11-${String(i+1).padStart(2,'0')}`);
  const roster=buildRoster({site:'Majri OC',month:'2026-11',today:'2026-12-03',people:[{number:'8812',name:'Driver',designation:'Dumper Operator'}],
   duties:days.map(date=>({employeeId:'CMPL8812',date,bookType:'vehicle',trips:4,workingHours:8})),locked:new Set(days)});
  assert.equal(roster.days.length,30,'the roster holds 1 to 30 Nov');
  assert.equal(roster.pendingDates.length,10,'21 to 30 Nov wait for the Directors');
  assert.notEqual(finalRefusal(1,{},roster.summary),'');
 }finally{if(saved===undefined)delete process.env.FINAL_ROSTER_CLOSE_ON;else process.env.FINAL_ROSTER_CLOSE_ON=saved;}
});

test('the routes and the screen use the roster range',()=>{
 const route=readFileSync(new URL('../server/routes/final-roster.mjs',import.meta.url),'utf8');
 assert.match(route,/range:rosterRange\(month\)/);
 assert.match(route,/closesOn:range\.closesOn/);
 assert.match(readFileSync(new URL('../src/final-roster.jsx',import.meta.url),'utf8'),/roster\.closesOn/);
});
