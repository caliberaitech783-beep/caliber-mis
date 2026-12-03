import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRoster,halfDayAsPresent,halfDayPresentOn} from '../shared/final-roster.mjs';

// Owner, 3 Dec 2026: "MAKE HD TO P FOR EVERY USER ATTENDENCE WHERE U SEE THIS"; he chose P and a full day paid, every month.
const PEOPLE=[{number:'3417',name:'Mahesh Kumar',designation:'Welder'}];
const roster=(month,more={})=>buildRoster({site:'Majri OC',month,today:'2027-01-31',people:PEOPLE,env:{},...more});
const person=r=>r.people.find(p=>p.number==='3417');
const punch=(date,inTime,outTime)=>({caliberCode:'CMPL3417',date,inTime,outTime,site:'Majri OC'});

test('the rule is on unless the setting says off', () => {
 assert.equal(halfDayPresentOn({}),true);
 assert.equal(halfDayPresentOn({FINAL_ROSTER_HD_PRESENT:'off'}),false);
 assert.equal(halfDayAsPresent({mark:'HD',note:'x'}).mark,'P');
 assert.equal(halfDayAsPresent({mark:'HD',note:'x'}).asPresent,'HD');
 assert.match(halfDayAsPresent({mark:'HD',note:'x'}).note,/half day counted present/);
 assert.equal(halfDayAsPresent({mark:'HD'},false).mark,'HD');
 for(const mark of ['P','A','MP','OD','PH','L','LWP','PH-W'])assert.equal(halfDayAsPresent({mark}).mark,mark);
});

test('a short punch, an HR decision of half day and HR Pulse HD are all P and paid whole, in December and later', () => {
 const r=roster('2026-12',{
  punches:[punch('2026-12-02','08:00','12:00'),punch('2026-12-03','08:00','')],
  sanctions:[{number:'3417',date:'2026-12-03',decision:'HD',by:'hr',name:'HR'}],
  finalAttendance:[{caliberCode:'CMPL3417',date:'2026-12-04',status:'HD'}]});
 for(const d of ['02','03','04']){const day=person(r).days['2026-12-'+d];assert.equal(day.mark,'P');assert.equal(day.asPresent,'HD');}
 assert.equal(person(r).payableDays,3);
 assert.equal(r.summary.halfDays,0);
 const jan=roster('2027-01',{punches:[punch('2027-01-05','08:00','11:00')]});
 assert.equal(person(jan).days['2027-01-05'].mark,'P');assert.equal(person(jan).payableDays,1);
});

test('the setting off pays HD as half a day again', () => {
 const r=roster('2026-12',{punches:[punch('2026-12-02','08:00','12:00')],env:{FINAL_ROSTER_HD_PRESENT:'off'}});
 assert.equal(person(r).days['2026-12-02'].mark,'HD');assert.equal(person(r).payableDays,0.5);
});
