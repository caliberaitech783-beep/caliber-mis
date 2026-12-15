// VLB page side reads, server-wide (server/services/vlb-page-steps.mjs, 12 Dec 2026). Rules held here:
// 1. At most MIS_VLB_SIDE_READ_PAGES page reads (default 1) use side connections at the same moment on the server;
//    another page read meanwhile gets none and keeps its reads on its own connection, without waiting.
// 2. A page gives its place back as soon as its side reads are done, also after a failed read.
// 3. One page still runs at most two side reads at once, as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import {sideRead,pageFork,sideReadPages,sideReadStatus} from '../server/services/vlb-page-steps.mjs';

const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const realPool=()=>{let open=0,most=0;const pool={waitingCount:0,options:{max:10},connect:async()=>{open++;most=Math.max(most,open);let done=false;return {release(){if(!done){done=true;open--;}}};},stats:()=>({open,most})};return pool;};

test('how many pages may read side by side: MIS_VLB_SIDE_READ_PAGES, default 1',()=>{
 assert.equal(sideReadPages({}),1);
 assert.equal(sideReadPages({MIS_VLB_SIDE_READ_PAGES:'3'}),3);
 assert.equal(sideReadPages({MIS_VLB_SIDE_READ_PAGES:'0'}),0);
 assert.equal(sideReadPages({MIS_VLB_SIDE_READ_PAGES:''}),1);
 assert.equal(sideReadPages({MIS_VLB_SIDE_READ_PAGES:'many'}),1);
});

test('a second page read meanwhile keeps its reads on its own connection, and the place comes back',async()=>{
 const pool=realPool();
 const first=pageFork(pool,{pages:1}),second=pageFork(pool,{pages:1});
 const slow=fork=>fork(async()=>{await pause(30);return 'side';});
 const reads=[slow(first),slow(first),slow(first)];
 assert.equal(sideReadStatus().forkingPages,1,'the first page holds the place');
 assert.equal(second(async()=>'x'),null,'the second page gets no side read while the first has one');
 assert.deepEqual(await Promise.all(reads),['side','side','side']);
 assert.ok(pool.stats().most<=2,'one page: at most two side connections ('+pool.stats().most+')');
 assert.equal(pool.stats().open,0,'every connection given back');
 assert.equal(sideReadStatus().forkingPages,0,'the place is free again');
 assert.equal(await second(async()=>'now'),'now','the second page may read side by side now');
 assert.equal(sideReadStatus().forkingPages,0);
});

test('the place comes back after a failed side read too',async()=>{
 const pool=realPool();
 const fork=pageFork(pool,{pages:1});
 await assert.rejects(fork(async()=>{throw new Error('read failed');}),/read failed/);
 assert.equal(sideReadStatus().forkingPages,0);
 assert.equal(pool.stats().open,0);
 const failingConnect={...realPool(),connect:async()=>{throw new Error('no connection');}};
 await assert.rejects(pageFork(failingConnect,{pages:1})(async()=>'never'),/no connection/);
 assert.equal(sideReadStatus().forkingPages,0,'given back when the connection itself failed');
});

test('MIS_VLB_SIDE_READ_PAGES=0: no page reads side by side',()=>{
 const fork=pageFork(realPool(),{pages:0});
 assert.equal(fork(async()=>'x'),null);
 assert.equal(sideReadStatus().forkingPages,0);
});

test('closed batch waiting scans can return an empty list on a busy pool',async()=>{
 const pool=realPool(),client={};
 pool.waitingCount=1;
 const fork=pageFork(pool,{pages:1});
 const result=sideRead(fork,client,db=>{assert.equal(db,client);return [];});
 assert.ok(result instanceof Promise);
 assert.deepEqual(await result,[]);
 assert.equal(pool.stats().most,0);
 const failure=new Error('read failed');
 await assert.rejects(sideRead(fork,client,()=>Promise.reject(failure)),failure);
});
