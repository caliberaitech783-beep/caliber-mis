import React,{useEffect,useMemo,useState} from 'react';
import {CORRECTION_OTP_LOGINS} from '../shared/roster-correction.mjs';
import {SortableHeader,sortRows,nextSort} from './sortable-table.jsx';
// Send a PDF on the MIS bot (owner, 5 Dec 2026: "send a pdf to all on telegram what is made and how it will operate in
// detail"). Only Mohit Chadda and Manish Chadda see it; the server checks the same two logins
// (server/routes/telegram-send-pdf.mjs). Everyone who has connected Telegram is listed with their Masters › Attendance
// Approval levels, so a whole level can be picked in one tap.
export const canSendPdfOnTelegram=session=>CORRECTION_OTP_LOGINS.includes(String(session?.login||'').trim().toLowerCase());
export const LEVEL_NAMES={1:'Site HR',2:'Office HR',3:'RHR',4:'Director / owner'};
export const levelText=person=>(person.levels||[]).map(level=>`L${level} ${LEVEL_NAMES[level]||''}`.trim()).join(', ')||'—';
export const sendPersonValue=(person,key)=>key==='levels'?((person.levels||[])[0]||9):key==='sites'?(person.sites||[]).join(', '):key==='name'?(person.name||person.login):person[key];
const sizeText=bytes=>bytes>=1048576?(bytes/1048576).toFixed(1)+' MB':Math.max(1,Math.round(bytes/1024))+' KB';
const readBase64=file=>new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]||'');reader.onerror=()=>reject(Error('Could not read the PDF. Attach it again.'));reader.readAsDataURL(file);});
const plural=(count,one,many)=>`${count} ${count===1?one:many}`;

export default function SendPdfOnTelegram({session}){
 const [data,setData]=useState(null),[picked,setPicked]=useState(()=>new Set()),[file,setFile]=useState(null),[caption,setCaption]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [sort,setSort]=useState({key:'',direction:'asc'});
 const changeSort=key=>setSort(current=>nextSort(current,key));
 const call=async(path,body)=>{const response=await fetch('/api/telegram-pdf/'+path,{method:body?'POST':'GET',cache:'no-store',headers:{Authorization:'Bearer '+session.token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});const result=await response.json().catch(()=>({}));if(!response.ok)throw Error(result.error||'The PDF could not be sent.');return result;};
 const load=()=>call('people').then(setData).catch(e=>setError(e.message));
 useEffect(()=>{void load();},[session.token]);
 const people=data?.people||[],limits=data?.limits||{maxBytes:5242880,captionMax:900};
 const shown=useMemo(()=>sortRows(people,sort,sendPersonValue,false),[people,sort]);
 const pick=logins=>setPicked(new Set(logins));
 const toggle=login=>setPicked(current=>{const next=new Set(current);if(next.has(login))next.delete(login);else next.add(login);return next;});
 const atLevel=level=>people.filter(person=>(person.levels||[]).includes(level)).map(person=>person.login);
 const choose=event=>{const chosen=event.target.files?.[0]||null;setError('');setNotice('');
  if(chosen&&!/\.pdf$/i.test(chosen.name)&&chosen.type!=='application/pdf'){setFile(null);event.target.value='';setError('Attach a PDF file.');return;}
  if(chosen&&chosen.size>limits.maxBytes){setFile(null);event.target.value='';setError(`The PDF is ${sizeText(chosen.size)}; at most ${sizeText(limits.maxBytes)} can be sent.`);return;}
  setFile(chosen);};
 const send=async()=>{
  if(!file)return setError('Attach a PDF file.');
  if(!picked.size)return setError('Pick at least one person.');
  if(!window.confirm(`Send "${file.name}" to ${plural(picked.size,'person','people')} on Telegram?`))return;
  setBusy(true);setError('');setNotice('');
  try{
   const result=await call('send',{fileName:file.name,caption,logins:[...picked],pdf:await readBase64(file)});
   setNotice(`"${result.fileName}" sent on Telegram to ${plural(result.sentTo.length,'person','people')}.`+(result.notLinked.length?` Not connected to Telegram: ${result.notLinked.join(', ')}.`:'')+(result.notSent?.length?` Not sent: ${result.notSent.join(', ')}.`:''));
  }catch(e){setError(e.message)}finally{setBusy(false)}
 };
 return <section className="telegram-send-pdf"><h2>Send a PDF on Telegram</h2>
  <p>Attach a PDF, write a short message and pick people. Each person gets the PDF from the MIS bot. Only Mohit Chadda and Manish Chadda can send.</p>
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  {!data?(!error&&<p role="status">Loading the people who have connected Telegram…</p>):<>
   <form onSubmit={event=>{event.preventDefault();void send();}} autoComplete="off">
    <label>PDF file (at most {sizeText(limits.maxBytes)})<input type="file" accept="application/pdf,.pdf" onChange={choose} disabled={busy}/></label>
    {file&&<p>Attached: {file.name} · {sizeText(file.size)}</p>}
    <label>Message shown with the PDF ({caption.length} of {limits.captionMax} letters; blank = the file name)<textarea rows={4} maxLength={limits.captionMax} value={caption} onChange={e=>setCaption(e.target.value)} disabled={busy}/></label>
    <div className="mis-admin-actions">
     <button type="button" disabled={busy} onClick={()=>pick(people.map(person=>person.login))}>All ({people.length})</button>
     {[1,2,3,4].map(level=><button key={level} type="button" disabled={busy||!atLevel(level).length} onClick={()=>pick([...new Set([...picked,...atLevel(level)])])}>Add L{level} {LEVEL_NAMES[level]} ({atLevel(level).length})</button>)}
     <button type="button" disabled={busy||!picked.size} onClick={()=>pick([])}>Clear</button>
    </div>
    <div className="mis-admin-actions"><button type="submit" disabled={busy||!file||!picked.size}>{busy?'Sending…':`Send to ${plural(picked.size,'person','people')}`}</button></div>
   </form>
   <div className="logbook-table-wrap"><table className="logbook-table telegram-send-pdf-people" aria-label="People who have connected Telegram"><thead><tr><th>Send</th>
    <SortableHeader label="Name" sortKey="name" sort={sort} onSort={changeSort} filterIcon={false}/><SortableHeader label="Login" sortKey="login" sort={sort} onSort={changeSort} filterIcon={false}/>
    <SortableHeader label="Approval level" sortKey="levels" sort={sort} onSort={changeSort} filterIcon={false}/><SortableHeader label="Sites" sortKey="sites" sort={sort} onSort={changeSort} filterIcon={false}/></tr></thead>
    <tbody>{shown.map(person=><tr key={person.login}><td><input type="checkbox" aria-label={'Send to '+(person.name||person.login)} checked={picked.has(person.login)} onChange={()=>toggle(person.login)} disabled={busy}/></td>
     <td>{person.name||'—'}</td><td>{person.login}</td><td>{levelText(person)}</td><td>{(person.sites||[]).join(', ')||'—'}</td></tr>)}</tbody></table></div>
  </>}
 </section>;
}
