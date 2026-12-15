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
import {SHEET_DECISIONS,decisionChoices,decisionDayChange,decisionLabel} from '../shared/roster-sheet-decision.mjs';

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
// The rupees of decided lines (15 Dec 2026): P = 1 day, P + OT = 2 days, at the person's own day rate, against what the trip
// cards gave. {loss,lossLines,profit,profitLines,unknown}.
export function decisionMoney(lines,rates){
 const sum={loss:0,lossLines:0,profit:0,profitLines:0,unknown:0};
 for(const line of lines||[]){
  const days=decisionDayChange(line.kind,line.decision);if(!days)continue;
  const rate=sheetLineRate(line,rates,numberOf),side=days>0?'loss':'profit';
  sum[side+'Lines']++;if(rate)sum[side]+=rate*Math.abs(days);else sum.unknown++;
 }
 return {...sum,loss:Math.round(sum.loss),profit:Math.round(sum.profit)};
}
const decisionMoneyWords=money=>[money.lossLines?`Tentative loss ${rupees(money.loss)} (${money.lossLines} line${money.lossLines===1?'':'s'})`:'',money.profitLines?`Tentative saving ${rupees(money.profit)} (${money.profitLines} line${money.profitLines===1?'':'s'})`:'',
 money.unknown?`${money.unknown} with no salary line, not counted`:''].filter(Boolean).join(' · ');
// What one line says in the "Tentative amount" column: of its decision when it has one.
export function lineMoneyWords(line,rates){
 if(SHEET_NO_CHANGE[line.kind])return 'Not changed with the OTP';
 if(decisionChoices(line.kind).length){
  const choice=line.decision||decisionChoices(line.kind)[0],days=decisionDayChange(line.kind,choice),rate=sheetLineRate(line,rates,numberOf);
  if(!days)return 'Nil: paid once';
  return !rate?'No salary line':(days>0?'Loss ':'Saving ')+rupees(rate*Math.abs(days))+' if '+decisionLabel(choice);
 }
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
const TITLE={P:'Make Present (A → P)',A:'Make Absent (P → A)',decide:'Decide for the Final Attendance Roster',back:'Take back'};
const DOES={
 decide:'Each line is decided as chosen below, for the Final Attendance Roster only (and so the salary): A → P is one day, P + OT (double duty) one day and one OT day, A no day, remove OT keeps the day without its OT. The trip cards, their trips and hours, the register and the reports stay as they are. A line whose trip card is at another site is made present here and A there, so the person is paid once.',
 P:'A Present entry is made in Pulse-II for each line: no trip card, no trips, no OT. A line whose trip card is at another site is made present here and that duty is not counted there, so the person is present once.',
 A:'The trip card stays with its trips and hours; only its attendance is not counted.',
 back:'Each change is taken back: attendance is again what the trip cards say. A line made Present whose trip card is at another site is taken back whole: both of its changes go together.'};

// The bar under Step 3 (owner, 15 Dec 2026): what is ticked, the decision set for all ticked lines at once, and the OTP.
// Each line keeps its own decision (the Decision column of Step 3); onSet(decision) sets it on the ticked lines that can take it.
export function ChangeBar({ticked,shown,rates=null,onTickShown,onClear,onAsk,onSet=()=>{}}){
 const decided=ticked.filter(l=>decisionChoices(l.kind).includes(l.decision));
 const money=rates&&decided.length?decisionMoneyWords(decisionMoney(decided,rates)):'';
 const n=ticked.length,can=decision=>ticked.some(l=>decisionChoices(l.kind).includes(decision));
 return <div className="ssc-change-bar" role="group" aria-label="Decide the ticked lines for the Final Attendance Roster with the Director OTP">
  <strong>{n?many(n,'line')+' ticked':'Tick lines and choose the decision of each'}</strong>
  {money&&<b className="ssc-money-ticked">{money}</b>}
  <span className="ssc-decide-set" role="group" aria-label="Set the ticked lines to">
   <span className="ssc-ask-hint">Set ticked to:</span>
   {Object.keys(SHEET_DECISIONS).map(decision=><button key={decision} type="button" className="ssc-ask-cancel" disabled={!can(decision)} onClick={()=>onSet(decision)}>{decisionLabel(decision)}</button>)}
  </span>
  <button type="button" className="ssc-change-p" disabled={!decided.length} onClick={()=>onAsk('decide')}>Send for the Director OTP{decided.length?' · '+decided.length:''}</button>
  <button type="button" className="ssc-ask-cancel" disabled={!shown} onClick={onTickShown}>Tick all shown ({shown})</button>
  <button type="button" className="ssc-ask-cancel" disabled={!n} onClick={onClear}>Clear ticks</button>
  <span className="ssc-ask-hint">Only the Final Attendance Roster changes; the trip cards stay as they are. One OTP of {CORRECTION_OTP_NAME} decides every ticked line, also on a locked day. Up to {SHEET_CHANGE_MAX} lines at a time.</span>
 </div>;
}
// What the server is sent for a decided line.
const decisionItem=line=>({decision:line.decision,kind:line.kind,employeeId:String(line.id||'').trim(),name:String(line.pulseName||line.name||'').trim(),date:line.date,sheetSays:line.sheetSays||'',remark:line.remark||'',
 ...(line.kind==='away'?{awaySite:String(line.site||'').trim()}:{})});

// to: 'P' | 'A' (lines: the ticked mismatch lines) or 'back' (changes: the ticked changes of the list).
// Owner, 6 Dec 2026 ("no detail of driver given"): the window lists every person, date and shift the OTP changes, not
// only how many.
export function OtpChangeDialog({session,site,to,lines=[],changes=[],rates=null,onDone,onCancel}){
 const back=to==='back',decide=to==='decide';
 // Owner, 15 Dec 2026: the decision can still be changed here, line by line, before the OTP is sent; each line has its remark.
 const [own,setOwn]=React.useState(()=>Object.fromEntries(lines.map((l,i)=>[i,{decision:l.decision,remark:''}])));
 const decidedLines=React.useMemo(()=>decide?lines.map((l,i)=>({...l,decision:own[i]?.decision||l.decision,remark:own[i]?.remark||'',at:i})).filter(l=>decisionChoices(l.kind).includes(l.decision)):[],[decide,lines,own]);
 const plan=React.useMemo(()=>back?{change:changes,skip:[]}:decide?{change:decidedLines,skip:lines.filter(l=>!decisionChoices(l.kind).length).map(line=>({line,why:SHEET_NO_CHANGE[line.kind]||'This line is not decided here.'}))}:sheetChangePlan(lines,to),[back,decide,changes,lines,to,decidedLines]);
 const [reason,setReason]=React.useState(''),[sent,setSent]=React.useState(null),[otp,setOtp]=React.useState(''),[busy,setBusy]=React.useState(false),[error,setError]=React.useState('');
 const letters=reason.replace(/[^\p{L}]/gu,'').length,short=letters<SHEET_CHANGE_REASON_MIN,n=plan.change.length,tooMany=n>SHEET_CHANGE_MAX;
 const run=async work=>{setBusy(true);setError('');try{await work();}catch(failed){setError(failed.message);}setBusy(false);};
 // A decision made earlier is taken back by its id (decisionId), an earlier Present entry or absent by its change (changeId).
 const items=()=>back?plan.change.map(c=>c.decision?{decisionId:c.id}:{changeId:c.id}):decide?plan.change.map(decisionItem):plan.change.map(line=>sheetChangeItem(line,to));
 const ask=()=>run(async()=>{setOtp('');setSent(await sheetChangesApi.request(session,{site,reason:reason.trim(),items:items()}));});
 const setLine=(i,patch)=>{if(!sent)setOwn(all=>({...all,[i]:{...all[i],...patch}}));};
 const counts=decide?Object.keys(SHEET_DECISIONS).map(d=>[d,plan.change.filter(l=>l.decision===d).length]).filter(([,c])=>c):[];
 const verify=()=>run(async()=>{onDone(await sheetChangesApi.verify(session,sent.id,otp.trim()));});
 const byKind=back||decide?[]:[...new Set(plan.change.map(l=>l.kind))].map(kind=>plan.change.filter(l=>l.kind===kind).length+' '+kindLabel(kind));
 return <div className="ssc-ask-back" onKeyDown={event=>{if(event.key==='Escape'&&!busy)onCancel();}}>
  <section role="dialog" aria-modal="true" aria-label={TITLE[to]} className="ssc-ask ssc-ask-wide">
   <h3>{TITLE[to]} · {many(n,back?'change':'line')} · {site}</h3>
   {byKind.length>0&&<p>{byKind.join(' · ')}</p>}
   {counts.length>0&&<p className="ssc-decide-split">{counts.map(([d,c])=>c+' · '+decisionLabel(d)).join('   ')}</p>}
   <p>{DOES[to]}</p>
   {rates&&!back&&!decide&&sheetMoneyWords(moneyOf(plan.change,rates))&&<p className="ssc-money-ticked">{sheetMoneyWords(moneyOf(plan.change,rates))}</p>}
   {rates&&decide&&decisionMoneyWords(decisionMoney(plan.change,rates))&&<p className="ssc-money-ticked">{decisionMoneyWords(decisionMoney(plan.change,rates))} · P = 1 day, P + OT = 2 days at the person's own rate</p>}
   {plan.skip.length>0&&<p className="ssc-ask-hint">{many(plan.skip.length,'ticked line')} will not change: {[...new Set(plan.skip.map(s=>s.why))].join(' ')}</p>}
   {n>0&&<div className="ssc-otp-people" role="region" aria-label="The people this OTP changes" tabIndex={0}>
    <table><caption>{back?'The changes this OTP takes back':'The people this OTP changes'} · {n}</caption>
     <thead><tr><th scope="col">Sr.</th><th scope="col">EMP. ID</th><th scope="col">Name</th>{!back&&<th scope="col">Designation</th>}<th scope="col">Date</th>{!decide&&<th scope="col">Shift</th>}{!back&&<><th scope="col">Sheet says</th><th scope="col">Pulse-II says</th>{!decide&&<th scope="col">Trip cards</th>}</>}<th scope="col">{back?'Taken back':decide?'Decision':'Becomes'}</th>{decide&&<th scope="col">Remark (optional)</th>}</tr></thead>
     <tbody>{plan.change.map((l,index)=>back
      ?<tr key={l.id}><td>{index+1}</td><td>{l.employeeId}</td><td>{l.employeeName||'—'}</td><td>{dmy(l.date)}</td><td>{SHIFT_WORD[l.shift]||l.shift||'—'}</td><td>{sheetDoneWord(l)}</td></tr>
      :decide?<tr key={l.at}><td>{index+1}</td><td>{l.id}</td><td>{l.pulseName||l.name||'—'}</td><td>{l.designation||'—'}</td><td>{dmy(l.date)}</td><td>{l.sheetSays||'—'}</td><td>{l.pulseSays||'—'}</td>
       <td><select className="ssc-decision" aria-label={'Decision for '+l.id+' '+dmy(l.date)} value={l.decision} disabled={busy||Boolean(sent)} onChange={event=>setLine(l.at,{decision:event.target.value})}>{decisionChoices(l.kind).map(choice=><option key={choice} value={choice}>{decisionLabel(choice)}</option>)}</select></td>
       <td><input className="ssc-remark" aria-label={'Remark for '+l.id+' '+dmy(l.date)} maxLength={300} value={l.remark} disabled={busy||Boolean(sent)} placeholder="Remark" onChange={event=>setLine(l.at,{remark:event.target.value})}/></td></tr>
      :<tr key={index}><td>{index+1}</td><td>{l.id}</td><td>{l.pulseName||l.name||'—'}</td><td>{l.designation||'—'}</td><td>{dmy(l.date)}</td><td>{SHIFT_WORD[l.shift]||l.shift||'—'}</td><td>{l.sheetSays||'—'}</td><td>{l.pulseSays||'—'}</td><td>{l.books||'—'}</td><td><b>{to==='P'?'Present':'Absent'}</b></td></tr>)}</tbody>
    </table>
   </div>}
   {tooMany&&<p className="asc-error" role="alert">Up to {SHEET_CHANGE_MAX} lines are changed with one OTP. Tick fewer lines.</p>}
   {!sent?<>
    <label className="ssc-ask-field">{decide?'Why are these days decided? (for every line; each line may have its own remark above)':'Why is this attendance changed?'}<textarea autoFocus rows={3} maxLength={500} value={reason} disabled={busy} onChange={event=>setReason(event.target.value)}/></label>
    <p className="ssc-ask-hint">{short?'Write at least '+SHEET_CHANGE_REASON_MIN+' letters ('+letters+' so far).':'The reason goes to '+CORRECTION_OTP_NAME+' with the OTP and is kept for audit.'}</p>
   </>:<>
    <p role="status">The OTP was sent to <b>{sent.sentTo}</b>. It is valid {sent.minutes} minutes. Nothing changes until it is entered here.</p>
    <label className="ssc-ask-field">OTP (6 digits)<input autoFocus inputMode="numeric" maxLength={6} value={otp} disabled={busy} onChange={event=>setOtp(event.target.value.replace(/\D/g,''))} onKeyDown={event=>{if(event.key==='Enter'&&otp.length===6&&!busy)verify();}}/></label>
   </>}
   {error&&<p className="asc-error" role="alert">{error}</p>}
   <div className="ssc-ask-buttons">
    {!sent?<button type="button" className="ssc-saved-open" disabled={busy||short||!n||tooMany} onClick={ask}>{busy?'Sending…':'Send OTP to '+CORRECTION_OTP_NAME}</button>
     :<><button type="button" className="ssc-saved-open" disabled={busy||otp.length!==6} onClick={verify}>{busy?'Changing…':(decide?'Enter OTP and decide ':'Enter OTP and change ')+many(n,back?'change':'line')}</button>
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
  <ReportSection title={'Changed with the Director OTP · '+site+' · '+period+' · '+many(changes.length,'change')} category="site-sheet-trip-card-changes" description={'Attendance changed from this screen with the OTP of '+CORRECTION_OTP_NAME+'. From 15 Dec 2026 a line is decided for the Final Attendance Roster only (A → P, P + OT, A or remove OT): the trip cards and the register stay as they are. Before that, A → P was a Present entry (no trip card) and P → A kept the trip card and did not count its attendance. Every change shows two colours: the colour of its line, then black for made or kept present or green for made Absent. A line whose trip card is at another site shows both of its changes, and both are taken back together. Tick changes and press Take back (the same OTP).'}
   rows={rows} columns={columns} rowKey={r=>r.id} recordDateFilter={false} emptyMessage="No change yet."
   controls={<p className="ssc-dual-legend">{SHEET_TONE_LEGEND.map(item=><DualChip key={item.kind} change={item} label={item.text}/>)}</p>}/>
  <div className="ssc-change-bar"><strong>{picked.length?many(picked.length,'change')+' ticked':'Tick changes to take them back'}</strong>
   <button type="button" className="ssc-change-a" disabled={!picked.length} onClick={()=>onTakeBack(picked)}>Take back{picked.length?' · '+picked.length:''} (OTP)</button></div>
 </section>;
}
