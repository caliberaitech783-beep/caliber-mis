// Re-run salary for the month with one OTP (owner, 5 Dec 2026). Rules: shared/salary-rerun.mjs; design:
// docs/superpowers/specs/2026-12-05-salary-rule-rerun-design.md ("The rule").
//
//  POST /api/salary/rerun/preview      {month,sites}: work out, in the background, what a re-run would change (202 {id,status})
//  GET  /api/salary/rerun?id=|month=   the re-run (by id, or the newest of the month): progress, preview, result
//  POST /api/salary/rerun/otp          {id,reason}: ask Mohit / Manish Chadda for the OTP
//  POST /api/salary/rerun/otp/verify   {id,otp}: the OTP; the run starts in the background (202 {id,status})
//
// The preview writes nothing. The run, site after site: the roster and every scheme's sheet worked out again (no connection held
// meanwhile), compared with the preview the OTP was asked on, then one transaction per site: the roster locked again in place with
// today's rules, each changed sheet replaced by a new one with RHR (an approved one taken back first), each unchanged sheet kept
// with the new lock time. A site that changed, fails or went to the bank is left exactly as it was.
// One re-run at a time for the whole system, decided in the database: Pulse-II runs more than one server instance. A job writes
// its heartbeat after every site; a row previewing or running with a heartbeat older than RERUN_HEARTBEAT_MINUTES belongs to a
// server that went away.
import {randomUUID,createHash} from 'node:crypto';
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {REGION_DATA} from '../../shared/region-scope.mjs';
import {isMisAdministrator} from '../../shared/mis-admin-access.mjs';
import {validMonth,monthLabel} from '../../shared/final-roster.mjs';
import {STAGE} from '../../shared/salary-approval.mjs';
import {SCHEMES,RUN_SCHEME_LABEL} from '../../shared/salary-calc.mjs';
import {generateOtp,hashOtp,otpExpiresAt,checkOtpAttempt,resendTooSoon} from '../../shared/otp-approval.mjs';
import {formatDisplayDateTime} from '../../shared/date-time-format.mjs';
import {RERUN_REASON_MIN,RERUN_PREVIEW_MINUTES,RERUN_OTP_LOGINS,personChanges,schemeAction,siteDecision,leftOffSheets,rerunOtpText,rerunResultFileName,rerunResultCaption,rerunSignatureInput} from '../../shared/salary-rerun.mjs';
import {sanctionResultLogins,sanctionedByOf,SANCTION_RESULT_NAMED_LOGINS} from '../../shared/sanction-results.mjs';
import {buildRerunResultPdf} from '../services/pay-list-pdf.mjs';

export const SALARY_RERUN_SCHEMA=`
 CREATE TABLE IF NOT EXISTS mis_salary_reruns(id UUID PRIMARY KEY,month TEXT NOT NULL,sites TEXT[] NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('previewing','previewed','sent','running','done','stopped','lapsed')),preview JSONB,progress JSONB NOT NULL DEFAULT '{}'::jsonb,result JSONB,reason TEXT,
  requested_by TEXT NOT NULL,requested_name TEXT,requested_at TIMESTAMPTZ NOT NULL,previewed_at TIMESTAMPTZ,sent_to TEXT[] NOT NULL DEFAULT '{}',channels TEXT[] NOT NULL DEFAULT '{}',
  otp_hash TEXT,expires_at TIMESTAMPTZ,attempts INTEGER NOT NULL DEFAULT 0,used_at TIMESTAMPTZ,used_by TEXT,finished_at TIMESTAMPTZ,
  heartbeat_at TIMESTAMPTZ,otp_by TEXT,otp_name TEXT,otp_at TIMESTAMPTZ);
 CREATE INDEX IF NOT EXISTS mis_salary_reruns_month ON mis_salary_reruns(month,requested_at DESC);`;
export const RERUN_HEARTBEAT_MINUTES=15;
export const RERUN_RECOVER_NOTE='The server restarted during the re-run. Sites already done are kept; preview again for the rest.';
export const RERUN_NOT_REACHED='Not reached: the re-run stopped before this site. It is as it was.';
export const RERUN_CHANGED='Changed since the preview. Preview again.';

const SITES=REGION_DATA.flatMap(region=>region.sites);
const UUID=/^[0-9a-f-]{36}$/i;
const fail=(status,message)=>Object.assign(new Error(message),{status});
const lower=value=>String(value||'').trim().toLowerCase();
const clean=(value,max)=>String(value??'').replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
const round2=value=>Math.round((Number(value)||0)*100)/100;
const sum=(rows,key)=>round2((rows||[]).reduce((total,row)=>total+(Number(row[key])||0),0));
const isoOf=value=>value?new Date(value).toISOString():null;
const toPayOf=run=>Number(run?.totals?.toPay)||sum(run?.lines,'toPay');
const runKey=runs=>JSON.stringify(rerunSignatureInput({runs}).runs);
// A site's line in the result before (or without) its run: the preview's figures, each scheme's sheet and the people changed.
const OUTCOME={skip:'skipped','no-change':'no-change','not-locked':'not-locked',rerun:''};
const listed=entry=>({sr:entry.sr,site:entry.site,siteKey:entry.siteKey,outcome:OUTCOME[entry.action]??entry.action,reason:entry.reason,
 schemes:(entry.schemes||[]).map(s=>({scheme:s.scheme,label:s.label,action:s.action,takeBack:Boolean(s.takeBack),oldCalcNo:s.calcNo,newCalcNo:'',people:s.people,oldToPay:s.oldToPay,newToPay:s.newToPay})),
 people:entry.people||0,oldToPay:entry.oldToPay||0,newToPay:entry.newToPay||0,difference:entry.difference||0,
 changes:(entry.schemes||[]).filter(s=>s.calcNo).flatMap(s=>s.changes.map(c=>({...c,scheme:s.label}))),laterMonths:entry.laterMonths||[]});
const STOPPED=Object.assign(new Error('The re-run is no longer running.'),{stopped:true});
const skipped=reason=>Object.assign(new Error(reason),{skip:true});
// What a re-run row's state means to the OTP check (shared/otp-approval.mjs).
const OTP_STATE={sent:'sent',running:'used',done:'used',stopped:'used',lapsed:'cancelled'};

// roster: the Final Attendance Roster (rerunRoster, relockForRerun, waitingForRerun). salary: Salary Processing (rolesFor,
// liveRunsFor, sheetOf, writeRun, moveRunLock). approval: Salary approval (ensure, takeBackForRerun, noteRerun). bank: the Finance
// bank file (exportedFor). hrLoans: HR Pulse's loans, kicked after the COMMIT of a site whose approved sheet was taken back.
// approvers(): Masters › Attendance Approval (Trip Cards). deliverOtp({logins,message,otp,eventKey}) → {sentTo,channels,failures}.
// sendPdf({logins,buffer,filename,caption,eventKey}) → the logins reached: the result PDF, personal Telegram messages only.
export function createSalaryRerun({pool,roster,salary,approval,bank=null,hrLoans=null,approvers=async()=>[],deliverOtp=null,sendPdf=null,buildPdf=buildRerunResultPdf,now=()=>Date.now()}){
 let schema=null;
 const ensure=()=>schema??=Promise.resolve(approval?.ensure?.()).then(()=>pool.query(SALARY_RERUN_SCHEMA)).then(()=>recover()).catch(error=>{schema=null;throw error;});
 const iso=()=>new Date(now()).toISOString();
 const staleBefore=()=>new Date(now()-RERUN_HEARTBEAT_MINUTES*60000).toISOString();
 const actor=user=>({login:lower(user?.login),name:clean(user?.name,80)||lower(user?.login)});
 const transaction=async fn=>{const client=await pool.connect();try{await client.query('BEGIN');const result=await fn(client);await client.query('COMMIT');return result;}catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}finally{client.release();}};
 const readRow=async(db,id,forUpdate=false)=>(await db.query(`SELECT * FROM mis_salary_reruns WHERE id=$1${forUpdate?' FOR UPDATE':''}`,[id])).rows[0]||null;
 const stillRunning=async(db,id,forUpdate=false)=>(await readRow(db,id,forUpdate))?.status==='running';

 // A row previewing or running whose job still writes its heartbeat: one re-run at a time. Call inside the advisory lock.
 async function refuseBusy(client){
  const busy=(await client.query("SELECT * FROM mis_salary_reruns WHERE status IN ('previewing','running') AND heartbeat_at>$1::timestamptz ORDER BY requested_at DESC LIMIT 1",[staleBefore()])).rows[0];
  if(!busy)return;
  const running=busy.status==='running',by=running?busy.otp_name||busy.otp_by||busy.requested_name||busy.requested_by:busy.requested_name||busy.requested_by;
  throw fail(409,`The salary re-run of ${monthLabel(busy.month)} asked by ${by} on ${formatDisplayDateTime(running?busy.used_at||busy.requested_at:busy.requested_at)} is ${running?'running':'being previewed'}. One re-run at a time: wait for it to finish.`);
 }
 // A row left previewing or running by a server that went away (its heartbeat is older than RERUN_HEARTBEAT_MINUTES) is
 // stopped; what its result already lists stays. A younger one belongs to another live instance and is left alone.
 // Called when the server starts and again before every read, preview and OTP: recovery does not wait for a restart of
 // this instance. One conditional UPDATE: of several instances only one gets the row back, so its result PDF goes once.
 // A stopped run (not a preview) that finished at least one site sends the result PDF of what was done.
 async function recover(){
  const stopped=(await pool.query(`UPDATE mis_salary_reruns SET status='stopped',finished_at=$2,result=COALESCE(result,'{}'::jsonb)||jsonb_build_object('note',$3::text)
   WHERE status IN ('previewing','running') AND (heartbeat_at IS NULL OR heartbeat_at<$1::timestamptz) RETURNING *`,[staleBefore(),iso(),RERUN_RECOVER_NOTE])).rows;
  for(const row of stopped)await sendStopped(row);
 }
 const sendStopped=async row=>{if(row?.used_at&&(row.result?.sites||[]).some(s=>s.outcome==='done'))await sendResult(row);};
 // The sites of a re-run's result. A run that stopped lists every site of its preview: the ones it finished as they ended,
 // the ones it never reached as "Not reached" (they are as they were).
 const siteResults=row=>{
  const got=row.result?.sites||[];
  if(row.status!=='stopped'||!row.used_at)return got;
  return (row.preview?.sites||[]).map(entry=>got.find(s=>s.site===entry.site)||(entry.action==='rerun'?{...listed(entry),outcome:'not-reached',reason:RERUN_NOT_REACHED}:listed(entry)));
 };
 // The job's progress and heartbeat (and what the run has done so far). false: the row is no longer the job's.
 const beat=async(id,status,progress,result=null)=>(await pool.query('UPDATE mis_salary_reruns SET progress=$3::jsonb,heartbeat_at=$4,result=COALESCE($5::jsonb,result) WHERE id=$1 AND status=$2 RETURNING id',
  [id,status,JSON.stringify(progress),iso(),result?JSON.stringify(result):null])).rows.length>0;
 // A job runs after the request has answered; whatever goes wrong inside it, its row ends stopped with the message.
 const background=(id,job)=>new Promise(resolve=>setImmediate(resolve)).then(job).catch(async error=>{
  console.error('Salary re-run stopped:',error?.message||error);
  const stopped=(await pool.query(`UPDATE mis_salary_reruns SET status='stopped',finished_at=$2,result=COALESCE(result,'{}'::jsonb)||jsonb_build_object('note',$3::text) WHERE id=$1 AND status IN ('previewing','running') RETURNING *`,
   [id,iso(),`The re-run stopped: ${clean(error?.message||error,300)}`])).rows[0];
  await sendStopped(stopped);
 }).catch(()=>{});

 // The months after this one the site has locked or saved: they read this month's old figures, so they are re-run next.
 async function laterMonths(siteKey,month){
  const months=new Set((await pool.query('SELECT DISTINCT month FROM mis_salary_runs WHERE site_key=$1 AND month>$2 AND replaced_at IS NULL',[siteKey,month])).rows.map(r=>r.month));
  try{for(const r of (await pool.query('SELECT month FROM mis_final_roster_months WHERE site_key=$1 AND month>$2 AND locked_at IS NOT NULL',[siteKey,month])).rows)months.add(r.month);}
  catch(error){if(error?.code!=='42P01')throw error;}
  return [...months].sort();
 }
 // One site as a re-run would leave it: the roster worked out again, each scheme's sheet on it, what each old sheet does and the
 // site's decision. write false (the preview): nothing is written; write true (the run): the salary master lines are built as a
 // normal Prepare does. → {entry (kept in the preview), r (the roster), runs (live sheets as read), sheets (by scheme)}.
 async function buildSite({site,month,write}){
  const r=await roster.rerunRoster({site,month});
  if(!r){const d=siteDecision({locked:false});return {entry:{site,siteKey:canonicalSiteName(site),action:d.action,reason:d.reason,schemes:[],people:0,oldToPay:0,newToPay:0,difference:0,waiting:[],laterMonths:[],exported:'',signature:''}};}
  const runs=await salary.liveRunsFor(pool,r.siteKey,month),combined=runs.find(x=>x.scheme==='ALL')||null,sheets={},schemes=[];
  // A sheet saved before the split by scheme stops the site; its schemes are not worked out.
  if(!combined)for(const scheme of SCHEMES){
   const sheet=await salary.sheetOf({site:r.site,month,scheme,people:r.salary,locked:true,rosterLockedAt:r.lockedAt,write,ignoreOtherSchemes:true});
   const run=runs.find(x=>x.scheme===scheme)||null;
   const act=schemeAction({run:run&&{calcNo:run.calc_no,status:run.status,lines:run.lines},newLines:sheet.lines,problems:sheet.problems.length,hrLoansProblem:sheet.hrLoans?.problem||''});
   const changes=run?personChanges(run.lines,sheet.lines):[];
   sheets[scheme]=sheet;
   schemes.push({scheme,label:RUN_SCHEME_LABEL[scheme],action:act.action,takeBack:act.takeBack,reason:act.reason,calcNo:run?.calc_no||'',status:run?.status||'',stage:run?STAGE[run.status]||run.status:'',
    payDate:run?.pay_date||'',employees:sheet.lines.length,people:changes.length,oldToPay:run?round2(toPayOf(run)):0,newToPay:round2(sheet.totals?.toPay),changes,
    problems:sheet.problems.map(p=>({employeeId:p.employeeId,name:p.name,problem:p.problem}))});
  }
  let exported='';
  if(bank)for(const scheme of [...SCHEMES,'ALL']){exported=await bank.exportedFor(pool,{siteKey:r.siteKey,month,scheme});if(exported)break;}
  // Nobody on an old live sheet may end on no new sheet, and a held salary never loses its person to another scheme.
  const left=combined?{orphans:[],held:[]}:leftOffSheets({runs,sheets,holds:(await approval.liveHoldsFor?.(pool,{siteKey:r.siteKey,month}))||[]});
  const decision=siteDecision({locked:true,refusal:r.refusal,exported,combined:combined?.calc_no||'',rosterChanged:Boolean(r.changed),schemes,orphans:left.orphans,held:left.held});
  // The figures of the month as paid now and after: only the schemes with a sheet saved (a scheme with none gets none).
  const saved=schemes.filter(s=>s.calcNo),oldToPay=sum(saved,'oldToPay'),newToPay=sum(saved,'newToPay');
  const signature=createHash('sha256').update(JSON.stringify(rerunSignatureInput({lockedAt:r.lockedAt,runs,sheets:Object.fromEntries(Object.entries(sheets).map(([scheme,sheet])=>[scheme,sheet.lines]))}))).digest('hex');
  const noScheme=Object.values(sheets)[0]?.noScheme||[];
  const entry={site:r.site,siteKey:r.siteKey,action:decision.action,reason:decision.reason,lockedAt:isoOf(r.lockedAt),lockedBy:r.old?.lockedBy||'',rosterChanged:Boolean(r.changed),
   combined:combined?.calc_no||'',exported,schemes,people:new Set(saved.flatMap(s=>s.changes.map(c=>c.number))).size,oldToPay,newToPay,difference:round2(newToPay-oldToPay),
   noScheme:noScheme.map(p=>({employeeId:p.employeeId,name:p.name,payableDays:p.payableDays})),
   waiting:(await roster.waitingForRerun?.({site:r.site,month,lockedAt:r.lockedAt}))||[],laterMonths:await laterMonths(r.siteKey,month),signature};
  return {entry,r,runs,sheets};
 }

 // ---- Preview ----
 async function startPreview({month,sites=[],user}){
  if(!validMonth(month))throw fail(400,'Choose a month from November 2026.');
  await ensure();
  const role=await salary.rolesFor(user),asked=(Array.isArray(sites)?sites:[]).map(site=>canonicalSiteName(site)).filter(Boolean);
  const mine=SITES.filter(site=>role(site).view&&(!asked.length||asked.includes(canonicalSiteName(site))));
  if(!mine.length)throw fail(403,'Salary of these locations is not given to your login.');
  const by=actor(user),id=randomUUID(),at=iso();
  await recover();
  await transaction(async client=>{
   await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',['salary-rerun']);
   await refuseBusy(client);
   await client.query(`INSERT INTO mis_salary_reruns(id,month,sites,status,progress,requested_by,requested_name,requested_at,heartbeat_at) VALUES($1,$2,$3,'previewing',$4::jsonb,$5,$6,$7,$7)`,
    [id,month,mine,JSON.stringify({done:0,of:mine.length,site:''}),by.login,by.name,at]);
  });
  return {id,status:'previewing',done:background(id,()=>previewJob(id,month,mine))};
 }
 async function previewJob(id,month,sites){
  const entries=[];
  for(const [index,site] of sites.entries()){
   let entry;
   try{entry=(await buildSite({site,month,write:false})).entry;}
   catch(error){entry={site,siteKey:canonicalSiteName(site),action:'skip',reason:`The re-run could not be worked out: ${clean(error?.message||error,300)}`,schemes:[],people:0,oldToPay:0,newToPay:0,difference:0,waiting:[],laterMonths:[],exported:'',signature:''};}
   entries.push({sr:index+1,...entry});
   if(!(await beat(id,'previewing',{done:index+1,of:sites.length,site})))return;
  }
  const rerun=entries.filter(e=>e.action==='rerun'),at=iso();
  const preview={month,monthLabel:monthLabel(month),sites:entries,rerunSites:rerun.map(e=>e.site),people:sum(rerun,'people'),difference:sum(rerun,'difference')};
  await pool.query("UPDATE mis_salary_reruns SET preview=$2::jsonb,previewed_at=$3,heartbeat_at=$3,status='previewed' WHERE id=$1 AND status='previewing'",[id,JSON.stringify(preview),at]);
 }

 // ---- What the screen reads: only the sites the login may view ----
 async function status({id,month,user}){
  await ensure();
  await recover();
  let row;
  if(id){
   if(!UUID.test(String(id)))throw fail(400,'Invalid re-run reference.');
   row=await readRow(pool,id);
   if(!row)throw fail(404,'This salary re-run was not found.');
  }else{
   if(!validMonth(month))throw fail(400,'Choose a month from November 2026.');
   row=(await pool.query('SELECT * FROM mis_salary_reruns WHERE month=$1 ORDER BY requested_at DESC LIMIT 1',[month])).rows[0];
   if(!row)return {id:null,month,monthLabel:monthLabel(month),status:''};
  }
  const role=await salary.rolesFor(user),may=site=>Boolean(role(site).view),sites=(row.sites||[]).filter(may);
  if(!sites.length)throw fail(403,'Salary of these locations is not given to your login.');
  const keep=list=>(list||[]).filter(s=>may(s.site));
  const preview=row.preview&&(()=>{const shown=keep(row.preview.sites),rerun=shown.filter(s=>s.action==='rerun');return {...row.preview,sites:shown,rerunSites:rerun.map(s=>s.site),people:sum(rerun,'people'),difference:sum(rerun,'difference')};})();
  const results=siteResults(row);
  return {id:row.id,month:row.month,monthLabel:monthLabel(row.month),status:row.status,sites,requestedBy:row.requested_name||row.requested_by,requestedAt:row.requested_at,
   previewedAt:row.previewed_at,previewFresh:Boolean(row.previewed_at)&&now()-new Date(row.previewed_at).getTime()<=RERUN_PREVIEW_MINUTES*60000,previewMinutes:RERUN_PREVIEW_MINUTES,progress:row.progress||{},preview,
   reason:row.reason||'',otp:row.otp_by?{askedBy:row.otp_name||row.otp_by,askedAt:row.otp_at,sentTo:row.sent_to||[],channels:row.channels||[],expiresAt:row.expires_at,attempts:row.attempts}:null,
   usedAt:row.used_at,usedBy:row.used_by||'',finishedAt:row.finished_at,heartbeatAt:row.heartbeat_at,result:row.result||results.length?{...(row.result||{}),sites:keep(results)}:null};
 }

 // ---- The OTP to Mohit / Manish Chadda ----
 async function requestOtp({id,reason,user}){
  if(!UUID.test(String(id||'')))throw fail(400,'Invalid re-run reference.');
  if(!deliverOtp)throw fail(503,'OTP delivery is not set up on this server.');
  await ensure();
  await recover();
  const row=await readRow(pool,id);
  if(!row)throw fail(404,'This salary re-run was not found.');
  const role=await salary.rolesFor(user),rerun=(row.preview?.sites||[]).filter(s=>s.action==='rerun'),must=rerun.length?rerun.map(s=>s.site):row.sites||[];
  // Office HR or an MIS administrator (they prepare salary), or a Director, at every site the re-run changes.
  if(!must.every(site=>role(site).prepare||role(site).director))throw fail(403,'The OTP of a re-run is asked by the Office HR, an MIS administrator or a Director of every site it changes.');
  const why=clean(reason,500),by=actor(user);
  if(why.length<RERUN_REASON_MIN)throw fail(400,`Write why the month is re-run (at least ${RERUN_REASON_MIN} letters).`);
  if(row.status==='previewing')throw fail(409,'The preview is still being worked out. Wait for it to finish.');
  if(!['previewed','sent'].includes(row.status))throw fail(409,`This re-run is ${row.status}. Preview again.`);
  if(!row.previewed_at||now()-new Date(row.previewed_at).getTime()>RERUN_PREVIEW_MINUTES*60000)throw fail(409,`The preview is more than ${RERUN_PREVIEW_MINUTES} minutes old. Preview again, so the OTP is asked on the figures as they are now.`);
  if(!rerun.length)throw fail(409,'No site of this preview is to be re-run: nothing would change.');
  if(row.status==='sent'&&resendTooSoon(row.otp_at,{now:now()}))throw fail(429,'An OTP was sent to Mohit / Manish Chadda less than a minute ago. Wait before asking again.');
  const otp=generateOtp(),message=rerunOtpText({month:row.month,sites:rerun.map(s=>s.site),people:sum(rerun,'people'),difference:sum(rerun,'difference'),requestedBy:by.name,reason:why,otp});
  // The OTP's hash is written first, and only if the row is still as it was read (the same OTP time): of two requests at
  // once one writes and the other is refused before it sends anything, so the row never holds the hash of one OTP while
  // the message of another went out. No connection is held while the message is delivered.
  const otpAt=iso(),was=isoOf(row.otp_at);
  const held=(await pool.query(`UPDATE mis_salary_reruns SET status='sent',reason=$2,otp_hash=$3,expires_at=$4,attempts=0,otp_by=$5,otp_name=$6,otp_at=$7
   WHERE id=$1 AND status=$8 AND otp_at IS NOT DISTINCT FROM $9::timestamptz AND ($9::timestamptz IS NULL OR otp_at<$7::timestamptz) RETURNING id`,
   [id,why,hashOtp(id,otp),otpExpiresAt(now()),by.login,by.name,otpAt,row.status,was])).rows[0];
  if(!held)throw fail(409,'Another OTP was asked for this re-run just now, or the re-run changed. Read the screen again.');
  // A key of its own for every OTP: the Telegram outbox sends one message per key, so a second OTP is a new message.
  let delivery=null,trouble=null;
  try{delivery=await deliverOtp({logins:[...RERUN_OTP_LOGINS],message,otp,eventKey:`salary-rerun-otp:${id}:${new Date(otpAt).getTime()}`});}catch(error){trouble=error;}
  if(!delivery?.sentTo?.length){
   // Nothing went out: the row goes back to what it held (an earlier OTP still stands until its own time passes).
   await pool.query(`UPDATE mis_salary_reruns SET status=$2,reason=$3,otp_hash=$4,expires_at=$5,attempts=$6,otp_by=$7,otp_name=$8,otp_at=$9 WHERE id=$1 AND status='sent' AND otp_at=$10::timestamptz`,
    [id,row.status,row.reason,row.otp_hash,row.expires_at,row.attempts,row.otp_by,row.otp_name,row.otp_at,otpAt]);
   if(trouble)throw trouble;
   throw fail(409,('Mohit Chadda and Manish Chadda have no Telegram or mobile registered. '+(delivery?.failures||[]).join(' ')).trim());
  }
  const saved=(await pool.query(`UPDATE mis_salary_reruns SET sent_to=$2,channels=$3 WHERE id=$1 AND otp_at=$4::timestamptz RETURNING *`,[id,delivery.sentTo,delivery.channels||[],otpAt])).rows[0];
  if(!saved)throw fail(409,'This re-run changed meanwhile. Preview again.');
  return {id,status:saved.status,sentTo:saved.sent_to,channels:saved.channels,expiresAt:saved.expires_at,reason:why};
 }
 // Entered by the person who asked, or by Mohit / Manish. Wrong: counted, five at most, then the re-run lapses. Right: the run starts.
 async function verifyOtp({id,otp,user}){
  if(!UUID.test(String(id||'')))throw fail(400,'Invalid OTP reference.');
  await ensure();
  await recover();
  const by=actor(user),client=await pool.connect();
  let of=0;
  try{
   await client.query('BEGIN');
   await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',['salary-rerun']);
   const row=await readRow(client,id,true);
   if(row&&by.login!==row.otp_by&&!(row.sent_to||[]).includes(by.login))throw fail(403,'Only the person who asked, or Mohit / Manish Chadda, can enter this OTP.');
   const check=checkOtpAttempt(row?.otp_hash?{...row,status:OTP_STATE[row.status]||'cancelled'}:null,otp,{now:now()});
   if(!check.ok){
    // An OTP past its 10 minutes ends only that OTP: a new one is asked on the same preview while it is fresh. Five wrong
    // tries end the re-run: it is previewed again.
    const lapse=row?.status==='sent'&&check.status==='cancelled';
    if(row?.status==='sent'&&check.status==='sent'&&(check.attempts??row.attempts)!==row.attempts)await client.query('UPDATE mis_salary_reruns SET attempts=$2 WHERE id=$1',[id,check.attempts]);
    if(lapse)await client.query("UPDATE mis_salary_reruns SET status='lapsed',attempts=$2 WHERE id=$1",[id,check.attempts??row.attempts]);
    await client.query('COMMIT');
    throw fail(400,lapse?'Too many wrong attempts. Preview again and ask for a new OTP.':check.status==='expired'?`This OTP has expired. Ask for a new OTP${now()-new Date(row.previewed_at).getTime()>RERUN_PREVIEW_MINUTES*60000?' after previewing again':''}.`:check.message);
   }
   await refuseBusy(client);
   of=(row.preview?.sites||[]).filter(s=>s.action==='rerun').length;
   const at=iso();
   await client.query("UPDATE mis_salary_reruns SET status='running',used_at=$2,used_by=$3,attempts=$4,heartbeat_at=$2,progress=$5::jsonb WHERE id=$1",[id,at,by.login,check.attempts,JSON.stringify({done:0,of,site:''})]);
   await client.query('COMMIT');
  }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}
  finally{client.release();}
  return {id,status:'running',done:background(id,()=>runJob(id))};
 }

 // ---- The run ----
 async function runJob(id){
  const row=await readRow(pool,id);
  if(row?.status!=='running')return;
  const by={login:row.otp_by,name:row.otp_name||row.otp_by},entries=row.preview?.sites||[],todo=entries.filter(e=>e.action==='rerun').length,results=[];
  let n=0;
  for(const entry of entries){
   if(entry.action!=='rerun'){results.push(listed(entry));continue;}
   let outcome;
   try{
    // Still the job's, and alive to every other instance, before the site is worked out (sheetOf may build master lines).
    if(!(await beat(id,'running',{done:n,of:todo,site:entry.site})))throw STOPPED;
    outcome=await runSite({id,month:row.month,entry,by,reason:row.reason||'',results,progress:{done:n+1,of:todo,site:entry.site}});
   }
   catch(error){
    if(error?.stopped)return;
    // An error after the site's COMMIT went through (the connection dropped as it answered): the site's own line, written in
    // that transaction, says done. It is kept; a committed site is never listed failed.
    const committed=((await readRow(pool,id))?.result?.sites||[]).find(s=>s.site===entry.site&&s.outcome==='done');
    if(committed&&(committed.schemes||[]).some(s=>s.takeBack&&s.newCalcNo))hrLoans?.kick?.();
    outcome=committed||{...listed(entry),outcome:'failed',reason:clean(error?.message||error,500)||'The site could not be re-run.'};
   }
   results.push(outcome);
   if(!(await beat(id,'running',{done:++n,of:todo,site:entry.site},{sites:results})))return;
  }
  const at=iso();
  const done=(await pool.query("UPDATE mis_salary_reruns SET status='done',result=COALESCE(result,'{}'::jsonb)||$2::jsonb,finished_at=$3,heartbeat_at=$3 WHERE id=$1 AND status='running' RETURNING *",
   [id,JSON.stringify({sites:results}),at])).rows[0];
  if(done)await sendResult(done);
 }
 // One site: worked out again with no connection held, compared with the preview, then written in one transaction.
 // results: the sites already finished; the site's own line joins them in the re-run row inside the site's transaction, so a
 // site is listed done if and only if its transaction committed.
 async function runSite({id,month,entry,by,reason,results=[],progress={}}){
  const {entry:now_,r,runs,sheets}=await buildSite({site:entry.site,month,write:true});
  if(now_.signature!==entry.signature)return {...listed({...now_,sr:entry.sr}),outcome:'skipped',reason:RERUN_CHANGED};
  if(now_.action!=='rerun')return {...listed({...now_,sr:entry.sr}),outcome:'skipped',reason:now_.reason};
  const at=iso(),replace=now_.schemes.filter(s=>s.action==='replace'),keep=now_.schemes.filter(s=>s.action==='keep'),written={};
  let tookBack=false,lockedAt=null,outcome=null;const claimed={};
  try{
   // HR Pulse's increment arrears the new sheets pay are taken first, as a save does (paid once).
   for(const s of replace)if(salary.claimArrears)claimed[s.scheme]=await salary.claimArrears({site:r.site,month,scheme:s.scheme,sheet:sheets[s.scheme]});
   await transaction(async client=>{
    // The key Office HR's save takes: no save of this site and month in between.
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',['salary-run:'+r.siteKey+':'+month]);
    if(!(await stillRunning(client,id,true)))throw STOPPED;
    const live=await salary.liveRunsFor(client,r.siteKey,month,true),oldOf=scheme=>live.find(x=>x.scheme===scheme);
    if(runKey(live)!==runKey(runs))throw skipped(RERUN_CHANGED);
    if(bank)for(const scheme of [...SCHEMES,'ALL']){
     const file=await bank.exportedFor(client,{siteKey:r.siteKey,month,scheme});
     if(file)throw skipped(`The bank file ${file} of this month went to the bank. A month paid is not re-run.`);
    }
    ({lockedAt}=await roster.relockForRerun(client,{site:r.site,month,live:r.live,expectLockedAt:r.lockedAt,builtAt:r.builtAt,fixes:r.fixes,by,rerunId:id}));
    for(const s of replace){
     const old=oldOf(s.scheme);
     // An approved sheet is opened again first, as with the Director's reopen OTP: its bank lines and HR Pulse loan recoveries go back.
     if(s.takeBack){await approval.takeBackForRerun(client,old,{at,by,reason,rerunId:id});await client.query("UPDATE mis_salary_runs SET status='rhr_passed' WHERE id=$1",[old.id]);tookBack=true;}
     await approval.noteRerun(client,old,{by,at,remark:reason,details:{rerunId:id}});
    }
    // Every old sheet is marked replaced before the first new one is written, so a person who moved scheme is never on two
    // live sheets; writeRun then marks its own old sheet again with the same time.
    if(replace.length)await client.query('UPDATE mis_salary_runs SET replaced_at=$2,replaced_by=$3 WHERE id=ANY($1::bigint[]) AND replaced_at IS NULL',[replace.map(s=>oldOf(s.scheme).id),at,by.login]);
    for(const s of replace){
     const old=oldOf(s.scheme);
     written[s.scheme]=(await salary.writeRun(client,{site:r.site,siteKey:r.siteKey,month,scheme:s.scheme,payDate:old.pay_date,sheet:{...sheets[s.scheme],rosterLockedAt:lockedAt},by,old,rerun:{id,reason}})).calcNo;
    }
    // A sheet that came out the same keeps its number and stage; it moves to the new lock time and its trail says it was checked.
    for(const s of keep){
     const old=oldOf(s.scheme);
     await salary.moveRunLock(client,{runId:old.id,rosterLockedAt:lockedAt});
     await approval.noteRerun(client,old,{by,at,remark:reason,details:{rerunId:id},kept:true});
    }
    const out=listed({...now_,sr:entry.sr});
    outcome={...out,outcome:'done',reason:'Re-run: the roster is locked again with today\'s rules.',lockedAt,schemes:out.schemes.map(s=>({...s,newCalcNo:written[s.scheme]||''}))};
    // The site's line in the re-run row (locked above), in the same transaction: it commits or rolls back with the site.
    await client.query("UPDATE mis_salary_reruns SET result=COALESCE(result,'{}'::jsonb)||jsonb_build_object('sites',$2::jsonb),progress=$3::jsonb,heartbeat_at=$4 WHERE id=$1",
     [id,JSON.stringify([...results,outcome]),JSON.stringify(progress),iso()]);
   });
  }catch(error){
   // The arrears taken for sheets not written are freed again (the live sheets keep theirs).
   for(const [scheme,ids] of Object.entries(claimed))await salary.releaseArrears?.({site:r.site,siteKey:r.siteKey,month,scheme,ids});
   if(error?.skip)return {...listed({...now_,sr:entry.sr}),outcome:'skipped',reason:error.message};
   throw error;
  }
  // Each new sheet keeps only the arrear lines it pays.
  for(const [scheme,ids] of Object.entries(claimed))await salary.settleArrears?.({site:r.site,month,scheme,ids});
  // HR Pulse is told of the loan recoveries taken back only once they are committed.
  if(tookBack)hrLoans?.kick?.();
  return outcome;
 }
 // The record the result PDF is made from (server/services/pay-list-pdf.mjs → buildRerunResultPdf). may(site): only the
 // sites one person may view; none given: every site.
 function resultRecord(row,may=()=>true){
  const sites=siteResults(row).filter(s=>may(s.site)),done=sites.filter(s=>s.outcome==='done');
  return {id:row.id,month:row.month,monthLabel:monthLabel(row.month),sites:done.map(s=>s.site),people:done.reduce((total,s)=>total+(Number(s.people)||0),0),difference:sum(done,'difference'),
   askedBy:row.otp_name||row.otp_by,askedLogin:row.otp_by,askedAt:row.otp_at,reason:row.reason||'',sentTo:row.sent_to||[],enteredBy:row.used_by||'',
   sanctionedAt:row.used_at,sanctionedBy:sanctionedByOf(row.sent_to),siteResults:sites,note:row.result?.note||''};
 }
 // After the run is recorded done (or stopped with a site done), outside every transaction. One PDF per person, holding
 // only the sites that login may view in Salary Processing (the rule the screen's answer follows): nobody reads another
 // site's person-wise pay. Mohit Chadda, Manish Chadda and Rohit Karade get every site. A person who may view no re-run
 // site gets none. A PDF that cannot be made or sent is noted and undoes nothing.
 async function sendResult(row){
  if(!sendPdf)return;
  let patch;
  try{
   const all=resultRecord(row),logins=sanctionResultLogins(await approvers(),all.sites,{askedBy:row.otp_by,siteHr:false}),reached=[],failed=[];
   for(const login of logins){
    try{
     let record=all;
     if(!SANCTION_RESULT_NAMED_LOGINS.includes(login)){
      const role=await salary.rolesFor({login,name:login,administrator:false});
      record=resultRecord(row,site=>Boolean(role(site).view));
      if(!record.sites.length)continue;
     }
     const sent=await sendPdf({logins:[login],buffer:await buildPdf(record),filename:rerunResultFileName(record),caption:rerunResultCaption(record),eventKey:'salary-rerun-result:'+row.id});
     if(Array.isArray(sent))reached.push(...sent);
    }catch(error){failed.push(clean(error?.message||error,300)||'The result PDF could not be sent.');}
   }
   patch={pdfSentTo:reached,...(failed.length?{pdfError:reached.length?`${failed.length} of ${logins.length} people did not get it (${failed[0]})`:failed[0]}:{})};
  }catch(error){patch={pdfError:clean(error?.message||error,300)||'The result PDF could not be sent.'};}
  await pool.query("UPDATE mis_salary_reruns SET result=COALESCE(result,'{}'::jsonb)||$2::jsonb WHERE id=$1",[row.id,JSON.stringify(patch)]).catch(()=>{});
 }
 return {ensure,startPreview,status,requestOtp,verifyOtp,recover};
}

export function registerSalaryRerun(app,{rerun,requireSession,isAdministrator=session=>isMisAdministrator(session)}){
 const wrap=fn=>async(req,res,next)=>{try{res.set('Cache-Control','no-store');await fn(req,res);}catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error);}};
 const user=req=>({login:lower(req.session?.login||req.session?.name),name:String(req.session?.name||req.session?.login||'').trim(),administrator:isAdministrator(req.session)});
 const audit=(req,action,reference,details)=>{req.audit={eventType:'Payroll',module:'Salary re-run',action,targetType:'Salary',targetReference:reference,details};};
 app.post('/api/salary/rerun/preview',requireSession,wrap(async(req,res)=>{
  const body=req.body||{},month=String(body.month||''),sites=Array.isArray(body.sites)?body.sites.slice(0,50).map(site=>clean(site,80)).filter(Boolean):[];
  const started=await rerun.startPreview({month,sites,user:user(req)});
  audit(req,'Preview the salary re-run of a month',`${started.id} ${clean(month,7)}`,{sites});
  res.status(202).json({id:started.id,status:started.status});
 }));
 app.get('/api/salary/rerun',requireSession,wrap(async(req,res)=>{
  res.json(await rerun.status({id:req.query.id?String(req.query.id):'',month:String(req.query.month||''),user:user(req)}));
 }));
 app.post('/api/salary/rerun/otp',requireSession,wrap(async(req,res)=>{
  const body=req.body||{},result=await rerun.requestOtp({id:String(body.id||''),reason:body.reason,user:user(req)});
  audit(req,'Ask Mohit / Manish Chadda for the OTP to re-run salary for the month',String(result.id),{reason:result.reason,sentTo:result.sentTo,channels:result.channels});
  res.status(201).json(result);
 }));
 app.post('/api/salary/rerun/otp/verify',requireSession,wrap(async(req,res)=>{
  const result=await rerun.verifyOtp({id:String(req.body?.id||''),otp:req.body?.otp,user:user(req)});
  audit(req,'Re-run salary for the month with the OTP of Mohit / Manish Chadda',String(result.id),{status:result.status});
  res.status(202).json({id:result.id,status:result.status});
 }));
}
