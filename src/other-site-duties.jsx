// OT & Multiple Duties › Duties at another site (MIS, 26 Dec 2026, "Point 01 - Other Site OT Details in MIS"; rules in
// shared/other-site-duties.mjs). Under the OT steps: every duty of the dates on a card of a site other than the person's
// own site, shown under the own site, with its shift, trips, hours and what allowed it. A login of one site reads only its
// own cards in the steps above, so its driver's shift at another site was not seen there; this list is read apart
// (GET /api/reports/manpower/other-site-duties) and changes no figure or colour of the steps. It only shows.
// The titles are not "Step N · …": the OT steps above keep their own numbers and Back buttons.
import React,{useEffect,useRef,useState} from 'react';

const NAME='Duties at another site';
const dmy=day=>/^\d{4}-\d{2}-\d{2}$/.test(String(day||''))?day.slice(8)+'-'+day.slice(5,7)+'-'+day.slice(0,4):String(day||'');
const count=(n,one,many)=>n+' '+(n===1?one:many);
const figure=value=>value===null||value===undefined?'—':value;
const isTotal=row=>Boolean(row?.total);

export const otherSiteSiteColumns=[
 {key:'site',label:'Own site',value:row=>row.site},
 {key:'people',label:'People who worked at another site',value:row=>row.people},
 {key:'duties',label:'Duties at another site',value:row=>row.duties},
 {key:'second',label:'Second shift of the day',value:row=>row.second},
 {key:'withEntry',label:'With an entry (counted at own site)',value:row=>row.withEntry},
 {key:'noEntry',label:'No entry',value:row=>row.noEntry},
 {key:'workedAt',label:'Worked at (site and duties)',value:row=>row.workedAt||(row.total?'':'—')}];
export const otherSiteDutyColumns=[
 {key:'date',label:'Date',value:row=>dmy(row.date)},
 {key:'employeeId',label:'Employee ID',value:row=>row.employeeId},
 {key:'employeeName',label:'Name',value:row=>row.employeeName||'—'},
 {key:'category',label:'Category',value:row=>row.category||'—'},
 {key:'ownSite',label:'Own site',value:row=>row.ownSite},
 {key:'workSite',label:'Worked at',value:row=>row.workSite},
 {key:'shiftName',label:'Shift',value:row=>row.shiftName},
 {key:'logBook',label:'Log book',value:row=>row.logBook||'—'},
 {key:'trips',label:'Trips',value:row=>figure(row.trips)},
 {key:'hours',label:'Hours',value:row=>figure(row.hours)},
 {key:'otherDuties',label:'Other duties of the day',value:row=>row.otherDuties||'—'},
 {key:'allowedBy',label:'Allowed by',value:row=>row.allowedBy+(row.approvedBy?' · '+row.approvedBy:'')},
 {key:'counted',label:'Counted at',value:row=>row.counted},
 {key:'doors',label:'Vehicle / machine',value:row=>row.doors||'—'},
 {key:'books',label:'Card no.',value:row=>row.books||'—'}];

export default function OtherSiteDuties({session,filters,refresh=0,ReportSection,fetcher=fetch}){
 const [state,setState]=useState({key:'',data:null,error:''}),[site,setSite]=useState(''),[again,setAgain]=useState(0);
 const from=filters.from,to=filters.to,key=from+'|'+to+'|'+refresh+'|'+again;
 const asked=useRef(null);
 useEffect(()=>{
  const abort=new AbortController();
  // Refresh on the page (or Retry here) reads again on the server too; other dates are read as usual.
  const fresh=asked.current!==null&&asked.current!==refresh+'|'+again;asked.current=refresh+'|'+again;
  fetcher('/api/reports/manpower/other-site-duties?'+new URLSearchParams({from,to,...(fresh?{fresh:'1'}:{})}),{signal:abort.signal,cache:'no-store',headers:{Authorization:'Bearer '+session.token}})
   .then(async response=>{const body=await response.json().catch(()=>({}));if(!response.ok)throw Error(body.error||NAME+' could not be read.');if(!abort.signal.aborted)setState({key,data:body,error:''});})
   .catch(e=>{if(!abort.signal.aborted)setState({key,data:null,error:e.message});});
  return ()=>abort.abort();
 },[key,session.token,fetcher]);
 const current=state.key===key,data=current?state.data:null,period=dmy(from)+' to '+dmy(to);
 const sites=data?.sites||[],duties=data?.duties||[],counts=data?.counts||{};
 const picked=sites.find(row=>row.key===site&&!row.total)||null;
 const shown=picked?duties.filter(duty=>duty.ownKey===picked.key):duties;
 const left=[counts.unknown?count(counts.unknown,'ID on a card is','IDs on cards are')+' not in Employee Master':'',counts.undecided?count(counts.undecided,'ID is','IDs are')+' held at two sites in Employee Master':''].filter(Boolean);
 return <div className="other-site-duties">
  <p className="mp-notice"><strong>{NAME}.</strong> A driver or operator on a card of a site other than his own site (the Employee Master's site on that date), listed under his own site with the shift, trips and hours of that duty.
   {' '}<strong>Allowed by</strong> names the one-date OTP at the card or HR Pulse's Working at another site entry; with an entry the Final Attendance Roster counts the duty at his own site, with none it stays at the site worked at.
   {' '}It only shows: no card, attendance or pay is changed, and the steps above are as before.</p>
  {!current&&<p role="status">Reading the duties at another site…</p>}
  {current&&state.error&&<p role="alert">{state.error} <button type="button" onClick={()=>setAgain(n=>n+1)}>Retry</button></p>}
  {data&&<ReportSection key={'osdu-sites-'+key} reportKey="Duties at another site: own sites" title={NAME+' · Own sites · '+period} category="other-site-duties-sites" recordDateFilter={false}
   description="One line per own site: its people who worked on a card of another site, their duties there, how many were a second shift of the day, and how many have an entry. Press a site for its duties."
   rows={sites} columns={otherSiteSiteColumns} rowKey={row=>row.id} isTotalRow={isTotal}
   rowClassName={row=>(row.total?'tt-total':'')+(picked&&row.key===picked.key&&!row.total?' report-row-picked':'')}
   onRowClick={row=>setSite(row.total||row.key===site?'':row.key)} emptyMessage="None of this login's own people worked on a card of another site in these dates."/>}
  {data&&<ReportSection key={'osdu-duties-'+key+'-'+(picked?.key||'')} reportKey="Duties at another site: duties" title={NAME+' · '+(picked?picked.site:'All')+' · '+count(shown.length,'duty','duties')+' · '+period} category="other-site-duties-list" recordDateFilter={false}
   description={'One line per duty: the person, his own site, the site and shift worked, the trips and hours of that duty, his other duties of the same date, and what allowed it. The vehicle and the card number are shown only for a site of this login.'+(left.length?' Left out, never guessed: '+left.join('; ')+'.':'')}
   rows={shown} columns={otherSiteDutyColumns} rowKey={row=>row.id} emptyMessage="No duty at another site in these dates."/>}
 </div>;
}
