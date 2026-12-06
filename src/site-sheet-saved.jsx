// Saved checks of Site Sheet vs Trip Card (owner, 5 Dec 2026): the list at the top of the page and the verdict line.
// Every Check is saved by itself (server/routes/site-sheet-checks.mjs). Pressing a saved check compares its saved sheet
// with today's trip cards again and opens the same steps as a fresh Check; Delete keeps it with a reason.
import React from 'react';
import {dmy} from '../shared/attendance-sheet-check.mjs';
import {sheetTabName} from '../shared/site-sheet-days.mjs';
import {checkVerdict,decisionWords,DELETE_REASON_MIN,DECISION_REMARK_MIN} from '../shared/site-sheet-saved.mjs';
import {CORRECTION_OTP_NAME} from '../shared/roster-correction.mjs';
import {formatDisplayDateTime} from '../shared/date-time-format.mjs';
import {sheetApi} from './attendance-sheet-run.mjs';

export const SAVED_API='/api/reports/manpower/site-sheet-checks';
const when=value=>value?formatDisplayDateTime(new Date(value)):'—';
const post=(session,path,body)=>sheetApi(SAVED_API+path,session,{method:'POST',body:JSON.stringify(body)});
export const savedChecksApi={
 list:(session,deleted)=>sheetApi(SAVED_API+(deleted?'?deleted=1':''),session).then(answer=>answer.checks||[]),
 open:(session,id)=>sheetApi(SAVED_API+'/'+encodeURIComponent(id),session).then(answer=>answer.check),
 save:(session,body)=>post(session,'',body).then(answer=>answer.check),
 checked:(session,id,counts)=>post(session,'/'+encodeURIComponent(id)+'/checked',{counts}).then(answer=>answer.check),
 sort:(session,id,key,sorted,remark)=>post(session,'/'+encodeURIComponent(id)+'/sorted',{key,sorted,remark}).then(answer=>answer.sortedLines||{}),
 decide:(session,id,body)=>post(session,'/'+encodeURIComponent(id)+'/decided',body).then(answer=>answer.decisions||{}),
 undoRequest:(session,id,body)=>post(session,'/'+encodeURIComponent(id)+'/undo/request',body).then(answer=>answer.request),
 undoVerify:(session,id,body)=>post(session,'/'+encodeURIComponent(id)+'/undo/verify',body).then(answer=>answer.decisions||{}),
 remove:(session,id,reason)=>post(session,'/'+encodeURIComponent(id)+'/delete',{reason}).then(answer=>answer.check),
};
// The verdict of a saved check from the counts kept with it; the ticks made since count as sorted.
export function savedVerdict(check){
 const counts=check.counts||{},mismatches=Number(counts.mismatches)||0,sorted=Math.min(Number(check.sorted)||0,mismatches);
 return checkVerdict({judged:0,other:0,cardsAttention:0,datesCompared:0,...counts,mismatches,sorted,open:mismatches-sorted});
}

// The verdict, said before anything else of a result.
export function VerdictLine({verdict,saved}){
 // Owner, 6 Dec 2026: nothing left (ok, done) is green, bold and double the size (.ssc-verdict-ok / -done strong).
 return <p className={'ssc-verdict ssc-verdict-'+verdict.tone} role="status"><strong>{verdict.text}</strong>
  {saved&&<span>Saved check no. {saved.id} · saved {when(saved.at)} by {saved.by}{saved.checkedAt&&saved.checkedAt!==saved.at?' · compared again '+when(saved.checkedAt):''}</span>}</p>;
}

// Owner, 6 Dec 2026: a problem (a trip card that needs attention, an other correction) is pressed, a description is
// written, and it is passed or rejected. Pass: no longer left. Reject: it stays left until corrected or passed.
// Owner, 6 Dec 2026 ("give a undo button in approve and reject both"): a passed and a rejected problem each carry an
// Undo button beside them. Then: "make sure undo is done with otp to mohit chadda id": Undo opens the OTP window
// (UndoOtpDialog); nothing is undone until the OTP of Mohit / Manish Chadda is entered. A decided problem is not decided
// again without that Undo, so pressing Passed or Rejected opens the same window.
export function DecisionButton({held,onOpen,onUndo}){
 const main=<button type="button" className={'ssc-decide'+(held?' ssc-decide-'+held.decision:'')} title={held?decisionWords(held)+' · '+when(held.at)+' · it is changed only by Undo, with the OTP of '+CORRECTION_OTP_NAME:'Write the description, then Pass or Reject'}
  onClick={event=>{event.stopPropagation();onOpen();}}>{!held?'Pass / Reject':held.decision==='pass'?'✓ Passed':'✗ Rejected'}</button>;
 if(!held||!onUndo)return main;
 return <span className="ssc-decide-set">{main}<button type="button" className="ssc-undo" title={'Undo this '+(held.decision==='pass'?'pass':'rejection')+' with the OTP of '+CORRECTION_OTP_NAME+'. The problem is then undecided again and counts as left.'}
  onClick={event=>{event.stopPropagation();onUndo();}}>↶ Undo (OTP)</button></span>;
}
// Only an undecided problem is passed or rejected here; a decided one goes through UndoOtpDialog first.
export function DecisionDialog({about,problem,min=DECISION_REMARK_MIN,busy=false,error='',onDecide,onCancel}){
 const [text,setText]=React.useState('');
 const letters=text.replace(/[^\p{L}]/gu,'').length,short=letters<min;
 return <div className="ssc-ask-back" onKeyDown={event=>{if(event.key==='Escape'&&!busy)onCancel();}}>
  <section role="dialog" aria-modal="true" aria-label="Pass or reject this problem" className="ssc-ask">
   <h3>Pass or reject this problem?</h3>
   {about&&<p><b>{about}</b></p>}
   {problem&&<p>{problem}</p>}
   <label className="ssc-ask-field">Description<textarea autoFocus rows={3} maxLength={300} value={text} disabled={busy} onChange={event=>setText(event.target.value)}/></label>
   <p className="ssc-ask-hint">{short?'Write at least '+min+' letters ('+letters+' so far).':'Pass: accepted as it is, no longer counted as left. Reject: not accepted, it stays left until it is corrected. Either is undone only with the OTP of '+CORRECTION_OTP_NAME+'.'}</p>
   {error&&<p className="asc-error" role="alert">{error}</p>}
   <div className="ssc-ask-buttons">
    <button type="button" className="ssc-ask-pass" disabled={busy||short} onClick={()=>onDecide('pass',text.trim())}>{busy?'Saving…':'Pass'}</button>
    <button type="button" className="ssc-ask-danger" disabled={busy||short} onClick={()=>onDecide('reject',text.trim())}>Reject</button>
    <button type="button" className="ssc-ask-cancel" disabled={busy} onClick={onCancel}>Cancel</button>
   </div>
  </section>
 </div>;
}
// Undo with the OTP (owner, 6 Dec 2026). First the decision as it stands and "Send OTP"; then the six digits. The OTP
// goes to Mohit Chadda and Manish Chadda (the critical OTP); nothing changes until it is entered here.
// sent: an OTP already asked (the window drawn in its second step); counts(): the counts without this decision, for the list.
export function UndoOtpDialog({session,checkId,itemKey,about,held,counts=()=>null,sent:first=null,onDone,onCancel}){
 const [reason,setReason]=React.useState(''),[sent,setSent]=React.useState(first),[otp,setOtp]=React.useState(''),[busy,setBusy]=React.useState(false),[error,setError]=React.useState('');
 const word=held?.decision==='pass'?'pass':'rejection';
 const run=async work=>{setBusy(true);setError('');try{await work();}catch(failed){setError(failed.message);}setBusy(false);};
 const ask=()=>run(async()=>{setOtp('');setSent(await savedChecksApi.undoRequest(session,checkId,{key:itemKey,about,reason:reason.trim()}));});
 const verify=()=>run(async()=>{onDone(await savedChecksApi.undoVerify(session,checkId,{request:sent.id,otp:otp.trim(),counts:counts()}));});
 return <div className="ssc-ask-back" onKeyDown={event=>{if(event.key==='Escape'&&!busy)onCancel();}}>
  <section role="dialog" aria-modal="true" aria-label={'Undo this '+word+' with the OTP'} className="ssc-ask">
   <h3>Undo this {word}?</h3>
   {about&&<p><b>{about}</b></p>}
   {held&&<p className={'ssc-decided ssc-decided-'+held.decision}>{decisionWords(held)} · {when(held.at)}</p>}
   {!sent?<>
    <p>Undo needs the OTP of <b>{CORRECTION_OTP_NAME}</b>. After it the problem is undecided again and counts as left; it can then be passed or rejected afresh.</p>
    <label className="ssc-ask-field">Why is it undone? (optional)<textarea autoFocus rows={2} maxLength={300} value={reason} disabled={busy} onChange={event=>setReason(event.target.value)}/></label>
   </>:<>
    <p role="status">The OTP was sent to <b>{sent.sentTo}</b>. It is valid {sent.minutes} minutes. Nothing changes until it is entered here.</p>
    <label className="ssc-ask-field">OTP (6 digits)<input autoFocus inputMode="numeric" maxLength={6} value={otp} disabled={busy} onChange={event=>setOtp(event.target.value.replace(/\D/g,''))} onKeyDown={event=>{if(event.key==='Enter'&&otp.length===6&&!busy)verify();}}/></label>
   </>}
   {error&&<p className="asc-error" role="alert">{error}</p>}
   <div className="ssc-ask-buttons">
    {!sent?<button type="button" className="ssc-saved-open" disabled={busy} onClick={ask}>{busy?'Sending…':'Send OTP to '+CORRECTION_OTP_NAME}</button>
     :<><button type="button" className="ssc-saved-open" disabled={busy||otp.length!==6} onClick={verify}>{busy?'Undoing…':'Enter OTP and undo this '+word}</button>
      <button type="button" className="ssc-ask-cancel" disabled={busy} onClick={ask}>Send a new OTP</button></>}
    <button type="button" className="ssc-ask-cancel" disabled={busy} onClick={onCancel}>Cancel</button>
   </div>
  </section>
 </div>;
}

// The reason of a Delete and the remark of a Sorted tick are asked in the page's own window, not the browser's prompt.
export function ReasonDialog({title,about,label,min=0,confirmLabel,danger=false,busy=false,error='',onConfirm,onCancel}){
 const [text,setText]=React.useState('');
 const letters=text.replace(/[^\p{L}]/gu,'').length,short=letters<min;
 return <div className="ssc-ask-back" onKeyDown={event=>{if(event.key==='Escape'&&!busy)onCancel();}}>
  <section role="dialog" aria-modal="true" aria-label={title} className="ssc-ask">
   <h3>{title}</h3>
   {about&&<p>{about}</p>}
   <label className="ssc-ask-field">{label}<textarea autoFocus rows={3} maxLength={200} value={text} disabled={busy} onChange={event=>setText(event.target.value)}/></label>
   {min>0&&<p className="ssc-ask-hint">{short?'Write at least '+min+' letters ('+letters+' so far).':'This is kept with the check.'}</p>}
   {error&&<p className="asc-error" role="alert">{error}</p>}
   <div className="ssc-ask-buttons">
    <button type="button" className={danger?'ssc-ask-danger':'ssc-saved-open'} disabled={busy||short} onClick={()=>onConfirm(text.trim())}>{busy?'Saving…':confirmLabel}</button>
    <button type="button" className="ssc-ask-cancel" disabled={busy} onClick={onCancel}>Cancel</button>
   </div>
  </section>
 </div>;
}

export function SavedChecks({ReportSection,saved,openId,busy,onOpen,onDelete,onShowDeleted}){
 const rows=(saved.list||[]).map(check=>{const verdict=savedVerdict(check);return {...check,savedAt:when(check.at),book:sheetTabName(check.logBook),period:dmy(check.from)+' to '+dmy(check.to),
  resultText:check.deleted?'Deleted by '+check.deleted.by+' · '+when(check.deleted.at)+' · '+check.deleted.reason:verdict.text,tone:check.deleted?'gone':verdict.tone,comparedAt:when(check.checkedAt)};});
 const stop=(event,run)=>{event.stopPropagation();run();};
 const text=key=>r=>r[key]||'—';
 const columns=[{key:'savedAt',label:'Saved on',value:text('savedAt')},{key:'site',label:'Site',value:text('site')},{key:'book',label:'Log book',value:text('book')},
  {key:'period',label:'From date to date',value:text('period')},{key:'fileName',label:'File',value:text('fileName')},{key:'people',label:'Employees',value:r=>r.people},
  {key:'resultText',label:'Result',value:text('resultText'),render:r=><span className={'ssc-saved-result ssc-verdict-'+r.tone}>{r.resultText}</span>},
  {key:'by',label:'Run by',value:text('by')},{key:'comparedAt',label:'Last compared',value:text('comparedAt')},
  {key:'open',label:'Open',value:()=>'',render:r=>r.deleted?'':<button type="button" className="ssc-saved-open" disabled={Boolean(busy)} aria-pressed={openId===r.id} onClick={event=>stop(event,()=>onOpen(r))}>{busy===r.id?'Comparing…':openId===r.id?'Compare again':'Open'}</button>},
  {key:'remove',label:'Delete',value:()=>'',render:r=>r.canDelete?<button type="button" className="ssc-saved-delete" disabled={Boolean(busy)} onClick={event=>stop(event,()=>onDelete(r))}>Delete</button>:''}];
 // The tick and the error go in `controls`, above the table. The app's ReportSection draws its children IN PLACE OF its
 // table (Step 2's date by shift grid does that on purpose): as children they hid the whole list, so no saved check
 // could be seen or opened (found on the live page, 5 Dec 2026, with 8 checks saved). Never give this section children.
 const controls=<><label className="ssc-saved-toggle"><input type="checkbox" checked={Boolean(saved.showDeleted)} onChange={event=>onShowDeleted(event.target.checked)}/> Show deleted</label>
  {saved.error&&<p className="asc-error" role="alert">{saved.error}</p>}</>;
 return <section className="ssc-saved" aria-label="Saved checks">
  <ReportSection title="Saved checks · Site Sheet vs Trip Card" category="site-sheet-trip-card-saved" description={'Every Check is saved here with its site, log book, dates, time and result. Press Open to compare the saved sheet with today\'s trip cards and see the differences step by step; tick a line Sorted once it is corrected. Delete keeps the check under Show deleted with the reason (at least '+DELETE_REASON_MIN+' letters).'}
   rows={rows} columns={columns} rowKey={r=>r.id} rowClassName={r=>(r.deleted?'ssc-saved-gone':'')+(openId===r.id?' report-row-picked':'')} recordDateFilter={false} emptyMessage={saved.list?'No check is saved yet. Run a Check below: it is saved by itself.':'Reading the saved checks…'}
   controls={controls}/>
 </section>;
}
