import React,{useMemo,useState} from 'react';
import {shiftChoiceLabel} from '../shared/report-filter-options.mjs';
import {buildXlsxSheetsWorkbook} from '../shared/report-xlsx.mjs';
import {DateShiftGrid,dateShiftGrid,dateShiftExport} from './date-shift-grid.jsx';
import {StepBackButton} from './step-back.jsx';
import {downloadBlob} from './download-history.mjs';
import {SortableHeader,sortRows,nextSort} from './sortable-table.jsx';
import {buildMisHrOt,siteLines,gridLines,otSummary,otWorkbookSheets,datesBetween} from './mis-hr-ot-model.mjs';
import './attendance-register.css';
import './mis-hr-ot-report.css';

// MIS-HR OT Report (owner, 28 Nov 2026): the OT shifts HR pays, site → date by shift → people → one person's duties.
// Two tabs: Payroll (locked days, the Attendance read) and Live (every saved card, the OT read). Rules: mis-hr-ot-model.mjs.
const shortDate=date=>date?date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(2,4):'';
const WEEKDAYS=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const weekday=date=>WEEKDAYS[new Date(date+'T00:00:00Z').getUTCDay()];
const shiftName=code=>shiftChoiceLabel(code)||code;
const shown=v=>v===null||v===undefined||v===''?'—':v;
const many=(n,word)=>n+' '+word+(n===1?'':'s');
const cols=list=>list.map(([key,label,value])=>({key,label,value:value||(r=>shown(r[key]))}));
const SHIFTS=['S1','S2','S3'];
const COLOURS=[['red','Red','Back-to-back shifts at one site, all three shifts, or Shift C then the next day’s Shift A'],['orange','Orange','Shift A and Shift C at one site with a gap']];
export const MIS_HR_OT_MODES={'ot-payroll':{label:'Payroll · locked days only',file:'Payroll',notice:'Payroll: only locked days count. A day not locked shows ? and adds no OT until every shift of it is locked, so these figures do not change after salary.'},
 'ot-live':{label:'Live · counts open days · figures can still change',file:'Live',notice:'Live: every saved card counts, open days too, so OT can be watched during the month. These figures can still change: pay from the Payroll tab.'}};

export default function MisHrOtReport({report,filters,mode='ot-payroll',ReportSection,sites=[],query=''}){
 const [siteKey,setSiteKey]=useState(''),[pick,setPick]=useState({date:'',shift:''}),[personKey,setPersonKey]=useState('');
 const payroll=mode==='ot-payroll',about=MIS_HR_OT_MODES[mode]||MIS_HR_OT_MODES['ot-payroll'];
 const lockedDays=payroll?report.lockedDays||[]:null;
 const siteList=useMemo(()=>{const allowed=new Set(sites.map(s=>s.siteKey));const list=(report.attendanceSites||report.otSites||[]).map(s=>({siteKey:s.siteKey,site:s.site}));return sites.length?list.filter(s=>allowed.has(s.siteKey)):list;},[report,sites]);
 const keys=useMemo(()=>new Set(siteList.map(s=>s.siteKey)),[siteList]);
 const model=useMemo(()=>{const m=buildMisHrOt({duties:(report.otDuties||[]).filter(d=>keys.has(d.siteKey)),lockedDays,from:filters.from,to:filters.to});return m;},[report,keys,lockedDays,filters.from,filters.to]);
 const summary=useMemo(()=>otSummary(model),[model]);
 const sitesTable=useMemo(()=>siteLines({model,sites:siteList,lockedDays,from:filters.from,to:filters.to}),[model,siteList,lockedDays,filters.from,filters.to]);
 // Step 3: the Caliber ID, Name, Site and total headings sort its people (sorting audit, 30 Nov 2026); the date columns stay plain.
 const [peopleSort,setPeopleSort]=useState({key:'',direction:'asc'});
 const changePeopleSort=key=>setPeopleSort(current=>nextSort(current,key));
 const dates=datesBetween(filters.from,filters.to);
 const dateLabel=filters.from!==filters.to?shortDate(filters.from)+' to '+shortDate(filters.to):shortDate(filters.from);
 const open=siteList.length===1?siteList[0].siteKey:siteList.some(s=>s.siteKey===siteKey)||siteKey==='*'?siteKey:'';
 const siteName=open==='*'?'All sites':siteList.find(s=>s.siteKey===open)?.site||'';
 const openSite=key=>{setSiteKey(siteKey===key&&siteList.length>1?'':key);setPick({date:'',shift:''});setPersonKey('');};
 const where=[filters.site||'All assigned sites',dateLabel].join(' · ');
 const download=()=>{const sheets=otWorkbookSheets({model,summary,label:about.label,where,shiftName});
  downloadBlob(buildXlsxSheetsWorkbook('MIS-HR OT Report · '+about.label,sheets),`MIS-HR-OT-Report-${about.file}-${filters.from}-to-${filters.to}.xlsx`,{title:'MIS-HR OT Report · '+about.file});};

 // Summary (Sheet 3 on screen).
 const metrics=[['drivers','Drivers with OT'],['operators','Operators with OT'],['otShifts','OT shifts'],['otHours','OT hours'],['zero','Zero OT people',summary.zeroPeople]];
 const head=<>
  <p className={'mp-notice mho-mode mho-'+mode.replace(/^ot-/,'ot-')}><strong>{about.label}.</strong> {about.notice} Only red and orange count; two sites on one day are not OT; a shift is paid once, as the day’s normal shift or as OT.</p>
  <div className="mp-metrics">{metrics.map(([key,label,value])=><div key={key}><strong>{value??summary[key]}</strong><span>{label}</span></div>)}
   {summary.missingHours>0&&<div className="mho-missing"><strong>{summary.missingHours}</strong><span>OT shifts with hours missing</span></div>}</div>
  <p className="mp-source">Top OT: {summary.top.length?summary.top.slice(0,5).map(p=>p.employeeName+' '+p.otShifts).join(' · '):'none'}{summary.days.length?' · Busiest day: '+shortDate(summary.days[0].date)+' ('+summary.days[0].count+')':''}
   {' '}<button type="button" className="mho-download" onClick={download}>Download Excel (3 sheets)</button></p>
  <div className="ar-legend" aria-label="Colours">{COLOURS.map(([id,name,meaning])=><span key={id} className={'ar-legend-item ar-present ar-flag-'+id}><b>{name}</b> {meaning}</span>)}
   {payroll&&<span className="ar-legend-item ar-pending"><b>?</b> Day not locked yet: no OT counted</span>}</div>
 </>;

 // Step 1: sites.
 const siteColumns=cols([['site','Site'],['people','People with OT'],['drivers','Drivers'],['operators','Operators'],['otShifts','OT shifts'],['otHours','OT hours'],['red','Red'],['orange','Orange'],...(payroll?[['pending','Days not locked (?)']]:[]),['missingHours','Hours missing']]);
 const step1=<ReportSection quickSort key={'mho-sites-'+query+'-'+mode} title={'Step 1 · All sites · '+dateLabel} category="mis-hr-ot-sites"
  description="One line per site. An OT shift is the second or third shift of a red or orange day, or a Shift A straight after the day before’s Shift C. OT hours are HR’s corrected times where HR set them, otherwise the Shift Master length. Press a site to open it."
  rows={sitesTable.rows.length>1?[...sitesTable.rows,sitesTable.total]:sitesTable.rows} columns={siteColumns} rowKey={r=>r.id} showSearch={false} recordDateFilter={false}
  isTotalRow={r=>r.id==='*'} onRowClick={r=>openSite(r.siteKey)} rowClassName={r=>(r.id==='*'?'mp-att-total':'')+(r.siteKey===open?' report-row-picked':'')} emptyMessage="No site is available for these selections."/>;
 if(!open)return <div className="ar-register mho">{head}{step1}<p className="mp-notice">Press a site above to see its OT shifts date by shift.</p></div>;

 // Step 2: date by shift.
 const lines=gridLines({model,siteKey:open,lockedDays,from:filters.from,to:filters.to,shiftCodes:SHIFTS,sites:siteList});
 const grid=dateShiftGrid(lines,{sumKeys:['otShifts','red','orange','otHours']});
 const choose=r=>{setPick(pick.date===r.date&&pick.shift===r.shift?{date:'',shift:''}:{date:r.date,shift:r.shift});setPersonKey('');};
 const cell=(list,place)=>{const r=list[0],on=pick.date===r.date&&pick.shift===r.shift;
  if(r.pending)return <span className="dsg-cell"><span className="dsg-zero ar-code ar-pending" title="Day not locked yet">?</span></span>;
  if(!r.otShifts)return <span className="dsg-zero">0</span>;
  return <span className="dsg-cell">
   <button type="button" className="dsg-count" aria-pressed={on} aria-label={many(r.otShifts,'OT shift')+' · '+place} onClick={()=>choose(r)}>{r.otShifts}</button>
   {COLOURS.map(([id,name])=>r[id]>0?<button key={id} type="button" className={'dsg-box mp-flag mp-flag-'+id} title={name} aria-label={r[id]+' '+name+' · '+place} onClick={()=>choose(r)}>{r[id]}</button>:null)}
   <small className="dsg-note">{r.otHours} h</small>
  </span>;};
 const dayColumns=[{key:'otShifts',label:'OT shifts',value:t=>t.otShifts},{key:'otHours',label:'OT hours',value:t=>t.otHours}];
 const flat=dateShiftExport(grid,{shiftLabel:shiftName,cellText:list=>list[0]?(list[0].pending?'?':list[0].otShifts+' OT · '+list[0].otHours+' h'):'',dayColumns});
 const step2=<ReportSection quickSort key={'mho-dates-'+query+'-'+mode+'-'+open} title={'Step 2 · '+siteName+' · date by shift · '+dateLabel} category="mis-hr-ot-dates"
  description={'In each box: the OT shifts worked in that shift, red and orange, and their hours.'+(payroll?' ? = the day is not locked yet.':'')+' Press a box for its people.'}
  rows={flat.rows} columns={flat.columns} rowKey={r=>r.id} showSearch={false} recordDateFilter={false}>
  <DateShiftGrid grid={grid} renderCell={cell} dayColumns={dayColumns} shiftLabel={shiftName} isPicked={r=>r.date===pick.date&&r.shift===pick.shift} ariaLabel="OT shifts by date and shift" emptyMessage="No shift in these dates."/>
 </ReportSection>;

 // Step 3: the people with OT (register look), all dates or the box pressed.
 const boxed=Boolean(pick.date&&pick.shift);
 const inSite=p=>open==='*'||p.siteKey===open;
 const people=model.people.filter(p=>inSite(p)&&p.otShifts>0&&(!boxed||p.lines.some(l=>l.ot&&l.date===pick.date&&l.shift===pick.shift)))
  .sort((a,b)=>(b.red>0)-(a.red>0)||b.otShifts-a.otShifts||a.employeeName.localeCompare(b.employeeName));
 const scope=boxed?shortDate(pick.date)+' · '+shiftName(pick.shift):dateLabel;
 const totals=[['normalDays','Normal days'],['otShifts','OT shifts'],['otHours','OT hours'],['missingHours','Hours missing']];
 const exportColumns=[{key:'caliberCode',label:'Caliber ID',value:p=>p.caliberCode},{key:'employeeName',label:'Name',value:p=>p.employeeName},...(open==='*'?[{key:'site',label:'Site',value:p=>p.site}]:[]),{key:'category',label:'Designation',value:p=>p.category||'—'},
  ...dates.map(d=>({key:'d'+d,label:d.slice(8,10)+' '+weekday(d),value:p=>{const c=p.days[d];return !c?'':c.pending?'?':c.code;}})),...totals.map(([key,label])=>({key,label,value:p=>p[key]}))];
 const sum=key=>Math.round(people.reduce((n,p)=>n+(p[key]||0),0)*100)/100;
 const listed=sortRows(people,peopleSort,(p,key)=>p[key],false);
 const sortHead=(key,label,className)=><SortableHeader key={key} scope="col" className={className} label={label} sortKey={key} sort={peopleSort} onSort={changePeopleSort} filterIcon={false}/>;
 const step3=<ReportSection quickSort key={'mho-people-'+query+'-'+mode+'-'+open+'-'+pick.date+'-'+pick.shift} title={'Step 3 · '+siteName+' · '+scope+' · people with OT'} category="mis-hr-ot-people"
  description={many(people.length,'person')+' · The day code is the whole day (P1+2 = Shift A and Shift B); it is red or orange on a day with OT. Press a name for that person’s duties.'}
  rows={listed} columns={exportColumns} rowKey={r=>r.id} showSearch={false} recordDateFilter={false}>
  {people.length?<div className="ar-grid-wrap" role="group" aria-label="People with OT">
   <table className="ar-grid">
    <thead><tr>{sortHead('caliberCode','Caliber ID','ar-sticky ar-id')}{sortHead('employeeName','Name','ar-sticky ar-name')}{open==='*'&&sortHead('site','Site')}
     {dates.map(d=><th key={d} scope="col" className={'ar-day'+(weekday(d)==='Sun'?' ar-sunday':'')}>{d.slice(8,10)}<small>{weekday(d).slice(0,2)}</small></th>)}
     {totals.map(([key,label])=>sortHead(key,label,'ar-total-head'))}</tr></thead>
    <tbody>{listed.map(p=><tr key={p.id} className={personKey===p.id?'report-row-picked':undefined}>
     <td className="ar-sticky ar-id">{p.caliberCode}</td>
     <th scope="row" className="ar-sticky ar-name"><button type="button" className="mp-cat-open" aria-pressed={personKey===p.id} aria-label={'Duties of '+p.employeeName} onClick={()=>setPersonKey(personKey===p.id?'':p.id)}>{p.employeeName}</button>{p.category&&<small>{p.category}</small>}</th>
     {open==='*'&&<td className="ar-text">{p.site}</td>}
     {dates.map(d=>{const c=p.days[d];return <td key={d} className={'ar-code'+(!c?'':c.pending?' ar-pending':' ar-present'+(c.flag?' ar-flag-'+c.flag:''))+(weekday(d)==='Sun'?' ar-sunday':'')} title={c&&c.ot?c.ot+' OT shift'+(c.ot>1?'s':''):undefined}>{!c?'':c.pending?'?':c.code}</td>;})}
     {totals.map(([key])=><td key={key} className="ar-total">{p[key]}</td>)}
    </tr>)}</tbody>
    <tfoot><tr className="ar-foot"><td className="ar-sticky ar-id"></td><th scope="row" className="ar-sticky ar-name">Total</th>{open==='*'&&<td></td>}{dates.map(d=><td key={d}></td>)}
     {totals.map(([key])=><td key={key} className="ar-total">{sum(key)}</td>)}</tr></tfoot>
   </table>
  </div>:<p>No OT shift in this selection.</p>}
 </ReportSection>;

 // Step 4: one person's duties, date by date.
 const person=people.find(p=>p.id===personKey);
 const dutyColumns=cols([['date','Date',r=>shortDate(r.date)],['shift','Shift',r=>shiftName(r.shift)],['doors','Door / equipment'],['logBook','Log book'],['ot','OT',r=>r.ot?'Yes':'No'],
  ['otHours','OT hours',r=>r.ot?(r.hours===null?'Hours missing':r.hours):''],['time','Time from',r=>r.hoursSource==='HR'?'HR '+r.start+'–'+r.end:r.hoursSource||'—'],['reason','Why',r=>r.reason||(r.ot?'':'Normal shift')],['batches','Batch']]);
 const step4=person&&<ReportSection quickSort key={'mho-person-'+query+'-'+mode+'-'+person.id} title={'Step 4 · '+person.caliberCode+' · '+person.employeeName+' · duties at '+person.site} category="mis-hr-ot-person"
  description={[person.category,person.duties+(person.duties===1?' duty':' duties'),person.normalDays+' normal days',person.otShifts+' OT shifts',person.otHours+' OT hours'].filter(Boolean).join(' · ')}
  rows={[...person.lines].sort((a,b)=>a.date.localeCompare(b.date)||a.shift.localeCompare(b.shift))} columns={dutyColumns} rowKey={r=>r.id} rowClassName={r=>r.ot?'mp-duty-'+r.severity:''} showSearch={false} recordDateFilter={false} emptyMessage="No duty in these dates."/>;

 const back=person?()=>setPersonKey(''):boxed?()=>setPick({date:'',shift:''}):siteList.length>1?()=>openSite(open):null;
 const trail=<p className="mp-trail" aria-label="Where you are">{back&&<StepBackButton onBack={back}/>}{siteList.length>1&&<><button type="button" onClick={()=>openSite(open)}>All sites</button><span>›</span></>}<button type="button" onClick={()=>{setPick({date:'',shift:''});setPersonKey('');}}>{siteName}</button>
  {boxed&&<><span>›</span><strong>{scope}</strong></>}{person&&<><span>›</span><strong>{person.employeeName}</strong></>}</p>;
 return <div className="ar-register mho">{head}{trail}{step1}{step2}{step3}{step4}</div>;
}
