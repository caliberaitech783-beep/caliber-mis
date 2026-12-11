// Site Sheet vs Trip Card: ticked mismatch lines are changed in Pulse-II with ONE OTP of Mohit Chadda / Manish Chadda
// (owner, 6 Dec 2026). Rules: shared/site-sheet-otp-change.mjs; server: server/routes/hr-attendance-change.mjs (sheet*).
// The bar under Step 3 (how many are ticked, Make Present, Make Absent), the window that asks the reason, sends the OTP
// and takes it, and the list of the changes made here with Take back. In that list every change carries two colours
// (orange / black, red / black, purple / black for made Present; blue / green for made Absent), and a login that may see
// salary is told what the changes made come to.
import React from 'react';
import {dmy} from '../shared/attendance-sheet-check.mjs';
import {kindLabel} from '../shared/site-sheet-days.mjs';
import {SHEET_CHANGE_MAX,SHEET_CHANGE_REASON_MIN,SHEET_NO_CHANGE,SHEET_TONE_LEGEND,sheetChangeItem,sheetChangeKind,sheetChangeMoney,sheetChangePlan,sheetChangeTone,sheetDoneLineMoney,sheetDoneMoney,sheetDoneMoneyWords,sheetDoneWord,sheetLineRate,sheetLineSide,sheetMoneyWords,rupees} from '../shared/site-sheet-otp-change.mjs';
import {employeeNumber} from '../shared/hr-employee-master.mjs';
import {CORRECTION_OTP_NAME} from '../shared/roster-correction.mjs';
import {formatDisplayDateTime} from '../shared/date-time-format.mjs';
import {sheetApi} from './attendance-sheet-run.mjs';

export const CHANGES_API='/api/reports/manpower/site-sheet-changes';
const post=(session,path,body)=>sheetApi(CHANGES_API+path,session,{method:'POST',body:JSON.stringify(body)});
export const sheetChangesApi={
 // {list, money}: money is true for a login that may see the site's salary; each change then carries its per-day rate.
 list:(session,{site,from,to})=>sheetApi(CHANGES_API+'?'+new URLSearchParams({site,from,to}),session).then(answer=>({list:answer.changes||[],money:Boolean(answer.money)})),
 request:(session,body)=>post(session,'/request',body).then(answer=>answer.request),
 rates:(session,body)=>post(session,'/rates',body),
 verify:(session,id,otp)=>post(session,'/verify',{id,otp}).then(answer=>answer.done),
};
// Tentative loss / profit of lines at the salary master's per-day rate (shared/site-sheet-otp-change.mjs).
const numberOf=id=>employeeNumber(id)||'';
export const moneyOf=(lines,rates)=>sheetChangeMoney(lines,rates,numberOf);
// What one line says in the "Tentative amount" column.
export function lineMoneyWords(line,rates){
 if(SHEET_NO_CHANGE[line.kind])return 'Not changed with the OTP';
 const side=sheetLineSide(line.kind);
 if(side==='nil')return 'Nil: paid once, here or there';
 const rate=sheetLineRate(line,rates,numberOf);
 if(!rate)return 'No salary line';
 return side==='loss'?'Loss '+rupees(rate)+' if made Present':'Profit '+rupees(rate)+' if made Absent';
}
// The line above Step 3's bar: what all the lines of the check come to, each way.
export function MoneyLine({lines,rates}){
 const all=moneyOf(lines,rates);
 if(!all.lossLines&&!all.profitLines)return null;
 return <p className="ssc-money" role="status">
  {all.lossLines>0&&<span className="ssc-money-loss">If every orange and red line is made Present: <b>tentative loss {rupees(all.loss)}</b> ({many(all.lossLines,'day')})</span>}
  {all.profitLines>0&&<span className="ssc-money-profit">If every blue line is made Absent: <b>tentative profit {rupees(all.profit)}</b> ({many(all.profitLines,'day')})</span>}
  <small>One day at the person's own per-day rate (HPC wage rate, or fixed salary ÷ the month's days). PF, OT, mess and deductions are not counted{all.unknown?'; '+many(all.unknown,'line')+' with no salary line not counted':''}.</small>
 </p>;
}
const many=(n,one,more=one+'s')=>n+' '+(n===1?one:more);
// The two colours of a change: the colour of the line it was made from, then black (made Present) or green (made Absent).
export function DualChip({change,label=''}){
 const tone=sheetChangeTone(change),letter=tone.to==='green'?'A':'P';
 return <span className="ssc-dual" title={tone.label}><i className={'ssc-dual-'+tone.from} aria-hidden="true"/><i className={'ssc-dual-'+tone.to} aria-hidden="true">{letter}</i><span>{label||tone.label}</span></span>;
}
// What the changes made come to, for a login that may see the site's salary (the server sends no rate to anyone else).
export function DoneMoneyLine({changes}){
 const words=sheetDoneMoneyWords(sheetDoneMoney(changes));
 if(!words)return null;
 return <p className="ssc-money ssc-money-done" role="status"><span><b>Changed with the Director OTP:</b> {words}</span>
  <small>One day at the person's own per-day rate, as the tentative figures before a change. PF, OT, mess and deductions are not counted.</small></p>;
}
const SHIFT_WORD={S1:'Shift A',S2:'Shift B',S3:'Shift C',D:'Day',N:'Night'};
const TITLE={P:'Make Present (A → P)',A:'Make Absent (P → A)',back:'Take back'};
const DOES={
 P:'A Present entry is made in Pulse-II for each line: no trip card, no trips, no OT. A line whose trip card is at another site is made present here and that duty is not counted there, so the person is present once.',
 A:'The trip card stays with its trips and hours; only its attendance is not counted.',
 back:'Each change is taken back: attendance is again what the trip cards say. A line made Present whose trip card is at another site is taken back whole: both of its changes go together.'};

// The bar under Step 3: what is ticked and what can be done with it.
export function ChangeBar({ticked,shown,rates=null,onTickShown,onClear,onAsk}){
 const money=rates&&ticked.length?sheetMoneyWords(moneyOf(ticked,rates)):'';
 const n=ticked.length,toP=sheetChangePlan(ticked,'P').change.length,toA=sheetChangePlan(ticked,'A').change.length;
 return <div className="ssc-change-bar" role="group" aria-label="Change the ticked lines with the Director OTP">
  <strong>{n?many(n,'line')+' ticked':'Tick lines to change them in Pulse-II'}</strong>
  {money&&<b className="ssc-money-ticked">{money}</b>}
  <button type="button" className="ssc-change-p" disabled={!toP} onClick={()=>onAsk('P')}>Make Present (A → P){toP?' · '+toP:''}</button>
  <button type="button" className="ssc-change-a" disabled={!toA} onClick={()=>onAsk('A')}>Make Absent (P → A){toA?' · '+toA:''}</button>
  <button type="button" className="ssc-ask-cancel" disabled={!shown} onClick={onTickShown}>Tick all shown ({shown})</button>
  <button type="button" className="ssc-ask-cancel" disabled={!n} onClick={onClear}>Clear ticks</button>
  <span className="ssc-ask-hint">One OTP of {CORRECTION_OTP_NAME} changes every ticked line, also on a locked day. Up to {SHEET_CHANGE_MAX} lines at a time.</span>
 </div>;
}

// to: 'P' | 'A' (lines: the ticked mismatch lines) or 'back' (changes: the ticked changes of the list).
// Owner, 6 Dec 2026 ("no detail of driver given"): the window lists every person, date and shift the OTP changes, not
// only how many.
export function OtpChangeDialog({session,site,to,lines=[],changes=[],rates=null,onDone,onCancel}){
 const back=to==='back';
 const plan=React.useMemo(()=>back?{change:changes,skip:[]}:sheetChangePlan(lines,to),[back,changes,lines,to]);
 const [reason,setReason]=React.useState(''),[sent,setSent]=React.useState(null),[otp,setOtp]=React.useState(''),[busy,setBusy]=React.useState(false),[error,setError]=React.useState('');
 const letters=reason.replace(/[^\p{L}]/gu,'').length,short=letters<SHEET_CHANGE_REASON_MIN,n=plan.change.length,tooMany=n>SHEET_CHANGE_MAX;
 const run=async work=>{setBusy(true);setError('');try{await work();}catch(failed){setError(failed.message);}setBusy(false);};
 const ask=()=>run(async()=>{setOtp('');setSent(await sheetChangesApi.request(session,{site,reason:reason.trim(),items:back?plan.change.map(c=>({changeId:c.id})):plan.change.map(line=>sheetChangeItem(line,to))}));});
 const verify=()=>run(async()=>{onDone(await sheetChangesApi.verify(session,sent.id,otp.trim()));});
 const byKind=back?[]:[...new Set(plan.change.map(l=>l.kind))].map(kind=>plan.change.filter(l=>l.kind===kind).length+' '+kindLabel(kind));
 return <div className="ssc-ask-back" onKeyDown={event=>{if(event.key==='Escape'&&!busy)onCancel();}}>
  <section role="dialog" aria-modal="true" aria-label={TITLE[to]} className="ssc-ask ssc-ask-wide">
   <h3>{TITLE[to]} · {many(n,back?'change':'line')} · {site}</h3>
   {byKind.length>0&&<p>{byKind.join(' · ')}</p>}
   <p>{DOES[to]}</p>
   {rates&&!back&&sheetMoneyWords(moneyOf(plan.change,rates))&&<p className="ssc-money-ticked">{sheetMoneyWords(moneyOf(plan.change,rates))}</p>}
   {plan.skip.length>0&&<p className="ssc-ask-hint">{many(plan.skip.length,'ticked line')} will not change: {[...new Set(plan.skip.map(s=>s.why))].join(' ')}</p>}
   {n>0&&<div className="ssc-otp-people" role="region" aria-label="The people this OTP changes" tabIndex={0}>
    <table><caption>{back?'The changes this OTP takes back':'The people this OTP changes'} · {n}</caption>
     <thead><tr><th scope="col">Sr.</th><th scope="col">EMP. ID</th><th scope="col">Name</th>{!back&&<th scope="col">Designation</th>}<th scope="col">Date</th><th scope="col">Shift</th>{!back&&<><th scope="col">Sheet says</th><th scope="col">Pulse-II says</th><th scope="col">Trip cards</th></>}<th scope="col">{back?'Taken back':'Becomes'}</th></tr></thead>
     <tbody>{plan.change.map((l,index)=>back
      ?<tr key={l.id}><td>{index+1}</td><td>{l.employeeId}</td><td>{l.employeeName||'—'}</td><td>{dmy(l.date)}</td><td>{SHIFT_WORD[l.shift]||l.shift||'—'}</td><td>{sheetDoneWord(l)}</td></tr>
      :<tr key={index}><td>{index+1}</td><td>{l.id}</td><td>{l.pulseName||l.name||'—'}</td><td>{l.designation||'—'}</td><td>{dmy(l.date)}</td><td>{SHIFT_WORD[l.shift]||l.shift||'—'}</td><td>{l.sheetSays||'—'}</td><td>{l.pulseSays||'—'}</td><td>{l.books||'—'}</td><td><b>{to==='P'?'Present':'Absent'}</b></td></tr>)}</tbody>
    </table>
   </div>}
   {tooMany&&<p className="asc-error" role="alert">Up to {SHEET_CHANGE_MAX} lines are changed with one OTP. Tick fewer lines.</p>}
   {!sent?<>
    <label className="ssc-ask-field">Why is this attendance changed?<textarea autoFocus rows={3} maxLength={500} value={reason} disabled={busy} onChange={event=>setReason(event.target.value)}/></label>
    <p className="ssc-ask-hint">{short?'Write at least '+SHEET_CHANGE_REASON_MIN+' letters ('+letters+' so far).':'The reason goes to '+CORRECTION_OTP_NAME+' with the OTP and is kept for audit.'}</p>
   </>:<>
    <p role="status">The OTP was sent to <b>{sent.sentTo}</b>. It is valid {sent.minutes} minutes. Nothing changes until it is entered here.</p>
    <label className="ssc-ask-field">OTP (6 digits)<input autoFocus inputMode="numeric" maxLength={6} value={otp} disabled={busy} onChange={event=>setOtp(event.target.value.replace(/\D/g,''))} onKeyDown={event=>{if(event.key==='Enter'&&otp.length===6&&!busy)verify();}}/></label>
   </>}
   {error&&<p className="asc-error" role="alert">{error}</p>}
   <div className="ssc-ask-buttons">
    {!sent?<button type="button" className="ssc-saved-open" disabled={busy||short||!n||tooMany} onClick={ask}>{busy?'Sending…':'Send OTP to '+CORRECTION_OTP_NAME}</button>
     :<><button type="button" className="ssc-saved-open" disabled={busy||otp.length!==6} onClick={verify}>{busy?'Changing…':'Enter OTP and change '+many(n,back?'change':'line')}</button>
      <button type="button" className="ssc-ask-cancel" disabled={busy} onClick={ask}>Send a new OTP</button></>}
    <button type="button" className="ssc-ask-cancel" disabled={busy} onClick={onCancel}>Cancel</button>
   </div>
  </section>
 </div>;
}

// The changes made from this screen for the site and dates, with Take back (the same OTP).
export function ChangesMade({ReportSection,site,period,changes,money=false,ticked,onTick,onTakeBack}){
 const rows=changes.map(c=>({...c,dateLabel:dmy(c.date),shiftLabel:SHIFT_WORD[c.shift]||c.shift,colour:sheetChangeTone(c).label,change:sheetDoneWord(c),amount:money?sheetDoneLineMoney(c):'',when:c.at?formatDisplayDateTime(new Date(c.at)):'—'}));
 const text=key=>r=>r[key]||'—',picked=changes.filter(c=>ticked[c.id]);
 // A purple line is two changes that are taken back together: a tick on one ticks the other.
 const pairOf=c=>sheetChangeKind(c)==='away'?changes.find(o=>o.id!==c.id&&sheetChangeKind(o)==='away'&&o.employeeId===c.employeeId&&o.date===c.date&&o.shift===c.shift):null;
 const tick=(row,on)=>{onTick(row.id,on);const pair=pairOf(row);if(pair)onTick(pair.id,on);};
 const columns=[{key:'pick',label:'Tick',value:()=>'',render:r=><input type="checkbox" aria-label={'Tick '+r.employeeId+' '+r.dateLabel} checked={Boolean(ticked[r.id])} onChange={event=>tick(r,event.target.checked)}/>},
  {key:'colour',label:'Colour',value:text('colour'),render:r=><DualChip change={r}/>},
  {key:'dateLabel',label:'Date',value:r=>r.date,render:r=>r.dateLabel},{key:'site',label:'Site',value:text('site')},{key:'shiftLabel',label:'Shift',value:text('shiftLabel')},{key:'employeeId',label:'EMP. ID',value:text('employeeId')},
  {key:'employeeName',label:'Name',value:text('employeeName')},{key:'change',label:'Change',value:text('change')},...(money?[{key:'amount',label:'Tentative amount',value:text('amount')}]:[]),{key:'reason',label:'Reason',value:text('reason')},
  {key:'by',label:'Asked by',value:text('by')},{key:'otpFrom',label:'OTP of',value:text('otpFrom')},{key:'when',label:'Changed on',value:r=>r.at||'',render:r=>r.when}];
 return <section className="ssc-changes" aria-label="Changed with the Director OTP">
  <ReportSection title={'Changed with the Director OTP · '+site+' · '+period+' · '+many(changes.length,'change')} category="site-sheet-trip-card-changes" description={'Attendance changed from this screen with the OTP of '+CORRECTION_OTP_NAME+'. A → P is a Present entry (no trip card); P → A keeps the trip card and does not count its attendance. Every change shows two colours: the colour of its line, then black for made Present or green for made Absent. A line made Present whose trip card is at another site shows both of its changes, and both are taken back together. Tick changes and press Take back to put attendance back to what the trip cards say (the same OTP).'}
   rows={rows} columns={columns} rowKey={r=>r.id} recordDateFilter={false} emptyMessage="No change yet."
   controls={<p className="ssc-dual-legend">{SHEET_TONE_LEGEND.map(item=><DualChip key={item.kind} change={item} label={item.text}/>)}</p>}/>
  <div className="ssc-change-bar"><strong>{picked.length?many(picked.length,'change')+' ticked':'Tick changes to take them back'}</strong>
   <button type="button" className="ssc-change-a" disabled={!picked.length} onClick={()=>onTakeBack(picked)}>Take back{picked.length?' · '+picked.length:''} (OTP)</button></div>
 </section>;
}
