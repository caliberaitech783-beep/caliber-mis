import React,{useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {gapClock,gapCredit,resolveTripDecision,roundGap,tripReasons} from '../shared/batch-trip-exceptions.mjs';
import './batch-trip-dialog.css';

const range=(a,b)=>gapClock(a)+' – '+gapClock(b);
const newEvent=reason=>({reason,allowance:reason==='Blasting'?90:60,note:''});
const replaceAt=(rows,index,patch)=>rows.map((row,i)=>i===index?{...row,...patch}:row);
const pending=(group,event=0)=>({event,method:group.reviewNeeded?'pending':'automatic',note:'',include:group.rows.map(g=>g.id)});

export default function BatchTripDialog({batch,plan,busy,error,onCancel,onConfirm}){
 const ref=useRef(null);
 useLayoutEffect(()=>{
  const dialog=ref.current;
  dialog.showModal();
  return ()=>dialog.close();
 },[]);
 const [answer,setAnswer]=useState('');
 const [events,setEvents]=useState([newEvent(({S1:'Maintenance',S2:'Blasting'})[batch.shift]||'')]);
 const [found,setFound]=useState(false),[detail,setDetail]=useState(-1);
 const [groups,setGroups]=useState(()=>plan.groups.map(g=>pending(g)));
 const [search,setSearch]=useState('');
 const updateEvents=next=>{
  setEvents(next);setFound(false);setDetail(-1);setGroups(plan.groups.map(g=>pending(g)));
 };
 const update=(i,patch)=>setGroups(current=>replaceAt(current,i,patch));
 const input={answer,events,groups,stamp:plan.stamp};
 const yes=answer==='yes',valid=events.every(e=>e.reason&&Number.isInteger(e.allowance)&&e.allowance>0&&e.allowance<=720&&(e.reason!=='Other'||e.note.trim()));
 let result,message='';
 if(!answer)message='Choose an answer before closing the batch.';
 else if(yes&&!found)message='Find common gaps to continue.';
 else try{result=resolveTripDecision(plan,input);}catch(e){message=e.message;}
 return createPortal(<dialog ref={ref} className={'batch-trip-dialog'+(yes?' expanded':'')} aria-labelledby="trip-close-title" onCancel={e=>{e.preventDefault();if(!busy)onCancel();}}>
  <div className="trip-close-head"><h2 id="trip-close-title">Trip Exception Time</h2><button type="button" disabled={busy} onClick={onCancel} aria-label="Cancel closure">×</button></div>
  <fieldset disabled={busy}>
   <strong>{batch.name}</strong>
   <div className="trip-complete">✓ VLB completed　 ✓ LMV completed　 ✓ DLB completed　 ✓ ELB completed</div>
   <b>Was there a common stoppage during this shift? *</b>
   <div className="trip-fields">{['no','yes'].map(value=><label key={value}><input type="radio" name="trip-stop" checked={answer===value} onChange={()=>setAnswer(value)}/>{value==='yes'?'Stoppage occurred':'No stoppage'}</label>)}</div>
   {yes&&<>
    <p>{plan.total?plan.total+' vehicles with timed gaps · Review from '+plan.limits.review+' · Automatic from '+plan.limits.automatic:'No data · No usable gaps. Zero minutes will be deducted.'}</p>
    {plan.issues.length>0&&<details><summary>{plan.issues.length} missing, contradictory or conflicting gaps excluded</summary>{plan.issues.map((g,i)=><div key={i}>{g.door} · {g.book} · row {g.sr}</div>)}</details>}
    {plan.breakdownsUnavailable&&<p>Pulse breakdowns unavailable. Review each matching group before closing.</p>}
    {events.map((event,i)=>{
     const change=patch=>updateEvents(replaceAt(events,i,patch));
     return <div className="trip-fields" key={i}>
      <label>Event {i+1}<select value={event.reason} onChange={e=>change({reason:e.target.value})}><option value="">Select reason</option>{tripReasons.map(r=><option key={r}>{r}</option>)}</select></label>
      <label>Allowance (min)<input type="number" min="1" max="720" value={event.allowance||''} onChange={e=>change({allowance:Number(e.target.value)})}/></label>
      <label>Explanation{event.reason==='Other'?' *':''}<input maxLength={400} value={event.note} onChange={e=>change({note:e.target.value})}/></label>
      {i>0&&<button onClick={()=>updateEvents(events.filter((_,j)=>i!==j))}>Remove</button>}
     </div>;
    })}
    <div className="trip-fields"><button className="trip-primary" disabled={!valid} onClick={()=>setFound(true)}>Find common gaps</button>
     {events.length<plan.groups.length&&<button onClick={()=>updateEvents([...events,newEvent('')])}>+ Add another event</button>}</div>
    {found&&<>
     <p>{plan.groups.length?'Each vehicle must share 45 continuous minutes. Check the cause before applying time.':'No qualifying common gap. Zero minutes will be deducted.'}</p>
     {plan.groups.map((group,i)=>{
      const choice=groups[i],event=events[choice.event],expanded=i===detail;
      const appliedById=new Map((result?.matches||[]).filter(m=>m.index===i).map(m=>[m.id,m.minutes]));
      const groupTotal=roundGap([...appliedById.values()].reduce((a,b)=>a+b,0));
      const toggle=g=>update(i,{method:'pending',include:choice.include.includes(g.id)?choice.include.filter(id=>id!==g.id):[...choice.include,g.id]});
      return <section key={i} className="trip-group">
       <div className="trip-fields">
        <strong>{range(group.from,group.to)}</strong>
        <span>{group.count} / {plan.total} vehicles ({+(100*group.count/plan.total).toFixed(2)}%)</span>
        <b className={choice.method==='pending'?'trip-pending':'trip-done'}>{{automatic:'Automatic',pending:'MIS review',confirm:'Confirmed',decline:'No deduction'}[choice.method]}</b>
        {result&&<span>{groupTotal} vehicle-minutes</span>}
        {group.rows.some(g=>g.bd>0)&&<span>Check breakdowns</span>}
        {events.length>1&&<label>Event<select value={choice.event} onChange={e=>update(i,pending(group,Number(e.target.value)))}>{events.map((item,j)=><option key={j} value={j}>{j+1} · {item.reason}</option>)}</select></label>}
        <button aria-expanded={expanded} onClick={()=>{setDetail(expanded?-1:i);setSearch('')}}>{expanded?'Hide':choice.method==='pending'?'Review group':'View vehicles'}</button>
       </div>
       {expanded&&<>
        <p>Shared 45 minutes from {gapClock(group.start)}. Deductions below exclude breakdowns and prior exceptions.</p>
        <input type="search" placeholder="Search vehicle or card" aria-label="Search vehicle or card" value={search} onChange={e=>setSearch(e.target.value)}/>
        <div className="trip-grid"><table><thead><tr>{['Include','Vehicle','Card / next row','Unload – load','Gap','In stop','BD','Prior','Eligible','Applied','Gap left'].map(x=><th key={x}>{x}</th>)}</tr></thead>
        <tbody>{group.rows.filter(g=>(g.door+' '+g.book).toLowerCase().includes(search.toLowerCase())).map(g=>{
         const credit=gapCredit(g,group,event.allowance),applied=appliedById.get(g.id)||0;
         return <tr key={g.id}><td><input type="checkbox" aria-label={'Include '+g.door+' '+g.book} checked={choice.include.includes(g.id)} onChange={()=>toggle(g)}/></td>
          <td>{g.door}</td><td>{g.book} / {g.sr}</td><td>{range(g.from,g.to)}</td><td>{g.to-g.from}</td><td>{credit.overlap}</td><td>{g.bd}</td><td>{g.prior}</td><td>{credit.minutes}</td><td>{result?applied:'Pending'}</td><td>{result?roundGap(g.to-g.from-g.bd-g.prior-applied):'—'}</td></tr>;
        })}</tbody></table></div>
        <div className="trip-fields"><label>Decision reason<input value={choice.note} maxLength={400} onChange={e=>update(i,{note:e.target.value,method:'pending'})}/></label>
         <button disabled={!choice.note.trim()||!choice.include.length} onClick={()=>update(i,{method:'confirm'})}>Confirm selected</button>
         <button disabled={!choice.note.trim()} onClick={()=>update(i,{method:'decline'})}>No deduction</button></div>
       </>}
      </section>;
     })}
    </>}
   </>}
  </fieldset>
  <div className="trip-close-bottom">
   <div role="status">{message||(yes?new Set(result.matches.map(m=>m.vehicle)).size+' vehicles · '+roundGap(result.matches.reduce((s,m)=>s+m.minutes,0))+' vehicle-minutes to deduct':'No new deduction. Existing breakfast and breakdown deductions stay in place.')}</div>
   {error&&<p role="alert">{error}</p>}
   <div className="trip-fields"><button disabled={busy} onClick={onCancel}>Cancel</button>
    <button className="trip-primary" disabled={busy||!result} onClick={()=>onConfirm(input)}>{busy?'Closing…':yes?'Close & apply':'Confirm & close'}</button></div>
  </div>
 </dialog>,document.body);
}
