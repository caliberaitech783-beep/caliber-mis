// "Meter not working?" (owner, 1 Dec 2026, R2): asks one eligible approver for an OTP when a vehicle's HMR, KMR or both
// genuinely do not work, and keeps the verified approval on the card (meterFaultApprovalId). It only lets the card
// through the continuity check of the meter(s) named; every other check still applies, and any change to the
// vehicle, date, shift or readings needs a new approval (the server checks this at save).
import React,{useEffect,useState} from 'react';
import {FAULT_METERS,FAULT_METERS_BY_BOOK,LMV_METER_FAULT_APPROVAL_DAYS} from '../shared/meter-fault.mjs';
import {meterContinuityApplies} from '../shared/meter-gap.mjs';

export default function MeterFaultApproval({api,card,approvalId,onApproved,disabled=false,bookKind='vehicle'}){
 const [open,setOpen]=useState(false),[meters,setMeters]=useState([]),[reason,setReason]=useState(''),[approver,setApprover]=useState('');
 const [list,setList]=useState(null),[request,setRequest]=useState(null),[otp,setOtp]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[approved,setApproved]=useState(null);
 const site=card?.location||'';
 useEffect(()=>{if(!open||!site)return;let stale=false;setList(null);api('/api/log-books/meter-fault/approvers?site='+encodeURIComponent(site)).then(value=>{if(!stale)setList(value)}).catch(e=>{if(!stale)setError(e.message)});return ()=>{stale=true};},[open,site]);
 useEffect(()=>{if(!approvalId){setApproved(null);}},[approvalId]);
 // A card dated before 2 December 2026 is not compared with its neighbours, so there is no meter check to waive.
 if(!card||!meterContinuityApplies(card.bookDate))return null;
 const available=FAULT_METERS_BY_BOOK[bookKind]||FAULT_METERS_BY_BOOK.vehicle;
 const toggle=meter=>setMeters(current=>current.includes(meter)?current.filter(one=>one!==meter):[...current,meter]);
 const send=async()=>{setBusy(true);setError('');try{const sent=await api('/api/log-books/meter-fault',{method:'POST',body:JSON.stringify({...card,bookKind,door:card.door||card.doorText,meters,reason,approver})});if(sent.approval){setApproved(sent.approval);onApproved(sent.approval.id,sent.approval);setRequest(null);setOpen(false);}else{setRequest(sent);setOtp('');}}catch(e){setError(e.message);}finally{setBusy(false);}};
 const verify=async()=>{setBusy(true);setError('');try{const result=await api('/api/log-books/meter-fault/'+request.id+'/verify',{method:'POST',body:JSON.stringify({otp})});setApproved(result.approval);onApproved(result.approval.id,result.approval);setRequest(null);setOpen(false);}catch(e){setError(e.message);}finally{setBusy(false);}};
 if(approvalId&&approved)return <p className="meter-fault-approved" role="status">Meter fault approved by {approved.approverName} ({approved.approverGroup}) for {approved.meters.map(meter=>FAULT_METERS[meter]).join(' and ')}. {bookKind==='lmv'?`This exact LMV door can reuse it for ${LMV_METER_FAULT_APPROVAL_DAYS} days; date, shift and reading changes need no new OTP.`:'Changing the vehicle, date, shift or meter readings needs a new approval.'} <button type="button" onClick={()=>{onApproved('');setApproved(null);}} disabled={disabled}>Remove</button></p>;
 if(approvalId)return <p className="meter-fault-approved" role="status">A meter fault approval is attached to this card. <button type="button" onClick={()=>onApproved('')} disabled={disabled}>Remove</button></p>;
 if(!open)return <button type="button" className="meter-fault-open" onClick={()=>setOpen(true)} disabled={disabled||!card.assetId||!site}>Meter not working? Ask for approval</button>;
 return <fieldset className="meter-fault-panel">
  <legend>{bookKind==='lmv'?`Meter not working: reuse this door's ${LMV_METER_FAULT_APPROVAL_DAYS}-day approval, or ask one approver`:'Meter not working: one OTP from one approver'}</legend>
  <p>Use this only when the meter itself does not work. It lets this card through the check for that meter only; every other check still applies. Write the readings as the card shows them.</p>
  <div role="group" aria-label="Meter not working">{available.map(meter=><label key={meter}><input type="checkbox" checked={meters.includes(meter)} onChange={()=>toggle(meter)} disabled={busy||Boolean(request)}/> {FAULT_METERS[meter]}</label>)}</div>
  <label>Why is the meter not working?<textarea rows={2} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} disabled={busy||Boolean(request)}/></label>
  <label>Approver<select value={approver} onChange={e=>setApprover(e.target.value)} disabled={busy||Boolean(request)||!list}>
   <option value="">{list?'Choose who approves':'Loading approvers…'}</option>
   {(list?.approvers||[]).map(row=><option key={row.login} value={row.login}>{row.name} · {row.group}</option>)}
  </select></label>
  {list?.unmapped?.length>0&&<small>Not linked to one Pulse-II login yet: {list.unmapped.join(', ')}.</small>}
  {!request&&<button type="button" onClick={send} disabled={busy||!meters.length||reason.trim().length<5||!approver}>{bookKind==='lmv'?`Continue · OTP only if this door has no active ${LMV_METER_FAULT_APPROVAL_DAYS}-day approval`:'Send OTP to the approver'}</button>}
  {request&&<><label>OTP sent to {request.approver.name} (valid {request.expiresInMinutes} minutes)<input inputMode="numeric" maxLength={6} value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,''))} autoComplete="one-time-code"/></label>
   <button type="button" onClick={verify} disabled={busy||otp.length!==6}>Verify OTP</button> <button type="button" onClick={()=>{setRequest(null);setOtp('');}} disabled={busy}>Ask again</button></>}
  <button type="button" onClick={()=>{setOpen(false);setRequest(null);setError('');}} disabled={busy}>Close</button>
  {error&&<p className="error" role="alert">{error}</p>}
 </fieldset>;
}
