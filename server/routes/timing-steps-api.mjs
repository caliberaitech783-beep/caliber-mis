// POST /api/reports/timing/steps (owner, 3 Dec 2026): Trip Timing & Gap and Loading (Chart) ask the server for the
// steps that are open, as the twelve Operations step reports do (operations-steps-api.mjs), instead of downloading every
// card of the dates and working the steps out in the browser.
//
// Body: {id:'timing'|'loading', from, to, filters:{site,shift,asset,employee,workOrder,loading}, state:{the open steps},
//  view ('standard' for Trip Timing without the approved exception times; anything else is the approved view; the
//  exception times themselves are read here from the approved requests, never taken from the body), options (send the filter choices), rows (send the "All rows" table), fresh (Refresh: read again)}.
//
// The reading of the dates is held per site access and kept by its marks (readingMarks in logbook-pieces.mjs: the cards
// of the dates, the handover cards either side, the batches, the fleet and the masters). Each press reads the marks
// only: while they are the same the held reading answers at once; a card saved after 4 a.m. changes them, and that press
// reads again ("Show at once").
//
// 6 Dec 2026 (owner: pressing 281 in Step 1 "is not drilling down"; on live the press took 52 s with nothing on screen,
// because a card saved after the report opened made the press read all 11 days again): only the press that opens the
// report (options: the first one, new dates or filters) and Refresh read the marks. A press that opens a step under the
// ones on screen is answered from the reading held for the dates and sites, the one Step 1 came from, so the steps add
// up to each other and open at once. It reads the marks only when no reading is held (let go, or the thread restarted).
//
// Since the review of 3 Dec 2026 this thread only reads the database and passes bytes on (timing-steps-engine.mjs does
// the rest in its worker): the list of site-days with their fingerprints, then only the site-days the step thread does not
// hold (stored pieces as they are kept, the others as the text of their rows), and the answer goes out as the bytes the
// step thread wrote. A reading is read and answered in one step, so a press can no longer find it let go in between.
// The database reads go through the report lane, never kept there: the step thread keeps what it read.
//
// Loading (Chart) also needs Pulse's breakdowns. They are read for each person when the report opens (the press that asks
// for the filter choices, or Refresh) and kept for that person's next presses, as the browser kept them before.
import {createHash} from 'node:crypto';
import {siteAllowed} from '../../shared/log-book-access.mjs';
import {createTimingRunner,TIMING_IDS,FILTER_KEYS} from '../services/timing-steps-engine.mjs';
import {sendJsonWithBody} from '../services/chunked-json.mjs';

const validDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
const directLane={run:(_key,compute)=>compute()};
const MAX_PULSE_HELD=200,MAX_ROUNDS=4;
const sitesOf=scope=>scope?.sites==null?null:[...scope.sites].sort();
// The reading's key: the dates, the caller's sites and every mark (each list already sorted by readingMarks).
export const readingKey=(from,to,sites,marks)=>JSON.stringify([from,to,sites,marks.pieces,marks.edges,marks.batches,marks.fleet,marks.masters]);
const pulseMark=pulse=>createHash('sha1').update(JSON.stringify([pulse.pulseBreakdownsError||'',(pulse.pulseBreakdowns||[]).map(b=>JSON.stringify(b)).sort()])).digest('hex');
const notKept=()=>Object.assign(new Error('The report reading could not be kept. Press Refresh.'),{status:503});

// readMarks({from,to,scope})        the marks of the dates (readingMarks);
// readDayList(req,{from,to})        the site-days of the dates in req.logBookScope with their fingerprints, the partner
//                                   cards, masters, batches and fleet (timingDayList);
// readDays(req,{days,live})         those site-days' cards, stored piece or text (timingDays);
// readBreakdowns(login,{from,to,siteAllowed})  Pulse's breakdowns for that person, or null when Pulse is not connected.
// approvedRules({from,to,scope})    the approved exception rules (stops and breakfast versions) of the dates for that scope; read
//                                   only for the approved view of the timing report, at every press (not part of the held reading).
export function registerTimingSteps(app,{protect,ensure=async()=>{},lane=directLane,readMarks,readDayList,readDays,readBreakdowns=null,approvedRules=async()=>[],now=()=>Date.now(),runner=createTimingRunner()}){
 // Reads in progress, so that people asking for the same reading at once share one database read.
 const reading=new Map(),pulseHeld=new Map();
 let seq=0,laneSeq=0;
 const once=(key,task)=>{
  if(reading.has(key))return reading.get(key);
  const job=Promise.resolve().then(task).finally(()=>reading.delete(key));
  reading.set(key,job);
  return job;
 };
 const inLane=(name,task)=>lane.run(name+':'+(++laneSeq),task,{cache:false});
 // Reads the reading of `key` (taking every site-day the step thread holds) and answers `press` from it in one step.
 async function loadAnswer(req,{key,slot,from,to,rebuild},press){
  const mine=++seq,scope={sites:req.logBookScope?.sites??null};
  const list=await once('list|'+key+(rebuild?'|'+mine:''),()=>inLane('timing-list',()=>readDayList(req,{from,to})));
  const known=new Map(list.days.map(d=>[d.key,d])),sent=new Set();
  let days=list.days.map(({key:day,date,fingerprint})=>({key:day,date,fingerprint})),stored=0,built=0;
  for(let round=0;round<MAX_ROUNDS;round++){
   const result=await runner.run('loadAnswer',{key,slot,seq:mine,rebuild:Boolean(rebuild)&&round===0,scope,days,partners:list.partners,
    assets:list.assets,shifts:list.shifts,batches:list.batches,fleet:list.fleet,stats:{...list.stats,stored,built},press});
   if(!result.need)return result;
   const wanted=result.need.map(day=>known.get(day)).filter(Boolean);
   if(!wanted.length)break;
   // A site-day sent before and still not usable (a piece that would not unpack) is read live.
   const live=wanted.filter(d=>sent.has(d.key)).map(d=>d.key);
   const got=await once('days|'+key+'|'+JSON.stringify([result.need,live]),()=>inLane('timing-days',()=>readDays(req,{days:wanted,live})));
   const data=new Map(got.days.map(d=>[d.key,d]));
   for(const day of data.keys())sent.add(day);
   days=days.map(d=>data.get(d.key)||{key:d.key,date:d.date,fingerprint:d.fingerprint});
   stored+=got.stats?.stored||0;built+=got.stats?.built||0;
  }
  throw notKept();
 }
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
 // The key and slot of the reading of the dates for one site access, from its marks now.
 async function ready(req,{from,to}){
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
   const scope={sites:req.logBookScope?.sites??null},sites=sitesOf(scope),slot=JSON.stringify([from,to,sites]);
   const filters={from,to,...Object.fromEntries(FILTER_KEYS.map(k=>[k,String(b.filters?.[k]||'')]))};
   const state=b.state&&typeof b.state==='object'&&!Array.isArray(b.state)?b.state:{};
   // Trip Timing's exception time is the approved one, read here for the caller's sites and never taken from the body;
   // read at every press (not part of the held reading), so a new approval shows on the next press.
   const view=b.view==='standard'?'standard':'approved';
   // Loading (Chart) draws the machines' breakdowns; Trip Timing's approved view takes a vehicle's own breakdown out of
   // its trips and gaps (29 Dec 2026). The Standard view shows every trip as written and reads no breakdowns.
   const pulse=id==='loading'||id==='timing'&&view==='approved'?await pulseFor(req,{from,to,sites,scope,refresh:fresh||options}):null;
   const rules=id==='timing'&&view==='approved'?await approvedRules({from,to,scope:req.logBookScope}):null;
   const asked={id,filters,state,rules:rules?.length?rules:null,pulse:pulse?.pulse||null,pulseMark:pulse?.mark||'',options,rows:b.rows===true};
   // A step under the ones on screen: from the reading held for these dates and sites, without reading the marks.
   let held=true,result=fresh||options?{missing:true}:await runner.run('respond',{...asked,slot});
   if(result.missing){
    const {key}=await ready(req,{from,to}),press={...asked,key};
    held=!fresh;result=fresh?{missing:true}:await runner.run('respond',press);
    // Not held (first opening, a card changed, Refresh, or a restarted thread): read and answer in one step.
    if(result.missing){held=false;result=await loadAnswer(req,{key,slot,from,to,rebuild:fresh},press);}
   }
   const {stats={},readySince,thread}=result.meta||{};
   res.set('Cache-Control','no-store');
   await sendJsonWithBody(res,{id,range:from+'|'+to,exceptions:asked.rules||[],pulseBreakdownsError:pulse?.pulse?.pulseBreakdownsError||'',
    stats:{stored:stats.stored??0,built:stats.built??0,cached:stats.cached??0,readMs:stats.listMs??0,buildMs:stats.buildMs??0,ms:now()-started,held,readySince,worker:thread!==0}},result.body);
  }catch(error){if(error.status&&!res.headersSent)return res.status(error.status).json({error:error.message});next(error);}
 });
 // The 4 a.m. run (report-prebuild.mjs): read the all-mines reading of the dates now, so the first open of the day is held.
 async function prime({from,to}){
  const req={logBookScope:{sites:null},session:{login:''}};
  const {key,slot}=await ready(req,{from,to});
  const press={key,id:'timing',filters:{from,to},state:{mode:'rows'}};
  const held=await runner.run('respond',press);
  if(held.missing)await loadAnswer(req,{key,slot,from,to,rebuild:false},press);
  return {key,held:!held.missing};
 }
 return {runner,prime};
}
