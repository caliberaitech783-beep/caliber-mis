// Masters › Attendance Approval (Trip Cards) (owner, 27 Nov 2026): trip card batches, day by day for every site, approved by
// Level 1 Site HR → Level 2 Office HR → Level 3 RHR → Level 4 Directors, then locked. The same Approve / Send back
// as the Telegram message of that day. From Site HR's approval on a day is frozen (owner, 29 Nov 2026): Office HR, RHR
// and Directors only approve, and a correction needs a Director's OTP (AttendanceUnlock). Drawn in the owner's report steps: Step 1 one line per site, Step 2 its days
// (one approval per day, so one line per date), Step 3 the day pressed, with its batches, trail and the buttons.
// An administrator sets who approves each site at each level below the steps.
// Rule: shared/attendance-approval.mjs; routes: server/routes/attendance-approval.mjs.
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {APPROVAL_LEVELS,LOCKED_LEVEL,ALL_SITES,NO_WORK_REASON_MIN,isFrozenLevel,displayDate,istTime,levelLabel,dayHistory,scopeOptions} from '../shared/attendance-approval.mjs';
import AttendanceUnlock from './attendance-unlock.jsx';
import {SortableHeader,sortRows,nextSort} from './sortable-table.jsx';
import './caliber-recheck.css';

const count=value=>Number(value||0).toLocaleString('en-IN');
const TONE={waiting:'#854F0B',locked:'#3B6D11',sent_back:'#A32D2D',not_ready:'#5F5E5A'};
const pill=(text,tone)=><span style={{display:'inline-block',padding:'1px 6px',borderRadius:4,fontSize:12,color:tone,border:`1px solid ${tone}`}}>{text}</span>;
function statusText(day){
 if(day.status==='locked'||day.level>=LOCKED_LEVEL)return pill('🔒 Locked','#3B6D11');
 if(day.status==='sent_back')return pill('Sent back','#A32D2D');
 if(day.status==='unlocked')return pill(day.sentBack?.source==='OTP from RHR'?'🔓 Unlocked by RHR OTP':'🔓 Reopened by Director OTP','#A32D2D');
 if(day.status==='not_ready')return pill(day.open?`${day.open} batch open`:'Batch reopened','#5F5E5A');
 const at=pill(`At ${levelLabel(day.level)}${isFrozenLevel(day.level)?' · 🔒 frozen':''}${day.corrected?' (corrected)':''}`,'#854F0B');
 return day.held?.length?<>{at}<small className="cr-sub">⏸ {heldText(day)}</small></>:at;
}
// Days in date order (owner, 17 Dec 2026): a day waits while an earlier date of its site is behind it.
const isHeld=day=>Boolean(day?.held?.length);
function heldText(day){
 const first=day.held[0],more=day.held.length-1;
 const why=first.noBatch?'has no batch':first.open?'has a batch open':`is at ${levelLabel(first.level)}`;
 return `Waits for ${displayDate(first.date).slice(0,5)}${more?` and ${more} more earlier date${more===1?'':'s'}`:''}: ${displayDate(first.date).slice(0,5)} ${why}. Days are approved in date order.`;
}
function levelCell(day,level){
 if(day.status==='not_ready')return '—';
 if(day.sentBack&&day.status==='sent_back'&&day.sentBack.level===level)return pill('Sent back','#A32D2D');
 if(day.level>level)return pill('✓','#3B6D11');
 if(day.level===level&&day.status==='waiting')return pill('Waiting','#854F0B');
 return '—';
}
const lastBy=(day,level)=>[...day.trail].reverse().find(t=>t.level===level&&t.action==='approved');
const indiaMonth=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'}).slice(0,7);
export function attendanceApprovalMonths(from,until){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(String(from||''))||!/^\d{4}-\d{2}-\d{2}$/.test(String(until||''))||until<from)return [];
 const months=[],end=until.slice(0,7);let month=from.slice(0,7);
 while(month<=end){months.push(month);const [year,number]=month.split('-').map(Number),next=new Date(Date.UTC(year,number,1));month=next.toISOString().slice(0,7);}
 return months;
}
const monthLabel=month=>new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-IN',{timeZone:'UTC',month:'long',year:'numeric'});

export default function AttendanceApproval({session,ReportSection}){
 const [data,setData]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [site,setSite]=useState(''),[date,setDate]=useState(''),[detail,setDetail]=useState(null),[reason,setReason]=useState(''),[acting,setActing]=useState(false);
 const [selectedDates,setSelectedDates]=useState([]),[reopened,setReopened]=useState('');
 const [month,setMonth]=useState('');
 const run=useRef(0);
 const headers={Authorization:`Bearer ${session.token}`,'Content-Type':'application/json'};
 const load=async()=>{
  const mine=++run.current;setBusy(true);setError('');
  try{
   const response=await fetch('/api/attendance-approval',{headers});
   const answer=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error(answer.error||'Attendance Approval (Trip Cards) is unavailable.');
   if(run.current===mine)setData(answer);
  }catch(e){if(run.current===mine)setError(e.message);}
  finally{if(run.current===mine)setBusy(false);}
 };
 useEffect(()=>{void load();return()=>{run.current++};},[]);
 useEffect(()=>{
  setDetail(null);setReason('');
  if(!site||!date)return;
  let live=true;
  fetch(`/api/attendance-approval/day?site=${encodeURIComponent(site)}&date=${date}`,{headers}).then(r=>r.json().then(a=>({ok:r.ok,a}))).then(({ok,a})=>{if(live)setDetail(ok?a:{error:a.error||'This day could not be read.'});}).catch(()=>{if(live)setDetail({error:'This day could not be read.'});});
  return()=>{live=false};
 },[site,date]);

 const months=useMemo(()=>attendanceApprovalMonths(data?.from,data?.until),[data?.from,data?.until]);
 const activeMonth=months.includes(month)?month:(months.includes(indiaMonth())?indiaMonth():months.at(-1)||'');
 const days=(data?.days||[]).filter(day=>!activeMonth||day.date.startsWith(activeMonth));
 // Dates with no batch and no "No work at site" mark (owner, 30 Nov 2026); Site HR marks them in Step 2.
 const noBatch=(data?.noBatch||[]).filter(day=>!activeMonth||day.date.startsWith(activeMonth));
 const sites=useMemo(()=>{
  const map=new Map();
  const blank=(key,name,region)=>({key,site:name,region,days:0,notReady:0,l1:0,l2:0,l3:0,l4:0,back:0,locked:0,mine:0,noBatch:0});
  for(const day of days){
   const row=map.get(day.siteKey)||blank(day.siteKey,day.site,day.region);
   row.days++;if(day.mine)row.mine++;
   if(day.status==='locked'||day.level>=LOCKED_LEVEL)row.locked++;else if(day.status==='sent_back')row.back++;else if(day.status==='not_ready')row.notReady++;else row['l'+day.level]++;
   map.set(day.siteKey,row);
  }
  for(const one of noBatch){const row=map.get(one.siteKey)||blank(one.siteKey,one.site,one.region);row.noBatch++;map.set(one.siteKey,row);}
  return [...map.values()].sort((a,b)=>a.site.localeCompare(b.site));
 },[days,noBatch]);
 const total=useMemo(()=>sites.length?sites.reduce((t,r)=>{for(const k of ['days','notReady','l1','l2','l3','l4','back','locked','mine','noBatch'])t[k]+=r[k];return t;},{key:'*total',site:'All sites',total:true,days:0,notReady:0,l1:0,l2:0,l3:0,l4:0,back:0,locked:0,mine:0,noBatch:0}):null,[sites]);
 const siteDays=days.filter(d=>d.siteKey===site).sort((a,b)=>a.date.localeCompare(b.date));
 const siteNoBatch=noBatch.filter(d=>d.siteKey===site).sort((a,b)=>a.date.localeCompare(b.date));
 const siteName=sites.find(r=>r.key===site)?.site||siteDays[0]?.site||'';
 const day=siteDays.find(d=>d.date===date);
 const frozenDates=siteDays.filter(d=>isFrozenLevel(d.level)).map(d=>d.date),selectedFrozen=selectedDates.filter(one=>frozenDates.includes(one));

 const act=async(action,target=day)=>{
  if(!target)return;
  if(action==='back'&&reason.trim().length<5){setError('Write why this day is sent back.');return;}
  setActing(true);setError('');setNotice('');
  try{
   const response=await fetch('/api/attendance-approval/act',{method:'POST',headers,body:JSON.stringify({site:target.site,date:target.date,action,reason})});
   const answer=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error(answer.error||'This could not be saved.');
   setNotice(action==='approve'?(answer.level>=LOCKED_LEVEL?`${target.site} · ${displayDate(target.date)} approved and locked.`:`${target.site} · ${displayDate(target.date)} approved. Sent to ${levelLabel(answer.level)}.`)
    :action==='back'?`${target.site} · ${displayDate(target.date)} sent back. The batch creators and Site HR are told.`:`${target.site} · ${displayDate(target.date)} is back with Site HR.`);
   setReason('');await load();
  }catch(e){setError(e.message);}
  finally{setActing(false);}
 };
 // Owner, 27 Nov 2026: see on one's own Telegram how an approval and the Director's reopen OTP arrive. Changes nothing.
 const sendSample=async()=>{
  setActing(true);setError('');setNotice('');
  try{
   const response=await fetch('/api/attendance-approval/sample',{method:'POST',headers,body:'{}'});
   const answer=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error(answer.error||'The sample could not be sent.');
   setNotice(`Sample sent to your Telegram: the approval message for ${answer.site} · ${displayDate(answer.date)}${answer.realDay?'':' (example day)'} and the Director's reopen OTP message. Its buttons change nothing.`);
  }catch(e){setError(e.message);}
  finally{setActing(false);}
 };
 const approveAllMine=async()=>{
  const mine=siteDays.filter(d=>d.mine&&d.status==='waiting'&&!isHeld(d));
  if(!mine.length)return;
  if(!window.confirm(`Approve ${mine.length} day(s) of ${mine[0].site} waiting for you?`))return;
  setActing(true);setError('');setNotice('');let done=0;
  try{
   // One request for every day (owner, 29 Nov 2026: one request per day, each waited for, made it take minutes).
   const response=await fetch('/api/attendance-approval/act',{method:'POST',headers,body:JSON.stringify({site:mine[0].site,dates:mine.map(one=>one.date),action:'approve'})});
   const answer=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error(answer.error||'Not saved.');
   done=answer.done?.length||0;
   if(answer.failed?.length)setError(answer.failed.map(f=>`${displayDate(f.date)}: ${f.error}`).join(' · '));
  }catch(e){setError(e.message);}
  finally{setNotice(`${done} day(s) approved.`);setActing(false);await load();}
 };

 const figure=key=>row=>row[key]>0&&!row.total?<button type="button" className={'cr-figure'+(site===row.key?' cr-figure-picked':'')} onClick={event=>{event.stopPropagation();setSite(row.key);setDate('');}}>{count(row[key])}</button>:count(row[key]);
 const siteColumns=[{key:'site',label:'Site',value:r=>r.site},{key:'region',label:'Region',value:r=>r.region||''},{key:'days',label:'Days',value:r=>r.days},
  {key:'notReady',label:'Batch open',value:r=>r.notReady,render:figure('notReady')},
  ...APPROVAL_LEVELS.map(l=>({key:'l'+l.level,label:`At ${l.level} · ${l.label}`,value:r=>r['l'+l.level],render:figure('l'+l.level)})),
  {key:'back',label:'Sent back',value:r=>r.back,render:figure('back')},{key:'locked',label:'Locked',value:r=>r.locked,render:figure('locked')},
  {key:'mine',label:'Waiting for you',value:r=>r.mine,render:figure('mine')},
  {key:'noBatch',label:'No batch',value:r=>r.noBatch,render:figure('noBatch')}];
 const dayColumns=[{key:'select',label:'Select',value:d=>selectedDates.includes(d.date)?1:0,render:d=>isFrozenLevel(d.level)?<input type="checkbox" checked={selectedDates.includes(d.date)} aria-label={`Select ${displayDate(d.date)} for one OTP`} onClick={event=>event.stopPropagation()} onChange={event=>setSelectedDates(current=>event.target.checked?[...new Set([...current,d.date])]:current.filter(one=>one!==d.date))}/>:null},
  {key:'date',label:'Date',value:d=>d.date,render:d=><strong>{displayDate(d.date)}</strong>},
  {key:'batches',label:'Batches',value:d=>d.noWork?-1:d.batches,render:d=>d.noWork?<>{pill('No work at site','#5F5E5A')}<small className="cr-sub">{d.noWork.reason}</small></>:<>{count(d.batches)}<small className="cr-sub">{d.shifts.join(', ')}</small></>},
  ...APPROVAL_LEVELS.map(l=>({key:'lv'+l.level,label:`${l.level} · ${l.label}`,value:d=>d.level>l.level?1:0,render:d=><>{levelCell(d,l.level)}{lastBy(d,l.level)&&<small className="cr-sub">{lastBy(d,l.level).name} · {istTime(lastBy(d,l.level).at)}</small>}</>})),
  {key:'status',label:'Status',value:d=>d.status,render:statusText}];

 return <section className="caliber-recheck">
  <header className="cr-head">
   <div><h1>Attendance Approval (Trip Cards)</h1>
    <p>Trip card batches from {data?displayDate(data.from):'01-11-2026'} to {data?displayDate(data.until):'30-11-2026'}, day by day for every site: Level 1 Site HR verifies attendance, Level 2 Office HR cross-checks and validates, Level 3 RHR reviews, Level 4 Directors give final approval, and the day is locked. A day starts at Site HR when every batch of it is closed. Each approver also gets one Telegram summary per site with every day waiting for them, each day with its own Approve (and Send back at Site HR). A day Site HR sends back returns to the batch creators; when they reopen, correct and close the batch it starts again at Site HR. Once Site HR approves, the day is frozen: nobody, neither the batch creators nor any approver, can reopen its batches or change its cards. Only a Director can reopen it: the user writes why, the Directors get an OTP, and the OTP entered reopens the day, which then goes through the four levels again. A date with no batch at all never reaches Site HR by itself: once the date has ended, Site HR marks it "No work at site" with a reason in Step 2. That mark is Site HR's approval, so no batch can be made for that date any more, and it goes on to Office HR, RHR and Directors like any day.</p></div>
   <div className="cr-actions">
    <label>Month
     <select aria-label="Attendance approval month" value={activeMonth} disabled={!months.length||busy} onChange={event=>{setMonth(event.target.value);setSite('');setDate('');setSelectedDates([]);setReopened('');}}>
      {months.map(one=><option key={one} value={one}>{monthLabel(one)}</option>)}
     </select>
    </label>
    <button type="button" disabled={acting} onClick={()=>void sendSample()}>Send sample to my Telegram</button>
    <button type="button" disabled={busy} onClick={()=>void load()}>{busy?'Reading…':'Refresh'}</button>
   </div>
  </header>
  {error&&<p className="cr-error" role="alert">{error}</p>}
  {notice&&<p className="cr-notice" role="status">{notice}</p>}
  {total&&<div className="cr-summary" aria-label="Summary">
   <span><strong>{count(total.days)}</strong> site days</span><span><strong>{count(total.mine)}</strong> waiting for you</span>
   <span><strong>{count(total.l1+total.l2+total.l3+total.l4)}</strong> in approval</span><span><strong>{count(total.back)}</strong> sent back</span><span><strong>{count(total.locked)}</strong> locked</span>
  </div>}
  <ReportSection key="aa-sites" reportKey="Attendance approval sites" title="Step 1 · Attendance Approval (Trip Cards) · Sites" category="attendance-approval-sites" dataReady={!busy} recordDateFilter={false}
   description="One line per site: its days at each level. Press a line or a figure for its days."
   rows={sites.length&&total?[...sites,total]:[]} columns={siteColumns} rowKey={r=>r.key} isTotalRow={r=>Boolean(r.total)}
   rowClassName={r=>(r.total?'tt-total':'')+(site&&r.key===site?' report-row-picked':'')}
   onRowClick={r=>{if(!r.total){setSite(r.key);setDate('');setSelectedDates([]);setReopened('');}}} emptyMessage={busy?'Reading the batches…':'No day of your sites is in attendance approval. An administrator sets the approvers below.'}/>
  {/* The buttons and the no-batch dates go under Step 2, not inside it: ReportSection draws its children in place of its
      table, so "Approve all" used to hide the day list whenever a day was waiting for the login (found 30 Nov 2026). */}
  {site&&<ReportSection key={'aa-days-'+site} reportKey="Attendance approval days" title={`Step 2 · ${siteName} · Days`} category="attendance-approval-days" dataReady={!busy} recordDateFilter={false}
   description="One approval per day: all batches of that date. Press a day to see it and approve or send it back."
   rows={siteDays} columns={dayColumns} rowKey={d=>d.date} rowClassName={d=>d.date===date?'report-row-picked':''}
   onRowClick={d=>setDate(d.date)} emptyMessage="No day of this site has a batch or a no-work mark yet."/>}
  {site&&selectedFrozen.length>0&&<div className="cr-embedded" aria-label="Selected attendance dates OTP">
   <p className="cr-note"><strong>{selectedFrozen.length} selected frozen date{selectedFrozen.length===1?'':'s'}</strong>: {selectedFrozen.map(displayDate).join(', ')}. One Director OTP will reopen exactly these dates.</p>
   <AttendanceUnlock key={'unlock-selected-'+site+selectedFrozen.join('-')} session={session} site={siteName} dates={selectedFrozen} onUnlocked={async()=>{setReopened(`${selectedFrozen.length} date${selectedFrozen.length===1?' is':'s are'} reopened: ${selectedFrozen.map(displayDate).join(', ')}. Reopen the batches, correct them and close them again; the dates then go through Site HR, Office HR, RHR and Directors again.`);setSelectedDates([]);await load();}}/>
  </div>}
  {/* The OTP was taken: the dates are no longer selected, so the result is written where the box was. */}
  {site&&selectedFrozen.length===0&&reopened&&<p className="am-notice" role="status"><strong>{reopened}</strong></p>}
  {site&&siteDays.some(d=>d.mine&&d.status==='waiting'&&!isHeld(d))&&<div className="cr-actions"><button type="button" disabled={acting} onClick={()=>void approveAllMine()}>Approve all {siteDays.filter(d=>d.mine&&d.status==='waiting'&&!isHeld(d)).length} day(s) waiting for me</button></div>}
  {site&&siteNoBatch.length>0&&<NoBatchDates key={'nb-'+site} site={siteName} dates={siteNoBatch} headers={headers} busy={acting}
   onMarked={async text=>{setError('');setNotice(text);await load();}} onError={setError}/>}
  {day&&<ReportSection key={'aa-day-'+site+date} reportKey="Attendance approval day" title={`Step 3 · ${day.site} · ${displayDate(day.date)}`} category="attendance-approval-day" dataReady={Boolean(detail)} recordDateFilter={false}
   description={detail?.noWork?`No batch on this date. No work at site, marked by Site HR ${detail.noWork.name||detail.noWork.by} on ${istTime(detail.noWork.at)}: “${detail.noWork.reason}”. Drivers and operators are A that day unless they have OD, VTC or a public holiday.`
    :detail?.summary?.failed?'Cards could not be read just now. Open the day again before approving it.'
    :detail?.summary?`Cards: VLB ${count(detail.summary.vlb)} · ELB ${count(detail.summary.elb)} · LMV ${count(detail.summary.lmv)} · present ${count(detail.summary.present)} duties · ${count(detail.summary.people)} people${detail.summary.training?` · VTC Training ${count(detail.summary.training)}`:''}`:detail?.error||'Reading the day…'}
   rows={(detail?.history||dayHistory(day.trail)).map((t,i)=>({...t,key:i}))} rowKey={t=>t.key}
   columns={[{key:'level',label:'Level',value:t=>t.who},{key:'action',label:'What',value:t=>t.what},
    {key:'by',label:'By',value:t=>t.name||t.by||''},{key:'at',label:'When',value:t=>istTime(t.at)},{key:'source',label:'From',value:t=>t.source==='MIS'?'Website':t.source||''},{key:'reason',label:'Reason',value:t=>t.reason||''}]}
   emptyMessage={`Nothing done yet. Waiting for ${levelLabel(day.level)}.`}/>}
  {/* Under Step 3, not inside it, so its trail table shows (ReportSection draws children in place of its table). */}
  {day&&<div className="cr-embedded" aria-label="Day actions">
   {detail?.batches?.length>0&&<p className="cr-note">Batches: {detail.batches.map(b=>`${b.shift}${b.closed?'':' (open)'} by ${b.createdBy||'—'}`).join(' · ')}</p>}
   <p className="cr-note">Approvers: {APPROVAL_LEVELS.map(l=>`${l.label}: ${(day.approvers[l.level]||[]).join(', ')||'not set'}`).join(' · ')}</p>
   {isHeld(day)&&<p className="cr-note" role="status">⏸ {heldText(day)}</p>}
   {day.mine&&day.status==='waiting'&&<div className="cr-actions">
    <button type="button" disabled={acting||isHeld(day)} onClick={()=>void act('approve')}>Approve {displayDate(day.date)} as {levelLabel(day.level)}</button>
    {!isFrozenLevel(day.level)&&<>
     <input value={reason} onChange={e=>setReason(e.target.value)} placeholder="Reason to send back" maxLength={500} style={{minWidth:260}}/>
     <button type="button" disabled={acting} onClick={()=>void act('back')}>Send back</button>
    </>}
   </div>}
   {/* Frozen since Site HR approved (owner, 29 Nov 2026): no Send back; a Director's OTP reopens it. */}
   {isFrozenLevel(day.level)&&<AttendanceUnlock key={'unlock-'+day.siteKey+day.date} session={session} site={day.site} date={day.date} onUnlocked={load}/>}
   {day.mine&&['sent_back','unlocked'].includes(day.status)&&<div className="cr-actions">
    <span className="cr-note">{day.status==='unlocked'?(day.sentBack?.source==='OTP from RHR'?'Unlocked with the OTP of RHR':'Reopened with the OTP of a Director'):'Sent back'} by {day.sentBack?.name}: “{day.sentBack?.reason}”. It starts again at Site HR by itself when a batch is reopened and closed.</span>
    <button type="button" disabled={acting} onClick={()=>void act('resume')}>Take back as it is</button>
   </div>}
  </div>}
  <Approvers session={session} headers={headers} onSaved={()=>void load()}/>
 </section>;
}

// Dates of a site with no batch at all (owner, 30 Nov 2026: "Lock a day that has no batch"). Site HR of the site picks
// one, writes why there was no work and marks it; the mark is Site HR's approval and the date goes to Office HR, frozen.
// Never marked by itself: sites enter their shifts up to a week late.
function NoBatchDates({site,dates,headers,busy,onMarked,onError}){
 const mayMark=dates.some(d=>d.mayMark);
 const [pick,setPick]=useState(''),[why,setWhy]=useState(''),[saving,setSaving]=useState(false);
 const mark=async()=>{
  const one=dates.find(d=>d.date===pick);
  if(!one){onError('Choose the date with no work.');return;}
  if(why.trim().length<NO_WORK_REASON_MIN){onError(`Write why there was no work at the site that day (at least ${NO_WORK_REASON_MIN} letters).`);return;}
  if(!window.confirm(`Mark ${one.site} · ${displayDate(one.date)} as "No work at site"? It counts as your approval: no batch can be made for that date afterwards, and only a Director's OTP reopens it.`))return;
  setSaving(true);
  try{
   const response=await fetch('/api/attendance-approval/no-work',{method:'POST',headers,body:JSON.stringify({site:one.site,date:one.date,reason:why})});
   const answer=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error(answer.error||'Not saved.');
   setPick('');setWhy('');
   await onMarked(`${answer.site} · ${displayDate(answer.date)} marked "No work at site" and sent to ${levelLabel(answer.level)}.`);
  }catch(e){onError(e.message);}
  finally{setSaving(false);}
 };
 return <div className="cr-embedded" aria-label="Dates with no batch">
  <p className="cr-note"><strong>{dates.length} date{dates.length===1?'':'s'} with no batch</strong> at {site}: {dates.map(d=>displayDate(d.date).slice(0,5)).join(', ')}. A date with no batch never reaches Site HR, so the month's roster cannot be made final until each one has its batches or is marked "No work at site".</p>
  {mayMark?<div className="cr-actions">
   <select value={pick} onChange={e=>setPick(e.target.value)} aria-label="Date with no work">
    <option value="">Choose the date</option>
    {dates.map(d=><option key={d.date} value={d.date}>{displayDate(d.date)}</option>)}
   </select>
   <input value={why} onChange={e=>setWhy(e.target.value)} placeholder={`Why there was no work (at least ${NO_WORK_REASON_MIN} letters)`} maxLength={500} style={{minWidth:280}}/>
   <button type="button" disabled={busy||saving} onClick={()=>void mark()}>{saving?'Saving…':'Mark no work at site'}</button>
  </div>:<p className="cr-note">Only Site HR of {site} can mark a date as no work at the site.</p>}
 </div>;
}

function Approvers({headers,onSaved}){
 const [state,setState]=useState(null),[rows,setRows]=useState([]),[error,setError]=useState(''),[saved,setSaved]=useState(''),[busy,setBusy]=useState(false);
 const scopes=scopeOptions();
 useEffect(()=>{fetch('/api/attendance-approval/approvers',{headers}).then(r=>r.json().then(a=>({ok:r.ok,a}))).then(({ok,a})=>{if(ok){setState(a);setRows(a.approvers);}else setError(a.error||'The approvers could not be read.');}).catch(()=>setError('The approvers could not be read.'));},[]);
 // Level, Sites, Login and Name sort on one click (owner, 30 Nov 2026, sorting audit); each line keeps its own place in
 // `rows` (index), so a change or Remove on a sorted line edits that line. The order is taken when a heading is clicked
 // (approverOrder), so a line an administrator is typing in does not jump away; a new line goes at the bottom.
 const [approverSort,setApproverSort]=useState({key:'',direction:'asc'}),[approverOrder,setApproverOrder]=useState(null);
 if(!state)return error?<p className="cr-error">{error}</p>:null;
 const save=async()=>{
  setBusy(true);setError('');setSaved('');
  try{
   const response=await fetch('/api/attendance-approval/approvers',{method:'PUT',headers,body:JSON.stringify({approvers:rows})});
   const answer=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error(answer.error||'Not saved.');
   setRows(answer.approvers);setApproverOrder(orderBy(answer.approvers,approverSort));setSaved('Approvers saved. Days waiting at their level are sent to them on Telegram.');onSaved();
  }catch(e){setError(e.message);}
  finally{setBusy(false);}
 };
 const set=(i,key,value)=>setRows(list=>list.map((r,k)=>k===i?{...r,[key]:key==='level'?Number(value):value}:r));
 const name=login=>state.logins.find(l=>l.login===login)?.name||'';
 const approverValue=(r,key)=>key==='scope'?scopes.find(s=>s.value===r.scope)?.label||r.scope:key==='name'?name(r.login):r[key];
 const orderBy=(list,sort)=>sort.key?sortRows(list.map((r,index)=>({...r,index})),sort,approverValue,false).map(r=>r.index):null;
 const changeApproverSort=key=>{const next=nextSort(approverSort,key);setApproverSort(next);setApproverOrder(orderBy(rows,next));};
 const removeLine=i=>{setRows(list=>list.filter((_,k)=>k!==i));setApproverOrder(order=>order&&order.filter(k=>k!==i).map(k=>k>i?k-1:k));};
 const placed=approverOrder?[...approverOrder.filter(i=>i<rows.length),...rows.map((_,i)=>i).filter(i=>!approverOrder.includes(i))]:rows.map((_,i)=>i);
 // Register all source values and filter the view without reordering a line being edited.
 const matching=new Set(sortRows(rows.map((r,index)=>({...r,index})),approverSort,approverValue,false).map(r=>r.index));
 const listed=placed.filter(index=>matching.has(index)).map(index=>({...rows[index],index}));
 return <details className="cr-embedded" open={state.admin&&!rows.length}>
  <summary>Who approves ({rows.length} {rows.length===1?'line':'lines'}){state.admin?'':' · read only'}</summary>
  <p className="cr-note">Site HR and Office HR are usually set per site, RHR per region (WCL or NCL), Directors for All sites. Any one login of a level can approve. A login gets the Telegram messages only after it has connected Telegram (Telegram Integration page).</p>
  <datalist id="aa-logins">{state.logins.map(l=><option key={l.login} value={l.login}>{l.name}</option>)}</datalist>
  <table className="cr-record-table"><thead><tr>{[['level','Level'],['scope','Sites'],['login','Login'],['name','Name']].map(([key,label])=><SortableHeader key={key} label={label} sortKey={key} sort={approverSort} onSort={changeApproverSort} filterIcon={false}/>)}{state.admin&&<th/>}</tr></thead><tbody>
   {listed.map(({index:i,...r})=><tr key={i}>
    <td>{state.admin?<select value={r.level} onChange={e=>set(i,'level',e.target.value)}>{APPROVAL_LEVELS.map(l=><option key={l.level} value={l.level}>{l.level} · {l.label}</option>)}</select>:`${r.level} · ${levelLabel(r.level)}`}</td>
    <td>{state.admin?<select value={r.scope} onChange={e=>set(i,'scope',e.target.value)}>{scopes.map(s=><option key={s.value} value={s.value}>{s.label}</option>)}</select>:(scopes.find(s=>s.value===r.scope)?.label||r.scope)}</td>
    <td>{state.admin?<input list="aa-logins" value={r.login} onChange={e=>set(i,'login',e.target.value.trim().toLowerCase())}/>:r.login}</td>
    <td>{name(r.login)}</td>
    {state.admin&&<td><button type="button" onClick={()=>removeLine(i)}>Remove</button></td>}
   </tr>)}
  </tbody></table>
  {state.admin&&<div className="cr-actions">
   <button type="button" onClick={()=>setRows(list=>[...list,{level:1,scope:scopes.find(s=>s.value!==ALL_SITES&&s.value.length>3)?.value||ALL_SITES,login:''}])}>Add approver</button>
   <button type="button" disabled={busy} onClick={()=>void save()}>{busy?'Saving…':'Save approvers'}</button>
  </div>}
  {error&&<p className="cr-error" role="alert">{error}</p>}
  {saved&&<p className="cr-notice" role="status">{saved}</p>}
 </details>;
}
