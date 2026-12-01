import test from 'node:test';
import assert from 'node:assert/strict';
import {buildBatchStatusReport,buildBatchDetail,actionStage} from '../shared/batch-status-report.mjs';

// Owner's brief "MIS - five errors and prevention rules" (1 Dec 2026), error 5: Batch Status & Turnaround shows DLB
// as its own stage from 1 December 2026, Shift A (the batch's duty date): DLB from the LMV lock to the DLB lock, ELB
// from the DLB lock to batch close. November batches keep the earlier calculation.
const at=(date,clock)=>new Date(`${date}T${clock}:00+05:30`);
const shifts=[{id:'1',site:'Jayant',shiftCode:'A',startTime:'05:00',endTime:'12:00'},{id:'2',site:'Jayant',shiftCode:'B',startTime:'12:00',endTime:'21:00'},{id:'3',site:'Jayant',shiftCode:'C',startTime:'21:00',endTime:'05:00'}];
const ID='00000000-0000-4000-8000-0000000000d1';
function example(date,changes={}){
 const day=date==='2026-11-30'?'2026-12-01':date;
 const batch={id:ID,name:'JAYANT OC-'+date+'-S1',site:'Jayant',date,shift:'S1',stage:'closed',created_at:at(day,'12:30'),vlb_locked_at:at(day,'13:30'),lmv_locked_at:at(day,'14:20'),dlb_locked_at:at(day,'18:20'),closed_at:at(day,'18:30'),created_by:'site.one',cards:3,machines_total:1,machines_saved:1,...changes};
 const events=[['created','12:30'],['card_added','12:40'],['vlb_locked','13:30'],['lmv_locked','14:20'],['dlb_locked','18:20'],['machine_saved','18:25'],['saved_and_locked','18:30']]
  .map(([action,clock])=>({batch_id:ID,action,actor:'site.one',at:at(day,clock),item:''}));
 return {batch,events};
}
const detailOf=(date,changes,eventFilter=()=>true)=>{const {batch,events}=example(date,changes);return buildBatchDetail({batch,shifts,events:events.filter(eventFilter),lmvBooks:[],dlbBooks:[{book_no:'CAL/DLB/01-12-26/001',at:at('2026-12-01','16:00'),by:'driller.one'}],now:at('2026-12-02','09:00').getTime()});};
const stage=(detail,name)=>detail.stages.find(s=>s.stage===name);

test('December: DLB four hours, ELB ten minutes, DLB named the longest wait',()=>{
 const detail=detailOf('2026-12-01');
 assert.deepEqual(detail.timeline.map(r=>r.label),['Shift ended','Batch created','VLB locked','LMV locked','DLB locked','Batch locked']);
 assert.equal(stage(detail,'DLB').clockHours,4);
 assert.equal(stage(detail,'ELB').clockHours,0.2,'ten minutes');
 assert.match(detail.insight,/Longest wait: DLB stage/);
 assert.equal(detail.actions.find(a=>a.action==='DLB locked').stage,'DLB');
 assert.equal(detail.actions.find(a=>a.action==='DLB log book saved').stage,'DLB');
 assert.equal(stage(detail,'DLB').items,1);
});

test('December: the shift list, site totals and exports use the same DLB and ELB boundaries',()=>{
 const {batch,events}=example('2026-12-01');
 const report=buildBatchStatusReport({from:'2026-12-01',to:'2026-12-01',now:at('2026-12-02','09:00').getTime(),siteStarts:[{site:'Jayant',firstDate:'2026-12-01'}],shifts,batches:[batch],events,lmvBooks:[]});
 const row=report.shifts.find(r=>r.batchId===ID);
 assert.equal(row.dlbHours,4);assert.equal(row.elbHours,0.2);assert.equal(row.dlbUnverified,false);
 assert.equal(report.sites[0].slowestStage,'DLB');assert.equal(report.sites[0].slowestStageHours,4);
});

test('December: DLB still open, and a missing DLB lock time is unverified, never counted under ELB',()=>{
 const open=detailOf('2026-12-01',{stage:'dlb_open',dlb_locked_at:null,closed_at:null},e=>!['dlb_locked','machine_saved','saved_and_locked'].includes(e.action));
 assert.equal(open.timeline.find(r=>r.label==='DLB locked').at,null);
 assert.equal(stage(open,'ELB').clockHours,null);
 const missing=detailOf('2026-12-01',{dlb_locked_at:null},e=>e.action!=='dlb_locked');
 const point=missing.timeline.find(r=>r.label==='DLB locked');
 assert.equal(point.unverified,true);assert.match(point.remark,/unverified/);
 assert.equal(stage(missing,'DLB').clockHours,null);assert.equal(stage(missing,'ELB').clockHours,null);
 const {batch,events}=example('2026-12-01',{dlb_locked_at:null});
 const row=buildBatchStatusReport({from:'2026-12-01',to:'2026-12-01',now:at('2026-12-02','09:00').getTime(),siteStarts:[{site:'Jayant',firstDate:'2026-12-01'}],shifts,batches:[batch],events:events.filter(e=>e.action!=='dlb_locked'),lmvBooks:[]}).shifts.find(r=>r.batchId===ID);
 assert.equal(row.dlbUnverified,true);assert.equal(row.elbHours,null);
 // The history log alone still gives the DLB lock time.
 assert.equal(stage(detailOf('2026-12-01',{dlb_locked_at:null}),'DLB').clockHours,4);
});

test('December: a batch with no LMV lock has no DLB stage to wait for',()=>{
 const detail=detailOf('2026-12-01',{lmv_locked_at:null,dlb_locked_at:null},e=>!['lmv_locked','dlb_locked'].includes(e.action));
 assert.equal(detail.timeline.some(r=>r.label==='DLB locked'),false);
 assert.equal(detail.timeline.some(r=>r.unverified),false);
});

test('November, 30 November included, keeps the earlier calculation',()=>{
 for(const date of ['2026-11-28','2026-11-30']){
  const detail=detailOf(date);
  assert.deepEqual(detail.timeline.map(r=>r.label),['Shift ended','Batch created','VLB locked','LMV locked','Batch locked']);
  assert.equal(stage(detail,'DLB'),undefined);
  assert.equal(stage(detail,'ELB').clockHours,4.2,'as the report showed it before');
  assert.equal(detail.actions.find(a=>a.action==='DLB locked').stage,'Other');
  assert.equal(detail.actions.some(a=>a.action==='DLB log book saved'),false);
 }
 assert.equal(actionStage('dlb_locked'),'DLB');
});
