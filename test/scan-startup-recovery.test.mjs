import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {scanReadWithRetry} from '../src/scan-read-retry.mjs';

test('an entry read waits through database initialization and returns its actual cards',async()=>{
 let calls=0;const delays=[];const cards={cards:[{id:'kept-card',revision:7}]};
 const result=await scanReadWithRetry(async()=>{
  if(++calls<4)throw Object.assign(Error('Database security is initializing'),{status:503});
  return cards;
 },{sleep:async ms=>delays.push(ms)});
 assert.equal(result,cards);assert.equal(calls,4);assert.deepEqual(delays,[1000,2000,3000]);
});

test('retry is bounded and never replays saves or hides authorization and validation errors',async()=>{
 for(const [method,status] of [['POST',503],['PUT',503],['DELETE',503],['PATCH',503],['GET',401],['GET',403],['GET',404],['GET',409],['GET',500]]){
  let calls=0;const error=Object.assign(Error('refused'),{status});
  await assert.rejects(scanReadWithRetry(async()=>{calls++;throw error;},{method,sleep:async()=>{throw Error('must not wait');}}),e=>e===error);
  assert.equal(calls,1);
 }
 let calls=0;const error=Object.assign(Error('still restarting'),{status:503});
 await assert.rejects(scanReadWithRetry(async()=>{calls++;throw error;},{delays:[1,1],sleep:async()=>{}}),e=>e===error);
 assert.equal(calls,3);
});

test('a cancelled entry read stops while waiting and does not send another request',async()=>{
 const controller=new AbortController();let calls=0;
 const result=scanReadWithRetry(async()=>{calls++;throw Object.assign(Error('starting'),{status:503});},{signal:controller.signal,delays:[60000],onRetry:()=>queueMicrotask(()=>controller.abort())});
 await assert.rejects(result,e=>e.name==='AbortError');assert.equal(calls,1);
});

test('a failed first entry read is retried as full details, not an empty progress snapshot',()=>{
 const source=readFileSync(new URL('../src/bulk-card-scanning.jsx',import.meta.url),'utf8');
 assert.match(source,/fresh=fresh\|\|loadedEntry.current!==id/);
 assert.match(source,/loadedEntry.current=id/);
 assert.match(source,/loadedEntry.current='';setRefreshNotice/);
 assert.match(source,/scanReadWithRetry\(async\(\)=>/);
});

test('HTTP starts only after security and scanning initialize; a health probe cannot bypass startup',()=>{
 const source=readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 const init=source.slice(source.indexOf('async function initializeDatabase(){'),source.indexOf('async function loadOemEmailData'));
 assert.ok(init.indexOf('await initializeRowSecurity')<init.indexOf('await bulkScanning.start()'));
 assert.ok(init.indexOf('await bulkScanning.start()')<init.indexOf('databaseInitialized=true'));
 assert.ok(init.indexOf('databaseInitialized=true')<init.indexOf('startHttpServer()'));
 const health=source.slice(source.indexOf("app.get('/api/health'"),source.indexOf('async function passwordResetTemplateStatus'));
 assert.ok(health.indexOf('if(!databaseInitialized)')<health.indexOf('await pool.query'));
 assert.match(health,/database:'initializing',transient:true/);
});
