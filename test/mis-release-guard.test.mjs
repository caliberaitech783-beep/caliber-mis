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

import {afterReview,probeLine,SLOWER_BY} from '../scripts/mis-release-guard.mjs';
test('the health answer gives the reasons and each action, in fixed words',()=>{
 let time=0;
 const monitor=releaseMonitor(()=>time);
 assert.deepEqual(monitor.reasons([]),[]);
 for(let i=0;i<95;i++)monitor.record(200);
 for(let i=0;i<5;i++)monitor.record(500);
 const open={name:'Open batch',count:24,p95:4100},fast={name:'Card auto-save',count:40,p95:900},other={name:'Batch list',count:50,p95:9000};
 const h=monitor.health([open,fast,other]);
 assert.deepEqual(h.rollbackReasons,['5 of 100 requests failed with a server error in the last 5 minutes','Open batch: 95% within 4100 ms, target 3000 ms (24 in the last 30 minutes)']);
 assert.equal(h.rollbackReview,true);
 assert.deepEqual(h.rollbackActions,[{name:'Open batch',count:24,p95:4100,target:3000},{name:'Card auto-save',count:40,p95:900,target:3000}]);
 assert.deepEqual(h.rollbackErrors,{requests:100,errors:5});
 assert.ok(!JSON.stringify(h).match(/\/api|login|site/i));
});
const sha='a'.repeat(40);
const after=(actions,errors={requests:100,errors:0})=>({status:'ok',database:'connected',commit:sha,performance:{databasePool:{total:12,idle:11,waiting:0},
 rollbackReview:errors.errors>=5||actions.some(s=>s.count>=20&&s.p95>s.target),rollbackReasons:['as the server says'],rollbackActions:actions,rollbackErrors:errors}});
const save=(p95,count=80)=>({name:'Card auto-save',count,p95,target:3000});
test('after the swap only what the release made worse needs a review',()=>{
 // 16 Dec 2026: Card auto-save 3750 ms before and after the swap: slow already, not the release.
 let r=afterReview(after([save(3856)]),{actions:[save(3750)]});
 assert.equal(r.needed,false);
 assert.deepEqual(r.known,['Card auto-save: 95% within 3856 ms, target 3000 ms, before the release 3750 ms']);
 assert.equal(probeLine(after([save(3856)]),sha,r),'commit aaaaaaaa · status ok · database connected · pool 12 total, 11 idle, 0 waiting · review not needed · slow before the release too: '+r.known[0]);
 // Slower than before by more than 25% (at least 500 ms) is the release's.
 const limit=3750+Math.max(SLOWER_BY.ms,3750*SLOWER_BY.share);
 assert.equal(afterReview(after([save(limit)]),{actions:[save(3750)]}).needed,false);
 r=afterReview(after([save(limit+1)]),{actions:[save(3750)]});
 assert.equal(r.needed,true);
 assert.deepEqual(r.reasons,['Card auto-save: 95% within '+(limit+1)+' ms, target 3000 ms, before the release 3750 ms']);
 assert.equal(afterReview(after([save(3200)]),{actions:[save(3100)]}).needed,false);
 assert.equal(afterReview(after([save(3900)]),{actions:[save(3100)]}).needed,true);
 // Within the target before, or too few before to say: the target decides.
 assert.equal(afterReview(after([save(3300)]),{actions:[save(2800)]}).needed,true);
 assert.equal(afterReview(after([save(3300)]),{actions:[save(4000,10)]}).needed,true);
 assert.deepEqual(afterReview(after([save(3300)]),{actions:[]}).reasons,['Card auto-save: 95% within 3300 ms, target 3000 ms, not slow before the release']);
 // Server errors always need a review.
 r=afterReview(after([save(3800)],{requests:100,errors:5}),{actions:[save(3750)]});
 assert.equal(r.needed,true);
 assert.deepEqual(r.reasons,['5 of 100 requests failed with a server error in the last 5 minutes']);
 assert.equal(afterReview(after([save(3800)],{requests:1000,errors:5}),{actions:[save(3750)]}).needed,false);
 // No baseline, or an earlier version on either side: the target alone decides, as before.
 assert.deepEqual(afterReview(after([save(3800)]),null),{needed:true,reasons:['as the server says'],known:[]});
 assert.equal(afterReview(after([save(3800)]),{actions:null}).needed,true);
 const old={status:'ok',database:'connected',commit:sha,performance:{rollbackReview:true}};
 assert.deepEqual(afterReview(old,{actions:[save(3750)]}).reasons,['reason not reported']);
 assert.equal(afterReview({...old,performance:{rollbackReview:false}},null).needed,false);
});
test('the release log names each read',()=>{
 const h=after([save(3300)]);
 assert.doesNotMatch(probeLine(h,sha),/review/);
 assert.match(probeLine({...h,commit:'b'.repeat(40)},sha),/commit bbbbbbbb \(expected aaaaaaaa\)/);
 assert.match(probeLine({status:'ok',database:'connected',commit:sha,performance:{}},sha,{needed:true,reasons:['reason not reported'],known:[]}),/pool not reported · review needed: reason not reported$/);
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
import {baselineActions} from '../scripts/mis-release-guard.mjs';
test('the baseline is read from this version and from the version that gave only the reasons',()=>{
 const actions=[save(3750)];
 assert.equal(baselineActions({performance:{rollbackActions:actions}}),actions);
 assert.deepEqual(baselineActions({performance:{rollbackReview:false,rollbackReasons:[]}}),[]);
 assert.deepEqual(baselineActions({performance:{rollbackReview:true,rollbackReasons:['5 of 100 requests failed with a server error in the last 5 minutes','Card auto-save: 95% within 3750 ms, target 3000 ms (80 in the last 30 minutes)']}}),[{name:'Card auto-save',count:80,p95:3750,target:3000}]);
 assert.equal(baselineActions({performance:{rollbackReview:true}}),null);
 assert.equal(baselineActions(null),null);
});
