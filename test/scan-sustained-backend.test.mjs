import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {createCanvas} from '@napi-rs/canvas';
import {registerBulkCardScanning} from '../server/routes/bulk-card-scanning.mjs';
import {LOG_BOOK_SCHEMA} from '../server/routes/log-book.mjs';
import {canAutoSaveScanCard} from '../shared/scan-auto-save.mjs';
import {scanFleetSignature} from '../shared/scan-fleet-assignment.mjs';

async function fixture(t,options={}){
 const db=new PGlite(),calls=[];
 await db.exec('CREATE TABLE master_records(id BIGINT PRIMARY KEY,master_name TEXT,record_data JSONB);'+LOG_BOOK_SCHEMA);
 const query=(sql,args)=>{calls.push(sql);return !args&&sql.includes(';')?db.exec(sql):db.query(sql,args);};
 const pool={query,connect:async()=>({query,release(){}})},app=express();app.use(express.json());
 const auth=(req,res,next)=>{req.session={login:'test-admin'};next();};
 const service=registerBulkCardScanning(app,{pool,requireSession:auth,requireAdministrator:auth,scanConcurrency:1,ocr:{recognize:async()=>({text:'Door No: V1\nSite: Sasti OC'}),close(){}},...options});
 await service.start();
 app.use((error,req,res,next)=>res.status(error.status||500).json({error:error.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
 t.after(async()=>{options.cleanup?.();server.closeAllConnections();server.close();await service.stop();await db.close();});
 const batchId=randomUUID();
 await db.query("INSERT INTO mis_scan_batches(id,kind,name,created_by,created_at) VALUES($1,'equipment','Sustained upload test','test-admin','2026-12-01')",[batchId]);
 const add=async(ordinal,status='review')=>{
  const id=randomUUID();await db.query("INSERT INTO mis_scan_cards(id,batch_id,ordinal,filename,image,image_hash,draft,status,created_at) VALUES($1,$2,$3,'card.png',$4,$5,$6,$7,'2026-12-01')",[id,batchId,ordinal,Buffer.from('scan fixture'),'hash-'+ordinal,JSON.stringify({location:'Sasti OC'}),status]);return id;
 };
 return {db,calls,service,add,url:'http://127.0.0.1:'+server.address().port+'/api/scan-batches/'+batchId};
}

test('upload progress reads stay constant-size in database work and cannot mark unchecked cards ready',async t=>{
 const {db,calls,service,add,url}=await fixture(t);await service.stop();
 for(let n=1;n<=40;n++)await add(n);
 calls.length=0;
 const response=await fetch(url+'?progress=1');assert.equal(response.status,200);
 const progress=await response.json(),lightweightCalls=calls.filter(sql=>!sql.includes('AS present')).length;
 assert.equal(progress.cards.length,40);
 assert.ok(progress.cards.every(card=>card.checks===null&&!canAutoSaveScanCard(card,'equipment')));
 assert.ok(!calls.some(sql=>sql.includes('UPDATE mis_scan_cards')||sql.includes('FROM master_records')));
 assert.equal(lightweightCalls,4,'one change mark (server/services/scan-progress-reuse.mjs), one batch read, one queue-priority update and one card read');
 // Asked again with nothing changed, after the 2 s the asks share: the change mark and the queue-priority update.
 await new Promise(resolve=>setTimeout(resolve,2100));
 calls.length=0;
 const again=await (await fetch(url+'?progress=1')).json();
 assert.deepEqual(again,progress);
 assert.equal(calls.filter(sql=>!sql.includes('AS present')).length,2,'an unchanged entry: the change mark and the queue-priority update only');
 calls.length=0;
 assert.equal((await db.query('SELECT count(*)::int AS n FROM mis_scan_cards WHERE revision=1')).rows[0].n,40);
 calls.length=0;
 const complete=await (await fetch(url)).json();
 assert.equal(complete.cards.length,40);assert.ok(complete.cards.every(card=>card.checks.errors.length>0));
 // Every card is still validated (each carries its errors above), but the duplicate lookups of all
 // cards are read together, so the full read no longer asks the database once or more per card.
 assert.ok(calls.length<40,`a full read of 40 cards is not database work per card (${calls.length} calls)`);
 console.log(`40-card polling: ${calls.length} database calls for full review; ${lightweightCalls} for upload progress`);
});

test('opening a review replaces a stored legacy master-sync denial with a fresh fleet check',async t=>{
 const legacyError='Your Pulse account is not authorised to sync all four masters.';
 const {db,add,url}=await fixture(t,{readPulseFleet:async(actor,site)=>{
  assert.equal(actor,'test-admin');
  assert.equal(site,'Sasti OC');
  return [{door:'V1',currentLocation:site}];
 }});
 const id=await add(1),draft={location:'Sasti OC',doorText:'V1'};
 await db.query('UPDATE mis_scan_cards SET draft=$1,raw_fields=$2 WHERE id=$3',[draft,{fleetReview:{signature:scanFleetSignature(draft),issues:[],error:legacyError}},id]);
 const first=await (await fetch(url)).json();
 assert.equal(first.cards[0].raw_fields.fleetReview,undefined);
 assert.ok(!first.cards[0].checks.errors.includes(legacyError));
 for(let attempt=0;attempt<100;attempt++){
  const {rows}=await db.query('SELECT raw_fields FROM mis_scan_cards WHERE id=$1',[id]);
  if(rows[0].raw_fields.fleetReview.error===''){
   const refreshed=await (await fetch(url)).json();
   assert.deepEqual(refreshed.cards[0].raw_fields.fleetReview.issues,[]);
   assert.equal(refreshed.cards[0].raw_fields.fleetReview.error,'');
   return;
  }
  await new Promise(resolve=>setTimeout(resolve,20));
 }
 assert.fail('Fleet review did not refresh');
});

test('a slow Pulse fleet response does not hold the only extraction worker',async t=>{
 let releaseFleet,startFleet;
 const gate=new Promise(resolve=>releaseFleet=resolve),started=new Promise(resolve=>startFleet=resolve);
 let reads=0;
 const {db,service,add}=await fixture(t,{readPulseFleet:async()=>{reads++;startFleet();await gate;return [{door:'V1',currentLocation:'Sasti OC'}];},cleanup:()=>releaseFleet()});
 await add(1,'queued');await add(2,'queued');
 const pumping=service.pump();
 await Promise.race([started,new Promise((_,reject)=>{const timer=setTimeout(()=>reject(Error('Fleet verification did not start')),3000);timer.unref();})]);
 let reviewed=0;
 for(let i=0;i<100;i++){
  reviewed=(await db.query("SELECT count(*)::int AS n FROM mis_scan_cards WHERE status='review'")).rows[0].n;
  if(reviewed===2)break;await new Promise(resolve=>setTimeout(resolve,10));
 }
 assert.equal(reviewed,2,'second card finishes extraction while the first fleet request is unresolved');
 assert.ok(reads>=1&&reads<=2);
 const response=(await db.query('SELECT raw_fields FROM mis_scan_cards')).rows;
 assert.ok(response.every(row=>!row.raw_fields.fleetReview),'pending fleet work has not been mistaken for verification');
 releaseFleet();await pumping;
});

test('concurrent upload metadata preserves printed order when requests arrive out of order',async t=>{
 const {db,service,url}=await fixture(t);await service.stop();
 const upload=async(ordinal,colour)=>{
  const canvas=createCanvas(2,2),ctx=canvas.getContext('2d');ctx.fillStyle=colour;ctx.fillRect(0,0,2,2);
  const base64=canvas.toBuffer('image/png').toString('base64');
  return fetch(url+'/cards',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({uploadKey:randomUUID(),ordinal,filename:'page-'+ordinal,base64})});
 };
 for(const [ordinal,colour] of [[3,'red'],[1,'blue'],[2,'green']]){
  const response=await upload(ordinal,colour);assert.equal(response.status,201,await response.text());
 }
 assert.deepEqual((await db.query('SELECT ordinal,filename FROM mis_scan_cards ORDER BY ordinal')).rows,[{ordinal:1,filename:'page-1'},{ordinal:2,filename:'page-2'},{ordinal:3,filename:'page-3'}]);
 const conflict=await upload(2,'yellow');assert.equal(conflict.status,409);assert.match((await conflict.json()).error,/order conflict/);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM mis_scan_cards')).rows[0].n,3);
});
