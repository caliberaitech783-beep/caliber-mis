import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRoster,outOnlyPunch,punchMark} from '../shared/final-roster.mjs';

const person={number:'18512',name:'Rajnish Kumar Giri',designation:'Assistant Manager - HR'};
const punch=(site,date,inTime,outTime)=>({caliberCode:'CMLL18512',site,date,inTime,outTime});
const dayOf=(roster,date)=>roster.people[0].days[date];
const roster=(site,month,punches,more={})=>buildRoster({site,month,today:'2027-01-31',people:[person],punches,
  env:{FINAL_ROSTER_PRESENT_UNTIL:'off'},...more});

test('OUT-only is P up to 30 Nov 2026 (owner, 3 Dec 2026) and MP from 1 Dec 2026 (14 Dec 2026), at every site; IN-only remains MP',()=>{
 assert.equal(outOnlyPunch({inTime:'',outTime:'18:46'}),true);
 assert.equal(outOnlyPunch({inTime:'08:00',outTime:''}),false);
 assert.equal(punchMark({inTime:'',outTime:'18:46'},undefined,'2026-11-30'),'P');
 assert.equal(punchMark({inTime:'',outTime:'18:46'},undefined,'2026-12-01'),'MP');
 assert.equal(punchMark({inTime:'08:00',outTime:''}),'MP');
 for(const [site,date] of [['Majri OC','2026-12-13'],['Sasti OC','2027-01-03'],['Dudhichua East','2027-01-13']]){
  const month=date.slice(0,7),out=dayOf(roster(site,month,[punch(site,date,'','18:46')]),date);
  assert.deepEqual([out.mark,out.outOnly,out.punchMark,out.single],['MP',undefined,'MP',true]);
  const decided=dayOf(roster(site,month,[punch(site,date,'','18:46')],{sanctions:[{number:'18512',date,decision:'P',name:'HR',reason:'On duty, per register'}]}),date);
  assert.equal(decided.mark,'P','HR can decide it, as an IN-only day');
 }
 for(const [site,date] of [['Majri OC','2026-11-13'],['Sasti OC','2026-11-30']]){
  const month=date.slice(0,7),out=dayOf(roster(site,month,[punch(site,date,'','18:46')]),date);
  assert.deepEqual([out.mark,out.outOnly,out.punchMark],['P',true,'P']);
  assert.match(out.note,/unmatched OUT punch counted present at every site/);
  assert.equal(dayOf(roster(site,month,[punch(site,date,'08:00','')]),date).mark,'MP');
 }
});

test('OUT-only changes a locked HR A to P up to 30 Nov 2026, never later; no-punch and IN-only A stay A',()=>{
 for(const date of ['2026-11-13','2026-12-13','2027-01-13']){
  const site='Majri OC',month=date.slice(0,7),finalAttendance=[{caliberCode:'CMLL18512',date,status:'A'}];
  const out=dayOf(roster(site,month,[punch(site,date,'','18:46')],{finalAttendance}),date);
  assert.deepEqual([out.mark,out.asPresent,out.final,out.outOnly],date<'2026-12-01'?['P','A',true,true]:['A',undefined,true,undefined]);
  assert.equal(dayOf(roster(site,month,[punch(site,date,'08:00','')],{finalAttendance}),date).mark,'A');
  assert.equal(dayOf(roster(site,month,[],{finalAttendance}),date).mark,'A');
 }
});
