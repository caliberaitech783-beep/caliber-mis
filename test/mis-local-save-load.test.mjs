import {prepareVlbFixture} from './operational-fixture.mjs';
import test from 'node:test';import assert from 'node:assert/strict';
import express from 'express';import {PGlite} from '@electric-sql/pglite';import {randomUUID} from 'node:crypto';
import {registerBulkCardScanning} from '../server/routes/bulk-card-scanning.mjs';import {LOG_BOOK_SCHEMA} from '../server/routes/log-book.mjs';
process.env.VLB_TWO_STAGE_BATCHES='0'; // legacy single-step batch expectations
const valid={doorText:'V321',bookDate:'2026-12-19',location:'Sasti OC',cardShift:'I',assetId:'1',employeeId:'2',shiftId:'3',workOrderId:'5',shiftHours:8,openingHmr:0,closingHmr:6,openingKmr:0,closingKmr:20,aFormNo:'75',jobCardNo:'E75',timeMode:'with',trips:[{equipmentName:'D19',loadingTime:'09:02',unloadingTime:'09:09',tripCount:1}],scanMachineSummary:[{equipmentName:'D19',tripCount:1}]};
import pg from 'pg';
import {installWorkPriority} from '../server/services/mis-priority.mjs';
import {rowSecurityContext,currentRequest} from '../server/services/row-security.mjs';
import {trackPoolClients} from '../server/services/performance-monitor.mjs';
import {archiveWorker} from '../server/services/scan-archive-queue.mjs';
const url=process.env.MIS_LOCAL_PRIORITY_URL;
test('isolated real HTTP saves under background SQL load and delayed archive',{skip:!url,timeout:140000},async t=>{
 const target=new URL(url);
 assert.equal(target.hostname,'127.0.0.1');assert.equal(target.pathname,'/mis_priority_test');
 async function measure(enabled){
 const database=new URL(url);if(enabled)database.pathname='/mis_priority_test_after';
 const pool=new pg.Pool({connectionString:database.href,max:10,connectionTimeoutMillis:10000});
 const db=pool;
 if(enabled)installWorkPriority(pool,{request:currentRequest});
 trackPoolClients(pool);
 try{
 await db.query('CREATE TABLE master_records(id BIGINT PRIMARY KEY,master_name TEXT,record_data JSONB);'+LOG_BOOK_SCHEMA);

 const masters=[[1,'Equipment master',{category:'Vehicle',door:'V321',currentLocation:'Sasti OC'}],[2,'C-Dir Employee master',{name:'TEST DRIVER',empId:'EMP100'}],[3,'Shift Master',{site:'Sasti OC',shiftName:'Shift I'}],[4,'Equipment master',{category:'Equipment',door:'E1',currentLocation:'Sasti OC'}],[5,'Work Order master',{site:'Sasti OC',workOrderNo:'WO1'}]];
 masters.push([6,'Equipment master',{category:'Equipment',door:'D19',currentLocation:'Sasti OC'}]);
 for(const id of Array.from({length:21},(_,i)=>i+8))masters.push([id,'Equipment master',{category:'Vehicle',door:'V32'+id,currentLocation:'Sasti OC'}]);
 for(const id of Array.from({length:21},(_,i)=>i+8))masters.push([id+100,'C-Dir Employee master',{name:'Driver '+id,empId:'EMP'+id}]);
 const vehicle=id=>({...valid,assetId:String(id),doorText:'V32'+id,employeeId:id===7?valid.employeeId:String(id+100)});
 for(const [id,name,data]of masters)await db.query('INSERT INTO master_records VALUES($1,$2,$3)',[id,name,JSON.stringify(data)]);
 const app=express();app.use(rowSecurityContext);app.use(express.json());const session=(q,s,n)=>{if(!q.headers.authorization)return s.sendStatus(401);q.session={login:'test-admin'};n()},admin=(q,s,n)=>q.headers.authorization==='admin'?n():s.sendStatus(403);
 let archives=0;
 const archive=async()=>{await new Promise(r=>setTimeout(r,130));archives++;return {status:'saved'}};
 const service=registerBulkCardScanning(app,{pool,requireSession:session,requireAdministrator:admin,readHours:async()=>({breakdownHours:0}),ocr:{close(){}},archiveSavedBatch:archive});
 await service.start();await prepareVlbFixture(db,valid);
 app.use((e,q,s,n)=>s.status(e.status||500).json({error:e.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 try{
 const samples=[];
 for(let i=0;i<21;i++){
 const batch=randomUUID(),context={bookDate:valid.bookDate,location:valid.location,cardShift:valid.cardShift};await db.query('INSERT INTO mis_scan_batches(id,kind,name,created_by) VALUES($1,$2,$3,$4)',[batch,'vehicle','Auto save test','test-admin']);
 const add=async(ordinal,draft,hash=randomUUID())=>{const id=randomUUID();await db.query("INSERT INTO mis_scan_cards(id,batch_id,ordinal,filename,image,image_hash,draft,raw_fields,status) VALUES($1,$2,$3,'test.png',$4,$5,$6,$7::jsonb,'review')",[id,batch,ordinal,Buffer.from('retained image'),hash,JSON.stringify(draft),JSON.stringify({extractionDraft:draft})]);return id};
 const draft={...vehicle(i+8),aFormNo:String(500+i),jobCardNo:'E'+(500+i)};
 const id=await add(1,draft);
 const setupRoot='http://127.0.0.1:'+server.address().port+'/api/scan-batches/'+batch;
 for(const [route,body] of [['/context',{expectedContext:context}],['/validate-context',{action:'proceed'}]]){const checked=await fetch(setupRoot+route,{method:'POST',headers:{Authorization:'admin','Content-Type':'application/json'},body:JSON.stringify(body)});assert.equal(checked.status,200,await checked.text())}
 const jobs=Array.from({length:25},()=>pool.query('SELECT pg_sleep(0.025)'));
 const start=performance.now();
 const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/scan-cards/'+id+'/auto-save',{method:'POST',headers:{Authorization:'admin','Content-Type':'application/json'},body:JSON.stringify({revision:1,deferArchive:enabled})});
 const data=await response.json(),ms=performance.now()-start;
 await Promise.all(jobs);
 assert.equal(response.status,200,JSON.stringify(data).slice(0,180));
 assert.equal(data.status,'posted');if(enabled)assert.equal(data.archiveQueued,true);
 if(i)samples.push(ms);
 }
 assert.equal((await db.query('SELECT count(*)::int n FROM mis_log_books')).rows[0].n,21);
 if(enabled){
  await db.query('UPDATE mis_scan_archive_queue SET due_at=NOW()');
  const retry=archiveWorker(pool,archive);
  for(let i=0;i<21;i++)await retry.tick();
  assert.equal((await db.query('SELECT count(*)::int n FROM mis_scan_archive_queue')).rows[0].n,0);
  assert.equal(archives,21);
 }
 samples.sort((a,b)=>a-b);
 await new Promise(r=>setTimeout(r,200));
 return {count:samples.length,median:Math.round((samples[9]+samples[10])/2),p95:Math.round(samples[18])};
 }finally{server.closeAllConnections();server.close();await service.stop()}
 }finally{await pool.end()}
 }
 const before=await measure(false),after=await measure(true);
 t.diagnostic(JSON.stringify({before,after}));
 assert.ok(after.p95<before.p95);assert.ok(after.p95<2000);
});
