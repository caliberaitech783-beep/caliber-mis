// Many people, one request (owner, 4 Dec 2026: "give option to make multiple A to P and P to A with single OTP"): the
// lines of an Excel sheet read as corrections of the Final Attendance Roster. Used by the browser; the server checks every
// line again (correctMany in server/routes/final-roster.mjs).
// Columns, found by their headings in the first ten rows: Employee ID · Date · Change to (A or P) · Reason (1 to 6, or the
// reason's own words) · Remark. Name and any other column are ignored.
import {trialKey} from './trial-id.mjs';
import {CORRECTION_REASONS,CORRECTION_REMARK_MIN,CORRECTION_BATCH_MAX,correctionTarget,correctionMark} from './roster-correction.mjs';
import {readJoiningDate} from './joining-date.mjs';

const text=value=>value===null||value===undefined?'':String(value).trim();
const key=value=>text(value).toUpperCase().replace(/[^A-Z0-9]/g,'');
const HEADINGS={
 employee:['EMPLOYEEID','EMPID','EMPLOYEECODE','EMPCODE','CALIBERID','EMPLOYEENO','ID'],
 date:['DATE','DAY','ATTENDANCEDATE','DUTYDATE'],
 to:['CHANGETO','CHANGE','MAKE','TO','NEWMARK','MARK','STATUS'],
 reason:['REASON','REASONNO','REASONNUMBER','REASONNO16'],
 remark:['REMARK','REMARKS','NOTE'],
};
export const CORRECTION_SHEET_HEADINGS=['Employee ID','Date','Change to (A or P)','Reason (1 to 6)','Remark'];
export function correctionTemplateSheets(){
 // Owning the report builder's serial contract key on the first external field keeps
 // the upload schema at exactly five columns without changing any other report export.
 const columns=CORRECTION_SHEET_HEADINGS.map((label,index)=>({key:index===0?'__rowNumber':undefined,label,text:true}));
 return [
  {name:'Corrections',title:'Final Attendance Correction Upload',headerRows:[['Fill this sheet, then upload it in Final Attendance. One employee and date per row.'],['Date: DD-MM-YYYY · Change to: A or P · Reason: 1 to 6 · Remark: minimum 10 characters.']],columns,rows:[]},
  {name:'Example - do not upload',title:'Example only — copy the format, not this row',headerRows:[['EXAMPLE ONLY — do not upload this sheet. Enter real corrections in the Corrections sheet.']],columns,rows:[['CMLL20658','09-11-2026','P','3','Biometric punch was not recorded']]},
  {name:'Instructions',title:'How to complete the correction template',columns:[{key:'__rowNumber',label:'Field',text:true},{label:'Rule',text:true}],rows:[
   ['Employee ID','Required. Must match the HR Employee ID on this site roster.'],
   ['Date','Required. Use DD-MM-YYYY and a date in the selected roster month.'],
   ['Change to (A or P)','Required. Enter only A (Absent) or P (Present).'],
   ['Reason (1 to 6)','Required. Enter only a valid reason number 1 to 6 shown on the upload page.'],
   ['Remark','Required. Minimum 10 characters; state who verified it and what happened.'],
   ['Duplicate rows','Only one row per Employee ID and date.'],
  ]},
 ];
}
const numberOf=value=>{if(trialKey(value))return trialKey(value);const m=text(value).toUpperCase().replace(/[\s-]+/g,'').match(/^(?:CMPL|CMLL)?0*(\d{1,9})$/);return m?m[1]:'';};
const toOf=value=>{const k=key(value);return ['A','ABSENT','AB'].includes(k)?'A':['P','PRESENT','PR'].includes(k)?'P':'';};
// The reason: its number in the list of that direction (1 to 6), or its own words.
const reasonOf=(value,to)=>{
 const list=CORRECTION_REASONS[to]||[],raw=text(value),n=Number(raw.replace(/\.0+$/,''));
 if(/^\d(\.0+)?$/.test(raw)&&n>=1&&n<=list.length)return list[n-1];
 return list.find(reason=>key(reason)===key(raw))||'';
};

// rows: the sheet as arrays of cells. people: the roster's people ({number,employeeId,name,days:{date:{mark}}}).
// days: the roster's dates. → {items:[{date,number,to,reason,remark,name,employeeId,from,row}], problems:[{row,employeeId,date,why}], found}
export function readCorrectionSheet(rows,{people=[],days=[]}={}){
 const list=Array.isArray(rows)?rows:[],items=[],problems=[];
 const headingRow=list.slice(0,10).findIndex(row=>Array.isArray(row)&&row.some(cell=>HEADINGS.employee.includes(key(cell)))&&row.some(cell=>HEADINGS.date.includes(key(cell))));
 if(headingRow<0)return {items,problems,found:false};
 const column={};
 list[headingRow].forEach((cell,index)=>{const k=key(cell),field=Object.keys(HEADINGS).find(f=>column[f]===undefined&&(HEADINGS[f].includes(k)||(f==='to'&&k.startsWith('CHANGE'))||(f==='reason'&&k.startsWith('REASON'))||(f==='remark'&&k.startsWith('REMARK'))));if(field)column[field]=index;});
 const byNumber=new Map(people.map(person=>[text(person.number),person])),inMonth=new Set(days),seen=new Set();
 list.slice(headingRow+1).forEach((cells,index)=>{
  if(!Array.isArray(cells)||!cells.some(cell=>text(cell)))return;
  const row=headingRow+index+2,at=field=>column[field]===undefined?'':cells[column[field]];
  const employeeId=text(at('employee')),number=numberOf(employeeId),rawDate=at('date'),date=readJoiningDate(rawDate),to=toOf(at('to'));
  const bad=why=>problems.push({row,employeeId,date:date||text(rawDate instanceof Date?rawDate.toISOString().slice(0,10):rawDate),why});
  if(!number)return bad('Employee ID not understood.');
  const person=byNumber.get(number);
  if(!person)return bad('Not on this site\'s roster in the month.');
  if(!date)return bad('Date not understood. Write it DD-MM-YYYY.');
  if(!inMonth.has(date))return bad('The date is not a day of this roster.');
  if(!to)return bad('Change to: write A (Absent) or P (Present).');
  const from=correctionMark(person.days?.[date]),target=correctionTarget(from);
  if(!target)return bad(`The day is ${from||'blank'}: only a Present, Half day or Absent day is changed here.`);
  if(target!==to)return bad(to==='A'?'The day is already Absent.':'The day is already Present.');
  const reason=reasonOf(at('reason'),to);
  if(!reason)return bad(`Reason: write a number 1 to ${CORRECTION_REASONS[to].length} of the ${to==='A'?'Present to Absent':'Absent to Present'} list.`);
  const remark=text(at('remark'));
  if(remark.length<CORRECTION_REMARK_MIN)return bad(`Remark: at least ${CORRECTION_REMARK_MIN} letters.`);
  if(seen.has(number+'|'+date))return bad('This person and date are twice in the file.');
  seen.add(number+'|'+date);
  items.push({date,number,to,reason,remark:remark.slice(0,500),name:text(person.name),employeeId:text(person.employeeId)||employeeId,from,row});
 });
 if(items.length>CORRECTION_BATCH_MAX)problems.push({row:0,employeeId:'',date:'',why:`A request holds at most ${CORRECTION_BATCH_MAX} days; the file has ${items.length}. Send it in parts.`});
 return {items,problems,found:true};
}

// The people of a date who can be changed one way: to 'A' (Present or Half day now) or 'P' (Absent now).
export const peopleToChange=(people=[],date,to)=>people.filter(person=>correctionTarget(correctionMark(person.days?.[date]))===to);
