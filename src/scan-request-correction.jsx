// Request correction from the card status screen (development request, 8 Dec 2026; shared/request-correction.mjs).
// It takes the left half of the scan review: the SAVED card the issue points at (the machine's previous card, or the
// card a warning names) with its own original scan, and the fields MIS may correct on it. The right half keeps the
// original scan of the card under review, so the two cards are compared side by side. The saved card is the one
// edited, and the panel says so by book number, date and shift; the card under review is not changed here.
// Saving is the one-card correction of server/routes/vlb-card-correction.mjs: MIS only, with an OTP from 28 Dec 2026
// (site MIS team, then Nitesh Tiwari, then Dhruv Chachra, by the card's correction number), the batch stays
// closed, and who, when, why, the source checked and the old and new values are kept.
import React,{useRef,useEffect,useState} from 'react';
import {loadSourceScanPages,revokeSourceScanPages} from './source-scan-pages.mjs';
import {bookShiftCode} from '../shared/trip-card-rules.mjs';
import {CORRECTION_METER_FIELDS,CORRECTION_BOOK_LABELS,correctionHasTrips,mentionedBooks,correctionForm,correctionChanges,blankCorrectionTrip,blankCorrectionSummary,correctionCardShift,correctionCardDate} from '../shared/request-correction.mjs';
import './scan-request-correction.css';

const newKey=()=>globalThis.crypto?.randomUUID?.()||String(Date.now())+Math.random().toString(16).slice(2);
const cardLine=card=>[card.book_no,correctionCardDate(card.data?.bookDate),correctionCardShift(card.data)&&'Shift '+correctionCardShift(card.data),card.site].filter(Boolean).join(' · ');

export default function ScanRequestCorrection({api,token,kind,draft,messages,currentLabel,scanCardId,onClose,onSaved}){
 const [found,setFound]=useState({loading:true,cards:[],error:''});
 const [chosen,setChosen]=useState('');
 const [form,setForm]=useState(null);
 const [scan,setScan]=useState({id:'',pages:[],error:'',loading:false});
 const [reason,setReason]=useState(''),[evidence,setEvidence]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[requestKey,setRequestKey]=useState(newKey);
 // The OTP asked for this correction (owner, 28 Dec 2026): {requestId, sentTo, number, expiresAt}, and the digits typed.
 const [otp,setOtp]=useState(null),[code,setCode]=useState(''),[sentNote,setSentNote]=useState('');
 const shift=bookShiftCode(draft?.bookShiftCode)||bookShiftCode(draft?.cardShift)||bookShiftCode(draft?.manualShift)||'';
 const books=mentionedBooks(messages).join(',');
 const query=new URLSearchParams({kind,assetId:String(draft?.assetId||''),bookDate:String(draft?.bookDate||''),shift,location:String(draft?.location||''),books}).toString();
 useEffect(()=>{
  let active=true;
  setFound({loading:true,cards:[],error:''});
  api('/api/log-books/card-corrections/cards?'+query).then(body=>{
   if(!active)return;
   const cards=Array.isArray(body?.cards)?body.cards:[];
   setFound({loading:false,cards,error:''});
   // A card a warning names comes first; otherwise the machine's previous card.
   setChosen(current=>cards.some(card=>card.id===current)?current:cards[0]?.id||'');
  }).catch(e=>{if(active)setFound({loading:false,cards:[],error:e.message||'The saved cards could not be read.'});});
  return()=>{active=false;};
 },[query]);
 const record=found.cards.find(card=>card.id===chosen)||null;
 const recordKey=record?record.id+':'+record.revision:'';
 useEffect(()=>{
  setForm(record?correctionForm(record):null);setError('');setRequestKey(newKey());setOtp(null);setCode('');setSentNote('');
  if(!record||!record.scanPages?.length){setScan({id:record?.id||'',pages:[],error:'',loading:false});return undefined;}
  const controller=new AbortController();let loaded=[];
  setScan({id:record.id,pages:[],error:'',loading:true});
  loadSourceScanPages({kind:record.book_type,id:record.id,token,signal:controller.signal}).then(pages=>{
   if(controller.signal.aborted){revokeSourceScanPages(pages);return;}
   loaded=pages;setScan({id:record.id,pages,error:'',loading:false});
  }).catch(()=>{if(!controller.signal.aborted)setScan({id:record.id,pages:[],error:'The original scan of this saved card could not be opened.',loading:false});});
  return()=>{controller.abort();revokeSourceScanPages(loaded);};
 },[recordKey,token]);

 const data=record?.data||{},bookKind=record?.book_type,trips=correctionHasTrips(bookKind),without=data.timeMode==='without';
 const changes=record&&form?correctionChanges(record,form):[];
 // A card a warning names can be another machine's card (the same driver on two cards): say so in plain words.
 const doorKey=value=>String(value??'').replace(/[^a-z0-9]/gi,'').toUpperCase();
 const ownDoor=String(draft?.door||draft?.doorText||'').trim(),machineWord=kind==='equipment'||kind==='dlb'?'machine':'vehicle';
 const otherMachine=Boolean(record?.named)&&(data.assetId&&draft?.assetId?String(data.assetId)!==String(draft.assetId):Boolean(doorKey(data.door)&&doorKey(ownDoor)&&doorKey(data.door)!==doorKey(ownDoor)));
 const setMeter=key=>event=>setForm(current=>({...current,meters:{...current.meters,[key]:event.target.value}}));
 const setRow=(list,position,key)=>event=>{const value=event.target.value;setForm(current=>({...current,[list]:current[list].map((row,i)=>i===position?{...row,[key]:value}:row)}));};
 const toggleRow=(list,position)=>()=>setForm(current=>({...current,[list]:current[list].flatMap((row,i)=>i!==position?[row]:row.index===null?[]:[{...row,removed:!row.removed}])}));
 const addRow=(list,blank)=>()=>setForm(current=>({...current,[list]:[...current[list],blank()]}));
 const original=key=>String(data[key]??'');
 const reasonInput=useRef(null),sourceInput=useRef(null);
 const missing=reason.trim().length<10?'Enter a correction reason of at least 10 characters.':
  evidence.trim().length<5?'Enter the source checked (at least 5 characters).':'';
 const payload=()=>({logbookId:record.id,revision:record.revision,changes,reason,evidence,requestKey,source:'request-correction',reviewDate:draft.bookDate,scanCardId});
 // Step 1: the correction is checked. The first two corrections of a card are saved at once; from the third the OTP
 // is sent. Asking again sends a new OTP; the earlier one stops working.
 const askOtp=async()=>{
  if(busy||!changes.length)return;
  if(missing){
   const input=reason.trim().length<10?reasonInput.current:sourceInput.current;
   input.focus();
   input.scrollIntoView({block:'center'});
   return;
  }
  setBusy(true);setError('');
  try{
   const asked=await api('/api/log-books/card-corrections/otp',{method:'POST',body:JSON.stringify(payload())});
   // The first two corrections of a card need no OTP: saved at once.
   if(asked.free||asked.repeated){onSaved?.(await api('/api/log-books/card-corrections',{method:'POST',body:JSON.stringify(payload())}));return;}
   setOtp(asked);setCode('');setSentNote(asked.message||'OTP sent.');
  }catch(e){setError(e.message||'The correction could not be saved.');}
  finally{setBusy(false);}
 };
 // Step 2: the OTP saves the correction exactly as it was sent for approval.
 const save=async()=>{
  if(busy||!otp)return;
  if(!/^\d{6}$/.test(code.trim())){setError('Enter the six-digit OTP.');return;}
  setBusy(true);setError('');
  try{
   const saved=await api('/api/log-books/card-corrections',{method:'POST',body:JSON.stringify({...payload(),otpRequestId:otp.requestId,otp:code.trim()})});
   setOtp(null);setCode('');
   onSaved?.(saved);
  }catch(e){setError(e.message||'The correction could not be saved.');}
  finally{setBusy(false);}
 };
 const tripNumber=position=>form.trips.slice(0,position+1).filter(row=>!row.removed).length;

 return <div className="scan-draft scan-request-correction" aria-label="Request correction" onKeyDown={event=>{if(event.key==='Enter'&&event.target.tagName==='INPUT')event.preventDefault();}}><div className="scan-draft-sheet">
  <div className="scan-correction-heading"><h2>Request correction</h2><button type="button" disabled={busy} onClick={onClose}>Back to card review</button></div>
  {found.loading&&<p role="status">Reading the saved card…</p>}
  {found.error&&<p className="scan-error" role="alert">{found.error}</p>}
  {!found.loading&&!found.error&&!found.cards.length&&<p className="scan-warning" role="status">No earlier saved card of this {kind==='equipment'||kind==='dlb'?'machine':'vehicle'} was found to correct{draft?.assetId?' in the last 45 days':': choose the door number of this card first'}, and its warnings name none. Correct this card in the card review.</p>}
  {found.cards.length>1&&<label className="scan-correction-choice">Saved card to correct<select value={chosen} disabled={busy} onChange={event=>setChosen(event.target.value)}>{found.cards.map(card=><option key={card.id} value={card.id}>{cardLine(card)+(card.named?' · named in the warning':'')}</option>)}</select></label>}
  {record&&form&&<>
   <p className="scan-correction-editing" role="status"><strong>Editing saved card {record.book_no}</strong> ({CORRECTION_BOOK_LABELS[bookKind]||''}) · {correctionCardDate(data.bookDate)}{correctionCardShift(data)?' · Shift '+correctionCardShift(data):''} · {record.site}{data.door?' · '+data.door:''}. {record.batch?.closed?'Its batch '+(record.batch.name||'')+' is closed and stays closed. ':''}{currentLabel?currentLabel+' on the right is not changed here.':'The card on the right is not changed here.'}</p>
   <section className="scan-correction-source" aria-label={'Original scan of saved card '+record.book_no}>
    <h3>{record.named?'Saved card named in the warning':'Previous saved card'} · {record.book_no}</h3>
    {otherMachine&&<p className="scan-warning" role="note">This is {data.door?'door '+data.door:'another '+machineWord}, not {ownDoor?'door '+ownDoor:'the '+machineWord+' of your card'}: the warning names this saved card. If the Caliber ID or the door number on your card is wrong, go back to the card review and correct it there; do not change this card's times to make them fit.</p>}
    {scan.loading&&<p role="status">Loading its original scan…</p>}
    {scan.error&&<p className="scan-warning">{scan.error}</p>}
    {!scan.loading&&!scan.error&&!scan.pages.length&&<p className="scan-correction-noscan">This saved card has no scan (it was entered by hand). Correct it from its paper card.</p>}
    {scan.pages.filter(page=>page.url).map(page=><a key={page.page} href={page.url} target="_blank" rel="noopener noreferrer" title="Open full size"><img src={page.url} alt={'Original scan of saved card '+record.book_no+(scan.pages.length>1?' · '+page.label:'')}/></a>)}
   </section>
   <fieldset onChange={()=>setError('')} disabled={busy||Boolean(otp)} className="scan-correction-fields">
    <div className="scan-correction-identity"><label>Caliber ID<input readOnly value={data.caliberId||''}/></label><label>Name<input readOnly value={data.employeeName||data.operatorName||''}/></label></div>
    <h3>Readings</h3>
    <div className="scan-fields">{(CORRECTION_METER_FIELDS[bookKind]||[]).map(([key,label])=><label key={key}>{label}<input type="number" step="0.001" inputMode="decimal" value={form.meters[key]} onChange={setMeter(key)}/>{form.meters[key]!==original(key)&&<small>was {original(key)||'blank'}</small>}</label>)}</div>
    <label>Why is it corrected? *<textarea ref={reasonInput} rows={2} maxLength={1000} value={reason} onChange={event=>setReason(event.target.value)}/><small>At least 10 characters.</small></label>
    <label>Source checked (original paper, its photo, or both) *<input ref={sourceInput} placeholder="At least 5 characters" maxLength={1000} value={evidence} onChange={event=>setEvidence(event.target.value)}/></label>
    {trips&&<>
     <h3>Trip entry details</h3>
     {form.trips.length?<div className="scan-correction-table-scroll"><table className="logbook-table scan-correction-table"><thead><tr><th>Trip</th><th>Machine no.</th>{!without&&<th>Loading</th>}{!without&&<th>Unloading</th>}<th>Trips</th><th></th></tr></thead><tbody>{form.trips.map((row,position)=>{
      const before=row.index===null?null:data.trips?.[row.index],label=row.removed?'':'Trip '+tripNumber(position);
      return <tr key={row.index===null?'new'+position:row.index} className={row.removed?'scan-correction-removed':row.index===null?'scan-correction-added':''}>
       <td>{row.removed?'Taken out':row.index===null?'New':tripNumber(position)}</td>
       <td><input aria-label={label+' machine number'} value={row.equipmentName} disabled={row.removed} onChange={setRow('trips',position,'equipmentName')}/>{before&&!row.removed&&row.equipmentName.trim()!==String(before.equipmentName??'').trim()&&<small>was {before.equipmentName||'blank'}</small>}</td>
       {!without&&['loadingTime','unloadingTime'].map(key=><td key={key}><input type="time" aria-label={label+(key==='loadingTime'?' loading time':' unloading time')} value={row[key]} disabled={row.removed} onChange={setRow('trips',position,key)}/>{before&&!row.removed&&row[key]!==String(before[key]||'').slice(0,5)&&<small>was {String(before[key]||'').slice(0,5)||'blank'}</small>}</td>)}
       <td><input type="number" min="1" step="1" aria-label={label+' trips'} value={row.tripCount} disabled={row.removed} onChange={setRow('trips',position,'tripCount')}/>{before&&!row.removed&&row.tripCount!==String(before.tripCount??1)&&<small>was {String(before.tripCount??1)}</small>}</td>
       <td><button type="button" onClick={toggleRow('trips',position)}>{row.removed?'Put back':row.index===null?'Remove':'Take out'}</button></td>
      </tr>;})}</tbody></table></div>:<p className="scan-correction-noscan">This saved card has no trip rows.</p>}
     <button type="button" onClick={addRow('trips',blankCorrectionTrip)}>Add a trip written on the card</button>
     <h3>Machine-wise summary</h3>
     {form.summary.length?<div className="scan-correction-table-scroll"><table className="logbook-table scan-correction-table"><thead><tr><th>S. No.</th><th>Machine no.</th><th>Trips</th><th></th></tr></thead><tbody>{form.summary.map((row,position)=>{
      const before=row.index===null?null:data.scanMachineSummary?.[row.index];
      return <tr key={row.index===null?'new'+position:row.index} className={row.removed?'scan-correction-removed':row.index===null?'scan-correction-added':''}>
       <td>{row.removed?'Taken out':row.index===null?'New':position+1}</td>
       <td><input aria-label={'Machine-wise summary machine number, line '+(position+1)} value={row.equipmentName} disabled={row.removed} onChange={setRow('summary',position,'equipmentName')}/>{before&&!row.removed&&row.equipmentName.trim()!==String(before.equipmentName??'').trim()&&<small>was {before.equipmentName||'blank'}</small>}</td>
       <td><input type="number" min="1" step="1" aria-label={'Machine-wise summary trips, line '+(position+1)} value={row.tripCount} disabled={row.removed} onChange={setRow('summary',position,'tripCount')}/>{before&&!row.removed&&row.tripCount!==String(before.tripCount??'')&&<small>was {String(before.tripCount??'')||'blank'}</small>}</td>
       <td><button type="button" onClick={toggleRow('summary',position)}>{row.removed?'Put back':row.index===null?'Remove':'Take out'}</button></td>
      </tr>;})}</tbody></table></div>:<p className="scan-correction-noscan">No machine-wise summary was saved with this card.</p>}
     <button type="button" onClick={addRow('summary',blankCorrectionSummary)}>Add a summary line written on the card</button>
     <p className="scan-correction-note">The machine-wise summary is compared with the trip entry details when either is corrected. Write only what the card shows; leave a time the card does not show blank.</p>
    </>}
   </fieldset>
   <div className="scan-actions scan-entry-footer">
    {changes.length>0&&missing?<div className="scan-save-refusal" role="status">{missing}</div>:
     error&&<div className="scan-error scan-save-refusal" role="alert">{error}</div>}
    {!otp&&<button type="button" className="scan-correction-save" disabled={busy||!changes.length} onClick={askOtp}>{busy?'Saving…':'Save '+(changes.length||'')+' correction'+(changes.length===1?'':'s')+' to '+record.book_no}</button>}
    {otp&&<div className="scan-correction-otp" role="group" aria-label="OTP for this correction">
     <p role="status">{sentNote} It is valid 10 minutes. Nothing is changed until the OTP is entered.</p>
     <label>OTP<input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} disabled={busy} onChange={event=>{setCode(event.target.value.replace(/\D/g,''));setError('');}} onKeyDown={event=>{if(event.key==='Enter')save();}}/></label>
     <button type="button" className="scan-correction-save" disabled={busy||code.length!==6} onClick={save}>{busy?'Saving…':'Enter OTP and save to '+record.book_no}</button>
     <button type="button" disabled={busy} onClick={askOtp}>Send the OTP again</button>
     <button type="button" disabled={busy} onClick={()=>{setOtp(null);setCode('');setError('');}}>Change the correction</button>
    </div>}
    <button type="button" disabled={busy} onClick={onClose}>Cancel</button></div>
   <p className="scan-correction-note">The first two corrections of a card are saved without an OTP. The third and fourth need the OTP of Nitesh Tiwari, the fifth and later that of Dhruv Chachra. Your login, the date and time, the reason, the source, the old and new values and whose OTP it was are recorded. A day already approved by HR stays locked and refuses the change.</p>
  </>}
 </div></div>;
}
