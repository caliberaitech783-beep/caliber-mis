// Dashboard Sr 1, at the top (owner, 12 Dec 2026): the five site actions in blocks of two hours, each green, orange
// or red by the speed rule (shared/speed-report.mjs), then the same day hour by hour. MIS administrators only.
import React,{useEffect,useState} from 'react';
import {Gauge,RefreshCw,Wrench,X,CheckCircle2,Circle,LoaderCircle} from 'lucide-react';
import {SPEED_ACTIONS,BLOCK_HOURS,MIN_CALLS,blockRows,blockLabel,istHour,speedColour} from '../shared/speed-report.mjs';
import {SPEED_FIX_STEPS,SPEED_FIX_FINAL,isOpenFix,minutesText,indiaClock,indiaWhen} from '../shared/speed-fix-steps.mjs';
import './speed-report.css';

const seconds=ms=>ms?`${(ms/1000).toFixed(ms<10000?2:1)} s`:'—';
const percent=(part,count)=>count?`${Math.floor(part*100/count)}%`:'—';
const COLOUR_TEXT={green:'Good',orange:'Close to the limit',red:'Over the limit',few:`Too few calls (under ${MIN_CALLS})`,none:'No calls'};
const FIX_TEXT={...Object.fromEntries(SPEED_FIX_STEPS.map(s=>[s.key,s.name])),...SPEED_FIX_FINAL};
const BLOCKS=Array.from({length:24/BLOCK_HOURS},(_,i)=>i*BLOCK_HOURS);

// The progress pop-up of one Fix it request (owner, 12 Dec 2026): Claude's updates as they come, and the expected
// time it is resolved. Read again every 15 seconds while open.
export function FixProgress({fix,onClose}){
 const index=SPEED_FIX_STEPS.findIndex(s=>s.key===fix.status),open=index>=0,resolved=fix.status==='live';
 useEffect(()=>{const key=e=>{if(e.key==='Escape')onClose();};window.addEventListener('keydown',key);return ()=>window.removeEventListener('keydown',key);},[onClose]);
 return <div className="sr-modal-back" onClick={e=>{if(e.target===e.currentTarget)onClose();}}>
  <div className="sr-modal" role="dialog" aria-modal="true" aria-labelledby="sr-modal-title">
   <header><h3 id="sr-modal-title"><Wrench aria-hidden="true"/> Fix it · {fix.actionName}</h3><button type="button" className="sr-modal-close" onClick={onClose} aria-label="Close"><X aria-hidden="true"/></button></header>
   <p className="lb-muted">{fix.date} · {blockLabel(fix.start)} · {fix.colour==='red'?'over the limit':'close to the limit'} · {fix.auto?'started by Autopilot: the Speed report found it red':`started by ${fix.requestedBy}${fix.userId?` (user ID ${fix.userId})`:''}`}</p>
   {open&&fix.estimate&&<p className="sr-eta">Expected to be resolved by about <b>{indiaWhen(fix.estimate.readyAt)}</b> · in about {minutesText(fix.estimate.minutes)}<br/><small>A fix goes live only in the night window, 2 to 5 AM, so no shift is slowed.</small></p>}
   {!open&&<p className={'sr-eta '+(resolved?'done':'stopped')}>{SPEED_FIX_FINAL[fix.status]||fix.status}{fix.finishedAt?` · ${indiaClock(fix.finishedAt)} IST`:''}</p>}
   <ol className="sr-steps">
    {SPEED_FIX_STEPS.map((step,i)=>{const state=resolved||(open&&i<index)?'done':open&&i===index?'now':'later';
     return <li key={step.key} className={state}>{state==='done'?<CheckCircle2 aria-hidden="true"/>:state==='now'?<LoaderCircle aria-hidden="true" className="spin"/>:<Circle aria-hidden="true"/>}<span>{step.name}</span><small>{(state==='later'||state==='now')&&step.minutes?`about ${step.minutes} min`:''}</small></li>;})}
    <li className={resolved?'done':'later'}>{resolved?<CheckCircle2 aria-hidden="true"/>:<Circle aria-hidden="true"/>}<span>Resolved · Telegram to the MIS members</span></li>
   </ol>
   <h4>Updates</h4>
   <ul className="sr-updates" aria-live="polite">{[...(fix.updates||[])].reverse().map((u,i)=><li key={i}><time>{indiaClock(u.at)}</time>{u.text}</li>)}</ul>
   {fix.summary&&<><h4>What Claude changed</h4><p className="sr-summary">{fix.summary}</p></>}
   {fix.prNumber&&<p className="lb-muted">Pull request #{fix.prNumber}</p>}
  </div>
 </div>;
}

// The block to open first: the latest one with calls, else the one the clock is in today.
export function firstBlock(hours,date,now=Date.now()){
 const withCalls=BLOCKS.filter(start=>blockRows(hours,start).calls>0);
 if(withCalls.length)return withCalls[withCalls.length-1];
 const clock=istHour(now);
 return clock.date===date?clock.hour-clock.hour%BLOCK_HOURS:0;
}

export default function SpeedReport({session,fetcher=fetch,now=()=>Date.now()}){
 const [date,setDate]=useState(()=>istHour(now()).date);
 const [hours,setHours]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [block,setBlock]=useState(null),[reads,setReads]=useState(0);
 const [fixes,setFixes]=useState([]),[fixNote,setFixNote]=useState(''),[asking,setAsking]=useState(''),[shownFix,setShownFix]=useState('');
 const auth={Authorization:`Bearer ${session?.token}`};
 useEffect(()=>{
  const c=new AbortController();setBusy(true);setError('');
  fetcher('/api/speed-report?date='+encodeURIComponent(date),{headers:{Authorization:`Bearer ${session?.token}`},cache:'no-store',signal:c.signal})
   .then(async r=>{const data=await r.json().catch(()=>({}));if(!r.ok)throw new Error(data.error||'The speed report could not be read.');return data;})
   .then(data=>{if(c.signal.aborted)return;setHours(data.hours||{});setBlock(b=>b??firstBlock(data.hours||{},date,now()));})
   .catch(e=>{if(!c.signal.aborted)setError(e.message||'The speed report could not be read.');})
   .finally(()=>{if(!c.signal.aborted)setBusy(false);});
  return ()=>c.abort();
 },[date,reads,session?.token]);
 // Fix it requests (owner, 12 Dec 2026): read with the report, and again after each press.
 useEffect(()=>{
  const c=new AbortController();
  const read=()=>fetcher('/api/speed-fix/requests',{headers:auth,cache:'no-store',signal:c.signal}).then(r=>r.ok?r.json():{requests:[]}).then(d=>{if(!c.signal.aborted)setFixes(d.requests||[]);}).catch(()=>{});
  read();
  // While the pop-up is open, its updates are read again every 15 seconds.
  const timer=shownFix?setInterval(read,15000):null;
  return ()=>{c.abort();if(timer)clearInterval(timer);};
 },[reads,session?.token,shownFix]);
 async function askFix(row){
  setAsking(row.key);setFixNote('');
  try{
   const r=await fetcher('/api/speed-fix/request',{method:'POST',headers:{...auth,'Content-Type':'application/json'},body:JSON.stringify({date,start:chosen,action:row.key})});
   const d=await r.json().catch(()=>({}));
   if(!r.ok)throw new Error(d.error||'Fix it could not be asked.');
   setFixNote(d.already?`A fix for ${row.name} is already in hand: ${FIX_TEXT[d.request.status]||d.request.status}.`:`Fix it asked for ${row.name}. Claude starts within 10 minutes; once every test passes it goes live on its own in the night window (2 to 5 AM).`);
   setFixes(list=>[d.request,...list.filter(f=>f.id!==d.request.id)]);setShownFix(d.request.id);
   setReads(n=>n+1);
  }catch(e){setFixNote(e.message);}finally{setAsking('');}
 }
 const openFix=key=>fixes.find(f=>f.action===key&&isOpenFix(f.status));
 // One fix at a time: while any fix is open, the other actions show who holds it instead of the button.
 const busyFix=fixes.find(f=>isOpenFix(f.status));
 const popup=fixes.find(f=>f.id===shownFix);
 const chosen=block??0,view=hours?blockRows(hours,chosen):null;
 return <section className="speed-report" aria-labelledby="speed-report-title">
  <header>
   <h2 id="speed-report-title"><Gauge aria-hidden="true"/> Speed report · every 2 hours</h2>
   <div className="speed-report-tools">
    <label>Date <input type="date" value={date} max={istHour(now()).date} onChange={e=>{if(e.target.value){setDate(e.target.value);setBlock(null);setHours(null);}}}/></label>
    <button type="button" onClick={()=>setReads(n=>n+1)} disabled={busy}><RefreshCw aria-hidden="true" className={busy?'spin':''}/>{busy?'Reading…':'Refresh'}</button>
   </div>
  </header>
  <p className="speed-report-rule">Rule: 95 of every 100 calls finish inside the limit. <span className="sr-dot green"/>Green: 95 of 100 inside 80% of the limit · <span className="sr-dot orange"/>Orange: rule kept, but close to the limit · <span className="sr-dot red"/>Red: rule broken · India time.</p>
  {error&&<p role="alert" className="speed-report-error">{error}</p>}
  {hours&&<>
   <div className="speed-report-blocks" role="tablist" aria-label="Choose a block of 2 hours">
    {BLOCKS.map(start=>{const b=blockRows(hours,start);return <button key={start} type="button" role="tab" aria-selected={start===chosen} className={'sr-block '+b.colour} onClick={()=>setBlock(start)} title={`${blockLabel(start)}: ${COLOUR_TEXT[b.colour]}, ${b.calls} calls`}><b>{blockLabel(start)}</b><span>{b.calls?`${b.calls} calls`:'no calls'}</span></button>;})}
   </div>
   <div className="speed-report-scroll"><table className="speed-report-table">
    <caption>{date} · {blockLabel(chosen)} · <span className={'sr-status '+view.colour}>{COLOUR_TEXT[view.colour]}</span></caption>
    <thead><tr><th scope="col">Action</th><th scope="col">Calls</th><th scope="col">Average</th><th scope="col">Worst</th><th scope="col">Limit</th><th scope="col">Inside limit</th><th scope="col">Status</th><th scope="col">AI fix</th></tr></thead>
    <tbody>{view.rows.map(r=><tr key={r.key} className={'sr-row '+r.colour}><th scope="row">{r.name}</th><td>{r.count}</td><td>{seconds(r.averageMs)}</td><td>{seconds(r.maxMs)}</td><td>{seconds(r.limitMs)}</td><td>{percent(r.within,r.count)}</td><td><span className={'sr-status '+r.colour}>{COLOUR_TEXT[r.colour]}</span></td><td>{openFix(r.key)?<button type="button" className="sr-fix-state" onClick={()=>setShownFix(openFix(r.key).id)} title="See Claude's updates and the expected time">{FIX_TEXT[openFix(r.key).status]} · View progress</button>:busyFix&&['red','orange'].includes(r.colour)?<span className="lb-muted" title="One fix at a time: Fix it opens again once the open fix is live or has ended.">Wait: {busyFix.actionName} fix open ({busyFix.auto?'Autopilot':busyFix.requestedBy})</span>:['red','orange'].includes(r.colour)?<button type="button" className="sr-fix" disabled={Boolean(asking)} onClick={()=>askFix(r)} title="Claude prepares a speed fix; it goes live on its own in the night window (2 to 5 AM) once every test passes. The MIS members are told on Telegram. A red block also starts a fix by itself."><Wrench aria-hidden="true"/>{asking===r.key?'Asking…':'Fix it'}</button>:''}</td></tr>)}</tbody>
   </table></div>
   {fixNote&&<p role="status" className="sr-fix-note">{fixNote}</p>}
   {fixes.length>0&&<details className="sr-fixes"><summary>AI speed fixes ({fixes.length})</summary><ul>{fixes.map(f=><li key={f.id}><button type="button" className="automation-link" onClick={()=>setShownFix(f.id)}>View progress</button> <b>{f.actionName}</b> · {f.date} {blockLabel(f.start)} · {f.auto?'automatic':`asked by ${f.requestedBy}`} · <span className={'sr-fix-status '+f.status}>{FIX_TEXT[f.status]||f.status}</span>{f.prNumber?` · PR #${f.prNumber}`:''}{f.summary?<div className="lb-muted">{f.summary}</div>:''}{f.note?<div className="lb-muted">{f.note}</div>:''}</li>)}</ul></details>}
   <div className="speed-report-hours">
    <table aria-label={`${date} hour by hour: average time per action`}>
     <thead><tr><th scope="col">Hour by hour</th>{Array.from({length:24},(_,h)=><th key={h} scope="col" className={h>=chosen&&h<chosen+BLOCK_HOURS?'chosen':''}>{String(h).padStart(2,'0')}</th>)}</tr></thead>
     <tbody>{SPEED_ACTIONS.map(a=><tr key={a.key}><th scope="row">{a.name}</th>{Array.from({length:24},(_,h)=>{const f=hours[h]?.[a.key],c=speedColour(f);return <td key={h} className={'sr-cell '+c} title={f?.count?`${String(h).padStart(2,'0')}:00 · ${f.count} calls · average ${seconds(Math.round(f.totalMs/f.count))} · worst ${seconds(f.maxMs)} · ${percent(f.within,f.count)} inside ${seconds(a.limitMs)}`:'No calls'}>{f?.count?(Math.round(f.totalMs/f.count)/1000).toFixed(1):''}</td>;})}</tr>)}</tbody>
    </table>
    <p className="lb-muted">Each cell: average seconds in that hour; colour by the same rule. Figures update every 5 minutes.</p>
   </div>
  </>}
  {!hours&&!error&&<p role="status" className="lb-muted">Reading the speed report…</p>}
  {popup&&<FixProgress fix={popup} onClose={()=>setShownFix('')}/>}
 </section>;
}
