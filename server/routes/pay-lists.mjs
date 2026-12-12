// The no-PH list and the mess exemption list (owner, 4 Dec 2026; rule and wording: shared/pay-lists.mjs).
//  GET  /api/final-roster/pay-lists?site=          the two lists of the site and the requests waiting for an OTP
//  POST /api/final-roster/pay-lists                {kind,site,people:[{number}]}: the site's whole new list → an OTP
//                                                  (both lists: Mohit Chadda and Manish Chadda, either; 5 Dec 2026), 60 minutes
//  POST /api/final-roster/pay-lists/remove        {kind,site,number}: one person off the site's list → the same OTP (7 Dec 2026)
//  POST /api/final-roster/pay-lists/verify         {id,otp}: the list is as uploaded; its PDF goes on Telegram to the people of
//                                                  the sanction result (shared/sanction-results.mjs)
//  GET  /api/final-roster/pay-lists/pdf?id=         the PDF of a sanctioned change (owner, 5 Dec 2026: "a PDF ... for every such OTP passed")
//  POST /api/final-roster/pay-lists/result         {id}: that PDF sent again to the people of the result; Mohit / Manish Chadda only
// Every person of an upload must be on the site's Employee Master list (the A Form people index). Nothing changes until
// the OTP is entered. Salary reads the lists through forSite().
import {idLabel} from '../../shared/trial-id.mjs';
import {randomUUID} from 'node:crypto';
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {REGION_DATA} from '../../shared/region-scope.mjs';
import {requireLogBookSite,logBookSiteScope} from '../../shared/log-book-access.mjs';
import {generateOtp,hashOtp,checkOtpAttempt,resendTooSoon} from '../../shared/otp-approval.mjs';
import {PH_OTP_LOGINS,PH_OTP_NAME} from '../../shared/ph-master.mjs';
import {sanctionResultLogins} from '../../shared/sanction-results.mjs';
import {PAY_LISTS,PAY_LIST_KINDS,PAY_LIST_MAX,payListSanctionedBy,payListExpiresAt,payListNumber,payListChange,payListOtpText,payListRecord,payListPdfName,payListPdfCaption} from '../../shared/pay-lists.mjs';
import {buildPayListPdf} from '../services/pay-list-pdf.mjs';
import {payListMoneyWords} from '../../shared/decision-money.mjs';
import {hpcRate,monthDaysOf} from '../../shared/salary-calc.mjs';
import {preferredPeople} from '../../shared/a-form-people.mjs';
import {readAFormPeople} from '../services/a-form-people-index.mjs';

export const PAY_LISTS_SCHEMA=`
 CREATE TABLE IF NOT EXISTS mis_pay_list_people(id BIGSERIAL PRIMARY KEY,kind TEXT NOT NULL,site_key TEXT NOT NULL,site TEXT NOT NULL,employee_number TEXT NOT NULL,employee_name TEXT NOT NULL DEFAULT '',
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),added_by TEXT NOT NULL,added_name TEXT NOT NULL DEFAULT '',added_request UUID,sanctioned_by TEXT NOT NULL DEFAULT '',
  removed_at TIMESTAMPTZ,removed_by TEXT,removed_request UUID);
 CREATE UNIQUE INDEX IF NOT EXISTS mis_pay_list_people_live ON mis_pay_list_people(kind,site_key,employee_number) WHERE removed_at IS NULL;
 CREATE TABLE IF NOT EXISTS mis_pay_list_requests(id UUID PRIMARY KEY,kind TEXT NOT NULL,site_key TEXT NOT NULL,site TEXT NOT NULL,people JSONB NOT NULL,added JSONB NOT NULL,removed JSONB NOT NULL,
  requested_by TEXT NOT NULL,requested_name TEXT,requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),sent_to TEXT[] NOT NULL DEFAULT '{}',channels TEXT[] NOT NULL DEFAULT '{}',otp_hash TEXT NOT NULL,expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'sent',used_at TIMESTAMPTZ,used_by TEXT);
 ALTER TABLE mis_pay_list_requests ADD COLUMN IF NOT EXISTS result_sent_at TIMESTAMPTZ;
 ALTER TABLE mis_pay_list_requests ADD COLUMN IF NOT EXISTS otp_sent_at TIMESTAMPTZ;
 ALTER TABLE mis_pay_list_requests ADD COLUMN IF NOT EXISTS money JSONB;
 CREATE INDEX IF NOT EXISTS mis_pay_list_requests_open ON mis_pay_list_requests(status,site_key,requested_at DESC);`;

const SITES=REGION_DATA.flatMap(region=>region.sites);
const knownSite=value=>SITES.find(name=>canonicalSiteName(name)===canonicalSiteName(value))||'';
const fail=(status,message,extra={})=>Object.assign(new Error(message),{status,...extra});
const lower=value=>String(value||'').trim().toLowerCase();
const clean=(value,max)=>String(value??'').replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,max);

// approvers(): the attendance approvers ([{level,scope,login}]); Level 3 is the RHR of the site's region.
// deliverOtp({logins,message,otp,eventKey}) → {sentTo,channels,failures}.
// sendPdf({logins,buffer,filename,caption,eventKey}) → the logins it was queued for (Telegram document).
export function createPayLists({pool,readIndex=readAFormPeople,approvers=async()=>[],deliverOtp=null,sendPdf=null,buildPdf=buildPayListPdf,now=()=>Date.now()}){
 let schema=null;
 const ensure=()=>schema??=pool.query(PAY_LISTS_SCHEMA).catch(error=>{schema=null;throw error;});
 const iso=()=>new Date(now()).toISOString();
 const place=site=>{const name=knownSite(site);if(!name)throw fail(400,'Choose a site.');return {site:name,siteKey:canonicalSiteName(name)};};
 const kindOf=kind=>{if(!PAY_LIST_KINDS.includes(kind))throw fail(400,'Choose the No-PH list or the Mess exemption list.');return kind;};
 const live=async(db,kind,siteKey)=>(await db.query('SELECT employee_number AS number,employee_name AS name,added_at,added_name,added_by,sanctioned_by FROM mis_pay_list_people WHERE kind=$1 AND site_key=$2 AND removed_at IS NULL ORDER BY employee_number',[kind,siteKey])).rows
  .map(r=>({number:r.number,employeeId:idLabel('CMPL',r.number),name:r.name,at:r.added_at,by:r.added_name||r.added_by,sanctionedBy:r.sanctioned_by}));
 const publicRequest=row=>row&&({id:row.id,kind:row.kind,label:PAY_LISTS[row.kind]?.label||row.kind,site:row.site,total:(row.people||[]).length,added:row.added||[],removed:row.removed||[],by:row.requested_name||row.requested_by,login:row.requested_by,
  at:row.requested_at,sentTo:row.sent_to||[],channels:row.channels||[],expiresAt:row.expires_at,status:row.status,money:row.money||null});
 // The tentative figure of a change (shared/decision-money.mjs), from the salary master of this month. No-PH: one day's pay of
 // each person, for each public holiday. Mess exemption: the person's mess of a full month. A read that fails gives no figure.
 async function payListMoney(kind,added,removed){
  const month=new Date(now()+19800000).toISOString().slice(0,7),numbers=[...added,...removed].map(p=>String(p.number));
  if(!numbers.length)return null;
  let rows;
  try{rows=(await pool.query('SELECT employee_number AS number,scheme,skill,fixed_salary AS fixed,mess_unit AS unit,mess_amount AS mess FROM mis_salary_master WHERE employee_number=ANY($1::text[])',[numbers])).rows;}
  catch(error){return null;}
  const by=new Map(rows.map(r=>[String(r.number),r])),days=monthDaysOf(month);
  const one=p=>{
   const line=by.get(String(p.number));
   if(!line)return 0;
   if(kind==='no-ph')return line.scheme==='SITE'?0:line.scheme==='HPC'?Number(hpcRate(line.skill,month))||0:days?Number(line.fixed)/days:0;
   return line.unit==='month'?Number(line.mess)||0:line.unit==='day'?(Number(line.mess)||0)*days:0;
  };
  const side=list=>{let people=0,amount=0,unknown=0;for(const p of list){const value=one(p);if(value>0){people++;amount+=value;}else unknown++;}return {people,amount:Math.round(amount),unknown};};
  return {added:side(added),removed:side(removed)};
 }
 // Who gets the OTP, both lists: Mohit Chadda and Manish Chadda (owner, 5 Dec 2026: "OTP to Mohit and Manish only"; the
 // No-PH list went to the site's RHR before, then to the RHR and Mohit Chadda). The RHR gets the result instead.
 const otpLogins=()=>[...PH_OTP_LOGINS];
 const waitingOf=async siteKey=>(await pool.query("SELECT * FROM mis_pay_list_requests WHERE status='sent' AND expires_at>$1 AND ($2::text IS NULL OR site_key=$2) ORDER BY requested_at DESC LIMIT 50",[iso(),siteKey])).rows;

 async function read({site,login=''}){
  const at=place(site);
  await ensure();
  const lists={};
  for(const kind of PAY_LIST_KINDS)lists[kind]=await live(pool,kind,at.siteKey);
  return {site:at.site,lists,waiting:(await waitingOf(at.siteKey)).map(publicRequest),done:(await doneOf(at.siteKey)).map(doneRequest),canSendResult:PH_OTP_LOGINS.includes(lower(login))};
 }
 // The changes sanctioned with the OTP, newest first, each with its PDF.
 const doneOf=async siteKey=>(await pool.query("SELECT * FROM mis_pay_list_requests WHERE status='used' AND site_key=$1 ORDER BY used_at DESC LIMIT 30",[siteKey])).rows;
 const sanctionedBy=row=>payListSanctionedBy(row.kind,row.sent_to);
 const doneRequest=row=>({id:row.id,kind:row.kind,label:PAY_LISTS[row.kind]?.label||row.kind,total:(row.people||[]).length,added:(row.added||[]).length,removed:(row.removed||[]).length,
  by:row.requested_name||row.requested_by,at:row.used_at,enteredBy:row.used_by,sanctionedBy:sanctionedBy(row),resultSentAt:row.result_sent_at||null});
 // The sanctioned change as its PDF shows it: who that OTP really added and removed (mis_pay_list_people keeps the request).
 async function recordOf(id){
  if(!/^[0-9a-f-]{36}$/i.test(String(id||'')))throw fail(400,'Invalid list change reference.');
  await ensure();
  const row=(await pool.query('SELECT * FROM mis_pay_list_requests WHERE id=$1',[id])).rows[0];
  if(!row||row.status!=='used')throw fail(404,'This list change was not sanctioned with the OTP.');
  const added=(await pool.query('SELECT employee_number FROM mis_pay_list_people WHERE added_request=$1',[id])).rows.map(r=>r.employee_number);
  const removed=(await pool.query('SELECT employee_number AS number,employee_name AS name FROM mis_pay_list_people WHERE removed_request=$1',[id])).rows;
  return payListRecord(row,{added,removed});
 }
 async function pdf({id}){
  const record=await recordOf(id);
  return {site:record.site,label:record.label,record,filename:payListPdfName(record),buffer:await buildPdf(record)};
 }
 // After the OTP: the PDF on Telegram to the people of the sanction result (Mohit and Manish Chadda, Rohit Karade, and the
 // site's Site HR, Office HR and RHR; shared/sanction-results.mjs). A PDF that cannot be made or sent never undoes the
 // sanction. again: the "Send result" button, a new event key so the outbox sends it once more.
 async function sendSanctionPdf(id,{again=false}={}){
  if(!sendPdf)return [];
  try{
   const made=await pdf({id});
   const logins=sanctionResultLogins(await approvers(),[made.site],{askedBy:made.record.askedLogin});
   const sent=await sendPdf({logins,buffer:made.buffer,filename:made.filename,caption:payListPdfCaption(made.record),eventKey:`pay-list-result:${id}${again?':'+now():''}`});
   await pool.query('UPDATE mis_pay_list_requests SET result_sent_at=$2 WHERE id=$1',[id,iso()]).catch(()=>{});
   return Array.isArray(sent)?sent:[];
  }catch(error){console.error('Pay list PDF not sent:',error?.message||error);return [];}
 }
 // "Send result": the PDF of a sanctioned change once more, to the people of the result as Masters holds them now (owner,
 // 5 Dec 2026, for the Majri OC lists sanctioned before the result went to them). Only the OTP people press it; once a minute.
 async function sendResult({id,login}){
  if(!PH_OTP_LOGINS.includes(lower(login)))throw fail(403,`Only ${PH_OTP_NAME} can send a result again.`);
  const record=await recordOf(id);
  const last=(await pool.query('SELECT result_sent_at FROM mis_pay_list_requests WHERE id=$1',[id])).rows[0]?.result_sent_at;
  if(last&&now()-new Date(last).getTime()<60000)throw fail(429,'This result was sent less than a minute ago.');
  const sentTo=await sendSanctionPdf(id,{again:true});
  if(!sentTo.length)throw fail(409,'The result could not be sent on Telegram. Try again in a few minutes.');
  return {id,label:record.label,site:record.site,sentTo};
 }
 // The site's whole new list. Every person must be on the site's Employee Master list; one who is not stops the upload.
 async function request({kind,site,people,login,name}){
  const at=place(site),which=kindOf(kind),who=lower(login),requestedName=clean(name,80)||who;
  if(!Array.isArray(people))throw fail(400,'Upload the list.');
  if(people.length>PAY_LIST_MAX)throw fail(400,`A list holds at most ${PAY_LIST_MAX} people.`);
  await ensure();
  const index=await readIndex(pool),next=[],problems=[],seen=new Set();
  for(const line of people){
   const number=payListNumber(line?.number??line?.employeeId);
   if(!number){problems.push({employeeId:clean(line?.employeeId??line?.number,40),why:'Employee ID not understood.'});continue;}
   if(seen.has(number))continue;
   seen.add(number);
   const everyone=(index?.byNumber?.get(number)||index?.byNumber?.get(Number(number))||[]).filter(person=>person.listed);
   const here=preferredPeople(everyone.filter(person=>(person.siteKeys||[]).includes(at.siteKey)))[0];
   if(!here){problems.push({employeeId:idLabel('CMPL',number),why:everyone.length?`Not at ${at.site} in Employee Master.`:'Not in Employee Master.'});continue;}
   next.push({number,name:clean(here.name,120)});
  }
  if(problems.length)throw fail(400,`${problems.length} ${problems.length===1?'line is':'lines are'} not on the Employee Master list of ${at.site}: ${problems.slice(0,15).map(p=>`${p.employeeId||'?'} (${p.why})`).join(', ')}${problems.length>15?' …':''} Nothing was sent.`,{problems});
  return askOtp({which,at,next,who,requestedName});
 }
 // One person off the list: the Delete button beside a row (owner's office, 7 Dec 2026). It is the same change as
 // uploading the site's whole list without that person — one OTP of Mohit / Manish Chadda, the same PDF and the same
 // result — only the file is built here. Who stays is NOT checked against Employee Master again: they were checked when
 // they were added, and a person who has left the company must still be removable.
 async function removeOne({kind,site,number,login,name}){
  const at=place(site),which=kindOf(kind),who=lower(login),requestedName=clean(name,80)||who,target=payListNumber(number);
  if(!target)throw fail(400,'Employee ID not understood.');
  await ensure();
  const on=await live(pool,which,at.siteKey),gone=on.find(p=>p.number===target);
  if(!gone)throw fail(404,`${idLabel('CMPL',target)} is not on the ${PAY_LISTS[which].label} of ${at.site}.`);
  const kept=on.filter(p=>p.number!==target).map(p=>({number:p.number,name:p.name}));
  return {...await askOtp({which,at,next:kept,who,requestedName}),removing:{number:gone.number,employeeId:gone.employeeId,name:gone.name}};
 }
 // The OTP for the site's new whole list, whether it came from an Excel or from one Delete button: what it adds and what
 // it removes, to Mohit and Manish Chadda, 60 minutes. Nothing changes until it is entered (verify).
 async function askOtp({which,at,next,who,requestedName}){
  const change=payListChange(await live(pool,which,at.siteKey),next);
  if(!change.added.length&&!change.removed.length)throw fail(409,`The ${PAY_LISTS[which].label} of ${at.site} is already the same as this file.`);
  if(!deliverOtp)throw fail(503,'OTP delivery is not set up on this server.');
  const logins=otpLogins();
  const last=(await pool.query("SELECT requested_at FROM mis_pay_list_requests WHERE requested_by=$1 AND status='sent' ORDER BY requested_at DESC LIMIT 1",[who])).rows[0];
  if(last&&resendTooSoon(last.requested_at,{now:now()}))throw fail(429,'An OTP was sent less than a minute ago. Wait before asking again.');
  const id=randomUUID(),otp=generateOtp(),brief=list=>list.map(p=>({number:p.number,name:p.name})),money=await payListMoney(which,change.added,change.removed);
  const delivery=await deliverOtp({logins,message:payListOtpText({kind:which,site:at.site,requestedBy:requestedName,added:change.added,removed:change.removed,total:next.length,otp,money:payListMoneyWords(which,money)}),otp,eventKey:'pay-list-otp:'+id});
  if(!delivery?.sentTo?.length)throw fail(409,(`${PH_OTP_NAME} have no Telegram or mobile registered, so the OTP cannot be sent. `+(delivery?.failures||[]).join(' ')).trim());
  // An earlier request for the same list of the site is replaced: only the latest file can be sanctioned.
  await pool.query("UPDATE mis_pay_list_requests SET status='cancelled' WHERE status='sent' AND kind=$1 AND site_key=$2",[which,at.siteKey]);
  const saved=(await pool.query(`INSERT INTO mis_pay_list_requests(id,kind,site_key,site,people,added,removed,requested_by,requested_name,requested_at,sent_to,channels,otp_hash,expires_at,money)
   VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb,$8,$9,$10,$11,$12,$13,$14,$15::jsonb) RETURNING *`,
   [id,which,at.siteKey,at.site,JSON.stringify(next),JSON.stringify(brief(change.added)),JSON.stringify(brief(change.removed)),who,requestedName,iso(),delivery.sentTo,delivery.channels||[],hashOtp(id,otp),payListExpiresAt(now()),money?JSON.stringify(money):null])).rows[0];
  return {waiting:publicRequest(saved)};
 }
 // Send the OTP of a waiting request again (owner, 7 Dec 2026): once a minute, by the person who asked or one it was sent to.
 // The new OTP is written first, so the OTP kept is always the OTP sent; the earlier one stops working.
 async function resend({id,login}){
  if(!/^[0-9a-f-]{36}$/i.test(String(id||'')))throw fail(400,'Invalid OTP reference.');
  if(!deliverOtp)throw fail(503,'OTP delivery is not set up on this server.');
  await ensure();
  const who=lower(login),row=(await pool.query("SELECT * FROM mis_pay_list_requests WHERE id=$1 AND status='sent'",[id])).rows[0];
  if(!row)throw fail(409,'This request is no longer waiting for an OTP. Read the screen again.');
  if(who!==row.requested_by&&!(row.sent_to||[]).includes(who))throw fail(403,`Only the person who asked, or ${PH_OTP_NAME}, can send this OTP again.`);
  if(resendTooSoon(row.otp_sent_at||row.requested_at,{now:now()}))throw fail(429,'An OTP was sent less than a minute ago. Wait a minute, then send it again.');
  const otp=generateOtp(),sentAt=iso(),expires=payListExpiresAt(now());
  const wrote=await pool.query("UPDATE mis_pay_list_requests SET otp_hash=$2,expires_at=$3,attempts=0,otp_sent_at=$4 WHERE id=$1 AND status='sent' AND otp_hash=$5",[id,hashOtp(id,otp),expires,sentAt,row.otp_hash]);
  if(!wrote.rowCount)throw fail(409,'Another OTP was asked for this request just now. Read the screen again.');
  const delivery=await deliverOtp({logins:otpLogins(),message:payListOtpText({kind:row.kind,site:row.site,requestedBy:row.requested_name||row.requested_by,added:row.added||[],removed:row.removed||[],total:(row.people||[]).length,otp,money:payListMoneyWords(row.kind,row.money),again:true}),otp,eventKey:'pay-list-otp:'+id+':'+sentAt});
  if(!delivery?.sentTo?.length){
   await pool.query("UPDATE mis_pay_list_requests SET otp_hash=$2,expires_at=$3,attempts=$4,otp_sent_at=$5 WHERE id=$1 AND status='sent' AND otp_hash=$6",[id,row.otp_hash,row.expires_at,row.attempts,row.otp_sent_at,hashOtp(id,otp)]);
   throw fail(409,(`${PH_OTP_NAME} could not be sent the OTP again; the earlier OTP still works. `+(delivery?.failures||[]).join(' ')).trim());
  }
  const saved=(await pool.query('UPDATE mis_pay_list_requests SET sent_to=$2,channels=$3 WHERE id=$1 RETURNING *',[id,delivery.sentTo,delivery.channels||[]])).rows[0];
  return {waiting:publicRequest(saved)};
 }
 // The OTP, entered by the person who asked or by one it was sent to. Right: the list is exactly the uploaded one.
 async function verify({id,otp,login,name}){
  if(!/^[0-9a-f-]{36}$/i.test(String(id||'')))throw fail(400,'Invalid OTP reference.');
  await ensure();
  const who=lower(login),at_=iso();
  const client=await pool.connect();
  let released=false;
  try{
   await client.query('BEGIN');
   const row=(await client.query('SELECT * FROM mis_pay_list_requests WHERE id=$1 FOR UPDATE',[id])).rows[0];
   if(row&&who!==row.requested_by&&!(row.sent_to||[]).includes(who))throw fail(403,'Only the person who asked, or the person the OTP was sent to, can enter this OTP.');
   const check=checkOtpAttempt(row,otp,{now:now()});
   if(!check.ok){
    if(row&&check.status!=='missing'&&(check.status!==row.status||(check.attempts??row.attempts)!==row.attempts))await client.query('UPDATE mis_pay_list_requests SET status=$2,attempts=$3 WHERE id=$1',[row.id,check.status,check.attempts??row.attempts]);
    await client.query('COMMIT');
    throw fail(400,check.message);
   }
   const sanctioned=payListSanctionedBy(row.kind,row.sent_to);
   const change=payListChange(await live(client,row.kind,row.site_key),row.people||[]);
   for(const person of change.removed)await client.query('UPDATE mis_pay_list_people SET removed_at=$4,removed_by=$5,removed_request=$6 WHERE kind=$1 AND site_key=$2 AND employee_number=$3 AND removed_at IS NULL',[row.kind,row.site_key,person.number,at_,row.requested_by,row.id]);
   for(const person of change.added)await client.query('INSERT INTO mis_pay_list_people(kind,site_key,site,employee_number,employee_name,added_at,added_by,added_name,added_request,sanctioned_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
    [row.kind,row.site_key,row.site,person.number,person.name||'',at_,row.requested_by,row.requested_name||row.requested_by,row.id,sanctioned]);
   await client.query("UPDATE mis_pay_list_requests SET status='used',used_at=$2,used_by=$3,attempts=$4 WHERE id=$1",[row.id,at_,who,check.attempts]);
   await client.query('COMMIT');
   client.release();released=true;
   const pdfSentTo=await sendSanctionPdf(row.id);
   return {done:true,id:row.id,kind:row.kind,label:PAY_LISTS[row.kind].label,site:row.site,total:(row.people||[]).length,added:change.added.length,removed:change.removed.length,askedBy:row.requested_name||row.requested_by,enteredBy:clean(name,80)||who,pdfSentTo};
  }catch(error){if(!released)await client.query('ROLLBACK').catch(()=>{});throw error;}
  finally{if(!released)client.release();}
 }
 // For the salary sheet of a site: the employee numbers on each list.
 async function forSite(site){
  const at=place(site);
  await ensure();
  const {rows}=await pool.query('SELECT kind,employee_number AS number FROM mis_pay_list_people WHERE site_key=$1 AND removed_at IS NULL',[at.siteKey]);
  return {noPh:new Set(rows.filter(r=>r.kind==='no-ph').map(r=>r.number)),messExempt:new Set(rows.filter(r=>r.kind==='mess-exempt').map(r=>r.number))};
 }
 return {ensure,read,request,removeOne,verify,resend,forSite,pdf,sendResult};
}

export function registerPayLists(app,{lists,requireSession,requireAdministrator,getSiteScope=async session=>logBookSiteScope(session)}){
 const protect=[requireSession,requireAdministrator];
 const wrap=fn=>async(req,res,next)=>{try{res.set('Cache-Control','no-store');req.logBookScope=await getSiteScope(req.session);await fn(req,res);}catch(error){if(error.status)return res.status(error.status).json({error:error.message,...(error.problems?{problems:error.problems}:{})});next(error);}};
 const who=req=>({login:lower(req.session?.login||req.session?.name),name:String(req.session?.name||req.session?.login||'').trim()});
 const mine=(req,site)=>{const name=knownSite(site);if(!name)throw fail(400,'Choose a site.');requireLogBookSite(req.logBookScope,name);return name;};
 const audit=(req,action,reference,details)=>{req.audit={eventType:'Attendance',module:'Final Attendance Roster',action,targetType:'Site list',targetReference:reference,details};};
 app.get('/api/final-roster/pay-lists',...protect,wrap(async(req,res)=>{res.json(await lists.read({site:mine(req,req.query.site),login:who(req).login}));}));
 app.post('/api/final-roster/pay-lists',...protect,wrap(async(req,res)=>{
  const body=req.body||{},site=mine(req,body.site),result=await lists.request({kind:body.kind,site,people:body.people,...who(req)}),w=result.waiting;
  audit(req,`Ask for the OTP to change the ${w.label}`,`${site} ${w.label}`,{total:w.total,added:w.added.map(p=>idLabel('CMPL',p.number)),removed:w.removed.map(p=>idLabel('CMPL',p.number)),sentTo:w.sentTo});
  res.status(202).json(result);
 }));
 // The Delete button of one row: the same OTP as an upload, for a change that only takes this person off the list.
 app.post('/api/final-roster/pay-lists/remove',...protect,wrap(async(req,res)=>{
  const body=req.body||{},site=mine(req,body.site),result=await lists.removeOne({kind:body.kind,site,number:body.number,...who(req)}),w=result.waiting;
  audit(req,`Ask for the OTP to take ${result.removing.employeeId} off the ${w.label}`,`${site} ${w.label}`,{total:w.total,removed:[result.removing.employeeId],name:result.removing.name,sentTo:w.sentTo});
  res.status(202).json(result);
 }));
 app.post('/api/final-roster/pay-lists/verify',...protect,wrap(async(req,res)=>{
  const result=await lists.verify({id:req.body?.id,otp:req.body?.otp,...who(req)});
  audit(req,`Change the ${result.label} with the OTP`,`${result.site} ${result.label}`,{total:result.total,added:result.added,removed:result.removed,askedBy:result.askedBy,pdfSentTo:result.pdfSentTo});
  res.json(result);
 }));
 app.post('/api/final-roster/pay-lists/resend',...protect,wrap(async(req,res)=>{
  const result=await lists.resend({id:req.body?.id,login:who(req).login}),w=result.waiting;
  mine(req,w.site);
  audit(req,`Send the OTP to change the ${w.label} again`,`${w.site} ${w.label}`,{sentTo:w.sentTo});
  res.status(202).json(result);
 }));
 app.post('/api/final-roster/pay-lists/result',...protect,wrap(async(req,res)=>{
  const made=await lists.pdf({id:req.body?.id});
  mine(req,made.site);
  const result=await lists.sendResult({id:req.body?.id,...who(req)});
  audit(req,`Send the result of the ${result.label} again`,`${result.site} ${result.label}`,{sentTo:result.sentTo,reference:result.id});
  res.json(result);
 }));
 app.get('/api/final-roster/pay-lists/pdf',...protect,wrap(async(req,res)=>{
  const made=await lists.pdf({id:req.query.id});
  mine(req,made.site);
  res.set('Content-Type','application/pdf');
  res.set('Content-Disposition',`attachment; filename="${made.filename}"`);
  res.send(made.buffer);
 }));
}
