// Site Sheet vs Trip Card: the run behind the screen (src/site-sheet-trip-card.jsx). The sheet is read and compared exactly
// as Attendance Sheet Mismatch did it (shared/attendance-sheet-check.mjs); the date by shift lines of both ways are
// added (shared/site-sheet-days.mjs), on screen and as three more sheets of the Excel. Kept apart from the screen so it
// runs in a test without a browser.
//
// Owner, 24 Nov 2026: Pulse-II is read once for the sheet's dates; the log book tab (VLB / ELB / LMV), the batch and From /
// To then work on what was read, at once, with no second read. Every trip card attendance of the selection is judged
// against the sheet (shared/trip-card-attendance.mjs): the OK ones are counted, only the ones that need attention listed.
import {attendanceSheetWorkbook,checkAttendanceSheet,sheetReadRange} from '../shared/attendance-sheet-check.mjs';
import {otherBookSheet,sheetDayLines,sheetDaySheets,selectDayLines} from '../shared/site-sheet-days.mjs';
import {batchChoices,cardAttendances,cardSheets,cardSummary,judgeCards,logBookCounts,selectCards,sheetMarks} from '../shared/trip-card-attendance.mjs';
import {buildXlsxSheetsWorkbook} from '../shared/report-xlsx.mjs';
import {resultSheet} from '../shared/site-sheet-saved.mjs';
import {fixesSheet} from '../shared/site-sheet-fix.mjs';
import {formatDisplayDateTime} from '../shared/date-time-format.mjs';
import {sheetApi,todayIst} from './attendance-sheet-run.mjs';

// The sheet with only the dates from..to compared (the other dates stay in the sheet, not compared).
export function limitSheet(sheet,from,to){
 if(!from&&!to)return sheet;
 const keep=date=>(!from||date>=from)&&(!to||date<=to);
 return {...sheet,filledDates:sheet.filledDates.filter(keep),missingDates:sheet.missingDates.filter(keep)};
}

// Reads Pulse-II once for the dates of the sheet. Returns {range, attendance, master}.
// 6 Dec 2026: the attendance is asked for this site and the sheet's people only (shared/site-sheet-cut.mjs), not the
// register of every site of the login; a saved check of a login of all sites took minutes to open.
// fresh: the read right after an OTP change. The server then neither gives the answer it finished seconds ago nor joins a
// read still running: both were read before the change.
export async function readSiteSheetData({sheet,site,session,today=todayIst(),read=sheetApi,fresh=false}){
 const range=sheetReadRange(sheet,today);
 if(!range)throw Error('No date of this sheet can be compared: Pulse-II holds attendance from 01-11-2026 up to today.');
 const [attendance,master]=await Promise.all([
  read('/api/reports/manpower/attendance-sheet/duties',session,{method:'POST',body:JSON.stringify({site,from:range.from,to:range.to,ids:sheet.people.map(person=>person.id),...(fresh?{fresh:true}:{})})}),
  read('/api/reports/manpower/attendance-sheet/people',session,{method:'POST',body:JSON.stringify({site,ids:sheet.people.map(person=>person.id)})}),
 ]);
 return {range,attendance,master};
}

// Owner, 24 Nov 2026: three ways to choose what is seen. Date to date: From / To, every batch. Batch wise: one batch on
// every date read. Batch + dates: a batch within From / To. selectionOf turns the screen's choice into siteSheetView's.
export const SELECT_BY=[{key:'dates',label:'Date to date'},{key:'batch',label:'Batch wise'},{key:'both',label:'Batch + dates'}];
export function selectionOf({by='dates',from='',to='',logBook='',batch=''}){
 if(by==='batch')return {logBook,batch,from:'',to:''};
 if(by==='both')return {logBook,batch,from,to};
 return {logBook,batch:'',from,to};
}

// The log books of a Pulse-II duty line. A zero-trip entry has no card: it takes the log book of its machine (machineBook).
const split=value=>String(value??'').split(/\s*[;+]\s*/).map(part=>part.trim()).filter(Boolean);
export const lineBooks=line=>Array.isArray(line.logBooks)&&line.logBooks.length?line.logBooks:split(line.logBook).length?split(line.logBook):split(line.machineBook);
// The duties of one log book, and the duties of the other two (owner, 24 Nov 2026: the sheet of each log book is uploaded
// and checked apart). A duty on two log books in one shift ("VLB + ELB") counts for both. A duty with no log book at all
// (a zero-trip entry that names no machine) cannot be placed, so it counts as presence under every log book.
export function linesOfBook(lines,book){
 const own=[],other=[];
 for(const line of lines){
  const books=lineBooks(line);
  if(!books.length||books.includes(book))own.push(books.length&&!line.logBooks?.length?{...line,logBooks:books}:line);
  else other.push(line.logBooks?.length?line:{...line,logBooks:books});
 }
 return {own,other};
}

// What the screen shows for a selection. from/to: '' = the whole range read; batch: '' = all.
// sheetBook: VLB | ELB | LMV = the sheet was uploaded as the sheet of that log book and is compared with its trip cards only.
// logBook:   '' | VLB | ELB | LMV, only without sheetBook: one sheet for every log book, seen through one log book.
// decided: the days decided for the Final Attendance Roster on this screen with the Director OTP ({'number|date': decision});
// such a day agrees and is no mismatch line (owner, 15 Dec 2026).
export function siteSheetView({sheet,data,site,from='',to='',logBook='',batch='',sheetBook='',today=todayIst(),decided={}}){
 const {range,attendance,master}=data;
 const lo=from&&from>range.from?from:range.from,hi=to&&to<range.to?to:range.to;
 const everyLine=[...(attendance.otDuties||[]),...(attendance.attendanceEquipment||[])];
 const {own:pulseLines,other:otherLines}=sheetBook?linesOfBook(everyLine,sheetBook):{own:everyLine,other:[]};
 const seen=sheetBook?'':logBook;
 const result=checkAttendanceSheet({sheet:limitSheet(sheet,lo,hi),site:master.site||site,lines:pulseLines,otherLines,logBook:sheetBook,lockedDays:attendance.lockedDays||[],
  people:master.people||[],sitePeople:master.sitePeople||[],today,uncounted:attendance.exceptions||[],decided});
 const allLines=sheetDayLines(result),lines=selectDayLines(allLines,{logBook:seen,batch});
 // The trip cards of the compared (locked) dates at this site, judged against the sheet.
 const judgedDates=new Set(result.dates.judged);
 const cards=cardAttendances(pulseLines,{site:result.site,from:lo,to:hi}).filter(c=>judgedDates.has(c.date));
 const judged=judgeCards(selectCards(cards,{logBook:seen,batch}),{sheet:sheetMarks(result)});
 return {result,range,from:lo,to:hi,logBook:sheetBook||logBook,sheetBook,batch,allLines,lines,cards,judged,summary:cardSummary(judged),
  logBooks:logBookCounts(cards),batches:batchChoices(cards,seen)};
}

// The Excel of a selection: the site's own sheet coloured, the trip cards that need attention and the OK ones, the date by
// shift sheets, then the corrections, who is not in the sheet and the summary.
export function siteSheetWorkbook(view,{fileName='',build=buildXlsxSheetsWorkbook,checkedAt=formatDisplayDateTime(new Date()),resultFirst=false,sortedLines={},decisions={},fixes={}}={}){
 const {result}=view,book=attendanceSheetWorkbook(result,{fileName,checkedAt});
 const choice=[view.logBook||'All log books',view.batch?'batch '+view.batch:''].filter(Boolean).join(' · ');
 // resultFirst (owner, 5 Dec 2026): the RESULT sheet opens the workbook, the verdict before the nine sheets of detail.
 const detail=[book.sheets[0],...cardSheets(view.judged,{title:result.site+' · '+choice,withSheet:true}),...sheetDaySheets(result,view.lines),...(view.sheetBook?[otherBookSheet(result)]:[]),...book.sheets.slice(1),...(fixesSheet(result,fixes)?[fixesSheet(result,fixes)]:[])];
 // With RESULT first, every other sheet gets a line at the top that goes back to it.
 const sheets=resultFirst?[resultSheet(view,{sortedLines,decisions,fixes,fileName,checkedAt}),...detail.map(sheet=>({...sheet,backTo:'RESULT'}))]:detail;
 const siteSlug=result.site.replace(/[^A-Za-z0-9]+/g,'-').replace(/^-|-$/g,''),compared=result.dates.compared;
 const tag=[view.logBook,view.batch].filter(Boolean).join('-').replace(/[^A-Za-z0-9]+/g,'-');
 return {title:book.title,blob:build(book.title,sheets),
  name:`Site-sheet-vs-trip-card-${siteSlug}${tag?'-'+tag:''}-${compared[0]||view.from}-to-${compared.at(-1)||view.to}.xlsx`};
}

// Read, compare the whole sheet and build the Excel. Returns {result, lines, range, title, blob, name, data, view}.
// read, build: the server read and the workbook builder; a test passes its own.
export async function runSiteSheetCheck({sheet,fileName,site,session,sheetBook='',today=todayIst(),read=sheetApi,build=buildXlsxSheetsWorkbook}){
 const data=await readSiteSheetData({sheet,site,session,today,read});
 const view=siteSheetView({sheet,data,site,sheetBook,today});
 const book=siteSheetWorkbook(view,{fileName,build});
 return {...book,result:view.result,lines:view.lines,range:data.range,data,view};
}
