import test from 'node:test';
import assert from 'node:assert/strict';
import {AsyncLocalStorage} from 'node:async_hooks';
import pg from 'pg';
import {installWorkPriority,workPriority} from '../server/services/mis-priority.mjs';
import {trackPoolClients} from '../server/services/performance-monitor.mjs';
import {rowSecurityContext,currentRequest} from '../server/services/row-security.mjs';
const write=path=>({method:'POST',path}),read=path=>({method:'GET',path});
const save=write('/api/scan-cards/one/auto-save'),open=read('/api/vlb-batches/id'),report=read('/api/dashboard'),pdf=read('/api/reports/pdf');
test('save, batch, normal and background route priority',()=>{
 for(const req of [save,{...write('/api/scan-cards/id'),method:'PUT'},write('/api/log-books/card-corrections'),write('/api/scan-batches/id/post')])assert.equal(workPriority(req),0);
 for(const req of [open,read('/api/scan-batches/a'),...['close','reopen','lock-vlb','unlock-lmv'].map(op=>write('/api/vlb-batches/a/'+op))])assert.equal(workPriority(req),1);
 for(const req of [report,read('/api/vlb-batches'),{...open,query:{view:'report'}},{...open,headers:{'x-mis-background':'1'}}])assert.equal(workPriority(req),2);
 for(const req of [undefined,pdf,write('/api/scan-batches/id/archive'),read('/api/backups'),write('/api/scheduled-reports/run')])assert.equal(workPriority(req),3);
});
function fixture(max=1,opts={}){
 const context=new AsyncLocalStorage(),history=[];
 const pool={options:{max,connectionTimeoutMillis:1000},connect(cb){
  history.push(context.getStore());
  const client={release(){}};cb(null,client,client.release);
 }};
 const queue=installWorkPriority(pool,{request:()=>context.getStore(),...opts});
 trackPoolClients(pool);
 return {pool,queue,history,run:req=>context.run(req,()=>pool.connect())};
}
test('queued requests keep context, earlier work completes, older background jobs get a turn',async()=>{
 let now=0;
 const {run,history,queue}=fixture(1,{now:()=>now});
 const held=await run(open);
 const jobs=[pdf,report,open,save].map(req=>run(req).then(c=>c.release()));
 assert.deepEqual(history,[open]);held.release();await Promise.all(jobs);
 assert.deepEqual(history,[open,save,open,report,pdf]);assert.equal(queue.status().active,0);
 const lock=await run(save),old=run(pdf);now=2000;const fresh=run(save);
 lock.release();(await old).release();(await fresh).release();
 assert.deepEqual(history.slice(-2),[pdf,save]);
});
test('an idle reserved slot admits a save ahead of waiting reports and releases for nested work',async()=>{
 const {run,history,queue}=fixture(3,{graceMs:25});
 const first=await run(report),nested=run(report),top=await run(save);
 assert.deepEqual(history,[report,save]);
 (await nested).release();first.release();top.release();assert.equal(queue.status().active,0);
});
test('saturation timeout removes a waiter without leaking the connection',async()=>{
 const {run,queue}=fixture();
 const first=await run(report);
 await assert.rejects(run(save),{code:'ETIMEDOUT'});first.release();
 assert.equal(queue.status().tiers[0].timeouts,1);assert.equal(queue.status().active,0);
});
const url=process.env.LOAD_TEST_DATABASE_URL;
test('PostgreSQL mixed load gives saves priority while all other requests finish',{skip:!url,timeout:60000},async t=>{
 async function measure(enabled){
  const pool=new pg.Pool({connectionString:url,max:10,connectionTimeoutMillis:10000});
  try{
   await Promise.all(Array.from({length:10},()=>pool.query('SELECT pg_sleep(0.01)')));
   const queue=enabled&&installWorkPriority(pool,{request:currentRequest});
   trackPoolClients(pool);
   const times=[[],[],[],[]],tasks=[];
   function submit(req,ms){
    tasks.push(new Promise((resolve,reject)=>rowSecurityContext(req,null,async()=>{
     const start=performance.now(),rank=workPriority(req);
     try{
      if(rank===0){
       const c=await pool.connect();
       try{await c.query('BEGIN');await c.query('SELECT pg_sleep($1)',[ms/1000]);await c.query('COMMIT')}finally{c.release()}
      }else await pool.query('SELECT pg_sleep($1)',[ms/1000]);
      assert.equal(currentRequest(),req);
      times[rank].push(performance.now()-start);resolve();
     }catch(error){reject(error)}
    })));
   }
   for(let n=0;n<5;n++){
    for(let i=0;i<20;i++)submit(pdf,35);
    for(let i=0;i<12;i++)submit(report,20);
    for(let i=0;i<6;i++)submit(open,15);
    for(let i=0;i<8;i++)submit(i%2?save:write('/api/log-books/card-corrections'),10);
    if(queue)assert.ok(pool.waitingCount>0);
    await Promise.all(tasks);
    assert.equal(pool.waitingCount,0);
   }
   if(queue)assert.equal(queue.status().active,0);
   return times.map(a=>({count:a.length,p95:Math.round(a.sort((x,y)=>x-y)[Math.ceil(a.length*.95)-1])}));
  }finally{await pool.end()}
 }
 const before=await measure(false),after=await measure(true);
 t.diagnostic(JSON.stringify({before,after}));
 assert.deepEqual(after.map(r=>r.count),[40,30,60,100]);
 assert.ok(after[0].p95<before[0].p95&&after[0].p95<2000);
});

test('scheduled priority work is distinct from a native connection queue',async()=>{
 const context=new AsyncLocalStorage();let held=0;
 class Pool{
  constructor(){this.options={max:4,connectionTimeoutMillis:1000};}
  get waitingCount(){return 0;}
  get idleCount(){return 4-held;}
  connect(cb){held++;const client={release(){held--;}};cb(null,client,client.release);}
 }
 const pool=new Pool(),queue=installWorkPriority(pool,{request:()=>context.getStore()});
 const run=()=>context.run(report,()=>pool.connect());
 const first=await run(),second=await run(),scheduled=run();
 assert.equal(pool.idleCount,2);assert.equal(pool.waitingCount,1);
 assert.equal(queue.connectionWaiting(),0,'scheduled work is not waiting in pg');
 first.release();(await scheduled).release();second.release();
 assert.equal(queue.status().active,0);assert.equal(pool.waitingCount,0);
});
