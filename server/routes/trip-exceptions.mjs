import {TRIP_CLOSE_FROM} from '../../shared/batch-trip-exceptions.mjs';
// Trip Timing exception time: breakfast sets and day sheets of stops, approved by OTP (spec 2026-12-03, 5.2, 5.3, 5.8).
//   GET  /api/log-books/trip-exceptions/site?site=&date=   the site's breakfast versions, the date's day sheet, a waiting request, windows, history
//   POST /api/log-books/trip-exceptions                    send a request: one OTP per approver (Dhruv, Mohit), Telegram only
//   POST /api/log-books/trip-exceptions/:id/verify         the code an approver read out; either approver's code approves
// approvedExceptionRules() is the one read the Trip Timing report uses. An OTP code is never stored (hash only), never
// answered and never audited. Expired is written lazily: a waiting row past its time is stored as expired when a read or a
// verify meets it.
import {randomUUID} from 'node:crypto';
import {generateOtp,hashOtp,otpMatches,otpExpiresAt,checkOtpAttempt,resendTooSoon,validOtpInput,OTP_TTL_MINUTES} from '../../shared/otp-approval.mjs';
import {requireLogBookSite,siteAllowed} from '../../shared/log-book-access.mjs';
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {displaySiteName,displaySiteSelection} from '../../shared/region-scope.mjs';
import {systemBookDate} from '../../shared/trip-card-rules.mjs';
import {automationOnForEventKey} from '../services/automation-switches.mjs';
import {TRIP_EXCEPTION_APPROVERS,TRIP_EXCEPTION_EVENT,HISTORY_DAYS,shiftWindowFor,cleanItems,requestProblem,rulesFromApproved,exceptionOtpMessage} from '../../shared/trip-exception-rules.mjs';

export const TRIP_EXCEPTION_SCHEMA=`CREATE TABLE IF NOT EXISTS mis_trip_exception_requests(id UUID PRIMARY KEY,kind TEXT NOT NULL CHECK (kind IN ('breakfast','day')),
 site TEXT NOT NULL,site_label TEXT NOT NULL,book_date DATE,effective_from DATE,items JSONB NOT NULL,replaces UUID,requested_by TEXT NOT NULL,requested_name TEXT,
 sent_to TEXT[] NOT NULL DEFAULT '{}',channels TEXT[] NOT NULL DEFAULT '{}',otp_hashes JSONB NOT NULL,expires_at TIMESTAMPTZ NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,
 status TEXT NOT NULL DEFAULT 'sent',requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),verified_at TIMESTAMPTZ,verified_by TEXT);
 CREATE INDEX IF NOT EXISTS mis_trip_exception_requests_day ON mis_trip_exception_requests(site,kind,book_date,status);
 CREATE INDEX IF NOT EXISTS mis_trip_exception_requests_from ON mis_trip_exception_requests(site,kind,effective_from,status);
 CREATE TABLE IF NOT EXISTS mis_batch_trip_decisions(batch_id UUID NOT NULL,revision INTEGER NOT NULL,site TEXT NOT NULL,book_date DATE NOT NULL,shift TEXT NOT NULL,actor TEXT NOT NULL,decided_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),review JSONB NOT NULL,rule JSONB NOT NULL,PRIMARY KEY(batch_id,revision));
 CREATE INDEX IF NOT EXISTS mis_batch_trip_dates ON mis_batch_trip_decisions(book_date,site);`;

const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status});};
const clean=(value,max=500)=>String(value??'').trim().slice(0,max);
const DATE_RE=/^\d{4}-\d{2}-\d{2}$/;
const SHIFT_CODES=['I','II','III'];
const shortName=login=>{const found=TRIP_EXCEPTION_APPROVERS.find(a=>a.login===login);return found?found.name.split(/\s+/)[0]:String(login||'');};
// Audit Trail rows read changedFields: who approved, what, where, when, how many (spec 5.8). Never a code.
const auditFields=({kind,siteLabel,date,count,approver='',sentTo=''})=>[
 {field:'Kind',before:'',after:kind==='breakfast'?'Breakfast set':'Day sheet'},
 {field:'Site',before:'',after:siteLabel},
 {field:kind==='breakfast'?'From date':'Date',before:'',after:date},
 {field:'Stops',before:'',after:String(count)},
 ...(approver?[{field:'Approved by',before:'',after:approver}]:[]),
 ...(sentTo?[{field:'Sent to',before:'',after:sentTo}]:[])
];
const logDeliveryFailure=(login,error)=>console.warn(`Trip exception OTP could not be delivered to ${login}: ${String(error?.message||error||'unknown error').slice(0,200)}`);
// The column that identifies one request "slot": a day sheet by its date, a breakfast set by its from date.
const keyColumn=kind=>kind==='breakfast'?'effective_from':'book_date';
// The slot one send / approval serialises on: a day sheet by site and date, a site's breakfast by site alone.
const slotLockKey=(site,kind,date)=>kind==='breakfast'?`trip-exception|${site}|breakfast`:`trip-exception|${site}|day|${date}`;

// One schema create per database object, so the report read can use the table before any route has run.
const schemaReady=new WeakMap();
export const ensureTripSchema=db=>{
 // One statement per query: the report may hand in a bare PGlite or pg client, neither takes several in one prepared query.
 if(!schemaReady.has(db))schemaReady.set(db,(async()=>{for(const statement of TRIP_EXCEPTION_SCHEMA.split(';').map(part=>part.trim()).filter(Boolean))await db.query(statement);})().catch(error=>{schemaReady.delete(db);throw error;}));
 return schemaReady.get(db);
};

// Approved exception rules for the report: day sheets dated from..to, and every approved breakfast version in force on
// any date up to `to`, kept only for sites the login's scope allows ({sites:null} = all).
export async function approvedExceptionRules(db,{from,to,scope}={}){
 await ensureTripSchema(db);
 const rules=await siteExceptionRules(db,{from,to,scope});
 if(to<TRIP_CLOSE_FROM)return rules;
 const saved=await db.query(`SELECT d.site,d.rule FROM mis_batch_trip_decisions d JOIN mis_vlb_batches b ON b.id=d.batch_id AND b.closure_revision=d.revision WHERE d.book_date BETWEEN $1::date AND $2::date AND b.closed_at IS NOT NULL AND b.archived_at IS NULL AND b.deleted_at IS NULL`,[from,to]);
 for(const row of saved.rows)if(siteAllowed(scope,row.site)&&row.rule.matches.length)rules.push(row.rule);
 return rules;
}

export async function siteExceptionRules(db,{from,to,scope}){
 const days=(await db.query(`SELECT site,book_date::text AS date,items,verified_by,verified_at FROM mis_trip_exception_requests
  WHERE kind='day' AND status='approved' AND book_date>=$1::date AND book_date<=$2::date`,[from,to])).rows;
 const breakfasts=(await db.query(`SELECT site,effective_from::text AS effective_from,items,verified_by,verified_at FROM mis_trip_exception_requests
  WHERE kind='breakfast' AND status='approved' AND effective_from<=$1::date`,[to])).rows;
 const rules=rulesFromApproved({
  breakfasts:breakfasts.filter(row=>siteAllowed(scope,row.site)).map(row=>({site:row.site,effectiveFrom:row.effective_from,items:row.items,verifiedBy:row.verified_by,verifiedAt:row.verified_at})),
  days:days.filter(row=>siteAllowed(scope,row.site)).map(row=>({site:row.site,date:row.date,items:row.items,verifiedBy:row.verified_by,verifiedAt:row.verified_at}))
 });
 // A breakfast version that ended before the report's first date does not belong in its Step 1 (until is the next version's from date).
 return rules.filter(rule=>!(rule.kind==='breakfast'&&rule.until&&from&&rule.until<=from));
}

export function registerTripExceptions(app,{pool,protect,deliver,switchOn=()=>automationOnForEventKey(TRIP_EXCEPTION_EVENT),now=()=>Date.now(),today=()=>systemBookDate()}){
 const ensure=()=>ensureTripSchema(pool);
 const wrap=fn=>async(req,res,next)=>{try{await ensure();await fn(req,res);}catch(error){next(error);}};
 const shiftRows=async()=>(await pool.query("SELECT record_data FROM master_records WHERE master_name='Shift Master'")).rows.map(row=>row.record_data||{});
 const expireWaiting=(db,where,params)=>db.query(`UPDATE mis_trip_exception_requests SET status='expired' WHERE status='sent' AND expires_at<=$1 AND ${where}`,[new Date(now()).toISOString(),...params]);

 // The page's site picker: the login's own sites by OC name (Region master sites, as the batch picker reads them; an administrator's scope is every site).
 app.get('/api/log-books/trip-exceptions/sites',...protect,wrap(async(req,res)=>{
  const regions=(await pool.query("SELECT record_data FROM master_records WHERE master_name='Region master'")).rows;
  const named=displaySiteSelection(regions.flatMap(row=>displaySiteSelection(row.record_data?.sites)));
  const scoped=Array.isArray(req.logBookScope?.sites)?displaySiteSelection(req.logBookScope.sites.map(displaySiteName)):[];
  const seen=new Set(),sites=[];
  for(const site of [...named,...scoped])if(siteAllowed(req.logBookScope,site)&&!seen.has(canonicalSiteName(site))){seen.add(canonicalSiteName(site));sites.push(site);}
  res.set('Cache-Control','no-store').json({sites:sites.sort()});
 }));

 app.get('/api/log-books/trip-exceptions/site',...protect,wrap(async(req,res)=>{
  const site=clean(req.query.site,200),date=clean(req.query.date,10);
  if(!site)fail('Choose a site.');
  if(!DATE_RE.test(date))fail('Choose a date.');
  requireLogBookSite(req.logBookScope,site);
  const key=canonicalSiteName(site),rows=await shiftRows();
  await expireWaiting(pool,'site=$2',[key]);
  const windows=Object.fromEntries(SHIFT_CODES.map(code=>[code,shiftWindowFor(rows,site,code,date)]));
  const approved=(await pool.query(`SELECT id,kind,book_date::text AS book_date,effective_from::text AS effective_from,items,verified_by,verified_at FROM mis_trip_exception_requests
   WHERE site=$1 AND status='approved' AND (kind='breakfast' OR book_date=$2::date) ORDER BY effective_from DESC NULLS LAST,verified_at DESC`,[key,date])).rows;
  const waiting=(await pool.query(`SELECT id,kind,book_date::text AS book_date,effective_from::text AS effective_from,items,sent_to,expires_at FROM mis_trip_exception_requests
   WHERE site=$1 AND status='sent' ORDER BY requested_at DESC`,[key])).rows;
  const shown=row=>({id:row.id,items:row.items,approverName:shortName(row.verified_by),verifiedBy:row.verified_by,verifiedAt:row.verified_at});
  const versions=approved.filter(row=>row.kind==='breakfast').map(row=>({...shown(row),effectiveFrom:row.effective_from}));
  const sheet=approved.find(row=>row.kind==='day'&&row.book_date===date);
  // A waiting request carries its own content, so Send again re-sends exactly what waits (not whatever the page holds now).
  const waits=row=>row?{id:row.id,sentTo:row.sent_to.map(shortName),expiresAt:row.expires_at,items:row.items,...(row.kind==='breakfast'?{effectiveFrom:row.effective_from}:{})}:null;
  const history=(await pool.query(`SELECT id,kind,book_date::text AS book_date,effective_from::text AS effective_from,items,requested_name,requested_at,status,verified_by,verified_at,replaces
   FROM mis_trip_exception_requests WHERE site=$1 AND requested_at>=$2 ORDER BY requested_at DESC LIMIT 200`,[key,new Date(now()-HISTORY_DAYS*86400000).toISOString()])).rows;
  res.set('Cache-Control','no-store').json({
   site:key,siteLabel:displaySiteName(site),date,windows,
   breakfast:{current:versions.filter(version=>version.effectiveFrom<=date).sort((a,b)=>b.effectiveFrom.localeCompare(a.effectiveFrom))[0]||null,versions,
    waiting:waits(waiting.find(row=>row.kind==='breakfast'))},
   day:{approved:sheet?shown(sheet):null,waiting:waits(waiting.find(row=>row.kind==='day'&&row.book_date===date))},
   history:history.map(row=>({id:row.id,kind:row.kind,date:row.kind==='breakfast'?row.effective_from:row.book_date,items:row.items,status:row.status,requestedName:row.requested_name,
    requestedAt:row.requested_at,approverName:row.verified_by?shortName(row.verified_by):'',verifiedAt:row.verified_at,replaces:row.replaces}))
  });
 }));

 app.post('/api/log-books/trip-exceptions',...protect,wrap(async(req,res)=>{
  if(!await switchOn())fail('Trip exception OTP is switched off in the Automation Centre.',409);
  const body=req.body||{},kind=clean(body.kind,20),site=clean(body.site,200);
  if(kind!=='breakfast'&&kind!=='day')fail('Choose a breakfast set or a day sheet.');
  if(!site)fail('Choose a site.');
  requireLogBookSite(req.logBookScope,site);
  const date=clean(kind==='breakfast'?body.effectiveFrom:body.date,10),column=keyColumn(kind);
  const request={kind,site,items:body.items,...(kind==='breakfast'?{effectiveFrom:date}:{date})};
  const problem=requestProblem(request,{today:today(),shiftRows:await shiftRows()});
  if(problem)fail(problem);
  const items=cleanItems(body.items,kind),key=canonicalSiteName(site),siteLabel=displaySiteName(site);
  const login=clean(req.session?.login||req.session?.name,80).toLowerCase(),name=clean(req.session?.name||login,80);
  // The whole send runs under one advisory lock per slot (a day sheet's site + date; a site's breakfast, whatever its from date,
  // spec 5.3.5), so a double click, a retry or two people cannot both pass the 60 s check or both leave a waiting row.
  const client=await pool.connect();
  try{
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[slotLockKey(key,kind,date)]);
  const slot=kind==='breakfast'?{sql:'',params:[]}:{sql:` AND ${column}=$3::date`,params:[date]};
  const last=(await client.query(`SELECT requested_at FROM mis_trip_exception_requests WHERE site=$1 AND kind=$2${slot.sql} AND requested_by=$${slot.params.length+3} ORDER BY requested_at DESC LIMIT 1`,[key,kind,...slot.params,login])).rows[0];
  if(last&&resendTooSoon(last.requested_at,{now:now()}))fail('Wait a minute before asking again.',429);

  const earlier=(await client.query(`SELECT verified_at,verified_by FROM mis_trip_exception_requests WHERE site=$1 AND kind=$2 AND ${column}=$3::date AND status='approved' ORDER BY verified_at DESC LIMIT 1`,[key,kind,date])).rows[0];
  const breakfastInForce=kind==='day'?(await client.query(`SELECT items FROM mis_trip_exception_requests WHERE site=$1 AND kind='breakfast' AND status='approved' AND effective_from<=$2::date
   ORDER BY effective_from DESC,verified_at DESC LIMIT 1`,[key,date])).rows[0]:null;
  const id=randomUUID();
  const sends=await Promise.all(TRIP_EXCEPTION_APPROVERS.map(async approver=>{
   const otp=generateOtp();
   const message=exceptionOtpMessage({kind,siteLabel,date,effectiveFrom:date,items,breakfastItems:breakfastInForce?.items||[],
    replaces:earlier?{verifiedAt:earlier.verified_at,approverName:shortName(earlier.verified_by)}:null,requestedName:name,requestedLogin:login,otp});
   let delivery=null,failed=false;
   try{delivery=await deliver({logins:[approver.login],message,otp,eventKey:TRIP_EXCEPTION_EVENT+':'+id});}catch(error){failed=true;logDeliveryFailure(approver.login,error);}
   const reached=Boolean(delivery?.sentTo?.includes(approver.login));
   // A sender error is a delivery problem, not an unlinked approver: say which, and log the reason (login and error only, never the message or the code).
   if(!reached&&Array.isArray(delivery?.failures)&&delivery.failures.length){failed=true;for(const text of delivery.failures)console.warn(`Trip exception OTP could not be delivered: ${String(text).slice(0,200)}`);}
   return {approver,hash:hashOtp(id+':'+approver.login,otp),reached,failed:failed&&!reached,channels:delivery?.channels||[]};
  }));
  const reached=sends.filter(send=>send.reached);
  if(!reached.length){
   if(sends.some(send=>send.failed))fail('The OTP could not be sent just now. Try again in a minute.',503);
   fail('The OTP could not reach Dhruv or Mohit: neither has connected Telegram.',409);
  }
  await client.query(`UPDATE mis_trip_exception_requests SET status='cancelled' WHERE site=$1 AND kind=$2${slot.sql} AND status='sent'`,[key,kind,...slot.params]);
  await client.query(`INSERT INTO mis_trip_exception_requests(id,kind,site,site_label,${column},items,requested_by,requested_name,sent_to,channels,otp_hashes,expires_at,requested_at)
   VALUES($1,$2,$3,$4,$5::date,$6::jsonb,$7,$8,$9,$10,$11::jsonb,$12,$13)`,
   [id,kind,key,siteLabel,date,JSON.stringify(items),login,name,reached.map(send=>send.approver.login),[...new Set(reached.flatMap(send=>send.channels))],
    JSON.stringify(Object.fromEntries(reached.map(send=>[send.approver.login,send.hash]))),otpExpiresAt(now()),new Date(now()).toISOString()]);
  await client.query('COMMIT');
  const skipped=sends.find(send=>!send.reached);
  const sentTo=reached.map(send=>shortName(send.approver.login));
  req.audit={eventType:'Approval',module:'Trip exception time',action:kind==='breakfast'?'Send breakfast OTP':'Send day sheet OTP',targetType:'Site day',targetReference:`${siteLabel} ${date}`,
   changedFields:auditFields({kind,siteLabel,date,count:items.length,sentTo:sentTo.join(', ')})};
  const skippedWhy=skipped?(skipped.failed?'could not reach '+shortName(skipped.approver.login)+' just now':shortName(skipped.approver.login)+' has not connected Telegram'):'';
  res.json({id,sentTo,expiresInMinutes:OTP_TTL_MINUTES,note:skipped?`OTP sent to ${sentTo.join(' and ')} only (${skippedWhy})`:''});
  }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}finally{client.release();}
 }));

 app.post('/api/log-books/trip-exceptions/:id/verify',...protect,wrap(async(req,res)=>{
  const id=clean(req.params.id,64);if(!/^[0-9a-f-]{36}$/i.test(id))fail('This approval request is no longer available. Ask for a new OTP.',404);
  const otp=req.body?.otp;
  const client=await pool.connect();
  try{
   await client.query('BEGIN');
   // Same slot lock as the send, taken before the row lock (a send holds the slot lock and then touches waiting rows, so the
   // reverse order could deadlock): two racing approvals of one slot run one after the other and the second sees the first.
   const slot=(await client.query('SELECT site,kind,book_date::text AS book_day FROM mis_trip_exception_requests WHERE id=$1',[id])).rows[0];
   if(slot)await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[slotLockKey(slot.site,slot.kind,slot.book_day)]);
   const row=(await client.query('SELECT *,book_date::text AS book_day,effective_from::text AS from_day FROM mis_trip_exception_requests WHERE id=$1 FOR UPDATE',[id])).rows[0];
   if(row)requireLogBookSite(req.logBookScope,row.site);
   let refusal=null;
   if(!row)refusal={message:checkOtpAttempt(null,otp).message};
   else if(row.status==='approved'||row.status==='replaced')refusal={message:'This OTP was already used.'};
   else if(row.status==='expired'||(row.status==='sent'&&new Date(row.expires_at).getTime()<=now())){
    if(row.status!=='expired')await client.query("UPDATE mis_trip_exception_requests SET status='expired' WHERE id=$1",[id]);
    refusal={message:'This OTP has expired. Request a new OTP.'};
   }
   let matched=null,check=null;
   if(!refusal){
    const hashes=row.otp_hashes||{};
    matched=validOtpInput(otp)?Object.keys(hashes).find(login=>otpMatches(id+':'+login,otp,hashes[login]))||null:null;
    // checkOtpAttempt takes one hash: hand it the matched approver's (or none), so the messages and tries stay the shared ones.
    check=checkOtpAttempt({...row,id:matched?id+':'+matched:row.id,otp_hash:matched?hashes[matched]:''},otp,{now:now()});
    if(!check.ok){
     await client.query('UPDATE mis_trip_exception_requests SET status=$2,attempts=$3 WHERE id=$1',[id,check.status,check.attempts??row.attempts]);
     refusal={message:check.message};
    }
   }
   if(refusal){await client.query('COMMIT');fail(refusal.message);}
   const column=keyColumn(row.kind),at=new Date(now()).toISOString();
   const previous=(await client.query(`UPDATE mis_trip_exception_requests SET status='replaced' WHERE site=$1 AND kind=$2 AND status='approved' AND id<>$3
    AND ${column}=(SELECT ${column} FROM mis_trip_exception_requests WHERE id=$3) RETURNING id`,[row.site,row.kind,id])).rows;
   await client.query("UPDATE mis_trip_exception_requests SET status='approved',verified_at=$2,verified_by=$3,attempts=$4,otp_hashes='{}'::jsonb,replaces=$5 WHERE id=$1",
    [id,at,matched,check.attempts,previous[0]?.id||null]);
   await client.query('COMMIT');
   const approverName=shortName(matched);
   req.audit={eventType:'Approval',module:'Trip exception time',action:row.kind==='breakfast'?'Approve breakfast times':'Approve day sheet',targetType:'Site day',
    targetReference:`${row.site_label} ${row.kind==='breakfast'?row.from_day:row.book_day}`,
    changedFields:auditFields({kind:row.kind,siteLabel:row.site_label,date:row.kind==='breakfast'?row.from_day:row.book_day,count:Array.isArray(row.items)?row.items.length:0,approver:approverName})};
   res.json({approved:{id,approverName,verifiedAt:at}});
  }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}finally{client.release();}
 }));
 return {ensure};
}
