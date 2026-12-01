// Check and resolve for one OT REVIEW row (owner, 1 Dec 2026, R6; server/routes/ot-review.mjs). It opens every linked
// duty of the driver a day either side, the base duty included, with each saved card side by side and its source photo,
// runs the checks again on the server, and lets MIS record that the duties are genuinely separate. While any two cards
// overlap or repeat the same paper, nothing can be marked valid: the card is corrected first (MIS Correct on a saved
// card, scan review for a waiting scan). Duties before 1 December 2026, Shift A, open read-only.
import React,{useEffect,useState} from 'react';
import CardCorrectionDialog from './card-correction-dialog.jsx';

const dayNumber=date=>Date.parse(String(date)+'T00:00:00Z')/86400000;
const shiftWord={S1:'Shift A',S2:'Shift B',S3:'Shift C',D:'Day',N:'Night'};
// The duties linked to a REVIEW row: the same driver, a day either side, every colour (normal ones too).
export function linkedDuties(row,lines){
 return (lines||[]).filter(line=>line.employeeKey===row.employeeKey&&Math.abs(dayNumber(line.date)-dayNumber(row.date))<=1)
  .sort((a,b)=>String(a.date).localeCompare(String(b.date))||String(a.shift).localeCompare(String(b.shift)));
}
export const linkedBooks=duties=>[...new Set(duties.flatMap(line=>String(line.books||'').split(/;\s*/)).map(book=>book.trim()).filter(Boolean))];
const newKey=()=>globalThis.crypto?.randomUUID?.()||String(Date.now())+Math.random().toString(16).slice(2);

export default function OtReviewDialog({session,row,lines,onClose,onResolved}){
 const duties=linkedDuties(row,lines),books=linkedBooks(duties);
 const [check,setCheck]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[reason,setReason]=useState(''),[evidence,setEvidence]=useState(''),[correcting,setCorrecting]=useState(null),[run,setRun]=useState(0);
 const api=async(url,config={})=>{const response=await fetch(url,{...config,headers:{Authorization:`Bearer ${session.token}`,'Content-Type':'application/json',...config.headers}});const body=await response.json().catch(()=>({}));if(!response.ok)throw new Error(body.error||'The request failed.');return body;};
 useEffect(()=>{let stale=false;setError('');setCheck(null);api('/api/reports/ot-review/check',{method:'POST',body:JSON.stringify({dutyKey:row.id,books})}).then(value=>{if(!stale)setCheck(value)}).catch(e=>{if(!stale)setError(e.message)});return ()=>{stale=true};},[row.id,run]);
 const photo=async card=>{setError('');try{const response=await fetch(`/api/log-books/${card.kind}/${card.id}/source-image`,{headers:{Authorization:`Bearer ${session.token}`}});if(!response.ok)throw new Error('The source photo of '+card.bookNo+' could not be opened.');window.open(URL.createObjectURL(await response.blob()),'_blank','noopener');}catch(e){setError(e.message);}};
 const resolve=async()=>{setBusy(true);setError('');try{const revisions=Object.fromEntries((check.cards||[]).map(card=>[card.id,card.revision]));const saved=await api('/api/reports/ot-review/resolve',{method:'POST',body:JSON.stringify({dutyKey:row.id,books,revisions,reason,evidence,requestKey:newKey()})});onResolved?.(saved);onClose();}catch(e){setError(e.message);}finally{setBusy(false);}};
 const canResolve=check&&check.resolvable&&!check.problems.length&&(check.cards||[]).length>=2;
 return <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Check and resolve">
  <div className="modal ot-review">
   <h2>Check and resolve · {row.employeeName} · {row.caliberCode||row.employeeId}</h2>
   <p>{row.site} · {row.date} · {shiftWord[row.shift]||row.shift} · {row.flagLabel}</p>
   <h3>Linked duties (a day either side, base duties included)</h3>
   <table className="logbook-table"><thead><tr><th>Date</th><th>Shift</th><th>Site</th><th>Colour / reason</th><th>Saved cards</th></tr></thead>
    <tbody>{duties.map(line=><tr key={line.id} className={'mp-duty-'+line.flag}><td>{line.date}</td><td>{shiftWord[line.shift]||line.shift}</td><td>{line.site}</td><td>{line.flagLabel}</td><td>{line.books}</td></tr>)}</tbody></table>
   {!check&&!error&&<p role="status">Running the checks…</p>}
   {check&&<>
    <h3>The saved cards side by side</h3>
    <div className="ot-review-cards">{check.cards.map(card=><section key={card.id} className="ot-review-card">
     <h4>{card.bookNo}</h4>
     <p>{card.kind==='vehicle'?'VLB':card.kind==='lmv'?'LMV':'ELB'} · {card.date} · {card.shift} · {card.site}</p>
     <p>{card.door} · {card.driver} {card.caliberId&&'· '+card.caliberId}</p>
     <p>{card.timeMode==='without'?'Without trip times':`${card.trips} trip rows · ${card.firstTime||'—'} to ${card.lastTime||'—'}`}{card.jobs?` · ${card.jobs} job rows`:''}</p>
     <p>HMR {card.openingHmr??'—'} → {card.closingHmr??'—'}{card.openingKmr!=null&&<> · KMR {card.openingKmr} → {card.closingKmr}</>}</p>
     {card.corrections>0&&<p>Corrected {card.corrections} time(s) by MIS.</p>}
     <div className="modal-actions">{card.photo&&<button type="button" onClick={()=>photo(card)}>View source photo</button>}{card.kind==='vehicle'&&card.data&&<button type="button" onClick={()=>setCorrecting(card)}>Correct (MIS)</button>}</div>
    </section>)}</div>
    {check.problems.length?<div className="error" role="alert"><p><b>Cannot be marked valid until corrected:</b></p><ul>{check.problems.map((problem,i)=><li key={i}>{problem}</li>)}</ul><p>Correct the card that is wrong (Correct for a saved card, scan review for a waiting scan), or reject the repeated upload, then run the checks again.</p></div>
     :<p className="ok" role="status">No overlap or repeated paper between these cards.</p>}
    {check.resolution&&<p role="status">Resolved before by {check.resolution.resolved_by} on {String(check.resolution.resolved_at).slice(0,16).replace('T',' ')}: {check.resolution.reason} (source: {check.resolution.evidence}). If a card changed since, it must be checked again.</p>}
    {check.note&&<p role="status">{check.note}</p>}
    {canResolve&&<fieldset><legend>Verify as genuinely separate duties (MIS)</legend>
     <label>What was checked and why the duties are separate<textarea rows={2} maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)} disabled={busy}/></label>
     <label>Source checked (original papers, photos, roster)<input maxLength={1000} value={evidence} onChange={e=>setEvidence(e.target.value)} disabled={busy}/></label>
     <button type="button" onClick={resolve} disabled={busy||reason.trim().length<10||evidence.trim().length<5}>Verify as separate duties</button>
    </fieldset>}
   </>}
   {error&&<p className="error" role="alert">{error}</p>}
   <div className="modal-actions"><button type="button" onClick={()=>setRun(n=>n+1)} disabled={busy}>Run the checks again</button><button type="button" onClick={onClose} disabled={busy}>Close</button></div>
   {correcting&&<CardCorrectionDialog api={api} session={session} record={{id:correcting.id,book_no:correcting.bookNo,revision:correcting.revision,data:correcting.data}} onClose={()=>setCorrecting(null)} onSaved={()=>setRun(n=>n+1)}/>}
  </div>
 </div>;
}
