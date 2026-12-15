import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import express from 'express';
import pg from 'pg';
import {LOG_BOOK_SCHEMA,insertLogBook} from '../server/routes/log-book.mjs';
import {registerVlbBatches} from '../server/routes/vlb-batches.mjs';

process.env.VLB_TWO_STAGE_BATCHES='0'; // legacy single-step batch expectations
const connectionString=process.env.VLB_BATCH_TEST_DATABASE_URL;
test('PostgreSQL serializes duplicate creation, save/close races and direct reopening',{skip:!connectionString},async t=>{
 const target=new URL(connectionString);assert.ok(['127.0.0.1','localhost'].includes(target.hostname)&&target.pathname==='/caliber_mis','Concurrency tests require the isolated local caliber_mis database.');
 const schema='vlb_concurrency_'+randomUUID().replaceAll('-','');
 const bootstrap=new pg.Client({connectionString});await bootstrap.connect();await bootstrap.query('CREATE SCHEMA '+schema);await bootstrap.end();
 const pool=new pg.Pool({connectionString,max:12,options:'-c search_path='+schema});t.after(()=>pool.end());await pool.query(LOG_BOOK_SCHEMA);
 const app=express();app.use(express.json());
 const protect=[(req,res,next)=>{req.session={login:req.headers.authorization};req.logBookScope={sites:null};next()}];
 registerVlbBatches(app,{pool,protect,ensureBooks:async()=>{},getActor:async s=>({login:s.login,mis:s.login!=='pm',pm:s.login==='pm',pmScope:{sites:null}})});
 app.use((e,req,res,next)=>res.status(e.status||500).json({error:e.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.on('listening',resolve));t.after(()=>{server.closeAllConnections();server.close()});
 const call=async(path='',body,user='alice')=>{const r=await fetch(`http://127.0.0.1:${server.address().port}/api/vlb-batches`+path,{method:body?'POST':'GET',headers:{Authorization:user,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()}};
 let nextAsset=10;
 const save=async(user='alice',scan=false)=>{const c=await pool.connect();try{await c.query('BEGIN');const record=await insertLogBook(c,'vehicle',{bookDate:'2026-11-01',location:'Sasti OC',bookShiftCode:'S1',assetId:nextAsset++,scanCardId:scan?randomUUID():undefined},randomUUID(),user);await c.query('COMMIT');return {status:201,record}}catch(e){await c.query('ROLLBACK');return {status:e.status||500,error:e.message}}finally{c.release()}};

 const input={site:'Sasti OC',date:'2026-11-01',shift:'S1'};
 // Legacy single-step creation gathers already imported log books.
 await pool.query("INSERT INTO mis_log_books(request_key,asset_id,book_no,book_type,site,book_date,data,created_by) VALUES(gen_random_uuid(),9,$1,'vehicle',$2,$3,$4,'alice')",[randomUUID(),input.site,input.date,JSON.stringify({location:input.site,bookDate:input.date,bookShiftCode:input.shift,door:'V07'})]);
 const attempts=await Promise.all(['alice','bob'].map(user=>call('',{...input,requestKey:randomUUID()},user)));
 assert.deepEqual(attempts.map(r=>r.status).sort(),[201,409],JSON.stringify(attempts.map(r=>r.data.error)));
 const batch=attempts.find(r=>r.status===201).data,owner=batch.created_by,path='/'+batch.id;
 const retry=await call('',{...input,requestKey:batch.request_key},owner);assert.equal(retry.status,200);assert.equal(retry.data.id,batch.id,'retry uses SQL date text, independent of host timezone');

 const tasks=Array.from({length:6},(_,i)=>save(i%2?'alice':'bob',i%2===0));
 const closing=call(path+'/close',{},owner);const saves=await Promise.all(tasks);assert.equal((await closing).status,200);
 assert.ok(saves.every(r=>[201,409].includes(r.status)),JSON.stringify(saves));
 const closed=await call(path,undefined,owner);assert.ok(closed.data.closed_at);const expected=1+saves.filter(r=>r.status===201).length;assert.equal(closed.data.entry_count,expected);
 const counts=(await pool.query('SELECT count(*)::int AS n FROM mis_log_books')).rows[0].n;assert.equal(counts,expected,'a save losing the closure race cannot leave an unbatched card');
 assert.equal((await call('',{...input,requestKey:randomUUID()},owner)).status,409);
 // Current batches reopen directly and remain open for other permitted users.
 const reopen=await call(path+'/reopen',{},owner);
 assert.equal(reopen.status,200,JSON.stringify(reopen.data));
 const other=owner==='alice'?'bob':'alice';
 const amendments=await Promise.all([save(owner,true),save(other,true)]);
 assert.deepEqual(amendments.map(r=>r.status),[201,201],JSON.stringify(amendments.map(r=>r.error)));
 const updated=await call(path,undefined,owner);
 assert.equal(updated.data.closed_at,null);
 assert.equal(updated.data.entry_count,expected+2);
 assert.equal((await call(path+'/close',{},owner)).status,200);
 await assert.rejects(()=>pool.query("INSERT INTO mis_vlb_batches(id,name,site,book_date,shift,sequence,created_by,closed_at,request_key) VALUES($1,'duplicate','sasti ob','2026-11-01','S1',2,'other',NOW(),$2)",[randomUUID(),randomUUID()]),e=>e.code==='23505');
});
