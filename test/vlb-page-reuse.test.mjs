// 12 Dec 2026: the VLB batch board asks every 10 s and each ask built the whole page again (18.6 s on average
// from 18:00 to 20:00). An unchanged batch now answers from the page already built; any change shows at once.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {LOG_BOOK_SCHEMA,registerLogBooks} from '../server/routes/log-book.mjs';
import {createPageReuse,vlbPageReuseMs,pageReuseStatus,PAGE_REUSE_MAX_AGE_MS} from '../server/services/vlb-page-reuse.mjs';
process.env.BATCH_COVERAGE_STOP_FROM='off';
process.env.BATCH_MODULES_TOGETHER='off';
process.env.VLB_BATCH_ORDER_FROM='off';
process.env.VLB_MULTI_DAY_BATCHES_UNTIL='off';

test('the switch: 30 s by default, off or a number of milliseconds up to 2 minutes',()=>{
 assert.equal(PAGE_REUSE_MAX_AGE_MS,30_000);
 assert.equal(vlbPageReuseMs({}),30_000);
 for(const off of ['off','OFF','false','no','0'])assert.equal(vlbPageReuseMs({MIS_VLB_PAGE_REUSE_MS:off}),0);
 assert.equal(vlbPageReuseMs({MIS_VLB_PAGE_REUSE_MS:'15000'}),15_000);
 for(const bad of ['lots','-5','1.5','500000'])assert.equal(vlbPageReuseMs({MIS_VLB_PAGE_REUSE_MS:bad}),30_000);
});

test('a kept page answers only for the same view and mark, and only while it is young',()=>{
 let t=0;const reuse=createPageReuse({maxAgeMs:30_000,now:()=>t,limit:2});
 reuse.set('alice','m1',{body:'A'});
 assert.deepEqual(reuse.get('alice','m1'),{body:'A'});
 assert.equal(reuse.get('alice','m2'),null,'a changed mark builds again');
 assert.equal(reuse.get('bob','m1'),null,'another view never gets this page');
 t=29_999;assert.ok(reuse.get('alice','m1'));
 t=30_000;assert.equal(reuse.get('alice','m1'),null,'too old: built again');
 reuse.set('alice','m1',{body:'B'});reuse.set('bob','m1',{body:'C'});reuse.set('carol','m1',{body:'D'});
 assert.equal(reuse.get('alice','m1'),null,'the oldest page goes first when full');
 reuse.set('dave',null,{body:'E'});assert.equal(reuse.get('dave',null),null,'no mark, nothing kept');
 reuse.clear();assert.equal(reuse.get('carol','m1'),null);
 assert.deepEqual(reuse.status(),{maxAgeMs:30_000,kept:0,keptBytes:0,reused:2,built:5,markFailures:0});
 const small=createPageReuse({maxBytes:10});
 small.set('a','m',{body:'123456'});small.set('b','m',{body:'1234'});
 assert.equal(small.status().keptBytes,10);
 small.set('c','m',{body:'12'});
 assert.equal(small.get('a','m'),null,'kept pages stay inside the byte limit, oldest dropped first');
 assert.deepEqual([small.get('b','m'),small.get('c','m')],[{body:'1234'},{body:'12'}]);
 small.set('huge','m',{body:'x'.repeat(11)});assert.equal(small.get('huge','m'),null,'a page over the limit is not kept');
 assert.equal(createPageReuse({maxAgeMs:0}).enabled,false);
});

test('the board gets the kept page while nothing changes, and a fresh one after any change, from any screen',async t=>{
 const saved=process.env.MIS_VLB_PAGE_REUSE_MS;process.env.MIS_VLB_PAGE_REUSE_MS='30000';
 t.after(()=>{saved===undefined?delete process.env.MIS_VLB_PAGE_REUSE_MS:process.env.MIS_VLB_PAGE_REUSE_MS=saved;});
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB);'+LOG_BOOK_SCHEMA);
 const masters=[
  ['Equipment master',{category:'Vehicle',door:'V1',currentLocation:'Sasti OC',equipmentName:'Tipper'}],
  ['Equipment master',{category:'Vehicle',door:'V2',currentLocation:'Sasti OC',equipmentName:'Tipper 2'}],
  ['Users & employees',{login:'alice',employee:'Alice',employeeId:'CM-1',userRoles:'MIS User',status:'active',site:'Sasti OC'}],
  ['Users & employees',{login:'bob',employee:'Bob',employeeId:'CM-2',userRoles:'MIS User',status:'active',site:'Sasti OC'}],
  ['Shift Master',{site:'Sasti OC',shiftName:'Shift A',shiftCode:'I',startTime:'05:00:00',endTime:'13:00:00'}],
  ['Equipment master',{category:'Equipment',door:'VPC-019',equipmentName:'VPC 019',group:'Excavator',currentLocation:'Sasti OC'}],
 ];
 const ids={};for(const [name,data] of masters){const {rows}=await db.query('INSERT INTO master_records(master_name,record_data) VALUES($1,$2) RETURNING id',[name,JSON.stringify(data)]);ids[data.door||data.login||data.shiftName]=String(rows[0].id);}
 let statements=0;
 const query=(sql,args)=>(statements++,sql.includes('pg_advisory_xact_lock'))?Promise.resolve({rows:[]}):!args&&sql.includes(';')?db.exec(sql):db.query(sql,args);
 const pool={query,connect:async()=>({query,release(){}})};
 const app=express();app.use(express.json({limit:'5mb'}));
 const requireSession=(req,res,next)=>{if(!req.headers.authorization)return res.status(401).json({error:'Sign in'});req.session={login:req.headers.authorization,role:'super',site:req.headers.authorization==='bob'?'Sasti OC':undefined,permissions:{adminLevel:req.headers.authorization==='alice'?'Admin':''}};next()};
 registerLogBooks(app,{pool,requireSession,requireAdministrator:(req,res,next)=>next(),pulseMasterSync:{status:()=>({connected:false}),readBreakdownRequests:async()=>[]}});
 app.use((error,req,res,next)=>res.status(500).json({error:error.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.on('listening',resolve));t.after(()=>{server.closeAllConnections();server.close()});
 const base=`http://127.0.0.1:${server.address().port}`;
 const call=async(route,method='GET',body,auth='alice',headers={})=>{const r=await fetch(base+route,{method,headers:{Authorization:auth,'Content-Type':'application/json',...headers},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,etag:r.headers.get('etag'),data:r.status===304?null:await r.json()}};
 const created=await call('/api/vlb-batches','POST',{site:'Sasti OC',date:'2026-12-18',shift:'S1',requestKey:randomUUID()});
 assert.equal(created.status,201,JSON.stringify(created.data));
 const batch='/api/vlb-batches/'+created.data.id;
 const card=(door,employee='alice')=>({bookDate:'2026-12-18',location:'Sasti OC',assetId:ids[door],employeeId:ids[employee],shiftId:ids['Shift A'],shiftHours:8,cardShift:'I',openingKmr:1000,closingKmr:1050,openingHmr:100,closingHmr:106,timeMode:'without',trips:[{equipmentName:'VPC 019',tripCount:3}],requestKey:randomUUID()});
 const first=await call('/api/log-books/vehicle','POST',card('V1'));
 assert.equal(first.status,201,JSON.stringify(first.data));
 const counts=()=>{const {reused,built}=pageReuseStatus();return {reused,built};};
 const before=counts();

 // Built once, then answered from the kept page: 304 to the board, and the same page in full without its etag.
 statements=0;const page=await call(batch);const builtStatements=statements;
 assert.equal(page.status,200);assert.equal(page.data.records.length,1);
 assert.deepEqual(counts(),{reused:before.reused,built:before.built+1});
 statements=0;
 const again=await call(batch,'GET',null,'alice',{'If-None-Match':page.etag});
 assert.equal(again.status,304);
 // The unchanged answer costs a few short reads (the mark), not the page's dozens.
 assert.ok(statements*3<=builtStatements,`kept page read ${statements} statements, a built page ${builtStatements}`);
 console.log(`# statements: kept page ${statements}, built page ${builtStatements}`);
 const full=await call(batch);
 assert.equal(full.status,200);assert.equal(full.etag,page.etag);assert.deepEqual(full.data,page.data);
 assert.deepEqual(counts(),{reused:before.reused+2,built:before.built+1});

 // Another login has a page of its own.
 const bob=await call(batch,'GET',null,'bob');
 assert.equal(bob.status,200);assert.equal(counts().built,before.built+2);

 // A card saved from the log book screen (not a batch action): the next ask shows it.
 const second=await call('/api/log-books/vehicle','POST',card('V2','bob'));
 assert.equal(second.status,201,JSON.stringify(second.data));
 const after=await call(batch,'GET',null,'alice',{'If-None-Match':page.etag});
 assert.equal(after.status,200);assert.equal(after.data.records.length,2);
 const kept=await call(batch,'GET',null,'alice',{'If-None-Match':after.etag});
 assert.equal(kept.status,304,'and is kept again while nothing changes');

 // A log book of the site and date edited or deleted straight in the database: the mark sees it.
 await db.query("UPDATE mis_log_books SET revision=revision+1,updated_at=NOW() WHERE id=$1",[second.data.id]);
 assert.equal((await call(batch,'GET',null,'alice',{'If-None-Match':after.etag})).status,200);
 const edited=await call(batch);
 await db.query("UPDATE mis_log_books SET deleted_at=NOW() WHERE id=$1",[second.data.id]);
 const deleted=await call(batch,'GET',null,'alice',{'If-None-Match':edited.etag});
 assert.equal(deleted.status,200);assert.equal(deleted.data.records.length,1);

 // The batch row itself (its stage, locks, close) changed elsewhere.
 const builtBefore=counts().built;
 await db.query("UPDATE mis_vlb_batches SET name=name||' (renamed)' WHERE id=$1",[created.data.id]);
 const renamed=await call(batch);
 assert.match(renamed.data.name,/\(renamed\)$/);assert.equal(counts().built,builtBefore+1);

 // Any batch request but a read drops every kept page, even one that fails.
 assert.ok(pageReuseStatus().kept>0);
 await call('/api/vlb-batches','POST',{site:'',requestKey:randomUUID()});
 assert.equal(pageReuseStatus().kept,0);
 assert.equal(pageReuseStatus().markFailures,0);
});
