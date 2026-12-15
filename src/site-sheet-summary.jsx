// Site Sheet vs Trip Card: the summary of a check with a Sr. No., a list behind every figure and the corrections made
// from those lists (owner, 6 Dec 2026: "give me drill down option in this", "give the option sheet correct or pulse-2
// correct and then give 1 select or multiple correct and like wise for each point ... also give sr no", and of
// "No EMP. ID · Give the ID": "give with mohit chadda otp"). Rules: shared/site-sheet-fix.mjs.
// The lists are titled "Summary · Sr. N · …", not "Step N · …": the page already has its Step 1 to Step 4 below, and a
// second Step 2 would send their Back buttons to the wrong heading.
import {idLabel} from '../shared/trial-id.mjs';
import React from 'react';
import {dmy} from '../shared/attendance-sheet-check.mjs';
import {personDays,shiftName} from '../shared/site-sheet-days.mjs';
import {FIX_BATCH_MAX,GIVE_ID_REASON_MIN,GIVE_ID_OTP_NAME,NAME_KINDS,dutyLinesOf,fixKey,fixRowLabel,fixWords,personStatus,summaryAction,summaryList} from '../shared/site-sheet-fix.mjs';
import {fixDecisionKey} from '../shared/site-sheet-saved.mjs';
import {formatDisplayDateTime} from '../shared/date-time-format.mjs';
import {sheetApi} from './attendance-sheet-run.mjs';
import {SAVED_API} from './site-sheet-saved.jsx';

const many=(n,one,more=one+'s')=>n+' '+(n===1?one:more);
const when=value=>value?formatDisplayDateTime(new Date(value)):'—';
const post=(session,id,path,body)=>sheetApi(SAVED_API+'/'+encodeURIComponent(id)+path,session,{method:'POST',body:JSON.stringify(body)});
export const sheetFixesApi={
 fix:(session,id,items,counts)=>post(session,id,'/fixes',{items,counts}).then(answer=>answer.fixes||{}),
 back:(session,id,keys,counts)=>post(session,id,'/fixes/back',{keys,counts}).then(answer=>answer.fixes||{}),
 giveLookup:(session,id,body)=>post(session,id,'/give-id/lookup',body),
 giveRequest:(session,id,body)=>post(session,id,'/give-id/request',body).then(answer=>answer.request),
 giveVerify:(session,id,body)=>post(session,id,'/give-id/verify',body),
};
const STATE_TONE={duty:'blue',noDuty:'orange',site:'purple',uncounted:'pink',vtc:'brown',double:'cyan',book:'teal',skip:'grey'};
const col=(key,label,extra={})=>({key,label,value:r=>r[key]===''||r[key]===undefined||r[key]===null?'—':r[key],...extra});

// The count table: every line has its Sr. No., and its figure is a button that opens the list behind it.
export function SummaryTable({lines,open,onOpen}){
 return <table className="asc-counts ssc-sum"><thead><tr><th scope="col" className="ssc-sum-sr">Sr. No.</th><th scope="col">Check</th><th scope="col" className="ssc-sum-count">Count</th></tr></thead><tbody>
  {lines.map(line=><tr key={line.key} className={open===line.key?'ssc-sum-open':undefined}>
   <td className="ssc-sum-sr">{line.sr}</td><th scope="row">{line.label}</th>
   <td><button type="button" className="ssc-sum-num" disabled={!line.count} aria-pressed={open===line.key} aria-label={'Sr. '+line.sr+' · '+line.label+' · '+line.count+(line.count?' · press to see the list':'')} onClick={()=>onOpen(line.key)}>{line.count}</button></td>
  </tr>)}
 </tbody></table>;
}

// The list behind one line of the summary, with what can be corrected from it, and under it the person pressed.
//   saved: the saved check (corrections are kept with it; a check that could not be saved only lists).
//   onFix(items), onBack(keys): Promise; onGiveId(row); onAbsent(lines): the Director OTP change of the page.
export function SummaryDrill({ReportSection,line,view,saved,fixes={},decisions={},decideColumn=null,openFix=null,onFix,onBack,onGiveId,onAbsent,onOpenDate}){
 const [ticked,setTicked]=React.useState({}),[picked,setPicked]=React.useState(''),[busy,setBusy]=React.useState(false),[error,setError]=React.useState('');
 const list=React.useMemo(()=>summaryList(line.key,view),[line.key,view]);
 if(!list)return null;
 const {result}=view,action=saved?summaryAction(line.key):'',single=line.kind==='name-other';
 const rows=list.rows.map(row=>({...row,decisionKey:line.kind?fixDecisionKey(row):'',decision:line.kind?decisions[fixDecisionKey(row)]||null:null,waiting:NAME_KINDS.includes(line.kind)&&row.row?fixes[fixKey('hr',row.row)]||null:null}));
 const chosen=rows.filter(row=>ticked[row.key]);
 const tick=(row,on)=>setTicked(all=>{const next=single?{}:{...all};if(on)next[row.key]=true;else delete next[row.key];return next;});
 const run=async work=>{setBusy(true);setError('');try{await work();setTicked({});}catch(failed){setError(failed.message);}setBusy(false);};
 const tickColumn={key:'pick',label:'Tick',value:()=>'',render:r=><input type="checkbox" aria-label={'Tick '+(r.id||r.name||r.rowLabel)} checked={Boolean(ticked[r.key])} disabled={busy} onClick={event=>event.stopPropagation()} onChange={event=>tick(r,event.target.checked)}/>};
 const waitingColumn={key:'waiting',label:'Correction',value:r=>r.waiting?'Sheet correct · waiting in HR Pulse · '+r.waiting.by:'Left',
  render:r=>r.waiting?<span className="ssc-decide-set"><b className="ssc-sum-wait">Sheet correct · waiting in HR Pulse</b><button type="button" className="ssc-undo" disabled={busy} title={'Marked by '+r.waiting.by+' · '+when(r.waiting.at)} onClick={event=>{event.stopPropagation();run(()=>onBack([fixKey('hr',r.row)]));}}>Take back</button></span>:'Left'};
 const giveColumn={key:'give',label:'Give the ID',value:()=>'',render:r=><button type="button" className="ssc-saved-open" onClick={event=>{event.stopPropagation();onGiveId(r);}}>Give the ID (OTP)</button>};
 const columns=[...(action==='names'||action==='absent'?[tickColumn]:[]),...list.columns.map(c=>col(c.key,c.label)),...(action==='names'?[waitingColumn]:[]),...(action==='id'?[giveColumn]:[]),
  ...(saved&&line.kind&&decideColumn&&action!=='names'?[decideColumn]:[])];
 const press=list.opens==='date'?row=>onOpenDate(row.date):list.opens?row=>setPicked(row.key===picked?'':row.key):saved&&line.kind&&openFix?openFix:undefined;
 const at=rows.find(row=>row.key===picked)||null;
 const person=at&&list.opens==='person'?result.rows.find(row=>String(row.row)===String(at.row)):null;
 const duties=at&&list.opens==='duties'?dutyLinesOf(view,at.number).map((duty,index)=>({...duty,key:'duty-'+index,dateLabel:dmy(duty.date),shiftLabel:shiftName(duty.shift)})):null;
 const hint=list.opens==='person'?' Press a line for that person day by day.':list.opens==='date'?' Press a date for its people in Step 3.':list.opens==='duties'?' Press a line for the duties of that person here.':'';
 const about={names:' Tick one line or many, then choose: Pulse-II correct (the sheet is read with the Pulse-II name) or Sheet correct (the name goes to HR Pulse to be corrected; it waits and is not counted as left).'+(single?' Another name on one EMP. ID may be a wrong ID: these are corrected one line at a time.':''),
  id:' Give the ID opens a window: the ID is given only with the OTP of '+GIVE_ID_OTP_NAME+', and the line is then compared day by day.',
  absent:' Tick one line or many, then choose: Pulse-II correct (the person worked here: read as a line of the sheet with P on the duty dates) or Sheet correct (the person did not work here: Make Absent with the OTP of '+GIVE_ID_OTP_NAME+').'}[action]||'';
 return <>
  <ReportSection key={'ssc-sum-'+line.key} title={'Summary · Sr. '+line.sr+' · '+line.label+' · '+rows.length} category="site-sheet-trip-card-summary"
   description={many(rows.length,'line')+'.'+hint+about} rows={rows} columns={columns} rowKey={r=>r.key} recordDateFilter={false} emptyMessage="Nothing here."
   rowClassName={r=>(r.waiting?'ssc-row-waiting':r.decision?.decision==='pass'?'tcv-row-passed':r.decision?.decision==='reject'?'tcv-row-rejected':'')+(picked===r.key?' report-row-picked':'')} onRowClick={press}/>
  {error&&<p className="asc-error" role="alert">{error}</p>}
  {action==='names'&&<div className="ssc-change-bar" role="group" aria-label="Correct the ticked names">
   <strong>{chosen.length?many(chosen.length,'line')+' ticked':'Tick the names to correct'}</strong>
   <button type="button" className="ssc-change-p" disabled={busy||!chosen.length} onClick={()=>run(()=>onFix(chosen.map(r=>({kind:'name',row:r.row,name:r.pulseName}))))}>Pulse-II correct{chosen.length?' · '+chosen.length:''}</button>
   <button type="button" className="ssc-sum-sheet" disabled={busy||!chosen.some(r=>!r.waiting)} onClick={()=>run(()=>onFix(chosen.filter(r=>!r.waiting).map(r=>({kind:'hr',row:r.row,now:r.pulseName}))))}>Sheet correct{chosen.some(r=>!r.waiting)?' · '+chosen.filter(r=>!r.waiting).length:''}</button>
   {!single&&<button type="button" className="ssc-ask-cancel" disabled={busy||!rows.length} onClick={()=>setTicked(Object.fromEntries(rows.slice(0,FIX_BATCH_MAX).map(r=>[r.key,true])))}>Tick all shown ({Math.min(rows.length,FIX_BATCH_MAX)})</button>}
   <button type="button" className="ssc-ask-cancel" disabled={busy||!chosen.length} onClick={()=>setTicked({})}>Clear ticks</button>
   <span className="ssc-ask-hint">Pulse-II correct: the sheet of this saved check is read with the name Pulse-II has; the site's own file is not changed. Sheet correct: Employee Master is changed only in HR Pulse, so the name is listed for HR; once HR Pulse is corrected the line drops off by itself. Neither changes attendance.</span>
  </div>}
  {action==='absent'&&<div className="ssc-change-bar" role="group" aria-label="Decide the ticked people who are not in the sheet">
   <strong>{chosen.length?many(chosen.length,'person','people')+' ticked':'Tick the people to decide'}</strong>
   <button type="button" className="ssc-change-p" disabled={busy||!chosen.length} onClick={()=>run(()=>onFix(chosen.map(r=>{const held=(result.notInSheet||[]).find(p=>String(p.number)===String(r.number));return {kind:'add',employeeId:r.id,name:r.pulseName,designation:r.designation,dates:held?.dates||[]};})))}>Pulse-II correct: the person worked here{chosen.length?' · '+chosen.length:''}</button>
   <button type="button" className="ssc-change-a" disabled={busy||!chosen.length} onClick={()=>onAbsent(chosen.flatMap(r=>dutyLinesOf(view,r.number)))}>Sheet correct: Make Absent (OTP){chosen.length?' · '+chosen.length:''}</button>
   <button type="button" className="ssc-ask-cancel" disabled={busy||!rows.length} onClick={()=>setTicked(Object.fromEntries(rows.slice(0,FIX_BATCH_MAX).map(r=>[r.key,true])))}>Tick all shown ({Math.min(rows.length,FIX_BATCH_MAX)})</button>
   <button type="button" className="ssc-ask-cancel" disabled={busy||!chosen.length} onClick={()=>setTicked({})}>Clear ticks</button>
   <span className="ssc-ask-hint">Pulse-II correct changes nothing in Pulse-II: the person is read as a line of this sheet. Sheet correct changes attendance and pay: every duty of the person here on these dates is not counted (the trip card stays), only with the OTP of {GIVE_ID_OTP_NAME}. If the card only names the wrong driver, correct it on Caliber ID Re-check instead.</span>
  </div>}
  {person&&<ReportSection key={'ssc-sum-person-'+person.row} title={'Summary · '+(person.name||person.id)+' · '+person.id+' · day by day'} category="site-sheet-trip-card-summary-person"
   description={(person.designation||person.pulse?.designation||'')+' · every date of the sheet, the mark beside Pulse-II.'+(person.remark?' '+person.remark:'')} rows={personDays(person).map(d=>({...d,dateLabel:dmy(d.date)}))}
   columns={[col('dateLabel','Date'),col('sheetSays','Sheet says'),col('pulseSays','Pulse-II says'),col('result','Result'),col('books','Trip cards / log books'),col('equipment','Equipment')]} rowKey={r=>r.id} rowClassName={r=>STATE_TONE[r.state]?'ssc-row-'+STATE_TONE[r.state]:''} recordDateFilter={false}/>}
  {duties&&<ReportSection key={'ssc-sum-duties-'+at.key} title={'Summary · '+(at.pulseName||at.id)+' · '+at.id+' · duties here, not in the sheet'} category="site-sheet-trip-card-summary-duties"
   description={many(duties.length,'duty','duties')+' on the compared dates at '+result.site+'.'} rows={duties} columns={[col('dateLabel','Date'),col('shiftLabel','Shift'),col('pulseSays','Pulse-II says'),col('books','Trip cards / log books'),col('equipment','Equipment')]} rowKey={r=>r.key} rowClassName={()=>'ssc-row-blue'} recordDateFilter={false} emptyMessage="No duty on a compared date."/>}
 </>;
}

// Give the ID (owner, 6 Dec 2026: "give with mohit chadda otp"). First the person and why, and "Send OTP"; then the six
// digits. Nothing changes until the OTP is entered. candidates: people of the site with a name close to the line's.
// Owner, 6 Dec 2026: "fetch option not given", "no detail of driver given from the sheet or from pulse-2". The window
// shows what the sheet says of the line; Fetch reads the ID in Employee Master (name, designation, site, status) and the
// person's trip cards here (dutiesOf(number)); the OTP is asked only for an ID that was fetched and found.
export function GiveIdDialog({session,checkId,line,candidates=[],dutiesOf=null,onDone,onCancel}){
 const [id,setId]=React.useState(''),[found,setFound]=React.useState(null),[reason,setReason]=React.useState(''),[sent,setSent]=React.useState(null),[otp,setOtp]=React.useState(''),[busy,setBusy]=React.useState(false),[error,setError]=React.useState('');
 const letters=reason.replace(/[^\p{L}]/gu,'').length,short=letters<GIVE_ID_REASON_MIN,given=id.trim().replace(/\s+/g,'');
 const run=async work=>{setBusy(true);setError('');try{await work();}catch(failed){setError(failed.message);}setBusy(false);};
 const fetchId=(value=given)=>run(async()=>{setFound(null);setFound({...await sheetFixesApi.giveLookup(session,checkId,{row:line.row,employeeId:value}),asked:value});});
 const ask=()=>run(async()=>{setOtp('');setSent(await sheetFixesApi.giveRequest(session,checkId,{row:line.row,employeeId:given,reason:reason.trim()}));});
 const verify=()=>run(async()=>{onDone(await sheetFixesApi.giveVerify(session,checkId,{request:sent.id,otp:otp.trim()}));});
 const person=found&&found.asked===given?found.person:null,refusal=person?found.refusal||'':'',ready=Boolean(person?.found)&&!refusal;
 const facts=found?.line||null,sheetP=facts?.marks?facts.present:line.sheetP,sheetA=facts?.marks?facts.absent:line.sheetA,kept=sheetP!==''&&sheetP!==undefined;
 const duties=person?.found&&dutiesOf?dutiesOf(person.number)||[]:null;
 return <div className="ssc-ask-back" onKeyDown={event=>{if(event.key==='Escape'&&!busy)onCancel();}}>
  <section role="dialog" aria-modal="true" aria-label="Give the EMP. ID with the OTP" className="ssc-ask">
   <h3>Give the EMP. ID to this line?</h3>
   <p><b>Row {line.row} of the sheet{line.name?' · '+line.name:''}</b></p>
   <div className="ssc-id-facts" aria-label="This line in the sheet">
    <b>From the sheet</b>
    <span>Name: {line.name||'not written'} · Designation: {facts?.designation||line.designation||'not written'}</span>
    <span>{kept?'Marks: P '+many(sheetP,'day')+' · A '+many(sheetA,'day')+(facts?.marks?' · other marks or blank '+facts.other+' · of '+many(facts.dates,'date')+(facts.firstP?' · first P '+dmy(facts.firstP)+', last P '+dmy(facts.lastP):''):''):'Marks: not kept in this saved check (saved before 6 Dec 2026).'}</span>
   </div>
   {!sent?<>
    {candidates.length>0&&<div className="ssc-id-people" role="radiogroup" aria-label="People of this site with a name like this, not in the sheet">
     <span className="ssc-ask-hint">People of this site with a name like this who are not in the sheet:</span>
     {candidates.map(person=><label key={person.number}><input type="radio" name="ssc-give-id" checked={given===idLabel('CMLL',person.number)} disabled={busy} onChange={()=>{setId(idLabel('CMLL',person.number));fetchId(idLabel('CMLL',person.number));}}/> {person.name} · {person.number}{person.designation?' · '+person.designation:''}</label>)}
    </div>}
    <div className="ssc-id-fetch">
     <label className="ssc-ask-field">EMP. ID<input className="ssc-id-input" autoFocus={!candidates.length} maxLength={40} value={id} disabled={busy} placeholder="CMPL12345" onChange={event=>setId(event.target.value.toUpperCase())} onKeyDown={event=>{if(event.key==='Enter'&&given&&!busy){event.preventDefault();fetchId();}}}/></label>
     <button type="button" className="ssc-saved-open" disabled={busy||!given} onClick={()=>fetchId()}>{busy&&!found?'Fetching…':'Fetch'}</button>
    </div>
    {person&&<div className={'ssc-id-facts '+(ready?person.atSite&&!person.left?'ssc-id-ok':'ssc-id-warn':'ssc-id-bad')} role="status" aria-label="This EMP. ID in Pulse-II">
     <b>From Pulse-II Employee Master · {person.id}</b>
     {person.found?<>
      <span>Name: {person.name||'not written'} · Designation: {person.designation||'not written'}</span>
      <span>Site: {person.siteLabel||'no site'} · {personStatus(person)}</span>
      {duties&&<span>Trip cards / duties here on the compared dates: {duties.length}{duties.length?' ('+duties.slice(0,6).map(duty=>dmy(duty.date)+' '+shiftName(duty.shift)).join(', ')+(duties.length>6?' and '+(duties.length-6)+' more':'')+')':''}{kept?' · the sheet marks P on '+many(sheetP,'day'):''}</span>}
     </>:<span>Not in Employee Master.</span>}
     {refusal&&<span className="ssc-id-refusal">{refusal}</span>}
    </div>}
    {!person&&<p className="ssc-ask-hint">Write the ID and press Fetch: the name, designation, site and trip cards of that person in Pulse-II are shown here before any OTP is asked.</p>}
    <label className="ssc-ask-field">Why does this ID belong to this line?<textarea rows={2} maxLength={300} value={reason} disabled={busy} onChange={event=>setReason(event.target.value)}/></label>
    <p className="ssc-ask-hint">{short?'Write at least '+GIVE_ID_REASON_MIN+' letters ('+letters+' so far).':'The ID is given only with the OTP of '+GIVE_ID_OTP_NAME+'. The line is then compared day by day with the trip cards of that person; nothing changes in Pulse-II attendance.'}</p>
   </>:<>
    <p role="status">EMP. ID <b>{given}</b>{person?.name?' ('+person.name+')':''}. The OTP was sent to <b>{sent.sentTo}</b>. It is valid {sent.minutes} minutes. Nothing changes until it is entered here.</p>
    <label className="ssc-ask-field">OTP (6 digits)<input autoFocus inputMode="numeric" maxLength={6} value={otp} disabled={busy} onChange={event=>setOtp(event.target.value.replace(/\D/g,''))} onKeyDown={event=>{if(event.key==='Enter'&&otp.length===6&&!busy)verify();}}/></label>
   </>}
   {error&&<p className="asc-error" role="alert">{error}</p>}
   <div className="ssc-ask-buttons">
    {!sent?<button type="button" className="ssc-saved-open" disabled={busy||short||!ready} title={ready?'':'Fetch the ID first'} onClick={ask}>{busy&&found?'Sending…':'Send OTP to '+GIVE_ID_OTP_NAME}</button>
     :<><button type="button" className="ssc-saved-open" disabled={busy||otp.length!==6} onClick={verify}>{busy?'Giving…':'Enter OTP and give the ID'}</button>
      <button type="button" className="ssc-ask-cancel" disabled={busy} onClick={ask}>Send a new OTP</button></>}
    <button type="button" className="ssc-ask-cancel" disabled={busy} onClick={onCancel}>Cancel</button>
   </div>
  </section>
 </div>;
}

// The corrections kept with the saved check: what the sheet is read as, what waits for HR Pulse. Each is taken back
// here, but for an EMP. ID given with the OTP (it is changed by giving the ID again, with the OTP).
export function FixesMade({ReportSection,fixes={},onBack}){
 const [busy,setBusy]=React.useState(''),[error,setError]=React.useState('');
 const rows=Object.entries(fixes).map(([key,fix])=>({key,line:fixRowLabel(key),what:fixWords(key,{...fix,by:''}),by:fix.by||'',atLabel:when(fix.at),given:key.startsWith('id|')}));
 if(!rows.length)return null;
 const back=async key=>{setBusy(key);setError('');try{await onBack([key]);}catch(failed){setError(failed.message);}setBusy('');};
 return <ReportSection title={'Corrections made from the summary · '+rows.length} category="site-sheet-trip-card-fixes-made"
  description={'Kept with this saved check; the stored sheet and the site\'s own file are not changed. "Sheet correct" names are for HR to correct in HR Pulse Employee Master. Download Excel lists them on the sheet "Sheet corrections".'}
  controls={error?<p className="asc-error" role="alert">{error}</p>:null}
  rows={rows} columns={[col('line','Line'),col('what','Correction'),col('by','By'),col('atLabel','When'),
   {key:'back',label:'Take back',value:()=>'',render:r=>r.given?<span className="ssc-ask-hint">Give the ID again (OTP)</span>:<button type="button" className="ssc-undo" disabled={Boolean(busy)} onClick={event=>{event.stopPropagation();back(r.key);}}>{busy===r.key?'Taking back…':'Take back'}</button>}]}
  rowKey={r=>r.key} recordDateFilter={false}/>;
}
