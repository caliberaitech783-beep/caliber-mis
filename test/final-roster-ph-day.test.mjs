// Owner, 4 Dec 2026: "ph is added in total attendence ... it should be seen in seperate coloum as ph day ... and it should
// not count in normal attendence ... if employee works on 8th as PH day and his working days are 26 including PH, than it
// should count as working days 26 and PH day 1 .. total working is 27 ... If any employee's OD or VTC is mentioned on PH
// day, it should consider od as 1 present" (asked, he chose: like the PH worked).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildRoster,dayTotals,driverDay,staffDay,finalStaffDay,salaryLines} from '../shared/final-roster.mjs';
import {personDays} from '../shared/payroll-steps.mjs';
import {salaryLine} from '../shared/salary-calc.mjs';

const holiday={name:'Guru Nanak Jayanti'};

test('working days, PH day and total days: 26 working with the PH = 26 + 1 = 27',()=>{
 assert.deepEqual(dayTotals(26,1),{workingDays:26,phDays:1,totalDays:27});
 assert.deepEqual(dayTotals(24.5,0),{workingDays:24.5,phDays:0,totalDays:24.5});
});

test('OD or VTC on a PH is the PH worked, for drivers and other staff',()=>{
 for(const day of [driverDay({state:'locked',hrOd:true,holiday}),driverDay({state:'locked',hrVtc:true,holiday}),driverDay({state:'locked',presence:[{flag:'od'}],holiday})]){
  assert.equal(day.mark,'PH-W');assert.equal(day.onDuty,true);assert.match(day.note,/On Duty \(OD\).*on the PH/);
 }
 assert.equal(staffDay({date:'2026-11-09',today:'2026-12-04',od:true,holiday}).mark,'PH-W');
 assert.equal(staffDay({date:'2026-11-09',today:'2026-12-04',vtc:true,holiday}).vtc,true);
 assert.equal(staffDay({date:'2026-11-09',today:'2026-12-04',holiday}).mark,'PH','a PH not worked and not on duty stays PH');
 assert.equal(staffDay({date:'2026-11-10',today:'2026-12-04',od:true}).mark,'OD','OD on another day is unchanged');
});

test('a day HR Pulse locked as P, P*, HD, OD or VTC on a PH is the PH worked; leave and A are not',()=>{
 const final=status=>finalStaffDay({date:'2026-11-09',today:'2026-12-04',attendance:{status},holiday}).mark;
 assert.deepEqual(['P','P*','HD','OD','VTC','PL','A','PH'].map(final),['PH-W','PH-W','PH-W','PH-W','PH-W','L','A','PH']);
 assert.equal(finalStaffDay({date:'2026-11-10',today:'2026-12-04',attendance:{status:'P'}}).mark,'P','no holiday: unchanged');
});

test('a roster line: 25 present + the PH worked = 26 working days, PH day 1, total 27; salary unchanged',()=>{
 const days=[];for(let d=1;d<=30;d++)days.push('2026-11-'+String(d).padStart(2,'0'));
 const worked=days.slice(0,26);
 const roster=buildRoster({site:'Majri OC',month:'2026-11',today:'2026-12-04',people:[{number:'7001',name:'Ravi',designation:'Clerk'}],
  punches:worked.map(date=>({caliberCode:'CMPL7001',date,inTime:'08:00',outTime:'17:00'})),
  holidays:[{date:'2026-11-08',name:'Holiday',scope:'*'}],env:{FINAL_ROSTER_PRESENT_UNTIL:'off',FINAL_ROSTER_CLOSE_ON:'off'}});
 const ravi=roster.people[0];
 assert.equal(ravi.days['2026-11-08'].mark,'PH-W');
 assert.deepEqual([ravi.counts.P,ravi.counts['PH-W'],ravi.payableDays,ravi.workingDays,ravi.phDays,ravi.totalDays],[25,1,26,26,1,27]);
 assert.deepEqual([roster.summary.workingDays,roster.summary.phDays,roster.summary.totalDays],[26,1,27]);
 const line=salaryLines(roster)[0];
 assert.deepEqual([line.payableDays,line.phWorkedDays],[26,1],'payroll still reads 26 payable days and 1 PH day (ex-gratia)');
 const pay=salaryLine({master:{scheme:'HPC',skill:'A',rate:1000},roster:line,month:'2026-11'});
 assert.deepEqual([pay.payableDays,pay.phWorkedDays],[26,1],'salary pays the 26 days and the PH day once as ex-gratia');
});

test('a driver\'s OD on a PH opens no trip card in the person\'s days',()=>{
 const person={category:'driver',days:{'2026-11-08':{mark:'PH-W',onDuty:true,note:'OD'},'2026-11-09':{mark:'PH-W',note:'card'}}};
 const lines=personDays(person,'2026-11');
 assert.deepEqual([lines[7].opens,lines[8].opens],[false,true]);
});

test('the screen shows Working days, PH day and Total days apart',()=>{
 const screen=readFileSync(new URL('../src/final-roster.jsx',import.meta.url),'utf8');
 for(const label of ['Working days','PH day','Total days (working + PH)'])assert.ok(screen.includes(`label:'${label}'`),label);
 assert.ok(!screen.includes("label:'PH worked days'"));
});
