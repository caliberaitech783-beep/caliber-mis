import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {LOG_BOOK_SCHEMA,registerLogBooks} from '../server/routes/log-book.mjs';
import {VLB_BATCH_SCHEMA} from '../server/routes/vlb-batches.mjs';
import {batchLmvRecords} from '../server/rules/vlb-batch-stages.mjs';

test('LMV manual register, first/last, save confirmation, batch view and dashboard exclude deleted original cards after replacement',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB);'+LOG_BOOK_SCHEMA+VLB_BATCH_SCHEMA);
 const old=randomUUID(),replacement=randomUUID();
 const batch=async(id,n,at,deleted)=>db.query("INSERT INTO mis_vlb_batches(id,name,site,book_date,shift,sequence,created_by,created_at,request_key,deleted_at,archived_at) VALUES($1,$2,'sasti ob','2026-12-01','S1',$3,null,$4,$5,$6,$6)",[id,'manual-'+n,n,at,randomUUID(),deleted]);
 await batch(old,1,'2026-12-01','2026-12-03');await batch(replacement,2,'2026-12-04',null);await db.query('UPDATE mis_vlb_batches SET saved_lock_policy=true');
 const add=async(name,at,owner)=>{
  const key=randomUUID();const data={location:'Sasti OC',bookDate:'2026-12-01',bookShiftCode:'S1',manualEntry:true,door:'L1',...(owner?{batchId:owner}:{})};
  const row=(await db.query("INSERT INTO mis_log_books(book_no,book_type,book_date,site,asset_id,data,created_at,created_by,request_key) VALUES($1,'lmv','2026-12-01','Sasti OC',1,$2,$3,'admin',$4) RETURNING *",[name,JSON.stringify(data),at,key])).rows[0];return {...row,key};
 };
 const legacy=await add('old manual','2026-12-02'),explicit=await add('old exact','2026-12-02',old),fresh=await add('new manual','2026-12-05',replacement);
 const query=(sql,args)=>sql.includes('pg_advisory_xact_lock')?Promise.resolve({rows:[]}):!args&&sql.includes(';')?db.exec(sql):db.query(sql,args);
 const pool={query,connect:async()=>({query,release(){}})};
 const app=express();app.use(express.json());registerLogBooks(app,{pool,requireSession:(req,res,next)=>{req.session={login:'admin',role:'super',permissions:{adminLevel:'Admin'}};next()},requireAdministrator:(req,res,next)=>next(),getSiteScope:async()=>({sites:null}),hrPunches:async()=>[]});
 app.use((e,req,res,next)=>res.status(500).json({error:e.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>{server.closeAllConnections();server.close()});
 const get=async path=>{const r=await fetch(`http://127.0.0.1:${server.address().port}${path}`);const body=await r.json();assert.equal(r.status,200,JSON.stringify(body));return body};
 for(const extra of ['', '&first=1','&last=1','&assetId=1'])assert.deepEqual((await get('/api/log-books/lmv?from=2026-12-01&to=2026-12-01'+extra)).records.map(r=>r.book_no),['new manual']);
 for(const row of [legacy,explicit])assert.deepEqual((await get('/api/log-books/lmv?saveReference='+row.key)).records,[]);
 assert.equal((await get('/api/log-books/lmv?saveReference='+fresh.key)).records[0].book_no,'new manual');
 assert.deepEqual((await batchLmvRecords(pool,{site:'sasti ob',report_date:'2026-12-01',shift:'S1'})).map(r=>r.book_no),['new manual']);
 assert.equal((await get('/api/dashboard/log-books?from=2026-12-01&to=2026-12-01')).totals.lmv,1);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM mis_log_books')).rows[0].n,3,'visibility does not erase retained data');
});
