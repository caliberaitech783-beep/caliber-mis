// Attendance Sheet Mismatch: reading the uploaded Excel and running the check (the screen is src/attendance-sheet-check.jsx,
// the rules shared/attendance-sheet-check.mjs). Kept apart from the screen so it runs in a test without a browser.
import {DAY_NUMBERS_CODE,attendanceSheetWorkbook,checkAttendanceSheet,parseAttendanceSheet,sheetReadRange} from '../shared/attendance-sheet-check.mjs';
import {buildXlsxSheetsWorkbook} from '../shared/report-xlsx.mjs';
import {formatDisplayDateTime} from '../shared/date-time-format.mjs';
import {OPERATIONAL_START} from '../shared/operational-start.mjs';

export const todayIst=()=>new Date(Date.now()+330*60000).toISOString().slice(0,10);
// The months offered under "Month of this sheet" (src/sheet-month-ask.jsx), the newest first: this month (India time)
// back to the first operating month. None is chosen for the user: the sheet of 1 to 20 is as often this month's as
// last month's, and a sheet read under the wrong month is compared with the wrong trip cards.
const monthBefore=month=>{const year=Number(month.slice(0,4)),m=Number(month.slice(5,7));return m===1?(year-1)+'-12':year+'-'+String(m-1).padStart(2,'0');};
export function sheetMonthChoices(today=todayIst()){
 const first=OPERATIONAL_START.slice(0,7),months=[];
 for(let month=String(today).slice(0,7);/^\d{4}-\d{2}$/.test(month)&&month>=first&&months.length<120;month=monthBefore(month))months.push(month);
 return months;
}

// Every call carries the login's Bearer token: a call without it signs the user out.
export async function sheetApi(url,session,options={}){
 const response=await fetch(url,{...options,headers:{Authorization:'Bearer '+session.token,...(options.body?{'Content-Type':'application/json'}:{})}});
 const payload=await response.json().catch(()=>({}));
 if(!response.ok)throw Error(payload.error||'Pulse-II could not be read. Please try again.');
 return payload;
}

// The first worksheet of the file that is an attendance sheet; hidden and other worksheets are passed over.
// reader: read-excel-file's {default, readSheetNames}; a test passes its own.
// month (YYYY-MM): the month the user chose for a sheet whose date headings are only day numbers (owner, 6 Dec 2026).
// A worksheet with full dates is always taken first, whatever the month; only when the file has none is a worksheet of
// day numbers read as that month. With no month such a file is refused with an error whose code is DAY_NUMBERS_CODE: the
// page then asks "Month of this sheet" and reads the file again.
export async function readAttendanceFile(file,reader,{month=''}={}){
 const {default:readXlsxFile,readSheetNames}=reader||await import('read-excel-file');
 let names;
 try{names=await readSheetNames(file);}catch{throw Error('This file could not be opened as an Excel workbook. Save it as Excel Workbook (.xlsx) and upload again.');}
 const refused=[],numbered=[];
 for(const name of names){
  let rows;try{rows=await readXlsxFile(file,{sheet:name});}catch{continue;}
  try{return {sheetName:name,...parseAttendanceSheet(rows)};}
  catch(error){refused.push(error);if(error.code===DAY_NUMBERS_CODE)numbered.push({name,rows});}
 }
 let withMonth=null;
 if(month)for(const {name,rows} of numbered){
  try{return {sheetName:name,...parseAttendanceSheet(rows,{month})};}catch(error){withMonth||=error;}
 }
 // The reason that says most: why the sheet could not be read as the month chosen, else a sheet that is nearly right
 // (day numbers for dates, headings with no line under them).
 const telling=withMonth||refused.find(error=>/day numbers|employee line/.test(error.message))||refused[0];
 if(!telling)throw Error('No worksheet of this file could be read.');
 const error=Error(telling.message);
 if(telling.code)error.code=telling.code;
 throw error;
}

// Reads Pulse-II for the dates of the sheet, compares, and builds the Excel. Returns {result, range, title, blob, name}.
// read, build: the server read and the workbook builder; a test passes its own.
export async function runSheetCheck({sheet,fileName,site,session,today=todayIst(),read=sheetApi,build=buildXlsxSheetsWorkbook}){
 const range=sheetReadRange(sheet,today);
 if(!range)throw Error('No date of this sheet can be compared: Pulse-II holds attendance from 01-11-2026 up to today.');
 const [attendance,master]=await Promise.all([
  read('/api/reports/manpower/attendance?'+new URLSearchParams({from:range.from,to:range.to,view:'attendance'}),session),
  read('/api/reports/manpower/attendance-sheet/people',session,{method:'POST',body:JSON.stringify({site,ids:sheet.people.map(person=>person.id)})}),
 ]);
 const result=checkAttendanceSheet({sheet,site:master.site||site,lines:[...(attendance.otDuties||[]),...(attendance.attendanceEquipment||[])],lockedDays:attendance.lockedDays||[],
  people:master.people||[],sitePeople:master.sitePeople||[],today,uncounted:attendance.exceptions||[]});
 const book=attendanceSheetWorkbook(result,{fileName,checkedAt:formatDisplayDateTime(new Date())});
 // The file is named by the dates compared, as its title is (the read may reach one date further: a date the sheet has no column for).
 const siteSlug=result.site.replace(/[^A-Za-z0-9]+/g,'-').replace(/^-|-$/g,''),compared=result.dates.compared;
 return {result,range,title:book.title,blob:build(book.title,book.sheets),name:`Attendance-sheet-mismatch-${siteSlug}-${compared[0]||range.from}-to-${compared.at(-1)||range.to}.xlsx`};
}
