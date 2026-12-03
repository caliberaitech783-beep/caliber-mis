// The step engine of Trip Timing & Gap and Loading (Chart) (3 Dec 2026): the server holds one reading of the dates and
// answers each press with the open steps. Every answer must be what the screen works out from the same cards.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createTimingEngine,createTimingRunner,timingWorkerOptions} from '../server/services/timing-steps-engine.mjs';
import {packView,restoreView} from '../shared/timing-view-pack.mjs';
import {packJson} from '../server/rules/packed-json.mjs';
import {linkWithPartners} from '../shared/vlb-trip-handover.mjs';
import {logBooksForTiming} from '../server/rules/timing-card-fields.mjs';
import {normalise,filterRecords,reportRecords,buildOperationReport,operationFilterOptions} from '../src/operations-report-model.mjs';
import {MODES,GROUPS,BANDS,tripEntries,withExceptionTime,addExceptionRule} from '../shared/trip-timing-report.mjs';
import {BANDS as IDLE_BANDS,machineShifts} from '../shared/loading-machine-report.mjs';
import {EVERY,timingView,overlapView} from '../shared/trip-timing-steps.mjs';
import {loadingView,bdView,loadingMatcher} from '../shared/loading-machine-steps.mjs';
import {reading,SITES,DATES} from './helpers/report-steps-reading.mjs';

const NOW=Date.parse('2026-12-01T06:00:00.000Z');
const {rows,assets}=reading();
const FILTERS={from:DATES[0],to:DATES[2],site:'',shift:'',asset:'',employee:'',workOrder:'',loading:''};
const PULSE=[{ref:'BD-P1',site:SITES[0],siteKey:'sasti oc',door:'EX2',equipment:'SAMPLE EXCAVATOR',reg:'',chassis:'CH01',start:'2026-11-28T03:00:00.000Z',end:'2026-11-28T04:00:00.000Z',status:'Restored',reason:'Hose'}];
const json=value=>JSON.parse(JSON.stringify(value));

// What the screen works out from the same cards (src/operations-reports.jsx, TripTimingReport, LoadingMachineReport).
function screen(id,filters,state,{rules=null,pulse=null,now=NOW}={}){
 const all=normalise(rows),selected=reportRecords(id,filterRecords(all,filters));
 const report=buildOperationReport(id,selected,{assets,shifts:[],cards:[],fleet:[],batches:[],pulseBreakdowns:pulse,filters,monthly:false});
 const totals={logbooks:selected.length,assets:new Set(selected.map(r=>r.assetId)).size,trips:selected.reduce((s,r)=>s+r.tripsTotal,0),reportRows:report.rows.length};
 const options={...operationFilterOptions(all,{assets,shifts:[]},filters),loading:[...new Set(all.flatMap(r=>(r.trips||[]).map(t=>t.equipmentName)))].sort().map(v=>[v,v])};
 let view=null;
 if(id==='timing'){
  const raw=tripEntries(selected,{assets}),entries=rules?withExceptionTime(raw,rules):raw;
  if(state.mode==='overlaps')view=overlapView(entries,{...state,loading:filters.loading});
  else if(state.mode!=='rows')view=timingView(entries,{...state,loading:filters.loading});
 }else{
  const entries=machineShifts(selected,{assets,fleet:[],batches:[],filters,pulseBreakdowns:pulse,now});
  if(state.mode==='bd'||state.mode==='mismatch')view=bdView(filters.loading?entries.filter(loadingMatcher(filters.loading)):entries,state);
  else if(state.mode!=='rows')view=loadingView(entries,{...state,loading:filters.loading},selected);
 }
 return json({view,totals,options,rows:{columns:report.columns,rows:report.rows,note:report.note||''}});
}

function engineFor(clock={now:NOW}){
 const engine=createTimingEngine({now:()=>clock.now});
 engine.load({key:'k',slot:'s',records:rows,assets,shifts:[],batches:[],fleet:[],scope:{sites:null},stats:{stored:9,built:0,readMs:4}});
 return engine;
}

test('every Trip Timing step, with and without the exception time and the filters, is the screen\'s own working',()=>{
 const engine=engineFor();
 const rules=addExceptionRule([],{from:'06:20',to:'06:50',reason:'Blasting',site:'',slot:'',where:'All sites'}).rules;
 let compared=0;
 const check=(filters,state,extra={})=>{
  const press={key:'k',id:'timing',filters,state,rules:extra.rules||null,options:true,rows:true};
  const got=json(engine.answer(press)),want=screen('timing',filters,state,extra);
  assert.deepEqual(got.view,want.view,JSON.stringify([filters,state]));
  assert.deepEqual([got.totals,got.options,got.rows],[want.totals,want.options,want.rows]);
  compared++;return got.view;
 };
 for(const filters of [FILTERS,{...FILTERS,loading:'EX1'},{...FILTERS,site:SITES[1]}])for(const rulesOn of [false,true]){
  const extra=rulesOn?{rules}:{};
  check(filters,{mode:'rows'},extra);
  const pairs=check(filters,{mode:'overlaps'},extra);
  if(pairs.sites.rows[0]){const two=check(filters,{mode:'overlaps',site:EVERY},extra);check(filters,{mode:'overlaps',site:EVERY,slot:{key:EVERY},box:'driver'},extra);
   const listed=check(filters,{mode:'overlaps',site:EVERY,slot:{key:EVERY}},extra).listed;if(listed[0])assert.equal(check(filters,{mode:'overlaps',site:EVERY,slot:{key:EVERY},pairId:listed[0].id},extra).level,4);assert.ok(two.slots);}
  for(const mode of Object.keys(MODES))for(const band of ['',BANDS[0].key]){
   const one=check(filters,{mode,band},extra);
   const site=one.sites.rows[0]?.key||EVERY;
   const two=check(filters,{mode,band,site},extra);
   const slot={key:two.shifts.rows[0]?.key||EVERY};
   const three=check(filters,{mode,band,site,slot},extra);
   const category={key:three.categories.rows[0]?.key||EVERY};
   for(const group of Object.keys(GROUPS)){
    const four=check(filters,{mode,band,site,slot,category,group},extra);
    const item={group,key:four.lines.rows[0]?.key||EVERY};
    const five=check(filters,{mode,band,site,slot,category,group,item},extra);
    if(five.delayed[0])assert.equal(check(filters,{mode,band,site,slot,category,group,item,card:five.delayed[0].recordId},extra).level,6);
   }
  }
  // The largest step: All sites → All dates → All categories → All delays.
  const largest=check(filters,{mode:'load-unload',site:EVERY,slot:{key:EVERY},category:{key:EVERY},item:{group:'driver',key:EVERY}},extra);
  assert.equal(largest.level,5);
 }
 assert.ok(compared>150,compared+' answers compared');
});

test('every Loading (Chart) step and BD tab, with Pulse read now and the filters, is the screen\'s own working',()=>{
 const engine=engineFor();
 let compared=0;
 const check=(filters,state,pulse=null)=>{
  const press={key:'k',id:'loading',filters,state,pulse:pulse&&{pulseBreakdowns:pulse,pulseBreakdownsError:''},pulseMark:pulse?'p1':'',options:true,rows:true};
  const got=json(engine.answer(press)),want=screen('loading',filters,state,{pulse});
  assert.deepEqual(got.view,want.view,JSON.stringify([filters,state,Boolean(pulse)]));
  assert.deepEqual([got.totals,got.options,got.rows],[want.totals,want.options,want.rows]);
  compared++;return got.view;
 };
 for(const filters of [FILTERS,{...FILTERS,loading:'EX2'},{...FILTERS,site:SITES[2]}])for(const pulse of [null,PULSE]){
  check(filters,{mode:'rows'},pulse);
  for(const only of ['','ok',IDLE_BANDS[0].key,'breakdown']){
   const one=check(filters,{mode:'idle',only},pulse);
   const site=one.sites.rows[0]?.key||EVERY;
   const two=check(filters,{mode:'idle',only,site},pulse);
   for(const slot of [null,{key:two.shifts.rows[0]?.key}].filter(s=>!s||s.key)){
    const three=check(filters,{mode:'idle',only,site,slot},pulse);
    const category={key:three.categories.rows[0]?.key||EVERY};
    const four=check(filters,{mode:'idle',only,site,slot,category,chartAll:Boolean(slot)},pulse);
    for(const row of [four.machines.rows[0],four.machines.rows.find(r=>r.state!=='running'),four.machines.total].filter(Boolean)){
     const item={key:row.total?EVERY:row.key};
     const five=check(filters,{mode:'idle',only,site,slot,category,item},pulse);
     const down=five.notWorked.find(e=>(e.bdRequests||[]).length);
     if(down)check(filters,{mode:'idle',only,site,slot,category,item,bdShift:down.id},pulse);
     if(five.lines[0])check(filters,{mode:'idle',only,site,slot,category,item,card:five.lines[0].to.recordId},pulse);
    }
   }
  }
  for(const mode of ['bd','mismatch']){
   const one=check(filters,{mode},pulse);
   const two=check(filters,{mode,site:EVERY},pulse);
   const four=check(filters,{mode,site:EVERY,category:{key:EVERY}},pulse);
   const five=check(filters,{mode,site:EVERY,category:{key:EVERY},item:{key:EVERY}},pulse);
   if(five.shiftLines[0])check(filters,{mode,site:EVERY,category:{key:EVERY},item:{key:EVERY},line:five.shiftLines[0].id},pulse);
   assert.ok(one.sites&&two.shifts&&four.machines);
  }
 }
 assert.ok(compared>150,compared+' answers compared');
});

test('an open breakdown keeps counting: the held machine shifts are worked out again after five minutes',()=>{
 const clock={now:NOW};
 const engine=engineFor(clock);
 const open=state=>json(engine.answer({key:'k',id:'loading',filters:FILTERS,state}));
 const five=open({mode:'idle',site:EVERY,category:{key:EVERY},item:{key:EVERY}});
 const down=five.view.notWorked.find(e=>(e.bdRequests||[]).some(r=>r.ongoing));
 assert.ok(down,'the made-up reading has a breakdown still open in Pulse');
 const state={mode:'idle',site:EVERY,category:{key:EVERY},item:{key:EVERY},bdShift:down.id};
 const before=open(state).view.bdRows.find(r=>r.ongoing).totalMinutes;
 clock.now+=10*60000;
 const after=open(state).view.bdRows.find(r=>r.ongoing).totalMinutes;
 assert.equal(Math.round(after-before),10);
 assert.deepEqual(open(state).view,screen('loading',FILTERS,state,{now:clock.now}).view);
});

test('a reading is held until another one of the same dates and sites replaces it, at most three at a time',()=>{
 const engine=createTimingEngine();
 const load=(key,slot)=>engine.load({key,slot,records:rows.slice(0,5),assets,scope:{sites:null}});
 const press=key=>engine.answer({key,id:'timing',filters:FILTERS,state:{}});
 load('a1','a');
 assert.ok(press('a1').view,'no time limit: the 4 a.m. reading is still held hours later');
 load('a2','a');
 assert.deepEqual(press('a1'),{missing:true},'a card changed: the old reading of the same dates is let go');
 load('b','b');load('c','c');load('d','d');
 assert.equal(engine.held(),3);
 assert.deepEqual(press('a2'),{missing:true},'the oldest is dropped');
 assert.ok(press('d').view);
 assert.equal(press('d').readySince,press('d').readySince);
});

test('a site login\'s reading keeps only its mine, even when the cards read carry others',()=>{
 const engine=createTimingEngine({now:()=>NOW});
 // Scope keys are canonical site names (shared/site-location.mjs): Sasti OC is 'sasti ob'.
 engine.load({key:'k',slot:'s',records:rows,assets,scope:{sites:['sasti ob']}});
 const got=json(engine.answer({key:'k',id:'timing',filters:FILTERS,state:{mode:'load-unload'},options:true}));
 assert.deepEqual(got.view.sites.rows.map(r=>r.site),[SITES[0]]);
 assert.deepEqual(got.options.site.map(([v])=>v),[SITES[0]]);
 assert.ok(got.options.asset.every(([id])=>assets.find(a=>a.id===id).site===SITES[0]));
});

test('the reading is worked in a worker thread; with TIMING_STEPS_WORKER=0, or no worker, on this thread, with the same answer',async t=>{
 const input={key:'k',slot:'s',records:rows,assets,scope:{sites:null},stats:{stored:1}};
 const state={mode:'load-unload',site:EVERY,slot:{key:EVERY},category:{key:EVERY},item:{group:'driver',key:EVERY}};
 const press={key:'k',id:'timing',filters:FILTERS,state,options:true};
 const worker=createTimingRunner();t.after(()=>worker.close());
 await worker.run('load',input);
 const inWorker=await worker.run('answer',press);
 assert.notEqual(inWorker.thread,0,'answered by the worker');
 const off=createTimingRunner({useWorker:false});
 await off.run('load',input);
 const here=await off.run('answer',press);
 assert.equal(here.thread,0);
 assert.deepEqual(json({...inWorker,thread:0,stats:null,readySince:''}),json({...here,thread:0,stats:null,readySince:''}));
 assert.deepEqual(json(here.view),screen('timing',FILTERS,state).view);
 const previous=process.env.TIMING_STEPS_WORKER;process.env.TIMING_STEPS_WORKER='0';
 try{const env=createTimingRunner();await env.run('load',input);assert.equal((await env.run('answer',press)).thread,0);}
 finally{if(previous===undefined)delete process.env.TIMING_STEPS_WORKER;else process.env.TIMING_STEPS_WORKER=previous;}
});

// Review of 3 Dec 2026: the step thread keeps each site-day by its fingerprint, answers a press in the same step as it
// reads, writes the answer's text itself, and keeps its memory inside limits.
const dayList=(list=rows)=>{
 const byDay=new Map();
 for(const row of list){const key=row.data.location+'|'+row.data.bookDate;if(!byDay.has(key))byDay.set(key,{key,date:row.data.bookDate,fingerprint:'f1',rows:[]});byDay.get(key).rows.push(row);}
 return [...byDay.values()];
};
const bare=days=>days.map(({key,date,fingerprint})=>({key,date,fingerprint}));
const bodyOf=result=>JSON.parse(Buffer.from(result.body).toString());
const PRESS={id:'timing',filters:FILTERS,state:{mode:'load-unload',site:EVERY}};

test('the step thread asks only for the site-days it does not hold, and answers from text, packed pieces or held days alike',()=>{
 const engine=createTimingEngine({now:()=>NOW});
 const days=dayList();
 const input={key:'k1',slot:'s',seq:1,partners:'[]',assets,scope:{sites:null},press:PRESS};
 assert.deepEqual(engine.loadAnswer({...input,days:bare(days)}).need.sort(),days.map(d=>d.key).sort());
 const sent=days.map((d,i)=>i%2?{...bare([d])[0],text:JSON.stringify(d.rows)}:{...bare([d])[0],piece:new Uint8Array(packJson(JSON.stringify(d.rows)))});
 const first=engine.loadAnswer({...input,days:sent});
 assert.ok(first.body instanceof Uint8Array,'the answer goes over as bytes the step thread wrote');
 // What the reading gave before: the cards linked as timingReading linked them.
 const old=createTimingEngine({now:()=>NOW});
 old.load({key:'o',slot:'o',records:logBooksForTiming([...linkWithPartners(rows.filter(r=>r.book_type==='vehicle'),[]),...rows.filter(r=>r.book_type!=='vehicle')]),assets,scope:{sites:null}});
 const want=json(old.answer({key:'o',...PRESS}));
 assert.deepEqual(restoreView(bodyOf(first).view),want.view);
 assert.deepEqual(bodyOf(first).totals,want.totals);
 // A card changed on one site-day: the next reading needs that site-day only.
 const changed=bare(days).map((d,i)=>i===0?{...d,fingerprint:'f2'}:d);
 assert.deepEqual(engine.loadAnswer({...input,key:'k2',seq:2,days:changed}).need,[days[0].key]);
 const second=engine.loadAnswer({...input,key:'k2',seq:2,days:changed.map((d,i)=>i===0?{...d,text:JSON.stringify(days[0].rows)}:d)});
 assert.deepEqual(restoreView(bodyOf(second).view),want.view);
 assert.equal(engine.respond({key:'k1',...PRESS}).missing,true,'the older reading of the same dates and sites was let go');
});

test('a reading read later than another of the same dates and sites never replaces it, but still answers its own press',()=>{
 const engine=createTimingEngine({now:()=>NOW});
 const days=dayList(),full=bare(days).map((d,i)=>({...d,text:JSON.stringify(days[i].rows)}));
 const input={slot:'s',partners:'[]',assets,scope:{sites:null},days:full,press:PRESS};
 engine.loadAnswer({...input,key:'new',seq:5});
 assert.ok(engine.loadAnswer({...input,key:'old',seq:4}).body,'the older one answers its press');
 assert.ok(engine.respond({key:'new',...PRESS}).body,'the newer one is still held');
 assert.equal(engine.respond({key:'old',...PRESS}).missing,true);
});

test('memory: readings are let go oldest-unused first beyond the size allowed or after hours unused; held site-days too',()=>{
 const clock={now:NOW};
 const days=dayList(),text=days.map(d=>JSON.stringify(d.rows)),size=text.reduce((s,t)=>s+t.length,0);
 const engine=createTimingEngine({now:()=>clock.now,limits:{readingBytes:size*2.5,dayBytes:size*1.5,readingIdleMs:3600000,dayIdleMs:7200000}});
 const load=(key,slot)=>engine.loadAnswer({key,slot,seq:1,partners:'[]',assets,scope:{sites:null},days:bare(days).map((d,i)=>({...d,text:text[i]})),press:PRESS});
 load('a','a');load('b','b');
 assert.ok(engine.respond({key:'a',...PRESS}).body,'a press keeps a reading in use');
 load('c','c');
 assert.equal(engine.held(),2,'three readings are more than the size allowed');
 assert.equal(engine.respond({key:'b',...PRESS}).missing,true,'the one unused longest went');
 assert.ok(engine.respond({key:'a',...PRESS}).body);
 assert.ok(engine.daysHeld().bytes<=size*1.5);
 clock.now+=3600001;engine.prune();
 assert.equal(engine.held(),0,'nothing is held an hour unused');
 assert.ok(engine.daysHeld().count>0,'the site-days stay longer');
 clock.now+=7200001;engine.prune();
 assert.deepEqual(engine.daysHeld(),{count:0,bytes:0});
});

test('the same list twice in a view goes over once and comes back the same',()=>{
 const engine=engineFor();
 for(const [id,state] of [['loading',{mode:'idle',site:EVERY,category:{key:EVERY},item:{key:EVERY}}],['timing',{mode:'overlaps',site:EVERY,slot:{key:EVERY}}],['timing',{mode:'load-unload',site:EVERY}]]){
  const view=engine.answer({key:'k',id,filters:FILTERS,state}).view;
  const packed=packView(view),sent=JSON.stringify(packed);
  assert.ok(sent.length<JSON.stringify(view).length,id+' '+state.mode+' is smaller');
  assert.deepEqual(restoreView(JSON.parse(sent)),json(view));
 }
 assert.deepEqual(restoreView(null),null);
});

test('a worker that runs out of memory fails the presses it had, never moving them onto the server\'s own thread',async()=>{
 const made=[];
 const fake=()=>{const handlers={};const w={on:(event,fn)=>{handlers[event]=fn;return w;},unref(){},postMessage(){},terminate:async()=>{},emit:(event,value)=>handlers[event]?.(value)};made.push(w);return w;};
 const runner=createTimingRunner({createWorker:async()=>fake(),log:{error(){}}});
 const pending=runner.run('respond',{key:'k'});
 await new Promise(r=>setImmediate(r));
 made[0].emit('error',Object.assign(new Error('heap'),{code:'ERR_WORKER_OUT_OF_MEMORY'}));
 await assert.rejects(pending,error=>error.status===503&&/fewer dates/.test(error.message));
 runner.run('respond',{key:'k'});await new Promise(r=>setImmediate(r));
 assert.equal(made.length,2,'the next press starts a new worker');
 assert.equal(timingWorkerOptions({}).resourceLimits.maxOldGenerationSizeMb,2048);
 assert.equal(timingWorkerOptions({TIMING_STEPS_WORKER_MB:'3072'}).resourceLimits.maxOldGenerationSizeMb,3072);
});

test('in the worker thread the answer\'s bytes come back whole',async t=>{
 const worker=createTimingRunner();t.after(()=>worker.close());
 const days=dayList(),full=bare(days).map((d,i)=>({...d,text:JSON.stringify(days[i].rows)}));
 const got=await worker.run('loadAnswer',{key:'w',slot:'w',seq:1,partners:'[]',assets,scope:{sites:null},days:full,press:PRESS});
 assert.notEqual(got.meta.thread,0);
 const here=createTimingRunner({useWorker:false});
 const local=await here.run('loadAnswer',{key:'w',slot:'w',seq:1,partners:'[]',assets,scope:{sites:null},days:full,press:PRESS});
 assert.deepEqual(bodyOf(got),bodyOf(local));
});

// GitHub's check of PR 726 (4 Dec 2026): the worker never keeps the server process alive, but a press waiting for its
// answer must; with nothing else open the process ended before the answer came ("unsettled top-level await").
test('a press waiting for the worker keeps the process alive until it is answered; an idle worker does not',async t=>{
 const {spawnSync}=await import('node:child_process');
 const {mkdtemp,writeFile,rm}=await import('node:fs/promises');
 const os=await import('node:os');const path=await import('node:path');
 const engine=new URL('../server/services/timing-steps-engine.mjs',import.meta.url).href;
 const dir=await mkdtemp(path.join(os.tmpdir(),'timing-hold-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const file=path.join(dir,'press.mjs');
 await writeFile(file,`import {createTimingRunner} from ${JSON.stringify(engine)};
const runner=createTimingRunner();
const held=await runner.run('held',{});
console.log('answered '+JSON.stringify(held));`);
 // No close(): once answered, the idle worker must let the process end by itself (else the 30 s timeout).
 const run=spawnSync(process.execPath,[file],{encoding:'utf8',timeout:30000});
 assert.equal(run.status,0,run.stderr);
 assert.match(run.stdout,/answered/);
});
