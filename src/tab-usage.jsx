// Tab Usage (owner, 6 Dec 2026): which tabs and subtabs of the menu were not opened in the last 10, 20 and 30 days,
// and which were opened but clicked less than 20 times. Rules: shared/tab-usage.mjs; counting: server/routes/tab-usage.mjs.
// It only reads, when the page opens and on Refresh. Download Excel gives the whole report in one file: the lines, then a sheet for each.
import React,{useEffect,useMemo,useState} from 'react';
import {tabUsageReport,tabUsageSheets,USAGE_WINDOWS,FEW_CLICKS} from '../shared/tab-usage.mjs';
import {buildXlsxSheetsWorkbook} from '../shared/report-xlsx.mjs';
import {downloadBlob} from './download-history.mjs';
import './caliber-recheck.css';
import './attendance-masters.css';
import './payroll-dashboard.css';

const shortDate=date=>date?date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(0,4):'';

export default function TabUsage({token,ReportSection,catalogue=[]}){
 const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[pick,setPick]=useState('');
 const read=async()=>{
  setBusy(true);setError('');
  try{
   const response=await fetch('/api/tab-usage',{cache:'no-store',headers:{Authorization:'Bearer '+token}});
   const body=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error(body.error||'Tab usage could not be read.');
   setData(body);
  }catch(failure){setError(failure.message||'Tab usage could not be read.');}
  finally{setBusy(false);}
 };
 useEffect(()=>{read();},[token]);
 const report=useMemo(()=>data?tabUsageReport({catalogue,days:data.days,last:data.last,today:data.today,since:data.since,inner:data.inner}):null,[data,catalogue]);
 const line=report?.lines.find(entry=>entry.id===pick)||null;
 const short=report&&report.counted<USAGE_WINDOWS.at(-1);
 const lineColumns=[{key:'label',label:'Report',value:r=>r.label,wrap:true},
  {key:'count',label:'Tabs and subtabs',value:r=>r.tabs.length},
  {key:'note',label:'Note',value:r=>r.partial?`Counted for ${report.counted} of ${r.window} days so far`:'',wrap:true}];
 const tabColumns=[{key:'menu',label:'Menu',value:r=>r.menu},{key:'tab',label:'Tab',value:r=>r.tab,wrap:true},{key:'subtab',label:'Subtab',value:r=>r.subtab,wrap:true},{key:'inside',label:'Subtab inside the page',value:r=>r.inside,wrap:true},
  {key:'lastOpened',label:'Last opened',value:r=>r.lastOpened?shortDate(r.lastOpened):'Not opened since counting began'},
  {key:'daysSince',label:'Days since last opened',value:r=>r.daysSince??''},
  ...USAGE_WINDOWS.map(window=>({key:'clicks'+window,label:`Clicks in last ${window} days`,value:r=>r.clicks[window]}))];
 return <section className="panel pagepanel generic payroll-dashboard attendance-masters tab-usage">
  <div className="pd-bar">
   <p className="pd-asof" role="status">{report?`Counting began on ${shortDate(report.since)} · ${report.counted} ${report.counted===1?'day':'days'} counted · ${report.tabs.length} tabs and subtabs`:busy?'Reading the tab usage…':''}</p>
   <span style={{display:'flex',flexWrap:'wrap',gap:8}}>
   <button type="button" disabled={busy} onClick={read}>{busy?'Reading…':'Refresh'}</button>
   <button type="button" disabled={busy||!report} onClick={()=>downloadBlob(buildXlsxSheetsWorkbook('Tab Usage',tabUsageSheets(report)),`Tab-Usage-${report.today}.xlsx`,{title:'Tab Usage'})}>Download Excel</button>
   </span>
  </div>
  {error&&<p className="cr-error" role="alert">{error}</p>}
  {short&&<p className="am-note" role="note">Tab openings were not kept before {shortDate(report.since)}, so nothing is known of the days before it. A line marked "Counted for … days so far" covers only the days since then and is complete once that many days have passed. One click is one opening of a tab or subtab from the menu, by any login.</p>}
  {report&&<p className="am-note" role="note">A subtab inside a page is listed once a page has shown it to somebody, and is counted when it is pressed and when the page opens on it. A strip that only picks a site, a region or a shift is not a subtab.{report.innerSince?` Counted from ${shortDate(report.innerSince)}.`:''}</p>}
  <ReportSection key="tu-lines" reportKey="Tab Usage" title="Step 1 · Tab usage" category="tab-usage-lines" dataReady={Boolean(report)} recordDateFilter={false}
   description={`Tabs and subtabs of the menu not opened in the last ${USAGE_WINDOWS.join(', ')} days, and those opened but clicked less than ${FEW_CLICKS} times. Press a line for its tabs.`}
   rows={report?.lines||[]} columns={lineColumns} rowKey={r=>r.id} rowClassName={r=>r.id===pick?'report-row-picked':''} onRowClick={r=>setPick(r.id)} emptyMessage={report?'No tab in the menu.':'Reading…'}/>
  {line&&<ReportSection key={'tu-tabs-'+line.id} reportKey={'Tab Usage '+line.id} title={`Step 2 · ${line.label}`} category="tab-usage-tabs" dataReady={!busy} recordDateFilter={false}
   description={line.partial?`Counted for ${report.counted} of ${line.window} days so far.`:''}
   rows={line.tabs} columns={tabColumns} rowKey={r=>r.key} emptyMessage="No tab or subtab in this line."/>}
 </section>;
}
