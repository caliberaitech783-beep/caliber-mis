// Saved checks of Site Sheet vs Trip Card (owner, 5 Dec 2026): the list at the top of the page and the verdict line.
// Every Check is saved by itself (server/routes/site-sheet-checks.mjs). Pressing a saved check compares its saved sheet
// with today's trip cards again and opens the same steps as a fresh Check; Delete keeps it with a reason.
import React from 'react';
import {dmy} from '../shared/attendance-sheet-check.mjs';
import {sheetTabName} from '../shared/site-sheet-days.mjs';
import {checkVerdict,decisionWords,DELETE_REASON_MIN,DECISION_REMARK_MIN} from '../shared/site-sheet-saved.mjs';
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
// Undo button beside them. Undo asks nothing and takes the decision off: the problem is undecided, so left, again.
export function DecisionButton({held,onOpen,onUndo,busy=false}){
 const main=<button type="button" className={'ssc-decide'+(held?' ssc-decide-'+held.decision:'')} title={held?decisionWords(held)+' · '+when(held.at)+' · press to change':'Write the description, then Pass or Reject'}
  onClick={event=>{event.stopPropagation();onOpen();}}>{!held?'Pass / Reject':held.decision==='pass'?'✓ Passed':'✗ Rejected'}</button>;
 if(!held||!onUndo)return main;
 return <span className="ssc-decide-set">{main}<button type="button" className="ssc-undo" disabled={busy} title={'Undo: take this '+(held.decision==='pass'?'pass':'rejection')+' off. The problem is undecided again and counts as left.'}
  onClick={event=>{event.stopPropagation();onUndo();}}>{busy?'Undoing…':'↶ Undo'}</button></span>;
}
export function DecisionDialog({about,problem,held=null,min=DECISION_REMARK_MIN,busy=false,error='',onDecide,onCancel}){
 const [text,setText]=React.useState(held?.remark||'');
 const letters=text.replace(/[^\p{L}]/gu,'').length,short=letters<min;
 return <div className="ssc-ask-back" onKeyDown={event=>{if(event.key==='Escape'&&!busy)onCancel();}}>
  <section role="dialog" aria-modal="true" aria-label="Pass or reject this problem" className="ssc-ask">
   <h3>Pass or reject this problem?</h3>
   {about&&<p><b>{about}</b></p>}
   {problem&&<p>{problem}</p>}
   {held&&<p className={'ssc-decided ssc-decided-'+held.decision}>{decisionWords(held)} · {when(held.at)}</p>}
   <label className="ssc-ask-field">Description<textarea autoFocus rows={3} maxLength={300} value={text} disabled={busy} onChange={event=>setText(event.target.value)}/></label>
   <p className="ssc-ask-hint">{short?'Write at least '+min+' letters ('+letters+' so far).':'Pass: accepted as it is, no longer counted as left. Reject: not accepted, it stays left until it is corrected or passed.'}</p>
   {error&&<p className="asc-error" role="alert">{error}</p>}
   <div className="ssc-ask-buttons">
    <button type="button" className="ssc-ask-pass" disabled={busy||short} onClick={()=>onDecide('pass',text.trim())}>{busy?'Saving…':'Pass'}</button>
    <button type="button" className="ssc-ask-danger" disabled={busy||short} onClick={()=>onDecide('reject',text.trim())}>Reject</button>
    {held&&<button type="button" className="ssc-undo" disabled={busy} onClick={()=>onDecide('','')}>↶ Undo this {held.decision==='pass'?'pass':'rejection'}</button>}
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
