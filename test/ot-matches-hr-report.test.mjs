// Owner, 28 Nov 2026 ("Yes, match HR"): OT & Multiple Duties and the MIS-HR OT Report must name the same OT shifts for the
// same driver. Every date keeps one normal shift; a Shift A that follows the night's Shift C is already OT, so the normal
// shift of that date is the next one (Shift C, then the next day's Shift A + Shift B: Shift A is OT, Shift B is normal).
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildManpowerReport} from '../server/rules/manpower-report.mjs';
import {buildMisHrOt} from '../src/mis-hr-ot-model.mjs';

const site='Sasti OC',d1='2026-11-10',d2='2026-11-11';
const eight=[['A','05:00','13:00'],['B','13:00','21:00'],['C','21:00','05:00']].map(([shiftCode,startTime,endTime],i)=>({id:String(31+i),site,shiftCode,shiftName:'Shift '+shiftCode,startTime,endTime,status:'Active'}));
const shifts=[...eight,{id:'40',site,shiftCode:'D',shiftName:'Shift Day',startTime:'06:00',endTime:'18:00',status:'Active'},{id:'41',site,shiftCode:'N',shiftName:'Shift Night',startTime:'18:00',endTime:'06:00',status:'Active'}];
const employees=[{id:'21',caliberId:'101',caliberCode:'CMLL101',name:'Driver One',designation:'Volvo Driver'}];
const assets=[{id:'1',door:'V1',site,category:'Vehicle',group:'Tipper',make:'Volvo',model:'FMX'}];
let serial=0;
const card=(date,shift,patch={})=>{const id=++serial,data={bookDate:date,location:site,assetId:1,employeeId:21,caliberId:'101',employeeName:'Driver One',shiftId:30+shift,shiftName:'Shift '+['A','B','C'][shift-1],bookShiftCode:'S'+shift,masterShiftStart:eight[shift-1].startTime,door:'V1',openingHmr:100,closingHmr:108,openingKmr:1000,closingKmr:1100,totalTrips:5,trips:[],...patch};
 return {id,book_no:'CARD-'+id,book_type:'vehicle',book_date:date,site,asset_id:1,data,batches:[{id:'b'+id,name:'B'+id,closed_at:'2026-11-12'}]};};
const night=date=>card(date,1,{shiftName:'Night',bookShiftCode:'N',shiftId:41,masterShiftStart:'18:00'});
const name=code=>({S1:'A',S2:'B',S3:'C',N:'Night',D:'Day'})[code]||code;
const both=records=>{
 const report=buildManpowerReport({records,assets,employees,shifts,filters:{from:d1,to:d2}});
 const coloured=report.otDuties.filter(d=>['red','orange'].includes(d.flag)).map(d=>d.date.slice(8)+' '+name(d.shift)+' '+d.flag).sort();
 const hr=buildMisHrOt({duties:report.otDuties,lockedDays:null,from:d1,to:d2});
 return {coloured,paid:hr.otShifts.map(o=>o.date.slice(8)+' '+name(o.shift)+' '+o.severity).sort(),normalDays:hr.people[0]?.normalDays,report};
};
// [pattern, cards, the OT shifts, HR's normal days]
const patterns=[
 ['A + B',()=>[card(d1,1),card(d1,2)],['10 B red'],1],
 ['B + C',()=>[card(d1,2),card(d1,3)],['10 C red'],1],
 ['A + C',()=>[card(d1,1),card(d1,3)],['10 C orange'],1],
 ['A + B + C',()=>[card(d1,1),card(d1,2),card(d1,3)],['10 B red','10 C red'],1],
 ['C, then next day A',()=>[card(d1,3),card(d2,1)],['11 A red'],1],
 ['C, then next day A + B',()=>[card(d1,3),card(d2,1),card(d2,2)],['11 A red'],2],
 ['C, then next day A + C',()=>[card(d1,3),card(d2,1),card(d2,3)],['11 A red'],2],
 ['C, then next day A + B + C',()=>[card(d1,3),card(d2,1),card(d2,2),card(d2,3)],['11 A red','11 C red'],2],
 ['A + C, then next day A',()=>[card(d1,1),card(d1,3),card(d2,1)],['10 C orange','11 A red'],1],
 ['B + C, then next day A',()=>[card(d1,2),card(d1,3),card(d2,1)],['10 C red','11 A red'],1],
 ['A + B + C, then next day A + B',()=>[card(d1,1),card(d1,2),card(d1,3),card(d2,1),card(d2,2)],['10 B red','10 C red','11 A red'],2],
 ['A + C + Night on one day',()=>[card(d1,1),card(d1,3),night(d1)],[],1],
];

test('OT & Multiple Duties colours exactly the OT shifts the MIS-HR OT Report pays',()=>{
 for(const [label,cards,expected,normalDays] of patterns){
  const {coloured,paid,normalDays:days}=both(cards());
  assert.deepEqual(coloured,expected,label+': OT & Multiple Duties');
  assert.deepEqual(paid,expected,label+': MIS-HR OT Report');
  assert.equal(days,normalDays,label+': normal days');
 }
});

test('Shift C, then the next day’s Shift A and Shift B: Shift A is the OT duty, Shift B the normal duty of that date',()=>{
 const {report}=both([card(d1,3),card(d2,1),card(d2,2)]);
 const duty=(date,shift)=>report.otDuties.find(d=>d.date===date&&d.shift===shift);
 assert.deepEqual([duty(d1,'S3').flag,duty(d2,'S1').flag,duty(d2,'S2').flag],['normal','red','normal']);
 assert.match(duty(d2,'S1').flagLabel,/Shift C followed by next day/);
 assert.match(duty(d2,'S2').flagLabel,/^Normal duty · first shift of RED case/,'the normal shift is still noted as linked to the case');
 assert.equal(duty(d2,'S2').others,'Also worked S1');
 // Two cases (overnight, and the day's back-to-back), one OT shift between them: that Shift A.
 assert.deepEqual(report.ot.map(c=>c.otShifts).sort(),[d2+' S1',d2+' S1']);
});
