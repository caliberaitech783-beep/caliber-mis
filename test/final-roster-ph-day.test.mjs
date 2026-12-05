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

// ---- Final PH rule (owner, 5 Dec 2026) ----
// "if ... one of the employee comes on 8th for duty, he will be paid normal duty one salary, and since it is a public
// holiday, he will be paid another 1 day extra ... if a person is absent on the PH day ... he will not be paid for the
// normal duty, but he has to be paid for the PH". And: "ph working doesn't attract pf".
const november=()=>{const days=[];for(let d=1;d<=30;d++)days.push('2026-11-'+String(d).padStart(2,'0'));return days;};
const rosterOf=worked=>buildRoster({site:'Majri OC',month:'2026-11',today:'2026-12-04',people:[{number:'7001',name:'Ravi',designation:'Clerk'}],
 punches:worked.map(date=>({caliberCode:'CMPL7001',date,inTime:'08:00',outTime:'17:00'})),
 holidays:[{date:'2026-11-08',name:'Diwali',scope:'*'}],env:{FINAL_ROSTER_PRESENT_UNTIL:'off',FINAL_ROSTER_CLOSE_ON:'off'}});

test('final PH rule: the day columns never count a holiday 3 times, and a PH not worked is never a working day',()=>{
 assert.deepEqual(dayTotals(26,1,0),{workingDays:26,phDays:1,totalDays:27},'worked on the PH: 1 working day + 1 PH day');
 assert.deepEqual(dayTotals(26,0,1),{workingDays:25,phDays:1,totalDays:26},'absent on the PH, paid: 0 working days + 1 PH day');
 assert.deepEqual(dayTotals(26,1,2),{workingDays:24,phDays:3,totalDays:27});
 assert.deepEqual(dayTotals(0.5,0,1),{workingDays:0,phDays:1,totalDays:0.5},'a gate pass cut never takes the working days below 0');
 for(const [payable,worked,paid] of [[26,1,0],[26,0,1],[30,2,1],[12.5,1,1]]){
  const t=dayTotals(payable,worked,paid);
  assert.equal(t.workingDays+t.phDays,t.totalDays,'working days + PH days = total days');
  assert.equal(t.totalDays,payable+worked,'the total is the payable days and each PH worked once more: never a third day');
 }
});

test('final PH rule on a roster line: worked = 2 days, absent but paid = 1 day in the PH day column, absent on both sides = 0',()=>{
 const days=november(),first26=days.slice(0,26);
 const worked=rosterOf(first26).people[0];
 assert.deepEqual([worked.days['2026-11-08'].mark,worked.payableDays,worked.workingDays,worked.phDays,worked.totalDays],['PH-W',26,26,1,27]);
 const absentOnPh=rosterOf(first26.filter(date=>date!=='2026-11-08')),absent=absentOnPh.people[0];
 assert.deepEqual([absent.days['2026-11-08'].mark,absent.counts.P,absent.payableDays,absent.workingDays,absent.phDays,absent.totalDays],['PH-P',25,26,25,1,26]);
 assert.deepEqual([absentOnPh.summary.workingDays,absentOnPh.summary.phDays,absentOnPh.summary.totalDays],[25,1,26]);
 assert.equal(salaryLines(absentOnPh)[0].payableDays,26,'salary still reads 26 payable days: the pay is unchanged');
 const away=rosterOf(days.slice(9,20)).people[0];
 assert.deepEqual([away.days['2026-11-08'].mark,away.payableDays,away.workingDays,away.phDays,away.totalDays],['PH',11,11,0,11]);
});

test('the PH working day attracts no PF: it is ex-gratia, outside gross and the PF wage (owner, 5 Dec 2026)',()=>{
 const masters=[{scheme:'HPC',skill:'C',fixedSalary:0,ptState:'None',messUnit:'none',messAmount:0,pfApplicable:true},
  {scheme:'FIX',skill:'',fixedSalary:30000,ptState:'None',messUnit:'none',messAmount:0,pfApplicable:true}];
 for(const master of masters){
  const pay=phWorkedDays=>salaryLine({month:'2026-11',master,roster:{payableDays:20,phPaid:0,phWorkedDays,otDays:0},otPaid:false});
  const without=pay(0),withPh=pay(1);
  assert.ok(withPh.exGratia>0,master.scheme+': the PH worked is paid, as ex-gratia');
  assert.deepEqual([withPh.basic,withPh.pfWage,withPh.epf,withPh.gross],[without.basic,without.pfWage,without.epf,without.gross],master.scheme+': Basic, PF wage, EPF and gross are the same with and without the PH worked');
  assert.equal(withPh.toPay-without.toPay,withPh.exGratia,master.scheme+': the whole PH working pay reaches the person, nothing is cut from it');
 }
});
