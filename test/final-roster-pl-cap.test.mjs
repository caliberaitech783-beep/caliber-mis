// Paid leave is at most 10 days a month (owner, 3 Dec 2026): the 11th PL day of a person's month onwards is A.
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRoster,plMonthMax,capPaidLeave,PL_MONTH_MAX_DEFAULT} from '../shared/final-roster.mjs';

const people=[{number:'5001',name:'Staff One',designation:'CLERK'}];
// The 10 PL days a month apply only where the PL balance rule is off (it is on from November 2026 by default).
const env={FINAL_ROSTER_PRESENT_UNTIL:'off',FINAL_ROSTER_PL_BALANCE_FROM:'off'};
const roster=(leaves,extra={})=>buildRoster({site:'Majri OB',month:'2026-11',today:'2026-12-03',people,leaves,env:{...env,...extra}}).people[0];
const hrLeave=(id,from,to)=>({id,number:'5001',from,to,reason:'Personal',source:'hr',paid:'Yes',asWorking:true});

test('the limit is 10 by default, moved or switched off by the Azure setting', () => {
 assert.equal(PL_MONTH_MAX_DEFAULT,10);
 assert.equal(plMonthMax({}),10);
 assert.equal(plMonthMax({FINAL_ROSTER_PL_MONTH_MAX:'8'}),8);
 assert.equal(plMonthMax({FINAL_ROSTER_PL_MONTH_MAX:'off'}),0);
 assert.equal(plMonthMax({FINAL_ROSTER_PL_MONTH_MAX:'junk'}),10);
 assert.equal(capPaidLeave({mark:'L'},9,10).mark,'L');
 assert.equal(capPaidLeave({mark:'L'},10,10).mark,'A');
 assert.equal(capPaidLeave({mark:'P'},10,10).mark,'P');
});

test('one leave of 14 days: days 1 to 10 PL, days 11 to 14 A', () => {
 const row=roster([hrLeave('hr:1','2026-11-03','2026-11-16')]);
 assert.equal(row.counts.L,10);
 for(const d of ['2026-11-03','2026-11-12'])assert.equal(row.days[d].mark,'L',d);
 for(const d of ['2026-11-13','2026-11-14','2026-11-15','2026-11-16']){
  assert.equal(row.days[d].mark,'A',d);assert.equal(row.days[d].plCapped,true);assert.match(row.days[d].note,/beyond 10 days of PL in the month/);
 }
});

test('two leaves in the month count together, in date order', () => {
 const row=roster([hrLeave('hr:1','2026-11-02','2026-11-08'),hrLeave('hr:2','2026-11-20','2026-11-25')]);
 assert.equal(row.counts.L,10);
 assert.equal(row.days['2026-11-22'].mark,'L');
 assert.equal(row.days['2026-11-23'].mark,'A');
 assert.equal(row.days['2026-11-25'].mark,'A');
});

test('10 days or fewer are untouched, and =off removes the limit', () => {
 assert.equal(roster([hrLeave('hr:1','2026-11-03','2026-11-12')]).counts.L,10);
 assert.equal(roster([hrLeave('hr:1','2026-11-03','2026-11-16')],{FINAL_ROSTER_PL_MONTH_MAX:'off'}).counts.L,14);
});

test('a Leave Master day turned to A is given back to the balance', () => {
 const opening=new Map([['5001',{earnedDays:365,paidTaken:0,spellPaid:{}}]]);
 const row=buildRoster({site:'Majri OB',month:'2026-11',today:'2026-12-03',people,env,leaveRule:{perYear:50,maxAtOnce:12},leaveOpening:opening,
  leaves:[{id:7,number:'5001',from:'2026-11-03',to:'2026-11-14',reason:'Village'}]}).people[0];
 assert.equal(row.counts.L,10);
 assert.equal(row.counts.A>=2,true);
 assert.equal(row.leave.paidTaken,10);
 assert.equal(row.leave.monthPaid,10);
});
