// Owner, 3 Dec 2026: "fetch the data every day at 4 a.m. So whenever somebody logs in, so this data has to be pre-applied".
// The 04:00 IST run builds the log book pieces of the last 45 days (the default 11 days first, newest first), and a
// catch-up every 10 minutes keeps the default 11 days current during the day. One run for the whole database.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {reportPrebuild,nextNightlyDelay,PREBUILD_CLAIM_KEY} from '../server/services/report-prebuild.mjs';

const at=(date,hhmm)=>{const [h,m]=hhmm.split(':').map(Number);return Date.parse(date+'T00:00:00+05:30')+(h*60+m)*60000;};
const addDays=(date,n)=>new Date(Date.parse(date+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
const SITES=['Sasti OB','Gauri Pauni','Pauni II'];
const TODAY='2026-12-20',YESTERDAY='2026-12-19',FROM11='2026-12-09',KEEP_FROM='2026-11-05';

// Saved cards per site-day (their mark) and the stored pieces (their fingerprint), as the real store keeps them.
function fakeDatabase({from='2026-11-01',to=TODAY}={}){
 const db={cards:new Map(),pieces:new Map(),settings:new Map(),lockedBy:null,built:[],purged:[],keptPurged:[],connects:0,gate:null};
 for(let date=from;date<=to;date=addDays(date,1))for(const site of SITES)db.cards.set(site+'|'+date,'m1');
 db.pool={connect:async()=>{
  db.connects++;const client={released:false};
  client.release=()=>{client.released=true;};
  client.query=async(sql,params=[])=>{
   if(/pg_try_advisory_lock\(hashtext\('mis_report_pieces'\)\)/.test(sql)){
    if(db.lockedBy&&db.lockedBy!==client)return {rows:[{ok:false}]};db.lockedBy=client;return {rows:[{ok:true}]};}
   if(/pg_advisory_unlock\(hashtext\('mis_report_pieces'\)\)/.test(sql)){if(db.lockedBy===client)db.lockedBy=null;return {rows:[]};}
   if(/CREATE TABLE IF NOT EXISTS app_settings/.test(sql))return {rows:[]};
   if(/SELECT setting_value FROM app_settings WHERE setting_key=\$1/.test(sql)){
    const value=db.settings.get(params[0]);return {rows:value?[{setting_value:structuredClone(value)}]:[]};}
   if(/INSERT INTO app_settings/.test(sql)){db.settings.set(params[0],JSON.parse(params[1]));return {rows:[]};}
   if(/^DELETE FROM mis_report_kept WHERE book_date<\$1 OR built_at<\$2$/.test(sql)){db.keptPurged.push(params);return {rows:[],rowCount:0};}
   if(/^SELECT pg_total_relation_size\('mis_report_kept'\)::bigint AS bytes$/.test(sql))return {rows:[{bytes:'52428800'}]};
   throw new Error('Unexpected SQL in the fake database: '+sql);
  };
  return client;
 }};
 const within=(key,{from,to})=>{const date=key.slice(key.lastIndexOf('|')+1);return date>=from&&date<=to;};
 // Shuffled, as a real database may answer in any order.
 const shuffled=entries=>entries.sort(()=>Math.random()-0.5);
 db.store={
  signatures:async(_client,range)=>new Map(shuffled([...db.cards].filter(([key])=>within(key,range)&&key.slice(key.lastIndexOf('|')+1)>='2026-11-01'))
   .map(([key,mark])=>{const [site,date]=key.split('|');return [key,{site,date,fingerprint:'fp:'+mark}];})),
  fingerprints:async(_client,range)=>new Map(shuffled([...db.pieces].filter(([key])=>within(key,range)))),
  build:async(_client,days)=>{
   if(db.gate)await db.gate;
   if(db.onBuild)db.onBuild(days);
   for(const day of days){const key=day.site+'|'+day.date;db.pieces.set(key,'fp:'+db.cards.get(key));db.built.push(key);}
   return {written:days.length,bytes:days.length*100};
  },
  purge:async(_client,before)=>{let n=0;for(const key of [...db.pieces.keys()])if(key.slice(key.lastIndexOf('|')+1)<before){db.pieces.delete(key);n++;}db.purged.push(before);return n;},
 };
 return db;
}
const quiet={error(){},warn(){},info(){},log(){}};
function runner(db,options={}){
 const clock={now:options.now??at(TODAY,'04:00')};
 const primed=[];
 const run=reportPrebuild({pool:db.pool,store:db.store,now:()=>clock.now,log:quiet,runner:{prime:async range=>{primed.push(range);return {held:true};}},
  isLive:()=>true,env:{},batch:6,...options.overrides});
 return {run,clock,primed};
}
const dateOf=key=>key.slice(key.lastIndexOf('|')+1);
const keysOf=(from,to)=>{const out=[];for(let date=from;date<=to;date=addDays(date,1))for(const site of SITES)out.push(site+'|'+date);return out;};

test('at 03:59 IST the nightly does not start; at 04:00 it builds the default 11 days newest first, then the rest of 45 days',async()=>{
 const db=fakeDatabase();
 // The default 11 days are already current (the day-time catch-up kept them); the older days are missing.
 for(const key of keysOf(FROM11,YESTERDAY))db.pieces.set(key,'fp:m1');
 const {run,clock,primed}=runner(db,{now:at(TODAY,'03:59')});
 const early=await run.runOnce();
 assert.equal(early.mode,'catch-up');
 assert.deepEqual(db.built,[],'nothing to do before 04:00: the 11 days match, and the older days wait for the nightly');
 assert.equal(db.settings.has(PREBUILD_CLAIM_KEY),false,'no claim before 04:00');

 db.pieces.clear();
 clock.now=at(TODAY,'04:00');
 const night=await run.runOnce();
 assert.equal(night.mode,'nightly');
 const first=db.built.slice(0,33),rest=db.built.slice(33);
 assert.deepEqual(new Set(first),new Set(keysOf(FROM11,YESTERDAY)),'the default 11 days first');
 assert.deepEqual(new Set(rest),new Set(keysOf(KEEP_FROM,addDays(FROM11,-1))),'then the rest of the 45 days');
 for(const part of [first,rest])for(let i=1;i<part.length;i++)assert.ok(dateOf(part[i-1])>=dateOf(part[i]),'newest day first');
 assert.equal(db.built.length,45*3,'yesterday back to 45 days, every site, nothing of today, nothing twice');
 assert.ok(!db.built.some(key=>dateOf(key)===TODAY||dateOf(key)<KEEP_FROM));
 const claim=db.settings.get(PREBUILD_CLAIM_KEY);
 assert.equal(claim.date,TODAY);assert.equal(claim.built,135);assert.equal(claim.failed,0);assert.equal(claim.bytes,13500);
 assert.ok(claim.startedAt&&claim.doneAt,'the claim says when the run started and ended');
 assert.deepEqual(primed,[{from:FROM11,to:YESTERDAY}],'the Trip Timing reading of the 11 days is read once they are built');
 assert.equal(db.lockedBy,null,'the lock is given back');
});

test('a second server at 04:00 skips while the first runs, and does not run the nightly again once it is done',async()=>{
 const db=fakeDatabase();
 let open;db.gate=new Promise(resolve=>{open=resolve;});
 const a=runner(db),b=runner(db);
 const first=a.run.runOnce();
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(await b.run.runOnce(),{skipped:'another instance'});
 db.gate=null;open();
 assert.equal((await first).mode,'nightly');
 b.clock.now=at(TODAY,'04:10');
 const again=await b.run.runOnce();
 assert.equal(again.mode,'catch-up','the claim for today is done: only the catch-up runs');
 assert.equal(db.built.length,135,'nothing built twice');
});

test('a restart at 04:20 continues the nightly with what is missing and does not rebuild what matches',async()=>{
 const db=fakeDatabase();
 db.settings.set(PREBUILD_CLAIM_KEY,{date:TODAY,startedAt:new Date(at(TODAY,'04:00')).toISOString(),doneAt:null,built:60,failed:0,bytes:6000});
 const done=[...keysOf('2026-11-25',YESTERDAY)];
 for(const key of done)db.pieces.set(key,'fp:m1');
 db.cards.set('Sasti OB|2026-12-15','m2');
 const {run}=runner(db,{now:at(TODAY,'04:20')});
 const result=await run.runOnce();
 assert.equal(result.mode,'nightly');
 assert.deepEqual(db.built[0],'Sasti OB|2026-12-15','the changed day of the 11 days first');
 assert.deepEqual(new Set(db.built.slice(1)),new Set(keysOf(KEEP_FROM,'2026-11-24')),'then only the missing days');
 const claim=db.settings.get(PREBUILD_CLAIM_KEY);
 assert.equal(claim.startedAt,new Date(at(TODAY,'04:00')).toISOString(),'the run keeps its start');
 assert.equal(claim.built,60+db.built.length);assert.ok(claim.doneAt);
});

test('the nightly stops at 07:00 IST and the day-time catch-up does not build the older days',async()=>{
 const db=fakeDatabase();
 const {run,clock}=runner(db,{now:at(TODAY,'06:40')});
 // Each piece batch takes ten minutes here.
 db.onBuild=()=>{clock.now+=10*60000;};
 const result=await run.runOnce();
 assert.equal(result.mode,'nightly');assert.equal(result.stopped,true);
 assert.equal(db.built.length,12,'two batches of six before 07:00');
 const claim=db.settings.get(PREBUILD_CLAIM_KEY);
 assert.equal(claim.doneAt,null);assert.ok(claim.stoppedAt,'the claim says it stopped');
 db.onBuild=null;
 clock.now=at(TODAY,'07:10');
 const later=await run.runOnce();
 assert.equal(later.mode,'catch-up');
 assert.ok(db.built.slice(12).every(key=>dateOf(key)>=FROM11),'the catch-up keeps to the default 11 days');
 assert.equal(db.built.length,12+21,'the rest of the 11 days, at most 40 a pass');
});

test('the catch-up at 10:10 rebuilds only changed days of the 11 days, newest first, at most perPass a pass',async()=>{
 const db=fakeDatabase();
 for(const key of keysOf(KEEP_FROM,YESTERDAY))db.pieces.set(key,'fp:m1');
 db.settings.set(PREBUILD_CLAIM_KEY,{date:TODAY,startedAt:'x',doneAt:'y',built:135,failed:0,bytes:1});
 for(const key of ['Sasti OB|2026-12-10','Gauri Pauni|2026-12-18','Pauni II|2026-12-12','Sasti OB|2026-11-20'])db.cards.set(key,'m2');
 const {run,primed}=runner(db,{now:at(TODAY,'10:10'),overrides:{perPass:2}});
 const first=await run.runOnce();
 assert.equal(first.mode,'catch-up');
 assert.deepEqual(db.built,['Gauri Pauni|2026-12-18','Pauni II|2026-12-12']);
 await run.runOnce();
 assert.deepEqual(db.built.slice(2),['Sasti OB|2026-12-10'],'the older changed day waits for the next nightly');
 assert.deepEqual(primed,[],'the catch-up stores pieces; it does not read the reading');
 assert.equal(db.settings.get(PREBUILD_CLAIM_KEY).built,135,'the night\'s claim is left as it was');
});

test('the catch-up waits while the report lane is busy; the nightly does not',async()=>{
 const db=fakeDatabase();
 const {run,clock}=runner(db,{now:at(TODAY,'11:00'),overrides:{busy:()=>true}});
 assert.deepEqual(await run.runOnce(),{skipped:'report lane busy'});
 assert.equal(db.connects,0);
 clock.now=at(TODAY,'04:05');
 assert.equal((await run.runOnce()).mode,'nightly');
});

test('pieces older than 45 days are removed by the nightly',async()=>{
 const db=fakeDatabase();
 for(const key of keysOf('2026-11-01','2026-11-06'))db.pieces.set(key,'fp:m1');
 const {run}=runner(db);
 await run.runOnce();
 assert.deepEqual(db.purged,[KEEP_FROM]);
 assert.ok(![...db.pieces.keys()].some(key=>dateOf(key)<KEEP_FROM));
});

test('REPORT_PREBUILD=0 does nothing, and nothing runs on the staging slot',async()=>{
 const db=fakeDatabase();
 const off=runner(db,{overrides:{env:{REPORT_PREBUILD:'0'}}});
 assert.deepEqual(await off.run.runOnce(),{skipped:'off'});
 assert.equal(off.run.start(),false);
 const staging=runner(db,{overrides:{isLive:()=>false}});
 assert.deepEqual(await staging.run.runOnce(),{skipped:'not live'});
 assert.equal(staging.run.start(),false);
 assert.equal(db.connects,0);assert.deepEqual(db.built,[]);
});

test('a failed batch is counted and the run goes on',async()=>{
 const db=fakeDatabase();
 const build=db.store.build;let calls=0;
 db.store.build=async(client,days)=>{if(++calls===2)throw new Error('statement timeout');return build(client,days);};
 const {run}=runner(db);
 const result=await run.runOnce();
 assert.equal(result.failed,6);assert.equal(db.built.length,135-6);
 const claim=db.settings.get(PREBUILD_CLAIM_KEY);
 assert.equal(claim.failed,6);assert.ok(claim.doneAt);
 assert.equal(run.stats().lastRun.failed,6);
});

// Stage 2 (4 Dec 2026): after the default 11 days the nightly warms OT, Shift-wise and the attendance register of every site
// list in use (server/services/report-scopes.mjs), then the month, then the HR feed; and removes kept pieces past 45 days.
const HOUR=3600000;
function warmFakes({lists=[{sites:null},{sites:['sasti ob']}],onRead=()=>{}}={}){
 const reads=[],asked=[],pruned=[];
 const read=family=>async task=>{reads.push({family,...task});onRead(family,task);};
 return {reads,asked,pruned,scopes:{list:async(options={})=>{asked.push(options.sinceMs??'14 days');return lists;},prune:async()=>{pruned.push(true);return 0;}},
  warmReads:{ot:read('ot'),shiftWise:read('shift-wise'),register:read('register'),hrFeed:read('hr-feed')}};
}
test('the nightly warms every site list in use after the default 11 days and before the older days, and keeps the counts',async()=>{
 const db=fakeDatabase(),order=[];
 db.onBuild=days=>order.push('build '+days[0].date);
 const fakes=warmFakes({onRead:family=>order.push('warm '+family)});
 const keptStats=[{family:'ot',written:2,failed:0}];
 const mastersStats={marks:4,sameKey:3,reads:1,lastChange:{at:'2026-12-04T10:00:00.000Z',lists:['Employee master']}};
 const {run,clock}=runner(db,{overrides:{scopes:fakes.scopes,warmReads:fakes.warmReads,kept:{stats:()=>keptStats,masters:()=>mastersStats}}});
 const night=await run.runOnce();
 assert.equal(night.mode,'nightly');
 assert.deepEqual(run.stats().kept,keptStats,'/api/health shows the kept pieces of each store');
 assert.deepEqual(run.stats().masters,mastersStats,'and how often the master lists moved without a field the reports read');
 assert.equal(db.settings.get(PREBUILD_CLAIM_KEY).keptMegabytes,50,'and the size of their table, measured each night');
 const firstWarm=order.findIndex(step=>step.startsWith('warm')),lastWarm=order.findLastIndex(step=>step.startsWith('warm'));
 assert.ok(order.slice(0,firstWarm).every(step=>step.slice(6)>=FROM11),'the default 11 days are built first');
 assert.ok(order.slice(lastWarm+1).length>0&&order.slice(lastWarm+1).every(step=>step.startsWith('build ')&&step.slice(6)<FROM11),'the older days after the warm');
 assert.deepEqual(fakes.asked,['14 days'],'the site lists seen in the last 14 days');
 const dashboard={from:FROM11,to:YESTERDAY},month={from:'2026-12-01',to:YESTERDAY};
 assert.deepEqual(fakes.reads,[{family:'ot',sites:null,...dashboard},{family:'shift-wise',sites:null,...dashboard},{family:'register',sites:null,...dashboard},
  {family:'ot',sites:['sasti ob'],...dashboard},{family:'shift-wise',sites:['sasti ob'],...dashboard},{family:'register',sites:['sasti ob'],...dashboard},
  {family:'register',sites:null,...month},{family:'register',sites:['sasti ob'],...month},{family:'hr-feed',sites:null,...month}]);
 const claim=db.settings.get(PREBUILD_CLAIM_KEY);
 assert.deepEqual(Object.fromEntries(Object.entries(claim.warm).map(([family,c])=>[family,[c.done,c.failed]])),{ot:[2,0],'shift-wise':[2,0],register:[2,0],'register-month':[2,0],'hr-feed':[1,0]});
 assert.ok(claim.doneAt);assert.equal(run.stats().warm.mode,'nightly');
 assert.deepEqual(db.keptPurged,[[KEEP_FROM,new Date(at(TODAY,'04:00')-14*86400000).toISOString()]],'kept pieces older than 45 days, or not built again for 14 days, are removed');assert.equal(fakes.pruned.length,1,'site lists not seen for 14 days are dropped');
 // The catch-up within the hour after the warm does not warm again; at 05:05 it warms the dashboard dates of the last day's lists.
 clock.now=at(TODAY,'04:30');await run.runOnce();assert.equal(fakes.reads.length,9);
 clock.now=at(TODAY,'05:05');const day=await run.runOnce();
 assert.equal(day.mode,'catch-up');assert.deepEqual(fakes.reads.slice(9).map(r=>r.family),['ot','shift-wise','register','ot','shift-wise','register']);
 assert.deepEqual(fakes.asked.slice(1),[24*HOUR],'the day-time warm takes the site lists seen in the last day');
});

test('the warm stops at 07:00 IST with the nightly, and a failed warm read is counted while the rest go on',async()=>{
 const db=fakeDatabase();
 for(const key of keysOf(KEEP_FROM,YESTERDAY))db.pieces.set(key,'fp:m1');
 let clockRef;
 const fakes=warmFakes({onRead:family=>{clockRef.now+=6*60000;if(family==='ot')throw new Error('too large');}});
 const {run,clock}=runner(db,{now:at(TODAY,'06:50'),overrides:{scopes:fakes.scopes,warmReads:fakes.warmReads}});
 clockRef=clock;
 const result=await run.runOnce();
 assert.equal(result.mode,'nightly');assert.equal(result.stopped,true);
 assert.deepEqual(fakes.reads.map(r=>r.family),['ot','shift-wise'],'06:50 and 06:56 start; nothing starts at 07:02');
 const claim=db.settings.get(PREBUILD_CLAIM_KEY);
 assert.equal(claim.doneAt,null);assert.ok(claim.stoppedAt);
 assert.deepEqual(claim.warm.ot,{done:0,failed:1,ms:6*60000});assert.equal(claim.warm['shift-wise'].done,1);
});

test('the day-time warm runs right after each clock hour, so the 06:00 end of Shift C is warmed at once',async()=>{
 const db=fakeDatabase();
 for(const key of keysOf(KEEP_FROM,YESTERDAY))db.pieces.set(key,'fp:m1');
 db.settings.set(PREBUILD_CLAIM_KEY,{date:TODAY,startedAt:'x',doneAt:'y',built:0,failed:0,bytes:0});
 const fakes=warmFakes({lists:[{sites:['sasti ob']}]});
 const {run,clock}=runner(db,{now:at(TODAY,'05:50'),overrides:{scopes:fakes.scopes,warmReads:fakes.warmReads}});
 assert.equal((await run.runOnce()).warm.ran,3);
 clock.now=at(TODAY,'06:03');assert.equal((await run.runOnce()).warm?.ran,3,'a new hour: warmed again 13 minutes later');
 clock.now=at(TODAY,'06:40');assert.equal((await run.runOnce()).warm,undefined,'not again within the hour');
 assert.equal(fakes.reads.length,6);
});

test('the day-time warm runs once an hour, only while nobody waits in the report lane, with the dashboard dates only',async()=>{
 const db=fakeDatabase();
 for(const key of keysOf(KEEP_FROM,YESTERDAY))db.pieces.set(key,'fp:m1');
 db.settings.set(PREBUILD_CLAIM_KEY,{date:TODAY,startedAt:'x',doneAt:'y',built:0,failed:0,bytes:0});
 let busy=false;
 const fakes=warmFakes({lists:[{sites:['sasti ob']}],onRead:family=>{if(family==='ot'&&clock.now>=at(TODAY,'12:00')&&clock.now<at(TODAY,'12:30'))busy=true;}});
 const {run,clock}=runner(db,{now:at(TODAY,'10:00'),overrides:{scopes:fakes.scopes,warmReads:fakes.warmReads,busy:()=>busy}});
 assert.equal((await run.runOnce()).warm.ran,3);
 assert.deepEqual(fakes.reads.map(r=>[r.family,r.from,r.to]),[['ot',FROM11,YESTERDAY],['shift-wise',FROM11,YESTERDAY],['register',FROM11,YESTERDAY]]);
 clock.now=at(TODAY,'10:50');assert.equal((await run.runOnce()).warm,undefined,'not again within the hour');
 clock.now=at(TODAY,'11:00');busy=true;assert.deepEqual(await run.runOnce(),{skipped:'report lane busy'});
 busy=false;clock.now=at(TODAY,'11:10');assert.equal((await run.runOnce()).warm.ran,3);
 // Someone opens a report while the warm runs: it stops before the next read.
 clock.now=at(TODAY,'12:20');const cut=await run.runOnce();
 assert.equal(cut.warm.ran,1);assert.equal(cut.warm.stopped,true);
 assert.equal(fakes.reads.length,7);
 // The cut warm does not wait the hour: the next idle catch-up carries it on with the reads not made this hour.
 busy=false;clock.now=at(TODAY,'12:30');const carried=await run.runOnce();
 assert.equal(carried.warm.ran,2,'carried on at the next idle catch-up');
 assert.deepEqual(fakes.reads.slice(7).map(r=>r.family),['shift-wise','register'],'the OT read made at 12:20 is not made again');
 clock.now=at(TODAY,'12:40');assert.equal((await run.runOnce()).warm,undefined,'then not again within the hour');
 clock.now=at(TODAY,'13:01');assert.equal((await run.runOnce()).warm.ran,3,'the next hour makes every read again');
 assert.equal(fakes.reads.length,12);
});

test('the next 04:00 IST is worked out on the Indian clock',()=>{
 assert.equal(nextNightlyDelay(at(TODAY,'03:59'),240),60000+5000);
 assert.equal(nextNightlyDelay(at(TODAY,'04:00'),240),24*3600000+5000);
 assert.equal(nextNightlyDelay(at(TODAY,'23:00'),240),5*3600000+5000);
});

test('the server starts the run on the live slot and /api/health shows performance.prebuild',()=>{
 const server=fs.readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 assert.match(server,/if\(reportPrebuildEnabled\(\)&&isLiveSlot\(\)\)logBooks\.reportPrebuild\.start\(\);/);
 assert.match(server,/performance:\{[^\n]*prebuild:prebuildStats\(\)/);
 const books=fs.readFileSync(new URL('../server/routes/log-book.mjs',import.meta.url),'utf8');
 assert.match(books,/const reportPrebuildRun=reportPrebuild\(\{pool,ensure,runner:timingSteps,busy:\(\)=>\{const s=lane\.stats\?\.\(\);return Boolean\(s&&\(s\.waiting>0\|\|s\.active>=s\.slots\)\);\},scopes:reportScopes,warmReads:otWarmReads\(manpowerReports\.warm,otSteps\),kept:manpowerReports\.kept\}\);/);
 // Stage 2: the Manpower reads note their site lists in the same list the run warms.
 assert.match(books,/const reportScopes=createReportScopes\(\{pool\}\);/);
 assert.match(books,/registerManpowerReports\(app,\{[^\n]*scopes:reportScopes[^\n]*\}\);/);
});
