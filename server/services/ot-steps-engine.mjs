// The step reading of OT & Multiple Duties (Stage 2b of "every report ready at 4 a.m.", 4 Dec 2026; spec
// docs/superpowers/specs/2026-12-03-4am-report-prebuild-design.md §8.6, §8.9). The browser used to receive the whole OT
// answer of the dates (about 143 MB for a month of every site) and work every step out itself. This thread now joins the
// kept date pieces once (otAnswerOf, the same join the old answer used), holds the joined reading, and answers each
// press with the steps on screen only, worked out with the same functions the screen used (shared/ot-steps.mjs).
//
// As the Trip Timing step thread (timing-steps-engine.mjs):
//  - the route keys a reading by the keys of its date pieces (server/routes/ot-steps-api.mjs), so a card saved later
//    gives a new key and a new reading at the next press; a reading of the same dates and sites read later (a higher
//    seq) is never replaced by an older one;
//  - a press is read and answered in one step (loadAnswer): a reading is never let go between the two;
//  - the answer leaves as the bytes of its JSON, written here;
//  - memory has limits: at most 3 readings, OT_STEPS_READINGS_MB of piece text (300 MB unless set), and a reading unused
//    for 4 hours is let go; the worker has a heap limit (OT_STEPS_WORKER_MB, 1536 MB unless set) and a worker that runs
//    out of memory fails its presses (503) and never moves them onto the server's own thread.
// With no worker (or OT_STEPS_WORKER=0) the same engine runs on this thread.
import {threadId} from 'node:worker_threads';
import {performance} from 'node:perf_hooks';
import {otAnswerOf} from '../rules/manpower-week.mjs';
import {otStepsAnswer} from '../../shared/ot-steps.mjs';
import {unpackJson} from '../rules/packed-json.mjs';
import {createTimingRunner} from './timing-steps-engine.mjs';

const MAX_READINGS=3;
const mb=value=>Number(value)>0?Number(value)*1e6:0;
export const otStepsLimits=(env=process.env)=>({readingBytes:mb(env.OT_STEPS_READINGS_MB)||300e6,readingIdleMs:4*3600000});
// What a reading keeps of the joined answer: what the steps read, and what the answer sends besides. The attendance
// lists of the other Manpower views (attendanceEquipment, attendanceShifts, hrChanges) are let go at once.
const KEPT=['filters','otDuties','ot','otSites','attendanceSites','exceptions','notes','options','generatedAt'];

export function createOtStepsEngine({now=()=>Date.now(),limits={},join=otAnswerOf}={}){
 const {readingBytes,readingIdleMs}={...otStepsLimits(),...limits};
 const readings=new Map();
 let joins=0,answers=0;
 const touch=(key,reading)=>{readings.delete(key);readings.set(key,reading);reading.usedAt=now();};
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
 }
 // days: [{date, json}] in date order, each the stored piece (packed bytes or JSON text); scope: the caller's sites.
 function place({key,slot,seq=0,days=[],filters={},scope={sites:null},stats={}}){
  const started=performance.now(),texts=days.map(({date,json})=>({date,json:unpackJson(json)}));
  const joined=join({days:texts,filters,scope,generatedAt:new Date(now()).toISOString()});joins++;
  const reading={slot,seq,bytes:texts.reduce((sum,day)=>sum+day.json.length,0),usedAt:now(),readySince:new Date(now()).toISOString(),
   report:Object.fromEntries(KEPT.filter(field=>field in joined).map(field=>[field,joined[field]])),
   stats:{...stats,dates:days.length,joinMs:Math.round(performance.now()-started)}};
  for(const [held,other] of readings)if(held!==key&&other.slot===slot&&other.seq>seq)return reading;
  for(const [held,other] of readings)if(held===key||other.slot===slot)readings.delete(held);
  readings.set(key,reading);
  prune(key);
  return reading;
 }
 function load(input){
  prune();
  const held=readings.get(input.key);
  if(held)touch(input.key,held);else place(input);
  return {loaded:true,thread:threadId,held:readings.size};
 }
 function answerFrom(reading,press){
  const started=performance.now(),{report}=reading;
  const steps=otStepsAnswer(report,press);answers++;
  return {...steps,generatedAt:report.generatedAt,notes:report.notes||[],...(press.options?{options:report.options}:{}),
   stats:{...reading.stats,stepMs:Math.round(performance.now()-started)},readySince:reading.readySince,thread:threadId,held:readings.size};
 }
 // held: the readings this thread holds after the answer (the health page's performance.otSteps).
 function serialise({stats,readySince,thread,held,...body}){
  return {meta:{stats,readySince,thread,held},body:new TextEncoder().encode(JSON.stringify(body))};
 }
 // The answer to one press. A reading not held (never loaded, let go, or the thread restarted) answers {missing:true}:
 // the route reads the pieces and asks again with loadAnswer.
 // press.stay (a step press of an open, review of Stage 2b, 5 Dec 2026): while the reading of its key is not held, the one
 // held for its slot (the caller's sites and filters) answers it. A card saved anywhere today gives a new key, and the
 // screen used to keep what it opened until Refresh; the next open (the press that asks the choices) or Refresh joins it.
 function respond(press){
  prune();
  let key=press.key,reading=readings.get(key);
  if(!reading&&press.stay&&press.slot)for(const [held,other] of readings)if(other.slot===press.slot){key=held;reading=other;break;}
  if(!reading)return {missing:true};
  touch(key,reading);
  return serialise(answerFrom(reading,press));
 }
 // Joins (or takes as held) the reading of input.key and answers input.press from it in the same step.
 function loadAnswer({press,...input}){
  prune();
  let reading=readings.get(input.key)||null;
  if(reading)touch(input.key,reading);else reading=place(input);
  return serialise(answerFrom(reading,{...press,key:input.key}));
 }
 const heldBytes=()=>{let total=0;for(const reading of readings.values())total+=reading.bytes;return total;};
 return {load,respond,loadAnswer,prune,held:()=>readings.size,reading:key=>readings.get(key)?.report||null,
  stats:()=>({held:readings.size,bytes:heldBytes(),joins,answers})};
}

// The main thread's side: one worker holding the engine, started on first use (createTimingRunner, with this engine).
const WORKER_URL=new URL('./ot-steps-worker.mjs',import.meta.url);
export const otWorkerOptions=(env=process.env)=>({resourceLimits:{maxOldGenerationSizeMb:Number(env.OT_STEPS_WORKER_MB)>0?Number(env.OT_STEPS_WORKER_MB):1536}});
export function createOtStepsRunner({createWorker=async()=>{const {Worker}=await import('node:worker_threads');return new Worker(WORKER_URL,otWorkerOptions());},
 useWorker=process.env.OT_STEPS_WORKER!=='0',log=console,engine=createOtStepsEngine}={}){
 return createTimingRunner({createWorker,useWorker,log,engine,name:'OT'});
}
