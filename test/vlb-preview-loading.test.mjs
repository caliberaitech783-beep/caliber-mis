import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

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
