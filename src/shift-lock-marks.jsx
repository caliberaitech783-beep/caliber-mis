import React,{useCallback,useEffect,useState} from 'react';
import {lockDeadlineCsv,lockDeadlineDate,indiaClock,LOCK_DEADLINE_HOURS} from '../shared/shift-lock-deadline.mjs';

// A39 10-hour lock deadline (owner, 28 Dec 2026): the negative marks of a month, a total per MIS Head, the list as a
// file for Excel, and the owner cancelling a mark with a reason.
const thisMonth=()=>new Date(Date.now()+5.5*3600000).toISOString().slice(0,7);

export default function ShiftLockMarks({request,busy,setBusy,setError,setNotice}){
 const [month,setMonth]=useState(thisMonth),[card,setCard]=useState(null);
 const load=useCallback(value=>request('/shift-report/marks?month='+encodeURIComponent(value)).then(setCard).catch(e=>setError(e.message)),[request,setError]);
 useEffect(()=>{void load(month);},[load,month]);
 const cancel=async row=>{
  const reason=window.prompt(`Cancel the negative mark of ${row.site}, ${lockDeadlineDate(row.date)} ${row.shiftLabel}?\nWrite the reason. The mark and the reason stay on record.`);
  if(reason===null)return;
  setBusy(true);setError('');
  try{setCard(await request('/shift-report/marks/cancel','POST',{site:row.site,date:row.date,shift:row.shift,reason}));setNotice('The mark is cancelled. It stays in the list with the reason.');}
  catch(e){setError(e.message);}finally{setBusy(false);}
 };
 const download=()=>{
  const link=document.createElement('a');link.href=URL.createObjectURL(new Blob(['\ufeff'+lockDeadlineCsv(card)],{type:'text/csv;charset=utf-8'}));
  link.download=`Lock deadline marks ${card.month}.csv`;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000);
 };
 return <>
  <h3>3. {LOCK_DEADLINE_HOURS}-hour lock deadline · negative marks</h3>
  <p>A shift dated from {card?lockDeadlineDate(card.from):'01-01-27'} must be locked within {LOCK_DEADLINE_HOURS} hours of its end in the Shift Master. A shift that is not, or that has no batch, gets one negative mark against the site&apos;s MIS Head (the person written as MIS Head for the site in the list above) and one Telegram message to the site&apos;s channel, the MIS Head and the owner. A batch locked in time and reopened later is not marked.</p>
  <p className="automation-actions"><label>Month <input type="month" value={month} min="2027-01" onChange={event=>setMonth(event.target.value||thisMonth())}/></label>{' '}
   <button type="button" disabled={!card||!card.rows.length} onClick={download}>Download for Excel</button></p>
  {card&&!card.rows.length&&<p className="automation-note">No negative mark in this month.</p>}
  {card&&card.totals.length>0&&<div className="automation-table"><table>
   <thead><tr><th>MIS Head</th><th>Site</th><th>Negative marks</th><th>Still not locked</th><th>Hours late in all</th><th>Cancelled</th></tr></thead>
   <tbody>{card.totals.map(total=><tr key={total.misHead+'|'+total.site}><td>{total.misHead||'Not in the list'}</td><td>{total.site}</td><td className={total.marks?'shift-people-waiting':''}><b>{total.marks}</b></td><td>{total.open}</td><td>{total.hoursLate}</td><td>{total.cancelled}</td></tr>)}</tbody>
  </table></div>}
  {card&&card.rows.length>0&&<div className="automation-table"><table>
   <thead><tr><th>Site</th><th>Date</th><th>Shift</th><th>MIS Head</th><th>Deadline</th><th>Locked at</th><th>Hours late</th><th>Status</th><th></th></tr></thead>
   <tbody>{card.rows.map(row=><tr key={row.siteKey+row.date+row.shift}><td>{row.site}</td><td>{lockDeadlineDate(row.date)}</td><td>{row.shiftLabel}</td><td>{row.misHead||'Not in the list'}</td>
    <td>{indiaClock(row.deadline)}</td><td>{row.lockedAt?indiaClock(row.lockedAt):'Not locked'}</td><td>{row.hoursLate}</td>
    <td className={row.counted?'shift-people-waiting':''}>{row.counted?'Negative mark':`Cancelled by ${row.cancelledBy}: ${row.cancelReason}`}</td>
    <td>{row.counted&&card.canCancel&&<button type="button" disabled={busy} onClick={()=>void cancel(row)}>Cancel mark</button>}</td></tr>)}</tbody>
  </table></div>}
  {card&&!card.canCancel&&card.rows.length>0&&<p className="automation-note">Only the owner can cancel a mark.</p>}
 </>;
}
