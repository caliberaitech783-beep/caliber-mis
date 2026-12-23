// Speed rule alarm: Telegram when one of the five daily actions stays above its limit (95 of 100).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createPerformanceMonitor} from '../server/services/performance-monitor.mjs';
import {SPEED_RULE,SPEED_CHECK_MS,SPEED_QUIET_MS,SPEED_WARMUP_MS,createSpeedAlarm,speedRuleFigures,speedAlarmMessage,speedAlarmEnabled} from '../server/services/speed-alarm.mjs';

const MIN=60000;
function setup(){
 let clock=1_800_000_000_000;const start=clock;
 const monitor=createPerformanceMonitor({now:()=>clock});
 // One finished request of `ms` on a real path, measured by the monitor itself.
 const hit=(method,path,ms)=>{const finish=monitor.beginRequest(method,path);clock+=ms;finish(200);};
 const sent=[];
 const alarm=createSpeedAlarm({monitor,now:()=>clock,startedAt:start,recipients:async()=>['owner','manager'],
  telegram:{send:async(person,message,key,options)=>{sent.push({person,message,key,options});return true;}}});
 return {monitor,hit,sent,alarm,advance:ms=>{clock+=ms;},now:()=>clock};
}
const ID='3f2b8c1e-9a4d-4e7b-8c21-5d6e7f809a1b';
const PATHS={'scan-open':['GET','/api/scan-batches/'+ID],'scan-list':['GET','/api/scan-batches'],'vlb-open':['GET','/api/vlb-batches/'+ID],'auto-save':['POST','/api/scan-cards/'+ID+'/auto-save'],close:['POST','/api/vlb-batches/'+ID+'/close']};

test('the five actions and their limits are the ones the owner approved',()=>{
 assert.deepEqual(SPEED_RULE.map(r=>[r.key,r.limitMs]),[['scan-open',3000],['scan-list',2000],['vlb-open',3000],['auto-save',3000],['close',10000]]);
});

test('each action is read from the real path the screens call',()=>{
 const {monitor,hit,now}=setup();
 for(const [method,path] of Object.values(PATHS))for(let i=0;i<25;i++)hit(method,path,100);
 const figures=speedRuleFigures(monitor,now());
 assert.deepEqual(figures.map(f=>[f.key,f.count,f.enough,f.over]),SPEED_RULE.map(r=>[r.key,25,true,false]));
});

test('95 of 100: a few very slow ones do not break the rule, more than 5 in 100 do',()=>{
 let s=setup();
 for(let i=0;i<96;i++)s.hit('GET','/api/scan-batches',300);
 for(let i=0;i<4;i++)s.hit('GET','/api/scan-batches',20000);
 let list=speedRuleFigures(s.monitor,s.now()).find(f=>f.key==='scan-list');
 assert.equal(list.over,false);assert.equal(list.p95Ms,300);assert.equal(list.maxMs,20000);
 s=setup();
 for(let i=0;i<90;i++)s.hit('GET','/api/scan-batches',300);
 for(let i=0;i<10;i++)s.hit('GET','/api/scan-batches',2500);
 list=speedRuleFigures(s.monitor,s.now()).find(f=>f.key==='scan-list');
 assert.equal(list.over,true);assert.equal(list.p95Ms,2500);
});

test('one slow check is not an alarm; staying slow is; then at most one message an hour',async()=>{
 const {hit,sent,alarm,advance}=setup();
 const slow=()=>{for(let i=0;i<25;i++)hit('POST',PATHS['auto-save'][1],4000);};
 slow();assert.deepEqual(await alarm.tick(),{warmingUp:true},'the first minutes after a restart are not judged');
 advance(SPEED_WARMUP_MS);
 slow();let r=await alarm.tick();assert.equal(r.sent,0,'first slow check');
 advance(SPEED_CHECK_MS);slow();r=await alarm.tick();
 assert.deepEqual(r.alarm,['auto-save']);assert.equal(r.sent,2);assert.equal(sent.length,2);
 assert.match(sent[0].message,/SPEED RULE BROKEN/);assert.match(sent[0].message,/Card auto-save<\/b>: 95 of 100 took up to <b>4\.0 s<\/b> \(limit 3\.0 s\)/);
 assert.match(sent[0].key,/^speed-alarm:auto-save:\d+:owner$/);assert.equal(sent[0].options.html,true);
 for(let i=0;i<5;i++){advance(SPEED_CHECK_MS);slow();r=await alarm.tick();assert.equal(r.sent,0,'quiet inside the hour');}
 advance(SPEED_QUIET_MS);slow();r=await alarm.tick();assert.equal(r.sent,2,'still slow an hour later: one more message');
});

test('back inside the limit resets it; too few requests neither raises nor clears',async()=>{
 const {hit,sent,alarm,advance}=setup();advance(SPEED_WARMUP_MS);
 const run=(ms,n=25)=>{for(let i=0;i<n;i++)hit('GET',PATHS['vlb-open'][1],ms);};
 run(5000);await alarm.tick();
 advance(31*MIN);run(200);await alarm.tick();          // a good check in between
 advance(31*MIN);run(5000);assert.equal((await alarm.tick()).sent,0,'slow again counts from one');
 advance(31*MIN);run(5000,3);assert.equal((await alarm.tick()).sent,0,'3 requests are too few to judge');
 advance(31*MIN);run(5000);assert.equal((await alarm.tick()).sent,2,'the second full slow check alarms');
 assert.equal(sent.length,2);
});

test('close needs only 5 in the window, and the message lists the other actions',async()=>{
 const {hit,sent,alarm,advance}=setup();advance(SPEED_WARMUP_MS);
 for(let round=0;round<2;round++){for(let i=0;i<6;i++)hit('POST',PATHS.close[1],15000);for(let i=0;i<30;i++)hit('GET','/api/scan-batches',200);await alarm.tick();advance(SPEED_CHECK_MS);}
 assert.equal(sent.length,2);
 assert.match(sent[0].message,/Close batch<\/b>: 95 of 100 took up to <b>15\.0 s<\/b> \(limit 10\.0 s\)/);
 assert.match(sent[0].message,/🟢 Scan batch list: 0\.2 s \(limit 2\.0 s\)/);
 assert.match(sent[0].message,/⚪ Open scan batch: too few to judge \(0\)/);
});

test('a Telegram failure does not stop the check, and the status page sends nothing',async()=>{
 const s=setup();
 const alarm=createSpeedAlarm({monitor:s.monitor,now:s.now,startedAt:s.now()-SPEED_WARMUP_MS,recipients:async()=>['owner'],telegram:{send:async()=>{throw new Error('down');}},log:{error(){}}});
 for(let round=0;round<2;round++){for(let i=0;i<25;i++)s.hit('GET','/api/scan-batches',9000);var r=await alarm.tick();s.advance(SPEED_CHECK_MS);}
 assert.deepEqual(r.alarm,['scan-list']);assert.equal(r.sent,0);
 const status=alarm.status();assert.equal(status.windowMinutes,30);assert.equal(status.figures.length,5);
 assert.equal(speedAlarmMessage([],status.figures).includes('Other actions:'),true);
});

test('the alarm is stopped unless switched on, and the server starts it on the live slot only',()=>{
 assert.equal(speedAlarmEnabled({}),false);assert.equal(speedAlarmEnabled({MIS_SPEED_ALARM:'off'}),false);assert.equal(speedAlarmEnabled({MIS_SPEED_ALARM:'on'}),true);
 const server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 assert.match(server,/if\(speedAlarmEnabled\(\)&&isLiveSlot\(\)\)scheduleBackgroundStart\(\(\)=>speedAlarm\.start\(\),110000\);/);
 assert.match(server,/createSpeedAlarm\(\{monitor:performanceMonitor,telegram:telegramOutboxSender\(pool,/);
 assert.match(server,/speedRule:speedAlarm\.status\(\)/);
});
