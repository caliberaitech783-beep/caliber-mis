// OT of a second shift is paid, a hard rule (owner, 5 Dec 2026: A + B is red, A + C is orange, "he has to be paid for
// both the shifts ... 1,000 rupees for the A shift and 1,000 for the B ... please make a hard rule"; shared/ot-switch.mjs).
// It replaced the switch of 2 Dec 2026 that processed the muster and salary without OT (test/ot-off.test.mjs, removed).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {OT_PAID,STAFF_OT_PAID} from '../shared/ot-switch.mjs';
import {driverDay,buildRoster,salaryLines} from '../shared/final-roster.mjs';
import {salaryLine,salaryHeads} from '../shared/salary-calc.mjs';

const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const duty=(date,shift,{book='VLB',trips=5,hours=8}={})=>({caliberCode:'CMPL8812',employeeName:'Ramesh Yadav',date,shift,site:'Majri OC',siteKey:'majri ob',logBooks:[book],logBook:book,trips,hours});
const day=duties=>driverDay({state:'locked',duties});
// The owner's example: a daily salary of ₹1,000 (a fixed ₹30,000 in November's 30 days).
const thousandADay={scheme:'FIX',skill:'',fixedSalary:30000,ptState:'Maharashtra',messUnit:'none',messAmount:0,pfApplicable:true};
const november=Array.from({length:30},(_,i)=>'2026-11-'+String(i+1).padStart(2,'0'));

test('OT pay is a constant, not a setting that can be switched off',()=>{
 assert.equal(OT_PAID,true);
 assert.match(read('../shared/ot-switch.mjs'),/^export const OT_PAID=true;\r?$/m);
 assert.doesNotMatch(read('../shared/ot-switch.mjs'),/setOtPaid|export let OT_PAID/);
});

test('red and orange: every second working shift of a date is one OT day',()=>{
 const ab=day([duty('2026-11-02','S1'),duty('2026-11-02','S2')]);
 assert.deepEqual([ab.mark,ab.ot],['P',1],'A + B (red): present, and 1 OT day');
 assert.match(ab.note,/2 shifts, 1 OT day/);
 assert.deepEqual([day([duty('2026-11-02','S1'),duty('2026-11-02','S3')]).ot],[1],'A + C (orange): 1 OT day');
 assert.deepEqual([day([duty('2026-11-02','S2'),duty('2026-11-02','S3')]).ot],[1],'B + C (red): 1 OT day');
 assert.deepEqual([day([duty('2026-11-02','S1'),duty('2026-11-02','S2'),duty('2026-11-02','S3')]).ot],[2],'A + B + C: 2 OT days');
 assert.deepEqual([day([duty('2026-11-02','S1',{book:'ELB',trips:0}),duty('2026-11-02','S3',{book:'ELB',trips:0})]).ot],[1],'ELB A + C with hours: 1 OT day');
});

test('what stays as ruled before: no OT for a shift with no work, or for the same work on a 12-hour card',()=>{
 assert.deepEqual([day([duty('2026-11-02','S1'),duty('2026-11-02','S2',{trips:0})]).ot],[0],'a VLB shift with 0 trips gives no OT (28 Nov 2026)');
 assert.deepEqual([day([duty('2026-11-02','S1',{book:'ELB'}),duty('2026-11-02','S3',{book:'ELB',hours:0})]).ot],[0],'an ELB shift with 0 hours gives no OT');
 assert.deepEqual([day([duty('2026-11-02','S1'),duty('2026-11-02','D',{hours:12})]).ot],[0],'a 12-hour Day card over Shift A is the same work (2 Dec 2026)');
});

test('the month: both shifts of a red or orange day are paid, the owner\'s ₹1,000 example',()=>{
 const roster=buildRoster({site:'Majri OC',month:'2026-11',today:'2026-12-05',locked:new Set(november),
  people:[{number:'8812',name:'Ramesh Yadav',designation:'Dumper Operator'}],
  // 2 Nov A + B (red), 3 Nov A + C (orange), 4 Nov Shift C, then 5 Nov Shift A (back to back over midnight: two dates).
  duties:[duty('2026-11-02','S1'),duty('2026-11-02','S2'),duty('2026-11-03','S1'),duty('2026-11-03','S3'),duty('2026-11-04','S3'),duty('2026-11-05','S1')]});
 const [ramesh]=roster.people;
 assert.deepEqual([ramesh.payableDays,ramesh.otDays],[4,2],'4 present days and 2 OT days: 6 shifts, 6 paid');
 assert.equal(roster.summary.otDays,2);
 const [line]=salaryLines(roster);
 assert.equal(line.otDays,2,'the OT days go to salary with the locked roster');
 const pay=salaryLine({month:'2026-11',master:thousandADay,roster:line});
 assert.deepEqual([pay.earning,pay.otDays,pay.exGratia,pay.totalDays],[4000,2,2000,6],'₹1,000 for each of the 6 shifts');
 const oneDay=salaryLine({month:'2026-11',master:thousandADay,roster:{payableDays:1,otDays:1,phWorkedDays:0}});
 assert.deepEqual([oneDay.earning,oneDay.exGratia],[1000,1000],'A + B: ₹1,000 for A and ₹1,000 for B');
 const heads=salaryHeads(pay).map(h=>h.head);
 assert.ok(heads.includes('OVER TIME'));
 assert.ok(heads.includes('EX-GRATIA (OT + PH)'));
});

test('OT days that HR enters by hand for other staff stay off (the 5 Dec rule is about the shifts of trip cards)',()=>{
 assert.equal(STAFF_OT_PAID,false);
 const roster=buildRoster({site:'Majri OC',month:'2026-11',today:'2026-12-05',locked:new Set(november),
  people:[{number:'2602',name:'Anita Wankhede',designation:'Store keeper'}],
  punches:[{caliberCode:'2602',date:'2026-11-02',inTime:'09:00',outTime:'18:00'}],
  staffOt:[{number:'2602',days:2,by:'hr.one',reason:'Stock taking nights'}]});
 const [anita]=roster.people;
 assert.deepEqual([anita.otDays,anita.otEntry],[0,undefined],'an entry saved before is kept in its table but not used');
 assert.match(read('../src/final-roster.jsx'),/\{STAFF_OT_PAID&&staff&&!locked&&<form/);
 assert.match(read('../server/routes/final-roster.mjs'),/if\(!STAFF_OT_PAID\)throw fail\(409,'OT days of other staff are not entered for now/);
});

test('the screens show the OT days',()=>{
 assert.match(read('../src/final-roster.jsx'),/\{OT_PAID&&<span><strong>\{count\(summary\.otDays\)\}/);
 assert.match(read('../src/salary-processing.jsx'),/\.\.\.\(OT_PAID\?\[\{key:'otDays'/);
});
