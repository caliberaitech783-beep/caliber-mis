// BUSY-HOUR LOAD TEST (owner, 12 Dec 2026: "how to make 4000 calls capacity for every 2 hrs ... full proof").
//
// The speed gate (test/speed-gate.test.mjs) runs one action at a time on a database with one connection, so it could
// not see what broke on 12 Dec 2026, 14:00 to 16:00: many batch screens refreshing at once filled the 10 database
// connections and card auto-saves waited 31 s on average. This test runs the busy hour on a real Postgres with a pool of
// 10, every statement taking 20 ms as on the live network:
//   - 10 VLB batch screens and 6 scan batch screens asking for their page again and again, as fast as they are
//     answered (the worst case of the 10 s refresh when each answer is slow),
//   - a card auto-save every 250 ms (about 14,000 in 2 hours: three times the owner's 4,000 calls in 2 hours),
// through the real read lane (server/services/read-lane.mjs) and the real VLB side reads
// (server/services/vlb-page-steps.mjs). The route bodies stand in for the live ones with the same number of database
// statements on the same connections: an open VLB batch about 20 (half on two side connections), an open scan batch
// 6, an auto-save 4 reads and a 6-statement transaction.
//
// Pass: with the lane on, 95 of 100 auto-saves finish inside the 3 s limit and every call is answered. The same load
// as on 12 Dec 2026 (no lane, side reads on every page) is run too and printed beside it, so a change that makes the
// fix weaker shows in the numbers.
// Needs a Postgres: LOAD_TEST_DATABASE_URL, or DELETION_TEST_DATABASE_URL / RELEASE_CHECK_DATABASE_URL (the
// startup-postgres service of CI and of the release). It only runs pg_sleep, so it never touches a table. On a
// developer machine without one it is skipped; on CI (CI=true) a missing database fails it instead, so the test
// cannot stop running unnoticed.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import pg from 'pg';
import {createReadLane,readLaneMax} from '../server/services/read-lane.mjs';
import {pageFork,sideRead} from '../server/services/vlb-page-steps.mjs';

const url=process.env.LOAD_TEST_DATABASE_URL||process.env.DELETION_TEST_DATABASE_URL||process.env.RELEASE_CHECK_DATABASE_URL;
const onCi=String(process.env.CI||'').toLowerCase()==='true';
const ID='3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90';
const STATEMENT='SELECT pg_sleep(0.02)';
const RUN_MS=Number(process.env.LOAD_TEST_RUN_MS||8000);
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const p95=list=>{const sorted=[...list].sort((a,b)=>a-b);return sorted.length?sorted[Math.min(sorted.length-1,Math.ceil(sorted.length*0.95)-1)]:0;};
const avg=list=>list.length?Math.round(list.reduce((a,b)=>a+b,0)/list.length):0;

async function busyHour(t,{lane,sidePages}){
 const pool=new pg.Pool({connectionString:url,max:10,connectionTimeoutMillis:60000});
 t.after(()=>pool.end());
 const run=async(db,n)=>{for(let i=0;i<n;i++)await db.query(STATEMENT);};
 const app=express();
 const readLane=createReadLane({max:lane});
 app.use(readLane);
 // Open VLB batch: its own connection plus side reads, as readBatchPage does.
 app.get('/api/vlb-batches/:id',async(req,res)=>{
  const db=await pool.connect();
  try{
   const fork=pageFork(pool,{pages:sidePages});
   const side=[sideRead(fork,db,d=>run(d,5)),sideRead(fork,db,d=>run(d,5))];
   await run(db,10);await Promise.all(side);
   res.json({ok:true});
  }finally{db.release();}
 });
 // Open scan batch: separate pool statements.
 app.get('/api/scan-batches/:id',async(req,res)=>{for(let i=0;i<6;i++)await pool.query(STATEMENT);res.json({ok:true});});
 // Card auto-save: reads through the pool, then a transaction on one connection.
 app.post('/api/scan-cards/:id/auto-save',async(req,res)=>{
  for(let i=0;i<4;i++)await pool.query(STATEMENT);
  const c=await pool.connect();
  try{await c.query('BEGIN');await run(c,6);await c.query('COMMIT');}
  catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}
  finally{c.release();}
  res.json({saved:true});
 });
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.on('listening',resolve));
 t.after(()=>{server.closeAllConnections();server.close();});
 const base='http://127.0.0.1:'+server.address().port;
 const times={vlb:[],scan:[],save:[]};let failed=0;
 const timed=async(kind,path,method='GET')=>{
  const started=performance.now();
  const response=await fetch(base+path,{method});
  await response.json();
  if(response.status!==200)failed++;
  times[kind].push(performance.now()-started);
 };
 const until=Date.now()+RUN_MS;
 const screen=async kind=>{while(Date.now()<until)await timed(kind,kind==='vlb'?'/api/vlb-batches/'+ID:'/api/scan-batches/'+ID);};
 const saves=(async()=>{const pending=[];while(Date.now()<until){pending.push(timed('save','/api/scan-cards/'+ID+'/auto-save','POST'));await pause(250);}await Promise.all(pending);})();
 await Promise.all([...Array.from({length:10},()=>screen('vlb')),...Array.from({length:6},()=>screen('scan')),saves]);
 const summary=kind=>({calls:times[kind].length,averageMs:avg(times[kind]),p95Ms:Math.round(p95(times[kind]))});
 return {vlb:summary('vlb'),scan:summary('scan'),save:summary('save'),failed,lane:readLane.status()};
}

test('busy hour: card auto-saves stay inside 3 s while the batch screens refresh',{skip:url||onCi?false:'no Postgres (LOAD_TEST_DATABASE_URL, DELETION_TEST_DATABASE_URL or RELEASE_CHECK_DATABASE_URL)',timeout:120000},async t=>{
 assert.ok(url,'CI must give this test a Postgres: set DELETION_TEST_DATABASE_URL on the test step');
 const before=await busyHour(t,{lane:0,sidePages:20});
 const fixed=await busyHour(t,{lane:readLaneMax({},10),sidePages:1});
 t.diagnostic('as on 12 Dec 2026 (no lane, side reads on every page): '+JSON.stringify(before));
 t.diagnostic('with the read lane and one side-reading page: '+JSON.stringify(fixed));
 assert.equal(fixed.failed,0,'every call answered');
 assert.ok(fixed.save.calls>=Math.floor(RUN_MS/250)-2,'the saves were made ('+fixed.save.calls+')');
 assert.ok(fixed.vlb.calls>0&&fixed.scan.calls>0,'the screens were answered');
 assert.ok(fixed.save.p95Ms<=3000,'95 of 100 auto-saves inside 3 s, took up to '+fixed.save.p95Ms+' ms');
 assert.ok(fixed.save.p95Ms<before.save.p95Ms,'the lane makes saves faster than the 12 Dec way ('+fixed.save.p95Ms+' ms against '+before.save.p95Ms+' ms)');
});
