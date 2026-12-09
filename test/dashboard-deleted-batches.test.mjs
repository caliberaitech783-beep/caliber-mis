import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {registerLogBookDashboard} from '../server/routes/log-book-dashboard.mjs';

test('all four dashboard totals and drilldowns exclude deleted batch owners and purged tombstones; restoring makes them visible',async()=>{
 const db=new PGlite();let server;
 try{
  await db.exec(`CREATE TABLE mis_log_books(id BIGSERIAL PRIMARY KEY,book_no TEXT,book_type TEXT,book_date DATE,site TEXT,data JSONB,deleted_at TIMESTAMPTZ);
   CREATE TABLE master_records(master_name TEXT,record_data JSONB);
   CREATE TABLE mis_vlb_batches(id TEXT PRIMARY KEY,site TEXT,book_date DATE,shift TEXT,deleted_at TIMESTAMPTZ,archived_at TIMESTAMPTZ,purged_at TIMESTAMPTZ);
   CREATE TABLE mis_vlb_batch_entries(batch_id TEXT,logbook_id BIGINT);
   CREATE TABLE mis_vlb_batch_fleet(batch_id TEXT,logbook_id BIGINT);
   CREATE TABLE mis_elb_batch_entries(batch_id TEXT,logbook_id BIGINT);
   CREATE TABLE mis_dlb_batch_entries(batch_id TEXT,logbook_id BIGINT);
   INSERT INTO mis_vlb_batches VALUES ('deleted','sasti ob','2026-12-01','S1',now(),now(),null),('purged','sasti ob','2026-12-01','S2',now(),now(),now()),('live','sasti ob','2026-12-01','S3',null,null,null);`);
  const add=async(kind,data,deleted=null)=> (await db.query("INSERT INTO mis_log_books(book_no,book_type,book_date,site,data,deleted_at) VALUES('card',$1,'2026-12-01','Sasti OC',$2,$3) RETURNING id",[kind,JSON.stringify(data),deleted])).rows[0].id;
  const kinds=['vehicle','equipment','lmv','dlb'];
  for(const kind of kinds){
   await add(kind,{batchId:'live',cardShift:'III'});
   await add(kind,{batchId:'deleted',cardShift:'I'});
   await add(kind,{batchId:'purged',cardShift:'II'});
   await add(kind,{permanentlyDeleted:true});
   await add(kind,{batchId:'live',cardShift:'III'},'2026-12-01');
  }
  // Legacy links without data.batchId, and unlinked LMV scope ownership.
  for(const [kind,table] of [['vehicle','mis_vlb_batch_entries'],['equipment','mis_vlb_batch_fleet'],['equipment','mis_elb_batch_entries'],['dlb','mis_dlb_batch_entries']]){
   const id=await add(kind,{cardShift:'I'});await db.query(`INSERT INTO ${table} VALUES('deleted',$1)`,[id]);
  }
  await add('lmv',{location:'Sasti OC',bookShiftCode:'S1'});
  const app=express();registerLogBookDashboard(app,{pool:{query:(s,p)=>db.query(s,p)},ensureBooks:async()=>{},protect:[(req,res,next)=>{req.session={login:'test',permissions:{}};req.logBookScope={sites:null};next()}]});
  app.use((e,req,res,next)=>res.status(500).json({error:e.message}));
  server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  const get=async path=>{const r=await fetch(`http://127.0.0.1:${server.address().port}/api/dashboard/log-books${path}`);const body=await r.json();assert.equal(r.status,200,JSON.stringify(body));return body};
  const range='from=2026-12-01&to=2026-12-01';
  let result=await get('?'+range);
  for(const kind of kinds){assert.equal(result.totals[kind],1,kind+' counts active cards only');assert.equal((await get('/records?'+range+'&kind='+kind)).records.length,1,kind+' drilldown agrees');}
  // A replacement does not revive explicitly linked cards of the deleted batch.
  await db.query("INSERT INTO mis_vlb_batches VALUES ('replacement','Sasti OC','2026-12-01','S1',null,null,null)");
  result=await get('?'+range);assert.equal(result.totals.lmv,1,'replacement does not revive the deleted batch legacy LMV cards');assert.equal(result.totals.equipment,1);
  await db.query("UPDATE mis_vlb_batches SET deleted_at=null,archived_at=null WHERE id='deleted'");
  result=await get('?'+range);
  for(const kind of kinds)assert.equal(result.totals[kind],kind==='equipment'?4:3,kind+' restoration includes direct and legacy ownership');
  assert.equal((await get('/records?'+range+'&kind=equipment')).records.length,4);
 }finally{server?.closeAllConnections();if(server)await new Promise(r=>server.close(r));await db.close()}
});
