// OT & Multiple Duties › Duties at another site (MIS, 26 Dec 2026, "Point 01 - Other Site OT Details in MIS"; told the
// build, "Yes, build it ... every other-site duty with shift, trips, hours, Allowed by").
//
// A Dudhichua West driver who works a shift at Dudhichua East is on an East card. A login of West alone reads only West's
// cards, so its MIS team could not see that duty or check its OT; HR Pulse could (Trip card and logbook › At another site).
// This list gives the MIS the same: every duty on a card of a site other than the person's own site on that date, shown
// under the own site.
//
//  - Own site: the Employee Master's site on the duty's date (employeeSiteOn, so a duty at the old site before a permanent
//    move is not listed). A number the Employee Master does not hold, or holds at two sites, is counted and left out, never
//    guessed. A shared (dummy) or retired ID is not a person.
//  - Allowed by: the one-date OTP at the card (mis_employee_day_works), else HR Pulse's "Working at another site" entry
//    covering the date at that site, else "No entry". With an entry the Final Attendance Roster counts the duty at the own
//    site (dutySiteRule in shared/hr-deputations.mjs); with none it stays on the roster of the site worked at.
//  - It only shows. No card, attendance, roster or pay is changed, and the OT colours of the steps above are not touched.
//
// What a login gets (allowed(site)): a duty is listed when the person's own site or the site worked at is the login's. The
// duty's shift, kind of log book, trips and hours are always given (that is what was asked); the vehicle and the card
// number only when the site worked at is the login's own.
import {canonicalSiteName} from './site-location.mjs';
import {displaySiteName} from './region-scope.mjs';
import {employeeNumber,recordNumber,isDummyNumber} from './hr-employee-master.mjs';
import {retiredEmployeeId} from './dummy-employee-ids.mjs';
import {employeeSiteOn} from './employee-site-moves.mjs';
import {lineNumber} from './attendance-sheet-check.mjs';
import {shiftChoiceLabel} from './report-filter-options.mjs';

const text=value=>String(value??'').trim();
const isDay=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value??''));
const dmy=day=>isDay(day)?day.slice(8)+'-'+day.slice(5,7)+'-'+day.slice(0,4):text(day);
const siteLabel=site=>displaySiteName(site)||text(site);
const byName=(a,b)=>String(a).localeCompare(String(b),'en',{numeric:true});
const shiftName=code=>shiftChoiceLabel(code)||text(code)||'Shift not on card';
const figure=value=>value===null||value===undefined||value===''||!Number.isFinite(Number(value))?null:Math.round(Number(value)*100)/100;

export const OTHER_SITE_ALLOWED=Object.freeze({day:'This date only (OTP)',hr:'HR Pulse entry',none:'No entry'});
// The Employee Master fields the own site is read from (the route reads only these).
export const OTHER_SITE_PEOPLE_FIELDS=Object.freeze(['caliberId','employeeId','caliberCode','trialId','site','location','currentLocation','siteMoves']);

// number → the Employee Master lines that hold it (a joined trial candidate keeps the TF number too).
function peopleIndex(people){
 const index=new Map();
 for(const record of Array.isArray(people)?people:[]){
  for(const number of new Set([recordNumber(record||{}),employeeNumber(record?.trialId)].filter(Boolean))){
   if(!index.has(number))index.set(number,[]);
   index.get(number).push(record);
  }
 }
 return index;
}
// The entry that lets `number` work at `workKey` on `date`: {how, label, by} or null.
function entryIndex(dayWorks,deputations){
 const days=new Map(),ranges=new Map();
 for(const row of Array.isArray(dayWorks)?dayWorks:[]){
  const number=employeeNumber(row?.employee_number)||employeeNumber(row?.employee_ref),workKey=canonicalSiteName(row?.work_site),date=text(row?.work_date).slice(0,10);
  if(number&&workKey&&isDay(date))days.set(number+'|'+workKey+'|'+date,{how:'day',label:OTHER_SITE_ALLOWED.day,by:(Array.isArray(row?.approved_by)?row.approved_by:[]).map(text).filter(Boolean).join(', ')});
 }
 for(const d of Array.isArray(deputations)?deputations:[]){
  const number=employeeNumber(d?.number)||employeeNumber(d?.employeeCode),workKey=d?.workKey||canonicalSiteName(d?.workSite);
  if(!number||!workKey||!isDay(d?.from)||!isDay(d?.to)||d.oneDay)continue;
  const key=number+'|'+workKey;
  if(!ranges.has(key))ranges.set(key,[]);
  ranges.get(key).push(d);
 }
 return (number,workKey,date)=>{
  const day=days.get(number+'|'+workKey+'|'+date);
  if(day)return day;
  const range=(ranges.get(number+'|'+workKey)||[]).find(d=>d.from<=date&&date<=d.to);
  return range?{how:'hr',label:OTHER_SITE_ALLOWED.hr+' '+dmy(range.from)+' to '+dmy(range.to),by:''}:null;
 };
}
const work=line=>{
 const trips=figure(line.trips),hours=figure(line.hours);
 return [trips===null?'':trips+(trips===1?' trip':' trips'),hours===null?'':hours+' h'].filter(Boolean).join(' · ');
};

/**
 * lines: the duty lines of the OT answer read for every site (otDuties). people: Employee Master lines.
 * dayWorks: lines of mis_employee_day_works. deputations: HR Pulse's entries (cleanDeputations).
 * allowed(site): may this login see that site?
 * Gives {duties, sites, counts}: the duties (date, then own site, then name), one line per own site, and what was left out.
 */
export function otherSiteDuties({lines=[],people=[],dayWorks=[],deputations=[],allowed=()=>true}={}){
 const index=peopleIndex(people),entryOf=entryIndex(dayWorks,deputations);
 const numbered=[];
 for(const line of Array.isArray(lines)?lines:[]){
  const number=lineNumber(line);
  if(!number||isDummyNumber(number)||retiredEmployeeId({employeeId:line?.employeeId,caliberId:line?.caliberCode})||!isDay(line?.date))continue;
  numbered.push({line,number,siteKey:canonicalSiteName(line.siteKey||line.site)});
 }
 // Every duty of a person on a date, at any site: the other duties of the day are named beside an other-site duty.
 const sameDay=new Map();
 for(const item of numbered){const key=item.number+'|'+item.line.date;if(!sameDay.has(key))sameDay.set(key,[]);sameDay.get(key).push(item);}
 const duties=[],unknown=new Set(),undecided=new Set();
 for(const item of numbered){
  const {line,number,siteKey}=item,records=index.get(number);
  if(!records){unknown.add(number);continue;}
  const owns=new Map();
  for(const record of records){const site=employeeSiteOn(record,line.date),key=canonicalSiteName(site);if(key&&!owns.has(key))owns.set(key,siteLabel(site));}
  if(!owns.size){unknown.add(number);continue;}
  // One of the number's lines is at the site of the card: the duty is at an own site.
  if(owns.has(siteKey))continue;
  if(owns.size>1){undecided.add(number);continue;}
  const [[ownKey,ownSite]]=owns,workSite=siteLabel(line.site||line.siteKey);
  const ownIn=allowed(ownSite)||allowed(ownKey),workIn=allowed(workSite)||allowed(siteKey);
  if(!ownIn&&!workIn)continue;
  const entry=entryOf(number,siteKey,line.date);
  const others=(sameDay.get(number+'|'+line.date)||[]).filter(other=>other!==item)
   .sort((a,b)=>byName(a.line.shift,b.line.shift)||byName(a.line.site,b.line.site));
  const second=others.some(other=>text(other.line.shift)!==text(line.shift));
  const otherDuties=others.map(other=>[shiftName(other.line.shift)+' at '+siteLabel(other.line.site||other.line.siteKey),work(other.line)].filter(Boolean).join(' · ')).join('; ');
  const counted=entry?'Counted at '+ownSite+' ('+(entry.how==='day'?'one-date OTP':'HR Pulse entry')+')'+(second?' · second shift of the day: OT there':'')
   :'No entry: counted at '+workSite+', not at '+ownSite+(second?' · second shift of the day, not OT at '+ownSite:'');
  const logBooks=Array.isArray(line.logBooks)?line.logBooks.filter(Boolean):[];
  duties.push({id:number+'|'+siteKey+'|'+line.date+'|'+text(line.shift),number,date:line.date,shift:text(line.shift),shiftName:shiftName(line.shift),
   employeeId:text(line.employeeId)||text(line.caliberCode)||number,employeeName:text(line.employeeName),category:text(line.category),
   ownSite,ownKey,workSite,workKey:siteKey,logBook:logBooks.join(' + ')||text(line.logBook),trips:figure(line.trips),hours:figure(line.hours),
   allowedBy:entry?entry.label:OTHER_SITE_ALLOWED.none,how:entry?entry.how:'none',approvedBy:entry?.by||'',
   otherDuties,second,counted,
   // The vehicle and the card numbers only of a site the login has.
   doors:workIn?text(line.doors):'',books:workIn?text(line.books):''});
 }
 duties.sort((a,b)=>a.date.localeCompare(b.date)||byName(a.ownSite,b.ownSite)||byName(a.employeeName,b.employeeName)||byName(a.shift,b.shift));
 return {duties,sites:otherSiteDutySites(duties,allowed),counts:{duties:duties.length,people:new Set(duties.map(d=>d.number)).size,unknown:unknown.size,undecided:undecided.size}};
}

/** One line per own site the login may see, then All sites: people, duties, with and without an entry, second shifts, worked at. */
export function otherSiteDutySites(duties,allowed=()=>true){
 const groups=new Map();
 for(const duty of duties){
  if(!(allowed(duty.ownSite)||allowed(duty.ownKey)))continue;
  if(!groups.has(duty.ownKey))groups.set(duty.ownKey,{key:duty.ownKey,site:duty.ownSite,list:[]});
  groups.get(duty.ownKey).list.push(duty);
 }
 const tally=(id,key,site,list,total=false)=>{
  const at=new Map();for(const duty of list)at.set(duty.workSite,(at.get(duty.workSite)||0)+1);
  return {id,key,site,...(total?{total:true}:{}),people:new Set(list.map(d=>d.number)).size,duties:list.length,withEntry:list.filter(d=>d.how!=='none').length,noEntry:list.filter(d=>d.how==='none').length,
   second:list.filter(d=>d.second).length,workedAt:total?'':[...at].sort((a,b)=>b[1]-a[1]||byName(a[0],b[0])).map(([name,n])=>name+' '+n).join(' · ')};
 };
 const rows=[...groups.values()].map(g=>tally('own-'+g.key,g.key,g.site,g.list)).sort((a,b)=>b.duties-a.duties||byName(a.site,b.site));
 const listed=[...groups.values()].flatMap(g=>g.list);
 return rows.length>1?[...rows,tally('own-all','','All sites',listed,true)]:rows;
}
