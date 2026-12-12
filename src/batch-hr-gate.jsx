// MIS at most 10 days ahead of HR (owner, 7 and 8 Dec 2026; shared/batch-hr-gate.mjs): shown under Create Batch when
// the new batch waits for days Site HR has not approved. It names the days and asks Mohit Chadda / Manish Chadda
// for the OTP that lets them pass.
import React,{useState} from 'react';
import {HR_GATE_REASON_MIN,hrGateDates} from '../shared/batch-hr-gate.mjs';

export default function BatchHrGate({gate,selection,read,disabled=false,canAsk=true,onPassed}){
 const [reason,setReason]=useState(''),[sent,setSent]=useState(null),[otp,setOtp]=useState(''),[busy,setBusy]=useState(false),[note,setNote]=useState('');
 if(!gate?.waiting?.length)return null;
 const letters=reason.replace(/[^\p{L}]/gu,'').length;
 const ask=async()=>{setBusy(true);setNote('');try{
  const answer=await read('/api/vlb-batches/hr-gate/otp',{method:'POST',body:{...selection,reason}});
  setSent(answer);setOtp('');setNote('OTP sent to '+answer.sentTo+'. It is valid for '+answer.minutes+' minutes.');
 }catch(e){setNote(e.message)}finally{setBusy(false)}};
 const enter=async()=>{setBusy(true);setNote('');try{
  await read('/api/vlb-batches/hr-gate/otp/verify',{method:'POST',body:{id:sent.id,otp}});
  setSent(null);setOtp('');setReason('');onPassed?.();
 }catch(e){setNote(e.message)}finally{setBusy(false)}};
 return <div className="vlb-batch-notice batch-hr-gate" role="alert" aria-label="Waiting for HR">
  <strong>Waiting for HR: {gate.waiting.length} day{gate.waiting.length===1?'':'s'} not verified or not locked ({hrGateDates(gate.waiting)})</strong>
  <p>{gate.message}</p>
  {canAsk&&!sent&&<div className="vlb-batch-fields"><label>Why the batch must open before these days are verified and locked (at least {HR_GATE_REASON_MIN} letters)<input type="text" maxLength={500} value={reason} disabled={busy||disabled} onChange={event=>setReason(event.target.value)}/></label>
   <div className="vlb-batch-actions"><button type="button" disabled={busy||disabled||letters<HR_GATE_REASON_MIN} onClick={ask}>Send OTP to Mohit / Manish Chadda</button></div></div>}
  {canAsk&&sent&&<div className="vlb-batch-fields"><label>OTP<input type="text" inputMode="numeric" maxLength={6} value={otp} disabled={busy} onChange={event=>setOtp(event.target.value.replace(/\D/g,''))}/></label>
   <div className="vlb-batch-actions"><button type="button" disabled={busy||otp.length!==6} onClick={enter}>Let these days pass</button><button type="button" disabled={busy} onClick={()=>{setSent(null);setNote('')}}>Send a new OTP</button></div></div>}
  {note&&<p role="status">{note}</p>}
 </div>;
}
