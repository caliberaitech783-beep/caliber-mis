// PH Master (owner, 4 Dec 2026, point 1 of "PH MASTER MODULE"): a holiday name, the sites ticked, a date for each ticked
// site; "OTP ONLY TO MOHIT CHADDA AND NOT TO ANYBODY", valid 60 minutes ("MOHIT CHADDA OTP SHOULD BE VALID FOR 60 MIN").
// Since 5 Dec 2026 the same OTP goes to Manish Chadda too, either may give it ("OTP to Mohit and Manish only"); once it is
// entered the result goes out as a PDF (shared/sanction-results.mjs).
// Nothing enters the Public Holiday calendar (mis_public_holidays), and nothing leaves it, without that OTP. One OTP
// sanctions every site of the request. The calendar itself and how a holiday is paid: shared/final-roster.mjs.
import {checkHoliday} from './final-roster.mjs';
import {ALL_SITES} from './attendance-approval.mjs';
import {REGION_DATA} from './region-scope.mjs';
import {CORRECTION_OTP_LOGINS,CORRECTION_OTP_NAME,CORRECTION_OTP_MINUTES} from './roster-correction.mjs';

export const PH_OTP_LOGINS=CORRECTION_OTP_LOGINS;
export const PH_OTP_NAME=CORRECTION_OTP_NAME;
export const PH_OTP_MINUTES=CORRECTION_OTP_MINUTES;
export const PH_REQUEST_MAX=60;
export const phExpiresAt=(now=Date.now())=>new Date(now+PH_OTP_MINUTES*60000).toISOString();

const text=value=>String(value??'').trim();
const dmy=date=>`${date.slice(8,10)}-${date.slice(5,7)}-${date.slice(0,4)}`;
export const holidayScopeLabel=scope=>scope===ALL_SITES?'All sites':REGION_DATA.some(r=>r.code===scope)?'Region '+scope:scope;

// body: {name,items:[{scope,date}]} → {name,items:[{date,name,scope,wide}]} or {error}. Every line is one site (or, for
// an MIS administrator, a region or all sites) with its own date; a site is taken once.
export function checkHolidayRequest(body={}){
 const name=text(body.name).replace(/\s+/g,' ').slice(0,120),lines=Array.isArray(body.items)?body.items:[];
 if(name.length<3)return {error:'Write the name of the holiday.'};
 if(!lines.length)return {error:'Tick at least one site and give its date.'};
 if(lines.length>PH_REQUEST_MAX)return {error:`A request holds at most ${PH_REQUEST_MAX} sites.`};
 const items=[],seen=new Set();
 for(const line of lines){
  const entry=checkHoliday({date:line?.date,name,scope:line?.scope??line?.site});
  if(entry.error)return {error:`${text(line?.scope??line?.site)||'A site'}: ${entry.error}`};
  if(seen.has(entry.scope))return {error:`${holidayScopeLabel(entry.scope)} is in the request twice.`};
  seen.add(entry.scope);items.push(entry);
 }
 return {name,items};
}

// The OTP message: it names the holiday, every site and its date, so the OTP is given knowing what it sanctions.
export function holidayOtpText({action,name,items=[],requestedBy,reason='',otp}){
 const remove=action==='remove',count=items.length;
 return ['Pulse-II PH Master',remove?'Remove a public holiday':`New public holiday · ${count} site${count===1?'':'s'}`,`Holiday: ${name}`,`Asked by: ${requestedBy}`,'',
  ...items.map((item,index)=>`${index+1}. ${holidayScopeLabel(item.scope)} · ${dmy(item.date)}`),...(reason?['',`Reason: ${reason}`]:[]),'',
  `OTP: ${otp}`,`Valid ${PH_OTP_MINUTES} minutes, single use. ${remove?'This OTP removes the holiday above from the calendar.':`This ONE OTP sanctions the holiday for ${count===1?'the site':`all ${count} sites`} above. Give it only if every site and date is right.`}`].join('\n');
}
