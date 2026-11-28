// Leave Master, for other staff (owner, 28 Nov 2026): Masters, after Final Attendance Roster. Step 1 the sites of the login
// with their work type (OB or Coal) and leave rule, Step 2 the other staff of a site with what each has earned, taken and
// has left, Step 3 one person's leaves with Add and Remove. The paid and unpaid days come from the Final Attendance Roster
// (the same read as that page), so the balance here and the pay there always agree.
// Rule: shared/leave-master.mjs; routes: server/routes/leave-master.mjs.
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {WORK_TYPES,LEAVE_REASON_MIN,RULE_REASON_MIN,LEAVE_MAX_DAYS,previewSplit,ruleText} from '../shared/leave-master.mjs';
import {STAFF,monthLabel} from '../shared/final-roster.mjs';
import {daySpan} from '../shared/attendance-masters.mjs';
import './caliber-recheck.css';
import './attendance-masters.css';
import './final-roster.css';

const count=value=>Number(value||0).toLocaleString('en-IN');
const shortDate=date=>date?date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(2,4):'';

export default function LeaveMaster({session,ReportSection}){
 const headers=useMemo(()=>({Authorization:`Bearer ${session.token}`,'Content-Type':'application/json'}),[session.token]);
 const [month,setMonth]=useState(()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit'}).format(new Date()).slice(0,7));
 const [data,setData]=useState(null),[roster,setRoster]=useState(null),[site,setSite]=useState(''),[person,setPerson]=useState('');
 const [busy,setBusy]=useState(false),[reading,setReading]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[panel,setPanel]=useState('');
 const run=useRef(0),siteRun=useRef(0);
 const ask=async(url,options)=>{
  const response=await fetch(url,{headers,...options}),answer=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(answer.error||'The Leave Master is unavailable.');
  return answer;
 };
 const load=async()=>{
  const mine=++run.current;setBusy(true);setError('');
  try{const answer=await ask('/api/leave-master?month='+month);if(run.current===mine)setData(answer);}
  catch(e){if(run.current===mine)setError(e.message);}
  finally{if(run.current===mine)setBusy(false);}
 };
 const loadSite=async(name=site)=>{
  if(!name)return;
  const mine=++siteRun.current;setReading(true);
  try{const answer=await ask(`/api/final-roster/site?site=${encodeURIComponent(name)}&month=${month}`);if(siteRun.current===mine)setRoster(answer);}
  catch(e){if(siteRun.current===mine){setError(e.message);setRoster(null);}}
  finally{if(siteRun.current===mine)setReading(false);}
 };
 const reload=async message=>{if(message)setNotice(message);await Promise.all([load(),loadSite()]);};
 useEffect(()=>{setRoster(null);setPerson('');void load();if(site)void loadSite(site);return()=>{run.current++;siteRun.current++;};},[month]);
 const openSite=name=>{setSite(name);setPerson('');setRoster(null);setNotice('');void loadSite(name);};

 const sites=data?.sites||[],records=data?.records||[],siteLine=sites.find(s=>s.site===site);
 const staff=(roster?.people||[]).filter(p=>p.category===STAFF),chosen=staff.find(p=>p.number===person);
 const siteColumns=[{key:'site',label:'Site',value:r=>r.site},{key:'workType',label:'Work type',value:r=>r.workType},{key:'rule',label:'Leave rule',value:r=>r.ruleText},
  {key:'entries',label:'Leaves in the month',value:r=>r.entries},{key:'people',label:'People on leave',value:r=>r.people}];
 const staffColumns=[{key:'employeeId',label:'Emp. ID',value:r=>r.employeeId},{key:'name',label:'Employee',value:r=>r.name,render:r=><span>{r.name}<span className="cr-sub">{r.designation}</span></span>},
  {key:'earnedDays',label:'Days present (leave year)',value:r=>r.leave?.earnedDays??0},{key:'earned',label:'Leave earned',value:r=>r.leave?.earned??0},
  {key:'paidTaken',label:'Paid leave taken (leave year)',value:r=>r.leave?.paidTaken??0},{key:'monthPaid',label:'Paid this month (L)',value:r=>r.leave?.monthPaid??0},
  {key:'monthUnpaid',label:'Unpaid this month (LWP)',value:r=>r.leave?.monthUnpaid??0},{key:'balance',label:'Balance',value:r=>r.leave?.balance??0}];
 const sum=pick=>Math.round(staff.reduce((total,p)=>total+(pick(p.leave||{})||0),0)*100)/100;

 return <section className="caliber-recheck attendance-masters final-roster leave-master">
  <header className="cr-head">
   <div><h1>Leave Master</h1>
    <p>Leave of other staff (not drivers or operators), in any category. Leave is earned on attendance: every day present earns a share of the year's leave, and a leave day is paid only from what has been earned.
     Only a set number of days of one leave are paid; the rest are unpaid. The rule is kept for OB and for Coal, and each site is one of the two. Leave year: {data?.leaveYear?.label||'January to December'}. A person moved to another site takes the balance along.</p></div>
   <div className="am-head-tools">
    <label>Month<input type="month" value={month} min="2026-11" onChange={e=>e.target.value&&setMonth(e.target.value)}/></label>
    <button type="button" onClick={()=>setPanel(panel==='add'?'':'add')}>{panel==='add'?'Close':'Add leave'}</button>
    <button type="button" onClick={()=>setPanel(panel==='rules'?'':'rules')}>{panel==='rules'?'Close rules':'Leave rules'}</button>
    <button type="button" disabled={busy||reading} onClick={()=>void reload('')}>{busy||reading?'Reading…':'Refresh'}</button>
   </div>
  </header>
  {error&&<p className="cr-error" role="alert">{error}</p>}
  {notice&&<p className="am-notice" role="status">{notice}</p>}
  {panel==='rules'&&<Rules ask={ask} data={data} onChanged={message=>void reload(message)}/>}
  {panel==='add'&&<AddLeave key={'add'+site} ask={ask} sites={sites} site={site} onSaved={message=>{setPanel('');void reload(message);}}/>}
  <ReportSection key="lm-sites" reportKey="Leave Master sites" title={`Step 1 · Sites · ${monthLabel(month)}`} category="leave-master-sites" dataReady={!busy} recordDateFilter={false}
   description="One line per site: its work type, the leave rule in force and the leaves entered in the month. Press a site for its staff and their balance."
   rows={sites} columns={siteColumns} rowKey={r=>r.siteKey} rowClassName={r=>r.site===site?'report-row-picked':''} onRowClick={r=>openSite(r.site)} emptyMessage={busy?'Reading…':'No site is assigned to your login.'}/>
  {site&&!roster&&<p className="cr-progress" role="status">{reading?`Reading the staff of ${site}…`:''}</p>}
  {roster&&<>
   <div className="cr-summary" aria-label="Summary">
    <span><strong>{count(staff.length)}</strong> other staff</span><span><strong>{siteLine?.workType||''}</strong> · {siteLine?.ruleText||''}</span>
    <span><strong>{count(sum(l=>l.earned))}</strong> leave earned</span><span><strong>{count(sum(l=>l.monthPaid))}</strong> paid leave days this month</span>
    <span><strong>{count(sum(l=>l.monthUnpaid))}</strong> unpaid leave days this month</span>
    {roster.locked&&<span className="fr-state fr-locked">Locked for salary: nothing of this month can change</span>}
   </div>
   <ReportSection key={'lm-staff-'+site} reportKey="Leave Master staff" title={`Step 2 · ${site} · staff and leave balance`} category="leave-master-staff" dataReady={!reading} recordDateFilter={false}
    description="Other staff of the site. Days present counts P, PH-W and OD as a day and HD as half, from the start of the leave year. Press a line for the person's leaves, to add or to remove one."
    rows={staff} columns={staffColumns} rowKey={r=>r.number} rowClassName={r=>(r.leave?.monthUnpaid?'fr-has-open ':'')+(r.number===person?'report-row-picked':'')} onRowClick={r=>setPerson(r.number)} emptyMessage="No other staff at this site in Employee Master."/>
   {chosen&&<PersonLeaves key={chosen.number+month} ask={ask} person={chosen} site={site} month={month} locked={roster.locked} rule={siteLine?.rule||null}
    records={records.filter(r=>r.number===chosen.number&&r.site===site)} ReportSection={ReportSection} onChanged={message=>void reload(message)}/>}
  </>}
 </section>;
}

// The form's hint: how the days asked would split if every one of them is a leave day.
function Split({from,to,balance,rule}){
 if(!from||!to||to<from)return null;
 const days=daySpan(from,to),split=previewSplit({days,balance,rule});
 return <p className="am-note">{days} day{days===1?'':'s'} asked. With a balance of {balance} today, about {split.paid} would be paid (L) and {split.unpaid} unpaid (LWP).
  {rule?` At most ${rule.maxAtOnce} days of one leave are paid.`:' No paid leave is set for this site\'s work type.'} A day with a punch stays a working day, and what is earned before each day counts, so the roster gives the final split.</p>;
}

// Step 3: one person's leaves of the month, with Add and Remove.
function PersonLeaves({ask,person,site,month,locked,rule,records,ReportSection,onChanged}){
 const [from,setFrom]=useState(''),[to,setTo]=useState(''),[reason,setReason]=useState(''),[removing,setRemoving]=useState(''),[why,setWhy]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const marksOf=record=>Object.values(person.days).filter(day=>day.leaveId===record.id);
 const rows=records.map(record=>{const days=marksOf(record);return {...record,days:daySpan(record.from,record.to),paid:days.filter(d=>d.mark==='L').length,unpaid:days.filter(d=>d.mark==='LWP').length};});
 const columns=[{key:'from',label:'From',value:r=>shortDate(r.from)},{key:'to',label:'To',value:r=>shortDate(r.to)},{key:'days',label:'Days',value:r=>r.days},
  {key:'paid',label:'Paid this month (L)',value:r=>r.paid},{key:'unpaid',label:'Unpaid this month (LWP)',value:r=>r.unpaid},{key:'reason',label:'Reason',value:r=>r.reason},{key:'by',label:'Entered by',value:r=>r.by},
  {key:'remove',label:'',value:()=>'',render:r=>locked?null:<button type="button" onClick={event=>{event.stopPropagation();setRemoving(removing===r.id?'':r.id);setWhy('');}}>{removing===r.id?'Cancel':'Remove'}</button>}];
 const send=async(url,options,message)=>{
  setBusy(true);setError('');
  try{await ask(url,options);onChanged(message);}
  catch(e){setError(e.message);}finally{setBusy(false);}
 };
 const leave=person.leave||{};
 return <>
  <ReportSection key={'lm-person-'+person.number} reportKey="Leave Master person" title={`Step 3 · ${person.employeeId} ${person.name} · leaves in ${monthLabel(month)}`} category="leave-master-person" recordDateFilter={false}
   description={`${person.designation?person.designation+' · ':''}${leave.earnedDays??0} days present in the leave year · ${leave.earned??0} earned · ${leave.paidTaken??0} paid leave taken · balance ${leave.balance??0}.`}
   rows={rows} columns={columns} rowKey={r=>r.id} emptyMessage="No leave in this month."/>
  {removing&&<form className="am-form" onSubmit={e=>{e.preventDefault();void send('/api/leave-master/'+removing,{method:'DELETE',body:JSON.stringify({reason:why})},`Leave of ${person.name} removed.`);}}>
   <label>Why is this leave removed?<input required minLength={LEAVE_REASON_MIN} maxLength={500} value={why} onChange={e=>setWhy(e.target.value)}/></label>
   <div className="am-actions"><button type="submit" disabled={busy}>{busy?'Removing…':'Remove leave'}</button></div>
  </form>}
  {!locked&&<form className="am-form" onSubmit={e=>{e.preventDefault();void send('/api/leave-master',{method:'POST',body:JSON.stringify({site,number:person.number,fromDate:from,toDate:to,reason})},`Leave of ${person.name} saved: ${shortDate(from)} to ${shortDate(to)}.`);}}>
   <h2>Add leave for {person.name}</h2>
   <div className="am-grid">
    <label>From date<input type="date" required min="2026-11-01" value={from} onChange={e=>{setFrom(e.target.value);if(!to||to<e.target.value)setTo(e.target.value);}}/></label>
    <label>To date<input type="date" required min={from||'2026-11-01'} value={to} onChange={e=>setTo(e.target.value)}/></label>
    <label>Reason<input required minLength={LEAVE_REASON_MIN} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label>
   </div>
   <Split from={from} to={to} balance={leave.balance??0} rule={rule}/>
   <button type="submit" disabled={busy}>{busy?'Saving…':'Save leave'}</button>
  </form>}
  {error&&<p className="cr-error" role="alert">{error}</p>}
 </>;
}

// Add leave from the top of the page: the site, one of its other staff, the dates and the reason.
function AddLeave({ask,sites,site:opened,onSaved}){
 const [site,setSite]=useState(opened||(sites.length===1?sites[0].site:'')),[people,setPeople]=useState([]),[number,setNumber]=useState('');
 const [from,setFrom]=useState(''),[to,setTo]=useState(''),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{
  setPeople([]);setNumber('');if(!site)return;let live=true;
  ask('/api/leave-master/people?site='+encodeURIComponent(site)).then(answer=>{if(live)setPeople(answer.people||[]);}).catch(e=>{if(live)setError(e.message);});
  return()=>{live=false};
 },[site]);
 const submit=async event=>{
  event.preventDefault();setBusy(true);setError('');
  try{const saved=await ask('/api/leave-master',{method:'POST',body:JSON.stringify({site,number,fromDate:from,toDate:to,reason})});onSaved(`Leave of ${saved.name} saved: ${shortDate(saved.from)} to ${shortDate(saved.to)} (${saved.days} day${saved.days===1?'':'s'}).`);}
  catch(e){setError(e.message);}finally{setBusy(false);}
 };
 return <form className="am-form" onSubmit={submit}>
  <h2>Add leave</h2>
  <div className="am-grid">
   <label>Site<select required value={site} onChange={e=>setSite(e.target.value)}><option value="">Choose…</option>{sites.map(s=><option key={s.siteKey}>{s.site}</option>)}</select></label>
   <label>Employee (other staff)<select required value={number} onChange={e=>setNumber(e.target.value)}><option value="">{site?'Choose…':'Choose the site first'}</option>{people.map(p=><option key={p.number} value={p.number}>{p.name} · {p.employeeId}{p.designation?' · '+p.designation:''}</option>)}</select></label>
   <label>From date<input type="date" required min="2026-11-01" value={from} onChange={e=>{setFrom(e.target.value);if(!to||to<e.target.value)setTo(e.target.value);}}/></label>
   <label>To date<input type="date" required min={from||'2026-11-01'} value={to} onChange={e=>setTo(e.target.value)}/></label>
   <label>Reason<input required minLength={LEAVE_REASON_MIN} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label>
  </div>
  <p className="am-note">One leave can cover up to {LEAVE_MAX_DAYS} days. Which days are paid is worked out by the Final Attendance Roster from the balance on each day; open the person in Step 2 to see it.</p>
  {error&&<p className="cr-error" role="alert">{error}</p>}
  <button type="submit" disabled={busy}>{busy?'Saving…':'Save leave'}</button>
 </form>;
}

// The rule per work type and each site's work type. They change only with a Director's OTP: the change is asked with a
// reason, the Directors get the OTP, and the OTP entered here makes the change.
function Rules({ask,data,onChanged}){
 const types=data?.workTypes||[],sites=data?.sites||[];
 const [workType,setWorkType]=useState('OB'),[perYear,setPerYear]=useState('50'),[maxAtOnce,setMaxAtOnce]=useState('12'),[reason,setReason]=useState('');
 const [site,setSite]=useState(''),[siteType,setSiteType]=useState('OB'),[siteReason,setSiteReason]=useState('');
 const [request,setRequest]=useState(null),[otp,setOtp]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{const rule=types.find(t=>t.workType===workType)?.rule;setPerYear(String(rule?.perYear??0));setMaxAtOnce(String(rule?.maxAtOnce??0));},[workType,data]);
 const send=async(url,body,done)=>{
  setBusy(true);setError('');
  try{done(await ask(url,{method:'POST',body:JSON.stringify(body)}));}
  catch(e){setError(e.message);}finally{setBusy(false);}
 };
 const asked=answer=>{setRequest(answer.request);setOtp('');setReason('');setSiteReason('');};
 const trial=Number(perYear)>0?{perYear:Number(perYear),maxAtOnce:Number(maxAtOnce)}:null;
 return <div className="am-form">
  <h2>Leave rules</h2>
  <ul className="fr-holidays">{types.map(t=><li key={t.workType}><strong>{t.workType}</strong> · {t.ruleText} · {t.sites} site{t.sites===1?'':'s'}</li>)}</ul>
  <p className="am-note">A rule and a site's work type change only with a Director's OTP. Write the change and the reason; the Directors get a six-digit OTP on Telegram with your name and reason, and the OTP entered here makes the change.</p>
  {request&&<div className="fr-unlock">
   <p className="am-note">OTP sent to {request.sentTo.join(', ')} on {request.channels.join(' / ')||'Telegram'} for the {request.summary}. Reason: {request.reason}.</p>
   <label>Director's OTP<input inputMode="numeric" maxLength={6} value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,''))}/></label>
   <div className="am-actions">
    <button type="button" disabled={busy||otp.length!==6} onClick={()=>void send('/api/leave-master/change/verify',{id:request.id,otp},answer=>{setRequest(null);setOtp('');onChanged('Changed with the Director\'s OTP: '+answer.summary+'.');})}>{busy?'Checking…':'Make the change with OTP'}</button>
    <button type="button" disabled={busy} onClick={()=>setRequest(null)}>Ask again</button>
   </div>
  </div>}
  {!request&&<form className="am-grid" onSubmit={e=>{e.preventDefault();void send('/api/leave-master/change',{what:'rule',workType,perYear:Number(perYear),maxAtOnce:Number(maxAtOnce),reason},asked);}}>
   <label>Work type<select value={workType} onChange={e=>setWorkType(e.target.value)}>{WORK_TYPES.map(t=><option key={t}>{t}</option>)}</select></label>
   <label>Leaves a year (0 = no paid leave)<input type="number" required min={0} max={365} step={1} value={perYear} onChange={e=>setPerYear(e.target.value)}/></label>
   <label>Paid at one time, at most<input type="number" required min={0} max={365} step={1} value={maxAtOnce} onChange={e=>setMaxAtOnce(e.target.value)}/></label>
   <label>Reason (at least {RULE_REASON_MIN} letters)<input required minLength={RULE_REASON_MIN} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label>
   <label> <button type="submit" disabled={busy}>{busy?'Sending…':'Send rule to the Director for OTP'}</button></label>
  </form>}
  {!request&&<p className="am-note">As entered: {ruleText(trial)}. A rule applies to every month that is not locked for salary yet; a locked month keeps what it was locked with.</p>}
  {!request&&<form className="am-grid" onSubmit={e=>{e.preventDefault();void send('/api/leave-master/change',{what:'site-type',site,workType:siteType,reason:siteReason},asked);}}>
   <label>Site<select required value={site} onChange={e=>{setSite(e.target.value);setSiteType(sites.find(s=>s.site===e.target.value)?.workType==='OB'?'Coal':'OB');}}><option value="">Choose…</option>{sites.map(s=><option key={s.siteKey} value={s.site}>{s.site} · now {s.workType}</option>)}</select></label>
   <label>Work type<select value={siteType} onChange={e=>setSiteType(e.target.value)}>{WORK_TYPES.map(t=><option key={t}>{t}</option>)}</select></label>
   <label>Reason (at least {RULE_REASON_MIN} letters)<input required minLength={RULE_REASON_MIN} maxLength={500} value={siteReason} onChange={e=>setSiteReason(e.target.value)}/></label>
   <label> <button type="submit" disabled={busy}>{busy?'Sending…':'Send work type to the Director for OTP'}</button></label>
  </form>}
  {error&&<p className="cr-error" role="alert">{error}</p>}
 </div>;
}
