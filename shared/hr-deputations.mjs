// Working at another site (owner, 8 Dec 2026, HR Pulse step C): "if any user id from dudhichua east ob ... goes to
// work in jayant ob ... i need that punches or trip card shifting to his location", then "dont change any thing
// else". HR Pulse keeps the entries (Attendance Management › Biometric Attendance › Working at another site, saved with
// a Director's OTP) and sends those in force at /api/integrations/mis/deputations (caliber-hr server/mis-deputations.mjs):
// {number, employeeCode, name, homeSite, workSite, from, to}.
//
// On the dates of an entry:
//  - a card at the work site may carry the person without the permanent site move (employeeAtLocation in
//    shared/log-book-access.mjs, so the Fetch OTP is not asked and the card saves);
//  - the Final Attendance Roster credits his duties on the work site's cards to his own site and leaves them out of
//    the work site's (server/routes/final-roster.mjs, dutySiteRule below).
// With no entry (or before HR Pulse has been read) the list is empty and nothing changes.
import {employeeNumber,recordNumber} from './hr-employee-master.mjs';
import {canonicalSiteName} from './site-location.mjs';

const text=value=>String(value??'').trim();
const isDay=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value??''));

/** The entries as HR Pulse sent them, kept only when whole: a number, two different sites and a date range. */
export function cleanDeputations(list){
 return (Array.isArray(list)?list:[]).map(d=>({number:employeeNumber(d?.number)||employeeNumber(d?.employeeCode),employeeCode:text(d?.employeeCode),name:text(d?.name),
  homeSite:text(d?.homeSite),workSite:text(d?.workSite),homeKey:canonicalSiteName(d?.homeSite),workKey:canonicalSiteName(d?.workSite),from:text(d?.from),to:text(d?.to)}))
  .filter(d=>d.number&&d.homeKey&&d.workKey&&d.homeKey!==d.workKey&&isDay(d.from)&&isDay(d.to)&&d.from<=d.to);
}

// The list the server holds (server/services/hr-deputations.mjs refreshes it every minute). Empty in the browser.
let held=[];
export const setHrDeputations=list=>{held=cleanDeputations(list);return held;};
export const hrDeputations=()=>held;

/** The entry under which this person works at `location` on `date`, or null. */
export function deputedAt(employee,location,date,list=held){
 const own=Array.isArray(employee?.deputations)?cleanDeputations(employee.deputations):[];
 if(!(list.length||own.length)||!isDay(date))return null;
 const number=recordNumber(employee||{})||employeeNumber(employee?.number),key=canonicalSiteName(location);
 if(!number||!key)return null;
 return [...list,...own].find(d=>d.number===number&&d.workKey===key&&d.from<=date&&date<=d.to)||null;
}

/**
 * The people of a list of choices who have entries: a Map line → the line with its entries (deputations), so the browser,
 * which holds no list of its own, judges them the same way (deputedAt reads employee.deputations).
 */
export function withDeputations(employees,list=held){
 const byNumber=new Map();
 for(const d of list)(byNumber.get(d.number)||byNumber.set(d.number,[]).get(d.number)).push(d);
 const out=new Map();
 if(byNumber.size)for(const e of Array.isArray(employees)?employees:[]){const own=byNumber.get(recordNumber(e||{}));if(own)out.set(e,{...e,deputations:own});}
 return out;
}

/**
 * Which trip card lines belong to the roster of `siteKey` (canonical). number(line) and date(line) read a line.
 * The site's own lines, less those of a person working at this site for another site on the dates of his entry;
 * plus the lines at another site of this site's people working there on the dates of their entry.
 * workSites: the sites whose cards must be read for this roster too.
 */
export function dutySiteRule(siteKey,list,{number,site,date}){
 const coming=list.filter(d=>d.homeKey===siteKey),away=list.filter(d=>d.workKey===siteKey);
 const inside=(d,n,day)=>d.number===n&&d.from<=day&&day<=d.to;
 const here=line=>{
  const lineSite=canonicalSiteName(site(line)),n=number(line),day=text(date(line));
  if(lineSite===siteKey)return !(n&&away.some(d=>inside(d,n,day)));
  return Boolean(n&&coming.some(d=>d.workKey===lineSite&&inside(d,n,day)));
 };
 return {here,workSites:[...new Set(coming.map(d=>d.workKey))]};
}
