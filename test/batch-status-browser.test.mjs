// Batch Status & Turnaround (dashboard Sr 1): Steps 3 and 4 are worked out in the browser (owner, 7 Dec 2026, asked
// whether the last step of Sr 1, a batch's timeline, should open the old way too: "Yes, do it"). The report's one
// download holds what the batch route reads for every batch of the dates; the screen works the batch pressed out
// itself and asks the route, behind the steps, only for the Item column of the action list.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import express from 'express';
import React from 'react';
import {transformWithOxc} from 'vite';
import {PGlite} from '@electric-sql/pglite';
import {buildBatchDetail,batchDetailsReading,batchDetailHere,detailWithItems,DETAIL_EVENT_LIMIT,DETAIL_DLB_LIMIT,
 STAGE_LABELS,PENDING_STAGES,TARGET_HOURS,GOOD_PERCENT,POOR_PERCENT,MAX_DAYS,displayDate,sitesInsights,shiftsInsight} from '../shared/batch-status-report.mjs';
import {LIVE_REFRESH_MS,siteLiveCells,siteLockCells,lastLockLabel,batchLiveCell,liveSummary,agoLabel} from '../shared/batch-status-live.mjs';
import {RECENT_WINDOWS} from '../shared/recent-activity.mjs';
import {registerBatchStatusReport} from '../server/routes/batch-status-report-api.mjs';
import {displaySiteName} from '../shared/region-scope.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';
import {OPERATIONAL_START} from '../shared/operational-start.mjs';

const at=(day,clock)=>new Date(`${day}T${clock}+05:30`);
const NOW=at('2026-12-02','09:00:00').getTime();
const plain=value=>JSON.parse(JSON.stringify(value));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const id=n=>'00000000-0000-4000-8000-0000000000'+String(n).padStart(2,'0');
// N1 November (no DLB stage) · D1 December, locked, unlocked once and reopened once · D2 DLB open · D3 past DLB with no DLB
// lock time (unverified) · J1 another site, its VLB lock time only in the history · GONE a deleted batch.
const N1=id(1),D1=id(2),D2=id(3),D3=id(4),J1=id(5),GONE=id(6);
const SHIFTS=[{site:'Sasti',shiftCode:'A',startTime:'05:00',endTime:'13:00'},{site:'Sasti',shiftCode:'B',startTime:'13:00',endTime:'21:00'},{site:'Sasti',shiftCode:'C',startTime:'21:00',endTime:'05:00'},
 {site:'Jayant',shiftCode:'A',startTime:'05:00',endTime:'12:00'},{site:'Jayant',shiftCode:'B',startTime:'12:00',endTime:'21:00'}];
const BATCHES=[
 {id:N1,name:'SASTI OC-30TH NOV-S1',site:'Sasti',date:'2026-11-30',shift:'S1',stage:'closed',created:at('2026-11-30','15:00:00'),vlb:at('2026-11-30','16:00:00'),lmv:at('2026-11-30','16:10:00'),dlb:null,closed:at('2026-11-30','18:00:00'),by:'site.one'},
 // The batch spells its site another way than the Shift Master and its LMV log books do.
 {id:D1,name:'SASTI OC-1ST DEC-S1',site:'SASTI',date:'2026-12-01',shift:'S1',stage:'closed',created:at('2026-12-01','14:00:00'),vlb:at('2026-12-01','15:10:00'),lmv:at('2026-12-01','15:20:00'),dlb:at('2026-12-01','17:20:00'),closed:at('2026-12-01','17:50:00'),by:'site.one'},
 {id:D2,name:'SASTI OC-1ST DEC-S2',site:'Sasti',date:'2026-12-01',shift:'S2',stage:'dlb_open',created:at('2026-12-01','22:00:00'),vlb:at('2026-12-01','22:30:00'),lmv:at('2026-12-01','22:40:00'),dlb:null,closed:null,by:'site.two'},
 {id:D3,name:'SASTI OC-1ST DEC-S3',site:'Sasti',date:'2026-12-01',shift:'S3',stage:'elb_open',created:at('2026-12-02','06:00:00'),vlb:at('2026-12-02','06:30:00'),lmv:at('2026-12-02','06:40:00'),dlb:null,closed:null,by:'site.two'},
 {id:J1,name:'JAYANT OC-1ST DEC-S1',site:'Jayant',date:'2026-12-01',shift:'S1',stage:'closed',created:at('2026-12-01','13:00:00'),vlb:null,lmv:at('2026-12-01','13:40:00'),dlb:at('2026-12-01','13:50:00'),closed:at('2026-12-01','14:00:00'),by:'jayant.one'},
 {id:GONE,name:'deleted',site:'Sasti',date:'2026-12-01',shift:'D',stage:'vlb_open',created:at('2026-12-01','10:00:00'),vlb:null,lmv:null,dlb:null,closed:null,by:'site.one',deleted:at('2026-12-01','11:00:00')}];
const card=(no,door)=>({after:{book_no:no,data:{door,trips:[{note:'must-not-leak'}]}},before:null,logbookId:1});
// The history as the save routes write it: the Item of a line sits inside its detail.
const EVENTS=[
 [N1,'created','site.one','2026-11-30','15:00:00',{}],[N1,'card_added','site.one','2026-11-30','15:04:00',card('CAL/VLB/301126/S1/0001','V001')],[N1,'card_added','site.one','2026-11-30','15:30:00',card('CAL/VLB/301126/S1/0002','V002')],
 [N1,'vlb_locked','site.one','2026-11-30','16:00:00',{cards:2}],[N1,'lmv_locked','site.one','2026-11-30','16:10:00',{}],[N1,'dlb_locked','site.one','2026-11-30','16:30:00',{cards:1}],
 [N1,'machine_saved','site.one','2026-11-30','17:55:00',{door:'EX001',status:'worked'}],[N1,'saved_and_locked','site.one','2026-11-30','18:00:00',{}],
 [D1,'created','site.one','2026-12-01','14:00:00',{logbookIds:[]}],
 // Two cards saved in the same moment by the same person, then one by another person.
 [D1,'card_added','site.one','2026-12-01','14:05:00',card('CAL/VLB/011226/S1/0001','V101')],[D1,'card_added','site.one','2026-12-01','14:05:00',card('CAL/VLB/011226/S1/0002','V102')],
 [D1,'card_added','site.two','2026-12-01','14:09:00',card('CAL/VLB/011226/S1/0003','')],[D1,'card_updated','site.one','2026-12-01','14:12:00',{...card('CAL/VLB/011226/S1/0001','V101'),before:{book_no:'CAL/VLB/011226/S1/0001'}}],
 [D1,'card_added_duplicate','site.one','2026-12-01','14:13:00',{door:'V102',existing:'CAL/VLB/011226/S1/0002'}],[D1,'card_deleted','site.one','2026-12-01','14:20:00',{kind:'vehicle',logbookId:3,revision:1}],
 [D1,'vlb_locked','site.one','2026-12-01','15:00:00',{cards:2}],[D1,'vlb_unlocked','site.pm','2026-12-01','15:05:00',{reason:'one card missed'}],[D1,'vlb_locked','site.one','2026-12-01','15:10:00',{cards:2}],
 [D1,'lmv_locked','site.one','2026-12-01','15:20:00',{}],[D1,'dlb_locked','drill.one','2026-12-01','17:20:00',{cards:1}],[D1,'machine_saved','site.one','2026-12-01','17:22:00',{assetId:'9',door:'EX201',status:'worked',trips:4}],
 [D1,'machine_updated','site.one','2026-12-01','17:24:00',{assetId:'9',door:'EX201'}],[D1,'elb_card_linked','site.one','2026-12-01','17:25:00',{logbookId:8,bookNo:'CAL/ELB/01-12-26/001',door:'EX201'}],
 [D1,'machine_answer_idle','site.one','2026-12-01','17:26:00',{assetId:'10',book:'elb',status:'idle',reason:'No operator'}],[D1,'saved_and_locked','site.one','2026-12-01','17:30:00',{}],
 [D1,'reopened','site.pm','2026-12-01','17:40:00',{}],[D1,'saved_and_locked','site.one','2026-12-01','17:50:00',{}],
 [D2,'created','site.two','2026-12-01','22:00:00',{}],[D2,'card_added','site.two','2026-12-01','22:10:00',card('CAL/VLB/011226/S2/0001','V103')],[D2,'vlb_locked','site.two','2026-12-01','22:30:00',{}],[D2,'lmv_locked','site.two','2026-12-01','22:40:00',{}],
 [D3,'created','site.two','2026-12-02','06:00:00',{}],[D3,'card_added','site.two','2026-12-02','06:10:00',card('CAL/VLB/011226/S3/0001','V104')],[D3,'vlb_locked','site.two','2026-12-02','06:30:00',{}],[D3,'lmv_locked','site.two','2026-12-02','06:40:00',{}],
 [D3,'machine_saved','site.two','2026-12-02','08:00:00',{door:'EX202'}],
 [J1,'created','jayant.one','2026-12-01','13:00:00',{}],[J1,'card_added','jayant.one','2026-12-01','13:10:00',card('CAL/VLB/011226/S1/0101','J501')],[J1,'vlb_locked','jayant.one','2026-12-01','13:30:00',{}],
 [J1,'lmv_locked','jayant.one','2026-12-01','13:40:00',{}],[J1,'dlb_locked','jayant.one','2026-12-01','13:50:00',{}],[J1,'saved_and_locked','jayant.one','2026-12-01','14:00:00',{}]];
// LMV log books belong to a batch by site, date and shift. The site is the card's location when it has one.
const LMV=[
 ['CAL/LMV/01-12-26/001','Sasti','2026-12-01',{location:'Sasti OC',bookShiftCode:'S1',note:'must-not-leak'},'site.one','15:12:00'],
 ['CAL/LMV/01-12-26/002','Sasti','2026-12-01',{location:'Sasti',bookShiftCode:'S1'},'site.one','15:14:00','deleted'],
 ['CAL/LMV/01-12-26/003','Sasti','2026-12-01',{location:'Sasti',bookShiftCode:'S2'},'site.two','22:35:00'],
 ['CAL/LMV/01-12-26/004','Jayant','2026-12-01',{location:'Jayant',bookShiftCode:'S1'},'jayant.one','13:35:00'],
 ['CAL/LMV/30-11-26/001','Sasti','2026-11-30',{location:'Sasti',bookShiftCode:'S1'},'site.one','16:05:00'],
 ['CAL/LMV/01-12-26/005','Jayant','2026-12-01',{location:'Sasti',bookShiftCode:'S1'},'site.two','15:16:00'],
 ['CAL/LMV/01-12-26/006','Sasti','2026-12-01',{location:'Sasti',cardShift:'III'},'site.two','06:35:00','','2026-12-02']];
// DLB log books belong to a batch by its entries.
const DLB=[[D1,'CAL/DLB/01-12-26/001','drill.one','2026-12-01','16:00:00'],[D1,'CAL/DLB/01-12-26/002','drill.one','2026-12-01','16:30:00','deleted'],[D2,'CAL/DLB/01-12-26/003','drill.two','2026-12-01','23:00:00'],[N1,'CAL/DLB/30-11-26/001','drill.one','2026-11-30','16:20:00']];

async function world(t){
 const db=new PGlite();
 await db.exec(`CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB);
  CREATE TABLE mis_log_books(id BIGSERIAL PRIMARY KEY,book_no TEXT,book_type TEXT,book_date DATE,site TEXT,asset_id BIGINT,data JSONB,created_by TEXT,created_at TIMESTAMPTZ DEFAULT NOW(),deleted_at TIMESTAMPTZ);
  CREATE TABLE mis_vlb_batches(id UUID PRIMARY KEY,name TEXT,site TEXT,book_date DATE,shift TEXT,stage TEXT,created_at TIMESTAMPTZ,vlb_locked_at TIMESTAMPTZ,lmv_locked_at TIMESTAMPTZ,dlb_locked_at TIMESTAMPTZ,closed_at TIMESTAMPTZ,creator_login TEXT,created_by TEXT,deleted_at TIMESTAMPTZ,archived_at TIMESTAMPTZ);
  CREATE TABLE mis_vlb_batch_entries(batch_id UUID,logbook_id BIGINT);
  CREATE TABLE mis_vlb_batch_fleet(batch_id UUID,asset_id BIGINT,logbook_id BIGINT);
  CREATE TABLE mis_dlb_batch_entries(batch_id UUID,logbook_id BIGINT);
  CREATE TABLE mis_vlb_batch_audit(id BIGSERIAL PRIMARY KEY,batch_id UUID,actor TEXT,action TEXT,occurred_at TIMESTAMPTZ,detail JSONB DEFAULT '{}');`);
 for(const shift of SHIFTS)await db.query("INSERT INTO master_records(master_name,record_data) VALUES('Shift Master',$1)",[JSON.stringify(shift)]);
 for(const b of BATCHES)await db.query('INSERT INTO mis_vlb_batches(id,name,site,book_date,shift,stage,created_at,vlb_locked_at,lmv_locked_at,dlb_locked_at,closed_at,creator_login,deleted_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)',
  [b.id,b.name,b.site,b.date,b.shift,b.stage,b.created,b.vlb,b.lmv,b.dlb,b.closed,b.by,b.deleted||null]);
 for(const [batch,action,actor,day,clock,detail] of EVENTS)await db.query('INSERT INTO mis_vlb_batch_audit(batch_id,actor,action,occurred_at,detail) VALUES($1,$2,$3,$4,$5)',[batch,actor,action,at(day,clock),JSON.stringify(detail)]);
 for(const [no,site,date,data,by,clock,gone,savedOn] of LMV)await db.query("INSERT INTO mis_log_books(book_no,book_type,book_date,site,asset_id,data,created_by,created_at,deleted_at) VALUES($1,'lmv',$2,$3,1,$4,$5,$6,$7)",[no,date,site,JSON.stringify(data),by,at(savedOn||date,clock),gone?at(date,'23:59:00'):null]);
 for(const [batch,no,by,day,clock,gone] of DLB){
  const book=(await db.query("INSERT INTO mis_log_books(book_no,book_type,book_date,site,asset_id,data,created_by,created_at,deleted_at) VALUES($1,'dlb',$2,'Sasti',1,'{}',$3,$4,$5) RETURNING id",[no,day,by,at(day,clock),gone?at(day,'23:59:00'):null])).rows[0].id;
  await db.query('INSERT INTO mis_dlb_batch_entries VALUES($1,$2)',[batch,book]);
 }
 const statements=[],query=(sql,args)=>{statements.push(sql);return db.query(sql,args);},pool={query,connect:async()=>({query,release(){}})};
 const app=express();
 const auth=(req,res,next)=>{if(!req.headers.authorization)return res.status(401).json({error:'Sign in'});req.logBookScope=req.headers.authorization==='admin'?{sites:null}:{sites:[canonicalSiteName('Sasti')]};next();};
 registerBatchStatusReport(app,{pool,protect:[auth],ensureBooks:async()=>{},now:()=>NOW});app.use((e,req,res,next)=>res.status(500).json({error:e.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.on('listening',r));
 t.after(async()=>{server.closeAllConnections();server.close();await db.close();});
 const get=async(path,token='admin')=>{const response=await fetch(`http://127.0.0.1:${server.address().port}${path}`,{headers:{Authorization:token}}),body=await response.json();assert.equal(response.status,200,path+' '+JSON.stringify(body));return body;};
 return {get,statements,db};
}
const LIST='/api/reports/batch-status?from=2026-11-30&to=2026-12-01',BATCH='/api/reports/batch-status/batch?id=';
// The lines of the reading that carry their own item: an LMV or DLB log book, whose number came with it.
const OWN_ITEM=['LMV log book saved','DLB log book saved'];
const withoutHistoryItems=served=>({...served,actions:served.actions.map(a=>OWN_ITEM.includes(a.action)?a:{...a,item:''})});

test('every batch worked out from the report’s one download is the batch route’s own answer, line for line',async t=>{
 const {get,statements}=await world(t);
 const report=await get(LIST);
 assert.deepEqual(Object.keys(report.details.batches).sort(),[N1,D1,D2,D3,J1].sort(),'every batch of the dates, none deleted');
 const answers={};
 for(const batchId of [N1,D1,D2,D3,J1]){
  const {asOf,...served}=await get(BATCH+batchId);
  const here=plain(batchDetailHere(report.details,batchId,Date.parse(report.asOf)));
  assert.equal(asOf,report.asOf);
  assert.deepEqual(here,withoutHistoryItems(served),batchId+': the timeline, the stages, the rework and every action, all but the Item of a history line');
  assert.deepEqual(plain(detailWithItems(here,served)),served,batchId+': and with the items the route gives, the same answer whole');
  answers[batchId]=served;
 }
 // The sample holds what it is meant to hold, so the comparison above means something.
 const d1=answers[D1],labels=list=>list.map(r=>r.label);
 assert.deepEqual(labels(d1.timeline),['Shift ended','Batch created','VLB locked','LMV locked','DLB locked','Batch locked']);
 assert.deepEqual(d1.stages.map(s=>s.stage),['VLB','LMV','DLB','ELB','Whole batch']);
 assert.deepEqual(d1.actions.filter(a=>a.action==='Trip card saved').map(a=>a.item),['CAL/VLB/011226/S1/0001 · V101','CAL/VLB/011226/S1/0002 · V102','CAL/VLB/011226/S1/0003'],'two cards of one moment keep their own items, in order');
 assert.deepEqual(d1.actions.filter(a=>a.action==='LMV log book saved').map(a=>a.item),['CAL/LMV/01-12-26/001','CAL/LMV/01-12-26/005'],'by the card’s location and the batch’s shift, whatever the spelling; a deleted one is left out');
 assert.deepEqual(d1.actions.filter(a=>a.action==='DLB log book saved').map(a=>a.item),['CAL/DLB/01-12-26/001']);
 assert.deepEqual(d1.actions.filter(a=>a.stage==='Other').map(a=>[a.action,a.item]),[['machine answer idle','']]);
 assert.deepEqual(d1.rework.map(r=>r.count),[1,1,1,1,1]);
 assert.equal(d1.actions.find(a=>a.action==='ELB card linked').item,'CAL/ELB/01-12-26/001');
 assert.deepEqual(labels(answers[N1].timeline),['Shift ended','Batch created','VLB locked','LMV locked','Batch locked'],'November has no DLB stage');
 assert.equal(answers[N1].actions.some(a=>a.action==='DLB log book saved'),false);assert.equal(answers[N1].actions.find(a=>a.action==='DLB locked').stage,'Other');
 assert.match(answers[D2].insight,/^DLB open\. Pending for 12 hours since the shift ended\./);
 assert.equal(answers[D3].timeline.find(r=>r.label==='DLB locked').remark,'DLB lock time not recorded: DLB and ELB times unverified');
 assert.equal(answers[J1].timeline.find(r=>r.label==='VLB locked').at,at('2026-12-01','13:30:00').toISOString(),'a lock time the batch no longer holds comes from its history');
 assert.equal(answers[J1].timeline[0].at,at('2026-12-01','12:00:00').toISOString(),'the shift end of the batch’s own site');
 assert.equal(statements.some(sql=>/\b(INSERT|UPDATE|DELETE|ALTER|CREATE|DROP)\b/i.test(sql)),false,'the report and the batch route only read');
});

test('the download keeps to the caller’s sites and holds no card: numbers for the history, and the LMV and DLB book numbers',async t=>{
 const {get}=await world(t);
 const all=await get(LIST),own=await get(LIST,'reader');
 assert.deepEqual(Object.keys(own.details.batches).sort(),[N1,D1,D2,D3].sort(),'a login of one site is sent that site’s batches only');
 assert.equal(JSON.stringify(own.details).includes('jayant'),false,'no name, login or book of another site');
 assert.deepEqual(own.details.batches[D1],all.details.batches[D1]);
 // An LMV log book filed under another site whose card says this site is this site's, as the batch route takes it.
 assert.deepEqual(own.details.batches[D1].lmv.filter((value,index)=>index%3===0),['CAL/LMV/01-12-26/001','CAL/LMV/01-12-26/005']);
 for(const batch of Object.values(all.details.batches)){
  assert.equal(batch.events.length%3,0);assert.equal(batch.events.every(Number.isInteger),true,'a history line is three numbers: action, person, time');
  assert.equal(batch.times.every(time=>time===null||Number.isInteger(time)),true);
 }
 const text=JSON.stringify(all);
 for(const absent of ['must-not-leak','V101','EX201','CAL/VLB/','one card missed','No operator'])assert.equal(text.includes(absent),false,absent+' stays on the server');
 assert.deepEqual([...all.details.actions].sort(),[...new Set(EVENTS.map(e=>e[1]))].sort(),'each action name once');
 assert.deepEqual([...all.details.people].sort(),[...new Set(EVENTS.map(e=>e[2]))].sort(),'each login once');
 // The report itself is what it was: the reading is beside it, not in its lines.
 assert.deepEqual(Object.keys(all).sort(),['asOf','details','from','idleLimitMinutes','shifts','sites','targetHours','to','today','total'].sort());
 assert.equal(all.shifts.find(r=>r.batchId===D1).lmvBooks,2);
});

test('the reading is cut to the batch route’s own limits, so a very long history gives the same lines',()=>{
 const batch={id:D1,name:'LONG',site:'Sasti',date:'2026-12-01',shift:'S1',stage:'vlb_open',created_at:at('2026-12-01','14:00:00'),vlb_locked_at:null,lmv_locked_at:null,dlb_locked_at:null,closed_at:null,created_by:'site.one'};
 const start=at('2026-12-01','14:00:00').getTime(),shifts=SHIFTS.map((s,i)=>({...s,id:String(i+1)}));
 const events=Array.from({length:DETAIL_EVENT_LIMIT+3},(_,i)=>({batch_id:D1,action:i?'card_added':'created',actor:i%2?'site.one':'site.two',at:new Date(start+i*1000)}));
 const dlbBooks=Array.from({length:DETAIL_DLB_LIMIT+2},(_,i)=>({batch_id:D1,book_no:'DLB-'+i,by:'drill.one',at:new Date(start+i*500)}));
 const details=plain(batchDetailsReading({batches:[batch],events,lmvBooks:[],dlbBooks,shifts}));
 assert.equal(details.batches[D1].events.length,DETAIL_EVENT_LIMIT*3);assert.equal(details.batches[D1].dlb.length,DETAIL_DLB_LIMIT*3);
 const served=plain(buildBatchDetail({batch,shifts,events:events.slice(0,DETAIL_EVENT_LIMIT),lmvBooks:[],dlbBooks:dlbBooks.slice(0,DETAIL_DLB_LIMIT),now:NOW}));
 assert.deepEqual(plain(batchDetailHere(details,D1,NOW)),served);
 assert.equal(served.actions.length,DETAIL_EVENT_LIMIT+DETAIL_DLB_LIMIT);
 const route=readFileSync(new URL('../server/routes/batch-status-report-api.mjs',import.meta.url),'utf8');
 assert.match(route,/ORDER BY occurred_at,id LIMIT \$\{DETAIL_EVENT_LIMIT\}`/);assert.match(route,/ORDER BY l\.id LIMIT \$\{DETAIL_DLB_LIMIT\}`/);
});

test('with no reading, or for a batch it does not hold, nothing is worked out here; a shift end it holds is not looked up again',()=>{
 assert.equal(batchDetailHere(undefined,D1,NOW),null);assert.equal(batchDetailHere({batches:{}},D1,NOW),null);assert.equal(batchDetailHere({batches:{[D1]:{}}},D1,NOW),null);
 const batch={id:D1,name:'X',site:'Sasti',date:'2026-12-01',shift:'S1',stage:'vlb_open',created_at:at('2026-12-01','14:00:00')},shifts=SHIFTS.map((s,i)=>({...s,id:String(i+1)}));
 assert.equal(buildBatchDetail({batch,shifts,now:NOW}).timeline[0].at,at('2026-12-01','13:00:00').toISOString(),'from the Shift Master');
 assert.equal(buildBatchDetail({batch,shifts,now:NOW,shiftEnd:null}).timeline[0].at,null,'a shift with no end time stays so');
 assert.equal(buildBatchDetail({batch,shifts,now:NOW,shiftEnd:at('2026-12-01','12:00:00').getTime()}).timeline[0].at,at('2026-12-01','12:00:00').toISOString());
});

test('the items are set on the lines they belong to, also after more was saved in the batch',()=>{
 const line=(clock,action,by,item='',stage='VLB')=>({at:at('2026-12-01',clock).toISOString(),stage,action,by,item});
 const here={batch:{id:D1},actions:[line('14:05:00','Trip card saved','a'),line('14:05:00','Trip card saved','a'),line('14:05:00','Trip card saved','b'),line('15:12:00','LMV log book saved','a','LMV-1','LMV'),line('15:12:00','LMV log book saved','a','LMV-2','LMV'),line('16:00:00','Trip card deleted','a')]};
 const served={actions:[line('14:05:00','Trip card saved','a','CARD-1'),line('14:05:00','Trip card saved','a','CARD-2'),line('14:05:00','Trip card saved','b','CARD-3'),
  // LMV-1 was deleted after the report opened: the route no longer gives it.
  line('15:12:00','LMV log book saved','a','LMV-2','LMV'),line('16:00:00','Trip card deleted','a'),
  // Saved after the report opened: the report shows it when it is read again.
  line('16:30:00','Trip card saved','a','CARD-4')]};
 const done=detailWithItems(here,served);
 assert.deepEqual(done.actions.map(a=>a.item),['CARD-1','CARD-2','CARD-3','LMV-1','LMV-2','']);
 assert.equal(done.batch,here.batch);assert.deepEqual(here.actions.map(a=>a.item),['','','','LMV-1','LMV-2',''],'the lines worked out here are not changed in place');
 assert.equal(detailWithItems(here,null),here);assert.equal(detailWithItems(here,{}),here);assert.equal(detailWithItems(null,served),null);
});

// The screen, rendered without React (as test/ot-steps-browser.test.mjs does): state in slots, each effect run when its
// dependencies change, after the clean-up of its run before, as React does. The screen's timers are the test's: a wait
// ends when the test says so (view.timers.fire).
const ReportSection=()=>null;
const nodes=(tree,type)=>{const found=[];const visit=node=>{if(Array.isArray(node))return node.forEach(visit);if(!React.isValidElement(node))return;if(node.type===type)found.push(node);visit(node.props.children);};visit(tree);return found;};
const source=readFileSync(new URL('../src/batch-status-report.jsx',import.meta.url),'utf8');
async function screen(fetch){
 const {code}=await transformWithOxc(source.replace(/^import .*;\r?\n/gm,'').replaceAll('export default function','function').replaceAll('export const','const'),'batch-status-report.jsx',{jsx:{runtime:'classic'}});
 const slots=[],ran=[],cleanups=[],waits=[];let cursor=0,effectAt=0;
 const useEffect=(effect,deps)=>{const i=effectAt++,before=ran[i];if(before&&deps&&before.length===deps.length&&deps.every((value,k)=>Object.is(value,before[k])))return;ran[i]=deps||null;cleanups[i]?.();cleanups[i]=effect();};
 const useState=init=>{const i=cursor++;if(!(i in slots))slots[i]=typeof init==='function'?init():init;return [slots[i],value=>{slots[i]=typeof value==='function'?value(slots[i]):value;}];};
 const setTimeout=(run,ms)=>{waits.push({run,ms,over:false});return waits.length;},clearTimeout=id=>{if(id)waits[id-1].over=true;};
 const timers={waiting:()=>waits.filter(w=>!w.over).map(w=>w.ms),fire:async()=>{const next=waits.find(w=>!w.over);assert.ok(next,'the screen is waiting to try again');next.over=true;next.run();await tick();}};
 const environment={React,useEffect,useMemo:fn=>fn(),useState,fetch,setTimeout,clearTimeout,OPERATIONAL_START,displaySiteName,RECENT_WINDOWS,
  STAGE_LABELS,PENDING_STAGES,TARGET_HOURS,GOOD_PERCENT,POOR_PERCENT,MAX_DAYS,displayDate,sitesInsights,shiftsInsight,batchDetailHere,detailWithItems,
  LIVE_REFRESH_MS,siteLiveCells,siteLockCells,lastLockLabel,batchLiveCell,liveSummary,agoLabel,
  StepBackButton:()=>null,DateShiftGrid:()=>null,dateShiftGrid:()=>({}),dateLine:r=>({key:r.date,label:r.date}),siteDateLine:r=>({key:r.siteKey+'|'+r.date}),startVisiblePoll:read=>{void read();return()=>{};}};
 const render=new Function(...Object.keys(environment),code+';return BatchStatusReport')(...Object.values(environment));
 const view=()=>{cursor=0;effectAt=0;return render({session:{token:'test'},ReportSection,embedded:true,initialFrom:'2026-11-30',initialTo:'2026-12-01'});};
 view.slots=slots;view.timers=timers;
 return view;
}
// State slots of the screen, in the order it declares them.
const SITE=5,BATCH_ID=7,ACTIONS=9;
// The network of the test: every address asked is written down, and each answer comes when the test gives it.
function network(){
 const asked=[],waiting=[];
 const fetch=url=>{asked.push(String(url));return new Promise(resolve=>waiting.push({url:String(url),resolve}));};
 const answer=async(part,body,ok=true)=>{const index=waiting.findIndex(w=>w.url.includes(part));assert.notEqual(index,-1,'the screen asked for '+part);waiting.splice(index,1)[0].resolve({ok,json:async()=>body});await tick();await tick();await tick();};
 return {asked,fetch,answer,batchReads:()=>asked.filter(url=>url.includes('/batch?'))};
}
const section=(tree,category)=>nodes(tree,ReportSection).find(n=>n.props.category===category)?.props;
const categories=tree=>nodes(tree,ReportSection).map(n=>n.props.category);
const says=(tree,words)=>nodes(tree,'p').some(n=>[n.props.children].flat().join('').includes(words));
const SASTI=canonicalSiteName('Sasti'),STEP3=['batch-status-timeline','batch-status-stages','batch-status-rework'];

test('pressing a batch draws its timeline at once from the report’s download; only the Item column is read, behind the steps',async t=>{
 const {get}=await world(t),report=await get(LIST),{asOf,...served}=await get(BATCH+D1),{asOf:other,...servedD2}=await get(BATCH+D2);
 const net=network(),view=await screen(net.fetch);
 view();
 assert.deepEqual(net.asked,['/api/reports/batch-status?from=2026-11-30&to=2026-12-01'],'one download when the report opens');
 await net.answer('/api/reports/batch-status?',report);
 assert.deepEqual(categories(view()),['batch-status-live','batch-status-sites'],'Step 1');
 view.slots[SITE]=SASTI;
 assert.ok(categories(view()).includes('batch-status-shifts'),'Step 2');
 assert.deepEqual(net.batchReads(),[],'no batch is read before one is pressed');
 // The batch is pressed. Step 3 is on the page in this same drawing: the batch route has answered nothing yet.
 view.slots[BATCH_ID]=D1;
 let tree=view();
 assert.deepEqual(categories(tree).filter(c=>STEP3.includes(c)),STEP3);
 assert.equal(says(tree,'Reading the batch'),false,'nothing waits');
 assert.deepEqual(plain(section(tree,'batch-status-timeline').rows),served.timeline);
 assert.deepEqual(plain(section(tree,'batch-status-stages').rows),served.stages);
 assert.deepEqual(plain(section(tree,'batch-status-rework').rows),served.rework);
 assert.equal(section(tree,'batch-status-timeline').title,'Step 3 · SASTI OC-1ST DEC-S1 · timeline');
 assert.match(section(tree,'batch-status-timeline').description,/ · Locked · entered by site\.one · as on 02-12-26 09:00$/,'as on the time of the download, like Steps 1 and 2');
 assert.ok(nodes(tree,'p').some(n=>n.props.children===served.insight),'the line in words above the timeline');
 assert.deepEqual(net.batchReads(),[BATCH+D1],'the batch route is asked once, behind the steps');
 // Step 4 before that answer: every action is there; the Item of a history line says it is on its way.
 view.slots[ACTIONS]='*';
 tree=view();
 let lines=section(tree,'batch-status-actions');
 assert.deepEqual(plain(lines.rows),withoutHistoryItems(served).actions.map(a=>OWN_ITEM.includes(a.action)?a:{...a,item:'…'}));
 assert.match(lines.description,/not as work\. The Item column is being read\.$/);
 // The answer comes: the items are on the same lines, and nothing else on the page moves.
 await net.answer('/batch?',{...served,asOf});
 tree=view();lines=section(tree,'batch-status-actions');
 assert.deepEqual(plain(lines.rows),served.actions);
 assert.match(lines.description,/not as work\.$/);
 assert.deepEqual(plain(section(tree,'batch-status-timeline').rows),served.timeline);
 view.slots[ACTIONS]='VLB';
 assert.deepEqual(plain(section(view(),'batch-status-actions').rows),served.actions.filter(a=>a.stage==='VLB'),'one stage of the action list, worked out here as before');
 // Another batch: at once again, and one read behind it. An answer for the batch before is never set on this one.
 view.slots[BATCH_ID]=D2;view.slots[ACTIONS]='*';
 tree=view();
 assert.deepEqual(plain(section(tree,'batch-status-timeline').rows),servedD2.timeline);
 assert.equal(plain(section(tree,'batch-status-actions').rows).find(a=>a.action==='Trip card saved').item,'…');
 assert.deepEqual(net.batchReads(),[BATCH+D1,BATCH+D2]);
 // The batch route cannot answer. The read is tried again by itself, 3 seconds on and then 8, with the steps on screen
 // and the Item column still on its way; only after the third failure does the column say it could not be read.
 assert.deepEqual(view.timers.waiting(),[],'nothing waits to be tried again while the reads answer');
 await net.answer('/batch?',{error:'The server is busy.'},false);
 tree=view();
 assert.match(section(tree,'batch-status-actions').description,/The Item column is being read\.$/);
 assert.deepEqual(view.timers.waiting(),[3000]);
 await view.timers.fire();
 assert.deepEqual(net.batchReads(),[BATCH+D1,BATCH+D2,BATCH+D2],'the second try');
 await net.answer('/batch?',{error:'The server is busy.'},false);
 assert.match(section(view(),'batch-status-actions').description,/The Item column is being read\.$/);
 assert.deepEqual(view.timers.waiting(),[8000]);
 await view.timers.fire();
 assert.deepEqual(net.batchReads(),[BATCH+D1,BATCH+D2,BATCH+D2,BATCH+D2],'the third and last try');
 await net.answer('/batch?',{error:'The server is busy.'},false);
 tree=view();lines=section(tree,'batch-status-actions');
 assert.deepEqual(view.timers.waiting(),[],'it is not tried a fourth time');
 assert.deepEqual(categories(tree).filter(c=>STEP3.includes(c)),STEP3);
 assert.deepEqual(plain(lines.rows),withoutHistoryItems(servedD2).actions);
 assert.match(lines.description,/The Item column could not be read \(The server is busy\.\); every other column is complete\.$/);
 assert.equal(nodes(tree,'p').some(n=>n.props.role==='alert'),false,'no error in place of the steps');
 assert.deepEqual(net.asked.filter(url=>url.startsWith('/api/reports/batch-status?')),['/api/reports/batch-status?from=2026-11-30&to=2026-12-01'],'no press read the report again');
});

test('an Item read that fails once is tried again and fills the column; a wait is dropped when another batch is pressed',async t=>{
 const {get}=await world(t),report=await get(LIST),{asOf,...served}=await get(BATCH+D1),{asOf:other,...servedD2}=await get(BATCH+D2);
 const net=network(),view=await screen(net.fetch);
 view();await net.answer('/api/reports/batch-status?',report);
 view.slots[SITE]=SASTI;view.slots[BATCH_ID]=D1;view.slots[ACTIONS]='*';view();
 // The first read fails, the second answers: the items are on the lines and nothing ever said the column could not be read.
 await net.answer('/batch?',{error:'The server is busy.'},false);
 assert.match(section(view(),'batch-status-actions').description,/The Item column is being read\.$/);
 await view.timers.fire();
 await net.answer('/batch?',{...served,asOf});
 let lines=section(view(),'batch-status-actions');
 assert.deepEqual(plain(lines.rows),served.actions);
 assert.match(lines.description,/not as work\.$/);
 assert.deepEqual(view.timers.waiting(),[]);
 // Another batch, its read fails and waits to be tried again; the first batch is pressed again before that: the wait is
 // dropped with the batch it was for, and the batch now open is read afresh.
 view.slots[BATCH_ID]=D2;view();
 await net.answer('/batch?',{error:'The server is busy.'},false);
 assert.deepEqual(view.timers.waiting(),[3000]);
 view.slots[BATCH_ID]=D1;view();
 assert.deepEqual(view.timers.waiting(),[],'no try is left over for the batch that was closed');
 assert.deepEqual(net.batchReads(),[BATCH+D1,BATCH+D1,BATCH+D2,BATCH+D1]);
 await net.answer('/batch?',{...served,asOf});
 assert.deepEqual(plain(section(view(),'batch-status-actions').rows),served.actions);
 assert.deepEqual(plain(section(view(),'batch-status-timeline').rows),served.timeline);
 assert.match(source,/const ITEM_RETRY_MS=\[3000,8000\];/);
 assert.match(source,/if\(itemsOnly&&tries<ITEM_RETRY_MS\.length\)again=setTimeout\(ask,ITEM_RETRY_MS\[tries\+\+\]\);else setServed\(\{id:batchId,error:e\.message\}\);/);
 assert.match(source,/return\(\)=>\{c\.abort\(\);clearTimeout\(again\);\};/);
 void servedD2;
});

test('a report from a server that sends no reading asks for the batch as before',async t=>{
 const {get}=await world(t),{details,...old}=await get(LIST),{asOf,...served}=await get(BATCH+D1);
 const net=network(),view=await screen(net.fetch);
 view();await net.answer('/api/reports/batch-status?',old);
 view.slots[SITE]=SASTI;view.slots[BATCH_ID]=D1;
 let tree=view();
 assert.deepEqual(categories(tree).filter(c=>STEP3.includes(c)),[]);assert.ok(says(tree,'Reading the batch'));
 await net.answer('/batch?',{...served,asOf});
 tree=view();
 assert.deepEqual(plain(section(tree,'batch-status-timeline').rows),served.timeline);
 assert.doesNotMatch(section(tree,'batch-status-timeline').description,/as on/);
 view.slots[ACTIONS]='*';
 assert.deepEqual(plain(section(view(),'batch-status-actions').rows),served.actions);
 // And when that read fails, the error is shown where the steps would be.
 const fails=network(),second=await screen(fails.fetch);
 second();await fails.answer('/api/reports/batch-status?',old);
 second.slots[SITE]=SASTI;second.slots[BATCH_ID]=D1;second();
 await fails.answer('/batch?',{error:'This batch is no longer in the batch list.'},false);
 tree=second();
 assert.deepEqual(second.timers.waiting(),[],'with the steps waiting for this read, its failure is said at once, not tried again');
 assert.ok(nodes(tree,'p').some(n=>n.props.role==='alert'&&n.props.children==='This batch is no longer in the batch list.'));
 assert.deepEqual(categories(tree).filter(c=>STEP3.includes(c)),[]);
});

test('reading the report again reads the open batch’s items again, and the screen says in its source how a batch is worked out',async t=>{
 const {get}=await world(t),report=await get(LIST),{asOf,...served}=await get(BATCH+D1);
 const net=network(),view=await screen(net.fetch);
 view();await net.answer('/api/reports/batch-status?',report);
 view.slots[SITE]=SASTI;view.slots[BATCH_ID]=D1;view();
 await net.answer('/batch?',{...served,asOf});
 // Show report again, the same dates: the report is read again and the batch still open is worked out from the new download.
 const later=new Date(NOW+600000).toISOString();
 view.slots[4]={query:'from=2026-11-30&to=2026-12-01',at:1};
 view();
 assert.equal(net.asked.filter(url=>url.startsWith('/api/reports/batch-status?')).length,2);
 assert.deepEqual(categories(view()),[],'while it is read nothing of the old download is drawn');
 await net.answer('/api/reports/batch-status?',{...report,asOf:later});
 const tree=view();
 assert.match(section(tree,'batch-status-timeline').description,/as on 02-12-26 09:10$/);
 assert.deepEqual(net.batchReads(),[BATCH+D1,BATCH+D1],'the items of the batch still open are read for the new download');
 assert.match(source,/const here=useMemo\(\(\)=>report&&batchId\?batchDetailHere\(report\.details,batchId,Date\.parse\(report\.asOf\)\):null,\[report,batchId\]\);/);
 assert.match(source,/const detail=useMemo\(\(\)=>here\?detailWithItems\(here,asked\?\.data\):asked\?\.data\|\|null,\[here,asked\]\);/);
 assert.doesNotMatch(source,/setDetail\(/);
 const route=readFileSync(new URL('../server/routes/batch-status-report-api.mjs',import.meta.url),'utf8');
 assert.match(route,/details:batchDetailsReading\(\{batches,events,lmvBooks:everyLmv,dlbBooks,shifts\}\)/,'the reading takes every LMV log book of the dates, as the batch route does, not only those of the caller’s sites');
});
