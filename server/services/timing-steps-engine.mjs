// The step reading of Trip Timing & Gap and Loading (Chart) (owner, 3 Dec 2026: "whenever somebody logs in, this data
// has to be pre-applied, so it will not take much of the time to open"). The browser used to download every card of the
// dates and work every step out itself (35 s for 22 Nov to 2 Dec on the dashboard). The server now holds one reading of
// the dates per site access, built from the 4 a.m. pieces, and answers each press with the open steps only, worked out
// with the same functions the screen used (shared/trip-timing-steps.mjs, shared/loading-machine-steps.mjs).
//
// A reading is held for as long as nothing in it changed: the route keys it by the marks of its cards, masters and
// batches (server/routes/timing-steps-api.mjs), so a card saved after 4 a.m. gives a new key and a new reading at the
// next press ("Show at once"). There is no time limit, so the reading built at 4 a.m. still answers at 9 a.m.; at most
// three are held, and a new reading of the same dates and sites lets the old one go.
//
// Like the Operations step reading (operations-steps-engine.mjs) it runs in a worker thread, so a big reading never holds
// the server's main thread; with no worker (or TIMING_STEPS_WORKER=0) the same engine runs on this thread.
import {threadId} from 'node:worker_threads';
import {performance} from 'node:perf_hooks';
import {siteAllowed} from '../../shared/log-book-access.mjs';
import {normalise,filterRecords,reportRecords,buildOperationReport,effectiveOperationFilters,operationFilterOptions} from '../../src/operations-report-model.mjs';
import {tripEntries,withExceptionTime,overlapPairs} from '../../shared/trip-timing-report.mjs';
import {machineShifts} from '../../shared/loading-machine-report.mjs';
import {timingView,overlapView,overlapMatcher} from '../../shared/trip-timing-steps.mjs';
import {loadingView,bdView,loadingMatcher} from '../../shared/loading-machine-steps.mjs';

export const TIMING_IDS=['timing','loading'];
const MAX_READINGS=3,MAX_BASES=6,MAX_VARIANTS=4;
// Open breakdowns count up to now: the machine shifts of Loading (Chart) are worked out again after five minutes.
export const MACHINE_SHIFTS_MS=5*60000;
export const FILTER_KEYS=['site','shift','asset','employee','workOrder','loading'];

// A small map that forgets its oldest entry.
function remember(map,key,make,limit){
 if(map.has(key))return map.get(key);
 const value=make();map.set(key,value);
 while(map.size>limit)map.delete(map.keys().next().value);
 return value;
}

export function createTimingEngine({now=()=>Date.now()}={}){
 const readings=new Map();
 // records: the cards as the server reads them ({id,book_no,book_type,data}); scope: the caller's sites.
 function load({key,slot,records=[],assets=[],shifts=[],batches=[],fleet=[],scope={sites:null},stats={}}){
  for(const [held,reading] of readings)if(held===key||reading.slot===slot)readings.delete(held);
  const mine=list=>list.filter(r=>siteAllowed(scope,r.site));
  readings.set(key,{slot,all:normalise(records.filter(r=>siteAllowed(scope,r.data?.location))),assets:mine(assets),shifts:mine(shifts),batches:mine(batches),fleet:mine(fleet),
   stats,readySince:new Date(now()).toISOString(),bases:new Map()});
  while(readings.size>MAX_READINGS)readings.delete(readings.keys().next().value);
  return {loaded:true,thread:threadId};
 }
 // One report with one set of filters: its cards, totals and "All rows" table, built once per reading.
 function baseOf(reading,id,filters){
  return remember(reading.bases,JSON.stringify([id,filters]),()=>{
   const effective=effectiveOperationFilters(id,filters);
   const selected=reportRecords(id,filterRecords(reading.all,effective));
   const report=buildOperationReport(id,selected,{assets:reading.assets,shifts:reading.shifts,cards:[],fleet:reading.fleet,batches:reading.batches,filters:effective,monthly:false});
   return {effective,selected,report,variants:new Map(),
    totals:{logbooks:selected.length,assets:new Set(selected.map(r=>r.assetId)).size,trips:selected.reduce((s,r)=>s+r.tripsTotal,0),reportRows:report.rows.length}};
  },MAX_BASES);
 }
 // Trip Timing: every trip of the cards, with the person's own exception time when that view is on.
 function tripsOf(reading,base,rules){
  const raw=remember(base.variants,'trips',()=>({entries:tripEntries(base.selected,{assets:reading.assets}),pairs:new Map()}),MAX_VARIANTS+1);
  if(!rules)return raw;
  return remember(base.variants,'rules|'+JSON.stringify(rules),()=>({entries:withExceptionTime(raw.entries,rules),pairs:new Map()}),MAX_VARIANTS+1);
 }
 // Loading (Chart): the machine shifts, with the Pulse breakdowns this person read when the report opened.
 function machinesOf(reading,base,pulse,pulseMark){
  const at=now();
  return remember(base.variants,'machines|'+pulseMark+'|'+Math.floor(at/MACHINE_SHIFTS_MS),()=>machineShifts(base.selected,{assets:reading.assets,fleet:reading.fleet,batches:reading.batches,
   filters:base.effective,pulseBreakdowns:pulse?.pulseBreakdowns??null,now:at}),MAX_VARIANTS);
 }
 function viewOf(reading,base,{id,filters,state,rules,pulse,pulseMark}){
  const mode=state.mode,loading=filters.loading||'';
  if(mode==='rows')return null;
  if(id==='timing'){
   const trips=tripsOf(reading,base,rules);
   if(mode==='overlaps'){
    const pairs=remember(trips.pairs,loading,()=>overlapPairs(trips.entries,{matches:overlapMatcher(loading)}),MAX_VARIANTS);
    return overlapView(trips.entries,{...state,loading,pairs});
   }
   return timingView(trips.entries,{...state,loading});
  }
  const entries=machinesOf(reading,base,pulse,pulseMark);
  if(mode==='bd'||mode==='mismatch')return bdView(loading?entries.filter(loadingMatcher(loading)):entries,state);
  return loadingView(entries,{...state,loading},base.selected);
 }
 // The answer to one press. A reading not held (never loaded, replaced, or the thread restarted) answers {missing:true}:
 // the route reads it and asks again.
 function answer({key,id,filters={},state={},rules=null,pulse=null,pulseMark='',options=false,rows=false}){
  const reading=readings.get(key);
  if(!reading)return {missing:true};
  const started=performance.now();
  const clean={from:filters.from||'',to:filters.to||'',...Object.fromEntries(FILTER_KEYS.map(k=>[k,String(filters[k]||'')]))};
  const base=baseOf(reading,id,clean);
  const view=viewOf(reading,base,{id,filters:clean,state:state||{},rules:Array.isArray(rules)&&rules.length?rules:null,pulse,pulseMark});
  return {view,totals:base.totals,
   ...(options?{options:{...operationFilterOptions(reading.all,{assets:reading.assets,shifts:reading.shifts},clean),
    loading:[...new Set(reading.all.flatMap(r=>(r.trips||[]).map(t=>t.equipmentName)))].sort().map(v=>[v,v])}}:{}),
   ...(rows?{rows:{columns:base.report.columns,rows:base.report.rows,note:base.report.note||''}}:{}),
   stats:{...reading.stats,buildMs:Math.round(performance.now()-started)},readySince:reading.readySince,thread:threadId};
 }
 return {load,answer,held:()=>readings.size};
}

// The main thread's side, as createStepsRunner (operations-steps-engine.mjs): one worker holding the engine, started on
// first use; a worker that cannot start or stops sends the work to an engine on this thread.
const WORKER_URL=new URL('./timing-steps-worker.mjs',import.meta.url);
export function createTimingRunner({createWorker=async()=>{const {Worker}=await import('node:worker_threads');return new Worker(WORKER_URL);},useWorker=process.env.TIMING_STEPS_WORKER!=='0',log=console}={}){
 let worker=null,starting=null,failures=0,local=null,nextId=1;
 const pending=new Map();
 const here=(op,input)=>new Promise((resolve,reject)=>{try{local||=createTimingEngine();resolve(local[op](input));}catch(error){reject(error);}});
 const lost=(which,error)=>{
  if(worker!==which)return;
  worker=null;failures++;
  if(error)log.error?.('Timing step worker stopped:',error?.message||String(error));
  for(const [id,job] of pending){pending.delete(id);here(job.op,job.input).then(job.resolve,job.reject);}
 };
 const ready=async()=>{
  if(!useWorker||failures>=3)return null;
  if(worker)return worker;
  starting||=(async()=>{
   try{
    const started=await createWorker();
    started.on('message',({id,result,error,status})=>{const job=pending.get(id);if(!job)return;pending.delete(id);error?job.reject(Object.assign(new Error(error),status?{status}:{})):job.resolve(result);});
    started.on('error',error=>lost(started,error));
    started.on('exit',code=>lost(started,code?new Error('exit code '+code):null));
    // After the listeners (adding one holds the thread again): the worker never keeps the server process alive.
    started.unref?.();
    worker=started;return started;
   }catch(error){failures=3;log.error?.('Timing step worker could not start; working on the main thread:',error?.message||String(error));return null;}
   finally{starting=null;}
  })();
  return starting;
 };
 return {
  async run(op,input){
   const target=await ready();
   if(!target)return here(op,input);
   return new Promise((resolve,reject)=>{
    const id=nextId++;pending.set(id,{op,input,resolve,reject});
    try{target.postMessage({id,op,input});}catch(error){pending.delete(id);here(op,input).then(resolve,reject);}
   });
  },
  status:()=>({worker:Boolean(worker),failures,waiting:pending.size}),
  async close(){const w=worker;worker=null;failures=3;if(w)await w.terminate();},
 };
}
