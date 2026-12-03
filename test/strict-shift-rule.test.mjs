// The strict shift rule (owner, 3 Dec 2026): "we have to delete day and night option from vlb and elb dear, only lmv will
// have day and night and also in b shift lmv will not be allowed and in a shift day 12hrs entry and b shift lmv entry not
// allowed and c shift night lmv entry allowed, make this a very strict rule". Earlier the same day: "in vlb and elb there
// will be a,b,c batch shift each of 8 hrs. and for lmv batch it will be locked in a batch, but it will not come under
// 8 hrs sheme, it will come under 12 hrs shift"; a Day or Night batch: "No, LMV only"; "keep jayant as per photo only
// timing".
// By the card's duty date, from 1 December 2026. A saved card is never changed by the system and keeps its own shift.
import test from 'node:test';
import assert from 'node:assert/strict';
import {strictShiftIssue,lmvBatchDuty,manualEntryShiftIssue} from '../shared/duty-shift.mjs';
import {manualShiftChoices} from '../shared/manual-shift.mjs';
import {scanContextShiftIssue} from '../shared/scan-batch-context.mjs';
import {saveFleetEntry} from '../server/rules/vlb-batch-stages.mjs';

const NOV='2026-11-30',DEC='2026-12-01';
const issue=(kind,data,more={})=>strictShiftIssue({kind,bookDate:DEC,data:{shiftHours:8,...data},...more});

test('VLB and ELB from 1 December: Shift A, B and C of 8 hours pass',()=>{
 for(const kind of ['vehicle','equipment'])for(const code of ['S1','S2','S3'])assert.equal(issue(kind,{bookShiftCode:code}),'',kind+' '+code);
 assert.equal(issue('vehicle',{cardShift:'II'}),'');
});

test('VLB and ELB from 1 December: Day and Night are refused by every route',()=>{
 for(const kind of ['vehicle','equipment']){
  assert.match(issue(kind,{bookShiftCode:'S2',manualShift:'day',shiftHours:12}),/LMV only/,'picked on the card');
  assert.match(issue(kind,{bookShiftCode:'D',shiftHours:12}),/LMV only/,'a Day batch');
  assert.match(issue(kind,{bookShiftCode:'N',shiftHours:12}),/LMV only/,'a Night batch');
  assert.match(issue(kind,{cardShift:'Night',shiftHours:12}),/LMV only/,'the mark on a scanned card');
  assert.match(issue(kind,{bookShiftCode:'S1',shiftName:'Day'}),/LMV only/,'a Shift Master entry named Day');
 }
});

test('VLB and ELB from 1 December: 12 Hrs is refused, Jayant keeps its own timing',()=>{
 for(const kind of ['vehicle','equipment']){
  assert.match(issue(kind,{bookShiftCode:'S2',shiftHours:12}),/8 hours/,kind);
  assert.equal(issue(kind,{bookShiftCode:'S2',shiftHours:9},{flexibleHours:true}),'','Jayant Shift B is 9 hours');
  assert.equal(issue(kind,{bookShiftCode:'S1',shiftHours:7},{flexibleHours:true}),'','Jayant Shift A is 7 hours');
  assert.match(issue(kind,{bookShiftCode:'S1',manualShift:'night',shiftHours:9},{flexibleHours:true}),/LMV only/,'Jayant has no Day / Night on VLB or ELB either');
 }
});

test('November cards are outside the rule',()=>{
 assert.equal(strictShiftIssue({kind:'equipment',bookDate:NOV,data:{bookShiftCode:'S2',manualShift:'day',shiftHours:12}}),'');
 assert.equal(strictShiftIssue({kind:'lmv',bookDate:NOV,data:{bookShiftCode:'S2',shiftHours:8}}),'');
});

test('a saved VLB or ELB card keeps the shift it holds, and cannot move to another 12-hour one',()=>{
 const day={bookShiftCode:'S2',manualShift:'day',shiftHours:12};
 assert.equal(issue('equipment',day,{saved:day}),'');
 assert.match(issue('equipment',{...day,manualShift:'night'},{saved:day}),/LMV only/);
 const twelve={bookShiftCode:'S2',shiftHours:12};
 assert.equal(issue('equipment',twelve,{saved:twelve}),'','a card saved on 12 Hrs keeps 12 Hrs');
 assert.match(issue('equipment',twelve,{saved:{bookShiftCode:'S2',shiftHours:8}}),/8 hours/,'an 8-hour card cannot be moved to 12 Hrs');
 assert.match(issue('equipment',day,{saved:twelve}),/LMV only/);
});

test('the LMV shift of a batch: Day in Shift A, none in Shift B, Night in Shift C',()=>{
 assert.deepEqual(['S1','S2','S3','D','N',''].map(lmvBatchDuty),['day','','night','day','night','']);
});

test('LMV from 1 December: Day only in a Shift A batch, Night only in a Shift C batch, nothing in a Shift B batch',()=>{
 assert.equal(issue('lmv',{bookShiftCode:'S1',manualShift:'day',shiftHours:12}),'');
 assert.equal(issue('lmv',{bookShiftCode:'S3',manualShift:'night',shiftHours:12}),'');
 assert.match(issue('lmv',{bookShiftCode:'S1',shiftHours:8}),/Shift A batch.*Day/,'not a plain Shift A entry');
 assert.match(issue('lmv',{bookShiftCode:'S1',manualShift:'night',shiftHours:12}),/Shift A batch.*Day/);
 assert.match(issue('lmv',{bookShiftCode:'S3',manualShift:'day',shiftHours:12}),/Shift C batch.*Night/);
 assert.match(issue('lmv',{bookShiftCode:'S3',shiftHours:8}),/Shift C batch.*Night/);
 for(const manualShift of ['','day','night'])assert.match(issue('lmv',{bookShiftCode:'S2',manualShift,shiftHours:12}),/not allowed in a Shift B batch/,manualShift||'batch shift');
 assert.equal(issue('lmv',{cardShift:'I',manualShift:'day',shiftHours:12}),'','the batch is read from the card labels the save uses');
});

test('LMV from 1 December: a Day batch takes Day and a Night batch takes Night',()=>{
 assert.equal(issue('lmv',{bookShiftCode:'D',shiftHours:12}),'');
 assert.equal(issue('lmv',{bookShiftCode:'N',manualShift:'night',shiftHours:12}),'');
 assert.match(issue('lmv',{bookShiftCode:'D',manualShift:'night',shiftHours:12}),/Day/);
 assert.match(issue('lmv',{shiftHours:8}),/Day or Night/,'an LMV card with no shift at all');
});

test('LMV hours stay the card\'s own',()=>{
 assert.equal(issue('lmv',{bookShiftCode:'S3',manualShift:'night',shiftHours:8}),'','Dudhichua East Night is 21:00 to 05:00');
});

test('a saved LMV card keeps the shift and batch it holds',()=>{
 const shiftB={bookShiftCode:'S2',shiftHours:8};
 assert.equal(issue('lmv',shiftB,{saved:shiftB}),'');
 assert.match(issue('lmv',shiftB,{saved:{bookShiftCode:'S1',manualShift:'day'}}),/Shift B batch/,'it cannot be moved into a Shift B batch');
});

test('the Shift list of a manual card follows the rule',()=>{
 const values=input=>manualShiftChoices(input).map(row=>row.value);
 assert.deepEqual(values({kind:'lmv',bookDate:DEC,batchShift:'S1'}),['day']);
 assert.deepEqual(values({kind:'lmv',bookDate:DEC,batchShift:'S3'}),['night']);
 assert.deepEqual(values({kind:'lmv',bookDate:DEC,batchShift:'S2'}),[]);
 assert.deepEqual(values({kind:'lmv',bookDate:DEC,batchShift:'S2',saved:'night'}),['night'],'a saved card shows its own');
 assert.deepEqual(values({kind:'lmv',bookDate:DEC}),['day','night'],'no batch chosen yet');
 assert.deepEqual(values({kind:'lmv',bookDate:NOV,batchShift:'S2'}),['day','night'],'November as before');
 assert.deepEqual(values({kind:'equipment',bookDate:DEC,batchShift:'S1'}),[]);
});

test('ELB Manual machine entry from 1 December: batch shift and 8 Hrs only; a Day or Night batch takes no ELB',()=>{
 assert.equal(manualEntryShiftIssue({choice:'batch',shiftHours:8,batchShift:'S2',bookDate:DEC}),'');
 assert.match(manualEntryShiftIssue({choice:'batch',shiftHours:12,batchShift:'S2',bookDate:DEC}),/8 hours/);
 assert.equal(manualEntryShiftIssue({choice:'batch',shiftHours:12,batchShift:'S2',bookDate:DEC,savedHours:12}),'','a card saved on 12 Hrs keeps it');
 assert.equal(manualEntryShiftIssue({choice:'batch',shiftHours:12,batchShift:'S2',bookDate:NOV}),'');
 assert.equal(manualEntryShiftIssue({choice:'batch',shiftHours:9,batchShift:'S2',bookDate:DEC,flexibleHours:true}),'','Jayant');
 assert.match(manualEntryShiftIssue({choice:'batch',shiftHours:12,batchShift:'D',bookDate:DEC}),/LMV only/);
 assert.match(manualEntryShiftIssue({choice:'batch',shiftHours:'',batchShift:'S2',bookDate:DEC}),/Shift Hrs/);
});

test('a scan batch: no Day / Night Trip Card or Job Card batch, no LMV batch in Shift B, from 1 December',()=>{
 const context=(cardShift,more={})=>({bookDate:DEC,location:'Sasti OC',cardShift,...more});
 assert.equal(scanContextShiftIssue('vehicle',context('II')),'');
 assert.match(scanContextShiftIssue('vehicle',context('Day')),/LMV only/);
 assert.match(scanContextShiftIssue('equipment',context('Night')),/LMV only/);
 assert.match(scanContextShiftIssue('vehicle',context('II',{logBookKind:'lmv'})),/not allowed in a Shift B batch/);
 for(const shift of ['I','III','Day','Night'])assert.equal(scanContextShiftIssue('vehicle',context(shift,{logBookKind:'lmv'})),'',shift);
 assert.equal(scanContextShiftIssue('vehicle',{...context('Day'),bookDate:NOV}),'');
 assert.equal(scanContextShiftIssue('equipment',undefined),'');
});

// The ELB Manual machine entry save, with a database that answers only what it reads (as in day-night-lmv-only.test.mjs).
function fleetFixture({saved=null,savedHours=null}={}){
 const row={asset_id:'19',door:'EX19',trips:0,logbook_id:saved!==null||savedHours!==null?42:null},shift={site:'Sasti OC',shiftCode:'II',startTime:'13:00',endTime:'21:00'},resolved=[];
 const client={async query(sql,args){
  if(sql.includes('FROM mis_vlb_batches older'))return {rows:[]};
  if(sql.startsWith('SELECT * FROM mis_vlb_batch_fleet'))return {rows:[row]};
  if(sql.startsWith('SELECT asset_id FROM mis_vlb_batch_fleet'))return {rows:[{asset_id:'19'}]};
  if(sql.includes('manual_shift'))return {rows:[{revision:3,manual_shift:saved,shift_hours:savedHours}]};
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
const machine={entryMode:'working-only',manualShift:'batch',employeeId:'7',openingHmr:100,closingHmr:106,requestKey:'k'};

test('the ELB machine entry save refuses 12 Hrs in a December batch and saves 8 Hrs',async()=>{
 const f=fleetFixture();
 await assert.rejects(()=>saveFleetEntry(f.client,decBatch,'19',{...machine,shiftHours:12},'mis',f.ops),error=>error.status===400&&/8 hours/.test(error.message));
 assert.equal(f.resolved.length,0,'nothing was saved');
 const record=await saveFleetEntry(f.client,decBatch,'19',{...machine,shiftHours:8},'mis',f.ops);
 assert.deepEqual([record.data.manualShift,record.data.shiftHours,record.data.bookShiftCode],['',8,'S2']);
});

test('a December ELB already saved on 12 Hrs keeps it when it is edited, and the card rules are told so',async()=>{
 const f=fleetFixture({saved:'',savedHours:'12'});
 const error=await saveFleetEntry(f.client,decBatch,'19',{...machine,shiftHours:12,revision:3},'mis',f.ops).then(()=>null,e=>e);
 assert.doesNotMatch(String(error?.message||''),/8 hours/);
 assert.deepEqual(f.resolved[0]?.savedShift,{manualShift:'',shiftHours:12});
});
