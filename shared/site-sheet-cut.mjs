// Site Sheet vs Trip Card reads the attendance register for one site (owner, 6 Dec 2026: "taking lot of time to open").
// Until then the screen was sent the register of every site of the login for the sheet's dates (for a login of all
// sites: every site's month) and compared it in the browser, though the check reads only:
//  - the duty and presence lines at the sheet's site (everyone, also people not in the sheet: "In Pulse-II, not in the sheet"),
//  - the lines at other sites of the people in the sheet ("Sheet P, trip card at another site"),
//  - the locked days of the site, and
//  - the review items (saved cards attendance does not count) of the site and of the people in the sheet.
// cutAnswerToSheet keeps exactly those, so the comparison comes out the same line for line
// (test/site-sheet-cut.test.mjs compares both). It runs on the report worker (server/rules/attendance-read.mjs).
import {canonicalSiteName} from './site-location.mjs';
import {employeeNumber} from './hr-employee-master.mjs';
import {lineNumber} from './attendance-sheet-check.mjs';

// What a cut is asked with: {site, numbers}. numbers: the employee numbers of the sheet's EMP. IDs, in one fixed order,
// so the same sheet asks with the same words (they are part of the kept answer's key).
export function sheetCut(site,ids){
 return {site:canonicalSiteName(site),numbers:[...new Set((Array.isArray(ids)?ids:[]).map(employeeNumber).filter(Boolean))].sort()};
}

// What a cut keeps, as tests of one line: here (the line is at the sheet's site), line (a duty or presence line the check
// reads) and exception (a review item it reads). The week built for a sheet's own site (server/rules/site-sheet-week.mjs)
// asks the same tests, so it can never keep less than the cut does.
export function sheetCutTests(cut){
 const siteKey=canonicalSiteName(cut?.site),numbers=new Set((cut?.numbers||[]).map(String));
 const here=row=>canonicalSiteName(row?.siteKey||row?.site)===siteKey;
 return {siteKey,numbers,here,line:row=>here(row)||numbers.has(lineNumber(row)),exception:row=>here(row)||numbers.has(employeeNumber(row?.employeeId))};
}

export function cutAnswerToSheet(answer,cut){
 const {siteKey,numbers,line,exception}=sheetCutTests(cut);
 const siteOfKey=key=>canonicalSiteName(String(key).slice(0,String(key).lastIndexOf('|')));
 return {filters:answer.filters,sheetCut:{site:siteKey,people:numbers.size},
  lockedDays:(answer.lockedDays||[]).filter(key=>siteOfKey(key)===siteKey),
  otDuties:(answer.otDuties||[]).filter(line),attendanceEquipment:(answer.attendanceEquipment||[]).filter(line),
  exceptions:(answer.exceptions||[]).filter(exception),
  generatedAt:answer.generatedAt};
}

// Owner, 17 Dec 2026, on a Dudhichua OC sheet whose P days were orange ("no trip card") for people who had worked at
// another site, purple for a login of every site: "Yes, show them". The register reads only the sites of the login, so a
// login of one site never saw a sheet person's duty at another site. The check of a login of some sites is now read as
// for every site and then cut here to the login:
//  - the lines at the login's sites, the review items there and the sheet site's locked days, as before;
//  - a line at a site the login does not have, only when it is a person of the sheet, and only its date, site, shift, the
//    person and the kind of log book (VLB / ELB / LMV, so a per-log-book sheet still places it), never the trip card or
//    log book numbers, the vehicle, the batch, the trips or the hours;
//  - nothing else of such a site (its review items, its own people).
// allowed(site): the login may see that site (siteAllowed with the login's scope).
const BOOK_KINDS=new Set(['VLB','ELB','LMV']);
const kindsOf=line=>{
 const listed=Array.isArray(line?.logBooks)&&line.logBooks.length?line.logBooks:String(line?.logBook||line?.machineBook||'').split(/\s*[;+]\s*/);
 return [...new Set(listed.map(value=>String(value??'').trim().toUpperCase()).filter(value=>BOOK_KINDS.has(value)))];
};
export function outsideLoginLine(line){
 const kept={};
 for(const field of ['date','shift','site','siteKey','employeeKey','employeeId','caliberCode','employeeName','source'])if(line?.[field]!==undefined)kept[field]=line[field];
 return {...kept,logBooks:kindsOf(line),outsideLogin:true};
}
export function limitSheetAnswerToLogin(answer,cut,allowed){
 const {numbers}=sheetCutTests(cut);
 const lineAllowed=row=>allowed(row?.siteKey||row?.site)||allowed(row?.site);
 let outside=0;
 const lines=rows=>(rows||[]).flatMap(row=>{
  if(lineAllowed(row))return [row];
  if(!numbers.has(lineNumber(row)))return [];
  outside++;return [outsideLoginLine(row)];
 });
 const otDuties=lines(answer.otDuties),attendanceEquipment=lines(answer.attendanceEquipment);
 return {...answer,otDuties,attendanceEquipment,
  lockedDays:(answer.lockedDays||[]).filter(key=>allowed(String(key).slice(0,String(key).lastIndexOf('|')))),
  exceptions:(answer.exceptions||[]).filter(lineAllowed),
  sheetCut:{...(answer.sheetCut||{}),outsideLogin:outside}};
}
