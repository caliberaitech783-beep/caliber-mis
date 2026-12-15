import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PGlite} from '@electric-sql/pglite';
import {workflowSamples,workflowAction} from '../shared/mis-workflow-targets.mjs';
import {concurrentReads,observeCheckout,requestMetrics} from '../server/services/mis-workflow-performance.mjs';
import {createReadLane} from '../server/services/read-lane.mjs';
import {archiveWorker,ARCHIVE_QUEUE_SCHEMA,enqueueArchive} from '../server/services/scan-archive-queue.mjs';

test('a missed 95% target alerts once and clears after the rolling window',()=>{
 let time=0,alerts=0;
 const meter=workflowSamples({now:()=>time,onSlow:()=>alerts++});
 const name=workflowAction('GET','/api/vlb-batches/id',{view:'report'});
 assert.equal(name,'View report');
 for(let i=0;i<100;i++)meter.record(name,i<95?2000:2001);
 assert.equal(meter.snapshot()[0].p95,2000);
 assert.equal(alerts,0);
 meter.record(name,2500);meter.record(name,900,true);
 assert.equal(alerts,1);
 assert.equal(meter.snapshot()[0].failures,1);
 time=1800001;assert.deepEqual(meter.snapshot(),[]);
});
test('only concurrent matching reads share work and writes separate generations',async()=>{
 const reads=concurrentReads();let n=0;
 const read=()=>++n;
 const a=reads.run('a',read);
 assert.equal(reads.run('a',read),a);
 const b=reads.run('b',read);
 reads.clear();
 assert.deepEqual(await Promise.all([a,b,reads.run('a',read)]),[1,2,3]);
 await assert.rejects(reads.run('a',()=>{throw Error('unavailable')}));
 assert.equal(await reads.run('a',read),4);
});
test('checkout measurements preserve callback and promise results and detach on release',async()=>{
 let t=0;
 function query(sql,cb){t+=3;return cb?cb(null,sql):Promise.resolve(sql)}
 const client={query},metrics=requestMetrics(),release=observeCheckout(client,metrics,5,()=>t);
 assert.equal(await client.query('one'),'one');
 assert.equal(client.query('two',(_,v)=>v),'two');
 release();assert.equal(client.query,query);
 assert.deepEqual(metrics,{checkouts:1,queries:2,queryMs:6,waitMs:5,longestMs:3});
});
test('interactive opens go before fresh background polls while old polls keep their turn',t=>{
 let now=0;t.mock.method(Date,'now',()=>now);
 const lane=createReadLane({max:1,inLane:()=>true}),order=[];
 function request(name,background=false){
  const res=new EventEmitter();
  lane({headers:{'x-mis-background':background?'1':'0'}},res,()=>order.push(name));
  return ()=>res.emit('finish');
 }
 const first=request('first'),poll=request('poll',true),open=request('open');
 first();now=2001;const another=request('another');open();poll();another();
 assert.deepEqual(order,['first','open','poll','another']);
});
test('a committed folder survives worker restart, retry failure and a newer save',async()=>{
 const db=new PGlite(),id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
 try{
  await db.exec(`CREATE TABLE mis_scan_batches(id uuid PRIMARY KEY);
   CREATE TABLE mis_scan_cards(batch_id uuid,status text,review_note text);
   INSERT INTO mis_scan_batches VALUES('${id}');`+ARCHIVE_QUEUE_SCHEMA);
  const due=()=>db.exec('UPDATE mis_scan_archive_queue SET due_at=NOW()');
  const jobs=async()=> (await db.query('SELECT * FROM mis_scan_archive_queue')).rows;
  await enqueueArchive(db,id);await due();
  await archiveWorker(db,async()=>{throw Error('offline')},{warn(){}}).tick();
  assert.equal((await jobs())[0].attempts,1);
  await due();
  await archiveWorker(db,async()=>{await enqueueArchive(db,id);return {status:'saved'}}).tick();
  assert.equal((await jobs())[0].attempts,0);
  await due();await archiveWorker(db,async()=>({status:'saved'})).tick();
  assert.deepEqual(await jobs(),[]);
 }finally{await db.close()}
});

test('only the originating generation receives a late archive confirmation',async()=>{
 const {createSaveArchive}=await import('../server/services/scan-save-archive.mjs');
 let finish;
 const job=createSaveArchive(()=>new Promise(resolve=>{finish=resolve}),{timeoutMs:5});
 const seen=[];
 const batch={id:'same'};
 const results=await Promise.all([job(batch,()=>seen.push(1)),job(batch,()=>seen.push(2))]);
 assert.ok(results.every(result=>result.status==='pending'));
 finish({status:'saved'});await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(seen,[1]);
});
