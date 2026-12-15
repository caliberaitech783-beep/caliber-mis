import {vehicleRegisterShift} from '../shared/vehicle-register-shift.mjs';
import {compactLogBookLabel,tripSerialNumber} from '../shared/log-book-labels.mjs';
export function buildOperationReport(...args){const report=buildOperationReportData(...args);return {...report,columns:report.columns.map(compactLogBookLabel)};}
import {operationalDate} from '../shared/operational-start.mjs';
import {shiftDisplayName} from '../shared/shift-master.mjs';
import {displaySiteName} from '../shared/region-scope.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';
import {elbCardsNeedDuplicateReview} from '../shared/log-book-shared-shift.mjs';
import {newRulesApplyOn} from '../shared/duty-date-rules.mjs';
import {secondOperatorOf,cardOperatorsLabel,cardCaliberIdsLabel} from '../shared/one-elb-card-per-person.mjs';
// Every date reads the site by its OC name (owner, 22 Nov 2026: old log books still said "dhoptala ob 2nd" after the site was
// renamed Dhoptala OC (2nd)). Only the reading changes: the saved log book keeps what was written. A value without a letter
// ("-") stays as it is.
export const siteDisplayName=value=>/[a-z]/i.test(String(value??''))?displaySiteName(value):value;
import {sameShift,sameSite,shiftChoices,siteChoices} from '../shared/report-filter-options.mjs';
export const operationReports=[
 ['door-production','Day-wise Door Number Report','Trips & Productivity'],['machine-production','Day-wise Machine Number Report','Trips & Productivity'],['meter-continuity','Meter Continuity Report','Trips & Productivity'],
 ['daily','Daily Operations Summary','Operations'],['vehicle','Vehicle Logbook Register','Operations'],['equipment','Equipment Logbook Register','Operations'],['lmv','LMV Logbook Register','Operations'],['dlb','DLB Logbook Register','Operations'],['vehicle-trips','Vehicle-wise Trip Report','Trips & Productivity'],['loading','Loading Equipment-wise Report (Chart)','Trips & Productivity'],['shift-chart','Shift Chart (All Machines) · AI commentary','Trips & Productivity'],['marks','Performers · Marks out of 100','Trips & Productivity'],['shift-edge','Shift Loss & Tipper Match','Trips & Productivity'],['manpower','Manpower by Category','Manpower & OT'],['manpower-reconciliation','Manpower by Category Reconciliation','Manpower & OT'],['employee','Shift Performance','Manpower & OT'],['attendance','Shift Attendance Equipment Wise','Manpower & OT'],['ot','OT & Multiple Duties','Manpower & OT'],['attendance-batch','Attendance Batch-wise','Manpower & OT'],['attendance-month','Attendance Month-wise','Manpower & OT'],['attendance-site-sheet','Site Sheet vs Trip Card','Manpower & OT'],['attendance-sheet','Attendance Sheet Mismatch','Manpower & OT'],['attendance-trip-bio','Trip Card vs Bio-punch','Manpower & OT'],['ot-payroll','MIS-HR OT Report (Payroll)','Manpower & OT'],['ot-live','MIS-HR OT Report (Live)','Manpower & OT'],['ot-roster-diff','Trip Card OT vs Final Roster','Manpower & OT'],['shift','Shift Comparison','Trips & Productivity'],['timing','Trip Timing & Gap Report','Trips & Productivity'],['utilisation','Fleet Utilisation Report','Utilisation & Exceptions'],['breakdown','Breakdown & Idle Hours','Utilisation & Exceptions'],['meters','Meter Reading Exceptions','Utilisation & Exceptions'],['missing','Missing / Duplicate Logbooks','Utilisation & Exceptions'],['site','Site / Work Order Summary','Operations'],['batch-status','Batch Status & Turnaround','Operations'],['trends','Daily / Monthly Trends','Operations'],['scans','Scan Review & Reconciliation','Utilisation & Exceptions'],['tonnage','Production Tonnage / Cubic Metres','Commercial'],['fuel','Fuel Consumption and Mileage','Commercial'],['cost','Cost per Trip / Tonne / Hour','Commercial'],['targets','Target versus Actual','Commercial'],['billing','Contractor Billing','Commercial']
].map(([id,title,group])=>({id,title,group}));
export const requirements={tonnage:'Actual load weights or approved capacity and conversion factors',fuel:'Diesel issue quantities linked to vehicle and date',cost:'Fuel, labour, maintenance and other allocated costs',targets:'Approved targets for each shift, day or month',billing:'Contract rates, billable quantities and billing rules'};
const num=v=>v===null||v===undefined||v===''||!Number.isFinite(Number(v))?null:Number(v);
const delta=(a,b)=>num(a)===null||num(b)===null?null:Number(b)-Number(a);
const round=v=>num(v)===null?null:Math.round(Number(v)*1000)/1000;
// Missing / Duplicate Logbooks (owner's brief "MIS - five errors and prevention rules", 1 Dec 2026, error 4): from
// 1 December 2026, Shift A (duty date), ELBs of one machine, site, date and shift are judged by the ELB batch's own
// duplicate rule: valid hour-meter segments of one job are separate work, repeated or overlapping segments still need
// review. VLB pairs and earlier duties keep the earlier rule (any two logbooks of one asset and shift).
export function duplicateLogbooks(group){
 if(!group.every(r=>r.kind==='equipment')||!newRulesApplyOn(group[0]?.bookDate))return group;
 return group.filter((r,i)=>group.some((other,j)=>i!==j&&elbCardsNeedDuplicateReview(r,other)));
}
function registerShift(row){
 const name=row.data.shiftName;
 if(row.book_type!=='vehicle')return shiftDisplayName(name);
 return shiftDisplayName(vehicleRegisterShift(row.data,row.book_no).name);
}
export function normalise(records){return records.filter(r=>operationalDate(r.data?.bookDate)).map(r=>({...r.data,location:siteDisplayName(r.data.location),door:r.data.door||r.data.rigNo,employeeName:r.data.employeeName||r.data.operatorName,shiftName:registerShift(r),id:r.id,book:r.book_no,kind:r.book_type,km:num(r.data.replacementKmr)??delta(r.data.openingKmr,r.data.closingKmr),hours:r.book_type==='dlb'?num(r.data.machineRunning):num(r.data.replacementHmr)??delta(r.data.openingHmr,r.data.closingHmr),remark:r.book_type==='equipment'?(String(r.data.remark??'').trim()?r.data.remark:r.data.statusReason):r.data.remark,tripsTotal:(r.book_type==='equipment'?num(r.data.fleetTrips):null)??num(r.data.completedTrips)??num(r.data.totalTrips)??(r.data.trips||[]).reduce((s,t)=>s+(num(t.completedTrips)??num(t.tripCount)??0),0)}));}
// LMV cards are read only for the LMV Logbook Register (owner, 24 Nov 2026: saved LMV cards showed in no report). Every
// other report keeps the VLB and ELB cards it always counted.
// Performers · Marks out of 100 keeps every kind of card its download carries. Today that download (parts=logbooks) carries
// VLB and ELB cards only, so drill (DLB) and LMV cards do not reach the report yet; the rules already take them when they do.
export const reportRecords=(id,rows)=>id==='marks'?rows:['lmv','dlb'].includes(id)?rows.filter(r=>r.kind===id):rows.filter(r=>!['lmv','dlb'].includes(r.kind));
export function filterRecords(rows,f){return rows.filter(r=>operationalDate(r.bookDate)&&(!f.from||r.bookDate>=f.from)&&(!f.to||r.bookDate<=f.to)&&(!f.site||sameSite(r.location,f.site))&&(!f.shift||sameShift(r.shiftName,f.shift))&&(!f.asset||String(r.assetId)===f.asset)&&(!f.employee||String(r.employeeId)===f.employee)&&(!f.workOrder||r.workOrderContract===f.workOrder));}
// The filters a report uses: Missing / Duplicate Logbooks ignores the employee and work-order filters.
export const effectiveOperationFilters=(id,filters)=>id==='missing'?{...filters,employee:'',workOrder:''}:filters;
// The choices of the site, shift, vehicle, driver and work-order filters, from the cards, scanned cards and masters read:
// each site once by its OC name and one Shift A, B, C (owner's correction note, 18 Nov 2026).
export function operationFilterOptions(all,{cards=[],assets=[],shifts=[]}={},filters={}){
 const optionRows=[...all,...cards.map(c=>c.draft?{...c.draft,shiftName:shiftDisplayName(c.draft.shiftName)}:{}),...assets.map(a=>({location:a.site,assetId:a.id,door:a.door})),...shifts.map(s=>({location:s.site,shiftId:s.id,shiftName:shiftDisplayName(s.name)}))];
 const atSite=optionRows.filter(r=>!filters.site||sameSite(r.location,filters.site));
 const options=(key,label)=>[...new Map(atSite.map(r=>[String(r[key]||''),r[label]||r[key]])).entries()].filter(([v])=>v).sort((a,b)=>String(a[1]).localeCompare(String(b[1])));
 return {site:siteChoices([...all.map(r=>r.location),...assets.map(a=>a.site)]).map(v=>[v,v]),shift:shiftChoices(atSite.map(r=>r.shiftName)).map(v=>[v,v]),asset:options('assetId','door'),employee:options('employeeId','employeeName'),workOrder:options('workOrderContract','workOrderContract')};
}
// Every person on a set of logbooks, once each. IDs and names are returned in the same order so the two columns pair up.
// An old ELB with a second operator holds two people on one card (owner, 8 Dec 2026: both names show).
const cardPeople=r=>{const second=secondOperatorOf(r);return second?[r,{caliberId:second.caliberId||second.id,employeeName:second.name}]:[r];};
function people(rows){const seen=new Map();for(const r of rows.flatMap(cardPeople)){const id=String(r.caliberId??'').trim(),name=String(r.employeeName??'').trim();if(!id&&!name)continue;const key=JSON.stringify([id,name]);if(!seen.has(key))seen.set(key,[id||'ID not recorded',name||'Name not recorded']);}const list=[...seen.values()];return [list.map(p=>p[0]).join(', '),list.map(p=>p[1]).join(', ')];}
function aggregate(rows,keys,withPeople=false){const groups=new Map();for(const r of rows){const values=keys.map(k=>r[k]||'Unassigned'),key=JSON.stringify(values);if(!groups.has(key))groups.set(key,{values,rows:[]});groups.get(key).rows.push(r);}return [...groups.values()].map(g=>{const hours=g.rows.map(r=>r.hours),scheduled=g.rows.map(r=>num(r.shiftHours));const h=hours.every(v=>v!==null)?hours.reduce((s,v)=>s+v,0):null;const sh=scheduled.every(v=>v!==null)?scheduled.reduce((s,v)=>s+v,0):null;return [...g.values,...(withPeople?people(g.rows):[]),g.rows.length,new Set(g.rows.map(r=>r.assetId)).size,g.rows.reduce((s,r)=>s+r.tripsTotal,0),round(g.rows.filter(r=>r.kind==='vehicle').reduce((s,r)=>s+(r.km||0),0)),round(h),sh,sh&&h!==null?round(h/sh*100):null];});}
function buildOperationReportData(id,rows,{assets=[],shifts=[],cards=[],filters={},monthly=false}={}){
 const common=['Date','Site','Book no.','Door no.','Caliber ID','Employee','Shift'];const base=r=>{const two=secondOperatorOf(r);return [r.bookDate,r.location,r.book,r.door,two?cardCaliberIdsLabel(r):r.caliberId,two?cardOperatorsLabel(r):r.employeeName,r.shiftName];};
 if(requirements[id])return {columns:['Required data','Status'],rows:[[requirements[id],'Source not connected']],note:'This report needs an additional data source. No quantities, rates or results have been estimated.'};
 if(id==='batch-status')return {columns:['Report','Where to run it'],rows:[['Batch Status & Turnaround','Reports → Operations → Batch Status & Turnaround. It reads batches and their history on the server, with its own date range.']],note:'This report runs on the server from batches; it is not built from the register below.'};
 if(id==='meter-continuity')return {columns:['Report','Where to run it'],rows:[['Meter Continuity Report','Reports → Trips & Productivity → Meter Continuity Report. It compares each tipper card with its previous card on the server, with its own date range and tolerance.']],note:'This report runs on the server from saved cards; it is not built from the register below.'};
 if(id==='vehicle'||id==='equipment'||id==='lmv'){const kmr=id!=='equipment';return {columns:[...common,'Work order',...(kmr?['Opening KMR','Closing KMR','KM']:[]),'Opening HMR','Closing HMR','Running hours','Trips','Remarks'],rows:rows.filter(r=>r.kind===id).map(r=>[...base(r),r.workOrderContract,...(kmr?[r.openingKmr,r.closingKmr,r.km]:[]),r.openingHmr,r.closingHmr,round(r.hours),r.tripsTotal,r.remark])};}
 if(id==='dlb')return {columns:[...common,'Work order','Drill card no.','Shift hours','Compressor opening','Compressor closing','Compressor running','Machine opening','Machine closing','Machine running','Drill work','Breakdown details'],rows:rows.filter(r=>r.kind==='dlb').map(r=>[...base(r),r.workOrderContract,r.drillCardNo,r.shiftHours,r.compressorOpening,r.compressorClosing,r.compressorRunning,r.machineOpening,r.machineClosing,r.machineRunning,(r.jobs||[]).map(job=>`${job.jobType}: ${job.holes??0} holes · ${job.holeLength??0} m/hole · ${job.totalMetrage??0} m`).join('; '),(r.breakdowns||[]).map(item=>[item.detail,item.startTime&&item.endTime?`${item.startTime}-${item.endTime}`:'',item.actionTaken].filter(Boolean).join(' · ')).join('; ')])};
 if(id==='timing'||id==='loading'){
  const trips=rows.filter(r=>r.kind==='vehicle').flatMap(r=>(r.trips||[]).map((t,i)=>({r,t,i})).filter(({t})=>!filters.loading||t.equipmentName===filters.loading));
  if(id==='loading'){const g=new Map();for(const {r,t} of trips){const key=JSON.stringify([r.location,t.equipmentName]);if(!g.has(key))g.set(key,{site:r.location,name:t.equipmentName,trips:0,vehicles:new Set()});const a=g.get(key);a.trips+=num(t.completedTrips)??num(t.tripCount)??0;a.vehicles.add(r.assetId);}return {columns:['Site','Loading equipment','Trips','Vehicles'],rows:[...g.values()].map(a=>[a.site,a.name,a.trips,a.vehicles.size])};}
  return {columns:[...common,'Tr.Sr.No','Loading equipment','Trips','Loading time','Unloading time','Elapsed minutes','Gap minutes'],rows:trips.map(({r,t,i})=>[...base(r),tripSerialNumber(t,i),t.equipmentName,t.tripCount,t.loadingTime,t.unloadingTime,r.timeMode==='without'?null:round(t.durationMinutes),i===0||r.timeMode==='without'?null:round(t.gapMinutes)]),note:'Elapsed times cover each recorded row. Rows may represent multiple trips; they are not individual trip cycle times. First-row gaps are unavailable.'};
 }
 if(id==='breakdown')return {columns:[...common,'Scheduled hours','Running hours','BD hours','Residual idle hours','Source / warning'],rows:rows.map(r=>[...base(r),r.shiftHours,round(r.hours),num(r.breakdownHours),r.hours===null?null:round(Number(r.shiftHours)-r.hours),r.breakdownHoursSource==='manual'?'Manual entry · Pulse unavailable':r.hoursWarning|| (num(r.breakdownHours)===null?'Breakdown unavailable':'Saved Pulse breakdown snapshot')]),note:'Residual idle = scheduled − running, and includes breakdown time. BD is the saved snapshot, not a live refresh; missing BD is unavailable.'};
 if(id==='meters'){
  const out=[],previous=new Map();for(const r of [...rows].sort((a,b)=>`${a.bookDate} ${a.masterShiftStart||''} ${a.id}`.localeCompare(`${b.bookDate} ${b.masterShiftStart||''} ${b.id}`))){const issues=[];if(r.hours===null)issues.push('Missing HMR');if(r.hours<0)issues.push('Closing HMR below opening');if(r.hours>Number(r.shiftHours))issues.push('HMR exceeds shift hours');if(r.kind==='vehicle'&&r.km===null)issues.push('Missing KMR');if(r.km<0)issues.push('Closing KMR below opening');if(r.km>250)issues.push('KMR exceeds 250 km');const p=previous.get(r.assetId);if(p&&num(p.closingHmr)!==num(r.openingHmr))issues.push('HMR discontinuity');if(p&&r.kind==='vehicle'&&num(p.closingKmr)!==num(r.openingKmr))issues.push('KMR discontinuity');if(issues.length)out.push([...base(r),issues.join('; ')]);previous.set(r.assetId,r);}return {columns:[...common,'Exception'],rows:out,note:'Continuity is checked within the selected range. KMR is limited to 250 km per shift.'};
 }
 if(id==='missing'){
  const out=[],groups=new Map();for(const r of rows){const key=JSON.stringify([r.bookDate,r.location,r.assetId,r.shiftId]);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(r);}for(const g of groups.values())if(g.length>1){const flagged=duplicateLogbooks(g);if(flagged.length)out.push([g[0].bookDate,g[0].location,g[0].door,g[0].shiftName,...people(flagged),'Duplicate',flagged.map(r=>r.book).join(', ')]);}
  // Every saved date, site, asset and shift is looked up in one set: searching all log books for each of them froze
  // the screen for minutes over 18 days (about 100,000 asset shifts against 67,000 log books).
  // Sites by their one identity, so a log book and a master written in two spellings of one site still meet.
  const seenKey=(day,site,asset,shift)=>[day,canonicalSiteName(site),String(asset),String(shift)].join('\u0001');
  const seen=new Set(rows.map(r=>seenKey(r.bookDate,r.location,r.assetId,r.shiftId)));
  const wanted=assets.filter(a=>(!filters.site||sameSite(a.site,filters.site))&&(!filters.asset||a.id===filters.asset));
  const shiftsAt=new Map();for(const s of shifts)if(!filters.shift||sameShift(s.name??s.shiftName,filters.shift)){const at=canonicalSiteName(s.site);if(!shiftsAt.has(at))shiftsAt.set(at,[]);shiftsAt.get(at).push(s);}
  if(filters.from&&filters.to)for(let d=new Date(filters.from+'T00:00:00Z');d<=new Date(filters.to+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+1)){const day=d.toISOString().slice(0,10);for(const a of wanted)for(const s of shiftsAt.get(canonicalSiteName(a.site))||[]){if(!seen.has(seenKey(day,a.site,a.id,s.id))&&!seen.has(seenKey(day,a.site,Number(a.id),Number(s.id))))out.push([day,siteDisplayName(a.site),a.door,s.name,'','','Potential missing','Verify operating roster']);}}
  return {columns:['Date','Site','Door no.','Shift','Caliber ID','Employee','Finding','Details'],rows:out,note:'A potential missing logbook has no card, so no employee can be shown for it. Potential missing assumes every current asset should report on every current site shift, including non-working days. Historical transfers and operating rosters are unavailable. Employee and work-order filters do not apply to this report.'};
 }
 if(id==='scans')return {columns:['Card ID','File','Date','Site','Caliber ID','Employee','Status','Saved book','Error'],rows:cards.filter(c=>filterRecords([{...c.draft,bookDate:c.draft?.bookDate||c.scanned_date}],filters).length).map(c=>[c.id,c.filename,c.draft?.bookDate||c.scanned_date,c.draft?.location,c.draft?.caliberId,c.draft?.employeeName,c.status,c.book_no,c.error]),note:'Includes pending, approved, posted, rejected and failed cards. Cards without a book date use the scan date (India time). Employee, shift, asset and site filters exclude cards whose corresponding fields are unreadable.'};
 const keys=id==='daily'?['bookDate','location','shiftName']:id==='vehicle-trips'?['door','location']:id==='employee'?['employeeName','caliberId','location']:id==='shift'?['location','shiftName']:id==='site'?['location','workOrderContract']:id==='trends'?['period','location']:['door','location','kind'];
 const labels={bookDate:'Date',location:'Site',shiftName:'Shift',door:'Door no.',employeeName:'Employee',caliberId:'Caliber ID',workOrderContract:'Work order',period:monthly?'Month':'Date',kind:'Asset type'};
 const source=id==='vehicle-trips'?rows.filter(r=>r.kind==='vehicle'):id==='trends'?rows.map(r=>({...r,period:monthly?r.bookDate.slice(0,7):r.bookDate})):rows;
 const perAsset=keys[0]==='door';
 return {columns:[...keys.map(k=>labels[k]),...(perAsset?['Caliber ID','Employee']:[]),'Logbooks','Assets','Trips','KM','Running hours','Scheduled hours','Utilisation %'],rows:aggregate(source,keys,perAsset),note:'Utilisation = recorded running hours ÷ scheduled hours of recorded logbooks. Duplicate entries can inflate totals; missing logbooks are not counted as zero.'};
}
export function reportCsv(columns,rows){const escape=v=>'"'+String(v??'').replace(/^[=+@\-\t\r]/,"'$&").replaceAll('"','""')+'"';return '\uFEFF'+[columns,...rows].map(row=>row.map(escape).join(',')).join('\r\n');}



