import SmartSelect from './smart-select.jsx';
import React,{useEffect,useMemo,useState} from 'react';
import {runDownloadNotice} from './download-notice.mjs';
import {
  BookUser,Building2,Download,FilterX,LayoutDashboard,
  Network,Pencil,RefreshCw,Search,TableProperties,TriangleAlert,UsersRound,X,
} from 'lucide-react';
import {buildCdirOrganisation,cdirPersonId} from '../shared/cdir-organisation.mjs';
import './caliber-directory-page.css';
import {directoryLeadership} from './cdir-overview.mjs';
import CdirEmployeeEdit from './cdir-employee-edit.jsx';
import CdirHrPeople from './cdir-hr-people.jsx';
import EmployeeTransferTrail from './employee-transfer-trail.jsx';
import TableSmartPrint from './table-smart-print.jsx';
import ActionsTable from './actions-table.jsx';
import {SortableHeader,sortRowsBlanksLast,sortRows,nextSort} from './sortable-table.jsx';

const ALL='ALL';
const SITE_LEADERSHIP=/\b(project manager|production manager|maintenance manager|manager mechanical|hr manager|site manager|store manager|manager|incharge|supervisor|head)\b/i;

const clean=value=>String(value||'').trim();
const unique=values=>[...new Set(values.filter(Boolean))].sort((a,b)=>a.localeCompare(b));
const statusOf=person=>clean(person.status).toUpperCase()||'ACTIVE';
const activePerson=person=>statusOf(person)!=='VACANT'&&Boolean(clean(person.name));
const officeSite=site=>/\b(head|corporate) office\b/i.test(clean(site?.label));
const rowKey=(person,index)=>`${person.siteId}|${person.cat}|${person._k||person.empId||person.name||index}`;

function flattenDirectory(directory){
  const sitesById=Object.fromEntries((directory.sites||[]).map(site=>[site.id,site]));
  const rows=[];
  for(const [key,people] of Object.entries(directory.matrix||{})){
    const split=key.lastIndexOf('|');
    const siteId=key.slice(0,split),cat=key.slice(split+1),site=sitesById[siteId]||{};
    for(const person of people||[])rows.push({...person,siteId,siteLabel:site.label||siteId,region:site.group||'OTHER',cat});
  }
  return rows.sort((a,b)=>(directory.categories||[]).indexOf(a.cat)-(directory.categories||[]).indexOf(b.cat)||(b.rank||0)-(a.rank||0)||clean(a.name).localeCompare(clean(b.name)));
}

function csvCell(value){return `"${String(value??'').replaceAll('"','""')}"`;}
function exportRows(rows){return runDownloadNotice('Directory CSV',()=>{
  const columns=[['Employee ID','empId'],['Name','name'],['Category','cat'],['Designation','designation'],['Department','department'],['Site / Office','siteLabel'],['Reports to','reportingTo'],['Contact','contact'],['Email','email'],['Status','status']];
  const lines=[columns.map(([label])=>csvCell(label)).join(',')];
  rows.forEach(row=>lines.push(columns.map(([,key])=>csvCell(row[key])).join(',')));
  const blob=new Blob([`\ufeff${lines.join('\r\n')}`],{type:'text/csv;charset=utf-8'});
  const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download=`caliber-directory-${new Date().toISOString().slice(0,10)}.csv`;link.click();URL.revokeObjectURL(link.href);
});}

// The directory's headings sort the list; Sr no stays 1, 2, 3 down the list on screen, Organisation does not sort.
const directoryColumns=[['name','Name'],['cat','Cat'],['designation','Designation'],['department','Department'],['siteLabel','Site / Office'],['reportingTo','Reports to'],['contact','Contact'],['status','Status']];
function directoryValue(person={},key){
  if(key==='name')return activePerson(person)?clean(person.name):'';
  if(key==='status')return statusOf(person);
  return clean(person[key]);
}

// The cells that are more than text: the name opens the profile, Cat and Status are badges, the contact can be called.
function directoryCell(key,onSelect){
  if(key==='name')return person=>activePerson(person)?<button className="cdir-person-link" type="button" onClick={()=>onSelect(person)}>{person.name}</button>:<span className="cdir-vacant-name">Vacant position</span>;
  if(key==='cat')return person=><span className="cdir-cat">{person.cat||'—'}</span>;
  if(key==='contact')return person=>person.contact?(person.contact.includes('*')?person.contact:<a href={`tel:${person.contact}`}>{person.contact}</a>):'—';
  if(key==='status')return person=><span className={`cdir-status ${statusOf(person).toLowerCase()}`}>{statusOf(person)}</span>;
  return undefined;
}
function DirectoryTable({rows,printTitle,onSelect,onOrganisation,organisationManagers,empty='No employees match these filters.',ReportSection}){
  const [sort,setSort]=useState({key:'',direction:'asc'});
  if(!rows.length)return <div className="cdir-empty">{empty}</div>;
  const changeSort=key=>setSort(current=>({key,direction:current.key===key&&current.direction==='asc'?'desc':'asc'}));
  // In the MIS app the list sits on the shared report table: a filter and sort menu on every heading, Rows, Actions and
  // Smart Print (VLB look). The name / role search and the filters above still narrow it first.
  if(ReportSection)return <div className="cdir-report"><ReportSection title={printTitle} category="caliber-directory" description={rows.length+(rows.length===1?' person':' people')} showSearch={false} recordDateFilter={false} smartPrintAction rows={rows} rowKey={(person,index)=>rowKey(person,index)} emptyMessage={empty}
    columns={[...directoryColumns.map(([key,label])=>({key,label,blanksLast:true,value:person=>key==='name'?(activePerson(person)?person.name:'Vacant position'):key==='status'?statusOf(person):person[key]||'—',sortValue:person=>directoryValue(person,key),render:directoryCell(key,onSelect)})),
     ...(onOrganisation?[{key:'organisation',label:'Organisation',value:()=>'',render:person=>organisationManagers?.has(cdirPersonId(person))?<button className="cdir-org-link" type="button" onClick={()=>onOrganisation(person)}><Network/>View team</button>:<span className="cdir-no-team">—</span>}]:[])]}/></div>;
  return <div className="cdir-table-scroll"><ActionsTable className="cdir-table" exportTitle={printTitle} printTitle={printTitle} preserveColumnOrder recordDateFilter={false} showRowNumbers={false}>
    <thead><tr><th>Sr no</th>{directoryColumns.map(([key,label])=><SortableHeader key={key} label={label} sortKey={key} sort={sort} onSort={changeSort} filterIcon={false}/>)}{onOrganisation&&<th data-smart-print-skip="">Organisation</th>}</tr></thead>
    <tbody>{sortRowsBlanksLast(rows,sort,directoryValue).map((person,index)=><tr key={rowKey(person,index)}>
      <td>{index+1}</td><td>{activePerson(person)?<button className="cdir-person-link" type="button" onClick={()=>onSelect(person)}>{person.name}</button>:<span className="cdir-vacant-name">Vacant position</span>}</td>
      <td><span className="cdir-cat">{person.cat||'—'}</span></td><td>{person.designation||'—'}</td><td>{person.department||'—'}</td><td>{person.siteLabel||'—'}</td><td>{person.reportingTo||'—'}</td>
      <td>{person.contact?(person.contact.includes('*')?person.contact:<a href={`tel:${person.contact}`}>{person.contact}</a>):'—'}</td><td><span className={`cdir-status ${statusOf(person).toLowerCase()}`}>{statusOf(person)}</span></td>
      {onOrganisation&&<td>{organisationManagers?.has(cdirPersonId(person))?<button className="cdir-org-link" type="button" onClick={()=>onOrganisation(person)}><Network/>View team</button>:<span className="cdir-no-team">—</span>}</td>}
    </tr>)}</tbody>
  </ActionsTable></div>;
}

function ProfileDrawer({person,onClose,onEdit,token}){
  if(!person)return null;
  const details=[['Employee ID',person.empId],['Category',person.cat],['Designation',person.designation],['Department',person.department],['Site / Office',person.siteLabel],['Reports to',person.reportingTo],['Contact',person.contact],['WhatsApp',person.whatsapp],['Email',person.email],['Date of joining',person.doj],['Status',statusOf(person)]];
  return <div className="cdir-drawer-backdrop" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)onClose();}}><aside className="cdir-profile-drawer" role="dialog" aria-modal="true" aria-label={`${person.name} profile`}>
    <header className="mis-popup-close-header"><div className="cdir-avatar">{clean(person.name).split(/\s+/).slice(0,2).map(part=>part[0]).join('')}</div><div><small>Employee profile</small><h2>{person.name}</h2><p>{person.designation||'Designation not recorded'}</p></div><div className="cdir-profile-actions">{onEdit&&person.recordId&&<button className="cdir-profile-edit" type="button" onClick={()=>onEdit(person)} aria-label="Edit employee details" title="Edit employee details"><Pencil/></button>}<button type="button" onClick={onClose} aria-label="Close employee profile" className="mis-popup-close">× Close</button></div></header>

    <dl>{details.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value||'—'}</dd></div>)}</dl>{person.empId&&<EmployeeTransferTrail token={token} empId={person.empId}/>}
  </aside></div>;
}

function SummaryHero({meta,rows,leadershipCount,scopeLabel,mode='corporate'}){
  const sanctioned=rows.length,filled=rows.filter(person=>statusOf(person)==='ACTIVE').length,vacant=rows.filter(person=>statusOf(person)==='VACANT').length;
  const corporate=mode==='corporate';
  return <section className="cdir-hero">
    <div><span>{scopeLabel}</span><h2>{corporate?'Leadership Dashboard':'Site Overview'}</h2><p>Roster last updated: {meta.generated||'live from Masters'} · {corporate?'All A and A1 leadership profiles in the selected locations':'Showing the senior managers, incharges and supervisors recorded for the selected sites.'}</p></div>
    <div className="cdir-hero-stats"><article><span>Sanctioned</span><strong>{sanctioned}</strong></article><article><span>Filled</span><strong>{filled}</strong></article><article className="vacant"><span>Vacant</span><strong>{vacant}</strong></article><article><span>{corporate?'Leadership shown':'Site leaders shown'}</span><strong>{leadershipCount}</strong></article></div>
  </section>;
}

// The leaderboard's headings sort it (owner, 30 Nov 2026, sorting audit); Rank is each manager's place by filled positions
// and moves with the manager.
const LEADERBOARD_HEADINGS=[['rank','Rank'],['name','Project Manager'],['site','Site'],['filled','Filled team'],['vacant','Vacant'],['total','Sanctioned']];
const leaderboardValue=(entry,key)=>key==='name'?clean(entry.person.name):key==='site'?clean(entry.person.siteLabel):entry[key];
function ProjectManagerLeaderboard({rows,printScope=''}){
  const [sort,setSort]=useState({key:'',direction:'asc'});
  const changeSort=key=>setSort(current=>nextSort(current,key));
  const managers=[],seen=new Set();
  rows.filter(person=>activePerson(person)&&/\bproject manager\b/i.test(person.designation||'')).forEach(person=>{
    const key=`${person.name||person.empId}|${person.siteId}`;if(seen.has(key))return;seen.add(key);
    const team=rows.filter(member=>member.siteId===person.siteId);
    managers.push({person,filled:team.filter(member=>statusOf(member)==='ACTIVE').length,vacant:team.filter(member=>statusOf(member)==='VACANT').length,total:team.length});
  });
  managers.sort((a,b)=>b.filled-a.filled||a.vacant-b.vacant||clean(a.person.name).localeCompare(clean(b.person.name)));
  managers.forEach((entry,index)=>{entry.rank=index+1;});
  return <section className="cdir-section"><div className="cdir-section-head"><div><h2>Project Manager Site Coverage</h2><p>Directory coverage ranked by filled team positions. This is a staffing view, not a performance score.</p></div></div>
    {managers.length?<div className="cdir-table-scroll"><ActionsTable className="cdir-table" exportTitle={'Project Manager Site Coverage'+printScope} printTitle={'Project Manager Site Coverage'+printScope} preserveColumnOrder recordDateFilter={false} showRowNumbers={false}><thead><tr>{LEADERBOARD_HEADINGS.map(([key,label])=><SortableHeader key={key} label={label} sortKey={key} sort={sort} onSort={changeSort} filterIcon={false}/>)}</tr></thead><tbody>{sortRows(managers,sort,leaderboardValue,false).map(entry=><tr key={`${entry.person.siteId}-${entry.person.name}`}><td><b>{entry.rank}</b></td><td><b>{entry.person.name}</b></td><td>{entry.person.siteLabel}</td><td>{entry.filled}</td><td>{entry.vacant}</td><td>{entry.total}</td></tr>)}</tbody></ActionsTable></div>:<div className="cdir-empty">No Project Manager is assigned in this directory scope.</div>}
  </section>;
}

function MatrixView({directory,rows,onSite,onCategory,printScope=''}){
  const siteIds=new Set(rows.map(row=>row.siteId)),sites=(directory.sites||[]).filter(site=>siteIds.has(site.id));
  return <section className="cdir-section"><div className="cdir-section-head"><div><h2>Category × Site Matrix</h2><p>Select a count to open the matching directory records.</p></div></div>{rows.length>0&&<TableSmartPrint row title={'Category × Site Matrix'+printScope}/>}<div className="cdir-table-scroll"><table className="cdir-table cdir-matrix"><thead><tr><th>Category</th>{sites.map(site=><th key={site.id}><button type="button" onClick={()=>onSite(site.id)}>{site.label}</button></th>)}<th>Total</th></tr></thead><tbody>{(directory.categories||[]).map(category=>{
    const counts=sites.map(site=>rows.filter(row=>row.siteId===site.id&&row.cat===category).length);return <tr key={category}><th><button type="button" onClick={()=>onCategory(category)}>{category}</button></th>{counts.map((count,index)=><td key={sites[index].id}>{count}</td>)}<td><b>{counts.reduce((sum,count)=>sum+count,0)}</b></td></tr>;
  })}</tbody></table></div></section>;
}

function OrganisationBranch({personId,model,onSelect,trail=new Set()}){
  if(trail.has(personId))return null;
  const person=model.personById.get(personId);if(!person)return null;
  const nextTrail=new Set(trail);nextTrail.add(personId);
  const children=model.childrenById.get(personId)||[];
  return <li><button className="cdir-org-person" type="button" onClick={()=>onSelect(person)}><strong>{person.name}</strong><span>{person.designation||'Designation not recorded'}</span><small>{person.siteLabel||'Site not recorded'}{children.length?` · ${children.length} direct report${children.length===1?'':'s'}`:''}</small></button>{children.length>0&&<ul>{children.map(childId=><OrganisationBranch key={childId} personId={childId} model={model} onSelect={onSelect} trail={nextTrail}/>)}</ul>}</li>;
}

// The chart as Smart Print lines: one line per person, top-down, in the order the tree shows them.
const ORGANISATION_PRINT_COLUMNS=[{key:'level',label:'Level',value:row=>row.level},{key:'name',label:'Name',value:row=>row.name},{key:'designation',label:'Designation',value:row=>row.designation},{key:'site',label:'Site / Office',value:row=>row.site},{key:'reports',label:'Direct reports',value:row=>row.reports},{key:'manager',label:'Reports to',value:row=>row.manager}];
function organisationPrintRows(model,roots){
  const rows=[];
  const visit=(personId,level,manager,trail)=>{
    if(trail.has(personId))return;
    const person=model.personById.get(personId);if(!person)return;
    const children=model.childrenById.get(personId)||[],nextTrail=new Set(trail);nextTrail.add(personId);
    rows.push({level:String(level),name:person.name,designation:person.designation||'Designation not recorded',site:person.siteLabel||'Site not recorded',reports:String(children.length),manager:manager||'—'});
    children.forEach(childId=>visit(childId,level+1,person.name,nextTrail));
  };
  roots.forEach(rootId=>visit(rootId,1,'',new Set()));
  return rows;
}

export function OrganisationView({model,rootPerson,rootIds,onSelect,onShowAll,filtered=false,printScope=''}){
  const requestedId=rootPerson?cdirPersonId(rootPerson):'';
  const focusedId=requestedId&&model.managerIds.has(requestedId)?requestedId:'';
  const roots=focusedId?[focusedId]:Array.isArray(rootIds)?rootIds:model.roots;
  const focused=focusedId?model.personById.get(focusedId):null;
  const reports=focusedId?model.descendantIds(focusedId).length:0;
  return <section className="cdir-section cdir-organisation"><div className="cdir-section-head"><div><h2>{focused?`${focused.name}'s Organisation`:'Organisation Chart'}</h2><p>{focused?`${reports} employee${reports===1?'':'s'} report under this person.`:filtered?'Reporting managers matching the selected filters are shown with their complete downstream teams.':'All employees who have reporting teams, with everyone under them. Reporting lines use C-Directory first and the User Master Superior field as a fallback.'}</p></div>{focused&&<button type="button" onClick={onShowAll}><Network/>Show full chart</button>}</div>{roots.length?<><TableSmartPrint row title={focused?`${focused.name}'s Organisation`:'Organisation Chart'+printScope} rows={organisationPrintRows(model,roots)} columns={ORGANISATION_PRINT_COLUMNS}/><div className="cdir-org-forest" role="region" aria-label="Top-down organisation chart" tabIndex={0}>{roots.map(rootId=><ul className="cdir-org-tree" key={rootId}><OrganisationBranch personId={rootId} model={model} onSelect={onSelect}/></ul>)}</div></>:<div className="cdir-empty">{filtered?'No employee with a reporting team matches the selected filters.':'No employee reporting relationships are recorded in Masters.'}</div>}</section>;
}

function StaffDirectory({token,ReportSection}){
  const [editing,setEditing]=useState(null);
  const [state,setState]=useState({loading:true,error:'',directory:null});
  const [attempt,setAttempt]=useState(0),[scope,setScope]=useState('all'),[accessTab,setAccessTab]=useState('all'),[view,setView]=useState('dashboard'),[selected,setSelected]=useState(null),[organisationRoot,setOrganisationRoot]=useState(null);
  const [filters,setFilters]=useState({region:ALL,site:ALL,department:ALL,designation:ALL,category:ALL,name:''});
  useEffect(()=>{const controller=new AbortController();setState({loading:true,error:'',directory:null});fetch('/api/cdir/directory',{headers:{Authorization:`Bearer ${token}`},cache:'no-store',signal:controller.signal}).then(async response=>{const result=await response.json();if(!response.ok)throw new Error(result.error||'Could not load the directory.');if(!result.matrix)throw new Error('Directory records are unavailable.');setState({loading:false,error:'',directory:result});}).catch(error=>{if(!controller.signal.aborted)setState({loading:false,error:error.message,directory:null});});return()=>controller.abort();},[token,attempt]);
  const directory=state.directory,viewer=directory?.viewer||{};
  const allRows=useMemo(()=>directory?flattenDirectory(directory):[],[directory]);
  const scopeRows=useMemo(()=>accessTab==='my-site'?allRows.filter(row=>(viewer.siteIds||[]).includes(row.siteId)):allRows,[accessTab,allRows,viewer.siteIds]);
  const organisation=useMemo(()=>buildCdirOrganisation(scopeRows),[scopeRows]);
  const scopedSites=useMemo(()=>accessTab==='my-site'?(directory?.sites||[]).filter(site=>(viewer.siteIds||[]).includes(site.id)):directory?.sites||[],[accessTab,directory,viewer.siteIds]);
  const regionRows=useMemo(()=>scopeRows.filter(row=>filters.region===ALL||row.region===filters.region),[scopeRows,filters.region]);
  const siteOptions=useMemo(()=>scopedSites.filter(site=>filters.region===ALL?(accessTab==='my-site'||officeSite(site)):site.group===filters.region),[scopedSites,filters.region,accessTab]);
  const siteRows=useMemo(()=>regionRows.filter(row=>filters.site===ALL||row.siteId===filters.site),[regionRows,filters.site]);
  const departments=useMemo(()=>unique(siteRows.map(row=>clean(row.department))),[siteRows]);
  const departmentRows=useMemo(()=>siteRows.filter(row=>filters.department===ALL||clean(row.department)===filters.department),[siteRows,filters.department]);
  const designations=useMemo(()=>unique(departmentRows.map(row=>clean(row.designation))),[departmentRows]);
  const categoryBaseRows=useMemo(()=>{const query=clean(filters.name).toLowerCase();return departmentRows.filter(row=>(filters.designation===ALL||clean(row.designation)===filters.designation)&&(!query||[row.name,row.designation,row.department,row.empId,row.siteLabel].some(value=>clean(value).toLowerCase().includes(query))));},[departmentRows,filters.designation,filters.name]);
  const filteredRows=useMemo(()=>categoryBaseRows.filter(row=>filters.category===ALL||row.cat===filters.category),[categoryBaseRows,filters.category]);
  const corporateLeadership=useMemo(()=>directoryLeadership(filteredRows),[filteredRows]);
  const siteLeadership=useMemo(()=>{const active=filteredRows.filter(activePerson);const senior=active.filter(person=>SITE_LEADERSHIP.test(clean(person.designation)));return (senior.length?senior:active).sort((a,b)=>(b.rank||0)-(a.rank||0)||clean(a.siteLabel).localeCompare(clean(b.siteLabel))||clean(a.name).localeCompare(clean(b.name))).slice(0,10);},[filteredRows]);
  const overviewMode=corporateLeadership.length?'corporate':'site',leadership=corporateLeadership.length?corporateLeadership:siteLeadership;
  const employeeRows=useMemo(()=>filteredRows.filter(activePerson),[filteredRows]);
  const vacancies=useMemo(()=>filteredRows.filter(person=>statusOf(person)==='VACANT'),[filteredRows]);
  const organisationScope=useMemo(()=>buildCdirOrganisation(siteRows),[siteRows]);
  const organisationFilterActive=filters.department!==ALL||filters.designation!==ALL||filters.category!==ALL||Boolean(clean(filters.name));
  const organisationFilterRoots=useMemo(()=>{
    if(!organisationFilterActive)return undefined;
    const candidates=new Set(employeeRows.map(cdirPersonId).filter(id=>organisationScope.managerIds.has(id)));
    return [...candidates].filter(id=>{
      const visited=new Set([id]);let parentId=organisationScope.parentById.get(id);
      while(parentId&&!visited.has(parentId)){
        if(candidates.has(parentId))return false;
        visited.add(parentId);parentId=organisationScope.parentById.get(parentId);
      }
      return true;
    });
  },[employeeRows,organisationFilterActive,organisationScope]);
  const organisationGeographyFiltered=accessTab==='my-site'||filters.region!==ALL||filters.site!==ALL;
  const browseCountRows=view==='people'||view==='organisation'?employeeRows:view==='vacancies'?vacancies:filteredRows;
  const categoryCountRows=view==='people'||view==='organisation'?categoryBaseRows.filter(activePerson):view==='vacancies'?categoryBaseRows.filter(person=>statusOf(person)==='VACANT'):categoryBaseRows;
  const currentExportRows=view==='people'?employeeRows:view==='vacancies'?vacancies:filteredRows;
  const rootScopeKey='all';
  const setFilter=(key,value)=>{setFilters(current=>({...current,[key]:value,...(key==='region'?{site:ALL,department:ALL,designation:ALL}:{}) ,...(key==='site'?{department:ALL,designation:ALL}:{}) ,...(key==='department'?{designation:ALL}:{})}));if(key==='region')setScope(value===ALL?rootScopeKey:`region:${value}`);if(key==='site')setScope(value===ALL?(filters.region===ALL?rootScopeKey:`region:${filters.region}`):`site:${value}`);};
  const resetFilters=()=>{setFilters({region:ALL,site:ALL,department:ALL,designation:ALL,category:ALL,name:''});setScope(rootScopeKey);};
  const showAllPeople=()=>{resetFilters();setView('people');requestAnimationFrame(()=>document.getElementById('cdir-directory-views')?.scrollIntoView({behavior:'smooth',block:'start'}));};
  const openOrganisation=person=>{setOrganisationRoot(person);setView('organisation');requestAnimationFrame(()=>document.getElementById('cdir-directory-views')?.scrollIntoView({behavior:'smooth',block:'start'}));};
  const openFiltered=(next)=>{const targetSite=next.site?(directory?.sites||[]).find(site=>site.id===next.site):null;const targetRegion=targetSite&&['WCL','NCL'].includes(targetSite.group)?targetSite.group:targetSite?ALL:next.region;setFilters(current=>({...current,...next,...(targetSite?{region:targetRegion,department:ALL,designation:ALL}:{})}));if(targetSite)setScope(`site:${targetSite.id}`);else if(next.region)setScope(next.region===ALL?rootScopeKey:`region:${next.region}`);setView('people');};
  if(state.loading)return <section className="caliber-directory-page"><div className="cdir-state"><RefreshCw className="spin"/><h2>Loading Caliber Directory</h2><p>Reading the current roster from Masters…</p></div></section>;
  if(state.error)return <section className="caliber-directory-page"><div className="cdir-state error"><TriangleAlert/><h2>Directory unavailable</h2><p>{state.error}</p><button type="button" onClick={()=>setAttempt(value=>value+1)}>Try again</button></div></section>;
  const allSites=scopedSites;
  const assignedTabSites=(directory.sites||[]).filter(site=>(viewer.siteIds||[]).includes(site.id));
  const scopeRegion=scope.startsWith('region:')?scope.slice(7):scope.startsWith('site:')?allSites.find(site=>site.id===scope.slice(5))?.group:'';
  const headOffice=allSites.find(site=>/\bhead office\b/i.test(site.label));
  const corporateOffice=allSites.find(site=>/\bcorporate office\b/i.test(site.label));
  const accessRegions=['WCL','NCL'].filter(region=>allSites.some(site=>site.group===region));
  const rootScope={key:rootScopeKey,label:'All',detail:accessTab==='my-site'?'All assigned sites':'Every region and site',icon:Building2};
  const primaryScopeOptions=accessTab==='my-site'?[rootScope,...assignedTabSites.map(site=>({key:`site:${site.id}`,label:site.label,detail:'Assigned site',icon:Building2}))]:[
    rootScope,
    ...(headOffice?[{key:`site:${headOffice.id}`,label:headOffice.label,detail:'Head Office',icon:Building2}]:[]),
    ...(corporateOffice?[{key:`site:${corporateOffice.id}`,label:corporateOffice.label,detail:'Corporate Office',icon:Building2}]:[]),
    ...accessRegions.map(region=>({key:`region:${region}`,label:region,detail:`${allSites.filter(site=>site.group===region).length} assigned site${allSites.filter(site=>site.group===region).length===1?'':'s'}`,icon:Building2})),
  ];
  const regionalSiteOptions=accessTab==='all'&&accessRegions.includes(scopeRegion)?allSites.filter(site=>site.group===scopeRegion).map(site=>({key:`site:${site.id}`,label:site.label,detail:`${site.group} site`,icon:Building2})):[];
  const scopeOptions=[...primaryScopeOptions,...regionalSiteOptions];
  const activeScope=scopeOptions.find(option=>option.key===scope)||scopeOptions[0];
  const scopeLabel=activeScope?.detail||'No sites assigned';
  // Added to every Smart Print title, so a printed list says which filters it was taken with.
  const printScope=[filters.site!==ALL?allSites.find(site=>site.id===filters.site)?.label:filters.region!==ALL?filters.region:accessTab==='my-site'?'My sites':'All sites',filters.department!==ALL&&filters.department,filters.designation!==ALL&&filters.designation,filters.category!==ALL&&`Category ${filters.category}`,clean(filters.name)&&`"${clean(filters.name)}"`].filter(Boolean).map(part=>` · ${part}`).join('');
  const regionOptions=['WCL','NCL'].filter(region=>allSites.some(site=>site.group===region));
  const browseHeadOffice=scopedSites.find(site=>/\bhead office\b/i.test(site.label));
  const browseCorporateOffice=scopedSites.find(site=>/\bcorporate office\b/i.test(site.label));
  const browseRegions=['WCL','NCL'].filter(region=>scopedSites.some(site=>site.group===region));
  const expandedBrowseRegion=browseRegions.includes(filters.region)?filters.region:'';
  const browseSiteRows=expandedBrowseRegion?allSites.filter(site=>site.group===expandedBrowseRegion):[];
  const selectAccessTab=tab=>{setAccessTab(tab);setOrganisationRoot(null);resetFilters();};
  const selectScope=option=>{const site=option.key.startsWith('site:')?allSites.find(item=>item.id===option.key.slice(5)):null;const region=option.key.startsWith('region:')?option.key.slice(7):site&&accessRegions.includes(site.group)?site.group:ALL;setScope(option.key);setFilters({region:region||ALL,site:site?.id||ALL,department:ALL,designation:ALL,category:ALL,name:''});};
  const browseTo=(region=ALL,site=ALL)=>{setScope(site!==ALL?`site:${site}`:region!==ALL?`region:${region}`:rootScopeKey);setFilters(current=>({...current,region,site,department:ALL,designation:ALL}));};
  return <section className="caliber-directory-page" aria-label="Caliber Directory">
    <header className="cdir-page-head"><div><span className="cdir-page-icon"><BookUser/></span><div><p>C-Directory</p><h1>Employee Directory</h1><small>Live roster from Users &amp; Employees Masters · {directory.meta?.generated}</small></div></div><div className="cdir-head-actions"><span className={`cdir-profile-badge ${viewer.profile||'all-user'}`}><UsersRound/>{viewer.label||'All directory'}{(viewer.sites||[]).length>0&&<small>{viewer.sites.join(' · ')}</small>}</span><button type="button" onClick={()=>exportRows(currentExportRows)}><Download/>Export</button><button type="button" onClick={()=>setAttempt(value=>value+1)} aria-label="Refresh directory"><RefreshCw/></button></div></header>

    <section className="cdir-scope-panel" aria-label="Directory access scope"><div className="cdir-scope-row" role="tablist" aria-label="Directory access"><button type="button" role="tab" aria-selected={accessTab==='all'} className={accessTab==='all'?'active':''} onClick={()=>selectAccessTab('all')}><Building2/><span><b>All</b><small>Every region and site</small></span><em>{allRows.length}</em></button><button type="button" role="tab" aria-selected={accessTab==='my-site'} className={accessTab==='my-site'?'active':''} onClick={()=>selectAccessTab('my-site')}><UsersRound/><span><b>My Site</b><small>Assigned sites</small></span><em>{allRows.filter(row=>(viewer.siteIds||[]).includes(row.siteId)).length}</em></button></div><div className="cdir-scope-sites"><div role="tablist" aria-label="Location subtabs">{primaryScopeOptions.map(option=>{const Icon=option.icon;const count=option.key.startsWith('region:')?scopeRows.filter(row=>row.region===option.key.slice(7)).length:option.key.startsWith('site:')?scopeRows.filter(row=>row.siteId===option.key.slice(5)).length:scopeRows.length;const selected=(activeScope?.key||'')===option.key;const containsSelectedSite=scope.startsWith('site:')&&option.key===`region:${scopeRegion}`;return <button type="button" role="tab" key={option.key} aria-selected={selected} className={selected?'active':containsSelectedSite?'parent-active':''} onClick={()=>selectScope(option)}><Icon/><span><b>{option.label}</b><small>{option.detail}</small></span><em>{count}</em></button>})}</div></div>{regionalSiteOptions.length>0&&<div className="cdir-scope-sites"><strong>{scopeRegion||"Assigned"} sites</strong><div role="tablist" aria-label={`${scopeRegion||"Assigned"} sites`}>{regionalSiteOptions.map(option=>{const selected=(activeScope?.key||'')===option.key;const count=allRows.filter(row=>row.siteId===option.key.slice(5)).length;return <button type="button" role="tab" key={option.key} aria-selected={selected} className={selected?'active':''} onClick={()=>selectScope(option)}><Building2/><span>{option.label}</span><em>{count}</em></button>})}</div></div>}</section>

    <section className="cdir-filter-card"><div className="cdir-filter-title"><Search/><div><strong>Find people</strong><small>Filters apply in order: Region → Site / Office → Department → Designation → Name</small></div><button type="button" onClick={resetFilters}><FilterX/>Clear filters</button></div><div className="cdir-filter-grid">
      <label><span>Region</span><SmartSelect value={filters.region} onChange={event=>setFilter('region',event.target.value)}><option value={ALL}>All regions</option>{regionOptions.map(region=><option key={region} value={region}>{region}</option>)}</SmartSelect></label>
      <label><span>Site / Office</span><SmartSelect value={filters.site} onChange={event=>setFilter('site',event.target.value)}><option value={ALL}>All sites and offices</option>{siteOptions.map(site=><option key={site.id} value={site.id}>{site.label}</option>)}</SmartSelect></label>
      <label><span>Department</span><SmartSelect value={filters.department} onChange={event=>setFilter('department',event.target.value)}><option value={ALL}>All departments</option>{departments.map(value=><option key={value}>{value}</option>)}</SmartSelect></label>
      <label><span>Designation</span><SmartSelect value={filters.designation} onChange={event=>setFilter('designation',event.target.value)}><option value={ALL}>All designations</option>{designations.map(value=><option key={value}>{value}</option>)}</SmartSelect></label>
      <label className="cdir-name-filter"><span>Name, ID or role</span><div><Search/><input value={filters.name} onChange={event=>setFilter('name',event.target.value)} placeholder="Search directory…"/></div></label>
    </div></section>

    <nav id="cdir-directory-views" className="cdir-view-nav" aria-label="Directory views">{[
      ['dashboard','Overview',LayoutDashboard],['people','Directory',UsersRound],['vacancies','Vacancies',TriangleAlert],['matrix','Category matrix',TableProperties],['organisation','Organisation chart',Network],
    ].map(([key,label,Icon])=><button type="button" key={key} className={view===key?'active':''} onClick={()=>{setView(key);if(key==='organisation')setOrganisationRoot(null);}}><Icon/>{label}{key==='people'&&<span>{employeeRows.length}</span>}{key==='vacancies'&&<span>{vacancies.length}</span>}</button>)}</nav>

    <div className="cdir-browse"><div className="cdir-site-chips"><b>Browse:</b><button type="button" className={filters.region===ALL&&filters.site===ALL?'active':''} onClick={()=>browseTo()}>All sites <span>{browseCountRows.length}</span></button>{browseHeadOffice&&<button type="button" className={filters.site===browseHeadOffice.id?'active':''} onClick={()=>browseTo(ALL,browseHeadOffice.id)}>{browseHeadOffice.label} <span>{browseCountRows.filter(row=>row.siteId===browseHeadOffice.id).length}</span></button>}{browseCorporateOffice&&<button type="button" className={filters.site===browseCorporateOffice.id?'active':''} onClick={()=>browseTo(ALL,browseCorporateOffice.id)}>{browseCorporateOffice.label} <span>{browseCountRows.filter(row=>row.siteId===browseCorporateOffice.id).length}</span></button>}{browseRegions.map(region=><button type="button" className={filters.region===region?'active':''} key={region} onClick={()=>browseTo(region,ALL)}>{region} <span>{browseCountRows.filter(row=>row.region===region).length}</span></button>)}</div>{expandedBrowseRegion&&<div className="cdir-site-chips cdir-region-sites"><b>{expandedBrowseRegion} sites:</b>{browseSiteRows.map(site=><button type="button" className={filters.site===site.id?'active':''} key={site.id} onClick={()=>browseTo(expandedBrowseRegion,site.id)}>{site.label} <span>{browseCountRows.filter(row=>row.siteId===site.id).length}</span></button>)}</div>}</div>
    <div className="cdir-category-chips"><b>Category:</b><button type="button" className={filters.category===ALL?'active':''} onClick={()=>setFilter('category',ALL)}>All <span>{categoryCountRows.length}</span></button>{(directory.categories||[]).map(category=><button type="button" className={filters.category===category?'active':''} key={category} onClick={()=>{setFilter('category',category);setView('people');}}>{category} <span>{categoryCountRows.filter(row=>row.cat===category).length}</span></button>)}</div>

    {view==='dashboard'&&<><SummaryHero meta={directory.meta||{}} rows={filteredRows} leadershipCount={leadership.length} scopeLabel={scopeLabel} mode={overviewMode}/><section className="cdir-section"><div className="cdir-section-head"><div><h2>{overviewMode==='corporate'?'Leadership roster':'Site leadership roster'}</h2><p>{leadership.length} {overviewMode==='corporate'?'leadership':'senior site'} profile{leadership.length===1?'':'s'} in the selected scope.</p></div></div><DirectoryTable rows={leadership} ReportSection={ReportSection} printTitle={(overviewMode==='corporate'?'Leadership roster':'Site leadership roster')+printScope} onSelect={setSelected} empty="No active employee profiles match these filters."/></section><div className="cdir-show-all"><button type="button" onClick={showAllPeople}>Show all people <span aria-hidden="true">→</span></button></div>{(viewer.allAccess||viewer.profile==='project-manager')&&<ProjectManagerLeaderboard rows={filteredRows} printScope={printScope}/>}</>}
    {view==='people'&&<section className="cdir-section"><div className="cdir-section-head"><div><h2>{filters.site===ALL?'Employee directory':siteOptions.find(site=>site.id===filters.site)?.label||'Employee directory'}</h2><p>{employeeRows.length} available employee{employeeRows.length===1?'':'s'} match the selected filters.</p></div><button type="button" onClick={()=>exportRows(employeeRows)}><Download/>Export current view</button></div><DirectoryTable rows={employeeRows} ReportSection={ReportSection} printTitle={'Employee directory'+printScope} onSelect={setSelected} onOrganisation={openOrganisation} organisationManagers={organisation.managerIds} empty="No employees match these filters."/></section>}
    {view==='vacancies'&&<section className="cdir-section"><div className="cdir-section-head"><div><h2>Vacancies</h2><p>{vacancies.length} vacant sanctioned position{vacancies.length===1?'':'s'} in the selected scope.</p></div><button type="button" onClick={()=>exportRows(vacancies)}><Download/>Export vacancies</button></div><DirectoryTable rows={vacancies} ReportSection={ReportSection} printTitle={'Vacancies'+printScope} onSelect={setSelected} empty="No vacancies match these filters."/></section>}
    {view==='matrix'&&<MatrixView directory={{...directory,sites:scopedSites}} rows={filteredRows} printScope={printScope} onSite={site=>openFiltered({site})} onCategory={category=>openFiltered({category})}/>} {view==='organisation'&&<OrganisationView model={organisationRoot?organisation:organisationScope} rootPerson={organisationRoot} rootIds={organisationRoot?undefined:organisationFilterRoots} filtered={!organisationRoot&&(organisationFilterActive||organisationGeographyFiltered)} onSelect={setSelected} onShowAll={()=>setOrganisationRoot(null)} printScope={printScope}/>}<ProfileDrawer token={token} person={editing?null:selected} onClose={()=>setSelected(null)} onEdit={viewer.canEditEmployees?setEditing:undefined}/>
    {editing&&viewer.canEditEmployees&&<CdirEmployeeEdit person={editing} token={token} onClose={()=>setEditing(null)} onSaved={()=>{setEditing(null);setSelected(null);setOrganisationRoot(null);setAttempt(value=>value+1);}}/>}
  </section>;
}

// Two sub-tabs (owner, 5 Dec 2026: "give me both the options … two sub-tabs and we can see whatever we want to see"):
// the directory C-Dir keeps, with its own category A, B … people, and every working person HR Pulse holds.
const CDIR_BOOKS=[['staff','Staff by category (A, B …)','The directory C-Dir keeps',BookUser],['hr','All employees (HR Pulse)','Every working person in HR Pulse',UsersRound]];
export default function CaliberDirectoryPage({token,ReportSection}){
  const [book,setBook]=useState('staff');
  return <><div className="cdir-module-tabs cdir-book-tabs" role="tablist" aria-label="C-Directory people">{CDIR_BOOKS.map(([key,label,detail,Icon])=><button key={key} type="button" role="tab" aria-selected={book===key} title={detail} className={book===key?'active':''} onClick={()=>setBook(key)}><Icon/>{label}</button>)}</div>
    {book==='hr'?<section className="caliber-directory-page" aria-label="All employees (HR Pulse)"><CdirHrPeople token={token} ReportSection={ReportSection}/></section>:<StaffDirectory token={token} ReportSection={ReportSection}/>}</>;
}
