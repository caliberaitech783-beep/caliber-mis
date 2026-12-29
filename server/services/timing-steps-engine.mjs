// The step reading of Trip Timing & Gap and Loading (Chart) (owner, 3 Dec 2026: "whenever somebody logs in, this data
// has to be pre-applied, so it will not take much of the time to open"). The browser used to download every card of the
// dates and work every step out itself (35 s for 22 Nov to 2 Dec on the dashboard). The server now holds one reading of
// the dates per site access, built from the 4 a.m. pieces, and answers each press with the open steps only, worked out
// with the same functions the screen used (shared/trip-timing-steps.mjs, shared/loading-machine-steps.mjs).
//
// A reading is held for as long as nothing in it changed: the route keys it by the marks of its cards, masters and
// batches (server/routes/timing-steps-api.mjs), so a card saved after 4 a.m. gives a new key and a new reading at the
// next press ("Show at once").
//
// Since the review of 3 Dec 2026 this thread does all the heavy work, and the server's main thread none of it:
//  - the cards come as each site-day's stored piece (packed) or as the text of its rows; this thread unpacks and parses
//    them, links the handover trips (with the partner cards the server read as text) and keeps each site-day by its
//    fingerprint, so a card saved later sends only its own site-day across;
//  - a press is read and answered in one step (loadAnswer): a reading is never let go between the two;
//  - the answer leaves as the bytes of its JSON, written here (the same list twice goes once, shared/timing-view-pack.mjs);
//  - memory has limits: readings and site-days are let go oldest-unused first beyond the size allowed and after hours
//    unused, and the worker itself has a heap limit; a worker that runs out of memory fails its presses (503) and never
//    moves them onto the server's own thread.
// With no worker (or TIMING_STEPS_WORKER=0) the same engine runs on this thread.
import {threadId} from 'node:worker_threads';
import {performance} from 'node:perf_hooks';
import {siteAllowed} from '../../shared/log-book-access.mjs';
import {normalise,filterRecords,reportRecords,buildOperationReport,effectiveOperationFilters,operationFilterOptions} from '../../src/operations-report-model.mjs';
import {tripEntries,withExceptionTime,withBreakdownTime,overlapPairs} from '../../shared/trip-timing-report.mjs';
import {machineShifts} from '../../shared/loading-machine-report.mjs';
import {timingView,overlapView,overlapMatcher} from '../../shared/trip-timing-steps.mjs';
import {loadingView,bdView,loadingMatcher} from '../../shared/loading-machine-steps.mjs';
import {linkWithPartners} from '../../shared/vlb-trip-handover.mjs';
import {packView} from '../../shared/timing-view-pack.mjs';
import {logBooksForTiming} from '../rules/timing-card-fields.mjs';
import {unpackJson} from '../rules/packed-json.mjs';

export const TIMING_IDS=['timing','loading'];
const MAX_READINGS=3,MAX_BASES=4,MAX_VARIANTS=4;
// Open breakdowns count up to now: the machine shifts of Loading (Chart) are worked out again after five minutes.
export const MACHINE_SHIFTS_MS=5*60000;
export const FILTER_KEYS=['site','shift','asset','employee','workOrder','loading'];
// The size allowed is counted in bytes of the cards' text (about 11 MB a day for every mine): readings 200 MB (one
// reading of every mine for 11 days and several site readings), site-days 240 MB. A reading unused for 4 hours and a
// site-day unused for 8 hours are let go, so the reading of 4 a.m. is still held at 8 a.m.
const mb=value=>Number(value)>0?Number(value)*1e6:0;
export const timingLimits=(env=process.env)=>({readingBytes:mb(env.TIMING_READINGS_MB)||200e6,dayBytes:mb(env.TIMING_DAYS_MB)||240e6,
 readingIdleMs:4*3600000,dayIdleMs:8*3600000});

// A small map that forgets its oldest-unused entry.
function remember(map,key,make,limit){
 if(map.has(key)){const value=map.get(key);map.delete(key);map.set(key,value);return value;}
 const value=make();map.set(key,value);
 while(map.size>limit)map.delete(map.keys().next().value);
 return value;
}
const byDateThenId=(a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:a[1]-b[1];

export function createTimingEngine({now=()=>Date.now(),limits={}}={}){
 const {readingBytes,dayBytes,readingIdleMs,dayIdleMs}={...timingLimits(),...limits};
 const readings=new Map(),days=new Map();
 let dayTotal=0;
 const touch=(map,key,value)=>{map.delete(key);map.set(key,value);value.usedAt=now();};
 const dropDay=key=>{const day=days.get(key);if(day){days.delete(key);dayTotal-=day.bytes;}};
 // Lets go what was not used for a while, then the oldest-unused beyond the number and size allowed. `keep` stays.
 function prune(keep=null){
  const at=now();
  for(const [key,reading] of readings)if(key!==keep&&at-reading.usedAt>readingIdleMs)readings.delete(key);
  let total=0;for(const reading of readings.values())total+=reading.bytes;
  for(const [key,reading] of readings){
   if(readings.size<=MAX_READINGS&&total<=readingBytes)break;
   if(key===keep)continue;
   readings.delete(key);total-=reading.bytes;
  }
  for(const [key,day] of days)if(at-day.usedAt>dayIdleMs)dropDay(key);
 }
 // The held site-days beyond the size allowed, oldest-unused first; the site-days of the reading being read stay.
 function trimDays(pinned){
  for(const key of [...days.keys()]){
   if(dayTotal<=dayBytes)break;
   if(!pinned.has(key))dropDay(key);
  }
 }
 // The site-days of a reading: those sent now (rows, the text of the rows, or a stored piece) are parsed and held by
 // their fingerprint; the others are taken from those held. `need` names the ones neither sent nor held.
 function takeDays(list){
  const need=[],parts=[];let bytes=0,cached=0;
  for(const day of list){
   let held=days.get(day.key);
   if(held&&held.fingerprint!==day.fingerprint)held=null;
   if(held){cached++;touch(days,day.key,held);}
   else if(day.rows||day.text!==undefined||day.piece){
    try{
     const text=day.rows?null:day.text!==undefined?day.text:unpackJson(day.piece);
     const rows=day.rows||JSON.parse(text);
     if(!Array.isArray(rows))throw new Error('not a list of cards');
     dropDay(day.key);
     held={fingerprint:day.fingerprint,rows,bytes:text?text.length:0,usedAt:now()};
     days.set(day.key,held);dayTotal+=held.bytes;
    }catch{held=null;}
   }
   if(!held){need.push(day.key);continue;}
   parts.push({date:day.date,rows:held.rows});bytes+=held.bytes;
  }
  return {need,parts,bytes,cached};
 }
 // records: the cards as the server reads them ({id,book_no,book_type,data}), linked; scope: the caller's sites.
 // A reading of the same dates and sites read later (a higher seq) is never replaced by this one: this one then answers
 // its own press and is let go.
 function place({key,slot,seq=0,records=[],assets=[],shifts=[],batches=[],fleet=[],scope={sites:null},stats={},bytes=0}){
  const mine=list=>list.filter(r=>siteAllowed(scope,r.site));
  const reading={slot,seq,bytes,usedAt:now(),all:normalise(records.filter(r=>r&&siteAllowed(scope,r.data?.location))),assets:mine(assets),shifts:mine(shifts),
   batches:mine(batches),fleet:mine(fleet),stats,readySince:new Date(now()).toISOString(),bases:new Map()};
  for(const [held,other] of readings)if(held!==key&&other.slot===slot&&other.seq>seq)return reading;
  for(const [held,other] of readings)if(held===key||other.slot===slot)readings.delete(held);
  readings.set(key,reading);
  prune(key);
  return reading;
 }
 // The reading from site-days, as timingReading (logbook-pieces.mjs) reads it: book date then id, the caller's sites,
 // the handover trips linked with the partner cards, the scan details left out.
 function build({parts,partners,scope={sites:null},...input}){
  const ordered=parts.flatMap(part=>part.rows.map(row=>[part.date,Number(row.id),row])).sort(byDateThenId).map(entry=>entry[2]);
  const visible=ordered.filter(r=>siteAllowed(scope,r.data?.location));
  const partnerRows=typeof partners==='string'?JSON.parse(partners):(partners||[]);
  const linked=linkWithPartners(visible.filter(r=>r.book_type==='vehicle'),partnerRows);
  const records=logBooksForTiming([...linked,...visible.filter(r=>r.book_type!=='vehicle')].filter(Boolean));
  return place({...input,scope,records});
 }
 function load(input){place(input);return {loaded:true,thread:threadId};}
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
 // Trip Timing: every trip of the cards, with the approved exception times (the rules the route read) unless the Standard view is asked.
 // `pulse` (the approved view only): the vehicle's own breakdowns in Pulse are taken out first.
 function tripsOf(reading,base,rules,pulse=null,pulseMark=''){
  const raw=remember(base.variants,'trips',()=>({entries:tripEntries(base.selected,{assets:reading.assets}),pairs:new Map()}),MAX_VARIANTS+1);
  const down=pulse?.pulseBreakdowns?.length?remember(base.variants,'down|'+pulseMark,()=>({entries:withBreakdownTime(raw.entries,pulse.pulseBreakdowns,{assets:reading.assets,now:now()}),pairs:new Map()}),MAX_VARIANTS+1):raw;
  if(!rules)return down;
  return remember(base.variants,'rules|'+(down===raw?'':pulseMark+'|')+JSON.stringify(rules),()=>({entries:withExceptionTime(down.entries,rules),pairs:new Map()}),MAX_VARIANTS+1);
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
   const trips=tripsOf(reading,base,rules,pulse,pulseMark);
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
 function answerFrom(reading,{id,filters={},state={},rules=null,pulse=null,pulseMark='',options=false,rows=false}){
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
 // The answer to one press, as plain data. A reading not held (never loaded, let go, or the thread restarted) answers
 // {missing:true}: the route reads it and asks again.
 // A press that names no key but a slot (6 Dec 2026) opens a step under the ones on screen: it is answered from the reading
 // held for those dates and sites, the one Step 1 on screen came from, whatever was saved since.
 function answer(press){
  let key=press.key,reading=key?readings.get(key):null;
  if(!key&&press.slot)for(const [held,other] of readings)if(other.slot===press.slot){key=held;reading=other;}
  if(!reading)return {missing:true};
  touch(readings,key,reading);
  return answerFrom(reading,press);
 }
 // The same, as the bytes of its JSON written here; the route sends them on as they are.
 function serialise({stats,readySince,thread,...body}){
  body.view=packView(body.view);
  return {meta:{stats,readySince,thread},body:new TextEncoder().encode(JSON.stringify(body))};
 }
 function respond(press){
  prune();
  const got=answer(press);
  return got.missing?got:serialise(got);
 }
 // Reads (or takes as held) the reading of input.key and answers input.press from it in the same step. {need:[keys]}
 // when site-days are neither sent nor held: the route reads those and asks again.
 function loadAnswer({press,rebuild=false,...input}){
  prune();
  let reading=rebuild?null:readings.get(input.key)||null;
  if(reading)touch(readings,input.key,reading);
  else if(input.records)reading=place(input);
  else{
   const list=input.days||[],pinned=new Set(list.map(d=>d.key));
   const got=takeDays(list);
   if(got.need.length){trimDays(pinned);return {need:got.need};}
   reading=build({...input,parts:got.parts,bytes:got.bytes,stats:{...input.stats,cached:got.cached}});
   trimDays(pinned);
  }
  return serialise(answerFrom(reading,{...press,key:input.key}));
 }
 return {load,answer,respond,loadAnswer,prune,held:()=>readings.size,daysHeld:()=>({count:days.size,bytes:dayTotal})};
}

// The main thread's side, as createStepsRunner (operations-steps-engine.mjs): one worker holding the engine, started on
// first use, with a heap limit (TIMING_STEPS_WORKER_MB, 2048 MB unless set). A worker that cannot start sends the work to
// an engine on this thread. A worker that stops fails the presses it had (503) and the next press starts a new one; one
// that ran out of memory is never replaced by this thread's engine, which has no limit but the server's own.
const WORKER_URL=new URL('./timing-steps-worker.mjs',import.meta.url);
export const timingWorkerOptions=(env=process.env)=>({resourceLimits:{maxOldGenerationSizeMb:Number(env.TIMING_STEPS_WORKER_MB)>0?Number(env.TIMING_STEPS_WORKER_MB):2048}});
const TOO_LARGE='This report needed more memory than it may use. Choose fewer dates or one site, then press Refresh.';
const STOPPED='The report thread stopped. Press Refresh.';
// `engine` and `name` let another step thread use the same runner (OT & Multiple Duties, ot-steps-engine.mjs).
export function createTimingRunner({createWorker=async()=>{const {Worker}=await import('node:worker_threads');return new Worker(WORKER_URL,timingWorkerOptions());},useWorker=process.env.TIMING_STEPS_WORKER!=='0',log=console,
 engine=createTimingEngine,name='Timing'}={}){
 let worker=null,starting=null,failures=0,outOfMemory=false,local=null,nextId=1;
 const pending=new Map();
 const here=(op,input)=>new Promise((resolve,reject)=>{try{local||=engine();resolve(local[op](input));}catch(error){reject(error);}});
 // An idle worker never keeps the server process alive; a press waiting for its answer does (PR 726's check on GitHub:
 // with nothing else open the process ended before the answer came).
 const hold=which=>{if(pending.size)which?.ref?.();else which?.unref?.();};
 const lost=(which,error)=>{
  if(worker!==which)return;
  worker=null;
  const memory=error?.code==='ERR_WORKER_OUT_OF_MEMORY';
  if(memory)outOfMemory=true;else failures++;
  if(error)log.error?.(name+' step worker stopped:',error?.message||String(error));
  for(const [id,job] of pending){pending.delete(id);job.reject(Object.assign(new Error(memory?TOO_LARGE:STOPPED),{status:503}));}
 };
 const ready=async()=>{
  if(!useWorker||failures>=3&&!outOfMemory)return null;
  if(worker)return worker;
  starting||=(async()=>{
   try{
    const started=await createWorker();
    started.on('message',({id,result,error,status})=>{const job=pending.get(id);if(!job)return;pending.delete(id);hold(started);error?job.reject(Object.assign(new Error(error),status?{status}:{})):job.resolve(result);});
    started.on('error',error=>lost(started,error));
    started.on('exit',code=>lost(started,code?new Error('exit code '+code):null));
    // After the listeners (adding one holds the thread again): the worker never keeps the server process alive.
    started.unref?.();
    worker=started;return started;
   }catch(error){failures=3;log.error?.(name+' step worker could not start; working on the main thread:',error?.message||String(error));return null;}
   finally{starting=null;}
  })();
  return starting;
 };
 return {
  async run(op,input){
   const target=await ready();
   if(!target){
    if(outOfMemory)throw Object.assign(new Error(TOO_LARGE),{status:503});
    return here(op,input);
   }
   return new Promise((resolve,reject)=>{
    const id=nextId++;pending.set(id,{op,input,resolve,reject});hold(target);
    try{target.postMessage({id,op,input});}catch(error){pending.delete(id);hold(target);reject(Object.assign(new Error(STOPPED),{status:503}));}
   });
  },
  status:()=>({worker:Boolean(worker),failures,outOfMemory,waiting:pending.size}),
  async close(){const w=worker;worker=null;failures=3;if(w)await w.terminate();},
 };
}
