// One driver on two or three machines in one shift (owner, 12 Dec 2026, Majri OC CMLL6429 on 14 Nov 2026): Shift A on
// three trip cards with 4, 2 and 3 trips, then Shift B. One card failing a check made the whole Shift A duty read 0 trips
// and 0 hours, so the Final Attendance Roster gave no OT for the day.
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildManpowerReport} from '../server/rules/manpower-report.mjs';
import {otDaysOf,dutyShowsWork} from '../shared/final-roster.mjs';

const site='Majri OC',date='2026-11-14';
const shifts=[['A','05:00','13:00'],['B','13:00','21:00'],['C','21:00','05:00']].map(([shiftCode,startTime,endTime],i)=>({id:String(31+i),site,shiftCode,shiftName:'Shift '+shiftCode,startTime,endTime,status:'Active'}));
const employees=[{id:'21',caliberId:'6429',caliberCode:'CMLL6429',name:'Vijay Das'},{id:'22',caliberId:'7001',caliberCode:'CMLL7001',name:'Other Driver'}];
const assets=['E46','E15','V610','V509'].map((door,i)=>({id:String(i+1),door,site,category:'Vehicle',group:'Tipper',make:'Volvo',model:'FMX'}));
function card(id,shift,assetId,patch={}){
 const data={bookDate:date,location:site,assetId,employeeId:21,caliberId:'6429',employeeName:'Vijay Das',shiftId:30+shift,shiftName:'Shift '+['A','B','C'][shift-1],bookShiftCode:'S'+shift,masterShiftStart:shifts[shift-1].startTime,door:assets[assetId-1].door,openingHmr:100,closingHmr:103,openingKmr:1000,closingKmr:1036,totalTrips:4,trips:[],...patch};
 return {id,book_no:'CARD-'+id,book_type:'vehicle',book_date:date,site,asset_id:assetId,data,batches:[{id:'b'+shift,name:'BATCH-S'+shift,closed_at:'2026-11-15'}]};
}
const report=records=>buildManpowerReport({records,assets,employees,shifts,filters:{from:date,to:date}});
const dutiesOf=(r,code)=>r.otDuties.filter(d=>d.caliberCode===code);
const three=[card(1,1,1),card(2,1,2,{openingHmr:200,closingHmr:201,openingKmr:500,closingKmr:502,totalTrips:2}),card(3,1,3,{openingHmr:300,closingHmr:302,openingKmr:700,closingKmr:734,totalTrips:3})];
const shiftB=card(4,2,4,{openingHmr:400,closingHmr:407,openingKmr:900,closingKmr:960,totalTrips:10});

test('three cards in one shift are one duty with all their trips, and the second shift is one OT day',()=>{
 const lines=dutiesOf(report([...three,shiftB]),'CMLL6429'),a=lines.find(d=>d.shift==='S1');
 assert.equal(lines.length,2);
 assert.equal(a.trips,9);assert.equal(a.hours,6);
 assert.equal(otDaysOf(lines),1);
});
test('a card whose HMR overlaps another driver\'s card on the same machine does not wipe out the shift',()=>{
 const other=card(5,1,1,{employeeId:22,caliberId:'7001',employeeName:'Other Driver',openingHmr:102,closingHmr:106,openingKmr:1036,closingKmr:1080});
 const r=report([...three,shiftB,other]),lines=dutiesOf(r,'CMLL6429'),a=lines.find(d=>d.shift==='S1');
 assert.ok(r.exceptions.some(e=>/Overlapping HMR/.test(e.reason)),'the overlap is still a review item');
 assert.equal(a.trips,5,'the trips of the two cards that passed');
 assert.equal(a.hours,3);
 assert.equal(dutyShowsWork(a),true);
 assert.equal(otDaysOf(lines),1,'Shift A shows work, so Shift B is an OT day');
 const perf=r.performance.find(p=>p.caliberCode==='CMLL6429'&&p.shift==='S1');
 assert.equal(perf.trips,null,'performance totals stay unavailable');assert.equal(perf.hours,null);
});
test('a card with excessive HMR does not wipe out the shift either',()=>{
 const bad=card(2,1,2,{openingHmr:200,closingHmr:215,openingKmr:500,closingKmr:502,totalTrips:2});
 const lines=dutiesOf(report([three[0],bad,three[2],shiftB]),'CMLL6429'),a=lines.find(d=>d.shift==='S1');
 assert.equal(a.trips,7);assert.equal(otDaysOf(lines),1);
});
test('a shift whose every card failed still shows no work',()=>{
 const bad=card(1,1,1,{closingHmr:120});
 const lines=dutiesOf(report([bad,shiftB]),'CMLL6429'),a=lines.find(d=>d.shift==='S1');
 assert.equal(a.trips,null);assert.equal(dutyShowsWork(a),false);assert.equal(otDaysOf(lines),0);
});

// Worked past the shift (owner, 17 Dec 2026, Jayant OB, OT difference sheet: Shift A is 7 hours, Awadhesh Yadav's card
// showed 8 h and 10 trips, then Shift B. "Shift A had 10 trips rejected … above the 7 h limit", so no OT was given).
test('a card with more hours than its shift counts, with its trips, and the next shift is an OT day',()=>{
 const seven=[['A','06:00','13:00'],['B','13:00','21:00'],['C','21:00','06:00']].map(([shiftCode,startTime,endTime],i)=>({id:String(31+i),site,shiftCode,shiftName:'Shift '+shiftCode,startTime,endTime,status:'Active'}));
 const a=card(1,1,1,{masterShiftStart:'06:00',openingHmr:2559,closingHmr:2567,totalTrips:10});
 const b=card(4,2,4,{openingHmr:2575,closingHmr:2581,totalTrips:8});
 const r=buildManpowerReport({records:[a,b],assets,employees,shifts:seven,filters:{from:date,to:date}});
 const lines=dutiesOf(r,'CMLL6429'),s1=lines.find(d=>d.shift==='S1');
 assert.equal(s1.trips,10);assert.equal(s1.hours,8);assert.equal(dutyShowsWork(s1),true);
 assert.equal(otDaysOf(lines),1,'Shift B is an OT day');
 assert.ok(!r.exceptions.some(e=>/excessive HMR|exceeds this duty/.test(e.reason)),'not a review item');
});
test('more than 12 hours on one card is still left out',()=>{
 const bad=card(1,1,1,{openingHmr:100,closingHmr:113,totalTrips:10});
 const lines=dutiesOf(report([bad,shiftB]),'CMLL6429'),a=lines.find(d=>d.shift==='S1');
 assert.equal(a.trips,null);assert.equal(otDaysOf(lines),0);
});
