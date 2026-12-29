import './log-book-readability.css';
import SmartSelect from './smart-select.jsx';
import ManpowerReports from './manpower-reports.jsx';
import ProductionReports from './production-reports.jsx';
import MeterContinuityReport from './meter-continuity-report.jsx';
import BatchStatusReport from './batch-status-report.jsx';
import SavedReportSteps,{CLOSED_STEPS} from './saved-report-steps.jsx';
import {exportDayLogbooks} from './day-logbook-export.mjs';
import DayLogbookView from './day-logbook-view.jsx';
import {hasReportSteps} from './saved-report-steps-model.mjs';
import {stepReport,stepAnswer,stepOpening} from './saved-report-steps-answer.mjs';
import {stepsInBrowser} from '../shared/browser-steps.mjs';
import TripTimingReport from './trip-timing-report.jsx';
import {canAskTripException} from '../shared/mis-application-access.mjs';
// The same 900 px line the menu uses (main.jsx responsiveMobile), so the link and the menu agree on a phone.
const misView=()=>typeof window!=='undefined'&&window.matchMedia?.('(max-width: 900px)').matches?'mobile':'desktop';
import LoadingMachineReport from './loading-machine-report.jsx';
import ShiftChartReport from './shift-chart-report.jsx';
import PerformanceMarksReport from './performance-marks-report.jsx';
import ShiftEdgeReport from './shift-edge-report.jsx';
import React,{useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {useTimingSteps,servedLoadText,stepKind} from './timing-steps-client.mjs';
import {operationReports,requirements,normalise,filterRecords,reportRecords,buildOperationReport,operationFilterOptions} from './operations-report-model.mjs';
import './operations-reports.css';
import {encodeDateRange,parseDateRange} from './date-range-filter.mjs';
import {monthStartDate} from '../shared/operational-start.mjs';
import {shiftDisplayName} from '../shared/shift-master.mjs';
import {sameSite,shiftChoices,siteChoices} from '../shared/report-filter-options.mjs';
import {loadClockText,loadTimeKey,loadedText,rangeDays,rememberLoadTime,usualLoadTime} from './report-load-clock.mjs';
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
// The dashboard shows two of these reports at once (Trip Timing & Gap and Loading Equipment-wise). They ask for the same
// dates, so the second one shares the first one's reading of the log books instead of reading the month again. A reading
// is shared for one minute; Refresh always reads again. It is stopped only when no screen is waiting for it any more.
const sharedReadings=new Map();
// parts 'logbooks': the log books with their trip rows, without the scanned cards (Trip Timing & Gap, Loading Equipment-wise);
// '' reads the other reports' data. Since 16 Nov 2026 the full reading keeps only the trip counts of each trip row, so it can
// no longer serve a screen that needs the log books with their trip rows: each kind of reading is held apart.
const OPERATIONS_LOGBOOKS_ONLY=new Set(['timing','loading','shift-chart','marks','shift-edge']);
// Shift Chart (All Machines) (owner, 9 Dec 2026) is worked out in the browser only, from the same download as Loading
// (Chart): dates longer than the browser keeps are refused with a line, they are never asked of the server step by step.
// Performers · Marks out of 100 (owner, 10 Dec 2026) is worked out the same way, from the same download, and so is
// Shift Loss & Tipper Match (owner, 15 Dec 2026).
const BROWSER_ONLY=new Set(['shift-chart','marks','shift-edge']);
// The reading of a step report that works its steps out in the browser (owner, 6 Dec 2026: "do the same old way for
// loading chart also and all the connected report"): the step records of the dates (VLB, ELB, LMV and DLB cards cut down
// to what the step reports read), with the scanned cards for the Scans report. GET /api/reports/operations/steps-reading.
const STEP_PARTS='steps',STEP_PARTS_CARDS='steps-cards';
const isStepParts=parts=>parts===STEP_PARTS||parts===STEP_PARTS_CARDS;
// Refresh reads the step reading again on the server too (fresh=1); the other readings are read as before.
const readingAddress=(from,to,parts,fresh)=>isStepParts(parts)
 ?'/api/reports/operations/steps-reading?'+new URLSearchParams({from,to,...(parts===STEP_PARTS_CARDS?{cards:'1'}:{}),...(fresh?{fresh:'1'}:{})})
 :'/api/reports/operations?'+new URLSearchParams(parts?{from,to,parts}:{from,to});
// One list for a download with no approved exception time, so the report does not work its trips out again at each draw.
const NO_TRIP_EXCEPTIONS=[];
// The answer is read piece by piece so the loading clock can say how much has arrived (16 Nov 2026). A browser without
// a readable stream reads it whole, as before.
async function readReportJson(response,onBytes){
 const reader=response.body?.getReader?.();
 try{
  if(!reader)return await response.json();
  const pieces=[];let received=0;
  for(;;){const {done,value}=await reader.read();if(done)break;pieces.push(value);received+=value.byteLength;onBytes(received);}
  return JSON.parse(await new Blob(pieces).text());
 }catch(error){
  // More cards than a browser can hold in one piece (about 500 MB of text): say so, not "Invalid string length".
  if(response.ok&&(error instanceof RangeError||error?.name==='NotReadableError'))throw Error('These dates hold more cards than the browser can open at once. Choose fewer days.');
  // A refused request may carry no JSON (a gateway page): say the report is unavailable, not a parse error.
  if(response.ok||error?.name==='AbortError')throw error;
  return {};
 }
}
function operationsData(from,to,token,fresh,parts=''){
 const base=from+'|'+to+'|'+token,usable=held=>held&&Date.now()-held.at<=60000;
 const key=base+'|'+parts;let entry=sharedReadings.get(key);
 if(!entry||fresh||!usable(entry)){
  const controller=new AbortController(),reading={at:Date.now(),users:0,done:false,controller,progress:{phase:'waiting',received:0},stats:null,listeners:new Set()};
  // Each change of step (waiting → receiving → building) is told to the loading clocks at once; the bytes they read every half second.
  const step=phase=>{reading.progress={...reading.progress,phase};for(const listener of reading.listeners){try{listener();}catch{/* a closed screen */}}};
  reading.promise=fetch(readingAddress(from,to,parts,fresh),{headers:{Authorization:`Bearer ${token}`},signal:controller.signal}).then(async response=>{
   step('receiving');
   const result=await readReportJson(response,received=>{reading.progress={phase:'receiving',received};});
   if(!response.ok)throw Error(result?.error||'Report data unavailable ('+response.status+')');
   reading.stats={ms:Date.now()-reading.at,bytes:reading.progress.received};
   // A month of trip rows takes the screen a moment to draw: let the clock say so before the drawing holds the page.
   step('building');await new Promise(resolve=>setTimeout(resolve,80));
   return result;
  }).finally(()=>{reading.done=true;});
  reading.promise.catch(()=>{if(sharedReadings.get(key)===reading)sharedReadings.delete(key);});
  sharedReadings.set(key,reading);entry=reading;
 }
 const reading=entry;reading.users++;
 return {promise:reading.promise,startedAt:reading.at,progress:()=>reading.progress,stats:()=>reading.stats,
  watch(listener){reading.listeners.add(listener);return ()=>reading.listeners.delete(listener);},
  release(){if(--reading.users<=0&&!reading.done){reading.controller.abort();if(sharedReadings.get(key)===reading)sharedReadings.delete(key);}}};
}
// The line shown while the reading runs: the seconds so far, the step it is at and how long it took last time.
function LoadClock({reading,days,parts}){
 const [,redraw]=useState(0);
 useEffect(()=>{if(!reading)return undefined;const timer=setInterval(()=>redraw(n=>n+1),500),unwatch=reading.watch(()=>redraw(n=>n+1));return()=>{clearInterval(timer);unwatch();};},[reading]);
 const usualMs=useMemo(()=>usualLoadTime(loadTimeKey(parts,days)),[parts,days]);
 return <p role="status" className="op-load-clock">{loadClockText({...(reading?.progress()||{}),elapsedMs:reading?Date.now()-reading.startedAt:0,days,usualMs})}</p>;
}
export default function OperationsReports(props){
 if(['door-production','machine-production'].includes(props.reportId))return <ProductionReports {...props}/>;
 if(props.reportId==='meter-continuity')return <MeterContinuityReport {...props}/>;
 if(props.reportId==='batch-status')return <BatchStatusReport {...props}/>;
 if(['manpower','manpower-reconciliation','employee','attendance','ot','attendance-batch','attendance-month','attendance-sheet','attendance-site-sheet','attendance-trip-bio'].includes(props.reportId))return <ManpowerReports {...props}/>;
 // MIS-HR OT Report, Payroll and Live (owner, 28 Nov 2026).
 if(['ot-payroll','ot-live','ot-roster-diff'].includes(props.reportId))return <ManpowerReports {...props}/>;
 return <SavedOperationReports {...props}/>;
}
// The twelve step reports (owner, 18 Nov 2026, second stage) ask the server only for the lines of the steps that are
// open: the server reads the dates once (stored closed days plus a live read of the rest), keeps that reading a few
// minutes and answers each press with a few kilobytes, instead of the browser downloading every card (121 MB for
// 1–18 Nov) and working the steps out itself. The filter choices come only when the dates or filters change.
const STEP_FILTER_KEYS=['site','shift','asset','employee','workOrder'];
function useStepReading({id,filters,monthly,open,token,reload,enabled}){
 const [state,setState]=useState({result:null,answered:CLOSED_STEPS,options:null,error:'',busy:false,startedAt:0,answeredFor:'',loadMs:0});
 const optionsFor=useRef(''),lastReload=useRef(reload);
 const filtersKey=JSON.stringify([id,filters.from,filters.to,...STEP_FILTER_KEYS.map(k=>filters[k]||''),monthly]);
 const openKey=JSON.stringify([open.site,open.slot?.key||'',open.slot?.siteKey||'',open.category?.key||'']);
 useEffect(()=>{
  if(!enabled)return undefined;
  const controller=new AbortController(),optionsKey=filtersKey+'|'+reload,withOptions=optionsFor.current!==optionsKey;
  const fresh=lastReload.current!==reload;lastReload.current=reload;
  const params={id,from:filters.from,to:filters.to,...Object.fromEntries(STEP_FILTER_KEYS.filter(k=>filters[k]).map(k=>[k,filters[k]])),...(monthly?{monthly:'1'}:{}),
   ...(open.site?{openSite:open.site}:{}),...(open.slot?{slot:open.slot.key,slotSite:open.slot.siteKey||''}:{}),...(open.category?{category:open.category.key}:{}),
   ...(withOptions?{options:'1'}:{}),...(fresh?{fresh:'1'}:{})};
  const startedAt=Date.now();
  setState(s=>({...s,busy:true,error:'',startedAt}));
  fetch('/api/reports/operations/steps?'+new URLSearchParams(params),{headers:{Authorization:`Bearer ${token}`},signal:controller.signal})
   .then(async response=>{const body=await response.json().catch(()=>({}));if(!response.ok)throw Error(body.error||'Report data unavailable ('+response.status+')');return body;})
   .then(body=>{if(withOptions)optionsFor.current=optionsKey;setState(s=>({...s,result:body,answered:open,options:body.options||s.options,busy:false,answeredFor:filtersKey,loadMs:withOptions?Date.now()-startedAt:s.loadMs}));})
   .catch(error=>{if(error?.name!=='AbortError')setState(s=>({...s,busy:false,error:error.message}));});
  return()=>controller.abort();
 },[enabled,filtersKey,openKey,token,reload]);
 return {...state,current:state.answeredFor===filtersKey};
}
// Trip Timing & Gap and Loading (Chart) (owner, 3 Dec 2026) ask the server for the steps their screen has open
// (src/timing-steps-client.mjs): the dates are read at 4 a.m. (or by the first person to open them) and held on the
// server, so opening the report no longer downloads every card of the dates.
// Owner, 6 Dec 2026, shown the two ways side by side ("Do this way"): Trip Timing & Gap is worked out in the browser
// again. The cards of the dates are downloaded once when the report opens (the loading clock runs), and after that every
// press down to Step 6 is instant, because nothing goes back to the server; a card saved meanwhile shows on Refresh.
// The approved exception times come with that download (tripExceptions).
// The same evening ("do the same old way for loading chart also and all the connected report"): Loading (Chart) too,
// with its four tabs, from the same download. No report is in this list now; a report named here asks the server again.
const SERVED_STEPS=new Set();
// The clock while the step reading's first answer for these dates is on its way.
function StepClock({startedAt}){
 const [,redraw]=useState(0);
 useEffect(()=>{const timer=setInterval(()=>redraw(n=>n+1),500);return()=>clearInterval(timer);},[]);
 return <p role="status" className="op-load-clock">Loading the report… {Math.max(0,Math.round((Date.now()-startedAt)/1000))} s</p>;
}
// A press that opens a step under the ones on screen (owner, 6 Dec 2026: pressing 281 of Step 1 "is not drilling down";
// its answer was on its way with nothing on the screen saying so): a note at the foot of the window, where the eye is,
// until the step opens.
function StepWait({startedAt}){
 const [,redraw]=useState(0);
 useEffect(()=>{const timer=setInterval(()=>redraw(n=>n+1),500);return()=>clearInterval(timer);},[]);
 return <p role="status" className="op-step-wait">Opening the step… {Math.max(0,Math.round((Date.now()-startedAt)/1000))} s</p>;
}
// initialFrom / initialTo: the dates it opens on (the dashboard's dates, owner 3 Dec 2026); otherwise the month so far.
function SavedOperationReports({session,reportId='daily',onSelect=()=>{},ReportSection,initialFrom='',initialTo=''}){
 const [filters,setFilters]=useState(()=>({from:initialFrom||monthStartDate(today()),to:initialTo||today(),site:'',shift:'',asset:'',employee:'',workOrder:'',loading:''}));
 const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[reload,setReload]=useState(0),[monthly,setMonthly]=useState(false);
 const id=operationReports.some(r=>r.id===reportId)?reportId:'daily',definition=operationReports.find(r=>r.id===id);
 // Up to a month of dates (BROWSER_STEP_DAYS) a step report works its steps out here, from one download of the dates
 // (owner, 6 Dec 2026: the old way, so no press waits for the server); longer dates ask the server for each step, as
 // before. That limit is the build's, not his ruling: a browser cannot hold much more than a month of every site.
 const here=hasReportSteps(id)&&stepsInBrowser(filters.from,filters.to);
 const parts=OPERATIONS_LOGBOOKS_ONLY.has(id)?'logbooks':here?(id==='scans'?STEP_PARTS_CARDS:STEP_PARTS):'';
 const tooLong=BROWSER_ONLY.has(id)&&Boolean(filters.from&&filters.to)&&filters.from<=filters.to&&!stepsInBrowser(filters.from,filters.to);
 const valid=filters.from&&filters.to&&filters.from>='2026-11-01'&&filters.to>='2026-11-01'&&filters.from<=filters.to&&(Date.parse(filters.to)-Date.parse(filters.from))/86400000<=365&&!tooLong;
 const days=rangeDays(filters.from,filters.to),[loadReading,setLoadReading]=useState(null);
 const stepped=hasReportSteps(id);
 // What is open in the steps, for this report only: picking another report starts it again at Step 1.
 const [stepsOpen,setStepsOpen]=useState({id,open:CLOSED_STEPS});
 const open=stepsOpen.id===id?stepsOpen.open:CLOSED_STEPS,setOpen=next=>setStepsOpen({id,open:next});
 const step=useStepReading({id,filters,monthly,open,token:session.token,reload,enabled:stepped&&!here&&valid});
 // Trip Timing & Gap and Loading (Chart): the screen says what it has open (onScreenState) and the server answers it.
 // Since 6 Dec 2026 both are worked out in the browser. Only dates longer than the browser keeps (a month,
 // shared/browser-steps.mjs) still ask the server, as both did from 3 to 6 Dec 2026: the cards of such dates are more
 // than a browser can download in one piece. That limit is the build's, not the owner's ruling.
 const served=SERVED_STEPS.has(id)||OPERATIONS_LOGBOOKS_ONLY.has(id)&&!stepsInBrowser(filters.from,filters.to);
 const [lifted,setLifted]=useState({id:'',state:null,view:'approved'});
 const screenState=lifted.id===id?lifted:{state:null,view:'approved'};
 const onScreenState=useCallback(({state,view})=>setLifted(previous=>{const next={id,state,view:view==='standard'?'standard':'approved'};return JSON.stringify(previous)===JSON.stringify(next)?previous:next;}),[id]);
 const timing=useTimingSteps({id,filters,state:screenState.state,view:screenState.view,token:session.token,reload,enabled:served&&valid});
 const servedReady=served&&timing.current&&!timing.busy&&!timing.error&&JSON.stringify(timing.answered)===JSON.stringify(screenState.state)&&timing.answeredView===screenState.view;
 useEffect(()=>{let stopped=false;setError('');if(!valid||stepped&&!here||served){setBusy(false);return;}
   // The commercial reports have no data source yet: they show what they need without reading any card.
   if(requirements[id]){setBusy(false);setData({records:[],cards:[],assets:[],shifts:[],reportRange:filters.from+'|'+filters.to});return;}
   setBusy(true);const reading=operationsData(filters.from,filters.to,session.token,reload>0,parts);setLoadReading(reading);reading.promise.then(result=>{
   // The time is kept once per reading, on this computer, so the next clock can say how long it took last time.
   const stats=reading.stats();if(stats&&!stats.kept){stats.kept=true;rememberLoadTime(loadTimeKey(parts,days),stats.ms);}
   if(!stopped)setData({...result,reportRange:filters.from+'|'+filters.to,loadStats:stats,readParts:parts});}).catch(e=>{if(!stopped)setError(e.message);}).finally(()=>{if(!stopped)setBusy(false);});return()=>{stopped=true;reading.release();};},[filters.from,filters.to,session.token,reload,valid,parts,stepped,served,here,Boolean(requirements[id])]);
 const all=useMemo(()=>normalise(data?.records||[]),[data]);
 // The steps of a step report, worked out here from the reading with the arithmetic the server answers with
 // (src/saved-report-steps-answer.mjs): the report is built once for its filters and a press only narrows it, so every
 // step opens at once and asks the server nothing. The server is given no loading-equipment filter; neither is this.
 const stepFilters=useMemo(()=>({...filters,loading:''}),[filters]);
 const hereReading=useMemo(()=>here&&data&&data.readParts===parts?{all,assets:data.assets||[],shifts:data.shifts||[],cards:data.cards||[],scanConnected:data.scanConnected??null}:null,[here,data,all,parts]);
 const hereBuilt=useMemo(()=>hereReading?stepReport(hereReading,id,stepFilters,monthly):null,[hereReading,id,stepFilters,monthly]);
 const hereOptions=useMemo(()=>hereReading?operationFilterOptions(hereReading.all,{cards:hereReading.cards,assets:hereReading.assets,shifts:hereReading.shifts},stepFilters):null,[hereReading,stepFilters]);
 const openKey=JSON.stringify([open.site,open.slot?.key||'',open.slot?.siteKey||'',open.category?.key||'']);
 const hereResult=useMemo(()=>hereBuilt?stepAnswer(hereReading,hereBuilt,{id,filters:stepFilters,open:stepOpening(open)}):null,[hereBuilt,openKey]);
 // What the steps draw: worked out here (always for what is open now), or the server's answer for longer dates. While
 // other dates are being read the steps of the reading before stay on screen, not ready for export.
 const steps=here?{result:hereResult,answered:open,options:hereOptions,error,busy,current:Boolean(hereResult)&&!busy&&!error&&data.reportRange===filters.from+'|'+filters.to,startedAt:0}:step;
 const effective=id==='missing'?{...filters,employee:'',workOrder:''}:filters;
 const selected=useMemo(()=>reportRecords(id,filterRecords(all,effective)),[all,filters,id]);
 // The step reports are built on the server; only the other reports are built here.
 // Trip Timing and Loading (Chart): their "All rows" table comes from the server when that tab is open.
 const report=useMemo(()=>stepped||BROWSER_ONLY.has(id)?{columns:[],rows:[]}:served?(timing.rows||{columns:[],rows:[],note:''}):buildOperationReport(id,selected,{...data,filters:effective,monthly}),[id,selected,data,filters,monthly,stepped,served,timing.rows]);
 const set=(key,value)=>setFilters(f=>({...f,[key]:value}));
 const optionRows=[...all,...(data?.cards||[]).map(c=>c.draft?{...c.draft,shiftName:shiftDisplayName(c.draft.shiftName)}:{}),...(data?.assets||[]).map(a=>({location:a.site,assetId:a.id,door:a.door})),...(data?.shifts||[]).map(s=>({location:s.site,shiftId:s.id,shiftName:shiftDisplayName(s.name)}))];
 const options=(key,label)=>[...new Map(optionRows.filter(r=>!filters.site||sameSite(r.location,filters.site)).map(r=>[String(r[key]||''),r[label]||r[key]])).entries()].filter(([v])=>v).sort((a,b)=>String(a[1]).localeCompare(String(b[1])));
 const field=(key,label,choices)=> <label>{label}<SmartSelect value={filters[key]} onChange={e=>set(key,e.target.value)} disabled={id==='missing'&&['employee','workOrder'].includes(key)}><option value="">All</option>{choices.map(([value,text])=><option key={value} value={value}>{text}</option>)}</SmartSelect></label>;
 const canExport=served?servedReady&&Boolean(timing.rows):Boolean(data)&&!busy&&!error&&valid&&data.reportRange===filters.from+'|'+filters.to;
 // The filter choices of the reports built on the server come with their answer.
 const asksServer=stepped||served,remoteOptions=stepped?steps.options:served?timing.options:null;
 const recordDateFilter={value:encodeDateRange(filters.from,filters.to),onChange:value=>{const range=parseDateRange(value);setFilters(current=>({...current,from:range?.from||monthStartDate(today()),to:range?.to||today()}));}};
 const [dayView,setDayView]=useState(null);
 const dayContext=JSON.stringify([id,filters,reload]);
 const viewedDay=dayView?.context===dayContext?dayView:null;
 const openStep=next=>{setDayView(null);setOpen(next);};
 const viewDay=line=>{setOpen({...open,slot:null,category:null});setDayView({date:line.date,site:line.site,context:dayContext});};
 // The table of the chosen report. The Trip Timing tab shows it as its "All trip rows" view, beside the two delay views,
 // and the Loading Equipment-wise tab as its "All machines list" view, beside the working and idle time view.
 const table=<ReportSection key={id} reportKey={definition.title} recordDateFilter={recordDateFilter} dataReady={canExport} title={definition.title+' · '+filters.from+' to '+filters.to} category={'operations-'+id} description={'Filters: '+(Object.entries(effective).filter(([key,value])=>value&&!['from','to'].includes(key)).map(([key,value])=>key+': '+value).join(' · ')||'All assigned records')} columns={report.columns.map((label,index)=>({key:id+'-'+index,label,value:row=>row[index]}))} rows={report.rows} emptyMessage="No matching records or exceptions found."/>;
 return <section className="operations-reports">
  <header><div><small>MIS / REPORTS / {definition.group}</small><h1>{definition.title}</h1><p>Saved operational records · {filters.from} to {filters.to}{!busy&&data?.loadStats&&data.reportRange===filters.from+'|'+filters.to?' · '+loadedText(data.loadStats):''}{served&&timing.current&&!timing.busy&&timing.stats?' · '+servedLoadText(timing.stats,timing.loadMs):''}</p></div><div className="op-actions"><button onClick={()=>setReload(v=>v+1)} disabled={busy}>Refresh</button></div></header>
  <div className="op-report-picker"><label>Report<SmartSelect value={id} onChange={e=>onSelect(e.target.value)}>{[...new Set(operationReports.map(r=>r.group))].map(group=><optgroup label={group} key={group}>{operationReports.filter(r=>r.group===group).map(r=><option key={r.id} value={r.id}>{r.title}</option>)}</optgroup>)}</SmartSelect></label></div>
  <div className="op-filters"><label>From<input type="date" min="2026-11-01" value={filters.from} onChange={e=>set('from',e.target.value)}/></label><label>To<input type="date" min="2026-11-01" value={filters.to} onChange={e=>set('to',e.target.value)}/></label>{field('site','Site',asksServer?remoteOptions?.site||[]:siteChoices([...all.map(r=>r.location),...(data?.assets||[]).map(a=>a.site)]).map(v=>[v,v]))}{field('shift','Shift',asksServer?remoteOptions?.shift||[]:shiftChoices(optionRows.filter(r=>!filters.site||sameSite(r.location,filters.site)).map(r=>r.shiftName)).map(v=>[v,v]))}{field('asset','Vehicle / equipment',asksServer?remoteOptions?.asset||[]:options('assetId','door'))}{field('employee','Driver / operator',asksServer?remoteOptions?.employee||[]:options('employeeId','employeeName'))}{field('workOrder','Work order',asksServer?remoteOptions?.workOrder||[]:options('workOrderContract','workOrderContract'))}{['loading','timing'].includes(id)&&field('loading','Loading equipment',served?remoteOptions?.loading||[]:[...new Set(all.flatMap(r=>(r.trips||[]).map(t=>t.equipmentName)))].sort().map(v=>[v,v]))}{id==='trends'&&<label>Grouping<SmartSelect value={monthly?'monthly':'daily'} onChange={e=>setMonthly(e.target.value==='monthly')}><option value="daily">Daily</option><option value="monthly">Monthly</option></SmartSelect></label>}</div>
  {!valid&&<p role="alert">{tooLong?(id==='marks'?'This report works the marks out from every card of the dates: choose dates of one month or less.':'This report draws every machine from the cards of the dates: choose dates of one month or less.'):'Choose a valid date range of at most 366 days.'}</p>}{(stepped?steps.error:served?timing.error:error)&&<p role="alert">{stepped?steps.error:served?timing.error:error}</p>}{!stepped&&busy&&<LoadClock reading={loadReading} days={days} parts={parts}/>}{here&&busy&&<LoadClock reading={loadReading} days={days} parts={parts}/>}{stepped&&!here&&step.busy&&!step.current&&<StepClock startedAt={step.startedAt}/>}
  {served&&timing.busy&&(!timing.current||stepKind(id,timing.answered)!==stepKind(id,screenState.state))&&<StepClock startedAt={timing.startedAt}/>}
  {stepped&&valid&&!steps.error&&steps.result&&<><p className="op-filter-summary">Filters: {Object.entries(effective).filter(([k,v])=>v&&!['from','to'].includes(k)).map(([k,v])=>k+': '+v).join(' · ')||'All sites, assets, shifts and employees'}</p><div className="op-totals"><span><b>{steps.result.totals.logbooks}</b> logbooks</span><span><b>{steps.result.totals.assets}</b> assets</span><span><b>{steps.result.totals.trips}</b> trips</span><span><b>{steps.result.totals.reportRows}</b> report rows</span></div>{steps.result.note&&<p className="op-notice">{steps.result.note}</p>}{id==='scans'&&steps.result.scanConnected===false&&<p role="status">Scan data source is not available.</p>}
   <SavedReportSteps key={id} id={id} title={definition.title} period={filters.from+' to '+filters.to} levels={steps.result.levels} answered={steps.answered} open={open} onOpen={openStep} busy={steps.busy} ReportSection={ReportSection} dataReady={steps.current&&!steps.busy} recordDateFilter={recordDateFilter} onExportDay={line=>exportDayLogbooks({id,date:line.date,site:line.site,token:session.token})} onViewDay={viewDay} viewedDay={viewedDay}/>
   {viewedDay&&<DayLogbookView key={id+'|'+viewedDay.date+'|'+viewedDay.site} reportId={id} date={viewedDay.date} site={viewedDay.site} token={session.token} ReportSection={ReportSection} onClose={()=>setDayView(null)}/>}</>}
  {served&&valid&&<><p className="op-filter-summary">Filters: {Object.entries(effective).filter(([k,v])=>v&&!['from','to'].includes(k)).map(([k,v])=>k+': '+v).join(' · ')||'All sites, assets, shifts and employees'}</p>{timing.totals&&<div className="op-totals"><span><b>{timing.totals.logbooks}</b> logbooks</span><span><b>{timing.totals.assets}</b> assets</span><span><b>{timing.totals.trips}</b> trips</span><span><b>{timing.totals.reportRows}</b> report rows</span></div>}
   {id==='timing'?<TripTimingReport key={id} served={timing} onState={onScreenState} canAskException={canAskTripException(session,misView())} loading={filters.loading} period={filters.from+' to '+filters.to} ReportSection={ReportSection} dataReady={servedReady} rowsView={<>{report.note&&<p className="op-notice">{report.note}</p>}{table}</>}/>
    :<LoadingMachineReport key={id} served={timing} onState={onScreenState} pulseBreakdownsError={timing.pulseBreakdownsError||''} token={session?.token||''} filters={effective} loading={filters.loading} period={filters.from+' to '+filters.to} ReportSection={ReportSection} dataReady={servedReady} rowsView={table}/>}
   {timing.busy&&timing.current&&stepKind(id,timing.answered)===stepKind(id,screenState.state)&&<StepWait startedAt={timing.startedAt}/>}
   {!timing.busy&&timing.error&&timing.view&&<p role="alert" className="op-step-wait op-step-wait-error">{timing.error}</p>}</>}
  {!stepped&&!served&&data&&!isStepParts(data.readParts)&&valid&&!error&&<><p className="op-filter-summary">Filters: {Object.entries(effective).filter(([k,v])=>v&&!['from','to'].includes(k)).map(([k,v])=>k+': '+v).join(' · ')||'All sites, assets, shifts and employees'}</p><div className="op-totals"><span><b>{selected.length}</b> logbooks</span><span><b>{new Set(selected.map(r=>r.assetId)).size}</b> assets</span><span><b>{selected.reduce((s,r)=>s+r.tripsTotal,0)}</b> trips</span><span><b>{report.rows.length}</b> report rows</span></div>{requirements[id]&&<p className="op-notice"><b>Additional data required:</b> {requirements[id]}.</p>}{report.note&&id!=='timing'&&<p className="op-notice">{report.note}</p>}{id==='scans'&&data.scanConnected===false&&<p role="status">Scan data source is not available.</p>}{id==='timing'?<TripTimingReport records={selected} assets={data.assets} pulseBreakdowns={data.pulseBreakdowns??null} approvedRules={data.tripExceptions||NO_TRIP_EXCEPTIONS} canAskException={canAskTripException(session,misView())} loading={filters.loading} period={filters.from+' to '+filters.to} ReportSection={ReportSection} dataReady={canExport} rowsView={<>{report.note&&<p className="op-notice">{report.note}</p>}{table}</>}/>:id==='loading'?<LoadingMachineReport records={selected} assets={data.assets} fleet={data.fleet} batches={data.batches} pulseBreakdowns={data.pulseBreakdowns??null} pulseBreakdownsError={data.pulseBreakdownsError||''} token={session?.token||''} filters={effective} loading={filters.loading} period={filters.from+' to '+filters.to} ReportSection={ReportSection} dataReady={canExport} rowsView={table}/>:id==='shift-chart'?<ShiftChartReport records={selected} assets={data.assets} fleet={data.fleet} batches={data.batches} pulseBreakdowns={data.pulseBreakdowns??null} pulseBreakdownsError={data.pulseBreakdownsError||''} tripExceptions={data.tripExceptions||NO_TRIP_EXCEPTIONS} token={session?.token||''} filters={effective} period={filters.from+' to '+filters.to} ReportSection={ReportSection} dataReady={canExport}/>:id==='marks'?<PerformanceMarksReport records={selected} assets={data.assets} pulseBreakdowns={data.pulseBreakdowns??null} pulseBreakdownsError={data.pulseBreakdownsError||''} tripExceptions={data.tripExceptions||NO_TRIP_EXCEPTIONS} filters={effective} period={filters.from+' to '+filters.to} ReportSection={ReportSection} dataReady={canExport}/>:id==='shift-edge'?<ShiftEdgeReport records={selected} assets={data.assets} fleet={data.fleet} batches={data.batches} pulseBreakdowns={data.pulseBreakdowns??null} pulseBreakdownsError={data.pulseBreakdownsError||''} tripExceptions={data.tripExceptions||NO_TRIP_EXCEPTIONS} filters={effective} period={filters.from+' to '+filters.to} ReportSection={ReportSection} dataReady={canExport}/>:table}</>}
 </section>;
}


