// Leave Master, for other staff (owner, 28 Nov 2026). Rules: shared/leave-master.mjs; screen: src/leave-master.jsx.
//
//  GET    /api/leave-master?month=YYYY-MM     the rules (OB, Coal), each site's work type and the leaves of the month
//  GET    /api/leave-master/people?site=      the other staff of a site, for the form
//  POST   /api/leave-master                   one leave of one person: {site,number,fromDate,toDate,reason}
//  DELETE /api/leave-master/:id               remove a leave, with a reason
//  POST   /api/leave-master/change            ask a Director for the OTP to change a rule ({what:'rule',workType,perYear,maxAtOnce,reason})
//                                             or a site's work type ({what:'site-type',site,workType,reason})
//  POST   /api/leave-master/change/verify     {id,otp}: the change is made
//
// The rule and a site's work type change only with a Director's OTP (owner, 28 Nov 2026: "make this changes with director
// OTP only"): no login, administrator or not, changes them without it.
//
// A leave is only a From and a To date with a reason. Whether each day of it is paid (L) or unpaid (LWP) is worked out by
// the Final Attendance Roster from the attendance (shared/final-roster.mjs), so the balance, the pay and the roster always
// agree. Nothing here writes attendance. A leave is entered or removed in a month whose roster is locked
// for salary too (owner, 5 Dec 2026): it waits for the re-run of the month. A month whose bank file went to the bank is closed (monthPaid).
import {idLabel} from '../../shared/trial-id.mjs';
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {REGION_DATA} from '../../shared/region-scope.mjs';
import {siteAllowed,requireLogBookSite,logBookSiteScope} from '../../shared/log-book-access.mjs';
import {isMisAdministrator} from '../../shared/mis-admin-access.mjs';
import {employeeNumber} from '../../shared/hr-employee-master.mjs';
import {preferredPeople} from '../../shared/a-form-people.mjs';
import {isDriverOrOperator} from '../../shared/trip-biometric-check.mjs';
import {indiaToday} from '../../shared/vtc-training.mjs';
import {monthRange,overlaps} from '../../shared/attendance-masters.mjs';
import {randomUUID} from 'node:crypto';
import {readAFormPeople} from '../services/a-form-people-index.mjs';
import {approversFor} from '../../shared/attendance-approval.mjs';
import {generateOtp,hashOtp,otpExpiresAt,checkOtpAttempt,resendTooSoon,OTP_TTL_MINUTES} from '../../shared/otp-approval.mjs';
import {WORK_TYPES,DEFAULT_WORK_TYPE,RULE_REASON_MIN,LEAVE_REASON_MIN,checkRule,ruleFor,ruleText,checkLeaveEntry,leaveMonths,leaveYear,workTypeOf,changeText,changeOtpText} from '../../shared/leave-master.mjs';

export const LEAVE_MASTER_SCHEMA=`
 CREATE TABLE IF NOT EXISTS mis_leave_rules(work_type TEXT PRIMARY KEY,per_year INTEGER NOT NULL CHECK(per_year BETWEEN 0 AND 365),max_at_once INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT NOT NULL,updated_name TEXT NOT NULL DEFAULT '',updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
 CREATE TABLE IF NOT EXISTS mis_leave_site_types(site_key TEXT PRIMARY KEY,site TEXT NOT NULL,work_type TEXT NOT NULL,
  updated_by TEXT NOT NULL,updated_name TEXT NOT NULL DEFAULT '',updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
 CREATE TABLE IF NOT EXISTS mis_leave_rule_log(id BIGSERIAL PRIMARY KEY,what TEXT NOT NULL,detail JSONB NOT NULL,reason TEXT NOT NULL DEFAULT '',
  by_login TEXT NOT NULL,by_name TEXT NOT NULL DEFAULT '',at TIMESTAMPTZ NOT NULL DEFAULT NOW());
 CREATE TABLE IF NOT EXISTS mis_leave_records(id BIGSERIAL PRIMARY KEY,site_key TEXT NOT NULL,site TEXT NOT NULL,employee_number TEXT NOT NULL,employee_name TEXT NOT NULL DEFAULT '',
  designation TEXT NOT NULL DEFAULT '',from_date DATE NOT NULL,to_date DATE NOT NULL,reason TEXT NOT NULL,created_by TEXT NOT NULL,created_name TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),deleted_by TEXT,deleted_name TEXT,deleted_at TIMESTAMPTZ,delete_reason TEXT);
 CREATE INDEX IF NOT EXISTS mis_leave_records_live ON mis_leave_records(site_key,from_date,to_date) WHERE deleted_at IS NULL;
 CREATE INDEX IF NOT EXISTS mis_leave_records_person ON mis_leave_records(employee_number) WHERE deleted_at IS NULL;
 CREATE TABLE IF NOT EXISTS mis_leave_change_otps(id UUID PRIMARY KEY,what TEXT NOT NULL,detail JSONB NOT NULL,reason TEXT NOT NULL,requested_by TEXT NOT NULL,requested_name TEXT,
  sent_to TEXT[] NOT NULL,channels TEXT[] NOT NULL DEFAULT '{}',otp_hash TEXT NOT NULL,expires_at TIMESTAMPTZ NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'sent',
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),used_at TIMESTAMPTZ,used_by TEXT);`;

const SITES=REGION_DATA.flatMap(region=>region.sites);
const fail=(status,message)=>Object.assign(new Error(message),{status});
const lower=value=>String(value||'').trim().toLowerCase();
const clean=(value,max)=>String(value??'').replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
const knownSite=value=>SITES.find(name=>canonicalSiteName(name)===canonicalSiteName(value))||'';
const RECORD_COLUMNS='id,site_key,site,employee_number,employee_name,designation,from_date::text AS "from",to_date::text AS "to",reason,created_by,created_name,created_at';
const recordOut=row=>({id:String(row.id),site:row.site,siteKey:row.site_key,number:row.employee_number,employeeId:idLabel('CMPL',row.employee_number),name:row.employee_name,designation:row.designation,
 from:row.from,to:row.to,reason:row.reason,by:row.created_name||row.created_by,at:row.created_at});

// monthPaid({site,month}) → why nothing of that site and month can change (a bank file of it went to the bank), or ''.
// approvers(): the attendance approvers ([{level,scope,login}]); Level 4 are the Directors who get the OTP of a change.
// deliverOtp({logins,message,otp,eventKey}) → {sentTo,channels,failures}: Telegram, WhatsApp when Telegram is not connected.
export function createLeaveMaster({pool,readIndex=readAFormPeople,monthPaid=async()=>'',approvers=async()=>[],deliverOtp=null,now=()=>Date.now(),today=()=>indiaToday(now())}){
 let schema=null;
 const ensure=()=>schema??=pool.query(LEAVE_MASTER_SCHEMA).catch(error=>{schema=null;throw error;});
 const iso=()=>new Date(now()).toISOString();
 const transaction=async fn=>{const client=await pool.connect();try{await client.query('BEGIN');const result=await fn(client);await client.query('COMMIT');return result;}catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}finally{client.release();}};
 const place=site=>{const name=knownSite(site);if(!name)throw fail(400,'Choose a site.');return {site:name,siteKey:canonicalSiteName(name)};};

 async function savedRules(db=pool){
  await ensure();
  return Object.fromEntries((await db.query('SELECT work_type,per_year,max_at_once FROM mis_leave_rules')).rows.map(r=>[r.work_type,{perYear:Number(r.per_year),maxAtOnce:Number(r.max_at_once)}]));
 }
 async function siteTypes(db=pool){
  await ensure();
  return new Map((await db.query('SELECT site_key,work_type FROM mis_leave_site_types')).rows.map(r=>[r.site_key,workTypeOf(r.work_type)||DEFAULT_WORK_TYPE]));
 }
 // What the Final Attendance Roster needs of a site: its work type, the rule in force and the leaves touching the dates.
 // numbers: the people the site lists now. Their leaves entered at an earlier site come along with them (a person moved
 // in the middle of a leave keeps it, and its paid days still count towards "at one time").
 async function forSite({siteKey,range,numbers=[]}){
  const [saved,types,found]=await Promise.all([savedRules(),siteTypes(),
   pool.query(`SELECT ${RECORD_COLUMNS} FROM mis_leave_records WHERE deleted_at IS NULL AND (site_key=$1 OR employee_number=ANY($4::text[])) AND from_date<=$3::date AND to_date>=$2::date ORDER BY from_date,id`,[siteKey,range.from,range.to,numbers])]);
  const workType=types.get(siteKey)||DEFAULT_WORK_TYPE;
  return {workType,rule:ruleFor(workType,saved),records:found.rows.map(recordOut)};
 }
 // The other staff of a site: Employee Master's people there who are not drivers or operators.
 async function people({site}){
  const at=place(site),index=await readIndex(pool),list=[];
  for(const [number,everyone] of index.byNumber){
   const one=preferredPeople(everyone.filter(p=>p.listed&&p.siteKeys.includes(at.siteKey)))[0];
   if(one&&!isDriverOrOperator(one.designation))list.push({number:String(number),employeeId:idLabel('CMPL',number),name:one.name,designation:one.designation});
  }
  return {site:at.site,people:list.sort((a,b)=>a.name.localeCompare(b.name))};
 }
 async function overview({month,scope}){
  const range=monthRange(month);
  if(!range||month<'2026-11')throw fail(400,'Choose a month from November 2026.');
  const [saved,types]=await Promise.all([savedRules(),siteTypes()]);
  const {rows}=await pool.query(`SELECT ${RECORD_COLUMNS} FROM mis_leave_records WHERE deleted_at IS NULL AND from_date<=$2::date AND to_date>=$1::date ORDER BY site,employee_name,from_date,id`,[range.from,range.to]);
  const records=rows.filter(row=>siteAllowed(scope,row.site)).map(recordOut);
  const sites=SITES.filter(site=>siteAllowed(scope,site)).map(site=>{
   const siteKey=canonicalSiteName(site),workType=types.get(siteKey)||DEFAULT_WORK_TYPE,rule=ruleFor(workType,saved),mine=records.filter(r=>r.siteKey===siteKey);
   return {site,siteKey,workType,rule,ruleText:ruleText(rule),entries:mine.length,people:new Set(mine.map(r=>r.number)).size};
  });
  return {month,today:today(),leaveYear:leaveYear(month),workTypes:WORK_TYPES.map(workType=>{const rule=ruleFor(workType,saved);return {workType,rule,ruleText:ruleText(rule),sites:sites.filter(s=>s.workType===workType).length};}),sites,records};
 }
 const refusePaid=async(site,months)=>{for(const month of months){const why=await monthPaid({site,month});if(why)throw fail(423,why);}};

 async function add({site,number,body,login,name}){
  const at=place(site),entry=checkLeaveEntry(body,{today:today()}),no=employeeNumber(number);
  if(entry.error)throw fail(400,entry.error);
  if(!no)throw fail(400,'Choose the employee.');
  await ensure();
  const person=(await people({site:at.site})).people.find(p=>p.number===no);
  if(!person)throw fail(409,'Choose a person of the other staff of this site. A driver or operator is judged by the trip card and takes no leave here.');
  await refusePaid(at.site,leaveMonths(entry));
  return transaction(async client=>{
   const {rows}=await client.query('SELECT from_date::text AS "from",to_date::text AS "to" FROM mis_leave_records WHERE deleted_at IS NULL AND employee_number=$1 AND from_date<=$3::date AND to_date>=$2::date',[no,entry.from,entry.to]);
   const clash=rows.find(row=>overlaps(row,entry));
   if(clash)throw fail(409,`${person.name} already has leave from ${clash.from} to ${clash.to}. Two leaves of one person cannot share a day.`);
   const saved=(await client.query(`INSERT INTO mis_leave_records(site_key,site,employee_number,employee_name,designation,from_date,to_date,reason,created_by,created_name,created_at)
    VALUES($1,$2,$3,$4,$5,$6::date,$7::date,$8,$9,$10,$11) RETURNING ${RECORD_COLUMNS}`,[at.siteKey,at.site,no,person.name,person.designation,entry.from,entry.to,entry.reason,lower(login),clean(name,80)||lower(login),iso()])).rows[0];
   return {...recordOut(saved),days:entry.days};
  });
 }
 async function remove({id,reason,login,name,scope}){
  if(!/^[1-9]\d{0,17}$/.test(String(id||'')))throw fail(404,'Leave not found.');
  const why=clean(reason,500);
  if(why.length<LEAVE_REASON_MIN)throw fail(400,'Write why this leave is removed.');
  await ensure();
  const row=(await pool.query(`SELECT ${RECORD_COLUMNS} FROM mis_leave_records WHERE id=$1 AND deleted_at IS NULL`,[id])).rows[0];
  if(!row)throw fail(404,'Leave not found. It may have been removed.');
  requireLogBookSite(scope,row.site);
  await refusePaid(row.site,leaveMonths(row));
  await pool.query('UPDATE mis_leave_records SET deleted_at=$2,deleted_by=$3,deleted_name=$4,delete_reason=$5 WHERE id=$1 AND deleted_at IS NULL',[id,iso(),lower(login),clean(name,80)||lower(login),why]);
  return {...recordOut(row),removed:true};
 }
 // ---- A change of the rule or of a site's work type: asked with a reason, made only with a Director's OTP ----
 const publicChange=row=>row&&{id:row.id,what:row.what,change:row.detail,summary:changeText(row.detail),status:row.status,sentTo:row.sent_to||[],channels:row.channels||[],expiresAt:row.expires_at,requestedBy:row.requested_name||row.requested_by,reason:row.reason};
 async function requestChange({body={},login,name}){
  const why=clean(body.reason,500),who=lower(login);
  if(why.length<RULE_REASON_MIN)throw fail(400,`Write why this changes (at least ${RULE_REASON_MIN} letters).`);
  if(!deliverOtp)throw fail(503,'OTP delivery is not set up on this server.');
  await ensure();
  const list=await approvers();
  let change,directors;
  if(body.what==='rule'){
   const rule=checkRule(body);
   if(rule.error)throw fail(400,rule.error);
   change={what:'rule',workType:rule.workType,perYear:rule.perYear,maxAtOnce:rule.maxAtOnce,from:ruleFor(rule.workType,await savedRules())};
   // A rule covers every site of its work type: any Director may give the OTP.
   directors=[...new Set(list.filter(a=>Number(a.level)===4).map(a=>lower(a.login)).filter(Boolean))];
  }else if(body.what==='site-type'){
   const at=place(body.site),type=workTypeOf(body.workType);
   if(!type)throw fail(400,'Choose OB or Coal.');
   const before=(await siteTypes()).get(at.siteKey)||DEFAULT_WORK_TYPE;
   if(before===type)throw fail(409,`${at.site} is already ${type}.`);
   change={what:'site-type',site:at.site,workType:type,from:before};
   directors=approversFor(list,at.site,4);
  }else throw fail(400,'Choose what to change: the rule or a site\'s work type.');
  if(!directors.length)throw fail(409,'No Director is set on Masters › Attendance Approval (Trip Cards), so the OTP cannot be sent.');
  const live=(await pool.query("SELECT * FROM mis_leave_change_otps WHERE requested_by=$1 AND status='sent' ORDER BY requested_at DESC LIMIT 1",[who])).rows[0];
  if(live&&resendTooSoon(live.requested_at,{now:now()}))throw fail(429,'An OTP was sent to the Directors less than a minute ago. Wait before asking again.');
  const id=randomUUID(),otp=generateOtp(),requestedName=clean(name,80)||who;
  const delivery=await deliverOtp({logins:directors,message:changeOtpText({change,requestedBy:requestedName,reason:why,otp,minutes:OTP_TTL_MINUTES}),otp,eventKey:'leave-master-change-otp:'+id});
  if(!delivery?.sentTo?.length)throw fail(409,('The Directors have no Telegram or mobile registered. '+(delivery?.failures||[]).join(' ')).trim());
  if(live)await pool.query("UPDATE mis_leave_change_otps SET status='cancelled' WHERE id=$1 AND status='sent'",[live.id]);
  const saved=(await pool.query(`INSERT INTO mis_leave_change_otps(id,what,detail,reason,requested_by,requested_name,sent_to,channels,otp_hash,expires_at,requested_at)
   VALUES($1,$2,$3::jsonb,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,[id,change.what,JSON.stringify(change),why,who,requestedName,delivery.sentTo,delivery.channels||[],hashOtp(id,otp),otpExpiresAt(now()),iso()])).rows[0];
  return publicChange(saved);
 }
 // The OTP entered by the person who asked, or by a Director. Right: the change is made; wrong: counted, five at most.
 async function verifyChange({id,otp,login}){
  if(!/^[0-9a-f-]{36}$/i.test(String(id||'')))throw fail(400,'Invalid OTP reference.');
  await ensure();
  const who=lower(login);
  const row=(await pool.query('SELECT * FROM mis_leave_change_otps WHERE id=$1',[id])).rows[0];
  if(row&&who!==row.requested_by&&!(row.sent_to||[]).includes(who))throw fail(403,'Only the person who asked, or a Director, can enter this OTP.');
  const check=checkOtpAttempt(row,otp,{now:now()});
  if(!check.ok){
   if(row&&check.status!=='missing'&&(check.status!==row.status||(check.attempts??row.attempts)!==row.attempts))await pool.query('UPDATE mis_leave_change_otps SET status=$2,attempts=$3 WHERE id=$1',[row.id,check.status,check.attempts??row.attempts]);
   throw fail(400,check.message);
  }
  // Single use: the row is taken before the change is made, so the same OTP cannot make it twice.
  const taken=await pool.query("UPDATE mis_leave_change_otps SET status='used',used_at=$2,used_by=$3,attempts=$4 WHERE id=$1 AND status='sent' RETURNING id",[row.id,iso(),who,check.attempts]);
  if(!taken.rows.length)throw fail(400,'This OTP was already used.');
  const change=row.detail,by={login:row.requested_by,name:row.requested_name},reason=`${row.reason} · OTP of ${(row.sent_to||[]).join(', ')}`;
  const result=change.what==='rule'?await setRule({body:{...change,reason},...by}):await setSiteType({site:change.site,workType:change.workType,reason,...by});
  return {...result,what:change.what,summary:changeText(change),directors:row.sent_to||[],reason:row.reason};
 }
 const logChange=(db,what,detail,reason,login,name)=>db.query('INSERT INTO mis_leave_rule_log(what,detail,reason,by_login,by_name,at) VALUES($1,$2::jsonb,$3,$4,$5,$6)',[what,JSON.stringify(detail),reason,lower(login),clean(name,80)||lower(login),iso()]);
 // A rule applies to the months that are not locked yet; a locked roster keeps what it was locked with.
 async function setRule({body,login,name}){
  const rule=checkRule(body),why=clean(body?.reason,500);
  if(rule.error)throw fail(400,rule.error);
  if(why.length<RULE_REASON_MIN)throw fail(400,`Write why the rule changes (at least ${RULE_REASON_MIN} letters).`);
  await ensure();
  return transaction(async client=>{
   const before=ruleFor(rule.workType,await savedRules(client));
   await client.query(`INSERT INTO mis_leave_rules(work_type,per_year,max_at_once,updated_by,updated_name,updated_at) VALUES($1,$2,$3,$4,$5,$6)
    ON CONFLICT(work_type) DO UPDATE SET per_year=EXCLUDED.per_year,max_at_once=EXCLUDED.max_at_once,updated_by=EXCLUDED.updated_by,updated_name=EXCLUDED.updated_name,updated_at=EXCLUDED.updated_at`,
    [rule.workType,rule.perYear,rule.maxAtOnce,lower(login),clean(name,80)||lower(login),iso()]);
   await logChange(client,'rule',{workType:rule.workType,from:before,to:{perYear:rule.perYear,maxAtOnce:rule.maxAtOnce}},why,login,name);
   return {workType:rule.workType,before,rule:ruleFor(rule.workType,{[rule.workType]:rule})};
  });
 }
 async function setSiteType({site,workType,reason,login,name}){
  const at=place(site),type=workTypeOf(workType),why=clean(reason,500);
  if(!type)throw fail(400,'Choose OB or Coal.');
  if(why.length<RULE_REASON_MIN)throw fail(400,`Write why the work type changes (at least ${RULE_REASON_MIN} letters).`);
  await ensure();
  return transaction(async client=>{
   const before=(await siteTypes(client)).get(at.siteKey)||DEFAULT_WORK_TYPE;
   await client.query(`INSERT INTO mis_leave_site_types(site_key,site,work_type,updated_by,updated_name,updated_at) VALUES($1,$2,$3,$4,$5,$6)
    ON CONFLICT(site_key) DO UPDATE SET site=EXCLUDED.site,work_type=EXCLUDED.work_type,updated_by=EXCLUDED.updated_by,updated_name=EXCLUDED.updated_name,updated_at=EXCLUDED.updated_at`,
    [at.siteKey,at.site,type,lower(login),clean(name,80)||lower(login),iso()]);
   await logChange(client,'site-type',{site:at.site,from:before,to:type},why,login,name);
   return {site:at.site,before,workType:type};
  });
 }
 return {ensure,forSite,people,overview,add,remove,requestChange,verifyChange};
}

// For the people of Caliber ID Re-check (HR, who keeps Employee Master, and the card makers), each for the sites of the login.
export function registerLeaveMaster(app,{leave,requireSession,requireAdministrator,getSiteScope=async session=>logBookSiteScope(session),isAdministrator=session=>isMisAdministrator(session)}){
 const protect=[requireSession,requireAdministrator];
 const wrap=fn=>async(req,res,next)=>{try{res.set('Cache-Control','no-store');req.logBookScope=await getSiteScope(req.session);await fn(req,res);}catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error);}};
 const who=req=>({login:lower(req.session?.login||req.session?.name),name:String(req.session?.name||req.session?.login||'').trim()});
 const mine=(req,site)=>{const name=knownSite(site);if(!name)throw fail(400,'Choose a site.');requireLogBookSite(req.logBookScope,name);return name;};
 const audit=(req,action,reference,details)=>{req.audit={eventType:'Master data',module:'Leave Master',action,targetType:'Leave',targetReference:reference,details};};

 app.get('/api/leave-master',...protect,wrap(async(req,res)=>{res.json({...await leave.overview({month:String(req.query.month||''),scope:req.logBookScope}),administrator:isAdministrator(req.session)});}));
 app.get('/api/leave-master/people',...protect,wrap(async(req,res)=>{res.json(await leave.people({site:mine(req,req.query.site)}));}));
 app.post('/api/leave-master',...protect,wrap(async(req,res)=>{
  const body=req.body||{},site=mine(req,body.site),saved=await leave.add({site,number:body.number,body,...who(req)});
  audit(req,'Add a leave',`${site} ${saved.employeeId} ${saved.from} to ${saved.to}`,{employee:saved.name,days:saved.days,reason:saved.reason});
  res.status(201).json(saved);
 }));
 app.delete('/api/leave-master/:id',...protect,wrap(async(req,res)=>{
  const removed=await leave.remove({id:req.params.id,reason:req.body?.reason??req.query?.reason,...who(req),scope:req.logBookScope});
  audit(req,'Remove a leave',`${removed.site} ${removed.employeeId} ${removed.from} to ${removed.to}`,{employee:removed.name,reason:clean(req.body?.reason??req.query?.reason,500)});
  res.json(removed);
 }));
 // A change of the rule or of a site's work type: asked here, made only when the Director's OTP is entered.
 app.post('/api/leave-master/change',...protect,wrap(async(req,res)=>{
  const body=req.body||{};
  if(body.what==='site-type')mine(req,body.site);
  const request=await leave.requestChange({body,...who(req)});
  audit(req,'Ask a Director for the OTP of a Leave Master change',request.summary,{reason:clean(body.reason,500),sentTo:request.sentTo,channels:request.channels});
  res.json({request});
 }));
 app.post('/api/leave-master/change/verify',...protect,wrap(async(req,res)=>{
  const result=await leave.verifyChange({id:req.body?.id,otp:req.body?.otp,...who(req)});
  audit(req,result.what==='rule'?'Change the leave rule with a Director\'s OTP':'Change a site\'s work type with a Director\'s OTP',result.summary,{reason:result.reason,directors:result.directors});
  res.json(result);
 }));
}
