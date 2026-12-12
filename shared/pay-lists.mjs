// The two site-wise pay lists (owner, 4 Dec 2026, points 2 and 3 of "PH MASTER MODULE"):
//   no-ph        "PH exclusion": the people of a site who get no public holiday. Sanctioned by the OTP of Mohit Chadda / Manish
//                Chadda (5 Dec 2026, owner: "OTP to Mohit and Manish only"; before that the site's RHR, then the RHR and Mohit).
//                No PH at all: a holiday not worked is not paid (on duty 9 Nov, Diwali on 8 Nov: paid only for 9 Nov), and a
//                holiday worked is paid as the day worked, with no ex-gratia. The same as Site Staff (salaryLine, phPaid false).
//   mess-exempt  "Mess exemption": the people of a site who pay no mess in salary. Sanctioned by the OTP of Mohit Chadda / Manish Chadda.
// A list is uploaded as an Excel of Employee ID and Name and is the site's WHOLE list: who is new is added, who is not in
// the file is removed. One person is taken off with the Delete button beside their row (7 Dec 2026), which asks for the
// same OTP for the same list without them. Nothing changes until the OTP is entered; every OTP is valid 60 minutes.
// Server: server/routes/pay-lists.mjs. Applied in the salary sheet: server/routes/salary.mjs → salaryLine.
import {idLabel,trialKey} from './trial-id.mjs';
import {PH_OTP_NAME,PH_OTP_MINUTES} from './ph-master.mjs';
import {otpPeopleNames} from './roster-correction.mjs';
import {formatDisplayDateTime} from './date-time-format.mjs';

export const PAY_LISTS=Object.freeze({
 'no-ph':Object.freeze({label:'No-PH list',effect:'no public holiday is paid',otp:'owner',otpName:PH_OTP_NAME}),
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
export const payListNumber=value=>{if(trialKey(value))return trialKey(value);const m=text(value).toUpperCase().replace(/[\s-]+/g,'').replace(/\.0+$/,'').match(/^(?:CMPL|CMLL)?0*(\d{1,9})$/);return m?m[1]:'';};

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
  seen.add(number);people.push({number,employeeId:idLabel('CMPL',number),name,row});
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
const named=(people,sign)=>{const shown=people.slice(0,OTP_LINES),more=people.length-shown.length;return [...shown.map(p=>`${sign} ${idLabel('CMPL',p.number)} ${text(p.name)}`.trim()),...(more>0?[`… and ${more} more`]:[])];};
// The OTP message: the list, the site, how many people it adds and removes, and who they are.
export function payListOtpText({kind,site,requestedBy,added=[],removed=[],total=0,otp,money='',again=false}){
 const list=PAY_LISTS[kind];
 return [`Pulse-II ${list.label}`,`${site} · ${total} ${total===1?'person':'people'} after this change`,`For these people ${list.effect}.`,`Asked by: ${requestedBy}`,'',
  `Added: ${added.length}`,...named(added,'+'),`Removed: ${removed.length}`,...named(removed,'−'),...(money?['',money]:[]),'',
  ...(again?['OTP SENT AGAIN: the earlier OTP of this request no longer works.']:[]),`OTP: ${otp}`,`Valid ${PAY_LIST_OTP_MINUTES} minutes, single use. Give it only if the list above is right.`].join('\n');
}

// A PDF for every list OTP that passes (owner, 5 Dec 2026, after the Mess exemption list of Majri OC was sanctioned: "also
// give me a PDF of 403 and like wise for every such OTP passed"). It goes on Telegram to the people of the sanction result
// (shared/sanction-results.mjs) and stays downloadable from the panel. Built in server/services/pay-list-pdf.mjs.
const byNumber=(a,b)=>Number(a.number)-Number(b.number)||String(a.number).localeCompare(String(b.number));
// Who sanctioned, from the logins the OTP really went to: 'Mohit Chadda / Manish Chadda' since 5 Dec 2026; an older request
// keeps its own ('Mohit Chadda'; a No-PH list of the RHR and Mohit Chadda: 'RHR (viratsingh) / Mohit Chadda').
export function payListSanctionedBy(kind,sentTo=[]){
 const all=(sentTo||[]).map(text).filter(Boolean),owners=otpPeopleNames(all),rhr=all.filter(login=>!otpPeopleNames([login]));
 return [...(rhr.length?[`RHR (${rhr.join(', ')})`]:[]),...(owners?[owners]:[])].join(' / ')||(PAY_LISTS[kind]?.otp==='owner'?PH_OTP_NAME:'RHR');
}
const sanctionedName=row=>payListSanctionedBy(row.kind,row.sent_to);
// row: a request of mis_pay_list_requests whose OTP was entered. applied: who that OTP really added (numbers) and removed
// ([{number,name}]), as mis_pay_list_people keeps them (added_request / removed_request).
export function payListRecord(row,{added=[],removed=[]}={}){
 if(!row||row.status!=='used')throw new Error('This list change was not sanctioned with the OTP.');
 const list=PAY_LISTS[row.kind],addedSet=new Set(added.map(text));
 const people=(row.people||[]).map(p=>({number:text(p.number),employeeId:idLabel('CMPL',text(p.number)),name:text(p.name),change:addedSet.has(text(p.number))?'Added':'Already on the list'})).sort(byNumber);
 const gone=removed.map(p=>({number:text(p.number),employeeId:idLabel('CMPL',text(p.number)),name:text(p.name)})).sort(byNumber);
 return {requestId:row.id,kind:row.kind,label:list?.label||row.kind,effect:list?.effect||'',site:row.site,total:people.length,people,removed:gone,
  addedCount:people.filter(p=>p.change==='Added').length,removedCount:gone.length,askedBy:row.requested_name||row.requested_by,askedLogin:row.requested_by,askedAt:row.requested_at,
  sentTo:[...(row.sent_to||[])],enteredBy:row.used_by||'',sanctionedAt:row.used_at,sanctionedBy:sanctionedName(row)};
}
// Mess-exemption-list-Majri-OC-2026-12-05-0055.pdf: the list, the site and the India time of the sanction.
export function payListPdfName(record){
 const at=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(record.sanctionedAt));
 const part=type=>at.find(p=>p.type===type)?.value||'';
 return `${record.label}-${record.site}`.replace(/[^A-Za-z0-9]+/g,'-').replace(/^-|-$/g,'')+`-${part('year')}-${part('month')}-${part('day')}-${part('hour')}${part('minute')}.pdf`;
}
export function payListPdfCaption(record){
 return [`Pulse-II ${record.label} · ${record.site}`,`Sanctioned by the OTP of ${record.sanctionedBy} on ${formatDisplayDateTime(record.sanctionedAt)}`,
  `${record.total} ${record.total===1?'person':'people'} on the list · ${record.addedCount} added, ${record.removedCount} removed`,`Asked by ${record.askedBy}`,
  `For these people ${record.effect}.`,'For information: the work is done.'].join('\n').slice(0,1024);
}
