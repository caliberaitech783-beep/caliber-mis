import React,{Suspense,lazy,useEffect,useRef,useState} from 'react';
import {BookOpen,Building2,ShieldCheck,ArrowUpRight,X,Download,Printer,ChevronDown} from 'lucide-react';
import {openSmartPrint} from './smart-print.mjs';
import {downloadBlob} from './download-history.mjs';
import ActionsTable from './actions-table.jsx';
import SmartSearchReport from './smart-search-report.jsx';
import {SortableHeader,sortRowsBlanksLast,nextSort} from './sortable-table.jsx';
import './log-book-dashboard.css';
import './log-book-dashboard-smart.css';
import {scanImageExtensionForType} from '../public/scan-image-type.mjs';
import {loadSourceScanPages,revokeSourceScanPages,sourceScanFileNames} from './source-scan-pages.mjs';
import {OPERATIONAL_START} from '../shared/operational-start.mjs';
import {sitesLowToHigh} from '../shared/site-entry-ranking.mjs';
import {misPageAllowed} from '../shared/mis-application-access.mjs';
import {isMisAdministrator} from '../shared/mis-admin-access.mjs';
import BatchStatusReport from './batch-status-report.jsx';
import ManpowerReports from './manpower-reports.jsx';
import RecentActivityPanel,{useRecentActivity,windowLabel} from './log-book-recent-activity.jsx';
import {dlbSavedCardColumns} from './vlb-batch-report.jsx';
// Trip Timing & Gap and Loading Equipment-wise are the same screens as on the Reports page; they load after the cards so the
// dashboard opens quickly, and they share one reading of the month's log books.
const OperationsReports=lazy(()=>import('./operations-reports.jsx'));
// The Caliber ID re-check, Step 1 onwards, is the same screen as the Caliber ID Re-check page (owner, 24 Nov 2026: "add
// this in serial number one dashboard ... second in line"). It stands second in Sr 1: under the last 6, 12 and 24 hours,
// above Batch Status & Turnaround. It loads after the cards and reads one day at a time.
const CaliberRecheck=lazy(()=>import('./caliber-recheck.jsx'));
// Sr 1, first in line (owner, 12 Dec 2026): the Speed report every 2 hours, for MIS administrators only.
const SpeedReport=lazy(()=>import('./speed-report.jsx'));
// Sr 9 · Drivers from Other Sites (owner, 10 Dec 2026): which site took how many drivers of other sites, their names and
// the site each came from. Its own small reading, started the first time its tab is opened.
const OtherSiteDrivers=lazy(()=>import('./other-site-drivers.jsx'));
// Who is shown it: the logins the server lets read the re-check (misRequestAllowed in shared/mis-application-access.mjs).
// A login with its own MIS pages needs the Caliber ID Re-check page among them; the other dashboard logins are administrators.
export const recheckAllowed=session=>!session?.permissions?.separateMisCredentials||misPageAllowed(session,'Caliber ID Re-check');
export const LOGBOOK_COLOURS={vehicle:'#56309A',lmv:'#7041B8',dlb:'#D07A12',equipment:'#F34856'};
const number=n=>Number(n||0).toLocaleString('en-IN');
const todayIst=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
// The month so far: 1 November 2026 (the first operating day) to today, then the 1st of each later month ("Month to date").
export function monthToDate(to=todayIst()){const first=to.slice(0,8)+'01';return {from:first<OPERATIONAL_START?OPERATIONAL_START:first,to};}
const dayBefore=(day,days)=>new Date(Date.parse(day+'T00:00:00Z')-days*86400000).toISOString().slice(0,10);
// The dashboard opens on yesterday and the ten days before it (owner, 3 Dec 2026: "current date-1 day will be to date and
// from date shall be 10 days prior"): on 3 Dec it shows 22 Nov to 2 Dec. Never before 1 November 2026.
export function defaultDashboardRange(today=todayIst()){const to=dayBefore(today,1),from=dayBefore(to,10),start=day=>day<OPERATIONAL_START?OPERATIONAL_START:day;return {from:start(from),to:start(to)};}
// Sr 1 · Batch Status counts the month so far (owner, 16 Dec 2026: total batches "16 into 3 because 16 days are complete",
// "Count 16 days"): while the top dates are the ones the dashboard opened on, it reads the 1st of the month to today.
// Dates the user chose at the top are followed as before.
export const batchStatusDates=(dates,today=todayIst())=>{const top=defaultDashboardRange(today);return dates.from===top.from&&dates.to===top.to?monthToDate(today):dates;};
export function initialLogbookRange(){return {...defaultDashboardRange(),location:'',shift:''};}
export const rangeValid=({from,to},today=todayIst())=>Boolean(from&&to)&&from>=OPERATIONAL_START&&to>=from&&to<=today&&(Date.parse(to)-Date.parse(from))/86400000<=365;
const query=filters=>new URLSearchParams(Object.entries(filters).filter(([,v])=>v)).toString();
const dateLabel=value=>new Date(value+'T00:00:00Z').toLocaleDateString('en-IN',{day:'2-digit',month:'short',timeZone:'UTC'});
// actions: the pop-up's Smart Print menu, shown beside the close button; it prints the list in the pop-up.
function Dialog({title,close,children,actions=null}){const ref=React.useRef();useEffect(()=>{const prior=document.activeElement;ref.current.showModal();return ()=>prior?.focus?.()},[]);return <dialog ref={ref} className="lb-dialog" aria-label={title} onCancel={close} onClick={e=>{if(e.target===ref.current)close()}}><div className="mis-popup-close-bar"><button type="button" className="mis-popup-close" onClick={close}  aria-label="Close window">× Close</button></div><div className="lb-dialog-head"><h2>{title}</h2><span className="lb-dialog-tools">{actions}<button autoFocus onClick={close} aria-label="Close details"><X size={20}/></button></span></div>{children}</dialog>}
// The saved cards pop-up: click a heading to sort the cards loaded so far (blanks at the bottom); Original stays unsortable.
const recordColumns=[['bookNo','Book number'],['siteDate','Site / date'],['door','Door']];
function recordValue(row={},key){
 if(key==='bookNo')return row.book_no||'';
 if(key==='siteDate')return [row.site,row.day].filter(Boolean).join(' ');
 if(key==='door')return row.door||'';
 return '';
}
const recordReportColumns=(openScan,kind)=>[...(kind==='dlb'?dlbSavedCardColumns:recordColumns.map(([key,label])=>({key,label,blanksLast:true,value:row=>recordValue(row,key)}))),{key:'original',label:'Original',value:()=>'',render:row=><button onClick={()=>void openScan(row)}>Download scan</button>}];
function RecordDetails({selection,filters,session,fetcher,close,ReportSection}){
 const [state,setState]=useState({records:[],loading:true,error:'',cursor:null});
 const [recordSort,setRecordSort]=useState({key:'',direction:'asc'});
 const changeRecordSort=key=>setRecordSort(current=>({key,direction:current.key===key&&current.direction==='asc'?'desc':'asc'}));
 const load=async(before='')=>{setState(s=>({...s,loading:true,error:''}));try{const response=await fetcher('/api/dashboard/log-books/records?'+query({...filters,...selection,kind:selection.kind,before}),{headers:{Authorization:'Bearer '+session.token},cache:'no-store'});const data=await response.json();if(!response.ok)throw Error(data.error||'Unable to load records.');setState(s=>({records:before?[...s.records,...data.records]:data.records,cursor:data.nextCursor,loading:false,error:''}))}catch(e){setState(s=>({...s,loading:false,error:e.message}))}};
 useEffect(()=>{void load()},[]);
 const openScan=async row=>{try{const pages=await loadSourceScanPages({kind:row.book_type,id:row.id,token:session.token,fetcher}).catch(()=>{throw Error('No original scan is available for this entry. Manual entries may have no scan.')});for(const {page,name} of sourceScanFileNames(pages,row.book_no.replaceAll('/','-'),scanImageExtensionForType)){const link=document.createElement('a');link.href=page.url;link.download=name;link.click();}setTimeout(()=>revokeSourceScanPages(pages),10000)}catch(e){setState(s=>({...s,error:e.message}))}};
 const title=({vehicle:'VLB',lmv:'LMV',dlb:'DLB',equipment:'ELB'}[selection.kind]||'Log book')+' saved cards'+(selection.location?' · '+selection.location:''),period=selection.hours?'Saved in the '+windowLabel(selection.hours).toLowerCase():dateLabel(selection.from||filters.from)+' – '+dateLabel(selection.to||filters.to);
 // The print holds the cards listed in the pop-up; while more can still be loaded, its heading says how many it has.
 // With the shared report table (the dashboard page) the pop-up has the VLB batch look: Smart Search, a filter and sort menu on
 // every heading and Smart Print. Without it the plain sortable table below is drawn.
 const printTitle=title+' · '+period+(state.cursor?' · first '+number(state.records.length)+' cards':'');
 if(ReportSection)return <Dialog title={title} close={close}>{state.error&&<p role="alert" className="lb-error">{state.error}</p>}<SmartSearchReport ReportSection={ReportSection} title={printTitle} category="log-book-saved-cards" description={period+' · Saved entries only'} searchLabel="Smart Search saved cards" placeholder={selection.kind==='dlb'?'Book number, rig, operator, shift or HMR':'Book number, site, date or door'} columns={recordReportColumns(openScan,selection.kind)} rows={state.records} rowKey={row=>row.id} dataReady={!state.loading||state.records.length>0} emptyMessage={state.loading?'Loading records…':'No saved cards match these filters.'}/>{state.loading&&<p role="status">Loading records…</p>}{state.cursor&&<button disabled={state.loading} onClick={()=>void load(state.cursor)}>Load more cards</button>}</Dialog>;
 return <Dialog title={title} close={close}><p className="lb-muted">{period} · Saved entries only</p>{state.error&&<p role="alert" className="lb-error">{state.error}</p>}<div className="lb-table-wrap"><ActionsTable exportTitle={printTitle} printTitle={printTitle} preserveColumnOrder><thead><tr>{recordColumns.map(([key,label])=><SortableHeader key={key} label={label} sortKey={key} sort={recordSort} onSort={changeRecordSort} filterIcon={false}/>)}<th data-smart-print-skip="">Original</th></tr></thead><tbody>{sortRowsBlanksLast(state.records,recordSort,recordValue).map(r=><tr key={r.id}><td>{r.book_no}</td><td>{r.site}<small>{r.day}</small></td><td>{r.door||'—'}</td><td><button onClick={()=>void openScan(r)}>Download scan</button></td></tr>)}</tbody></ActionsTable></div>{!state.records.length&&!state.loading&&<p>No saved cards match these filters.</p>}{state.loading&&<p role="status">Loading records…</p>}{state.cursor&&<button disabled={state.loading} onClick={()=>void load(state.cursor)}>Load more cards</button>}</Dialog>
}
// The dashboard on A3 landscape sheets, one report to a sheet: the cards (with the last 24 hours when Sr 1 is shown),
// then each Sr No on screen, each drawn as large as its sheet allows. A report too long for one sheet runs on to the next.
// With All chosen that is every report: the last 24 hours with the Caliber ID re-check and Batch Status & Turnaround, Trip Timing & Gap,
// OT & Multiple Duties, the Loading Equipment-wise Report (Chart), Attendance Month-wise, then Attendance Shift-wise.
const A3_PAGE={widthMm:420,heightMm:297};
const displayDay=value=>value.slice(8,10)+'-'+value.slice(5,7)+'-'+value.slice(2,4);
// The sites pop-up opens with the fewest saved entries first; its headings sort it (VLB and ELB as counts).
const siteColumns=[['site','Site'],['vehicle','VLB'],['equipment','ELB']];
export const siteEntryValue=(row={},key)=>key==='site'?row.site:Number(row[key]||0);
function SitesDialog({rows,applied,setSelection,choose}){
 const [siteSort,setSiteSort]=useState({key:'',direction:'asc'});
 const changeSiteSort=key=>setSiteSort(current=>nextSort(current,key));
 return <Dialog title="Sites with saved entries" close={()=>setSelection(null)}><p className="lb-muted">Sites with zero entries are included for comparison.</p><div className="lb-table-wrap"><ActionsTable exportTitle={'Sites with saved entries · '+displayDay(applied.from)+' to '+displayDay(applied.to)} printTitle={'Sites with saved entries · '+displayDay(applied.from)+' to '+displayDay(applied.to)} preserveColumnOrder recordDateFilter={false}><thead><tr>{siteColumns.map(([key,label])=><SortableHeader key={key} label={label} sortKey={key} sort={siteSort} onSort={changeSiteSort} filterIcon={false}/>)}</tr></thead><tbody>{sortRowsBlanksLast(rows,siteSort,siteEntryValue).map(r=><tr key={r.site}><td>{r.site}</td>{['vehicle','equipment'].map(k=><td key={k}><button disabled={!r[k]} onClick={()=>choose(k,{location:r.site})}>{number(r[k])}</button></td>)}</tr>)}</tbody></ActionsTable></div></Dialog>;
}
// The panels of the dashboard by serial number, in the order they stood on the page (owner, 14 Nov 2026). The cards stay
// on top; below them only the Sr No chosen in the strip is on screen, so opening the dashboard starts the reading of
// Sr 1 alone and not six readings at once. A panel reads from the server the first time it is opened; after that it is
// hidden, not removed, while another Sr No is shown, so its figures and the step reached in it stay.
// 18 Nov 2026 (owner): the site comparison is gone, Batch Status & Turnaround sits in Sr 1 under the last 24 hours,
// the loading report is named "(Chart)", and the two attendance reports have their own Sr Nos; numbered again 1 to 6.
export const DASHBOARD_PANELS=[{sr:1,name:'Completed in 6, 12 and 24 hours · Batch Status & Turnaround'},{sr:2,name:'Trip Timing & Gap'},{sr:3,name:'OT & Multiple Duties'},{sr:4,name:'Loading Equipment-wise (Chart)'},{sr:5,name:'Attendance Month-wise'},{sr:6,name:'Attendance Shift-wise'},{sr:7,name:'Shift Chart (All Machines) · AI commentary'},{sr:9,name:'Drivers from Other Sites'},{sr:10,name:'Performers · Marks out of 100'},{sr:12,name:'Shift Loss & Tipper Match'}];
// All: every Sr No on one page, as the dashboard was before, for a look at everything or a print of the whole dashboard.
export const ALL_PANELS='all';
export const panelShown=(chosen,sr)=>chosen===ALL_PANELS||chosen===sr;
// With All chosen the panels are opened one after another, lowest Sr No first, never all in the same moment.
export const nextPanelToOpen=(chosen,opened)=>chosen===ALL_PANELS?DASHBOARD_PANELS.map(panel=>panel.sr).find(sr=>!opened.includes(sr))??null:null;
// The longest All waits for the reports already open to finish reading before it opens the next one anyway.
export const PANEL_OPEN_WAIT_MS=15000;
// Every Sr No follows the dates at the top (owner, 3 Dec 2026: "if the top date is changed then all the sr no dates also
// should get changed"). The Sr No on screen takes them at once. One hidden behind another tab keeps the dates it was read
// for and takes the new ones when its tab is opened again, so a change of dates never starts a hidden report's reading.
// kept: the dates each Sr No was last shown with, by Sr No.
export const followTopDates=(kept,chosen,top)=>{let next=kept;for(const {sr} of DASHBOARD_PANELS)if(panelShown(chosen,sr)&&(kept[sr]?.from!==top.from||kept[sr]?.to!==top.to)){if(next===kept)next={...kept};next[sr]={from:top.from,to:top.to};}return next;};
export const panelDates=(kept,chosen,sr,top)=>panelShown(chosen,sr)||!kept[sr]?{from:top.from,to:top.to}:kept[sr];
// A report is started again with the new dates: its own date boxes show them and its steps start again at Step 1.
export const datesKey=dates=>'dates-'+dates.from+'-'+dates.to;
function SrPanel({sr,chosen,opened,children}){return opened.includes(sr)?<div className="lb-sr" role="tabpanel" id={'lb-sr-'+sr} aria-labelledby={'lb-sr-tab-'+sr} hidden={!panelShown(chosen,sr)}>{children}</div>:null}
export default function LogBookDashboard({session,goto,fetcher=fetch,initialFilters,ReportSection,printDashboard,brand=false,initialSr=1}){
 const printRoot=useRef(null),[printing,setPrinting]=useState(''),[printError,setPrintError]=useState('');
 // Owner, 13 Dec 2026: the totals cards "need to be hidden on default. Whenever required, like a waterfall, we can open
 // and see". Closed on every visit; Show totals drops them down. A printed or exported copy still carries them.
 const [showTotals,setShowTotals]=useState(false);
 // What the user sees on the dashboard page: the banner, the cards and the Sr No on screen (every Sr No when All is chosen).
 const printTarget=()=>printRoot.current?.closest('.erp-mis-dashboard')||printRoot.current;
 const [applied,setApplied]=useState(()=>initialFilters||initialLogbookRange()),[range,setRange]=useState(()=>({from:applied.from,to:applied.to})),[data,setData]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[refresh,setRefresh]=useState(0),[selection,setSelection]=useState(null);
 // The Sr No on screen, and the Sr Nos opened so far (those stay on the page, hidden, with their figures).
 const [sr,setSr]=useState(initialSr),[opened,setOpened]=useState(()=>[initialSr===ALL_PANELS?DASHBOARD_PANELS[0].sr:initialSr]);
 // The dates each Sr No was last shown with (see followTopDates).
 const [srDates,setSrDates]=useState(()=>({}));
 useEffect(()=>{setSrDates(kept=>followTopDates(kept,sr,applied));},[sr,applied.from,applied.to]);
 const datesOf=number=>panelDates(srDates,sr,number,applied);
 const shown=number=>panelShown(sr,number);
 // Without the report table (a screen that passes no ReportSection) only the panels drawn here have a tab.
 const panels=DASHBOARD_PANELS.filter(panel=>ReportSection||panel.sr===1);
 // Owner, 14 Dec 2026: "make the Sr tabs sticky when scrolling". Once the page is scrolled past the Sr No strip, the strip is
 // pinned just under the top bar (which is itself pinned) as one short row, and its place in the page keeps its height so
 // nothing below jumps. Choosing a tab there brings the page back to the top of that report.
 const srSlot=useRef(null);
 useEffect(()=>{
  const slot=srSlot.current,strip=slot?.firstElementChild;if(!slot||!strip)return undefined;
  const bar=document.querySelector('.app.erp-shell>main.content>.top');
  const place=()=>{
   const pinned=bar&&/^(sticky|fixed)$/.test(getComputedStyle(bar).position)?Math.round(bar.getBoundingClientRect().bottom):0;
   const box=slot.getBoundingClientRect(),stuck=box.top<pinned;
   if(stuck){if(!slot.style.height)slot.style.height=strip.offsetHeight+'px';strip.style.setProperty('--lb-sticky-top',Math.max(0,pinned)+'px');strip.style.setProperty('--lb-sticky-left',box.left+'px');strip.style.setProperty('--lb-sticky-width',box.width+'px');strip.dataset.stuck='true';}
   else if(strip.dataset.stuck){delete strip.dataset.stuck;slot.style.height='';}
  };
  place();
  const watch=typeof ResizeObserver==='function'?new ResizeObserver(place):null;
  if(watch){watch.observe(slot);if(bar)watch.observe(bar);}
  window.addEventListener('scroll',place,{passive:true});window.addEventListener('resize',place);
  return ()=>{watch?.disconnect();window.removeEventListener('scroll',place);window.removeEventListener('resize',place);};
 },[]);
 const backToStrip=()=>{const slot=srSlot.current,strip=slot?.firstElementChild;if(strip?.dataset.stuck!=='true')return;const top=parseFloat(strip.style.getPropertyValue('--lb-sticky-top'))||0;window.scrollBy({top:slot.getBoundingClientRect().top-top,behavior:'smooth'});};
 const chooseSr=next=>{backToStrip();setSr(next);if(next!==ALL_PANELS)setOpened(list=>list.includes(next)?list:[...list,next]);};
 useEffect(()=>{
  const next=nextPanelToOpen(sr,opened);if(next===null)return undefined;
  // A report still reading says "Loading …" or "Reading …" in a status line; a table's "3 of 3 records" line is not one of those.
  const started=Date.now(),reading=()=>[...(printRoot.current?.querySelectorAll('.lb-reports [role=status]')||[])].some(line=>/^(Loading|Reading)\b/.test(line.textContent.trim()));
  const timer=setInterval(()=>{if(reading()&&Date.now()-started<PANEL_OPEN_WAIT_MS)return;clearInterval(timer);setOpened(list=>list.includes(next)?list:[...list,next]);},400);
  return ()=>clearInterval(timer);
 },[sr,opened]);
 // The last 24 hours are read only while Sr 1 is shown.
 const live=useRecentActivity({session,fetcher,refresh,active:shown(1)});
 useEffect(()=>{const abort=new AbortController();setLoading(true);setError('');setData(null);setSelection(null);fetcher('/api/dashboard/log-books?'+query(applied),{signal:abort.signal,cache:'no-store',headers:{Authorization:'Bearer '+session.token}}).then(async response=>{const body=await response.json();if(!response.ok)throw Error(body.error||'Dashboard could not be loaded.');if(!abort.signal.aborted)setData(body)}).catch(e=>{if(!abort.signal.aborted)setError(e.message)}).finally(()=>{if(!abort.signal.aborted)setLoading(false)});return ()=>abort.abort()},[applied,refresh,session.token,fetcher]);
 const choose=(kind,extra={})=>setSelection({kind,...extra});
 const printTitle='Caliber Pulse-II dashboard · '+displayDay(applied.from)+' to '+displayDay(applied.to);
 // What a print or PDF holds besides the cards: the Sr No on screen, by number and name.
 const printedPanel=sr===ALL_PANELS?'every Sr No':'Sr '+sr+' ('+(DASHBOARD_PANELS.find(panel=>panel.sr===sr)?.name||'')+')';
 const exportPdf=async()=>{
  if(printing)return;setPrintError('');setPrinting('Preparing the A3 PDF…');
  try{
   const {dashboardPrintPdf}=await import('./dashboard-pdf.mjs');
   const blob=await dashboardPrintPdf(printTarget(),A3_PAGE);
   downloadBlob(blob,'Caliber-Pulse-II-Dashboard-'+displayDay(applied.from)+'-to-'+displayDay(applied.to)+'-A3.pdf');
  }catch(e){setPrintError(e.message||'The dashboard PDF could not be prepared.');}
  finally{setPrinting('');}
 };
 const smartPrint=()=>{
  setPrintError('');
  openSmartPrint({title:printTitle,snapshot:sr===ALL_PANELS
    ?'The complete dashboard prints as it looks on screen: the cards, the last 6, 12 and 24 hours, the Caliber ID re-check, Batch Status & Turnaround, Trip Timing & Gap, OT & Multiple Duties, the Loading Equipment-wise Report (Chart), Attendance Month-wise, Attendance Shift-wise, the Shift Chart (All Machines) and Drivers from Other Sites, over as many pages as it needs. Wait until every report has finished reading. Choose the paper (A3 suits it best) and the printer next.'
    :'The cards and '+printedPanel+' print as they look on screen. For the complete dashboard, choose All in the Sr No strip first. Choose the paper (A3 suits it best) and the printer next.',
   onPrint:({pageSize,printOptions})=>{
    const dashboard=printTarget();
    if(printDashboard)printDashboard({dashboard,title:printTitle,pageSize,printOptions});
    else void import('./dashboard-pdf.mjs').then(m=>m.printDashboard(dashboard,printTitle)).catch(e=>setPrintError(e.message||'The dashboard could not be printed.'));
   }});
 };
 // A sheet for the cards and one for each report on screen. A Sr No that is hidden is not printed.
 return <div className="lb-print-root" data-print-fit="" data-print-pages=".lb-dashboard, .lb-reports > .lb-sr:not([hidden]) > *" data-print-brand="Caliber Pulse-II" data-print-logo="/pulse-ii-icon.png" ref={printRoot}><section className="lb-dashboard" aria-label="VLB, LMV, DLB and ELB dashboard" aria-busy={loading} data-print-title="VLB, LMV, DLB & ELB Dashboard" data-print-subtitle={shown(1)?'Saved log book cards and shifts completed':'Saved log book cards'} data-print-note={displayDay(applied.from)+' to '+displayDay(applied.to)+' · '+(applied.location||'All permitted sites')+' · '+(applied.shift||'All shifts')}>
  <form className={'lb-filters lb-range'+(brand?' lb-range-brand':'')} aria-label="Dashboard dates" onSubmit={e=>{e.preventDefault();if(rangeValid(range))setApplied(a=>({...a,from:range.from,to:range.to}));}}>
   {brand&&<div className="lb-brand" data-print-hide=""><span className="lb-brand-icon"><img src="/pulse-ii-icon.png" alt=""/></span><h1>Caliber Pulse-II</h1></div>}
   <label>From<input type="date" required min={OPERATIONAL_START} max={range.to||todayIst()} value={range.from} onChange={e=>setRange(r=>({...r,from:e.target.value}))}/></label>
   <label>To<input type="date" required min={range.from||OPERATIONAL_START} max={todayIst()} value={range.to} onChange={e=>setRange(r=>({...r,to:e.target.value}))}/></label>
   <button type="submit" className="lb-apply" disabled={!rangeValid(range)||loading}>{loading?'Loading…':'Show dashboard'}</button>
   <button type="button" disabled={loading} onClick={()=>{const month=monthToDate();setRange(month);setApplied(a=>({...a,...month}));}}>Month to date</button>
   <button type="button" disabled={loading} onClick={()=>{const day=todayIst(),one={from:day,to:day};setRange(one);setApplied(a=>({...a,...one}));}}>Today</button>
   <span className="lb-print-actions" data-print-hide="">
    <button type="button" disabled={loading||Boolean(printing)} onClick={()=>void exportPdf()} title={'The cards and '+printedPanel+' as an A3 PDF file'+(sr===ALL_PANELS?'':'. Choose All in the Sr No strip first for the complete dashboard')}><Download size={16}/>{printing||'Export PDF (A3)'}</button>
    <button type="button" disabled={loading||Boolean(printing)} onClick={smartPrint} title="Choose paper, printer, pages and copies"><Printer size={16}/>Smart Print</button>
   </span>
  </form>
  {printing&&<p role="status" className="lb-muted" data-print-hide="">{printing} This takes a few seconds; the cards and {printedPanel} are being drawn.</p>}
  {printError&&<p role="alert" className="lb-error">{printError}</p>}
  {!rangeValid(range)&&<p role="status" className="lb-muted">Choose dates from 01 Nov 2026 up to today, with From not after To.</p>}
  {error&&<div role="alert" className="lb-error">{error} <button onClick={()=>setRefresh(n=>n+1)}>Retry</button></div>}{loading&&<p role="status" className="lb-loading">Loading site totals and graphs…</p>}
  {data&&<><div className="lb-context"><span>{dateLabel(applied.from)} – {dateLabel(applied.to)} · {applied.location||'All permitted sites'} · {applied.shift||'All shifts'}</span><button type="button" className="lb-totals-toggle" aria-expanded={showTotals} aria-controls="lb-kpis" data-print-hide="" onClick={()=>setShowTotals(open=>!open)}>{showTotals?'Hide totals':'Show totals'}<ChevronDown size={16} aria-hidden="true"/></button><span>Updated {new Date(data.updatedAt).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'})}</span></div>
   <div className="lb-kpis" id="lb-kpis" data-open={showTotals?'true':'false'} inert={!showTotals}>{[{key:'vehicle',name:'Total VLB cards',sub:'Saved vehicle logbook entries',icon:BookOpen,tone:'purple',click:()=>choose('vehicle')},{key:'equipment',name:'Total ELB cards',sub:'Saved equipment logbook entries',icon:BookOpen,tone:'coral',click:()=>choose('equipment')},{key:'lmv',name:'Total LMV entries',sub:'Saved LMV logbook entries',icon:BookOpen,tone:'purple',click:()=>choose('lmv')},{key:'dlb',name:'Total DLB entries',sub:'Saved drill logbook entries',icon:BookOpen,tone:'amber',click:()=>choose('dlb')},{key:'activeSites',name:'Sites with entries',sub:`of ${data.bySite.length} sites in view`,icon:Building2,tone:'purple',click:()=>setSelection({sites:true})},{key:'recoveryDrafts',name:'My recovery drafts',sub:'Server copies · counted separately',icon:ShieldCheck,tone:'amber',click:()=>setSelection({drafts:true})}].map(({key,name,sub,icon:Icon,tone,click})=><button key={key} className={'lb-kpi lb-tone-'+tone} onClick={click} disabled={['vehicle','lmv','dlb','equipment'].includes(key)&&!data.kinds.includes(key)}><span className="lb-kpi-top"><span>{name}</span><i><Icon size={21}/></i></span><strong>{['vehicle','lmv','dlb','equipment'].includes(key)&&!data.kinds.includes(key)?'—':number(data.totals[key])}</strong><span className="lb-kpi-bottom">{sub}<ArrowUpRight size={16}/></span></button>)}</div>
   {!data.kinds.length&&<p>No logbook types are assigned to your login.</p>}
    {data.totals.vehicle+data.totals.lmv+data.totals.dlb+data.totals.equipment===0&&<p className="lb-empty">No saved cards for this period. Start a new logbook entry.</p>}
  </>}
  {/* The Sr No strip: one tab for each panel, then All. Only the Sr No chosen is on screen below it. */}
  <div className="lb-sr-slot" ref={srSlot} data-print-hide=""><nav className="lb-sr-tabs" role="tablist" aria-label="Dashboard reports by Sr No" data-print-hide="">
   {panels.map(panel=><button key={panel.sr} type="button" role="tab" id={'lb-sr-tab-'+panel.sr} aria-selected={sr===panel.sr} aria-controls={panel.sr===1?'lb-sr-1-recent lb-sr-1':'lb-sr-'+panel.sr} onClick={()=>chooseSr(panel.sr)}><b>Sr {panel.sr}</b><span>{panel.name}</span></button>)}
   <button type="button" role="tab" id="lb-sr-tab-all" aria-selected={sr===ALL_PANELS} onClick={()=>chooseSr(ALL_PANELS)} title="Every Sr No on one page, read one after another. Choose it to print the complete dashboard."><b>All</b><span>Every Sr No</span></button>
  </nav></div>
  {data&&shown(1)&&<div role="tabpanel" id="lb-sr-1-recent" aria-labelledby="lb-sr-tab-1">{isMisAdministrator(session)&&<Suspense fallback={<p role="status" className="lb-muted">Loading the Speed report…</p>}><SpeedReport session={session} fetcher={fetcher}/></Suspense>}<RecentActivityPanel recent={live.recent} error={live.error} Dialog={Dialog} customHours={live.customHours} onCustomHours={live.setCustomHours}/></div>}
  {selection?.kind&&<RecordDetails selection={selection} filters={applied} session={session} fetcher={fetcher} ReportSection={ReportSection} close={()=>setSelection(null)}/>}
  {selection?.sites&&<SitesDialog rows={sitesLowToHigh(data?.bySite,['vehicle','equipment'].filter(k=>data?.kinds?.includes(k)))} applied={applied} setSelection={setSelection} choose={choose}/>}
  {selection?.drafts&&<Dialog title="My recovery drafts" close={()=>setSelection(null)}><p>{number(data.totals.recoveryDrafts)} active server recovery copies match these filters. Copies saved only on another laptop are not counted here.</p><p>These copies are separate from saved logbook totals. Completed recovery copies are removed after their batch is saved and locked.</p>{goto?<button className="lb-apply" onClick={()=>goto('Drafts')}>Open Draft recovery</button>:<p className="lb-muted">Open MIS → Draft recovery in the live app to resume work.</p>}</Dialog>}
 </section>
  {/* Below the cards and the Sr No strip: the rest of Sr 1 under the last 24 hours (the Caliber ID re-check, then
      Batch Status & Turnaround), Sr 2 Trip Timing & Gap, Sr 3 OT & Multiple Duties, Sr 4 the Loading Equipment-wise Report (Chart), Sr 5 Attendance
      Month-wise, Sr 6 Attendance Shift-wise, Sr 7 Shift Chart (All Machines), Sr 9 Drivers from Other Sites, Sr 10 Performers · Marks out of 100 and Sr 12 Shift Loss & Tipper Match. Each report keeps its own dates. A report is put on the page the first time
      its Sr No is opened. */}
  <div className="lb-reports" aria-label="Reports on the dashboard">
   {ReportSection&&<SrPanel sr={1} chosen={sr} opened={opened}>
    {recheckAllowed(session)&&<Suspense fallback={<p role="status" className="lb-muted">Loading the Caliber ID re-check…</p>}><CaliberRecheck session={session} ReportSection={ReportSection} embedded onOpenPage={goto?()=>goto('Caliber ID Re-check'):undefined}/></Suspense>}
    <BatchStatusReport key={datesKey(batchStatusDates(datesOf(1)))} session={session} ReportSection={ReportSection} embedded paused={!shown(1)} initialFrom={batchStatusDates(datesOf(1)).from} initialTo={batchStatusDates(datesOf(1)).to}/></SrPanel>}
   {ReportSection&&<SrPanel sr={2} chosen={sr} opened={opened}><Suspense fallback={<p role="status" className="lb-muted">Loading Trip Timing &amp; Gap Report…</p>}><OperationsReports key={datesKey(datesOf(2))} session={session} reportId="timing" ReportSection={ReportSection} initialFrom={datesOf(2).from} initialTo={datesOf(2).to}/></Suspense></SrPanel>}
   {ReportSection&&<SrPanel sr={3} chosen={sr} opened={opened}><ManpowerReports key={datesKey(datesOf(3))} session={session} reportId="ot" ReportSection={ReportSection} embedded initialFrom={datesOf(3).from} initialTo={datesOf(3).to}/></SrPanel>}
   {ReportSection&&<SrPanel sr={4} chosen={sr} opened={opened}><Suspense fallback={<p role="status" className="lb-muted">Loading the Loading Equipment-wise Report (Chart)…</p>}><OperationsReports key={datesKey(datesOf(4))} session={session} reportId="loading" ReportSection={ReportSection} initialFrom={datesOf(4).from} initialTo={datesOf(4).to}/></Suspense></SrPanel>}
   {ReportSection&&<SrPanel sr={5} chosen={sr} opened={opened}><ManpowerReports key={datesKey(datesOf(5))} session={session} reportId="attendance-month" ReportSection={ReportSection} embedded initialFrom={datesOf(5).from} initialTo={datesOf(5).to}/></SrPanel>}
   {ReportSection&&<SrPanel sr={6} chosen={sr} opened={opened}><ManpowerReports key={datesKey(datesOf(6))} session={session} reportId="attendance" ReportSection={ReportSection} embedded initialFrom={datesOf(6).from} initialTo={datesOf(6).to}/></SrPanel>}
   {/* Sr 7 (owner, 9 Dec 2026: "add one serial number to the dashboard"): every loading machine of one shift together, worst to best, with the AI commentary. */}
   {ReportSection&&<SrPanel sr={7} chosen={sr} opened={opened}><Suspense fallback={<p role="status" className="lb-muted">Loading the Shift Chart (All Machines)…</p>}><OperationsReports key={datesKey(datesOf(7))} session={session} reportId="shift-chart" ReportSection={ReportSection} initialFrom={datesOf(7).from} initialTo={datesOf(7).to}/></Suspense></SrPanel>}
   {/* Sr 9 (owner, 10 Dec 2026: "I want serial number 9 report on dashboard"; he named the number, Sr 8 is not in use): the drivers and operators of other sites who worked at a site, and where each came from. */}
   {ReportSection&&<SrPanel sr={9} chosen={sr} opened={opened}><Suspense fallback={<p role="status" className="lb-muted">Loading Drivers from Other Sites…</p>}><OtherSiteDrivers key={datesKey(datesOf(9))} session={session} fetcher={fetcher} ReportSection={ReportSection} initialFrom={datesOf(9).from} initialTo={datesOf(9).to}/></Suspense></SrPanel>}
   {/* Sr 10 (owner, 10 Dec 2026: "make this sr no 9 on the mis dashboard"): site, dates, every equipment category, then the top 200 good and the
       top 200 bad performers of a category with marks out of 100. He named number 9 for this report too; Drivers from Other Sites reached main
       first that evening and holds Sr 9, so this report took the next free number, and he ruled "keep it sr 10". Renumber only on his word. */}
   {ReportSection&&<SrPanel sr={10} chosen={sr} opened={opened}><Suspense fallback={<p role="status" className="lb-muted">Loading Performers · Marks out of 100…</p>}><OperationsReports key={datesKey(datesOf(10))} session={session} reportId="marks" ReportSection={ReportSection} initialFrom={datesOf(10).from} initialTo={datesOf(10).to}/></Suspense></SrPanel>}
   {/* Sr 12 (owner, 15 Dec 2026: "make an in-depth report in serial number 12 or whichever is the serial number left on the dashboard"; he named 12,
       Sr 8 and Sr 11 are not in use): late start, early start and early stop of every loading machine against its shift timing, with the
       operator-wise, machine-wise and shift-wise rankings. Renumber only on his word. */}
   {ReportSection&&<SrPanel sr={12} chosen={sr} opened={opened}><Suspense fallback={<p role="status" className="lb-muted">Loading Shift Loss &amp; Tipper Match…</p>}><OperationsReports key={datesKey(datesOf(12))} session={session} reportId="shift-edge" ReportSection={ReportSection} initialFrom={datesOf(12).from} initialTo={datesOf(12).to}/></Suspense></SrPanel>}
  </div></div>
}
