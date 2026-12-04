// Public holidays for Attendance Month-wise and Batch-wise (owner, 3 Dec 2026, Majri OC, CMPL21365 ABDUL MAJID: Salary
// Processing paid 23 days, 22 duties from 9 to 30 Nov and the PH of 8 Nov by Rule 2, while the month-wise register
// showed only "Duties 22". Asked, he chose "23 is right": the register must show the PH the salary pays).
//   GET /api/reports/manpower/holidays?from=&to=   → {holidays:[{date,name,scope}],joinings,erpJoinings,hrRead,error}
// joinings / erpJoinings: [{number,date}] of the login's sites, HR Pulse's joining forms and Employee Master's Date Of
// Joining from the ERP's Excel (shared/joining-date.mjs: HR Pulse first, then the ERP Excel, else 1 Nov 2026 assumed).
// The same two lists the Final Attendance Roster reads (server/routes/final-roster.mjs): Pulse-II's Public Holiday
// calendar (mis_public_holidays) and HR Pulse's Holiday Master (the leave-od feed). The register then applies the same
// rule (creditHolidays in shared/final-roster.mjs). HR Pulse not answering never stops the register: its holidays are
// left out and the answer says so.
import {siteAllowed} from '../../shared/log-book-access.mjs';
import {REGION_DATA} from '../../shared/region-scope.mjs';
import {ALL_SITES} from '../../shared/attendance-approval.mjs';
import {createHrEmployeeSync} from '../services/hr-employee-sync.mjs';
import {employeeNumber,hrSiteName} from '../../shared/hr-employee-master.mjs';
import {preferredPeople} from '../../shared/a-form-people.mjs';
import {earlierJoinings} from '../../shared/joining-date.mjs';
import {readAFormPeople} from '../services/a-form-people-index.mjs';

const DATE=/^\d{4}-\d{2}-\d{2}$/;
const validDate=value=>DATE.test(value)&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
const text=value=>String(value??'').trim();
const KEEP_MS=5*60_000;

export function createRegisterHolidays({pool,hrLeaveOd=createHrEmployeeSync({pool}).leaveOd,readIndex=readAFormPeople,now=()=>Date.now()}){
 const kept=new Map();
 async function misHolidays(from,to){
  const exists=(await pool.query(`SELECT to_regclass('mis_public_holidays') IS NOT NULL AS ok`)).rows[0]?.ok;
  if(!exists)return [];
  const {rows}=await pool.query(`SELECT holiday_date::text AS date,name,scope FROM mis_public_holidays WHERE deleted_at IS NULL AND holiday_date BETWEEN $1::date AND $2::date ORDER BY holiday_date,scope`,[from,to]);
  return rows.map(r=>({date:r.date,name:text(r.name)||'Public Holiday',scope:text(r.scope)}));
 }
 // HR Pulse's holidays, and its joining dates (owner, 4 Dec 2026: a holiday before the first working day is never paid).
 async function hrHolidays(from,to){
  const answer=await hrLeaveOd({from,to});
  const holidays=(Array.isArray(answer?.holidays)?answer.holidays:[]).filter(h=>validDate(text(h.date))&&text(h.site))
   .map(h=>({date:text(h.date),name:text(h.name).slice(0,120)||'Public Holiday',scope:text(h.site),hr:true}));
  const joinings=(Array.isArray(answer?.joinings)?answer.joinings:[]).map(j=>({number:employeeNumber(j?.number||j?.employeeCode),date:text(j?.date),site:text(j?.site)}))
   .filter(j=>j.number&&validDate(j.date));
  // Numbers whose HR Pulse joining date is on or before `from` (shared/joining-date.mjs); they carry no site.
  joinings.push(...earlierJoinings(answer?.joinedEarlier,from,employeeNumber));
  return {holidays,joinings};
 }
 // Employee Master's Date Of Joining from the ERP's Excel (owner, 4 Dec 2026), of the people on HR's list, after the first
 // date only (an earlier one stops no holiday of the dates): [{number,date,site}], one line per site the person is at.
 async function erpJoinings(from){
  const index=await readIndex(pool),out=[];
  for(const [number,everyone] of index?.byNumber||[]){
   const lines=preferredPeople(everyone.filter(person=>person.listed)),date=lines.map(person=>person.joinedOn).filter(Boolean).sort().at(-1);
   if(date&&date>from)for(const site of new Set(lines.flatMap(person=>person.siteKeys||[])))out.push({number:String(number),date,site});
  }
  return out;
 }
 // Every holiday of the dates, for every site; the route keeps only the login's. Kept 5 minutes (HR's answer is a month).
 async function read({from,to}){
  const key=from+'|'+to,hit=kept.get(key);
  if(hit&&hit.until>now())return hit.value;
  const mis=await misHolidays(from,to);
  let hr={holidays:[],joinings:[]},hrRead=true,error='',erp=[];
  try{hr=await hrHolidays(from,to);}catch(failure){hrRead=false;error=text(failure?.message).slice(0,300);}
  // The employee lists not read only leaves the ERP dates out: 1 Nov 2026 is then assumed for whoever HR Pulse holds none.
  try{erp=await erpJoinings(from);}catch{erp=[];}
  const value={holidays:[...mis,...hr.holidays],joinings:hr.joinings,erpJoinings:erp,hrRead,error};
  if(hrRead){kept.set(key,{until:now()+KEEP_MS,value});if(kept.size>50)kept.delete(kept.keys().next().value);}
  return value;
 }
 return {read};
}

export const holidaysOfScope=(holidays,scope)=>holidays.filter(h=>h.scope===ALL_SITES||REGION_DATA.some(r=>r.code===h.scope)||siteAllowed(scope,h.scope));
// The joining dates of the login's sites only (the site HR Pulse holds for the person); a line with no site is not sent.
export const joiningsOfScope=(joinings=[],scope)=>joinings.filter(j=>j.earlier===true||j.site&&siteAllowed(scope,hrSiteName(j.site)||j.site)).map(({number,date,earlier})=>earlier===true?{number,date,earlier:true}:{number,date});

export function registerRegisterHolidays(app,{pool,protect,holidays=createRegisterHolidays({pool})}){
 app.get('/api/reports/manpower/holidays',...protect,async(req,res,next)=>{
  try{
   const from=text(req.query?.from),to=text(req.query?.to);
   if(!validDate(from)||!validDate(to)||to<from||Date.parse(to)-Date.parse(from)>30*86400000)return res.status(400).json({error:'Choose dates of at most 31 days.'});
   const answer=await holidays.read({from,to});
   res.set('Cache-Control','private, no-store').json({...answer,holidays:holidaysOfScope(answer.holidays,req.logBookScope),joinings:joiningsOfScope(answer.joinings,req.logBookScope),
    erpJoinings:joiningsOfScope(answer.erpJoinings,req.logBookScope)});
  }catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error);}
 });
}
