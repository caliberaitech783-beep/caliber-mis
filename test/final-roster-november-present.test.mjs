import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRoster,presentMonths,asPresent,PRESENT_MONTHS_DEFAULT} from '../shared/final-roster.mjs';

// Owner, 3 Dec 2026: miss punch, half day and OD are present for November 2026 only; December keeps the rules.
const PEOPLE=[{number:'3417',name:'Mahesh Kumar',designation:'Welder'}];
const roster=(month,punches,more={})=>buildRoster({site:'Majri OC',month,today:'2026-12-31',people:PEOPLE,punches,env:{FINAL_ROSTER_CLOSE_ON:'off'},...more});
const dayOf=(r,date)=>r.people.find(p=>p.number==='3417').days[date];
const punch=(date,inTime,outTime)=>({caliberCode:'CMPL3417',date,inTime,outTime,site:'Majri OC'});

test('November 2026 is the default month', () => {
 assert.equal(PRESENT_MONTHS_DEFAULT,'2026-11');
 assert.deepEqual([...presentMonths({})],['2026-11']);
 assert.deepEqual([...presentMonths({FINAL_ROSTER_PRESENT_MONTHS:'off'})],[]);
 assert.deepEqual([...presentMonths({FINAL_ROSTER_PRESENT_MONTHS:'2026-11, 2026-10'})],['2026-11','2026-10']);
});

test('asPresent turns MP, HD and OD into P in a named month only', () => {
 const months=new Set(['2026-11']);
 for(const mark of ['MP','HD','OD']){
  const day=asPresent({mark,note:'x'},'2026-11-05',months);
  assert.equal(day.mark,'P');assert.equal(day.asPresent,mark);assert.match(day.note,/November 2026 only/);
  assert.equal(asPresent({mark,note:'x'},'2026-12-05',months).mark,mark);
 }
 for(const mark of ['A','PH','L','LWP','P'])assert.equal(asPresent({mark},'2026-11-05',months).mark,mark);
});

test('a November roster pays MP, HD and OD as whole present days', () => {
 const novPunches=[punch('2026-11-02','08:00',''),punch('2026-11-03','08:00','12:00'),punch('2026-11-04','08:00','17:00')];
 const r=roster('2026-11',novPunches,{odStaff:[{number:'3417',from:'2026-11-05',to:'2026-11-05'}],env:{FINAL_ROSTER_CLOSE_ON:'off'}});
 assert.equal(dayOf(r,'2026-11-02').mark,'P');assert.equal(dayOf(r,'2026-11-02').asPresent,'MP');
 assert.equal(dayOf(r,'2026-11-03').mark,'P');assert.equal(dayOf(r,'2026-11-03').asPresent,'HD');
 assert.equal(dayOf(r,'2026-11-04').mark,'P');assert.equal(dayOf(r,'2026-11-04').asPresent,undefined);
 assert.equal(dayOf(r,'2026-11-05').mark,'P');assert.equal(dayOf(r,'2026-11-05').asPresent,'OD');
 const person=r.people.find(p=>p.number==='3417');
 assert.equal(person.payableDays,4);
 assert.equal(r.summary.missPunch,0);assert.equal(r.summary.roster2Open,0);assert.equal(r.summary.halfDays,0);
});

test('December keeps MP, HD and OD as they are', () => {
 const decPunches=[punch('2026-12-02','08:00',''),punch('2026-12-03','08:00','12:00')];
 const r=roster('2026-12',decPunches,{odStaff:[{number:'3417',from:'2026-12-05',to:'2026-12-05'}]});
 assert.equal(dayOf(r,'2026-12-02').mark,'MP');
 assert.equal(dayOf(r,'2026-12-03').mark,'HD');
 assert.equal(dayOf(r,'2026-12-05').mark,'OD');
 assert.equal(r.summary.missPunch,1);
});

test('the setting off gives November its ordinary rules back', () => {
 const r=roster('2026-11',[punch('2026-11-02','08:00','')],{env:{FINAL_ROSTER_PRESENT_MONTHS:'off',FINAL_ROSTER_CLOSE_ON:'off'}});
 assert.equal(dayOf(r,'2026-11-02').mark,'MP');
});
