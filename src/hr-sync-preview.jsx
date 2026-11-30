import React,{useState} from 'react';
import {SortableHeader,sortRows,nextSort} from './sortable-table.jsx';
import ActionsTable from './actions-table.jsx';

// What a Sync of Employee Master or Employee Transfer from HR would change (server/services/hr-employee-sync.mjs).
// Nothing is written until Apply.
const n=value=>Number(value||0).toLocaleString('en-IN');
// Both lists sort by a heading (owner, 30 Nov 2026, sorting audit): the transfer date by its ISO date, the rest as shown.
const CHANGE_HEADINGS=[['employeeId','Employee ID'],['name','Name'],['label','Change'],['detail','Detail']];
const changeValue=(line,key)=>key==='employeeId'||key==='name'?line.row[key]:line[key];
const TRANSFER_HEADINGS=[['code','HR transfer'],['employee','Employee'],['fromTo','From → To'],['transferDate','Transfer date'],['outcome','In Pulse-II']];
const transferValue=(item,key)=>key==='code'?item.code||item.id:key==='employee'?[item.employeeId,item.name].filter(Boolean).join(' '):key==='fromTo'?`${item.from||item.fromSite||''} → ${item.to||item.toSite||''}`:item[key];
const headings=(list,sort,onSort)=>list.map(([key,label])=><SortableHeader key={key} label={label} sortKey={key} sort={sort} onSort={onSort} filterIcon={false}/>);
const EMPLOYEE_LISTS=[['added','New in HR',row=>`${row.site||''}${row.designation?' · '+row.designation:''}`],['siteChanged','Site changed',row=>`${row.site} → ${row.to}`],
 ['nameChanged','Name changed',row=>`${row.name} → ${row.to}`],['left','HR marks LEFT',row=>row.site],['workingAgain','Working again in HR',row=>row.site],
 ['notListed','Not on HR\'s list',row=>row.site],['siteKept','Site kept in Pulse-II',row=>`HR: ${row.hrSite} · ${row.reason}`]];

function EmployeeChanges({data}){
 const [sort,setSort]=useState({key:'',direction:'asc'});
 const changeSort=key=>setSort(current=>nextSort(current,key));
 const s=data.summary,lines=EMPLOYEE_LISTS.flatMap(([key,label,detail])=>(data.lists?.[key]||[]).map(row=>({key:key+row.employeeId+(row.id||''),label,row,detail:detail(row)})));
 return <>
  <div className="hr-sync-metrics">{[['HR lines',s.lines],['New in HR',s.added],['Details updated',s.updated],['Site changed',s.siteChanged],['HR marks LEFT',s.left],['Not on HR\'s list',s.notListed],['No change',s.unchanged]].map(([label,value])=><div key={label}><span>{label}</span><b>{n(value)}</b></div>)}</div>
  {data.leftOut?.lines>0&&<p className="master-sync-note"><strong>{n(data.leftOut.lines)} HR line(s) cannot be placed and are left out;</strong> those people stay as they are in Pulse-II. {data.leftOut.problems.slice(0,5).map(p=>`${p.employeeId} ${p.name}: ${p.problem}`).join(' · ')}</p>}
  {s.sitesNotInFile?.length>0&&<p className="master-sync-note">Not covered by HR, left as they are: {s.sitesNotInFile.map(row=>`${row.site} (${n(row.people)})`).join(', ')}.</p>}
  <div className="master-sync-table"><ActionsTable exportTitle="Sync preview · Employee Master changes from HR" printTitle="Sync preview · Employee Master changes from HR" preserveColumnOrder recordDateFilter={false}><thead><tr>{headings(CHANGE_HEADINGS,sort,changeSort)}</tr></thead><tbody>
   {lines.length?sortRows(lines,sort,changeValue,false).map(line=><tr key={line.key}><td>{line.row.employeeId}</td><td>{line.row.name}</td><td>{line.label}</td><td>{line.detail}</td></tr>):<tr><td colSpan={4}>Pulse-II already matches HR.</td></tr>}
  </tbody></ActionsTable></div>
 </>;
}

function TransferChanges({data}){
 const [sort,setSort]=useState({key:'',direction:'asc'});
 const changeSort=key=>setSort(current=>nextSort(current,key));
 const s=data.summary;
 return <>
  <div className="hr-sync-metrics">{[['Approved in HR',s.transfers],['Will move',s.move],['Already at that site',s.atSite],['Waiting',s.waiting],['Already in Pulse-II',s.done]].map(([label,value])=><div key={label}><span>{label}</span><b>{n(value)}</b></div>)}</div>
  <div className="master-sync-table"><ActionsTable exportTitle="Sync preview · Employee Transfers from HR" printTitle="Sync preview · Employee Transfers from HR" preserveColumnOrder><thead><tr>{headings(TRANSFER_HEADINGS,sort,changeSort)}</tr></thead><tbody>
   {data.items.length?sortRows(data.items,sort,transferValue,false).map(item=><tr key={item.id}><td>{item.code||item.id}</td><td>{item.employeeId} {item.name}</td><td>{item.from||item.fromSite} → {item.to||item.toSite}</td><td>{item.transferDate?new Date(item.transferDate+'T00:00:00').toLocaleDateString('en-IN'):''}</td><td>{item.outcome}</td></tr>):<tr><td colSpan={5}>Every approved HR transfer is already in Pulse-II.</td></tr>}
  </tbody></ActionsTable></div>
 </>;
}

export default function HrSyncPreview({preview,label,working,onApply,onClose}){
 const employees=preview.master==='Employee master';
 return <section className="hr-sync-preview" aria-label={`Preview of ${label} from HR`}>
  <header><h2>Preview · {label} from HR</h2><span>Nothing changed yet</span></header>
  {preview.stop&&<p className="master-sync-error" role="alert">{preview.stop.replace('Nothing was changed. Open Preview, check and apply.','Look at the list below before you apply.').replace('Open Preview, check it and apply.','Look at the list below, then apply.')}</p>}
  {employees?<EmployeeChanges data={preview}/>:<TransferChanges data={preview}/>}
  {employees&&<p className="master-sync-note">Apply writes these changes once. From then on Employee Master is copied from HR Pulse every minute.</p>}
  <footer><button type="button" onClick={onClose} disabled={working}>Close</button><button type="button" className="primary" onClick={onApply} disabled={working}>{working?'Applying…':'Apply these changes'}</button></footer>
 </section>;
}
