// Dashboard Sr 1 Speed report (owner, 12 Dec 2026): the five site actions every 2 hours, green / orange / red.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {SPEED_ACTIONS,addCall,emptyFigures,speedColour,blockRows,blockLabel,hourLabel,istHour,worstColour} from '../shared/speed-report.mjs';
import {SPEED_RULE} from '../server/services/speed-alarm.mjs';
import {createSpeedHistory} from '../server/services/speed-history.mjs';
import {createPerformanceMonitor} from '../server/services/performance-monitor.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';

const calls=(limitMs,list)=>list.reduce((f,ms)=>addCall(f,ms,limitMs),emptyFigures());

test('colours follow the speed rule, counted from every call',()=>{
 // 100 calls, 3 s limit.
 assert.equal(speedColour(calls(3000,Array(100).fill(1000))),'green');
 assert.equal(speedColour(calls(3000,[...Array(95).fill(2000),...Array(5).fill(9000)])),'green');   // 95 inside 80% = 2.4 s
 assert.equal(speedColour(calls(3000,[...Array(90).fill(2000),...Array(10).fill(2900)])),'orange'); // all inside 3 s, only 90 inside 2.4 s
 assert.equal(speedColour(calls(3000,[...Array(94).fill(1000),...Array(6).fill(3100)])),'red');     // 94 of 100 inside the limit
 assert.equal(speedColour(calls(3000,[1000,9000])),'few');
 assert.equal(speedColour(emptyFigures()),'none');
 assert.equal(worstColour(['green','few','orange']),'orange');
 assert.equal(worstColour(['green','red','orange']),'red');
 // The same five actions and limits as the speed rule alarm.
 assert.deepEqual(SPEED_ACTIONS.map(a=>[a.key,a.route,a.limitMs]),SPEED_RULE.map(r=>[r.key,r.route,r.limitMs]));
});

test('a block of 2 hours adds its two hours; India time',()=>{
 assert.deepEqual(istHour(Date.parse('2026-12-12T05:43:00Z')),{date:'2026-12-12',hour:11});
 assert.deepEqual(istHour(Date.parse('2026-12-11T18:31:00Z')),{date:'2026-12-12',hour:0});
 assert.equal(blockLabel(10),'10 AM–12 PM');
 assert.equal(blockLabel(22),'10 PM–12 AM');
 assert.deepEqual([0,1,11,12,13,17,23].map(hourLabel),['12 AM','1 AM','11 AM','12 PM','1 PM','5 PM','11 PM']);
 const hours={10:{'vlb-open':calls(3000,Array(6).fill(1500))},11:{'vlb-open':calls(3000,[1950]),'auto-save':calls(3000,[10000,5800,1000,1000,1000])},12:{'vlb-open':calls(3000,[9000])}};
 const b=blockRows(hours,10);
 const vlb=b.rows.find(r=>r.key==='vlb-open'),save=b.rows.find(r=>r.key==='auto-save');
 assert.equal(vlb.count,7);assert.equal(vlb.maxMs,1950);assert.equal(vlb.averageMs,Math.round((6*1500+1950)/7));assert.equal(vlb.colour,'green');
 assert.equal(save.colour,'red');assert.equal(b.colour,'red');assert.equal(b.calls,12);
 assert.equal(blockRows(hours,4).colour,'none');
});

test('every call is counted per hour, written every 5 minutes, added up across servers and read back with unwritten calls',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE app_settings(setting_key TEXT PRIMARY KEY,setting_value JSONB,updated_at TIMESTAMPTZ)');
 let tail=Promise.resolve();
 const pool={query:(q,a)=>db.query(q,a),connect:async()=>{const before=tail;let done;tail=new Promise(r=>done=r);await before;return {query:(q,a)=>db.query(q,a),release(){done();}};}};
 const clock={at:Date.parse('2026-12-12T05:10:00Z')}; // 10:40 IST
 const one=createSpeedHistory({pool,now:()=>clock.at}),two=createSpeedHistory({pool,now:()=>clock.at});
 // Through the performance monitor's hook, as on the server.
 const monitor=createPerformanceMonitor({onRequest:(route,ms,status)=>one.record(route,ms,status),now:()=>clock.at});
 const end=monitor.beginRequest('GET','/api/vlb-batches/abc-123');clock.at+=1200;end(200);
 one.record('GET /api/vlb-batches/:id',3400,200);
 one.record('GET /api/vlb-batches/:id',100,409);   // refused: not a speed figure
 one.record('GET /api/reports/:id',5000,200);      // not one of the five
 two.record('POST /api/scan-cards/:id/auto-save',800,200);
 two.record('GET /api/vlb-batches/:id',2000,200);
 assert.deepEqual((await one.day('2026-12-12'))[10]['vlb-open'],{count:2,totalMs:4600,maxMs:3400,within:1,fast:1});
 assert.equal(await one.flush(),2);assert.equal(await two.flush(),2);assert.equal(await one.flush(),0);
 const day=await two.day('2026-12-12');
 assert.deepEqual(day[10]['vlb-open'],{count:3,totalMs:6600,maxMs:3400,within:2,fast:2});
 assert.equal(day[10]['auto-save'].count,1);
 assert.deepEqual(await one.day('2026-12-11'),{});
 await assert.rejects(one.day('12-12-2026'),/YYYY-MM-DD/);
 // Kept 40 days: an older day is removed at the first write of a new day.
 await db.query(`INSERT INTO app_settings VALUES ('speed_history:2026-10-01','{"hours":{}}',NOW()),('speed_history:2026-11-20','{"hours":{}}',NOW())`);
 clock.at=Date.parse('2026-12-13T03:00:00Z');one.record('GET /api/scan-batches',500,200);await one.flush();
 const keys=(await db.query(`SELECT setting_key FROM app_settings ORDER BY 1`)).rows.map(r=>r.setting_key);
 assert.deepEqual(keys,['speed_history:2026-11-20','speed_history:2026-12-12','speed_history:2026-12-13']);
});

test('only an MIS administrator reads it; it sits first in Sr 1 and loads only with Sr 1',()=>{
 const admin={role:'super',permissions:{separateMisCredentials:true,misDesktopAccess:['Users & employees']}};
 const user={role:'super',permissions:{separateMisCredentials:true,misDesktopAccess:['Dashboard']}};
 const req={method:'GET',path:'/api/speed-report',originalUrl:'/api/speed-report?date=2026-12-12'};
 assert.equal(misRequestAllowed(admin,req),true);assert.equal(misRequestAllowed(user,req),false);
 const server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 assert.match(server,/app\.get\('\/api\/speed-report',requireSession,requireMisAdministrator,/);
 assert.match(server,/onRequest:isLiveSlot\(\)\?\(route,ms,status\)=>speedHistory\.record\(route,ms,status\):null/);
 const dashboard=readFileSync(new URL('../src/log-book-dashboard.jsx',import.meta.url),'utf8');
 assert.match(dashboard,/const SpeedReport=lazy\(\(\)=>import\('\.\/speed-report\.jsx'\)\)/);
 const sr1=dashboard.slice(dashboard.indexOf('id="lb-sr-1-recent"'),dashboard.indexOf('<RecentActivityPanel',dashboard.indexOf('id="lb-sr-1-recent"')));
 assert.match(sr1,/^id="lb-sr-1-recent" aria-labelledby="lb-sr-tab-1">\{isMisAdministrator\(session\)&&<Suspense /);
 assert.match(sr1,/<SpeedReport session=\{session\} fetcher=\{fetcher\}\/><\/Suspense>\}$/);
});
