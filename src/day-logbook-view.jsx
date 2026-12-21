import React,{useEffect,useState} from 'react';
import {dayRegisterName,dayLogbookParams,withLogbookTotals} from './day-logbook-export.mjs';

function equipmentDaySummary(table){
 const hoursIndex=table.columns.findIndex(label=>label==='Running HRS'||label==='Running hours'),tripsIndex=table.columns.indexOf('Trips');
 if(hoursIndex<0||tripsIndex<0)return table;
 const number=value=>value==null||String(value).trim()===''||!Number.isFinite(Number(value))?null:Number(value);
 const round=value=>Number(value.toFixed(2));
 const columns=[...table.columns];
 columns.splice(tripsIndex+1,0,'Avg trips / running hr');
 let hoursTotal=0,tripsTotal=0,rateTotal=0,rateCount=0;
 const rows=table.rows.map(row=>{
  const hours=number(row[hoursIndex]),trips=number(row[tripsIndex]);
  hoursTotal+=hours??0;
  tripsTotal+=trips??0;
  const rate=hours>0&&trips!=null?trips/hours:null;
  if(rate!=null){rateTotal+=rate;rateCount++;}
  return [...row.slice(0,tripsIndex+1),rate==null?null:round(rate),...row.slice(tripsIndex+1)];
 });
 if(rows.length){
  const total=Array(columns.length).fill(null);
  total[0]='Total (full day)';
  total[hoursIndex+(hoursIndex>tripsIndex?1:0)]=round(hoursTotal);
  total[tripsIndex]=tripsTotal;
  total[tripsIndex+1]=rateCount?round(rateTotal/rateCount):null;
  total.isTotal=true;
  rows.push(total);
 }
 return {...table,columns,rows};
}

export default function DayLogbookView({date,site,token,ReportSection,onClose,reportId='vehicle'}){
 const id=reportId,name=dayRegisterName(id),showTotals=id==='vehicle'||id==='lmv';
 const [state,setState]=useState({table:null,error:'',busy:true});
 useEffect(()=>{
  const controller=new AbortController();
  setState({table:null,error:'',busy:true});
  const params=dayLogbookParams({date,site,id});params.set('slot',date+'|*');
  fetch('/api/reports/operations/steps?'+params,{headers:{Authorization:'Bearer '+token},signal:controller.signal})
   .then(async response=>{const body=await response.json().catch(()=>({}));if(!response.ok)throw Error(body.error||'Day logbooks could not be loaded.');const table=body.levels?.table;if(!Array.isArray(table?.rows)||!Array.isArray(table?.columns))throw Error('The day report was incomplete. Please try again.');return table;})
   .then(table=>{if(!controller.signal.aborted)setState({table:id==='equipment'?equipmentDaySummary(table):showTotals?withLogbookTotals(table,'Total (full day)',{byShift:true}):table,error:'',busy:false});})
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
   description={'All equipment categories · '+table.rows.filter(row=>!row.isTotal).length+' logbooks.'
    +(showTotals?' Shift totals and the full-day total are at the bottom.':'')
    +(table.invalidMeterCount?' Negative meter differences excluded from totals ('+table.invalidMeterCount+' logbooks).':'')}
   columns={table.columns.map((label,index)=>({key:'day-'+index,label,value:row=>row[index]}))} rows={table.rows} emptyMessage={'No '+name+' logbooks found for this date and site.'}/>}
 </div>;
}
