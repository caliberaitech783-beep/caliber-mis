// src/ot-steps-client.mjs: the server asker of the OT & Multiple Duties steps (Stage 2b of "every report ready at 4 a.m.",
// 4 Dec 2026). From 4 to 6 Dec 2026 the screen asked the server for the steps of every press with it. Since 6 Dec 2026 the
// screen downloads its reading once and works the steps out in the browser (src/ot-steps-browser.mjs,
// test/ot-steps-browser.test.mjs; owner: "do the same old way for loading chart also and all the connected report"), so no
// screen uses this asker; it stays in place with the route it asks (POST /api/reports/manpower/ot-steps).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {otStepsBody,askOtSteps,createOtAsker,otFiltersKey} from '../src/ot-steps-client.mjs';

const F={from:'2026-11-01',to:'2026-11-30',site:'Jayant OC',shift:'S1',batch:'',employee:'',asset:'V12'};

// A fetch whose answers the test hands out one by one.
function fakeFetch(){
 const calls=[];
 const fetchImpl=(url,init)=>new Promise((resolve,reject)=>{
  const call={url,init,body:JSON.parse(init.body),aborted:false,
   answer:(status,body)=>resolve({ok:status<400,status,json:async()=>body}),fail:reject};
  init.signal?.addEventListener('abort',()=>{call.aborted=true;reject(Object.assign(new Error('aborted'),{name:'AbortError'}));});
  calls.push(call);
 });
 return {calls,fetchImpl};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('the body carries the dates, filters, mode, log book and pick, and asks options once per filters',async()=>{
 assert.deepEqual(otStepsBody({filters:F,mode:'shift',logBook:'VLB',pick:{siteKey:'jayant ob',shift:'S1'}}),
  {from:'2026-11-01',to:'2026-11-30',filters:{site:'Jayant OC',shift:'S1',batch:'',employee:'',asset:'V12'},mode:'shift',logBook:'VLB',pick:{siteKey:'jayant ob',shift:'S1'}});
 const extras=otStepsBody({filters:F,mode:'dates',options:true,fresh:true,exceptions:true,dayFile:true,linked:'E12026-11-02S1'});
 assert.deepEqual([extras.mode,extras.logBook,extras.pick,extras.options,extras.fresh,extras.exceptions,extras.dayFile,extras.linked],['dates','',{},true,true,true,true,'E12026-11-02S1'],'each extra only when asked');
 assert.equal(otStepsBody({filters:F,mode:'what'}).mode,'dates','Date by shift unless Shift-wise is asked');
 const {calls,fetchImpl}=fakeFetch();
 const asked=askOtSteps({mode:'dates'},{token:'T',fetchImpl});
 await tick();
 assert.deepEqual([calls[0].url,calls[0].init.method,calls[0].init.headers.Authorization],['/api/reports/manpower/ot-steps','POST','Bearer T']);
 calls[0].answer(200,{view:{mode:'dates'}});
 assert.deepEqual(await asked,{view:{mode:'dates'}});
 const refused=askOtSteps({},{token:'T',fetchImpl});
 await tick();calls[1].answer(503,{error:'The report reading could not be kept. Press Refresh.'});
 await assert.rejects(refused,/Press Refresh/,'the server’s words reach the screen');
 // The filter choices are asked by the first press of the dates and filters, and again after Refresh.
 let clock=0;
 const asker=createOtAsker({ask:(b,o)=>askOtSteps(b,{...o,fetchImpl}),now:()=>clock});
 const at=async(i,press,answer={view:{},options:{sites:['Jayant OC']}},took=0)=>{const kept=asker.press({token:'T',...press});await tick();clock+=took;calls[i].answer(200,answer);return kept;};
 assert.equal(await at(2,{filters:F,mode:'dates',pick:{},reload:0},undefined,7),true);
 assert.deepEqual([calls[2].body.options,calls[2].body.fresh],[true,undefined],'the first press asks the filter choices');
 assert.equal(asker.state.loadMs,7,'the time of opening the report');
 await at(3,{filters:F,mode:'dates',pick:{siteKey:'jayant ob'},reload:0},{view:{}},2);
 assert.equal(calls[3].body.options,undefined,'a step of the same filters does not ask again');
 assert.deepEqual([asker.state.options,asker.state.loadMs],[{sites:['Jayant OC']},7],'the choices and the opening time stay');
 const half={...F,to:'2026-11-15'};
 await at(4,{filters:half,mode:'dates',pick:{},reload:0});
 assert.equal(calls[4].body.options,true,'new dates ask again');
 await at(5,{filters:half,mode:'dates',pick:{},reload:1});
 assert.deepEqual([calls[5].body.fresh,calls[5].body.options],[true,true],'Refresh reads the dates again and asks the choices');
 await at(6,{filters:half,mode:'shift',pick:{},reload:1},{view:{}});
 assert.deepEqual([calls[6].body.fresh,calls[6].body.options],[undefined,undefined],'once answered, neither is asked again');
 // A press that asked the choices and was stopped leaves them to the next press.
 const stopped=asker.press({token:'T',filters:F,mode:'dates',pick:{},reload:1});await tick();
 const next=asker.press({token:'T',filters:F,mode:'dates',pick:{siteKey:'jayant ob'},reload:1});await tick();
 assert.equal(calls[7].aborted,true);assert.equal(calls[8].body.options,true);
 calls[8].answer(200,{view:{},options:{}});
 assert.deepEqual([await stopped,await next],[false,true]);
});

// Review of Stage 2b (5 Dec 2026): a step press stays on the reading of its open (the press that asks the choices); a
// person who leaves the OT tab and comes back opens it again, so the cards saved meanwhile show, as before.
test('leaving the OT tab and coming back opens the reading again',async()=>{
 const {calls,fetchImpl}=fakeFetch();
 const asker=createOtAsker({ask:(b,o)=>askOtSteps(b,{...o,fetchImpl})});
 const at=async(i,press)=>{const kept=asker.press({token:'T',filters:F,mode:'dates',reload:0,...press});await tick();calls[i].answer(200,{view:{},options:{}});return kept;};
 await at(0,{pick:{}});
 await at(1,{pick:{siteKey:'jayant ob'}});
 assert.deepEqual([calls[0].body.options,calls[1].body.options],[true,undefined]);
 asker.forget();
 await at(2,{pick:{siteKey:'jayant ob'}});
 assert.equal(calls[2].body.options,true,'the press after coming back opens the reading again');
 await at(3,{pick:{}});
 assert.equal(calls[3].body.options,undefined);
 const hook=readFileSync(new URL('../src/ot-steps-client.mjs',import.meta.url),'utf8');
 assert.match(hook,/if\(!enabled\)\{asker\.current\.forget\(\);return undefined;\}/,'the hook forgets the open when the OT tab is left');
});

test('a newer press aborts the older; the older answer is never kept',async()=>{
 // The server may answer a press that was stopped: its answer still arrives, in either order.
 const pending=[];
 const ask=(body,{signal})=>new Promise((resolve,reject)=>pending.push({body,signal,resolve,reject}));
 const asker=createOtAsker({ask});
 const older=asker.press({token:'T',filters:F,mode:'dates',logBook:'',pick:{siteKey:'jayant ob'},reload:0});
 assert.equal(asker.state.busy,true);
 const newer=asker.press({token:'T',filters:F,mode:'dates',logBook:'VLB',pick:{siteKey:'sasti ob'},exceptions:true,reload:0});
 assert.equal(pending[0].signal.aborted,true,'the older press is stopped');
 assert.equal(pending[1].body.exceptions,true);
 pending[1].resolve({view:{siteKey:'sasti ob'},exceptions:[{id:'x'}]});
 assert.equal(await newer,true);
 pending[0].resolve({view:{siteKey:'jayant ob'}});
 assert.equal(await older,false);
 assert.deepEqual(asker.state.answer.view,{siteKey:'sasti ob'},'the older answer arrived later and was not kept');
 assert.deepEqual(asker.state.answered,{mode:'dates',logBook:'VLB',pick:{siteKey:'sasti ob'},exceptions:true},'the press the answer is for');
 assert.equal(asker.state.answeredFilters,otFiltersKey(F));
 assert.deepEqual(asker.state.answer.exceptions,[{id:'x'}]);
 // An older press that fails says nothing; the newest that fails says why and keeps the last answer.
 const a=asker.press({token:'T',filters:F,mode:'shift',pick:{siteKey:'a'},reload:0});
 const b=asker.press({token:'T',filters:F,mode:'shift',pick:{siteKey:'b'},reload:0});
 pending[2].reject(new Error('old'));
 assert.equal(await a,false);assert.equal(asker.state.error,'');
 pending[3].reject(new Error('The report reading could not be kept. Press Refresh.'));
 assert.equal(await b,false);
 assert.deepEqual([asker.state.busy,asker.state.error,asker.state.answer.view],[false,'The report reading could not be kept. Press Refresh.',{siteKey:'sasti ob'}]);
 // An answer that comes before a newer press keeps its place; stop() stops the press on its way.
 const c=asker.press({token:'T',filters:F,mode:'dates',pick:{},reload:0});
 asker.stop();
 assert.deepEqual([pending[4].signal.aborted,asker.state.busy],[true,false]);
 pending[4].resolve({view:{late:true}});
 assert.equal(await c,false);assert.deepEqual(asker.state.answer.view,{siteKey:'sasti ob'});
});
