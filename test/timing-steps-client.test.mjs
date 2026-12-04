// Trip Timing & Gap and Loading (Chart) ask the server for the open steps (3 Dec 2026): src/timing-steps-client.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {timingStepsBody,askTimingSteps,fetchTimingRows,createStepsAsker,servedLoadText,stepKind} from '../src/timing-steps-client.mjs';

const FILTERS={from:'2026-11-22',to:'2026-12-02',site:'Sasti OC',shift:'',asset:'',employee:'',workOrder:'',loading:'EX1'};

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

test('one press is one POST with the dates, the filters, the open steps and, for Trip Timing only, the view asked',async()=>{
 const rules=[{id:'r1',from:'06:00',to:'06:30',reason:'Blasting',site:'',slot:'',where:'All sites'}];
 const filters={site:'Sasti OC',shift:'',asset:'',employee:'',workOrder:'',loading:'EX1'};
 assert.deepEqual(timingStepsBody({id:'timing',filters:FILTERS,state:{mode:'load-unload',site:'Sasti OC'},rules,options:true}),
  {id:'timing',from:'2026-11-22',to:'2026-12-02',filters,state:{mode:'load-unload',site:'Sasti OC'},options:true},'the approved view sends no view and never rules');
 assert.equal(timingStepsBody({id:'timing',filters:FILTERS,state:{mode:'load-unload'},view:'standard'}).view,'standard');
 assert.equal('view' in timingStepsBody({id:'timing',filters:FILTERS,state:{mode:'load-unload'},view:'approved'}),false);
 assert.deepEqual(timingStepsBody({id:'loading',filters:FILTERS,state:{mode:'idle'},view:'standard',fresh:true}),
  {id:'loading',from:'2026-11-22',to:'2026-12-02',filters,state:{mode:'idle'},fresh:true},'Loading has no view');
 assert.equal(timingStepsBody({id:'timing',filters:FILTERS,state:{mode:'rows'}}).rows,true,'the All trip rows tab asks for the rows');
 assert.equal(timingStepsBody({id:'timing',filters:FILTERS,state:{mode:'overlaps'}}).rows,undefined,'no other tab does');
 const {calls,fetchImpl}=fakeFetch();
 const asked=askTimingSteps({id:'timing'},{token:'T',fetchImpl});
 await tick();
 assert.equal(calls[0].url,'/api/reports/timing/steps');
 assert.equal(calls[0].init.method,'POST');
 assert.equal(calls[0].init.headers.Authorization,'Bearer T');
 calls[0].answer(200,{view:{level:1}});
 assert.deepEqual(await asked,{view:{level:1}});
 const rows=fetchTimingRows({id:'loading',filters:FILTERS,token:'T',fetchImpl});
 await tick();
 assert.equal(calls[1].body.rows,true);assert.deepEqual(calls[1].body.state,{mode:'rows'});
 calls[1].answer(200,{view:null,rows:{columns:['A'],rows:[['1']],note:''}});
 assert.deepEqual(await rows,{columns:['A'],rows:[['1']],note:''});
});

test('the asker keeps the exception rules the server applied',async()=>{
 const {calls,fetchImpl}=fakeFetch();
 const asker=createStepsAsker({ask:(b,o)=>askTimingSteps(b,{...o,fetchImpl})});
 assert.deepEqual(asker.state.exceptions,[]);
 const state={mode:'load-unload'},stop={kind:'stop',site:'sasti oc',shift:'I',date:'2026-12-01',from:'06:20',to:'06:50',reason:'Blasting'};
 const press=asker.press({filtersKey:'f',state,body:timingStepsBody({id:'timing',filters:FILTERS,state}),token:'T'});
 await tick();
 calls[0].answer(200,{view:{level:1},exceptions:[stop]});
 assert.equal(await press,true);
 assert.deepEqual(asker.state.exceptions,[stop]);
 const next=asker.press({filtersKey:'f',state,body:timingStepsBody({id:'timing',filters:FILTERS,state,view:'standard'}),token:'T'});
 await tick();
 assert.equal(calls[1].body.view,'standard');
 calls[1].answer(200,{view:{level:1}});
 await next;
 assert.deepEqual(asker.state.exceptions,[],'the standard view applied none');
});

test('the asker records the view each kept answer was built for, so a title never names the button just pressed',async()=>{
 const {calls,fetchImpl}=fakeFetch();
 const asker=createStepsAsker({ask:(b,o)=>askTimingSteps(b,{...o,fetchImpl})});
 const state={mode:'load-unload'};
 assert.equal(asker.state.answeredView,'approved','before any answer the default view');
 const first=asker.press({filtersKey:'f',state,body:timingStepsBody({id:'timing',filters:FILTERS,state}),token:'T'});
 await tick();calls[0].answer(200,{view:{level:1}});await first;
 assert.equal(asker.state.answeredView,'approved');
 const second=asker.press({filtersKey:'f',state,body:timingStepsBody({id:'timing',filters:FILTERS,state,view:'standard'}),token:'T'});
 await tick();
 assert.deepEqual([asker.state.busy,asker.state.answeredView],[true,'approved'],'while the Standard answer is on its way the old answer still says approved');
 calls[1].answer(200,{view:{level:1}});await second;
 assert.equal(asker.state.answeredView,'standard');
 // An answer that fails keeps the last answer and its view.
 const third=asker.press({filtersKey:'f',state,body:timingStepsBody({id:'timing',filters:FILTERS,state}),token:'T'});
 await tick();calls[2].answer(500,{error:'down'});await third;
 assert.equal(asker.state.answeredView,'standard');
});

test('a new press stops the one before; the last view stays on screen until the next answer; an error shows the server\'s words',async()=>{
 const {calls,fetchImpl}=fakeFetch(),seen=[];
 let clock=1000;
 const asker=createStepsAsker({ask:(body,options)=>askTimingSteps(body,{...options,fetchImpl}),onChange:state=>seen.push(state),now:()=>clock});
 const body=state=>timingStepsBody({id:'timing',filters:FILTERS,state});
 const one={mode:'load-unload'},two={mode:'load-unload',site:'Sasti OC'},three={mode:'load-unload',site:'Jayant OC'};
 const first=asker.press({key:'f|1',filtersKey:'f',state:one,body:body(one),token:'T'});
 assert.deepEqual([asker.state.busy,asker.state.view,asker.state.startedAt],[true,null,1000]);
 await tick();
 calls[0].answer(200,{view:{level:1,rows:'one'},totals:{logbooks:4},options:{site:[['Sasti OC','Sasti OC']]},stats:{held:false,built:0},pulseBreakdownsError:''});
 assert.equal(await first,true);
 assert.deepEqual([asker.state.busy,asker.state.view,asker.state.answered,asker.state.answeredFilters,asker.state.totals],[false,{level:1,rows:'one'},one,'f',{logbooks:4}]);
 clock=5000;
 asker.press({key:'f|2',filtersKey:'f',state:two,body:body(two),token:'T'});
 assert.equal(asker.state.busy,true);
 assert.deepEqual(asker.state.view,{level:1,rows:'one'},'the step on screen stays while the next one loads');
 const third=asker.press({key:'f|3',filtersKey:'f',state:three,body:body(three),token:'T'});
 await tick();
 assert.equal(calls[1].aborted,true,'the press before is stopped');
 assert.equal(calls[2].aborted,false);
 calls[2].answer(200,{view:{level:2,rows:'three'},totals:{logbooks:4},stats:{held:true,readySince:Date.parse('2026-12-03T22:35:00.000Z')}});
 assert.equal(await third,true);
 assert.deepEqual([asker.state.view,asker.state.answered,asker.state.busy],[{level:2,rows:'three'},three,false]);
 assert.deepEqual(asker.state.options,{site:[['Sasti OC','Sasti OC']]},'the filter choices stay until the next ones come');
 assert.equal(seen.filter(s=>s.view?.rows==='two').length,0,'the stopped answer never shows');
 const bad=asker.press({key:'g|3',filtersKey:'g',state:three,body:body(three),token:'T'});
 await tick();
 calls[3].answer(400,{error:'Choose a valid date range of at most 366 days.'});
 assert.equal(await bad,false);
 assert.deepEqual([asker.state.error,asker.state.busy,asker.state.view],['Choose a valid date range of at most 366 days.',false,{level:2,rows:'three'}]);
 asker.press({key:'g|4',filtersKey:'g',state:one,body:body(one),token:'T'});
 assert.equal(asker.state.error,'','a new press clears the error');
 asker.stop();
 await tick();
 assert.equal(calls[4].aborted,true,'leaving the report stops its press');
 const broken=createStepsAsker({ask:(b,o)=>askTimingSteps(b,{...o,fetchImpl}),onChange:()=>{}});
 const lost=broken.press({key:'x',filtersKey:'x',state:one,body:body(one),token:'T'});
 await tick();
 calls[5].answer(502,{});
 await lost;
 assert.equal(broken.state.error,'Report data unavailable (502)');
});

test('the header says how long the report took, and whether it was ready or some mine-days were read now',()=>{
 assert.equal(servedLoadText({held:true,readySince:Date.parse('2026-12-02T22:35:00.000Z'),built:0},2400),'loaded in 2 s · ready since 04:05');
 assert.equal(servedLoadText({held:false,built:2,stored:28},6100),'loaded in 6 s · 2 mine-days updated now');
 assert.equal(servedLoadText({held:false,built:1,stored:29},6100),'loaded in 6 s · 1 mine-day updated now');
 assert.equal(servedLoadText({held:false,built:0,stored:30},900),'loaded in 1 s');
 assert.equal(servedLoadText(null,0),'');
 // The server sends the time as ISO text (timing-steps-engine.mjs). Found in the local preview, 3 Dec 2026: reading it as
 // a number threw "Invalid time value" and blanked the whole report at the second press.
 assert.equal(servedLoadText({held:true,readySince:'2026-12-02T22:35:00.000Z',built:0},2400),'loaded in 2 s · ready since 04:05');
 assert.equal(servedLoadText({held:true,readySince:'not a time',built:0},2400),'loaded in 2 s','a time it cannot read is left out, never an error');
});

test('a view is shown only by the step of its own kind',()=>{
 assert.equal(stepKind('timing',{mode:'load-unload'}),stepKind('timing',{mode:'unload-load'}),'the two delay views have one shape');
 assert.notEqual(stepKind('timing',{mode:'load-unload'}),stepKind('timing',{mode:'overlaps'}));
 assert.notEqual(stepKind('timing',{mode:'overlaps'}),stepKind('timing',{mode:'rows'}));
 assert.notEqual(stepKind('loading',{mode:'idle'}),stepKind('loading',{mode:'bd'}));
 assert.notEqual(stepKind('loading',{mode:'bd'}),stepKind('loading',{mode:'mismatch'}));
 assert.equal(stepKind('loading',null),'');
});

// The server sends a list that appears twice in a step view once (shared/timing-view-pack.mjs); the screen gets it back
// in both places.
test('a list the server sent once is in both places on screen',async()=>{
 const shared=[{site:'Sasti OC',count:2}];
 const view={level:3,slotPairs:shared,listed:{$same:'slotPairs'},shifts:{rows:shared,total:2},chosen:{$same:'shifts.rows'}};
 const asker=createStepsAsker({ask:async()=>({view,stats:{held:true}}),onChange:()=>{}});
 assert.equal(await asker.press({filtersKey:'k',state:{},body:{},token:'T'}),true);
 assert.deepEqual(asker.state.view.listed,shared);
 assert.deepEqual(asker.state.view.chosen,shared);
 assert.equal(asker.state.view.level,3);
});
