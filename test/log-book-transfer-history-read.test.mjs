import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createPulseMasterSync} from '../server/routes/pulse-master-sync.mjs';
import {readEntryTransfers} from '../server/services/log-book-transfer-history.mjs';

test('Pulse transfer history translates source IDs read-only and replaces stale local transfer numbers',async()=>{
 const move={id:800,equipmentMasterId:'700',transferNo:'VT-E51',source:'Gauri Pauni OC (2nd)',destination:'Sasti OC',transferDate:'2026-12-10',status:'Completed'};
 const calls=[];
 const pool={query:async sql=>{assert.match(sql,/^SELECT source_id,local_id/);calls.push(sql);return {rows:[{source_id:'700',local_id:51}]};}};
 const sharedSignIn={status:()=>({connected:true}),request:async(action,payload,actor,options)=>{assert.equal(action,'transfer-history');assert.equal(options.menu,'Pulse Master Sync');return [move,{...move,equipmentMasterId:'999',transferNo:'unmapped'}];}};
 const service=createPulseMasterSync({pool,sharedSignIn});
 const history=await readEntryTransfers(pool,service,[{...move,equipmentMasterId:'51',status:'Awaiting source approval'},{transferNo:'local-only'}]);
 assert.equal(history.length,2);
 assert.equal(history.find(t=>t.transferNo==='VT-E51').equipmentMasterId,'51');
 assert.equal(history.find(t=>t.transferNo==='VT-E51').status,'Completed');
 assert.equal(calls.length,1);
});

test('missing remote history fails clearly instead of presenting current-site eligibility as historical',async()=>{
 const service=createPulseMasterSync({pool:{},sharedSignIn:{status:()=>({connected:true}),request:async()=>({'Equipment master':[]})}});
 await assert.rejects(service.readTransferHistory(),/transfer history is unavailable/);
 assert.deepEqual(await readEntryTransfers({},null,[{transferNo:'local'}]),[{transferNo:'local'}]);
});

test('BD hours can use stored transfers when Pulse omits transfer history',async()=>{
 const local=[{transferNo:'local',status:'Completed'}];
 const service=createPulseMasterSync({pool:{},sharedSignIn:{status:()=>({connected:true}),request:async()=>({'Equipment master':[]})}});
 await assert.rejects(readEntryTransfers({},service,local),/transfer history is unavailable/);
 assert.deepEqual(await readEntryTransfers({},service,local,{allowLocalFallback:true}),local);
});

test('entry lists use stored transfers when Pulse is slow, so drivers and equipment still load',async()=>{
 const local=[{transferNo:'local',status:'Completed'}];
 const hung={status:()=>({connected:true}),readTransferHistory:()=>new Promise(()=>{})};
 const alive=setTimeout(()=>{},1000);
 assert.deepEqual(await readEntryTransfers({},hung,local,{allowLocalFallback:true,waitMs:20}),local);
 clearTimeout(alive);
});

test('the log book options list never fails because Pulse transfer history cannot be read',()=>{
 const route=readFileSync(new URL('../server/routes/log-book.mjs',import.meta.url),'utf8');
 assert.match(route,/batchPicker\?\[\]:await readEntryTransfers\(pool,pulseMasterSync,[^\n]*\{allowLocalFallback:true\}\);/);
});

test('manual save uses stored transfers when Pulse refuses the transfer read',async()=>{
 const local=[{transferNo:'local',status:'Completed'}];
 const refused={status:()=>({connected:true}),readTransferHistory:async()=>{throw Object.assign(new Error('Your Pulse account is not authorised to read the requested masters.'),{status:403});}};
 assert.deepEqual(await readEntryTransfers({},refused,local,{allowLocalFallback:true}),local);
 const route=readFileSync(new URL('../server/routes/log-book.mjs',import.meta.url),'utf8');
 assert.match(route,/const entryTransfers=await readEntryTransfers\(pool,pulseMasterSync,undefined,\{allowLocalFallback:true\}\);/);
});
