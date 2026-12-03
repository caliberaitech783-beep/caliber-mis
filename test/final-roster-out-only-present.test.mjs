import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRoster,outOnlyPunch,punchMark} from '../shared/final-roster.mjs';

const person={number:'18512',name:'Rajnish Kumar Giri',designation:'Assistant Manager - HR'};
const punch=(site,date,inTime,outTime)=>({caliberCode:'CMLL18512',site,date,inTime,outTime});
const dayOf=(roster,date)=>roster.people[0].days[date];
const roster=(site,month,punches,more={})=>buildRoster({site,month,today:'2027-01-31',people:[person],punches,
  env:{FINAL_ROSTER_PRESENT_UNTIL:'off'},...more});

test('owner 3 Dec 2026: OUT-only is P for every site and date; IN-only remains MP',()=>{
 assert.equal(outOnlyPunch({inTime:'',outTime:'18:46'}),true);
 assert.equal(outOnlyPunch({inTime:'08:00',outTime:''}),false);
 assert.equal(punchMark({inTime:'',outTime:'18:46'}),'P');
 assert.equal(punchMark({inTime:'08:00',outTime:''}),'MP');
 for(const [site,date] of [['Majri OC','2026-12-13'],['Sasti OC','2027-01-03'],['Dudhichua East','2027-01-13']]){
  const month=date.slice(0,7),out=dayOf(roster(site,month,[punch(site,date,'','18:46')]),date);
  assert.deepEqual([out.mark,out.outOnly,out.punchMark],['P',true,'P']);
  assert.match(out.note,/unmatched OUT punch counted present at every site/);
  assert.equal(dayOf(roster(site,month,[punch(site,date,'08:00','')]),date).mark,'MP');
 }
});

test('OUT-only changes a locked HR A to P in every month, but no-punch and IN-only A stay A',()=>{
 for(const date of ['2026-11-13','2026-12-13','2027-01-13']){
  const site='Majri OC',month=date.slice(0,7),finalAttendance=[{caliberCode:'CMLL18512',date,status:'A'}];
  const out=dayOf(roster(site,month,[punch(site,date,'','18:46')],{finalAttendance}),date);
  assert.deepEqual([out.mark,out.asPresent,out.final,out.outOnly],['P','A',true,true]);
  assert.equal(dayOf(roster(site,month,[punch(site,date,'08:00','')],{finalAttendance}),date).mark,'A');
  assert.equal(dayOf(roster(site,month,[],{finalAttendance}),date).mark,'A');
 }
});
