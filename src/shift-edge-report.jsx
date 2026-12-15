import React,{useMemo,useState} from 'react';
import {StepBackButton} from './step-back.jsx';
import {DateShiftGrid,dateShiftGrid,dateShiftExport,dateLine} from './date-shift-grid.jsx';
import {IDLE_LIMIT,RED_AFTER,machineShifts,loadingLines} from '../shared/loading-machine-report.mjs';
import {cardRowsOf} from '../shared/loading-machine-steps.mjs';
import {EDGE_ALLOWANCE,RETURN_ALLOWANCE,MIN_RETURNS,MIN_RATE_MINUTES,edgeLines,rankEdgeShift,edgeTotals,edgeSites,edgeSlots,edgeRanking,toneOf} from '../shared/shift-edge-report.mjs';
import {ShiftTimelines,tripColumns,cardColumns} from './loading-machine-report.jsx';
import './trip-timing-report.css';
import './loading-machine-report.css';
import './shift-edge-report.css';

// Shift Start & End Loss (owner, 15 Dec 2026: "inefficiency report based on the first and last reported loading time ...
// versus the shift timing", "for each machine ... and also shift wise, operator wise, ranking also should come";
// Dashboard Sr 12). Step 1 the sites, Step 2 date by shift and the rankings of the dates (operator, machine, shift),
// Step 3 every machine of one shift or the shifts behind one ranking line, Step 4 one machine with its time-line and
// every loading, Step 5 the trip card. It reads the same download and the same machine shifts as Loading Equipment-wise
// Report (Chart) and asks the server nothing; the figures are worked out by rule in shared/shift-edge-report.mjs.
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
const worstText=w=>w?day(w.date)+' · '+w.shift+' · '+w.door+' · '+Math.round(w.counted)+' min':'—';
const sums=[minutes('lateStart','Late start (min)'),minutes('earlyStop','Early stop (min)'),minutes('lost','Lost minutes'),minutes('noTipper','No tipper due (min)'),minutes('counted','Counted minutes')];
const above=[counts('lateAbove','Late start above '+EDGE_ALLOWANCE+' min (shifts)'),counts('stopAbove','Early stop above '+EDGE_ALLOWANCE+' min (shifts)'),counts('onTime','On time at both ends (shifts)')];
const lostTrips=column('lostTrips','Lost trips (about)',r=>one(r.lostTrips),null,r=>r.lostTrips??-1);
export const siteColumns=[column('site','Site'),counts('machineShifts','Machine shifts'),counts('judged','Judged'),counts('notJudged','Not judged'),...sums,column('avgCounted','Average counted per shift (min)',r=>one(r.avgCounted),null,r=>r.avgCounted??-1),...above,lostTrips];
// Step 3. `dated`: the lines are the shifts behind a ranking line, so each says its date and shift.
export const machineColumns=({dated=false}={})=>[
 ...(dated?[column('date','Date',l=>day(l.date),null,l=>l.date),column('shift','Shift')]:[column('rank','Rank',l=>l.rank??'—',l=>l.rank?<span className={'lm-chart-sr lm-sr-'+toneOf(l.counted)}>{l.rank}</span>:'—',l=>l.rank??9999)]),
 column('door','Door no.'),column('machineName','Machine'),column('operator','Operator'),
 column('status','Status',l=>l.judged?'Judged':l.reason,l=>l.judged?'Judged':<span className={'lm-status lm-status-'+l.state}>{l.reason}</span>),
 column('shiftTiming','Shift timing',l=>l.shiftFrom?l.shiftFrom+' to '+l.shiftTo:'—'),
 column('firstLoading','First loading',l=>l.firstLoading||'—'),minutes('earlyStart','Early start (min)'),toned('lateStart','Late start (min)'),
 column('lastLoading','Last loading',l=>l.lastLoading||'—'),toned('earlyStop','Early stop (min)'),minutes('lost','Lost minutes'),
 minutes('noTipper','No tipper due (min)'),column('tipperDue','First tipper due back',l=>!l.judged?'—':l.earlyStop>0&&!l.splitKnown?'Not known':l.dueClock?l.dueClock+' · '+l.dueDoor:l.earlyStop>0?'After the shift':'—'),
 minutes('counted','Counted minutes'),minutes('bdOut','BD taken out (min)'),minutes('exceptionOut','Exception time taken out (min)'),
 counts('trips','Trips loaded'),counts('untimed','Loadings without a time'),lostTrips];
const RANKINGS={operator:{label:'Operator-wise',name:'Operator'},machine:{label:'Machine-wise',name:'Door no.'},shift:{label:'Shift-wise',name:'Shift'}};
export const rankingColumns=by=>[
 column('rank','Rank',r=>r.rank??'—',r=>r.rank?<span className={'lm-chart-sr lm-sr-'+toneOf(r.avgCounted)}>{r.rank}</span>:'—',r=>r.rank??9999),
 column('label',RANKINGS[by].name),...(by==='operator'?[column('caliberId','Caliber ID'),column('doorNos','Door no.',r=>r.total?'—':r.doors.join(', '))]:by==='machine'?[column('machineName','Machine')]:[]),
 counts('judged','Shifts judged'),counts('notJudged','Not judged'),
 column('avgLate','Average late start (min)',r=>one(r.avgLate),null,r=>r.avgLate??-1),column('avgStop','Average early stop (min)',r=>one(r.avgStop),null,r=>r.avgStop??-1),
 column('avgCounted','Average counted per shift (min)',r=>one(r.avgCounted),r=>blank(r.avgCounted)?'—':<span className={'se-min se-'+toneOf(r.avgCounted)}>{one(r.avgCounted)}</span>,r=>r.avgCounted??-1),
 ...sums,...above,column('worstShift','Worst shift',r=>worstText(r.worst),null,r=>r.worst?.counted??-1),lostTrips];
const BOXES=[{key:'lateAbove',label:'Late start above '+EDGE_ALLOWANCE+' min',className:'tt-band se-late'},{key:'stopAbove',label:'Early stop above '+EDGE_ALLOWANCE+' min',className:'tt-band se-stop'},{key:'onTime',label:'On time at both ends',className:'tt-band se-ok'}];
const DAY_COLUMNS=[{key:'lost',label:'Lost minutes',value:t=>Math.round(t.lost)},{key:'counted',label:'Counted minutes',value:t=>Math.round(t.counted)},{key:'lostTrips',label:'Lost trips (about)',value:t=>Math.round(t.lostTrips)}];
export const totalsLine=t=>`${t.judged} of ${t.machineShifts} machine shifts are judged. Late start ${Math.round(t.lateStart)} min, early stop ${Math.round(t.earlyStop)} min: ${Math.round(t.lost)} lost minutes`
 +(t.noTipper>0?`, of which ${Math.round(t.noTipper)} had no tipper due back, so ${Math.round(t.counted)} are counted`:'')+`. About ${Math.round(t.lostTrips)} trips at the machines' own rate.`
 +(t.bdOut+t.exceptionOut>0?` Already taken out: ${Math.round(t.bdOut)} min in breakdown in Pulse and ${Math.round(t.exceptionOut)} min of approved exception time.`:'');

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
 const byId=useMemo(()=>new Map(entries.map(e=>[e.id,e])),[entries]);
 const opened=open.machine&&stepLines.some(l=>l.id===open.machine)?byId.get(open.machine)||null:null,openedLine=opened?stepLines.find(l=>l.id===opened.id):null;
 const loadings=opened?loadingLines([opened],''):[],cardRows=open.card&&opened?rowsOfCard(open.card):[],cardHead=cardRows[0]||null;
 const where=slot?site+' · '+slot.label:picked?site+' · '+picked.label+' · '+period:'';
 const grid=dateShiftGrid(slots,{sumKeys:['machineShifts','judged','lateAbove','stopAbove','onTime','lost','counted','lostTrips'],lineOf:dateLine});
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
  <p className="tt-insight">How late each loading machine started loading after its shift began, and how early it stopped before the shift ended. Press a site, then a shift box for every machine of that shift, or a line of the ranking for the shifts of one operator, machine or shift.</p>
  <ReportSection key="se-sites" reportKey="Shift start end loss sites" dataReady={dataReady} title={'Step 1 · Shift start & end loss · All sites · '+period} category="operations-shift-edge-sites"
   description={'One line per site: its machine shifts of the dates, the minutes lost between the shift start and the first loading (late start) and between the last loading and the shift end (early stop), and in how many shifts either was above '+EDGE_ALLOWANCE+' minutes. Press a site.'}
   rows={sites.rows.length?[...sites.rows,sites.total]:[]} columns={siteColumns} rowKey={r=>r.id} rowClassName={r=>r.total?'tt-total':r.site===site?'report-row-picked':''} isTotalRow={isTotal} onRowClick={r=>{if(!r.total)set({site:r.site,slot:null,pick:'',machine:'',card:''});}} emptyMessage="No loading machine in these dates and filters."/>
  {site&&<ReportSection key={'se-shifts-'+site} reportKey="Shift start end loss shifts" dataReady={dataReady} title={'Step 2 · Date by shift · '+site+' · '+period} category="operations-shift-edge-shifts" showSearch={false} recordDateFilter={false}
   description={'In each box: the machines judged in that shift, then in red the machines whose late start was above '+EDGE_ALLOWANCE+' minutes, in orange those whose early stop was above '+EDGE_ALLOWANCE+' minutes, and in green those on time at both ends. Press a box to see every machine of that shift, worst first.'}
   rows={gridExport.rows} columns={gridExport.columns} rowKey={r=>r.id}>
   <DateShiftGrid grid={grid} count={r=>r.judged} countLabel="Machines judged" boxes={BOXES} dayColumns={DAY_COLUMNS} cellNote={r=>r.stage==='vlb_open'?'VLB still open':''} onOpen={openSlot}
    isPicked={r=>slot?.key===r.key} ariaLabel="Shift start and end loss by date and shift" emptyMessage="No shift with a loading machine here."/>
  </ReportSection>}
  {site&&<ReportSection key={'se-ranking-'+site+open.by} reportKey={'Shift start end loss ranking '+open.by} dataReady={dataReady} title={'Step 2 · '+RANKINGS[open.by].label+' ranking · '+site+' · '+period} category="operations-shift-edge-ranking" showSearch={false} recordDateFilter={false}
   description={'One line per '+(open.by==='operator'?'operator written on the ELB cards':open.by==='machine'?'loading machine':'shift of the site')+' in the dates, the worst on top: the highest average of counted minutes per judged shift. Counted minutes are the lost minutes less the minutes in which no tipper was due back.'
    +(open.by==='operator'?' A shift with two operators on the machine counts to both.'+(ranking.unnamed?' '+ranking.unnamed+' judged machine shifts have no ELB card, so they are in no operator\'s line.':''):'')+' Press a line to see its shifts.'}
   controls={<div className="tt-chips se-by" role="group" aria-label="Ranking by">{Object.entries(RANKINGS).map(([key,r])=><button key={key} type="button" aria-current={open.by===key?'true':undefined} onClick={()=>set({by:key,pick:'',...(slot?{}:{machine:'',card:''})})}>{r.label}</button>)}</div>}
   rows={ranking.rows.length?[...ranking.rows,ranking.total]:[]} columns={rankingColumns(open.by)} rowKey={r=>r.id} rowClassName={r=>r.total?'tt-total':picked?.id===r.id?'report-row-picked':''} isTotalRow={isTotal}
   onRowClick={r=>{if(!r.total)set({pick:r.id,slot:null,machine:'',card:''});}} emptyMessage="No loading machine at this site in these dates."/>}
  {(slot||picked)&&stepTotals&&<>
   <p className="tt-insight">{totalsLine(stepTotals)}{slot?.stage==='vlb_open'?' The VLB of this shift is still open: the figures are complete only after it is locked.':''}</p>
   <ReportSection key={'se-machines-'+(slot?.key||picked.id)} reportKey={slot?'Shift start end loss machines':'Shift start end loss shifts of one line'} dataReady={dataReady} showSearch={false} recordDateFilter={false}
    title={'Step 3 · '+(slot?'Every loading machine · worst first':'Shifts of '+picked.label)+' · '+where} category="operations-shift-edge-machines"
    description={(slot?'One line per loading machine of the shift, the most counted minutes on top. ':'One line per machine shift behind the ranking line, the newest first. ')
     +'Late start is the first loading against the shift start, early stop the shift end against the last loading; breakdown in Pulse and approved exception time are taken out first. Red is above '+EDGE_ALLOWANCE+' minutes, orange up to '+EDGE_ALLOWANCE+', green on time. A machine in BD, with no hours, with no timed loading or with no shift timing is not judged. Press a line to open that machine.'}
    rows={stepLines} columns={machineColumns({dated:!slot})} rowKey={l=>l.id} rowClassName={lineClass} onRowClick={l=>set({machine:l.id,card:''})} emptyMessage="No loading machine here."/>
  </>}
  {opened&&<>
   <ShiftTimelines entries={[opened]} step="Step 4 · "/>
   {openedLine?.judged&&<p className="tt-insight">Machine {opened.door} · shift {openedLine.shiftFrom} to {openedLine.shiftTo} · first loading {openedLine.firstLoading}{openedLine.earlyStart>0?` (${Math.round(openedLine.earlyStart)} min before the shift)`:`, late start ${Math.round(openedLine.lateStart)} min`} · last loading {openedLine.lastLoading}, early stop {Math.round(openedLine.earlyStop)} min
    {openedLine.earlyStop>0?(openedLine.splitKnown?(openedLine.dueClock?` · the first tipper due back after the last loading was ${openedLine.dueDoor} at ${openedLine.dueClock} (usual return ${openedLine.usualReturn} min + ${RETURN_ALLOWANCE}), so ${Math.round(openedLine.noTipper)} min had no tipper due`:' · no tipper it loaded could be back before the shift ended, so the early stop is not counted'):' · the cards do not show when a tipper was due back, so the whole early stop is counted'):''}.
    The hatched ends of the strip are the time before the first and after the last loading.</p>}
   {opened.loadings>0&&<ReportSection key={'se-trips-'+opened.id} reportKey="Shift start end loss loadings" dataReady={dataReady} recordDateFilter={false} title={'Step 4 · Every loading · Machine '+opened.door+' · '+day(opened.date)+' · '+opened.shift} category="operations-shift-edge-loadings"
    description={'One line per loading in the order of the shift, with the minutes since the loading before: green up to '+IDLE_LIMIT+' minutes, orange up to '+RED_AFTER+', red above '+RED_AFTER+'. The first and the last line are the first and last loading of the shift. Press a line to see the trip card of the tipper loaded.'}
    rows={loadings} columns={tripColumns(false,false)} rowKey={l=>l.id} rowClassName={l=>'lm-line lm-line-'+l.tone+(open.card&&l.to?.recordId===open.card?' report-row-picked':'')} onRowClick={l=>set({card:l.to.recordId})} emptyMessage="No loading with a time here."/>}
  </>}
  {opened&&open.card&&cardHead&&<ReportSection key={'se-card-'+open.card} reportKey="Shift start end loss trip card" dataReady={dataReady} showSearch={false} title={'Step 5 · Trip card '+cardHead.book} category="operations-shift-edge-card" description={`${cardHead.site} · ${day(cardHead.date)} · ${cardHead.shift} · Door ${cardHead.door} · ${cardHead.driver||'Name not recorded'} · every trip row of this card`}
   rows={cardRows} columns={cardColumns} rowKey={e=>e.id} emptyMessage="No trip rows on this card."/>}
  <details className="tt-notes"><summary>How this report counts</summary><ul>
   <li>The machines, their loadings and their breakdowns are the same as in Loading Equipment-wise Report (Chart) and Shift Chart. This report counts what those two leave out: the time before the first loading and after the last loading of the shift.</li>
   <li>The shift timing is the Shift Master start saved on the cards of the shift and their shift hours, so a 04:00 to 12:00 shift is judged against 04:00 and 12:00. Without a saved start: Shift A 05:00, B 13:00, C 21:00. A night shift counts on the date it started.</li>
   <li><b>Late start</b> = first loading − shift start. <b>Early stop</b> = shift end − last loading. <b>Lost minutes</b> = late start + early stop.</li>
   <li><b>Early start</b>: a first loading before the shift start is shown and takes nothing off the lost minutes.</li>
   <li>Breakdown in Pulse and approved exception time (breakfast, blasting or another stop approved by OTP) inside the late start or the early stop are taken out first. A minute in both is taken out once, as breakdown.</li>
   <li><b>No tipper due</b>: after the last loading, the first tipper due back is, of the tippers this machine loaded that were not loaded again in the shift, the earliest unloading + usual return + {RETURN_ALLOWANCE} minutes. The usual return is the middle unloading-to-loading time of the tippers the machine loaded in the shift (of the whole shift when the machine has fewer than {MIN_RETURNS}). Until that time the machine had nobody to load, so those minutes are not counted. <b>Counted minutes</b> = lost minutes − no tipper due.</li>
   <li>The cards cannot say whether a tipper stood at the machine at the shift start, or whether a tipper that was due back did come: the late start is shown whole, and after the tipper was due the minutes are counted though the tipper too may have stopped.</li>
   <li>Red is above {EDGE_ALLOWANCE} minutes at one end, orange up to {EDGE_ALLOWANCE}, green on time. The full minutes are always shown and added up; the {EDGE_ALLOWANCE} minutes only set the colour and the "above" counts.</li>
   <li><b>Lost trips (about)</b>: the lost minutes at the machine's own rate, its trips loaded between its first and last loading (breakdown taken out), when those are at least {MIN_RATE_MINUTES} minutes apart.</li>
   <li>Rankings: the highest average of counted minutes per judged shift is on top, then the most counted minutes. A shift with two operators on the machine counts to both, because the cards do not say who loaded first or last.</li>
   <li>Not judged: a machine in BD or with no hours, one with no loading that has a time, one with more loadings without a time than with, and a 12-hour Day or Night shift with no saved shift start.</li>
   <li>Figures of a shift whose VLB is still open are complete only after it is locked.</li>
   <li>The {EDGE_ALLOWANCE} minutes, the split by the tipper due back, the lost trips and the order of the rankings were set when the report was built on 15 December 2026 and can be changed.</li>
  </ul></details>
 </div>;
}
