import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {registerVlbBatches} from '../server/routes/vlb-batches.mjs';
test('tab-scoped lists preserve counts, site visibility, owner notice and the default API',async t=>{
 const rows=[
 {id:randomUUID(),name:'Open Sasti',site:'Sasti OC',report_date:'2026-12-01',closed_at:null,created_by:'alice'},
 {id:randomUUID(),name:'Closed Sasti',site:'Sasti OC',report_date:'2026-11-30',closed_at:'2026-12-01',created_by:'other'},
 {id:randomUUID(),name:'Open Jayant',site:'Jayant OC',report_date:'2026-12-01',closed_at:null,created_by:'other'}];
 const counted=[];
 const pool={query:async(sql,args)=>{
  if(sql.includes('SELECT b.*,b.book_date::text AS report_date'))return {rows:structuredClone(rows)};
  if(sql.includes('SELECT unnest($1::uuid[])')){counted.push(args[0]);return {rows:args[0].map(id=>({id,entry_count:id===rows[0].id?7:2,elb_entry_count:1}))};}
  return {rows:[]};
 }};
 const app=express();app.use(express.json());
 registerVlbBatches(app,{pool,ensureBooks:async()=>{},listCacheMs:60000,getActor:async()=>({login:'alice',mis:true}),protect:[(req,res,next)=>{req.session={login:'alice'};req.logBookScope={sites:['sasti ob']};next();}]});
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.on('listening',resolve));t.after(()=>{server.closeAllConnections();server.close();});
 const read=async list=>(await fetch('http://127.0.0.1:'+server.address().port+'/api/vlb-batches'+(list?'?list='+list:''))).json();
 const opened=await read('open');assert.deepEqual(opened.batches.map(b=>b.id),[rows[0].id]);assert.equal(opened.batches[0].entry_count,7);assert.deepEqual(counted,[[rows[0].id]]);
 const closed=await read('closed');assert.deepEqual(closed.batches.map(b=>b.id),[rows[1].id]);assert.equal(closed.batches[0].entry_count,2);assert.deepEqual(counted[1],[rows[1].id,rows[0].id]);assert.equal(closed.openBatch.entry_count,7);
 const all=await read('all');assert.deepEqual(all.batches.map(b=>b.id),[rows[0].id,rows[1].id]);
 const original=await read();assert.deepEqual(original,all);
 assert.deepEqual(opened.batches[0],all.batches[0]);assert.deepEqual(closed.batches[0],all.batches[1]);
 assert.deepEqual(opened.openBatch,closed.openBatch);assert.deepEqual(opened.openBatchStatuses,all.openBatchStatuses);
 assert.ok(counted.every(ids=>!ids.includes(rows[2].id)));
 const picker=await fetch('http://127.0.0.1:'+server.address().port+'/api/vlb-batches?view=entry-picker').then(r=>r.json());assert.equal(picker.batches.length,2);assert.ok(picker.batches.every(b=>!Object.hasOwn(b,'entry_count')));
});
test('changing batch tab requests its own list and clears the previous rows while loading',async()=>{
 const ui=await readFile(new URL('../src/vlb-create-batch.jsx',import.meta.url),'utf8');
 assert.ok(ui.includes("'/api/vlb-batches?list='+({open:'open',close:'closed',edit:'all'}[batchTab]||'all')"));
 assert.match(ui,/if\(!entryMode\)\{setBatches\(\[\]\);setBatchStatusReady\(false\);\}/);
 assert.ok(ui.includes('[session.token,entryMode,batchTab]'));
});
