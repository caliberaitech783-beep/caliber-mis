import React,{useEffect,useMemo,useRef,useState} from 'react';
import {StepBackButton,StepHeadingBack} from './step-back.jsx';
import {DateShiftGrid,dateShiftGrid,dateShiftExport,dateLine,siteDateLine} from './date-shift-grid.jsx';
import {BANDS,IDLE_LIMIT,RED_AFTER,STATES,machineShifts,summarise,groupKey,loadingLines,idleText} from '../shared/loading-machine-report.mjs';
import {EVERY,canDraw,cardRowsOf} from '../shared/loading-machine-steps.mjs';
import {rankShift,shiftDigest,checkedCommentary,COMMON_STOP} from '../shared/shift-chart-report.mjs';
import {Strip,Legend,ShiftTimelines,summaryColumns,tripColumns,cardColumns,bandRange,printMachineCharts} from './loading-machine-report.jsx';
import {formatDisplayDateTime} from '../shared/date-time-format.mjs';
import './trip-timing-report.css';
import './loading-machine-report.css';
import './shift-chart-report.css';

// Shift Chart (All Machines) (owner, 9 Dec 2026: "one report exclusively for charts of the batches or shift. In that chart,
// we will only see all the machines together", "AI commentary ... worst performers to top performers", "whenever we click a
// shift"). Step 1 the sites, Step 2 date by shift, Step 3 the shift: the AI commentary, the machines worst to best and the
// 8-hour strip of every machine one under the other in that order; Step 4 one machine with every loading; Step 5 the card.
// It reads the same download and the same machine shifts as Loading Equipment-wise Report (Chart); the ranking is worked
// out by rule in shared/shift-chart-report.mjs and Claude only puts its figures in words (server/routes/shift-chart-commentary.mjs).
const blank=v=>v===null||v===undefined||v==='';
const day=date=>/^\d{4}-\d{2}-\d{2}/.test(String(date))?date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(2,4):date;
const column=(key,label,value,render,sortBy)=>({key,label,value:value||(r=>blank(r[key])?'—':r[key]),...(render?{render}:{}),...(sortBy?{sortValue:sortBy}:{})});
const isTotal=r=>Boolean(r.total);
// The colour of a rank: red when the machine has red minutes, orange when it only has idle stops, green when it has none.
export const rankTone=m=>m.redMinutes>0?'red':m.idleMinutes>0?'orange':'green';
const stopText=s=>s?Math.round(s.minutes)+' min · '+s.fromClock+' to '+s.toClock:'—';
// The keys and headings stay clear of the table's own duration sort (src/duration-sort.mjs): the lines keep the ranking.
export const rankingColumns=[
 column('rank','Rank',m=>m.rank??'—',m=>m.rank?<span className={'lm-chart-sr lm-sr-'+rankTone(m)}>{m.rank}</span>:'—',m=>m.rank??9999),
 column('door','Door no.'),column('machineName','Machine'),column('operator','Operator'),
 column('status','Status',m=>m.rank?'Ranked':m.state==='running'?'Ran · not judged':m.statusLabel,m=>m.rank?'Ranked':m.state==='running'?'Ran · not judged':<span className={'lm-status lm-status-'+m.state}>{m.statusLabel}</span>),
 column('trips','Trips loaded'),column('hoursWorked','Hours worked',m=>blank(m.hours)?'—':m.hours),column('firstLoading','First loading',m=>m.firstLoading||'—'),column('lastLoading','Last loading',m=>m.lastLoading||'—'),
 column('redTotal','Red minutes (above '+RED_AFTER+')',m=>m.rank?Math.round(m.redMinutes):'—',m=>m.rank?(m.redMinutes>0?<span className="tt-band lm-b4">{Math.round(m.redMinutes)}</span>:0):'—',m=>m.rank?m.redMinutes:-1),
 column('redStops','Red stops',m=>m.rank?m.redStops:'—',null,m=>m.rank?m.redStops:-1),
 column('stops','Idle stops',m=>m.rank?m.stops:'—',null,m=>m.rank?m.stops:-1),
 column('idleMinutes','Total idle time',m=>m.rank?idleText(m.idleMinutes):'—',null,m=>m.rank?m.idleMinutes:-1),
 column('longestStop','Longest stop',m=>stopText(m.longest),null,m=>m.longest?.minutes??-1),
 column('bdMinutes','In BD (Pulse)',m=>m.bdMinutes>0?idleText(m.bdMinutes):'—',null,m=>m.bdMinutes||0),
 column('exceptedMinutes','Exception time taken out (min)',m=>m.exceptedMinutes>0?Math.round(m.exceptedMinutes):'—',null,m=>m.exceptedMinutes||0)];

// The commentary of the shift on screen. It is asked for when a shift is opened (and never before); the server keeps it by
// its figures, so opening the same shift again costs nothing. `again` writes it afresh.
export function useShiftCommentary({ranking,token='',fetcher=null,enabled=true}){
 const digest=useMemo(()=>enabled&&ranking?.ranked.length?shiftDigest(ranking):'',[enabled,ranking]);
 const [state,setState]=useState({digest:'',busy:false,error:'',data:null,startedAt:0}),[again,setAgain]=useState(0),lastAgain=useRef(0);
 useEffect(()=>{
  if(!digest)return undefined;
  const controller=new AbortController(),fresh=lastAgain.current!==again;lastAgain.current=again;
  setState(s=>({digest,busy:true,error:'',data:s.digest===digest?s.data:null,startedAt:Date.now()}));
  (fetcher||fetch)('/api/reports/shift-chart/commentary',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},signal:controller.signal,
   body:JSON.stringify({site:ranking.site,date:ranking.date,shift:ranking.shift,digest,...(fresh?{fresh:true}:{})})})
   .then(async response=>{const body=await response.json().catch(()=>({}));if(!response.ok)throw Error(body.error||'The commentary could not be read ('+response.status+').');return body;})
   .then(body=>setState({digest,busy:false,error:'',data:body,startedAt:0}))
   .catch(error=>{if(error?.name!=='AbortError')setState(s=>({...s,digest,busy:false,error:error.message}));});
  return()=>controller.abort();
 },[digest,again,token]);
 const mine=state.digest===digest;
 return {busy:mine&&state.busy,error:mine?state.error:'',data:mine?state.data:null,startedAt:state.startedAt,writeAgain:()=>setAgain(n=>n+1)};
}
function Seconds({startedAt}){
 const [,redraw]=useState(0);
 useEffect(()=>{const timer=setInterval(()=>redraw(n=>n+1),500);return()=>clearInterval(timer);},[]);
 return <>{Math.max(0,Math.round((Date.now()-startedAt)/1000))} s</>;
}
const Named=({title,tone,list,empty})=><div className={'sc-named sc-named-'+tone}><h4>{title}</h4>
 {list.length?<ol>{list.map(item=><li key={item.door}><span className={'lm-chart-sr lm-sr-'+tone}>{item.rank}</span><b>{item.door}</b><span>{item.remark}</span></li>)}</ol>:<p className="sc-none">{empty}</p>}</div>;
// Step 3, first block. The lines naming a machine are checked against the ranking before they are drawn (checkedCommentary).
export function CommentaryPanel({where,ranking,commentary}){
 const shown=checkedCommentary(commentary.data?.commentary,ranking);
 return <section className="sc-commentary" aria-label="AI commentary" data-step-no={3}>
  <div className="lm-tl-head sc-head"><h3>Step 3 · AI commentary · {where}</h3><StepHeadingBack step={3}/>
   {ranking.ranked.length>0&&<button type="button" className="secondary sc-again" disabled={commentary.busy} onClick={commentary.writeAgain} title="Have the commentary written afresh from the figures below">Write again</button>}</div>
  {!ranking.ranked.length&&<p className="sc-none" role="status">No machine of this shift has two loadings with a time, so there is nothing to rank or to comment on.</p>}
  {commentary.busy&&<p role="status" className="sc-wait">Writing the commentary of this shift… <Seconds startedAt={commentary.startedAt}/></p>}
  {commentary.error&&<p role="alert" className="sc-error">{commentary.error}</p>}
  {shown&&<>
   {shown.summary&&<p className="sc-summary">{shown.summary}</p>}
   <div className="sc-columns"><Named title="Worst performers" tone="red" list={shown.worst} empty="No machine of this shift has red minutes."/><Named title="Top performers" tone="green" list={shown.best} empty="—"/></div>
   {shown.common&&<p className="sc-common"><b>Common stop:</b> {shown.common}</p>}
   {shown.actions.length>0&&<div className="sc-actions"><h4>To check</h4><ul>{shown.actions.map((line,i)=><li key={i}>{line}</li>)}</ul></div>}
   <p className="sc-foot">Written by AI (Claude) from the figures of the ranking below{commentary.data.writtenAt?' on '+formatDisplayDateTime(commentary.data.writtenAt):''}{commentary.data.writtenBy?', first opened by '+commentary.data.writtenBy:''}. The ranking itself is worked out by Pulse-II's rules, not by the AI. Check the strip before acting on a line.</p>
  </>}
 </section>;
}
// Every machine of the shift as its 8-hour strip, in the order of the ranking. Pressing a strip opens that machine.
function ShiftCharts({items,where,onOpen,picked}){
 const box=useRef(null),title='Chart of every machine · worst first · '+where;
 if(!items.length)return <p className="tt-insight lm-charts-note" role="status">No machine of this shift has a timed loading or a breakdown in Pulse to draw.</p>;
 return <section ref={box} className="lm-timeline lm-charts sc-charts" aria-label="Chart of every machine">
  <div className="lm-charts-head"><h3>{title}</h3><button type="button" className="secondary lm-charts-print" onClick={()=>printMachineCharts(box.current,title)}>Print charts (A3)</button></div>
  <Legend/>
  {items.map(({machine,entry})=><article key={entry.id} className={'lm-chart-card'+(picked===entry.id?' sc-card-picked':'')}>
   <header className="lm-chart-head">
    {machine.rank?<span className={'lm-chart-sr lm-sr-'+rankTone(machine)} title={'Rank '+machine.rank+' of the shift, worst first'}>{machine.rank}</span>:<span className="lm-chart-sr sc-sr-none" title="Not ranked">—</span>}
    <b>{machine.door}</b><span>{machine.machineName||'—'}</span><span>{machine.operator||'—'}</span>
    <span>Hours worked <b>{blank(machine.hours)?'—':machine.hours}</b></span><span>Total idle <b>{machine.rank?idleText(machine.idleMinutes):'—'}</b></span>
    {machine.rank&&<span>Red minutes <b>{Math.round(machine.redMinutes)}</b></span>}<span><b>{machine.trips}</b> trips</span>
    {machine.state!=='running'&&<span className={'lm-status lm-status-'+machine.state}>{machine.statusLabel}</span>}
   </header>
   <div className="lm-tl-scroll"><div className="lm-tl-inner"><Strip entry={entry} label="" single onPick={()=>{}} onOpen={()=>onOpen(entry)}/></div></div>
  </article>)}
  <p className="lm-tl-foot">One chart per loading machine of the shift, the worst on top: most red minutes (the minutes of a stop above {RED_AFTER}), then most idle time. The machines not ranked come last. Press a chart to open that machine with every loading below.</p>
 </section>;
}

export default function ShiftChartReport({records=[],assets=[],fleet=[],batches=[],pulseBreakdowns=null,pulseBreakdownsError='',tripExceptions=[],filters={},period='',ReportSection,dataReady=true,token='',fetcher=null,commentaryEnabled=true}){
 const [site,setSite]=useState(''),[slot,setSlot]=useState(null),[machine,setMachine]=useState(''),[card,setCard]=useState('');
 const entries=useMemo(()=>machineShifts(records,{assets,fleet,batches,filters,pulseBreakdowns}),[records,assets,fleet,batches,filters,pulseBreakdowns]);
 const rowsOfCard=useMemo(()=>cardRowsOf(records),[records]);
 const sites=useMemo(()=>summarise(entries,'site'),[entries]);
 const siteEntries=useMemo(()=>!site?[]:site===EVERY?entries:entries.filter(e=>e.site===site),[entries,site]);
 const shifts=useMemo(()=>summarise(siteEntries,'shift'),[siteEntries]);
 const slotEntries=useMemo(()=>slot?siteEntries.filter(e=>groupKey('shift',e)===slot.key):[],[siteEntries,slot]);
 const ranking=useMemo(()=>slot&&slotEntries.length?rankShift(slotEntries,tripExceptions):null,[slot,slotEntries,tripExceptions]);
 const commentary=useShiftCommentary({ranking,token,fetcher,enabled:commentaryEnabled});
 const reset=()=>{setSite('');setSlot(null);setMachine('');setCard('');};
 const openSite=row=>{setSite(row.total?EVERY:row.key);setSlot(null);setMachine('');setCard('');};
 const openSlot=row=>{setSlot({key:row.key,label:(site===EVERY?row.site+' · ':'')+day(row.date)+' · '+row.shift});setMachine('');setCard('');};
 const siteLabel=site===EVERY?'All sites':site,manySites=site===EVERY;
 // The lines of Step 3: ranked worst first, then ran but not judged, then in BD and no hours.
 const order=ranking?[...ranking.ranked,...ranking.notJudged,...ranking.notRun]:[];
 const byId=new Map(slotEntries.map(e=>[e.id,e]));
 const chartItems=order.map(m=>({machine:m,entry:byId.get(m.id)})).filter(c=>c.entry&&canDraw(c.entry));
 const opened=machine?byId.get(machine)||null:null,openedLine=opened?order.find(m=>m.id===opened.id):null;
 const lines=opened?loadingLines([opened],''):[],cardRows=card&&opened?rowsOfCard(card):[],cardHead=cardRows[0]||null;
 const where=slot?(manySites?'':siteLabel+' · ')+slot.label:'';
 const crumbs=[['All sites',reset],...(site?[[siteLabel,()=>{setSlot(null);setMachine('');setCard('');}]]:[]),...(slot?[[slot.label,()=>{setMachine('');setCard('');}]]:[]),
  ...(opened?[['Machine '+opened.door,()=>setCard('')]]:[]),...(cardHead?[[cardHead.book||'Trip card',null]]:[])];
 const back=crumbs.length>1?crumbs.at(-2)[1]:null,backTo=crumbs.length>1?'Back to '+crumbs.at(-2)[0]:'';
 const gridBoxes=[...BANDS.map(b=>({key:b.key,label:'Idle '+b.label,range:bandRange(b),className:'tt-band lm-'+b.key})),{key:'breakdown',label:STATES.breakdown,note:'In BD',className:'lm-count lm-breakdown'},{key:'nohours',label:STATES.nohours,note:'No hours',className:'lm-count lm-nohours'}];
 const shiftGrid=dateShiftGrid(shifts.rows.map(r=>({...r,judgedHours:r.percent===null?0:r.percent*r.shiftHours/100})),{sumKeys:['machineShifts','running','breakdown','nohours','trips','judgedHours','shiftHours','stops','idleMinutes',...BANDS.map(b=>b.key)],
  lineOf:r=>manySites?siteDateLine(r):dateLine(r)});
 const shiftDay=[{key:'machines',label:'Machine shifts',value:t=>t.machineShifts},{key:'trips',label:'Trips loaded',value:t=>t.trips},{key:'stops',label:'Idle stops',value:t=>t.stops}];
 const shiftExport=dateShiftExport(shiftGrid,{count:r=>r.machineShifts,countLabel:'machines',boxes:gridBoxes,dayColumns:shiftDay});
 const picked=(r,key)=>key&&(r.total?key===EVERY:r.key===key)?' report-row-picked':'';
 const rankLine=ranking?`${ranking.totals.ranked} of ${ranking.totals.machines} loading machines are ranked. Together they stood idle ${idleText(ranking.totals.idleMinutes)}, of it ${Math.round(ranking.totals.redMinutes)} red minutes in ${ranking.totals.redStops} stops above ${RED_AFTER} minutes.`
  +(ranking.totals.exceptedMinutes>0?` ${Math.round(ranking.totals.exceptedMinutes)} minutes inside the approved exception time (${ranking.periods.map(p=>p.reason+' '+p.from+' to '+p.to).join(', ')}) are taken out.`:'')
  +(ranking.common.length?` Most machines stood together from ${ranking.common.map(c=>c.fromClock+' to '+c.toClock+' ('+c.machines+' machines)').join(', ')}: a likely common stop.`:'')
  +(ranking.stage&&ranking.stage==='vlb_open'?' The VLB of this shift is still open: the figures are complete only after it is locked.':''):'';
 return <div className="tt-report lm-report sc-report">
  <nav className="tt-crumbs" aria-label="Steps">{back&&<StepBackButton onBack={back} label={backTo}/>}{crumbs.map(([label,go],i)=><React.Fragment key={i}>{i>0&&<span aria-hidden="true">›</span>}{go&&i<crumbs.length-1?<button type="button" onClick={go}>{label}</button>:<strong aria-current="step">{label}</strong>}</React.Fragment>)}</nav>
  {pulseBreakdownsError&&<p className="tt-insight lm-pulse-note" role="status">Pulse could not be read just now ({pulseBreakdownsError}). The breakdowns shown are the ones copied onto the ELB cards when they were saved; press Refresh to read Pulse again.</p>}
  <p className="tt-insight">Press a site, then one shift box: the report shows every loading machine of that shift together, worst to best, with an AI commentary on top.</p>
  <ReportSection key="sc-sites" reportKey="Shift chart sites" dataReady={dataReady} title={'Step 1 · Shift chart · All sites · '+period} category="operations-shift-chart-sites" description="One line per site. Press a site to see it date by date and shift by shift."
   rows={sites.rows.length?[...sites.rows,sites.total]:[]} columns={summaryColumns('site',openSite)} rowKey={r=>r.id} rowClassName={r=>(r.total?'tt-total':'')+picked(r,site)} isTotalRow={isTotal} onRowClick={openSite} emptyMessage="No loading machine in these dates and filters."/>
  {site&&<ReportSection key={'sc-shifts-'+site} reportKey="Shift chart shifts" dataReady={dataReady} title={'Step 2 · Shift chart · '+siteLabel+' · date by shift · '+period} category="operations-shift-chart-shifts" description="In each box: the machines of that shift, then its idle stops of each band and, last, the machines in BD and with no hours. Press one box to see every machine of that shift together, with the AI commentary and the worst to best ranking."
   rows={shiftExport.rows} columns={shiftExport.columns} rowKey={r=>r.id} showSearch={false} recordDateFilter={false}>
   <DateShiftGrid grid={shiftGrid} count={r=>r.machineShifts} countLabel="Machines" boxes={gridBoxes} dayColumns={shiftDay} cellNote={r=>r.stageLabel} onOpen={r=>openSlot(r)}
    isPicked={r=>slot?.key===r.key} ariaLabel="Loading machines by date and shift" emptyMessage="No shift with a loading machine here."/>
  </ReportSection>}
  {slot&&ranking&&<>
   <CommentaryPanel where={where} ranking={ranking} commentary={commentary}/>
   <p className="tt-insight">{rankLine}</p>
   <ReportSection key={'sc-ranking-'+slot.key} reportKey="Shift chart worst to best" dataReady={dataReady} showSearch={false} recordDateFilter={false} title={'Worst to best · every loading machine · '+where} category="operations-shift-chart-ranking"
    description={'One line per loading machine of the shift, the worst on top: most red minutes (the minutes of one stop above '+RED_AFTER+'), then most idle time (every stop above '+IDLE_LIMIT+' minutes in full), then the longest stop. Breakdown in Pulse and approved exception time are taken out first. A machine in BD, with no hours, or without two timed loadings is listed after the ranked ones and is not ranked. Press a line to open that machine.'}
    rows={order} columns={rankingColumns} rowKey={m=>m.id} rowClassName={m=>(m.state==='breakdown'?'lm-row-breakdown':m.state==='nohours'?'lm-row-nohours':'')+(machine===m.id?' report-row-picked':'')} onRowClick={m=>{setMachine(m.id);setCard('');}} emptyMessage="No loading machine in this shift."/>
   <ShiftCharts items={chartItems} where={where} picked={machine} onOpen={e=>{setMachine(e.id);setCard('');}}/>
  </>}
  {opened&&<>
   <ShiftTimelines entries={[opened]} step="Step 4 · "/>
   {opened.loadings>0&&<ReportSection key={'sc-trips-'+opened.id} reportKey="Shift chart loadings" dataReady={dataReady} recordDateFilter={false} title={'Step 4 · Every loading · Machine '+opened.door+(openedLine?.rank?' · rank '+openedLine.rank:'')+' · '+where} category="operations-shift-chart-loadings"
    description={'One line per loading in the order of the shift, with the minutes since the loading before: green up to '+IDLE_LIMIT+' minutes, orange up to '+RED_AFTER+', red above '+RED_AFTER+'. A stop of '+COMMON_STOP+' minutes or more that most machines share is likely a common stop. Press a line to see the trip card of the tipper loaded.'}
    rows={lines} columns={tripColumns(false,false)} rowKey={l=>l.id} rowClassName={l=>'lm-line lm-line-'+l.tone+(card&&l.to?.recordId===card?' report-row-picked':'')} onRowClick={l=>setCard(l.to.recordId)} emptyMessage="No loading with a time here."/>}
  </>}
  {opened&&card&&cardHead&&<ReportSection key={'sc-card-'+card} reportKey="Shift chart trip card" dataReady={dataReady} showSearch={false} title={'Step 5 · Trip card '+cardHead.book} category="operations-shift-chart-card" description={`${cardHead.site} · ${day(cardHead.date)} · ${cardHead.shift} · Door ${cardHead.door} · ${cardHead.driver||'Name not recorded'} · every trip row of this card`}
   rows={cardRows} columns={cardColumns} rowKey={e=>e.id} emptyMessage="No trip rows on this card."/>}
  <details className="tt-notes"><summary>How this report ranks</summary><ul>
   <li>The machines, their loadings, idle stops and breakdowns are the same as in Loading Equipment-wise Report (Chart). An idle stop is the time from one loading to the next by the same machine, less any time in breakdown in Pulse, when it is above {IDLE_LIMIT} minutes.</li>
   <li>Approved exception time (breakfast, or a stop approved by OTP for the site, date and shift) is taken out of a stop first, and the stop is judged again on what is left.</li>
   <li>Red minutes are the minutes of one stop above {RED_AFTER}: a stop of 79 minutes has 59 red minutes. The worst machine is the one with the most red minutes; then the most idle time; then the longest stop.</li>
   <li>Not ranked: a machine in BD, a machine with no hours, and a machine that ran but has fewer than two loadings with a time.</li>
   <li>Common stop: {COMMON_STOP} minutes or more in which most of the ranked machines stood together. It is told to the AI as a likely blasting, meal break or road stop.</li>
   <li>The AI commentary is written by Claude from the figures of the ranking only. It is written once for a shift and kept; when a card of the shift is saved or changed later the figures change and a new commentary is written. Write again writes it afresh.</li>
   <li>The time before the first loading and after the last loading of the shift is not counted; the first and last loading times are shown.</li>
  </ul></details>
 </div>;
}
