// Dashboard Sr 9 · Drivers from Other Sites (owner, 10 Dec 2026): "Dudhichua East took 5 drivers from Dudhichua West. So it
// should show in Dudhichua East 5 driver names ... these 5 have come from which site".
// Step 1 one line per site, Step 2 the people of the site pressed (who came, from which site; and the site's own people
// who went to another site), Step 3 the dates of the person pressed. The counting is in shared/other-site-drivers.mjs;
// the dates are the dashboard's own (the report is started again when they change).
import React,{useEffect,useState} from 'react';
import {otherSitePeople,siteCounts,dmy,OTHER_SITE_HOW} from '../shared/other-site-drivers.mjs';
import {formatDisplayDateTime} from '../shared/date-time-format.mjs';
import './other-site-drivers.css';

const isTotal=row=>Boolean(row.total);
const count=value=>Number(value||0).toLocaleString('en-IN');
export const REPORT_NAME='Drivers from Other Sites';
const DIRECTION={came:'Came here',went:'Went from here'};

export const siteColumns=[
 {key:'site',label:'Site',value:row=>row.site},
 {key:'came',label:'Drivers taken from other sites',value:row=>row.came},
 {key:'cameDays',label:'Their duty days here',value:row=>row.cameDays},
 {key:'cameFrom',label:'Came from (site and people)',value:row=>row.total?'':siteCounts(row.cameFrom)||'—'},
 {key:'went',label:'Own drivers given to other sites',value:row=>row.went},
 {key:'wentTo',label:'Went to (site and people)',value:row=>row.total?'':siteCounts(row.wentTo)||'—'}];
export const peopleColumns=[
 {key:'direction',label:'Came / went',value:row=>DIRECTION[row.direction],render:row=><span className={'osd-pill osd-'+row.direction}>{DIRECTION[row.direction]}</span>},
 {key:'employeeId',label:'Employee ID',value:row=>row.employeeId},
 {key:'name',label:'Name',value:row=>row.name||'—'},
 {key:'designation',label:'Designation',value:row=>row.designation||'—'},
 {key:'otherSite',label:'Came from / went to',value:row=>(row.direction==='came'?'From ':'To ')+row.otherSite},
 {key:'count',label:'Duty days',value:row=>row.count},
 {key:'dates',label:'Dates',value:row=>row.dates},
 {key:'how',label:'Allowed by',value:row=>row.how},
 {key:'approvedBy',label:'OTP given by',value:row=>row.approvedBy||'—'}];
export const dayColumns=[
 {key:'date',label:'Date',value:row=>dmy(row.date)},
 {key:'workSite',label:'Worked at',value:row=>row.workSite},
 {key:'homeSite',label:'Own site',value:row=>row.homeSite},
 {key:'door',label:'Vehicle / machine',value:row=>row.door||'—'},
 {key:'cardNo',label:'Card no.',value:row=>row.cardNo||'—'},
 {key:'how',label:'Allowed by',value:row=>OTHER_SITE_HOW[row.how]+(row.entry?' ('+row.entry+')':'')},
 {key:'askedBy',label:'Asked by',value:row=>row.askedBy||'—'},
 {key:'approvedBy',label:'OTP given by',value:row=>row.approvedBy||'—'},
 {key:'approvedAt',label:'OTP given on',value:row=>row.approvedAt?formatDisplayDateTime(row.approvedAt):'—'}];

export default function OtherSiteDrivers({session,ReportSection,fetcher=fetch,initialFrom,initialTo}){
 const [data,setData]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[refresh,setRefresh]=useState(0);
 // The site pressed in Step 1 and the person line pressed in Step 2.
 const [site,setSite]=useState(''),[person,setPerson]=useState('');
 useEffect(()=>{
  const abort=new AbortController();setLoading(true);setError('');
  fetcher('/api/dashboard/other-site-drivers?'+new URLSearchParams({from:initialFrom,to:initialTo}),{signal:abort.signal,cache:'no-store',headers:{Authorization:'Bearer '+session.token}})
   .then(async response=>{const body=await response.json().catch(()=>({}));if(!response.ok)throw Error(body.error||REPORT_NAME+' could not be loaded.');if(!abort.signal.aborted)setData(body);})
   .catch(e=>{if(!abort.signal.aborted)setError(e.message);})
   .finally(()=>{if(!abort.signal.aborted)setLoading(false);});
  return ()=>abort.abort();
 },[initialFrom,initialTo,refresh,session.token,fetcher]);
 const period=dmy(initialFrom)+' to '+dmy(initialTo);
 const rows=data?.rows||[],days=data?.days||[];
 const siteRow=rows.find(row=>row.key===site)||null;
 const people=siteRow?otherSitePeople(days,site):[];
 const personRow=people.find(row=>row.id===person)||null;
 const level=personRow?3:siteRow?2:1;
 return <div className="other-site-drivers">
  <div className="osd-head"><p className="lb-muted">A driver or operator of one site who worked at another site, allowed by <strong>Working here on this date only (OTP)</strong> at the card or by HR Pulse's <strong>Working at another site</strong> entry. His own site does not change. A person transferred permanently is not listed.</p>
   <button type="button" disabled={loading} onClick={()=>setRefresh(n=>n+1)}>{loading?'Reading…':'Refresh'}</button></div>
  {loading&&!data&&<p role="status" className="lb-muted">Reading {REPORT_NAME}…</p>}
  {error&&<p role="alert" className="lb-error">{error} <button type="button" onClick={()=>setRefresh(n=>n+1)}>Retry</button></p>}
  {data&&<ReportSection key="osd-sites" reportKey="Drivers from other sites: sites" title={'Step 1 · '+REPORT_NAME+' · All sites · '+period} category="other-site-drivers-sites" dataReady={!loading} recordDateFilter={false}
   description="One line per site: how many drivers and operators of other sites worked here and from which sites they came, and how many of the site's own people worked at another site. Press a site for the names."
   rows={rows.length?[...rows,data.total]:[]} columns={siteColumns} rowKey={row=>row.id} isTotalRow={isTotal}
   rowClassName={row=>(row.total?'tt-total':'')+(site&&row.key===site?' report-row-picked':'')}
   onRowClick={row=>{if(row.total)return;setSite(row.key);setPerson('');}} emptyMessage="No driver or operator worked at another site in these dates."/>}
  {data&&level>=2&&<ReportSection key={'osd-people-'+site} reportKey="Drivers from other sites: names" title={'Step 2 · '+REPORT_NAME+' · '+siteRow.site+' · '+count(siteRow.came)+' came from other sites · '+count(siteRow.went)+' went to other sites · '+period} category="other-site-drivers-people" dataReady={!loading} recordDateFilter={false}
   description="One line per person. First the people of other sites who worked here, with the site each came from; then this site's own people who worked at another site. Press a line for the dates."
   rows={people} columns={peopleColumns} rowKey={row=>row.id} rowClassName={row=>person&&row.id===person?'report-row-picked':''}
   onRowClick={row=>setPerson(row.id)} emptyMessage="No name for this site in these dates."/>}
  {data&&level>=3&&<ReportSection key={'osd-days-'+person} reportKey="Drivers from other sites: dates" title={'Step 3 · '+REPORT_NAME+' · '+(personRow.name||personRow.employeeId)+' ('+personRow.employeeId+') · '+(personRow.direction==='came'?'from ':'to ')+personRow.otherSite} category="other-site-drivers-days" dataReady={!loading} recordDateFilter={false}
   description="One line per date: where the person worked, the vehicle or machine of the card, who asked and whose OTP allowed it."
   rows={personRow.days} columns={dayColumns} rowKey={row=>row.id} emptyMessage="No date."/>}
 </div>;
}
