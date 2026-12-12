// MIS at most 10 days ahead of HR (shared/batch-hr-gate.mjs): what a new batch waits for, and the OTP of
// Mohit Chadda / Manish Chadda that lets the waiting days pass.
import {randomUUID} from 'node:crypto';
import {hrGateFrom,hrGateLastDate,hrGateWaiting,lockGateFrom,lockGateLastDate,lockGateWaiting,hrGateMessage,hrGateOtpText,HR_GATE_REASON_MIN} from '../../shared/batch-hr-gate.mjs';
import {siteKey,siteLabel,approvalUntil,isFrozenLevel,LOCKED_LEVEL} from '../../shared/attendance-approval.mjs';
import {generateOtp,hashOtp,checkOtpAttempt,resendTooSoon} from '../../shared/otp-approval.mjs';
import {CORRECTION_OTP_LOGINS,CORRECTION_OTP_NAME,CORRECTION_OTP_MINUTES,correctionExpiresAt,otpPeopleNames} from '../../shared/roster-correction.mjs';

export const BATCH_HR_GATE_SCHEMA=`
CREATE TABLE IF NOT EXISTS mis_batch_hr_gate_otps(id UUID PRIMARY KEY,site_key TEXT NOT NULL,site TEXT NOT NULL,batch_date DATE NOT NULL,dates JSONB NOT NULL,
 reason TEXT NOT NULL,requested_by TEXT NOT NULL,requested_name TEXT NOT NULL DEFAULT '',sent_to TEXT[] NOT NULL DEFAULT '{}',otp_hash TEXT NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'sent',expires_at TIMESTAMPTZ NOT NULL,requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 used_by TEXT,used_at TIMESTAMPTZ);
CREATE TABLE IF NOT EXISTS mis_batch_hr_gate_passes(site_key TEXT NOT NULL,book_date DATE NOT NULL,site TEXT NOT NULL,otp_id UUID NOT NULL,reason TEXT NOT NULL,
 requested_by TEXT NOT NULL,passed_by TEXT NOT NULL,passed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(site_key,book_date));`;

const fail=(status,message)=>Object.assign(new Error(message),{status});
const lower=value=>String(value||'').trim().toLowerCase();
const table=async(db,name)=>Boolean((await db.query('SELECT to_regclass($1) AS name',[name])).rows[0]?.name);

// {waiting:[dates], notLocked:[dates], message, lastDate, lockLastDate} for a new batch of site and date. Reads only.
// waiting = the days of the 10-day rule Site HR has not approved (dates before the locked rule) and, from 18 Dec 2026,
// the days up to 3 days before the batch that the Directors have not locked (notLocked: with or without a batch).
export async function hrGateState(db,{site,date},env=process.env){
 const from=hrGateFrom(env),key=siteKey(site),lockFrom=lockGateFrom(env),last=hrGateLastDate(date);
 const lockLast=lockFrom?lockGateLastDate(date):null,end=lockLast&&lockLast>=lockFrom?lockLast:last;
 if(!from||!end||end<from||!key)return {waiting:[],notLocked:[],message:'',lastDate:last,lockLastDate:lockLast};
 const until=approvalUntil(env);
 const batchDates=[...new Set((await db.query('SELECT site,book_date::text AS date FROM mis_vlb_batches WHERE deleted_at IS NULL AND archived_at IS NULL AND book_date BETWEEN $1::date AND $2::date',[from,end])).rows.filter(row=>siteKey(row.site)===key).map(row=>row.date))];
 const days=await table(db,'mis_attendance_days')?(await db.query('SELECT book_date::text AS date,level FROM mis_attendance_days WHERE site_key=$1 AND book_date BETWEEN $2::date AND $3::date',[key,from,end])).rows:[];
 const passedDates=await table(db,'mis_batch_hr_gate_passes')?(await db.query('SELECT book_date::text AS date FROM mis_batch_hr_gate_passes WHERE site_key=$1 AND book_date BETWEEN $2::date AND $3::date',[key,from,end])).rows.map(row=>row.date):[];
 const early=hrGateWaiting({date,batchDates,closedDates:days.filter(row=>isFrozenLevel(row.level)).map(row=>row.date),passedDates,until,env});
 const notLocked=lockGateWaiting({date,lockedDates:days.filter(row=>Number(row.level)>=LOCKED_LEVEL).map(row=>row.date),passedDates,until,env});
 const waiting=[...early,...notLocked].sort();
 return {waiting,notLocked,message:hrGateMessage({site:siteLabel(site),date,waiting,notLocked}),lastDate:last,lockLastDate:lockLast};
}

// Asks Mohit Chadda / Manish Chadda for the OTP. deliver: ({logins,message,otp,eventKey}) => {sentTo,failures}.
export async function requestHrGateOtp(pool,{site,date,reason,login,name,deliver,now=Date.now(),env=process.env}){
 const why=String(reason||'').trim().slice(0,500),by=lower(login);
 if(!by)throw fail(401,'Sign in again.');
 if(why.replace(/[^\p{L}]/gu,'').length<HR_GATE_REASON_MIN)throw fail(400,`Write why the batch must open before these days are verified and locked (at least ${HR_GATE_REASON_MIN} letters).`);
 const state=await hrGateState(pool,{site,date},env);
 if(!state.waiting.length)throw fail(409,'No day waits for HR for this batch any more. Refresh and create the batch.');
 if(!deliver)throw fail(503,'OTP delivery is not set up on this server.');
 const key=siteKey(site),label=siteLabel(site);
 const earlier=(await pool.query("SELECT id,requested_at FROM mis_batch_hr_gate_otps WHERE site_key=$1 AND status='sent' ORDER BY requested_at DESC LIMIT 1",[key])).rows[0];
 if(earlier&&resendTooSoon(earlier.requested_at,{now}))throw fail(429,`An OTP was sent to ${CORRECTION_OTP_NAME} less than a minute ago. Wait before asking again.`);
 const id=randomUUID(),otp=generateOtp(),requestedName=String(name||'').trim().slice(0,80)||by;
 const delivery=await deliver({logins:[...CORRECTION_OTP_LOGINS],message:hrGateOtpText({site:label,date,waiting:state.waiting,notLocked:state.notLocked,requestedBy:requestedName,reason:why,otp}),otp,eventKey:'batch-hr-gate-otp:'+id});
 if(!delivery?.sentTo?.length)throw fail(409,(CORRECTION_OTP_NAME+' have no Telegram or mobile registered. '+(delivery?.failures||[]).join(' ')).trim());
 if(earlier)await pool.query("UPDATE mis_batch_hr_gate_otps SET status='cancelled' WHERE id=$1 AND status='sent'",[earlier.id]);
 const expires=correctionExpiresAt(now);
 await pool.query('INSERT INTO mis_batch_hr_gate_otps(id,site_key,site,batch_date,dates,reason,requested_by,requested_name,sent_to,otp_hash,expires_at,requested_at) VALUES($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$11,$12)',
  [id,key,label,date,JSON.stringify(state.waiting),why,by,requestedName,delivery.sentTo,hashOtp(id,otp),expires,new Date(now).toISOString()]);
 return {id,site:label,date,dates:state.waiting,sentTo:otpPeopleNames(delivery.sentTo)||CORRECTION_OTP_NAME,expiresAt:expires,minutes:CORRECTION_OTP_MINUTES};
}

// The OTP entered: the days named in the request are let pass for new batches of the site. Nothing else changes.
export async function verifyHrGateOtp(pool,{id,otp,login,siteAllowed=()=>true,now=Date.now()}){
 if(!/^[0-9a-f-]{36}$/i.test(String(id||'')))throw fail(400,'Invalid OTP reference.');
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const row=(await client.query('SELECT *,batch_date::text AS batch_day FROM mis_batch_hr_gate_otps WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if(row&&!siteAllowed(row.site)){await client.query('ROLLBACK');throw fail(403,'This site is outside your assigned access.');}
  const check=checkOtpAttempt(row,otp,{now});
  if(!check.ok){
   if(row&&check.status!=='missing'&&(check.status!==row.status||(check.attempts??row.attempts)!==row.attempts))await client.query('UPDATE mis_batch_hr_gate_otps SET status=$2,attempts=$3 WHERE id=$1',[row.id,check.status,check.attempts??row.attempts]);
   await client.query('COMMIT');
   throw fail(check.status==='missing'?404:400,check.message);
  }
  const at=new Date(now).toISOString(),who=lower(login);
  await client.query("UPDATE mis_batch_hr_gate_otps SET status='used',used_by=$2,used_at=$3 WHERE id=$1",[row.id,who,at]);
  for(const day of row.dates)await client.query('INSERT INTO mis_batch_hr_gate_passes(site_key,book_date,site,otp_id,reason,requested_by,passed_by,passed_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(site_key,book_date) DO NOTHING',[row.site_key,day,row.site,row.id,row.reason,row.requested_by,who,at]);
  await client.query('COMMIT');
  return {site:row.site,date:row.batch_day,dates:row.dates,passed:true};
 }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}
 finally{client.release();}
}
