// The two site-wise pay lists (owner, 4 Dec 2026, points 2 and 3 of "PH MASTER MODULE"):
//   no-ph        "PH exclusion": the people of a site who get no public holiday. Sanctioned by the OTP of the site's RHR.
//                No PH at all: a holiday not worked is not paid (on duty 9 Nov, Diwali on 8 Nov: paid only for 9 Nov), and a
//                holiday worked is paid as the day worked, with no ex-gratia. The same as Site Staff (salaryLine, phPaid false).
//   mess-exempt  "Mess exemption": the people of a site who pay no mess in salary. Sanctioned only by Mohit Chadda's OTP.
// A list is uploaded as an Excel of Employee ID and Name and is the site's WHOLE list: who is new is added, who is not in
// the file is removed. Nothing changes until the OTP is entered; every OTP is valid 60 minutes.
// Server: server/routes/pay-lists.mjs. Applied in the salary sheet: server/routes/salary.mjs → salaryLine.
import {PH_OTP_NAME,PH_OTP_MINUTES} from './ph-master.mjs';

export const PAY_LISTS=Object.freeze({
 'no-ph':Object.freeze({label:'No-PH list',effect:'no public holiday is paid',otp:'rhr',otpName:'the RHR of the site'}),
 'mess-exempt':Object.freeze({label:'Mess exemption list',effect:'no mess is deducted',otp:'owner',otpName:PH_OTP_NAME}),
});
export const PAY_LIST_KINDS=Object.freeze(Object.keys(PAY_LISTS));
export const PAY_LIST_OTP_MINUTES=PH_OTP_MINUTES;
export const PAY_LIST_MAX=3000;
export const PAY_LIST_HEADINGS=Object.freeze(['Employee ID','Name']);
export const payListExpiresAt=(now=Date.now())=>new Date(now+PAY_LIST_OTP_MINUTES*60000).toISOString();

const text=value=>value===null||value===undefined?'':String(value).trim();
const key=value=>text(value).toUpperCase().replace(/[^A-Z0-9]/g,'');
const ID_HEADINGS=['EMPLOYEEID','EMPID','EMPLOYEECODE','EMPCODE','CALIBERID','CALIBERCODE','EMPLOYEENO','ID'];
const NAME_HEADINGS=['NAME','EMPLOYEENAME','EMPNAME'];
export const payListNumber=value=>{const m=text(value).toUpperCase().replace(/[\s-]+/g,'').replace(/\.0+$/,'').match(/^(?:CMPL|CMLL)?0*(\d{1,9})$/);return m?m[1]:'';};

// rows: the sheet as arrays of cells → {people:[{number,employeeId,name,row}],problems:[{row,employeeId,why}],found}.
// The heading row (Employee ID; Name is optional) is looked for in the first ten rows.
export function readPayListSheet(rows){
 const list=Array.isArray(rows)?rows:[],people=[],problems=[];
 const headingRow=list.slice(0,10).findIndex(row=>Array.isArray(row)&&row.some(cell=>ID_HEADINGS.includes(key(cell))));
 if(headingRow<0)return {people,problems,found:false};
 const idAt=list[headingRow].findIndex(cell=>ID_HEADINGS.includes(key(cell))),nameAt=list[headingRow].findIndex(cell=>NAME_HEADINGS.includes(key(cell)));
 const seen=new Set();
 list.slice(headingRow+1).forEach((cells,index)=>{
  if(!Array.isArray(cells)||!cells.some(cell=>text(cell)))return;
  const row=headingRow+index+2,employeeId=text(cells[idAt]),number=payListNumber(employeeId),name=nameAt<0?'':text(cells[nameAt]).slice(0,120);
  if(!number)return problems.push({row,employeeId,why:'Employee ID not understood.'});
  if(seen.has(number))return problems.push({row,employeeId,why:'This Employee ID is twice in the file.'});
  seen.add(number);people.push({number,employeeId:'CMPL'+number,name,row});
 });
 if(people.length>PAY_LIST_MAX)problems.push({row:0,employeeId:'',why:`A list holds at most ${PAY_LIST_MAX} people; the file has ${people.length}.`});
 return {people,problems,found:true};
}

// now, next: [{number,name}] → who the new list adds, who it removes and who stays.
export function payListChange(now=[],next=[]){
 const before=new Map(now.map(p=>[text(p.number),p])),after=new Map(next.map(p=>[text(p.number),p]));
 return {added:next.filter(p=>!before.has(text(p.number))),removed:now.filter(p=>!after.has(text(p.number))),kept:next.filter(p=>before.has(text(p.number)))};
}

const OTP_LINES=20;
const named=(people,sign)=>{const shown=people.slice(0,OTP_LINES),more=people.length-shown.length;return [...shown.map(p=>`${sign} CMPL${p.number} ${text(p.name)}`.trim()),...(more>0?[`… and ${more} more`]:[])];};
// The OTP message: the list, the site, how many people it adds and removes, and who they are.
export function payListOtpText({kind,site,requestedBy,added=[],removed=[],total=0,otp}){
 const list=PAY_LISTS[kind];
 return [`Pulse-II ${list.label}`,`${site} · ${total} ${total===1?'person':'people'} after this change`,`For these people ${list.effect}.`,`Asked by: ${requestedBy}`,'',
  `Added: ${added.length}`,...named(added,'+'),`Removed: ${removed.length}`,...named(removed,'−'),'',
  `OTP: ${otp}`,`Valid ${PAY_LIST_OTP_MINUTES} minutes, single use. Give it only if the list above is right.`].join('\n');
}
