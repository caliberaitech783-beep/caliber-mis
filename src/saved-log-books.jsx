import './log-book-readability.css';
import {compactLogBookLabel,tripSerialNumber} from '../shared/log-book-labels.mjs';
import {meterCorrectionReport} from '../shared/scan-meter-history.mjs';
import {machineSummary} from '../shared/trip-card-rules.mjs';
import {secondOperatorFields,cardOperatorsLabel,cardCaliberIdsLabel} from '../shared/one-elb-card-per-person.mjs';
import './meter-correction-report.css';
import SmartSelect from './smart-select.jsx';
import PulseTripVerification from './pulse-trip-verification.jsx';
import {SortableHeader,sortRowsBlanksLast} from './sortable-table.jsx';
import ActionsTable from './actions-table.jsx';
import {loadSourceScanPages,revokeSourceScanPages} from './source-scan-pages.mjs';
import {notePrint} from './print-download-log.mjs';
import React,{useEffect,useRef,useState} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import './log-book-form.css';
import './saved-log-books.css';

export function savedLogBookQuery({search='',location='',from='',to=''},before=''){
  const query=new URLSearchParams();
  for(const [key,value] of Object.entries({search,location,from,to,before}))if(value)query.set(key,value);
  return query.size?'?'+query:'';
}
const display=value=>value===null||value===undefined||value===''?'—':String(value);
const bookDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(value||'')?value.split('-').reverse().join('-'):display(value);

const reportColumns=[['Date','bookDate'],['Book number','book_no'],['Location','location'],['Door','door'],['Driver','employeeName'],['Running KM','totalRunningKmr'],['Working Hrs','totalWorkingHmr'],['Trips','completedTrips'],['Available Hrs','availabilityHours'],['Running Hrs','runningHours'],['BD Hrs','breakdownHours'],['Idle Hrs','idleHours']];
export function reportNumber(value){if(value===null||value===undefined||String(value).trim()==='')return null;const n=Number(value);return Number.isFinite(n)?n:null}
export function reportTotals(records){return Object.fromEntries(reportColumns.slice(5).map(([,key])=>{const numbers=records.map(r=>reportNumber(key==='completedTrips'?r.data?.completedTrips??r.data?.totalTrips:r.data?.[key])).filter(n=>n!==null);return [key,numbers.length?Math.round(numbers.reduce((a,b)=>a+b,0)*100)/100:null]}))}
// The saved VLB / ELB list: click a heading to sort what is loaded (blanks stay at the bottom); it opens in the order served.
const savedListColumns=[['bookNo','Book NO'],['bookDate','Date'],['location','Location'],['door','Door'],['caliberId','Employee ID'],['employee','Driver']];
export function savedListValue(record={},key){
  const data=record.data||{};
  if(key==='bookNo')return record.book_no||'';
  if(key==='bookDate')return data.bookDate||'';
  if(key==='location')return data.location||'';
  if(key==='door')return data.door||'';
  if(key==='caliberId')return cardCaliberIdsLabel(data)??'';
  if(key==='employee')return cardOperatorsLabel(data);
  return '';
}
function Signatures(){return <div className="signatures"><span>Driver / Operator</span><span>Checked by</span><span>Approved by</span></div>}
// The printed report is a static page in the print frame (no heading can be clicked there), so it takes the order the
// saved list is sorted in on screen; No. counts 1, 2, 3 in that order and the TOTAL line stays last.
export function SavedLogBookReport({records,filters,kind,sort}){
  const vehicle=kind==='vehicle',totals=reportTotals(records),ordered=sort?.key?sortRowsBlanksLast(records,sort,savedListValue):records,columns=[...reportColumns.filter(([,key])=>vehicle||!['totalRunningKmr','completedTrips'].includes(key)),...(records.some(record=>(record.data?.meterCorrectionHistory?.length||record.data?.meterRuleErrors&&Object.keys(record.data.meterRuleErrors).length))?[['HMR / KMR errors','meterErrors'],['Corrected HMR / KMR readings','meterCorrections']]:[])];
  const value=(r,key)=>key==='meterErrors'?meterCorrectionReport(r.data).original:key==='meterCorrections'?meterCorrectionReport(r.data).corrected:key==='book_no'?r.book_no:key==='bookDate'?bookDate(r.data?.bookDate):key==='completedTrips'?r.data?.completedTrips??r.data?.totalTrips:key==='employeeName'?cardOperatorsLabel(r.data):r.data?.[key];
  return <><h1>CALIBER PULSE-II</h1><h2>{vehicle?'Vehicle':'Equipment'} Log Book Report</h2><p>Period: {filters.from?bookDate(filters.from):'All dates'} to {filters.to?bookDate(filters.to):'Present'} · Location: {filters.location||'All assigned locations'}</p>{filters.search&&<p>Search: {filters.search}</p>}<p><strong>{records.length} saved log books</strong> · Missing values: —. Totals include available numeric values only.</p><table><thead><tr><th>No.</th>{columns.map(([label,key])=><th key={key}>{!vehicle&&key==='employeeName'?'Operator':compactLogBookLabel(label)}</th>)}</tr></thead><tbody>{ordered.map((r,i)=><tr key={r.id}><td>{i+1}</td>{columns.map(([,key])=><td key={key} className={key==='meterErrors'?'meter-report-error':key==='meterCorrections'?'meter-report-corrected':undefined}>{display(value(r,key))}</td>)}</tr>)}<tr className="totals"><td colSpan={6}>TOTAL — {records.length} books</td>{columns.slice(5).map(([,key])=><td key={key}>{display(totals[key])}</td>)}</tr></tbody></table><Signatures/></>;
}
export function printDocument(content,landscape=false){return '<!doctype html><html><head><meta charset="utf-8"><title>Caliber Pulse-II Log Book Report</title><style>'+`
.meter-report-error{color:#b91c1c;white-space:pre-wrap}.meter-report-corrected{color:#15803d;white-space:pre-wrap}@page{size:A4 ${landscape?'landscape':'portrait'};margin:12mm}*{box-sizing:border-box}body{margin:0;background:white;color:#172033;font:11px Arial,sans-serif;line-height:1.4}h1{font-size:20px;margin:0;color:#542c83}h2{font-size:15px;margin:5px 0 12px}h3{font-size:12px;margin:16px 0 6px}p{margin:6px 0}table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:${landscape?'9':'10'}px}th,td{border:1px solid #b8bec9;padding:6px 4px;text-align:left;overflow-wrap:anywhere;vertical-align:top}th,.totals{background:#eee8f5;font-weight:bold}thead{display:table-header-group}tr{break-inside:avoid}h2,h3{break-after:avoid}.saved-logbook-values{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border-top:1px solid #ccd0d8;border-left:1px solid #ccd0d8;gap:0}.saved-logbook-values>div{padding:7px;border-right:1px solid #ccd0d8;border-bottom:1px solid #ccd0d8;break-inside:avoid}dt{font-size:9px;color:#596277}dd{margin:3px 0 0;white-space:pre-wrap;overflow-wrap:anywhere;font-weight:bold}.saved-logbook-review>section+section{display:none}.signatures{display:flex;justify-content:space-between;gap:20px;margin-top:40px;break-inside:avoid}.signatures span{border-top:1px solid #6b7280;padding-top:7px;min-width:25%;text-align:center}
`+'</style></head><body>'+content+'</body></html>'}

// Where a trip was written on a card of several pages (owner's brief, 1 Dec 2026, error 2): its page and printed row,
// or Unverified when the trip was saved before trips kept them.
const tripPageLabel=trip=>trip?.sourceSheet&&trip?.sourceRow?'Page '+trip.sourceSheet+' · row '+trip.sourceRow:trip?.sourceSheet?'Page '+trip.sourceSheet:'Unverified';
export function SavedLogBookDetails({record,kind,imageUrl='',imageError='',scanPages=[],ReportSection,relatedTripCards}){
  const data=record.data||{},pageCount=scanPages.length,pageId=sheet=>'saved-scan-page-'+record.id+'-'+sheet,vehicle=kind==='vehicle',correction=meterCorrectionReport(data),machines=Array.isArray(data.trips)?machineSummary(data.trips):data.machineSummary||[];
  const fields=[['Book number',record.book_no],['Book date',bookDate(data.bookDate)],['Location',data.location],
    [vehicle?'Door number':'Equipment / Door number',data.door],['Equipment name',data.assetName],['Employee ID / Caliber ID',data.caliberId],
    [vehicle?'Driver':'Operator',data.employeeName],
    // One person, one ELB card (owner, 4 Dec 2026): an old card that holds a second operator shows him here.
    ...secondOperatorFields(data),...(kind==='equipment'&&data.handoverHmr!=null?[['Handover HMR',data.handoverHmr]]:[]),...(kind==='equipment'&&data.handoverToEmployeeId?[['Handover to (next shift)',[data.handoverToName,data.handoverToCaliberId].filter(Boolean).join(' · ')]]:[]),['Work order / Contract',data.workOrderContract],['Shift hours',data.shiftHours],['Shift',data.shiftName],
    [vehicle?'A Form / Trip Card number':'Job Card number',vehicle?data.aFormNo:data.jobCardNo],
    ...(vehicle?[['Opening KMR',data.openingKmr],['Closing KMR',data.closingKmr],['Total running KMR',data.totalRunningKmr]]:[]),
    ['Opening HMR',data.openingHmr],['Closing HMR',data.closingHmr],['Total working HMR',data.totalWorkingHmr],
    ...(vehicle?[['Opening trips',data.openingTrips],['Ending trips',data.endingTrips],['Completed trips',data.completedTrips??data.totalTrips]]:[]),['Availability hours',data.availabilityHours],['Running hours',data.runningHours],['Breakdown hours',data.breakdownHours],['BD hours source',data.breakdownHoursSource||(data.hoursSource?.source==='manual'?'manual':data.breakdownHours==null?'Unavailable':'Pulse')],['Idle hours',data.idleHours],
    ['Remark',data.remark]];
  const reportTitle=(vehicle?'VLB':'ELB')+' report · '+record.book_no;
  const reportDescription=[bookDate(data.bookDate),data.location,data.door].filter(Boolean).join(' · ');
  const reportRows=fields.map(([field,value])=>({field:compactLogBookLabel(field),value:display(value)}));
  const tripColumns=[{key:'row',label:'Tr.Sr.No',value:row=>row.row},{key:'equipmentName',label:'Equipment',value:row=>display(row.equipmentName)},
    ...(data.timeMode!=='without'?[{key:'loadingTime',label:'L. time',value:row=>display(row.loadingTime)},{key:'unloadingTime',label:'U. time',value:row=>display(row.unloadingTime)}]:[]),
    {key:'tripCount',label:'Trips',value:row=>display(row.tripCount)},{key:'handover',label:'Handover',value:row=>[display(row.tripStatus),...(row.handoverLinks||[]).map(link=>(link.role==='loading'?'Unloaded by':'Loaded by')+' '+link.counterpart.driverName+' · '+link.counterpart.bookNo+' · '+link.counterpart.date+' · '+link.loadingTime+' → '+link.unloadingTime)].join('\n')}];
  return <><div id="saved-logbook-details" className="saved-logbook-review" tabIndex={-1}><section className="logbook-section"><h2>Saved {vehicle?'VLB':'ELB'} values</h2>
    <dl className="saved-logbook-values">{fields.map(([label,value])=><div key={label}><dt title={label}>{compactLogBookLabel(label)}</dt><dd>{display(value)}</dd></div>)}</dl>
    {correction?.original&&<dl className="saved-logbook-values"><div><dt>HMR / KMR errors</dt><dd className="meter-report-error">{correction.original}</dd></div><div><dt>Corrected HMR / KMR readings</dt><dd className="meter-report-corrected">{correction.corrected}</dd></div></dl>}
    {vehicle&&<><h3>Individual trips</h3><div className="logbook-table-wrap"><table className="logbook-table"><thead><tr><th>Tr.Sr.No</th><th>Equipment</th><th>Job type</th><th>Work Contract</th>{data.timeMode!=='without'&&<><th>L. time</th><th>U. time</th></>}<th>Trips</th><th>Handover</th>{pageCount>1&&<th>Page · row</th>}</tr></thead><tbody>{(data.trips||[]).map((trip,index)=><tr key={index}><td>{tripSerialNumber(trip,index)}</td><td>{display(trip.equipmentName)}</td><td>{display(trip.jobType)}</td><td>{display(trip.workOrderContract||data.workOrderContract)}</td>{data.timeMode!=='without'&&<><td>{display(trip.loadingTime)}</td><td>{display(trip.unloadingTime)}</td></>}<td>{display(trip.tripCount)}</td><td>{display(trip.tripStatus)}{trip.handoverLinks?.map((link,i)=><div key={i}>{link.role==='loading'?'Unloaded by':'Loaded by'} {link.counterpart.driverName} · {link.counterpart.bookNo} · {link.counterpart.date} · {link.loadingTime} → {link.unloadingTime}</div>)}</td>{pageCount>1&&<td>{trip.sourceSheet&&scanPages.some(page=>page.sheetNo===trip.sourceSheet)?<button type="button" className="saved-logbook-page-link" onClick={()=>{const node=document.getElementById(pageId(trip.sourceSheet));node?.scrollIntoView({block:'start'});node?.focus({preventScroll:true});}}>{tripPageLabel(trip)}</button>:tripPageLabel(trip)}</td>}</tr>)}</tbody></table></div>
      {machines.length>0&&<><h3>Machine-wise summary</h3><table className="logbook-table"><thead><tr><th>Equipment</th><th>Trips</th></tr></thead><tbody>{machines.map((row,index)=><tr key={index}><td>{display(row.equipmentName)}</td><td>{display(row.tripCount)}</td></tr>)}</tbody></table></>}
    </>}
  </section><section className="logbook-section"><h2>Original scan</h2>{!data.scanCardId?<p>This entry was saved without a source scan.</p>:pageCount>1?<>{scanPages.map(page=><figure key={page.page} id={pageId(page.sheetNo??page.page)} className="saved-logbook-scan-page" tabIndex={-1}><figcaption><strong>{page.label}</strong>{page.url&&<> · <a href={page.url} target="_blank" rel="noreferrer">Open full-size page</a></>}</figcaption>{page.url?<img className="saved-logbook-image" src={page.url} alt={'Original scan for '+record.book_no+' · '+page.label}/>:<p role="alert">{page.error}</p>}</figure>)}</>:imageUrl?<><a href={imageUrl} target="_blank" rel="noreferrer">Open full-size scan</a><img className="saved-logbook-image" src={imageUrl} alt={'Original scan for '+record.book_no}/></>:imageError?<p role="alert">{imageError}</p>:<p role="status">Loading source scan…</p>}{relatedTripCards}</section></div>
  {ReportSection&&<section className="saved-logbook-reports" aria-label={reportTitle}><h2>Report</h2>
    <ReportSection title={reportTitle} description={reportDescription} category="saved-logbook" smartPrintAction columns={[{key:'field',label:'Field',value:row=>row.field},{key:'value',label:'Saved value',value:row=>row.value}]} rows={reportRows}/>
    {correction?.original&&<ReportSection title={'Meter corrections · '+record.book_no} category="saved-logbook-corrections" smartPrintAction columns={[{key:'original',label:'HMR / KMR errors',tone:'error',value:row=>row.original,render:row=><span className="meter-report-error">{row.original}</span>},{key:'corrected',label:'Corrected HMR / KMR readings',tone:'corrected',value:row=>row.corrected,render:row=><span className="meter-report-corrected">{row.corrected}</span>}]} rows={[correction]}/>}
    {vehicle&&<ReportSection title={'Individual trips · '+record.book_no} description={reportDescription} category="saved-logbook-trips" smartPrintAction columns={tripColumns} rows={(data.trips||[]).map((trip,index)=>({...trip,row:tripSerialNumber(trip,index)}))} emptyMessage="No individual trips saved for this log book."/>}
    {vehicle&&machines.length>0&&<ReportSection title={'Machine-wise summary · '+record.book_no} description={reportDescription} category="saved-logbook-machines" smartPrintAction columns={[{key:'equipmentName',label:'Equipment',value:row=>display(row.equipmentName)},{key:'tripCount',label:'Trips',value:row=>display(row.tripCount)}]} rows={machines}/>}
  </section>}</>;
}

export default function SavedLogBooks({kind,session,onManual,onScan,onExit,canScan=true,ReportSection}){
  const vehicle=kind==='vehicle',code=vehicle?'VLB':'ELB';
  const [filters,setFilters]=useState({search:'',location:'',from:'',to:''}),[sites,setSites]=useState([]),[records,setRecords]=useState([]),[cursor,setCursor]=useState(null),[loading,setLoading]=useState(false),[error,setError]=useState(''),[selected,setSelected]=useState(null),[imageUrl,setImageUrl]=useState(''),[imageError,setImageError]=useState(''),[refresh,setRefresh]=useState(0),[imageFor,setImageFor]=useState(null);
  const requestId=useRef(0);
  const read=async(url,signal)=>{
    const response=await fetch(url,{signal,cache:'no-store',headers:{Authorization:'Bearer '+session.token}});
    const data=await response.json();if(!response.ok)throw Error(data.error||'Could not read saved log books.');return data;
  };
  useEffect(()=>{const controller=new AbortController();read('/api/log-books/options',controller.signal).then(data=>setSites(data.sites||[])).catch(e=>{if(!controller.signal.aborted)setError(e.message)});return()=>controller.abort()},[kind,session.token]);
  const load=async(before='',signal)=>{
    const id=++requestId.current;setLoading(true);setError('');
    try{const data=await read('/api/log-books/'+kind+savedLogBookQuery(filters,before),signal);if(id===requestId.current&&!signal?.aborted){setRecords(current=>before?[...current,...data.records]:data.records);setCursor(data.nextCursor)}}catch(e){if(id===requestId.current&&!signal?.aborted)setError(e.message)}finally{if(id===requestId.current&&!signal?.aborted)setLoading(false)}
  };
  useEffect(()=>{
    ++requestId.current;setRecords([]);setCursor(null);setSelected(null);setLoading(false);
    if(filters.from&&filters.to&&filters.from>filters.to){setError('Start date must be on or before end date.');return;}
    const controller=new AbortController(),timer=setTimeout(()=>void load('',controller.signal),250);
    return()=>{clearTimeout(timer);controller.abort();++requestId.current};
  },[kind,session.token,filters.search,filters.location,filters.from,filters.to,refresh]);
  useEffect(()=>{
    setImageUrl('');setImageError('');setImageFor(null);setScanPages([]);if(!selected?.data.scanCardId)return;
    const controller=new AbortController();let pages=[];
    (async()=>{try{const loaded=await loadSourceScanPages({kind,id:selected.id,token:session.token,signal:controller.signal});if(controller.signal.aborted){revokeSourceScanPages(loaded);return;}pages=loaded;setImageFor(selected.id);setImageUrl(loaded.find(page=>page.url)?.url||'');setScanPages(loaded)}catch(e){if(!controller.signal.aborted){setImageFor(selected.id);setImageError(e.message==='The original scan is unavailable.'?'The original scan is unavailable for this saved entry.':e.message)}}})();
    return()=>{controller.abort();revokeSourceScanPages(pages)};
  },[kind,session.token,selected?.id]);
  useEffect(()=>{if(!selected)return;const node=document.getElementById('saved-logbook-details');node?.scrollIntoView({block:'start'});node?.focus({preventScroll:true});},[selected?.id,selected?.viewKey]);
  const [printPreview,setPrintPreview]=useState(''),[reportBusy,setReportBusy]=useState(false);
  const printFrame=useRef(null);
  const [listSort,setListSort]=useState({key:'',direction:'asc'});
  const [scanPages,setScanPages]=useState([]);
  const changeListSort=key=>setListSort(current=>({key,direction:current.key===key&&current.direction==='asc'?'desc':'asc'}));
  const previewBook=()=>setPrintPreview(printDocument(renderToStaticMarkup(<><h1>CALIBER PULSE-II</h1><p>{code} · {selected.book_no}</p><SavedLogBookDetails record={selected} kind={kind}/><Signatures/></>)));
  const previewReport=async()=>{
    setReportBusy(true);setError('');const snapshot={...filters},seen=new Set(),all=[];
    try{let before='';do{const page=await read('/api/log-books/'+kind+savedLogBookQuery(snapshot,before));if(!Array.isArray(page.records))throw Error('The report response is incomplete. Please retry.');all.push(...page.records);before=page.nextCursor;if(before&&seen.has(String(before)))throw Error('Report pagination could not complete. Please retry.');if(before)seen.add(String(before))}while(before);
      const unique=[...new Map(all.map(r=>[String(r.id),r])).values()];if(!unique.length)throw Error('No saved '+code+' entries match these filters.');setPrintPreview(printDocument(renderToStaticMarkup(<SavedLogBookReport records={unique} filters={snapshot} kind={kind} sort={listSort}/>),true));
    }catch(e){setError(e.message)}finally{setReportBusy(false)}
  };
  const change=(key,value)=>setFilters(current=>({...current,[key]:value}));
  return <section className="logbook-page saved-logbooks"><header className="logbook-page-header"><div><h1>Saved {code}</h1><p>Check saved log books and their original scans.</p></div><button type="button" onClick={onExit}>Back to {code}</button></header>
    <div className="saved-logbook-print-actions"><button type="button" onClick={()=>void previewReport()} disabled={loading||reportBusy||Boolean(filters.from&&filters.to&&filters.from>filters.to)}>{reportBusy?'Preparing all matching entries…':'Print Report / Save PDF'}</button>{selected&&<button type="button" onClick={previewBook}>Print {code} / Save PDF</button>}<span>Report includes all matching entries. Select a book to print its full details.</span></div>
    {printPreview&&<div className="saved-print-overlay" role="dialog" aria-modal="true" aria-label="Log book print preview"><div className="mis-popup-close-bar"><button type="button" className="mis-popup-close" onClick={()=>setPrintPreview('')}  aria-label="Close window">× Close</button></div><div className="saved-print-toolbar"><strong>Print preview — A4</strong><span>Choose Save as PDF in the print window to export.</span><button type="button" onClick={()=>{notePrint({title:'Saved '+code,what:'browser print window'});printFrame.current?.contentWindow?.print();}}>Print / Save PDF</button><button type="button" onClick={()=>setPrintPreview('')}>Close preview</button></div><iframe ref={printFrame} title="Printable log book report" srcDoc={printPreview}/></div>}
    <section className="logbook-section"><div className="saved-logbook-filters"><label>Search<input type="search" aria-label={'Search saved '+code} value={filters.search} onChange={e=>change('search',e.target.value)} placeholder="Book, door, employee or card number"/></label><label>Location<SmartSelect value={filters.location} onChange={e=>change('location',e.target.value)}><option value="">All assigned locations</option>{sites.map(site=><option key={site}>{site}</option>)}</SmartSelect></label><label>From date<input type="date" min="2026-11-01" value={filters.from} onChange={e=>change('from',e.target.value)}/></label><label>To date<input type="date" min="2026-11-01" value={filters.to} onChange={e=>change('to',e.target.value)}/></label><button type="button" onClick={()=>setRefresh(n=>n+1)} disabled={loading}>Refresh</button></div>
      {error&&<p role="alert" className="logbook-message error">{error}</p>}{loading&&<p role="status">Loading saved {code}…</p>}
      <div className="logbook-table-wrap"><ActionsTable className="logbook-table" exportTitle={['Saved '+code,filters.location].filter(Boolean).join(' · ')} printTitle={['Saved '+code,filters.location].filter(Boolean).join(' · ')} preserveColumnOrder><thead><tr>{savedListColumns.map(([key,label])=><SortableHeader key={key} label={vehicle?label:key==='door'?'Equipment':key==='employee'?'Operator':label} sortKey={key} sort={listSort} onSort={changeListSort} filterIcon={false}/>)}<th/></tr></thead><tbody>{sortRowsBlanksLast(records,listSort,savedListValue).map(record=><tr key={record.id} aria-selected={String(selected?.id)===String(record.id)}><td>{record.book_no}</td><td>{bookDate(record.data.bookDate)}</td><td>{display(record.data.location)}</td><td>{display(record.data.door)}</td><td>{display(cardCaliberIdsLabel(record.data))}</td><td>{display(cardOperatorsLabel(record.data))}</td><td><button type="button" onClick={()=>setSelected({...record,viewKey:crypto.randomUUID()})}>View {code}</button></td></tr>)}{!records.length&&!loading&&<tr><td colSpan={7}>No saved {code} entries match these filters.</td></tr>}</tbody></ActionsTable></div>{cursor&&<button type="button" disabled={loading} onClick={()=>void load(cursor)}>Load more saved {code}</button>}
    </section>{vehicle&&selected&&<PulseTripVerification session={session} logbookId={selected.id}/>}
    {selected&&<SavedLogBookDetails key={selected.id} record={selected} kind={kind} ReportSection={ReportSection} imageUrl={String(imageFor)===String(selected.id)?imageUrl:''} imageError={String(imageFor)===String(selected.id)?imageError:''} scanPages={String(imageFor)===String(selected.id)?scanPages:[]}/>}
  </section>;
}


