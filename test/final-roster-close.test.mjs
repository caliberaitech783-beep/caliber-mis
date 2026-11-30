// Testing close of the Final Attendance Roster (30 Nov 2026): trip cards were approved only for 1 to 20 Nov 2026, so the
// November 2026 roster closes on 20 Nov and can be marked final and locked for salary from 21 Nov.
// FINAL_ROSTER_CLOSE_ON=YYYY-MM-DD moves the close day, =off gives every month whole.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ROSTER_CLOSE_DEFAULT,rosterCloseDay,rosterRange,monthDays,monthEnded,buildRoster,finalRefusal,lockRefusal} from '../shared/final-roster.mjs';

test('November 2026 closes on 20 Nov by default',()=>{
 assert.equal(ROSTER_CLOSE_DEFAULT,'2026-11-20');
 const env={};
 assert.equal(rosterCloseDay(env),'2026-11-20');
 assert.deepEqual(rosterRange('2026-11',env),{from:'2026-11-01',to:'2026-11-20',closesOn:'2026-11-20'});
 assert.equal(monthDays('2026-11',env).length,20);
 assert.equal(monthEnded('2026-11','2026-11-20',env),false);
 assert.equal(monthEnded('2026-11','2026-11-21',env),true,'final and lock open from 21 Nov');
 assert.equal(monthEnded('2026-11','2026-11-30',env),true);
});

test('other months stay whole; the setting moves or ends the close',()=>{
 assert.deepEqual(rosterRange('2026-12',{}),{from:'2026-12-01',to:'2026-12-31'});
 assert.equal(rosterRange('2026-11',{FINAL_ROSTER_CLOSE_ON:'off'}).to,'2026-11-30');
 assert.equal(monthEnded('2026-11','2026-11-30',{FINAL_ROSTER_CLOSE_ON:'OFF'}),false);
 assert.deepEqual(rosterRange('2026-12',{FINAL_ROSTER_CLOSE_ON:'2026-12-15'}),{from:'2026-12-01',to:'2026-12-15',closesOn:'2026-12-15'});
 assert.equal(rosterRange('2026-11',{FINAL_ROSTER_CLOSE_ON:'2026-12-15'}).to,'2026-11-30');
 assert.equal(rosterRange('2026-11',{FINAL_ROSTER_CLOSE_ON:'2026-11-30'}).closesOn,undefined,'the last day is the whole month');
 assert.equal(rosterCloseDay({FINAL_ROSTER_CLOSE_ON:'junk'}),'2026-11-20');
});

test('a roster of 1 to 20 Nov with every day locked can be marked final and locked on 30 Nov',()=>{
 const saved=process.env.FINAL_ROSTER_CLOSE_ON;delete process.env.FINAL_ROSTER_CLOSE_ON;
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

test('the routes and the screen use the roster range',()=>{
 const route=readFileSync(new URL('../server/routes/final-roster.mjs',import.meta.url),'utf8');
 assert.match(route,/range:rosterRange\(month\)/);
 assert.match(route,/closesOn:range\.closesOn/);
 assert.match(readFileSync(new URL('../src/final-roster.jsx',import.meta.url),'utf8'),/roster\.closesOn/);
});
