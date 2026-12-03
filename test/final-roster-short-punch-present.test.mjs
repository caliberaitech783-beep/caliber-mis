import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRoster,shortPunchHours,shortPunchPresent} from '../shared/final-roster.mjs';

// Owner, 3 Dec 2026 (Majri OC, 13247, A on days his punch was under half his shift): more than 1 hour worked is P,
// for OB staff only, in the biometric (Roster 2).
const PEOPLE=[{number:'13247',name:'Staff Person',designation:'Welder'}];
const roster=(more={})=>buildRoster({site:'Majri OC',month:'2026-12',today:'2027-01-31',people:PEOPLE,env:{},...more});
const day=(r,date)=>r.people.find(p=>p.number==='13247').days[date];
const punch=(date,inTime,outTime)=>({caliberCode:'CMPL13247',date,inTime,outTime,site:'Majri OC'});
const hrA=date=>({caliberCode:'CMPL13247',date,status:'A',site:'Majri OC'});

test('the limit is 1 hour unless the setting moves or ends it', () => {
 assert.equal(shortPunchHours({}),1);
 assert.equal(shortPunchHours({FINAL_ROSTER_SHORT_PUNCH_HOURS:'2'}),2);
 assert.equal(shortPunchHours({FINAL_ROSTER_SHORT_PUNCH_HOURS:'off'}),0);
 assert.equal(shortPunchPresent({mark:'A'},punch('d','08:00','10:00'),0).mark,'A');
});

test('HR Pulse A over a punch of more than 1 hour is P at an OB site', () => {
 const r=roster({punches:[punch('2026-12-02','09:00','11:30'),punch('2026-12-09','22:00','01:00')],finalAttendance:[hrA('2026-12-02'),hrA('2026-12-09')]});
 for(const date of ['2026-12-02','2026-12-09']){
  const d=day(r,date);assert.equal(d.mark,'P');assert.equal(d.asPresent,'A');assert.match(d.note,/counted present \(OB staff\)/);
 }
 assert.equal(r.people[0].payableDays,2);
});

test('1 hour or less, a single punch, no punch, a Coal site and the setting off stay A', () => {
 const r=roster({punches:[punch('2026-12-02','09:00','10:00'),punch('2026-12-03','09:00','')],finalAttendance:[hrA('2026-12-02'),hrA('2026-12-03'),hrA('2026-12-04')]});
 for(const date of ['2026-12-02','2026-12-03','2026-12-04'])assert.equal(day(r,date).mark,'A');
 const more={punches:[punch('2026-12-02','09:00','12:00')],finalAttendance:[hrA('2026-12-02')]};
 assert.equal(day(roster({...more,workType:'Coal'}),'2026-12-02').mark,'A');
 assert.equal(day(roster({...more,env:{FINAL_ROSTER_SHORT_PUNCH_HOURS:'off'}}),'2026-12-02').mark,'A');
});

test('drivers and operators are not touched', () => {
 const r=buildRoster({site:'Majri OC',month:'2026-12',today:'2027-01-31',people:[{number:'13247',name:'D',designation:'Dumper Operator'}],env:{},
  punches:[punch('2026-12-02','09:00','12:00')],locked:new Set(['2026-12-02'])});
 assert.notEqual(day(r,'2026-12-02').shortPunch,3);
});
