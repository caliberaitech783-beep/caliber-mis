// One-card correction in a closed batch (owner, 1 Dec 2026, R7): MIS corrects named trip times or meter readings of ONE
// saved Vehicle Log Book card from its source paper; the batch stays closed and every change is kept with its reason
// and source (server/routes/vlb-card-correction.mjs). A time not on the paper is left blank, never guessed.
import React,{useState} from 'react';
import {loadSourceScanPages,openSourceScanPages} from './source-scan-pages.mjs';

const METERS=[['openingKmr','Opening KMR'],['closingKmr','Closing KMR'],['openingHmr','Opening HMR'],['closingHmr','Closing HMR']];
const newKey=()=>globalThis.crypto?.randomUUID?.()||String(Date.now())+Math.random().toString(16).slice(2);

export default function CardCorrectionDialog({api,session,record,onClose,onSaved}){
 const data=record?.data||{};
 const [values,setValues]=useState(()=>({...Object.fromEntries(METERS.map(([key])=>[key,data[key]??''])),...Object.fromEntries((data.trips||[]).flatMap((row,i)=>[[`trips.${i}.loadingTime`,String(row.loadingTime||'').slice(0,5)],[`trips.${i}.unloadingTime`,String(row.unloadingTime||'').slice(0,5)]]))}));
 const [reason,setReason]=useState(''),[evidence,setEvidence]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[requestKey]=useState(newKey);
 const original=key=>{const trip=key.match(/^trips\.(\d+)\.(\w+)$/);return trip?String(data.trips?.[Number(trip[1])]?.[trip[2]]||'').slice(0,5):String(data[key]??'');};
 const changes=Object.entries(values).filter(([key,value])=>String(value)!==original(key)).map(([field,value])=>({field,value}));
 const photo=async()=>{setError('');try{openSourceScanPages(await loadSourceScanPages({kind:'vehicle',id:record.id,token:session.token}).catch(()=>{throw new Error('The source photo could not be opened.')}),'Original scan · '+(record.book_no||record.bookNo||''));}catch(e){setError(e.message);}};
 const submit=async()=>{setBusy(true);setError('');try{const saved=await api('/api/log-books/card-corrections',{method:'POST',body:JSON.stringify({logbookId:record.id,revision:record.revision,changes,reason,evidence,requestKey})});onSaved?.(saved);onClose();}catch(e){setError(e.message);}finally{setBusy(false);}};
 const set=key=>e=>setValues(current=>({...current,[key]:e.target.value}));
 return <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={'Correct '+record.book_no}>
  <div className="modal card-correction">
   <h2>Correct {record.book_no}</h2>
   <p>{data.bookDate} · {data.location} · {data.door} · {data.shiftName}. The batch stays closed. Change only what the source paper shows; leave a time blank if the paper has none. MIS only.</p>
   <button type="button" onClick={photo}>View source photo</button>
   <h3>Meters</h3>
   <div className="logbook-fields">{METERS.map(([key,label])=><label key={key}>{label}<input type="number" step="0.001" value={values[key]} onChange={set(key)} disabled={busy}/>{String(values[key])!==original(key)&&<small>was {original(key)||'blank'}</small>}</label>)}</div>
   {data.timeMode!=='without'&&<><h3>Trip times</h3>
   <table className="logbook-table"><thead><tr><th>Trip</th><th>Loading</th><th>Unloading</th></tr></thead><tbody>{(data.trips||[]).map((row,i)=><tr key={i}><td>{i+1}</td>{['loadingTime','unloadingTime'].map(key=>{const name=`trips.${i}.${key}`;return <td key={key}><input type="time" value={values[name]} onChange={set(name)} disabled={busy}/>{values[name]!==original(name)&&<small> was {original(name)||'blank'}</small>}</td>;})}</tr>)}</tbody></table></>}
   <label>Why is it corrected?<textarea rows={2} maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)} disabled={busy}/></label>
   <label>Source checked (original paper, photo, both)<input maxLength={1000} value={evidence} onChange={e=>setEvidence(e.target.value)} disabled={busy}/></label>
   {error&&<p className="error" role="alert">{error}</p>}
   <div className="modal-actions"><button type="button" onClick={submit} disabled={busy||!changes.length||reason.trim().length<10||evidence.trim().length<5}>Save {changes.length||''} correction{changes.length===1?'':'s'}</button><button type="button" onClick={onClose} disabled={busy}>Cancel</button></div>
  </div>
 </div>;
}
