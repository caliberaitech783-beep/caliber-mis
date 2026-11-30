import React,{useEffect,useState,useRef} from 'react';
import './fleet-reconciliation.css';
import {buildXlsxSheetsWorkbook} from '../shared/report-xlsx.mjs';
import {downloadBlob} from './download-history.mjs';
import {printFleetReconciliation} from './fleet-reconciliation-print.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';
import {fleetMachineSummary,fleetScannedCardTotal} from '../shared/fleet-reconciliation-summary.mjs';
import TableSmartPrint from './table-smart-print.jsx';
import {SortableHeader} from './sortable-table.jsx';
import {nextSort,sortRows} from './sort-rows.mjs';

const fleetViews = [
  {key:'all', label:'All assets', match:() => true},
  {key:'used', label:'Used / operated', match:row => row.operated},
  {key:'breakdown', label:'Breakdown only', match:row => row.breakdown && !row.operated},
  {key:'overlap', label:'Operated + breakdown', match:row => row.operated && row.breakdown},
  {key:'maintenance', label:'Maintenance', match:row => !row.operated && !row.breakdown && /^maintenance$/i.test(row.reason)},
  {key:'unused', label:'Unused / idle', match:row => !row.operated && !row.breakdown},
  {key:'pending', label:'Reason pending', match:row => !row.operated && !row.breakdown && !row.reason}
];
const fleetBookLabels = {vehicle:'VLB', lmv:'LMV', equipment:'ELB'};
const fleetSummaryLabels = {vehicle:'Vehicles · VLB', lmv:'Light motor vehicles · LMV', equipment:'Equipment · ELB'};

const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
const headings=['Site','Date','Shift','Door no.','Type','Vehicle / equipment','Model','VLB / ELB','Breakdown','Idle / unused reason','Remarks','Status'];
const values=r=>[r.site,r.date,r.shift,r.door,r.kind,r.name,r.model,r.cards.map(c=>c.reference).join('; '),r.breakdowns.map(b=>`${b.reference}: ${b.start} → ${b.end||'Open'}`).join('; '),r.reason,r.remarks,r.status];
const summaryHeadings=['Site','Date','Shift','Machine no.','Type','Vehicle / equipment','Model','VLB / ELB cards'];
const summaryValues=r=>[r.site,r.date,r.shift,r.door,r.kind,r.name,r.model,r.scannedCards];
// Each heading sorts on one click (owner, 30 Nov 2026; it was a "Sort by" drop-down): the key of every column, in heading order.
const sortKeys=['site','date','shift','door','kind','name','model','cards','breakdowns','reason','remarks','status'];
const summarySortKeys=['site','date','shift','door','kind','name','model','scannedCards'];
const FLEET_OPENING_SORT={key:'door',direction:'asc'};
const fleetSortValue=(row,key)=>key==='cards'?(row.cards||[]).map(c=>c.reference).join('; '):key==='breakdowns'?(row.breakdowns||[]).map(b=>b.reference).join('; '):row[key];
export function fleetCsv(rows){const quote=v=>{const s=String(v??'');return '"'+(/^[\s]*[=+@-]/.test(s)?"'"+s:s).replaceAll('"','""')+'"'};return '\uFEFF'+[[...headings,'Population basis'],...rows.map(r=>[...values(r),'Current Pulse-synced master location; historical assignments unavailable'])].map(row=>row.map(quote).join(',')).join('\r\n');}
export function fleetSummaryCsv(rows){const quote=v=>'"'+String(v??'').replaceAll('"','""')+'"';return '\uFEFF'+[summaryHeadings,...fleetMachineSummary(rows).map(summaryValues)].map(row=>row.map(quote).join(',')).join('\r\n');}
export function FleetColumnsTable({children,visibleColumns,...props}){
 const sections=React.Children.map(children,section=>{
  if(!React.isValidElement(section)||!['thead','tbody'].includes(section.type))return section;
  return React.cloneElement(section,{},React.Children.map(section.props.children,row=>React.isValidElement(row)?React.cloneElement(row,{},React.Children.toArray(row.props.children).filter((_,index)=>visibleColumns.includes(index))):row));
 });
 return <table {...props}>{sections}</table>;
}
export default function FleetReconciliation({session,context,kind='',fetcher=fetch}){
 const [options,setOptions]=useState(null),[filters,setFilters]=useState(()=>({date:context?.report_date||today(),site:context?.site||'',shift:context?.shift||''})),[data,setData]=useState(null),[loading,setLoading]=useState(false),[error,setError]=useState(''),[view,setView]=useState('detail'),[drafts,setDrafts]=useState({}),[saving,setSaving]=useState(''),[notice,setNotice]=useState('');
 const reportRequest=useRef(0);
 const [columnSelection,setColumnSelection]=useState({detail:headings.map((_,index)=>index),summary:summaryHeadings.map((_,index)=>index)});
 const visibleColumns=columnSelection[view];
 const toggleColumn=index=>setColumnSelection(current=>{const selected=current[view];return {...current,[view]:selected.includes(index)?(selected.length>1?selected.filter(key=>key!==index):selected):[...selected,index].sort((a,b)=>a-b)}});
 const showAllColumns=()=>setColumnSelection(current=>({...current,[view]:activeHeadings.map((_,index)=>index)}));
 const [actionsOpen,setActionsOpen]=useState(false),[search,setSearch]=useState(''),[statusFilter,setStatusFilter]=useState(''),[population,setPopulation]=useState('all'),[selectedKind,setSelectedKind]=useState(kind),[sort,setSort]=useState(FLEET_OPENING_SORT);
 const changeSort=key=>setSort(current=>nextSort(current,key,FLEET_OPENING_SORT));
 const api=async(url,init={})=>{const r=await fetcher(url,{cache:'no-store',...init,headers:{Authorization:'Bearer '+session.token,'Content-Type':'application/json',...init.headers}});const d=await r.json();if(!r.ok)throw Error(d.error||'Fleet report could not be loaded.');return d;};
 useEffect(()=>{const abort=new AbortController();setOptions(null);api('/api/reports/fleet-reconciliation/options',{signal:abort.signal}).then(d=>{if(!['sites','shifts','kinds','reasons'].every(k=>Array.isArray(d[k])))throw Error('Fleet options are unavailable. Refresh after the application update.');if(!abort.signal.aborted)setOptions(d)}).catch(e=>{if(!abort.signal.aborted)setError(e.message)});return()=>{abort.abort();reportRequest.current++}},[session.token,fetcher]);
 useEffect(()=>{if(!context)return;setFilters({date:context.report_date,site:context.site,shift:context.shift});setData(null);setDrafts({})},[context?.report_date,context?.site,context?.shift,kind]);
 const load=async selection=>{const request=++reportRequest.current;setLoading(true);setData(null);setError('');setDrafts({});try{const d=await api('/api/reports/fleet-reconciliation?'+new URLSearchParams(selection));if(!['rows','warnings','unmatched'].every(k=>Array.isArray(d[k]))||!d.summary?.vehicle||!d.summary?.equipment||options?.kinds.includes('lmv')&&!d.summary?.lmv)throw Error('The fleet report response is incomplete. Refresh after the application update.');if(request===reportRequest.current)setData(d)}catch(e){if(request===reportRequest.current)setError(e.message)}finally{if(request===reportRequest.current)setLoading(false)}};
 useEffect(()=>{if(context&&options)void load({date:context.report_date,site:context.site,shift:context.shift})},[context?.report_date,context?.site,context?.shift,kind,options]);
 const update=(key,value)=>{reportRequest.current++;setLoading(false);setFilters(f=>({...f,[key]:value,...(key==='site'?{shift:''}:{})}));setData(null);setError('');setNotice('')};
 const sites=[...new Set([...(context?.site?[context.site]:[]),...(options?.sites||[])])],shifts=(options?.shifts||[]).filter(s=>canonicalSiteName(s.site||s.siteName)===canonicalSiteName(filters.site)),codes=[...new Set(shifts.map(s=>s.code).filter(Boolean))];
 const availableKinds = options?.kinds || [];
 const fleetTotal = data ? availableKinds.reduce((total, kind) => total + data.summary[kind].total, 0) : 0;
 const activeKind = availableKinds.includes(selectedKind) ? selectedKind : availableKinds[0];
 const cardLabel=activeKind==='lmv'?'LMV':'VLB / ELB';
 const detailColumns=activeKind==='lmv'?headings.map(label=>label==='VLB / ELB'?cardLabel:label):headings;
 const summaryColumns=activeKind==='lmv'?summaryHeadings.map(label=>label==='VLB / ELB cards'?cardLabel+' cards':label):summaryHeadings;
 const activeHeadings=view==='summary'?summaryColumns:detailColumns;
 const allRows = (data?.rows || []).filter(row => row.kind === activeKind);
 const activeView = fleetViews.find(item => item.key === population) || fleetViews[0];
 const listed=allRows.filter(row=>activeView.match(row)&&(!statusFilter||row.status===statusFilter)&&(!search.trim()||values(row).some(value=>String(value??'').toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))));
 const rows=sortRows(listed,sort,fleetSortValue,false),summaryRows=sortRows(fleetMachineSummary(listed),sort,fleetSortValue,false),scannedCardTotal=fleetScannedCardTotal(rows);
 const resetTable=()=>{setPopulation('all');setSearch('');setStatusFilter('');setSort(FLEET_OPENING_SORT)};
 const save=async row=>{const draft=drafts[row.assetKey]||{reason:row.reason,remarks:row.remarks};setSaving(row.assetKey);setError('');try{await api('/api/reports/fleet-reconciliation/idle-reason',{method:'PUT',body:JSON.stringify({date:data.date,site:data.site,shift:data.shift,assetId:row.assetId,...draft})});await load({date:data.date,site:data.site,shift:data.shift});setNotice('Idle reason saved.')}catch(e){setError(e.message)}finally{setSaving('')}};
 const edit=(row,key,value)=>setDrafts(d=>({...d,[row.assetKey]:{reason:row.reason,remarks:row.remarks,...d[row.assetKey],[key]:value}}));
 const exportExcel=()=>{const summary=view==='summary',labels=visibleColumns.map(index=>activeHeadings[index]),exportRows=(summary?summaryRows.map(summaryValues):rows.map(values)).map(cells=>visibleColumns.map(index=>cells[index]));const title=`Fleet ${view} · ${data.site} · ${data.date} · ${data.shift}`,blob=buildXlsxSheetsWorkbook(title,[{name:summary?'Summary':'Detail',headerRows:[`SITE NAME -- ${String(data.site||'').toUpperCase()}`,`SHIFT - (${data.shift})`,`SYNC TIME : ${data.masterSync?.lastSuccess?new Date(data.masterSync.lastSuccess).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):'Not available'}`],columns:labels.map(label=>({label})),rows:exportRows}]),name=`Fleet-${view}-${data.date}-${data.shift}.xlsx`;downloadBlob(blob,name,{title})};
 return <section className="fleet-reconciliation" aria-label="Fleet reconciliation" aria-busy={loading}><header><h2>Fleet reconciliation · VLB / LMV / ELB</h2><p>Every site asset accounted for once. Working and breakdown details remain visible together.</p></header>
 <form className="fleet-filters" onSubmit={e=>{e.preventDefault();setNotice('');void load(filters)}}><label>Date<input aria-label="Date" type="date" min="2026-11-01" max={today()} value={filters.date} required disabled={!!context} onChange={e=>update('date',e.target.value)}/></label><label>Site<select aria-label="Site" required value={filters.site} disabled={!!context||!options} onChange={e=>update('site',e.target.value)}><option value="">Select site</option>{sites.map(s=><option key={s}>{s}</option>)}</select></label><label>Shift<select aria-label="Shift" required value={filters.shift} disabled={!!context||!filters.site} onChange={e=>update('shift',e.target.value)}><option value="">Select shift</option>{codes.map(s=><option key={s} value={s}>{({S1:'Shift A',S2:'Shift B',S3:'Shift C',D:'Shift Day',N:'Shift Night'})[s]}</option>)}</select></label><button disabled={loading||!options||!filters.site||!filters.shift}>{loading?'Loading…':'Show / refresh report'}</button></form>
 {error&&<p role="alert" className="fleet-error">{error}</p>}{notice&&<p role="status">{notice}</p>}{!options&&!error&&<p role="status">Loading site roster options…</p>}
 {data&&<><p className="fleet-note">{data.site} · {data.date} · {data.shift} · Updated {new Date(data.updatedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})}{data.partialShift?' · Shift in progress; totals are provisional.':''}</p>
 <details open className="fleet-summary-details"><summary>Fleet details · VLB / LMV / ELB · <strong className="fleet-grand-total">Total fleet {fleetTotal.toLocaleString('en-IN')}</strong></summary><div className="fleet-summary">{availableKinds.map(k=>{const s=data.summary[k];return <article key={k}><h3>{fleetSummaryLabels[k]}</h3><strong>{s.total} total</strong><p><b>{s.total} total = {s.operated} used in {fleetBookLabels[k]} + {s.breakdownOnly} breakdown only + {s.idle+s.pending} unused / idle</b></p><p>{s.operatedOnly} operated only + {s.operatedBreakdown} operated &amp; breakdown + {s.breakdownOnly} breakdown only + {s.idle} idle + {s.pending} pending = {s.total}</p><small>{s.operated} operated · {s.breakdown} had breakdowns. These measures overlap; each asset counts once above.</small></article>})}</div></details>
 {data.warnings.map(w=><p className="fleet-error" key={w}>{w}</p>)}{!!data.unmatched.length&&<details open className="fleet-error"><summary>{data.unmatched.length} cards outside the selected date/shift site roster — review assignments</summary><ul>{data.unmatched.map((r,i)=><li key={i}>{r.reference} · {r.door} · {r.kind}</li>)}</ul></details>}
 <div className="fleet-detail-tabs" role="tablist" aria-label="Fleet detail views">
  {availableKinds.map((tabKind, index) => <button key={tabKind} type="button" role="tab"
   id={'fleet-tab-'+tabKind} aria-controls="fleet-detail-panel" aria-selected={tabKind===activeKind}
   tabIndex={tabKind===activeKind?0:-1}
   onClick={()=>{setSelectedKind(tabKind);resetTable();setView('detail')}}
   onKeyDown={event=>{
    const directions = {ArrowLeft:-1,ArrowRight:1,Home:-index,End:availableKinds.length-1-index};
    if(!Object.hasOwn(directions,event.key))return;
    event.preventDefault();
    const next=(index+directions[event.key]+availableKinds.length)%availableKinds.length;
    event.currentTarget.parentElement.querySelectorAll('[role="tab"]')[next]?.click();
    event.currentTarget.parentElement.querySelectorAll('[role="tab"]')[next]?.focus();
   }}>
    {fleetBookLabels[tabKind]} details (<strong>{data.summary[tabKind].total.toLocaleString('en-IN')}</strong>)
   </button>)}
 </div>
 <div id="fleet-detail-panel" role="tabpanel" aria-labelledby={'fleet-tab-'+activeKind}>
 <div className="fleet-toolbar"><label>Assets to report<select aria-label="Assets to report" value={population} onChange={e=>setPopulation(e.target.value)}>{fleetViews.map(item=><option key={item.key} value={item.key}>{item.label} ({allRows.filter(item.match).length})</option>)}</select></label><label>Report rows <select value={view} onChange={e=>{setView(e.target.value);setSort(FLEET_OPENING_SORT)}}><option value="detail">Detail</option><option value="summary">Summary</option></select></label><span>{view==='summary'?`${summaryRows.length} machines · ${scannedCardTotal} ${cardLabel} cards`:`${rows.length} of ${allRows.length} assets shown`}</span><button type="button" aria-expanded={actionsOpen} aria-controls="fleet-table-actions" onClick={()=>setActionsOpen(open=>!open)}>Actions</button><button type="button" onClick={exportExcel}>Download Excel</button><button type="button" onClick={e=>printFleetReconciliation(e.currentTarget.closest('.fleet-reconciliation'))}>Smart Print</button></div>
 {actionsOpen&&<div id="fleet-table-actions" className="fleet-table-actions" aria-label="Report filter and sort options"><label>Search report<input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Door, model, card or remarks"/></label><label>Status<select value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}><option value="">All statuses</option>{[...new Set(allRows.map(row=>row.status))].sort().map(status=><option key={status}>{status}</option>)}</select></label><button type="button" onClick={resetTable}>Reset filters and sort</button><fieldset className="fleet-column-selection"><legend>Columns to show and print</legend><div>{activeHeadings.map((label,index)=><label key={label}><input type="checkbox" checked={visibleColumns.includes(index)} disabled={visibleColumns.length===1&&visibleColumns.includes(index)} onChange={()=>toggleColumn(index)}/>{label}</label>)}</div><button type="button" onClick={showAllColumns}>Show all columns</button></fieldset></div>}
 {rows.length>0&&<TableSmartPrint row title={'Fleet reconciliation · '+fleetBookLabels[activeKind]+' '+view+' · '+data.site+' · '+data.date+' · '+data.shift}/>}
 <div className="fleet-table-wrap">{view==='summary'?<FleetColumnsTable visibleColumns={visibleColumns} className="fleet-summary-table"><caption>Machine-wise fleet summary for {data.site}, {data.date}, {data.shift} · {scannedCardTotal} cards</caption><thead><tr>{summaryColumns.map((h,index)=><SortableHeader key={h} scope="col" label={h} sortKey={summarySortKeys[index]} sort={sort} onSort={changeSort} filterIcon={false}/>)}</tr></thead><tbody>{summaryRows.map(row=><tr key={row.assetKey}><td>{row.site}</td><td>{row.date}</td><td>{row.shift}</td><td>{row.door||'—'}</td><td>{row.kind}</td><td>{row.name||'—'}</td><td>{row.model||'—'}</td><td><b>{row.scannedCards}</b></td></tr>)}</tbody>{visibleColumns.includes(7)&&<tfoot><tr>{visibleColumns.length>1&&<th colSpan={visibleColumns.length-1} scope="row">Total {cardLabel} cards</th>}<td><b>{scannedCardTotal}</b></td></tr></tfoot>}</FleetColumnsTable>:<FleetColumnsTable visibleColumns={visibleColumns}><caption>Complete fleet roster for {data.site}, {data.date}, {data.shift}</caption><thead><tr>{detailColumns.map((h,index)=><SortableHeader key={h} scope="col" label={h} sortKey={sortKeys[index]} sort={sort} onSort={changeSort} filterIcon={false}/>)}</tr></thead><tbody>{rows.map(row=><tr key={row.assetKey}><td>{row.site}</td><td>{row.date}</td><td>{row.shift}</td><td>{row.door||'—'}</td><td>{row.kind}</td><td>{row.name||'—'}</td><td>{row.model||'—'}</td><td>{row.cards.length?row.cards.map(c=><div key={c.id}>{c.reference}<small>{c.status}</small></div>):'—'}</td><td>{row.breakdowns.length?row.breakdowns.map((b,i)=><div key={i}>{b.reference}<small>{b.start} → {b.end||'Open'}</small>{b.reason&&<small>{b.reason}</small>}</div>):'—'}</td><td>{!row.operated&&!row.breakdown?<span className="fleet-idle-reason-controls"><select aria-label={'Idle reason '+row.door} value={drafts[row.assetKey]?.reason??row.reason} onChange={e=>edit(row,'reason',e.target.value)}><option value="">Reason pending</option>{[...new Set([...options.reasons,...(row.reason?[row.reason]:[])])].map(r=><option key={r}>{r}</option>)}</select><button type="button" data-print-hide="" disabled={!!saving||!(drafts[row.assetKey]?.reason??row.reason)} onClick={()=>void save(row)}>{saving===row.assetKey?'Saving…':'Save reason'}</button></span>:row.reason||'—'}</td><td>{!row.operated&&!row.breakdown?<input aria-label={'Idle remarks '+row.door} maxLength={2000} value={drafts[row.assetKey]?.remarks??row.remarks} onChange={e=>edit(row,'remarks',e.target.value)}/>:row.remarks||'—'}</td><td><b>{row.status}</b></td></tr>)}</tbody></FleetColumnsTable>}{!rows.length&&<p>No assets match this view.</p>}</div></div></>}
 </section>;
}
