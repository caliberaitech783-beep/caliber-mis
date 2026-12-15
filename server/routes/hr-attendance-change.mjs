import {activeBookReader} from '../../shared/active-log-books.mjs';
// A change HR Pulse makes to trip card attendance is made here, with an OTP (owner, 27 Nov 2026).
// Rules: shared/hr-attendance-change.mjs. HR Pulse calls these with the user's Pulse HR grant (requireHrAttendance):
//   POST /api/integrations/hr/attendance/change         {site,date,shift,employeeId,mark,reason,start?,end?} → the OTP goes to RHR;
//   POST /api/integrations/hr/attendance/change/verify  {id,otp} → the change is made in Pulse-II;
//   GET  /api/integrations/hr/attendance/changes?from=&to=  the changes of the dates (made, and waiting for an OTP).
// mark: present (a Present entry, kind 'hr', in mis_shift_attendance), absent (the card stays, only its attendance is not
// counted) or card (an earlier HR change is taken back). One person, site, date and shift has one live change.
// mark times {start,end} / card-times (28 Nov 2026): the corrected duty times of a present duty, on a track of their own
// (one live times change per duty, whatever its present / absent change); they reach HR Pulse in the feed (readHrTimes).
// The OTP goes to the RHR of the site's region (Level 3 on Masters › Attendance Approval (Trip Cards)): six digits, 10 minutes, single
// use, five wrong attempts, one request a minute. A day frozen by attendance approval (from Site HR's approval on, owner
// 29 Nov 2026) is not changed; a Director reopens it with an OTP first.
import {randomUUID} from 'node:crypto';
import {generateOtp,hashOtp,otpExpiresAt,checkOtpAttempt,resendTooSoon,OTP_TTL_MINUTES} from '../../shared/otp-approval.mjs';
import {HR_PRESENT_KIND,HR_PRESENT_REASON,HR_TIME_MARKS,HR_CHANGE_FROM,marksOfTrack,hrChangeInput,hrChangeOtpMessage,hrChangeDoneMessage,presentRemarks,personToken,indiaToday} from '../../shared/hr-attendance-change.mjs';
import {ATTENDANCE_LOCKED_SQLSTATE,approversFor,siteKey,siteLabel,siteRegion} from '../../shared/attendance-approval.mjs';
import {employeeNumber} from '../../shared/hr-employee-master.mjs';
import {siteAllowed} from '../../shared/log-book-access.mjs';
import {CORRECTION_OTP_LOGINS,CORRECTION_OTP_NAME,CORRECTION_OTP_MINUTES,correctionExpiresAt,otpPeopleNames,correctionScheme} from '../../shared/roster-correction.mjs';
import {moneyRupees} from '../../shared/decision-money.mjs';
import {SHEET_CHANGE_MAX,SHEET_CHANGE_REASON_MIN,SHEET_CHANGE_SOURCE,SHEET_CHANGE_KINDS,sheetLineOps,sheetOpLines,sheetPresentRemarks,sheetChangeOtpText,sheetChangeMoney} from '../../shared/site-sheet-otp-change.mjs';
import {sheetResultRecord,sheetResultFileName,sheetResultCaption} from '../../shared/site-sheet-change-result.mjs';
import {hpcRate,monthDaysOf} from '../../shared/salary-calc.mjs';
import {isMisAdministrator} from '../../shared/mis-admin-access.mjs';
import {SHEET_MAX_PEOPLE} from '../../shared/attendance-sheet-check.mjs';
import {DECISION_CHOICES,SHEET_DECISIONS_SCHEMA,decisionDayChange,decisionOps,decisionOtpText,isSheetDecision} from '../../shared/roster-sheet-decision.mjs';
import {sanctionResultLogins,correctionResultRecord,correctionResultFileName,correctionResultCaption} from '../../shared/sanction-results.mjs';
import {buildCorrectionResultPdf,buildSheetChangeResultPdf} from '../services/pay-list-pdf.mjs';

export const HR_ATTENDANCE_CHANGE_SCHEMA=`
 CREATE TABLE IF NOT EXISTS mis_hr_attendance_changes(id UUID PRIMARY KEY,site_key TEXT NOT NULL,site TEXT NOT NULL,book_date DATE NOT NULL,shift TEXT NOT NULL,
  person TEXT NOT NULL,employee_id TEXT NOT NULL,employee_name TEXT,employee_record BIGINT,mark TEXT NOT NULL CONSTRAINT mis_hr_attendance_changes_mark_check CHECK(mark IN ('present','absent','card','times','card-times')),reason TEXT NOT NULL,
  requested_by TEXT NOT NULL,requested_name TEXT,sent_to TEXT[] NOT NULL,channels TEXT[] NOT NULL DEFAULT '{}',otp_hash TEXT NOT NULL,expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'sent',requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),used_at TIMESTAMPTZ,used_by TEXT,
  replaced_at TIMESTAMPTZ,replaced_by UUID,start_time TEXT,end_time TEXT);
 ALTER TABLE mis_hr_attendance_changes ADD COLUMN IF NOT EXISTS start_time TEXT,ADD COLUMN IF NOT EXISTS end_time TEXT;
 DO $$BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='mis_hr_attendance_changes_mark_check' AND pg_get_constraintdef(oid) LIKE '%card-times%') THEN
   ALTER TABLE mis_hr_attendance_changes DROP CONSTRAINT IF EXISTS mis_hr_attendance_changes_mark_check;
   ALTER TABLE mis_hr_attendance_changes ADD CONSTRAINT mis_hr_attendance_changes_mark_check CHECK(mark IN ('present','absent','card','times','card-times'));
  END IF;
 END$$;
 ALTER TABLE mis_hr_attendance_changes ADD COLUMN IF NOT EXISTS batch_id UUID;
 ALTER TABLE mis_hr_attendance_changes ADD COLUMN IF NOT EXISTS sheet_kind TEXT;
 CREATE TABLE IF NOT EXISTS mis_site_sheet_otp_changes(id UUID PRIMARY KEY,site_key TEXT NOT NULL,site TEXT NOT NULL,ops JSONB NOT NULL,reason TEXT NOT NULL,
  requested_by TEXT NOT NULL,requested_name TEXT,sent_to TEXT[] NOT NULL,channels TEXT[] NOT NULL DEFAULT '{}',otp_hash TEXT NOT NULL,expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'sent',requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),used_at TIMESTAMPTZ,used_by TEXT);
 CREATE INDEX IF NOT EXISTS mis_site_sheet_otp_changes_site ON mis_site_sheet_otp_changes(site_key,requested_at DESC);
 CREATE INDEX IF NOT EXISTS mis_hr_attendance_changes_day ON mis_hr_attendance_changes(book_date,site_key);
 CREATE INDEX IF NOT EXISTS mis_hr_attendance_changes_duty ON mis_hr_attendance_changes(site_key,book_date,shift,person,requested_at DESC);
 ${SHEET_DECISIONS_SCHEMA}`;
// The live decisions of a site and dates for the Final Attendance Roster (shared/roster-sheet-decision.mjs decidedDay).
// A database that has no such table yet has none.
export async function readSheetDecisions(db,{siteKey:key,from,to}){
 if(!(await db.query('SELECT to_regclass($1) IS NOT NULL AS has',['mis_roster_sheet_decisions'])).rows[0]?.has)return [];
 return (await db.query(`SELECT id::text AS id,employee_number AS number,book_date::text AS date,decision,kind,where_is AS "where",sheet_says AS "sheetSays",remark,reason,
   COALESCE(NULLIF(requested_name,''),requested_by) AS name,requested_by AS by,sent_to,decided_at AS at FROM mis_roster_sheet_decisions
  WHERE replaced_at IS NULL AND site_key=$1 AND book_date BETWEEN $2::date AND $3::date`,[key,from,to])).rows
  .map(({sent_to,...row})=>({...row,otpFrom:otpPeopleNames(sent_to)||CORRECTION_OTP_NAME}));
}

const EMPLOYEE_LISTS=['Employee master','ERP Employee master','C-Dir Employee master','Users & employees'];
const fail=(status,message)=>Object.assign(new Error(message),{status});
const lower=value=>String(value||'').trim().toLowerCase();
const clean=(value,max)=>String(value??'').replace(/[\u0000-\u001f\u007f]+/g,' ').trim().slice(0,max);
const text=value=>String(value??'').trim();
const HR_PRESENCE=['present','absent','card'];
// The number of a master line, read like recordNumber() (CMPL123 = CMLL123 = 123): the first ID field that holds one.
const numberOf=field=>`NULLIF(substring(regexp_replace(upper(COALESCE(record_data->>'${field}','')),'[[:space:]/-]','','g') from '^(?:CMPL|CMLL)?0*([1-9][0-9]{0,8})$'),'')`;
const RECORD_NUMBER=`COALESCE(${numberOf('caliberId')},${numberOf('employeeId')},${numberOf('caliberCode')})`;
// The live "absent" changes of the dates, as the report rules read them (hrAbsences).
const LIVE_ABSENT_SQL=`SELECT id::text AS id,site_key AS "siteKey",book_date::text AS date,shift,person,COALESCE(NULLIF(requested_name,''),requested_by) AS by,reason,used_at AS at
 FROM mis_hr_attendance_changes WHERE mark='absent' AND status='used' AND replaced_at IS NULL AND book_date BETWEEN $1::date AND $2::date ORDER BY book_date,site_key,shift,person`;
// Asked before a table that may not be there yet is read, so a failed read never spoils the caller's transaction.
const hasTable=async(db,name)=>Boolean((await db.query('SELECT to_regclass($1) IS NOT NULL AS has',[name])).rows[0]?.has);
// Read inside a report's own snapshot. A database that has no such table yet has no change.
export async function readHrAbsences(db,{from,to}){
 if(!await hasTable(db,'mis_hr_attendance_changes'))return [];
 return (await db.query(LIVE_ABSENT_SQL,[from,to])).rows.map(r=>({...r,at:r.at?new Date(r.at).toISOString():''}));
}
// The live corrected duty times of the dates, as the HR feed reads them (hrDutyTimes in shared/hr-attendance-change.mjs).
const LIVE_TIMES_SQL=`SELECT id::text AS id,site_key AS "siteKey",book_date::text AS date,shift,person,start_time AS start,end_time AS "end",COALESCE(NULLIF(requested_name,''),requested_by) AS by,reason,used_at AS at
 FROM mis_hr_attendance_changes WHERE mark='times' AND status='used' AND replaced_at IS NULL AND book_date BETWEEN $1::date AND $2::date ORDER BY book_date,site_key,shift,person`;
export async function readHrTimes(db,{from,to}){
 if(!await hasTable(db,'mis_hr_attendance_changes'))return [];
 // A database whose table is older than the times columns has no times change yet.
 const has=(await db.query(`SELECT 1 FROM information_schema.columns WHERE table_name='mis_hr_attendance_changes' AND column_name='start_time' LIMIT 1`)).rows.length>0;
 if(!has)return [];
 return (await db.query(LIVE_TIMES_SQL,[from,to])).rows.map(r=>({...r,at:r.at?new Date(r.at).toISOString():''}));
}

// approvers: () => the Attendance approval list ([{level,scope,login}]); the RHR of the site's region gets the OTP.
// deliverOtp: ({logins,message,otp,eventKey}) => {sentTo,channels,failures}. sendText: Telegram text to a chat.
// sendPdf({logins,buffer,filename,caption,eventKey}) → the logins the result PDF was queued for (an Absent → Present).
// telegramPeople: () => the logins that have connected the MIS Telegram bot (read from mis_telegram_links when not given):
// the result of a Site Sheet vs Trip Card change goes to all of them, built by buildSheetPdf.
export function createHrAttendanceChange({pool,approvers=async()=>[],deliverOtp=null,sendText=null,sendPdf=null,buildPdf=buildCorrectionResultPdf,buildSheetPdf=buildSheetChangeResultPdf,telegramPeople=null,ensure=async()=>{},now=()=>Date.now(),today=undefined,log=console.error}){
 const iso=()=>new Date(now()).toISOString();
 const publicChange=row=>row&&{id:row.id,site:row.site,siteKey:row.site_key,date:row.date||String(row.book_date).slice(0,10),shift:row.shift,employeeId:row.employee_id,employeeName:row.employee_name||'',
  mark:row.mark,reason:row.reason,status:row.status,live:row.status==='used'&&!row.replaced_at&&!['card','card-times'].includes(row.mark),requestedBy:row.requested_name||row.requested_by,requestedAt:row.requested_at,
  ...(row.mark==='times'?{start:row.start_time||'',end:row.end_time||''}:{}),
  sentTo:row.sent_to||[],channels:row.channels||[],expiresAt:row.expires_at,usedAt:row.used_at||null};
 const dutyArgs=change=>[change.siteKey,change.date,change.shift,change.person];
 const DUTY=`site_key=$1 AND book_date=$2::date AND shift=$3 AND person=$4`;

 // This site's day is frozen by attendance approval (server/routes/attendance-approval.mjs keeps its raw spellings).
 async function dayLocked(db,change){
  if(!await hasTable(db,'mis_attendance_locked_sites'))return false;
  const {rows}=await db.query(`SELECT site FROM mis_attendance_locked_sites WHERE book_date=$1::date`,[change.date]);
  return rows.some(r=>siteKey(r.site)===change.siteKey);
 }
 // The person in Employee Master (the authority), with every list line that holds the same number: a card may be
 // linked to the ERP, C-Dir or Users line of the person.
 async function personOf(db,change){
  const {rows}=await db.query(`SELECT id::text AS id,master_name,record_data->>'name' AS name,record_data->>'caliberId' AS caliber,record_data->>'employeeId' AS employee
   FROM master_records WHERE master_name=ANY($2::text[]) AND ${RECORD_NUMBER}=$1 ORDER BY id`,[change.person,EMPLOYEE_LISTS]);
  const own=rows.filter(r=>r.master_name==='Employee master');
  if(!own.length)throw fail(404,`No employee with the number ${change.person} is in Employee Master. Add the person in HR Pulse first.`);
  if(own.length>1)throw fail(409,`${own.length} lines of Employee Master hold the number ${change.person}. Correct that in HR Pulse first.`);
  return {record:own[0].id,name:text(own[0].name),employeeId:text(own[0].caliber||own[0].employee)||change.employee,ids:rows.map(r=>r.id)};
 }
 // What Pulse-II holds for the person at that site on that date: a card (any shift), the Present entries of the shift.
 async function held(db,change,person){
  const cards=(await db.query(`SELECT site,data->>'caliberId' AS caliber,data->>'employeeId' AS employee,data->'operatorSplit'->>'secondOperatorId' AS second,
    data->'operatorSplit'->>'secondOperatorCaliberId' AS second_caliber FROM mis_log_books
   WHERE deleted_at IS NULL AND book_type IN ('vehicle','equipment','lmv') AND book_date=$1::date`,[change.date])).rows;
  const mine=c=>siteKey(c.site)===change.siteKey&&([c.caliber,c.second_caliber].some(v=>employeeNumber(v)===change.person)||[c.employee,c.second].some(v=>v&&person.ids.includes(String(v))));
  const entries=(await db.query(`SELECT site,kind FROM mis_shift_attendance WHERE book_date=$1::date AND shift=$2 AND employee_id=ANY($3::bigint[])`,[change.date,change.shift,person.ids])).rows.filter(r=>siteKey(r.site)===change.siteKey);
  const liveOf=marks=>db.query(`SELECT id,mark FROM mis_hr_attendance_changes WHERE ${DUTY} AND status='used' AND replaced_at IS NULL AND mark=ANY($5::text[]) ORDER BY used_at DESC LIMIT 1`,[...dutyArgs(change),marks]).then(r=>r.rows[0]||null);
  return {card:cards.some(mine),entry:entries.length>0,hrEntry:entries.some(r=>r.kind===HR_PRESENT_KIND),live:await liveOf(['present','absent']),liveTimes:await liveOf(['times'])};
 }
 function refuse(change,person,state){
  const who=`${person.name||person.employeeId} (${person.employeeId})`,when=`${siteLabel(change.site)} · ${change.date.slice(8,10)}-${change.date.slice(5,7)}-${change.date.slice(0,4)} · ${change.shift}`;
  if(change.mark==='absent'){
   if(state.live?.mark==='absent')throw fail(409,`${who} is already marked absent from HR Pulse · ${when}.`);
   if(!state.card&&!state.entry)throw fail(409,`Pulse-II holds no trip card and no Present entry of ${who} · ${when}. There is nothing to mark absent.`);
  }
  if(change.mark==='present'){
   if(state.live?.mark==='absent')throw fail(409,`${who} was marked absent from HR Pulse · ${when}. Choose "as the trip card says" to take that back.`);
   if(state.entry)throw fail(409,`${who} already has a Present entry in Pulse-II · ${when}.`);
  }
  if(change.mark==='card'&&!state.live&&!state.hrEntry)throw fail(409,`HR Pulse changed nothing for ${who} · ${when}. There is nothing to take back.`);
  // Duty times belong to a duty that is present: a card or a Present entry, and not marked absent.
  if(change.mark==='times'){
   if(state.live?.mark==='absent')throw fail(409,`${who} is marked absent from HR Pulse · ${when}. Duty times are set only on a present duty.`);
   if(!state.card&&!state.entry)throw fail(409,`Pulse-II holds no trip card and no Present entry of ${who} · ${when}. Duty times are set only on a present duty.`);
  }
  if(change.mark==='card-times'&&!state.liveTimes)throw fail(409,`HR Pulse corrected no duty times of ${who} · ${when}. There is nothing to take back.`);
 }
 const lockedError=change=>fail(423,`Attendance of ${siteLabel(change.site)} on ${change.date.slice(8,10)}-${change.date.slice(5,7)}-${change.date.slice(0,4)} is frozen by attendance approval (Site HR approved it). Ask a Director to reopen the day with an OTP on Masters › Attendance Approval (Trip Cards) first.`);

 // HR Pulse asks; the RHR of the region gets the OTP. Nothing changes yet.
 async function request({input,scope=null,actor,actorName}){
  const change=hrChangeInput(input,today?{today:today()}:{});
  if(!siteAllowed(scope,change.site))throw fail(403,'This site is outside your assigned access.');
  if(!deliverOtp)throw fail(503,'OTP delivery is not set up on this server.');
  await ensure();
  const person=await personOf(pool,change);
  if(await dayLocked(pool,change))throw lockedError(change);
  const state=await held(pool,change,person);
  refuse(change,person,state);
  // Absent to Present needs the OTP of Mohit Chadda / Manish Chadda on every path (owner, 4 and 5 Dec 2026): a Present
  // entry, or taking back an absent mark, goes to them only, 60 minutes. Every other change stays with the RHR of the region, 10 minutes.
  const toPresent=change.mark==='present'||(change.mark==='card'&&state.live?.mark==='absent');
  const label=siteLabel(change.site),rhr=toPresent?[...CORRECTION_OTP_LOGINS]:approversFor(await approvers(),label,3),otpFrom=toPresent?CORRECTION_OTP_NAME:'RHR',minutes=toPresent?CORRECTION_OTP_MINUTES:OTP_TTL_MINUTES;
  if(!rhr.length)throw fail(409,'No RHR is set for '+label+' on Masters › Attendance Approval (Trip Cards), so the OTP cannot be sent.');
  // A request still waiting for its OTP on the same track (present / absent, or times) is replaced by this one.
  const waiting=(await activeBookReader(pool).query(`SELECT id,requested_at FROM mis_hr_attendance_changes WHERE ${DUTY} AND status='sent' AND mark=ANY($5::text[]) ORDER BY requested_at DESC LIMIT 1`,[...dutyArgs(change),marksOfTrack(change.mark)])).rows[0];
  if(waiting&&resendTooSoon(waiting.requested_at,{now:now()}))throw fail(429,`An OTP was sent to ${otpFrom} less than a minute ago. Wait before asking again.`);
  const id=randomUUID(),otp=generateOtp(),by=lower(actor)||'hr-pulse',requestedName=clean(actorName,80)||by;
  const message=hrChangeOtpMessage({site:label,region:siteRegion(label),date:change.date,shift:change.shift,employeeId:person.employeeId,employeeName:person.name,mark:change.mark,start:change.start,end:change.end,requestedBy:requestedName,reason:change.reason,otp,minutes});
  // What the change costs, for the one who gives the OTP and for HR Pulse's screen (owner, 7 Dec 2026: the person who decides
  // must see the tentative profit or loss): one day at the person's own per-day rate. Duty times change no pay.
  const side=toPresent?'loss':change.mark==='absent'||(change.mark==='card'&&state.live?.mark==='present')?'profit':'';
  const pay=side?await dayPay(change.person,change.date.slice(0,7)):null;
  const money=pay?`${correctionScheme(pay.scheme)}${pay.rate?` · Tentative ${side} to the company if passed: ${moneyRupees(pay.rate)} for 1 day (PF, OT and ex-gratia not counted)`:' · no salary line, so no amount'}`:'';
  const delivery=await deliverOtp({logins:rhr,message:money?message+String.fromCharCode(10,10)+money:message,otp,eventKey:'hr-attendance-change-otp:'+id});
  if(!delivery?.sentTo?.length)throw fail(409,((toPresent?CORRECTION_OTP_NAME+' have':'RHR of '+label+' has')+' no Telegram or mobile registered. '+(delivery?.failures||[]).join(' ')).trim());
  if(waiting)await pool.query("UPDATE mis_hr_attendance_changes SET status='cancelled' WHERE id=$1 AND status='sent'",[waiting.id]);
  const saved=(await pool.query(`INSERT INTO mis_hr_attendance_changes(id,site_key,site,book_date,shift,person,employee_id,employee_name,employee_record,mark,reason,requested_by,requested_name,sent_to,channels,otp_hash,expires_at,requested_at,start_time,end_time)
   VALUES($1,$2,$3,$4::date,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING *,book_date::text AS date`,
   [id,change.siteKey,label,change.date,change.shift,change.person,person.employeeId,person.name,person.record,change.mark,change.reason,by,requestedName,delivery.sentTo,delivery.channels||[],hashOtp(id,otp),toPresent?correctionExpiresAt(now()):otpExpiresAt(now()),iso(),change.start||null,change.end||null])).rows[0];
  return {...publicChange(saved),...(pay?{money:{side,scheme:correctionScheme(pay.scheme),rate:pay.rate}}:{})};
 }
 // The person's scheme and per-day rate of the month, from the salary master; null when it cannot be read.
 async function dayPay(number,month){
  try{
   if(!await hasTable(pool,'mis_salary_master'))return null;
   const row=(await pool.query('SELECT scheme,skill,fixed_salary AS fixed FROM mis_salary_master WHERE employee_number=$1',[String(number)])).rows[0];
   if(!row)return {scheme:'',rate:0};
   const days=monthDaysOf(month),rate=row.scheme==='HPC'?Number(hpcRate(row.skill,month))||0:days?Number(row.fixed)/days:0;
   return {scheme:row.scheme,rate:rate>0?Math.round(rate*100)/100:0};
  }catch(error){return null;}
 }

 // The OTP entered in HR Pulse. Right: the change is made in Pulse-II; wrong: counted, five at most.
 // Cancel a waiting request (owner, 7 Dec 2026): the OTP stops working at once. Nothing was changed before the OTP, so nothing is undone.
 async function cancel({id,scope=null}){
  if(!/^[0-9a-f-]{36}$/i.test(String(id||'')))throw fail(400,'Invalid OTP reference.');
  await ensure();
  const row=(await pool.query('SELECT *,book_date::text AS date FROM mis_hr_attendance_changes WHERE id=$1',[id])).rows[0];
  if(!row)throw fail(404,'This OTP request was not found.');
  if(!siteAllowed(scope,row.site))throw fail(403,'This site is outside your assigned access.');
  const gone=(await pool.query("UPDATE mis_hr_attendance_changes SET status='cancelled' WHERE id=$1 AND status='sent' RETURNING id",[id])).rows[0];
  if(!gone)throw fail(409,'This request is no longer waiting: it was used, replaced or cancelled already.');
  return {...publicChange(row),status:'cancelled',cancelled:true};
 }
 async function verify({id,otp,scope=null,actor}){
  if(!/^[0-9a-f-]{36}$/i.test(String(id||'')))throw fail(400,'Invalid OTP reference.');
  await ensure();
  const who=lower(actor)||'hr-pulse',at=iso();
  const client=await pool.connect();
  let row,done;
  try{
   await client.query('BEGIN');
   row=(await client.query('SELECT *,book_date::text AS date FROM mis_hr_attendance_changes WHERE id=$1 FOR UPDATE',[id])).rows[0];
   if(row&&!siteAllowed(scope,row.site)){await client.query('ROLLBACK');throw fail(403,'This site is outside your assigned access.');}
   const check=checkOtpAttempt(row,otp,{now:now()});
   if(!check.ok){
    if(row&&check.status!=='missing'&&(check.status!==row.status||(check.attempts??row.attempts)!==row.attempts))await client.query('UPDATE mis_hr_attendance_changes SET status=$2,attempts=$3 WHERE id=$1',[row.id,check.status,check.attempts??row.attempts]);
    await client.query('COMMIT');
    throw fail(check.status==='missing'?404:400,check.message);
   }
   const change={siteKey:row.site_key,site:row.site,date:row.date,shift:row.shift,person:row.person,mark:row.mark,reason:row.reason};
   if(await dayLocked(client,change)){await client.query("UPDATE mis_hr_attendance_changes SET status='cancelled' WHERE id=$1",[row.id]);await client.query('COMMIT');throw lockedError(change);}
   // One live change per duty and track: whatever HR Pulse set before on the same track is replaced by this one.
   await client.query(`UPDATE mis_hr_attendance_changes SET replaced_at=$5,replaced_by=$6 WHERE ${DUTY} AND status='used' AND replaced_at IS NULL AND mark=ANY($7::text[])`,[...dutyArgs(change),at,row.id,marksOfTrack(change.mark)]);
   const person=await personOf(client,change);
   // A Present entry HR Pulse made earlier goes with every new present / absent change; "present" writes it again below.
   // A times change leaves the duty's presence as it is.
   if(!HR_TIME_MARKS.includes(change.mark))await client.query(`DELETE FROM mis_shift_attendance WHERE book_date=$1::date AND shift=$2 AND kind=$3 AND employee_id=ANY($4::bigint[]) AND site=$5`,[change.date,change.shift,HR_PRESENT_KIND,person.ids,change.siteKey]);
   if(change.mark==='present'){
    const made=await client.query(`INSERT INTO mis_shift_attendance(book_date,site,shift,employee_id,asset_id,kind,reason,remarks,recorded_by)
     VALUES($1::date,$2,$3,$4::bigint,NULL,$5,$6,$7,$8) ON CONFLICT (book_date,site,shift,employee_id) DO NOTHING`,
     [change.date,change.siteKey,change.shift,person.record,HR_PRESENT_KIND,HR_PRESENT_REASON,presentRemarks({by:row.requested_name||row.requested_by,reason:row.reason,approvedBy:row.sent_to||[]}),'hr-pulse:'+who]);
    if(!made.rowCount){await client.query('ROLLBACK');throw fail(409,`${person.name||person.employeeId} already has a Present entry in Pulse-II for this shift. Nothing was changed; ask for a new OTP if a change is still needed.`);}
   }
   done=(await client.query("UPDATE mis_hr_attendance_changes SET status='used',used_at=$2,used_by=$3,attempts=$4 WHERE id=$1 RETURNING *,book_date::text AS date",[row.id,at,who,check.attempts])).rows[0];
   await client.query('COMMIT');
  }catch(error){
   await client.query('ROLLBACK').catch(()=>{});
   // The lock triggers of a day the Directors approved (a Present entry of that day).
   if(error?.code===ATTENDANCE_LOCKED_SQLSTATE)throw fail(423,error.message);
   throw error;
  }finally{client.release();}
  // Absent → Present is a critical OTP (Mohit / Manish Chadda): its result goes as a PDF to the people of the sanction
  // (owner, 5 Dec 2026; shared/sanction-results.mjs) in place of the text below. It never undoes the change.
  if((done.sent_to||[]).some(login=>CORRECTION_OTP_LOGINS.includes(String(login).toLowerCase()))){
   const resultSentTo=await sendResult(done);
   return {...publicChange(done),resultSentTo};
  }
  void tell([...(done.sent_to||[]),...approversFor(await approvers().catch(()=>[]),done.site,1)],hrChangeDoneMessage({site:done.site,date:done.date,shift:done.shift,employeeId:done.employee_id,employeeName:done.employee_name,
   mark:done.mark,start:done.start_time||'',end:done.end_time||'',requestedBy:done.requested_name||done.requested_by,reason:done.reason,approvedBy:done.sent_to||[]})).catch(error=>log('HR attendance change message failed:',error?.message));
  return publicChange(done);
 }
 async function sendResult(done){
  if(!sendPdf)return [];
  try{
   const times=done.start_time||done.end_time?`${done.start_time||'?'} - ${done.end_time||'?'}`:'';
   const record=correctionResultRecord({requestId:done.id,source:'HR Pulse attendance change',site:done.site,
    items:[{date:done.date,shift:done.shift,employeeId:done.employee_id,name:done.employee_name,times,reason:done.reason}],
    askedBy:done.requested_name||done.requested_by,askedLogin:done.requested_by,askedAt:done.requested_at,sentTo:done.sent_to||[],enteredBy:done.used_by,sanctionedAt:done.used_at});
   const logins=sanctionResultLogins(await approvers(),[done.site],{askedBy:done.requested_by});
   const sent=await sendPdf({logins,buffer:await buildPdf(record),filename:correctionResultFileName(record),caption:correctionResultCaption(record),eventKey:'hr-attendance-change-result:'+done.id});
   return Array.isArray(sent)?sent:[];
  }catch(error){log('HR attendance change result not sent:',error?.message||error);return [];}
 }
 async function tell(logins,message){
  const list=[...new Set(logins.map(lower).filter(Boolean))];
  if(!sendText||!list.length)return;
  const chats=(await pool.query('SELECT chat_id FROM mis_telegram_links WHERE lower(login_name)=ANY($1::text[])',[list])).rows;
  for(const chat of chats){try{await sendText(String(chat.chat_id),message,{});}catch{/* the next one is tried */}}
 }

 // The changes of the dates for HR Pulse's screen: made (live or since replaced) and those still waiting for an OTP.
 async function list({from,to,scope=null}){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(from||''))||!/^\d{4}-\d{2}-\d{2}$/.test(String(to||''))||to<from)throw fail(400,'Choose the dates.');
  await ensure();
  const {rows}=await pool.query(`SELECT *,book_date::text AS date FROM mis_hr_attendance_changes WHERE book_date BETWEEN $1::date AND $2::date
   AND (status='used' OR (status='sent' AND expires_at>$3)) ORDER BY book_date,site_key,shift,person,requested_at LIMIT 5001`,[from,to,iso()]);
  return rows.filter(r=>siteAllowed(scope,r.site)).map(publicChange);
 }
 // ---- Site Sheet vs Trip Card: many lines changed with ONE OTP of Mohit Chadda / Manish Chadda (owner, 6 Dec 2026) ----
 // Rules: shared/site-sheet-otp-change.mjs. Every change is a used line of mis_hr_attendance_changes (batch_id), so every
 // attendance read counts it as it counts a change from HR Pulse. A day frozen or locked by attendance approval is
 // changed too (his ruling): the transaction says so to the lock trigger (mis.director_otp_change).
 const dmy=d=>`${d.slice(8,10)}-${d.slice(5,7)}-${d.slice(0,4)}`;
 const realDate=d=>/^\d{4}-\d{2}-\d{2}$/.test(String(d))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
 // The colour of the line a change was made from: kept on the change (sheet_kind); for a change made before it was
 // kept, read from what its request did.
 const kindOfRow=(row,ops)=>SHEET_CHANGE_KINDS.includes(row.sheet_kind)?row.sheet_kind:(Array.isArray(ops)?ops:[]).find(o=>o.siteKey===row.site_key&&o.date===row.date&&o.shift===row.shift&&String(o.person)===String(row.person)&&o.mark===row.mark)?.kind||'';
 // Every login that has connected the MIS Telegram bot (owner, 6 Dec 2026: "send to all the 19 telegram people").
 // One copy a person: logins connected from the same Telegram chat (one phone) get it once, under the first by name.
 async function linkedPeople(){
  let list=[];
  if(telegramPeople)list=await telegramPeople();
  else if(await hasTable(pool,'mis_telegram_links')){
   const chats=new Set();
   for(const row of (await pool.query('SELECT login_name,chat_id FROM mis_telegram_links ORDER BY login_name')).rows){
    const chat=text(row.chat_id);
    if(chat&&chats.has(chat))continue;
    chats.add(chat);list.push(row.login_name);
   }
  }
  return [...new Set((Array.isArray(list)?list:[]).map(lower).filter(Boolean))];
 }
 async function sheetOps(db,{site,items}){
  const here=siteKey(site),last=today?today():indiaToday(now()),ops=[],seen=new Set(),people=new Map(),days=new Map();
  const personFor=async change=>people.get(change.person)||people.set(change.person,await personOf(db,change)).get(change.person);
  for(const item of items){
   // A decision for the Final Attendance Roster taken back (15 Dec 2026). A purple line's two decisions go back together.
   if(item?.decisionId!==undefined){
    if(!/^[0-9a-f-]{36}$/i.test(String(item.decisionId)))throw fail(400,'This decision could not be found. Open the list again.');
    const row=(await db.query(`SELECT d.*,d.book_date::text AS date FROM mis_roster_sheet_decisions d WHERE d.id=$1 AND d.sheet_site_key=$2 AND d.replaced_at IS NULL`,[item.decisionId,here])).rows[0];
    if(!row)throw fail(409,'A decision chosen is no longer live. Open the list again.');
    const pair=(await db.query(`SELECT d.*,d.book_date::text AS date FROM mis_roster_sheet_decisions d WHERE d.batch_id=$1 AND d.id<>$2 AND d.employee_number=$3 AND d.book_date=$4::date AND d.replaced_at IS NULL`,
     [row.batch_id,row.id,row.employee_number,row.date])).rows;
    for(const one of [row,...pair]){
     const id='undo|'+one.id;
     if(seen.has(id))continue;
     seen.add(id);
     ops.push({mark:'undo-decision',decisionId:one.id,decision:one.decision,where:one.where_is,kind:one.kind,siteKey:one.site_key,site:one.site,date:one.date,shift:'',person:one.employee_number,employeeId:one.employee_id,name:one.employee_name||'',sheetSays:one.sheet_says||''});
    }
    continue;
   }
   if(item?.decision!==undefined){
    const date=text(item?.date),employee=clean(item?.employeeId,60),at=`${employee||'?'} · ${realDate(date)?dmy(date):'?'}`;
    if(!realDate(date)||date<HR_CHANGE_FROM||date>last)throw fail(400,at+': the date cannot be decided (trip card attendance runs from 01-11-2026 up to today).');
    if(!personToken(employee))throw fail(400,'A ticked line has no EMP. ID.');
    if(!isSheetDecision(item.decision))throw fail(400,at+': choose A → P, P + OT, A or remove OT.');
    if(!DECISION_CHOICES[item.kind])throw fail(400,at+': this line is not decided here.');
    const plan=decisionOps({kind:item.kind,site:clean(item.awaySite,120)},item.decision);
    if(plan.error)throw fail(400,at+': '+plan.error);
    const person=await personFor({person:personToken(employee),employee}),who=`${person.name||person.employeeId} (${person.employeeId}) · ${dmy(date)}`;
    // One decision a person and date: two shifts of one day ticked with the same decision are one line.
    const day=personToken(employee)+'|'+date,held=days.get(day);
    if(held){if(held!==item.decision)throw fail(400,who+': two lines of this day are ticked with different decisions.');continue;}
    days.set(day,item.decision);
    for(const step of plan.ops){
     const away=step.where==='away',place=away?step.site:site,key=siteKey(place);
     if(away&&(!key||key===here))throw fail(400,at+': the duty is at more than one other site, or its site is not known. Correct it on the trip card.');
     ops.push({mark:'decide',decision:step.decision,where:step.where,kind:item.kind,siteKey:key,site:siteLabel(place),date,shift:'',person:personToken(employee),employeeId:person.employeeId,name:person.name,
      sheetSays:clean(item.sheetSays,20),remark:clean(item.remark,300)});
    }
    continue;
   }
   if(item?.changeId!==undefined){
    if(!/^[0-9a-f-]{36}$/i.test(String(item.changeId)))throw fail(400,'This change could not be found. Open the list again.');
    const row=(await db.query(`SELECT c.*,c.book_date::text AS date,b.ops AS batch_ops FROM mis_hr_attendance_changes c JOIN mis_site_sheet_otp_changes b ON b.id=c.batch_id
     WHERE c.id=$1 AND b.site_key=$2 AND c.status='used' AND c.replaced_at IS NULL AND c.mark IN ('present','absent')`,[item.changeId,here])).rows[0];
    if(!row)throw fail(409,'A change chosen is no longer live. Open the list again.');
    // A purple line is two changes (present here, the duty at the other site not counted). One is never taken back
    // without the other: the person would be present at both sites, or at neither.
    const pair=(await db.query(`SELECT c.*,c.book_date::text AS date FROM mis_hr_attendance_changes c WHERE c.batch_id=$1 AND c.id<>$2 AND c.person=$3 AND c.book_date=$4::date AND c.shift=$5 AND c.site_key<>$6
      AND c.status='used' AND c.replaced_at IS NULL AND c.mark IN ('present','absent')`,[row.batch_id,row.id,row.person,row.date,row.shift,row.site_key])).rows;
    for(const one of [row,...pair]){
     const id=[one.site_key,one.date,one.shift,one.person].join('|');
     if(seen.has(id))continue;
     seen.add(id);
     ops.push({mark:'card',undo:one.mark,where:one.site_key===here?'here':'away',kind:kindOfRow(one,row.batch_ops),siteKey:one.site_key,site:one.site,date:one.date,shift:one.shift,person:one.person,employeeId:one.employee_id,name:one.employee_name||'',record:one.employee_record,ids:[String(one.employee_record)]});
    }
    continue;
   }
   const date=text(item?.date),employee=clean(item?.employeeId,60),at=`${employee||'?'} · ${realDate(date)?dmy(date):'?'}`;
   if(!realDate(date)||date<HR_CHANGE_FROM||date>last)throw fail(400,at+': the date cannot be changed (trip card attendance runs from 01-11-2026 up to today).');
   if(!personToken(employee))throw fail(400,'A ticked line has no EMP. ID.');
   const plan=sheetLineOps({kind:item.kind,to:item.to,shift:item.shift});
   if(plan.error)throw fail(400,at+': '+plan.error);
   for(const step of plan.ops){
    const away=step.where==='away',place=away?clean(item.awaySite,120):site,key=siteKey(place);
    if(away&&(!key||key===here||/[;|]/.test(place)))throw fail(400,at+': the duty is at more than one other site, or its site is not known. Correct it on the trip card.');
    const change={siteKey:key,site:siteLabel(place),date,shift:step.shift,person:personToken(employee),mark:step.mark,employee};
    const person=await personFor(change),state=await held(db,change,person),who=`${person.name||person.employeeId} (${person.employeeId}) · ${dmy(date)}`;
    if(state.live?.mark==='absent')throw fail(409,who+': this duty was already made Absent with an OTP. Take that back from the list of changes first.');
    if(step.mark==='present'&&state.entry)throw fail(409,who+': already has a Present entry in Pulse-II for this shift.');
    if(step.mark==='absent'&&!state.card&&!state.entry)throw fail(409,who+`: Pulse-II holds no trip card and no Present entry at ${change.site}. There is nothing to make Absent.`);
    const id=[change.siteKey,date,step.shift,change.person].join('|');
    if(seen.has(id))throw fail(400,who+': this line is ticked twice.');
    seen.add(id);
    ops.push({mark:step.mark,where:step.where,kind:item.kind,siteKey:change.siteKey,site:change.site,date,shift:step.shift,person:change.person,employeeId:person.employeeId,name:person.name,record:person.record,ids:person.ids});
   }
  }
  return ops;
 }
 // The per-day rate of each person in each month of the dates, from the salary master as it is saved (read only; a line
 // Salary Processing has not built yet gives none). {number: {'YYYY-MM': rupees a day}}.
 async function dayRates(db,numbers,months){
  const out={},list=[...new Set(numbers.map(String).filter(Boolean))];
  if(!list.length||!months.length||!await hasTable(db,'mis_salary_master'))return out;
  const {rows}=await db.query('SELECT employee_number AS number,scheme,skill,fixed_salary AS fixed FROM mis_salary_master WHERE employee_number=ANY($1::text[])',[list]);
  for(const row of rows)for(const month of months){
   const days=monthDaysOf(month),rate=row.scheme==='HPC'?Number(hpcRate(row.skill,month))||0:days?Number(row.fixed)/days:0;
   if(rate>0)(out[row.number]??={})[month]=Math.round(rate*100)/100;
  }
  return out;
 }
 const monthsOf=(from,to)=>{const out=[];for(let m=from.slice(0,7);m<=to.slice(0,7)&&out.length<24;){out.push(m);const [y,mo]=m.split('-').map(Number);m=mo===12?`${y+1}-01`:`${y}-${String(mo+1).padStart(2,'0')}`;}return out;};
 // The rates for the screen: for every login that may open the site (owner, 7 Dec 2026: "everybody will see the loss or profit
 // on their screen ... the person who is taking the decision should know"). Until then only a login that saw the site's salary.
 async function sheetRates({site,ids,from,to,scope=null,session=null}){
  const place=clean(site,120);
  if(!siteKey(place)||!realDate(from)||!realDate(to)||to<from)throw fail(400,'Choose the site and the dates.');
  if(!siteAllowed(scope,place))throw fail(403,'This site is outside your assigned access.');
  if(!Array.isArray(ids)||ids.length>SHEET_MAX_PEOPLE)throw fail(400,`Ask for up to ${SHEET_MAX_PEOPLE} employees at a time.`);
  await ensure();
  return {allowed:true,rates:await dayRates(pool,ids.map(id=>personToken(id)),monthsOf(from,to))};
 }
 // The lines of the OTP message and of the answer: a purple line is one line (present here, the other site not counted;
 // taken back: the other site counted again).
 const sheetLines=ops=>sheetOpLines(ops).map(({op,other,alone})=>({date:op.date,employee:`${op.employeeId} ${op.name||''}`.trim(),mark:op.mark,kind:op.kind||'',site:alone?op.site:other?.site||'',
  decision:op.decision||'',sheetSays:op.sheetSays||''}));
 async function sheetRequest({site,items,reason,scope=null,actor,actorName}){
  const place=clean(site,120),why=clean(reason,500),by=lower(actor);
  if(!siteKey(place))throw fail(400,'Select the site.');
  if(!siteAllowed(scope,place))throw fail(403,'This site is outside your assigned access.');
  if(!by)throw fail(401,'Sign in again.');
  if(!Array.isArray(items)||!items.length)throw fail(400,'Tick at least one line.');
  if(items.length>SHEET_CHANGE_MAX)throw fail(400,`Up to ${SHEET_CHANGE_MAX} lines are changed with one OTP. Tick fewer lines.`);
  if(why.replace(/[^\p{L}]/gu,'').length<SHEET_CHANGE_REASON_MIN)throw fail(400,`Write why this attendance is changed (at least ${SHEET_CHANGE_REASON_MIN} letters).`);
  if(!deliverOtp)throw fail(503,'OTP delivery is not set up on this server.');
  await ensure();
  const label=siteLabel(place),key=siteKey(place),ops=await sheetOps(pool,{site:place,items});
  const waiting=(await pool.query(`SELECT id,requested_at FROM mis_site_sheet_otp_changes WHERE site_key=$1 AND requested_by=$2 AND status='sent' ORDER BY requested_at DESC LIMIT 1`,[key,by])).rows[0];
  if(waiting&&resendTooSoon(waiting.requested_at,{now:now()}))throw fail(429,`An OTP was sent to ${CORRECTION_OTP_NAME} less than a minute ago. Wait before asking again.`);
  const id=randomUUID(),otp=generateOtp(),requestedName=clean(actorName,80)||by,lines=sheetLines(ops);
  // The Directors are told the tentative loss and profit with the OTP (a line taken back is not counted).
  const decisions=ops.some(op=>op.mark==='decide'||op.mark==='undo-decision');
  const priced=ops.filter(op=>op.where!=='away'&&op.mark!=='card'&&op.mark!=='undo-decision').map(op=>({id:op.person,date:op.date,kind:op.kind,decision:op.decision}));
  const rates=priced.length?await dayRates(pool,priced.map(p=>p.id),[...new Set(priced.map(p=>p.date.slice(0,7)))]):{};
  let message;
  if(decisions){
   // A decision for the Final Attendance Roster (15 Dec 2026): P = 1 day, P + OT = 2 days, at the person's own day rate.
   const money={loss:0,profit:0};
   for(const p of priced){const rate=rates[p.id]?.[p.date.slice(0,7)]||0,days=isSheetDecision(p.decision)?decisionDayChange(p.kind,p.decision):0;if(days>0)money.loss+=rate*days;else money.profit-=rate*days;}
   const shown=lines.filter(l=>l.mark==='decide'),back=lines.length-shown.length;
   message=decisionOtpText({site:label,requestedBy:requestedName,reason:why,otp,lines:shown,back,money:priced.length?money:null,minutes:CORRECTION_OTP_MINUTES});
  }else{
   const money=priced.length?sheetChangeMoney(priced,rates,value=>String(value)):null;
   message=sheetChangeOtpText({site:label,requestedBy:requestedName,reason:why,otp,lines,money});
  }
  const delivery=await deliverOtp({logins:[...CORRECTION_OTP_LOGINS],message,otp,eventKey:'site-sheet-change-otp:'+id});
  if(!delivery?.sentTo?.length)throw fail(409,(CORRECTION_OTP_NAME+' have no Telegram or mobile registered. '+(delivery?.failures||[]).join(' ')).trim());
  if(waiting)await pool.query("UPDATE mis_site_sheet_otp_changes SET status='cancelled' WHERE id=$1 AND status='sent'",[waiting.id]);
  const expires=correctionExpiresAt(now());
  await pool.query(`INSERT INTO mis_site_sheet_otp_changes(id,site_key,site,ops,reason,requested_by,requested_name,sent_to,channels,otp_hash,expires_at,requested_at) VALUES($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10,$11,$12)`,
   [id,key,label,JSON.stringify(ops),why,by,requestedName,delivery.sentTo,delivery.channels||[],hashOtp(id,otp),expires,iso()]);
  return {id,site:label,lines:lines.length,sentTo:otpPeopleNames(delivery.sentTo)||CORRECTION_OTP_NAME,expiresAt:expires,minutes:CORRECTION_OTP_MINUTES};
 }
 async function sheetVerify({id,otp,scope=null,actor}){
  if(!/^[0-9a-f-]{36}$/i.test(String(id||'')))throw fail(400,'Invalid OTP reference.');
  await ensure();
  const who=lower(actor),at=iso(),client=await pool.connect();
  let row;
  try{
   await client.query('BEGIN');
   row=(await client.query('SELECT * FROM mis_site_sheet_otp_changes WHERE id=$1 FOR UPDATE',[id])).rows[0];
   if(row&&!siteAllowed(scope,row.site)){await client.query('ROLLBACK');throw fail(403,'This site is outside your assigned access.');}
   const check=checkOtpAttempt(row,otp,{now:now()});
   if(!check.ok){
    if(row&&check.status!=='missing'&&(check.status!==row.status||(check.attempts??row.attempts)!==row.attempts))await client.query('UPDATE mis_site_sheet_otp_changes SET status=$2,attempts=$3 WHERE id=$1',[row.id,check.status,check.attempts??row.attempts]);
    await client.query('COMMIT');
    throw fail(check.status==='missing'?404:400,check.message);
   }
   // The Director's OTP changes a frozen or locked day directly (mis_attendance_lock_guard reads this, for Present entries only).
   await client.query("SELECT set_config('mis.director_otp_change','1',true)");
   const byName=row.requested_name||row.requested_by;
   for(const op of row.ops){
    const duty=[op.siteKey,op.date,op.shift,op.person],label=`${op.name||op.employeeId} (${op.employeeId}) · ${dmy(op.date)}`;
    // A decision for the Final Attendance Roster only (15 Dec 2026): nothing of the trip cards or the register is written.
    if(op.mark==='undo-decision'){
     const gone=await client.query('UPDATE mis_roster_sheet_decisions SET replaced_at=$2,replaced_by=$3 WHERE id=$1 AND replaced_at IS NULL',[op.decisionId,at,row.id]);
     if(!gone.rowCount){await client.query('ROLLBACK');throw fail(409,label+': this decision is no longer live. Nothing was changed; open the list again.');}
     continue;
    }
    if(op.mark==='decide'){
     const made=randomUUID();
     await client.query('UPDATE mis_roster_sheet_decisions SET replaced_at=$4,replaced_by=$5 WHERE site_key=$1 AND book_date=$2::date AND employee_number=$3 AND replaced_at IS NULL',[op.siteKey,op.date,op.person,at,made]);
     await client.query(`INSERT INTO mis_roster_sheet_decisions(id,site_key,site,sheet_site_key,book_date,employee_number,employee_id,employee_name,decision,kind,where_is,sheet_says,remark,reason,batch_id,requested_by,requested_name,sent_to,decided_by,decided_at)
      VALUES($1,$2,$3,$4,$5::date,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
      [made,op.siteKey,op.site,row.site_key,op.date,op.person,op.employeeId,op.name||'',op.decision,op.kind||'',op.where||'here',op.sheetSays||'',op.remark||'',row.reason,row.id,row.requested_by,byName,row.sent_to||[],who,at]);
     continue;
    }
    if(op.mark==='card'){
     const live=await client.query(`UPDATE mis_hr_attendance_changes SET replaced_at=$5,replaced_by=$6 WHERE ${DUTY} AND status='used' AND replaced_at IS NULL AND mark=ANY($7::text[]) RETURNING id`,[...duty,at,row.id,HR_PRESENCE]);
     if(!live.rowCount){await client.query('ROLLBACK');throw fail(409,label+': this change is no longer live. Nothing was changed; open the list again.');}
    }else await client.query(`UPDATE mis_hr_attendance_changes SET replaced_at=$5,replaced_by=$6 WHERE ${DUTY} AND status='used' AND replaced_at IS NULL AND mark=ANY($7::text[])`,[...duty,at,row.id,HR_PRESENCE]);
    await client.query(`DELETE FROM mis_shift_attendance WHERE book_date=$1::date AND shift=$2 AND kind=$3 AND employee_id=ANY($4::bigint[]) AND site=$5`,[op.date,op.shift,HR_PRESENT_KIND,op.ids,op.siteKey]);
    if(op.mark==='present'){
     const made=await client.query(`INSERT INTO mis_shift_attendance(book_date,site,shift,employee_id,asset_id,kind,reason,remarks,recorded_by)
      VALUES($1::date,$2,$3,$4::bigint,NULL,$5,$6,$7,$8) ON CONFLICT (book_date,site,shift,employee_id) DO NOTHING`,
      [op.date,op.siteKey,op.shift,op.record,HR_PRESENT_KIND,HR_PRESENT_REASON,sheetPresentRemarks({by:byName,reason:row.reason,approvedBy:row.sent_to||[]}),'site-sheet:'+who]);
     if(!made.rowCount){await client.query('ROLLBACK');throw fail(409,label+': already has a Present entry in Pulse-II for this shift. Nothing was changed; ask for a new OTP without this line.');}
    }
    await client.query(`INSERT INTO mis_hr_attendance_changes(id,site_key,site,book_date,shift,person,employee_id,employee_name,employee_record,mark,reason,requested_by,requested_name,sent_to,channels,otp_hash,expires_at,requested_at,status,used_at,used_by,batch_id,sheet_kind)
     VALUES($1,$2,$3,$4::date,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,'used',$19,$20,$21,$22)`,
     [randomUUID(),op.siteKey,op.site,op.date,op.shift,op.person,op.employeeId,op.name||'',op.record,op.mark,SHEET_CHANGE_SOURCE+': '+row.reason,row.requested_by,byName,row.sent_to,row.channels||[],'batch:'+row.id,row.expires_at,row.requested_at,at,who,row.id,
      SHEET_CHANGE_KINDS.includes(op.kind)?op.kind:null]);
   }
   row=(await client.query("UPDATE mis_site_sheet_otp_changes SET status='used',used_at=$2,used_by=$3,attempts=$4 WHERE id=$1 RETURNING *",[row.id,at,who,check.attempts])).rows[0];
   await client.query('COMMIT');
  }catch(error){
   await client.query('ROLLBACK').catch(()=>{});
   if(error?.code===ATTENDANCE_LOCKED_SQLSTATE)throw fail(423,error.message);
   throw error;
  }finally{client.release();}
  const count=mark=>sheetOpLines(row.ops).filter(line=>line.op.mark===mark).length;
  // The result of every change (made Present, made Absent, taken back) goes as ONE PDF, the English pages first and the
  // Hindi pages after them, to every login that has connected the MIS Telegram bot, whatever its site (owner, 6 Dec
  // 2026: "give me pdf in english and hindi and also send to all the 19 telegram people"). No rupee figure is in it.
  // With no login connected it goes to the people every critical OTP result goes to. It never undoes the change.
  let resultSentTo=[];
  if(sendPdf)try{
   const record=sheetResultRecord(row),everyone=await linkedPeople();
   const logins=everyone.length?everyone:sanctionResultLogins(await approvers(),[row.site],{askedBy:row.requested_by});
   const sent=await sendPdf({logins,buffer:await buildSheetPdf(record),filename:sheetResultFileName(record),caption:sheetResultCaption(record),eventKey:'site-sheet-change-result:'+row.id});
   resultSentTo=Array.isArray(sent)?sent:[];
  }catch(error){log('Site sheet change result not sent:',error?.message||error);}
  return {id:row.id,site:row.site,reason:row.reason,present:count('present'),absent:count('absent'),decided:count('decide'),back:count('card')+count('undo-decision'),otpFrom:otpPeopleNames(row.sent_to)||CORRECTION_OTP_NAME,resultSentTo};
 }
 // The live changes made from this screen for a site and dates (a purple line shows both of its changes), each with the
 // colour of the line it was made from (kind) and whether it is the duty at the other site (where 'away').
 // {money,changes}: a login that may see the site's salary also gets each change's per-day rate (rate), for the rupees
 // of the changes made; nobody else gets a rupee figure. The people are those of this site's sheet.
 async function sheetList({site,from,to,scope=null,session=null}){
  const place=clean(site,120);
  if(!siteKey(place)||!realDate(from)||!realDate(to)||to<from)throw fail(400,'Choose the site and the dates.');
  if(!siteAllowed(scope,place))throw fail(403,'This site is outside your assigned access.');
  await ensure();
  const here=siteKey(place);
  const {rows}=await pool.query(`SELECT c.id::text AS id,c.site,c.site_key,c.person,c.sheet_kind,CASE WHEN c.sheet_kind IS NULL THEN b.ops END AS ops,c.book_date::text AS date,c.shift,c.employee_id,c.employee_name,c.mark,b.reason,COALESCE(NULLIF(c.requested_name,''),c.requested_by) AS by,c.sent_to,c.used_at
   FROM mis_hr_attendance_changes c JOIN mis_site_sheet_otp_changes b ON b.id=c.batch_id
   WHERE b.site_key=$1 AND c.book_date BETWEEN $2::date AND $3::date AND c.status='used' AND c.replaced_at IS NULL AND c.mark IN ('present','absent') ORDER BY c.book_date,c.employee_id,c.used_at LIMIT 2001`,[here,from,to]);
  const changes=rows.map(r=>({id:r.id,site:r.site,date:r.date,shift:r.shift,employeeId:r.employee_id,employeeName:r.employee_name||'',mark:r.mark,kind:kindOfRow(r,r.ops),where:r.site_key===here?'here':'away',
   reason:r.reason,by:r.by,otpFrom:otpPeopleNames(r.sent_to)||CORRECTION_OTP_NAME,at:r.used_at}));
  // A purple line is two changes (present here, the duty at the other site not counted). paired false: only one of
  // them still stands (taken back alone before both went together, or changed from HR Pulse since).
  const duty=i=>[rows[i].person,rows[i].date,rows[i].shift].join('|'),sides=new Map();
  changes.forEach((change,i)=>{if(change.kind==='away')sides.set(duty(i),(sides.get(duty(i))||new Set()).add(change.where));});
  const listed=changes.map((change,i)=>change.kind==='away'?{...change,paired:sides.get(duty(i)).size===2}:change);
  // The decisions for the Final Attendance Roster made from this site's sheet (15 Dec 2026), with a purple line's day made A
  // at the other site. decided: the days of this site's people as decided, for the comparison (a decided day agrees).
  const made=await hasTable(pool,'mis_roster_sheet_decisions')?(await pool.query(`SELECT id::text AS id,site,site_key,employee_number AS person,employee_id,employee_name,book_date::text AS date,decision,kind,where_is,sheet_says,remark,reason,
    COALESCE(NULLIF(requested_name,''),requested_by) AS by,sent_to,decided_at FROM mis_roster_sheet_decisions
   WHERE sheet_site_key=$1 AND book_date BETWEEN $2::date AND $3::date AND replaced_at IS NULL ORDER BY book_date,employee_id,decided_at LIMIT 4001`,[here,from,to])).rows:[];
  const decided=made.map(r=>({id:r.id,site:r.site,date:r.date,shift:'',employeeId:r.employee_id,employeeName:r.employee_name||'',number:r.person,decision:r.decision,kind:r.kind,where:r.where_is,sheetSays:r.sheet_says,remark:r.remark,
   reason:r.reason,by:r.by,otpFrom:otpPeopleNames(r.sent_to)||CORRECTION_OTP_NAME,at:r.decided_at}));
  const pairs=new Set(decided.filter(d=>d.where==='away').map(d=>d.number+'|'+d.date));
  const rates=await dayRates(pool,[...rows.map(r=>r.person),...made.map(r=>r.person)],[...new Set([...rows,...made].map(r=>r.date.slice(0,7)))]);
  return {money:true,changes:[...listed.map((change,i)=>({...change,rate:rates[rows[i].person]?.[change.date.slice(0,7)]||0})),
   ...decided.map(d=>({...d,...(d.kind==='away'?{paired:d.where==='away'||pairs.has(d.number+'|'+d.date)}:{}),rate:rates[d.number]?.[d.date.slice(0,7)]||0}))]};
 }
 return {sheetRequest,sheetVerify,sheetList,sheetRates,request,verify,cancel,list,absences:range=>readHrAbsences(pool,range),times:range=>readHrTimes(pool,range)};
}

// requireHr: the Pulse HR grant check (requireHrAttendance()); it sets req.logBookScope and req.securitySession.
export function registerHrAttendanceChange(app,{changes,requireHr}){
 const wrap=fn=>async(req,res,next)=>{try{await fn(req,res);}catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error);}};
 const actorOf=req=>{const p=req.securitySession||{},identity=p.login||p.username||p.email||p.userId||p.id;return {actor:clean(identity,120),actorName:clean(p.name||p.displayName||identity,80)};};
 app.post('/api/integrations/hr/attendance/change',requireHr,wrap(async(req,res)=>{
  const who=actorOf(req);
  req.audit={eventType:'Approval',module:'Attendance from HR Pulse',action:'Ask RHR for the attendance change OTP',targetType:'Duty',
   targetReference:clean([req.body?.site,req.body?.date,req.body?.shift,req.body?.employeeId].filter(Boolean).join(' '),160),details:{mark:clean(req.body?.mark,20),reason:clean(req.body?.reason,500),hrUser:who.actor}};
  res.status(201).json(await changes.request({input:req.body,scope:req.logBookScope,...who}));
 }));
 app.post('/api/integrations/hr/attendance/change/verify',requireHr,wrap(async(req,res)=>{
  const who=actorOf(req);
  req.audit={eventType:'Approval',module:'Attendance from HR Pulse',action:'Attendance changed from HR Pulse with OTP',targetType:'Duty',targetReference:clean(req.body?.id,60),details:{hrUser:who.actor}};
  const done=await changes.verify({id:req.body?.id,otp:req.body?.otp,scope:req.logBookScope,actor:who.actor});
  req.audit.targetReference=clean([done.site,done.date,done.shift,done.employeeId].join(' '),160);req.audit.details={...req.audit.details,mark:done.mark,reason:done.reason,otpFrom:done.sentTo};
  res.json(done);
 }));
 app.post('/api/integrations/hr/attendance/change/cancel',requireHr,wrap(async(req,res)=>{
  const who=actorOf(req);
  req.audit={eventType:'Approval',module:'Attendance from HR Pulse',action:'Cancel a waiting attendance change OTP request',targetType:'Duty',targetReference:clean(req.body?.id,60),details:{hrUser:who.actor}};
  const done=await changes.cancel({id:req.body?.id,scope:req.logBookScope});
  req.audit.targetReference=clean([done.site,done.date,done.shift,done.employeeId].join(' '),160);req.audit.details={...req.audit.details,mark:done.mark,reason:done.reason};
  res.json(done);
 }));
 app.get('/api/integrations/hr/attendance/changes',requireHr,wrap(async(req,res)=>{
  res.json({changes:await changes.list({from:req.query.from,to:req.query.to,scope:req.logBookScope})});
 }));
}

// Site Sheet vs Trip Card (owner, 6 Dec 2026): ticked mismatch lines are changed with one OTP of Mohit Chadda / Manish Chadda.
// protect: the Reports menu right and the login's sites (as the saved checks). changes: createHrAttendanceChange().
export function registerSiteSheetOtpChange(app,{changes,protect}){
 const base='/api/reports/manpower/site-sheet-changes';
 const route=handler=>async(req,res,next)=>{
  try{res.set('Cache-Control','private, no-store').json(await handler(req));}
  catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error);}
 };
 const actorOf=req=>({actor:clean(req.session?.login||req.session?.name,120),actorName:clean(req.session?.name||req.session?.login,80)});
 app.get(base,...protect,route(async req=>({otpFrom:CORRECTION_OTP_NAME,max:SHEET_CHANGE_MAX,...await changes.sheetList({site:req.query?.site,from:req.query?.from,to:req.query?.to,scope:req.logBookScope,session:req.session})})));
 app.post(base+'/rates',...protect,route(async req=>changes.sheetRates({site:req.body?.site,ids:req.body?.ids,from:req.body?.from,to:req.body?.to,scope:req.logBookScope,session:req.session})));
 app.post(base+'/request',...protect,route(async req=>{
  const items=Array.isArray(req.body?.items)?req.body.items:[];
  req.audit={eventType:'Approval',module:SHEET_CHANGE_SOURCE,action:'Ask the Director OTP for an attendance change',targetType:'Site',targetReference:clean(req.body?.site,120),details:{lines:items.length,reason:clean(req.body?.reason,500)}};
  return {request:await changes.sheetRequest({site:req.body?.site,items,reason:req.body?.reason,scope:req.logBookScope,...actorOf(req)})};
 }));
 app.post(base+'/verify',...protect,route(async req=>{
  req.audit={eventType:'Approval',module:SHEET_CHANGE_SOURCE,action:'Attendance changed with the Director OTP',targetType:'Site',targetReference:clean(req.body?.id,60),details:{}};
  const done=await changes.sheetVerify({id:req.body?.id,otp:req.body?.otp,scope:req.logBookScope,actor:actorOf(req).actor});
  req.audit.targetReference=clean(done.site,120);req.audit.details={request:done.id,present:done.present,absent:done.absent,takenBack:done.back,reason:done.reason,otpFrom:done.otpFrom};
  return {done};
 }));
}
