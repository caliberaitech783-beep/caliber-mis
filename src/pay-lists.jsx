// The No-PH list and the Mess exemption list of a site (owner, 4 Dec 2026; rule: shared/pay-lists.mjs; routes:
// server/routes/pay-lists.mjs). An Excel of Employee ID and Name is the site's whole list; the screen shows who it adds and
// who it removes, and nothing changes until the OTP is entered (both lists: Mohit Chadda and Manish Chadda, either; 5 Dec 2026).
// One person is taken off a list with the Delete button beside their row (7 Dec 2026): it is the same change as an
// Excel of the whole list without them, so it asks for the same OTP and nothing moves until that OTP is entered.
// Every change sanctioned with the OTP has its PDF: sent on Telegram to Mohit and Manish Chadda, Rohit Karade and the site's
// Site HR, Office HR and RHR (shared/sanction-results.mjs), and here under "Sanctioned changes" with a "Send result" button
// for Mohit / Manish Chadda (owner, 5 Dec 2026).
import {idLabel} from '../shared/trial-id.mjs';
import React,{useEffect,useState} from 'react';
import {downloadBlob} from './download-history.mjs';
import {payListMoneyWords,PAY_LIST_MONEY_NOTE} from '../shared/decision-money.mjs';
import {PAY_LISTS,PAY_LIST_KINDS,PAY_LIST_HEADINGS,PAY_LIST_OTP_MINUTES,readPayListSheet,payListChange} from '../shared/pay-lists.mjs';

const stamp=value=>value?new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'';
const people=count=>`${count} ${count===1?'person':'people'}`;

export default function PayLists({ask,askFile,sites=[],site:openSite=''}){
 const [site,setSite]=useState(openSite&&sites.includes(openSite)?openSite:sites.length===1?sites[0]:''),[kind,setKind]=useState(PAY_LIST_KINDS[0]);
 const [data,setData]=useState(null),[sheet,setSheet]=useState(null),[otps,setOtps]=useState({}),[busy,setBusy]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const load=async where=>{setData(null);if(!where)return;setData(await ask('/api/final-roster/pay-lists?site='+encodeURIComponent(where)));};
 useEffect(()=>{let live=true;setSheet(null);setError('');setNotice('');
  if(site)ask('/api/final-roster/pay-lists?site='+encodeURIComponent(site)).then(answer=>{if(live)setData(answer);}).catch(e=>{if(live)setError(e.message);});else setData(null);
  return()=>{live=false;};},[site]);
 useEffect(()=>{setSheet(null);},[kind]);
 const run=async(what,work)=>{setBusy(what);setError('');setNotice('');try{await work();}catch(e){setError(e.message);}finally{setBusy('');}};
 const list=PAY_LISTS[kind],now=data?.lists?.[kind]||[],waiting=(data?.waiting||[]).filter(w=>w.kind===kind);
 const readFile=event=>{
  const file=event.target.files?.[0];event.target.value='';if(!file)return;
  void run('read',async()=>{
   const {default:readXlsxFile}=await import('read-excel-file');
   const result=readPayListSheet(await readXlsxFile(file));
   if(!result.found)throw new Error(`No heading row was found. The first row must have: ${PAY_LIST_HEADINGS.join(' · ')}.`);
   setSheet({...result,file:file.name,change:payListChange(now,result.people)});
  });
 };
 const send=()=>run('send',async()=>{
  const response=await ask('/api/final-roster/pay-lists',{method:'POST',body:JSON.stringify({kind,site,people:sheet.people.map(p=>({number:p.number}))})});
  setSheet(null);setNotice(`OTP sent to ${(response.waiting.sentTo||[]).join(', ')||list.otpName}. The list changes only after the OTP is entered below.`);await load(site);
 });
 const verify=w=>run('verify',async()=>{
  const answer=await ask('/api/final-roster/pay-lists/verify',{method:'POST',body:JSON.stringify({id:w.id,otp:otps[w.id]||''})});
  setNotice(`${answer.label} of ${answer.site}: ${people(answer.total)} now (${answer.added} added, ${answer.removed} removed). ${answer.pdfSentTo?.length?`Its result PDF went on Telegram to ${people(answer.pdfSentTo.length)}.`:'Its PDF is under Sanctioned changes below.'}`);await load(site);
 });
 // Send the OTP again: the request stays with its new valid-till time; the earlier OTP stops working.
 const resend=w=>run('resend',async()=>{
  const answer=await ask('/api/final-roster/pay-lists/resend',{method:'POST',body:JSON.stringify({id:w.id})});
  setOtps(o=>({...o,[w.id]:''}));setData(now=>now?{...now,waiting:(now.waiting||[]).map(x=>x.id===w.id?answer.waiting:x)}:now);
  setNotice(`A new OTP was sent to ${(answer.waiting.sentTo||[]).join(', ')||list.otpName}. The earlier OTP no longer works. Enter the new one.`);
 });
 // The Delete button of one row: the same change as an Excel of the whole list without that person, so the same OTP.
 // Who stays is not checked against Employee Master again, so a person who has left the company can still be taken off.
 const remove=p=>{
  if(!window.confirm(`Take ${p.employeeId}${p.name?' '+p.name:''} off the ${list.label} of ${site}?\n\nAn OTP goes to ${list.otpName}. ${people(Math.max(now.length-1,0))} would stay on the list, and nothing changes until that OTP is entered here.`))return;
  void run('remove:'+p.number,async()=>{
   const response=await ask('/api/final-roster/pay-lists/remove',{method:'POST',body:JSON.stringify({kind,site,number:p.number})});
   setSheet(null);
   setNotice(`OTP sent to ${(response.waiting.sentTo||[]).join(', ')||list.otpName} to take ${p.employeeId} off the ${list.label} of ${site}. ${p.employeeId} stays on the list until that OTP is entered below.`);
   await load(site);
  });
 };
 const pdf=d=>run('pdf:'+d.id,async()=>{
  const name=`${d.label}-${site}-${String(d.at||'').slice(0,10)}.pdf`.replace(/[^A-Za-z0-9.-]+/g,'-');
  downloadBlob(await askFile('/api/final-roster/pay-lists/pdf?id='+encodeURIComponent(d.id)),name,{title:`${d.label} of ${site}, sanctioned ${stamp(d.at)}`});
 });
 // The result once more to the people of the sanction (Mohit / Manish Chadda only; the server checks it too).
 const again=d=>run('result:'+d.id,async()=>{
  const answer=await ask('/api/final-roster/pay-lists/result',{method:'POST',body:JSON.stringify({id:d.id})});
  setNotice(`The result of the ${answer.label} of ${answer.site} went on Telegram to ${people(answer.sentTo.length)}: ${answer.sentTo.join(', ')}.`);await load(site);
 });
 const done=(data?.done||[]).filter(d=>d.kind===kind);
 const same=sheet&&!sheet.change.added.length&&!sheet.change.removed.length;
 return <div className="am-form fr-ph fr-paylists">
  <h2>No-PH list and Mess exemption list</h2>
  <div className="am-grid">
   <label>Site<select value={site} onChange={e=>setSite(e.target.value)}><option value="">Choose…</option>{sites.map(s=><option key={s}>{s}</option>)}</select></label>
   <label>List<span className="fr-many-mode">{PAY_LIST_KINDS.map(k=><button key={k} type="button" className={k===kind?'active':''} aria-pressed={k===kind} onClick={()=>setKind(k)}>{PAY_LISTS[k].label}</button>)}</span></label>
  </div>
  <p className="am-note">{kind==='no-ph'
   ?`A person on the No-PH list of a site has the public holiday inside the salary, never as ex-gratia: a holiday not worked is paid as a normal salary day when the person is physically present (P, half day, PH worked or OD) the day before or after; paid leave on one side only makes it A, paid leave on both sides makes it a PL day from the balance (A with none); a holiday worked is paid as the day worked, one day. The list is sanctioned by one OTP sent to ${list.otpName} (either may give it), valid ${PAY_LIST_OTP_MINUTES} minutes.`
   :`A person on the Mess exemption list of a site pays no mess in salary. The list is sanctioned by one OTP sent to ${list.otpName} (either may give it), valid ${PAY_LIST_OTP_MINUTES} minutes.`}
   {' '}Once sanctioned, the result goes as a PDF on Telegram to Mohit and Manish Chadda, Rohit Karade and the site's Site HR, Office HR and RHR.
   {' '}To take one person off, press Delete beside their row: it asks for the same OTP, for that one person only.
   {' '}The Excel is the site's whole list: a person not in the file is removed. It applies to every salary sheet worked out after the OTP; a sheet already saved keeps its figures until it is calculated again.</p>
  {error&&<p className="cr-error" role="alert">{error}</p>}
  {notice&&<p className="am-notice" role="status">{notice}</p>}
  {!site?<p className="am-note">Choose a site.</p>:!data?(!error&&<p className="am-note">Reading…</p>):<>
   {waiting.map(w=><form key={w.id} className="fr-ph-waiting fr-ph-otp" onSubmit={e=>{e.preventDefault();void verify(w);}}>
    <p><strong>Waiting for the OTP: {w.label} of {w.site}</strong> · {people(w.total)} after the change · {w.added.length} added, {w.removed.length} removed · asked by {w.by} on {stamp(w.at)} · sent to {(w.sentTo||[]).join(', ')} · valid till {stamp(w.expiresAt)}</p>
    {w.added.length>0&&<p>Added: {w.added.map(p=>`${idLabel('CMPL',p.number)} ${p.name}`).join(', ')}</p>}
    {w.removed.length>0&&<p>Removed: {w.removed.map(p=>`${idLabel('CMPL',p.number)} ${p.name}`).join(', ')}</p>}
    {payListMoneyWords(w.kind,w.money)&&<p className="fr-otp-loss" role="status"><strong>{payListMoneyWords(w.kind,w.money)}.</strong> {PAY_LIST_MONEY_NOTE[w.kind]}</p>}
    <label>OTP (6 digits)<input inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required value={otps[w.id]||''} onChange={e=>setOtps(o=>({...o,[w.id]:e.target.value.replace(/\D/g,'')}))}/></label>
    <button type="submit" disabled={Boolean(busy)||(otps[w.id]||'').length!==6}>{busy==='verify'?'Checking…':'Enter OTP and change the list'}</button>
    <button type="button" disabled={Boolean(busy)} onClick={()=>void resend(w)}>{busy==='resend'?'Sending…':'Send the OTP again'}</button>
   </form>)}
   <h3>{list.label} of {site} · {people(now.length)}</h3>
   {now.length?<table className="fr-many-table"><thead><tr><th>Sr</th><th>Employee ID</th><th>Name</th><th>Added on</th><th>Asked by</th><th>Sanctioned by</th><th>Take off the list</th></tr></thead>
    <tbody>{now.map((p,i)=><tr key={p.number}><td>{i+1}</td><td>{p.employeeId}</td><td>{p.name}</td><td>{stamp(p.at)}</td><td>{p.by}</td><td>{p.sanctionedBy}</td>
     <td><button type="button" className="fr-paylists-delete" disabled={Boolean(busy)} title={`Ask ${list.otpName} for the OTP to take ${p.employeeId} off the ${list.label} of ${site}`} onClick={()=>remove(p)}>{busy==='remove:'+p.number?'Sending…':'Delete'}</button></td></tr>)}</tbody></table>
    :<p className="am-note">Nobody is on this list at {site}.</p>}
   {done.length>0&&<>
    <h3>Sanctioned changes · {list.label} of {site}</h3>
    <table className="fr-many-table"><thead><tr><th>Sanctioned on</th><th>People after</th><th>Added</th><th>Removed</th><th>Asked by</th><th>Sanctioned by</th><th>PDF</th>{data.canSendResult&&<th>Result on Telegram</th>}</tr></thead>
     <tbody>{done.map(d=><tr key={d.id}><td>{stamp(d.at)}</td><td>{d.total}</td><td>{d.added}</td><td>{d.removed}</td><td>{d.by}</td><td>{d.sanctionedBy}</td>
      <td><button type="button" disabled={Boolean(busy)} onClick={()=>void pdf(d)}>{busy==='pdf:'+d.id?'Making…':'PDF'}</button></td>
      {data.canSendResult&&<td><button type="button" disabled={Boolean(busy)} title="Send this PDF on Telegram to Mohit and Manish Chadda, Rohit Karade and the site's Site HR, Office HR and RHR" onClick={()=>void again(d)}>{busy==='result:'+d.id?'Sending…':'Send result'}</button>{d.resultSentAt?<small> last sent {stamp(d.resultSentAt)}</small>:null}</td>}</tr>)}</tbody></table>
   </>}
   <h3>Upload the new list</h3>
   <p className="am-note">First row: {PAY_LIST_HEADINGS.join(' · ')}. One person a row; the name is taken from Employee Master. Every person must be on the Employee Master list of {site}.</p>
   <label className="fr-many-file">Excel file (.xlsx)<input type="file" accept=".xlsx" disabled={Boolean(busy)} onChange={readFile}/></label>
   {sheet&&<div className="fr-paylists-preview">
    <p><strong>{sheet.file}</strong>: {people(sheet.people.length)} · {sheet.change.added.length} added · {sheet.change.removed.length} removed · {sheet.change.kept.length} stay{sheet.problems.length?` · ${sheet.problems.length} line${sheet.problems.length===1?'':'s'} not understood`:''}</p>
    {sheet.problems.length>0&&<table className="fr-many-table"><thead><tr><th>Row</th><th>Employee ID</th><th>Not taken because</th></tr></thead><tbody>{sheet.problems.map((p,i)=><tr key={i}><td>{p.row||''}</td><td>{p.employeeId}</td><td>{p.why}</td></tr>)}</tbody></table>}
    {sheet.change.added.length>0&&<p>Added: {sheet.change.added.map(p=>`${p.employeeId}${p.name?' '+p.name:''}`).join(', ')}</p>}
    {sheet.change.removed.length>0&&<p>Removed: {sheet.change.removed.map(p=>`${p.employeeId} ${p.name}`).join(', ')}</p>}
    {sheet.people.length===0&&!sheet.problems.length&&<p className="cr-error">The file has no people: everybody is removed from the list.</p>}
    {same?<p className="am-note">The list is already the same as this file.</p>
     :<button type="button" disabled={Boolean(busy)||sheet.problems.length>0} onClick={()=>void send()}>{busy==='send'?'Sending…':sheet.problems.length?'Correct the file first':`Send OTP to ${list.otpName}`}</button>}
   </div>}
  </>}
 </div>;
}
