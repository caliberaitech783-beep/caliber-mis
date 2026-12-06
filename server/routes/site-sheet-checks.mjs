// Saved checks of Site Sheet vs Trip Card (owner, 5 Dec 2026: "this will be pre-saved with time from date to date, and
// there should be option to delete the mismatch also once it is done ... we can drill down and see where are the
// differences, and that can be sorted out"). Screen: src/site-sheet-trip-card.jsx and src/site-sheet-saved.jsx.
//
//  GET  /api/reports/manpower/site-sheet-checks            the saved checks of the login's sites (?deleted=1: the deleted too)
//  POST /api/reports/manpower/site-sheet-checks            save a check: {site,logBook,from,to,fileName,sheet,counts}
//  GET  /api/reports/manpower/site-sheet-checks/:id        one saved check with its sheet and its "sorted" ticks
//  POST /api/reports/manpower/site-sheet-checks/:id/checked   it was compared with Pulse-II again: {counts}
//  POST /api/reports/manpower/site-sheet-checks/:id/sorted    tick or untick one mismatch: {key,sorted,remark}
//  POST /api/reports/manpower/site-sheet-checks/:id/decided   pass or reject one undecided problem with a description: {key,decision,remark,counts}
//  POST /api/reports/manpower/site-sheet-checks/:id/undo/request   ask the OTP of Mohit Chadda to undo a decision: {key,about,reason}
//  POST /api/reports/manpower/site-sheet-checks/:id/undo/verify    the OTP undoes it: {request,otp,counts}
//  POST /api/reports/manpower/site-sheet-checks/delete          delete saved checks, with a reason: {ids,reason}. Mohit Chadda
//                                                              / Manish Chadda signed in: deleted at once. Anyone else: an OTP goes to Mohit Chadda.
//  POST /api/reports/manpower/site-sheet-checks/delete/verify   the OTP is entered: {id,otp}; every check of the request is deleted
//
// What is kept of the site's Excel: the EMP. ID, name, designation and the P / A marks of each line, and its dates. No
// other column of the workbook is sent or stored (a site sheet often holds salary columns).
// A saved check holds no result lines: opening it compares the saved sheet with today's trip cards, so a mismatch that
// was corrected in Pulse-II drops off by itself. Only the counts of the last comparison are kept, for the list.
// A check is never erased: Delete keeps it with who, when and why (shown under "Show deleted").
// Owner, 6 Dec 2026: "delete option also without mohit chadda and manish chadda id should not be allowed without otp".
// Mohit Chadda and Manish Chadda delete from their own login with a reason (DELETE_OWN_LOGINS). Every other login (an
// MIS administrator too) writes the reason and ONE OTP goes to Mohit Chadda alone (DELETE_OTP_LOGINS: asked the same
// day whether it goes to him alone, like Undo, the owner answered "Mohit alone"). Its controls are the critical OTP's
// (shared/roster-correction.mjs: 60 minutes, single use, five wrong attempts, one request a minute); several ticked
// checks go under one OTP. Any
// login with the Reports menu and the site may ask: the OTP is the control. The same logins tick "sorted".
// The routes sit under /api/reports, so the Reports menu right and the login's sites decide who reads and writes.
import {REGION_DATA} from '../../shared/region-scope.mjs';
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {siteAllowed} from '../../shared/log-book-access.mjs';
import {randomUUID} from 'node:crypto';
import {CORRECTION_OTP_MINUTES,correctionExpiresAt,otpPeopleNames} from '../../shared/roster-correction.mjs';
import {generateOtp,hashOtp,checkOtpAttempt,resendTooSoon} from '../../shared/otp-approval.mjs';
import {employeeNumber} from '../../shared/hr-employee-master.mjs';
import {SHEET_MAX_PEOPLE,dmy} from '../../shared/attendance-sheet-check.mjs';
import {DELETE_MAX,DELETE_OTP_LOGINS,DELETE_OTP_NAME,DELETE_OWN_LOGINS,deleteOtpText,SAVED_BOOKS,SAVED_COUNTS,DELETE_REASON_MIN,SORTED_MAX,SORTED_KEY,DECISIONS,DECISION_KEY,DECISION_REMARK_MIN,DECISIONS_MAX,UNDO_OTP_LOGINS,UNDO_OTP_NAME,decisionSubject,undoOtpText} from '../../shared/site-sheet-saved.mjs';
import {sheetTabName} from '../../shared/site-sheet-days.mjs';

export const SITE_SHEET_CHECKS_SCHEMA=`
 CREATE TABLE IF NOT EXISTS mis_site_sheet_checks(id BIGSERIAL PRIMARY KEY,site_key TEXT NOT NULL,site TEXT NOT NULL,log_book TEXT NOT NULL,
  from_date DATE NOT NULL,to_date DATE NOT NULL,file_name TEXT NOT NULL DEFAULT '',sheet JSONB NOT NULL,counts JSONB NOT NULL DEFAULT '{}'::jsonb,
  sorted JSONB NOT NULL DEFAULT '{}'::jsonb,created_by TEXT NOT NULL,created_name TEXT NOT NULL DEFAULT '',created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  checked_by TEXT NOT NULL DEFAULT '',checked_name TEXT NOT NULL DEFAULT '',checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_by TEXT,deleted_name TEXT,deleted_at TIMESTAMPTZ,delete_reason TEXT);
 ALTER TABLE mis_site_sheet_checks ADD COLUMN IF NOT EXISTS decisions JSONB NOT NULL DEFAULT '{}'::jsonb;
 CREATE TABLE IF NOT EXISTS mis_site_sheet_undo_otps(id UUID PRIMARY KEY,check_id BIGINT NOT NULL,site TEXT NOT NULL,line TEXT NOT NULL,decision JSONB NOT NULL,reason TEXT NOT NULL DEFAULT '',
  requested_by TEXT NOT NULL,requested_name TEXT,sent_to TEXT[] NOT NULL,channels TEXT[] NOT NULL DEFAULT '{}',otp_hash TEXT NOT NULL,expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'sent',requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),used_at TIMESTAMPTZ,used_by TEXT);
 CREATE INDEX IF NOT EXISTS mis_site_sheet_undo_otps_check ON mis_site_sheet_undo_otps(check_id,requested_at DESC);
 ALTER TABLE mis_site_sheet_checks ADD COLUMN IF NOT EXISTS delete_otp TEXT;
 CREATE TABLE IF NOT EXISTS mis_site_sheet_check_deletes(id UUID PRIMARY KEY,check_ids BIGINT[] NOT NULL,sites TEXT[] NOT NULL,labels JSONB NOT NULL DEFAULT '[]'::jsonb,reason TEXT NOT NULL,
  requested_by TEXT NOT NULL,requested_name TEXT NOT NULL DEFAULT '',sent_to TEXT[] NOT NULL DEFAULT '{}',channels TEXT[] NOT NULL DEFAULT '{}',otp_hash TEXT NOT NULL,expires_at TIMESTAMPTZ NOT NULL,
  requested_at TIMESTAMPTZ NOT NULL,status TEXT NOT NULL DEFAULT 'sent',attempts INT NOT NULL DEFAULT 0,used_at TIMESTAMPTZ,used_by TEXT);
 CREATE INDEX IF NOT EXISTS mis_site_sheet_checks_live ON mis_site_sheet_checks(site_key,created_at DESC) WHERE deleted_at IS NULL;`;

const SITES=REGION_DATA.flatMap(region=>region.sites);
const LIST_MAX=500,DATES_MAX=62,MARK_MAX=8;
const fail=(status,message)=>Object.assign(new Error(message),{status});
const lower=value=>String(value||'').trim().toLowerCase();
const clean=(value,max)=>String(value??'').replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
const knownSite=value=>SITES.find(name=>canonicalSiteName(name)===canonicalSiteName(value))||'';
const ISO=/^\d{4}-\d{2}-\d{2}$/;
const validDate=d=>ISO.test(String(d))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
const dateList=(list,label)=>{
 if(!Array.isArray(list)||list.length>DATES_MAX||!list.every(validDate))throw fail(400,'The '+label+' of this sheet could not be read. Choose the Excel file again.');
 return list;
};

// The sheet as it is stored: only what the comparison reads. Anything else the browser sends is dropped.
export function storedSheet(sheet){
 if(!sheet||typeof sheet!=='object'||!Array.isArray(sheet.people)||!sheet.people.length)throw fail(400,'This check has no employee line to save.');
 if(sheet.people.length>SHEET_MAX_PEOPLE)throw fail(400,`Save up to ${SHEET_MAX_PEOPLE} employees in one check.`);
 const dates=dateList(sheet.dates,'dates');
 if(!dates.length)throw fail(400,'This sheet has no date to save.');
 const people=sheet.people.map(person=>{
  const id=clean(person?.id,40),marks=Array.isArray(person?.marks)?person.marks:[];
  if(!id||marks.length!==dates.length)throw fail(400,'A line of this sheet could not be read. Choose the Excel file again.');
  return {row:Number.isInteger(person.row)&&person.row>0?person.row:0,sr:clean(person.sr,12),id,number:employeeNumber(id),name:clean(person.name,120),designation:clean(person.designation,80),marks:marks.map(mark=>clean(mark,MARK_MAX))};
 });
 const noId=(Array.isArray(sheet.noId)?sheet.noId:[]).slice(0,200).map(line=>({row:Number.isInteger(line?.row)?line.row:0,name:clean(line?.name,120)}));
 return {sheetName:clean(sheet.sheetName,60),headerRow:Number.isInteger(sheet.headerRow)?sheet.headerRow:0,dates,filledDates:dateList(sheet.filledDates||[],'marked dates').filter(d=>dates.includes(d)),
  missingDates:dateList(sheet.missingDates||[],'missing dates'),people,noId};
}
// The counts of a comparison, for the list: whole numbers of the known names only.
export function storedCounts(counts){
 const out={};
 for(const key of SAVED_COUNTS){const n=Number(counts?.[key]);out[key]=Number.isInteger(n)&&n>=0&&n<1e8?n:0;}
 return out;
}

const LIST_COLUMNS=`id,site,site_key,log_book,from_date::text AS "from",to_date::text AS "to",file_name,jsonb_array_length(sheet->'people') AS people,counts,
 (SELECT count(*) FROM jsonb_object_keys(sorted))::int AS sorted_count,created_by,created_name,created_at,checked_name,checked_at,deleted_name,deleted_at,delete_reason,delete_otp`;
const listOut=(row,session)=>({id:String(row.id),site:row.site,logBook:row.log_book,from:row.from,to:row.to,fileName:row.file_name,people:Number(row.people)||0,counts:row.counts||{},
 sorted:Number(row.sorted_count)||0,by:row.created_name||row.created_by,at:row.created_at,checkedBy:row.checked_name||'',checkedAt:row.checked_at,
 deleted:row.deleted_at?{by:row.deleted_name||'',at:row.deleted_at,reason:row.delete_reason||'',otpFrom:row.delete_otp||''}:null,
 canDelete:!row.deleted_at});
// Mohit Chadda and Manish Chadda delete from their own login; everyone else needs the OTP of Mohit Chadda.
export const deletesWithoutOtp=session=>DELETE_OWN_LOGINS.includes(lower(session?.login||session?.name));

// deliverOtp({logins,message,otp,eventKey}) → {sentTo,channels,failures}: Telegram, WhatsApp when Telegram is not connected.
export function createSiteSheetChecks({pool,deliverOtp=null,now=()=>Date.now()}){
 let schema=null;
 const ensure=()=>schema??=pool.query(SITE_SHEET_CHECKS_SCHEMA).catch(error=>{schema=null;throw error;});
 const iso=()=>new Date(now()).toISOString();
 const who=session=>({login:lower(session?.login||session?.name),name:clean(session?.name||session?.login,80)});
 // The row of a saved check this login may open; a deleted one only when asked for.
 const held=async(id,scope,{deleted=false}={})=>{
  if(!/^\d{1,15}$/.test(String(id)))throw fail(404,'This saved check was not found.');
  await ensure();
  const {rows}=await pool.query(`SELECT ${LIST_COLUMNS},sheet,sorted,decisions FROM mis_site_sheet_checks WHERE id=$1`,[String(id)]);
  const row=rows[0];
  if(!row||!siteAllowed(scope,row.site))throw fail(404,'This saved check was not found.');
  if(row.deleted_at&&!deleted)throw fail(409,'This saved check was deleted'+(row.deleted_name?' by '+row.deleted_name:'')+'.');
  return row;
 };
 // Marks the checks deleted (kept, never erased). One already deleted meanwhile is left as it was.
 const erase=async(ids,{by,why,otpFrom},session)=>{
  const {rows}=await pool.query(`UPDATE mis_site_sheet_checks SET deleted_by=$2,deleted_name=$3,deleted_at=$4,delete_reason=$5,delete_otp=$6 WHERE id=ANY($1::bigint[]) AND deleted_at IS NULL RETURNING ${LIST_COLUMNS}`,[ids,by.login,by.name,iso(),why,otpFrom]);
  if(!rows.length)throw fail(409,ids.length===1?'This saved check was already deleted.':'These saved checks were already deleted.');
  return rows.map(row=>listOut(row,session));
 };
 return {
  ensure,
  async list({scope,session,deleted=false}){
   await ensure();
   const {rows}=await pool.query(`SELECT ${LIST_COLUMNS} FROM mis_site_sheet_checks ${deleted?'':'WHERE deleted_at IS NULL'} ORDER BY created_at DESC,id DESC LIMIT ${LIST_MAX}`);
   return rows.filter(row=>siteAllowed(scope,row.site)).map(row=>listOut(row,session));
  },
  async save({scope,session,body}){
   const site=knownSite(clean(body?.site,80));
   if(!site)throw fail(400,'Select the site of this check.');
   if(!siteAllowed(scope,site))throw fail(403,'This location is not assigned to your login.');
   const logBook=SAVED_BOOKS.includes(body?.logBook)?body.logBook:'';
   if(!logBook)throw fail(400,'Choose the log book of this sheet.');
   const {from,to}=body||{};
   if(!validDate(from)||!validDate(to)||to<from)throw fail(400,'Select a valid From and To date.');
   const sheet=storedSheet(body.sheet),by=who(session);
   if(!by.login)throw fail(401,'Sign in again to save this check.');
   await ensure();
   const {rows}=await pool.query(`INSERT INTO mis_site_sheet_checks(site_key,site,log_book,from_date,to_date,file_name,sheet,counts,created_by,created_name,created_at,checked_by,checked_name,checked_at)
    VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10,$11,$9,$10,$11) RETURNING ${LIST_COLUMNS}`,
    [canonicalSiteName(site),site,logBook,from,to,clean(body.fileName,160),JSON.stringify(sheet),JSON.stringify(storedCounts(body.counts)),by.login,by.name,iso()]);
   return listOut(rows[0],session);
  },
  async open({scope,session,id}){
   const row=await held(id,scope);
   return {...listOut(row,session),sheet:row.sheet,sortedLines:row.sorted||{},decisions:row.decisions||{}};
  },
  async checked({scope,session,id,counts}){
   const row=await held(id,scope),by=who(session);
   const {rows}=await pool.query(`UPDATE mis_site_sheet_checks SET counts=$2::jsonb,checked_by=$3,checked_name=$4,checked_at=$5 WHERE id=$1 AND deleted_at IS NULL RETURNING ${LIST_COLUMNS}`,
    [String(row.id),JSON.stringify(storedCounts(counts)),by.login,by.name,iso()]);
   if(!rows[0])throw fail(409,'This saved check was deleted.');
   return listOut(rows[0],session);
  },
  // One mismatch line (shared/site-sheet-saved.mjs lineSortKey) is ticked "sorted" with a remark, or the tick is taken off.
  async sort({scope,session,id,key,sorted,remark}){
   const row=await held(id,scope),by=who(session),line=String(key??'');
   if(!SORTED_KEY.test(line))throw fail(400,'This line could not be ticked. Open the saved check again.');
   if(sorted){
    if(!row.sorted?.[line]&&Object.keys(row.sorted||{}).length>=SORTED_MAX)throw fail(400,`Up to ${SORTED_MAX} lines of one check can be ticked.`);
    const tick={by:by.name||by.login,login:by.login,at:iso(),remark:clean(remark,200)};
    const {rows}=await pool.query(`UPDATE mis_site_sheet_checks SET sorted=sorted||jsonb_build_object($2::text,$3::jsonb) WHERE id=$1 AND deleted_at IS NULL RETURNING sorted`,[String(row.id),line,JSON.stringify(tick)]);
    if(!rows[0])throw fail(409,'This saved check was deleted.');
    return {site:row.site,sortedLines:rows[0].sorted,tick};
   }
   const {rows}=await pool.query('UPDATE mis_site_sheet_checks SET sorted=sorted-$2::text WHERE id=$1 AND deleted_at IS NULL RETURNING sorted',[String(row.id),line]);
   if(!rows[0])throw fail(409,'This saved check was deleted.');
   return {site:row.site,sortedLines:rows[0].sorted,tick:null};
  },
  // One problem (a trip card that needs attention, or an other correction: shared/site-sheet-saved.mjs DECISION_KEY) is
  // passed or rejected with a description. counts: the counts with this decision, for the list.
  // Owner, 6 Dec 2026 ("make sure undo is done with otp to mohit chadda id"): a decision is never taken off here, and a
  // decided problem is not decided again here (Passed to Rejected would be an undo with no OTP): undoRequest / undoVerify.
  async decide({scope,session,id,key,decision,remark,counts}){
   const row=await held(id,scope),by=who(session),line=String(key??''),fresh=counts&&typeof counts==='object'?JSON.stringify(storedCounts(counts)):null;
   if(!DECISION_KEY.test(line))throw fail(400,'This problem could not be decided. Open the saved check again.');
   if(!DECISIONS.includes(decision))throw fail(400,decision?'Choose Pass or Reject.':`A decision is undone only with the OTP of ${UNDO_OTP_NAME}. Press Undo.`);
   const before=row.decisions?.[line];
   if(before)throw fail(409,`This problem is already ${before.decision==='pass'?'passed':'rejected'}${before.by?' by '+before.by:''}. Undo it first, with the OTP of ${UNDO_OTP_NAME}.`);
   const why=clean(remark,300);
   if(why.replace(/[^\p{L}]/gu,'').length<DECISION_REMARK_MIN)throw fail(400,`Write the description (at least ${DECISION_REMARK_MIN} letters).`);
   if(Object.keys(row.decisions||{}).length>=DECISIONS_MAX)throw fail(400,`Up to ${DECISIONS_MAX} problems of one check can be decided.`);
   const entry={decision,by:by.name||by.login,login:by.login,at:iso(),remark:why};
   // NOT (decisions ? line): two people deciding the same problem at the same moment, the second is refused, not overwritten.
   const {rows}=await pool.query(`UPDATE mis_site_sheet_checks SET decisions=decisions||jsonb_build_object($2::text,$3::jsonb),counts=COALESCE($4::jsonb,counts) WHERE id=$1 AND deleted_at IS NULL AND NOT jsonb_exists(decisions,$2::text) RETURNING decisions`,[String(row.id),line,JSON.stringify(entry),fresh]);
   if(!rows[0])throw fail(409,'This problem was decided just now, or the saved check was deleted. Read the screen again.');
   return {site:row.site,decisions:rows[0].decisions,held:entry};
  },
  // Undo, step 1: one OTP goes to Mohit Chadda alone (owner, 6 Dec 2026: "Mohit Chadda alone"; UNDO_OTP_LOGINS). Its
  // other controls are the critical OTP's (shared/roster-correction.mjs): 60
  // minutes, single use, five wrong attempts, one request a minute for a problem). Only its hash is kept. Nothing changes.
  async undoRequest({scope,session,id,key,about,reason}){
   const row=await held(id,scope),by=who(session),line=String(key??'');
   if(!by.login)throw fail(401,'Sign in again.');
   if(!DECISION_KEY.test(line))throw fail(400,'This problem could not be found. Open the saved check again.');
   const decision=row.decisions?.[line];
   if(!decision)throw fail(409,'This problem has no decision to undo. Read the screen again.');
   if(!deliverOtp)throw fail(503,'OTP delivery is not set up on this server.');
   const waiting=(await pool.query(`SELECT id,requested_at FROM mis_site_sheet_undo_otps WHERE check_id=$1 AND line=$2 AND requested_by=$3 AND status='sent' ORDER BY requested_at DESC LIMIT 1`,[String(row.id),line,by.login])).rows[0];
   if(waiting&&resendTooSoon(waiting.requested_at,{now:now()}))throw fail(429,`An OTP was sent to ${UNDO_OTP_NAME} less than a minute ago. Wait before asking again.`);
   const request=randomUUID(),otp=generateOtp(),why=clean(reason,300),requestedName=by.name||by.login;
   const message=undoOtpText({site:row.site,book:sheetTabName(row.log_book),period:dmy(row.from)+' to '+dmy(row.to),checkId:String(row.id),subject:decisionSubject(line,row.sheet),about:clean(about,160),decision,requestedBy:requestedName,reason:why,otp,minutes:CORRECTION_OTP_MINUTES});
   const delivery=await deliverOtp({logins:[...UNDO_OTP_LOGINS],message,otp,eventKey:'site-sheet-undo-otp:'+request});
   if(!delivery?.sentTo?.length)throw fail(409,(UNDO_OTP_NAME+' has no Telegram or mobile registered. '+(delivery?.failures||[]).join(' ')).trim());
   // A new OTP for a problem ends the OTP asked for it before.
   await pool.query("UPDATE mis_site_sheet_undo_otps SET status='cancelled' WHERE check_id=$1 AND line=$2 AND status='sent'",[String(row.id),line]);
   const expires=correctionExpiresAt(now());
   await pool.query(`INSERT INTO mis_site_sheet_undo_otps(id,check_id,site,line,decision,reason,requested_by,requested_name,sent_to,channels,otp_hash,expires_at,requested_at) VALUES($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [request,String(row.id),row.site,line,JSON.stringify(decision),why,by.login,requestedName,delivery.sentTo,delivery.channels||[],hashOtp(request,otp),expires,iso()]);
   return {id:request,site:row.site,line,decision,reason:why,sentTo:otpPeopleNames(delivery.sentTo)||UNDO_OTP_NAME,expiresAt:expires,minutes:CORRECTION_OTP_MINUTES};
  },
  // Undo, step 2: the OTP takes the decision off, so the problem is undecided (left) again. The OTP is used and the
  // decision removed in ONE statement; it undoes only the decision it was asked for (same decision, same time).
  // Entered by the person who asked for it or by Mohit Chadda, whom it was sent to.
  async undoVerify({scope,session,id,request,otp,counts}){
   const row=await held(id,scope),by=who(session),fresh=counts&&typeof counts==='object'?JSON.stringify(storedCounts(counts)):null;
   if(!/^[0-9a-f-]{36}$/i.test(String(request||'')))throw fail(400,'Invalid OTP reference.');
   const asked=(await pool.query('SELECT * FROM mis_site_sheet_undo_otps WHERE id=$1 AND check_id=$2',[String(request),String(row.id)])).rows[0];
   if(asked&&by.login!==asked.requested_by&&!(asked.sent_to||[]).includes(by.login))throw fail(403,`Only the person who asked, or ${UNDO_OTP_NAME}, can enter this OTP.`);
   const check=checkOtpAttempt(asked,otp,{now:now()});
   if(!check.ok){
    if(asked&&check.status!=='missing'&&(check.status!==asked.status||(check.attempts??asked.attempts)!==asked.attempts))
     await pool.query("UPDATE mis_site_sheet_undo_otps SET status=$2,attempts=$3 WHERE id=$1 AND status='sent' AND attempts=$4",[asked.id,check.status,check.attempts??asked.attempts,asked.attempts]);
    throw fail(check.status==='missing'?404:400,check.message);
   }
   const {rows}=await pool.query(`WITH otp AS (UPDATE mis_site_sheet_undo_otps SET status='used',used_at=$2,used_by=$3 WHERE id=$1 AND status='sent' AND attempts=$4 RETURNING check_id,line,decision)
    UPDATE mis_site_sheet_checks c SET decisions=c.decisions-otp.line,counts=COALESCE($5::jsonb,c.counts) FROM otp
    WHERE c.id=otp.check_id AND c.deleted_at IS NULL AND c.decisions->otp.line->>'at'=otp.decision->>'at' AND c.decisions->otp.line->>'decision'=otp.decision->>'decision' RETURNING c.decisions`,
    [asked.id,iso(),by.login,Number(asked.attempts)||0,fresh]);
   if(!rows[0])throw fail(409,'This decision changed since the OTP was asked, or the OTP was used just now. Read the screen again and ask for a new OTP.');
   return {site:row.site,decisions:rows[0].decisions,line:asked.line,undone:asked.decision,reason:asked.reason||'',askedBy:asked.requested_name||asked.requested_by,otpFrom:otpPeopleNames(asked.sent_to)||UNDO_OTP_NAME};
  },
  // Delete asked for the ticked checks. Mohit / Manish Chadda: done at once ({deleted}). Anyone else: one OTP is sent
  // to Mohit Chadda alone for all of the checks ({request}); nothing is deleted until it is entered (removeVerify).
  async removeAsk({scope,session,ids,reason}){
   const by=who(session),why=clean(reason,300),list=[...new Set((Array.isArray(ids)?ids:[]).map(String))];
   if(!by.login)throw fail(401,'Sign in again.');
   if(!list.length)throw fail(400,'Tick at least one saved check.');
   if(list.length>DELETE_MAX)throw fail(400,`Up to ${DELETE_MAX} saved checks are deleted with one OTP. Tick fewer.`);
   if(why.replace(/[^\p{L}]/gu,'').length<DELETE_REASON_MIN)throw fail(400,`Write why ${list.length===1?'this check is':'these checks are'} deleted (at least ${DELETE_REASON_MIN} letters).`);
   const rows=[];
   for(const id of list)rows.push(await held(id,scope));
   if(deletesWithoutOtp(session))return {deleted:await erase(rows.map(row=>String(row.id)),{by,why,otpFrom:null},session)};
   if(!deliverOtp)throw fail(503,'OTP delivery is not set up on this server.');
   const waiting=(await pool.query(`SELECT id,requested_at FROM mis_site_sheet_check_deletes WHERE requested_by=$1 AND status='sent' ORDER BY requested_at DESC LIMIT 1`,[by.login])).rows[0];
   if(waiting&&resendTooSoon(waiting.requested_at,{now:now()}))throw fail(429,`An OTP was sent to ${DELETE_OTP_NAME} less than a minute ago. Wait before asking again.`);
   const id=randomUUID(),otp=generateOtp(),labels=rows.map(row=>`${row.site} · ${row.log_book} · ${dmy(row.from)} to ${dmy(row.to)} · saved by ${row.created_name||row.created_by}`);
   const delivery=await deliverOtp({logins:[...DELETE_OTP_LOGINS],message:deleteOtpText({requestedBy:by.name||by.login,reason:why,otp,labels,minutes:CORRECTION_OTP_MINUTES}),otp,eventKey:'site-sheet-check-delete-otp:'+id});
   if(!delivery?.sentTo?.length)throw fail(409,(DELETE_OTP_NAME+' has no Telegram or mobile registered. '+(delivery?.failures||[]).join(' ')).trim());
   if(waiting)await pool.query("UPDATE mis_site_sheet_check_deletes SET status='cancelled' WHERE id=$1 AND status='sent'",[waiting.id]);
   const expires=correctionExpiresAt(now());
   await pool.query(`INSERT INTO mis_site_sheet_check_deletes(id,check_ids,sites,labels,reason,requested_by,requested_name,sent_to,channels,otp_hash,expires_at,requested_at) VALUES($1,$2::bigint[],$3,$4::jsonb,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [id,rows.map(row=>String(row.id)),[...new Set(rows.map(row=>row.site))],JSON.stringify(labels),why,by.login,by.name,delivery.sentTo,delivery.channels||[],hashOtp(id,otp),expires,iso()]);
   return {request:{id,checks:rows.length,sentTo:otpPeopleNames(delivery.sentTo)||DELETE_OTP_NAME,expiresAt:expires,minutes:CORRECTION_OTP_MINUTES}};
  },
  // The OTP of Mohit Chadda is entered: every check of the request still there is deleted, under the name of
  // the login that asked. A wrong OTP is counted; five end the request.
  async removeVerify({scope,session,id,otp}){
   if(!/^[0-9a-f-]{36}$/i.test(String(id||'')))throw fail(400,'Invalid OTP reference.');
   await ensure();
   const row=(await pool.query('SELECT * FROM mis_site_sheet_check_deletes WHERE id=$1',[id])).rows[0];
   if(row&&!row.sites.every(site=>siteAllowed(scope,site)))throw fail(403,'This site is outside your assigned access.');
   const check=checkOtpAttempt(row,otp,{now:now()});
   if(!check.ok){
    if(row&&check.status!=='missing'&&(check.status!==row.status||(check.attempts??row.attempts)!==row.attempts))await pool.query("UPDATE mis_site_sheet_check_deletes SET status=$2,attempts=$3 WHERE id=$1 AND status='sent'",[row.id,check.status,check.attempts??row.attempts]);
    throw fail(check.status==='missing'?404:400,check.message);
   }
   // Single use: only the request that is still 'sent' goes on (two entries at the same moment: one deletes).
   const used=await pool.query("UPDATE mis_site_sheet_check_deletes SET status='used',used_at=$2,used_by=$3 WHERE id=$1 AND status='sent' RETURNING id",[row.id,iso(),who(session).login]);
   if(!used.rowCount)throw fail(400,'This OTP was already used.');
   const otpFrom=otpPeopleNames(row.sent_to)||DELETE_OTP_NAME;
   return {deleted:await erase(row.check_ids.map(String),{by:{login:row.requested_by,name:row.requested_name||row.requested_by},why:row.reason,otpFrom},session),otpFrom,reason:row.reason};
  },
 };
}

export function registerSiteSheetChecks(app,{pool,protect,now,deliverOtp=null}){
 const checks=createSiteSheetChecks({pool,now,deliverOtp});
 const base='/api/reports/manpower/site-sheet-checks';
 const audit=(req,action,saved,details={})=>{req.audit={eventType:'Master data',module:'Site Sheet vs Trip Card',action,targetType:'Saved check',targetReference:`${saved.site} ${saved.logBook||''} ${saved.from||''} to ${saved.to||''} #${saved.id}`.replace(/\s+/g,' '),details};};
 const route=handler=>async(req,res,next)=>{
  try{res.set('Cache-Control','private, no-store').json(await handler(req));}
  catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error);}
 };
 const at=req=>({scope:req.logBookScope,session:req.session,id:req.params?.id});
 app.get(base,...protect,route(async req=>({otp:!deletesWithoutOtp(req.session),otpFrom:DELETE_OTP_NAME,max:DELETE_MAX,checks:await checks.list({...at(req),deleted:req.query?.deleted==='1'})})));
 // Delete: before the /:id routes, so "delete" is never read as an id.
 const many=list=>({site:[...new Set(list.map(c=>c.site))].join(', '),id:list.map(c=>c.id).join(', #')});
 app.post(base+'/delete',...protect,route(async req=>{
  const done=await checks.removeAsk({...at(req),ids:req.body?.ids,reason:req.body?.reason});
  if(done.deleted)audit(req,'Delete saved checks',many(done.deleted),{reason:clean(req.body?.reason,300),checks:done.deleted.length,ranBy:[...new Set(done.deleted.map(c=>c.by))],otp:'own login'});
  else audit(req,'Ask the OTP to delete saved checks',{site:'',id:(req.body?.ids||[]).map(String).join(', #')},{reason:clean(req.body?.reason,300),checks:done.request.checks,sentTo:done.request.sentTo});
  return done;
 }));
 app.post(base+'/delete/verify',...protect,route(async req=>{
  const done=await checks.removeVerify({...at(req),id:req.body?.id,otp:req.body?.otp});
  audit(req,'Delete saved checks',many(done.deleted),{reason:done.reason,checks:done.deleted.length,ranBy:[...new Set(done.deleted.map(c=>c.by))],otp:done.otpFrom});
  return {deleted:done.deleted,otpFrom:done.otpFrom};
 }));
 app.post(base,...protect,route(async req=>{const saved=await checks.save({...at(req),body:req.body});audit(req,'Save a check',saved,{file:saved.fileName,people:saved.people,counts:saved.counts});return {check:saved};}));
 app.get(base+'/:id',...protect,route(async req=>({check:await checks.open(at(req))})));
 app.post(base+'/:id/checked',...protect,route(async req=>({check:await checks.checked({...at(req),counts:req.body?.counts})})));
 app.post(base+'/:id/sorted',...protect,route(async req=>{
  const done=await checks.sort({...at(req),key:req.body?.key,sorted:req.body?.sorted!==false,remark:req.body?.remark});
  audit(req,done.tick?'Tick a mismatch as sorted':'Take the sorted tick off a mismatch',{site:done.site,id:req.params.id},{line:String(req.body?.key),remark:done.tick?.remark||''});
  return {sortedLines:done.sortedLines};
 }));
 app.post(base+'/:id/decided',...protect,route(async req=>{
  const done=await checks.decide({...at(req),key:req.body?.key,decision:req.body?.decision||'',remark:req.body?.remark,counts:req.body?.counts});
  audit(req,done.held.decision==='pass'?'Pass a problem':'Reject a problem',{site:done.site,id:req.params.id},{line:String(req.body?.key),remark:done.held.remark||''});
  return {decisions:done.decisions};
 }));
 // Undo is an approval: the OTP of Mohit Chadda. The audit lines say what was undone, whose it was and why.
 const approval=(req,action,done,details)=>{audit(req,action,{site:done.site,id:req.params.id},details);req.audit.eventType='Approval';};
 app.post(base+'/:id/undo/request',...protect,route(async req=>{
  const asked=await checks.undoRequest({...at(req),key:req.body?.key,about:req.body?.about,reason:req.body?.reason});
  approval(req,'Ask the Director OTP to undo a decision',asked,{request:asked.id,line:asked.line,undo:asked.decision.decision,decidedBy:asked.decision.by||'',description:asked.decision.remark||'',reason:asked.reason,sentTo:asked.sentTo});
  return {request:{id:asked.id,sentTo:asked.sentTo,expiresAt:asked.expiresAt,minutes:asked.minutes}};
 }));
 app.post(base+'/:id/undo/verify',...protect,route(async req=>{
  const done=await checks.undoVerify({...at(req),request:req.body?.request,otp:req.body?.otp,counts:req.body?.counts});
  approval(req,'Undo the decision of a problem with the Director OTP',done,{request:String(req.body?.request),line:done.line,undone:done.undone.decision,decidedBy:done.undone.by||'',description:done.undone.remark||'',reason:done.reason,askedBy:done.askedBy,otpFrom:done.otpFrom});
  return {decisions:done.decisions,otpFrom:done.otpFrom};
 }));
 return checks;
}
