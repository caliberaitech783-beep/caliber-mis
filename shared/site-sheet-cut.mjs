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
