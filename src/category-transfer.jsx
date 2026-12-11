// Category transfer (owner, 7 Dec 2026): the window of Masters › Machine Roster. Choose the new category and the reason,
// send the OTP, enter it. Nothing moves before the right OTP. The window never names who receives the OTP.
import React,{useEffect,useState} from 'react';
import {TRANSFER_CATEGORIES,TRANSFER_REASONS,transferCategory,transferRequestIssue} from '../shared/category-transfer.mjs';

const KIND_OF_BOOK={vlb:'vehicle',elb:'equipment',lmv:'lmv',dlb:'dlb'};

export default function CategoryTransferDialog({machines,initialTo='',api,onClose,onDone}){
 const [to,setTo]=useState(initialTo),[reason,setReason]=useState(''),[remark,setRemark]=useState('');
 const [request,setRequest]=useState(null),[otp,setOtp]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[wait,setWait]=useState(0);
 useEffect(()=>{if(wait<=0)return;const timer=setTimeout(()=>setWait(wait-1),1000);return()=>clearTimeout(timer);},[wait]);
 const assetIds=machines.map(m=>m.assetId),target=transferCategory(to);
 // A category every selected machine is already in cannot be chosen.
 const taken=key=>machines.every(m=>KIND_OF_BOOK[m.book]===key);
 const already=machines.filter(m=>KIND_OF_BOOK[m.book]===to);
 const issue=transferRequestIssue({assetIds,to,reason,remark})||(already.length?`${already.map(m=>m.door).join(', ')}: already in ${target.code}. Untick ${already.length>1?'them':'it'} first.`:'');
 const run=async task=>{setBusy(true);setError('');try{await task();}catch(e){setError(e.message);}finally{setBusy(false);}};
 const send=()=>run(async()=>{
  const answer=await api('/api/caliber-recheck/category-transfers/otp','The OTP could not be sent.',{method:'POST',body:JSON.stringify({assetIds,to,reason,remark:remark.trim()})});
  setRequest(answer);setOtp('');setWait(60);
 });
 const confirm=()=>run(async()=>{
  const answer=await api('/api/caliber-recheck/category-transfers/verify','The transfer could not be completed.',{method:'POST',body:JSON.stringify({requestId:request.requestId,otp})});
  onDone(`${answer.transferred} machine${answer.transferred===1?'':'s'} transferred to ${target.code}.`);
 });
 return <div className="ct-overlay"><div className="ct-dialog" role="dialog" aria-modal="true" aria-label="Category transfer">
  <h2>Category transfer</h2>
  <ul>{machines.map(m=><li key={m.assetId}><strong>{m.door}</strong> · {m.site} · now {m.bookLabel}</li>)}</ul>
  {!request?<>
   <strong>Transfer to</strong>
   <div className="ct-choices">{TRANSFER_CATEGORIES.map(one=><button type="button" className="ct-btn" key={one.key} aria-pressed={to===one.key} disabled={taken(one.key)} onClick={()=>setTo(one.key)}>{one.code} · {one.hours} Hrs</button>)}</div>
   <label>Reason<select value={reason} onChange={e=>setReason(e.target.value)}><option value="">Choose…</option>{TRANSFER_REASONS.map(one=><option key={one}>{one}</option>)}</select></label>
   <label>Remark{reason==='Other'?'':' (optional)'}<textarea rows={2} maxLength={300} value={remark} onChange={e=>setRemark(e.target.value)}/></label>
  </>:<>
   <p className="ct-sent" role="status">OTP sent. It is valid for 10 minutes. Move to {target.code} · {reason}.</p>
   <label>Enter the 6-digit OTP<input className="ct-otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus value={otp}
    onChange={e=>setOtp(e.target.value.replace(/\D/g,''))} onKeyDown={e=>{if(e.key==='Enter'&&otp.length===6&&!busy)void confirm();}}/></label>
  </>}
  {error&&<p className="ct-error" role="alert">{error}</p>}
  <div className="ct-actions">
   <button type="button" className="ct-btn" disabled={busy} onClick={onClose}>Cancel</button>
   {!request?<button type="button" className="ct-btn ct-run" disabled={busy||Boolean(issue)} title={issue} onClick={()=>void send()}>{busy?'Sending…':'Send OTP'}</button>
    :<><button type="button" className="ct-btn" disabled={busy||wait>0} onClick={()=>void send()}>{wait>0?`Resend OTP in ${wait}s`:'Resend OTP'}</button>
     <button type="button" className="ct-btn ct-run" disabled={busy||otp.length!==6} onClick={()=>void confirm()}>{busy?'Checking…':'Confirm transfer'}</button></>}
  </div>
 </div></div>;
}
