// Asked for on 29 Nov 2026: a closed batch is approved on Telegram by Site HR → Office HR → RHR → Director. The bot
// is in HR Pulse; Pulse-II tells it when a batch is closed or reopened.
//   - Close batch and Reopen each write one line with the batch, in their own transaction; the line is sent to
//     HR Pulse at once and again every minute until HR Pulse answers;
//   - it is off until HR_BATCH_APPROVAL=1, a fault never stops a batch from closing, and a line that waited two
//     days is given up instead of being sent late;
//   - the approval holds nothing back in Pulse-II.
// The batch, people and numbers below are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {createHrBatchOutbox,HR_BATCH_OUTBOX_SCHEMA,batchApprovalEnabled,batchClosedPayload,batchReopenedPayload,readBatchCounts,indiaTime,BATCH_EVENT_KEEP_HOURS} from '../server/services/hr-batch-outbox.mjs';
import {createHrEmployeeSync} from '../server/services/hr-employee-sync.mjs';
import {registerMasterSync} from '../server/routes/master-sync.mjs';

const ID='0f8fad5b-d9cb-469f-a165-70867728950e';
const batch={id:ID,name:'CMLL/SASTI OC/27TH -NOV-26/S1/B01',site:'sasti ob',report_date:'2026-11-27',shift:'S1',closure_revision:1,closed_at:'2026-11-27T09:05:00.000Z'};

async function fixture({enabled=true}={}){
 const db=new PGlite();
 await db.exec(`CREATE TABLE mis_log_books(id BIGSERIAL PRIMARY KEY,book_type TEXT,book_date DATE,deleted_at TIMESTAMPTZ,asset_id BIGINT,data JSONB);
  CREATE TABLE mis_vlb_batch_entries(batch_id UUID,logbook_id BIGINT,snapshot JSONB);
  CREATE TABLE mis_elb_batch_entries(batch_id UUID,logbook_id BIGINT);`);
 const query=(sql,params)=>db.query(sql,params);
 const pool={query,connect:async()=>({query,release(){}})};
 const state={connected:true,fail:'',answers:[],on:enabled},posted=[],errors=[];
 const hr={configured:()=>state.connected,sendBatchEvent:async event=>{posted.push(event);if(state.fail)throw Object.assign(new Error(state.fail),{status:502});return state.answers.shift()||{received:true,outcome:'sent',detail:'With Site HR of Sasti.'};}};
 const outbox=createHrBatchOutbox({pool,hr,enabled:()=>state.on,logger:{error:(...words)=>errors.push(words.join(' '))}});
 const card=async(type,data,{batchEntry='',assetId=null,deleted=false}={})=>{
  const id=(await db.query('INSERT INTO mis_log_books(book_type,book_date,deleted_at,asset_id,data) VALUES($1,$2,$3,$4,$5) RETURNING id',[type,'2026-11-27',deleted?new Date():null,assetId,JSON.stringify(data)])).rows[0].id;
  if(batchEntry==='vlb')await db.query('INSERT INTO mis_vlb_batch_entries VALUES($1,$2,$3)',[ID,id,JSON.stringify({id,data})]);
  if(batchEntry==='elb')await db.query('INSERT INTO mis_elb_batch_entries VALUES($1,$2)',[ID,id]);
  return id;
 };
 // As Close batch does it: inside the transaction of the close.
 const closing=async(item,actor='sasti.mis')=>{await db.query('BEGIN');const queued=await outbox.queueClosed(pool,item,{actor});await db.query('COMMIT');return queued;};
 const lines=async()=>(await db.query('SELECT event_id,payload,tries,sent_at,outcome,detail FROM mis_hr_batch_outbox ORDER BY created_at,event_id')).rows;
 return {db,pool,outbox,hr,state,posted,errors,card,closing,lines,close:()=>db.close()};
}

test('what HR Pulse is told: the batch, its closing number, and its cards',async()=>{
 const f=await fixture();
 try{
  await f.card('vehicle',{employeeId:'cmll101',assetId:'11',completedTrips:20},{batchEntry:'vlb'});
  await f.card('vehicle',{employeeId:'CMLL102',door:'V942',trips:[{tripCount:7},{tripCount:5}]},{batchEntry:'vlb'});
  await f.card('vehicle',{employeeId:'CMLL109',assetId:'19',completedTrips:99},{batchEntry:'vlb',deleted:true});
  await f.card('equipment',{employeeId:'CMLL201'},{batchEntry:'elb',assetId:31});
  await f.card('equipment',{employeeId:'CMLL101'},{batchEntry:'elb',assetId:32});   // the same person on a second card
  const lmv=[{data:{caliberId:'CMLL301',door:'LMV7'}}];
  const counts=await readBatchCounts(f.pool,batch,{lmvRecords:async()=>lmv});
  assert.deepEqual(counts,{vlb:2,elb:2,lmv:1,employees:4,equipment:5,trips:32});
  assert.deepEqual(batchClosedPayload(batch,counts,'sasti.mis'),{eventId:ID+':1:closed',kind:'closed',batchId:ID,revision:1,name:batch.name,site:'Sasti OC',date:'2026-11-27',shift:'Shift A',
   vlb:2,elb:2,lmv:1,employees:4,equipment:5,trips:32,closedBy:'sasti.mis',closedAt:'27-11-2026 14:35'});
  assert.deepEqual(batchReopenedPayload({...batch,closure_revision:2},'sasti.pm'),{eventId:ID+':2:reopened',kind:'reopened',batchId:ID,revision:2,name:batch.name,site:'Sasti OC',date:'2026-11-27',shift:'Shift A',reopenedBy:'sasti.pm'});
  assert.equal(indiaTime('2026-11-29T18:45:00.000Z'),'30-11-2026 00:15');
 }finally{await f.close();}
});

test('off until HR_BATCH_APPROVAL=1: nothing is written and nothing is sent',async()=>{
 assert.deepEqual([undefined,'','0','off','1','true','ON'].map(value=>batchApprovalEnabled(value)),[false,false,false,false,true,true,true]);
 const f=await fixture({enabled:false});
 try{
  await f.outbox.ensure();
  assert.equal(await f.outbox.queueClosed(f.pool,batch,{actor:'sasti.mis'}),false);
  assert.deepEqual(await f.outbox.flush(),{sent:0,failed:0,skipped:'switched off'});
  assert.equal((await f.outbox.status()).enabled,false);
  assert.equal((await f.db.query("SELECT to_regclass('mis_hr_batch_outbox') AS made")).rows[0].made,null);
  assert.equal(f.posted.length,0);
 }finally{await f.close();}
});

test('a close writes its line in the same transaction, and a fault never stops the close',async()=>{
 const f=await fixture();
 try{
  await f.outbox.ensure();
  await f.card('vehicle',{employeeId:'CMLL101',assetId:'11',completedTrips:4},{batchEntry:'vlb'});
  await f.db.query('BEGIN');
  assert.equal(await f.outbox.queueClosed(f.pool,batch,{actor:'sasti.mis'}),true);
  await f.db.query('ROLLBACK');
  assert.deepEqual(await f.lines(),[],'undone with the close');
  // The LMV read fails: the line is not written, but the transaction is still good and commits.
  await f.db.query('BEGIN');
  await f.db.query("INSERT INTO mis_log_books(book_type,data) VALUES('marker','{}')");
  assert.equal(await f.outbox.queueClosed(f.pool,batch,{actor:'sasti.mis',lmvRecords:async client=>{await client.query('SELECT * FROM no_such_table');}}),false);
  await f.db.query('COMMIT');
  assert.equal((await f.db.query("SELECT count(*)::int AS n FROM mis_log_books WHERE book_type='marker'")).rows[0].n,1);
  assert.equal(f.errors.length,1);
  // Written once per closing, however often it is asked.
  await f.db.query('BEGIN');
  await f.outbox.queueClosed(f.pool,batch,{actor:'sasti.mis'});await f.outbox.queueClosed(f.pool,batch,{actor:'sasti.mis'});
  await f.outbox.queueReopened(f.pool,batch,{actor:'sasti.pm'});
  await f.db.query('COMMIT');
  assert.deepEqual((await f.lines()).map(line=>[line.event_id,line.payload.kind,line.payload.vlb??null]),[[ID+':1:closed','closed',1],[ID+':1:reopened','reopened',null]]);
 }finally{await f.close();}
});

test('a line is sent until HR Pulse answers, then never again; one that waited two days is given up',async()=>{
 const f=await fixture();
 try{
  await f.outbox.ensure();
  await f.closing(batch);
  f.state.connected=false;
  assert.deepEqual(await f.outbox.flush(),{sent:0,failed:0,skipped:'not connected'});
  f.state.connected=true;f.state.fail='HR Pulse refused the batch (503).';
  assert.deepEqual(await f.outbox.flush(),{sent:0,failed:1});
  let status=await f.outbox.status();
  assert.deepEqual([status.waiting,status.notSent[0].batch,status.notSent[0].tries,status.notSent[0].detail],[1,batch.name,1,'HR Pulse refused the batch (503).']);
  // HR Pulse answers that the Site HR has not linked the bot yet: taken, and shown until they do.
  f.state.fail='';f.state.answers.push({received:true,outcome:'waiting',detail:'Site HR of Sasti is not linked on Telegram yet.'});
  const [first,second]=await Promise.all([f.outbox.flush(),f.outbox.flush()]);
  assert.deepEqual([first,second,f.posted.length],[{sent:1,failed:0},{sent:1,failed:0},2],'two callers share one send');
  assert.deepEqual(await f.outbox.flush(),{sent:0,failed:0});
  status=await f.outbox.status();
  assert.deepEqual([status.waiting,status.notReached.map(line=>line.outcome)],[0,['waiting']]);
  // Two days without HR Pulse: the old line is not sent late.
  await f.closing({...batch,closure_revision:2});
  await f.db.query(`UPDATE mis_hr_batch_outbox SET created_at=NOW()-INTERVAL '${BATCH_EVENT_KEEP_HOURS+1} hours' WHERE event_id=$1`,[ID+':2:closed']);
  const before=f.posted.length;
  assert.deepEqual(await f.outbox.flush(),{sent:0,failed:0});
  assert.equal(f.posted.length,before);
  assert.equal((await f.lines()).find(line=>line.event_id===ID+':2:closed').outcome,'expired');
 }finally{await f.close();}
});

test('the call to HR Pulse is signed with Pulse-II\'s key',async()=>{
 const calls=[];
 const request=async(url,init)=>{calls.push({url:String(url),init});return new Response(JSON.stringify({received:true,outcome:'sent',detail:'ok'}),{status:200,headers:{'Content-Type':'application/json'}});};
 const hr=createHrEmployeeSync({pool:{query:async()=>({rows:[]})},key:'k'.repeat(40),base:'https://hr.example',request});
 const event=batchClosedPayload(batch,{vlb:1},'sasti.mis');
 assert.deepEqual(await hr.sendBatchEvent(event),{received:true,outcome:'sent',detail:'ok'});
 assert.equal(calls[0].url,'https://hr.example/api/integrations/mis/trip-batch');
 assert.deepEqual([calls[0].init.method,calls[0].init.headers['X-MIS-Sync-Key'],JSON.parse(calls[0].init.body).eventId],['POST','k'.repeat(40),ID+':1:closed']);
 const refused=createHrEmployeeSync({pool:{},key:'k'.repeat(40),base:'https://hr.example',request:async()=>new Response('{"error":"Invalid Pulse-II sync key"}',{status:401})});
 await assert.rejects(refused.sendBatchEvent(event),/HR Pulse refused the batch \(401: Invalid Pulse-II sync key\)/);
 await assert.rejects(createHrEmployeeSync({pool:{},key:''}).sendBatchEvent(event),{status:503});
});

test('every minute the waiting batches are sent, and Sync all masters shows them',async()=>{
 const f=await fixture();
 try{
  await f.db.exec("CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB);CREATE TABLE pulse_master_links(master_name TEXT,source_id TEXT,local_id BIGINT);CREATE TABLE app_settings(setting_key TEXT PRIMARY KEY,setting_value JSONB NOT NULL DEFAULT '{}'::jsonb,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
  await f.outbox.ensure();
  await f.closing(batch);
  const hr={...f.hr,count:async()=>0,preview:async()=>({}),sync:async()=>({summary:{}}),transfers:async()=>({transfers:[]})};
  const sync=registerMasterSync(express(),{pool:f.pool,pulse:{status:()=>({connected:true,busy:false})},erp:{status:async()=>({configured:false})},hr,batchOutbox:f.outbox,requireSession:(q,s,n)=>n(),requireAdministrator:(q,s,n)=>n()});
  assert.equal((await sync.status()).batchesToHr.waiting,1);
  assert.deepEqual((await sync.minute()).batches,{sent:1,failed:0});
  assert.equal((await sync.status()).batchesToHr.waiting,0);
 }finally{await f.close();}
});

test('Close batch and Reopen write the line, the server sends it, and the screen shows what waits',()=>{
 const read=name=>readFileSync(new URL(name,import.meta.url),'utf8').replace(/\r\n/g,'\n');
 const route=read('../server/routes/vlb-batches.mjs');
 assert.ok(route.includes("await batchEvents()?.queueClosed(client,closed,{actor:req.batchActor.login,lmvRecords:batchLmvRecords});\n  return closed;\n },{closing:true});\n if(preview)return res.json(receipt);\n tellHr();"));
 assert.ok(route.includes('await batchEvents()?.queueReopened(client,batch,{actor:req.batchActor.login});'));
 assert.ok(route.includes('await batchEvents()?.ensure().catch(()=>{});'),'a table that cannot be made never stops the batch routes');
 assert.equal(route.split('tellHr()').length-1,3,'after the close and after both reopen routes');
 const server=read('../server.mjs');
 assert.ok(server.includes('batchEvents:()=>hrBatchOutbox});'));
 assert.ok(server.includes('hrBatchOutbox=createHrBatchOutbox({pool,hr:hrEmployeeSync});'));
 assert.ok(server.includes('registerMasterSync(app,{batchOutbox:hrBatchOutbox,pool,'));
 assert.ok(server.indexOf('let hrBatchOutbox=null;')<server.indexOf('const logBooks=registerLogBooks(app,{'));
 assert.ok(read('../server/routes/log-book.mjs').includes('approvalOtp,batchEvents});'));
 const panel=read('../src/hr-employee-copy-panel.jsx');
 for(const words of ['Closed batches for approval on Telegram:','The approval holds nothing back here.','export function BatchesToHr({batches}){'])assert.ok(panel.includes(words),words);
 assert.ok(read('../src/pulse-master-sync.jsx').includes('<BatchesToHr batches={data?.batchesToHr}/>'));
 assert.ok(HR_BATCH_OUTBOX_SCHEMA.includes('event_id TEXT PRIMARY KEY'));
});
