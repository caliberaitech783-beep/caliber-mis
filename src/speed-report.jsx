// Dashboard Sr 1, at the top (owner, 12 Dec 2026): the five site actions in blocks of two hours, each green, orange
// or red by the speed rule (shared/speed-report.mjs), then the same day hour by hour, each hour green when faster than
// the hour before and red when slower (hourTrend). MIS administrators only.
import React,{useEffect,useState} from 'react';
import {Gauge,RefreshCw} from 'lucide-react';
import {SPEED_ACTIONS,BLOCK_HOURS,MIN_CALLS,blockRows,blockLabel,hourLabel,istHour,speedColour,hourTrend} from '../shared/speed-report.mjs';
import './speed-report.css';
import {browserSamples} from './mis-workflow-timing.mjs';

const seconds=ms=>ms?`${(ms/1000).toFixed(ms<10000?2:1)} s`:'—';
const percent=(part,count)=>count?`${Math.floor(part*100/count)}%`:'—';
const COLOUR_TEXT={green:'Good',orange:'Close to the limit',red:'Over the limit',few:`Too few calls (under ${MIN_CALLS})`,none:'No calls'};
const BLOCKS=Array.from({length:24/BLOCK_HOURS},(_,i)=>i*BLOCK_HOURS);
const hourText=hourLabel;
const TREND_MARK={better:'▼',worse:'▲'};
// The title of one hour's cell: the change against the hour before, then the speed rule for that hour.
function hourTitle(t,f,action){
 if(!f?.count)return 'No calls';
 const change=t.trend==='better'?`${seconds(-t.changeMs)} faster than ${hourText(t.previousHour)} (${seconds(t.previousMs)}): improving`
  :t.trend==='worse'?`${seconds(t.changeMs)} slower than ${hourText(t.previousHour)} (${seconds(t.previousMs)}): getting worse`
  :t.trend==='same'?`same as ${hourText(t.previousHour)} (${seconds(t.previousMs)})`:'first hour of the day with calls';
 return `${hourText(t.hour)} · average ${seconds(t.averageMs)} · ${change} · ${f.count} calls · worst ${seconds(f.maxMs)} · ${percent(f.within,f.count)} inside ${seconds(action.limitMs)} · speed rule: ${COLOUR_TEXT[speedColour(f)]}`;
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
 const [recent,setRecent]=useState([]);
 const [hours,setHours]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [block,setBlock]=useState(null),[reads,setReads]=useState(0);
 useEffect(()=>{
  const c=new AbortController();setBusy(true);setError('');
  fetcher('/api/speed-report?date='+encodeURIComponent(date),{headers:{Authorization:`Bearer ${session?.token}`},cache:'no-store',signal:c.signal})
   .then(async r=>{const data=await r.json().catch(()=>({}));if(!r.ok)throw new Error(data.error||'The speed report could not be read.');return data;})
   .then(data=>{if(c.signal.aborted)return;setRecent(data.recent||[]);setHours(data.hours||{});setBlock(b=>b??firstBlock(data.hours||{},date,now()));})
   .catch(e=>{if(!c.signal.aborted)setError(e.message||'The speed report could not be read.');})
   .finally(()=>{if(!c.signal.aborted)setBusy(false);});
  return ()=>c.abort();
 },[date,reads,session?.token]);
 const chosen=block??0,view=hours?blockRows(hours,chosen):null;
 return <section className="speed-report" aria-labelledby="speed-report-title">
  <header>
   <h2 id="speed-report-title"><Gauge aria-hidden="true"/> Speed report · every 2 hours</h2>
   <div className="speed-report-tools">
    <label>Date <input type="date" value={date} max={istHour(now()).date} onChange={e=>{if(e.target.value){setDate(e.target.value);setBlock(null);setHours(null);}}}/></label>
    <button type="button" onClick={()=>setReads(n=>n+1)} disabled={busy}><RefreshCw aria-hidden="true" className={busy?'spin':''}/>{busy?'Reading…':'Refresh'}</button>
   </div>
  </header>
  <details className="mis-recent-speed">
   <summary>Last 30 minutes · batch and card timings</summary>
   <p>Up to 200 calls per action on this server. Browser timings cover this tab only. P95 is the time within which 95% finished. Database time adds overlapping queries.</p>
   <div style={{overflowX:'auto'}}><table aria-label="Recent workflow timings">
    <thead><tr>{['Action','Calls','Average','P95','Worst','Target','Within','Failed','DB P95','Pool wait P95','Queries P95'].map(label=><th key={label}>{label}</th>)}</tr></thead>
    <tbody>{[...recent,...browserSamples.snapshot().map(row=>({...row,browser:true}))].map(row=><tr key={row.name+Boolean(row.browser)}>
     <th scope="row">{row.name}{row.browser?' · browser':''}{row.slow?' · over target':''}</th>
     <td>{row.count}</td><td>{seconds(row.average)}</td><td>{seconds(row.p95)}</td><td>{seconds(row.worst)}</td><td>{seconds(row.limit)}</td>
     <td>{percent(row.within,row.count)}</td><td>{row.browser?'—':row.failures}</td><td>{row.browser?'—':seconds(row.db)}</td><td>{row.browser?'—':row.wait+' ms'}</td><td>{row.browser?'—':row.queries}</td>
    </tr>)}</tbody>
   </table></div>
  </details>
  <p className="speed-report-rule">Rule: 95 of every 100 calls finish inside the limit. <span className="sr-dot green"/>Green: 95 of 100 inside 80% of the limit · <span className="sr-dot orange"/>Orange: rule kept, but close to the limit · <span className="sr-dot red"/>Red: rule broken · India time.</p>
  {error&&<p role="alert" className="speed-report-error">{error}</p>}
  {hours&&<>
   <div className="speed-report-blocks" role="tablist" aria-label="Choose a block of 2 hours">
    {BLOCKS.map(start=>{const b=blockRows(hours,start);return <button key={start} type="button" role="tab" aria-selected={start===chosen} className={'sr-block '+b.colour} onClick={()=>setBlock(start)} title={`${blockLabel(start)}: ${COLOUR_TEXT[b.colour]}, ${b.calls} calls`}><b>{blockLabel(start)}</b><span>{b.calls?`${b.calls} calls`:'no calls'}</span></button>;})}
   </div>
   <div className="speed-report-scroll"><table className="speed-report-table">
    <caption>{date} · {blockLabel(chosen)} · <span className={'sr-status '+view.colour}>{COLOUR_TEXT[view.colour]}</span></caption>
    <thead><tr><th scope="col">Action</th><th scope="col">Calls</th><th scope="col">Average</th><th scope="col">Worst</th><th scope="col">Limit</th><th scope="col">Inside limit</th><th scope="col">Status</th></tr></thead>
    <tbody>{view.rows.map(r=><tr key={r.key} className={'sr-row '+r.colour}><th scope="row">{r.name}</th><td>{r.count}</td><td>{seconds(r.averageMs)}</td><td>{seconds(r.maxMs)}</td><td>{seconds(r.limitMs)}</td><td>{percent(r.within,r.count)}</td><td><span className={'sr-status '+r.colour}>{COLOUR_TEXT[r.colour]}</span></td></tr>)}</tbody>
   </table></div>
   <div className="speed-report-hours">
    <table aria-label={`${date} hour by hour: average time per action`}>
     <thead><tr><th scope="col">Hour by hour</th>{Array.from({length:24},(_,h)=><th key={h} scope="col" className={'sr-hour'+(h>=chosen&&h<chosen+BLOCK_HOURS?' chosen':'')}>{hourLabel(h)}</th>)}</tr></thead>
     <tbody>{SPEED_ACTIONS.map(a=>{const trend=hourTrend(hours,a.key);return <tr key={a.key}><th scope="row">{a.name}</th>{trend.map(t=>{const f=hours[t.hour]?.[a.key];return <td key={t.hour} className={'sr-cell sr-trend '+t.trend} title={hourTitle(t,f,a)}>{f?.count?<>{(t.averageMs/1000).toFixed(1)}{TREND_MARK[t.trend]?<span className="sr-trend-mark" aria-hidden="true">{TREND_MARK[t.trend]}</span>:''}</>:''}</td>;})}</tr>;})}</tbody>
    </table>
    <p className="lb-muted">Each cell: average seconds in that hour, against the hour before. <span className="sr-key better">▼ Green</span> faster than the hour before (improving) · <span className="sr-key worse">▲ Red</span> slower than the hour before · <span className="sr-key same">Grey</span> the same, or the first hour of the day. Touch or point at a cell for the speed-rule status. Figures update every 5 minutes.</p>
   </div>
  </>}
  {!hours&&!error&&<p role="status" className="lb-muted">Reading the speed report…</p>}
 </section>;
}
