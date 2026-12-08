import React,{useEffect,useState} from 'react';
import {dayLogbookParams} from './day-logbook-export.mjs';

export default function DayLogbookView({date,site,token,ReportSection,onClose,reportId='vehicle'}){
 const id=reportId==='equipment'?'equipment':'vehicle',name=id==='equipment'?'Equipment':'Vehicle';
 const [state,setState]=useState({table:null,error:'',busy:true});
 useEffect(()=>{
  const controller=new AbortController();
  setState({table:null,error:'',busy:true});
  const params=dayLogbookParams({date,site,id});params.set('slot',date+'|*');
  fetch('/api/reports/operations/steps?'+params,{headers:{Authorization:'Bearer '+token},signal:controller.signal})
   .then(async response=>{const body=await response.json().catch(()=>({}));if(!response.ok)throw Error(body.error||'Day logbooks could not be loaded.');const table=body.levels?.table;if(!Array.isArray(table?.rows)||!Array.isArray(table?.columns))throw Error('The day report was incomplete. Please try again.');return table;})
   .then(table=>{if(!controller.signal.aborted)setState({table,error:'',busy:false});})
   .catch(error=>{if(!controller.signal.aborted)setState({table:null,error:error.message,busy:false});});
  return()=>controller.abort();
 },[date,site,token,id]);
 const {table,error,busy}=state;
 return <div aria-busy={busy}>
  {busy&&<p role="status">Loading all categories and shifts for {date} · {site}…</p>}
  {error&&<p role="alert">{error} <button type="button" onClick={onClose}>Back to Step 2</button></p>}
  {table&&!busy&&!error&&<ReportSection title={'Step 3 · '+name+' Logbook Register · '+date+' · '+site+' · All categories · All shifts'}
   reportKey={name+' day logbooks all categories'} category={'operations-'+id+'-day'} dataReady exportLabel="Export PDF / Excel" stepSearch stepColumnFilters
   onBack={onClose} backLabel="Back to Step 2" recordDateFilter={false}
   description={'Day, Night, Shift A, Shift B, Shift C and Shift Not Recorded · All equipment categories · '+table.rows.length+' logbooks. Use Export PDF / Excel to download this table.'}
   columns={table.columns.map((label,index)=>({key:'day-'+index,label,value:row=>row[index]}))} rows={table.rows} emptyMessage={'No '+id+' logbooks found for this date and site.'}/>}
 </div>;
}
