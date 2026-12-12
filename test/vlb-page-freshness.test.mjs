// "Changed since" for the VLB batch board (owner, 12 Dec 2026: "we are not able to handle 5 to 10 users at a time").
// Rules held here:
// 1. A board that holds the page (If-None-Match) is answered 304 from the fingerprint alone while nothing on the
//    batch changed: none of the page's own statements run.
// 2. Any change to the batch's rows, made by any writer (here straight into the database, as another server
//    instance or the scan engine would), makes the next ask build the page again, and the new page is the one a
//    fresh open would get.
// 3. After MIS_VLB_PAGE_RECHECK_MS the page is built again even with nothing changed (masters, Pulse, handovers).
// 4. A batch action on this server forgets every kept fingerprint. The off switch builds every time.
// 5. A fingerprint that cannot be read changes nothing: the page is built as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {LOG_BOOK_SCHEMA,registerLogBooks} from '../server/routes/log-book.mjs';
import {createVlbPageFreshness,vlbPageRecheckMs,VLB_PAGE_FINGERPRINT_SQL} from '../server/services/vlb-page-freshness.mjs';
process.env.BATCH_COVERAGE_STOP_FROM='off';
process.env.VLB_BATCH_ORDER_FROM='off';

async function harness(t,{recheck='60000'}={}){
 const previous={stage:process.env.VLB_TWO_STAGE_BATCHES,recheck:process.env.MIS_VLB_PAGE_RECHECK_MS};
 delete process.env.VLB_TWO_STAGE_BATCHES;process.env.MIS_VLB_PAGE_RECHECK_MS=recheck;
 t.after(()=>{for(const [name,value] of [['VLB_TWO_STAGE_BATCHES',previous.stage],['MIS_VLB_PAGE_RECHECK_MS',previous.recheck]])if(value===undefined)delete process.env[name];else process.env[name]=value;});
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB);'+LOG_BOOK_SCHEMA);
 const masters=[
  ['Equipment master',{category:'Vehicle',door:'V1',currentLocation:'Sasti OC',equipmentName:'Tipper'}],
  ['Users & employees',{login:'alice',employee:'Alice',employeeId:'CM-1',userRoles:'MIS User',status:'active',site:'Sasti OC'}],
  ['Shift Master',{site:'Sasti OC',shiftName:'Shift A',shiftCode:'I',startTime:'05:00:00',endTime:'13:00:00'}],
  ['Equipment master',{category:'Equipment',door:'VPC-019',equipmentName:'VPC 019',group:'Excavator',currentLocation:'Sasti OC'}],
 ];
 const ids={};
 for(const [name,data] of masters){const {rows}=await db.query('INSERT INTO master_records(master_name,record_data) VALUES($1,$2) RETURNING id',[name,JSON.stringify(data)]);ids[data.door||data.login||data.shiftName]=String(rows[0].id);}
 const log=[];
 const run=(sql,args)=>sql.includes('pg_advisory_xact_lock')?Promise.resolve({rows:[]}):!args&&sql.includes(';')?db.exec(sql):db.query(sql,args);
 const pool={query:(sql,args)=>{log.push(sql);return run(sql,args);},connect:async()=>({query:async(sql,args)=>{log.push(sql);return run(sql,args);},release(){}})};
 const app=express();app.use(express.json({limit:'5mb'}));
 const requireSession=(req,res,next)=>{req.session={login:'alice',role:'super',permissions:{adminLevel:'Admin'}};next();};
 registerLogBooks(app,{pool,requireSession,requireAdministrator:(req,res,next)=>next(),pulseMasterSync:{status:()=>({connected:false}),readBreakdownRequests:async()=>[]}});
 app.use((error,req,res,next)=>res.status(500).json({error:error.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.on('listening',resolve));t.after(()=>{server.closeAllConnections();server.close();});
 const base='http://127.0.0.1:'+server.address().port;
 const call=async(route,method='GET',body,headers={})=>{const response=await fetch(base+route,{method,headers:{Authorization:'alice','Content-Type':'application/json',...headers},...(body?{body:JSON.stringify(body)}:{})});const text=await response.text();return {status:response.status,etag:response.headers.get('etag'),data:text?JSON.parse(text):null};};
 const created=await call('/api/vlb-batches','POST',{site:'Sasti OC',date:'2026-12-18',shift:'S1',requestKey:randomUUID()});
 assert.equal(created.status,201,JSON.stringify(created.data));
 const card=await call('/api/log-books/vehicle','POST',{bookDate:'2026-12-18',location:'Sasti OC',assetId:ids.V1,employeeId:ids.alice,shiftId:ids['Shift A'],shiftHours:8,cardShift:'I',openingKmr:1000,closingKmr:1050,openingHmr:100,closingHmr:106,timeMode:'without',trips:[{equipmentName:'VPC 019',tripCount:6}],requestKey:randomUUID()});
 assert.equal(card.status,201,JSON.stringify(card.data));
 const batch='/api/vlb-batches/'+created.data.id;
 // The board's refresh: the ETag it holds, as src/vlb-create-batch.jsx sends it.
 let held=null;
 const refresh=async()=>{log.length=0;const answer=await call(batch,'GET',null,held?.etag?{'If-None-Match':held.etag}:{});if(answer.status===200)held=answer;return {...answer,statements:[...log]};};
 const open=async()=>{const answer=await call(batch);assert.equal(answer.status,200);return answer;};
 return {db,call,batch,batchId:created.data.id,logbookId:card.data.id,refresh,open,held:()=>held,forget:()=>{held=null;}};
}
const comparable=page=>JSON.parse(JSON.stringify(page,(key,value)=>['pulseAsOf','now'].includes(key)?undefined:value));
const pageRead=statements=>statements.filter(sql=>!sql.includes('md5(COALESCE(string_agg')&&!/to_regclass\('mis_scan_cards'\)/.test(sql)&&!/^\s*(CREATE|ALTER|DO|INSERT INTO data_revisions)/i.test(sql));

test('an unchanged batch is answered 304 from its fingerprint, without building the page',async t=>{
 const h=await harness(t);
 const first=await h.refresh();assert.equal(first.status,200);assert.ok(first.etag);
 for(let i=0;i<3;i++){
  const again=await h.refresh();
  assert.equal(again.status,304,'refresh '+(i+1)+' with nothing changed');
  assert.equal(again.etag,first.etag,'the same ETag comes back');
  const fingerprint=again.statements.filter(sql=>sql.includes('md5(COALESCE(string_agg'));
  assert.equal(fingerprint.length,1,'one fingerprint statement');
  assert.deepEqual(pageRead(again.statements).filter(sql=>/mis_vlb_batch_entries e JOIN|mis_vlb_batch_audit WHERE batch_id|master_records/.test(sql)),[],'none of the page\'s own reads ran');
 }
 // A board that holds no page, or another page, still gets the whole page.
 const fresh=await h.call(h.batch);assert.equal(fresh.status,200);assert.deepEqual(comparable(fresh.data),comparable(first.data));
 const other=await h.call(h.batch,'GET',null,{'If-None-Match':'W/"bdms-vlb-batch-other"'});assert.equal(other.status,200);
});

test('any change to the batch, by any writer, builds the page again',async t=>{
 const h=await harness(t);
 const changes=[
  ['the card itself (another server, the scan engine)',async()=>h.db.query("UPDATE mis_log_books SET data=jsonb_set(data,'{remarks}','\"changed elsewhere\"'),revision=revision+1 WHERE id=$1",[h.logbookId]),
   page=>assert.equal(page.records.find(record=>String(record.id)===String(h.logbookId)).revision,2,'the card\'s new revision')],
  ['the batch row',async()=>h.db.query("UPDATE mis_vlb_batches SET name=name||' (renamed)' WHERE id=$1",[h.batchId]),page=>assert.match(page.name,/\(renamed\)$/)],
  ['its history',async()=>h.db.query("INSERT INTO mis_vlb_batch_audit(batch_id,actor,action) VALUES($1,'bob','noted')",[h.batchId]),page=>assert.equal(page.audit[0].action,'noted')],
  ['its entry snapshot',async()=>h.db.query("UPDATE mis_vlb_batch_entries SET snapshot=jsonb_set(snapshot,'{data,note}','\"snap\"') WHERE batch_id=$1",[h.batchId]),page=>assert.equal(page.records[0].data.note,'snap')],
  ['an LMV card of its date (not shown: no shift)',async()=>h.db.query("INSERT INTO mis_log_books(book_no,book_type,book_date,site,asset_id,data,request_key,created_by) SELECT 'LMV-1','lmv',b.book_date,b.site,l.asset_id,'{\"location\":\"Sasti OC\"}',$3,'bob' FROM mis_vlb_batches b,mis_log_books l WHERE b.id=$1 AND l.id=$2",[h.batchId,h.logbookId,randomUUID()]),()=>{}],
  ['another open batch (the "waits for an older batch" line)',async()=>h.db.query("INSERT INTO mis_vlb_batches SELECT (jsonb_populate_record(NULL::mis_vlb_batches,to_jsonb(b)||jsonb_build_object('id',$2::text,'request_key',$3::text,'name','Older','site','Majri OC','book_date','2026-12-17'))).* FROM mis_vlb_batches b WHERE id=$1",[h.batchId,randomUUID(),randomUUID()]),()=>{}],
 ];
 const shown=new Set(changes.slice(0,4).map(([what])=>what));
 await h.refresh();
 for(const [what,change,check] of changes){
  assert.equal((await h.refresh()).status,304,what+': unchanged before');
  await change();
  const after=await h.refresh();
  assert.ok(after.statements.some(sql=>/mis_vlb_batch_audit WHERE batch_id/.test(sql)),what+': the page was built again');
  // A change the page does not show (an LMV card of another shift) gives the same page, so the board still gets 304.
  if(shown.has(what))assert.equal(after.status,200,what+': a new page');
  if(after.status===200)check(after.data);else assert.equal(after.status,304);
  assert.deepEqual(comparable(h.held().data),comparable((await h.open()).data),what+': the board holds the page a fresh open gets');
 }
});

test('the page is built again after the recheck time, and a batch action forgets the kept fingerprints',async t=>{
 const h=await harness(t,{recheck:'250'});
 await h.refresh();
 assert.equal((await h.refresh()).status,304);
 await new Promise(resolve=>setTimeout(resolve,300));
 const late=await h.refresh();
 assert.equal(late.status,304,'nothing changed: still 304, but only after the page was built again');
 assert.ok(late.statements.some(sql=>/mis_vlb_batch_audit WHERE batch_id/.test(sql)),'the page was built again');
 // A batch action on this server: the next refresh builds the page again even within the recheck time.
 const answered=await h.call(h.batch+'/archive','POST',{});assert.equal(answered.status,410);
 const next=await h.refresh();
 assert.ok(next.statements.some(sql=>/mis_vlb_batch_audit WHERE batch_id/.test(sql)),'built again after a batch action');
});

test('the off switch builds the page every time',async t=>{
 const h=await harness(t,{recheck:'off'});
 await h.refresh();
 const again=await h.refresh();
 assert.equal(again.status,304,'the ETag still saves sending the page');
 assert.ok(again.statements.some(sql=>/mis_vlb_batch_audit WHERE batch_id/.test(sql)),'but the page was built');
 assert.equal(again.statements.filter(sql=>sql.includes('md5(COALESCE(string_agg')).length,0,'and no fingerprint was read');
});

test('kept fingerprints: per user and scope, the same ETag, within the recheck time',async()=>{
 let clock=1000;
 const freshness=createVlbPageFreshness({maxAgeMs:60000,now:()=>clock});
 const req=(login,sites=null,actor={mis:true})=>({params:{id:'b1'},session:{login},logBookScope:sites?{sites}:null,batchActor:actor});
 assert.equal(freshness.unchanged(req('alice'),'fp1','W/"e1"'),null,'nothing kept yet');
 freshness.remember(req('alice'),{fingerprint:'fp1',etag:'W/"e1"',at:clock});
 assert.equal(freshness.unchanged(req('alice'),'fp1','W/"e1"'),'W/"e1"');
 assert.equal(freshness.unchanged(req('alice'),'fp1','"e1"'),'W/"e1"','a strong form of the same tag');
 assert.equal(freshness.unchanged(req('alice'),'fp2','W/"e1"'),null,'the fingerprint changed');
 assert.equal(freshness.unchanged(req('alice'),'fp1','W/"e0"'),null,'the board holds another page');
 assert.equal(freshness.unchanged(req('alice'),'fp1',''),null,'the board holds no page');
 assert.equal(freshness.unchanged(req('alice'),null,'W/"e1"'),null,'no fingerprint');
 assert.equal(freshness.unchanged(req('bob'),'fp1','W/"e1"'),null,'another user');
 assert.equal(freshness.unchanged(req('alice',['Majri OC']),'fp1','W/"e1"'),null,'another site scope');
 assert.equal(freshness.unchanged(req('alice',null,{mis:false,pm:true}),'fp1','W/"e1"'),null,'other permissions');
 clock+=59999;assert.equal(freshness.unchanged(req('alice'),'fp1','W/"e1"'),'W/"e1"');
 clock+=1;assert.equal(freshness.unchanged(req('alice'),'fp1','W/"e1"'),null,'a minute old: built again');
 freshness.remember(req('alice'),{fingerprint:'fp1',etag:'W/"e1"',at:clock});
 freshness.clear();assert.equal(freshness.unchanged(req('alice'),'fp1','W/"e1"'),null,'cleared');
 freshness.remember(req('alice'),{fingerprint:null,etag:'W/"e1"',at:clock});assert.equal(freshness.size(),0,'nothing kept without a fingerprint');
 // At most maxEntries kept.
 const small=createVlbPageFreshness({maxAgeMs:60000,maxEntries:2});
 for(const login of ['a','b','c'])small.remember(req(login),{fingerprint:'f',etag:'W/"e"',at:Date.now()});
 assert.equal(small.size(),2);
 assert.equal(small.unchanged(req('a'),'f','W/"e"'),null,'the oldest was dropped');
 // A fingerprint that cannot be read is null, and the page is then built as before.
 const broken=createVlbPageFreshness({maxAgeMs:60000});
 assert.equal(await broken.fingerprint({query:async()=>{throw new Error('relation "mis_dlb_batch_entries" does not exist');}},'b1'),null);
 assert.equal(await broken.fingerprint({query:async()=>({rows:[{batch:null,fingerprint:'x'}]})},'b1'),null,'no such batch');
});

test('the recheck time setting',()=>{
 assert.equal(vlbPageRecheckMs({}),60000);
 assert.equal(vlbPageRecheckMs({MIS_VLB_PAGE_RECHECK_MS:'30000'}),30000);
 assert.equal(vlbPageRecheckMs({MIS_VLB_PAGE_RECHECK_MS:'off'}),0);
 assert.equal(vlbPageRecheckMs({MIS_VLB_PAGE_RECHECK_MS:'0'}),0);
 assert.equal(vlbPageRecheckMs({MIS_VLB_PAGE_RECHECK_MS:'nonsense'}),60000);
 assert.equal(vlbPageRecheckMs({MIS_VLB_PAGE_RECHECK_MS:'9999999'}),60000,'at most ten minutes');
});

test('the fingerprint covers the batch\'s own rows and the route reads it before the page',()=>{
 for(const table of ['mis_vlb_batches','mis_vlb_batch_entries','mis_elb_batch_entries','mis_dlb_batch_entries','mis_vlb_batch_fleet','mis_vlb_batch_machines','mis_vlb_reopen_requests','mis_vlb_batch_audit','mis_vlb_approval_otps','mis_log_books'])
  assert.ok(VLB_PAGE_FINGERPRINT_SQL.includes(table),table);
 assert.match(VLB_PAGE_FINGERPRINT_SQL,/expires_at>clock_timestamp\(\)/,'an approval OTP that expires changes the fingerprint');
 const route=readFileSync(new URL('../server/routes/vlb-batches.mjs',import.meta.url),'utf8');
 assert.match(route,/const at=Date\.now\(\),print=[^\n]*pageFreshness\.fingerprint\(pool,req\.params\.id\)[\s\S]{0,300}const body=JSON\.stringify\(await readBatchPage\(req\)\)/,'the fingerprint is read before the page is built');
 assert.match(route,/app\.use\('\/api\/vlb-batches'.*res\.on\('finish',\(\)=>pageFreshness\.clear\(\)\)/,'a batch action forgets the kept fingerprints');
 const schema=readFileSync(new URL('../server/rules/vlb-batch-policy.mjs',import.meta.url),'utf8');
 assert.match(schema,/CREATE INDEX IF NOT EXISTS mis_vlb_batch_audit_batch_idx ON mis_vlb_batch_audit\(batch_id,id DESC\)/);
});
