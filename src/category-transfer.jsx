// Category transfer (owner, 7 Dec 2026): the window of Masters › Machine Roster. Choose the new category and the reason,
// send the OTP, enter it. Nothing moves before the right OTP. The window never names who receives the OTP.
import React,{useEffect,useState} from 'react';
import {TRANSFER_CATEGORIES,TRANSFER_REASONS,transferCategory,transferRequestIssue} from '../shared/category-transfer.mjs';

const KIND_OF_BOOK={vlb:'vehicle',elb:'equipment',lmv:'lmv',dlb:'dlb'};

export default function CategoryTransferDialog({machines,initialTo='',api,onClose,onDone}){
 const [to,setTo]=useState(initialTo),[reason,setReason]=useState(''),[remark,setRemark]=useState('');
 const [request,setRequest]=useState(null),[otp,setOtp]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[wait,setWait]=useState(0);
 useEffect(()=>{if(wait<=0)return;const timer=setTimeout(()=>setWait(wait-1),1000);return()=>clearTimeout(timer);},[wait]);
 // Display only: the minutes left of the OTP's 10 minutes. The server alone decides when it lapses.
 const [left,setLeft]=useState(600);
 useEffect(()=>{if(!request)return;setLeft(600);const timer=setInterval(()=>setLeft(v=>Math.max(0,v-1)),1000);return()=>clearInterval(timer);},[request]);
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
 const fromKeys=[...new Set(machines.map(m=>KIND_OF_BOOK[m.book]))],fromCat=fromKeys.length===1?transferCategory(fromKeys[0]):null;
 const single=machines.length===1?machines[0]:null;
 const hoursChange=target&&fromCat&&fromCat.hours!==target.hours;
 const clock=`${String(Math.floor(left/60)).padStart(2,'0')}:${String(left%60).padStart(2,'0')}`;
 return <div className="ct-overlay"><div className="ct-dialog" role="dialog" aria-modal="true" aria-label="Category transfer">
  <div className="ct-head"><h2>{request?`OTP approval · ${machines.length} machine${machines.length===1?'':'s'} · ${fromCat?fromCat.code:'mixed'} → ${target.code}`:'Transfer category'}</h2>
   <button type="button" className="ct-x" aria-label="Close" disabled={busy} onClick={onClose}>×</button></div>
  {!request?<>
   <div className="ct-machine">
    <div className="ct-machine-main"><span className="ct-cap">{single?'Machine':`Machines (${machines.length})`}</span>
     {single?<><strong className="ct-name">{single.door}{single.name&&single.name!==single.door?` · ${single.name}`:''}</strong>
      <span className="ct-sub">{[single.site,single.category||single.group,single.make,single.model].filter(Boolean).join(' · ')}</span></>
      :<ul>{machines.map(m=><li key={m.assetId}><strong>{m.door}</strong> · {m.site} · now {m.bookLabel}</li>)}</ul>}</div>
    {fromCat&&<div className="ct-machine-now"><span className="ct-cap">Category now</span>
     <span><span className={'ct-chip ct-chip-'+fromCat.code.toLowerCase()}>{fromCat.code}</span> <span className="ct-hrs">{fromCat.hours} Hrs</span></span></div>}
   </div>
   <span className="ct-cap ct-gapcap">Transfer to</span>
   <div className="ct-choices">{TRANSFER_CATEGORIES.map(one=>{const now=taken(one.key);return <button type="button" className="ct-tile" key={one.key} aria-pressed={to===one.key} disabled={now} onClick={()=>setTo(one.key)}>
    <strong>{one.code}</strong><small>{now?'now':`${one.name} · ${one.hours} Hrs`}</small></button>;})}</div>
   {target&&fromCat&&<div className="ct-flow" aria-label="Hours after the transfer"><span><span className={'ct-chip ct-chip-'+fromCat.code.toLowerCase()}>{fromCat.code}</span><b>{fromCat.hours} Hrs</b></span><i>→</i><span><span className={'ct-chip ct-chip-'+target.code.toLowerCase()}>{target.code}</span><b className="ct-new">{target.hours} Hrs</b></span></div>}
   <div className="ct-two">
    <label>Reason<select value={reason} onChange={e=>setReason(e.target.value)}><option value="">Choose…</option>{TRANSFER_REASONS.map(one=><option key={one}>{one}</option>)}</select></label>
   </div>
   <label>Remark{reason==='Other'?'':' (optional)'}<textarea rows={2} maxLength={300} placeholder="Optional. Required when the reason is Other." value={remark} onChange={e=>setRemark(e.target.value)}/></label>
   {hoursChange&&<p className="ct-note ct-note-warn"><b>Shift Hrs change from {fromCat.hours} to {target.hours}</b> for {machines.length===1?'this machine':'these machines'}. {machines.length===1?'It leaves':'They leave'} the {fromCat.code} roster and door list and join {target.code}. Saved cards of closed batches are not changed.</p>}
   <p className="ct-note ct-note-info"><b>MIS only.</b> Nothing is sent to Pulse, HR Pulse or ERP. The Equipment master keeps Pulse's category. An OTP is needed before it applies.</p>
  </>:<>
   <p className="ct-sent" role="status">OTP sent. It is valid for 10 minutes. Move to {target.code} · {reason}.</p>
   <label>Enter 6-digit OTP
    <span className="ct-otpbox">{[0,1,2,3,4,5].map(i=><span key={i} className={'ct-digit'+(i===otp.length?' ct-digit-on':'')}>{otp[i]||''}</span>)}
     <input className="ct-otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus value={otp} aria-label="6-digit OTP"
      onChange={e=>setOtp(e.target.value.replace(/\D/g,''))} onKeyDown={e=>{if(e.key==='Enter'&&otp.length===6&&!busy)void confirm();}}/></span></label>
   <div className="ct-valid"><span>Valid for <b>{clock}</b></span>
    <button type="button" className="ct-link" disabled={busy||wait>0} onClick={()=>void send()}>{wait>0?`Resend OTP in ${wait}s`:'Resend OTP'}</button></div>
   <p className="ct-note ct-note-info">The machine{machines.length===1?' stays':'s stay'} in {fromCat?fromCat.code:'their book'} until the OTP is verified.</p>
  </>}
  {error&&<p className="ct-error" role="alert">{error}</p>}
  <div className="ct-actions">
   {!request?<>
    <button type="button" className="ct-btn" disabled={busy} onClick={onClose}>Cancel</button>
    <button type="button" className="ct-btn ct-run" disabled={busy||Boolean(issue)} title={issue} onClick={()=>void send()}>{busy?'Sending…':'Send OTP'}</button></>
   :<>
    <button type="button" className="ct-btn" disabled={busy} onClick={onClose}>Cancel</button>
    <button type="button" className="ct-btn ct-run" disabled={busy||otp.length!==6} onClick={()=>void confirm()}>{busy?'Checking…':'Verify OTP & Transfer'}</button></>}
  </div>
 </div></div>;

}
