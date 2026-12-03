// OT is not calculated for now (owner, 2 Dec 2026: "PROCESS THE FINAL MUSTER AND SALARY WITHOUT OT"; shared/ot-switch.mjs).
// The OT rules themselves stay checked with OT on in final-roster.test.mjs and salary.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {OT_PAID} from '../shared/ot-switch.mjs';
import {driverDay,buildRoster,salaryLines} from '../shared/final-roster.mjs';
import {salaryLine,arrearMonth,salaryHeads} from '../shared/salary-calc.mjs';

const vlb=(date,shift,trips)=>({caliberCode:'CMPL8812',employeeName:'Ramesh Yadav',date,shift,site:'Majri OC',siteKey:'majri ob',logBooks:['VLB'],logBook:'VLB',trips,hours:8});
const hpc=skill=>({scheme:'HPC',skill,fixedSalary:0,ptState:'Maharashtra',messUnit:'none',messAmount:0,pfApplicable:true});
const november=Array.from({length:30},(_,i)=>'2026-11-'+String(i+1).padStart(2,'0'));

test('OT is switched off',()=>{assert.equal(OT_PAID,false);});

test('the muster gives no OT day: not for a second shift on a trip card, not for OT days HR entered for staff',()=>{
 const day=driverDay({state:'locked',duties:[vlb('2026-11-02','S1',5),vlb('2026-11-02','S2',4)]});
 assert.deepEqual([day.mark,day.ot],['P',0],'two shifts with trips are one present day and no OT');
 assert.match(day.note,/2 shifts \(OT is not calculated for now\)/);
 const roster=buildRoster({site:'Majri OC',month:'2026-11',today:'2026-12-02',locked:new Set(november),
  people:[{number:'8812',name:'Ramesh Yadav',designation:'Dumper Operator'},{number:'2602',name:'Anita Wankhede',designation:'Store keeper'}],
  duties:[vlb('2026-11-02','S1',5),vlb('2026-11-02','S2',4),vlb('2026-11-03','S1',6)],
  punches:[{caliberCode:'2602',date:'2026-11-02',inTime:'09:00',outTime:'18:00'}],
  holidays:[{date:'2026-11-03',name:'Holiday',scope:'*'}],
  staffOt:[{number:'2602',days:2,by:'hr.one',reason:'Stock taking nights'}]});
 const [ramesh,anita]=roster.people;
 assert.deepEqual([ramesh.payableDays,ramesh.otDays,ramesh.phWorkedDays],[2,0,1],'PH worked still counts');
 assert.deepEqual([anita.payableDays,anita.otDays,anita.otEntry],[2,0,undefined],'OT days entered before are kept in the table but not used (the PH of 3 Nov is PH-P: punched on 2 Nov)');
 assert.equal(roster.summary.otDays,0);
 assert.deepEqual(salaryLines(roster).map(l=>l.otDays),[0,0]);
});

test('salary pays no OT, also from a roster locked with OT days; ex-gratia is for PH worked only',()=>{
 const line=salaryLine({month:'2026-11',master:hpc('C'),roster:{payableDays:28,otDays:2,phWorkedDays:1}});
 assert.deepEqual([line.otDays,line.exGratia,line.toPay-line.net],[0,1409,1409],'1 PH worked × 1,409; the 2 OT days are not paid');
 const heads=salaryHeads(line).map(h=>h.head);
 assert.ok(!heads.includes('OVER TIME'));
 assert.ok(heads.includes('EX-GRATIA (PH)'));
 assert.ok(!heads.includes('EX-GRATIA (OT + PH)'));
});

test('an arrear revises a month as it was paid: OT paid before the switch is not taken back',()=>{
 const paid={...salaryLine({month:'2026-10',master:hpc('C'),roster:{payableDays:26,otDays:2,phWorkedDays:0},otPaid:true}),number:'8812'};
 assert.equal(paid.exGratia,2818);
 const same=arrearMonth({master:hpc('C'),paid,month:'2026-10'});
 assert.equal(same.amount,0,'the same salary gives no arrear and no negative OT difference');
});

test('the screens show no OT and HR cannot enter OT days',()=>{
 const roster=readFileSync(new URL('../src/final-roster.jsx',import.meta.url),'utf8');
 assert.match(roster,/OT_PAID&&staff&&!locked&&<form/);
 assert.match(roster,/\{OT_PAID&&<span><strong>\{count\(summary\.otDays\)\}/);
 const salary=readFileSync(new URL('../src/salary-processing.jsx',import.meta.url),'utf8');
 assert.match(salary,/\.\.\.\(OT_PAID\?\[\{key:'otDays'/);
 const route=readFileSync(new URL('../server/routes/final-roster.mjs',import.meta.url),'utf8');
 assert.match(route,/if\(!OT_PAID\)throw fail\(409,'OT is not calculated for now/);
});
