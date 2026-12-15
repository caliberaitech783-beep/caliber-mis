import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createSharedRead} from '../server/routes/vlb-batches.mjs';

test('callers that arrive together share one read, and the copy is reused only for its time',async()=>{
 let time=1000,reads=0,finish;
 const shared=createSharedRead({ttlMs:3000,now:()=>time});
 const read=()=>{reads++;return new Promise(resolve=>{finish=resolve;});};
 const first=shared(read),second=shared(read);
 await new Promise(resolve=>setImmediate(resolve));
 finish(['row']);
 assert.deepEqual(await first,['row']);
 assert.deepEqual(await second,['row']);
 assert.equal(reads,1);
 time+=2999;
 assert.deepEqual(await shared(async()=>{reads++;return ['new'];}),['row']);
 assert.equal(reads,1);
 time+=1;
 assert.deepEqual(await shared(async()=>{reads++;return ['new'];}),['new']);
 assert.equal(reads,2);
});

test('clear() forces a fresh read, even while an older read is still running',async()=>{
 let reads=0,finishOld;
 const shared=createSharedRead({ttlMs:3000});
 await shared(async()=>{reads++;return ['before'];});
 shared.clear();
 const old=shared(()=>{reads++;return new Promise(resolve=>{finishOld=resolve;});});
 shared.clear();
 const fresh=shared(async()=>{reads++;return ['after'];});
 assert.deepEqual(await fresh,['after']);
 finishOld(['stale']);
 assert.deepEqual(await old,['stale']);
 assert.deepEqual(await shared(async()=>{reads++;return ['unused'];}),['after']);
 assert.equal(reads,3);
});

test('a failed read is not kept, and ttlMs 0 reads every time',async()=>{
 const shared=createSharedRead({ttlMs:3000});
 await assert.rejects(shared(async()=>{throw Error('busy');}),/busy/);
 assert.deepEqual(await shared(async()=>['ok']),['ok']);
 let reads=0;const direct=createSharedRead({ttlMs:0});
 await direct(async()=>{reads++;return [];});await direct(async()=>{reads++;return [];});
 assert.equal(reads,2);
});

test('the batch list uses the shared read, cleared by every batch action, and hidden tabs and entry pickers do not poll',()=>{
 const routes=readFileSync(new URL('../server/routes/vlb-batches.mjs',import.meta.url),'utf8');
 // One trusted read for every login (no row-security site check per log book); each
 // caller is still limited to its own sites by siteAllowed.
 assert.match(routes,/const sharedBatchRows=createSharedRead\(\{ttlMs:listCacheMs\}\)/);
 assert.match(routes,/const rows=await sharedBatchRows\(\(\)=>withoutRowSecurityRequest\(/);
 assert.match(routes,/const visibleRows=rows\.filter\(b=>siteAllowed\(req\.logBookScope,b\.site\)\)/);
 assert.match(routes,/app\.use\('\/api\/vlb-batches'.*res\.on\('finish',\(\)=>sharedBatchRows\.clear\(\)\)/);
 const board=readFileSync(new URL('../src/vlb-create-batch.jsx',import.meta.url),'utf8');
 assert.equal(board.slice(board.indexOf(' const listLoad='),board.indexOf(' const detailLoad=')).match(/setInterval\(/g)?.length,1,'one visible board clock refreshes the list');
 assert.match(board,/const tick=\(\)=>\{if\(document\.visibilityState!=='hidden'\)\{polling\.current=true;setRefresh\(n=>n\+1\)\}\};const timer=setInterval\(tick,10000\);document\.addEventListener\('visibilitychange',tick\)/);
 const scan=readFileSync(new URL('../src/bulk-card-scanning.jsx',import.meta.url),'utf8');
 // The scan screen's card total uses the shared visible-tab poll (every 15 s, none while hidden).
 assert.match(scan,/'\/card-counts'[\s\S]{0,500}startVisiblePoll\(refresh,VLB_CARD_COUNT_POLL_MS\)/);
});

test('a 10 s refresh never cancels a batch list read in flight, and entry pickers skip the details and preview',()=>{
 const board=readFileSync(new URL('../src/vlb-create-batch.jsx',import.meta.url),'utf8');
 // Session, entry mode or tab switches the list source; refreshes reuse it.
 assert.match(board,/read\(entryMode\?'\/api\/vlb-batches\?view=entry-picker':'\/api\/vlb-batches\?list='/);
 assert.match(board,/if\(listLoad\.current===load\)listLoad\.current=null\};\r?\n \},\[session\.token,entryMode,batchTab\]\);/);
 assert.match(board,/useEffect\(\(\)=>\{if\(refresh\)void listLoad\.current\?\.\(polling\.current\);polling\.current=false\},\[refresh\]\)/);
 assert.match(board,/if\(pending\)\{again=true;return\}pending=true;/);
 assert.match(board,/if\(!viewed\?\.id\|\|entryMode\)return;const controller/);
 assert.match(board,/if\(viewed\?\.id\|\|entryMode\|\|!selection\.site\|\|!selection\.date\|\|!selection\.shift\)\{setLoading\(false\)/);
 assert.match(board,/!batchStatusReady&&!error&&<p role="status">Loading batches for/);
});

test('a batch write also drops the cached batch actors',()=>{
 const routes=readFileSync(new URL('../server/routes/vlb-batches.mjs',import.meta.url),'utf8');
 assert.match(routes,/app\.use\('\/api\/vlb-batches'.*res\.on\('finish',\(\)=>actorCache\.clear\(\)\)/);
});

test('a successful reopen refreshes the picker without requesting the same board again',async()=>{
 const board=readFileSync(new URL('../src/vlb-create-batch.jsx',import.meta.url),'utf8');
 const handler=board.slice(board.indexOf('const changed=async batch=>'),board.indexOf('const records=viewed?.records'));
 const state={detailRequest:{current:3},detailCache:{current:{id:'batch',etag:'closed'}},listLoad:{current(){lists++}},
  setViewed:value=>viewed=value,setOpenBatch:value=>open=value,onSelected:value=>selected=value,setRefresh:()=>refreshes++};
 let lists=0,refreshes=0,viewed,open,selected;
 const changed=new Function(...Object.keys(state),handler+';return changed')(...Object.values(state));
 const batch={id:'batch',closed_at:null,records:[{id:19}]};
 await changed(batch);
 assert.equal(lists,1);assert.equal(refreshes,0);
 assert.equal(state.detailRequest.current,4);
 assert.equal(state.detailCache.current.etag,'');
 for(const value of [viewed,open,selected,state.detailCache.current.data])assert.equal(value,batch);
 await changed(null);
 assert.equal(refreshes,1,'a missing response still asks for a full refresh');
});
