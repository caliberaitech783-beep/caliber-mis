// C-Dir against HR Pulse (owner, 5 Dec 2026; rule: shared/cdir-hr-compare.mjs; read: server/routes/cdir-hr-compare.mjs).
// On Masters › Employee Master. A comparison only: it changes nothing in C-Dir, in Employee Master or in HR Pulse. It is
// read when the panel is opened, and again on Refresh.
import React,{useState} from 'react';
import {CDIR_HR_FIELDS,CDIR_HR_GROUPS} from '../shared/cdir-hr-compare.mjs';
import {SortableHeader,sortRows,nextSort} from './sortable-table.jsx';
import ActionsTable from './actions-table.jsx';

const n=value=>Number(value||0).toLocaleString('en-IN');
const LISTS=['different','onlyCdir','onlyHr','matched'];
const LIST_LABEL=Object.fromEntries(CDIR_HR_GROUPS);
export const CDIR_COMPARE_SHOWN=1000;
const PERSON=[['empId','Emp ID'],['name','Name'],['site','Site'],['department','Department'],['designation','Designation'],['category','Category']];
// One line a difference: a person with three different fields is three lines, so each can be sorted and filtered.
export const differenceLines=people=>people.flatMap(person=>person.differences.map(d=>({...person,field:d.label,cdir:d.cdir,hr:d.hrBlank?'(blank in HR Pulse)':d.hr})));
const HEADINGS={different:[...PERSON.slice(0,3),['field','Field'],['cdir','C-Dir'],['hr','HR Pulse']],onlyCdir:[...PERSON,['why','Why']],onlyHr:PERSON,matched:PERSON};

export default function CdirHrCompare({session}){
 const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[list,setList]=useState('different'),[sort,setSort]=useState({key:'',direction:'asc'});
 const load=async()=>{setBusy(true);setError('');
  try{
   const response=await fetch('/api/employee-master/cdir-compare',{headers:{Authorization:`Bearer ${session.token}`}});
   const body=await response.json();
   if(!response.ok)throw new Error(body.error||'The comparison is unavailable.');
   setData(body);
  }catch(e){setError(e.message);}finally{setBusy(false);}};
 const s=data?.summary;
 const rows=!data?[]:list==='different'?differenceLines(data.different):data[list]||[];
 const shown=sortRows(rows,sort,(row,key)=>row[key],false).slice(0,CDIR_COMPARE_SHOWN);
 return <details className="employee-site-moves cdir-hr-compare" onToggle={event=>{if(event.currentTarget.open&&!data&&!busy)void load();}}>
  <summary>C-Dir against HR Pulse</summary>
  <p>A comparison only: nothing is changed. C-Dir's own people are set against the people HR Pulse holds (HR Pulse's copy in Employee Master), found by the number of the Employee ID. After C-Dir is switched to HR Pulse, the HR Pulse value is the one shown.</p>
  {error&&<p className="employee-error" role="alert">{error}</p>}
  {busy&&<p role="status">Reading…</p>}
  {s&&<>
   <button type="button" onClick={()=>void load()} disabled={busy}>Refresh</button>
   <p><strong>C-Dir:</strong> {n(s.cdirLines)} lines · {n(s.cdirPeople)} working people · {n(s.vacant)} vacant post{s.vacant===1?'':'s'} · {n(s.resigned)} marked resigned{s.repeatedIds?` · ${n(s.repeatedIds)} Emp IDs on more than one line`:''}. <strong>HR Pulse:</strong> {n(s.hrPeople)} working people.</p>
   <div className="employee-site-moves-table"><table><thead><tr><th>Site</th>{CDIR_HR_GROUPS.map(([key,label])=><th key={key}>{label}</th>)}</tr></thead>
    <tbody>{data.sites.map(line=><tr key={line.site}><td>{line.site}</td>{CDIR_HR_GROUPS.map(([key])=><td key={key}>{n(line[key])}</td>)}</tr>)}
     <tr><td><strong>All</strong></td>{CDIR_HR_GROUPS.map(([key])=><td key={key}><strong>{n(s[key])}</strong></td>)}</tr></tbody></table></div>
   <p><strong>Different, by field</strong> (HR Pulse holds another value · HR Pulse holds it blank): {CDIR_HR_FIELDS.map(([key,label])=>`${label} ${n(data.fields[key].different)} · ${n(data.fields[key].hrBlank)}`).join(' | ')}</p>
   {s.onlyCdir>0&&<p><strong>Only in C-Dir, why:</strong> {Object.entries(s.onlyCdirWhy).filter(([,count])=>count).map(([why,count])=>`${why} ${n(count)}`).join(' | ')}</p>}
   {s.onlyHr>0&&<p><strong>Only in HR Pulse, by category:</strong> {Object.entries(s.onlyHrByCategory).sort((a,b)=>b[1]-a[1]).map(([category,count])=>`${category} ${n(count)}`).join(' | ')}</p>}
   <p className="cdir-hr-lists">{LISTS.map(key=><button key={key} type="button" className={key===list?'active':''} aria-pressed={key===list} onClick={()=>{setList(key);setSort({key:'',direction:'asc'});}}>{LIST_LABEL[key]} ({n(key==='different'?s.different:s[key])})</button>)}</p>
   {rows.length>shown.length&&<p>Showing the first {n(shown.length)} of {n(rows.length)} lines.</p>}
   {!rows.length?<p>Nobody on this list.</p>
    :<div className="employee-site-moves-table"><ActionsTable exportTitle={'C-Dir against HR Pulse · '+LIST_LABEL[list]} printTitle={'C-Dir against HR Pulse · '+LIST_LABEL[list]} preserveColumnOrder recordDateFilter={false}>
      <thead><tr>{HEADINGS[list].map(([key,label])=><SortableHeader key={key} label={label} sortKey={key} sort={sort} onSort={key=>setSort(current=>nextSort(current,key))} filterIcon={false}/>)}</tr></thead>
      <tbody>{shown.map((row,index)=><tr key={index}>{HEADINGS[list].map(([key])=><td key={key}>{row[key]}</td>)}</tr>)}</tbody></ActionsTable></div>}
  </>}
 </details>;
}
