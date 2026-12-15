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
 const busy=structuredClone(health);busy.performance.databasePool.waiting=3;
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
