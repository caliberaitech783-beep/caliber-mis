// Day / Night is an LMV rule (owner, 2 Dec 2026): "we had given rule for day and night duty in lmv only not in vlb and elb".
// Asked whether taking it off VLB and ELB entry would hurt the salary cycle, he approved the change with two guards
// ("Yes, build it"):
//   1. only for duty dates from 1 December 2026: a November card keeps Day / Night, also when it is edited;
//   2. the no-OT rule stays: a 12 Hrs card under Shift A / B / C beside another shift's card of the same date is read
//      as a Day / Night card was (brown in OT & Multiple Duties, no OT in the MIS-HR OT report and the Final Attendance Roster).
// A card already saved as Day / Night is never changed and keeps its shift when it is saved again.
import test from 'node:test';
import assert from 'node:assert/strict';
import {dayNightEntryIssue,manualEntryShiftIssue,twelveHourCard} from '../shared/duty-shift.mjs';
import {manualShiftChoices} from '../shared/manual-shift.mjs';
import {normalizeLogBook} from '../server/routes/log-book.mjs';
import {saveFleetEntry} from '../server/rules/vlb-batch-stages.mjs';
import {buildManpowerReport,manpowerFilters} from '../server/rules/manpower-report.mjs';
import {trimAttendanceWeek,attendanceAnswer} from '../server/rules/attendance-read.mjs';
import {otDaysOf} from '../shared/final-roster.mjs';
import {buildMisHrOt} from '../src/mis-hr-ot-model.mjs';

const NOV='2026-11-30',DEC='2026-12-01';

test('a new Day / Night pick is refused on VLB and ELB from duty date 1 December 2026; LMV keeps it',()=>{
 for(const kind of ['vehicle','equipment'])for(const choice of ['day','night']){
  assert.match(dayNightEntryIssue({kind,bookDate:DEC,choice}),/LMV only/,kind+' '+choice);
  assert.equal(dayNightEntryIssue({kind,bookDate:NOV,choice}),'','November cards keep Day / Night');
 }
 assert.equal(dayNightEntryIssue({kind:'lmv',bookDate:DEC,choice:'day'}),'');
 assert.equal(dayNightEntryIssue({kind:'equipment',bookDate:DEC,choice:''}),'','the batch shift is always open');
 assert.equal(dayNightEntryIssue({kind:'equipment',bookDate:DEC,choice:'batch'}),'');
});

test('a card already saved as Day / Night keeps that shift when it is saved again',()=>{
 assert.equal(dayNightEntryIssue({kind:'equipment',bookDate:DEC,choice:'day',saved:'day'}),'');
 assert.match(dayNightEntryIssue({kind:'equipment',bookDate:DEC,choice:'night',saved:'day'}),/LMV only/,'it cannot move to the other one');
 assert.match(dayNightEntryIssue({kind:'vehicle',bookDate:DEC,choice:'day',saved:''}),/LMV only/);
});

test('the Shift list of a manual card: Day / Night for LMV, and for VLB / ELB only before 1 December or as saved',()=>{
 const values=input=>manualShiftChoices(input).map(row=>row.value);
 assert.deepEqual(values({kind:'lmv',bookDate:DEC}),['day','night']);
 assert.deepEqual(values({kind:'vehicle',bookDate:NOV}),['day','night']);
 assert.deepEqual(values({kind:'vehicle',bookDate:DEC}),[]);
 assert.deepEqual(values({kind:'equipment',bookDate:DEC}),[]);
 assert.deepEqual(values({kind:'equipment',bookDate:DEC,saved:'night'}),['night']);
});

test('ELB Manual machine entry: the shift check refuses Day / Night from 1 December and accepts batch shift with 12 Hrs',()=>{
 assert.match(manualEntryShiftIssue({choice:'day',shiftHours:12,batchShift:'S2',bookDate:DEC}),/LMV only/);
 assert.equal(manualEntryShiftIssue({choice:'day',shiftHours:12,batchShift:'S2',bookDate:NOV}),'');
 // Owner, 3 Dec 2026 (test/strict-shift-rule.test.mjs): VLB and ELB shifts are 8 hours; 12 Hrs is no longer a choice.
 assert.match(manualEntryShiftIssue({choice:'batch',shiftHours:12,batchShift:'S2',bookDate:DEC}),/8 hours/);
 assert.equal(manualEntryShiftIssue({choice:'batch',shiftHours:8,batchShift:'S2',bookDate:DEC}),'');
 assert.equal(manualEntryShiftIssue({choice:'day',shiftHours:12,batchShift:'S2',bookDate:DEC,saved:'day'}),'','a saved Day card and its relief card keep Day');
 assert.match(manualEntryShiftIssue({choice:'day',shiftHours:12,batchShift:'S2',bookDate:DEC,flexibleHours:true}),/LMV only/,'Jayant too');
 const blank=manualEntryShiftIssue({choice:'',shiftHours:8,bookDate:DEC});
 assert.match(blank,/Shift is mandatory/);assert.doesNotMatch(blank,/Day or Night/,'the message no longer offers Day or Night');
});

test('the log book save refuses a new Day / Night on a December VLB or ELB manual card, never on LMV, November or a saved card',()=>{
 const card=(bookDate,more={})=>({bookDate,location:'Sasti OC',assetId:'1',employeeId:'21',shiftId:'31',shiftHours:12,openingHmr:100,closingHmr:106,openingKmr:100,closingKmr:120,trips:[],manualShift:'day',...more});
 for(const kind of ['vehicle','equipment']){
  assert.throws(()=>normalizeLogBook(kind,card(DEC),{manualEntry:true}),/LMV only/,kind);
  assert.equal(normalizeLogBook(kind,card(NOV),{manualEntry:true}).manualShift,'day',kind+' in November');
  assert.equal(normalizeLogBook(kind,card(DEC),{manualEntry:true,savedManualShift:'day'}).manualShift,'day',kind+' saved as Day');
  const batch=normalizeLogBook(kind,card(DEC,{manualShift:''}),{manualEntry:true});
  assert.deepEqual([batch.manualShift,batch.shiftHours],['',12],kind+': the batch shift with 12 Hrs is saved');
 }
 assert.equal(normalizeLogBook('lmv',card(DEC),{manualEntry:true}).manualShift,'day');
});

// The ELB Manual machine entry save (server/rules/vlb-batch-stages.mjs), with a database that answers only what it reads.
function fleetFixture({saved=null}={}){
 const row={asset_id:'19',door:'EX19',trips:0,logbook_id:saved?42:null},shift={site:'Sasti OC',shiftCode:'II',startTime:'13:00',endTime:'21:00'},resolved=[];
 const client={async query(sql,args){
  if(sql.includes('FROM mis_vlb_batches older'))return {rows:[]};
  if(sql.startsWith('SELECT * FROM mis_vlb_batch_fleet'))return {rows:[row]};
  if(sql.startsWith('SELECT asset_id FROM mis_vlb_batch_fleet'))return {rows:[{asset_id:'19'}]};
  if(sql.includes('manual_shift'))return {rows:[{revision:3,manual_shift:saved}]};
  if(sql.includes('SELECT revision'))return {rows:[{revision:3}]};
  if(sql.includes("master_name='Vehicle transfers'"))return {rows:[]};
  if(sql.includes("master_name='Equipment master'"))return {rows:[{id:'19',record_data:{door:'EX19',site:'Sasti OC',group:'Excavator'}}]};
  if(sql.includes("master_name='Shift Master'"))return {rows:[{id:'4',record_data:shift}]};
  if(sql.includes('FROM master_records WHERE id=ANY'))return {rows:[{id:'7',master_name:'Employee master',record_data:{name:'Operator A',site:'Sasti OC'}}].filter(m=>args[0].map(String).includes(m.id))};
  return {rows:[]};
 }};
 const ops={allowEditSaved:true,async readHours(){return {breakdownHours:0,breakdowns:[]};},resolve:async(c,kind,input,options)=>{resolved.push(options);return {...input};},insert:async(c,kind,data)=>({id:1,book_no:'ELB1',data})};
 return {client,ops,resolved};
}
const decBatch={id:'batch',site:'Sasti OC',report_date:DEC,shift:'S2',stage:'elb_open'};
const machine={entryMode:'working-only',shiftHours:12,employeeId:'7',openingHmr:100,closingHmr:110,requestKey:'k'};

test('the ELB machine entry save refuses Day and 12 Hrs in a December batch and saves the batch shift on 8 Hrs',async()=>{
 const f=fleetFixture();
 await assert.rejects(()=>saveFleetEntry(f.client,decBatch,'19',{...machine,manualShift:'day'},'mis',f.ops),error=>error.status===400&&/LMV only/.test(error.fields.manualShift));
 assert.equal(f.resolved.length,0,'nothing was saved');
 // Owner, 3 Dec 2026: the batch shift is saved on 8 Hrs; 12 Hrs is refused (test/strict-shift-rule.test.mjs).
 await assert.rejects(()=>saveFleetEntry(f.client,decBatch,'19',{...machine,manualShift:'batch'},'mis',f.ops),/8 hours/);
 const record=await saveFleetEntry(f.client,decBatch,'19',{...machine,manualShift:'batch',shiftHours:8,closingHmr:106},'mis',f.ops);
 assert.deepEqual([record.data.manualShift,record.data.shiftHours,record.data.bookShiftCode],['',8,'S2']);
 const november=fleetFixture();
 const kept=await saveFleetEntry(november.client,{...decBatch,report_date:NOV},'19',{...machine,manualShift:'day'},'mis',november.ops);
 assert.equal(kept.data.manualShift,'day','a November batch keeps the Day pick');
});

test('a December ELB already saved as Day keeps Day when it is edited, and the card rules are told so',async()=>{
 const f=fleetFixture({saved:'day'});
 const error=await saveFleetEntry(f.client,decBatch,'19',{...machine,manualShift:'day',revision:3},'mis',f.ops).then(()=>null,e=>e);
 assert.doesNotMatch(String(error?.message||''),/LMV only/);
 assert.equal(f.resolved[0]?.savedManualShift,'day');
 const other=fleetFixture({saved:''});
 await assert.rejects(()=>saveFleetEntry(other.client,decBatch,'19',{...machine,manualShift:'day',revision:3},'mis',other.ops),/LMV only/,'a card saved on the batch shift cannot be moved to Day');
});

// The three OT rules. Sasti OC: Shift A 05:00-13:00, B 13:00-21:00, C 21:00-05:00.
const site='Sasti OC';
const shifts=[['A','05:00','13:00'],['B','13:00','21:00'],['C','21:00','05:00']].map(([shiftCode,startTime,endTime],i)=>({id:String(31+i),site,shiftCode,shiftName:'Shift '+shiftCode,startTime,endTime,status:'Active'}));
const employees=[{id:'21',caliberId:'101',caliberCode:'CMLL101',name:'Driver One'}];
const assets=Array.from({length:4},(_,i)=>({id:String(i+1),door:'V'+(i+1),site,category:'Vehicle',group:i?'Excavator':'Tipper',make:'Volvo',model:'FMX'}));
function card(id,date,shift,patch={},extra={}){
 const data={bookDate:date,location:site,assetId:1,employeeId:21,caliberId:'101',employeeName:'Driver One',shiftId:30+shift,shiftName:'Shift '+['A','B','C'][shift-1],bookShiftCode:'S'+shift,masterShiftStart:shifts[shift-1].startTime,shiftHours:8,door:'V1',openingHmr:100,closingHmr:108,openingKmr:1000,closingKmr:1100,totalTrips:5,trips:[],...patch};
 return {id,book_no:'CARD-'+id,book_type:'vehicle',book_date:date,site,asset_id:data.assetId,data,batches:[{id:'b'+shift,name:'BATCH-S'+shift,closed_at:date}],...extra};
}
// An ELB entered on the batch shift with 12 Hrs, 10 HMR hours worked.
const twelve=(id,date,shift,patch={})=>card(id,date,shift,{shiftHours:12,manualShift:'',manualShiftOverride:true,assetId:2,door:'V2',closingHmr:110,...patch},{book_type:'equipment'});
const report=(records,from,to=from,extra={})=>buildManpowerReport({records,assets,employees,shifts,filters:{from,to},...extra});

test('only a VLB or ELB card of 12 Hrs under Shift A / B / C from 1 December is read as a 12-hour duty',()=>{
 assert.equal(twelveHourCard({kind:'equipment',bookDate:DEC,shift:'S2',shiftHours:12}),true);
 assert.equal(twelveHourCard({kind:'vehicle',bookDate:DEC,shift:'S1',shiftHours:'12'}),true);
 assert.equal(twelveHourCard({kind:'equipment',bookDate:NOV,shift:'S2',shiftHours:12}),false,'November is read as before');
 assert.equal(twelveHourCard({kind:'equipment',bookDate:DEC,shift:'S2',shiftHours:8}),false);
 assert.equal(twelveHourCard({kind:'equipment',bookDate:DEC,shift:'D',shiftHours:12}),false,'a Day / Night card already is one');
 assert.equal(twelveHourCard({kind:'lmv',bookDate:DEC,shift:'S2',shiftHours:12}),false,'LMV keeps its own Day / Night');
});

test('OT & Multiple Duties: a December 12 Hrs card under Shift B beside a Shift A card is brown, never red',()=>{
 const december=report([card(1,DEC,1),twelve(2,DEC,2)],DEC);
 assert.equal(december.ot.length,1);
 assert.equal(december.ot[0].severity,'review');assert.match(december.ot[0].reason,/12-hour/);
 assert.deepEqual(december.otDuties.map(d=>[d.shift,d.flag,d.twelve===true]),[['S1','normal',false],['S2','review',true]]);
 assert.equal(december.otDuties[1].hours,10,'10 HMR hours on a 12 Hrs card are valid hours');
 assert.ok(!december.exceptions.some(e=>/excessive HMR/.test(e.reason)),'and no review item for them');
 // The same two cards in November are read as before: back-to-back OT.
 const november=report([card(1,NOV,1),twelve(2,NOV,2)],NOV);
 assert.equal(november.ot[0].severity,'red');
 assert.ok(november.otDuties.every(d=>d.twelve!==true));
 // Two plain 8-hour shifts in December keep their OT.
 const plain=report([card(1,DEC,1),card(2,DEC,2,{assetId:2,door:'V2'},{book_type:'equipment'})],DEC);
 assert.deepEqual(plain.otDuties.map(d=>[d.shift,d.flag]),[['S1','normal'],['S2','red']]);
});

test('OT & Multiple Duties: a December 12 Hrs card under Shift C is not the overnight OT case with the next Shift A',()=>{
 const next='2026-12-02';
 assert.deepEqual(report([twelve(1,DEC,3),card(2,next,1)],DEC,next).ot,[]);
 assert.equal(report([card(1,DEC,3),card(2,next,1)],DEC,next).ot[0].severity,'red','two plain 8-hour cards still are');
});

test('the Attendance register answer carries the 12-hour mark to the roster; the HR feed lines are unchanged',()=>{
 const filters=manpowerFilters({from:DEC,to:DEC});
 const week=()=>trimAttendanceWeek(buildManpowerReport({records:[card(1,DEC,1),twelve(2,DEC,2)],assets,employees,shifts,filters,parts:'attendance'}));
 const register=attendanceAnswer({parts:[{window:{from:DEC,to:DEC},report:week()}],filters,scope:{sites:null},locked:[]});
 assert.deepEqual(register.otDuties.map(d=>[d.shift,d.twelve===true]),[['S1',false],['S2',true]]);
 const hrWeek=trimAttendanceWeek(buildManpowerReport({records:[card(1,DEC,1),twelve(2,DEC,2)],assets,employees,shifts,filters,parts:'hr-attendance'}));
 const feed=attendanceAnswer({parts:[{window:{from:DEC,to:DEC},report:hrWeek}],filters,hr:true,scope:{sites:null},locked:[]});
 assert.ok(feed.otDuties.length===2&&feed.otDuties.every(d=>!('twelve' in d)));
 assert.deepEqual(feed.performance.map(p=>[p.shift,p.start.slice(-5),p.end.slice(-5)]),[['S1','05:00','13:00'],['S2','13:00','21:00']],'HR Pulse still gets the Shift Master times');
});

test('Final Attendance Roster: a 12 Hrs card under Shift A / B / C over another shift of the date gives no OT day',()=>{
 const vlb=(shift,more={})=>({date:DEC,shift,logBooks:['VLB'],logBook:'VLB',trips:5,hours:8,...more});
 const elb=(shift,more={})=>({date:DEC,shift,logBooks:['ELB'],logBook:'ELB',trips:null,hours:10,...more});
 assert.equal(otDaysOf([vlb('S1'),elb('S2',{twelve:true})]),0,'as a Day / Night card beside Shift A / B / C: taken as one');
 assert.equal(otDaysOf([vlb('S1'),elb('S2')]),1,'two 8-hour shifts keep their OT day');
 assert.equal(otDaysOf([elb('S1',{twelve:true}),elb('S2',{twelve:true})]),1,'two 12-hour duties are two duties, as Day and Night are');
 // With the Shift Master times (Majri OC: A 04-12, B 12-20, C 20-04) the 12 hours run from the shift start.
 const at=h=>Date.parse(DEC+'T00:00:00+05:30')+h*3600000,on=(duty,from,to)=>({...duty,sched:[at(from),at(to)]});
 assert.equal(otDaysOf([on(vlb('S2'),12,20),on(elb('S1',{twelve:true}),4,12)]),0,'Shift A + 12 Hrs runs 04-16, over Shift B');
 assert.equal(otDaysOf([on(vlb('S1'),4,12),on(elb('S2',{twelve:true}),12,20)]),1,'Shift B + 12 Hrs starts when Shift A ends: separate work');
 assert.equal(otDaysOf([on(vlb('S3'),20,28),on(elb('S2',{twelve:true}),12,20)]),0,'and runs 12-24, over Shift C');
});

test('MIS-HR OT report: a 12 Hrs card under Shift A / B / C beside another shift pays no OT, as Day / Night',()=>{
 const at=(date,h)=>Date.parse(date+'T00:00:00Z')+h*3600000,SCHED={S1:[6,14],S2:[14,22],S3:[22,30]};
 const duty=(date,shift,more={})=>({id:date+shift,date,shift,employeeKey:'P1',siteKey:'DHOPTALA',site:'DHOPTALA OC',employeeId:'CMPLP1',caliberCode:'CMLLP1',employeeName:'Ramesh',category:'Operator',sched:[at(date,SCHED[shift][0]),at(date,SCHED[shift][1])],doors:'V1',batches:'B1',flagLabel:'',...more});
 const ot=duties=>buildMisHrOt({duties,from:DEC,to:'2026-12-05'}).otShifts.map(o=>o.date.slice(8)+o.shift);
 assert.deepEqual(ot([duty(DEC,'S1'),duty(DEC,'S2')]),['01S2'],'two 8-hour shifts: Shift B is OT');
 assert.deepEqual(ot([duty(DEC,'S1'),duty(DEC,'S2',{twelve:true})]),[]);
 assert.deepEqual(ot([duty(DEC,'S1',{twelve:true}),duty(DEC,'S2')]),[]);
 assert.deepEqual(ot([duty(DEC,'S3'),duty('2026-12-02','S1')]),['02S1'],'Shift C then the next Shift A is OT');
 assert.deepEqual(ot([duty(DEC,'S3',{twelve:true}),duty('2026-12-02','S1')]),[],'a 12 Hrs night is not the overnight case, as a Night card is not');
});
