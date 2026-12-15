// C-Dir sub-tab "All employees (HR Pulse)" (owner, 5 Dec 2026: two sub-tabs in C-Dir, one with the category A, B … people
// C-Dir keeps, one with every working person HR Pulse holds). Rule: cdirHrPeople in shared/cdir-hr-compare.mjs; read:
// GET /api/cdir/hr-people (server/routes/cdir-hr-compare.mjs). It only reads; nothing is edited here.
// Step 1 picks a site, Step 2 lists its people. The list shows the first CDIR_HR_PEOPLE_SHOWN lines of a choice; the
// search and the category narrow it, and Actions exports what is shown.
import React,{useEffect,useMemo,useState} from 'react';
import {Building2,RefreshCw,Search,TriangleAlert} from 'lucide-react';
import SmartSelect from './smart-select.jsx';
import ActionsTable from './actions-table.jsx';
import {SortableHeader,sortRowsBlanksLast,nextSort} from './sortable-table.jsx';

const ALL='ALL';
export const CDIR_HR_PEOPLE_SHOWN=2000;
const n=value=>Number(value||0).toLocaleString('en-IN');
const COLUMNS=[['empId','Emp ID'],['name','Name'],['category','HR category'],['designation','Designation'],['department','Department'],['site','Site'],['reportingTo','Reports to'],['mobile','Mobile']];
// The people of one choice: site, category and the words typed (every word must be found in the line).
export function hrPeopleFor(people,{site=ALL,category=ALL,search=''}={}){
  const words=String(search).toLowerCase().split(/\s+/).filter(Boolean);
  return people.filter(person=>(site===ALL||person.siteKey===site)&&(category===ALL||(person.category||'(no category)')===category)
    &&(!words.length||words.every(word=>COLUMNS.some(([key])=>String(person[key]||'').toLowerCase().includes(word)))));
}

export default function CdirHrPeople({token,ReportSection}){
  const [state,setState]=useState({loading:true,error:'',data:null}),[attempt,setAttempt]=useState(0);
  const [site,setSite]=useState(ALL),[category,setCategory]=useState(ALL),[search,setSearch]=useState(''),[sort,setSort]=useState({key:'',direction:'asc'});
  useEffect(()=>{const controller=new AbortController();setState({loading:true,error:'',data:null});
    fetch('/api/cdir/hr-people',{headers:{Authorization:`Bearer ${token}`},cache:'no-store',signal:controller.signal}).then(async response=>{const result=await response.json();if(!response.ok)throw new Error(result.error||'HR Pulse people are unavailable.');setState({loading:false,error:'',data:result});}).catch(error=>{if(!controller.signal.aborted)setState({loading:false,error:error.message,data:null});});
    return()=>controller.abort();},[token,attempt]);
  const data=state.data,people=data?.people||[];
  const sitePeople=useMemo(()=>hrPeopleFor(people,{site}),[people,site]);
  const categories=useMemo(()=>{const counts=new Map();for(const person of sitePeople){const key=person.category||'(no category)';counts.set(key,(counts.get(key)||0)+1);}return [...counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));},[sitePeople]);
  const rows=useMemo(()=>hrPeopleFor(sitePeople,{category,search}),[sitePeople,category,search]);
  const shown=useMemo(()=>sortRowsBlanksLast(rows,sort,(person,key)=>person[key]).slice(0,CDIR_HR_PEOPLE_SHOWN),[rows,sort]);
  if(state.loading)return <div className="cdir-state"><RefreshCw className="spin"/><h2>Loading HR Pulse people</h2><p>Reading every working person HR Pulse holds…</p></div>;
  if(state.error)return <div className="cdir-state error"><TriangleAlert/><h2>HR Pulse people unavailable</h2><p>{state.error}</p><button type="button" onClick={()=>setAttempt(value=>value+1)}>Try again</button></div>;
  const siteLabel=site===ALL?'All sites':data.sites.find(line=>line.key===site)?.label||site;
  const title=`All employees (HR Pulse) · ${siteLabel}${category!==ALL?` · ${category}`:''}${search.trim()?` · "${search.trim()}"`:''}`;
  const chooseSite=key=>{setSite(key);setCategory(ALL);};
  return <>
    <section className="cdir-section cdir-hr-people"><div className="cdir-section-head"><div><h2>Step 1 · Site</h2><p>{n(people.length)} working people in HR Pulse across {n(data.sites.length)} sites. This list only reads HR Pulse's copy; people are changed in HR Pulse.</p></div><button type="button" onClick={()=>setAttempt(value=>value+1)}><RefreshCw/>Refresh</button></div>
      <div className="cdir-site-chips cdir-hr-people-sites"><button type="button" className={site===ALL?'active':''} onClick={()=>chooseSite(ALL)}><Building2/>All sites <span>{n(people.length)}</span></button>{data.sites.map(line=><button type="button" key={line.key} className={site===line.key?'active':''} onClick={()=>chooseSite(line.key)}>{line.label} <span>{n(line.people)}</span></button>)}</div>
    </section>
    <section className="cdir-section cdir-hr-people"><div className="cdir-section-head"><div><h2>Step 2 · People · {siteLabel}</h2><p>{n(rows.length)} {rows.length===1?'person':'people'} match.{rows.length>shown.length?` Showing the first ${n(shown.length)}: pick a site or a category, or type a name or ID, to narrow it.`:''}{data.contacts?'':' Mobile numbers are hidden for your login.'}</p></div></div>
      <div className="cdir-filter-grid cdir-hr-people-filters">
        <label><span>HR category</span><SmartSelect value={category} onChange={event=>setCategory(event.target.value)}><option value={ALL}>All categories ({n(sitePeople.length)})</option>{categories.map(([key,count])=><option key={key} value={key}>{key} ({n(count)})</option>)}</SmartSelect></label>
        <label className="cdir-name-filter"><span>Name, ID, designation or department</span><div><Search/><input value={search} onChange={event=>setSearch(event.target.value)} placeholder="Search HR Pulse people…"/></div></label>
      </div>
      {!rows.length?<div className="cdir-empty">Nobody matches this choice.</div>
      :ReportSection?<div className="cdir-report"><ReportSection title={title} category="caliber-directory" description={n(shown.length)+(shown.length===1?' person':' people')} showSearch={false} recordDateFilter={false} smartPrintAction rows={shown} rowKey={person=>person.empId} emptyMessage="Nobody matches this choice."
          columns={COLUMNS.map(([key,label])=>({key,label,blanksLast:true,value:person=>person[key]||'—'}))}/></div>
      :<div className="cdir-table-scroll"><ActionsTable className="cdir-table" exportTitle={title} printTitle={title} preserveColumnOrder recordDateFilter={false} showRowNumbers={false}>
          <thead><tr><th>Sr no</th>{COLUMNS.map(([key,label])=><SortableHeader key={key} label={label} sortKey={key} sort={sort} onSort={key=>setSort(current=>nextSort(current,key))} filterIcon={false}/>)}</tr></thead>
          <tbody>{shown.map((person,index)=><tr key={person.empId}><td>{index+1}</td>{COLUMNS.map(([key])=><td key={key}>{person[key]||'—'}</td>)}</tr>)}</tbody>
        </ActionsTable></div>}
    </section>
  </>;
}
