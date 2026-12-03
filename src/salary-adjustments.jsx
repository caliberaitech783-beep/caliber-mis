import {useEffect,useState} from 'react';
import {monthLabel,ROSTER_FIRST_MONTH} from '../shared/final-roster.mjs';
import {monthRange} from '../shared/attendance-masters.mjs';
import {REMARK_MIN} from '../shared/salary-calc.mjs';
import SmartSelect from './smart-select.jsx';
import './caliber-recheck.css';
import './attendance-masters.css';
import './salary-adjustments.css';

const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const blankEntry={number:'',otherIncome:'',otherDeduction:'',remark:''};
const schemeLabel={HPC:'HPC',FIX:'Non-HPC (Fixed)',NONE:'Scheme not set'};
const money=value=>'₹'+Number(value).toLocaleString('en-IN');

async function salaryRequest(token,path,body){
 const response=await fetch('/api/salary'+path,{headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{method:'POST',body:JSON.stringify(body)}:{})});
 const answer=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(answer.error||'Payroll adjustments could not be loaded.');
 return answer;
}

export default function SalaryAdjustments({session}){
 const [month,setMonth]=useState(()=>today().slice(0,7));
 const [date,setDate]=useState(today);
 const [site,setSite]=useState('');
 const [sites,setSites]=useState(null);
 const [error,setError]=useState('');
 const token=session.token;
 useEffect(()=>{
  let active=true;
  setError('');
  setSites(null);
  salaryRequest(token,'?month='+month).then(data=>{
   if(!active)return;
   const locations=data.sites.filter(item=>item.role.prepare);
   setSites(locations);
   setSite(current=>locations.some(item=>item.site===current)?current:locations.length===1?locations[0].site:'');
  }).catch(error=>{if(active)setError(error.message);});
  return()=>{active=false;};
 },[token,month]);
 const range=monthRange(month);
 const days=range?Number(range.to.slice(-2)):0;
 return <section className="caliber-recheck attendance-masters salary-adjustments">
  <header className="cr-head">
   <div><h1>Other Income &amp; Deductions</h1><p>Optional entries for the salary sheet.</p></div>
   <a href="/?page=salary-processing">Open Salary Processing</a>
  </header>
  <div className="am-form sa-scope">
   <h2>Other income &amp; deduction entry</h2>
   <div className="am-grid">
    <label>Location *<select required value={site} disabled={!sites} onChange={event=>setSite(event.target.value)}>
     <option value="">Choose location</option>{sites?.map(item=><option key={item.site}>{item.site}</option>)}
    </select></label>
    <label>Payroll month *<input type="month" required value={month} min={ROSTER_FIRST_MONTH} onChange={event=>{if(event.target.validity.valid&&event.target.value)setMonth(event.target.value);}}/><small>{monthLabel(month)} · {days} days</small></label>
    <label>Entry date *<input type="date" required value={date} onChange={event=>setDate(event.target.value)}/></label>
   </div>
  </div>
  {error&&<p className="cr-error" role="alert">{error}</p>}
  {!error&&!sites&&<p role="status">Loading payroll locations…</p>}
  {sites?.length===0&&<p>No payroll preparation locations are assigned to this login.</p>}
  {site&&sites?.some(item=>item.site===site)&&<EntryForm key={site+'|'+month} token={token} site={site} month={month} date={date} setDate={setDate}/>}
 </section>;
}

function EntryForm({token,site,month,date,setDate}){
 const [people,setPeople]=useState(null);
 const [entries,setEntries]=useState(null);
 const [department,setDepartment]=useState('');
 const [form,setForm]=useState(blankEntry);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [deleteEntry,setDeleteEntry]=useState(null);
 const query='?site='+encodeURIComponent(site)+'&month='+month;
 useEffect(()=>{
  let active=true;
  Promise.all([salaryRequest(token,'/master?site='+encodeURIComponent(site)),salaryRequest(token,'/adjustments'+query)]).then(([master,adjustments])=>{
   if(active){setPeople(master.people);setEntries(adjustments.entries);}
  }).catch(error=>{if(active)setError(error.message);});
  return()=>{active=false;};
 },[token,site,query]);
 const departments=[...new Set((people||[]).map(person=>person.department).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
 const options=(people||[]).filter(person=>!department||person.department===department);
 const employee=options.find(person=>String(person.number)===form.number);
 const update=key=>event=>setForm(current=>({...current,[key]:event.target.value}));
 function select(number){
  const entry=entries?.find(row=>String(row.number)===number);
  setForm(entry?{number,otherIncome:entry.otherIncome,otherDeduction:entry.otherDeduction,remark:entry.remark}:{...blankEntry,number});
  if(entry?.date)setDate(entry.date);
  setNotice('');
 }
 async function save(event){
  event.preventDefault();
  if(!employee||!date||busy)return;
  setBusy(true);setError('');setNotice('');
  try{
   const saved=await salaryRequest(token,'/other-adjustments',{site,month,date,...form});
   setEntries(current=>[...current.filter(row=>String(row.number)!==String(saved.number)),saved].sort((a,b)=>a.name.localeCompare(b.name)));
   setNotice(saved.name+' was saved for '+monthLabel(month)+'.');
  }catch(error){setError(error.message);}
  finally{setBusy(false);}
 }
 async function remove(row){
  if(busy)return;
  setBusy(true);setError('');setNotice('');
  try{
   await salaryRequest(token,'/other-adjustments/delete',{site,month,number:row.number,deleteId:row.deleteId});
   setEntries(current=>current.filter(entry=>entry.number!==row.number));
   setDeleteEntry(null);
   if(form.number===String(row.number))setForm(blankEntry);
   setNotice(`Entry for ${row.name} was deleted from ${monthLabel(month)} payroll.`);
   if(typeof BroadcastChannel!=='undefined'){
    const channel=new BroadcastChannel('salary-adjustments-changed');
    channel.postMessage({site,month});
    channel.close();
   }
  }catch(error){setError(error.message);}
  finally{setBusy(false);}
 }
 const visibleEntries=(entries||[]).filter(row=>(row.otherIncome||row.otherDeduction)&&(!department||options.some(person=>String(person.number)===String(row.number)))&&(!form.number||String(row.number)===form.number));
 return <>
  <form className="am-form sa-entry" onSubmit={save}>
   <fieldset disabled={busy||!people||!entries}>
    <div className="am-grid">
     <label>Department<SmartSelect searchable aria-label="Search department" value={department} onChange={event=>{setDepartment(event.target.value);select('');}}>
      <option value="">All departments</option>{departments.map(name=><option key={name}>{name}</option>)}
     </SmartSelect></label>
     <label>Employee name<SmartSelect searchable aria-label="Search employee name or ID" required value={form.number} onChange={event=>select(event.target.value)}>
      <option value="">Choose employee ({options.length})</option>{options.map(person=><option key={person.number} value={person.number}>{person.name} · {person.employeeId}</option>)}
     </SmartSelect></label>
     <label>Salary scheme<input readOnly value={employee?schemeLabel[employee.scheme]||'Scheme not set':''} placeholder="Fetched per employee"/></label>
    </div>
    <h2>New entry</h2>
    <div className="am-grid">
     <label>Employee ID *<input readOnly value={employee?.employeeId||''}/></label>
     <label>Name *<input readOnly value={employee?.name||''}/></label>
     <label>Other income (₹)<input type="number" min="0" step="1" placeholder="0" value={form.otherIncome} onChange={update('otherIncome')}/></label>
     <label>Other deduction (₹)<input type="number" min="0" step="1" placeholder="0" value={form.otherDeduction} onChange={update('otherDeduction')}/></label>
     <label>Remark *<input required minLength={REMARK_MIN} maxLength={300} placeholder="e.g. arrears, canteen dues" value={form.remark} onChange={update('remark')}/></label>
    </div>
    <div className="sa-actions">
     <button className="cr-run" type="submit" disabled={!employee||!date}>{busy?'Saving…':'Save'}</button>
     <button type="button" onClick={()=>{select('');setError('');}}>Clear</button>
    </div>
   </fieldset>
  </form>
  {error&&<p className="cr-error" role="alert">{error}</p>}
  {notice&&<p className="am-notice" role="status">{notice}</p>}
  {entries&&<section className="am-form">
   <h2>Saved entries</h2>
   {deleteEntry&&<div className="sa-confirm" role="group" aria-label="Confirm deletion">
    <p>Delete other income and deductions for {deleteEntry.name} in {monthLabel(month)}?</p>
    <div className="sa-actions">
     <button type="button" disabled={busy} onClick={()=>void remove(deleteEntry)}>{busy?'Deleting…':'Confirm delete'}</button>
     <button type="button" disabled={busy} onClick={()=>setDeleteEntry(null)}>Cancel</button>
    </div>
   </div>}
   {visibleEntries.length?<div className="sa-table"><table>
    <thead><tr><th>Employee</th><th>Entry date</th><th>Other income</th><th>Other deduction</th><th>Remark</th><th>Actions</th></tr></thead>
    <tbody>{visibleEntries.map(row=><tr key={row.number}><td>{row.name} · CMPL{row.number}</td><td>{row.date||'—'}</td><td>{money(row.otherIncome)}</td><td>{money(row.otherDeduction)}</td><td>{row.remark}</td><td>{row.deleteId&&<button type="button" disabled={busy} aria-label={`Delete entry for ${row.name}`} onClick={()=>{setDeleteEntry(row);setError('');setNotice('');}}>Delete</button>}</td></tr>)}</tbody>
   </table></div>:<p>No entries for this selection.</p>}
  </section>}
 </>;
}
