import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createReportLane} from '../server/services/report-lane.mjs';
import {scanReadSlots} from '../server/routes/bulk-card-scanning.mjs';
import {createEntryReadSteps} from '../server/services/entry-read-steps.mjs';
import {SCAN_ENTRY_OPEN_TRIES,shouldRetryEntryOpen,scanEntryOpenRetryNotice,scanEntryOpenError} from '../shared/scan-progress-poll.mjs';

// 24 Dec 2026, Gauri Pauni OB 2nd (170 scan cards in six entries): "The scan entry is taking longer than usual to
// open because the server is busy." Live /api/health that hour: entry reads waited up to 82 s for one of 4 slots
// while 17 of the 29 database connections were idle; once started, the same reads took 1 to 2 s.

const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};};
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('entry read slots follow the size of the connection pool',()=>{
 assert.equal(scanReadSlots({}),4,'a pool of 10 keeps the 4 slots it had');
 assert.equal(scanReadSlots({},10),4);
 assert.equal(scanReadSlots({},29),9);
 assert.equal(scanReadSlots({MIS_DATABASE_POOL_MAX:'30'}),10);
 assert.equal(scanReadSlots({},50),12,'never more than 12');
 assert.equal(scanReadSlots({},4),4);
 assert.equal(scanReadSlots({MIS_SCAN_READ_SLOTS:'2'},29),2,'the setting still decides');
});

test('an entry a person opened starts before the waiting background refreshes',async()=>{
 const lane=createReportLane({slots:1,cacheMs:0});const order=[],gate=deferred();
 const running=lane.run({},async()=>{await gate.promise;order.push('running');});
 const jobs=[
  lane.run({},async()=>{order.push('refresh 1');}),
  lane.run({},async()=>{order.push('refresh 2');}),
  lane.run({},async()=>{order.push('open');},{priority:true}),
  lane.run({},async()=>{order.push('open 2');},{priority:true}),
 ];
 await tick();assert.equal(lane.stats().waiting,4);
 gate.resolve();await Promise.all([running,...jobs]);
 assert.deepEqual(order,['running','open','open 2','refresh 1','refresh 2']);
 assert.deepEqual({active:lane.stats().active,waiting:lane.stats().waiting,served:lane.stats().served},{active:0,waiting:0,served:5});
});

test('a refresh that has waited long enough is not passed again',async()=>{
 let time=0;const lane=createReportLane({slots:1,cacheMs:0,priorityYieldMs:30000,now:()=>time});const order=[],gate=deferred();
 const running=lane.run({},async()=>{await gate.promise;});
 const refresh=lane.run({},async()=>{order.push('refresh');});
 await tick();time=31000;
 const open=lane.run({},async()=>{order.push('open');},{priority:true});
 await tick();gate.resolve();await Promise.all([running,refresh,open]);
 assert.deepEqual(order,['refresh','open']);
});

test('without priority the lane keeps arrival order, and a waiter that leaves frees its place',async()=>{
 const lane=createReportLane({slots:1,cacheMs:0});const order=[],gate=deferred(),left=new AbortController();
 const running=lane.run({},async()=>{await gate.promise;});
 const gone=lane.run({},async()=>{order.push('gone');},{signal:left.signal,priority:true}).catch(error=>error);
 const jobs=['a','b'].map(name=>lane.run({},async()=>{order.push(name);}));
 await tick();left.abort();gate.resolve();await Promise.all([running,gone,...jobs]);
 assert.deepEqual(order,['a','b']);assert.equal(lane.stats().active,0);
});

test('the route gives an open its priority and still measures a read the browser gave up on',()=>{
 const route=readFileSync(new URL('../server/routes/bulk-card-scanning.mjs',import.meta.url),'utf8');
 assert.match(route,/\{signal:controller\.signal,priority:req\.query\.open==='1'\}/);
 assert.match(route,/if\(controller\.signal\.aborted\)\{lap\.done\(\{cards:rows\.length,partial:Boolean\(only\),aborted:true\}\);return;\}/);
 let now=0;const steps=createEntryReadSteps({warmupMs:0,clock:()=>now}),lap=steps.start();
 now=95000;lap('card-fill');lap.done({cards:40,partial:false,aborted:true});
 assert.deepEqual(steps.stats().slowest[0],{totalMs:95000,cards:40,partial:false,aborted:true,steps:{'card-fill':95000}});
});

test('an open that times out is tried again by itself before any red line',()=>{
 const timeout=new DOMException('signal timed out','TimeoutError');
 assert.equal(SCAN_ENTRY_OPEN_TRIES,3);
 assert.equal(shouldRetryEntryOpen(timeout,1),true);
 assert.equal(shouldRetryEntryOpen(timeout,2),true);
 assert.equal(shouldRetryEntryOpen(timeout,3),false,'the third failure is shown');
 assert.equal(shouldRetryEntryOpen(Error('This scan entry belongs to a different log book.'),1),false,'a real refusal is shown at once');
 assert.match(scanEntryOpenRetryNotice(1),/still opening \(try 2 of 3\)\. Nothing was lost/);
 assert.match(scanEntryOpenError(timeout),/Click the entry again/);
 const page=readFileSync(new URL('../src/bulk-card-scanning.jsx',import.meta.url),'utf8');
 assert.match(page,/const openEntry=async\(id,signal\)=>\{for\(let attempt=1;;attempt\+\+\)try\{return await load\(id,true,false,signal\)\}catch\(e\)\{if\(signal\?\.aborted\|\|activeRef\.current!==id\|\|!shouldRetryEntryOpen\(e,attempt\)\)throw e;setNotice\(scanEntryOpenRetryNotice\(attempt\)\)\}\}/);
 assert.equal(page.split('openEntry(').length-1,2,'the click and the address both open through it');
 assert.doesNotMatch(page,/await load\(id,true,false,open\.controller\.signal\)/);
 assert.match(page,/\(fresh\?'\?open=1':afterSave\?/,'the open tells the server a person is waiting');
});

// 24 Dec 2026, after the queue fix went live: the entry reads no longer waited, and the timings showed the read itself
// spending 60 to 112 s in opening-meter-lookup, one question that asked for each vehicle's latest earlier date again
// for every saved card of those vehicles.
test('the earlier meter readings of an entry are read in one pass and equal the per-vehicle reads',{timeout:120000},async t=>{
 const {PGlite}=await import('@electric-sql/pglite');
 const {readVlbOpeningMeterRows,preloadVlbOpeningMeterRows}=await import('../server/rules/vlb-scan-opening-meters.mjs');
 const source=readFileSync(new URL('../server/rules/vlb-scan-opening-meters.mjs',import.meta.url),'utf8');
 const preload=source.slice(source.indexOf('export async function preloadVlbOpeningMeterRows'),source.indexOf('export async function fillVlbScanOpeningMeters'));
 assert.match(preload,/WITH earlier AS \(/);
 assert.doesNotMatch(preload,/p\.asset_id=l\.asset_id/,'the earlier date is never asked again for each saved card');
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE mis_log_books(id serial PRIMARY KEY,book_type text,book_date date,asset_id bigint,site text,data jsonb,deleted_at timestamptz)');
 // Made-up cards: 12 machines over 20 days, VLB and LMV mixed, three sites, gaps, some deleted, equipment cards beside them.
 let seed=7;const random=()=>(seed=(seed*1103515245+12345)%2147483648)/2147483648;
 const values=[];
 for(let asset=1;asset<=12;asset++)for(let day=1;day<=20;day++)for(let shift=1;shift<=3;shift++){
  if(random()<0.35)continue;
  const kind=asset>10?'equipment':random()<0.2?'lmv':'vehicle',site=['Sasti','Majri','Other'][Math.floor(random()*3)],deleted=random()<0.1;
  values.push(`('${kind}','2026-12-${String(day).padStart(2,'0')}',${asset},'${site}','${JSON.stringify({bookShiftCode:'S'+shift,closingKmr:asset*1000+day*10+shift,closingHmr:asset*100+day,trips:[{loadingTime:'08:0'+shift}]})}',${deleted?'NOW()':'NULL'})`);
 }
 await db.exec('INSERT INTO mis_log_books(book_type,book_date,asset_id,site,data,deleted_at) VALUES'+values.join(','));
 const assets=Array.from({length:14},(_,i)=>String(i+1));let compared=0,withRows=0;
 for(const date of ['2026-12-01','2026-12-02','2026-12-11','2026-12-20','2026-12-25'])for(const sites of [null,['Sasti'],['Sasti','Majri'],['Nowhere']]){
  const loaded=await preloadVlbOpeningMeterRows(db,assets,date,sites);
  assert.deepEqual([...loaded.keys()],assets);
  for(const asset of assets){
   const one=await readVlbOpeningMeterRows(db,asset,date,sites);
   assert.deepEqual(loaded.get(asset),one,`vehicle ${asset} on ${date}, sites ${sites}`);
   compared++;if(one.length)withRows++;
  }
 }
 assert.equal(compared,280);assert.ok(withRows>100,'the made-up cards give rows to compare: '+withRows);
});
