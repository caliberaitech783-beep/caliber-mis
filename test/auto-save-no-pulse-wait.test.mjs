// 12 Dec 2026: card auto-saves took 25.6 s on average (worst 63 s) in the busy block. Inside the save, with a
// database connection and the batch lock held, the BD hours read asked Pulse for the transfer history (up to
// 6 s, failures not kept) and took a second connection. These tests hold the rules that stop that.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createPulseMasterSync,TRANSFER_FAILURE_HOLD_MS,TRANSFER_SLOW_MS,TRANSFER_ABANDON_MS} from '../server/routes/pulse-master-sync.mjs';
import {readEntryTransfers,ENTRY_TRANSFER_STALE_MS} from '../server/services/log-book-transfer-history.mjs';

const pool={query:async()=>({rows:[{source_id:'700',local_id:51}]})};
const move=n=>({id:n,equipmentMasterId:'700',transferNo:'VT-'+n,status:'Completed'});
const pulse=()=>{
 const calls=[];let answer=()=>[move(1)];
 const sharedSignIn={status:()=>({connected:true}),request:async action=>{assert.equal(action,'transfer-history');calls.push(action);return answer();}};
 return {sharedSignIn,calls,set:fn=>{answer=fn;}};
};
const clock=()=>{let t=1_000_000;return {now:()=>t,add:ms=>{t+=ms;}};};
const settle=()=>new Promise(resolve=>setImmediate(resolve));

test('a recent Pulse copy answers a save at once and is refreshed behind it',async()=>{
 const p=pulse(),time=clock(),service=createPulseMasterSync({pool,sharedSignIn:p.sharedSignIn,now:time.now});
 assert.equal((await service.readTransferHistory({staleMs:ENTRY_TRANSFER_STALE_MS}))[0].transferNo,'VT-1');
 assert.equal(p.calls.length,1);
 time.add(40_000);
 let release;p.set(()=>new Promise(resolve=>{release=()=>resolve([move(2)]);}));
 const started=Date.now();
 assert.equal((await service.readTransferHistory({staleMs:ENTRY_TRANSFER_STALE_MS}))[0].transferNo,'VT-1','the copy answers without waiting');
 assert.ok(Date.now()-started<100);
 await settle();
 assert.equal(p.calls.length,2,'one read refreshes it');
 await service.readTransferHistory({staleMs:ENTRY_TRANSFER_STALE_MS});
 assert.equal(p.calls.length,2,'a refresh already running is not repeated');
 release();await settle();await settle();
 assert.equal((await service.readTransferHistory({staleMs:ENTRY_TRANSFER_STALE_MS}))[0].transferNo,'VT-2');
});

test('a copy older than the stale limit is not used: the save waits for Pulse as before',async()=>{
 const p=pulse(),time=clock(),service=createPulseMasterSync({pool,sharedSignIn:p.sharedSignIn,now:time.now});
 await service.readTransferHistory({staleMs:ENTRY_TRANSFER_STALE_MS});
 time.add(ENTRY_TRANSFER_STALE_MS+1);p.set(()=>[move(3)]);
 assert.equal((await service.readTransferHistory({staleMs:ENTRY_TRANSFER_STALE_MS}))[0].transferNo,'VT-3');
});

test('after Pulse refuses, saves use their stored transfers at once for 30 s instead of asking again',async()=>{
 const p=pulse(),time=clock(),service=createPulseMasterSync({pool,sharedSignIn:p.sharedSignIn,now:time.now});
 p.set(()=>{throw Object.assign(new Error('Pulse refused'),{status:403});});
 const local=[{transferNo:'local'}];
 assert.deepEqual(await readEntryTransfers({},service,local,{allowLocalFallback:true}),local);
 assert.equal(p.calls.length,1);
 for(let i=0;i<5;i++)assert.deepEqual(await readEntryTransfers({},service,local,{allowLocalFallback:true}),local);
 assert.equal(p.calls.length,1,'no save asks Pulse again inside the hold');
 await assert.rejects(service.readTransferHistory(),/Pulse refused/,'a caller that needs Pulse still asks it');
 assert.equal(p.calls.length,2);
 time.add(TRANSFER_FAILURE_HOLD_MS);p.set(()=>[move(4)]);
 assert.equal((await readEntryTransfers({},service,local,{allowLocalFallback:true})).find(t=>t.transferNo==='VT-4').equipmentMasterId,'51');
});

test('a read already slow for 6 s keeps no further save waiting, and a hung read is replaced after 60 s',async()=>{
 const p=pulse(),time=clock(),service=createPulseMasterSync({pool,sharedSignIn:p.sharedSignIn,now:time.now});
 p.set(()=>new Promise(()=>{}));
 const first=service.readTransferHistory({staleMs:ENTRY_TRANSFER_STALE_MS});first.catch(()=>{});
 await settle();
 time.add(TRANSFER_SLOW_MS);
 await assert.rejects(service.readTransferHistory({staleMs:ENTRY_TRANSFER_STALE_MS}),/took too long/);
 const local=[{transferNo:'local'}],started=Date.now();
 assert.deepEqual(await readEntryTransfers({},service,local,{allowLocalFallback:true}),local);
 assert.ok(Date.now()-started<100,'the stored transfers answer without the 6 s wait');
 assert.equal(p.calls.length,1);
 time.add(TRANSFER_ABANDON_MS);p.set(()=>[move(5)]);
 assert.equal((await service.readTransferHistory({staleMs:ENTRY_TRANSFER_STALE_MS}))[0].transferNo,'VT-5');
 assert.equal(p.calls.length,2);
});

test('callers without staleMs keep the old rules: a 30 s copy, one shared read, failures not kept',async()=>{
 const p=pulse(),time=clock(),service=createPulseMasterSync({pool,sharedSignIn:p.sharedSignIn,now:time.now});
 await Promise.all([service.readTransferHistory(),service.readTransferHistory()]);
 assert.equal(p.calls.length,1);
 time.add(29_000);await service.readTransferHistory();assert.equal(p.calls.length,1);
 time.add(2_000);await service.readTransferHistory();assert.equal(p.calls.length,2);
 let seen;const strict={status:()=>({connected:true}),readTransferHistory:options=>{seen=options;return [];}};
 await readEntryTransfers({},strict,[]);assert.equal(seen,undefined);
 await readEntryTransfers({},strict,[],{allowLocalFallback:true});assert.deepEqual(seen,{staleMs:ENTRY_TRANSFER_STALE_MS});
});

test('the saves read the transfer history before their lock and hand it to the BD hours read inside it',()=>{
 const scan=readFileSync(new URL('../server/routes/bulk-card-scanning.mjs',import.meta.url),'utf8');
 assert.match(scan,/const value=\{transfers,attach,masterRevision,equipment:[^\n]+\n[^\n]+\n\s*return value;/);
 // The automatic save and Save all: both in-lock BD hours reads carry the transfers.
 assert.equal(scan.match(/readHours\(\{\.\.\.input,client:c,entryTransfers:masters\.transfers\}(?:,masters)?\)/g)?.length,2);
 assert.doesNotMatch(scan,/readHours\(\{\.\.\.input,client:c\}\)/);
 const vlb=readFileSync(new URL('../server/routes/vlb-batches.mjs',import.meta.url),'utf8');
 assert.match(vlb,/const entryTransfers=logBookOps\.readTransfers\?await logBookOps\.readTransfers\(\):undefined;\r?\n\s*const record=await batchTransaction/);
 assert.match(vlb,/logBookOps\.readHours\(\{\.\.\.input,client,\.\.\.\(entryTransfers\?\{entryTransfers\}:\{\}\)\}\)/);
 const books=readFileSync(new URL('../server/routes/log-book.mjs',import.meta.url),'utf8');
 assert.match(books,/readTransfers:\(db=pool\)=>readEntryTransfers\(db,pulseMasterSync,undefined,\{allowLocalFallback:true\}\)/);
 // readHours uses the given transfers and reads Pulse only when none were given.
 assert.match(books,/input\.entryTransfers\|\|await readEntryTransfers\(db,pulseMasterSync/);
});
