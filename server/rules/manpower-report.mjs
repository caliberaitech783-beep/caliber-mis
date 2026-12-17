import {secondOperatorNote} from '../../shared/one-elb-card-per-person.mjs';
import {siteChoices} from '../../shared/report-filter-options.mjs';
import {canonicalSiteName as siteNameKey} from '../../shared/site-location.mjs';
import {equipmentDoorNumber} from '../../shared/equipment-door.mjs';
import {employeeIdentity,employeeReferenceKeys,matchesSamePerson,personKey,samePersonVariants,suggestedCaliberId} from '../../shared/employee-identity.mjs';
import {bookShiftCode,selectedMasterShift} from '../../shared/trip-card-rules.mjs';
import {operationalDate,OPERATIONAL_START} from '../../shared/operational-start.mjs';
import {equipmentGroupName} from '../../shared/equipment-group.mjs';
import {isDummyEmployeeId} from '../../shared/dummy-employee-ids.mjs';
import {employeeNumber} from '../../shared/hr-employee-master.mjs';
import {cardDutyShift,TWELVE_HOUR_CODES,twelveHourCard} from '../../shared/duty-shift.mjs';
import {isAwayEntry,awayPresence} from '../../shared/vtc-training.mjs';
import {hrAbsences,dutyToken,absentNote,isHrPresentEntry} from '../../shared/hr-attendance-change.mjs';
import {isOtherStaff,OTHER_STAFF_CATEGORY} from '../../shared/caliber-id-check.mjs';
import {batchStage} from './vlb-two-stage.mjs';
import {sheetWeekScope} from './site-sheet-week.mjs';
import {fleetAssetKind,assetIdentity} from './fleet-reconciliation.mjs';

const text=v=>String(v??'').trim();
// A report asks for the same few site spellings tens of thousands of times; each is worked out once.
const siteKeys=new Map();
const canonicalSiteName=value=>{const name=String(value??'');let found=siteKeys.get(name);if(found===undefined){found=siteNameKey(name);if(siteKeys.size>5000)siteKeys.clear();siteKeys.set(name,found);}return found;};
const key=v=>text(v).toUpperCase().replace(/[\s/-]/g,'');
const unique=values=>[...new Set(values.filter(v=>v!==''&&v!=null))];
const round=n=>Math.round(n*1000)/1000;
const number=v=>v==null||text(v)===''||!Number.isFinite(Number(v))?null:Number(v);
const sum=values=>values.length&&values.every(v=>v!==null)?round(values.reduce((a,b)=>a+b,0)):null;
const group=(rows,identity)=>{const out=new Map();for(const row of rows){const k=identity(row);if(!out.has(k))out.set(k,[]);out.get(k).push(row);}return [...out.values()];};
export const nextReportDate=(date,days=1)=>new Date(Date.parse(date+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);
export function manpowerFilters(query={}){
 const {from,to}=query;
 if(!operationalDate(from)||!operationalDate(to)||to<from||Date.parse(to)-Date.parse(from)>30*86400000)throw Object.assign(new Error('Choose dates on or after 1 November 2026, covering at most 31 days.'),{status:400});
 const result={from,to};for(const name of ['site','shift','batch','employee','asset']){if(query[name]!=null&&(typeof query[name]!=='string'||query[name].length>200))throw Object.assign(new Error('Invalid report filter.'),{status:400});result[name]=text(query[name]);}
 return {...result,contextFrom:from===OPERATIONAL_START?from:nextReportDate(from,-1),contextTo:nextReportDate(to)};
}
// A Shift Master time as HH:MM:SS, or null when it cannot be read.
const shiftClock=value=>{const m=text(value).match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);return m&&+m[1]<24&&+m[2]<60&&+(m[3]||0)<60?`${m[1].padStart(2,'0')}:${m[2]}:${m[3]||'00'}`:null;};
const istToday=now=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));
// The clock a build of these dates reads (Stage 2 of "every report ready at 4 a.m.", 4 Dec 2026). A build looks at the
// clock in one place (attendanceShifts below): a shift with no batch is "not_due" until its Shift Master window ends and
// "none" after, and a site with no window turns "none" once its date is before today. So a piece built for a date may be
// used again only while, for that date, the date is still (or still not) before today and the same Shift Master ends
// have passed. Every Shift Master time pair counts, whichever site or shift a build picks, so the mark may move more often
// than the build would, never less. Two or more days back nothing moves any more. One [date, before today, ends passed]
// per date asked, in that order.
export function clockMark(shifts,dates,now=Date.now()){
 const today=istToday(now),pairs=new Map();
 for(const shift of shifts||[]){const a=shiftClock(shift.startTime||shift.start),b=shiftClock(shift.endTime||shift.end);if(a&&b&&a!==b)pairs.set(a+'|'+b,[a,b]);}
 return dates.map(date=>[date,date<today,[...pairs.values()].filter(([a,b])=>Date.parse(`${b<a?nextReportDate(date):date}T${b}+05:30`)<=now).length]);
}
function shiftWindow(shifts,site,date,code){
 const shift=selectedMasterShift(shifts,site,code,date);if(!shift)return null;
 const clock=shiftClock;
 const a=clock(shift.startTime||shift.start),b=clock(shift.endTime||shift.end);if(!a||!b||a===b)return null;
 const start=Date.parse(`${date}T${a}+05:30`),end=Date.parse(`${b<a?nextReportDate(date):date}T${b}+05:30`);
 return {start,end,hours:(end-start)/3600000,startLabel:`${date} ${a.slice(0,5)}`,endLabel:`${b<a?nextReportDate(date):date} ${b.slice(0,5)}`};
}
// The window a card was saved with (its shift start and hours), for a Day / Night duty at a site whose Shift Master lists
// no Day or Night entry. Until 2 Dec 2026 the pattern read /^(d{1,2}):(d{2})/ (no backslashes), which matched no time,
// so every such duty had no window: no hours in the MIS-HR OT report and no overlap check in the Final Attendance Roster.
function savedWindow(date,start,hours){
 const m=text(start).match(/^(\d{1,2}):(\d{2})/),h=Number(hours);if(!m||+m[1]>23||+m[2]>59||!(h>0&&h<=24))return null;
 const begin=Date.parse(`${date}T${m[1].padStart(2,'0')}:${m[2]}:00+05:30`),end=begin+h*3600000;
 const label=at=>new Date(at+19800000).toISOString().slice(0,16).replace('T',' ');
 return {start:begin,end,hours:h,startLabel:label(begin),endLabel:label(end)};
}
// Which person a card names. Employee Master is the authority (owner, 23 Nov 2026), so when the card's person is in
// Employee Master, only Employee Master decides whether the ID is ambiguous: a line in the ERP, C-Dir or Users list that
// writes the same ID another way no longer keeps the card out of attendance. An Employee Code beside an explicit
// Employee ID is not an ID either (as in employeeReferenceKeys): on 24 Nov 2026 the Lalpeth line "CMPLCMPL9040" with
// Employee Code CMPL9040 kept every card of CMPL9040 at Majri out, and 268 cards of 154 people were out on 1-2 Nov.
// CMPL9040 and CMLL9040 are one person (personKey): HR Pulse's line and an ERP or login line of the same person are
// not two people. sourceMaster: the list a record comes from (reportMasters); a record without it counts as Employee Master.
export const EMPLOYEE_MASTER='Employee master';
const inEmployeeMaster=record=>!record?.sourceMaster||record.sourceMaster===EMPLOYEE_MASTER;
export function identityIndex(employees){
 const byId=new Map(),everywhere={aliases:new Map(),mappings:new Map()},master={aliases:new Map(),mappings:new Map()},masterByIdentity=new Map();
 const add=(map,token,value)=>{if(!map.has(token))map.set(token,new Set());if(value)map.get(token).add(value);};
 for(const e of employees){const identity=employeeIdentity(e),employeeId=text(identity.employeeId||e.empId||e.employeeCode),caliberCode=text(identity.caliberCode),identityKey=key(suggestedCaliberId(employeeId)||employeeId||personKey(caliberCode)||caliberCode);
  const person={id:String(e.id),employeeId,caliberCode,name:text(e.name||e.employee||e.login),designation:text(e.currentDesignationName||e.designationName||e.designation),identityKey,source:e};byId.set(String(e.id),person);
  const lists=inEmployeeMaster(e)?[everywhere,master]:[everywhere];
  if(inEmployeeMaster(e)&&identityKey&&!masterByIdentity.has(identityKey)&&person.name)masterByIdentity.set(identityKey,person);
  for(const list of lists){
   add(list.mappings,identityKey,caliberCode&&key(personKey(caliberCode)||caliberCode));
   for(const token of unique([employeeId,caliberCode,e.empId].map(key)))if(token)add(list.aliases,token,identityKey);
  }
 }
 // Every master record under each written form of its Employee ID, built once: a card whose saved ID does not name a
 // master record is looked up here instead of being compared with every employee (cards x employees on a month).
 const byReference=new Map(),position=new Map();
 for(const p of byId.values()){position.set(p,position.size);for(const token of unique(employeeReferenceKeys(p.source))){if(!byReference.has(token))byReference.set(token,[]);byReference.get(token).push(p);}}
 return data=>{
  let person=byId.get(String(data.employeeId));
  if(!person&&data.caliberId){const matches=unique(samePersonVariants(data.caliberId).flatMap(v=>byReference.get(v)||[])).sort((a,b)=>position.get(a)-position.get(b));if(unique(matches.map(p=>p.identityKey)).length===1)person=matches[0];}
  if(!person?.identityKey||!person.name)return {error:'Employee ID is missing or cannot be resolved to an employee master.'};
  if(data.caliberId&&!matchesSamePerson(person.source,data.caliberId))return {error:'Saved Employee ID conflicts with the linked employee master.'};
  // A card linked to the ERP, C-Dir or Users line of a person counts as that person's Employee Master line.
  const own=inEmployeeMaster(person.source)?person:masterByIdentity.get(person.identityKey)||person;
  const {aliases,mappings}=inEmployeeMaster(own.source)?master:everywhere;
  if(mappings.get(own.identityKey)?.size>1||[own.employeeId,own.caliberCode].some(token=>(aliases.get(key(token))?.size||0)>1))return {error:'Employee / Caliber ID mapping is ambiguous.'};
  return own;
 };
}
const meter=(data,kind)=>{const a=number(data['opening'+kind]),b=number(data['closing'+kind]);return a!==null&&b!==null&&a>=0&&b>=a?round(b-a):null;};
// The three log books a duty can be saved in, in the order they are shown.
// DLB (Drill Log Book) is a fourth log book of OT & Multiple Duties (owner, 17 Dec 2026: Drill OT did not show in the OT
// report and no Drill choice sat beside VLB, ELB and LMV). The attendance reads held DLB cards already.
export const LOG_BOOKS=[['vehicle','VLB'],['equipment','ELB'],['lmv','LMV'],['dlb','DLB']];
const logBookCode=kind=>LOG_BOOKS.find(([id])=>id===kind)?.[1]||'ELB';
// Site Sheet vs Trip Card and Trip Card vs Bio-punch (owner, 24 Nov 2026): how a duty came into Pulse-II. A card read from
// a scan carries its scan card id, a card typed in by hand has none, and a duty with no card is a zero-trip entry.
export const cardSource=cards=>{
 if(!cards.length)return 'zero-trip';
 const scanned=cards.some(c=>c.data?.scanCardId),manual=cards.some(c=>!c.data?.scanCardId);
 return scanned&&manual?'scanned+manual':scanned?'scanned':'manual';
};
// Two sites (owner, 28 Nov 2026): dark yellow is back-to-back duties at two different sites, light yellow Shift A and Shift C
// of one day at two sites. They are shown in OT & Multiple Duties but are not OT for HR: never counted as OT, and the HR
// feed is built without them (buildOt twoSites:false), so HR Pulse receives what it received before.
export const OT_FLAGS=['red','orange','review'],TWO_SITE_FLAGS=['yellow','lightyellow'];
export const isOtFlag=flag=>OT_FLAGS.includes(flag);
const flagTally=events=>Object.fromEntries(['red','orange','yellow','lightyellow','review'].map(severity=>[severity,events.filter(e=>e.severity===severity).length]));
const activeShiftRow=s=>!s.sourceMissing&&text(s.status).toLowerCase()!=='inactive';
// The shifts a site runs on a date by the Shift Master; Shift 1 to 3 when the master holds none for it.
const masterShiftCodes=(shifts,siteKey,date)=>{const codes=unique(shifts.filter(s=>activeShiftRow(s)&&canonicalSiteName(s.site||s.siteName)===siteKey&&(!s.effectiveFrom||s.effectiveFrom<=date)&&(!s.effectiveTo||date<=s.effectiveTo)).map(s=>bookShiftCode(s.shiftCode)||bookShiftCode(s.shiftName||s.name||s.shift)));return codes.length?codes:['S1','S2','S3'];};
// Locked days only (owner, 16 Nov 2026): a site's day counts only when every batch it holds that day is fully closed (VLB,
// LMV and ELB locked) and those locked shifts make up the whole day. One open or reopened batch, or a shift of the day that
// was never created, keeps the whole site-day out, so no figure is ever shown from a day that can still change.
// "The whole day" is any of: Shift 1, 2 and 3; Day and Night shift; every shift the Shift Master lists for the site; or
// locked shifts whose Shift Master times cover at least 23½ hours. (Jayant and Dudhichua East list Day and Night shift
// beside Shift 1 to 3 but run only Shift 1 to 3: three locked shifts are their whole day; 16 Nov 2026, live check.)
// Returns "siteKey|date" keys.
const FULL_DAY_PATTERNS=[['S1','S2','S3'],['D','N']];
const FULL_DAY_MS=23.5*3600000;
function coveredMs(shifts,site,date,codes){
 const spans=codes.map(code=>shiftWindow(shifts,site,date,code)).filter(Boolean).map(w=>[w.start,w.end]).sort((a,b)=>a[0]-b[0]);
 let total=0,cur=null;
 for(const [s,e] of spans){if(!cur||s>cur[1]){if(cur)total+=cur[1]-cur[0];cur=[s,e];}else cur[1]=Math.max(cur[1],e);}
 return cur?total+cur[1]-cur[0]:0;
}
export function lockedSiteDays(shifts,batches){
 const bySiteDay=new Map();
 for(const b of batches){const siteKey=canonicalSiteName(b.site),date=b.report_date;if(!siteKey||!date)continue;const k=siteKey+'|'+date;if(!bySiteDay.has(k))bySiteDay.set(k,{siteKey,date,site:b.site,list:[]});bySiteDay.get(k).list.push(b);}
 const locked=new Set();
 for(const [k,{siteKey,date,site,list}] of bySiteDay){
  if(list.some(b=>!b.closed_at))continue;
  const held=new Set(list.map(b=>bookShiftCode(b.shift)||text(b.shift)));
  const whole=FULL_DAY_PATTERNS.some(p=>p.every(code=>held.has(code)))||masterShiftCodes(shifts,siteKey,date).every(code=>held.has(code))||coveredMs(shifts,site,date,[...held])>=FULL_DAY_MS;
  if(whole)locked.add(k);
 }
 return locked;
}
const sourceLabel=r=>r.batchNames.join('; ')||`Saved ${logBookCode(r.kind)} (no site batch)`;
// Shift Attendance Equipment Wise names a duty after the machine's group in the Equipment master.
// Spelling differences ("Water Tanker" / "WATER TANKER") become one name; the master is never rewritten.
const NO_EQUIPMENT_ASSIGNED='No equipment assigned';
const equipmentName=equipmentGroupName;
const makeModelName=s=>[/^Unresolved /.test(s.make)?'Make not named':text(s.make),/^Unresolved /.test(s.model)?'':text(s.model)].filter(Boolean).join(' ');
const assetClass=asset=>{
 const out={group:'Unresolved group',make:'Unresolved make',model:'Unresolved model'};if(!asset)return out;
 for(const [field,value] of Object.entries({group:asset.group||asset.equipmentGroup||asset.itemName,make:asset.makeName||asset.make,model:asset.modelName||asset.model||asset.modelNo}))if(text(value))out[field]=field!=='group'&&/^\d+$/.test(text(value))?`Unresolved ${field} code ${value}`:text(value);
 return out;
};
const shortDate=date=>`${date.slice(8,10)}-${date.slice(5,7)}-${date.slice(2,4)}`;
// Strongest first: a duty that is red or orange at its site keeps that colour when it is also part of a two-site case.
const FLAG_RANK={red:0,orange:1,yellow:2,lightyellow:3,review:4};
const rowMatches=(r,f,{dates=true}={})=>(!dates||r.date>=f.from&&r.date<=f.to)&&(!f.site||canonicalSiteName(r.site)===canonicalSiteName(f.site))&&(!f.shift||r.shift===f.shift)&&(!f.batch||r.batchIds.includes(f.batch))&&(!f.employee||r.employeeKey===f.employee)&&(!f.asset||r.assetKey===f.asset);

// parts 'attendance' builds only what the attendance register shows (duty lines, presence, batches, sites, review items);
// the tables of the other Manpower views come back empty. parts 'ot' is the same build with the filter lists kept.
// punched: who punched the biometric machine ("number|siteKey|date", "number||date" for a punch with no site;
// server/services/attendance-punches.mjs). Owner, 24 Nov 2026 ("Card + punch"): a card whose driver cannot be matched to
// one Employee Master person counts for its Caliber ID when that ID punched that day at that site. Nobody is counted
// without a card, and a card that matches is counted as before.
// dayOptions: also give the filter lists date by date (optionsByDate), for the OT read kept by date (manpower-week.mjs).
// identity: the index that names a card's person (identityIndex). A kept week of the register is built with one that notes
// what it was asked (server/rules/attendance-week-people.mjs); the Employee master is read through it and nowhere else.
// sheet: {site, numbers} of a Site Sheet vs Trip Card check (shared/site-sheet-cut.mjs), with parts 'attendance' only. The
// week is then built for that check alone (server/rules/site-sheet-week.mjs): every card is read as before, and the
// duties, the OT colours and the presence are worked out only for the people and cards the check can show a line of. It
// hands back those duty lines, presence lines and review items, each as the build of every site gives it, and no other table.
export function buildManpowerReport({records=[],attendance=[],assets=[],employees=[],shifts=[],batches=[],filters,now=Date.now(),parts='all',lockedOnly=false,punched=[],hrChanges=[],dayOptions=false,identity=identityIndex,sheet=null}){
 const punchedSet=new Set(punched);
 // Said in other words than the error itself: a card counted by its punch is not one that attendance leaves out.
 const PUNCH_RESCUE_WHY=error=>/ambiguous/.test(error)?'two lines hold this ID':/conflicts/.test(error)?'its Employee ID and Caliber ID name different people':'its ID is not in Employee Master';
 const punchedPerson=(d,site,date)=>{
  const number=employeeNumber(d.caliberId);if(!number)return null;
  if(!punchedSet.has(number+'|'+canonicalSiteName(site)+'|'+date)&&!punchedSet.has(number+'||'+date))return null;
  const written=key(d.caliberId),identityKey=key(suggestedCaliberId(written))||written;
  return {employeeId:written,employeeName:text(d.employeeName),caliberCode:written,designation:'',employeeKey:identityKey};
 };
 const lockedDays=lockedOnly?lockedSiteDays(shifts,batches):null,dayLocked=(site,date)=>!lockedDays||lockedDays.has(canonicalSiteName(site)+'|'+date);
 const hr=parts==='hr-attendance',full=!hr&&parts!=='attendance'&&parts!=='ot',listOptions=full||parts==='ot',f=manpowerFilters(filters),exceptions=[],rows=[],resolveEmployee=identity(employees),assetMap=new Map(assets.map(a=>[String(a.id),a]));
 const addIssue=(r,reason)=>{r.issues.push(reason);exceptions.push({id:`${r.id}:${r.issues.length}`,date:r.date,site:r.site,shift:r.shift,door:r.door,employeeId:r.employeeId||r.savedEmployeeId,employeeName:r.employeeName,book:r.book,batches:sourceLabel(r),reason,record:r});};
 const assetDoors=new Map();
 for(const asset of assets){const door=key(asset.door||asset.doorNo||equipmentDoorNumber(asset)),site=canonicalSiteName(asset.currentLocation||asset.site||asset.location);if(!door||!site)continue;const identity=site+'|'+door;if(!assetDoors.has(identity))assetDoors.set(identity,new Set());assetDoors.get(identity).add(String(asset.id));}
 const seenIds=new Set();
 for(const record of records){
  const raw=record.data||{},d=record.book_type==='dlb'?{...raw,manualShift:raw.shiftPeriod,door:raw.rigNo,employeeName:raw.operatorName,openingHmr:raw.machineOpening,closingHmr:raw.machineClosing}:raw,date=record.book_date||d.bookDate,site=record.site||d.location;
  if(record.deleted_at||!operationalDate(date)||date<f.contextFrom||date>f.contextTo||!dayLocked(site,date))continue;
  const r={id:String(record.id),book:record.book_no,date,site,kind:record.book_type,shift:bookShiftCode(d.bookShiftCode||d.cardShift||d.shiftName),door:text(d.door),savedEmployeeId:text(d.caliberId),employeeId:'',employeeName:text(d.employeeName),employeeKey:'',caliberCode:'',designation:'',assetKey:'',category:'Unresolved category',group:'Unresolved group',make:'Unresolved make',model:'Unresolved model',batchIds:(record.batches||[]).map(b=>String(b.id)),batchNames:(record.batches||[]).map(b=>b.name),batchStatus:unique((record.batches||[]).map(b=>b.closed_at?'Closed':'Open')).join('; '),issues:[],data:d,performanceValid:true,eligible:true};
  if(!r.batchIds.length&&d.scanBatchId){r.batchIds=[String(d.scanBatchId)];r.batchNames=[record.scan_batch_name||String(d.scanBatchId)];r.batchStatus='Saved scan';}
  if(seenIds.has(r.id)){addIssue(r,'Repeated saved record omitted from totals.');continue;}seenIds.add(r.id);
  if(date!==d.bookDate||canonicalSiteName(site)!==canonicalSiteName(d.location)){r.eligible=false;addIssue(r,'Saved date/site metadata conflicts with the logbook; excluded from totals.');}
  const person=resolveEmployee(d),byPunch=person.error?punchedPerson(d,site,date):null;
  if(byPunch){Object.assign(r,byPunch);addIssue(r,'Counted by bio-punch: '+byPunch.employeeId+' punched on this date at this site, but the card\u2019s driver is not one Employee Master person ('+PUNCH_RESCUE_WHY(person.error)+'). Correct the card on Caliber ID Re-check.');}
  else if(person.error)addIssue(r,person.error);else Object.assign(r,{employeeId:person.employeeId,employeeName:person.name,caliberCode:person.caliberCode,designation:person.designation,employeeKey:person.identityKey});
  const asset=assetMap.get(String(record.asset_id||d.assetId));
  if(asset)r.fleetKey=assetIdentity(asset);
  if(!asset)addIssue(r,'Equipment master match is missing.');
  else{
   const door=text(asset.door||asset.doorNo||equipmentDoorNumber(asset));r.door=r.door||door;
   if(!door)addIssue(r,'Door / equipment identity is missing.');
   else if((assetDoors.get(canonicalSiteName(site)+'|'+key(door))?.size||0)>1)addIssue(r,'Door identity matches multiple equipment master records; asset count requires review.');
   else r.assetKey=canonicalSiteName(site)+'|'+key(door);
   for(const [field,value] of Object.entries({category:asset.category||asset.equipmentCategory,group:asset.group||asset.equipmentGroup||asset.itemName,make:asset.makeName||asset.make,model:asset.modelName||asset.model||asset.modelNo})){
    if(!text(value)){addIssue(r,`${field[0].toUpperCase()+field.slice(1)} is missing in Equipment master.`);continue;}
    r[field]=/^\d+$/.test(text(value))&&['make','model'].includes(field)?`Unresolved ${field} code ${value}`:text(value);
    if(r[field].startsWith('Unresolved '))addIssue(r,`${field[0].toUpperCase()+field.slice(1)} code ${value} has no name mapping.`);
   }
  }
  const savedShift=shifts.find(s=>String(s.id)===String(d.shiftId));
  // The duty's shift (shared/duty-shift.mjs): a Day / Night (12-hour) choice on a scanned or manual card wins over the
  // batch's 8-hour label, so the card counts for attendance.
  const dutyShift=cardDutyShift(d,savedShift);
  if(dutyShift.conflict){r.shift='';r.eligible=false;addIssue(r,'Saved shift labels conflict; excluded from duty totals.');}else r.shift=dutyShift.code;
  r.schedule=shiftWindow(shifts,site,date,r.shift)||(TWELVE_HOUR_CODES.includes(r.shift)?savedWindow(date,d.masterShiftStart,d.shiftHours):null);
  // A 12 Hrs VLB or ELB card under Shift A / B / C, duty date from 1 Dec 2026, is a 12-hour duty for the OT rules (owner,
  // 2 Dec 2026; shared/duty-shift.mjs), unless the shift is itself that long. Its window stays the Shift Master's: HR Pulse
  // reads two different times in one shift as a Shift Master conflict. Its HMR hours are checked against 12, not 8.
  r.twelve=twelveHourCard({kind:r.kind,bookDate:date,shift:r.shift,shiftHours:d.shiftHours})&&!(r.schedule&&r.schedule.hours>=12);
  if(!r.schedule)addIssue(r,'Effective site shift schedule is missing or ambiguous; timing requires review.');
  else if(d.masterShiftStart&&text(d.masterShiftStart).slice(0,5)!==r.schedule.startLabel.slice(-5))addIssue(r,'Saved shift start differs from the effective Shift Master; timing requires review.');
  r.hours=meter(d,'Hmr');r.km=r.kind==='vehicle'?meter(d,'Kmr'):null;r.trips=r.kind==='vehicle'?number(d.completedTrips??d.totalTrips):null;
  // HMR is optional on an LMV card, so a blank one is not a review item; its hours simply stay unavailable.
  const blankLmvHmr=r.kind==='lmv'&&number(d.openingHmr)===null&&number(d.closingHmr)===null;
  // Worked past the shift (owner, 17 Dec 2026, Jayant OB: Shift A is 7 hours, the meter showed 8 h with 10 trips, and the
  // card was left out, so the next shift gave no OT: "if any driver works for more than his duty hrs dont make it
  // deactive or make his shift count"). Hours above the shift's own hours count, with their trips. Only more than 12 h on
  // one card (no duty is longer, and saving a card refuses it) or a meter that cannot be read leaves the card out.
  if(r.hours===null||r.schedule&&r.hours>Math.max(12,r.schedule.hours)){r.performanceValid=false;if(!blankLmvHmr)addIssue(r,'Invalid or excessive HMR hours; performance totals unavailable.');}
  if(r.kind==='vehicle'&&(r.km===null||r.trips===null||r.trips<0)){r.performanceValid=false;addIssue(r,'Missing or invalid kilometre / completed-trip values; performance totals unavailable.');}
  rows.push(r);
 }
 // One display name per site: the first properly written one (Shift Master, then batches, then cards).
 // A lower-case stored key such as "jayant ob" is shown only when no better spelling exists.
 const activeShift=s=>!s.sourceMissing&&text(s.status).toLowerCase()!=='inactive',sitesByKey=new Map();
 for(const r of [...shifts.filter(activeShift),...batches,...rows]){const name=text(r.site||r.siteName),siteKey=canonicalSiteName(name),held=sitesByKey.get(siteKey);if(siteKey&&(!held||held===held.toLowerCase()&&name!==name.toLowerCase()))sitesByKey.set(siteKey,name);}
 const siteName=value=>sitesByKey.get(canonicalSiteName(value))||value;
 for(const r of rows)r.site=siteName(r.site);
 // A second image or card number is not a second duty. Identical measurements
 // are conservative duplicate candidates; conflicting overlaps require review.
 const deduped=[],fingerprints=new Map(),scanIds=new Map();
 for(const r of rows){const d=r.data,fingerprint=JSON.stringify([canonicalSiteName(r.site),r.date,r.shift,r.assetKey||d.assetId,r.employeeKey||d.employeeId,number(d.openingHmr),number(d.closingHmr),number(d.openingKmr),number(d.closingKmr),r.trips,(d.trips||[]).map(t=>[text(t.equipmentId||t.equipmentName),number(t.tripCount),text(t.loadingTime),text(t.unloadingTime)])]);
  const prior=(d.scanCardId&&scanIds.get(String(d.scanCardId)))||fingerprints.get(fingerprint);
  if(prior){addIssue(r,'Possible repeated scan/card omitted from totals; compare the source cards.');if(d.scanCardId&&fingerprint!==prior.fingerprint){prior.performanceValid=false;addIssue(prior,'Conflicting saved copies of the same scan; performance totals unavailable.');}continue;}
  r.fingerprint=fingerprint;fingerprints.set(fingerprint,r);if(d.scanCardId)scanIds.set(String(d.scanCardId),r);deduped.push(r);
 }
 // hrChanges: the live "absent" changes HR Pulse made with an OTP (shared/hr-attendance-change.mjs; owner, 27 Nov 2026).
 // The card stays with its trips and hours and still counts for machines, performance and OT; only the attendance of that
 // person, site, date and shift is not counted, and the card says so as a review item. hrApplied: the changes that met a duty.
 const absences=hrAbsences(hrChanges),hrAbsent=r=>absences.size&&r.employeeKey&&r.shift?absences.get(dutyToken(r)):undefined,hrApplied=new Map();
 const noteAbsent=(r,change)=>hrApplied.set(change.id,{id:String(change.id),mark:'absent',date:r.date,site:r.site,siteKey:canonicalSiteName(r.site),shift:r.shift,employeeKey:r.employeeKey,employeeId:r.employeeId,employeeName:r.employeeName,by:text(change.by),reason:text(change.reason),at:text(change.at)});
 const attendanceOnly=parts==='hr-attendance'||parts==='attendance';
 for(const r of deduped){const change=hrAbsent(r);if(!change)continue;r.hrAbsent=change;noteAbsent(r,change);addIssue(r,absentNote(change));}
 // A Driver Trainer or a Lathe Operator is normal staff (isOtherStaff; owner, 28 Nov 2026): the card stands for machines,
 // performance and OT, but the person's attendance is not trip card attendance, so the register and the HR feed leave it out.
 for(const r of deduped)if(r.employeeKey&&isOtherStaff(r.designation)){r.otherStaff=true;addIssue(r,`Attendance not counted: ${r.designation} is ${OTHER_STAFF_CATEGORY.toLowerCase()}, not trip card attendance.`);}
 // The cards whose HMR is compared with each other: one machine in one shift of one date at one site.
 const sameAssetKey=r=>JSON.stringify([r.date,canonicalSiteName(r.site),r.shift,r.assetKey]);
 // A week for one sheet's site (see sheet above): from here on only the cards and entries its check can show a line of.
 // The second operator and the entry's person are asked for here more widely than the lines below count them (a person
 // more is taken whole, which changes no line); they must never be asked for more narrowly.
 let scope=null;
 if(sheet&&parts==='attendance'){
  const personOf=data=>{const person=resolveEmployee(data);return person.error?null:person;};
  scope=sheetWeekScope({sheet,rows:deduped,entries:attendance,groupOf:r=>r.assetKey&&r.shift?sameAssetKey(r):'',
   secondOf:r=>{const split=r.data.operatorSplit;return split?.secondOperatorId?personOf({employeeId:split.secondOperatorId,caliberId:split.secondOperatorCaliberId}):null;},
   entryPerson:entry=>personOf({employeeId:entry.employee_id})});
  let held=0;for(const r of deduped)if(scope.row(r))deduped[held++]=r;deduped.length=held;
  attendance=attendance.filter(scope.entry);
 }
 for(const sameAsset of group(deduped.filter(r=>r.assetKey&&r.shift),sameAssetKey)){
  for(let i=0;i<sameAsset.length;i++)for(let j=i+1;j<sameAsset.length;j++){const a=sameAsset[i],b=sameAsset[j];if(a.hours>0&&b.hours>0&&Math.max(Number(a.data.openingHmr),Number(b.data.openingHmr))<Math.min(Number(a.data.closingHmr),Number(b.data.closingHmr))){for(const r of [a,b])if(r.performanceValid){r.performanceValid=false;addIssue(r,'Overlapping HMR intervals on this asset/shift; performance totals unavailable.');}}}
 }
 // One driver on two or three machines in one shift (owner, 12 Dec 2026, Majri OC CMLL6429 on 14 Nov: three Shift A cards
 // with 4, 2 and 3 trips read as a duty of 0 trips and 0 hours, so the roster gave no OT). The performance totals of a duty
 // stay unavailable when one of its cards fails a check; whether the duty shows work is taken from its cards that passed.
 const workOf=(cards,field)=>{const values=cards.filter(c=>c.performanceValid&&c[field]!==null).map(c=>c[field]);return values.length?sum(values):null;};
 const dutiesOf=(saved,review)=>group(saved.filter(r=>r.eligible&&r.employeeKey&&r.shift),r=>JSON.stringify([r.employeeKey,canonicalSiteName(r.site),r.date,r.shift])).map(cards=>{
  const r=cards[0],hours=sum(cards.map(c=>c.performanceValid?c.hours:null)),twelve=cards.some(c=>c.twelve);
  const issue=hours!==null&&r.schedule&&hours>Math.max(12,r.schedule.hours);// past the shift counts (17 Dec 2026, above)
  if(issue&&review&&!dummyDuty(r))for(const card of cards)addIssue(card,'Combined card HMR exceeds this duty’s scheduled hours; review assignments.');
  return {key:JSON.stringify([r.employeeKey,canonicalSiteName(r.site),r.date,r.shift]),date:r.date,site:r.site,shift:r.shift,employeeKey:r.employeeKey,employeeId:r.employeeId,caliberCode:r.caliberCode,designation:r.designation,employeeName:r.employeeName,schedule:cards.some(c=>c.issues.some(s=>/shift start differs/.test(s)))?null:r.schedule,twelve,cards,hours:issue?null:hours,workHours:workOf(cards,'hours'),workTrips:workOf(cards.filter(c=>c.kind==='vehicle'),'trips'),trips:sum(cards.filter(c=>c.kind==='vehicle').map(c=>c.performanceValid?c.trips:null)),km:sum(cards.filter(c=>c.kind==='vehicle').map(c=>c.performanceValid?c.km:null))};
 });
 // OT reads all four log books (DLB with them for OT reads, as the attendance reads do). The manpower, performance and attendance tables stay VLB and ELB only.
 const core=deduped.filter(r=>r.kind!=='lmv'),otDuties=dutiesOf(deduped,true),duties=core.length===deduped.length?otDuties:dutiesOf(core,false);
 const selected=core.filter(r=>rowMatches(r,f));
 // siteKey, equipment and the three keys let the page count machines, employees and duties for any site, date, shift and category.
 // A card left out of totals carries no key, so the page's counts agree with the totals below.
 const details=!full?[]:selected.map(r=>({id:r.id,date:r.date,site:r.site,siteKey:canonicalSiteName(r.site),equipment:equipmentName(r.group),assetKey:r.eligible?r.assetKey:'',employeeKey:r.eligible?r.employeeKey:'',dutyKey:r.eligible&&r.employeeKey&&r.shift?JSON.stringify([r.employeeKey,canonicalSiteName(r.site),r.date,r.shift]):'',shift:r.shift||'Unresolved',door:r.door,category:r.category,group:r.group,make:r.make,model:r.model,employeeId:r.employeeId||r.savedEmployeeId,caliberCode:r.caliberCode,employeeName:r.employeeName,assignment:!r.eligible?'Needs record review':r.employeeKey?'Matched employee ID':'Needs identity review',book:r.book,batches:sourceLabel(r),batchStatus:r.batchStatus||'Saved',remarks:unique([...r.issues,text(r.data.remark)]).join('; ')}));
 const summary=!full?[]:group(selected.filter(r=>r.eligible&&r.assetKey),r=>JSON.stringify([r.date,canonicalSiteName(r.site),r.shift,r.category,r.group,r.make,r.model])).map(cards=>{const r=cards[0];return {date:r.date,site:r.site,siteKey:canonicalSiteName(r.site),equipment:equipmentName(r.group),shift:r.shift,category:r.category,group:r.group,make:r.make,model:r.model,assets:unique(cards.map(c=>c.assetKey)).length,employees:unique(cards.map(c=>c.employeeKey)).length,unresolved:cards.filter(c=>!c.employeeKey).length,doors:unique(cards.map(c=>c.door)).join('; '),batches:unique(cards.flatMap(c=>c.batchNames)).join('; ')};});
 // Shift Performance in steps (owner, 16 Nov 2026): the site key and the equipment categories of the duty's machines let the
 // screen open a site, a date and shift, then a category, as OT & Multiple Duties does.
 const performance=!full?[]:duties.filter(d=>d.cards.some(r=>rowMatches(r,f))).map(d=>({id:d.key,date:d.date,site:d.site,siteKey:canonicalSiteName(d.site),shift:d.shift,employeeKey:d.employeeKey,categories:unique(d.cards.map(r=>equipmentName(r.group))),employeeId:d.employeeId,caliberCode:d.caliberCode,employeeName:d.employeeName,doors:unique(d.cards.map(r=>r.door)).join('; '),equipment:unique(d.cards.map(r=>`${r.door}: ${r.group} / ${r.make} / ${r.model}`)).join('; '),hours:d.hours,trips:d.trips,km:d.km,start:d.schedule?.startLabel||'',end:d.schedule?.endLabel||'',batches:unique(d.cards.flatMap(r=>r.batchNames)).join('; '),books:d.cards.map(r=>r.book).join('; '),remarks:unique(d.cards.flatMap(r=>r.issues)).join('; ')}));
 // The HR feed is built without the two-site colours, so HR Pulse receives the same OT cases, flags and day signatures.
 const otMarks=new Map(),otLinked=new Map(),ot=buildOt(otDuties,f,otMarks,otLinked,{twoSites:!hr}).map(e=>({...e,site:siteName(e.site)}));
 // OT & Multiple Duties, duty by duty: one line per driver, site, date and shift from all three log books, flagged or not,
 // carrying the strongest colour of the cases it is part of. A duty on two machines sits on the one with the most HMR hours.
 // The attendance register and the HR feed leave out a duty HR Pulse marked absent; the OT view keeps it (the card stands).
 const otDutyLines=otDuties.filter(d=>(!hr||!dummyDuty(d))&&!(attendanceOnly&&(d.cards[0].hrAbsent||d.cards[0].otherStaff))&&d.cards.some(r=>rowMatches(r,f))).map(d=>{
  const mark=otMarks.get(d.key),link=!mark&&otLinked.get(d.key);let main=d.cards[0];for(const c of d.cards)if((c.hours||0)>(main.hours||0))main=c;
  const others=mark||link?unique([...(mark||link).others].sort((x,y)=>x.date.localeCompare(y.date)||x.shift.localeCompare(y.shift)).map(o=>(o.date===d.date?o.shift:o.shift+' on '+shortDate(o.date))+(o.site?' at '+siteName(o.site):''))):[];
  const logBooks=LOG_BOOKS.map(([,code])=>code).filter(code=>d.cards.some(r=>logBookCode(r.kind)===code));
  return {id:d.key,date:d.date,shift:d.shift,site:siteName(d.site),siteKey:canonicalSiteName(d.site),employeeKey:d.employeeKey,employeeId:d.employeeId,caliberCode:d.caliberCode,employeeName:d.employeeName,category:isOtherStaff(d.designation)?OTHER_STAFF_CATEGORY+' ('+d.designation+')':d.designation||'Category not in Employee master',
   equipment:equipmentName(main.group),doors:unique(d.cards.map(r=>r.door)).join('; '),makeModel:unique(d.cards.map(makeModelName)).join('; '),logBooks,logBook:logBooks.join(' + '),
   flag:mark?.severity||'normal',flagLabel:mark?unique(mark.reasons).join('; '):link?'Normal duty · first shift of '+unique(link.reasons).map(r=>r.split(' — ')[0]).join(' / ')+' case (OT is the later shift)':'Normal duty',others:others.length?'Also worked '+others.join(', '):'',hours:d.hours??d.workHours,trips:d.trips??d.workTrips,km:d.km,remarks:unique(d.cards.map(r=>text(r.data.remark))).join('; '),books:d.cards.map(r=>r.book).join('; '),
   source:cardSource(d.cards),batches:unique(d.cards.flatMap(r=>r.batchNames||[])).join('; '),
   // MIS-HR OT Report (owner, 28 Nov 2026): the Shift Master start and end (ms) give an OT shift its hours and tell back to
   // back from a gap; hrAbsent marks a duty HR Pulse marked absent where the read keeps it (the OT read: the card stands).
   // twelve: a 12 Hrs card under Shift A / B / C from 1 Dec 2026 (shared/duty-shift.mjs); the MIS-HR OT report and the
   // Final Attendance Roster read the duty as they read a Day / Night duty.
   sched:d.schedule?[d.schedule.start,d.schedule.end]:null,...(d.twelve?{twelve:true}:{}),...(d.cards[0].hrAbsent?{hrAbsent:true}:{}),
   ...(hr?{start:d.schedule?.startLabel||'',end:d.schedule?.endLabel||'',scanned:d.cards.some(card=>card.data.scanCardId)}:{})};
 }).sort((x,y)=>x.date.localeCompare(y.date)||x.site.localeCompare(y.site)||x.shift.localeCompare(y.shift)||x.employeeName.localeCompare(y.employeeName));
 const visibleExceptions=exceptions.filter(e=>rowMatches(e.record,f)).map(({record,...e})=>({...e,site:siteName(e.site),siteKey:canonicalSiteName(e.site),logBook:logBookCode(record.kind)}));
 const visibleBatches=batches.filter(b=>b.report_date>=f.from&&b.report_date<=f.to);
 const attendanceSources=[];
 for(const r of core.filter(r=>r.eligible&&r.shift)){
  const trips=r.kind==='vehicle'?r.trips:null;
  const hasTrips=trips>0||r.kind==='equipment'&&number(r.data.fleetTrips)>0;
  // A VLB card saved with 0 trips; an ELB card is measured in hours, so it is never a zero-trip duty.
  const zeroCard=r.kind==='vehicle'&&trips===0;
  if(r.employeeKey&&!r.hrAbsent&&!r.otherStaff)attendanceSources.push({...r,trips,hasTrips,zeroCard,card:true});
  const split=r.data.operatorSplit;
  if(split?.secondOperatorId){
   const person=resolveEmployee({employeeId:split.secondOperatorId,caliberId:split.secondOperatorCaliberId});
   // secondOf: the card and its first operator, named on his line (one person, one ELB card; owner, 4 Dec 2026).
   const second=person.error||isOtherStaff(person.designation)?null:{...r,employeeKey:person.identityKey,employeeId:person.employeeId,employeeName:person.name,caliberCode:person.caliberCode,trips:null,hasTrips,zeroCard,card:true,secondOf:{book:r.book,employeeName:r.employeeName}};
   const change=second&&hrAbsent(second);
   if(change)noteAbsent(second,change);else if(second)attendanceSources.push(second);
  }
 }
 for(const entry of attendance){
  if(!dayLocked(entry.site,entry.date))continue;
  const person=resolveEmployee({employeeId:entry.employee_id});
  if(person.error||isOtherStaff(person.designation))continue;
  const asset=assetMap.get(String(entry.asset_id));
  const door=asset?text(asset.door||asset.doorNo||equipmentDoorNumber(asset)):'';
  const site=sitesByKey.get(entry.site)||entry.site;
  // A Present or VTC Training entry of a shift HR Pulse marked absent is not counted either.
  const change=hrAbsent({employeeKey:person.identityKey,site:entry.site,date:entry.date,shift:entry.shift});
  if(change){noteAbsent({date:entry.date,site,shift:entry.shift,employeeKey:person.identityKey,employeeId:person.employeeId,employeeName:person.name},change);continue;}
  attendanceSources.push({...entry,site,door,assetKey:door?entry.site+'|'+key(door):'',batchIds:[],employeeKey:person.identityKey,employeeId:person.employeeId,employeeName:person.name,caliberCode:person.caliberCode,trips:0,...assetClass(asset),noMachine:!asset,machineBook:asset?logBookCode(fleetAssetKind(asset)):''});
 }
 // VTC Training (owner, 25 Nov 2026): "if that driver or operator has done any shift on that particular day ... it should
 // consider as single present". A training day is dropped when the person has any other duty that day (a card or a
 // zero-trip entry, any shift, any site), so the day counts once, as that duty.
 // OD (On Duty, the OD Master) follows the same rule: a day with a duty counts once, as that duty.
 const workedDays=new Set(attendanceSources.filter(r=>r.card||!isAwayEntry(r)).map(r=>r.employeeKey+'|'+r.date));
 for(let i=attendanceSources.length-1;i>=0;i--){const r=attendanceSources[i];if(!r.card&&isAwayEntry(r)&&workedDays.has(r.employeeKey+'|'+r.date))attendanceSources.splice(i,1);}
 const attendanceDuties=group(attendanceSources.filter(r=>!hr||![r.employeeId,r.caliberCode].some(value=>isDummyEmployeeId(value,{date:r.date}))),r=>JSON.stringify([r.employeeKey,r.date,r.shift])).filter(sources=>sources.some(r=>rowMatches(r,f)));
 const shiftAttendance=!full?[]:attendanceDuties
  .map(sources=>{
   const r=sources[0],cards=sources.filter(s=>s.card),zero=sources.filter(s=>!s.card&&!isAwayEntry(s)),training=!cards.length&&!zero.length,away=awayPresence(sources.filter(s=>!s.card&&isAwayEntry(s)));
   const trips=cards.filter(c=>c.trips!==null).map(c=>c.trips);
   return {id:JSON.stringify([r.employeeKey,r.date,r.shift]),date:r.date,shift:r.shift,site:unique(sources.map(s=>s.site)).join('; '),
    employeeId:r.employeeId,employeeName:r.employeeName,caliberCode:r.caliberCode,
    status:cards.some(c=>c.hasTrips)?'Present — with trips':zero.length?'Present — 0 trips':training?away.status:'Present',
    trips:trips.length?sum(trips):cards.length||training?null:0,doors:unique(sources.map(s=>s.door)).join('; '),
    reason:training?away.reason:unique(zero.map(s=>s.reason)).join('; '),remarks:unique(sources.filter(s=>!s.card).map(s=>s.remarks)).join('; ')};
  }).sort((a,b)=>a.date.localeCompare(b.date)||a.shift.localeCompare(b.shift)||a.employeeName.localeCompare(b.employeeName));
 // Shift Attendance Equipment Wise: one row per driver, date, shift, site and equipment group.
 // A driver who worked two equipment groups in one shift is listed on both ("equipment-wise duties"). The one
 // actual duty per driver, date and shift sits on the machine with the most HMR hours, or on the card saved
 // first when hours are missing or equal.
 const siteOf=s=>canonicalSiteName(s.site),equipmentOf=s=>s.card||!s.noMachine?equipmentName(s.group):isAwayEntry(s)?awayPresence([s]).reason:NO_EQUIPMENT_ASSIGNED;
 const attendanceEquipment=attendanceDuties.flatMap(sources=>{
  // A VTC Training entry (shared/vtc-training.mjs) is its own presence: never a zero-trip entry, purple, no trips. It counts
  // only where neither a card nor a zero-trip entry holds the shift.
  const r=sources[0],cards=sources.filter(s=>s.card),zero=sources.filter(s=>!s.card&&!isAwayEntry(s)),trained=sources.filter(s=>!s.card&&isAwayEntry(s));
  const training=!cards.length&&!zero.length&&trained.length>0,away=awayPresence(trained);
  // A zero-trip entry names the equipment only when no card was saved; next to a card it adds its reason, not a second machine.
  const lines=group(cards.length?cards:zero.length?zero:trained,s=>JSON.stringify([siteOf(s),equipmentOf(s)])).map(list=>({list,siteKey:siteOf(list[0]),site:sitesByKey.get(siteOf(list[0]))||list[0].site,equipment:equipmentOf(list[0]),doors:unique(list.map(s=>s.door)).join('; '),hours:list.reduce((total,s)=>total+(s.card&&s.hours>0?s.hours:0),0)}));
  let main=lines[0];for(const line of lines)if(line.hours>main.hours)main=line;
  const withTrips=cards.some(c=>c.hasTrips),zeroTrips=!withTrips&&!cards.some(c=>c.kind==='equipment')&&(zero.length>0||cards.some(c=>c.zeroCard));
  const status=withTrips?'Present — with trips':zeroTrips?'Present — 0 trips':training?away.status:'Present';
  const twoSites=unique(lines.map(l=>l.siteKey)).length>1,where=line=>`${line.doors||'no door number'} (${line.equipment}${twoSites?', '+line.site:''})`;
  const reason=training?away.reason:unique(zero.map(s=>s.reason)).join('; '),remarks=unique((training?trained:zero).map(s=>s.remarks)).join('; ');
  return lines.map(line=>{
   const mark=otMarks.get(JSON.stringify([r.employeeKey,line.siteKey,r.date,r.shift])),trips=line.list.filter(s=>s.card&&s.trips!==null).map(s=>s.trips);
   // The first shift of a case is a normal duty; its note still names the shifts worked with it.
   const held=mark||otLinked.get(JSON.stringify([r.employeeKey,line.siteKey,r.date,r.shift]));
   const others=held?unique([...held.others].sort((a,b)=>a.date.localeCompare(b.date)||a.shift.localeCompare(b.shift)).map(o=>(o.date===r.date?o.shift:`${o.shift} on ${shortDate(o.date)}`)+(o.site?' at '+siteName(o.site):''))):[];
   const machines=line===main?lines.filter(l=>l!==line).map(l=>'Also worked on '+where(l)).join('; '):'Second machine in this shift; actual duty counted on '+where(main);
   return {id:JSON.stringify([r.employeeKey,r.date,r.shift,line.siteKey,line.equipment]),date:r.date,shift:r.shift,site:line.site,siteKey:line.siteKey,employeeKey:r.employeeKey,employeeId:r.employeeId,caliberCode:r.caliberCode,employeeName:r.employeeName,
    equipment:line.equipment,doors:line.doors,makeModel:unique(line.list.map(s=>s.noMachine?'':makeModelName(s))).join('; '),status,trips:trips.length?sum(trips):training||line.list.some(s=>s.card)?null:0,
    actual:line===main,actualLabel:line===main?'Yes':'No — second machine',
    flag:mark?.severity||(zeroTrips?'zero':training?away.flag:'normal'),flagLabel:mark?unique(mark.reasons).join('; '):zeroTrips?'BLUE — Present with 0 trips':training?away.flagLabel:'Normal duty',
    note:[others.length?'Also worked '+others.join(', '):'',machines,...unique(line.list.filter(s=>s.secondOf).map(s=>secondOperatorNote(s.secondOf)))].filter(Boolean).join(' · '),reason,remarks,recordedBy:unique(line.list.map(s=>text(s.recorded_by))).join('; '),
    logBooks:unique(line.list.filter(s=>s.card).map(s=>logBookCode(s.kind))),source:training?away.source:cardSource(line.list.filter(s=>s.card)),batches:unique(line.list.flatMap(s=>s.batchNames||[])).join('; '),
    // A zero-trip entry has no card, so no log book of its own: it belongs to the log book of its machine (Site Sheet vs
    // Trip Card checks one log book at a time). '' when a card is on the line, or the entry names no machine.
    machineBook:line.list.some(s=>s.card)||training?'':unique(line.list.map(s=>s.machineBook)).join(' + ')};
  });
 }).sort((a,b)=>a.date.localeCompare(b.date)||a.site.localeCompare(b.site)||a.shift.localeCompare(b.shift)||a.employeeName.localeCompare(b.employeeName)||Number(b.actual)-Number(a.actual));
 // A week built for a sheet's site hands back only what that check reads: the lines at the site and of the people taken
 // whole, and the review items the cut keeps. The other tables would be of the cards kept, not of the week: none is given.
 if(scope)return {filters:f,sheetWeek:{site:scope.siteKey,mark:scope.mark},otDuties:otDutyLines.filter(scope.line),attendanceEquipment:attendanceEquipment.filter(scope.line),exceptions:visibleExceptions.filter(scope.exception),
  hrChanges:[],attendanceShifts:[],attendanceSites:[],ot:[],otSites:[],notes:[]};
 // Every known site is listed, including those with no flagged driver, so an
 // empty card means "checked, nothing found" rather than "not loaded".
 const knownSites=[...sitesByKey].filter(([siteKey])=>siteKey&&(!f.site||siteKey===canonicalSiteName(f.site)));
 // Manpower by Category Reconciliation: the machines the Equipment master places at each site today (the same fleet as the
 // Fleet reconciliation screen, without LMVs), and what each machine's saved VLB and ELB cards show per date and shift.
 // "Active" is a VLB card with a trip, or an ELB card with running hours or trips; a VLB whose kilometres add up to 0 is marked.
 const fleetSeen=new Set(),fleet=[],knownKeys=new Set(knownSites.map(([siteKey])=>siteKey));
 for(const a of full?assets:[]){const siteKey=canonicalSiteName(a.currentLocation||a.site||a.location);if(a.sourceMissing||!knownKeys.has(siteKey)||fleetAssetKind(a)==='lmv')continue;
  const fleetKey=assetIdentity(a);if(fleetSeen.has(siteKey+'|'+fleetKey))continue;fleetSeen.add(siteKey+'|'+fleetKey);const named=assetClass(a);
  fleet.push({siteKey,key:fleetKey,door:text(a.door||a.doorNo||equipmentDoorNumber(a)),equipment:equipmentName(named.group),makeModel:makeModelName(named)});}
 const fleetWork=!full?[]:group(core.filter(r=>r.shift&&rowMatches(r,f)),r=>JSON.stringify([canonicalSiteName(r.site),r.date,r.shift,r.fleetKey||'card:'+r.id])).map(cards=>{
  const r=cards[0],siteKey=canonicalSiteName(r.site),vehicle=cards.filter(c=>c.kind==='vehicle');
  const total=(list,field)=>{const values=list.map(c=>c[field]).filter(v=>v!==null&&v!==undefined);return values.length?round(values.reduce((a,b)=>a+b,0)):null;};
  const trips=total(vehicle,'trips'),km=total(vehicle,'km');
  return {siteKey,date:r.date,shift:r.shift,key:r.fleetKey||'',inFleet:Boolean(r.fleetKey&&fleetSeen.has(siteKey+'|'+r.fleetKey)),door:unique(cards.map(c=>c.door)).join('; '),equipment:equipmentName(r.group),makeModel:makeModelName(r),
   logBook:unique(cards.map(c=>logBookCode(c.kind))).join(' + '),trips,km,hours:total(cards,'hours'),active:trips>0||cards.some(c=>c.kind==='equipment'&&(c.hours>0||number(c.data.fleetTrips)>0)),zeroKm:vehicle.length>0&&km===0,
   employees:unique(cards.map(c=>c.employeeName)).join('; '),books:cards.map(c=>c.book).join('; ')};
 });
 const attendanceSites=[...new Map([...knownSites,...attendanceEquipment.map(r=>[r.siteKey,r.site])])].map(([siteKey,site])=>({siteKey,site})).sort((a,b)=>a.site.localeCompare(b.site));
 // The batch behind every site, date and shift: not created, still open (VLB, LMV or ELB stage) or closed.
 // A shift is expected once it has ended (Shift Master times), so the running shift is not reported as missing.
 // A site lists the shifts its Shift Master holds on that date; without any, Shift 1 to 3.
 const batchesOf=new Map();for(const b of visibleBatches){const k=JSON.stringify([canonicalSiteName(b.site),b.report_date,bookShiftCode(b.shift)||text(b.shift)]);if(!batchesOf.has(k))batchesOf.set(k,[]);batchesOf.get(k).push(b);}
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now)),days=[];
 for(let day=f.from;day<=f.to;day=nextReportDate(day))days.push(day);
 const attendanceShifts=attendanceSites.flatMap(({siteKey,site})=>days.flatMap(date=>{
  const master=masterShiftCodes(shifts,siteKey,date);
  const held=[...batchesOf.keys()].map(k=>JSON.parse(k)).filter(([key,day])=>key===siteKey&&day===date).map(([,,code])=>code);
  return unique([...(master.length?master:['S1','S2','S3']),...held]).sort().filter(code=>!f.shift||code===f.shift).map(code=>{
   const list=batchesOf.get(JSON.stringify([siteKey,date,code]))||[],open=list.find(b=>!b.closed_at),window=shiftWindow(shifts,site,date,code);
   const state=open?batchStage(open):list.length?'closed':(window?window.end<=now:date<today)?'none':'not_due';
   return {siteKey,date,shift:code,state,batch:(open||list[0])?.name||'',
    ...(hr?{start:window?.startLabel||'',end:window?.endLabel||''}:{})};
  });
 }));
 const otSites=otSiteTally(knownSites,ot);
 // What HR Pulse changed in these dates: the absences that met a duty, and the Present entries it made.
 const hrChangeLines=[...hrApplied.values(),...attendanceSources.filter(r=>!r.card&&isHrPresentEntry(r)).map(r=>({id:'present:'+[r.employeeKey,canonicalSiteName(r.site),r.date,r.shift].join('|'),mark:'present',date:r.date,site:r.site,siteKey:canonicalSiteName(r.site),shift:r.shift,employeeKey:r.employeeKey,employeeId:r.employeeId,employeeName:r.employeeName,by:'',reason:text(r.remarks),at:''}))]
  .filter(c=>c.date>=f.from&&c.date<=f.to&&(!f.site||c.siteKey===canonicalSiteName(f.site))).map(c=>({...c,site:siteName(c.site)})).sort((a,b)=>a.date.localeCompare(b.date)||a.site.localeCompare(b.site)||a.shift.localeCompare(b.shift)||text(a.employeeName).localeCompare(text(b.employeeName)));
 const optionRows=[...rows,...attendanceSources];
 // The first row of each door, person and batch names it; looked up once instead of searching every row per value.
 const firstBy=(list,keyOf)=>{const out=new Map();for(const r of list)for(const k of [keyOf(r)].flat())if(k!==''&&k!=null&&!out.has(k))out.set(k,r);return out;};
 const assetRow=listOptions?firstBy(optionRows,r=>r.assetKey):new Map(),employeeRow=listOptions?firstBy(optionRows,r=>r.employeeKey):new Map(),batchRow=listOptions?firstBy(rows,r=>r.batchIds):new Map(),batchById=new Map(visibleBatches.map(b=>[String(b.id),b]));
 // The filter lists date by date (29 Nov 2026, OT kept by date). For each date this build read: "rows" = what its saved
 // cards name (a build lists the cards of the day before and after its dates too), "own" = what the date gives when it is
 // one of the dates asked: its cards, its zero-trip entries and its batches. A range's lists are the "own" lists of its
 // dates with the "rows" lists of the day before and the day after: exactly what the one list above holds.
 const optionsByDate={};
 if(listOptions&&dayOptions){
  const by=(list,dateOf)=>{const out=new Map();for(const item of list){const d=dateOf(item);if(!out.has(d))out.set(d,[]);out.get(d).push(item);}return out;};
  const rowsOn=by(rows,r=>r.date),sourcesOn=by(attendanceSources,r=>r.date),batchesOn=by(visibleBatches,b=>b.report_date);
  const lists=(named,cards,dayBatches)=>{
   const assetOf=firstBy(named,r=>r.assetKey),employeeOf=firstBy(named,r=>r.employeeKey),batchOf=firstBy(cards,r=>r.batchIds),known=new Map(dayBatches.map(b=>[String(b.id),b]));
   return {sites:siteChoices([...named.map(r=>r.site),...dayBatches.map(b=>b.site)].map(siteName)),shifts:unique(named.map(r=>r.shift)).sort(),assets:[...assetOf].map(([value,r])=>({value,label:r.door})),employees:[...employeeOf].map(([value,r])=>({value,label:`${r.employeeId} · ${r.employeeName}`})),
    batches:unique([...dayBatches.map(b=>String(b.id)),...batchOf.keys()]).map(value=>({value,label:known.get(value)?.name||batchOf.get(value)?.batchNames[0]||value}))};
  };
  for(const date of new Set([...rowsOn.keys(),...sourcesOn.keys(),...batchesOn.keys()])){
   const cards=rowsOn.get(date)||[];
   optionsByDate[date]={rows:lists(cards,cards,[]),own:lists([...cards,...(sourcesOn.get(date)||[])],cards,batchesOn.get(date)||[])};
  }
 }
 return {filters:f,hrChanges:hrChangeLines,summary,details,performance,shiftAttendance,attendanceEquipment,attendanceSites,attendanceShifts,ot,otDuties:otDutyLines,otSites,fleet,fleetWork,exceptions:visibleExceptions,totals:{savedRecords:selected.length,assets:unique(selected.filter(r=>r.eligible).map(r=>r.assetKey)).length,employees:unique(selected.filter(r=>r.eligible).map(r=>r.employeeKey)).length,duties:performance.length,exceptions:visibleExceptions.filter(e=>e.logBook!=='LMV').length},...(listOptions&&dayOptions?{optionsByDate}:{}),options:!listOptions?{sites:[],shifts:[],assets:[],employees:[],batches:[]}:{sites:siteChoices([...optionRows.map(r=>r.site),...visibleBatches.map(b=>b.site)].map(siteName)),shifts:unique(optionRows.map(r=>r.shift)).sort(),assets:[...assetRow].map(([value,r])=>({value,label:r.door})),employees:[...employeeRow].map(([value,r])=>({value,label:`${r.employeeId} · ${r.employeeName}`})),batches:unique([...visibleBatches.map(b=>String(b.id)),...batchRow.keys()]).map(value=>{const r=batchRow.get(value);return {value,label:batchById.get(value)?.name||r?.batchNames[0]||value};})},notes:['Saved VLB and ELB only; the OT view also reads saved LMV and DLB (Drill) log books. Pending scans and deleted records are excluded. Open batches contain saved records and may change.','Category counts use distinct equipment identities. Employee and duty counts are distinct within their group; category counts are not additive when an employee changes equipment.','Shift performance includes the complete selected duty, including other cards/vehicles in that shift. HMR hours measure machine performance, not attendance or payable OT.','OT checks all shifts and one adjoining day on each side of the date range. Filters select matching duties; linked duties remain visible. Times and gaps are from effective Shift Master schedules (IST); actual employee attendance times are unavailable. A duty can appear in both a same-day and an overnight event, so event hours must not be added together. Driver category is the current designation in the Employee master. Earlier repeats count the same driver at the same site across all four log books, up to 90 days before the selected dates. Each flagged duty is listed under every log book (VLB, ELB, LMV, DLB) it was saved in, so a driver who worked on two log books is counted in both and the rows can add up to more than the total.','OT duty counts and percentages: a duty is one driver in one shift on one date, from saved VLB, ELB, LMV and DLB cards. Only the later shifts of a red, orange or brown case are OT duties and carry that colour (owner, 28 Nov 2026): Shift A + Shift B makes Shift B the OT duty, Shift B + Shift C makes Shift C, Shift A + Shift C makes Shift C, all three shifts make Shift B and Shift C, and Shift C followed by the next day’s Shift A makes that Shift A. The first shift of a case is a normal duty, noted as linked to the case. Every date keeps one normal shift, as the MIS-HR OT Report pays it: when that Shift A after a Shift C is followed by Shift B on the same date, Shift A is the OT duty and Shift B the normal duty of the date. Red OT % is red duties divided by all duties in the same selection; Orange OT % likewise. Equipment category is the equipment group in the Equipment master of the machine worked; a driver on two machines in one shift is counted on the one with the most HMR hours.','Two sites: dark yellow is a driver on back-to-back shifts at two different sites (Shift A then B, Shift B then C, Shift C then the next day’s Shift A, or all three shifts of a day over two or more sites), judged by the shift, not by the Shift Master times; light yellow is Shift A and Shift C of one day at two different sites with no Shift B. Every duty of a two-site case is coloured and the case is shown at both sites. Yellow is not OT for HR: it is not counted in OT duties, Red OT %, Orange OT % or Drivers with OT, and it is not sent to HR Pulse. A duty that is red or orange at its own site keeps that colour, and the first shift of a case at its own site stays a normal duty. Dummy driver IDs never form a case. A site picked in Site, or a login limited to one site, reads that site’s cards only, so a duty at the other site cannot be seen there.','Manpower by Category Reconciliation: Available is the machines the Equipment master places at the site today, as on the Fleet reconciliation screen, without LMVs; the list for an earlier date is not kept, so a machine moved since then is counted at its present site. Card saved is a machine with a saved VLB or ELB card in that shift. Active production is a VLB card with at least one trip, or an ELB card with running hours or trips. Zero trips is a card saved without that. Zero km is a VLB whose kilometres for the shift add up to 0; it can also be a zero-trip machine. No card is Available minus Card saved. A card of a machine that the master places at another site is counted apart as Not in fleet list. Totals over several shifts are machine-shifts: one machine in three shifts counts three times.','Make/model classification uses the current synced Equipment master. Missing names and unresolved numeric codes are listed for review.','Shift Attendance Equipment Wise: actual duties count each driver once per date and shift, whatever number of machines were driven; equipment-wise duties count the driver once on every equipment group worked in that shift. The actual duty sits on the machine with the most HMR hours, or on the card saved first when hours are missing or equal. Equipment names are the group in the current Equipment master, with spelling differences merged. Red, orange, dark yellow, light yellow and brown follow the OT & Multiple Duties rules; blue is a driver present with 0 trips (zero-trip attendance, or a VLB card saved with 0 trips), never an equipment operator with a saved card. A row has one colour, in the order red, orange, dark yellow, light yellow, brown, blue.','Batch behind each shift: a box is red while no batch has been created for that site, date and shift, and outlined orange while the batch is created but not closed (VLB open, LMV open or ELB open). A shift counts as missing its batch only after it has ended by the Shift Master times, so the running shift is not red. A site is expected to run the shifts its Shift Master holds on that date.','Driver history: OT in the month and the year counts red, orange and brown cases at that site from the later of 1 January and 1 November 2026. Duties in the history are actual duties on saved VLB and ELB cards; a zero-trip presence without a card is not included.']};
}

// `marks` receives, for every duty in a flagged pattern, its strongest colour, the written reasons and the other shifts worked.
// A card row or duty worked under one of the shared dummy IDs of temporary drivers.
function dummyDuty(d){
 // Owner, 1 Dec 2026 (cutoff): a bare dummy number counts only for duties dated 1 December 2026, Shift A onward.
 return [d.employeeId,d.caliberCode,d.savedEmployeeId,...(d.cards||[]).map(c=>c.savedEmployeeId)].some(value=>isDummyEmployeeId(value,{date:d.date}));
}
// Order of the shifts of a case: date, then the scheduled start, then the shift's name (S1 < S2 < S3, Day < Night).
const laterShift=(a,b)=>a.date.localeCompare(b.date)||(a.schedule&&b.schedule?a.schedule.start-b.schedule.start:0)||a.shift.localeCompare(b.shift);
// marks: the colour of every OT duty (the later shifts of a case); linked: the first shift of a case, a normal duty.
// twoSites:false leaves out the two-site pass (the HR feed: yellow is not OT for HR).
function buildOt(duties,filters,marks=new Map(),linked=new Map(),{twoSites=true}={}){
 const events=[],where=d=>canonicalSiteName(d.site);
 // A dummy ID is many temporary drivers, so its several shifts in a day are not OT.
 const real=duties.filter(d=>!dummyDuty(d));
 // reasonOf: the written reason for each duty of the set (a two-site case names the other site from each side).
 // start: the first shift of a same-site case, a normal duty only noted as linked to the case.
 // skip: a duty of the set left as it is (its others still name it).
 const mark=(set,reasonOf,severity,start=null,skip=()=>false)=>{
  for(const duty of set){
   if(skip(duty))continue;
   const others=set.filter(d=>d!==duty).map(d=>({date:d.date,shift:d.shift,...(where(d)!==where(duty)?{site:d.site}:{})})),reason=reasonOf(duty),held=marks.get(duty.key);
   if(duty===start){if(!linked.has(duty.key))linked.set(duty.key,{reasons:[],others:[]});const link=linked.get(duty.key);link.reasons.push(reason);link.others.push(...others);continue;}
   if(!held||FLAG_RANK[severity]<FLAG_RANK[held.severity])marks.set(duty.key,{severity,reasons:[reason],others});
   else if(held.severity===severity){held.reasons.push(reason);held.others.push(...others);}
  }
 };
 // A case belongs once to the date and shift of its first duty (`startDate`, `startShift`): the date-by-shift table places it there.
 // otShifts: the OT shifts of the case (every shift but the first); a two-site case has none, it is not OT.
 const caseOf=(ordered,severity,reason,site,otShifts)=>{
  const first=ordered[0],gaps=ordered.slice(1).map((d,i)=>d.schedule&&ordered[i].schedule?round((d.schedule.start-ordered[i].schedule.end)/3600000):null);
  const logBooks=LOG_BOOKS.map(([,code])=>code).filter(code=>ordered.some(d=>d.cards.some(r=>logBookCode(r.kind)===code)));
  return {id:ordered.map(d=>d.key).join('|'),severity,reason,logBooks,logBook:logBooks.join(' + '),employeeKey:first.employeeKey,siteKey:canonicalSiteName(site),dutyDates:unique(ordered.map(d=>d.date)),startDate:first.date,startShift:first.shift,category:first.designation||'Category not in Employee master',equipment:unique(ordered.flatMap(d=>d.cards.map(r=>`${r.group} / ${r.make}`))).join('; '),employeeId:first.employeeId,caliberCode:first.caliberCode,employeeName:first.employeeName,site,dates:unique(ordered.map(d=>d.date)).join('; '),shifts:ordered.map(d=>`${d.date} ${d.shift}`).join('; '),otShifts,shiftHours:ordered.map(d=>`${d.date} ${d.shift}: ${d.hours??'Unavailable'}`).join('; '),combinedHours:sum(ordered.map(d=>d.hours)),schedule:ordered.map(d=>`${d.date} ${d.shift}: ${d.schedule?d.schedule.startLabel+' → '+d.schedule.endLabel:'Unavailable'}`).join('; '),gaps:gaps.map(g=>g===null?'Unavailable':`${g} h`).join('; '),batches:unique(ordered.flatMap(d=>d.cards.flatMap(r=>r.batchNames))).join('; '),books:unique(ordered.flatMap(d=>d.cards.map(r=>r.book))).join('; '),remarks:unique(ordered.flatMap(d=>d.cards.flatMap(r=>r.issues))).join('; ')};
 };
 const inOrder=set=>[...set].sort((a,b)=>a.date.localeCompare(b.date)||a.shift.localeCompare(b.shift)||where(a).localeCompare(where(b)));
 // Two-site cases (owner, 28 Nov 2026): judged by the shift code, since the sites' Shift Master times differ. The case is
 // shown at every site it touches: one event per site, its id ending in @ and that site, the reason naming the other site.
 const SEVERITY_WORD={yellow:'DARK YELLOW',lightyellow:'LIGHT YELLOW'};
 const addTwoSites=(set,label,severity)=>{
  const ordered=inOrder(set),otherSites=site=>unique(ordered.filter(d=>where(d)!==site).map(d=>d.site));
  const reasonAt=site=>`${SEVERITY_WORD[severity]} — ${label} (${otherSites(site).join(', ')}); not OT for HR`;
  // Every duty of the case is coloured, except the first shift of a same-site case (that case keeps it a normal, linked
  // duty) and, by the rank, a duty that is red or orange at its own site.
  mark(ordered,d=>reasonAt(where(d)),severity,null,d=>linked.has(d.key));
  // The site filter decides per site's event; the other filters (dates, shift, batch, driver, machine) as for any case.
  if(!ordered.some(d=>d.cards.some(r=>rowMatches(r,{...filters,site:''}))))return;
  for(const siteKey of unique(ordered.map(where))){
   if(filters.site&&canonicalSiteName(filters.site)!==siteKey)continue;
   const here=ordered.find(d=>where(d)===siteKey),base=caseOf(ordered,severity,reasonAt(siteKey),here.site,'');
   events.push({...base,id:base.id+'@'+siteKey,twoSites:true,otherSites:otherSites(siteKey).join('; '),dutyKeys:ordered.map(d=>d.key)});
  }
 };
 for(const person of group(real,d=>JSON.stringify([d.employeeKey,canonicalSiteName(d.site)]))){
  const byDay=group(person,d=>d.date).sort((a,b)=>a[0].date.localeCompare(b[0].date));
  // The Shift A duties that follow the night's Shift C back to back: OT by the overnight case, never a date's normal shift.
  const afterNight=new Set(person.filter(d=>d.shift==='S1'&&!d.twelve&&person.some(third=>third.shift==='S3'&&!third.twelve&&nextReportDate(third.date)===d.date&&third.schedule&&d.schedule&&third.schedule.end===d.schedule.start)).map(d=>d.key));
  const add=(set,reason,severity)=>{
   // Only the later shifts of a case are OT (owner, 28 Nov 2026: "if a person does A and B shift, then B should be OT").
   // The first shift stays a normal duty; it is only noted as linked to the case.
   // Every date keeps one normal shift, as the MIS-HR OT Report pays it (owner, 28 Nov 2026: "Yes, match HR"): a Shift A
   // that follows the night's Shift C is already OT, so the normal shift of that date is the next one. Shift C, then the
   // next day's Shift A and Shift B: that Shift A is the OT duty and Shift B the normal duty.
   const later=[...set].sort(laterShift),normal=later.find(d=>!afterNight.has(d.key))||later[0];
   mark(set,()=>reason,severity,normal);
   if(!set.some(d=>d.cards.some(r=>rowMatches(r,filters))))return;
   const ordered=inOrder(set);
   events.push(caseOf(ordered,severity,reason,ordered[0].site,later.filter(d=>d!==normal).map(d=>d.date+' '+d.shift).join('; ')));
  };
  // eight: an 8-hour Shift A / B / C duty. A 12 Hrs card under Shift A / B / C from 1 Dec 2026 (twelve) is read as a Day /
  // Night duty is: brown beside another shift of the date, never part of a red or orange pattern (owner, 2 Dec 2026).
  const eight=d=>/^S[123]$/.test(d.shift)&&!d.twelve;
  for(const day of byDay){if(day.length<2)continue;const plain=day.filter(d=>!d.twelve),codes=new Set(plain.map(d=>d.shift)),s=n=>plain.find(d=>d.shift==='S'+n),adjacent=(a,b)=>a?.schedule&&b?.schedule&&a.schedule.end===b.schedule.start;
   // A 12-hour Day / Night duty beside a Shift A / B / C duty of the same date is usually one piece of work written on two
   // cards, so the day is checked, never coloured red or orange by the 8-hour patterns (owner, 28 Nov 2026).
   if(day.some(eight)&&day.some(d=>!eight(d)))add(day,day.some(d=>!/^S[123]$/.test(d.shift))?'REVIEW — 12-hour (Day / Night) and 8-hour (Shift A / B / C) duties on one day; check the cards':'REVIEW — 12-hour (12 Hrs card) and 8-hour (Shift A / B / C) duties on one day; check the cards','review');
   else if([1,2,3].every(n=>codes.has('S'+n)))add(day,'RED — All three shifts; red takes priority','red');
   else if(adjacent(s(1),s(2))||adjacent(s(2),s(3)))add(day,'RED — Back-to-back OT','red');
   else if(s(1)&&s(3)&&!s(2)&&s(1).schedule&&s(3).schedule&&s(3).schedule.start>s(1).schedule.end)add(day,'ORANGE — Shift A and Shift C with a shift gap','orange');
   else add(day,'REVIEW — Multiple duties; schedule or shift pattern needs confirmation','review');
  }
  for(const third of person.filter(d=>d.shift==='S3'&&!d.twelve)){const first=person.find(d=>d.date===nextReportDate(third.date)&&d.shift==='S1'&&!d.twelve);if(!first)continue;const adjacent=third.schedule&&first.schedule&&third.schedule.end===first.schedule.start;add([third,first],adjacent?'RED — Shift C followed by next day’s Shift A':'REVIEW — Overnight duties; schedule continuity is unconfirmed',adjacent?'red':'review');}
 }
 // The second pass: one person over every site. Only duties at two different sites form a case here; a pattern that would
 // need review across sites gets no colour.
 if(twoSites)for(const person of group(real,d=>d.employeeKey)){
  if(unique(person.map(where)).length<2)continue;
  const byDate=new Map(group(person,d=>d.date).map(day=>[day[0].date,day]));
  // The duties of a and b that meet a duty of the other list at another site.
  const across=(a,b)=>[...a.filter(x=>b.some(y=>where(y)!==where(x))),...b.filter(y=>a.some(x=>where(x)!==where(y)))];
  for(const day of byDate.values()){
   if(unique(day.map(where)).length<2)continue;
   const at=n=>day.filter(d=>d.shift==='S'+n),backToBack=unique([...across(at(1),at(2)),...across(at(2),at(3))]);
   if([1,2,3].every(n=>at(n).length))addTwoSites(day,'All three shifts at two sites','yellow');
   else if(backToBack.length)addTwoSites(backToBack,'Back-to-back at two sites','yellow');
   else if(!at(2).length&&across(at(1),at(3)).length)addTwoSites(across(at(1),at(3)),'Shift A and Shift C at two sites','lightyellow');
  }
  for(const third of person.filter(d=>d.shift==='S3')){
   const next=(byDate.get(nextReportDate(third.date))||[]).filter(d=>d.shift==='S1'&&where(d)!==where(third));
   if(next.length)addTwoSites([third,...next],'Shift C, then next day’s Shift A at another site','yellow');
  }
 }
 return events.sort((a,b)=>a.dates.localeCompare(b.dates)||a.employeeId.localeCompare(b.employeeId));
}

const otSiteTally=(sites,ot)=>sites.map(([siteKey,site])=>{const events=ot.filter(e=>e.siteKey===siteKey);return {site,siteKey,...flagTally(events),books:Object.fromEntries(LOG_BOOKS.map(([,code])=>[code,flagTally(events.filter(e=>e.logBooks.includes(code)))]))};}).sort((a,b)=>a.site.localeCompare(b.site));
// The attendance register over a long range is built a week at a time (each week reads one adjoining day on either side,
// as one report does), so a month of every site is never held at once and each read stays under the card limit.
export const ATTENDANCE_WINDOW_DAYS=7;
export function attendanceWindows(from,to,days=ATTENDANCE_WINDOW_DAYS){
 const windows=[];
 for(let start=from;start<=to;start=nextReportDate(start,days)){const end=nextReportDate(start,days-1);windows.push({from:start,to:end>to?to:end});}
 return windows;
}
// Joins the weekly attendance builds into one report. Duty, presence, batch and review lines are dated inside their own week,
// so they are joined as they are. An OT case that crosses into the next week is seen by both weeks and kept once, in the
// week of its first duty. Site OT counts are then taken from the joined cases.
export function joinAttendanceReports(parts,filters){
 const lines=field=>parts.flatMap(({report})=>report[field]||[]);
 const ot=parts.flatMap(({window,report},i)=>(report.ot||[]).filter(e=>i===0||e.startDate>=window.from)).sort((a,b)=>a.dates.localeCompare(b.dates)||a.employeeId.localeCompare(b.employeeId));
 const sitesOf=field=>[...new Map(lines(field).map(s=>[s.siteKey,s.site]))].sort((a,b)=>a[1].localeCompare(b[1]));
 const attendanceSites=sitesOf('attendanceSites').map(([siteKey,site])=>({siteKey,site})),order=new Map(attendanceSites.map((s,i)=>[s.siteKey,i]));
 // Batch boxes site by site, then date, as one build lists them (the sort keeps each day's shift order).
 const attendanceShifts=lines('attendanceShifts').sort((a,b)=>(order.get(a.siteKey)??order.size)-(order.get(b.siteKey)??order.size)||a.date.localeCompare(b.date));
 return {filters,otDuties:lines('otDuties'),attendanceEquipment:lines('attendanceEquipment'),attendanceShifts,exceptions:lines('exceptions'),hrChanges:lines('hrChanges'),ot,
  otSites:otSiteTally(sitesOf('otSites'),ot),attendanceSites,notes:parts[0]?.report.notes||[]};
}
// OT & Multiple Duties read week by week: the attendance join plus the filter lists of every week, each value once.
const joinOptions=options=>{
 const lists=field=>options.flatMap(o=>o?.[field]||[]);
 const byValue=field=>[...new Map(lists(field).map(item=>[item.value,item])).values()];
 return {sites:siteChoices(lists('sites')),shifts:unique(lists('shifts')).sort(),assets:byValue('assets'),employees:byValue('employees'),batches:byValue('batches')};
};
export function joinOtReports(parts,filters){
 return {...joinAttendanceReports(parts,filters),options:joinOptions(parts.map(({report})=>report.options))};
}
// OT & Multiple Duties read date by date (29 Nov 2026): the same join over one piece per date (sliceOtDay in
// manpower-week.mjs). The filter lists are each date's own, with what the cards of the day before the first date and of
// the day after the last date name, as one build of the dates lists them.
export function joinOtDays(parts,filters){
 return {...joinAttendanceReports(parts,filters),options:joinOptions([parts[0]?.report.optionsBefore,...parts.map(({report})=>report.options),parts.at(-1)?.report.optionsAfter])};
}
// The other Manpower tabs read week by week too; each gets only the tables it shows. Card, duty and machine-shift lines are
// dated inside their own week, so they are joined as they are; the fleet list is the same machines each week, kept once.
// Manpower by Category (17 Nov 2026): a month of every site was 59,000 card lines (38 MB) so the page could count them.
// 'category-counts' sends the counts instead (manpowerCategoryCells) with the make and model list; 'category-cards' lists the
// cards of one day when a date is opened. 'category' stays the old full read for a page opened before the change.
export const MANPOWER_VIEWS={category:['details','summary'],'category-counts':['summary','cells'],'category-cards':['details'],reconciliation:['fleet','fleetWork'],performance:['performance'],equipment:['attendanceEquipment','attendanceShifts']};
// A week's build keeps only what its tab and the join use, so a month of every site is not held in memory five times over.
export function trimManpowerWeek(report,view){
 const keep=new Set(MANPOWER_VIEWS[view]),out={...report,otDuties:[],shiftAttendance:[]};
 for(const name of ['summary','fleetWork','attendanceEquipment'])if(!keep.has(name))out[name]=[];
 // The totals and the category counts still see every week's machines, people and duties.
 if(!keep.has('details'))out.details=report.details.map(r=>({siteKey:r.siteKey,date:r.date,shift:r.shift,equipment:r.equipment,assetKey:r.assetKey,employeeKey:r.employeeKey,dutyKey:r.dutyKey}));
 if(!keep.has('performance'))out.performance=report.performance.map(()=>({}));
 return out;
}
// Every count the Manpower by Category steps show, worked out here from the cards' keys: different machines, different
// employees, duties and saved cards for each site, date, shift and equipment category, and for every total of them ('*' =
// all sites / all dates / all shifts / all categories). One line: [siteKey,date,shift,equipment,machines,employees,duties,cards].
// A card left out of totals carries no keys, so it adds a saved card but no machine, employee or duty, as on the page before.
export const MANPOWER_ALL='*';
export function manpowerCategoryCells(details){
 const cells=new Map(),ALL=MANPOWER_ALL;
 for(const r of details){
  const equipment=r.equipment||'Group missing in master';
  for(const site of [r.siteKey,ALL])for(const date of [r.date,ALL])for(const shift of [r.shift,ALL])for(const group of [equipment,ALL]){
   const k=site+'\u0001'+date+'\u0001'+shift+'\u0001'+group;let c=cells.get(k);
   if(!c)cells.set(k,c={line:[site,date,shift,group],machines:new Set(),employees:new Set(),duties:new Set(),cards:0});
   if(r.assetKey)c.machines.add(r.assetKey);if(r.employeeKey)c.employees.add(r.employeeKey);if(r.dutyKey)c.duties.add(r.dutyKey);c.cards++;
  }
 }
 return [...cells.values()].map(c=>[...c.line,c.machines.size,c.employees.size,c.duties.size,c.cards]);
}
// cells: the Category counts when they were already worked out (on a worker thread, from these weeks' details).
export function joinManpowerReports(parts,filters,view,{cells}={}){
 const lines=field=>parts.flatMap(({report})=>report[field]||[]);
 const {otDuties,ot,attendanceEquipment,attendanceShifts,...joined}=joinOtReports(parts,filters),details=lines('details');
 const tables={details,summary:lines('summary'),performance:lines('performance'),fleetWork:lines('fleetWork'),attendanceEquipment,attendanceShifts,
  cells:MANPOWER_VIEWS[view].includes('cells')?cells||manpowerCategoryCells(details):undefined,
  fleet:[...new Map(lines('fleet').map(m=>[m.siteKey+'|'+m.key,m])).values()]};
 const totals={savedRecords:details.length,assets:unique(details.map(r=>r.assetKey)).length,employees:unique(details.map(r=>r.employeeKey)).length,duties:tables.performance.length,exceptions:joined.exceptions.filter(e=>e.logBook!=='LMV').length};
 return {...joined,totals,...Object.fromEntries(MANPOWER_VIEWS[view].map(name=>[name,tables[name]]))};
}
// Site-days not locked yet (see lockedSiteDays), with their shifts that are open, not created or not ended.
export function pendingSiteDays(attendanceShifts,locked=null){
 const days=new Map();
 for(const s of attendanceShifts){if(s.state==='closed'||locked?.has(s.siteKey+'|'+s.date))continue;const k=s.siteKey+'|'+s.date;if(!days.has(k))days.set(k,{siteKey:s.siteKey,date:s.date,shifts:[]});days.get(k).shifts.push({shift:s.shift,state:s.state});}
 return [...days.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.siteKey.localeCompare(b.siteKey));
}
// Earlier repeats are looked up only on request. The look-back is bounded so a
// click cannot read the whole logbook history.
export const OT_HISTORY_DAYS=90;
export function otHistoryWindows(from,days=7){
 if(!operationalDate(from)||from<=OPERATIONAL_START)return [];
 const last=nextReportDate(from,-1),earliest=nextReportDate(from,-OT_HISTORY_DAYS),first=earliest<OPERATIONAL_START?OPERATIONAL_START:earliest,windows=[];
 for(let start=first;start<=last;start=nextReportDate(start,days)){const end=nextReportDate(start,days-1);windows.push({from:start,to:end>last?last:end});}
 return windows;
}
// An event that reaches into the selected dates belongs to the current report, not to history.
export function otHistorySummary(events,from){
 const past=[...new Map(events.map(e=>[e.id,e])).values()].filter(e=>e.dutyDates.every(date=>date<from));
 return group(past,e=>e.employeeKey+'|'+e.siteKey).map(list=>{const dates=severity=>list.filter(e=>e.severity===severity).map(e=>e.dutyDates[0]).sort();
  return {employeeKey:list[0].employeeKey,siteKey:list[0].siteKey,red:dates('red').length,orange:dates('orange').length,yellow:dates('yellow').length,lightyellow:dates('lightyellow').length,review:dates('review').length,redDates:dates('red'),orangeDates:dates('orange')};});
}

// Month and year OT counts per driver. The year and month are the calendar ones of the report's
// To date, never before the first day of records and never after today. Read one month at a time.
export function otYearWindows(to,today=to){
 if(!operationalDate(to)||!operationalDate(today))return null;
 const year=to.slice(0,4),month=to.slice(0,7),floor=date=>date<OPERATIONAL_START?OPERATIONAL_START:date,cap=date=>date>today?today:date;
 const monthEnd=m=>{const [y,n]=m.split('-').map(Number);return new Date(Date.UTC(y,n,0)).toISOString().slice(0,10);};
 const nextMonth=m=>{const [y,n]=m.split('-').map(Number);return n===12?`${y+1}-01`:`${y}-${String(n+1).padStart(2,'0')}`;};
 const yearFrom=floor(year+'-01-01'),yearTo=cap(year+'-12-31'),monthFrom=floor(month+'-01'),monthTo=cap(monthEnd(month)),windows=[];
 for(let m=yearFrom.slice(0,7);m<=yearTo.slice(0,7);m=nextMonth(m)){const from=floor(m+'-01'),end=cap(monthEnd(m));if(from<=end)windows.push({from,to:end});}
 return {year,month,yearFrom,yearTo,monthFrom,monthTo,windows};
}
// An event belongs to the day of its first duty, so an overnight pair is counted once, in the month it started.
export function otDriverTally(events,range,duties=[]){
 const within=(e,from,to)=>e.dutyDates[0]>=from&&e.dutyDates[0]<=to,tally=list=>({...flagTally(list),total:list.filter(e=>isOtFlag(e.severity)).length});
 const year=[...new Map(events.map(e=>[e.id,e])).values()].filter(e=>within(e,range.yearFrom,range.yearTo));
 const drivers=new Map(group(year,e=>e.employeeKey+'|'+e.siteKey).map(list=>[list[0].employeeKey+'|'+list[0].siteKey,{employeeKey:list[0].employeeKey,siteKey:list[0].siteKey,month:tally(list.filter(e=>within(e,range.monthFrom,range.monthTo))),year:tally(list),
  events:[...list].sort((a,b)=>b.dutyDates[0].localeCompare(a.dutyDates[0])).map(e=>({id:e.id,date:e.dutyDates[0],dates:e.dates,severity:e.severity,reason:e.reason,shifts:e.shifts,otShifts:e.otShifts,logBook:e.logBook,equipment:e.equipment,combinedHours:e.combinedHours,books:e.books})),duties:{}}]));
 // Actual duties worked (one per driver, date and shift) month by month, for every driver of the site, flagged or not.
 for(const d of duties){
  if(d.date<range.yearFrom||d.date>range.yearTo)continue;
  const id=d.employeeKey+'|'+d.siteKey,month=d.date.slice(0,7);
  if(!drivers.has(id))drivers.set(id,{employeeKey:d.employeeKey,siteKey:d.siteKey,month:tally([]),year:tally([]),events:[],duties:{}});
  const held=drivers.get(id).duties;held[month]=(held[month]||0)+1;
 }
 return [...drivers.values()];
}
