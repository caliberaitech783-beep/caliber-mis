// Masters › Daily Mapping (owner, 12 Dec 2026): a site's day mapped to Roster 1 (drivers and operators: trip card beside
// the biometric punch) and Roster 2 (other staff: the biometric punch), and locked. A mapping with no issue is locked at
// once; with an issue it is locked or rejected only with a Director's OTP; a locked mapping is opened again (Undo) only
// with a Director's OTP. Step 1 the site's days, Step 2 Roster 1 of the day pressed, Step 3 Roster 2.
// Rule: shared/daily-mapping.mjs; routes: server/routes/daily-mapping.mjs.
import React,{useEffect,useRef,useState} from 'react';
import {DAILY_MAPPING_FROM,DAILY_REASON_MIN,ROSTER_NAME,ROSTER_SHORT,STATES,stateLabel,isIssue,mappingDate} from '../shared/daily-mapping.mjs';
import {istTime} from '../shared/attendance-approval.mjs';
import './caliber-recheck.css';

const count=value=>Number(value||0).toLocaleString('en-IN');
const TONE={locked:'#3B6D11',rejected:'#A32D2D',open:'#5F5E5A',issue:'#854F0B'};
const pill=(text,tone)=><span style={{display:'inline-block',padding:'1px 6px',borderRadius:4,fontSize:12,color:tone,border:`1px solid ${tone}`}}>{text}</span>;
const statePill=state=>pill((state.status==='locked'?'🔒 ':'')+state.words,TONE[state.status]||TONE.open);
const monthOf=date=>String(date||'').slice(0,7);
const STEP_WORDS={locked:'Locked',"locked-otp":'Locked with a Director OTP',"rejected-otp":'Rejected with a Director OTP',"undone-otp":'Opened again with a Director OTP'};

// The lock, reject and undo buttons of one roster of the day, the reason, and the OTP box of a request that waits.
function RosterActions({site,date,map,headers,onDone}){
 const [reason,setReason]=useState(''),[otp,setOtp]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 // Once the server takes or cancels an OTP the box leaves on this state, not on the next read of the day.
 const [waiting,setWaiting]=useState(map.waiting||null),[said,setSaid]=useState('');
 // A request another person asked meanwhile shows on the next read; one taken or cancelled here does not come back.
 useEffect(()=>{if(map.waiting?.id)setWaiting(map.waiting);},[map.waiting?.id]);
 const no=map.roster,locked=map.state.status==='locked',needsOtp=map.issues>0,blocked=map.blockers.length>0;
 const post=async(path,body)=>{
  const response=await fetch('/api/daily-mapping/'+path,{method:'POST',headers,body:JSON.stringify(body)});
  const answer=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(answer.error||'This could not be done.');
  return answer;
 };
 const ask=async action=>{
  setBusy(true);setError('');setSaid('');
  try{
   const answer=await post(action,{site,date,roster:no,reason});
   if(answer.request){setWaiting(answer.request);setOtp('');}
   else{setSaid(`${ROSTER_SHORT[no]} of ${mappingDate(date)} is locked: ${count(answer.counts?.match)} matched of ${count(answer.counts?.people)} people. The day is being read again.`);setReason('');onDone();}
  }catch(e){setError(e.message);}finally{setBusy(false);}
 };
 const enter=async()=>{
  setBusy(true);setError('');
  try{const answer=await post('verify',{id:waiting.id,otp});setWaiting(null);setOtp('');setReason('');setSaid(`${answer.done}: ${ROSTER_SHORT[no]} of ${mappingDate(date)}. The day is being read again.`);onDone();}
  catch(e){setError(e.message);}finally{setBusy(false);}
 };
 const cancel=async()=>{
  setBusy(true);setError('');
  try{await post('cancel',{id:waiting.id});setWaiting(null);setOtp('');setSaid('The request is cancelled; its OTP no longer works. Nothing was changed.');}
  catch(e){setError(e.message);}finally{setBusy(false);}
 };
 const short=reason.trim().length<DAILY_REASON_MIN;
 const ACTION_WORDS={lock:'lock this mapping with its issues',reject:'reject this mapping',undo:'open this locked mapping again'};
 return <div className="cr-embedded" aria-label={`${ROSTER_SHORT[no]} actions`}>
  {said&&<p className="cr-notice" role="status"><strong>{said}</strong></p>}
  {error&&<p className="cr-error" role="alert">{error}</p>}
  {map.blockers.map(line=><p key={line} className="cr-error">{line}</p>)}
  {locked&&map.changed.length>0&&<p className="cr-error">{count(map.changed.length)} line{map.changed.length===1?' has':'s have'} changed since the lock: {map.changed.slice(0,5).map(c=>`${c.employeeId} ${c.name} (${c.was} → ${c.now})`).join('; ')}{map.changed.length>5?` and ${map.changed.length-5} more`:''}. The locked mapping is kept as it was; Undo with a Director OTP to map the day again.</p>}
  {waiting?<>
   <p className="cr-note"><strong>OTP sent to {waiting.sentTo.join(', ')||'the Directors'}</strong> to {ACTION_WORDS[waiting.action]||'do this'}. Asked by {waiting.requestedBy} · valid till {istTime(waiting.expiresAt)} · reason: “{waiting.reason}”. Nothing changes until the OTP is entered.</p>
   <div className="cr-actions">
    <input value={otp} onChange={event=>setOtp(event.target.value.replace(/\D/g,'').slice(0,6))} inputMode="numeric" placeholder="Six-digit OTP" aria-label="Director OTP"/>
    <button type="button" disabled={busy||otp.length!==6} onClick={()=>void enter()}>Enter OTP</button>
    <button type="button" disabled={busy} onClick={()=>void cancel()}>Cancel this request</button>
   </div>
  </>:<>
   {!locked&&needsOtp&&!blocked&&<p className="cr-note"><strong>{count(map.issues)} issue{map.issues===1?'':'s'}</strong>: {map.issueLines.join(' ')} Correct them (card, punch or single punch decision) and the day locks with no OTP; or lock it as it is with a Director OTP.</p>}
   {!locked&&!needsOtp&&!blocked&&<p className="cr-note"><strong>No issue.</strong> This mapping can be locked now; no Director OTP is needed.</p>}
   {(locked||needsOtp||!blocked)&&<label className="cr-note" style={{display:'block'}}>Reason (for a Director OTP, at least {DAILY_REASON_MIN} letters)
    <input value={reason} onChange={event=>setReason(event.target.value)} maxLength={500} style={{display:'block',width:'100%',maxWidth:560}} aria-label="Reason"/></label>}
   <div className="cr-actions">
    {!locked&&<button type="button" disabled={busy||blocked||(needsOtp&&short)} onClick={()=>void ask('lock')}>{needsOtp?'Lock with Director OTP':'Lock '+ROSTER_SHORT[no]}</button>}
    {!locked&&<button type="button" disabled={busy||short} onClick={()=>void ask('reject')}>Reject (Director OTP)</button>}
    {locked&&<button type="button" disabled={busy||short} onClick={()=>void ask('undo')}>Undo (Director OTP)</button>}
    {locked&&<button type="button" disabled={busy||short} onClick={()=>void ask('reject')}>Reject (Director OTP)</button>}
   </div>
  </>}
  {map.state.trail?.length>0&&<p className="cr-note">History: {map.state.trail.map(t=>`${STEP_WORDS[t.step]||t.step} by ${t.name||t.by} on ${istTime(t.at)}${t.reason?` (“${t.reason}”)`:''}`).join(' · ')}</p>}
 </div>;
}

export default function DailyMapping({session,ReportSection}){
 const [sites,setSites]=useState([]),[site,setSite]=useState(''),[month,setMonth]=useState(()=>monthOf(new Date(Date.now()+330*60000-86400000).toISOString()));
 const [data,setData]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [date,setDate]=useState(''),[detail,setDetail]=useState(null),[reading,setReading]=useState(false),[only,setOnly]=useState({1:'',2:''});
 const run=useRef(0),dayRun=useRef(0);
 const headers={Authorization:`Bearer ${session.token}`,'Content-Type':'application/json'};
 const read=async url=>{const response=await fetch(url,{headers}),answer=await response.json().catch(()=>({}));if(!response.ok)throw new Error(answer.error||'Daily Mapping is unavailable.');return answer;};
 useEffect(()=>{read('/api/daily-mapping').then(answer=>{setSites(answer.sites||[]);if((answer.sites||[]).length===1)setSite(answer.sites[0]);}).catch(e=>setError(e.message));},[]);
 const load=async()=>{
  if(!site)return;
  const mine=++run.current;setBusy(true);setError('');
  try{const answer=await read(`/api/daily-mapping?site=${encodeURIComponent(site)}&month=${month}`);if(run.current===mine)setData(answer);}
  catch(e){if(run.current===mine){setError(e.message);setData(null);}}
  finally{if(run.current===mine)setBusy(false);}
 };
 const loadDay=async()=>{
  if(!site||!date)return;
  const mine=++dayRun.current;setReading(true);
  try{const answer=await read(`/api/daily-mapping/day?site=${encodeURIComponent(site)}&date=${date}`);if(dayRun.current===mine)setDetail(answer);}
  catch(e){if(dayRun.current===mine)setDetail({error:e.message});}
  finally{if(dayRun.current===mine)setReading(false);}
 };
 useEffect(()=>{setDate('');setDetail(null);void load();return()=>{run.current++};},[site,month]);
 useEffect(()=>{setDetail(null);setOnly({1:'',2:''});void loadDay();return()=>{dayRun.current++};},[site,date]);

 const days=data?.days||[];
 const dayColumns=[{key:'date',label:'Date',value:d=>d.date,render:d=><strong>{mappingDate(d.date)}</strong>},
  {key:'batches',label:'Batches',value:d=>d.batches,render:d=><>{count(d.batches)}{d.openBatches>0&&<small className="cr-sub">{d.openBatches} not closed</small>}</>},
  ...[1,2].map(no=>({key:'r'+no,label:ROSTER_NAME[no],value:d=>d['roster'+no].status,render:d=>{const s=d['roster'+no];return <>{statePill(s)}{s.by&&<small className="cr-sub">{s.by} · {istTime(s.at)}</small>}{s.status==='locked'&&s.counts&&<small className="cr-sub">{count(s.counts.match)} matched of {count(s.counts.people)}{s.issues?` · ${s.issues} issue${s.issues===1?'':'s'} accepted`:''}</small>}{s.status==='rejected'&&s.reason&&<small className="cr-sub">{s.reason}</small>}</>;}}))];
 const rowColumns=no=>[{key:'employeeId',label:'Employee ID',value:r=>r.employeeId},{key:'name',label:'Name',value:r=>r.name},{key:'designation',label:'Designation',value:r=>r.designation},
  {key:'mark',label:no===1?'Trip card (Roster 1 mark)':'Roster 2 mark',value:r=>r.mark,render:r=><><strong>{r.mark||'—'}</strong>{r.note&&<small className="cr-sub">{r.note}</small>}</>},
  {key:'punch',label:'Biometric punch',value:r=>r.punch,render:r=><>{r.punch||'No punch'}{r.punchSite&&<small className="cr-sub">{r.punchSite}</small>}</>},
  {key:'state',label:'Match',value:r=>stateLabel(r.state),render:r=>pill(stateLabel(r.state),isIssue(r.state)?TONE.issue:r.state==='match'?TONE.locked:TONE.open)}];
 const locked=no=>days.filter(d=>d['roster'+no].status==='locked').length;

 return <section className="caliber-recheck">
  <header className="cr-head">
   <div><h1>Daily Mapping · Roster 1 and Roster 2</h1>
    <p>Each day of a site: the trip cards mapped to Roster 1 (with the biometric punch beside them) and the biometric punches mapped to Roster 2, then locked. With no issue the day is locked at once. With an issue, and to reject or undo, a Director gives the OTP. Nothing else is changed by the lock: no batch waits for it. From {mappingDate(DAILY_MAPPING_FROM)}.</p></div>
   <div className="cr-actions">
    <label>Site <select value={site} onChange={event=>setSite(event.target.value)} aria-label="Site"><option value="">Choose a site</option>{sites.map(s=><option key={s} value={s}>{s}</option>)}</select></label>
    <label>Month <input type="month" value={month} min={monthOf(DAILY_MAPPING_FROM)} onChange={event=>setMonth(event.target.value||month)} aria-label="Month"/></label>
    <button type="button" disabled={busy||!site} onClick={()=>{void load();void loadDay();}}>Refresh</button>
   </div>
  </header>
  {error&&<p className="cr-error" role="alert">{error}</p>}
  {site&&data&&<div className="cr-summary" aria-label="Summary">
   <span><strong>{count(days.length)}</strong> days</span><span><strong>{count(locked(1))}</strong> Roster 1 locked</span><span><strong>{count(locked(2))}</strong> Roster 2 locked</span>
   <span><strong>{count(days.filter(d=>d.roster1.status!=='locked'||d.roster2.status!=='locked').length)}</strong> days not fully locked</span>
  </div>}
  {site&&<ReportSection key={'dm-days-'+site+month} reportKey="Daily mapping days" title={`Step 1 · ${site} · Days`} category="daily-mapping-days" dataReady={!busy} recordDateFilter={false}
   description="One line per date, the newest first, up to yesterday. Press a date to map it."
   rows={days} columns={dayColumns} rowKey={d=>d.date} rowClassName={d=>d.date===date?'report-row-picked':''} onRowClick={d=>setDate(d.date)}
   emptyMessage={busy?'Reading the days…':'No day of this month can be mapped yet.'}/>}
  {site&&date&&!detail&&<p className="cr-note" role="status">Reading {mappingDate(date)}: the month's roster and the punches are read, which can take up to a minute for a large site…</p>}
  {detail?.error&&<p className="cr-error" role="alert">{detail.error}</p>}
  {detail?.rosters?.map(map=>{
   const rows=only[map.roster]?map.rows.filter(r=>r.state===only[map.roster]):map.rows;
   return <React.Fragment key={'dm-'+site+date+map.roster}>
    <ReportSection reportKey={'Daily mapping roster '+map.roster} title={`Step ${map.roster+1} · ${mappingDate(date)} · ${ROSTER_NAME[map.roster]}`} category={'daily-mapping-roster-'+map.roster} dataReady={!reading} recordDateFilter={false}
     description={`${count(map.counts.people)} people · ${Object.keys(STATES).filter(key=>map.counts[key]).map(key=>`${count(map.counts[key])} ${STATES[key].label.toLowerCase()}`).join(' · ')||'nobody'} · ${map.state.words}`}
     controls={<div className="cr-actions" aria-label="Show">
      <button type="button" aria-pressed={!only[map.roster]} onClick={()=>setOnly(o=>({...o,[map.roster]:''}))}>All {count(map.rows.length)}</button>
      {Object.keys(STATES).filter(key=>map.counts[key]).map(key=><button type="button" key={key} aria-pressed={only[map.roster]===key} onClick={()=>setOnly(o=>({...o,[map.roster]:key}))}>{STATES[key].label} {count(map.counts[key])}</button>)}
     </div>}
     rows={rows} columns={rowColumns(map.roster)} rowKey={r=>r.number} emptyMessage="Nobody on this roster for the date."/>
    <RosterActions key={'act-'+site+date+map.roster} site={site} date={date} map={map} headers={headers} onDone={()=>{void load();void loadDay();}}/>
   </React.Fragment>;
  })}
 </section>;
}
