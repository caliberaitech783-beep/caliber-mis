import React,{useEffect,useMemo,useState} from 'react';
import {StepBackButton} from './step-back.jsx';
import {DateShiftGrid,dateShiftGrid,dateLine,siteDateLine} from './date-shift-grid.jsx';
import {OPERATIONAL_START} from '../shared/operational-start.mjs';
import {displaySiteName} from '../shared/region-scope.mjs';
import {STAGE_LABELS,PENDING_STAGES,TARGET_HOURS,GOOD_PERCENT,POOR_PERCENT,MAX_DAYS,displayDate,sitesInsights,shiftsInsight,batchDetailHere,detailWithItems} from '../shared/batch-status-report.mjs';
import {startVisiblePoll} from './visible-poll.mjs';
import {LIVE_REFRESH_MS,siteLiveCells,siteLockCells,lastLockLabel,batchLiveCell,liveSummary,agoLabel} from '../shared/batch-status-live.mjs';
import './production-reports.css';
import './batch-status-report.css';

// Batch Status & Turnaround, four steps: every site, one site shift by shift, one batch, and every action in that batch.
// A report only: it reads batches and their history and changes nothing.
// One download when it opens holds all four steps (owner, 7 Dec 2026): no press waits for the server.
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const monthStart=date=>{const first=date.slice(0,8)+'01';return first<OPERATIONAL_START?OPERATIONAL_START:first;};
const request=async(url,token,signal)=>{const r=await fetch(url,{headers:{Authorization:`Bearer ${token}`},signal});const data=await r.json();if(!r.ok)throw Error(data.error||'Unable to load report.');return data;};
const blank=v=>v===null||v===undefined||v==='';
const column=(key,label,value,render)=>({key,label,value:value||(r=>blank(r[key])?'—':r[key]),...(render?{render}:{})});
const when=iso=>iso?new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(iso)).replaceAll('/','-').replace(',',''):'—';
const EVERY='*';
// The Item column of a batch's action list is read apart, behind the steps. A read that fails is tried again by itself
// after these waits (a server busy or restarting for a moment) before the column says it could not be read.
const ITEM_RETRY_MS=[3000,8000];
const stageBadge=r=><span className={'bs-stage bs-stage-'+r.stage}>{r.stageLabel}</span>;
const flagged=(text,bad)=>bad?<span className="bs-late">{text}</span>:text;

const rated=(r,text)=>r.rating?<span className={'bs-rating bs-rating-'+r.rating}>{text}</span>:text;
// Last batch / shift locked: the batch of the site's latest lock, named with its shift, and how long ago (owner, 16 Dec 2026).
const lastLockText=r=>[r.lastLockBatch,lastLockLabel(r.lastLockMinutes)].filter(Boolean).join(' · ');
const lastLockColumn={...column('lastLockMinutes','Last batch / shift locked',r=>r.locksRead?lastLockText(r):'…',r=>!r.locksRead?'…':<>{r.lastLockBatch?<strong className="bs-last-batch">{r.lastLockBatch}</strong>:null}{flagged(lastLockLabel(r.lastLockMinutes),r.lastLockMinutes===null||r.lastLockMinutes>TARGET_HOURS*60)}</>),
 sortValue:r=>!r.locksRead?-1:r.lastLockMinutes??Number.MAX_SAFE_INTEGER};
// Total batches / shifts = every shift of every day up to today (16 days × 3 = 48); Completed = locked; Balance = the rest.
const totalText=r=>blank(r.totalBatches)?'—':r.totalBatches+(r.id!=='all-sites'&&r.totalDays&&r.totalBatches%r.totalDays===0?` (${r.totalDays} days × ${r.totalBatches/r.totalDays})`:'');
const figure=key=>({sortValue:r=>blank(r[key])?-1:r[key]});
const batchColumns=[{...column('totalBatches','Total batches / shifts',totalText),...figure('totalBatches')},{...column('completed','Batches / shifts completed till date'),...figure('completed')},{...column('balanceBatches','Balance batches / shifts'),...figure('balanceBatches')}];
export const siteColumns=[column('rank','Rank',null,r=>blank(r.rank)?'—':rated(r,r.rank)),column('site','Site'),column('workingNow','Working now'),column('lastAction','Last action'),
 lastLockColumn,...batchColumns,
 column('percentDone','Done (% of total batches / shifts)',r=>blank(r.percentDone)?'—':r.percentDone+'%',r=>blank(r.percentDone)?'—':rated(r,r.percentDone+'%')),
 column('ratingLabel','Performance',null,r=>r.ratingLabel?rated(r,r.ratingLabel):'—'),column('notCreated','Batch not created'),
 column('oldestPending','Oldest pending shift'),
 column('withinTargetPercent','Locked within '+TARGET_HOURS+' h of shift end',r=>blank(r.withinTargetPercent)?'—':r.withinTargetPercent+'%'),
 column('averageLockHours','Average hours, shift end to locked',null,r=>blank(r.averageLockHours)?'—':flagged(r.averageLockHours,r.averageLockHours>TARGET_HOURS)),
 column('slowestStage','Slowest stage',r=>r.slowestStage?`${r.slowestStage} (${r.slowestStageHours} h)`:'—'),column('rework','Unlocked or reopened (times)')];
export const shiftColumns=allSites=>[...(allSites?[column('site','Site')]:[]),column('date','Date',r=>displayDate(r.date)),column('shiftLabel','Shift'),column('stageLabel','Stage now',null,stageBadge),column('workingNow','Working now'),
 column('pendingHours','Pending for (hours since shift ended)'),column('waitHours','Wait before batch created (hours)'),column('vlbHours','VLB stage (hours)'),column('lmvHours','LMV stage (hours)'),column('dlbHours','DLB stage (hours)',r=>r.dlbUnverified?'Unverified':blank(r.dlbHours)?'—':r.dlbHours),column('elbHours','ELB stage (hours)',r=>r.dlbUnverified?'Unverified':blank(r.elbHours)?'—':r.elbHours),
 column('lockHours','Shift end to locked (hours)',null,r=>blank(r.lockHours)?'—':flagged(r.lockHours,r.lockHours>TARGET_HOURS)),column('workHours','Work on website (hours)'),
 column('cards','Trip cards saved'),column('lmvBooks','LMV log books saved'),column('machines','Machines saved',r=>blank(r.machinesTotal)?'—':`${r.machinesSaved} of ${r.machinesTotal}`),column('rework','Unlocked or reopened (times)'),column('enteredBy','Entered by')];
// Live now: one line per person and batch they saved in during the last 10 minutes.
export const liveColumns=[column('name','Person'),column('login','Login'),column('site','Site'),column('shift','Shift',r=>[r.dateLabel,r.shiftLabel].filter(Boolean).join(' ')||'—'),column('stage','Working in'),column('saves','Saves in last 10 min'),column('lastAt','Last save',r=>agoLabel(r.minutesAgo))];
export const timelineColumns=[column('label','Milestone'),column('at','When',r=>when(r.at)),column('by','Done by'),column('sincePrevious','Hours since previous milestone'),column('sinceShiftEnd','Hours since shift ended'),column('remark','Remark',r=>r.remark||'')];
export const stageColumns=[column('stage','Stage'),column('clockHours','Clock time (hours)'),column('workMinutes','Work on website (minutes)'),column('waitHours','Waiting (hours)'),column('items','Items saved'),column('minutesPerItem','Minutes of work per item')];
export const reworkColumns=[column('label','Rework in this batch'),column('count','Count')];
export const actionColumns=[column('sr','Sr'),column('at','Time',r=>when(r.at)),column('stage','Stage'),column('action','Action'),column('item','Item'),column('by','Done by'),column('gapMinutes','Gap from previous action (minutes)'),column('workMinutes','Working time (minutes)'),column('remark','Remark')];

// On the dashboard (embedded) the page is kept short: one-line Live now heading, a summary that can be hidden, no search box and no notes.
// initialFrom / initialTo: the dates it opens on (the dashboard's dates, owner 3 Dec 2026); otherwise the month so far.
export default function BatchStatusReport({session,ReportSection,embedded=false,paused=false,initialFrom='',initialTo=''}){
 const [filters,setFilters]=useState(()=>({from:initialFrom||monthStart(today()),to:initialTo||today()})),[result,setResult]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [run,setRun]=useState(()=>({query:new URLSearchParams({from:initialFrom||monthStart(today()),to:initialTo||today()}).toString(),at:0}));
 const [siteKey,setSiteKey]=useState(''),[stage,setStage]=useState(''),[batchId,setBatchId]=useState(''),[served,setServed]=useState(null),[actionStage,setActionStage]=useState('');
 const query=useMemo(()=>new URLSearchParams(filters).toString(),[filters]);
 useEffect(()=>{
  setResult(null);setBusy(false);if(!run||run.query!==query)return;
  const c=new AbortController();setBusy(true);setError('');
  request('/api/reports/batch-status?'+query,session.token,c.signal).then(data=>{if(!c.signal.aborted)setResult({query,data});}).catch(e=>{if(!c.signal.aborted)setError(e.message);}).finally(()=>{if(!c.signal.aborted)setBusy(false);});
  return()=>c.abort();
 },[run,query,session.token]);

 const [live,setLive]=useState(null),[liveError,setLiveError]=useState('');
 const reportShown=Boolean(result);
 const [summaryHidden,setSummaryHidden]=useState(()=>{try{return localStorage.getItem('caliberBatchSummaryHidden')==='1';}catch{return false;}});
 const toggleSummary=()=>setSummaryHidden(hidden=>{try{localStorage.setItem('caliberBatchSummaryHidden',hidden?'0':'1');}catch{}return !hidden;});
 // Working now re-reads once a minute while the page is on screen, and not at all in a hidden tab. On the dashboard it
 // also stops while another Sr No is shown (paused); the last figures stay and it reads again when its tab comes back.
 useEffect(()=>{
  if(!reportShown){setLive(null);setLiveError('');return;}
  if(paused)return;
  const c=new AbortController();
  const stop=startVisiblePoll(()=>request('/api/reports/batch-status/live',session.token,c.signal).then(data=>{if(!c.signal.aborted){setLive(data);setLiveError('');}}).catch(e=>{if(!c.signal.aborted)setLiveError(e.message);}),LIVE_REFRESH_MS);
  return()=>{c.abort();stop();};
 },[reportShown,session.token,paused]);
 const set=(key,value)=>{setFilters(f=>({...f,[key]:value}));setError('');setBatchId('');setActionStage('');};
 const report=result?.query===query&&!busy?result.data:null;
 // Steps 3 and 4 are worked out here from the reading that came with the report (report.details; owner, 7 Dec 2026, asked
 // whether a batch's timeline should open the old way too: "Yes, do it"), as on the time of that reading like Steps 1 and
 // 2: pressing a batch never waits for the server. The batch route is still asked for the batch opened, behind the steps:
 // for the Item column of its action list, the one thing that reading does not hold, and for the whole batch when the
 // report came from a server that sends no such reading. Nothing on screen waits for it but that column.
 const reading=report?.asOf||'';
 useEffect(()=>{
  setServed(null);if(!batchId||!reading)return;
  // itemsOnly: the steps are already on screen from the reading, so only the Item column waits for this read.
  const c=new AbortController(),itemsOnly=Boolean(report.details?.batches?.[batchId]?.times);let again,tries=0;
  const ask=()=>request('/api/reports/batch-status/batch?id='+encodeURIComponent(batchId),session.token,c.signal).then(data=>{if(!c.signal.aborted)setServed({id:batchId,data});}).catch(e=>{
   if(c.signal.aborted)return;
   if(itemsOnly&&tries<ITEM_RETRY_MS.length)again=setTimeout(ask,ITEM_RETRY_MS[tries++]);else setServed({id:batchId,error:e.message});});
  ask();
  return()=>{c.abort();clearTimeout(again);};
 },[batchId,reading,session.token]);
 const asked=served?.id===batchId?served:null;
 const here=useMemo(()=>report&&batchId?batchDetailHere(report.details,batchId,Date.parse(report.asOf)):null,[report,batchId]);
 const detail=useMemo(()=>here?detailWithItems(here,asked?.data):asked?.data||null,[here,asked]);
 const detailError=!here&&asked?.error||'';
 // The Item column: on its way ('…' in the lines that wait for it), read, or not readable (the lines keep '—').
 const items=!here?'':asked?.data?'read':asked?.error?'failed':'reading';
 const itemsNote=items==='reading'?' The Item column is being read.':items==='failed'?' The Item column could not be read ('+asked.error+'); every other column is complete.':'';
 const valid=filters.from>=OPERATIONAL_START&&filters.to>=filters.from&&(Date.parse(filters.to)-Date.parse(filters.from))/86400000<MAX_DAYS;
 const period=displayDate(filters.from)+' to '+displayDate(filters.to),asOf=report?' · as on '+when(report.asOf):'';
 const site=report&&siteKey&&siteKey!==EVERY?report.sites.find(s=>s.siteKey===siteKey):null,siteLabel=siteKey===EVERY?'All sites':site?.site||'';
 const siteShifts=report&&siteKey?report.shifts.filter(r=>siteKey===EVERY||r.siteKey===siteKey):[];
 const listed=stage?siteShifts.filter(r=>r.stage===stage):siteShifts;
 const openSite=key=>{setSiteKey(key);setStage('');setBatchId('');setActionStage('');};
 const openBatch=row=>{if(row.batchId){setBatchId(row.batchId);setActionStage('');}};
 const level=!siteKey?1:!batchId?2:!actionStage?3:4;
 const crumbs=[['All sites',()=>openSite('')],...(siteKey?[[siteLabel,()=>{setBatchId('');setActionStage('');}]]:[]),...(batchId?[[detail?detail.batch.name:'Batch',()=>setActionStage('')]]:[]),...(actionStage?[[actionStage===EVERY?'All actions':actionStage+' actions',null]]:[])];
 // One step back: the step before the one on screen, as in the line of steps above the table.
 const back=level>1?crumbs[level-2][1]:null,backTo=level>1?'Back to '+crumbs[level-2][0]:'';
 const actions=detail?detail.actions.filter(a=>actionStage===EVERY||a.stage===actionStage).map(a=>items==='reading'&&blank(a.item)?{...a,item:'…'}:a):[];
 // Step 2 is the date by shift table of the OT report: in each shift box the stage of its batch and the hours (shift end
 // to locked, or pending since shift end; red above the target). Pressing a box opens that batch below. Smart Print still
 // carries every column of the shift lines.
 const shiftList=listed.map(r=>({...r,workingNow:batchLiveCell(live,r.batchId)}));
 const shiftNames=Object.fromEntries(shiftList.map(r=>[r.shift,r.shiftLabel]));
 const shiftGrid=dateShiftGrid(shiftList.map(r=>({...r,lockedCount:r.stage==='locked'?1:0,shiftCount:1})),{sumKeys:['shiftCount','lockedCount','cards'],
  lineOf:r=>siteKey===EVERY?{key:siteDateLine(r).key,label:displaySiteName(r.site)||r.site,sub:displayDate(r.date)}:dateLine(r)});
 const shiftDay=[{key:'shifts',label:'Shifts',value:t=>t.shiftCount},{key:'locked',label:'Locked',value:t=>t.lockedCount},{key:'cards',label:'Trip cards saved',value:t=>t.cards}];
 const batchCell=list=><span className="dsg-cell dsg-stack">{list.map(r=>{
  const hours=r.stage==='locked'?r.lockHours:r.pendingHours,late=!blank(hours)&&hours>TARGET_HOURS;
  return <button key={r.id} type="button" className={'bs-stage bs-stage-'+r.stage} disabled={!r.batchId} aria-pressed={Boolean(batchId)&&batchId===r.batchId}
   title={r.stage==='locked'?'Shift end to locked (hours)':'Pending for (hours since shift ended)'} aria-label={r.stageLabel+(blank(hours)?'':' · '+hours+' hours')+' · '+displayDate(r.date)+' '+r.shiftLabel} onClick={()=>openBatch(r)}>
   {r.stageLabel}{blank(hours)?null:<span className={late?'bs-late':undefined}> · {hours} h</span>}{r.workingNow&&!['—','…'].includes(r.workingNow)?<small> · {r.workingNow}</small>:null}</button>;})}</span>;
 const batchLine=detail?`${detail.batch.site} · ${displayDate(detail.batch.date)} · ${detail.batch.shiftLabel} · ${detail.batch.stageLabel}${detail.batch.enteredBy?' · entered by '+detail.batch.enteredBy:''}`:'';
 return <section className="production-reports batch-status-report"><header><small>REPORTS / OPERATIONS</small><h1>Batch Status & Turnaround</h1><p>Where every shift stands, how long each stage took, and how much of that was actual work on the website.</p></header>
  <form className="production-filters" onSubmit={e=>{e.preventDefault();if(valid){setRun({query,at:Date.now()});}}}>
   <label>1. From<input type="date" required min={OPERATIONAL_START} value={filters.from} onChange={e=>set('from',e.target.value)}/></label>
   <label>2. To<input type="date" required min={filters.from||OPERATIONAL_START} value={filters.to} onChange={e=>set('to',e.target.value)}/></label>
   <button type="submit" disabled={!valid||busy}>{busy?'Reading batches…':'Show report'}</button>
  </form>
  {!valid&&<p role="status">Choose a range of at most {MAX_DAYS} days, on or after 01-11-26.</p>}
  {error&&<p role="alert" className="production-error">{error}</p>}
  {report&&<nav className="bs-crumbs" aria-label="Steps">{back&&<StepBackButton onBack={back} label={backTo}/>}{crumbs.map(([label,go],i)=><React.Fragment key={i}>{i>0&&<span aria-hidden="true">›</span>}{go&&i<crumbs.length-1?<button type="button" onClick={go}>{label}</button>:<strong aria-current="step">{label}</strong>}</React.Fragment>)}{embedded&&report.sites.length>0&&<button type="button" className="bs-summary-toggle" aria-expanded={!summaryHidden} onClick={toggleSummary}>{summaryHidden?'Show summary':'Hide summary'}</button>}</nav>}
  {report&&<>
   {report.sites.length>0&&<ul className={'bs-insight'+(embedded&&summaryHidden?' bs-insight-hidden':'')}>{sitesInsights(report.sites,report.total).map(line=><li key={line}>{line}</li>)}</ul>}
   {liveError&&<p role="alert" className="production-error">Working now could not be read: {liveError}</p>}
   <ReportSection key="bs-live" title={'Live now · '+(live?live.count+' working'+(embedded?' · as on '+when(live.asOf):''):'reading…')} category="batch-status-live" description={embedded?'':liveSummary(live)+(live?' As on '+when(live.asOf)+'. Refreshes every minute while this page is on screen. Press a line to open that site.':'')}
    rows={live?.people||[]} columns={liveColumns} rowKey={r=>r.id} showSearch={false} onRowClick={r=>r.siteKey&&openSite(r.siteKey)} emptyMessage={live?'Nobody has saved anything in a batch in the last '+live.windowMinutes+' minutes.':'Reading who is working now…'}/>
   <ReportSection key={'bs-sites-'+query} title={'Step 1 · All sites · '+period} category="batch-status-sites" description={'One line per site, best first'+asOf+'. Total batches / shifts = every shift of every day of the dates up to today, today counted whole (16 days × 3 shifts = 48). Completed = batches locked till date. Balance = Total less Completed. Done = Completed out of Total. Green = '+GOOD_PERCENT+'% or more done, orange = '+POOR_PERCENT+'% to '+(GOOD_PERCENT-1)+'%, red = below '+POOR_PERCENT+'%. Batch not created = shifts already over with no batch. Last batch / shift locked names the batch of the site\'s latest lock with its shift. Press a site to see it shift by shift, with VLB, LMV and ELB open.'}
    rows={report.sites.length?[...report.sites.map(s=>({...s,...siteLiveCells(live,s.siteKey),...siteLockCells(live,s.siteKey)})),{...report.total,...siteLiveCells(live,''),...siteLockCells(live,'')}]:[]} columns={siteColumns} rowKey={r=>r.id} showSearch={!embedded} isTotalRow={r=>r.id==="all-sites"} rowClassName={r=>(r.id==='all-sites'?'bs-total ':'')+(r.rating?'bs-band-'+r.rating:'')+(siteKey&&(r.id==='all-sites'?siteKey===EVERY:r.siteKey===siteKey)?' report-row-picked':'')} onRowClick={r=>openSite(r.siteKey||EVERY)} emptyMessage="No batch has been created at your sites up to this date."/>
   {!embedded&&<details className="bs-notes"><summary>How this report counts</summary><ul>
    <li>A site is counted from the date of its first batch. Total batches / shifts is every shift of every day of the dates up to today, by the site's Shift Master (three shifts a day, or two at a day / night site): today is counted whole from midnight, so 16 days of three shifts are 48. Completed is the batches locked till date and Balance is Total less Completed.</li>
    <li>Batch not created and Oldest pending shift count only shifts whose end time (from the Shift Master) has passed.</li>
    <li>Done is Completed as a percentage of Total batches / shifts. Rank 1 is the site with the highest Done; sites with the same percentage share a rank. Performance: Good (green) from {GOOD_PERCENT}%, Average (orange) from {POOR_PERCENT}% to {GOOD_PERCENT-1}%, Poor (red) below {POOR_PERCENT}%.</li>
    <li>Locked within {TARGET_HOURS} h of shift end and the average are measured from the end of the shift to the time the batch was locked.</li>
    <li>Last batch / shift locked is the batch the site locked last, named with its shift, by the time of the lock and whatever the date on the batch. A last lock more than {TARGET_HOURS} hours ago is red: the site may be saving cards but is not closing batches. It refreshes every minute with Working now.</li>
    <li>Slowest stage is the stage with the highest average clock time among the locked batches of the site.</li>
    <li>If a batch was unlocked or reopened, the times shown are its final lock times; the last column counts how often that happened.</li>
    <li>Working now lists the people who saved something in a batch at the site in the last 10 minutes: a trip card, an LMV log book, a machine entry, a lock or an unlock. Someone checking a card without saving it is not shown until they save. Last action is the time of the latest save at the site in the last 24 hours. Both refresh every minute while this page is on screen.</li>
   </ul></details>}
  </>}
  {report&&level>=2&&<>
   <p className="bs-insight">{shiftsInsight(siteShifts)}</p>
   <nav className="production-tabs" aria-label="Stage">{[['','All shifts',siteShifts.length],...['locked',...PENDING_STAGES].map(key=>[key,STAGE_LABELS[key],siteShifts.filter(r=>r.stage===key).length])].map(([key,label,count])=><button key={key||'all'} type="button" aria-current={stage===key?'page':undefined} onClick={()=>setStage(key)}>{label} · {count}</button>)}</nav>
   <ReportSection key={'bs-shifts-'+query+'-'+siteKey+'-'+stage} title={'Step 2 · '+siteLabel+' · date by shift · '+period+(stage?' · '+STAGE_LABELS[stage]:'')} category="batch-status-shifts" description={'In each box: the stage of the batch and its hours'+asOf+': shift end to locked, or pending since shift end. Red = more than '+TARGET_HOURS+' hours. Press a box to open its batch. Smart Print gives every column of the shifts, with the hours in each stage.'}
    rows={shiftList} columns={shiftColumns(siteKey===EVERY)} rowKey={r=>r.id} showSearch={false} recordDateFilter={false}>
    <DateShiftGrid grid={shiftGrid} renderCell={batchCell} dayColumns={shiftDay} shiftLabel={code=>shiftNames[code]||code} label={siteKey===EVERY?'Site · date':'Date'}
     isPicked={r=>Boolean(batchId)&&r.batchId===batchId} ariaLabel="Batches by date and shift" emptyMessage="No shifts at this stage."/>
   </ReportSection>
  </>}
  {report&&level>=3&&detailError&&<p role="alert" className="production-error">{detailError}</p>}
  {report&&level>=3&&!detail&&!detailError&&<p role="status">Reading the batch…</p>}
  {report&&level>=3&&detail&&<>
   <p className="bs-insight">{detail.insight}</p>
   <ReportSection key={'bs-timeline-'+batchId} title={'Step 3 · '+detail.batch.name+' · timeline'} category="batch-status-timeline" description={batchLine+(here?asOf:'')} rows={detail.timeline} columns={timelineColumns} rowKey={r=>r.id} showSearch={false} emptyMessage="No milestones."/>
   <ReportSection key={'bs-stages-'+batchId} title="Time taken in each stage" category="batch-status-stages" description={'Clock time is from one lock to the next. Work on website counts the gaps between saves up to '+detail.idleLimitMinutes+' minutes; longer gaps are waiting. Press a stage to see its actions.'} rows={detail.stages} columns={stageColumns} rowKey={r=>r.id} isTotalRow={r=>r.stage==="Whole batch"} rowClassName={r=>(r.stage==='Whole batch'?'bs-total':'')+(actionStage&&(r.stage==='Whole batch'?actionStage===EVERY:r.stage===actionStage)?' report-row-picked':'')} onRowClick={r=>setActionStage(r.stage==='Whole batch'?EVERY:r.stage)} showSearch={false} emptyMessage="No stages."/>
   <ReportSection key={'bs-rework-'+batchId} title="Rework in this batch" category="batch-status-rework" description="Counted from the batch history." rows={detail.rework} columns={reworkColumns} rowKey={r=>r.id} showSearch={false} emptyMessage="No rework."/>
  </>}
  {report&&level>=4&&detail&&<ReportSection key={'bs-actions-'+batchId+'-'+actionStage} title={'Step 4 · '+detail.batch.name+' · '+(actionStage===EVERY?'every action':actionStage+' actions')} category="batch-status-actions" description={batchLine+' · A gap of more than '+detail.idleLimitMinutes+' minutes between two actions is counted as waiting, not as work.'+itemsNote} rows={actions} columns={actionColumns} rowKey={r=>r.id} rowClassName={r=>r.waiting?'bs-waiting':''} emptyMessage="No actions recorded in this stage."/>}
 </section>;
}
