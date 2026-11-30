// Employee Master copied from HR Pulse every minute (owner, 23 Nov 2026; server/services/hr-employee-minute-copy.mjs).
// Under the masters table on Sync all masters: whether the copy runs, why it stopped, and the changes it holds
// for a person to look at. A changed name can be accepted here; everything else is corrected in HR Pulse.
import React,{useState} from 'react';
import {SortableHeader,sortRows,nextSort} from './sortable-table.jsx';
import ActionsTable from './actions-table.jsx';

const when=value=>value?new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}):'';
const ACCEPTABLE=new Set(['other-name','old-person']);
const n=value=>Number(value||0).toLocaleString('en-IN');
// The three tables sort by a heading (owner, 30 Nov 2026, sorting audit): a moment or a date by its time, the rest as shown.
// The Action column of the held changes stays plain.
const stamp=value=>Date.parse(value)||'';
const NO_SORT={key:'',direction:'asc'};
const useHeadingSort=()=>{const [sort,setSort]=useState(NO_SORT);return [sort,key=>setSort(current=>nextSort(current,key))];};
const headings=(list,sort,onSort)=>list.map(([key,label])=><SortableHeader key={key} label={label} sortKey={key} sort={sort} onSort={onSort} filterIcon={false}/>);

// Closed batches on their way to HR Pulse for approval on Telegram (server/services/hr-batch-outbox.mjs). Shown only when
// something waits: a batch HR Pulse has not taken yet, one whose Site HR has not linked the bot, or one that was given up.
const BATCH_STATE={waiting:'Waiting for the approver to link the bot',expired:'Not sent: HR Pulse could not be reached'};
const batchState=item=>item.sentAt?BATCH_STATE[item.outcome]||item.detail:item.detail||'Not sent yet';
const BATCH_HEADINGS=[['batch','Batch'],['site','Site'],['kind','What happened'],['createdAt','When'],['state','In HR Pulse']];
const batchValue=(item,key)=>key==='kind'?(item.kind==='reopened'?'Reopened':'Closed'):key==='createdAt'?stamp(item.createdAt):key==='state'?batchState(item):item[key];
export function BatchesToHr({batches}){
 const [sort,changeSort]=useHeadingSort();
 const lines=[...(batches?.notSent||[]),...(batches?.notReached||[])];
 if(!batches?.enabled||!lines.length)return null;
 return <>
  <p className="master-sync-note"><strong>Closed batches for approval on Telegram:</strong> {n(batches.waiting)} waiting to reach HR Pulse{batches.waitingSince?` (since ${when(batches.waitingSince)})`:''}. A waiting batch is sent again every minute. The approval holds nothing back here.</p>
  <div className="master-sync-table"><ActionsTable exportTitle="Sync all masters · Closed batches to HR Pulse" printTitle="Sync all masters · Closed batches to HR Pulse" preserveColumnOrder><thead><tr>{headings(BATCH_HEADINGS,sort,changeSort)}</tr></thead><tbody>
   {sortRows(lines,sort,batchValue,false).map(item=><tr key={item.eventId}><td>{item.batch}</td><td>{item.site}</td><td>{item.kind==='reopened'?'Reopened':'Closed'}</td><td>{when(item.createdAt)}</td><td>{batchState(item)}</td></tr>)}
  </tbody></ActionsTable></div>
 </>;
}

// The site moves made in Pulse-II with an OTP on a card, on their way to HR Pulse (server/services/hr-site-move-outbox.mjs).
const moveState=line=>line.sentAt?`Held: ${line.detail}`:`Not sent yet (${n(line.tries)} tr${line.tries===1?'y':'ies'})${line.detail?': '+line.detail:''}`;
const MOVE_HEADINGS=[['employeeId','Employee ID'],['name','Name'],['fromTo','From → To'],['fromDate','From date'],['state','In HR Pulse']];
const moveValue=(line,key)=>key==='fromTo'?`${line.from||''} → ${line.to||''}`:key==='state'?moveState(line):line[key];
function SiteMovesToHr({moves}){
 const [sort,changeSort]=useHeadingSort();
 if(!moves||(!moves.waiting&&!(moves.held||[]).length))return null;
 const lines=[...(moves.notSent||[]),...(moves.held||[])];
 return <>
  <p className="master-sync-note"><strong>Site moves made here with an OTP:</strong> {n(moves.waiting)} waiting to reach HR Pulse{moves.waitingSince?` (since ${when(moves.waitingSince)})`:''}, {n((moves.held||[]).length)} held by HR Pulse. A waiting move is sent again every minute. A held one changed nothing in HR Pulse: HR corrects its line there.</p>
  <div className="master-sync-table"><ActionsTable exportTitle="Sync all masters · Site moves to HR Pulse" printTitle="Sync all masters · Site moves to HR Pulse" preserveColumnOrder><thead><tr>{headings(MOVE_HEADINGS,sort,changeSort)}</tr></thead><tbody>
   {sortRows(lines,sort,moveValue,false).map(line=><tr key={line.moveId}><td>{line.employeeId}</td><td>{line.name}</td><td>{line.from} → {line.to}</td><td>{line.fromDate?new Date(line.fromDate+'T00:00:00').toLocaleDateString('en-IN'):''}</td>
    <td>{moveState(line)}</td></tr>)}
  </tbody></ActionsTable></div>
 </>;
}
const HELD_HEADINGS=[['employeeId','Employee ID'],['name','Name in HR Pulse'],['detail','Why it is held'],['since','Held since']];
const heldValue=(item,key)=>key==='since'?stamp(item.since):item[key];

// The nightly match of both whole lists, and a button to match them now.
function NightlyMatch({copy,working,onMatch}){
 if(!copy.started)return null;
 const last=copy.lastMatch,s=last?.summary;
 return <p className="master-sync-note"><strong>Match of both whole lists (every night from {String(copy.matchHour??2).padStart(2,'0')}:00):</strong>{' '}
  {!last?'not done yet.'
   :last.stopped?`stopped on ${when(last.at)}.`
   :last.same?`no automatic corrections needed on ${when(last.at)} (${n(last.hrPeople)} identifiable people in HR Pulse)${last.held?`, ${n(last.held)} held`:''}.`
   :`not the same on ${when(last.at)}; corrected in Pulse-II: ${n(s.added)} added, ${n(s.updated)} updated, ${n(s.removed)} removed, ${n(s.left)} marked LEFT, ${n(s.moved)} moved${last.held?`; ${n(last.held)} held`:''}.`}
  {' '}<button type="button" disabled={Boolean(working)||Boolean(copy.stopped)} onClick={onMatch}>{working==='match'?'Matching…':'Match both lists now'}</button></p>;
}

export default function HrEmployeeCopyPanel({copy,moves,working,onAccept,onMatch}){
 const [heldSort,changeHeldSort]=useHeadingSort();
 if(!copy)return null;
 const held=copy.held||[],last=copy.lastSummary;
 return <section className="hr-copy-panel" aria-label="Employee Master copy from HR Pulse">
  <h2>Employee Master from HR Pulse</h2>
  {!copy.connected?<p className="master-sync-note">HR Pulse is not connected on this server (HR_SYNC_KEY).</p>
   :!copy.started?<p className="master-sync-note"><strong>Not started.</strong> Press Preview on the Employee Master line, look at the changes and apply them once. After that every change made in HR Pulse is copied here within a minute.</p>
   :copy.stopped?null
   :<p className="master-sync-note"><strong>Copied every minute.</strong> Last look at HR Pulse: {when(copy.lastRunAt)||'not yet'}.{copy.lastChangeAt?` Last change copied: ${when(copy.lastChangeAt)}`+(last?` (${n(last.added)} added, ${n(last.updated)} updated, ${n(last.removed)} removed, ${n(last.left)} marked LEFT, ${n(last.moved)} moved).`:'.'):' No change copied yet.'}</p>}
  <NightlyMatch copy={copy} working={working} onMatch={onMatch}/>
  {copy.stopped&&<p className="master-sync-error" role="alert"><strong>Stopped at {when(copy.stopped.at)}.</strong> {copy.stopped.reason}</p>}
  {!copy.stopped&&copy.error&&<p className="master-sync-error" role="alert">{copy.error}</p>}
  {held.length>0&&<>
   <p className="master-sync-note"><strong>{n(held.length)} change{held.length===1?' is':'s are'} held.</strong> Nothing was changed for these people. Correct the line in HR Pulse; a changed name that is right can be accepted here.</p>
   <div className="master-sync-table"><ActionsTable exportTitle="Sync all masters · Held HR Pulse changes" printTitle="Sync all masters · Held HR Pulse changes" preserveColumnOrder><thead><tr>{headings(HELD_HEADINGS,heldSort,changeHeldSort)}<th>Action</th></tr></thead><tbody>
    {sortRows(held,heldSort,heldValue,false).map(item=><tr key={item.number+item.reason}><td>{item.employeeId}</td><td>{item.name}</td><td>{item.detail}</td><td>{when(item.since)}</td>
     <td>{ACCEPTABLE.has(item.reason)?<button type="button" disabled={Boolean(working)} onClick={()=>onAccept(item)}>{working==='accept:'+item.number?'Accepting…':'Accept this name'}</button>:'Correct in HR Pulse'}</td></tr>)}
   </tbody></ActionsTable></div>
  </>}
  <SiteMovesToHr moves={moves}/>
 </section>;
}
