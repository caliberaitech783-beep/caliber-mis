// Owner, 2 Dec 2026 (Majri OC, CMLL1721, month-wise register: "showing 9, but it is 7"): a 12-hour Day / Night card over a
// Shift A / B / C card of the same date is the same work. It is not a double-duty day in the register and gives no OT in
// the Final Attendance Roster; a Day / Night duty that meets no A / B / C duty stays separate work. Both read the duty
// lines of the attendance read, which now carry the Shift Master times (sched).
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildManpowerReport} from '../server/rules/manpower-report.mjs';
import {attendanceAnswer,trimAttendanceWeek} from '../server/rules/attendance-read.mjs';
import {buildAttendanceRegister} from '../src/attendance-register-model.mjs';
import {otDaysOf} from '../shared/final-roster.mjs';
import {separateDuties} from '../shared/duty-overlap.mjs';

const site='Sasti OC',from='2026-11-02',to='2026-11-06';
// Shift A / B / C only: a Day / Night card takes the start and hours saved on it.
const shifts=[['A','05:00','13:00'],['B','13:00','21:00'],['C','21:00','05:00']].map(([shiftCode,startTime,endTime],i)=>({id:String(31+i),site,shiftCode,shiftName:'Shift '+shiftCode,startTime,endTime,status:'Active'}));
const employees=[{id:'21',caliberId:'1721',caliberCode:'CMLL1721',name:'Driver One'}];
const assets=[1,2].map(n=>({id:String(n),door:'V'+n,site,category:'Vehicle',group:'Tipper',make:'Volvo',model:'FMX'}));
let next=1;
function card(date,shift,patch={}){
 const id=next++,s=shifts[shift-1];
 const data={bookDate:date,location:site,assetId:1,employeeId:21,caliberId:'1721',employeeName:'Driver One',shiftId:30+shift,shiftName:'Shift '+s.shiftCode,bookShiftCode:'S'+shift,masterShiftStart:s.startTime,door:'V1',openingHmr:100+id*10,closingHmr:108+id*10,openingKmr:1000,closingKmr:1100,totalTrips:5,trips:[],...patch};
 return {id,book_no:'CARD-'+id,book_type:'vehicle',book_date:date,site,asset_id:data.assetId,data,batches:[{id:'b',name:'BATCH',closed_at:'2026-11-07'}]};
}
const day=(date,start,patch={})=>card(date,1,{manualShift:'day',shiftName:'Day',shiftId:null,masterShiftStart:start,shiftHours:12,assetId:2,door:'V2',...patch});
const night=(date,patch={})=>card(date,3,{manualShift:'night',shiftName:'Night',shiftId:null,masterShiftStart:'21:00',shiftHours:12,assetId:2,door:'V2',...patch});
const records=[
 card('2026-11-02',1),day('2026-11-02','08:00'),              // PD+1: same work
 card('2026-11-03',1),card('2026-11-03',2),day('2026-11-03','08:00'), // PD+1+2: A + B separate
 card('2026-11-04',3),night('2026-11-04'),                    // PN+3: one night on two cards
 card('2026-11-05',3,{bookShiftCode:'S3'}),day('2026-11-05','08:00',{bookShiftCode:'S3'}), // PD+3: Day 08–20, C 21–05: separate
 card('2026-11-06',1),card('2026-11-06',2)                    // P1+2
];
const report=buildManpowerReport({records,assets,employees,shifts,filters:{from,to,contextFrom:from,contextTo:to},parts:'attendance'});
const lockedDays=['2026-11-02','2026-11-03','2026-11-04','2026-11-05','2026-11-06'].map(d=>'sasti ob|'+d);
const answer=attendanceAnswer({parts:[{report:trimAttendanceWeek(report)}],filters:{from,to},scope:{sites:null},locked:lockedDays});

test('the register read carries each duty’s Shift Master times, as the OT pay read does',()=>{
 const lines=answer.otDuties.filter(d=>d.caliberCode==='CMLL1721');
 assert.ok(lines.length>=9,JSON.stringify(lines.map(l=>[l.date,l.shift])));
 for(const l of lines)assert.ok(Array.isArray(l.sched)&&l.sched.every(Number.isFinite),'sched on '+l.date+' '+l.shift);
});

test('double-duty days count separate duties only: PD+1 and PN+3 are not double, PD+1+2, PD+3 and P1+2 are',()=>{
 const reg=buildAttendanceRegister({duties:answer.otDuties,presence:answer.attendanceEquipment,shifts:[],sites:[],from,to,today:'2026-11-30',lockedDays:answer.lockedDays});
 const person=reg.register(reg.sites.find(s=>s.site===site)?.siteKey||'sasti ob').find(p=>p.caliberCode==='CMLL1721');
 assert.deepEqual(person.cells.map(c=>[c.code,c.double]),[['PD+1',false],['PD+1+2',true],['PN+3',false],['PD+3',true],['P1+2',true]],'the code keeps every card');
 assert.equal(person.double,3);
});

test('Final Attendance Roster OT from the same lines: Day + Shift C with a gap is OT, Day over Shift A is not',()=>{
 const byDate=d=>answer.otDuties.filter(l=>l.caliberCode==='CMLL1721'&&l.date===d);
 assert.deepEqual(['2026-11-02','2026-11-03','2026-11-04','2026-11-05','2026-11-06'].map(d=>otDaysOf(byDate(d))),[0,1,0,1,1]);
});

test('without times a 12-hour and an 8-hour duty of a date are one; two 8-hour duties stay two',()=>{
 assert.equal(separateDuties([{shift:'D'},{shift:'S1'}]).length,1);
 assert.equal(separateDuties([{shift:'S1'},{shift:'S2'}]).length,2);
 assert.equal(separateDuties([{shift:'D'},{shift:'N'}]).length,2,'Day and Night of a two-shift site are separate');
});
