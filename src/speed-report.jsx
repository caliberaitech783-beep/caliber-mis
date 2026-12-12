// Dashboard Sr 1, at the top (owner, 12 Dec 2026): the five site actions in blocks of two hours, each green, orange
// or red by the speed rule (shared/speed-report.mjs), then the same day hour by hour. MIS administrators only.
import React,{useEffect,useState} from 'react';
import {Gauge,RefreshCw,Wrench} from 'lucide-react';
import {SPEED_ACTIONS,BLOCK_HOURS,MIN_CALLS,blockRows,blockLabel,istHour,speedColour} from '../shared/speed-report.mjs';
import './speed-report.css';

const seconds=ms=>ms?`${(ms/1000).toFixed(ms<10000?2:1)} s`:'—';
const percent=(part,count)=>count?`${Math.floor(part*100/count)}%`:'—';
const COLOUR_TEXT={green:'Good',orange:'Close to the limit',red:'Over the limit',few:`Too few calls (under ${MIN_CALLS})`,none:'No calls'};
const FIX_TEXT={waiting:'Waiting for the AI agent',working:'AI agent is working on it',pr:'Fix ready · checks and Telegram approval',live:'Approved · going live','no-fix':'No safe fix found',failed:'Could not be fixed',rejected:'Rejected on Telegram'};
const FIX_OPEN=new Set(['waiting','working','pr']);
const BLOCKS=Array.from({length:24/BLOCK_HOURS},(_,i)=>i*BLOCK_HOURS);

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
 const [fixes,setFixes]=useState([]),[fixNote,setFixNote]=useState(''),[asking,setAsking]=useState('');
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
  fetcher('/api/speed-fix/requests',{headers:auth,cache:'no-store',signal:c.signal}).then(r=>r.ok?r.json():{requests:[]}).then(d=>{if(!c.signal.aborted)setFixes(d.requests||[]);}).catch(()=>{});
  return ()=>c.abort();
 },[reads,session?.token]);
 async function askFix(row){
  setAsking(row.key);setFixNote('');
  try{
   const r=await fetcher('/api/speed-fix/request',{method:'POST',headers:{...auth,'Content-Type':'application/json'},body:JSON.stringify({date,start:chosen,action:row.key})});
   const d=await r.json().catch(()=>({}));
   if(!r.ok)throw new Error(d.error||'Fix it could not be asked.');
   setFixNote(d.already?`A fix for ${row.name} is already in hand: ${FIX_TEXT[d.request.status]||d.request.status}.`:`Fix it asked for ${row.name}. The AI agent starts within 10 minutes; Mohit Chadda or Dhruv approves it on Telegram before it goes live.`);
   setReads(n=>n+1);
  }catch(e){setFixNote(e.message);}finally{setAsking('');}
 }
 const openFix=key=>fixes.find(f=>f.action===key&&FIX_OPEN.has(f.status));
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
    <tbody>{view.rows.map(r=><tr key={r.key} className={'sr-row '+r.colour}><th scope="row">{r.name}</th><td>{r.count}</td><td>{seconds(r.averageMs)}</td><td>{seconds(r.maxMs)}</td><td>{seconds(r.limitMs)}</td><td>{percent(r.within,r.count)}</td><td><span className={'sr-status '+r.colour}>{COLOUR_TEXT[r.colour]}</span></td><td>{openFix(r.key)?<span className="sr-fix-state">{FIX_TEXT[openFix(r.key).status]}</span>:['red','orange'].includes(r.colour)?<button type="button" className="sr-fix" disabled={Boolean(asking)} onClick={()=>askFix(r)} title="An AI agent prepares a speed fix; it goes live only after Mohit Chadda or Dhruv taps Approve on Telegram."><Wrench aria-hidden="true"/>{asking===r.key?'Asking…':'Fix it'}</button>:''}</td></tr>)}</tbody>
   </table></div>
   {fixNote&&<p role="status" className="sr-fix-note">{fixNote}</p>}
   {fixes.length>0&&<details className="sr-fixes"><summary>AI speed fixes ({fixes.length})</summary><ul>{fixes.map(f=><li key={f.id}><b>{f.actionName}</b> · {f.date} {blockLabel(f.start)} · asked by {f.requestedBy} · <span className={'sr-fix-status '+f.status}>{FIX_TEXT[f.status]||f.status}</span>{f.prNumber?` · PR #${f.prNumber}`:''}{f.summary?<div className="lb-muted">{f.summary}</div>:''}{f.note?<div className="lb-muted">{f.note}</div>:''}</li>)}</ul></details>}
   <div className="speed-report-hours">
    <table aria-label={`${date} hour by hour: average time per action`}>
     <thead><tr><th scope="col">Hour by hour</th>{Array.from({length:24},(_,h)=><th key={h} scope="col" className={h>=chosen&&h<chosen+BLOCK_HOURS?'chosen':''}>{String(h).padStart(2,'0')}</th>)}</tr></thead>
     <tbody>{SPEED_ACTIONS.map(a=><tr key={a.key}><th scope="row">{a.name}</th>{Array.from({length:24},(_,h)=>{const f=hours[h]?.[a.key],c=speedColour(f);return <td key={h} className={'sr-cell '+c} title={f?.count?`${String(h).padStart(2,'0')}:00 · ${f.count} calls · average ${seconds(Math.round(f.totalMs/f.count))} · worst ${seconds(f.maxMs)} · ${percent(f.within,f.count)} inside ${seconds(a.limitMs)}`:'No calls'}>{f?.count?(Math.round(f.totalMs/f.count)/1000).toFixed(1):''}</td>;})}</tr>)}</tbody>
    </table>
    <p className="lb-muted">Each cell: average seconds in that hour; colour by the same rule. Figures update every 5 minutes.</p>
   </div>
  </>}
  {!hours&&!error&&<p role="status" className="lb-muted">Reading the speed report…</p>}
 </section>;
}
