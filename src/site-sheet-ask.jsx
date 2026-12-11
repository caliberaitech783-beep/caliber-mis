// Site Sheet vs Trip Card: Ask Claude about the saved check on screen (owner, 6 Dec 2026: "type the problem and it
// suggests the mismatch and sets it right away"; "give me both options": this box beside the quick corrections of the
// summary lists). Rules: shared/site-sheet-ask.mjs.
// Claude only suggests: the answer, a list, and at most one proposal. A proposal is a button; pressing it runs what the
// lists of the page already run (Pulse-II correct / Sheet correct, Give the ID with the OTP, Make Present / Absent with
// the OTP). The list is drawn under the box as a section of its own, so it sorts, prints and goes to Excel as any list.
import React from 'react';
import {ASK_QUESTION_MAX,askCutWords,askDigest,askProposal,askQuestionIssue} from '../shared/site-sheet-ask.mjs';
import {GIVE_ID_OTP_NAME} from '../shared/site-sheet-fix.mjs';
import {CORRECTION_OTP_NAME} from '../shared/roster-correction.mjs';
import {sheetApi} from './attendance-sheet-run.mjs';
import {SAVED_API} from './site-sheet-saved.jsx';

const many=(n,one,more=one+'s')=>n+' '+(n===1?one:more);
export const askApi=(session,id,body)=>sheetApi(SAVED_API+'/'+encodeURIComponent(id)+'/ask',session,{method:'POST',body:JSON.stringify(body)}).then(answer=>answer.answer);
export const ASK_EXAMPLES=['Who has sheet P and no trip card on more than 3 days?','Which names differ only in spelling? Suggest the correction.','Who is the line with no EMP. ID?','Is din ka mismatch kyon hai? (write the date)'];

// The proposal as buttons. onOpen(key), onFix(items): Promise, onLines(to, lines), onGiveId(line).
function Proposal({proposal,busy,run,onOpen,onFix,onLines,onGiveId}){
 if(proposal.type==='open')return <><strong>Claude suggests opening this list</strong>
  <button type="button" className="ssc-saved-open" onClick={()=>onOpen(proposal.key)}>Open {proposal.label}</button></>;
 if(proposal.type==='give-id')return <><strong>Row {proposal.line.row}{proposal.line.name?' · '+proposal.line.name:''} has no EMP. ID</strong>
  <button type="button" className="ssc-saved-open" onClick={()=>onGiveId(proposal.line)}>Give the ID (OTP of {GIVE_ID_OTP_NAME})</button></>;
 if(proposal.type==='lines'){
  const present=proposal.make==='P';
  return <><strong>Claude suggests {present?'Make Present':'Make Absent'} for {many(proposal.lines.length,'line')}</strong>
   <button type="button" className={present?'ssc-change-p':'ssc-change-a'} onClick={()=>onLines(proposal.make,proposal.lines)}>{present?'Make Present (A → P)':'Make Absent (P → A)'} · {proposal.lines.length} · OTP</button>
   <span className="ssc-ask-hint">{proposal.lines.slice(0,8).map(line=>[line.id,line.name||line.pulseName,line.date.slice(8,10)+'-'+line.date.slice(5,7)].filter(Boolean).join(' ')).join(' · ')}{proposal.lines.length>8?' and '+(proposal.lines.length-8)+' more':''}.
    {proposal.over?' Claude named '+proposal.over+' more: one OTP takes '+proposal.lines.length+' lines, ask again for the rest.':''} This changes attendance and pay. The window that opens lists every line; nothing changes until the OTP of {CORRECTION_OTP_NAME} is entered.</span></>;
 }
 const {items}=proposal,open=items.filter(item=>!item.waiting),pulse=<button key="pulse" type="button" className="ssc-change-p" disabled={busy} onClick={()=>run(()=>onFix(items.map(item=>({kind:'name',row:item.row,name:item.pulseName}))))}>Pulse-II correct · {items.length}{proposal.side==='pulse'?' (suggested)':''}</button>,
  sheet=<button key="sheet" type="button" className="ssc-sum-sheet" disabled={busy||!open.length} onClick={()=>run(()=>onFix(open.map(item=>({kind:'hr',row:item.row,now:item.pulseName}))))}>Sheet correct · {open.length}{proposal.side==='sheet'?' (suggested)':''}</button>;
 return <><strong>Claude suggests correcting {many(items.length,'name')}</strong>
  {proposal.side==='sheet'?[sheet,pulse]:[pulse,sheet]}
  <table className="ssc-askbox-names"><thead><tr><th scope="col">Row</th><th scope="col">EMP. ID</th><th scope="col">Name in sheet</th><th scope="col">Name in Pulse-II</th></tr></thead>
   <tbody>{items.map(item=><tr key={item.row}><td>{item.row}</td><td>{item.id}</td><td>{item.name}</td><td>{item.pulseName}</td></tr>)}</tbody></table>
  <span className="ssc-ask-hint">Pulse-II correct: this saved check reads the sheet with the name Pulse-II has. Sheet correct: the name is listed for HR to correct in HR Pulse. Neither changes attendance; both can be taken back under "Corrections made from the summary".</span></>;
}

export function AskBox({ReportSection,session,checkId,view,name,sumLines,fixes={},decisions={},sortedLines={},ask=askApi,onOpen,onFix,onLines,onGiveId}){
 const [question,setQuestion]=React.useState(''),[busy,setBusy]=React.useState(false),[error,setError]=React.useState(''),[reply,setReply]=React.useState(null),[working,setWorking]=React.useState(false),[done,setDone]=React.useState('');
 const issue=askQuestionIssue(question);
 const send=async()=>{
  if(issue||busy)return;
  const digest=askDigest(view,{name,sumLines,fixes,decisions,sortedLines}),asked=question.trim();
  setBusy(true);setError('');setDone('');
  try{setReply({asked,digest,answer:await ask(session,checkId,{question:asked,digest:digest.text})});}
  catch(failed){setError(failed.message);}
  setBusy(false);
 };
 // A proposal is checked against the check as it is now: a line corrected meanwhile drops out of it.
 const proposal=reply?askProposal(reply.answer.action,{view,digest:reply.digest,sumLines,fixes}):null;
 const run=async work=>{setWorking(true);setError('');try{await work();setDone('Done. The correction is kept with the saved check.');}catch(failed){setError(failed.message);}setWorking(false);};
 const list=reply?.answer.list,rows=list?.rows.length?list.rows.map((cells,index)=>({key:'ask-'+index,...Object.fromEntries(cells.map((value,at)=>['c'+at,value]))})):null;
 return <>
  <section className="ssc-askbox" aria-label="Ask Claude about this check">
   <h2>Ask Claude about this check</h2>
   <div className="ssc-askbox-row">
    <textarea rows={2} maxLength={ASK_QUESTION_MAX} value={question} disabled={busy} aria-label="Your question about this check" placeholder="Type the problem in English or Hindi, then press Ask. Example: who has sheet P and no trip card on more than 3 days?"
     onChange={event=>setQuestion(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();send();}}}/>
    <button type="button" className="ssc-saved-open" disabled={busy||Boolean(issue)} onClick={send}>{busy?'Claude is reading…':'Ask'}</button>
   </div>
   <div className="ssc-askbox-examples" role="group" aria-label="Example questions">{ASK_EXAMPLES.map(example=><button key={example} type="button" disabled={busy} onClick={()=>setQuestion(example)}>{example}</button>)}</div>
   <p className="ssc-ask-hint">Claude only suggests: nothing changes until you press a button, and attendance still needs the OTP. The names, EMP. IDs and marks of this check are sent to Claude (Anthropic) to answer; no salary figure is sent. An answer takes up to half a minute.</p>
   {busy&&<p className="asc-note" role="status">Claude is reading this check…</p>}
   {error&&<p className="asc-error" role="alert">{error}</p>}
   {reply&&<div className="ssc-askbox-answer" role="status">
    <b>{reply.asked}</b>
    {reply.answer.answer.split(/\n+/).filter(Boolean).map((line,index)=><p key={index}>{line}</p>)}
    {askCutWords(reply.digest.cut)&&<p className="ssc-ask-hint">{askCutWords(reply.digest.cut)}</p>}
    {rows&&<p className="ssc-ask-hint">{many(rows.length,'line')} listed under this box: "{list.title||'Answer'}".</p>}
   </div>}
   {proposal&&<div className="ssc-change-bar" role="group" aria-label="What Claude suggests">
    <Proposal proposal={proposal} busy={working} run={run} onOpen={onOpen} onFix={onFix} onLines={onLines} onGiveId={onGiveId}/>
   </div>}
   {done&&<p className="asc-note" role="status">{done}</p>}
  </section>
  {rows&&<ReportSection key={'ssc-askbox-list-'+reply.asked} title={'Ask Claude · '+(list.title||'Answer')+' · '+rows.length} category="site-sheet-trip-card-ask"
   description={'Listed by Claude for: "'+reply.asked+'". Check a line against the steps below before acting on it.'}
   rows={rows} columns={list.columns.map((label,at)=>({key:'c'+at,label:label||'Column '+(at+1),value:r=>r['c'+at]===''||r['c'+at]===undefined?'—':r['c'+at]}))} rowKey={r=>r.key} recordDateFilter={false}/>}
 </>;
}
