// Final Attendance Roster, for salary (owner, 28 Nov 2026). Rules: shared/final-roster.mjs; screen: src/final-roster.jsx.
//
//  GET    /api/final-roster?month=YYYY-MM                 Step 1: the sites of the login with what is final and locked
//  GET    /api/final-roster/site?site=&month=             the roster of one site and month (live, or as locked)
//  POST   /api/final-roster/sanction                      HR decides a single punch: {site,date,number,decision,reason}
//  GET    /api/final-roster/sanctions?month=&site=        the user-wise report of those decisions, for audit
//  PUT    /api/final-roster/staff-ot                      OT days of an other-staff person: {site,month,number,days,reason}
//  GET    /api/final-roster/holidays?month=               the Public Holiday calendar
//  POST   /api/final-roster/holidays                      PH Master: {name,items:[{scope,date}]} → an OTP to Mohit Chadda / Manish Chadda (60 minutes)
//  DELETE /api/final-roster/holidays/:id                  {reason} → the same OTP; the holiday stays until it is entered
//  POST   /api/final-roster/holidays/verify               {id,otp}: the holiday is in the calendar (or out of it)
//  POST   /api/final-roster/final                         HR marks Roster 1 or Roster 2 final, or takes it back: {site,month,roster,final,reason}
//  POST   /api/final-roster/lock                          Lock for salary: {site,month}
//  POST   /api/final-roster/unlock                        ask a Director for the unlock OTP: {site,month,reason}
//  POST   /api/final-roster/unlock/verify                 {id,otp}
//  GET    /api/final-roster/salary?site=&month=           what goes to payroll; only a locked roster answers
//
// Nothing here writes a trip card, a batch or attendance. Roster 1 is read through the attendance register's own read
// (attendanceRead), Roster 2 from the biometric punches Pulse-II holds (HR Pulse's machines with HR's corrections, and
// the imported ones). A locked roster is kept exactly as it was locked (snapshot) and is what payroll reads.
// While a month is locked for salary, RHR cannot unlock a day of it (attendance approval asks salaryLocked first).
import {idLabel} from '../../shared/trial-id.mjs';
import {randomUUID} from 'node:crypto';
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {REGION_DATA,displaySiteName} from '../../shared/region-scope.mjs';
import {siteAllowed,requireLogBookSite,logBookSiteScope} from '../../shared/log-book-access.mjs';
import {isMisAdministrator} from '../../shared/mis-admin-access.mjs';
import {employeeNumber,hrSiteName} from '../../shared/hr-employee-master.mjs';
import {preferredPeople} from '../../shared/a-form-people.mjs';
import {earlierJoinings} from '../../shared/joining-date.mjs';
import {indiaToday} from '../../shared/vtc-training.mjs';
import {monthRange} from '../../shared/attendance-masters.mjs';
import {approversFor,scopeCovers,siteKey as approvalSiteKey,LOCKED_LEVEL} from '../../shared/attendance-approval.mjs';
import {generateOtp,hashOtp,otpExpiresAt,checkOtpAttempt,resendTooSoon,OTP_TTL_MINUTES} from '../../shared/otp-approval.mjs';
import {CORRECTION_OTP_LOGINS,CORRECTION_OTP_NAME,otpPeopleNames,CORRECTION_BATCH_MAX,correctionRefusal,correctionMark,correctionNeedsOtp,correctionExpiresAt,correctionOtpText,correctionBatchOtpText,correctionScheme,correctionLoss,correctionLossWords} from '../../shared/roster-correction.mjs';
import {hpcRate,monthDaysOf} from '../../shared/salary-calc.mjs';
import {holidayMoneyWords} from '../../shared/decision-money.mjs';
import {PH_OTP_LOGINS,PH_OTP_NAME,phExpiresAt,checkHolidayRequest,holidayOtpText,holidayClash,holidayTold,holidayMonthsNear} from '../../shared/ph-master.mjs';
import {sanctionResultLogins,holidayResultRecord,holidayResultFileName,holidayResultCaption,correctionResultRecord,correctionResultFileName,correctionResultCaption} from '../../shared/sanction-results.mjs';
import {buildHolidayResultPdf,buildCorrectionResultPdf,buildCorrectionRequestPdf} from '../services/pay-list-pdf.mjs';
import {readAFormPeople} from '../services/a-form-people-index.mjs';
import {createHrEmployeeSync} from '../services/hr-employee-sync.mjs';
import {hrDeputations,dutySiteRule} from '../../shared/hr-deputations.mjs';
import {readOneDayWorks} from './employee-site-move.mjs';
import {personChanges} from '../../shared/salary-rerun.mjs';
import {readBiometricDays} from './attendance-sheet-check.mjs';
import {carryFrom,leaveYear} from '../../shared/leave-master.mjs';
import {otEditMonth,otEditRefusal,cardOtOf} from '../../shared/roster-ot-edit.mjs';
import {SHEET_DECISIONS_SCHEMA,decisionLabel} from '../../shared/roster-sheet-decision.mjs';
import {otRosterDifference} from '../../shared/ot-roster-difference.mjs';
import {STAFF,REASON_MIN,SANCTION_DECISIONS,STAFF_OT_MAX_DAYS,ROSTER_FIRST_MONTH,validMonth,rosterRange,monthLabel,buildRoster,finalRefusal,STAFF_OT_PAID,lockRefusal,salaryLines,sanctionReport,unlockOtpText,lineNumber,holidayOn,lastDayBefore,presenceMakesDriver} from '../../shared/final-roster.mjs';

export const FINAL_ROSTER_SCHEMA=`
 CREATE TABLE IF NOT EXISTS mis_public_holidays(id BIGSERIAL PRIMARY KEY,holiday_date DATE NOT NULL,name TEXT NOT NULL,scope TEXT NOT NULL,
  created_by TEXT NOT NULL,created_name TEXT NOT NULL DEFAULT '',created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_by TEXT,deleted_name TEXT,deleted_at TIMESTAMPTZ,delete_reason TEXT);
 CREATE UNIQUE INDEX IF NOT EXISTS mis_public_holidays_live ON mis_public_holidays(holiday_date,scope) WHERE deleted_at IS NULL;
 ALTER TABLE mis_public_holidays ADD COLUMN IF NOT EXISTS request_id UUID;
 ALTER TABLE mis_public_holidays ADD COLUMN IF NOT EXISTS sanctioned_by TEXT;
 ALTER TABLE mis_public_holidays ADD COLUMN IF NOT EXISTS delete_request_id UUID;
 CREATE TABLE IF NOT EXISTS mis_ph_master_requests(id UUID PRIMARY KEY,action TEXT NOT NULL CHECK(action IN ('add','remove')),name TEXT NOT NULL,items JSONB NOT NULL,reason TEXT NOT NULL DEFAULT '',
  requested_by TEXT NOT NULL,requested_name TEXT,requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),sent_to TEXT[] NOT NULL DEFAULT '{}',channels TEXT[] NOT NULL DEFAULT '{}',otp_hash TEXT NOT NULL,expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'sent',used_at TIMESTAMPTZ,used_by TEXT);
 CREATE INDEX IF NOT EXISTS mis_ph_master_requests_open ON mis_ph_master_requests(status,requested_at DESC);
 CREATE TABLE IF NOT EXISTS mis_roster_punch_sanctions(id BIGSERIAL PRIMARY KEY,site_key TEXT NOT NULL,site TEXT NOT NULL,book_date DATE NOT NULL,
  employee_number TEXT NOT NULL,employee_name TEXT NOT NULL DEFAULT '',designation TEXT NOT NULL DEFAULT '',in_time TEXT NOT NULL DEFAULT '',out_time TEXT NOT NULL DEFAULT '',
  punch_site TEXT NOT NULL DEFAULT '',decision TEXT NOT NULL CHECK(decision IN ('P','HD','A')),reason TEXT NOT NULL,
  decided_by TEXT NOT NULL,decided_name TEXT NOT NULL DEFAULT '',decided_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),replaced_at TIMESTAMPTZ,replaced_by TEXT);
 CREATE UNIQUE INDEX IF NOT EXISTS mis_roster_punch_sanctions_live ON mis_roster_punch_sanctions(site_key,book_date,employee_number) WHERE replaced_at IS NULL;
 CREATE INDEX IF NOT EXISTS mis_roster_punch_sanctions_day ON mis_roster_punch_sanctions(book_date,site_key);
 CREATE TABLE IF NOT EXISTS mis_roster_staff_ot(id BIGSERIAL PRIMARY KEY,site_key TEXT NOT NULL,site TEXT NOT NULL,month TEXT NOT NULL,employee_number TEXT NOT NULL,
  employee_name TEXT NOT NULL DEFAULT '',ot_days INTEGER NOT NULL CHECK(ot_days BETWEEN 0 AND 31),reason TEXT NOT NULL,
  entered_by TEXT NOT NULL,entered_name TEXT NOT NULL DEFAULT '',entered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),replaced_at TIMESTAMPTZ,replaced_by TEXT);
 CREATE UNIQUE INDEX IF NOT EXISTS mis_roster_staff_ot_live ON mis_roster_staff_ot(site_key,month,employee_number) WHERE replaced_at IS NULL;
 CREATE TABLE IF NOT EXISTS mis_final_roster_months(site_key TEXT NOT NULL,month TEXT NOT NULL,site TEXT NOT NULL,roster1 JSONB,roster2 JSONB,
  locked_at TIMESTAMPTZ,locked_by TEXT,locked_name TEXT,snapshot JSONB,trail JSONB NOT NULL DEFAULT '[]'::jsonb,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(site_key,month));
 CREATE TABLE IF NOT EXISTS mis_final_roster_unlock_otps(id UUID PRIMARY KEY,site_key TEXT NOT NULL,month TEXT NOT NULL,site TEXT NOT NULL,reason TEXT NOT NULL,
  requested_by TEXT NOT NULL,requested_name TEXT,sent_to TEXT[] NOT NULL,channels TEXT[] NOT NULL DEFAULT '{}',otp_hash TEXT NOT NULL,expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'sent',requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),used_at TIMESTAMPTZ,used_by TEXT);
 CREATE INDEX IF NOT EXISTS mis_final_roster_unlock_otps_month ON mis_final_roster_unlock_otps(site_key,month,requested_at DESC);
 CREATE TABLE IF NOT EXISTS mis_roster_day_corrections(id UUID PRIMARY KEY,site_key TEXT NOT NULL,site TEXT NOT NULL,book_date DATE NOT NULL,employee_number TEXT NOT NULL,
  employee_name TEXT NOT NULL DEFAULT '',from_mark TEXT NOT NULL,to_mark TEXT NOT NULL CHECK(to_mark IN ('A','P')),reason TEXT NOT NULL,remark TEXT NOT NULL,
  requested_by TEXT NOT NULL,requested_name TEXT NOT NULL DEFAULT '',requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),status TEXT NOT NULL DEFAULT 'live',
  sent_to TEXT[] NOT NULL DEFAULT '{}',channels TEXT[] NOT NULL DEFAULT '{}',otp_hash TEXT,expires_at TIMESTAMPTZ,attempts INTEGER NOT NULL DEFAULT 0,used_at TIMESTAMPTZ,used_by TEXT,
  replaced_at TIMESTAMPTZ,replaced_by TEXT,batch_id UUID);
 ALTER TABLE mis_roster_day_corrections ADD COLUMN IF NOT EXISTS batch_id UUID;
 ALTER TABLE mis_roster_day_corrections ADD COLUMN IF NOT EXISTS otp_sent_at TIMESTAMPTZ;
 ALTER TABLE mis_ph_master_requests ADD COLUMN IF NOT EXISTS otp_sent_at TIMESTAMPTZ;
 ALTER TABLE mis_ph_master_requests ADD COLUMN IF NOT EXISTS money JSONB;
 CREATE INDEX IF NOT EXISTS mis_roster_day_corrections_batch ON mis_roster_day_corrections(batch_id) WHERE batch_id IS NOT NULL;
 CREATE UNIQUE INDEX IF NOT EXISTS mis_roster_day_corrections_live ON mis_roster_day_corrections(site_key,book_date,employee_number) WHERE status='live' AND replaced_at IS NULL;
 CREATE INDEX IF NOT EXISTS mis_roster_day_corrections_day ON mis_roster_day_corrections(book_date,site_key);
 CREATE TABLE IF NOT EXISTS mis_roster_ot_edits(id UUID PRIMARY KEY,site_key TEXT NOT NULL,site TEXT NOT NULL,book_date DATE NOT NULL,employee_number TEXT NOT NULL,
  employee_name TEXT NOT NULL DEFAULT '',card_ot INTEGER NOT NULL,ot_days INTEGER NOT NULL CHECK(ot_days>=0),reason TEXT NOT NULL,
  edited_by TEXT NOT NULL,edited_name TEXT NOT NULL DEFAULT '',edited_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),replaced_at TIMESTAMPTZ,replaced_by TEXT);
 CREATE UNIQUE INDEX IF NOT EXISTS mis_roster_ot_edits_live ON mis_roster_ot_edits(site_key,book_date,employee_number) WHERE replaced_at IS NULL;
 CREATE INDEX IF NOT EXISTS mis_roster_ot_edits_day ON mis_roster_ot_edits(book_date,site_key);
 ${SHEET_DECISIONS_SCHEMA}`;

const SITES=REGION_DATA.flatMap(region=>region.sites);
const PUNCH_KEEP_MS=60_000;
// The roster page's view of a month not locked yet (owner, 21 Dec 2026: the roster took too long to open and often did
// not open at all). The built roster is kept this long and people asking for the same site and month share one build,
// so a build that outlasts the page's wait is there on the next press. Refresh builds again unless the kept one was
// finished within VIEW_FRESH_MS. Only the page reads it: a final mark, the lock and salary always build afresh.
export const VIEW_KEEP_MS=5*60_000;
export const VIEW_FRESH_MS=60_000;
const VIEW_MAX=16;
// A fix of the site and month was made while the re-run worked the site out (relockForRerun); the re-run's own sentence.
export const RERUN_FIX_CHANGED='Changed since the preview. Preview again.';
const fail=(status,message)=>Object.assign(new Error(message),{status});
const lower=value=>String(value||'').trim().toLowerCase();
const text=value=>String(value??'').trim();
const clean=(value,max)=>String(value??'').replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
const missing=error=>error?.code==='42P01'||/does not exist/.test(String(error?.message));
const knownSite=value=>SITES.find(name=>canonicalSiteName(name)===canonicalSiteName(value))||'';
const validDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value||''))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
// The public holidays in HR Pulse's leave-od answer, as calendar lines of a site (hr:true).
const hrHolidayLines=answer=>(Array.isArray(answer?.holidays)?answer.holidays:[]).filter(h=>validDate(text(h.date))&&text(h.site))
 .map(h=>({date:text(h.date),name:clean(h.name,120)||'Public Holiday',scope:text(h.site),hr:true}));
const monthBefore=month=>new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7))-2,1)).toISOString().slice(0,7);

// attendanceRead({from,to,scope}): the register's answer (server/routes/manpower-report-api.mjs).
// hrPunches({from,to}): HR Pulse's machine punches; readIndex(pool): the employee lists by CMLL number.
// approvers(): the attendance approvers ([{level,scope,login}]); Level 4 are the Directors who get the unlock OTP.
// deliverOtp({logins,message,otp,eventKey}) → {sentTo,channels,failures}: Telegram, WhatsApp when Telegram is not connected.
// leaveFor({siteKey,site,range}) → {workType,rule,records}: the Leave Master of other staff (server/routes/leave-master.mjs).
// hrLeaveOd({from,to}) → {leaves,ods,vtc,gatePasses,holidays,gatePassRule}: leave, OD, VTC training, gate passes and
//   Holiday Master dates from HR Pulse. HR holidays apply to Driver / Operator and Other Staff rosters.
//   Leave, OD and VTC left Pulse-II's Masters menu on 30 Nov 2026; the Leave Master and OD Master records saved before still count.
// salaryApproved({site,month}) → why the roster cannot be unlocked: its salary sheet is approved (server/routes/salary-approval.mjs).
// monthPaid({site,month},db) → why no fix can be made for the month: a bank file of it went to the bank (server/routes/salary-bank.mjs), or ''.
//   Until then a Present/Absent correction, a single-punch decision, a PH Master holiday and a Leave Master leave are made on a locked roster
//   too (owner, 5 Dec 2026); the locked snapshot is not changed, they wait for the re-run of the month (waitingForRerun).
export function createFinalRoster({pool,attendanceRead,leaveFor=null,hrPunches=createHrEmployeeSync({pool}).biometricPunches,hrFinal=createHrEmployeeSync({pool}).finalAttendance,hrLeaveOd=createHrEmployeeSync({pool}).leaveOd,readIndex=readAFormPeople,approvers=async()=>[],ensureApproval=async()=>{},
 deliverOtp=null,readPunches=readBiometricDays,salaryApproved=async()=>'',monthPaid=async()=>'',now=()=>Date.now(),today=()=>indiaToday(now()),
 sendPdf=null,buildHolidayPdf=buildHolidayResultPdf,buildCorrectionPdf=buildCorrectionResultPdf,buildRequestPdf=buildCorrectionRequestPdf,noPhFor=null,
 // HR Pulse's entries and the one-date entries given by OTP at a card (owner, 9 Dec 2026; mis_employee_day_works).
 deputations=async()=>[...hrDeputations(),...await readOneDayWorks(pool)]}){
 let schema=null;
 const ensure=()=>schema??=pool.query(FINAL_ROSTER_SCHEMA).catch(error=>{schema=null;throw error;});
 const iso=()=>new Date(now()).toISOString();
 const transaction=async fn=>{const client=await pool.connect();try{await client.query('BEGIN');const result=await fn(client);await client.query('COMMIT');return result;}catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}finally{client.release();}};

 const place=(site,month)=>{
  const name=knownSite(site);
  if(!name)throw fail(400,'Choose a site.');
  if(!validMonth(month))throw fail(400,'Choose a month from November 2026.');
  return {site:name,siteKey:canonicalSiteName(name),month,range:rosterRange(month)};
 };
 const stateOf=row=>({roster1:row?.roster1||null,roster2:row?.roster2||null,lockedAt:row?.locked_at||null,lockedBy:row?.locked_name||row?.locked_by||'',trail:row?.trail||[]});
 const readState=async(db,siteKey,month,forUpdate=false)=>(await db.query(`SELECT * FROM mis_final_roster_months WHERE site_key=$1 AND month=$2${forUpdate?' FOR UPDATE':''}`,[siteKey,month])).rows[0]||null;
 const saveState=(db,{siteKey,site,month},fields,entry)=>db.query(`INSERT INTO mis_final_roster_months(site_key,month,site,roster1,roster2,locked_at,locked_by,locked_name,snapshot,trail,updated_at)
   VALUES($1,$2,$3,$4::jsonb,$5::jsonb,$6,$7,$8,$9::jsonb,$10::jsonb,$11)
   ON CONFLICT(site_key,month) DO UPDATE SET site=EXCLUDED.site,roster1=EXCLUDED.roster1,roster2=EXCLUDED.roster2,locked_at=EXCLUDED.locked_at,locked_by=EXCLUDED.locked_by,
    locked_name=EXCLUDED.locked_name,snapshot=EXCLUDED.snapshot,trail=EXCLUDED.trail,updated_at=EXCLUDED.updated_at`,
  [siteKey,month,site,fields.roster1?JSON.stringify(fields.roster1):null,fields.roster2?JSON.stringify(fields.roster2):null,fields.lockedAt||null,fields.lockedBy||null,fields.lockedName||null,
   fields.snapshot?JSON.stringify(fields.snapshot):null,JSON.stringify([...(fields.trail||[]),...(entry?[entry]:[])]),iso()]);
 const fieldsOf=row=>({roster1:row?.roster1||null,roster2:row?.roster2||null,lockedAt:row?.locked_at||null,lockedBy:row?.locked_by||null,lockedName:row?.locked_name||null,snapshot:row?.snapshot||null,trail:row?.trail||[]});

 async function holidays(db=pool,{from=null,to=null}={}){
  await ensure();
  const {rows}=await db.query(`SELECT id,holiday_date::text AS date,name,scope,created_by,created_name,created_at,sanctioned_by FROM mis_public_holidays
   WHERE deleted_at IS NULL AND ($1::date IS NULL OR holiday_date>=$1::date) AND ($2::date IS NULL OR holiday_date<=$2::date) ORDER BY holiday_date,scope`,[from,to]);
  return rows.map(r=>({id:String(r.id),date:r.date,name:r.name,scope:r.scope,by:r.created_name||r.created_by,at:r.created_at,sanctionedBy:r.sanctioned_by||''}));
 }
 // The dates of the month the Directors locked at the site (attendance approval).
 async function lockedDates(siteKey,site,range){
  await ensureApproval();
  try{
   const {rows}=await pool.query('SELECT book_date::text AS date FROM mis_attendance_days WHERE site_key=ANY($1::text[]) AND book_date BETWEEN $2::date AND $3::date AND level>=$4',
    [[...new Set([siteKey,approvalSiteKey(site)])],range.from,range.to,LOCKED_LEVEL]);
   return new Set(rows.map(r=>r.date));
  }catch(error){if(missing(error))return new Set();throw error;}
 }
 // Employee Master's people of the site, one line per CMLL number.
 async function sitePeople(siteKey){
  const index=await readIndex(pool),people=[];
  for(const [number,everyone] of index.byNumber){
   const one=preferredPeople(everyone.filter(p=>p.listed&&p.siteKeys.includes(siteKey)))[0];
   if(one)people.push({number:String(number),name:one.name,designation:one.designation});
  }
  return people;
 }
 // The biometric days of a range, kept a minute: HR Pulse is asked once however many people open a roster.
 const punchRuns=new Map();
 function punchDays({site,from,to,numbers,tag=''}){
  const id=canonicalSiteName(site)+'|'+from+'|'+to+tag,held=punchRuns.get(id);
  if(held&&held.until>now())return held.run;
  const run=Promise.resolve().then(()=>readPunches({pool,hrPunches,site,from,to,source:'both',numbers}));
  punchRuns.set(id,{run,until:now()+PUNCH_KEEP_MS});
  run.catch(()=>{if(punchRuns.get(id)?.run===run)punchRuns.delete(id);});
  for(const [key,value] of punchRuns)if(value.until<=now()&&key!==id)punchRuns.delete(key);
  return run;
 }
 // OD Master records of other staff (book_kind 'staff'); a driver's or operator's OD is already in trip card attendance.
 async function staffOd(siteKey,range){
  try{
   const {rows}=await pool.query(`SELECT caliber_code,site,from_date::text AS "from",to_date::text AS "to" FROM mis_attendance_masters
    WHERE deleted_at IS NULL AND kind='od' AND book_kind='staff' AND from_date<=$2::date AND to_date>=$1::date`,[range.from,range.to]);
   return rows.filter(r=>canonicalSiteName(r.site)===siteKey).map(r=>({number:employeeNumber(r.caliber_code),from:r.from,to:r.to})).filter(r=>r.number);
  }catch(error){if(missing(error)||error?.code==='42703')return [];throw error;}
 }
 const liveSanctions=async(db,siteKey,range)=>(await db.query(`SELECT employee_number AS number,book_date::text AS date,decision,reason,decided_by AS by,decided_name AS name,decided_at AS at
  FROM mis_roster_punch_sanctions WHERE replaced_at IS NULL AND site_key=$1 AND book_date BETWEEN $2::date AND $3::date`,[siteKey,range.from,range.to])).rows;
 const liveStaffOt=async(db,siteKey,month)=>(await db.query(`SELECT employee_number AS number,ot_days AS days,reason,entered_by AS by,entered_name AS name,entered_at AS at
  FROM mis_roster_staff_ot WHERE replaced_at IS NULL AND site_key=$1 AND month=$2`,[siteKey,month])).rows.map(r=>({...r,days:Number(r.days)}));

 // What the earlier months of the leave year left each person: the month before as it was locked, else as it stands now
 // (which reads the month before it the same way, back to the start of the leave year).
 // A person moved to another site takes the leave balance along (owner, 28 Nov 2026: "if any user is transfered from one
 // location to another, his balance leave should be transfered to that site"). numbers: the site's people with no account
 // in this site's own month before.
 async function leaveOpening({site,siteKey,month,numbers=[]}){
  const prior=carryFrom(month);
  if(!prior)return new Map();
  const row=await readState(pool,siteKey,prior);
  const roster=row?.locked_at&&row.snapshot?row.snapshot:await liveRoster({site,siteKey,month:prior,range:rosterRange(prior)});
  const opening=new Map((roster.people||[]).filter(p=>p.leave).map(p=>[p.number,p.leave]));
  const moved=numbers.filter(number=>!opening.has(number));
  if(moved.length){
   // The account the person had in the latest month of this leave year that another site locked.
   const {rows}=await pool.query(`SELECT DISTINCT ON (p->>'number') p->>'number' AS number,p->'leave' AS leave,m.site AS site,m.month AS month
    FROM mis_final_roster_months m CROSS JOIN LATERAL jsonb_array_elements(m.snapshot->'people') AS p
    WHERE m.locked_at IS NOT NULL AND m.site_key<>$1 AND m.month BETWEEN $2 AND $3 AND p ? 'leave' AND p->>'number'=ANY($4::text[])
    ORDER BY p->>'number',m.month DESC`,[siteKey,leaveYear(month).from,prior,moved]);
   for(const one of rows)opening.set(one.number,{...one.leave,carriedFrom:{site:one.site,month:one.month}});
  }
  return opening;
 }
 // Other staff whose month another site has already locked: that month is settled there and is not counted again here.
 // A driver or operator is listed wherever he drove, so only staff are left out.
 async function settledElsewhere(siteKey,month,numbers){
  if(!numbers.length)return new Set();
  const {rows}=await pool.query(`SELECT DISTINCT p->>'number' AS number FROM mis_final_roster_months m CROSS JOIN LATERAL jsonb_array_elements(m.snapshot->'people') AS p
   WHERE m.locked_at IS NOT NULL AND m.site_key<>$1 AND m.month=$2 AND p->>'category'=$3 AND p->>'number'=ANY($4::text[])`,[siteKey,month,STAFF,numbers]);
  return new Set(rows.map(row=>row.number));
 }
 // The leave and OD approved in HR Pulse for the site's people (numbers), as Leave Master records and OD Master lines.
 // A failed read leaves them out and says so (status.read false): Roster 2 cannot be marked final nor the month locked.
 async function hrLeaveOdOf(range,numbers){
  let answer;
  try{answer=await hrLeaveOd({from:range.from,to:range.to});}
  catch(error){return {leaves:[],ods:[],vtc:[],gatePasses:[],holidays:[],joinings:[],plBalances:new Map(),gatePassRule:null,status:{read:false,error:clean(error?.message,300),leaves:0,ods:0,vtc:0,gatePasses:0,holidays:0,joinings:0,plBalances:0}};}
  const mine=line=>numbers.has(employeeNumber(line?.number||line?.employeeCode));
  const leaves=(answer?.leaves||[]).filter(mine).map(l=>({id:'hr:'+text(l.id),number:employeeNumber(l.number||l.employeeCode),from:text(l.from),to:text(l.to),
   reason:'HR Pulse'+(text(l.type)?' · '+text(l.type):''),source:'hr',paid:text(l.paid),compOff:Boolean(l.compOff),asWorking:l.asWorking===true,halfDay:Boolean(l.halfDay)}));
  // A leave waiting for approval in HR Pulse (owner, 1 Dec 2026): shown L (leave without pay), never paid.
  const pendingLeaves=(answer?.pendingLeaves||[]).filter(mine).map(l=>({id:'hr:'+text(l.id),number:employeeNumber(l.number||l.employeeCode),from:text(l.from),to:text(l.to),
   reason:'HR Pulse · waiting for approval'+(text(l.type)?' · '+text(l.type):''),source:'hr',paid:'No',pending:true,compOff:false,asWorking:false,halfDay:Boolean(l.halfDay)}));
  const ods=(answer?.ods||[]).filter(mine).map(o=>({number:employeeNumber(o.number||o.employeeCode),from:text(o.from),to:text(o.to),source:'hr'}));
  const vtc=(Array.isArray(answer?.vtc)?answer.vtc:[]).filter(mine).map(v=>({number:employeeNumber(v.number||v.employeeCode),from:text(v.from),to:text(v.to),centre:clean(v.centre,120)}));
  const gatePasses=(Array.isArray(answer?.gatePasses)?answer.gatePasses:[]).filter(mine).filter(g=>validDate(text(g.date))&&Number(g.minutes)>0)
   .map(g=>({number:employeeNumber(g.number||g.employeeCode),date:text(g.date),minutes:Math.round(Number(g.minutes)),out:clean(g.out,5),back:clean(g.back,5),type:clean(g.type,40),...(typeof g.cut==='boolean'?{cut:g.cut}:{})}));
  const holidays=hrHolidayLines(answer);
  // Joining dates (owner, 4 Dec 2026): a holiday before the first working day is never paid (creditHolidays).
  // joinedEarlierDates / joinedEarlier: HR Pulse joining dates on or before the first date asked, with the real date
  // (owner, 5 Dec 2026: the date HR Pulse holds is the date shown; shared/joining-date.mjs).
  const joinings=[...(Array.isArray(answer?.joinings)?answer.joinings:[]).filter(mine).map(j=>({number:employeeNumber(j.number||j.employeeCode),date:text(j.date)})).filter(j=>validDate(j.date)),
   ...earlierJoinings(answer?.joinedEarlier,range.from,employeeNumber,answer?.joinedEarlierDates).filter(j=>numbers.has(j.number))];
  // The PL balance HR Pulse holds for each person (Leave Allocation, owner 5 Dec 2026): number → {allocated,type,period};
  // two lines of one person (two paid leave types) add up. Used only in months the PL balance rule is on (plBalanceFrom).
  const plBalances=new Map();
  for(const b of Array.isArray(answer?.plBalances)?answer.plBalances:[]){
   const number=employeeNumber(b?.number||b?.employeeCode),allocated=Number(b?.allocated);
   if(!number||!numbers.has(number)||!Number.isFinite(allocated)||allocated<0)continue;
   const held=plBalances.get(number);
   plBalances.set(number,{allocated:(held?.allocated||0)+allocated,type:[held?.type,clean(b.type,40)].filter(Boolean).join(' + '),period:clean(b.period,60)});
  }
  const rule=answer?.gatePassRule,gatePassRule=Number.isFinite(Number(rule?.freeMinutes))&&Number(rule?.hoursPerDay)>0?{freeMinutes:Number(rule.freeMinutes),hoursPerDay:Number(rule.hoursPerDay)}:null;
  return {leaves:[...leaves,...pendingLeaves],ods,vtc,gatePasses,holidays,joinings,plBalances,gatePassRule,status:{read:true,error:'',leaves:leaves.length,ods:ods.length,vtc:vtc.length,gatePasses:gatePasses.length,holidays:holidays.length,joinings:joinings.length,plBalances:plBalances.size}};
 }
 // A public holiday on the first day of the month looks back into the month before (owner, 3 Dec 2026: "Pichhle mahine
 // ka din bhi dekho"): that month as it was locked, else as it stands now. Read only when the first day is a holiday.
 async function monthBeforeDays({site,siteKey,month,range,holidayList}){
  if(!holidayOn(holidayList,site,range.from))return new Map();
  const first=new Date(range.from+'T00:00:00Z');first.setUTCDate(0);
  const prior=first.toISOString().slice(0,7);
  if(!validMonth(prior))return new Map();
  const row=await readState(pool,siteKey,prior);
  const roster=row?.locked_at&&row.snapshot?row.snapshot:await liveRoster({site,siteKey,month:prior,range:rosterRange(prior)});
  return lastDayBefore(roster,range.from);
 }
 // The live roster of a site and month, from what Pulse-II holds now.
 // keep: people ({number,name,designation}) of a month already locked: listed even when Employee Master no longer lists them
 // here, and never left out as settled elsewhere (a re-run reads the month with the people it was locked with).
 // Which duties a site's roster reads: the scope of the attendance read and the rule that keeps a line here.
 // Working at another site (HR Pulse, owner 8 Dec 2026; shared/hr-deputations.mjs): this site's people working at another
 // site have their duties there credited here on the dates of their entry (that site's cards are read too), and a person
 // of another site working here has his duties here left out on those dates. With no entry the rule is the old one.
 // A list that cannot be read stops the roster (it is not built without it: the duty would be counted at the wrong site).
 async function dutyScope({siteKey,range}){
  const day=today(),to=range.to<day?range.to:day;
  const entries=(await deputations()).filter(d=>d.from<=range.to&&d.to>=range.from);
  const rule=dutySiteRule(siteKey,entries,{number:lineNumber,site:line=>line.siteKey||line.site,date:line=>line.date});
  const scope={sites:[siteKey,...rule.workSites.filter(key=>key!==siteKey)]};
  const here=entries.length?rule.here:line=>canonicalSiteName(line.siteKey||line.site)===siteKey;
  return {day,to,entries,scope,started:range.from<=day,here};
 }
 async function liveRoster({site,siteKey,month,range},{keep=[],asLocked=[]}={}){
  const {day,to,entries,scope,started,here}=await dutyScope({siteKey,range});
  const listed=await sitePeople(siteKey),settled=await settledElsewhere(siteKey,month,listed.map(p=>p.number));
  const kept=new Map(keep.map(p=>[String(p.number),{number:String(p.number),name:p.name,designation:p.designation}]));
  const people=[...listed.filter(p=>!settled.has(p.number)||kept.has(p.number)),...[...kept.values()].filter(p=>!listed.some(l=>l.number===p.number))],numbers=people.map(p=>p.number);
  // HR Pulse's machine punches and locked Final Report are asked for now, while the leave and the trip cards are read
  // (21 Dec 2026): they were asked for only after the trip cards, one wait after the other. The punches are read for
  // everyone listed and cut to those not on a card below, which gives the same days as asking for those people.
  const noPunches={days:[],machine:{asked:false,connected:false,error:''},imported:{asked:false,lines:0}};
  const punchRun=started?punchDays({site,from:range.from,to,numbers,tag:'|all'}):Promise.resolve(noPunches);
  const finalRun=started?Promise.resolve().then(()=>hrFinal({from:range.from,to})):Promise.resolve({attendance:[]});
  punchRun.catch(()=>{});finalRun.catch(()=>{});
  const [leave,hr]=await Promise.all([leaveFor?leaveFor({siteKey,site,range,numbers}):{workType:'',rule:null,records:[]},hrLeaveOdOf(range,new Set(numbers))]);
  const leaveRecords=[...leave.records,...hr.leaves];
  const opening=leave.rule||leaveRecords.length||hr.plBalances.size?await leaveOpening({site,siteKey,month,numbers}):new Map();
  const [answer,locked,holidayList,sanctions,staffOt,odStaff]=await Promise.all([
   started?attendanceRead({from:range.from,to,scope}):{otDuties:[],attendanceEquipment:[]},
   lockedDates(siteKey,site,range),holidays(pool,range),liveSanctions(pool,siteKey,range),liveStaffOt(pool,siteKey,month),staffOd(siteKey,range)]);
  // Daily mapping (dayRoster below) reads one date as the roster will show it once that date is locked.
  for(const date of asLocked)locked.add(date);
  const duties=(answer.otDuties||[]).filter(here),presence=(answer.attendanceEquipment||[]).filter(here);
  // Punches are read for everyone but drivers and operators; a standalone "Present — 0 trips" makes nobody a driver.
  const onCard=new Set([...duties,...presence.filter(presenceMakesDriver)].map(lineNumber).filter(Boolean));
  const punchNumbers=new Set(people.map(p=>p.number).filter(number=>!onCard.has(number)).map(employeeNumber).filter(Boolean));
  const [readAll,finalRead]=await Promise.all([punchRun,finalRun]);
  const punchKept=d=>!d.site||canonicalSiteName(d.site)===siteKey||punchNumbers.has(d.caliberCode);
  const read={...readAll,days:(readAll.days||[]).filter(punchKept),lockedWorked:(readAll.lockedWorked||[]).filter(punchKept)};
  // A punch at another site's machine still shows the person was at work; its site is written beside the day.
  const punches=read.days.map(d=>({...d,site:d.site&&canonicalSiteName(d.site)!==siteKey?displaySiteName(hrSiteName(d.site)||d.site)||d.site:''}));
  const finalAttendance=(finalRead.attendance||[]).filter(line=>canonicalSiteName(line.site)===siteKey).map(line=>({...line,caliberCode:line.employeeCode}));
  const before=await monthBeforeDays({site,siteKey,month,range,holidayList:[...hr.holidays,...holidayList]});
  const corrections=await liveCorrections(pool,siteKey,range),otEdits=await liveOtEdits(pool,siteKey,range),sheetDecisions=await liveSheetDecisions(pool,siteKey,range);
  // The site's No-PH list (server/routes/pay-lists.mjs): their holidays show A / P. When it cannot be read the roster shows
  // PH as before; Salary Processing reads the list itself and still pays them no PH.
  const noPh=noPhFor?await noPhFor(site).then(l=>l?.noPh instanceof Set?l.noPh:new Set()).catch(()=>new Set()):new Set();
  const roster=buildRoster({corrections,otEdits,sheetDecisions,site,month,today:day,people,duties,presence,locked,punches,finalAttendance,holidays:holidayList,driverHolidays:hr.holidays,odStaff:[...odStaff,...hr.ods],sanctions,staffOt,leaves:leaveRecords,leaveRule:leave.rule,leaveOpening:opening,plBalances:hr.plBalances,plBalancesRead:Boolean(hr.status?.read),
   vtcDays:hr.vtc,gatePasses:hr.gatePasses,gatePassRule:hr.gatePassRule,monthBefore:before,workType:leave.workType||'OB',lockedPunches:read.lockedWorked||[],joinings:hr.joinings,noPh});
  // Machine punches that could not be read would show staff absent: said on the screen, and Roster 2 cannot be final.
  const biometric={machineAsked:Boolean(read.machine?.asked),machineRead:Boolean(read.machine?.connected),machineError:read.machine?.error||'',imported:read.imported?.lines||0};
  return {...roster,biometric,hrLeave:hr.status,today:day,closesOn:range.closesOn||'',leaveRule:{workType:leave.workType,rule:leave.rule}};
 }
 // Daily mapping (owner, 12 Dec 2026; server/routes/daily-mapping.mjs): the live roster of the date's month with that date
 // read as locked, so Roster 1 shows the mark its trip cards give, and the biometric day of everyone on the roster for
 // that date (drivers and operators too: the roster itself reads punches only for other staff). It only reads.
 async function dayRoster({site,date}){
  const at=place(site,String(date||'').slice(0,7));
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(date||''))||date<at.range.from||date>at.range.to)throw fail(400,'Choose a date.');
  if(date>today())throw fail(400,'This date has not come yet.');
  await ensure();
  const roster=await liveRoster(at,{asLocked:[date]});
  const read=await punchDays({site:at.site,from:date,to:date,numbers:roster.people.map(p=>p.number),tag:'|day'});
  return {site:at.site,siteKey:at.siteKey,date,today:today(),
   people:roster.people.map(p=>({number:p.number,employeeId:p.employeeId,name:p.name,designation:p.designation,category:p.category,day:p.days?.[date]||{mark:''}})),
   punches:(read.days||[]).filter(d=>d.date===date),biometric:roster.biometric,hrLeave:roster.hrLeave||null};
 }
 const punchRefusal=roster=>roster.biometric.machineAsked&&!roster.biometric.machineRead?'The machine punches could not be read from HR Pulse just now, so Roster 2 cannot be judged. '+roster.biometric.machineError
  :roster.hrLeave&&!roster.hrLeave.read?'The leave and OD approved in HR Pulse could not be read just now, so Roster 2 cannot be judged. '+roster.hrLeave.error:'';

 // Step 1: the sites of the login with their saved state; a locked site carries its locked totals.
 async function overview({month,scope}){
  if(!validMonth(month))throw fail(400,'Choose a month from November 2026.');
  await ensure();
  const {rows}=await pool.query('SELECT site_key,site,roster1,roster2,locked_at,locked_by,locked_name,snapshot->\'summary\' AS summary FROM mis_final_roster_months WHERE month=$1',[month]);
  const saved=new Map(rows.map(r=>[r.site_key,r]));
  const sites=SITES.filter(site=>siteAllowed(scope,site)).map(site=>{
   const key=canonicalSiteName(site),row=saved.get(key);
   return {site,siteKey:key,roster1:row?.roster1||null,roster2:row?.roster2||null,lockedAt:row?.locked_at||null,lockedBy:row?.locked_name||row?.locked_by||'',summary:row?.locked_at?row.summary:null};
  });
  return {month,monthLabel:monthLabel(month),today:today(),sites,holidays:await holidays(pool,monthRange(month)),holidayRequests:await holidayRequests({scope})};
 }
 // The Waiting list of a locked month for the roster page. waitingPaid: a bank file of the month went to the bank, so what
 // still waits was not re-run before it (the page's heading says so).
 const waitingOf=async(at,month,lockedAt)=>{const waiting=await waitingForRerun({site:at.site,month,lockedAt});return {waiting,waitingPaid:waiting.length>0&&Boolean(await monthPaid({site:at.site,month}))};};
 // One site and month: as locked, or live with what stops each step. waiting true (the roster page): a locked month also
 // carries the fixes waiting for the re-run. A salary sheet or an approval reading the roster does not ask, and pays no read for it.
 async function siteRoster({site,month,waiting=false}){
  const at=place(site,month);
  await ensure();
  const row=await readState(pool,at.siteKey,month),state=stateOf(row);
  const request=row?.locked_at?await liveUnlock(at.siteKey,month):null;
  if(row?.locked_at&&row.snapshot)return {...row.snapshot,locked:true,state,otEditMonth:otEditMonth(),unlockRequest:request,directors:approversFor(await approvers(),at.site,4),...(waiting?await waitingOf(at,month,row.locked_at):{})};
  const roster=await liveRoster(at),noPunch=punchRefusal(roster);
  return {...roster,locked:false,state,otEditMonth:otEditMonth(),correctionRequests:await waitingCorrections(at.siteKey,at.range),
   refusals:{roster1:finalRefusal(1,state,roster.summary),roster2:noPunch||finalRefusal(2,state,roster.summary),lock:noPunch||lockRefusal(state,roster.summary)}};
 }
 // The roster page's read (VIEW_KEEP_MS above). fresh: the page's Refresh.
 const views=new Map();
 const dropViews=()=>views.clear();
 async function viewRoster({site,month,fresh=false}){
  const at=place(site,month),id=at.siteKey+'|'+month,held=views.get(id);
  if(held&&(!held.doneAt||now()-held.doneAt<(fresh?VIEW_FRESH_MS:VIEW_KEEP_MS)))return held.run;
  const entry={doneAt:0};
  entry.run=siteRoster({site,month,waiting:true}).then(roster=>{
   // A locked month is its saved copy: quick to read, and never kept here.
   if(roster.locked){if(views.get(id)===entry)views.delete(id);return roster;}
   entry.doneAt=now();
   return {...roster,builtAt:iso()};
  });
  views.set(id,entry);
  entry.run.catch(()=>{if(views.get(id)===entry)views.delete(id);});
  for(const [key,value] of views)if(key!==id&&(views.size>VIEW_MAX||(value.doneAt&&now()-value.doneAt>=VIEW_KEEP_MS)))views.delete(key);
  return entry.run;
 }
 // Whatever is changed here, the kept views go: the next read of the page builds the roster again.
 const changing=fn=>async(...args)=>{try{return await fn(...args);}finally{dropViews();}};
 const refuseLocked=async(db,siteKey,month)=>{if((await readState(db,siteKey,month))?.locked_at)throw fail(423,`The roster of ${monthLabel(month)} is locked for salary. A Director unlocks it with an OTP.`);};
 // A fix on a locked month is made and waits for the re-run; only a month whose bank file went to the bank is closed to it.
 // db: the client of the transaction that asks, so a transaction holding rows never waits on the pool for this check.
 const refusePaid=async(site,month,db=pool)=>{const why=await monthPaid({site,month},db);if(why)throw fail(423,why);};

 // HR decides a single punch: Present, Half day or Absent, with a reason. Every decision is kept (who, when, why);
 // a later one on the same day replaces the earlier one, which stays in the audit report.
 async function sanction({site,date,number,decision,reason,login,name}){
  if(!validDate(date))throw fail(400,'Choose the date of the punch.');
  const at=place(site,date.slice(0,7)),who=lower(login),why=clean(reason,500),no=employeeNumber(number);
  if(!SANCTION_DECISIONS.includes(decision))throw fail(400,'Choose Present, Half day or Absent.');
  if(why.length<REASON_MIN)throw fail(400,`Write why (at least ${REASON_MIN} letters). It is kept for audit.`);
  if(!no)throw fail(400,'Choose the employee.');
  await ensure();
  await refusePaid(at.site,at.month);
  const roster=await liveRoster(at),line=roster.people.find(p=>p.number===no),day=line?.days[date];
  if(!line||line.category!==STAFF)throw fail(409,'This person is not other staff of the site. A driver or operator is judged by the trip card.');
  if(!day?.single)throw fail(409,'This day has no single punch to decide (only In or only Out).');
  // Absent to Present needs the OTP of Mohit Chadda / Manish Chadda on every path (owner, 4 Dec 2026): a single punch decided Absent is not
  // decided again as Present or Half day here; it is made Present with the OTP (correct, below).
  if(day.mark==='A'&&decision!=='A')throw fail(409,`This single punch is Absent now. Absent to Present needs the OTP of ${CORRECTION_OTP_NAME}: use "Change Present to Absent, or Absent to Present" on this page.`);
  return transaction(async client=>{
   await refusePaid(at.site,at.month,client);
   await client.query('UPDATE mis_roster_punch_sanctions SET replaced_at=$4,replaced_by=$5 WHERE site_key=$1 AND book_date=$2::date AND employee_number=$3 AND replaced_at IS NULL',[at.siteKey,date,no,iso(),who]);
   await client.query(`INSERT INTO mis_roster_punch_sanctions(site_key,site,book_date,employee_number,employee_name,designation,in_time,out_time,decision,reason,decided_by,decided_name,decided_at)
    VALUES($1,$2,$3::date,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,[at.siteKey,at.site,date,no,line.name,line.designation,day.inTime||'',day.outTime||'',decision,why,who,clean(name,80)||who,iso()]);
   return {site:at.site,date,number:no,name:line.name,decision,before:day.sanctioned?day.sanction.decision:'MP'};
  });
 }
 // Every decision of the month at the sites of the login, user-wise.
 async function sanctions({month,site='',scope}){
  if(!validMonth(month))throw fail(400,'Choose a month from November 2026.');
  await ensure();
  const range=monthRange(month),only=site?canonicalSiteName(knownSite(site)):'';
  const {rows}=await pool.query(`SELECT id,site_key,site,book_date::text AS date,employee_number,employee_name,designation,in_time,out_time,decision,reason,decided_by,decided_name,decided_at,replaced_at
   FROM mis_roster_punch_sanctions WHERE book_date BETWEEN $1::date AND $2::date ORDER BY decided_at DESC,id DESC`,[range.from,range.to]);
  const lines=rows.filter(r=>siteAllowed(scope,r.site)&&(!only||r.site_key===only)).map(r=>({id:String(r.id),site:r.site,siteKey:r.site_key,date:r.date,employeeId:idLabel('CMPL',r.employee_number),number:r.employee_number,
   employeeName:r.employee_name,designation:r.designation,inTime:r.in_time,outTime:r.out_time,decision:r.decision,reason:r.reason,by:r.decided_by,name:r.decided_name||r.decided_by,at:r.decided_at,replaced:Boolean(r.replaced_at)}));
  return {month,monthLabel:monthLabel(month),decisions:lines.length,users:sanctionReport(lines)};
 }
 // OT days of an other-staff person for the month, entered by HR with a reason (a punch carries no trips or hours).
 async function staffOt({site,month,number,days,reason,login,name}){
  const at=place(site,month),who=lower(login),why=clean(reason,500),no=employeeNumber(number),count=Number(days);
  if(!STAFF_OT_PAID)throw fail(409,'OT days of other staff are not entered for now. A driver\'s or operator\'s OT comes from the shifts of the trip cards.');
  if(!no)throw fail(400,'Choose the employee.');
  if(!Number.isInteger(count)||count<0||count>STAFF_OT_MAX_DAYS)throw fail(400,`OT days are a whole number from 0 to ${STAFF_OT_MAX_DAYS}.`);
  if(why.length<REASON_MIN)throw fail(400,`Write why (at least ${REASON_MIN} letters). It is kept for audit.`);
  await ensure();
  await refuseLocked(pool,at.siteKey,month);
  const roster=await liveRoster(at),line=roster.people.find(p=>p.number===no);
  if(!line||line.category!==STAFF)throw fail(409,'OT days are entered only for other staff. A driver\'s or operator\'s OT days come from the trip cards.');
  return transaction(async client=>{
   await refuseLocked(client,at.siteKey,month);
   await client.query('UPDATE mis_roster_staff_ot SET replaced_at=$4,replaced_by=$5 WHERE site_key=$1 AND month=$2 AND employee_number=$3 AND replaced_at IS NULL',[at.siteKey,month,no,iso(),who]);
   await client.query(`INSERT INTO mis_roster_staff_ot(site_key,site,month,employee_number,employee_name,ot_days,reason,entered_by,entered_name,entered_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [at.siteKey,at.site,month,no,line.name,count,why,who,clean(name,80)||who,iso()]);
   return {site:at.site,month,number:no,name:line.name,days:count,before:line.otDays};
  });
 }

 // ---- PH Master (owner, 4 Dec 2026): "OTP ONLY TO MOHIT CHADDA AND NOT TO ANYBODY", valid 60 minutes ----
 // Nothing enters the calendar and nothing leaves it without his OTP. A request names the holiday and every site with its
 // date; ONE OTP sanctions all of them. The person who asked, or Mohit / Manish Chadda, enters it. A holiday changes the roster of
 // every site it covers: refused only when a bank file of one of them went to the bank for that month, when asked and again when the OTP
 // is entered. On a month locked for salary it is saved and waits for the re-run (owner, 5 Dec 2026).
 const paidUnder=async(scope,month,db=pool)=>{const why=[];for(const site of SITES.filter(site=>scopeCovers(scope,site))){const one=await monthPaid({site,month},db);if(one&&!why.includes(one))why.push(one);}return why;};
 const holidayPlace=(entry,scope,administrator,verb)=>{
  if(entry.wide&&!administrator)throw fail(403,`A holiday for a region or for all sites is ${verb} by an MIS administrator.`);
  if(!entry.wide)requireLogBookSite(scope,entry.scope);
 };
 const holidayHeld=async(db,entry)=>{
  const paid=await paidUnder(entry.scope,entry.date.slice(0,7),db);
  if(paid.length)throw fail(423,paid.join(' '));
 };
 // ---- No double (owner, 5 Dec 2026: "show me how many holidays we have already marked. Otherwise, it should not become
 // double") ---- The holidays already marked are the PH Master's own lines and the older list HR Pulse still sends.
 // HR Pulse answers a month at a time (its feed takes 31 days at most). A month's answer is kept 5 minutes, a month
 // before the current one an hour.
 const hrHolidayMonths=new Map();
 async function hrHolidaysOf(month){
  const hit=hrHolidayMonths.get(month);
  if(hit&&hit.until>now())return hit.holidays;
  const range=monthRange(month),list=hrHolidayLines(await hrLeaveOd({from:range.from,to:range.to}));
  hrHolidayMonths.set(month,{until:now()+(month<today().slice(0,7)?60:5)*60_000,holidays:list});
  return list;
 }
 // months: ['YYYY-MM'] → {holidays, missing: the months HR Pulse did not answer for}
 async function hrHolidaysIn(months){
  const read=await Promise.all(months.map(month=>hrHolidaysOf(month).then(list=>({month,list}),error=>({month,error}))));
  return {holidays:read.flatMap(r=>r.list||[]),missing:read.filter(r=>r.error).map(r=>r.month)};
 }
 // One line of a request against what is already marked (shared/ph-master.mjs holidayClash): the same date, or the same
 // name in the year, is refused; another holiday of the site in the same month or within 7 days passes only with
 // second:true. → the holidays it is second to. others: HR Pulse's lines, read when the OTP is asked.
 const holidayDoubles=async(db,entry,name,others=[])=>{
  const {rows}=await db.query('SELECT holiday_date::text AS date,name,scope FROM mis_public_holidays WHERE deleted_at IS NULL');
  const clash=holidayClash({scope:entry.scope,date:entry.date,name},[...rows,...others]);
  if(clash&&(clash.kind!=='near'||entry.second!==true))throw fail(409,clash.message);
  return clash?clash.with:[];
 };
 // Every holiday already marked, for the PH Master panel: its own lines of every month, and HR Pulse's list from
 // November 2026 to the current month (the latest 12 months at most; older rosters are locked for salary). HR Pulse's
 // lines are shown under the site's Pulse-II name ("Sasti OB" → Sasti OC).
 async function markedHolidays({scope}){
  const own=(await holidays()).filter(h=>h.scope==='*'||REGION_DATA.some(r=>r.code===h.scope)||siteAllowed(scope,h.scope));
  const months=[];
  for(let month=today().slice(0,7);month>=ROSTER_FIRST_MONTH&&months.length<12;month=monthBefore(month))months.unshift(month);
  const hr=await hrHolidaysIn(months);
  return {holidays:own,hrHolidays:hr.holidays.filter(h=>siteAllowed(scope,h.scope)).map(h=>({...h,scope:SITES.find(site=>scopeCovers(h.scope,site))||h.scope})).sort((a,b)=>a.date.localeCompare(b.date)||a.scope.localeCompare(b.scope)),hrMonths:months,hrMissing:hr.missing};
 }
 const publicHolidayRequest=row=>row&&({id:row.id,action:row.action,name:row.name,items:row.items||[],reason:row.reason||'',by:row.requested_name||row.requested_by,login:row.requested_by,at:row.requested_at,
  sentTo:row.sent_to||[],channels:row.channels||[],expiresAt:row.expires_at,status:row.status,money:row.money||null});
 // The tentative figure of a holiday (shared/decision-money.mjs): one day's pay of the people Employee Master lists at each site,
 // Site Staff left out (no PH). An upper figure. A region or all sites, or a read that fails: no figure, never a wrong one.
 async function holidayMoney(items){
  let people=0,amount=0,unknown=0,siteStaff=0;
  try{
   for(const item of items){
    if(item.scope==='*'||REGION_DATA.some(r=>r.code===item.scope))return null;
    const month=String(item.date).slice(0,7),numbers=(await sitePeople(place(item.scope,month).siteKey)).map(p=>p.number),pay=await payOf(numbers,month);
    for(const number of numbers){const line=pay[number];if(!line?.rate)unknown++;else if(line.scheme==='SITE')siteStaff++;else{people++;amount+=line.rate;}}
   }
  }catch(error){if(error?.status)return null;console.error('Holiday amount not worked out:',error?.message||error);return null;}
  return {people,amount:Math.round(amount),unknown,siteStaff};
 }
 async function sendHolidayRequest({action,holidayName,items,reason='',login,name}){
  if(!deliverOtp)throw fail(503,'OTP delivery is not set up on this server.');
  const who=lower(login),requestedName=clean(name,80)||who;
  const last=(await pool.query("SELECT requested_at FROM mis_ph_master_requests WHERE requested_by=$1 AND status='sent' ORDER BY requested_at DESC LIMIT 1",[who])).rows[0];
  if(last&&resendTooSoon(last.requested_at,{now:now()}))throw fail(429,`An OTP was sent to ${PH_OTP_NAME} less than a minute ago. Wait before asking again.`);
  const id=randomUUID(),otp=generateOtp(),money=await holidayMoney(items);
  const delivery=await deliverOtp({logins:[...PH_OTP_LOGINS],message:holidayOtpText({action,name:holidayName,items,requestedBy:requestedName,reason,otp,money:holidayMoneyWords(action,money)}),otp,eventKey:'ph-master-otp:'+id});
  if(!delivery?.sentTo?.length)throw fail(409,(`${PH_OTP_NAME} have no Telegram or mobile registered, so the OTP cannot be sent. `+(delivery?.failures||[]).join(' ')).trim());
  const saved=(await pool.query(`INSERT INTO mis_ph_master_requests(id,action,name,items,reason,requested_by,requested_name,requested_at,sent_to,channels,otp_hash,expires_at,money)
   VALUES($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb) RETURNING *`,[id,action,holidayName,JSON.stringify(items),reason,who,requestedName,iso(),delivery.sentTo,delivery.channels||[],hashOtp(id,otp),phExpiresAt(now()),money?JSON.stringify(money):null])).rows[0];
  return {waiting:publicHolidayRequest(saved)};
 }
 // Send the OTP of a waiting request again (owner, 7 Dec 2026: "sometimes OTP doesn't come"): once a minute, by the person who
 // asked or Mohit / Manish Chadda. The new OTP is written first, so the OTP kept is always the OTP sent; the earlier one stops.
 async function resendHoliday({id,login}){
  if(!/^[0-9a-f-]{36}$/i.test(String(id||'')))throw fail(400,'Invalid OTP reference.');
  if(!deliverOtp)throw fail(503,'OTP delivery is not set up on this server.');
  await ensure();
  const who=lower(login),row=(await pool.query("SELECT * FROM mis_ph_master_requests WHERE id=$1 AND status='sent'",[id])).rows[0];
  if(!row)throw fail(409,'This request is no longer waiting for an OTP. Read the screen again.');
  if(who!==row.requested_by&&!(row.sent_to||[]).includes(who))throw fail(403,`Only the person who asked, or ${PH_OTP_NAME}, can send this OTP again.`);
  if(resendTooSoon(row.otp_sent_at||row.requested_at,{now:now()}))throw fail(429,`An OTP was sent to ${PH_OTP_NAME} less than a minute ago. Wait a minute, then send it again.`);
  const otp=generateOtp(),sentAt=iso(),expires=phExpiresAt(now());
  const wrote=await pool.query("UPDATE mis_ph_master_requests SET otp_hash=$2,expires_at=$3,attempts=0,otp_sent_at=$4 WHERE id=$1 AND status='sent' AND otp_hash=$5",[id,hashOtp(id,otp),expires,sentAt,row.otp_hash]);
  if(!wrote.rowCount)throw fail(409,'Another OTP was asked for this request just now. Read the screen again.');
  const delivery=await deliverOtp({logins:[...PH_OTP_LOGINS],message:holidayOtpText({action:row.action,name:row.name,items:row.items||[],requestedBy:row.requested_name||row.requested_by,reason:row.reason||'',otp,money:holidayMoneyWords(row.action,row.money),again:true}),otp,eventKey:'ph-master-otp:'+id+':'+sentAt});
  if(!delivery?.sentTo?.length){
   await pool.query("UPDATE mis_ph_master_requests SET otp_hash=$2,expires_at=$3,attempts=$4,otp_sent_at=$5 WHERE id=$1 AND status='sent' AND otp_hash=$6",[id,row.otp_hash,row.expires_at,row.attempts,row.otp_sent_at,hashOtp(id,otp)]);
   throw fail(409,(`${PH_OTP_NAME} could not be sent the OTP again; the earlier OTP still works. `+(delivery?.failures||[]).join(' ')).trim());
  }
  const saved=(await pool.query('UPDATE mis_ph_master_requests SET sent_to=$2,channels=$3 WHERE id=$1 RETURNING *',[id,delivery.sentTo,delivery.channels||[]])).rows[0];
  return {waiting:publicHolidayRequest(saved)};
 }
 // A new holiday: {name,items:[{scope,date}]}. Nothing is in the calendar until the OTP is entered.
 async function requestHolidays({body,login,name,scope,administrator}){
  const checked=checkHolidayRequest(body);
  if(checked.error)throw fail(400,checked.error);
  for(const entry of checked.items)holidayPlace(entry,scope,administrator,'entered');
  await ensure();
  // HR Pulse's list is read for the months each date touches; unread, a double cannot be ruled out, so nothing is sent.
  const hr=await hrHolidaysIn([...new Set(checked.items.filter(entry=>!entry.wide).flatMap(entry=>holidayMonthsNear(entry.date)))].filter(month=>month>=ROSTER_FIRST_MONTH));
  if(hr.missing.length)throw fail(503,`The holidays HR Pulse holds for ${hr.missing.map(monthLabel).join(', ')} could not be read just now, so a double holiday cannot be ruled out. Try again in a minute.`);
  const items=[];
  for(const entry of checked.items){
   await holidayHeld(pool,entry);
   const besides=await holidayDoubles(pool,entry,checked.name,hr.holidays);
   items.push({date:entry.date,scope:entry.scope,...(besides.length?{second:true,also:besides.map(holidayTold).join(' and ')}:{})});
  }
  return sendHolidayRequest({action:'add',holidayName:checked.name,items,login,name});
 }
 // Removing a holiday needs the same OTP. A waiting request for the same holiday is replaced.
 async function requestHolidayRemoval({id,reason,login,name,scope,administrator}){
  if(!/^[1-9]\d{0,17}$/.test(String(id||'')))throw fail(400,'Choose the holiday.');
  const why=clean(reason,500);
  if(why.length<REASON_MIN)throw fail(400,`Write why the holiday is removed (at least ${REASON_MIN} letters).`);
  await ensure();
  const row=(await pool.query('SELECT id,holiday_date::text AS date,name,scope FROM mis_public_holidays WHERE id=$1 AND deleted_at IS NULL',[id])).rows[0];
  if(!row)throw fail(404,'This holiday is not in the calendar any more.');
  const entry={date:row.date,scope:row.scope,wide:row.scope==='*'||REGION_DATA.some(r=>r.code===row.scope)};
  holidayPlace(entry,scope,administrator,'removed');
  await holidayHeld(pool,entry);
  const answer=await sendHolidayRequest({action:'remove',holidayName:row.name,items:[{id:String(row.id),date:row.date,scope:row.scope}],reason:why,login,name});
  await pool.query("UPDATE mis_ph_master_requests SET status='cancelled' WHERE action='remove' AND status='sent' AND id<>$1 AND items->0->>'id'=$2",[answer.waiting.id,String(row.id)]);
  return answer;
 }
 // The OTP. Right: every site of the request is in the calendar (or the holiday is out of it). Wrong: counted, five at most.
 async function verifyHoliday({id,otp,login,name}){
  if(!/^[0-9a-f-]{36}$/i.test(String(id||'')))throw fail(400,'Invalid OTP reference.');
  await ensure();
  const who=lower(login),at_=iso();
  const client=await pool.connect();
  let answer=null,record=null;
  try{
   await client.query('BEGIN');
   const row=(await client.query('SELECT * FROM mis_ph_master_requests WHERE id=$1 FOR UPDATE',[id])).rows[0];
   if(row&&who!==row.requested_by&&!(row.sent_to||[]).includes(who))throw fail(403,`Only the person who asked, or ${PH_OTP_NAME}, can enter this OTP.`);
   const check=checkOtpAttempt(row,otp,{now:now()});
   if(!check.ok){
    if(row&&check.status!=='missing'&&(check.status!==row.status||(check.attempts??row.attempts)!==row.attempts))await client.query('UPDATE mis_ph_master_requests SET status=$2,attempts=$3 WHERE id=$1',[row.id,check.status,check.attempts??row.attempts]);
    await client.query('COMMIT');
    throw fail(400,check.message);
   }
   const items=row.items||[],enteredBy=clean(name,80)||who,done=[];
   // What changed since the OTP was asked (a bank file of the month gone to the bank, the date taken, the holiday already gone)
   // stops the whole request. A roster locked meanwhile does not: the holiday is saved and waits for the re-run.
   let stop=null;
   try{
    for(const item of items){
     await holidayHeld(client,item);
     if(row.action==='add')await holidayDoubles(client,item,row.name);
     else if(!(await client.query('SELECT 1 FROM mis_public_holidays WHERE id=$1 AND deleted_at IS NULL FOR UPDATE',[item.id])).rows.length)throw fail(404,'This holiday is not in the calendar any more.');
    }
   }catch(error){if(!error.status)throw error;stop=error;}
   if(stop){await client.query("UPDATE mis_ph_master_requests SET status='cancelled' WHERE id=$1",[row.id]);await client.query('COMMIT');throw stop;}
   for(const item of items){
    if(row.action==='add'){
     const saved=(await client.query('INSERT INTO mis_public_holidays(holiday_date,name,scope,created_by,created_name,created_at,request_id,sanctioned_by) VALUES($1::date,$2,$3,$4,$5,$6,$7,$8) RETURNING id',
      [item.date,row.name,item.scope,row.requested_by,row.requested_name||row.requested_by,at_,row.id,otpPeopleNames(row.sent_to)||PH_OTP_NAME])).rows[0];
     done.push({id:String(saved.id),date:item.date,name:row.name,scope:item.scope});
    }else{
     await client.query('UPDATE mis_public_holidays SET deleted_at=$2,deleted_by=$3,deleted_name=$4,delete_reason=$5,delete_request_id=$6 WHERE id=$1',[item.id,at_,row.requested_by,row.requested_name||row.requested_by,row.reason,row.id]);
     done.push({id:String(item.id),date:item.date,name:row.name,scope:item.scope,removed:true});
    }
   }
   await client.query("UPDATE mis_ph_master_requests SET status='used',used_at=$2,used_by=$3,attempts=$4 WHERE id=$1",[row.id,at_,who,check.attempts]);
   await client.query('COMMIT');
   answer={done:true,action:row.action,name:row.name,reason:row.reason||'',askedBy:row.requested_name||row.requested_by,enteredBy,holidays:done};
   record=holidayResultRecord({...row,status:'used',used_at:at_,used_by:enteredBy},done.map(h=>({date:h.date,scope:h.scope})));
  }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}
  finally{client.release();}
  // Saved: now the result to the people of the sanction (5 Dec 2026). It never undoes the holiday.
  const resultSentTo=await sendResult({record,sites:record.sites,build:buildHolidayPdf,fileName:holidayResultFileName,caption:holidayResultCaption,eventKey:'ph-master-result:'+record.requestId});
  return {...answer,resultSentTo};
 }
 // After a critical OTP passes: its result PDF on Telegram to Mohit and Manish Chadda, Rohit Karade and each touched site's
 // Site HR, Office HR and RHR (shared/sanction-results.mjs). A result that cannot be made or sent never undoes the sanction.
 async function sendResult({record,sites,build,fileName,caption,eventKey}){
  if(!sendPdf||!record)return [];
  try{
   const logins=sanctionResultLogins(await approvers(),sites,{askedBy:record.askedLogin});
   const sent=await sendPdf({logins,buffer:await build(record),filename:fileName(record),caption:caption(record),eventKey});
   return Array.isArray(sent)?sent:[];
  }catch(error){console.error('Sanction result not sent:',error?.message||error);return [];}
 }
 // The requests still waiting for the OTP, for the sites of the login (a region or all sites: everyone sees it waiting).
 async function holidayRequests({scope}){
  await ensure();
  const {rows}=await pool.query("SELECT * FROM mis_ph_master_requests WHERE status='sent' AND expires_at>$1 ORDER BY requested_at DESC LIMIT 50",[iso()]);
  return rows.filter(r=>(r.items||[]).every(item=>item.scope==='*'||REGION_DATA.some(region=>region.code===item.scope)||siteAllowed(scope,item.scope))).map(publicHolidayRequest);
 }

 // HR marks Roster 1 or Roster 2 final for the site and month, or takes it back (with a reason) before the lock.
 async function markFinal({site,month,roster,final,reason,login,name}){
  const at=place(site,month),which=Number(roster),who=lower(login),label=clean(name,80)||who,why=clean(reason,500);
  if(which!==1&&which!==2)throw fail(400,'Choose Roster 1 or Roster 2.');
  await ensure();
  let live=null;
  if(final){
   live=await liveRoster(at);
   const refusal=(which===2&&punchRefusal(live))||finalRefusal(which,stateOf(await readState(pool,at.siteKey,month)),live.summary);
   if(refusal)throw fail(409,refusal);
  }else if(why.length<REASON_MIN)throw fail(400,`Write why Roster ${which} is taken back (at least ${REASON_MIN} letters).`);
  return transaction(async client=>{
   const row=await readState(client,at.siteKey,month,true),fields=fieldsOf(row),key='roster'+which;
   if(fields.lockedAt)throw fail(423,'This roster is locked for salary. A Director unlocks it with an OTP.');
   if(final&&fields[key])throw fail(409,`Roster ${which} is already marked final.`);
   if(!final&&!fields[key])throw fail(409,`Roster ${which} is not marked final.`);
   const at_=iso();
   fields[key]=final?{by:who,name:label,at:at_}:null;
   await saveState(client,at,fields,{action:`roster${which}-${final?'final':'taken-back'}`,by:who,name:label,at:at_,...(final?{}:{reason:why})});
   return {site:at.site,month,roster:which,final:Boolean(final)};
  });
 }
 // The roster as kept when locked: one shape for a lock and for a re-run.
 const snapshotOf=(live,lockedAt,label)=>({site:live.site,month:live.month,days:live.days,people:live.people,pendingDates:live.pendingDates,summary:live.summary,holidays:live.holidays,biometric:live.biometric,today:live.today,closesOn:live.closesOn||'',leaveRule:live.leaveRule,
  lockedAt,lockedBy:label,salary:salaryLines(live)});
 // Re-run salary (owner, 5 Dec 2026): a locked month rebuilt with today's rules and the people it was locked with. Reads only.
 async function rerunRoster({site,month}){
  const at=place(site,month);
  await ensure();
  const row=await readState(pool,at.siteKey,month);
  if(!row?.locked_at||!row.snapshot)return null;
  // Before the build reads anything: the time the new lock will carry, and the site's fixes as they stand (relockForRerun).
  const builtAt=iso(),fixes=(await fixState(pool,at)).mark;
  const old=row.snapshot,live=await liveRoster(at,{keep:(old.people||[]).map(p=>({number:p.number,name:p.name,designation:p.designation}))});
  const salary=salaryLines(live),refusal=punchRefusal(live)||lockRefusal({roster1:row.roster1,roster2:row.roster2,lockedAt:null},live.summary);
  return {site:at.site,siteKey:at.siteKey,month,lockedAt:row.locked_at,builtAt,fixes,old,live,salary,refusal,changed:personChanges(old.salary,salary).length>0};
 }
 // The fixes of a site and month that a roster build reads and the Waiting list shows (the same four sources as waitingForRerun),
 // as they stand on db: mark changes whenever one is added, sanctioned, replaced or removed, whatever its time stamp says;
 // latest is the newest time stamp among them (ms). Read on the caller's client inside a transaction; no table is asked for
 // that may be missing (a failed statement would end the transaction).
 async function fixState(db,at){
  const range=monthRange(at.month),key=[at.siteKey,range.from,range.to],lines=[];let latest=0;
  const seen=(kind,id,ended,...stamps)=>{lines.push(`${kind}${id}${ended?'-':'+'}`);for(const stamp of stamps)if(stamp)latest=Math.max(latest,new Date(stamp).getTime());};
  for(const r of (await db.query(`SELECT id,requested_at,used_at,replaced_at FROM mis_roster_day_corrections WHERE status='live' AND site_key=$1 AND book_date BETWEEN $2::date AND $3::date`,key)).rows)seen('c',r.id,r.replaced_at,r.requested_at,r.used_at,r.replaced_at);
  for(const r of (await db.query('SELECT id,decided_at,replaced_at FROM mis_roster_punch_sanctions WHERE site_key=$1 AND book_date BETWEEN $2::date AND $3::date',key)).rows)seen('s',r.id,r.replaced_at,r.decided_at,r.replaced_at);
  for(const r of (await db.query('SELECT id,scope,created_at,deleted_at FROM mis_public_holidays WHERE holiday_date BETWEEN $1::date AND $2::date',[range.from,range.to])).rows)if(scopeCovers(r.scope,at.site))seen('h',r.id,r.deleted_at,r.created_at,r.deleted_at);
  if((await db.query('SELECT to_regclass($1) AS found',['mis_roster_ot_edits'])).rows[0]?.found)
   for(const r of (await db.query('SELECT id,edited_at,replaced_at FROM mis_roster_ot_edits WHERE site_key=$1 AND book_date BETWEEN $2::date AND $3::date',key)).rows)seen('o',r.id,r.replaced_at,r.edited_at,r.replaced_at);
  if((await db.query('SELECT to_regclass($1) AS found',['mis_roster_sheet_decisions'])).rows[0]?.found)
   for(const r of (await db.query('SELECT id,decided_at,replaced_at FROM mis_roster_sheet_decisions WHERE site_key=$1 AND book_date BETWEEN $2::date AND $3::date',key)).rows)seen('d',r.id,r.replaced_at,r.decided_at,r.replaced_at);
  if((await db.query('SELECT to_regclass($1) AS found',['mis_leave_records'])).rows[0]?.found)
   for(const r of (await db.query('SELECT id,created_at,deleted_at FROM mis_leave_records WHERE site_key=$1 AND from_date<=$3::date AND to_date>=$2::date',key)).rows)seen('l',r.id,r.deleted_at,r.created_at,r.deleted_at);
  return {mark:lines.sort().join(' '),latest};
 }
 // Locks a re-run month again in place, inside the caller's transaction (client): both rosters stay final as they were.
 // builtAt, fixes: what rerunRoster took before it built `live`. The new lock time is builtAt, not the time of this write: a fix
 // committed while the site was being worked out is not in `live`, so it must stay after the lock time and keep waiting. And
 // when a fix of the site and month was added, sanctioned, replaced or removed since (its rows differ from `fixes`, or one
 // carries a time after builtAt), the site is not locked at all: the error has skip set and the re-run lists the site skipped.
 async function relockForRerun(client,{site,month,live,expectLockedAt,builtAt,fixes,by,rerunId}){
  const at=place(site,month),who=lower(by?.login),label=clean(by?.name,80)||who;
  const row=await readState(client,at.siteKey,month,true);
  if(!row?.locked_at||new Date(row.locked_at).getTime()!==new Date(expectLockedAt).getTime())throw fail(409,`The roster of ${at.site} for ${monthLabel(month)} was unlocked or locked again since the preview.`);
  const built=new Date(builtAt||NaN).getTime();
  if(!Number.isFinite(built)||typeof fixes!=='string')throw fail(500,'The re-run did not say when the roster was built.');
  const standing=await fixState(client,at);
  if(standing.mark!==fixes||standing.latest>built)throw Object.assign(fail(409,RERUN_FIX_CHANGED),{skip:true});
  const at_=new Date(built).toISOString(),fields=fieldsOf(row);
  await saveState(client,at,{...fields,lockedAt:at_,lockedBy:who,lockedName:label,snapshot:snapshotOf(live,at_,label)},
   {action:'re-run',by:who,name:label,at:at_,rerunId,wasLockedAt:new Date(row.locked_at).toISOString(),people:live.people.length,payableDays:live.summary.payableDays,otDays:live.summary.otDays});
  return {lockedAt:at_};
 }
 // Lock for salary: both rosters final, nothing open, the month ended. The roster is kept exactly as it is now.
 async function lock({site,month,login,name}){
  const at=place(site,month),who=lower(login),label=clean(name,80)||who;
  await ensure();
  // The lock time is taken before the roster is built: a fix committed while it is built is not in the snapshot, so it must
  // carry a later time than the lock and show under Waiting for re-run.
  const at_=iso();
  const live=await liveRoster(at);
  return transaction(async client=>{
   const row=await readState(client,at.siteKey,month,true),fields=fieldsOf(row);
   const refusal=punchRefusal(live)||lockRefusal(stateOf(row),live.summary);
   if(refusal)throw fail(409,refusal);
   const snapshot=snapshotOf(live,at_,label);
   await saveState(client,at,{...fields,lockedAt:at_,lockedBy:who,lockedName:label,snapshot},{action:'locked',by:who,name:label,at:at_,people:live.people.length,payableDays:live.summary.payableDays,otDays:live.summary.otDays});
   return {site:at.site,month,locked:true,lockedAt:at_,people:live.people.length,payableDays:live.summary.payableDays,otDays:live.summary.otDays};
  });
 }

 // ---- Present ↔ Absent corrections (owner, 4 Dec 2026; shared/roster-correction.mjs) ----
 // P → A is saved at once. A → P (also the way a P → A is taken back) waits for the OTP of Mohit / Manish Chadda, 60 minutes.
 // A month locked for salary takes them too and they wait for the re-run (owner, 5 Dec 2026); a month whose bank file went to the bank is closed.
 const liveCorrections=async(db,siteKey,range)=>{
  try{return (await db.query(`SELECT employee_number AS number,book_date::text AS date,to_mark AS "to",reason,remark,requested_by AS by,requested_name AS name,COALESCE(used_at,requested_at) AS at
   FROM mis_roster_day_corrections WHERE status='live' AND replaced_at IS NULL AND site_key=$1 AND book_date BETWEEN $2::date AND $3::date`,[siteKey,range.from,range.to])).rows;}
  catch(error){if(missing(error))return [];throw error;}
 };
 const waitingCorrections=async(siteKey,range)=>(await pool.query(`SELECT *,book_date::text AS date FROM mis_roster_day_corrections WHERE status='sent' AND expires_at>$4 AND site_key=$1 AND book_date BETWEEN $2::date AND $3::date ORDER BY requested_at DESC`,[siteKey,range.from,range.to,iso()])).rows.map(publicCorrection);
 const dateOf=value=>typeof value==='string'?value.slice(0,10):new Date(value.getTime()-value.getTimezoneOffset()*60000).toISOString().slice(0,10);
 const publicCorrection=row=>row&&{id:row.id,site:row.site,date:dateOf(row.date||row.book_date),number:row.employee_number,name:row.employee_name,
  from:row.from_mark,to:row.to_mark,reason:row.reason,remark:row.remark,status:row.replaced_at?'replaced':row.status,by:row.requested_name||row.requested_by,at:row.requested_at,sentTo:row.sent_to||[],channels:row.channels||[],
  expiresAt:row.expires_at||null,approvedBy:row.used_by||'',approvedAt:row.used_at||null,replacedAt:row.replaced_at||null,batch:row.batch_id||''};
 const CORRECTION_COLUMNS='*,book_date::text AS date';
 const retire=(client,siteKey,date,number,at_,by)=>client.query("UPDATE mis_roster_day_corrections SET replaced_at=$4,replaced_by=$5 WHERE site_key=$1 AND book_date=$2::date AND employee_number=$3 AND status='live' AND replaced_at IS NULL",[siteKey,date,number,at_,by]);
 async function correct({site,date,number,to,reason,remark,login,name}){
  if(!validDate(date))throw fail(400,'Choose the date.');
  const at=place(site,date.slice(0,7)),who=lower(login),no=employeeNumber(number),why=clean(reason,600),note=clean(remark,500);
  if(!no)throw fail(400,'Choose the employee.');
  await ensure();
  await refusePaid(at.site,at.month);
  if(date>today())throw fail(409,'This date has not arrived.');
  const roster=await liveRoster(at),line=roster.people.find(p=>p.number===no),day=line?.days[date];
  if(!line||!day)throw fail(409,'This person is not on the roster of the site for this month.');
  const refusal=correctionRefusal({mark:correctionMark(day),to,reason:why,remark:note});
  if(refusal)throw fail(400,refusal);
  const id=randomUUID(),requestedName=clean(name,80)||who,at_=iso();
  const values=[id,at.siteKey,at.site,date,no,line.name,day.mark,to,why,note,who,requestedName,at_];
  if(!correctionNeedsOtp(to))return transaction(async client=>{
   await refusePaid(at.site,at.month,client);
   await retire(client,at.siteKey,date,no,at_,id);
   const saved=(await client.query(`INSERT INTO mis_roster_day_corrections(id,site_key,site,book_date,employee_number,employee_name,from_mark,to_mark,reason,remark,requested_by,requested_name,requested_at,status)
    VALUES($1,$2,$3,$4::date,$5,$6,$7,$8,$9,$10,$11,$12,$13,'live') RETURNING ${CORRECTION_COLUMNS}`,values)).rows[0];
   return {done:true,correction:publicCorrection(saved)};
  });
  if(!deliverOtp)throw fail(503,'OTP delivery is not set up on this server.');
  const waiting=(await pool.query("SELECT * FROM mis_roster_day_corrections WHERE site_key=$1 AND book_date=$2::date AND employee_number=$3 AND status='sent' ORDER BY requested_at DESC LIMIT 1",[at.siteKey,date,no])).rows[0];
  if(waiting&&resendTooSoon(waiting.requested_at,{now:now()}))throw fail(429,`An OTP was sent to ${CORRECTION_OTP_NAME} less than a minute ago. Wait before asking again.`);
  const otp=generateOtp(),pay=await payOf([no],at.month);
  const delivery=await deliverOtp({logins:[...CORRECTION_OTP_LOGINS],message:correctionOtpText({site:at.site,date,employee:`${idLabel('CMPL',no)} ${line.name}`,requestedBy:requestedName,reason:why,remark:note,otp,scheme:correctionScheme(pay[no]?.scheme),money:correctionLoss([{number:no}],pay)}),otp,eventKey:'final-roster-correction-otp:'+id});
  if(!delivery?.sentTo?.length)throw fail(409,(`${CORRECTION_OTP_NAME} have no Telegram or mobile registered, so the OTP cannot be sent. `+(delivery?.failures||[]).join(' ')).trim());
  if(waiting)await pool.query("UPDATE mis_roster_day_corrections SET status='cancelled' WHERE id=$1 AND status='sent'",[waiting.id]);
  const saved=(await pool.query(`INSERT INTO mis_roster_day_corrections(id,site_key,site,book_date,employee_number,employee_name,from_mark,to_mark,reason,remark,requested_by,requested_name,requested_at,status,sent_to,channels,otp_hash,expires_at)
   VALUES($1,$2,$3,$4::date,$5,$6,$7,$8,$9,$10,$11,$12,$13,'sent',$14,$15,$16,$17) RETURNING ${CORRECTION_COLUMNS}`,[...values,delivery.sentTo,delivery.channels||[],hashOtp(id,otp),correctionExpiresAt(now())])).rows[0];
  return {done:false,correction:publicCorrection(saved)};
 }
 // ---- OT days edited by HR (owner, 6 Dec 2026; shared/roster-ot-edit.mjs) ----
 // A driver's or operator's OT of one date is lowered at once, no OTP, only in the month otEditMonth() names. Setting it back
 // to the cards' OT takes the edit back. A locked month takes it and it waits for the re-run; a paid month does not.
 // The days decided on Site Sheet vs Trip Card with the Director OTP (owner, 15 Dec 2026; server/routes/hr-attendance-change.mjs
 // writes them). Only this roster reads them.
 const liveSheetDecisions=async(db,siteKey,range)=>{
  try{return (await db.query(`SELECT employee_number AS number,book_date::text AS date,decision,kind,sheet_says AS "sheetSays",remark,reason,requested_by AS by,
    COALESCE(NULLIF(requested_name,''),requested_by) AS name,sent_to AS "sentTo",decided_at AS at FROM mis_roster_sheet_decisions
   WHERE replaced_at IS NULL AND site_key=$1 AND book_date BETWEEN $2::date AND $3::date`,[siteKey,range.from,range.to])).rows.map(({sentTo,...row})=>({...row,otpFrom:otpPeopleNames(sentTo)||CORRECTION_OTP_NAME}));}
  catch(error){if(missing(error))return [];throw error;}
 };
 const liveOtEdits=async(db,siteKey,range)=>{
  try{return (await db.query(`SELECT employee_number AS number,book_date::text AS date,ot_days AS ot,reason,edited_by AS by,edited_name AS name,edited_at AS at
   FROM mis_roster_ot_edits WHERE replaced_at IS NULL AND site_key=$1 AND book_date BETWEEN $2::date AND $3::date`,[siteKey,range.from,range.to])).rows;}
  catch(error){if(missing(error))return [];throw error;}
 };
 async function editOt({site,date,number,ot,reason,login,name}){
  if(!validDate(date))throw fail(400,'Choose the date.');
  const at=place(site,date.slice(0,7)),who=lower(login),no=employeeNumber(number),why=clean(reason,500),label=clean(name,80)||who;
  if(!no)throw fail(400,'Choose the employee.');
  const editMonth=otEditMonth();
  if(date.slice(0,7)!==editMonth)throw fail(400,otEditRefusal({date,editMonth}));
  await ensure();
  await refusePaid(at.site,at.month);
  if(date>today())throw fail(409,'This date has not arrived.');
  const roster=await liveRoster(at),line=roster.people.find(p=>p.number===no),day=line?.days[date];
  if(!line||!day)throw fail(409,'This person is not on the roster of the site for this month.');
  const refusal=otEditRefusal({date,editMonth,category:line.category,day,ot,reason:why});
  if(refusal)throw fail(400,refusal);
  const card=cardOtOf(day),to=Number(ot),before=Number(day.ot)||0,at_=iso(),id=randomUUID(),back=to===card;
  return transaction(async client=>{
   await refusePaid(at.site,at.month,client);
   await client.query('UPDATE mis_roster_ot_edits SET replaced_at=$4,replaced_by=$5 WHERE site_key=$1 AND book_date=$2::date AND employee_number=$3 AND replaced_at IS NULL',[at.siteKey,date,no,at_,id]);
   // Back to the cards' OT: the edit is taken back; the row is kept (already replaced) for the audit and the re-run.
   await client.query(`INSERT INTO mis_roster_ot_edits(id,site_key,site,book_date,employee_number,employee_name,card_ot,ot_days,reason,edited_by,edited_name,edited_at,replaced_at,replaced_by)
    VALUES($1,$2,$3,$4::date,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,[id,at.siteKey,at.site,date,no,line.name,card,to,why,who,label,at_,back?at_:null,back?'taken back':null]);
   return {site:at.site,date,number:no,name:line.name,cardOt:card,before,ot:to,takenBack:back};
  });
 }
 // Many days in one request (owner, 4 Dec 2026: "give option to make multiple A to P and P to A with single OTP"): days of
 // one site and month, of one person or many. Every day is checked first; one that is refused stops the whole request and
 // nothing is saved. Present to Absent days are saved at once; all the Absent to Present days wait for ONE OTP to Mohit / Manish Chadda.
 async function correctMany({site,items,login,name}){
  const list=Array.isArray(items)?items:[];
  if(!list.length)throw fail(400,'Tick at least one day.');
  if(list.length>CORRECTION_BATCH_MAX)throw fail(400,`At most ${CORRECTION_BATCH_MAX} days go in one request.`);
  const months=new Set(list.map(item=>String(item?.date||'').slice(0,7)));
  if(list.some(item=>!validDate(item?.date))||months.size!==1)throw fail(400,'Choose days of one month.');
  const at=place(site,[...months][0]),who=lower(login),requestedName=clean(name,80)||who,at_=iso();
  await ensure();
  await refusePaid(at.site,at.month);
  const roster=await liveRoster(at),seen=new Set(),rows=[];
  for(const item of list){
   const no=employeeNumber(item.number),date=item.date,why=clean(item.reason,600),note=clean(item.remark,500),line=no?roster.people.find(p=>p.number===no):null,day=line?.days[date];
   const label=`${date.slice(8,10)}-${date.slice(5,7)}-${date.slice(0,4)}${line?` ${idLabel('CMPL',no)} ${line.name}`:''}`;
   if(!line||!day)throw fail(409,`${label}: this person is not on the roster of the site for this month.`);
   if(date>today())throw fail(409,`${label}: this date has not arrived.`);
   if(seen.has(no+'|'+date))throw fail(400,`${label}: the same day is ticked twice.`);
   seen.add(no+'|'+date);
   const refusal=correctionRefusal({mark:correctionMark(day),to:item.to,reason:why,remark:note});
   if(refusal)throw fail(400,`${label}: ${refusal}`);
   rows.push({id:randomUUID(),no,date,name:line.name,from:day.mark,to:item.to,why,note});
  }
  const toPresent=rows.filter(r=>correctionNeedsOtp(r.to)),toAbsent=rows.filter(r=>!correctionNeedsOtp(r.to));
  let batch=null,otp='',delivery=null,stale=[],pay={};
  if(toPresent.length){
   if(!deliverOtp)throw fail(503,'OTP delivery is not set up on this server.');
   const asked=new Set(toPresent.map(r=>r.no+'|'+r.date));
   const waiting=(await pool.query("SELECT id,requested_at,employee_number,book_date::text AS date FROM mis_roster_day_corrections WHERE site_key=$1 AND status='sent' AND book_date BETWEEN $2::date AND $3::date",[at.siteKey,at.range.from,at.range.to])).rows.filter(w=>asked.has(w.employee_number+'|'+w.date));
   if(waiting.some(w=>resendTooSoon(w.requested_at,{now:now()})))throw fail(429,`An OTP was sent to ${CORRECTION_OTP_NAME} less than a minute ago. Wait before asking again.`);
   batch=randomUUID();otp=generateOtp();stale=waiting.map(w=>w.id);pay=await payOf(toPresent.map(r=>r.no),at.month);
   delivery=await deliverOtp({logins:[...CORRECTION_OTP_LOGINS],message:batchText({site:at.site,requestedBy:requestedName,otp,rows:toPresent,pay,absent:toAbsent.length}),otp,eventKey:'final-roster-correction-otp:'+batch});
   if(!delivery?.sentTo?.length)throw fail(409,(`${CORRECTION_OTP_NAME} have no Telegram or mobile registered, so the OTP cannot be sent. `+(delivery?.failures||[]).join(' ')).trim());
  }
  const answer=await transaction(async client=>{
   await refusePaid(at.site,at.month,client);
   if(stale.length)await client.query("UPDATE mis_roster_day_corrections SET status='cancelled' WHERE id=ANY($1::uuid[]) AND status='sent'",[stale]);
   const values=r=>[r.id,at.siteKey,at.site,r.date,r.no,r.name,r.from,r.to,r.why,r.note,who,requestedName,at_];
   const saved=[],waits=[];
   for(const r of toAbsent){
    await retire(client,at.siteKey,r.date,r.no,at_,r.id);
    saved.push((await client.query(`INSERT INTO mis_roster_day_corrections(id,site_key,site,book_date,employee_number,employee_name,from_mark,to_mark,reason,remark,requested_by,requested_name,requested_at,status)
     VALUES($1,$2,$3,$4::date,$5,$6,$7,$8,$9,$10,$11,$12,$13,'live') RETURNING ${CORRECTION_COLUMNS}`,values(r))).rows[0]);
   }
   for(const r of toPresent)waits.push((await client.query(`INSERT INTO mis_roster_day_corrections(id,site_key,site,book_date,employee_number,employee_name,from_mark,to_mark,reason,remark,requested_by,requested_name,requested_at,status,sent_to,channels,otp_hash,expires_at,batch_id)
     VALUES($1,$2,$3,$4::date,$5,$6,$7,$8,$9,$10,$11,$12,$13,'sent',$14,$15,$16,$17,$18) RETURNING ${CORRECTION_COLUMNS}`,[...values(r),delivery.sentTo,delivery.channels||[],hashOtp(batch,otp),correctionExpiresAt(now()),batch])).rows[0]);
   return {done:!waits.length,saved:saved.map(publicCorrection),waiting:waits.length?{id:batch,count:waits.length,by:requestedName,sentTo:delivery.sentTo,channels:delivery.channels||[],expiresAt:waits[0].expires_at,items:waits.map(publicCorrection)}:null};
  });
  // The full list with each person's scheme and the tentative loss, as a PDF beside the OTP (7 Dec 2026). It never stops the request.
  if(answer.waiting)answer.waiting.pdfSentTo=await sendRequestPdf({key:batch,site:at.site,rows:toPresent,pay,delivery,askedBy:requestedName,askedAt:at_,expiresAt:answer.waiting.expiresAt,stamp:'1'});
  return answer;
 }
 // ---- Scheme, tentative loss, the PDF beside the OTP, resend and cancel (owner, 7 Dec 2026; shared/roster-correction.mjs) ----
 // {number: {scheme, rate}} from the salary master as it is saved (read only): the per-day rate of the month, as Site Sheet vs
 // Trip Card reads it (HPC: the wage rate of the skill; Non-HPC and Site Staff: fixed salary ÷ the month's days).
 async function payOf(numbers,month){
  const out={},list=[...new Set((numbers||[]).map(String).filter(Boolean))];
  if(!list.length)return out;
  let rows;
  try{rows=(await pool.query('SELECT employee_number AS number,scheme,skill,fixed_salary AS fixed FROM mis_salary_master WHERE employee_number=ANY($1::text[])',[list])).rows;}
  catch(error){if(missing(error))return out;throw error;}
  const days=monthDaysOf(month);
  for(const row of rows){const rate=row.scheme==='HPC'?Number(hpcRate(row.skill,month))||0:days?Number(row.fixed)/days:0;out[row.number]={scheme:row.scheme,rate:rate>0?Math.round(rate*100)/100:0};}
  return out;
 }
 // rows: [{no,date,name,why,note}] of the Absent to Present days of one request.
 const batchText=({site,requestedBy,otp,rows,pay,absent=0,again=false})=>correctionBatchOtpText({site,requestedBy,otp,absent,again,pdf:Boolean(sendPdf),money:correctionLoss(rows.map(r=>({number:r.no})),pay),
  present:rows.map(r=>({date:r.date,employee:`${idLabel('CMPL',r.no)} ${r.name}`,scheme:correctionScheme(pay[r.no]?.scheme),reason:r.why,remark:r.note}))});
 const dmyOf=date=>`${date.slice(8,10)}-${date.slice(5,7)}-${date.slice(0,4)}`;
 async function sendRequestPdf({key,site,rows,pay,delivery,askedBy,askedAt,expiresAt,stamp}){
  if(!sendPdf||!rows.length)return [];
  try{
   const sorted=[...rows].sort((a,b)=>Number(a.no)-Number(b.no)||a.date.localeCompare(b.date)),money=correctionLoss(sorted.map(r=>({number:r.no})),pay);
   const record={requestId:key,site,askedBy,askedAt,expiresAt,sentTo:[otpPeopleNames(delivery.sentTo)||CORRECTION_OTP_NAME],money,
    items:sorted.map(r=>({date:dmyOf(r.date),employeeId:idLabel('CMPL',r.no),name:r.name,scheme:correctionScheme(pay[r.no]?.scheme),rate:pay[r.no]?.rate||0})),
    reasons:[...new Set(sorted.map(r=>r.why).filter(Boolean))],remarks:[...new Set(sorted.map(r=>r.note).filter(Boolean))]};
   const caption=[`Pulse-II Absent → Present · ${site} · waiting for the OTP`,`${sorted.length} day${sorted.length===1?'':'s'}, asked by ${askedBy}`,correctionLossWords(money),'Every day with the scheme and the loss is in this PDF. It holds no OTP: the OTP is in the message before it.'].join('\n').slice(0,1024);
   const sent=await sendPdf({logins:[...delivery.sentTo],buffer:await buildRequestPdf(record),filename:`Absent-to-Present-request-${site.replace(/[^A-Za-z0-9]+/g,'-')}-${sorted.length}-days.pdf`,caption,eventKey:`final-roster-correction-request:${key}:${stamp}`});
   return Array.isArray(sent)?sent:[];
  }catch(error){console.error('Correction request PDF not sent:',error?.message||error);return [];}
 }
 // The waiting days of a request (one day, or many under one OTP), by the request's id or a day's id.
 const openRequest=async id=>{
  if(!/^[0-9a-f-]{36}$/i.test(String(id||'')))throw fail(400,'Invalid OTP reference.');
  await ensure();
  return (await pool.query(`SELECT ${CORRECTION_COLUMNS} FROM mis_roster_day_corrections WHERE (batch_id=$1 OR id=$1 OR batch_id=(SELECT batch_id FROM mis_roster_day_corrections WHERE id=$1)) AND status='sent' AND to_mark='P' ORDER BY employee_number,book_date`,[id])).rows;
 };
 const mayActOn=(first,who,allowed)=>{
  const approver=(first.sent_to||[]).includes(who);
  if(who!==first.requested_by&&!approver)throw fail(403,`Only the person who asked, or ${CORRECTION_OTP_NAME}, can do this.`);
  if(!approver&&allowed&&!allowed(first.site))throw fail(403,'This location is not assigned to your login.');
 };
 const GONE='This request is no longer waiting for an OTP (it was passed, cancelled or asked again). Read the screen again.';
 // Send the OTP again (owner, 7 Dec 2026: "sometimes OTP doesn't come, so the resend option should be there"): a NEW OTP for
 // the same days, reason and remark, valid 60 minutes from now; the earlier OTP stops working. One a minute. The new OTP is
 // written first and only then sent; when nobody could be sent it, the earlier OTP stands again.
 async function resendCorrection({id,login,allowed=null}){
  const rows=await openRequest(id),first=rows[0],who=lower(login);
  if(!first)throw fail(409,GONE);
  mayActOn(first,who,allowed);
  if(!deliverOtp)throw fail(503,'OTP delivery is not set up on this server.');
  await refusePaid(first.site,first.date.slice(0,7));
  if(resendTooSoon(first.otp_sent_at||first.requested_at,{now:now()}))throw fail(429,`An OTP was sent to ${CORRECTION_OTP_NAME} less than a minute ago. Wait a minute before sending it again.`);
  const key=first.batch_id||first.id,ids=rows.map(r=>r.id),otp=generateOtp(),sentAt=iso(),expires=correctionExpiresAt(now());
  const wrote=await pool.query("UPDATE mis_roster_day_corrections SET otp_hash=$2,expires_at=$3,attempts=0,otp_sent_at=$4 WHERE id=ANY($1::uuid[]) AND status='sent' AND otp_hash=$5",[ids,hashOtp(key,otp),expires,sentAt,first.otp_hash]);
  if(wrote.rowCount!==rows.length)throw fail(409,'Another OTP was asked for this request just now, or the request changed. Read the screen again.');
  const list=rows.map(r=>({no:r.employee_number,date:r.date,name:r.employee_name,why:r.reason,note:r.remark})),pay=await payOf(list.map(r=>r.no),first.date.slice(0,7));
  const askedBy=first.requested_name||first.requested_by;
  let delivery=null;
  try{
   delivery=await deliverOtp({logins:[...CORRECTION_OTP_LOGINS],otp,eventKey:`final-roster-correction-otp:${key}:${sentAt}`,message:first.batch_id
    ?batchText({site:first.site,requestedBy:askedBy,otp,rows:list,pay,again:true})
    :correctionOtpText({site:first.site,date:first.date,employee:`${idLabel('CMPL',first.employee_number)} ${first.employee_name}`,requestedBy:askedBy,reason:first.reason,remark:first.remark,otp,again:true,scheme:correctionScheme(pay[first.employee_number]?.scheme),money:correctionLoss([{number:first.employee_number}],pay)})});
  }catch(error){delivery={sentTo:[],failures:[String(error?.message||error)]};}
  if(!delivery?.sentTo?.length){
   await pool.query("UPDATE mis_roster_day_corrections SET otp_hash=$2,expires_at=$3,attempts=$4,otp_sent_at=$5 WHERE id=ANY($1::uuid[]) AND status='sent' AND otp_hash=$6",[ids,first.otp_hash,first.expires_at,first.attempts,first.otp_sent_at,hashOtp(key,otp)]);
   throw fail(409,(`The OTP could not be sent again to ${CORRECTION_OTP_NAME}; the earlier OTP still works. `+(delivery?.failures||[]).join(' ')).trim());
  }
  await pool.query("UPDATE mis_roster_day_corrections SET sent_to=$2,channels=$3 WHERE id=ANY($1::uuid[]) AND status='sent'",[ids,delivery.sentTo,delivery.channels||[]]);
  const pdfSentTo=first.batch_id?await sendRequestPdf({key,site:first.site,rows:list,pay,delivery,askedBy,askedAt:first.requested_at,expiresAt:expires,stamp:sentAt}):[];
  return {site:first.site,waiting:{id:key,count:rows.length,by:askedBy,sentTo:delivery.sentTo,channels:delivery.channels||[],expiresAt:expires,pdfSentTo,
   items:rows.map(r=>publicCorrection({...r,expires_at:expires,sent_to:delivery.sentTo,channels:delivery.channels||[]}))}};
 }
 // Cancel a request that waits for the OTP: nothing was changed by it, and its OTP stops working. The lines stay for audit.
 async function cancelCorrection({id,login,allowed=null}){
  const rows=await openRequest(id),first=rows[0],who=lower(login);
  if(!first)throw fail(409,GONE);
  mayActOn(first,who,allowed);
  const done=await pool.query("UPDATE mis_roster_day_corrections SET status='cancelled' WHERE id=ANY($1::uuid[]) AND status='sent'",[rows.map(r=>r.id)]);
  return {site:first.site,id:first.batch_id||first.id,cancelled:done.rowCount,days:rows.map(r=>`${r.date} ${idLabel('CMPL',r.employee_number)}`)};
 }
 // The scheme of each person for the OTP box (every login of the site), and the per-day rate only for a login that may see
 // the site's salary (Office HR, RHR, Director, MIS administrator), as Site Sheet vs Trip Card gives it.
 async function correctionPay({site,month,numbers,session=null}){
  const at=place(site,month),list=(Array.isArray(numbers)?numbers:[]).map(n=>employeeNumber(n)).filter(Boolean).slice(0,500);
  await ensure();
  // Owner, 7 Dec 2026: "everybody will see the loss or profit on their screen": the person who decides must see what it costs.
  // So the per-day rates go to every login that may open the site's roster, not only to the logins that see its salary.
  const pay=await payOf(list,at.month);
  return {allowed:true,schemes:Object.fromEntries(list.map(n=>[n,pay[n]?.scheme||''])),rates:Object.fromEntries(list.filter(n=>pay[n]?.rate).map(n=>[n,pay[n].rate]))};
 }
 // The OTP, entered by the person who asked or by Mohit / Manish Chadda. Right: the day is Present (every day of the request, when
 // one OTP was asked for many days). Wrong: counted, five at most. id: the request of one day, or of many.
 async function verifyCorrection({id,otp,login,allowed=null}){
  if(!/^[0-9a-f-]{36}$/i.test(String(id||'')))throw fail(400,'Invalid OTP reference.');
  await ensure();
  const who=lower(login),at_=iso();
  const client=await pool.connect();
  let answer=null,record=null;
  try{
   await client.query('BEGIN');
   const one=(await client.query(`SELECT ${CORRECTION_COLUMNS} FROM mis_roster_day_corrections WHERE id=$1 FOR UPDATE`,[id])).rows[0];
   const group=one?one.batch_id:id;
   const all=group?(await client.query(`SELECT ${CORRECTION_COLUMNS} FROM mis_roster_day_corrections WHERE batch_id=$1 ORDER BY book_date,employee_number FOR UPDATE`,[group])).rows:one?[one]:[];
   const open=all.filter(r=>r.status==='sent'),found=open[0]||all[0];
   const row=found&&found.to_mark==='P'&&found.otp_hash?found:null;
   const approver=row&&(row.sent_to||[]).includes(who);
   if(row&&who!==row.requested_by&&!approver)throw fail(403,`Only the person who asked, or ${CORRECTION_OTP_NAME}, can enter this OTP.`);
   if(row&&!approver&&allowed&&!allowed(row.site))throw fail(403,'This location is not assigned to your login.');
   const check=checkOtpAttempt(row&&{...row,id:row.batch_id||row.id,status:row.status==='live'?'used':row.status},otp,{now:now()});
   if(!check.ok){
    if(row&&row.status==='sent'&&(check.status!==row.status||(check.attempts??row.attempts)!==row.attempts))await client.query("UPDATE mis_roster_day_corrections SET status=$2,attempts=$3 WHERE id=ANY($1::uuid[]) AND status='sent'",[open.map(r=>r.id),check.status,check.attempts??row.attempts]);
    await client.query('COMMIT');
    throw fail(400,check.message);
   }
   await refusePaid(row.site,row.date.slice(0,7),client);
   const made=[];
   for(const r of open){
    await retire(client,r.site_key,r.date,r.employee_number,at_,r.id);
    made.push((await client.query(`UPDATE mis_roster_day_corrections SET status='live',used_at=$2,used_by=$3 WHERE id=$1 RETURNING ${CORRECTION_COLUMNS}`,[r.id,at_,who])).rows[0]);
   }
   await client.query('COMMIT');
   answer={done:true,correction:publicCorrection(made[0]),corrections:made.map(publicCorrection)};
   const first=made[0];
   record=first&&correctionResultRecord({requestId:first.batch_id||first.id,source:'Final Attendance Roster',site:first.site,
    items:made.map(r=>({date:r.date,employeeId:idLabel('CMPL',r.employee_number),name:r.employee_name,reason:r.reason,remark:r.remark})),
    askedBy:first.requested_name||first.requested_by,askedLogin:first.requested_by,askedAt:first.requested_at,sentTo:first.sent_to||[],enteredBy:who,sanctionedAt:at_});
  }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}
  finally{client.release();}
  // Saved: now the result to the people of the sanction (5 Dec 2026). It never undoes the correction.
  const resultSentTo=await sendResult({record,sites:record?[record.site]:[],build:buildCorrectionPdf,fileName:correctionResultFileName,caption:correctionResultCaption,eventKey:'roster-correction-result:'+(record?.requestId||id)});
  return {...answer,resultSentTo};
 }
 // Every correction of the month, newest first, for audit: made, waiting for the OTP, replaced, cancelled.
 async function corrections({month,site='',scope}){
  const range=rosterRange(month);
  if(!validMonth(month)||!range)throw fail(400,'Choose a month from November 2026.');
  await ensure();
  const {rows}=await pool.query(`SELECT ${CORRECTION_COLUMNS} FROM mis_roster_day_corrections WHERE book_date BETWEEN $1::date AND $2::date ORDER BY requested_at DESC`,[range.from,range.to]);
  const key=site?canonicalSiteName(site):'';
  return {month,monthLabel:monthLabel(month),corrections:rows.filter(row=>(key?row.site_key===key:siteAllowed(scope,row.site))).map(publicCorrection)};
 }
 // ---- Director unlock with OTP (owner, 28 Nov 2026: "It is only up to the director who can unlock it with a OT") ----
 const publicUnlock=row=>row&&{id:row.id,status:row.status,sentTo:row.sent_to||[],channels:row.channels||[],expiresAt:row.expires_at,requestedAt:row.requested_at,requestedBy:row.requested_name||row.requested_by,reason:row.reason};
 const liveUnlock=async(siteKey,month)=>publicUnlock((await pool.query("SELECT * FROM mis_final_roster_unlock_otps WHERE site_key=$1 AND month=$2 AND status='sent' AND expires_at>$3 ORDER BY requested_at DESC LIMIT 1",[siteKey,month,iso()])).rows[0]);
 async function requestUnlock({site,month,reason,login,name}){
  const at=place(site,month),why=clean(reason,500);
  if(why.length<REASON_MIN)throw fail(400,`Write why this locked roster has to be opened again (at least ${REASON_MIN} letters).`);
  if(!deliverOtp)throw fail(503,'OTP delivery is not set up on this server.');
  await ensure();
  if(!(await readState(pool,at.siteKey,month))?.locked_at)throw fail(409,'This roster is not locked.');
  const approved=await salaryApproved({site:at.site,month});
  if(approved)throw fail(423,approved);
  const directors=approversFor(await approvers(),at.site,4);
  if(!directors.length)throw fail(409,`No Director is set for ${at.site} on Masters › Attendance Approval (Trip Cards), so the OTP cannot be sent.`);
  const live=(await pool.query("SELECT * FROM mis_final_roster_unlock_otps WHERE site_key=$1 AND month=$2 AND status='sent' ORDER BY requested_at DESC LIMIT 1",[at.siteKey,month])).rows[0];
  if(live&&resendTooSoon(live.requested_at,{now:now()}))throw fail(429,'An OTP was sent to the Directors less than a minute ago. Wait before asking again.');
  const id=randomUUID(),otp=generateOtp(),requestedName=clean(name,80)||lower(login);
  const delivery=await deliverOtp({logins:directors,message:unlockOtpText({site:at.site,month,requestedBy:requestedName,reason:why,otp,minutes:OTP_TTL_MINUTES}),otp,eventKey:'final-roster-unlock-otp:'+id});
  if(!delivery?.sentTo?.length)throw fail(409,(`The Directors of ${at.site} have no Telegram or mobile registered. `+(delivery?.failures||[]).join(' ')).trim());
  if(live)await pool.query("UPDATE mis_final_roster_unlock_otps SET status='cancelled' WHERE id=$1 AND status='sent'",[live.id]);
  const saved=(await pool.query(`INSERT INTO mis_final_roster_unlock_otps(id,site_key,month,site,reason,requested_by,requested_name,sent_to,channels,otp_hash,expires_at,requested_at)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,[id,at.siteKey,month,at.site,why,lower(login),requestedName,delivery.sentTo,delivery.channels||[],hashOtp(id,otp),otpExpiresAt(now()),iso()])).rows[0];
  return publicUnlock(saved);
 }
 // The OTP entered by the person who asked, or by a Director. Right: the roster is open again and both rosters must be
 // marked final again; wrong: counted, five at most.
 // allowed(site): whether the login holds the site of the request; a login without it is stopped before anything opens.
 async function verifyUnlock({id,otp,login,name,allowed=null}){
  if(!/^[0-9a-f-]{36}$/i.test(String(id||'')))throw fail(400,'Invalid OTP reference.');
  await ensure();
  const who=lower(login),at_=iso();
  const client=await pool.connect();
  try{
   await client.query('BEGIN');
   const row=(await client.query('SELECT * FROM mis_final_roster_unlock_otps WHERE id=$1 FOR UPDATE',[id])).rows[0];
   if(row&&who!==row.requested_by&&!(row.sent_to||[]).includes(who))throw fail(403,'Only the person who asked, or a Director, can enter this OTP.');
   if(row&&allowed&&!allowed(row.site)&&!(row.sent_to||[]).includes(who))throw fail(403,'This location is not assigned to your login.');
   const check=checkOtpAttempt(row,otp,{now:now()});
   if(!check.ok){
    if(row&&check.status!=='missing'&&(check.status!==row.status||(check.attempts??row.attempts)!==row.attempts))await client.query('UPDATE mis_final_roster_unlock_otps SET status=$2,attempts=$3 WHERE id=$1',[row.id,check.status,check.attempts??row.attempts]);
    await client.query('COMMIT');
    throw fail(400,check.message);
   }
   const state=await readState(client,row.site_key,row.month,true);
   if(!state?.locked_at){await client.query("UPDATE mis_final_roster_unlock_otps SET status='cancelled' WHERE id=$1",[row.id]);await client.query('COMMIT');throw fail(409,'This roster is not locked any more.');}
   // The salary sheet was approved after this OTP was asked: nothing changes after approval.
   const approved=await salaryApproved({site:row.site,month:row.month});
   if(approved){await client.query("UPDATE mis_final_roster_unlock_otps SET status='cancelled' WHERE id=$1",[row.id]);await client.query('COMMIT');throw fail(423,approved);}
   const fields=fieldsOf(state);
   await saveState(client,{siteKey:row.site_key,site:row.site,month:row.month},{...fields,roster1:null,roster2:null,lockedAt:null,lockedBy:null,lockedName:null,snapshot:null},
    {action:'unlocked',by:row.requested_by,name:row.requested_name||row.requested_by,at:at_,reason:row.reason,source:'OTP from a Director',approvedBy:row.sent_to,enteredBy:clean(name,80)||who,otpId:row.id,wasLockedAt:state.locked_at});
   await client.query("UPDATE mis_final_roster_unlock_otps SET status='used',used_at=$2,used_by=$3,attempts=$4 WHERE id=$1",[row.id,at_,who,check.attempts]);
   await client.query('COMMIT');
   return {site:row.site,month:row.month,unlocked:true,reason:row.reason,directors:row.sent_to||[]};
  }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}
  finally{client.release();}
 }

 // What payroll reads: only a locked roster answers, exactly as it was locked.
 async function salary({site,month}){
  const at=place(site,month);
  await ensure();
  const row=await readState(pool,at.siteKey,month);
  if(!row?.locked_at||!row.snapshot)throw fail(409,`The roster of ${at.site} for ${monthLabel(month)} is not locked for salary yet.`);
  return {site:at.site,month,monthLabel:monthLabel(month),lockedAt:row.locked_at,lockedBy:row.locked_name||row.locked_by,summary:row.snapshot.summary,employees:row.snapshot.salary||[]};
 }
 // Attendance approval asks before RHR unlocks a day: a day of a month locked for salary stays locked.
 async function salaryLocked({site,date}){
  const name=knownSite(site);
  if(!name||!validDate(date))return '';
  try{
   await ensure();
   const row=await readState(pool,canonicalSiteName(name),date.slice(0,7));
   return row?.locked_at?`The Final Attendance Roster of ${name} for ${monthLabel(date.slice(0,7))} is locked for salary. A Director unlocks the roster first (Masters › Final Attendance Roster).`:'';
  }catch(error){if(missing(error))return '';throw error;}
 }
 // What was fixed after the month was locked and so is not in the locked roster yet: waits for the re-run of the month.
 // Every row changed after the lock time of the snapshot, whatever its kind (owner's ruling, 5 Dec 2026): a fix made after the lock and still standing, or one that
 // stood at the lock and was undone, replaced or removed after it, changes pay at the re-run (takenBack false; the second says so in `what`);
 // one both made and undone after the lock changes nothing (takenBack true).
 const MARKS={P:'Present',A:'Absent',HD:'Half day',MP:'Missing punch'};
 const sinceLock=async(sql,params)=>{try{return (await pool.query(sql,params)).rows;}catch(error){if(missing(error))return [];throw error;}};
 // lockedAt: the lock time, when the caller has just read the month's row (it is not read again).
 async function waitingForRerun({site,month,lockedAt=null}){
  const at=place(site,month);
  await ensure();
  const lock=lockedAt||(await readState(pool,at.siteKey,month))?.locked_at;
  if(!lock)return [];
  const since=new Date(lock).toISOString(),range=monthRange(month),out=[];
  for(const r of await sinceLock(`SELECT employee_number,employee_name,book_date::text AS date,from_mark,to_mark,requested_by,requested_name,COALESCE(used_at,requested_at) AS at,sent_to,replaced_at
   FROM mis_roster_day_corrections WHERE status='live' AND site_key=$1 AND book_date BETWEEN $2::date AND $3::date AND (COALESCE(used_at,requested_at)>$4::timestamptz OR replaced_at>$4::timestamptz)`,[at.siteKey,range.from,range.to,since]))
   {const added=new Date(r.at)>new Date(since);
   out.push({kind:'correction',number:r.employee_number,name:r.employee_name,date:r.date,what:`${MARKS[r.from_mark]||r.from_mark} made ${MARKS[r.to_mark]||r.to_mark}${!added?' (taken back)':''}`,by:r.requested_name||r.requested_by,at:added?r.at:r.replaced_at,sanctionedBy:correctionNeedsOtp(r.to_mark)?otpPeopleNames(r.sent_to)||CORRECTION_OTP_NAME:'',takenBack:added&&Boolean(r.replaced_at)});}
  for(const r of await sinceLock(`SELECT employee_number,employee_name,book_date::text AS date,decision,decided_by,decided_name,decided_at,replaced_at
   FROM mis_roster_punch_sanctions WHERE site_key=$1 AND book_date BETWEEN $2::date AND $3::date AND (decided_at>$4::timestamptz OR replaced_at>$4::timestamptz)`,[at.siteKey,range.from,range.to,since]))
   {const added=new Date(r.decided_at)>new Date(since);
   out.push({kind:'single punch',number:r.employee_number,name:r.employee_name,date:r.date,what:`Single punch decided ${MARKS[r.decision]||r.decision}${!added?' (taken back)':''}`,by:r.decided_name||r.decided_by,at:added?r.decided_at:r.replaced_at,sanctionedBy:'',takenBack:added&&Boolean(r.replaced_at)});}
  for(const r of await sinceLock(`SELECT employee_number,employee_name,book_date::text AS date,card_ot,ot_days,edited_by,edited_name,edited_at,replaced_at
   FROM mis_roster_ot_edits WHERE site_key=$1 AND book_date BETWEEN $2::date AND $3::date AND (edited_at>$4::timestamptz OR replaced_at>$4::timestamptz)`,[at.siteKey,range.from,range.to,since]))
   {const added=new Date(r.edited_at)>new Date(since);
   out.push({kind:'ot',number:r.employee_number,name:r.employee_name,date:r.date,what:`OT ${r.card_ot} made ${r.ot_days}${!added?' (taken back)':''}`,by:r.edited_name||r.edited_by,at:added?r.edited_at:r.replaced_at,sanctionedBy:'',takenBack:added&&Boolean(r.replaced_at)});}
  for(const r of await sinceLock(`SELECT employee_number,employee_name,book_date::text AS date,decision,kind,COALESCE(NULLIF(requested_name,''),requested_by) AS by,sent_to,decided_at,replaced_at
   FROM mis_roster_sheet_decisions WHERE site_key=$1 AND book_date BETWEEN $2::date AND $3::date AND (decided_at>$4::timestamptz OR replaced_at>$4::timestamptz)`,[at.siteKey,range.from,range.to,since]))
   {const added=new Date(r.decided_at)>new Date(since);
   out.push({kind:'sheet decision',number:r.employee_number,name:r.employee_name,date:r.date,what:`Site Sheet vs Trip Card: ${decisionLabel(r.decision)}${!added?' (taken back)':''}`,by:r.by,at:added?r.decided_at:r.replaced_at,sanctionedBy:otpPeopleNames(r.sent_to)||CORRECTION_OTP_NAME,takenBack:added&&Boolean(r.replaced_at)});}
  for(const r of await sinceLock(`SELECT name,scope,holiday_date::text AS date,created_name,created_by,created_at,sanctioned_by,deleted_name,deleted_by,deleted_at
   FROM mis_public_holidays WHERE holiday_date BETWEEN $1::date AND $2::date AND (created_at>$3::timestamptz OR deleted_at>$3::timestamptz)`,[range.from,range.to,since])){
   if(!scopeCovers(r.scope,at.site))continue;
   const added=new Date(r.created_at)>new Date(since);
   out.push({kind:'holiday',number:'',name:r.name,date:r.date,what:added?'Holiday added':'Holiday removed',by:added?r.created_name||r.created_by:r.deleted_name||r.deleted_by,at:added?r.created_at:r.deleted_at,sanctionedBy:r.sanctioned_by||PH_OTP_NAME,takenBack:added&&Boolean(r.deleted_at)});
  }
  for(const r of await sinceLock(`SELECT employee_number,employee_name,from_date::text AS "from",to_date::text AS "to",created_name,created_by,created_at,deleted_name,deleted_by,deleted_at
   FROM mis_leave_records WHERE site_key=$1 AND from_date<=$3::date AND to_date>=$2::date AND (created_at>$4::timestamptz OR deleted_at>$4::timestamptz)`,[at.siteKey,range.from,range.to,since])){
   const added=new Date(r.created_at)>new Date(since);
   out.push({kind:'leave',number:r.employee_number,name:r.employee_name,date:r.from,what:`${added?'Leave added':'Leave removed'}: ${r.from} to ${r.to}`,by:added?r.created_name||r.created_by:r.deleted_name||r.deleted_by,at:added?r.created_at:r.deleted_at,sanctionedBy:'',takenBack:added&&Boolean(r.deleted_at)});
  }
  return out.sort((a,b)=>new Date(a.at)-new Date(b.at));
 }
 // How many fixes of a locked month stand and wait for the re-run (the Waiting list's lines that are not taken back), for the
 // warning on the Director's approval and on the bank file. One query, the lock time read inside it; 0 for a month that is
 // not locked. Only when the Leave Master's table is not there yet is it asked once more without it.
 const WAITING_COUNT=leave=>`WITH lock AS (SELECT locked_at FROM mis_final_roster_months WHERE site_key=$1 AND month=$2 AND locked_at IS NOT NULL)
  SELECT 'c' AS kind,NULL::text AS scope FROM mis_roster_day_corrections f,lock WHERE f.status='live' AND f.site_key=$1 AND f.book_date BETWEEN $3::date AND $4::date
    AND ((COALESCE(f.used_at,f.requested_at)>lock.locked_at AND f.replaced_at IS NULL) OR (COALESCE(f.used_at,f.requested_at)<=lock.locked_at AND f.replaced_at>lock.locked_at))
  UNION ALL SELECT 's',NULL FROM mis_roster_punch_sanctions f,lock WHERE f.site_key=$1 AND f.book_date BETWEEN $3::date AND $4::date
    AND ((f.decided_at>lock.locked_at AND f.replaced_at IS NULL) OR (f.decided_at<=lock.locked_at AND f.replaced_at>lock.locked_at))
  UNION ALL SELECT 'o',NULL FROM mis_roster_ot_edits f,lock WHERE f.site_key=$1 AND f.book_date BETWEEN $3::date AND $4::date
    AND ((f.edited_at>lock.locked_at AND f.replaced_at IS NULL) OR (f.edited_at<=lock.locked_at AND f.replaced_at>lock.locked_at))
  UNION ALL SELECT 'd',NULL FROM mis_roster_sheet_decisions f,lock WHERE f.site_key=$1 AND f.book_date BETWEEN $3::date AND $4::date
    AND ((f.decided_at>lock.locked_at AND f.replaced_at IS NULL) OR (f.decided_at<=lock.locked_at AND f.replaced_at>lock.locked_at))
  UNION ALL SELECT 'h',f.scope FROM mis_public_holidays f,lock WHERE f.holiday_date BETWEEN $3::date AND $4::date
    AND ((f.created_at>lock.locked_at AND f.deleted_at IS NULL) OR (f.created_at<=lock.locked_at AND f.deleted_at>lock.locked_at))
  ${leave?`UNION ALL SELECT 'l',NULL FROM mis_leave_records f,lock WHERE f.site_key=$1 AND f.from_date<=$4::date AND f.to_date>=$3::date
    AND ((f.created_at>lock.locked_at AND f.deleted_at IS NULL) OR (f.created_at<=lock.locked_at AND f.deleted_at>lock.locked_at))`:''}`;
 async function waitingCount({site,month}){
  const name=knownSite(site);
  if(!name||!validMonth(month))return 0;
  await ensure();
  const range=monthRange(month),params=[canonicalSiteName(name),month,range.from,range.to];
  let rows;
  try{rows=(await pool.query(WAITING_COUNT(true),params)).rows;}
  catch(error){if(!missing(error))throw error;rows=(await pool.query(WAITING_COUNT(false),params)).rows;}
  return rows.filter(r=>r.kind!=='h'||scopeCovers(r.scope,name)).length;
 }
 // monthLocked: why a month locked for salary is closed to the screens that still need it open (salary approval, salary sheet).
 // The Leave Master asks monthPaid instead: a leave of a locked month is saved and waits for the re-run.
 async function monthLocked({site,month}){
  const name=knownSite(site);
  if(!name||!validMonth(month))return '';
  await ensure();
  const row=await readState(pool,canonicalSiteName(name),month);
  return row?.locked_at?`The Final Attendance Roster of ${name} for ${monthLabel(month)} is locked for salary. A Director unlocks the roster first (Masters › Final Attendance Roster).`:'';
 }
 // Trip card OT vs Final Roster OT (owner, 9 Dec 2026; shared/ot-roster-difference.mjs): the roster as locked for salary,
 // else live, against the trip card duties of the month that the roster reads. It only reads.
 async function otDifference({site,month}){
  const at=place(site,month);
  await ensure();
  const row=await readState(pool,at.siteKey,month),locked=Boolean(row?.locked_at&&row.snapshot);
  const roster=locked?row.snapshot:await liveRoster(at);
  const read=await dutyScope(at);
  const answer=read.started?await attendanceRead({from:at.range.from,to:read.to,scope:read.scope}):{otDuties:[]};
  const duties=(answer.otDuties||[]).filter(read.here);
  return {site:at.site,month,monthLabel:monthLabel(month),locked,lockedAt:locked?row.locked_at:null,lockedBy:locked?row.locked_name||row.locked_by||'':'',
   readAt:iso(),...otRosterDifference({roster,duties,locked})};
 }
 const changes=Object.fromEntries(Object.entries({sanction,editOt,correct,correctMany,verifyCorrection,resendCorrection,cancelCorrection,staffOt,requestHolidays,requestHolidayRemoval,verifyHoliday,resendHoliday,markFinal,lock,rerunRoster,relockForRerun,requestUnlock,verifyUnlock}).map(([name,fn])=>[name,changing(fn)]));
 return {ensure,overview,siteRoster,viewRoster,dayRoster,otDifference,sanctions,correctionPay,corrections,holidays,markedHolidays,holidayRequests,...changes,salary,salaryLocked,monthLocked,monthPaid:(place,db)=>monthPaid(place,db),waitingForRerun,waitingCount};
}

// For the people of Caliber ID Re-check (HR, who keeps Employee Master, and the card makers), each for the sites of the login.
export function registerFinalRoster(app,{roster,requireSession,requireAdministrator,getSiteScope=async session=>logBookSiteScope(session),isAdministrator=session=>isMisAdministrator(session)}){
 const protect=[requireSession,requireAdministrator];
 const wrap=fn=>async(req,res,next)=>{try{res.set('Cache-Control','no-store');req.logBookScope=await getSiteScope(req.session);await fn(req,res);}catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error);}};
 const who=req=>({login:lower(req.session?.login||req.session?.name),name:String(req.session?.name||req.session?.login||'').trim()});
 const mine=(req,site)=>{const name=knownSite(site);if(!name)throw fail(400,'Choose a site.');requireLogBookSite(req.logBookScope,name);return name;};
 const audit=(req,action,reference,details)=>{req.audit={eventType:'Attendance',module:'Final Attendance Roster',action,targetType:'Site month',targetReference:reference,details};};
 const month=req=>String(req.query?.month||req.body?.month||'');

 app.get('/api/final-roster',...protect,wrap(async(req,res)=>{res.json({...await roster.overview({month:month(req),scope:req.logBookScope}),administrator:isAdministrator(req.session)});}));
 // Reports › Manpower & OT › Trip Card OT vs Final Roster (owner, 9 Dec 2026): a login with the Reports menu, for the sites of its login.
 app.get('/api/reports/manpower/ot-roster-difference',...protect,wrap(async(req,res)=>{res.json(await roster.otDifference({site:mine(req,req.query.site),month:month(req)}));}));
 app.get('/api/final-roster/site',...protect,wrap(async(req,res)=>{res.json(await roster.siteRoster({site:mine(req,req.query.site),month:month(req),waiting:true}));}));
 app.post('/api/final-roster/sanction',...protect,wrap(async(req,res)=>{
  const body=req.body||{},site=mine(req,body.site),result=await roster.sanction({site,date:body.date,number:body.number,decision:body.decision,reason:body.reason,...who(req)});
  audit(req,'Decide a single punch',`${site} ${result.date} ${idLabel('CMPL',result.number)}`,{employee:result.name,from:result.before,to:result.decision,reason:clean(body.reason,500)});
  res.json(result);
 }));
 app.post('/api/final-roster/correction',...protect,wrap(async(req,res)=>{
  const body=req.body||{},site=mine(req,body.site),result=await roster.correct({site,date:body.date,number:body.number,to:body.to,reason:body.reason,remark:body.remark,...who(req)});
  const c=result.correction;
  audit(req,result.done?'Make a Present day Absent':'Ask Mohit / Manish Chadda for the OTP to make an Absent day Present',`${site} ${c.date} ${idLabel('CMPL',c.number)}`,{employee:c.name,from:c.from,to:c.to,reason:c.reason,remark:c.remark,sentTo:c.sentTo});
  res.json(result);
 }));
 app.post('/api/final-roster/correction/many',...protect,wrap(async(req,res)=>{
  const body=req.body||{},site=mine(req,body.site),result=await roster.correctMany({site,items:body.items,...who(req)});
  const brief=c=>`${c.date} ${idLabel('CMPL',c.number)} ${c.from}>${c.to}`;
  audit(req,result.waiting?'Ask Mohit / Manish Chadda for one OTP to make many Absent days Present':'Make Present days Absent',`${site} ${[...result.saved,...(result.waiting?.items||[])].length} days`,{madeAbsent:result.saved.map(brief),waitingForOtp:(result.waiting?.items||[]).map(brief),sentTo:result.waiting?.sentTo||[]});
  res.json(result);
 }));
 app.post('/api/final-roster/correction/resend',...protect,wrap(async(req,res)=>{
  const result=await roster.resendCorrection({id:req.body?.id,...who(req),allowed:site=>siteAllowed(req.logBookScope,site)});
  audit(req,'Send the OTP of an Absent to Present request again',`${result.site} ${result.waiting.count} days`,{reference:result.waiting.id,sentTo:result.waiting.sentTo,days:result.waiting.items.map(d=>`${d.date} ${idLabel('CMPL',d.number)}`)});
  res.json(result);
 }));
 app.post('/api/final-roster/correction/cancel',...protect,wrap(async(req,res)=>{
  const result=await roster.cancelCorrection({id:req.body?.id,...who(req),allowed:site=>siteAllowed(req.logBookScope,site)});
  audit(req,'Cancel an Absent to Present request waiting for the OTP',`${result.site} ${result.cancelled} days`,{reference:result.id,days:result.days});
  res.json(result);
 }));
 app.post('/api/final-roster/correction/pay',...protect,wrap(async(req,res)=>{
  const body=req.body||{};req.audit=false;
  res.json(await roster.correctionPay({site:mine(req,body.site),month:body.month,numbers:body.numbers,session:req.session}));
 }));
 app.post('/api/final-roster/correction/verify',...protect,wrap(async(req,res)=>{
  const result=await roster.verifyCorrection({id:req.body?.id,otp:req.body?.otp,...who(req),allowed:site=>siteAllowed(req.logBookScope,site)});
  const c=result.correction;
  audit(req,'Make an Absent day Present with the OTP of Mohit / Manish Chadda',`${c.site} ${c.date} ${idLabel('CMPL',c.number)}`,{employee:c.name,from:c.from,to:c.to,reason:c.reason,remark:c.remark,askedBy:c.by,days:result.corrections.map(d=>`${d.date} ${idLabel('CMPL',d.number)}`)});
  res.json(result);
 }));
 app.post('/api/final-roster/ot-edit',...protect,wrap(async(req,res)=>{
  const body=req.body||{},site=mine(req,body.site),result=await roster.editOt({site,date:body.date,number:body.number,ot:body.ot,reason:body.reason,...who(req)});
  audit(req,result.takenBack?'Take back an OT edit of a driver\'s day':'Lower the OT days of a driver\'s day',`${site} ${result.date} ${idLabel('CMPL',result.number)}`,{employee:result.name,cardOt:result.cardOt,from:result.before,to:result.ot,reason:clean(body.reason,500)});
  res.json(result);
 }));
 app.get('/api/final-roster/corrections',...protect,wrap(async(req,res)=>{res.json(await roster.corrections({month:month(req),site:req.query.site?mine(req,req.query.site):'',scope:req.logBookScope}));}));
 app.get('/api/final-roster/sanctions',...protect,wrap(async(req,res)=>{res.json(await roster.sanctions({month:month(req),site:req.query.site?mine(req,req.query.site):'',scope:req.logBookScope}));}));
 app.put('/api/final-roster/staff-ot',...protect,wrap(async(req,res)=>{
  const body=req.body||{},site=mine(req,body.site),result=await roster.staffOt({site,month:body.month,number:body.number,days:body.days,reason:body.reason,...who(req)});
  audit(req,'Enter OT days of other staff',`${site} ${result.month} ${idLabel('CMPL',result.number)}`,{employee:result.name,from:result.before,to:result.days,reason:clean(body.reason,500)});
  res.json(result);
 }));
 app.get('/api/final-roster/holidays',...protect,wrap(async(req,res)=>{
  // ?marked=1: every holiday already marked, the PH Master's and HR Pulse's, for the PH Master panel.
  if(req.query?.marked){res.json(await roster.markedHolidays({scope:req.logBookScope}));return;}
  const range=monthRange(month(req));
  res.json({holidays:(await roster.holidays(undefined,range||{})).filter(h=>h.scope==='*'||REGION_DATA.some(r=>r.code===h.scope)||siteAllowed(req.logBookScope,h.scope))});
 }));
 app.post('/api/final-roster/holidays',...protect,wrap(async(req,res)=>{
  const result=await roster.requestHolidays({body:req.body||{},...who(req),scope:req.logBookScope,administrator:isAdministrator(req.session)}),w=result.waiting;
  audit(req,'Ask Mohit / Manish Chadda for the OTP to add a public holiday',`${w.name} · ${w.items.length} site${w.items.length===1?'':'s'}`,{name:w.name,sites:w.items.map(item=>`${item.scope} ${item.date}`),sentTo:w.sentTo});
  res.status(202).json(result);
 }));
 app.post('/api/final-roster/holidays/verify',...protect,wrap(async(req,res)=>{
  const result=await roster.verifyHoliday({id:req.body?.id,otp:req.body?.otp,...who(req)});
  audit(req,result.action==='remove'?'Remove a public holiday with the OTP of Mohit / Manish Chadda':'Add a public holiday with the OTP of Mohit / Manish Chadda',`${result.name} · ${result.holidays.length} site${result.holidays.length===1?'':'s'}`,{name:result.name,sites:result.holidays.map(h=>`${h.scope} ${h.date}`),askedBy:result.askedBy,reason:result.reason});
  res.json(result);
 }));
 app.post('/api/final-roster/holidays/resend',...protect,wrap(async(req,res)=>{
  const result=await roster.resendHoliday({id:req.body?.id,login:who(req).login}),w=result.waiting;
  audit(req,'Send the OTP of a public holiday request again',`${w.name} · ${w.items.length} site${w.items.length===1?'':'s'}`,{name:w.name,sentTo:w.sentTo});
  res.status(202).json(result);
 }));
 app.delete('/api/final-roster/holidays/:id',...protect,wrap(async(req,res)=>{
  const result=await roster.requestHolidayRemoval({id:req.params.id,reason:req.body?.reason,...who(req),scope:req.logBookScope,administrator:isAdministrator(req.session)}),w=result.waiting;
  audit(req,'Ask Mohit / Manish Chadda for the OTP to remove a public holiday',`${w.items[0].date} ${w.items[0].scope}`,{name:w.name,reason:w.reason,sentTo:w.sentTo});
  res.status(202).json(result);
 }));
 app.post('/api/final-roster/final',...protect,wrap(async(req,res)=>{
  const body=req.body||{},site=mine(req,body.site),result=await roster.markFinal({site,month:body.month,roster:body.roster,final:body.final!==false,reason:body.reason,...who(req)});
  audit(req,result.final?`Mark Roster ${result.roster} final`:`Take Roster ${result.roster} back`,`${site} ${result.month}`,{reason:clean(body.reason,500)});
  res.json(result);
 }));
 app.post('/api/final-roster/lock',...protect,wrap(async(req,res)=>{
  const body=req.body||{},site=mine(req,body.site),result=await roster.lock({site,month:body.month,...who(req)});
  audit(req,'Lock the roster for salary',`${site} ${result.month}`,{people:result.people,payableDays:result.payableDays,otDays:result.otDays});
  res.json(result);
 }));
 app.post('/api/final-roster/unlock',...protect,wrap(async(req,res)=>{
  const body=req.body||{},site=mine(req,body.site),request=await roster.requestUnlock({site,month:body.month,reason:body.reason,...who(req)});
  audit(req,'Ask a Director for the unlock OTP',`${site} ${body.month}`,{reason:clean(body.reason,500),sentTo:request.sentTo,channels:request.channels});
  res.json({request});
 }));
 app.post('/api/final-roster/unlock/verify',...protect,wrap(async(req,res)=>{
  // The OTP names its site; a login without that site is stopped before the roster opens.
  const result=await roster.verifyUnlock({id:req.body?.id,otp:req.body?.otp,...who(req),allowed:site=>siteAllowed(req.logBookScope,site)});
  audit(req,'Unlock the roster with a Director\'s OTP',`${result.site} ${result.month}`,{reason:result.reason,directors:result.directors});
  res.json(result);
 }));
 app.get('/api/final-roster/salary',...protect,wrap(async(req,res)=>{res.json(await roster.salary({site:mine(req,req.query.site),month:month(req)}));}));
}
