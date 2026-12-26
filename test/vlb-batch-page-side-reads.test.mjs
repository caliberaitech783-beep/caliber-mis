// 12 Dec 2026: opening a VLB batch took 3.15 s for 95 of 100 opens on live (owner's limit 3 s), while the same page
// takes about 55 ms on a local database: the live database answered its 20-odd statements one after another.
// Rules held here:
// 1. The page answer is the same whether its independent reads run side by side or one after another.
// 2. Side by side means at most two connections beside the page's own, each given back, and none when the pool
//    already has callers waiting or is not a real connection pool (the test databases hand out one at a time).
// 3. The "cards still waiting" check finds the day's scan entries first and gives the same answer as before.
// 4. The speed page names how long each step of the page read took.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {LOG_BOOK_SCHEMA,registerLogBooks} from '../server/routes/log-book.mjs';
import {pageFork,pageStepStats,resetPageSteps,createPageTimer} from '../server/services/vlb-page-steps.mjs';
import {readWaitingScans,WAITING_SCAN_STATUSES} from '../server/rules/vlb-waiting-scans.mjs';
process.env.BATCH_COVERAGE_STOP_FROM='off';
process.env.VLB_BATCH_ORDER_FROM='off';

async function harness(t){
 const previous=process.env.VLB_TWO_STAGE_BATCHES;delete process.env.VLB_TWO_STAGE_BATCHES;
 t.after(()=>{if(previous===undefined)delete process.env.VLB_TWO_STAGE_BATCHES;else process.env.VLB_TWO_STAGE_BATCHES=previous;});
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB);'+LOG_BOOK_SCHEMA);
 const masters=[
  ['Equipment master',{category:'Vehicle',door:'V1',currentLocation:'Sasti OC',equipmentName:'Tipper'}],
  ['Users & employees',{login:'alice',employee:'Alice',employeeId:'CM-1',userRoles:'MIS User',status:'active',site:'Sasti OC'}],
  ['Shift Master',{site:'Sasti OC',shiftName:'Shift A',shiftCode:'I',startTime:'05:00:00',endTime:'13:00:00'}],
  ['Equipment master',{category:'Equipment',door:'VPC-019',equipmentName:'VPC 019',group:'Excavator',currentLocation:'Sasti OC'}],
  ...Array.from({length:12},(_,index)=>['Equipment master',{category:'Equipment',door:'DZ-'+String(index+1).padStart(2,'0'),equipmentName:'Dozer '+(index+1),group:'Dozer',currentLocation:'Sasti OC'}]),
 ];
 const ids={};
 for(const [name,data] of masters){const {rows}=await db.query('INSERT INTO master_records(master_name,record_data) VALUES($1,$2) RETURNING id',[name,JSON.stringify(data)]);ids[data.door||data.login||data.shiftName]=String(rows[0].id);}
 const log=[];let connections=0,open=0,mostOpen=0;
 const run=(sql,args)=>sql.includes('pg_advisory_xact_lock')?Promise.resolve({rows:[]}):!args&&sql.includes(';')?db.exec(sql):db.query(sql,args);
 // A real pool answers waitingCount and options.max; `real` switches the page's side reads on and off.
 const pool={query:(sql,args)=>{log.push({via:'pool',sql});return run(sql,args);},connect:async()=>{
  const via='connection '+(++connections);open++;mostOpen=Math.max(mostOpen,open);let released=false;
  return {query:async(sql,args)=>{log.push({via,sql});await new Promise(resolve=>setImmediate(resolve));return run(sql,args);},release(){if(!released){released=true;open--;}}};
 }};
 const real=on=>{if(on){pool.waitingCount=0;pool.options={max:30};}else{delete pool.waitingCount;delete pool.options;}};
 const app=express();app.use(express.json({limit:'5mb'}));
 const requireSession=(req,res,next)=>{req.session={login:'alice',role:'super',permissions:{adminLevel:'Admin'}};next();};
 registerLogBooks(app,{pool,requireSession,requireAdministrator:(req,res,next)=>next(),pulseMasterSync:{status:()=>({connected:false}),readBreakdownRequests:async()=>[]}});
 app.use((error,req,res,next)=>res.status(500).json({error:error.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.on('listening',resolve));t.after(()=>{server.closeAllConnections();server.close();});
 const base='http://127.0.0.1:'+server.address().port;
 const call=async(route,method='GET',body)=>{const response=await fetch(base+route,{method,headers:{Authorization:'alice','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:response.status,data:await response.json()};};
 const created=await call('/api/vlb-batches','POST',{site:'Sasti OC',date:'2026-12-18',shift:'S1',requestKey:randomUUID()});
 assert.equal(created.status,201,JSON.stringify(created.data));
 const card=await call('/api/log-books/vehicle','POST',{bookDate:'2026-12-18',location:'Sasti OC',assetId:ids.V1,employeeId:ids.alice,shiftId:ids['Shift A'],shiftHours:8,cardShift:'I',openingKmr:1000,closingKmr:1050,openingHmr:100,closingHmr:106,timeMode:'without',trips:[{equipmentName:'VPC 019',tripCount:6}],requestKey:randomUUID()});
 assert.equal(card.status,201,JSON.stringify(card.data));
 return {call,batch:'/api/vlb-batches/'+created.data.id,log,real,counts:()=>({open,mostOpen,connections}),resetMost:()=>{mostOpen=open;}};
}
// Stable across reads: the page answer without the two times the server stamps on it.
const comparable=page=>JSON.parse(JSON.stringify(page,(key,value)=>['pulseAsOf','now'].includes(key)?undefined:value));

test('the batch page is the same whether its reads run side by side or one after another',async t=>{
 const h=await harness(t);
 for(const stage of ['vlb_open','lmv_open']){
  h.real(false);h.log.length=0;
  const alone=await h.call(h.batch);assert.equal(alone.status,200,JSON.stringify(alone.data));
  const aloneVias=new Set(h.log.map(entry=>entry.via));
  h.real(true);h.log.length=0;h.resetMost();
  const side=await h.call(h.batch);assert.equal(side.status,200,JSON.stringify(side.data));
  assert.deepEqual(comparable(side.data),comparable(alone.data),stage+': same answer');
  const vias=new Set(h.log.map(entry=>entry.via));
  assert.ok(vias.size>aloneVias.size,stage+': with a real pool some reads ran on connections of their own');
  assert.ok(h.counts().mostOpen<=3,stage+': never more than two beside the page connection ('+h.counts().mostOpen+')');
  assert.equal(h.counts().open,0,stage+': every connection was given back');
  // Next round: the batch one stage on.
  h.real(false);
  if(stage==='vlb_open'){const locked=await h.call(h.batch+'/lock-vlb','POST',{});assert.equal(locked.status,200,JSON.stringify(locked.data));}
 }
});

test('a pool with callers waiting, or one that is not a real pool, gets no side reads',async()=>{
 assert.equal(pageFork({connect:async()=>({})}),null,'a test database: one connection at a time');
 assert.equal(pageFork(null),null);
 assert.equal(pageFork({connect:async()=>({}),waitingCount:0,options:{max:2}}),null,'a pool of two cannot spare two');
 let taken=0,given=0,running=0,most=0;
 const pool={waitingCount:0,options:{max:10},connect:async()=>{taken++;return {release(){given++;}};}};
 const fork=pageFork(pool);
 const slow=()=>fork(async()=>{running++;most=Math.max(most,running);await new Promise(resolve=>setTimeout(resolve,15));running--;return 'done';});
 assert.deepEqual(await Promise.all([slow(),slow(),slow(),slow(),slow()]),['done','done','done','done','done']);
 assert.equal(most,2,'at most two side reads at once');
 assert.equal(given,taken,'each connection given back');
 await assert.rejects(fork(async()=>{throw new Error('read failed');}),/read failed/);
 assert.equal(given,taken,'given back after a failed read too');
 pool.waitingCount=1;
 assert.equal(fork(async()=>'x'),null,'callers waiting: the read stays on the page connection');
 process.env.MIS_VLB_PAGE_SIDE_READS='false';
 try{pool.waitingCount=0;assert.equal(pageFork(pool),null,'the off switch');}
 finally{delete process.env.MIS_VLB_PAGE_SIDE_READS;}
});

test('the waiting-cards check reads the day\'s scan entries first and answers as before',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`CREATE TABLE mis_scan_batches(id UUID PRIMARY KEY,name TEXT,kind TEXT,expected_context JSONB NOT NULL DEFAULT '{}',created_at TIMESTAMPTZ NOT NULL);
  CREATE TABLE mis_scan_cards(id UUID PRIMARY KEY,batch_id UUID NOT NULL REFERENCES mis_scan_batches(id),ordinal INTEGER NOT NULL,status TEXT NOT NULL,duplicate_of UUID,review_note TEXT NOT NULL DEFAULT '',raw_fields JSONB NOT NULL DEFAULT '{}',UNIQUE(batch_id,ordinal));`);
 const entry=async(name,context,minutes,kind='vehicle')=>{const id=randomUUID();await db.query("INSERT INTO mis_scan_batches VALUES($1,$2,$3,$4,TIMESTAMPTZ '2026-12-18 06:00+05:30'+$5*INTERVAL '1 minute')",[id,name,kind,JSON.stringify(context),minutes]);return id;};
 let ordinal=0;
 const cards=async(batch,list)=>{for(const [status,extra={}] of list)await db.query('INSERT INTO mis_scan_cards VALUES($1,$2,$3,$4,$5,$6,$7)',[randomUUID(),batch,++ordinal,status,extra.duplicate?randomUUID():null,extra.note||'',JSON.stringify(extra.raw||{})]);};
 const day={bookDate:'2026-12-18',location:'Sasti OC',cardShift:'I'};
 const a=await entry('A',day,5);await cards(a,[['queued'],['reading'],['review'],['error'],['saved'],['review',{duplicate:true}],['review',{raw:{manualDeletion:true}}],['review',{note:'Card deleted manually by user x'}]]);
 const b=await entry('B',{...day,logBookKind:'lmv'},1);await cards(b,[['approved'],['review']]);
 const c=await entry('C (equipment)',day,9,'equipment');await cards(c,[['error']]);
 await cards(await entry('cancelled',{...day,cancelled:'true'},2),[['review']]);
 await cards(await entry('deleted',{...day,deletedScanEntry:true},3),[['review']]);
 await cards(await entry('other day',{...day,bookDate:'2026-12-17'},4),[['review'],['queued']]);
 await cards(await entry('other site',{...day,location:'Majri OC'},6),[['review']]);
 await cards(await entry('other shift',{...day,cardShift:'II'},7),[['review']]);
 await cards(await entry('nothing waiting',day,8),[['saved']]);
 // Every unsaved card of earlier days, as on live.
 for(let i=0;i<30;i++)await cards(await entry('old '+i,{...day,bookDate:'2026-11-'+String(10+(i%18)).padStart(2,'0')},i),[['review'],['approved']]);
 const statements=[];
 const client={query:(sql,args)=>{statements.push(sql);return db.query(sql,args);}};
 const page=await readWaitingScans(client,{site:'Sasti OC',date:'2026-12-18',shift:'S1'},{pageOnly:true});
 assert.ok(statements.at(-1).includes('id=ANY($4::uuid[])'));
 const answer=await readWaitingScans(client,{site:'Sasti OC',date:'2026-12-18',shift:'S1'});
 assert.deepEqual(page,answer);
 assert.deepEqual(answer,[
  {id:b,name:'B',book:'lmv',waiting:2,reading:0,failed:0},
  {id:a,name:'A',book:'vlb',waiting:4,reading:2,failed:1},
  {id:c,name:'C (equipment)',book:'elb',waiting:1,reading:0,failed:1},
 ]);
 // The statement as it stood before 12 Dec 2026 gives the same rows.
 const before=(await db.query(`SELECT b.id,b.name,b.kind,b.expected_context AS context,count(c.id)::int AS waiting,
   count(c.id) FILTER(WHERE c.status IN('queued','reading'))::int AS reading,count(c.id) FILTER(WHERE c.status='error')::int AS failed
  FROM mis_scan_batches b JOIN mis_scan_cards c ON c.batch_id=b.id
  WHERE b.expected_context->>'bookDate'=$1 AND COALESCE(b.expected_context->>'cancelled','false')<>'true'
   AND NOT(b.expected_context ?| ARRAY['deletedVlbBatch','deletedScanEntry'])
   AND c.status=ANY($2::text[]) AND c.duplicate_of IS NULL AND c.review_note<>ALL($3::text[]) AND c.review_note NOT LIKE 'Card deleted manually by user%'
   AND NOT(COALESCE(c.raw_fields,'{}'::jsonb) ? 'manualDeletion')
  GROUP BY b.id ORDER BY min(b.created_at),b.id`,['2026-12-18',WAITING_SCAN_STATUSES,['__none__']])).rows;
 const now=(await db.query(statements.at(-1),['2026-12-18',WAITING_SCAN_STATUSES,['__none__']])).rows;
 assert.deepEqual(now,before,'the same rows as the statement it replaces');
 assert.match(statements.at(-1),/WITH b AS MATERIALIZED \(\s*SELECT [^)]*FROM mis_scan_batches\s+WHERE expected_context->>'bookDate'=\$1/,'the day\'s entries are found first');
 assert.match(statements.at(-1),/WHERE c\.batch_id IN\(SELECT id FROM b\)/,'and only their cards are counted');
});

test('the speed page names how long each step of the batch page took',async()=>{
 resetPageSteps();
 let clock=0;const now=()=>clock;
 for(const [cards,stage] of [[10,200],[30,400],[20,300]]){
  const timer=createPageTimer(now);
  await timer.step('cards',(async()=>{await null;clock+=cards;})());
  await timer.step('stage',(async()=>{await null;clock+=stage;})());
  timer.done();
 }
 const stats=pageStepStats();
 assert.equal(stats.reads,3);
 assert.equal(stats.medianMs,320);assert.equal(stats.p95Ms,430);
 assert.deepEqual(stats.steps,{cards:{medianMs:20,p95Ms:30},stage:{medianMs:300,p95Ms:400}});
 resetPageSteps();
});
