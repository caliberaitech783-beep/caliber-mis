// Trip Exception Time (spec 2026-12-03, 5.4): the page where site staff ask for the breakfast times and the daily stops
// (blasting, strike, other) that Trip Timing leaves out of its delay minutes. Nothing counts until Dhruv or Mohit approves:
// the OTP goes to them on Telegram, and the person asking types the code the approver reads out. The rules are the server's
// (shared/trip-exception-rules.mjs, server/routes/trip-exceptions.mjs); an error is shown in the server's words.
//
// Step 1 the site's fixed breakfast times (Change breakfast sends a new set from a date), Step 2 the day sheet of stops for one
// date, Step 3 the history of the last 60 days. Nothing is kept in the browser.
import React,{useEffect,useRef,useState} from 'react';
import {STOP_REASONS,MAX_STOPS_PER_SHIFT,MAX_NOTE,BACK_DAYS,HISTORY_DAYS} from '../shared/trip-exception-rules.mjs';
import {displaySiteName} from '../shared/region-scope.mjs';
import './trip-exception-time.css';

const BASE='/api/log-books/trip-exceptions';
const SHIFTS=[{code:'I',letter:'A'},{code:'II',letter:'B'},{code:'III',letter:'C'}];
const OTP_MINUTES=10,SEND_AGAIN_SECONDS=60,IST_OFFSET_MS=330*60*1000;
const STATUS_NAMES={sent:'Waiting',approved:'Approved',replaced:'Replaced',expired:'Expired',cancelled:'Cancelled'};

// ---- pure helpers (tested) --------------------------------------------------
export const dayText=iso=>/^\d{4}-\d{2}-\d{2}/.test(String(iso||''))?iso.slice(8,10)+'-'+iso.slice(5,7)+'-'+iso.slice(2,4):String(iso||'');
const istParts=value=>{const t=new Date(value).getTime();if(Number.isNaN(t))return null;const ist=new Date(t+IST_OFFSET_MS).toISOString();return {date:ist.slice(0,10),time:ist.slice(11,16)};};
const istToday=()=>istParts(Date.now()).date;
// Today and the BACK_DAYS days before it, newest first: the dates the server accepts.
export function dateChoices(today,backDays=BACK_DAYS){
 const choices=[];
 for(let back=0;back<=backDays;back++){const d=new Date(today+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-back);choices.push(d.toISOString().slice(0,10));}
 return choices;
}
export const shiftLetter=code=>SHIFTS.find(shift=>shift.code===code)?.letter||'';
export const windowText=(code,window)=>'Shift '+shiftLetter(code)+' · '+(window?window.start+'–'+window.end:'no Shift Master time');
export const blankStop=(shift='I')=>({shift,from:'',to:'',reason:'Blasting',note:''});
const typed=row=>Boolean(String(row.from||'').trim()||String(row.to||'').trim()||String(row.note||'').trim());
// The day sheet in force, ready to change; an empty sheet starts with no row.
export const sheetRows=approved=>(approved?.items||[]).map(item=>({shift:item.shift,from:item.from,to:item.to,reason:item.reason,note:item.note||''}));
// Three breakfast lines, one per shift, filled from the set in force.
export const breakfastRows=current=>SHIFTS.map(({code})=>{const one=(current?.items||[]).find(item=>item.shift===code);return {shift:code,from:one?.from||'',to:one?.to||''};});
// The whole sheet goes in one request: every row the person typed (a row left blank is not a stop).
export const dayBody=({site,date,items})=>({kind:'day',site,date,items:items.filter(typed).map(row=>({shift:row.shift,from:row.from,to:row.to,reason:row.reason,note:row.note||''}))});
export const breakfastBody=({site,effectiveFrom,items})=>({kind:'breakfast',site,effectiveFrom,
 items:items.filter(row=>String(row.from||'').trim()||String(row.to||'').trim()).map(row=>({shift:row.shift,from:row.from,to:row.to,reason:'Breakfast',note:''}))});
// Send again re-sends what is waiting (its own site, date or from date, and items), never what the page holds now: after a reload,
// a date or site switch the editor holds the approved sheet, not the request the approvers were asked about.
export const sendAgainBody=(kind,{site,date,waiting})=>kind==='breakfast'
 ?{kind:'breakfast',site,effectiveFrom:waiting?.effectiveFrom||date,items:waiting?.items||[]}
 :{kind:'day',site,date,items:waiting?.items||[]};
// The approved day sheet as printable rows for Step 2's Smart Print (the sheet itself is edited in the form above them).
export const daySheetRows=(approved,siteLabel='')=>(approved?.items||[]).map((item,index)=>({id:index,site:siteLabel,shift:'Shift '+shiftLetter(item.shift),from:item.from,to:item.to,reason:item.reason,note:item.note||'',approvedBy:approved.approverName||''}));
// "Waiting for OTP — sent to Dhruv, Mohit at 14:00 (valid till 14:10)"; the send's note is added when one approver was skipped.
export function waitingText(waiting,note=''){
 const expires=istParts(waiting?.expiresAt),sent=expires?istParts(new Date(waiting.expiresAt).getTime()-OTP_MINUTES*60000):null;
 const when=expires&&sent?' at '+sent.time+' (valid till '+expires.time+')':'';
 return 'Waiting for OTP — sent to '+(waiting?.sentTo||[]).join(', ')+when+(note?'. '+note:'');
}
// Seconds before Send again is offered (the server holds the same 60 s).
export const sendAgainLeft=(sentAt,now)=>sentAt?Math.max(0,Math.min(SEND_AGAIN_SECONDS,Math.ceil((sentAt+SEND_AGAIN_SECONDS*1000-now)/1000))):0;
// When a waiting request was sent, read from its expiry (the code lives OTP_MINUTES): known after a reload or a date / site
// switch too, so Send again is held for 60 s whoever sent the request (the server's hold is per requester).
export const waitingSentAt=waiting=>{const expires=Date.parse(waiting?.expiresAt);return Number.isNaN(expires)?0:expires-OTP_MINUTES*60000;};
export const statusName=status=>STATUS_NAMES[status]||String(status||'');
export function historyRows(history){
 return (history||[]).map(row=>{
  // When: the approval time, or the time it was asked for a row that was not approved. whenIso sorts; `when` is shown as dd-mm-yy.
  const count=Array.isArray(row.items)?row.items.length:0,stamp=row.verifiedAt?istParts(row.verifiedAt):(row.requestedAt?istParts(row.requestedAt):null);
  return {id:row.id,date:row.date,dateText:dayText(row.date),
   what:row.kind==='breakfast'?'Breakfast from '+dayText(row.date):'Day sheet ('+count+' stop'+(count===1?'':'s')+')',
   status:statusName(row.status),askedBy:row.requestedName||'—',approvedBy:row.approverName||'—',when:stamp?dayText(stamp.date)+' '+stamp.time:'—',whenIso:stamp?stamp.date+' '+stamp.time:''};
 });
}
// One call to the server; the server's own words come back as the error.
async function ask(fetchFn,token,url,{method='GET',body}={}){
 let response;
 try{response=await fetchFn(url,{method,cache:'no-store',headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});}
 catch{throw new Error('The server could not be reached. Try again.');}
 const answer=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(answer.error||'The request did not go through. Try again.');
 return answer;
}
export const sendRequest=({fetchFn=fetch,token,body})=>ask(fetchFn,token,BASE,{method:'POST',body});
export const verifyCode=({fetchFn=fetch,token,id,otp})=>ask(fetchFn,token,BASE+'/'+encodeURIComponent(id)+'/verify',{method:'POST',body:{otp:String(otp||'').trim()}});

// ---- the code box -----------------------------------------------------------
function CodeBox({waiting,note,sentAt,token,onApproved,onSendAgain,busy}){
 const [otp,setOtp]=useState(''),[checking,setChecking]=useState(false),[problem,setProblem]=useState(''),[now,setNow]=useState(Date.now());
 // The OTP was taken: the box leaves at once and says so, while the page reads the site again behind it.
 const [passed,setPassed]=useState(null);
 const since=sentAt||waitingSentAt(waiting),left=sendAgainLeft(since,now);
 useEffect(()=>{if(!left)return undefined;const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer);},[left>0,since]);
 const approve=async()=>{
  setChecking(true);setProblem('');
  try{const done=await verifyCode({token,id:waiting.id,otp});setOtp('');setPassed({id:waiting.id,by:done.approved?.approverName||''});void Promise.resolve(onApproved(done.approved)).catch(()=>{});}
  catch(e){setProblem(e.message);}
  finally{setChecking(false);}
 };
 if(passed&&passed.id===waiting.id)return <div className="te-code"><p className="te-status" role="status"><strong>Approved{passed.by?' by '+passed.by:''}.</strong> It counts in Trip Timing from now. The page is being read again; nothing more needs to be done.</p></div>;
 return <div className="te-code">
  <p className="te-status" role="status">{waitingText(waiting,note)}</p>
  <div className="te-code-row">
   <label>OTP <input value={otp} inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="6 digits" onChange={e=>setOtp(e.target.value.replace(/\D/g,'').slice(0,6))}/></label>
   <button type="button" disabled={checking||otp.length!==6} onClick={()=>void approve()}>{checking?'Checking…':'Approve'}</button>
   <button type="button" className="te-quiet" disabled={busy||left>0} onClick={()=>void onSendAgain()}>{left>0?'Send again in '+left+' s':'Send again'}</button>
  </div>
  {problem&&<p className="te-error" role="alert">{problem}</p>}
 </div>;
}

// ---- the page ---------------------------------------------------------------
export default function TripExceptionTime({session,ReportSection}){
 const token=session?.token||'';
 const [today]=useState(istToday);
 const [sites,setSites]=useState([]),[sitesLoading,setSitesLoading]=useState(true),[site,setSite]=useState(''),[date,setDate]=useState(today);
 const [data,setData]=useState(null),[busy,setBusy]=useState(false),[errors,setErrors]=useState({}),[notice,setNotice]=useState('');
 const [rows,setRows]=useState([]),[bfOpen,setBfOpen]=useState(false),[bfFrom,setBfFrom]=useState(today),[bfRows,setBfRows]=useState(()=>breakfastRows(null));
 const [dayNote,setDayNote]=useState(''),[bfNote,setBfNote]=useState(''),[daySentAt,setDaySentAt]=useState(0),[bfSentAt,setBfSentAt]=useState(0);
 const run=useRef(0),bfOpenRef=useRef(false),viewed=useRef({site:'',token:''});
 bfOpenRef.current=bfOpen;
 // A refusal shows in the part of the page that asked (page, breakfast, day), so it is seen where the person is looking.
 const error=errors.page||'';
 const problem=(where,message)=>setErrors(message?{[where]:message}:{});

 useEffect(()=>{
  let stale=false;
  ask(fetch,token,BASE+'/sites').then(answer=>{if(stale)return;const list=answer.sites||[];setSites(list);setSite(list[0]||'');}).catch(e=>{if(!stale)problem('page',e.message);}).finally(()=>{if(!stale)setSitesLoading(false);});
  return()=>{stale=true;};
 },[token]);

 // Reads the site and date. mode 'site': everything is made ready to change; 'all': the sheet and the breakfast lines; 'day': the sheet,
 // and the breakfast lines only while their form is closed (a date switch must not wipe breakfast times being typed); false: nothing (after a send).
 const load=async(mode)=>{
  if(!site||!date)return;
  const mine=++run.current;setBusy(true);
  try{
   const answer=await ask(fetch,token,BASE+'/site?site='+encodeURIComponent(site)+'&date='+encodeURIComponent(date));
   if(run.current!==mine)return;
   setData(answer);problem('page','');
   if(mode){setRows(sheetRows(answer.day.approved));if(mode!=='day'||!bfOpenRef.current)setBfRows(breakfastRows(answer.breakfast.current));}
  }catch(e){if(run.current===mine)problem('page',e.message);}
  finally{if(run.current===mine)setBusy(false);}
 };
 useEffect(()=>{
  const siteChanged=viewed.current.site!==site||viewed.current.token!==token;viewed.current={site,token};
  setNotice('');setDayNote('');setDaySentAt(0);
  if(siteChanged){setBfNote('');setBfSentAt(0);setBfOpen(false);setBfFrom(today);}
  void load(siteChanged?'site':'day');return()=>{run.current++;};
 },[site,date,token]);

 const windows=data?.windows||{};
 const changeRow=(index,change)=>setRows(rows.map((row,i)=>i===index?{...row,...change}:row));
 const changeBreakfast=(shift,change)=>setBfRows(bfRows.map(row=>row.shift===shift?{...row,...change}:row));
 const send=async(kind,{again=false}={})=>{
  setBusy(true);setErrors({});setNotice('');
  try{
   const waiting=kind==='day'?data?.day?.waiting:data?.breakfast?.waiting;
   const body=again?sendAgainBody(kind,{site,date,waiting}):kind==='day'?dayBody({site,date,items:rows}):breakfastBody({site,effectiveFrom:bfFrom,items:bfRows});
   const sent=await sendRequest({token,body});
   if(kind==='day'){setDaySentAt(Date.now());setDayNote(sent.note||'');}else{setBfSentAt(Date.now());setBfNote(sent.note||'');}
   await load(false);
  }catch(e){problem(kind==='day'?'day':'breakfast',e.message);}
  finally{setBusy(false);}
 };
 const approved=async result=>{setNotice('Approved by '+result.approverName+'. It counts in Trip Timing from now.');await load('all');};

 const siteLabel=data?.siteLabel||displaySiteName(site);
 const current=data?.breakfast?.current;
 const breakfastTable=breakfastRows(current).map(row=>({...row,window:windows[row.shift]||null}));
 const history=historyRows(data?.history);
 const daySheet=daySheetRows(data?.day?.approved,siteLabel);
 const daySheetColumns=[
  {key:'site',label:'Site',value:r=>r.site},
  {key:'shift',label:'Shift',value:r=>r.shift},
  {key:'from',label:'From',value:r=>r.from},
  {key:'to',label:'To',value:r=>r.to},
  {key:'reason',label:'Reason',value:r=>r.reason},
  {key:'note',label:'Note',value:r=>r.note||'—'},
  {key:'approvedBy',label:'Approved by',value:r=>r.approvedBy||'—'}];
 const historyColumns=[
  {key:'date',label:'Date',value:r=>r.date,render:r=>r.dateText},
  {key:'what',label:'What',value:r=>r.what},
  {key:'status',label:'Status',value:r=>r.status},
  {key:'askedBy',label:'Asked by',value:r=>r.askedBy},
  {key:'approvedBy',label:'Approved by',value:r=>r.approvedBy},
  {key:'when',label:'When',value:r=>r.whenIso,render:r=>r.when}];
 const breakfastColumns=[
  {key:'shift',label:'Shift (Shift Master time)',value:r=>windowText(r.shift,r.window)},
  {key:'from',label:'Breakfast from',value:r=>r.from||'—'},
  {key:'to',label:'To',value:r=>r.to||'—'}];

 return <section className="trip-exception-time">
  <header className="te-head">
   <div><h1>Trip Exception Time</h1>
    <p>Breakfast times and daily stops (blasting, strike, other) that Trip Timing does not count as delay. Nothing counts until Dhruv or Mohit approves the OTP sent to them on Telegram; type the code they read out.</p></div>
   <label className="te-site">Site <select value={site} onChange={e=>setSite(e.target.value)} disabled={!sites.length}>{sites.map(one=><option key={one} value={one}>{displaySiteName(one)}</option>)}</select></label>
  </header>
  {error&&<p className="te-error" role="alert">{error}</p>}
  {notice&&<p className="te-notice" role="status">{notice}</p>}
  {!site&&!sitesLoading&&<p className="te-empty">No site is open to this login.</p>}
  {site&&<>
   <ReportSection key="te-breakfast" reportKey="Trip exception breakfast" title={'Step 1 · Breakfast (fixed, every day) · '+siteLabel} category="trip-exception-breakfast" dataReady={!busy} recordDateFilter={false}
    description={current?'In force on '+dayText(date)+': set from '+dayText(current.effectiveFrom)+', approved by '+current.approverName+'.':'No breakfast time approved yet for this site.'}
    rows={breakfastTable} columns={breakfastColumns} rowKey={r=>r.shift} emptyMessage="No breakfast time approved yet."
    controls={<div className="te-form">
     {!bfOpen&&<button type="button" onClick={()=>setBfOpen(true)}>Change breakfast</button>}
     {bfOpen&&<fieldset className="te-fields" disabled={busy}>
      <legend>Change breakfast · sent to Dhruv and Mohit</legend>
      <label>From date <select value={bfFrom} onChange={e=>setBfFrom(e.target.value)}>{dateChoices(today).map(d=><option key={d} value={d}>{dayText(d)}</option>)}</select></label>
      {SHIFTS.map(({code})=>{const row=bfRows.find(one=>one.shift===code)||{from:'',to:''};
       return <div key={code} className="te-line"><b>{windowText(code,windows[code])}</b>
        <label>From <input type="time" value={row.from} onChange={e=>changeBreakfast(code,{from:e.target.value})}/></label>
        <label>To <input type="time" value={row.to} onChange={e=>changeBreakfast(code,{to:e.target.value})}/></label></div>;})}
      <div className="te-actions"><button type="button" onClick={()=>void send('breakfast')}>Send OTP</button><button type="button" className="te-quiet" onClick={()=>setBfOpen(false)}>Close</button></div>
     </fieldset>}
     {errors.breakfast&&<p className="te-error" role="alert">{errors.breakfast}</p>}
     {data?.breakfast?.waiting&&<CodeBox key={data.breakfast.waiting.id} waiting={data.breakfast.waiting} note={bfNote} sentAt={bfSentAt} token={token} busy={busy} onApproved={approved} onSendAgain={()=>send('breakfast',{again:true})}/>}
    </div>}/>
   <ReportSection key="te-day" reportKey="Trip exception daily stops" title={'Step 2 · Daily stops · '+siteLabel+' · '+dayText(date)} category="trip-exception-day" dataReady={!busy} recordDateFilter={false}
    description={data?.day?.approved?'Approved by '+data.day.approved.approverName+'. Send OTP sends the whole sheet again and replaces it once approved.':'No approved stops for this date. Send OTP sends the whole sheet.'}
    rows={daySheet} columns={daySheetColumns} rowKey={r=>r.id} emptyMessage="No approved stops for this date."
    controls={<div className="te-date"><label>Date <select value={date} onChange={e=>setDate(e.target.value)}>{dateChoices(today).map(d=><option key={d} value={d}>{dayText(d)}</option>)}</select></label></div>}>
    <div className="te-form">
     <table className="te-stops"><thead><tr><th>Shift</th><th>From</th><th>To</th><th>Reason</th><th>Note</th><th><span className="te-sr">Remove</span></th></tr></thead>
      <tbody>{rows.map((row,i)=><tr key={i}>
       <td><select aria-label="Shift" value={row.shift} onChange={e=>changeRow(i,{shift:e.target.value})}>{SHIFTS.map(({code})=><option key={code} value={code}>{windowText(code,windows[code])}</option>)}</select></td>
       <td><input aria-label="From" type="time" value={row.from} onChange={e=>changeRow(i,{from:e.target.value})}/></td>
       <td><input aria-label="To" type="time" value={row.to} onChange={e=>changeRow(i,{to:e.target.value})}/></td>
       <td><select aria-label="Reason" value={row.reason} onChange={e=>changeRow(i,{reason:e.target.value})}>{STOP_REASONS.map(reason=><option key={reason} value={reason}>{reason}</option>)}</select></td>
       <td><input aria-label="Note" value={row.note} maxLength={MAX_NOTE} placeholder={row.reason==='Other'?'Required: what stopped':'Optional'} onChange={e=>changeRow(i,{note:e.target.value})}/></td>
       <td><button type="button" className="te-quiet" onClick={()=>setRows(rows.filter((_,at)=>at!==i))}>Remove</button></td></tr>)}
       {!rows.length&&<tr><td colSpan={6} className="te-empty">No stop on this sheet.</td></tr>}</tbody></table>
     <div className="te-actions"><button type="button" onClick={()=>setRows([...rows,blankStop('I')])}>+ Add stop</button>
      <button type="button" disabled={busy} onClick={()=>void send('day')}>Send OTP</button></div>
     <p className="te-hint">Up to {MAX_STOPS_PER_SHIFT} stops a shift. Each stop must lie inside that shift's Shift Master time. Times are 24-hour; a Shift C stop after midnight belongs to the date it started on.</p>
     {errors.day&&<p className="te-error" role="alert">{errors.day}</p>}
     {data?.day?.waiting&&<CodeBox key={data.day.waiting.id} waiting={data.day.waiting} note={dayNote} sentAt={daySentAt} token={token} busy={busy} onApproved={approved} onSendAgain={()=>send('day',{again:true})}/>}
    </div>
   </ReportSection>
   <ReportSection key="te-history" reportKey="Trip exception history" title={'Step 3 · History · '+siteLabel+' · last '+HISTORY_DAYS+' days'} category="trip-exception-history" dataReady={!busy} recordDateFilter={false}
    description="Every request for this site: breakfast sets and day sheets, with who asked and who approved."
    rows={history} columns={historyColumns} rowKey={r=>r.id} emptyMessage={'No request for this site in the last '+HISTORY_DAYS+' days.'}/>
  </>}
 </section>;
}
