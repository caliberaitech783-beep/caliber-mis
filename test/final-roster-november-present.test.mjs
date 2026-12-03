import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRoster,presentUntil,asPresent,PRESENT_UNTIL_DEFAULT} from '../shared/final-roster.mjs';

// Owner, 3 Dec 2026: miss punch, half day and OD are present for November 2026 only; December keeps the rules.
// Then: "make mp as full day attendence, single punch as full day attendence, for all sites till nov 2026".
const PEOPLE=[{number:'3417',name:'Mahesh Kumar',designation:'Welder'}];
const roster=(month,punches,more={})=>buildRoster({site:'Majri OC',month,today:'2026-12-31',people:PEOPLE,punches,env:{},...more});
const dayOf=(r,date)=>r.people.find(p=>p.number==='3417').days[date];
const punch=(date,inTime,outTime)=>({caliberCode:'CMPL3417',date,inTime,outTime,site:'Majri OC'});

test('the rule runs up to and including November 2026 by default', () => {
 assert.equal(PRESENT_UNTIL_DEFAULT,'2026-11');
 assert.equal(presentUntil({}),'2026-11');
 assert.equal(presentUntil({FINAL_ROSTER_PRESENT_UNTIL:'off'}),'');
 assert.equal(presentUntil({FINAL_ROSTER_PRESENT_UNTIL:'2026-12'}),'2026-12');
});

test('asPresent turns MP, HD, OD and every single punch into P up to the month only', () => {
 for(const mark of ['MP','HD','OD']){
  const day=asPresent({mark,note:'x'},'2026-11-05','2026-11');
  assert.equal(day.mark,'P');assert.equal(day.asPresent,mark);assert.match(day.note,/up to November 2026/);
  assert.equal(asPresent({mark,note:'x'},'2026-12-05','2026-11').mark,mark);
  assert.equal(asPresent({mark,note:'x'},'2026-11-05','').mark,mark);
 }
 assert.equal(asPresent({mark:'A',single:true,note:'x'},'2026-11-05','2026-11').mark,'P');
 assert.match(asPresent({mark:'A',single:true,note:'x'},'2026-11-05','2026-11').note,/HR had decided A/);
 for(const mark of ['A','PH','L','LWP','P','PH-W'])assert.equal(asPresent({mark},'2026-11-05','2026-11').mark,mark);
 assert.equal(asPresent({mark:'PH-W',single:true},'2026-11-05','2026-11').mark,'PH-W');
});

test('a November roster pays MP, HD, OD and decided single punches as whole present days', () => {
 const novPunches=[punch('2026-11-02','08:00',''),punch('2026-11-03','08:00','12:00'),punch('2026-11-04','08:00','17:00'),punch('2026-11-06','','17:00'),punch('2026-11-07','08:00','')];
 const sanctions=[{number:'3417',date:'2026-11-06',decision:'A',by:'hr',name:'HR'},{number:'3417',date:'2026-11-07',decision:'HD',by:'hr',name:'HR'}];
 const r=roster('2026-11',novPunches,{odStaff:[{number:'3417',from:'2026-11-05',to:'2026-11-05'}],sanctions});
 assert.equal(dayOf(r,'2026-11-02').asPresent,'MP');
 assert.equal(dayOf(r,'2026-11-03').asPresent,'HD');
 assert.equal(dayOf(r,'2026-11-04').asPresent,undefined);
 assert.equal(dayOf(r,'2026-11-05').asPresent,'OD');
 assert.equal(dayOf(r,'2026-11-06').asPresent,'A');
 assert.equal(dayOf(r,'2026-11-07').asPresent,'HD');
 for(const d of ['02','03','04','05','06','07'])assert.equal(dayOf(r,'2026-11-'+d).mark,'P');
 assert.equal(dayOf(r,'2026-11-08').mark,'A');
 assert.equal(r.people.find(p=>p.number==='3417').payableDays,6);
 assert.equal(r.summary.missPunch,0);assert.equal(r.summary.roster2Open,0);assert.equal(r.summary.halfDays,0);
});

test('a single punch HR Pulse locked as A is P in November, and stays A in December', () => {
 // Owner, 3 Dec 2026 ("Haan, P karo"): Majri OC had 9 such days that stayed A.
 const nov=roster('2026-11',[punch('2026-11-09','09:00',''),punch('2026-11-10','08:00','17:00'),punch('2026-11-12','','19:00')],
  {finalAttendance:[{caliberCode:'CMPL3417',date:'2026-11-09',status:'A'},{caliberCode:'CMPL3417',date:'2026-11-11',status:'A'},{caliberCode:'CMPL3417',date:'2026-11-12',status:'P'}]});
 const d9=dayOf(nov,'2026-11-09');
 assert.equal(d9.mark,'P');assert.equal(d9.asPresent,'A');assert.equal(d9.final,true);assert.match(d9.note,/single punch/);
 assert.equal(dayOf(nov,'2026-11-11').mark,'A','an HR Pulse A with no punch stays A');
 assert.equal(dayOf(nov,'2026-11-12').mark,'P');assert.equal(dayOf(nov,'2026-11-12').asPresent,undefined);
 const dec=roster('2026-12',[punch('2026-12-09','09:00','')],{finalAttendance:[{caliberCode:'CMPL3417',date:'2026-12-09',status:'A'}]});
 assert.equal(dayOf(dec,'2026-12-09').mark,'A');assert.equal(dayOf(dec,'2026-12-09').single,undefined);
});

test('December keeps MP and OD as they are; HD is P by the half-day rule', () => {
 const decPunches=[punch('2026-12-02','08:00',''),punch('2026-12-03','08:00','12:00')];
 const r=roster('2026-12',decPunches,{odStaff:[{number:'3417',from:'2026-12-05',to:'2026-12-05'}]});
 assert.equal(dayOf(r,'2026-12-02').mark,'MP');
 assert.equal(dayOf(r,'2026-12-03').mark,'P');assert.equal(dayOf(r,'2026-12-03').asPresent,'HD');
 const off=roster('2026-12',decPunches,{env:{FINAL_ROSTER_HD_PRESENT:'off'}});
 assert.equal(dayOf(off,'2026-12-03').mark,'HD');
 assert.equal(dayOf(r,'2026-12-05').mark,'OD');
 assert.equal(r.summary.missPunch,1);
});

test('the setting off gives November its ordinary rules back', () => {
 const r=roster('2026-11',[punch('2026-11-02','08:00','')],{env:{FINAL_ROSTER_PRESENT_UNTIL:'off'}});
 assert.equal(dayOf(r,'2026-11-02').mark,'MP');
});
