// POST /api/reports/manpower/ot-steps (Stage 2b of "every report ready at 4 a.m.", 4 Dec 2026; spec
// docs/superpowers/specs/2026-12-03-4am-report-prebuild-design.md §8.6, §8.9): OT & Multiple Duties asks the server for
// the steps on screen, as Trip Timing & Gap does (timing-steps-api.mjs), instead of downloading the whole OT answer of the
// dates (about 143 MB on live for a month of every site) and working every step out in the browser.
//
// Body: {from, to, filters:{site, shift, batch, employee, asset}, mode ('dates' Date by shift | 'shift' Shift-wise),
//  logBook ('' | VLB | ELB | LMV), pick (the open steps), options (send the filter lists), fresh (Refresh: read again),
//  exceptions (send the Manpower Data Review list), dayFile (send the Dhruv day sheets), linked (the duty id of a REVIEW
//  row: send its linked duties)}.
// Answer: {range, mode, sites, view, exceptionCount, generatedAt, notes, options?, exceptions?, dayFile?, linked?,
//  stats:{held, ms, readySince, worker, …}}.
//
// Each press plans the reading of the dates from the kept date pieces (readOtWeeks in manpower-report-api.mjs: the plan is
// kept 15 s, so the presses of one open read the database once). The reading's key is made of its dates' keys: while it
// is the same, the OT step thread answers from the reading it holds; a card saved since gives a new key, and that press
// joins the dates again. A Refresh plans again, and the presses after it use that plan. This thread only reads the
// database and passes bytes on: the step thread (ot-steps-engine.mjs) joins, keeps and answers.
//
// Date by shift marks the REVIEW rows resolved (R6) with the resolutions of the dates read at each press for the caller's
// sites, never taken from the body; Shift-wise does not show them and reads none.
import {manpowerFilters} from '../rules/manpower-report.mjs';
import {createOtStepsRunner} from '../services/ot-steps-engine.mjs';
import {sendJsonWithBody} from '../services/chunked-json.mjs';
import {OT_MODES,OT_LOG_BOOKS} from '../../shared/ot-steps.mjs';

const FILTER_KEYS=['site','shift','batch','employee','asset'];
const plain=value=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value);
const refused=message=>Object.assign(new Error(message),{status:400});
const notKept=()=>Object.assign(new Error('The report reading could not be kept. Press Refresh.'),{status:503});

// readReading(req, filters, {fresh})   the plan of the dates for the caller's sites (otReading): {key, slot, seq, days, filters, scope, stats};
// readResolutions({from, to, scope})   the resolutions of the dates for those sites, each with `valid` (validResolutions in ot-review.mjs);
// noteScope(sites)                      notes the site list for the 4 a.m. warm (report-scopes.mjs).
export function registerOtSteps(app,{protect,ensure=async()=>{},readReading,readResolutions=async()=>[],noteScope=()=>{},now=()=>Date.now(),runner=createOtStepsRunner()}){
 // Readings being joined now, by key: a press that misses the same reading meanwhile waits for it, then is answered from it.
 const loading=new Map();
 // The health page (performance.otSteps): held, the readings the step thread held at its last reply; loads, the joins asked
 // of it (a press that missed, or the 4 a.m. prime) and lastLoadMs the time of the last; failures, the joins that failed.
 let heldNow=0,loads=0,lastLoadMs=0,failures=0;
 const noteHeld=result=>{const held=result?.meta?.held??result?.held;if(Number.isInteger(held))heldNow=held;return result;};
 const respond=press=>runner.run('respond',press).then(noteHeld);
 // op loadAnswer: join the reading (or take it as held) and answer the press; op load: join it and answer nothing.
 async function join(reading,op,press){
  const started=now();
  const job=runner.run(op,{key:reading.key,slot:reading.slot,seq:reading.seq,days:reading.days,filters:reading.filters,scope:reading.scope,stats:reading.stats,...(press?{press}:{})});
  const settled=job.then(()=>{},()=>{});
  loading.set(reading.key,settled);
  try{const result=noteHeld(await job);loads+=1;lastLoadMs=now()-started;return result;}
  catch(error){failures+=1;throw error;}
  finally{if(loading.get(reading.key)===settled)loading.delete(reading.key);}
 }
 async function answer(reading,press,fresh){
  if(!fresh){const held=await respond(press);if(!held.missing)return {result:held,held:true};}
  const waiting=loading.get(reading.key);
  if(waiting){await waiting;const held=await respond(press);if(!held.missing)return {result:held,held:true};}
  return {result:await join(reading,'loadAnswer',press),held:false};
 }
 const readable=reading=>Boolean(reading?.key)&&Array.isArray(reading.days)&&!reading.days.some(day=>!day?.json);
 app.post('/api/reports/manpower/ot-steps',...protect,async(req,res,next)=>{
  try{
   const b=plain(req.body)?req.body:{},given=plain(b.filters)?b.filters:{},logBook=b.logBook??'';
   if(!OT_MODES.includes(b.mode))throw refused('Choose Date by shift or Shift-wise.');
   if(!OT_LOG_BOOKS.includes(logBook))throw refused('Choose VLB, ELB, LMV, DLB (Drill) or every log book.');
   if(b.pick!==undefined&&!plain(b.pick))throw refused('The open steps could not be read. Press Refresh.');
   const filters=manpowerFilters({from:b.from,to:b.to,...Object.fromEntries(FILTER_KEYS.map(key=>[key,given[key]??'']))});
   await ensure();
   noteScope(req.logBookScope?.sites??null);
   const started=now(),fresh=b.fresh===true;
   const reading=await readReading(req,filters,{fresh});
   if(!readable(reading))throw notKept();
   const resolved=b.mode==='dates'?(await readResolutions({from:filters.from,to:filters.to,scope:req.logBookScope})).filter(row=>row.valid).map(row=>[row.dutyKey,row]):null;
   // stay: a press that does not open the report (no choices asked, not Refresh) keeps to the reading held for its slot.
   const press={key:reading.key,slot:reading.slot,stay:b.options!==true&&!fresh,mode:b.mode,from:filters.from,to:filters.to,site:filters.site,logBook,pick:b.pick||{},options:b.options===true,
    exceptions:b.exceptions===true,dayFile:b.dayFile===true,linked:typeof b.linked==='string'?b.linked.slice(0,400):'',...(resolved?{resolved}:{})};
   const {result,held}=await answer(reading,press,fresh);
   const {stats={},readySince,thread}=result.meta||{};
   res.set('Cache-Control','no-store');
   await sendJsonWithBody(res,{range:filters.from+'|'+filters.to,stats:{held,ms:now()-started,readySince,worker:thread!==0,
    dates:stats.dates??0,datesBuilt:stats.datesBuilt??0,joinMs:stats.joinMs??0,stepMs:stats.stepMs??0}},result.body);
  }catch(error){if(error.status&&!res.headersSent)return res.status(error.status).json({error:error.message});next(error);}
 });
 // The 4 a.m. run (report-prebuild.mjs, through otWarmReads): joins the every-site reading of the dates on the step thread
 // and answers nothing, so the first press of the morning with the default filters is held. The plan is read as a press
 // reads it; a reading being joined for a press meanwhile is waited for, then only kept.
 async function prime({from,to}){
  const reading=await readReading({query:{},logBookScope:{sites:null},session:{login:''},warm:true},manpowerFilters({from,to}),{fresh:false});
  if(!readable(reading))throw notKept();
  const waiting=loading.get(reading.key);
  if(waiting)await waiting;
  await join(reading,'load');
  return {key:reading.key,held:heldNow};
 }
 const stats=()=>{const thread=runner.status?.()||{};return {held:heldNow,worker:Boolean(thread.worker),waiting:thread.waiting??0,loads,lastLoadMs,failures};};
 return {runner,prime,stats};
}

// The 4 a.m. warm's reads (report-scopes.mjs runWarm; manpower-report-api.mjs warm) with the OT step reading primed: once
// the every-site OT pieces of the dates are built, that reading is joined on the step thread (otSteps.prime). A site
// list's warm primes nothing: the thread keeps few readings (ot-steps-engine.mjs), and every-site is the one most opened.
// A prime that fails is logged; the pieces are built, so the warm read still counts as made.
export function otWarmReads(reads,otSteps,{log=console}={}){
 return {...reads,ot:async input=>{
  const result=await reads.ot(input);
  if(input.sites==null)await otSteps.prime({from:input.from,to:input.to}).catch(error=>log.warn?.('Report warm: the OT step reading was not primed: '+(error?.message||error)));
  return result;
 }};
}
