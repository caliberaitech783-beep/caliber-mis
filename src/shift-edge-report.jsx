import React,{useMemo,useState} from 'react';
import {StepBackButton} from './step-back.jsx';
import {DateShiftGrid,dateShiftGrid,dateShiftExport,dateLine} from './date-shift-grid.jsx';
import {IDLE_LIMIT,RED_AFTER,machineShifts,loadingLines} from '../shared/loading-machine-report.mjs';
import {cardRowsOf} from '../shared/loading-machine-steps.mjs';
import {EDGE_ALLOWANCE,RETURN_ALLOWANCE,MIN_RETURNS,MIN_RATE_MINUTES,MIN_MATCH_LOADINGS,MATCHED,NEAR,RANK_KEY,edgeLines,rankEdgeShift,edgeTotals,edgeSites,edgeSlots,edgeRanking,moveSuggestions,toneOf,matchTone} from '../shared/shift-edge-report.mjs';
import {ShiftTimelines,tripColumns,cardColumns} from './loading-machine-report.jsx';
import './trip-timing-report.css';
import './loading-machine-report.css';
import './shift-edge-report.css';

// Shift Loss & Tipper Match (dashboard Sr 12). Owner, 15 Dec 2026: "inefficiency report based on the first and last
// reported loading time ... versus the shift timing", "for each machine ... and also shift wise, operator wise, ranking
// also should come", and, with his corrected Tipper Match proposal, "make this complete one in fresh called serial
// number 12". Step 1 the sites, Step 2 date by shift and the rankings of the dates (operator, machine, shift), Step 3
// every machine of one shift (where its shift went, and its tipper match) or the shifts behind one ranking line, Step 4
// one machine: its shift as one bar, every stop with its split, its tippers, the Loading (Chart) time-line and every
// loading, Step 5 the trip card. It reads the same download and the same machine shifts as Loading Equipment-wise Report
// (Chart) and asks the server nothing; the figures are worked out by rule in shared/shift-edge-report.mjs.
const blank=v=>v===null||v===undefined||v==='';
const day=date=>/^\d{4}-\d{2}-\d{2}/.test(String(date))?date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(2,4):date;
const column=(key,label,value,render,sortBy)=>({key,label,value:value||(r=>blank(r[key])?'—':r[key]),...(render?{render}:{}),...(sortBy?{sortValue:sortBy}:{})});
const isTotal=r=>Boolean(r.total);
const whole=v=>blank(v)?'—':Math.round(v);
const one=v=>blank(v)?'—':Number(v).toFixed(1);
// A figure of minutes: every column of minutes sorts by its number, a line with none last.
const minutes=(key,label)=>column(key,label,r=>whole(r[key]),null,r=>r[key]??-1);
// Late start and early stop in their colour: green on time, orange up to the allowance, red above it.
const toned=(key,label)=>column(key,label,r=>whole(r[key]),r=>blank(r[key])?'—':<span className={'se-min se-'+toneOf(r[key])}>{Math.round(r[key])}</span>,r=>r[key]??-1);
const counts=(key,label)=>column(key,label,r=>r[key]??'—',null,r=>r[key]??-1);
const two=v=>blank(v)?'—':Number(v).toFixed(2);
const figure=(key,label,show=one)=>column(key,label,r=>show(r[key]),null,r=>r[key]??-1);
const worstText=w=>w?day(w.date)+' · '+w.shift+' · '+w.door+' · '+Math.round(w.avoidable)+' min':'—';
// Machine-side: late start + early stop with a tipper due + idle with a tipper due. Short of tippers: early stop and idle before a tipper was due.
const sides=[minutes('operatorMin','Machine-side (min)'),minutes('supplyMin','Short of tippers (min)')];
const sums=[minutes('lateStart','Late start (min)'),minutes('earlyStop','Early stop (min)'),...sides,minutes('idleCommon','Common stop (min)'),minutes('bd','Breakdown (min)'),minutes('exception','Exception time (min)')];
const above=[counts('lateAbove','Late start above '+EDGE_ALLOWANCE+' min (shifts)'),counts('stopAbove','Early stop above '+EDGE_ALLOWANCE+' min (shifts)'),counts('onTime','On time at both ends (shifts)')];
const matches=[counts('few','Too few tippers (shifts)'),counts('matched','Matched (shifts)'),counts('many','Too many tippers (shifts)'),figure('avgMatch','Average match factor',two),minutes('queue','Tipper queue (min)')];
const lostTrips=column('lostTrips','Lost trips at the two ends (about)',r=>one(r.lostTrips),null,r=>r.lostTrips??-1);
const matchCell=(key='matchFactor')=>column(key,key==='matchFactor'?'Match factor':'Average match factor',r=>two(r[key]),r=>blank(r[key])?'—':<span className={'se-min se-'+matchTone(r[key])}>{two(r[key])}</span>,r=>r[key]??-1);
export const siteColumns=[column('site','Site'),counts('machineShifts','Machine shifts'),counts('judged','Judged'),counts('notJudged','Not judged'),...sums,figure('avgAvoidable','Average not loading per shift (min)'),...above,...matches,lostTrips];
// Step 3, where the shift went. `dated`: the lines are the shifts behind a ranking line, so each says its date and shift.
export const machineColumns=({dated=false}={})=>[
 ...(dated?[column('date','Date',l=>day(l.date),null,l=>l.date),column('shift','Shift')]:[column('rank','Rank',l=>l.rank??'—',l=>l.rank?<span className={'lm-chart-sr lm-sr-'+toneOf(l.operatorMin)}>{l.rank}</span>:'—',l=>l.rank??9999)]),
 column('door','Door no.'),column('machineName','Machine'),column('operator','Operator'),
 column('status','Status',l=>l.judged?'Judged':l.reason,l=>l.judged?'Judged':<span className={'lm-status lm-status-'+l.state}>{l.reason}</span>),
 column('shiftTiming','Shift timing',l=>l.shiftFrom?l.shiftFrom+' to '+l.shiftTo:'—'),
 column('firstLoading','First loading',l=>l.firstLoading||'—'),minutes('earlyStart','Early start (min)'),toned('lateStart','Late start (min)'),
 column('lastLoading','Last loading',l=>l.lastLoading||'—'),toned('earlyStop','Early stop (min)'),minutes('noTipper','Early stop · no tipper due (min)'),minutes('stopDue','Early stop · tipper due (min)'),
 column('tipperDue','First tipper due back',l=>!l.judged?'—':l.earlyStop>0&&!l.splitKnown?'Not known':l.dueClock?l.dueClock+' · '+l.dueDoor:l.earlyStop>0?'After the shift':'—'),
 counts('idleStops','Idle stops above '+IDLE_LIMIT+' min'),minutes('idleShort','Idle · short of tippers (min)'),minutes('idleDue','Idle · tipper due, not loaded (min)'),minutes('idleUnknown','Idle · tipper time not known (min)'),
 minutes('idleCommon','Idle · common stop (min)'),minutes('bd','Breakdown (min)'),minutes('exception','Exception time (min)'),minutes('loading','Loading (min)'),...sides,
 counts('trips','Trips loaded'),counts('untimed','Loadings without a time'),lostTrips];
// Step 3, tipper match: the proposal's figures for every machine of the shift.
export const matchColumns=({dated=false}={})=>[
 ...(dated?[column('date','Date',l=>day(l.date),null,l=>l.date),column('shift','Shift')]:[]),
 column('door','Door no.'),column('machineName','Machine'),counts('tipperCount','Tippers loaded'),figure('attached','Tippers attached'),counts('trips','Trips loaded'),
 figure('interval','Loading interval (min)'),figure('haul','Loading to unloading (min)'),figure('usualReturn','Usual return (min)'),figure('quickReturn','Fastest-quarter return (min)'),figure('cycle','Tipper cycle (min)'),matchCell(),counts('needed','Tippers needed'),
 column('verdict','Verdict',l=>!l.judged?l.reason:l.verdict||l.matchReason||'—',l=>!l.judged?l.reason:l.verdict?<span className={'se-verdict se-'+matchTone(l.matchFactor)}>{l.verdict}</span>:l.matchReason||'—'),
 ...[...sides].reverse(),minutes('queue','Tipper queue (min)'),minutes('bdWait','Waiting for machine in BD (min)')];
// Step 4: every stop of one machine shift, and its tippers.
const KINDS={load:'Loading',late:'Late start',stopno:'Early stop · no tipper due',stopdue:'Early stop · tipper due',short:'Idle · short of tippers',due:'Idle · tipper due, not loaded',unknown:'Idle · tipper time not known',common:'Idle · common stop',bd:'Breakdown',exception:'Exception time'};
export const stopColumns=[column('kind','Stop'),column('fromClock','From'),column('toClock','To'),minutes('minutes','Minutes'),minutes('short','No tipper due (min)'),minutes('due','Machine-side (min)'),minutes('unknown','Tipper time not known (min)'),
 minutes('common','Common stop (min)'),minutes('bd','Breakdown taken out (min)'),minutes('exception','Exception time taken out (min)'),column('tipperDue','First tipper due',r=>r.dueClock?r.dueClock+' · '+r.dueDoor:'—'),column('door','Tipper loaded next',r=>r.door||'—'),column('driver','Driver',r=>r.driver||'—')];
export const tipperColumns=[column('door','Tipper'),column('driver','Driver'),counts('here','Loadings at this machine'),counts('all','Timed loadings in the shift'),figure('share','Counted as attached'),minutes('queue','Tipper queue (min)'),minutes('bdWait','Waiting for machine in BD (min)')];
const RANKINGS={operator:{label:'Operator-wise',name:'Operator'},machine:{label:'Machine-wise',name:'Door no.'},shift:{label:'Shift-wise',name:'Shift'}};
const rankFigure=by=>column(RANK_KEY[by],by==='operator'?'Average machine-side per shift (min)':'Average not loading per shift (min)',r=>one(r[RANK_KEY[by]]),r=>blank(r[RANK_KEY[by]])?'—':<span className={'se-min se-'+toneOf(r[RANK_KEY[by]])}>{one(r[RANK_KEY[by]])}</span>,r=>r[RANK_KEY[by]]??-1);
export const rankingColumns=by=>[
 column('rank','Rank',r=>r.rank??'—',r=>r.rank?<span className={'lm-chart-sr lm-sr-'+toneOf(r[RANK_KEY[by]])}>{r.rank}</span>:'—',r=>r.rank??9999),
 column('label',RANKINGS[by].name),...(by==='operator'?[column('caliberId','Caliber ID'),column('doorNos','Door no.',r=>r.total?'—':r.doors.join(', '))]:by==='machine'?[column('machineName','Machine')]:[]),
 counts('judged','Shifts judged'),counts('notJudged','Not judged'),rankFigure(by),
 figure('avgLate','Average late start (min)'),figure('avgStop','Average early stop (min)'),
 ...sums,...above,...matches,column('worstShift','Worst shift',r=>worstText(r.worst),null,r=>r.worst?.avoidable??-1),lostTrips];
const BOXES=[{key:'lateAbove',label:'Late start above '+EDGE_ALLOWANCE+' min',className:'tt-band se-late'},{key:'stopAbove',label:'Early stop above '+EDGE_ALLOWANCE+' min',className:'tt-band se-stop'},{key:'onTime',label:'On time at both ends',className:'tt-band se-ok'},
 {key:'few',label:'Too few tippers',className:'tt-band se-few'},{key:'many',label:'Too many tippers',className:'tt-band se-many'}];
const DAY_COLUMNS=[{key:'operatorMin',label:'Machine-side (min)',value:t=>Math.round(t.operatorMin)},{key:'supplyMin',label:'Short of tippers (min)',value:t=>Math.round(t.supplyMin)},{key:'queue',label:'Tipper queue (min)',value:t=>Math.round(t.queue)}];
const hm=m=>{const n=Math.round(m);return n<60?n+' min':Math.floor(n/60)+' h '+String(n%60).padStart(2,'0');};
export const totalsLine=t=>`${t.judged} of ${t.machineShifts} machine shifts are judged: ${hm(t.shiftMinutes)} of shift time. Loading ${hm(t.loading)} · machine-side ${hm(t.operatorMin)} (late start ${Math.round(t.lateStart)} min, early stop with a tipper due ${Math.round(t.stopDue)} min, idle with a tipper due ${Math.round(t.idleDue)} min)`
 +` · short of tippers ${hm(t.supplyMin)} (idle ${Math.round(t.idleShort)} min, early stop ${Math.round(t.noTipper)} min)`+(t.idleUnknown>0?` · tipper time not known ${hm(t.idleUnknown)}`:'')+(t.idleCommon>0?` · common stop ${hm(t.idleCommon)}`:'')
 +` · breakdown ${hm(t.bd)} · exception time ${hm(t.exception)}. Tipper match: ${t.few} too few, ${t.matched} matched, ${t.many} too many`+(t.noMatch?`, ${t.noMatch} without a match factor`:'')+`; tipper queue ${hm(t.queue)}.`;
export const moveLine=m=>`Consider moving 1 tipper from ${m.from} to ${m.to}: ${m.from} ${m.fromBefore.toFixed(2)} → ${m.fromAfter.toFixed(2)}, ${m.to} ${m.toBefore.toFixed(2)} → ${m.toAfter.toFixed(2)}.`;
// The shift of one machine as one bar: every minute in its own colour, in the order of the clock.
export function ShiftBar({line}){
 const total=line.segments.reduce((s,g)=>s+g.minutes,0)||1,used=[...new Set(line.segments.map(g=>g.kind))];
 return <div className="se-bar-wrap">
  <div className="se-bar" role="img" aria-label={`Machine ${line.door}: shift ${line.shiftFrom} to ${line.shiftTo}, `+Object.keys(KINDS).filter(k=>used.includes(k)).map(k=>KINDS[k]+' '+line.segments.filter(g=>g.kind===k).reduce((s,g)=>s+g.minutes,0)+' min').join(', ')}>
   {line.segments.map(g=><i key={g.from} className={'se-seg se-seg-'+g.kind} style={{width:g.minutes/total*100+'%'}} title={`${KINDS[g.kind]} · ${g.fromClock} to ${g.toClock} · ${g.minutes} min`}/>)}
  </div>
  <div className="se-bar-ends"><span>{line.shiftFrom}</span><span>{line.shiftTo}</span></div>
  <p className="se-legend">{Object.keys(KINDS).filter(k=>used.includes(k)).map(k=><span key={k}><i className={'se-seg-'+k}/>{KINDS[k]}</span>)}</p>
 </div>;
}

export default function ShiftEdgeReport({records=[],assets=[],fleet=[],batches=[],pulseBreakdowns=null,pulseBreakdownsError='',tripExceptions=[],filters={},period='',ReportSection,dataReady=true,initial=null}){
 const [open,setOpen]=useState(()=>({site:'',slot:null,by:'operator',pick:'',machine:'',card:'',...(initial||{})}));
 const set=patch=>setOpen(now=>({...now,...patch}));
 // A card the rules cannot read must not take the dashboard down with it: the screen says so in a line.
 const worked=useMemo(()=>{
  try{const entries=machineShifts(records,{assets,fleet,batches,filters,pulseBreakdowns});return {entries,lines:edgeLines(entries,{records,rules:tripExceptions}),failed:''};}
  catch(error){return {entries:[],lines:[],failed:String(error?.message||error)};}
 },[records,assets,fleet,batches,filters,pulseBreakdowns,tripExceptions]);
 const {entries,lines,failed}=worked;
 const rowsOfCard=useMemo(()=>cardRowsOf(records),[records]);
 const sites=useMemo(()=>edgeSites(lines),[lines]);
 // A login of one site, or a Site filter at the top, leaves one site: it opens by itself.
 const site=open.site||(sites.rows.length===1?sites.rows[0].site:'');
 const siteLines=useMemo(()=>site?lines.filter(l=>l.site===site):[],[lines,site]);
 const slots=useMemo(()=>edgeSlots(siteLines),[siteLines]);
 const ranking=useMemo(()=>site?edgeRanking(siteLines,open.by):{rows:[],total:null,unnamed:0},[siteLines,site,open.by]);
 const slot=open.slot&&slots.some(r=>r.key===open.slot.key)?open.slot:null;
 const picked=!slot&&open.pick?ranking.rows.find(r=>r.id===open.pick)||null:null;
 const stepLines=useMemo(()=>slot?rankEdgeShift(siteLines.filter(l=>l.slotKey===slot.key))
  :picked?[...picked.lines].sort((a,b)=>String(b.date).localeCompare(String(a.date))||a.shift.localeCompare(b.shift,undefined,{numeric:true})||String(a.door).localeCompare(String(b.door),undefined,{numeric:true})):[],[siteLines,slot,picked]);
 const stepTotals=useMemo(()=>stepLines.length?edgeTotals(stepLines):null,[stepLines]);
 const moves=useMemo(()=>slot?moveSuggestions(stepLines):[],[slot,stepLines]);
 const byId=useMemo(()=>new Map(entries.map(e=>[e.id,e])),[entries]);
 const opened=open.machine&&stepLines.some(l=>l.id===open.machine)?byId.get(open.machine)||null:null,openedLine=opened?stepLines.find(l=>l.id===opened.id):null;
 const loadings=opened?loadingLines([opened],''):[],cardRows=open.card&&opened?rowsOfCard(open.card):[],cardHead=cardRows[0]||null;
 const where=slot?site+' · '+slot.label:picked?site+' · '+picked.label+' · '+period:'';
 const grid=dateShiftGrid(slots,{sumKeys:['machineShifts','judged','lateAbove','stopAbove','onTime','few','many','operatorMin','supplyMin','queue'],lineOf:dateLine});
 const gridExport=dateShiftExport(grid,{count:r=>r.judged,countLabel:'machines judged',boxes:BOXES,dayColumns:DAY_COLUMNS});
 const crumbs=[['All sites',()=>set({site:'',slot:null,pick:'',machine:'',card:''})],...(site?[[site,()=>set({slot:null,pick:'',machine:'',card:''})]]:[]),...(slot?[[slot.label,()=>set({machine:'',card:''})]]:picked?[[picked.label,()=>set({machine:'',card:''})]]:[]),
  ...(opened?[['Machine '+opened.door,()=>set({card:''})]]:[]),...(cardHead?[[cardHead.book||'Trip card',null]]:[])];
 const back=crumbs.length>1?crumbs.at(-2)[1]:null,backTo=crumbs.length>1?'Back to '+crumbs.at(-2)[0]:'';
 const lineClass=l=>(l.state==='breakdown'?'lm-row-breakdown':l.state==='nohours'?'lm-row-nohours':'')+(open.machine===l.id?' report-row-picked':'');
 const openSlot=r=>set({slot:{key:r.key,label:day(r.date)+' · '+r.shift,stage:r.stage},pick:'',machine:'',card:''});
 return <div className="tt-report lm-report se-report">
  <nav className="tt-crumbs" aria-label="Steps">{back&&<StepBackButton onBack={back} label={backTo}/>}{crumbs.map(([label,go],i)=><React.Fragment key={i}>{i>0&&<span aria-hidden="true">›</span>}{go&&i<crumbs.length-1?<button type="button" onClick={go}>{label}</button>:<strong aria-current="step">{label}</strong>}</React.Fragment>)}</nav>
  {pulseBreakdownsError&&<p className="tt-insight lm-pulse-note" role="status">Pulse could not be read just now ({pulseBreakdownsError}). The breakdowns taken out are the ones copied onto the ELB cards when they were saved; press Refresh to read Pulse again.</p>}
  {failed&&<p role="alert">The report could not be worked out ({failed}). Press Refresh; if it stays, tell the MIS team.</p>}
  <p className="tt-insight">Where the whole shift of each loading machine went: loading, late start, early stop, idle for want of tippers, idle with a tipper due, breakdown and exception time; and whether it had too few or too many tippers. Press a site, then a shift box for every machine of that shift, or a line of the ranking for the shifts of one operator, machine or shift.</p>
  <ReportSection key="se-sites" reportKey="Shift start end loss sites" dataReady={dataReady} title={'Step 1 · Shift loss & tipper match · All sites · '+period} category="operations-shift-edge-sites"
   description={'One line per site: its machine shifts of the dates and where their minutes went. Machine-side is late start, early stop with a tipper due and idle with a tipper due; short of tippers is the idle and early-stop time before a tipper was due. Then in how many shifts a machine had too few, matched or too many tippers. Press a site.'}
   rows={sites.rows.length?[...sites.rows,sites.total]:[]} columns={siteColumns} rowKey={r=>r.id} rowClassName={r=>r.total?'tt-total':r.site===site?'report-row-picked':''} isTotalRow={isTotal} onRowClick={r=>{if(!r.total)set({site:r.site,slot:null,pick:'',machine:'',card:''});}} emptyMessage="No loading machine in these dates and filters."/>
  {site&&<ReportSection key={'se-shifts-'+site} reportKey="Shift start end loss shifts" dataReady={dataReady} title={'Step 2 · Date by shift · '+site+' · '+period} category="operations-shift-edge-shifts" showSearch={false} recordDateFilter={false}
   description={'In each box: the machines judged in that shift, then in red the machines whose late start was above '+EDGE_ALLOWANCE+' minutes, in orange those whose early stop was above '+EDGE_ALLOWANCE+' minutes, in green those on time at both ends, in blue those with too few tippers and in purple those with too many. Press a box to see every machine of that shift, worst first.'}
   rows={gridExport.rows} columns={gridExport.columns} rowKey={r=>r.id}>
   <DateShiftGrid grid={grid} count={r=>r.judged} countLabel="Machines judged" boxes={BOXES} dayColumns={DAY_COLUMNS} cellNote={r=>r.stage==='vlb_open'?'VLB still open':''} onOpen={openSlot}
    isPicked={r=>slot?.key===r.key} ariaLabel="Shift start and end loss by date and shift" emptyMessage="No shift with a loading machine here."/>
  </ReportSection>}
  {site&&<ReportSection key={'se-ranking-'+site+open.by} reportKey={'Shift start end loss ranking '+open.by} dataReady={dataReady} title={'Step 2 · '+RANKINGS[open.by].label+' ranking · '+site+' · '+period} category="operations-shift-edge-ranking" showSearch={false} recordDateFilter={false}
   description={'One line per '+(open.by==='operator'?'operator written on the ELB cards':open.by==='machine'?'loading machine':'shift of the site')+' in the dates, the worst on top: the highest average per judged shift of '+(open.by==='operator'?'machine-side minutes (late start, early stop with a tipper due, idle with a tipper due).':'minutes that were not loading, breakdown or exception time.')
    +(open.by==='operator'?' A shift with two operators on the machine counts to both.'+(ranking.unnamed?' '+ranking.unnamed+' judged machine shifts have no ELB card, so they are in no operator\'s line.':''):'')+' Press a line to see its shifts.'}
   controls={<div className="tt-chips se-by" role="group" aria-label="Ranking by">{Object.entries(RANKINGS).map(([key,r])=><button key={key} type="button" aria-current={open.by===key?'true':undefined} onClick={()=>set({by:key,pick:'',...(slot?{}:{machine:'',card:''})})}>{r.label}</button>)}</div>}
   rows={ranking.rows.length?[...ranking.rows,ranking.total]:[]} columns={rankingColumns(open.by)} rowKey={r=>r.id} rowClassName={r=>r.total?'tt-total':picked?.id===r.id?'report-row-picked':''} isTotalRow={isTotal}
   onRowClick={r=>{if(!r.total)set({pick:r.id,slot:null,machine:'',card:''});}} emptyMessage="No loading machine at this site in these dates."/>}
  {(slot||picked)&&stepTotals&&<>
   <p className="tt-insight">{totalsLine(stepTotals)}{slot?.stage==='vlb_open'?' The VLB of this shift is still open: the figures are complete only after it is locked.':''}</p>
   <ReportSection key={'se-machines-'+(slot?.key||picked.id)} reportKey={slot?'Shift start end loss machines':'Shift start end loss shifts of one line'} dataReady={dataReady} showSearch={false} recordDateFilter={false}
    title={'Step 3 · Where the shift went · '+(slot?'every loading machine, worst first':'shifts of '+picked.label)+' · '+where} category="operations-shift-edge-machines"
    description={(slot?'One line per loading machine of the shift, the most minutes not loading on top. ':'One line per machine shift behind the ranking line, the newest first. ')
     +'Every minute of the shift is in one column: loading, late start, early stop, idle stops (gaps of more than '+IDLE_LIMIT+' minutes), breakdown in Pulse and approved exception time. An idle stop and the early stop are split at the time the first tipper was due back: before it the machine was short of tippers, after it the stop is machine-side. Red is above '+EDGE_ALLOWANCE+' minutes, orange up to '+EDGE_ALLOWANCE+', green on time. A machine in BD, with no hours, with no timed loading or with no shift timing is not judged. Press a line to open that machine.'}
    rows={stepLines} columns={machineColumns({dated:!slot})} rowKey={l=>l.id} rowClassName={lineClass} onRowClick={l=>set({machine:l.id,card:''})} emptyMessage="No loading machine here."/>
   {moves.length>0&&<p className="tt-insight se-moves">{moves.map(moveLine).join(' ')} A move is a figure to consider: the cards do not say where the faces and the dumps are.</p>}
   <ReportSection key={'se-match-'+(slot?.key||picked.id)} reportKey={slot?'Shift loss tipper match machines':'Shift loss tipper match of one line'} dataReady={dataReady} showSearch={false} recordDateFilter={false}
    title={'Step 3 · Tipper match · '+where} category="operations-shift-edge-match"
    description={'For each machine: the tippers it loaded and how many of them count as attached, the usual gap between two loadings when it was not idle (loading interval), the round of a tipper (usual loading to unloading + the fastest quarter of its returns, so that waiting in a queue is not counted as travel), and Match factor = tippers attached × loading interval ÷ tipper cycle. '+MATCHED[0].toFixed(2)+' to '+MATCHED[1].toFixed(2)+' is matched (green); below it too few tippers, above it too many; red is below '+NEAR[0].toFixed(2)+' or above '+NEAR[1].toFixed(2)+'. A machine with fewer than '+MIN_MATCH_LOADINGS+' timed loadings, or a shift whose VLB is still open, gets no match factor. Press a line to open that machine.'}
    rows={stepLines.filter(l=>l.judged)} columns={matchColumns({dated:!slot})} rowKey={l=>l.id} rowClassName={l=>open.machine===l.id?'report-row-picked':''} onRowClick={l=>set({machine:l.id,card:''})} emptyMessage="No machine judged here."/>
  </>}
  {opened&&openedLine?.judged&&<>
   <ReportSection key={'se-stops-'+opened.id} reportKey="Shift loss stops of one machine" dataReady={dataReady} showSearch={false} recordDateFilter={false} title={'Step 4 · The whole shift · Machine '+opened.door+' · '+day(opened.date)+' · '+opened.shift} category="operations-shift-edge-stops"
    description={'The bar is the shift from '+openedLine.shiftFrom+' to '+openedLine.shiftTo+', every minute in the colour of what happened in it. Below it, one line per stop: the late start, every idle stop of more than '+IDLE_LIMIT+' minutes and the early stop, each split at the time the first tipper was due back (its unloading + usual return of '+(openedLine.usualReturn??'—')+' min + '+RETURN_ALLOWANCE+' min). Press an idle stop to see the trip card of the tipper loaded next.'}
    rows={openedLine.stops} columns={stopColumns} rowKey={r=>r.id} rowClassName={r=>open.card&&r.recordId===open.card?'report-row-picked':''} onRowClick={r=>{if(r.recordId)set({card:r.recordId});}} controls={<>
    <ShiftBar line={openedLine}/>
    <p className="tt-insight">Machine {opened.door} · shift {openedLine.shiftFrom} to {openedLine.shiftTo} · first loading {openedLine.firstLoading}{openedLine.earlyStart>0?` (${Math.round(openedLine.earlyStart)} min before the shift)`:`, late start ${Math.round(openedLine.lateStart)} min`} · last loading {openedLine.lastLoading}, early stop {Math.round(openedLine.earlyStop)} min
     {openedLine.earlyStop>0?(openedLine.splitKnown?(openedLine.dueClock?` · the first tipper due back after the last loading was ${openedLine.dueDoor} at ${openedLine.dueClock}, so ${Math.round(openedLine.noTipper)} min had no tipper due`:' · no tipper it loaded could be back before the shift ended, so the early stop is not machine-side'):' · the cards do not show when a tipper was due back, so the whole early stop is machine-side'):''}
     {' '}· {openedLine.idleStops} idle stops: short of tippers {Math.round(openedLine.idleShort)} min, tipper due and not loaded {Math.round(openedLine.idleDue)} min
     {openedLine.matchFactor!==null?` · match factor ${openedLine.matchFactor.toFixed(2)} (${openedLine.verdict}): ${openedLine.attached} tippers attached, ${openedLine.needed} needed`:` · no match factor (${openedLine.matchReason})`}.</p>
    </>}
    emptyMessage="No stop: the machine loaded from the start of the shift to its end without a gap of more than 5 minutes."/>
   <ReportSection key={'se-tippers-'+opened.id} reportKey="Shift loss tippers of one machine" dataReady={dataReady} showSearch={false} recordDateFilter={false} title={'Step 4 · Its tippers · Machine '+opened.door+' · '+day(opened.date)+' · '+opened.shift} category="operations-shift-edge-tippers"
    description={'One line per tipper this machine loaded. Counted as attached: its share of the tipper by loadings, and by the part of the machine\'s loading time the tipper was on the round. Tipper queue: the minutes a tipper came back later than the usual return + '+RETURN_ALLOWANCE+' minutes while the machine went on loading others. Waiting for machine in BD is that wait inside a breakdown of the machine. Press a line to see the trip card.'}
    rows={openedLine.tippers} columns={tipperColumns} rowKey={r=>r.id} rowClassName={r=>open.card&&r.recordId===open.card?'report-row-picked':''} onRowClick={r=>set({card:r.recordId})} emptyMessage="No tipper with a timed loading."/>
  </>}
  {opened&&<>
   <ShiftTimelines entries={[opened]} step="Step 4 · "/>
   {opened.loadings>0&&<ReportSection key={'se-trips-'+opened.id} reportKey="Shift start end loss loadings" dataReady={dataReady} recordDateFilter={false} title={'Step 4 · Every loading · Machine '+opened.door+' · '+day(opened.date)+' · '+opened.shift} category="operations-shift-edge-loadings"
    description={'One line per loading in the order of the shift, with the minutes since the loading before: green up to '+IDLE_LIMIT+' minutes, orange up to '+RED_AFTER+', red above '+RED_AFTER+'. The first and the last line are the first and last loading of the shift. Press a line to see the trip card of the tipper loaded.'}
    rows={loadings} columns={tripColumns(false,false)} rowKey={l=>l.id} rowClassName={l=>'lm-line lm-line-'+l.tone+(open.card&&l.to?.recordId===open.card?' report-row-picked':'')} onRowClick={l=>set({card:l.to.recordId})} emptyMessage="No loading with a time here."/>}
  </>}
  {opened&&open.card&&cardHead&&<ReportSection key={'se-card-'+open.card} reportKey="Shift start end loss trip card" dataReady={dataReady} showSearch={false} title={'Step 5 · Trip card '+cardHead.book} category="operations-shift-edge-card" description={`${cardHead.site} · ${day(cardHead.date)} · ${cardHead.shift} · Door ${cardHead.door} · ${cardHead.driver||'Name not recorded'} · every trip row of this card`}
   rows={cardRows} columns={cardColumns} rowKey={e=>e.id} emptyMessage="No trip rows on this card."/>}
  <details className="tt-notes"><summary>How this report counts</summary><ul>
   <li>The machines, their loadings and their breakdowns are the same as in Loading Equipment-wise Report (Chart) and Shift Chart. This report puts every minute of the shift in one place, the time before the first and after the last loading included, and adds the tipper match.</li>
   <li>The shift timing is the Shift Master start saved on the cards of the shift and their shift hours, so a 04:00 to 12:00 shift is judged against 04:00 and 12:00. Without a saved start: Shift A 05:00, B 13:00, C 21:00. A night shift counts on the date it started.</li>
   <li><b>Late start</b> = first loading − shift start. <b>Early stop</b> = shift end − last loading. An <b>early start</b> is shown and takes nothing off them. An <b>idle stop</b> is a gap of more than {IDLE_LIMIT} minutes between two loadings, the whole gap, as in Loading (Chart); a gap up to {IDLE_LIMIT} minutes is <b>loading</b>.</li>
   <li>Breakdown in Pulse and approved exception time (breakfast, blasting or another stop approved by OTP) are taken out of every stop first. A minute in both is breakdown.</li>
   <li><b>Usual return</b>: the middle unloading-to-next-loading time of the tippers the machine loaded in the shift (of the whole shift when the machine has fewer than {MIN_RETURNS}). A tipper is <b>due</b> at its unloading + usual return + {RETURN_ALLOWANCE} minutes.</li>
   <li>An idle stop is split at the first tipper due, among the tippers loaded when the stop ended or after it: before that time the machine was <b>short of tippers</b>, after it a tipper was due and was not loaded (<b>machine-side</b>). The early stop is split the same way at the first tipper due back among those not loaded again in the shift. "Due" is worked out from the usual return; the cards do not say that the tipper stood at the machine.</li>
   <li>The late start is machine-side whole: no tipper has unloaded yet, so the cards cannot say when the first tipper reached the machine. An idle stop with no tipper time to go by is shown as "tipper time not known".</li>
   <li><b>Common stop</b>: idle minutes inside a stop of {'10'} minutes or more in which most machines of the shift stood together (as Shift Chart finds it). It is on neither side.</li>
   <li><b>Match factor</b> = tippers attached × loading interval ÷ tipper cycle. Loading interval: the middle gap between two loadings when the machine was not idle (of the whole shift when the machine has fewer than {MIN_RETURNS} such gaps). Tipper cycle: the middle loading-to-unloading time + the <b>fastest-quarter return</b>, the return time a quarter of the machine's tipper returns in the shift were as quick as or quicker than (of the whole shift when the machine has fewer than {MIN_RETURNS}). A tipper that waited in a queue took longer than that, so the queue does not stretch the cycle. Tippers attached: each tipper by its share of timed loadings at this machine and by the part of the machine's loading time it was on the round. <b>Tippers needed</b> = tipper cycle ÷ loading interval.</li>
   <li>{MATCHED[0].toFixed(2)} to {MATCHED[1].toFixed(2)} is matched; below is too few tippers, above is too many; red is below {NEAR[0].toFixed(2)} or above {NEAR[1].toFixed(2)}. No match factor with fewer than {MIN_MATCH_LOADINGS} timed loadings or while the VLB of the shift is open.</li>
   <li><b>Tipper queue</b>: for each trip, the wait above usual return + {RETURN_ALLOWANCE} minutes, counted only while the machine went on loading others; the part inside a breakdown of the machine is <b>Waiting for machine in BD</b>. The queue is measured against the usual (middle) return, so where tippers queue the whole shift it reads lower than it is; the match factor does not, because its cycle takes the fastest-quarter return. Where every tipper queues about equally on every trip, even the fastest quarter holds some queue, and the match factor still reads a little low.</li>
   <li>A tipper move is suggested only between a machine with too many tippers and one with too few in the same shift, when one tipper brings both nearer to 1. It is to consider: the cards do not say where the faces and dumps are.</li>
   <li>Red is above {EDGE_ALLOWANCE} minutes of late start or early stop, orange up to {EDGE_ALLOWANCE}, green on time. The full minutes are always shown and added up.</li>
   <li><b>Lost trips at the two ends (about)</b>: late start + early stop at the machine's own rate, its trips between its first and last loading (breakdown taken out), when those are at least {MIN_RATE_MINUTES} minutes apart.</li>
   <li>Rankings: operators by the average machine-side minutes per judged shift; machines and shifts by the average minutes not loading. A shift with two operators on the machine counts to both, because the cards do not say who loaded when.</li>
   <li>Not judged: a machine in BD or with no hours, one with no loading that has a time, one with more loadings without a time than with, and a 12-hour Day or Night shift with no saved shift start.</li>
   <li>Figures of a shift whose VLB is still open are complete only after it is locked.</li>
   <li>The allowances, the match factor bands, how a tipper counts as attached and the order of the rankings were set when the report was built on 15 December 2026 and can be changed. The figures were tested on made-up cards; check a few real shifts against the cards before acting on them.</li>
  </ul></details>
 </div>;
}
