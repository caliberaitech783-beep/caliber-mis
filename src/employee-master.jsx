import {suggestedCaliberId} from '../shared/employee-identity.mjs';
import {employeeStatusLabel} from '../shared/hr-employee-master.mjs';
import SmartSelect from './smart-select.jsx';
import React,{useEffect,useState,useRef} from 'react';
import {StepBackButton} from './step-back.jsx';
import {SortableHeader,sortRowsBlanksLast} from './sortable-table.jsx';
import ActionsTable from './actions-table.jsx';
import MasterImportPreview from './master-import-preview.jsx';
import {previewImportRows,defaultImportSelection,selectedImportRecords,UPDATE_IMPORT_LABELS} from './master-import-preview.mjs';
import {EMPLOYEE_FIELDS} from '../shared/employee-master-fields.mjs';
import {isErpEmployee} from '../shared/erp-employee-fields.mjs';
import {employeeSiteSheets} from './employee-site-export.mjs';
import HrMasterImport from './hr-master-import.jsx';
import EmployeeSiteMoves from './employee-site-moves.jsx';
import EmployeeMasterDoor,{DOOR_CLOSED_TITLE} from './employee-master-door.jsx';
import './employee-master.css';
const labelGroups={Identity:['caliberId','caliberCode','employeeCode','name','employeeShortName','gender','dateOfBirth','fatherName','spouseName','maritalStatus','bloodGroup'],Employment:['departmentName','designationName','employeeGrade','currentDepartmentName','currentDesignationName','dateOfAppointment','dateOfJoining','shiftName','staffType','employeeType','locationName','currentLocation','currentStaffType','status','companyName','skills','workCentre','resignationStatus','resignationAcceptenceDate'],Contact:['presentAddress','presentCity','presentState','presentPhoneNo','permanentAddress','permanentCity','permanentState','officeMobileNo','officeEmailId','personalMobileNo','personalEmailId']};
// The register's headings sort the page on screen (the server sends 50 at a time); View details does not sort.
const registerColumns=[['caliberId','Employee ID'],['caliberCode','Caliber ID'],['name','Employee name'],['department','Department'],['designation','Designation'],['site','Location'],['status','Status']];
function employeeRegisterValue(r={},key){
 if(key==='department')return r.currentDepartmentName||r.departmentName||'';
 if(key==='designation')return r.currentDesignationName||r.designationName||'';
 // What the cards go by: a person who is not on HR's list is never matched on a card, whatever the old status says.
 if(key==='status')return employeeStatusLabel(r);
 return r[key]??'';
}
export default function EmployeeMaster({session,ExportMenu,PrintButton,parseCsv,ReportSection}){
 const [data,setData]=useState({records:[],total:0,sites:[]}),[q,setQ]=useState(''),[site,setSite]=useState(''),[page,setPage]=useState(0),[selected,setSelected]=useState(null),[draft,setDraft]=useState(null),[tab,setTab]=useState('Identity'),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[exportRows,setExportRows]=useState(null),[siteExportRows,setSiteExportRows]=useState(null);const file=useRef(),profile=useRef();
 // Import preview: the file is read and checked first; only the ticked rows are sent (rows already in the master update by Employee ID).
 const [importing,setImporting]=useState(null),[importSelected,setImportSelected]=useState(()=>new Set());
 // Employees are created, edited and deleted only in HR Pulse: the buttons that do so work only while the owner has allowed it on Telegram.
 const [doorOpen,setDoorOpen]=useState(false);const closedTitle=doorOpen?undefined:DOOR_CLOSED_TITLE;
 const [registerSort,setRegisterSort]=useState({key:'',direction:'asc'});const changeRegisterSort=key=>setRegisterSort(current=>({key,direction:current.key===key&&current.direction==='asc'?'desc':'asc'}));
 useEffect(()=>{if(selected||draft)profile.current?.scrollIntoView({behavior:'smooth',block:'start'});},[selected?.id,Boolean(draft)]);
 const api=async(path='',options={})=>{const r=await fetch('/api/employee-master'+path,{...options,headers:{Authorization:`Bearer ${session.token}`,'Content-Type':'application/json'}});const b=await r.json();if(!r.ok)throw new Error(b.error||'Employee Master unavailable.');return b;};
 const query=`?q=${encodeURIComponent(q)}&site=${encodeURIComponent(site)}&page=${page}`;
 const load=async()=>{setError('');try{setData(await api(query));}catch(e){setError(e.message)}};
 useEffect(()=>{let live=true;setExportRows(null);setSiteExportRows(null);const t=setTimeout(()=>api(query).then(d=>{if(live)setData(d)}).catch(e=>live&&setError(e.message)),250);return()=>{live=false;clearTimeout(t)}},[q,site,page,session.token]);
 const save=async e=>{e.preventDefault();setBusy(true);setError('');try{const r=await api(draft.id?'/'+draft.id:'',{method:draft.id?'PUT':'POST',body:JSON.stringify(draft)});setSelected(r);setDraft(null);setNotice('Employee saved. Login access is managed separately in Login Details.');await load()}catch(e){setError(e.message)}finally{setBusy(false)}};
 const importFields=EMPLOYEE_FIELDS.map(([k,l])=>[k,l]);
 const importFile=async e=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;setBusy(true);setError('');try{const text=await f.text(),records=f.name.endsWith('.json')?JSON.parse(text):parseCsv(text,importFields);if(!Array.isArray(records)||!records.length)throw new Error('No usable rows in the file.');const ids=records.map(r=>String(r?.caliberId??'').trim()).filter(Boolean);const {existing}=ids.length?await api('/import-check',{method:'POST',body:JSON.stringify({ids})}):{existing:[]};const preview=previewImportRows(records,[],importFields,{idKey:'caliberId',existingIds:existing});setImporting({name:f.name,preview});setImportSelected(defaultImportSelection(preview,{tickExisting:true}));}catch(e){setError(e.message)}finally{setBusy(false)}};
 const applyImport=async()=>{const records=selectedImportRecords(importing.preview,importSelected);if(!records.length)return;setBusy(true);setError('');try{const r=await api('/import',{method:'POST',body:JSON.stringify({records})});setNotice(`${r.added} added · ${r.updated} updated by Employee ID`);setImporting(null);await load()}catch(e){setError(e.message)}finally{setBusy(false)}};
 const current=draft||selected;const known=Object.values(labelGroups).flat();const visible=EMPLOYEE_FIELDS.filter(([k])=>tab==='Other details'?!known.includes(k):(labelGroups[tab]||[]).includes(k));const columns=[...EMPLOYEE_FIELDS.map(([key,label])=>({label,value:r=>r[key]||''})),{label:'Working Hours',value:r=>r.hrWorkingHours||''}];
 // Site-wise download: every site (the Location filter is set aside, the search box still applies), one Excel sheet per site.
 const prepareSiteExport=async()=>{try{setBusy(true);setError('');const r=await api(`?q=${encodeURIComponent(q)}&site=&page=0&export=1`);setSiteExportRows(r.records);if(r.total>r.records.length)setError(`Site-wise download holds the first ${r.records.length.toLocaleString('en-IN')} of ${r.total.toLocaleString('en-IN')} employees.`);else setNotice(`Site-wise download ready: ${r.records.length.toLocaleString('en-IN')} employees. Open Site-wise download and choose Excel for one sheet per site.`)}catch(e){setError(e.message)}finally{setBusy(false)}};
 return <section className="employee-master"><header className="employee-master-hero"><div><small>MASTERS / EMPLOYEES</small><h1>Employee Master</h1><p>Employee profiles · Separate Employee ID and Caliber ID</p></div><div className="employee-actions"><button onClick={()=>{setDraft({});setSelected(null);setTab('Identity');}} disabled={busy||!doorOpen} title={closedTitle}>New employee</button><button onClick={load}>Refresh</button><button onClick={()=>file.current.click()} disabled={busy||!doorOpen} title={closedTitle}>Import CSV / JSON</button><button onClick={async()=>{try{setBusy(true);setExportRows((await api(query+'&export=1')).records)}catch(e){setError(e.message)}finally{setBusy(false)}}} disabled={busy}>Prepare filtered export</button>{exportRows&&<ExportMenu title="Employee Master" columns={columns} rows={exportRows}/>}<button onClick={prepareSiteExport} disabled={busy}>Prepare site-wise download</button>{siteExportRows&&<ExportMenu title="Employee Master site-wise" label="Site-wise download" columns={columns} rows={siteExportRows} excelSheets={()=>employeeSiteSheets(siteExportRows,columns,'Employee Master')}/>}</div></header><input hidden type="file" ref={file} accept=".csv,.json" onChange={importFile}/>{importing&&(()=>{const chosen=selectedImportRecords(importing.preview,importSelected);return <section className="employee-import-review" aria-label="Import preview"><h2>Import preview · {importing.name}</h2><p>Rows whose Employee ID is already in the master update that employee; the others are added. Only ticked rows are imported.</p><MasterImportPreview name="Employee Master" fields={importFields} preview={importing.preview} selected={importSelected} onSelectedChange={setImportSelected} labels={UPDATE_IMPORT_LABELS}/><div className="employee-actions"><button type="button" onClick={()=>void applyImport()} disabled={busy||!doorOpen||!chosen.length} title={closedTitle}>{busy?'Importing…':`Import ${chosen.length} ticked row${chosen.length===1?'':'s'}`}</button><button type="button" onClick={()=>setImporting(null)} disabled={busy}>Cancel</button></div></section>;})()}
 {/* The lock: employees are changed only in HR Pulse; the owner opens Pulse-II's doors on Telegram (src/employee-master-door.jsx). */}
 <EmployeeMasterDoor session={session} onChange={setDoorOpen}/>
 {/* HR's all-sites Excel as the Employee Master: preview, then apply (src/hr-master-import.jsx). */}
 <HrMasterImport session={session} onApplied={load} locked={!doorOpen}/>
 {/* The register of site moves approved by OTP, for HR (src/employee-site-moves.jsx). */}
 <EmployeeSiteMoves session={session}/>
 {error&&<p className="employee-error" role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
 <div className="employee-search"><label>Search employees<input placeholder="Employee ID, Caliber ID, name or department" value={q} onChange={e=>{setQ(e.target.value);setPage(0)}}/></label><label>Location<SmartSelect value={site} onChange={e=>{setSite(e.target.value);setPage(0)}}><option value="">All locations</option>{data.sites.map(s=><option key={s}>{s}</option>)}</SmartSelect></label><strong>{data.total.toLocaleString('en-IN')} employees</strong></div>
 {/* The page of 50 employees on the shared report table: a filter and sort menu on every heading (VLB look). The search
     and location above still choose which employees the server sends; Previous / Next move between pages of 50. */}
 {ReportSection?<div className="employee-register-report"><ReportSection title="Employee Master" category="employee-master" description={'Page '+(page+1)+' · '+data.records.length+' of '+data.total.toLocaleString('en-IN')+' employees'} showSearch={false} recordDateFilter={false} smartPrintAction rows={data.records} rowKey={r=>r.id} emptyMessage="No employees match this search."
  columns={[...registerColumns.map(([key,label])=>({key,label,blanksLast:true,value:r=>employeeRegisterValue(r,key)})),{key:'details',label:'Details',value:()=>'',render:r=><button onClick={()=>{setSelected(r);setDraft(null);setTab('Identity');}}>View details</button>}]}/></div>:<div className="employee-register"><ActionsTable exportTitle={'Employee Master · Page '+(page+1)} printTitle={'Employee Master · Page '+(page+1)} preserveColumnOrder recordDateFilter={false}><thead><tr>{registerColumns.map(([key,label])=><SortableHeader key={key} label={label} sortKey={key} sort={registerSort} onSort={changeRegisterSort} filterIcon={false}/>)}<th></th></tr></thead><tbody>{sortRowsBlanksLast(data.records,registerSort,employeeRegisterValue).map(r=><tr key={r.id}><td>{r.caliberId}</td><td>{r.caliberCode}</td><td>{r.name}</td><td>{r.currentDepartmentName||r.departmentName}</td><td>{r.currentDesignationName||r.designationName}</td><td>{r.site}</td><td>{r.status}</td><td><button onClick={()=>{setSelected(r);setDraft(null);setTab('Identity');}}>View details</button></td></tr>)}</tbody></ActionsTable></div>}<div className="employee-pagination"><button disabled={!page||Boolean(draft)} onClick={()=>setPage(p=>p-1)}>Previous</button><span>Page {page+1} of {Math.max(1,Math.ceil(data.total/50))}</span><button disabled={(page+1)*50>=data.total||Boolean(draft)} onClick={()=>setPage(p=>p+1)}>Next</button></div>
 {current&&<section className="employee-profile" ref={profile}><header><div><h2>{current.name||'New employee'}</h2><p>Employee ID: <strong>{current.caliberId||'Enter Employee ID'}</strong> · Caliber ID: <strong>{current.caliberCode||suggestedCaliberId(current.caliberId)||'—'}</strong> · {current.currentDesignationName||current.designationName||''} · {current.site||''}</p>{(current.hrListed===false||current.hrLeft===true)&&<p className="employee-erp-note employee-hr-note" role="note"><strong>{employeeStatusLabel(current)}.</strong> This number is not put on a trip card or a job card, whatever the old status says. Only HR can add or correct this person.</p>}{current.erpMissing===true?<p className="employee-erp-note">Not in ERP: this employee was not in the last ERP copy. Details are kept as last seen.</p>:isErpEmployee(current)?<p className="employee-erp-note">From ERP · last changed by the ERP sync {new Date(current.erpSyncedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})}. Employees are edited in HR Pulse.</p>:null}</div><div className="employee-actions">{!draft&&<><button onClick={()=>setDraft({...selected})} disabled={!doorOpen} title={closedTitle}>Edit employee</button><PrintButton title={'Employee Master — '+current.name} columns={[{label:'Field',value:r=>r.label},{label:'Details',value:r=>r.value}]} rows={[...EMPLOYEE_FIELDS.map(([key,label])=>({label,value:current[key]||'—'})),{label:'Working Hours',value:current.hrWorkingHours||'—'}]} smartPrintItem/></>}<StepBackButton onBack={()=>{setSelected(null);setDraft(null)}} label="Back to list"/></div></header><nav>{[...Object.keys(labelGroups),'Other details'].map(t=><button className={tab===t?'active':''} key={t} onClick={()=>setTab(t)}>{t}</button>)}</nav><form onSubmit={save}><div className="employee-fields">{/* Working Hours is set in HR Pulse (Job & Posting Details) and copied here; it is never edited in Pulse-II. */}{tab==='Employment'&&<label key="hrWorkingHours" title="Set in HR Pulse"><span>Working Hours (HR Pulse)</span><output>{current.hrWorkingHours||'—'}</output></label>}{visible.map(([key,label])=><label key={key}><span>{label}</span>{draft?<input value={draft[key]||''} onChange={e=>setDraft(d=>({...d,[key]:e.target.value,...(key==='caliberId'&&(!d.caliberCode||d.caliberCode===suggestedCaliberId(d.caliberId))?{caliberCode:suggestedCaliberId(e.target.value)}:{})}))} required={['caliberId','name'].includes(key)}/>:<output>{current[key]||'—'}</output>}</label>)}</div>{draft&&<footer><button disabled={busy} type="submit">{busy?'Saving…':'Save employee'}</button><button type="button" onClick={()=>setDraft(null)}>Cancel</button></footer>}</form></section>}
 </section>
}

export function EmployeeCurrentLocation({session}){
 const [employeeId,setEmployeeId]=useState(''),[employee,setEmployee]=useState(null),[location,setLocation]=useState('');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 async function request(path,options){
   const response=await fetch('/api/employee-master/location'+path,{
     ...options,headers:{Authorization:`Bearer ${session.token}`,'Content-Type':'application/json'}
   });
   const data=await response.json();
   if(!response.ok)throw new Error(data.error||'Employee location unavailable.');
   return data;
 }
 async function search(event){
   event.preventDefault();
   setBusy(true);setError('');setNotice('');setEmployee(null);
   try{
     const result=await request('?employeeId='+encodeURIComponent(employeeId.trim()));
     setEmployee(result);setLocation(result.currentLocation);
   }catch(error){setError(error.message);}
   finally{setBusy(false);}
 }
 async function save(event){
   event.preventDefault();
   setBusy(true);setError('');setNotice('');
   try{
     const result=await request('/'+employee.id,{method:'PUT',body:JSON.stringify({currentLocation:location,revision:employee.revision})});
     setEmployee(result);setLocation(result.currentLocation);setNotice('Current Location saved.');
   }catch(error){setError(error.message);}
   finally{setBusy(false);}
 }
 return <section className="employee-master">
   <h1>Employee Current Location</h1>
   <p className="employee-site-rule">This screen gives a site to a worker who has none. It is switched off: employees are changed only in HR Pulse, and Save works only while the owner has allowed it on Telegram (ask on the Employee Master page). A worker's site changes by a transfer approved in HR Pulse, or by Fetch from Pulse-II with OTP on a card.</p>
   <form className="employee-search" onSubmit={search}>
     <label>Employee ID<input required maxLength={100} value={employeeId} disabled={busy} onChange={event=>{setEmployeeId(event.target.value);setEmployee(null);setNotice('');}}/></label>
     <button disabled={busy}>Find employee</button>
   </form>
   {error&&<p className="employee-error" role="alert">{error}</p>}
   {notice&&<p role="status">{notice}</p>}
   {employee&&<form className="employee-search" onSubmit={save}>
     <strong>{employee.name} ({employee.employeeId})</strong>
     <label>Current Location<input value={location} maxLength={4000} disabled={busy} onChange={event=>setLocation(event.target.value)}/></label>
     <button disabled={busy||location.trim()===employee.currentLocation}>Save Current Location</button>
   </form>}
 </section>;
}
