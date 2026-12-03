import React,{useEffect,useState} from 'react';
import {StepBackButton,StepHeadingBack} from './step-back.jsx';
import {SavedLogBookDetails} from './saved-log-books.jsx';
import LogBookForm from './log-book-form.jsx';
import PulseTripVerification from './pulse-trip-verification.jsx';
import ElbTripCards from './elb-trip-cards.jsx';
import {loadSourceScanPages,revokeSourceScanPages} from './source-scan-pages.mjs';

// `step`: on VLB Reports and ELB Reports the card is the last step of the report (Step 5), so its heading carries the
// step number and Back to the step before (owner, 3 Dec 2026); the button that closes the card then says so.
export default function VlbBatchCardDetails({session,batch,record,ReportSection,canEdit,onChanged,onClose,kind="vehicle",step=0}){
 const [image,setImage]=useState(''),[error,setError]=useState(''),[editing,setEditing]=useState(false),[pages,setPages]=useState([]);
 const vehicle=kind==="vehicle",label=vehicle?"VLB":"ELB";
 const current=(vehicle?batch.records:batch.elbRecords||[]).find(row=>String(row.id)===String(record.id));
 useEffect(()=>{const node=document.getElementById('vlb-selected-card-details');node?.scrollIntoView({block:'start'});node?.focus({preventScroll:true});},[current?.id,record.viewKey]);
 useEffect(()=>{
  setImage('');setError('');setPages([]);if(!current?.data?.scanCardId)return;
  // Every original page, page 1 first (owner's brief, 1 Dec 2026, error 2).
  const controller=new AbortController();let loaded=[];
  (async()=>{try{const result=await loadSourceScanPages({kind,id:current.id,token:session.token,signal:controller.signal});if(controller.signal.aborted){revokeSourceScanPages(result);return;}loaded=result;setImage(result.find(page=>page.url)?.url||'');setPages(result)}catch(e){if(!controller.signal.aborted)setError(e.message)}})();
  return()=>{controller.abort();revokeSourceScanPages(loaded)};
 },[kind,current?.id,current?.data?.scanCardId,session.token]);
 if(!current)return null;
 return <section id="vlb-selected-card-details" className="logbook-section vlb-selected-card-details" data-step-no={step||undefined} tabIndex={-1} aria-label={'Saved '+label+' '+current.book_no}><h2>{step?'Step '+step+' · ':''}Batch {batch.name} · {current.book_no}</h2>
  {step>1&&<StepHeadingBack step={step}/>}
  {onClose&&<StepBackButton onBack={onClose} label={step?'Close this '+label+' card':'Back to batch report'}/>}
  {canEdit&&<button type="button" onClick={()=>setEditing(value=>!value)}>{editing?'Back to saved details':'Edit this '+label}</button>}
  {editing&&canEdit?<LogBookForm key={current.id} kind={kind} session={session} vlbBatch={batch} initialRecord={current} onExit={()=>setEditing(false)} onSaved={()=>{setEditing(false);onChanged?.()}}/>:<><SavedLogBookDetails record={current} kind={kind} imageUrl={image} imageError={error} scanPages={pages} ReportSection={ReportSection} relatedTripCards={!vehicle&&<ElbTripCards key={current.id} batch={batch} equipment={current} token={session.token}/>}/>{vehicle&&<PulseTripVerification session={session} logbookId={current.id}/>}</>}
 </section>;
}
