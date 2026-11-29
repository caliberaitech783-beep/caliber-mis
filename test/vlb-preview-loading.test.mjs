import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('an open batch does not fetch an unused unbatched preview',()=>{
 const source=readFileSync(new URL('../src/vlb-create-batch.jsx',import.meta.url),'utf8');
 const start=source.indexOf(' const previewLoad=useRef(null);'),end=source.indexOf(' useEffect(()=>{if(!options||!selection.site)return;',start);
 const effects=[];let loading=true;
 const setup=new Function('useRef','useEffect','entryMode','selection','session','refresh','viewed','read','setPreview','setLoading','setError',source.slice(start,end));
 setup(()=>({current:null}),(run)=>effects.push(run),false,{site:'Sasti OC',date:'2026-11-27',shift:'S2'},{token:'test'},1,{id:'open'},
  ()=>assert.fail('the unbatched preview is not shown'),()=>{},value=>loading=value,()=>{});
 const cleanup=effects[0]();effects[1]();assert.equal(loading,false);cleanup();
});

test('slow open batch reads survive refreshes, coalesce requests and stop after switching batches',async()=>{
 const source=readFileSync(new URL('../src/vlb-create-batch.jsx',import.meta.url),'utf8');
 const start=source.indexOf(' const detailLoad=useRef(null);'),end=source.indexOf(' // Refreshes must not cancel',start);
 assert.ok(start>=0&&end>start);
 const effects=[],requests=[],state={};
 const setup=new Function('useRef','useEffect','viewed','entryMode','session','refresh','busy','detailLoading','detailRequest','readDetail','setViewed','setError',source.slice(start,end));
 setup(()=>({current:null}),(run,deps)=>effects.push({run,deps}),{id:'one'},false,{token:'test'},7,false,false,{current:1},
  (id,signal)=>new Promise(resolve=>requests.push({id,signal,resolve})),value=>state.batch=value,value=>state.error=value);
 assert.equal(effects[0].deps.includes(7),false,'refresh cannot cancel an open batch read');
 const cleanup=effects[0].run();
 for(let tick=0;tick<5;tick++)effects[1].run();
 assert.equal(requests.length,1);assert.equal(requests[0].signal.aborted,false);
 requests[0].resolve({id:'one',revision:2});await new Promise(resolve=>setImmediate(resolve));
 assert.equal(state.batch.revision,2);assert.equal(requests.length,2);
 cleanup();requests[1].resolve({id:'one',revision:3});await new Promise(resolve=>setImmediate(resolve));
 assert.equal(state.batch.revision,2);assert.equal(requests[1].signal.aborted,true);
});

test('slow batch preview survives repeated refreshes and ignores a cancelled selection',async()=>{
 const source=readFileSync(new URL('../src/vlb-create-batch.jsx',import.meta.url),'utf8');
 const start=source.indexOf(' const previewLoad=useRef(null);');
 const end=source.indexOf(' useEffect(()=>{if(!options||!selection.site)return;',start);
 const effects=[],requests=[],state={};
 const setup=new Function('useRef','useEffect','entryMode','selection','session','refresh','viewed','read','setPreview','setLoading','setError',source.slice(start,end));
 setup(()=>({current:null}),(run,deps)=>effects.push({run,deps}),false,{site:'Sasti OC',date:'2026-11-27',shift:'S2'}, {token:'test'},1,null,
  (url,{signal})=>new Promise((resolve,reject)=>requests.push({url,signal,resolve,reject})),value=>state.preview=value,value=>state.loading=value,value=>state.error=value);
 assert.equal(effects[0].deps.includes(1),false,'board refresh is not a cancellation dependency');
 const cleanup=effects[0].run();
 for(let tick=0;tick<5;tick++)effects[1].run();
 assert.equal(requests.length,1);
 assert.equal(requests[0].signal.aborted,false);
 const result={records:[],name:'Sasti batch'};
 requests[0].resolve(result);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(state.preview,result);
 assert.equal(state.loading,false);
 assert.equal(requests.length,2,'queued refreshes become one follow-up');
 cleanup();
 requests[1].resolve({name:'stale'});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(state.preview,result,'cancelled selection cannot overwrite the new preview');
 assert.equal(requests[1].signal.aborted,true);
});
