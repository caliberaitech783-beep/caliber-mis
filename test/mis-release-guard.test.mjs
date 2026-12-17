import assert from 'node:assert/strict';
import test from 'node:test';
import {evaluate,guard,limits,ready} from '../scripts/mis-release-guard.mjs';
import {transactionVehicleLocks} from '../shared/vehicle-save-lock.mjs';

test('locks are reused only within one save and retries reacquire failed locks',async()=>{
 const keys=[],client={query:async(_,args)=>{keys.push(args[1]);if(keys.length===1)throw Error('timeout')}};
 const lock=transactionVehicleLocks();
 await assert.rejects(lock(client,10),/timeout/);
 await lock(client,10);await lock(client,'10');await lock(client,'person:10');
 await transactionVehicleLocks()(client,10);
 assert.deepEqual(keys,['vlb-vehicle:10','vlb-vehicle:10','vlb-vehicle:person:10','vlb-vehicle:10']);
});
const baseline={users:10,rounds:9,times:Object.fromEntries(Object.keys(limits).map(key=>[key,Array(90).fill(1000)]))};
test('release requires matching samples, tail latency targets and no material slowdown',()=>{
 assert.deepEqual(evaluate(baseline,baseline).failures,[]);
 for(const key of Object.keys(limits)){
  for(const bad of [[],[NaN],Array(90).fill(1300),Array(90).fill(limits[key]+1)]){
   const candidate=structuredClone(baseline);candidate.times[key]=bad;
   assert.ok(evaluate(baseline,candidate).failures.length);
  }
 }
 assert.ok(evaluate({},{}).failures.length);
});
test('unhealthy or queued instances block promotion until three consecutive healthy samples',async()=>{
 const sha='a'.repeat(40),health={status:'ok',database:'connected',commit:sha,performance:{databasePool:{total:30,idle:8,waiting:0}}};
 assert.ok(ready(health,sha));
 assert.ok(!ready(health,'b'.repeat(40)));
 assert.ok(!ready({...health,database:'starting'},sha));
 const busy=structuredClone(health);busy.performance.databasePool.waiting=3;busy.performance.databasePool.idle=0;
 const samples=[health,health,busy,health,health,health];
 assert.ok(await guard(sha,async()=>samples.shift(),async()=>{},6));
 assert.equal(samples.length,0);
 assert.equal(await guard(sha,async()=>{throw Error('timeout')},async()=>{},3),false);
});

import {releaseMonitor} from '../server/services/mis-release-monitor.mjs';
test('error burst or sustained slow saves require review, stale server errors expire',()=>{
 let time=0;
 const monitor=releaseMonitor(()=>time);
 for(let i=0;i<95;i++)monitor.record(200);
 for(let i=0;i<4;i++)monitor.record(503);
 assert.equal(monitor.review([]),false);
 monitor.record(500);
 assert.equal(monitor.review([]),true);
 time=300000;
 assert.equal(monitor.review([]),false);
 const saves={name:'Card auto-save',count:20,p95:3001};
 assert.equal(monitor.review([saves]),true);
 assert.equal(monitor.review([{...saves,count:19}]),false);
 assert.equal(monitor.review([{...saves,p95:3000}]),false);
});

import {probeLine} from '../scripts/mis-release-guard.mjs';
test('the review says why, in fixed words, and the release log names it on every read',()=>{
 let time=0;
 const monitor=releaseMonitor(()=>time);
 assert.deepEqual(monitor.reasons([]),[]);
 for(let i=0;i<95;i++)monitor.record(200);
 for(let i=0;i<5;i++)monitor.record(500);
 const open={name:'Open batch',count:24,p95:4100},fast={name:'Card auto-save',count:40,p95:900};
 const why=monitor.reasons([open,fast]);
 assert.deepEqual(why,['5 of 100 requests failed with a server error in the last 5 minutes','Open batch: 95% within 4100 ms, target 3000 ms (24 in the last 30 minutes)']);
 assert.equal(monitor.review([open,fast]),true);
 assert.ok(!why.join(' ').match(/\/api|login|site/i));
 const sha='a'.repeat(40),health={status:'ok',database:'connected',commit:sha,performance:{databasePool:{total:12,idle:11,waiting:0},rollbackReview:true,rollbackReasons:why}};
 assert.equal(probeLine(health,sha,true),'commit aaaaaaaa · status ok · database connected · pool 12 total, 11 idle, 0 waiting · review needed: '+why.join('; '));
 assert.match(probeLine({...health,performance:{...health.performance,rollbackReview:false,rollbackReasons:[]}},sha,true),/review not needed$/);
 assert.doesNotMatch(probeLine(health,sha),/review/);
 assert.match(probeLine({...health,commit:'b'.repeat(40)},sha),/commit bbbbbbbb \(expected aaaaaaaa\)/);
 assert.match(probeLine({status:'ok',database:'connected',commit:sha,performance:{rollbackReview:true}},sha,true),/pool not reported · review needed: reason not reported/);
 assert.equal(probeLine(null,sha),'No health answer.');
});

test('reserved priority work can coexist with spare connections, but native waiters and exhaustion block',()=>{
 const sha='a'.repeat(40),health={status:'ok',database:'connected',commit:sha,performance:{databasePool:{total:30,idle:18,waiting:2}}};
 assert.equal(ready(health,sha),true,'legacy aggregated waiting includes intentional priority scheduling');
 const copy=structuredClone(health);copy.performance.databasePool.connectionWaiting=0;assert.equal(ready(copy,sha),true);
 copy.performance.databasePool.connectionWaiting=1;assert.equal(ready(copy,sha),false);
 copy.performance.databasePool.connectionWaiting=0;copy.performance.databasePool.idle=1;assert.equal(ready(copy,sha),false);
 copy.performance.databasePool.idle=0;assert.equal(ready(copy,sha),false);
});
