import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {beginEntryOpen,endEntryOpen,openingOrOpenEntry} from '../src/scan-entry-open.mjs';
import {scanRefreshRequestOptions,scanEntryOpenError,shouldRetryEntryOpen,scanEntryOpenRetryNotice,SCAN_ENTRY_OPEN_TRIES} from '../shared/scan-progress-poll.mjs';

const page=readFileSync(new URL('../src/bulk-card-scanning.jsx',import.meta.url),'utf8');
const line=page.split(/\r?\n/).find(text=>text.trimStart().startsWith('const selectBatch=async'));
// 24 Dec 2026: an open goes through openEntry, which tries a timed-out read again by itself.
const openLine=page.split(/\r?\n/).find(text=>text.trimStart().startsWith('const openEntry=async'));

// The screen's own selectBatch, run against stand-ins: each read waits until the
// test answers it, as a busy server would.
function screen(){
 const state={batch:null,opening:'',error:'',cards:[],notice:''};
 const reads=[];
 const openRef={current:null},activeRef={current:null};
 const set=key=>value=>{state[key]=typeof value==='function'?value(state[key]):value};
 const load=(id,fresh,retryPending,cancel)=>new Promise((resolve,reject)=>{
  reads.push({id,cancel,answer(){if(activeRef.current===id){state.batch={id};resolve(['card of '+id])}else resolve()},fail:reject});
  cancel.addEventListener('abort',()=>reject(Object.assign(Error('aborted'),{name:'AbortError'})));
 });
 const names={loadedEntry:{current:''},busy:false,kind:'vehicle',reviewPage:false,navigateReview(){},activeRef,openRef,beginEntryOpen,endEntryOpen,scanEntryOpenError,shouldRetryEntryOpen,scanEntryOpenRetryNotice,load,list:async()=>[],
  setOpeningEntry:set('opening'),setBatch:set('batch'),setCards:set('cards'),setError:set('error'),setNotice:set('notice'),setRefreshNotice(){},setDuplicates(){},setSelected(){},setGroupFilter(){},setArchiveResult(){},setResults(){},selectedRevision:{current:null},
  URL,window:{location:{href:'https://x.test/?page=vlb'},history:{replaceState(){}}}};
 const selectBatch=new Function(...Object.keys(names),openLine+';'+line+';return selectBatch;')(...Object.values(names));
 // What pressing an entry's box does.
 const press=id=>openingOrOpenEntry(openRef,state.batch?.id)===id?null:selectBatch(id);
 return {state,reads,press,selectBatch};
}

test('the pressed entry is marked at once and a second press reads nothing more',async()=>{
 const {state,reads,press}=screen();
 const first=press('b2');
 assert.equal(state.opening,'b2');
 assert.equal(press('b2'),null);
 assert.equal(reads.length,1);
 reads[0].answer();await first;
 assert.equal(state.opening,'');
 assert.equal(state.batch.id,'b2');
});

test('pressing the entry that was on screen goes back to it and gives up the other read',async()=>{
 const {state,reads,press}=screen();
 const one=press('b1');reads[0].answer();await one;
 const two=press('b2');
 const back=press('b1');
 assert.ok(back,'the previous entry can be pressed again');
 assert.equal(reads[1].cancel.aborted,true);
 await two;
 assert.equal(state.error,'','a read given up on purpose shows no error');
 assert.equal(state.opening,'b1','the older read does not clear the newer mark');
 reads[2].answer();await back;
 assert.equal(state.batch.id,'b1');
 assert.equal(state.opening,'');
});

test('an entry that fails to open leaves every box pressable',async()=>{
 const {state,reads,press}=screen();
 const one=press('b1');reads[0].answer();await one;
 const two=press('b2');
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 for(let attempt=1;attempt<=SCAN_ENTRY_OPEN_TRIES;attempt++){
  assert.equal(reads.length,1+attempt,'try '+attempt+' reads the entry');
  reads[attempt].fail(Object.assign(Error('signal timed out'),{name:'TimeoutError'}));await tick();
  if(attempt<SCAN_ENTRY_OPEN_TRIES){assert.equal(state.error,'','no red line while it still tries');assert.match(state.notice,/still opening \(try /);assert.equal(state.opening,'b2');}
 }
 await two;
 assert.equal(reads.length,1+SCAN_ENTRY_OPEN_TRIES,'no further try after the last');
 assert.match(state.error,/Click the entry again to retry/);
 assert.equal(state.opening,'');
 assert.equal(state.batch,null);
 assert.ok(press('b1'),'the earlier entry opens again');
});

test('a read can be given up as well as timed out',()=>{
 const cancel=new AbortController();
 const {signal}=scanRefreshRequestOptions(true,cancel.signal);
 assert.equal(signal.aborted,false);
 cancel.abort();
 assert.equal(signal.aborted,true);
 assert.equal(scanRefreshRequestOptions(true).signal.aborted,false);
});

test('the entry boxes show which one is opening',()=>{
 assert.match(page,/aria-pressed=\{entry\.id===\(openingEntry\|\|batch\?\.id\)\}/);
 assert.match(page,/entry\.id===openingEntry\?' · Opening…':''/);
 assert.match(page,/if\(entry\.id!==openingOrOpenEntry\(openRef,batch\?\.id\)\)void selectBatch\(entry\.id\)/);
});
