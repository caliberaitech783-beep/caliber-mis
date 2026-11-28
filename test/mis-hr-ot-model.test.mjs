import test from 'node:test';
import assert from 'node:assert/strict';
import {buildMisHrOt,siteLines,gridLines,otSummary,otWorkbookSheets,dutyHours} from '../src/mis-hr-ot-model.mjs';

// Shift Master times of a site: S1 06-14, S2 14-22, S3 22-06 (ms of the date).
const at=(date,h)=>Date.parse(date+'T00:00:00Z')+h*3600000;
const SCHED={S1:[6,14],S2:[14,22],S3:[22,30]};
let n=0;
const duty=(date,shift,{person='P1',site='DHOPTALA',name='Ramesh',category='Driver',sched=true,...rest}={})=>({id:'d'+(++n),date,shift,employeeKey:person,siteKey:site,site:site+' OC',employeeId:'CMPL'+person,caliberCode:'CMLL'+person,employeeName:name,category,
 sched:sched?[at(date,SCHED[shift][0]),at(date,SCHED[shift][1])]:null,doors:'V1',batches:'B1',flagLabel:'',...rest});
const run=(duties,opts={})=>buildMisHrOt({duties,from:'2026-11-01',to:'2026-11-05',...opts});
const ot=m=>m.otShifts.map(o=>o.date.slice(8)+o.shift);

test('back to back same day: second shift is OT with Shift Master hours', ()=>{
 const m=run([duty('2026-11-01','S1'),duty('2026-11-01','S2')]);
 assert.deepEqual(ot(m),['01S2']);
 assert.equal(m.otShifts[0].hours,8);assert.equal(m.otShifts[0].hoursSource,'Shift Master');assert.equal(m.otShifts[0].severity,'red');
 assert.equal(m.people[0].normalDays,1);
});
test('A and C with a gap is orange, one OT shift', ()=>{
 const m=run([duty('2026-11-01','S1'),duty('2026-11-01','S3')]);
 assert.deepEqual(ot(m),['01S3']);assert.equal(m.otShifts[0].severity,'orange');
});
test('all three shifts: two OT shifts', ()=>{
 assert.deepEqual(ot(run([duty('2026-11-01','S1'),duty('2026-11-01','S2'),duty('2026-11-01','S3')])),['01S2','01S3']);
});
test('two machines in one shift is one duty, never OT', ()=>{
 const one=duty('2026-11-01','S1');
 assert.deepEqual(ot(run([one,{...one,id:'x',doors:'V2'}])),[]);
});
test('overnight C then next day A counts; OT replaces normal pay', ()=>{
 const m=run([duty('2026-11-01','S3'),duty('2026-11-02','S1'),duty('2026-11-02','S2')]);
 assert.deepEqual(ot(m),['02S1']);// A by overnight, B is the normal shift of the 2nd
 assert.equal(m.people[0].normalDays,2);
 const only=run([duty('2026-11-01','S3'),duty('2026-11-02','S1')]);
 assert.deepEqual(ot(only),['02S1']);assert.equal(only.people[0].normalDays,1);// the 2nd has no normal shift
});
test('overnight then all three: A OT, B normal, C OT', ()=>{
 assert.deepEqual(ot(run([duty('2026-11-01','S3'),duty('2026-11-02','S1'),duty('2026-11-02','S2'),duty('2026-11-02','S3')])),['02S1','02S3']);
});
test('two sites on one day are not OT here', ()=>{
 assert.deepEqual(ot(run([duty('2026-11-01','S1'),duty('2026-11-01','S2',{site:'JAYANT'})])),[]);
});
test('review patterns, dummy IDs and HR-absent duties add no OT', ()=>{
 assert.deepEqual(ot(run([duty('2026-11-01','S1',{sched:false}),duty('2026-11-01','S2',{sched:false})])),[]);
 assert.deepEqual(ot(run([duty('2026-11-01','S1',{person:'17805'}),duty('2026-11-01','S2',{person:'17805'})])),[]);
 assert.deepEqual(ot(run([duty('2026-11-01','S1',{hrAbsent:true}),duty('2026-11-01','S2')])),[]);
});
test('Day / Night beside Shift A, B or C is brown: no OT', ()=>{
 assert.deepEqual(ot(run([duty('2026-11-01','S1'),duty('2026-11-01','S3'),{...duty('2026-11-01','S1'),id:'n1',shift:'N',sched:null}])),[]);
});
test('HR corrected times give the hours; none at all is hours missing', ()=>{
 assert.deepEqual(dutyHours({hrTimes:{start:'21:00',end:'06:30'}}),{hours:9.5,source:'HR'});
 const m=run([duty('2026-11-01','S1'),duty('2026-11-01','S2'),duty('2026-11-01','S3',{sched:false})]);
 assert.equal(m.otShifts.find(o=>o.shift==='S3').hours,null);assert.equal(m.people[0].missingHours,1);
});
test('Payroll: a day not locked shows ? and adds nothing; the day after an unlocked day waits for Shift A', ()=>{
 const duties=[duty('2026-11-01','S1'),duty('2026-11-01','S2'),duty('2026-11-03','S1'),duty('2026-11-03','S2')];
 const lockedDays=['DHOPTALA|2026-10-31','DHOPTALA|2026-11-01','DHOPTALA|2026-11-03'];
 const m=run(duties,{lockedDays});
 assert.deepEqual(ot(m),['01S2']);// the 3rd waits: the 2nd is not locked
 assert.equal(m.people[0].days['2026-11-03'].pending,true);
 const s=siteLines({model:m,sites:[{siteKey:'DHOPTALA',site:'DHOPTALA OC'}],lockedDays,from:'2026-11-01',to:'2026-11-05'});
 assert.equal(s.rows[0].pending,3);assert.equal(s.rows[0].otShifts,1);
});
test('overnight on the first date is read from the server colour', ()=>{
 const m=run([duty('2026-11-01','S1',{flagLabel:'RED — Shift C followed by next day’s Shift A'})]);
 assert.deepEqual(ot(m),['01S1']);
});
test('summary, grid and Excel sheets', ()=>{
 const m=run([duty('2026-11-01','S1'),duty('2026-11-01','S2'),duty('2026-11-01','S1',{person:'P2',name:'Suresh',category:'Operator'}),duty('2026-11-02','S1',{person:'P3',name:'Zero'})]);
 const s=otSummary(m);
 assert.equal(s.drivers,1);assert.equal(s.operators,0);assert.equal(s.zero.length,2);assert.equal(s.top[0].employeeName,'Ramesh');
 const g=gridLines({model:m,siteKey:'DHOPTALA',from:'2026-11-01',to:'2026-11-01'});
 assert.equal(g.find(r=>r.shift==='S2').otShifts,1);
 const sheets=otWorkbookSheets({model:m,summary:s,label:'Live · can still change',where:'All sites · 01-11-26'});
 assert.deepEqual(sheets.map(x=>x.name),['Employee-wise OT summary','Date-wise OT details','Driver & Operator summary']);
 assert.equal(sheets[1].rows.length,1);assert.match(sheets[0].headerRows[0][0],/Live · can still change/);
});
