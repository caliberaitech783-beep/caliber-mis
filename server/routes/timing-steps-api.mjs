// POST /api/reports/timing/steps (owner, 3 Dec 2026): Trip Timing & Gap and Loading (Chart) ask the server for the
// steps that are open, as the twelve Operations step reports do (operations-steps-api.mjs), instead of downloading every
// card of the dates and working the steps out in the browser.
//
// Body: {id:'timing'|'loading', from, to, filters:{site,shift,asset,employee,workOrder,loading}, state:{the open steps},
//  rules (Trip Timing's exception time, when the person's personalised view is on: kept on their device, never stored
//  here), options (send the filter choices), rows (send the "All rows" table), fresh (Refresh: read again)}.
//
// The reading of the dates is held per site access and kept by its marks (readingMarks in logbook-pieces.mjs: the cards
// of the dates, the handover cards either side, the batches, the fleet and the masters). Each press reads the marks
// only: while they are the same the held reading answers at once; a card saved after 4 a.m. changes them, and that press
// reads again, from the pieces plus a live read of the changed site-days ("Show at once").
//
// Loading (Chart) also needs Pulse's breakdowns. They are read for each person when the report opens (the press that asks
// for the filter choices, or Refresh) and kept for that person's next presses, as the browser kept them before.
import {createHash} from 'node:crypto';
import {siteAllowed} from '../../shared/log-book-access.mjs';
import {createTimingRunner,TIMING_IDS,FILTER_KEYS} from '../services/timing-steps-engine.mjs';

const validDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
const directLane={run:(_key,compute)=>compute()};
const MAX_PULSE_HELD=200;
const sitesOf=scope=>scope?.sites==null?null:[...scope.sites].sort();
// The reading's key: the dates, the caller's sites and every mark (each list already sorted by readingMarks).
export const readingKey=(from,to,sites,marks)=>JSON.stringify([from,to,sites,marks.pieces,marks.edges,marks.batches,marks.fleet,marks.masters]);
const pulseMark=pulse=>createHash('sha1').update(JSON.stringify([pulse.pulseBreakdownsError||'',(pulse.pulseBreakdowns||[]).map(b=>JSON.stringify(b)).sort()])).digest('hex');

// readMarks({from,to,scope})  the marks of the dates (readingMarks);
// readReading(req,{from,to})  the reading of the dates inside req.logBookScope (timingReading without Pulse);
// readBreakdowns(login,{from,to,siteAllowed})  Pulse's breakdowns for that person, or null when Pulse is not connected.
export function registerTimingSteps(app,{protect,ensure=async()=>{},lane=directLane,readMarks,readReading,readBreakdowns=null,now=()=>Date.now(),runner=createTimingRunner()}){
 // A reading being read, so that people asking for the same dates and sites at once share one database read.
 const loading=new Map(),pulseHeld=new Map();
 const load=(req,{key,slot,from,to,fresh})=>{
  if(loading.has(key))return loading.get(key);
  const scope={sites:req.logBookScope?.sites??null};
  const job=lane.run('timing-steps'+JSON.stringify([key,fresh?now():0]),async()=>{
   const started=now();
   const body=await readReading(req,{from,to});
   return runner.run('load',{key,slot,records:body.records,assets:body.assets,shifts:body.shifts,batches:body.batches,fleet:body.fleet,scope,stats:{...body.stats,readMs:now()-started}});
  }).finally(()=>loading.delete(key));
  loading.set(key,job);
  return job;
 };
 const pulseFor=async(req,{from,to,sites,scope,refresh})=>{
  if(!readBreakdowns){const pulse={pulseBreakdowns:null,pulseBreakdownsError:'Pulse is not connected.'};return {pulse,mark:pulseMark(pulse)};}
  const login=req.session?.login||req.session?.name||'',key=JSON.stringify([login,from,to,sites]);
  if(!refresh&&pulseHeld.has(key))return pulseHeld.get(key);
  const pulse=await readBreakdowns(login,{from,to,siteAllowed:site=>siteAllowed(scope,site)});
  const value={pulse,mark:pulseMark(pulse)};
  pulseHeld.delete(key);pulseHeld.set(key,value);
  while(pulseHeld.size>MAX_PULSE_HELD)pulseHeld.delete(pulseHeld.keys().next().value);
  return value;
 };
 // The reading of the dates for one site access, read now unless it is held under the same marks.
 async function ready(req,{from,to,fresh=false}){
  const scope={sites:req.logBookScope?.sites??null},sites=sitesOf(scope);
  const marks=await readMarks({from,to,scope});
  return {key:readingKey(from,to,sites,marks),slot:JSON.stringify([from,to,sites]),scope,sites};
 }
 app.post('/api/reports/timing/steps',...protect,async(req,res,next)=>{
  try{
   const b=req.body&&typeof req.body==='object'?req.body:{},id=String(b.id||''),from=String(b.from||''),to=String(b.to||'');
   if(!TIMING_IDS.includes(id))return res.status(400).json({error:'This report has no steps here.'});
   if(!validDate(from)||!validDate(to)||from<'2026-11-01'||to<from||(Date.parse(to)-Date.parse(from))/86400000>365)return res.status(400).json({error:'Choose a valid date range of at most 366 days.'});
   await ensure();
   const started=now(),fresh=b.fresh===true,options=b.options===true;
   const {key,slot,scope,sites}=await ready(req,{from,to});
   const filters={from,to,...Object.fromEntries(FILTER_KEYS.map(k=>[k,String(b.filters?.[k]||'')]))};
   const pulse=id==='loading'?await pulseFor(req,{from,to,sites,scope,refresh:fresh||options}):null;
   const state=b.state&&typeof b.state==='object'&&!Array.isArray(b.state)?b.state:{};
   const press={key,id,filters,state,rules:id==='timing'&&Array.isArray(b.rules)?b.rules:null,pulse:pulse?.pulse||null,pulseMark:pulse?.mark||'',options,rows:b.rows===true};
   let held=!fresh,answer=fresh?{missing:true}:await runner.run('answer',press);
   // Not held (first opening, a card changed, Refresh, or a restarted thread): read once, then answer.
   if(answer.missing){held=false;await load(req,{key,slot,from,to,fresh});answer=await runner.run('answer',press);}
   if(answer.missing)throw Object.assign(new Error('The report reading could not be kept. Press Refresh.'),{status:503});
   const {stats={},readySince,thread,...body}=answer;
   res.set('Cache-Control','no-store');
   res.json({id,range:from+'|'+to,...body,pulseBreakdownsError:pulse?.pulse?.pulseBreakdownsError||'',
    stats:{stored:stats.stored??0,built:stats.built??0,readMs:stats.readMs??0,buildMs:stats.buildMs??0,ms:now()-started,held,readySince,worker:thread!==0}});
  }catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error);}
 });
 // The 4 a.m. run (report-prebuild.mjs): read the all-mines reading of the dates now, so the first open of the day is held.
 async function prime({from,to}){
  const req={logBookScope:{sites:null},session:{login:''}};
  const {key,slot}=await ready(req,{from,to});
  const held=await runner.run('answer',{key,id:'timing',filters:{from,to},state:{mode:'rows'}});
  if(held.missing)await load(req,{key,slot,from,to,fresh:false});
  return {key,held:!held.missing};
 }
 return {runner,prime};
}
