// The list of reasons for a reading that does not continue from the previous card (shared/meter-gap.mjs; owner,
// 7 Dec 2026, Sl. No. 12: "5 to 10 types of reasons, which my team will give to you"). Everyone reads it; an MIS
// administrator changes it here, one reason on a line. "Other" (with a remark) is always offered and is not typed.
import React,{useEffect,useState} from 'react';
import {forgetGapReasons} from './previous-readings.jsx';

export default function MeterGapReasonsEditor({session}){
 const [list,setList]=useState(null),[draft,setDraft]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const call=async(method,body)=>{const response=await fetch('/api/log-book-meter-gap-reasons',{method,cache:'no-store',headers:{Authorization:'Bearer '+session.token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});const data=await response.json().catch(()=>({}));if(!response.ok)throw Error(data.error||'Could not read the list of reasons.');return data;};
 const take=data=>{setList(data);setDraft((data.reasons||[]).join('\n'));};
 useEffect(()=>{let live=true;call('GET').then(data=>{if(live)take(data);}).catch(e=>{if(live)setError(e.message);});return()=>{live=false};},[session.token]);
 if(!list)return error?<p role="alert" className="production-error">{error}</p>:null;
 const typed=draft.split('\n').map(line=>line.trim()).filter(Boolean),changed=typed.join('\n')!==(list.reasons||[]).join('\n');
 const save=async()=>{setBusy(true);setError('');setNotice('');try{take(await call('PUT',{reasons:typed}));forgetGapReasons();setNotice('Saved. The entry screens offer this list from now on.');}catch(e){setError(e.message);}finally{setBusy(false);}};
 return <section className="meter-gap-reasons" aria-label="Reasons for a difference from the previous card">
  <h2>Reasons for a difference from the previous card</h2>
  <p>When a card's opening HMR or KMR does not continue from the machine's previous card, the user chooses one of these reasons to save it, up to {list.limit?.hours} hours or {list.limit?.km} km (VLB above that: meter fault approval). "{list.other}" with a written remark is always offered.</p>
  {list.canEdit?<>
   <label>One reason on a line (at most {list.max})<textarea rows={Math.max(6,typed.length+1)} value={draft} disabled={busy} onChange={event=>{setDraft(event.target.value);setNotice('');}}/></label>
   <p><button type="button" disabled={busy||!changed||!typed.length} onClick={save}>{busy?'Saving…':'Save the list'}</button></p>
  </>:<ol>{(list.reasons||[]).map(reason=><li key={reason}>{reason}</li>)}</ol>}
  {!list.canEdit&&<p>An MIS administrator changes this list.</p>}
  {error&&<p role="alert" className="production-error">{error}</p>}{notice&&<p role="status">{notice}</p>}
 </section>;
}
