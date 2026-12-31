// Salary approval, payroll steps 4, 9 and 10 (owner, 28 Nov 2026). Rules: shared/salary-approval.mjs; screen: src/salary-approval.jsx.
//
//  GET  /api/salary/review?site=&month=   the saved sheet as the reviewer sees it: holds, summary, whose turn, the trail
//  POST /api/salary/review/hold           {site,month,calcNo,number,remark}: RHR or the Director holds one salary
//  POST /api/salary/review/unhold         {site,month,calcNo,number}: the one who placed a hold takes it off, before the sheet moves on
//  POST /api/salary/review/pass           {site,month,calcNo}: RHR saves; every salary not on hold passes to the Director
//  POST /api/salary/review/approve        {site,month,calcNo}: the Director approves; every salary not on hold passes for payment
//  POST /api/salary/review/return         {site,month,calcNo,to,remark}: send the sheet back (RHR → Office HR; Director → RHR or Office HR)
//  POST /api/salary/review/otp            {site,month,calcNo,purpose,number?,reason?}: ask the Directors for an OTP, to release a
//                                         hold ('release'), to release a held salary of an approved sheet from the hold
//                                         salary ledger ('ledger'), or to open the approved sheet again ('reopen')
//  POST /api/salary/review/otp/verify     {id,otp}
//  GET  /api/salary/ledger?site=&month=   payroll step 12 (owner, 29 Nov 2026): the hold salary ledger of the approved sheet
//
// The sheet is the saved calculation of the site and month (mis_salary_runs, server/routes/salary.mjs); its status says
// who has it: saved → RHR, rhr_passed → Director, approved, or returned → Office HR. A hold belongs to the person's
// salary of that site and month, so it stands when Office HR saves the calculation again. Every step is kept in
// mis_salary_trail with the time and the user. An MIS administrator reads here and never reviews or approves.
import {idLabel} from '../../shared/trial-id.mjs';
import {randomUUID} from 'node:crypto';
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {REGION_DATA} from '../../shared/region-scope.mjs';
import {isMisAdministrator} from '../../shared/mis-admin-access.mjs';
import {employeeNumber} from '../../shared/hr-employee-master.mjs';
import {approversFor} from '../../shared/attendance-approval.mjs';
import {validMonth,monthLabel} from '../../shared/final-roster.mjs';
import {generateOtp,hashOtp,otpExpiresAt,checkOtpAttempt,resendTooSoon,OTP_TTL_MINUTES} from '../../shared/otp-approval.mjs';
import {STAGE,NO_BANK_REMARK,TRIAL_REMARK,trialLines,salaryDirectors,salaryRole,reviewSheet,noBankLines,hasTurn,turnOf,holdRefusal,removeRefusal,releaseRefusal,passRefusal,approveRefusal,returnTargets,checkReturn,checkReopen,staleRefusal,releaseOtpText,reopenOtpText} from '../../shared/salary-approval.mjs';
import {ledgerSheet,ledgerReleaseRefusal,ledgerOtpText,maskAccount,maskIfsc,payAmount} from '../../shared/salary-bank.mjs';
import {returnKind} from '../../shared/salary-notices.mjs';
import {runScheme,RUN_SCHEME_LABEL} from '../../shared/salary-calc.mjs';
import {recoveryLines} from '../../shared/salary-hr-loans.mjs';

export const SALARY_APPROVAL_SCHEMA=`
 CREATE TABLE IF NOT EXISTS mis_salary_holds(id BIGSERIAL PRIMARY KEY,site_key TEXT NOT NULL,site TEXT NOT NULL,month TEXT NOT NULL,employee_number TEXT NOT NULL,employee_name TEXT NOT NULL DEFAULT '',
  remark TEXT NOT NULL,held_role TEXT NOT NULL CHECK(held_role IN ('RHR','Director')),held_by TEXT NOT NULL,held_name TEXT NOT NULL DEFAULT '',held_at TIMESTAMPTZ NOT NULL,calc_no TEXT NOT NULL,to_pay INTEGER NOT NULL DEFAULT 0,
  fixed_at TIMESTAMPTZ,ended_at TIMESTAMPTZ,ended_how TEXT CHECK(ended_how IN ('removed','released')),ended_by TEXT,ended_name TEXT,otp_id UUID);
 ALTER TABLE mis_salary_holds ADD COLUMN IF NOT EXISTS auto BOOLEAN NOT NULL DEFAULT FALSE;
 ALTER TABLE mis_salary_holds ADD COLUMN IF NOT EXISTS ledger BOOLEAN NOT NULL DEFAULT FALSE;
 ALTER TABLE mis_salary_holds ADD COLUMN IF NOT EXISTS scheme TEXT NOT NULL DEFAULT 'ALL';
 DROP INDEX IF EXISTS mis_salary_holds_live;
 CREATE UNIQUE INDEX IF NOT EXISTS mis_salary_holds_live_scheme ON mis_salary_holds(site_key,month,scheme,employee_number) WHERE ended_at IS NULL;
 CREATE TABLE IF NOT EXISTS mis_salary_trail(id BIGSERIAL PRIMARY KEY,site_key TEXT NOT NULL,site TEXT NOT NULL,month TEXT NOT NULL,calc_no TEXT NOT NULL,action TEXT NOT NULL,role TEXT NOT NULL DEFAULT '',
  by_login TEXT NOT NULL,by_name TEXT NOT NULL DEFAULT '',at TIMESTAMPTZ NOT NULL,employee_number TEXT,employee_name TEXT,remark TEXT NOT NULL DEFAULT '',details JSONB NOT NULL DEFAULT '{}'::jsonb);
 CREATE INDEX IF NOT EXISTS mis_salary_trail_month ON mis_salary_trail(site_key,month,at);
 ALTER TABLE mis_salary_trail ADD COLUMN IF NOT EXISTS scheme TEXT NOT NULL DEFAULT 'ALL';
 CREATE TABLE IF NOT EXISTS mis_salary_otps(id UUID PRIMARY KEY,purpose TEXT NOT NULL CHECK(purpose IN ('release','reopen')),site_key TEXT NOT NULL,site TEXT NOT NULL,month TEXT NOT NULL,calc_no TEXT NOT NULL,
  hold_id BIGINT,employee_number TEXT,employee_name TEXT,reason TEXT NOT NULL DEFAULT '',requested_by TEXT NOT NULL,requested_name TEXT,sent_to TEXT[] NOT NULL,channels TEXT[] NOT NULL DEFAULT '{}',otp_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'sent',requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),used_at TIMESTAMPTZ,used_by TEXT);
 ALTER TABLE mis_salary_otps ADD COLUMN IF NOT EXISTS ledger BOOLEAN NOT NULL DEFAULT FALSE;
 ALTER TABLE mis_salary_otps ADD COLUMN IF NOT EXISTS bank JSONB;
 ALTER TABLE mis_salary_otps ADD COLUMN IF NOT EXISTS scheme TEXT NOT NULL DEFAULT 'ALL';
 CREATE INDEX IF NOT EXISTS mis_salary_otps_month ON mis_salary_otps(site_key,month,requested_at DESC);`;

const SITES=REGION_DATA.flatMap(region=>region.sites);
const fail=(status,message)=>Object.assign(new Error(message),{status});
const TRIAL_SQL="SELECT record_data FROM master_records WHERE master_name='Employee master' AND record_data->>'hrTrial'='true'";
// master_records belongs to the server, not to this module: without it nobody is on trial.
const trialNumbers=async db=>(await db.query("SELECT to_regclass('master_records') AS found")).rows[0]?.found
 ?new Set((await db.query(TRIAL_SQL)).rows.map(row=>recordNumber(row.record_data)).filter(Boolean)):new Set();
const lower=value=>String(value||'').trim().toLowerCase();
const clean=(value,max)=>String(value??'').replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
const knownSite=value=>SITES.find(name=>canonicalSiteName(name)===canonicalSiteName(value))||'';
const RUN='id,calc_no,site_key,site,month,scheme,pay_date::text AS pay_date,status,totals,lines,roster_locked_at,saved_by,saved_name,saved_at';
const holdOut=row=>row&&{id:Number(row.id),number:row.employee_number,name:row.employee_name,remark:row.remark,role:row.held_role,by:row.held_name||row.held_by,byLogin:row.held_by,at:row.held_at,fixed:Boolean(row.fixed_at),calcNo:row.calc_no,auto:Boolean(row.auto)};
// A release asked from the hold salary ledger is kept as a release with `ledger` set; the screen knows it as 'ledger'.
const otpOut=row=>row&&{id:row.id,purpose:row.ledger?'ledger':row.purpose,number:row.employee_number||'',name:row.employee_name||'',reason:row.reason,sentTo:row.sent_to||[],channels:row.channels||[],expiresAt:row.expires_at,requestedAt:row.requested_at,requestedBy:row.requested_name||row.requested_by,
 paidTo:row.bank?`${row.bank.bankName?row.bank.bankName+' ':''}a/c ${maskAccount(row.bank.accountNo)} · IFSC ${maskIfsc(row.bank.ifsc)}`:''};
const trailOut=row=>({at:row.at,action:row.action,calcNo:row.calc_no,role:row.role,by:row.by_name||row.by_login,employeeId:row.employee_number?idLabel('CMPL',row.employee_number):'',name:row.employee_name||'',remark:row.remark||'',details:row.details||{}});

// salary: the salary module (its ensure() makes mis_salary_runs). roster: the Final Attendance Roster (monthLocked,
// siteRoster). approvers(): the attendance approvers ([{level,scope,login}]); Level 4 are the Directors who get the OTP.
// deliverOtp({logins,message,otp,eventKey}) → {sentTo,channels,failures}.
// bank: the Finance bank file (server/routes/salary-bank.mjs). The approval writes the lines it pays, a release from the
// hold salary ledger writes its own, and a sheet whose bank file was exported is not opened again.
// notices: the Telegram notice of each salary stage (server/routes/salary-notices.mjs), written in the stage's transaction.
// hrLoans: HR Pulse's loans (server/routes/salary-hr-loans.mjs; owner, 1 Dec 2026). The Director's approval queues what the
// passing salaries deducted for them, a release from the hold salary ledger queues that salary's, and opening the approved
// sheet again queues taking it all back; each is written in the stage's transaction and sent to HR Pulse after it.
export function createSalaryApproval({pool,salary,roster,approvers=async()=>[],deliverOtp=null,bank=null,notices=null,hrLoans=null,now=()=>Date.now()}){
 let schema=null;
 const ensure=()=>schema??=Promise.resolve(salary?.ensure?.()).then(()=>pool.query(SALARY_APPROVAL_SCHEMA)).then(()=>bank?.ensure?.()).then(()=>hrLoans?.ensure?.()).catch(error=>{schema=null;throw error;});
 const loanSync=(client,run,action,lines=[])=>hrLoans?.queue(client,{run:run.id,calcNo:run.calc_no,site:run.site,month:run.month,action,lines});
 const iso=()=>new Date(now()).toISOString();
 const transaction=async fn=>{const client=await pool.connect();try{await client.query('BEGIN');const result=await fn(client);await client.query('COMMIT');return result;}catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}finally{client.release();}};
 // A sheet is the calculation of one site, month and salary scheme (HPC, FIX, or ALL for one saved before the split).
 const place=(site,month,scheme)=>{
  const name=knownSite(site),which=runScheme(scheme);
  if(!name)throw fail(400,'Choose a location.');
  if(!validMonth(month))throw fail(400,'Choose a month from November 2026.');
  if(!which)throw fail(400,'Choose the salary scheme.');
  return {site:name,siteKey:canonicalSiteName(name),month,scheme:which};
 };
 const schemeName=at=>RUN_SCHEME_LABEL[at.scheme]||'';
 const roleAt=async(user,site)=>salaryRole(await approvers(),user.login,site,user.administrator);
 const viewer=async(user,site)=>{const role=await roleAt(user,site);if(!role.view)throw fail(403,`Salary of ${site} is not given to your login.`);return role;};
 const stop=(message,turn=true)=>fail(!turn?403:/^(Write|Choose) /.test(message)?400:409,message);
 const liveRun=async(db,at,forUpdate=false)=>(await db.query(`SELECT ${RUN} FROM mis_salary_runs WHERE site_key=$1 AND month=$2 AND scheme=$3 AND replaced_at IS NULL${forUpdate?' FOR UPDATE':''}`,[at.siteKey,at.month,at.scheme])).rows[0]||null;
 // The sheet the reviewer has open must still be the saved one: Office HR may have saved again meanwhile.
 const current=async(db,at,calcNo,forUpdate=true)=>{
  const run=await liveRun(db,at,forUpdate),open=clean(calcNo,20).toUpperCase();
  if(!run)throw fail(404,`No ${schemeName(at)} salary calculation is saved for ${at.site}, ${monthLabel(at.month)}.`);
  if(!open)throw fail(400,'Open the salary sheet again.');
  if(open!==run.calc_no)throw fail(409,`This sheet was saved again as ${run.calc_no}. Open it again.`);
  return run;
 };
 const liveHolds=async(db,at)=>(await db.query('SELECT * FROM mis_salary_holds WHERE site_key=$1 AND month=$2 AND scheme=$3 AND ended_at IS NULL ORDER BY held_at,id',[at.siteKey,at.month,at.scheme])).rows;
 const liveHold=async(db,at,number)=>(await db.query('SELECT * FROM mis_salary_holds WHERE site_key=$1 AND month=$2 AND scheme=$3 AND employee_number=$4 AND ended_at IS NULL',[at.siteKey,at.month,at.scheme,number])).rows[0]||null;
 const actor=user=>({login:lower(user.login),name:clean(user.name,80)||lower(user.login)});
 const note=(db,run,{action,role='',by,at,person=null,remark='',details={}})=>db.query(`INSERT INTO mis_salary_trail(site_key,site,month,scheme,calc_no,action,role,by_login,by_name,at,employee_number,employee_name,remark,details)
  VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb)`,[run.site_key,run.site,run.month,run.scheme||'ALL',run.calc_no,action,role,by.login,by.name,at,person?.number||null,person?.name||null,remark,JSON.stringify(details)]);
 // A hold can be taken off by the one who placed it only until the sheet moves on; then it is saved.
 const fixHolds=(db,run,at)=>db.query('UPDATE mis_salary_holds SET fixed_at=$4 WHERE site_key=$1 AND month=$2 AND scheme=$3 AND ended_at IS NULL AND fixed_at IS NULL',[run.site_key,run.month,run.scheme,at]);
 const cancelOtps=(db,run)=>db.query("UPDATE mis_salary_otps SET status='cancelled' WHERE site_key=$1 AND month=$2 AND scheme=$3 AND status='sent'",[run.site_key,run.month,run.scheme]);
 // When the roster of the sheet was locked, as it stands now: null when it is not locked.
 async function rosterLock(at){
  if(!(await roster.monthLocked({site:at.site,month:at.month})))return null;
  const sheet=await roster.siteRoster({site:at.site,month:at.month});
  return sheet?.locked?sheet.lockedAt||sheet.state?.lockedAt||null:null;
 }
 const stale=async(at,run)=>{
  const liveLock=await rosterLock(at);
  // A locked roster that does not say when it was locked cannot be compared; the lock itself is what matters.
  if(liveLock===null&&await roster.monthLocked({site:at.site,month:at.month}))return '';
  return staleRefusal({calcNo:run.calc_no,site:at.site,month:at.month,savedLock:run.roster_locked_at,liveLock});
 };
 const figures=summary=>({employees:summary.employees,passing:summary.passing,passAmount:summary.passAmount,onHold:summary.onHold,holdAmount:summary.holdAmount});

 async function trailOf(at){
  const [steps,saves]=await Promise.all([pool.query('SELECT * FROM mis_salary_trail WHERE site_key=$1 AND month=$2 AND scheme=$3 ORDER BY at,id',[at.siteKey,at.month,at.scheme]),
   pool.query('SELECT calc_no,saved_by,saved_name,saved_at,totals FROM mis_salary_runs WHERE site_key=$1 AND month=$2 AND scheme=$3 AND calc_no IS NOT NULL ORDER BY saved_at,id',[at.siteKey,at.month,at.scheme])]);
  const saved=saves.rows.map(row=>({at:row.saved_at,action:'saved',calcNo:row.calc_no,role:'',by:row.saved_name||row.saved_by,employeeId:'',name:'',remark:'',details:{employees:row.totals?.employees,toPay:row.totals?.toPay}}));
  return [...saved,...steps.rows.map(trailOut)].sort((a,b)=>new Date(a.at)-new Date(b.at));
 }
 async function review({site,month,scheme,user}){
  const at=place(site,month,scheme),role=await viewer(user,at.site);
  await ensure();
  const saved=await liveRun(pool,at),run=salary?.fillRunBanks?await salary.fillRunBanks(saved):saved,trail=await trailOf(at);
  if(!run)return {site:at.site,month,monthLabel:monthLabel(month),scheme:at.scheme,schemeLabel:schemeName(at),role,run:null,trail};
  const holds=(await liveHolds(pool,at)).map(holdOut),sheet=reviewSheet(run.lines,holds),turn=hasTurn(run.status,role);
  const trial=run.status==='approved'?new Set():await trialNumbers(pool);
  const outOfDate=run.status==='approved'?'':await stale(at,run);
  const requests=(await pool.query("SELECT * FROM mis_salary_otps WHERE site_key=$1 AND month=$2 AND calc_no=$3 AND status='sent' AND expires_at>$4 ORDER BY requested_at DESC",[at.siteKey,month,run.calc_no,iso()])).rows.map(otpOut);
  const last=[...trail].reverse().find(step=>['sent-back','rhr-passed','approved','reopened','re-run-reopened','saved'].includes(step.action)&&step.calcNo===run.calc_no);
  const approval=[...trail].reverse().find(step=>step.action==='approved'&&step.calcNo===run.calc_no);
  const exported=run.status==='approved'&&bank?await bank.exportedFor(pool,at):'';
  // A warning only (it refuses nothing): the fixes that wait for the re-run are not in this pay. Not read: no warning.
  const waits=Number(await Promise.resolve().then(()=>roster?.waitingCount?.({site:at.site,month})).catch(()=>0))||0;
  return {site:at.site,month,monthLabel:monthLabel(month),scheme:at.scheme,schemeLabel:schemeName(at),role,trail,exported,waitingFixes:waits,waitingPaid:waits>0&&Boolean(await bank?.paidFor?.({site:at.site,month})),
   run:{calcNo:run.calc_no,status:run.status,stage:STAGE[run.status]||run.status,turn:turnOf(run.status),payDate:run.pay_date,savedBy:run.saved_name||run.saved_by,savedAt:run.saved_at,
    approvedBy:run.status==='approved'?approval?.by||'':'',approvedAt:run.status==='approved'?approval?.at||null:null},
   rows:sheet.rows.map(row=>({...row,...(trial.has(row.number)?{trial:true}:{}),hold:row.hold&&{...row.hold,mine:!row.hold.fixed&&row.hold.byLogin===lower(user.login),byLogin:undefined}})),summary:sheet.summary,
   sentBack:last?.action==='sent-back'?{by:last.by,role:last.role,at:last.at,remark:last.remark,to:last.details?.to||''}:null,stale:outOfDate,
   can:{hold:turn,pass:!passRefusal({status:run.status,role}),approve:!approveRefusal({status:run.status,role}),returnTo:returnTargets(run.status,role),release:run.status==='rhr_passed'&&role.director,reopen:run.status==='approved'&&role.view&&!exported},
   directors:salaryDirectors(await approvers(),at.site),requests};
 }

 async function hold({site,month,scheme,calcNo,number,remark,user}){
  const at=place(site,month,scheme),role=await viewer(user,at.site),no=employeeNumber(number),by=actor(user),at_=iso();
  await ensure();
  return transaction(async client=>{
   const run=await current(client,at,calcNo),line=(run.lines||[]).find(l=>String(l.number)===String(no)),held=no?await liveHold(client,at,no):null;
   const refusal=holdRefusal({status:run.status,role,remark,onSheet:Boolean(line),held:Boolean(held)});
   if(refusal)throw stop(refusal,hasTurn(run.status,role));
   const why=clean(remark,300),level=turnOf(run.status);
   await client.query(`INSERT INTO mis_salary_holds(site_key,site,month,scheme,employee_number,employee_name,remark,held_role,held_by,held_name,held_at,calc_no,to_pay) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [at.siteKey,at.site,month,at.scheme,String(line.number),line.name,why,level,by.login,by.name,at_,run.calc_no,Math.round(Number(line.toPay)||0)]);
   await note(client,run,{action:'held',role:level,by,at:at_,person:line,remark:why,details:{toPay:line.toPay}});
   return {site:at.site,month,calcNo:run.calc_no,employeeId:line.employeeId,name:line.name,remark:why,role:level,toPay:line.toPay};
  });
 }
 async function unhold({site,month,scheme,calcNo,number,user}){
  const at=place(site,month,scheme),role=await viewer(user,at.site),no=employeeNumber(number),by=actor(user),at_=iso();
  await ensure();
  return transaction(async client=>{
   const run=await current(client,at,calcNo),held=no?await liveHold(client,at,no):null;
   const refusal=removeRefusal({status:run.status,role,hold:holdOut(held),login:by.login});
   if(refusal)throw stop(refusal,!held||hasTurn(run.status,role));
   await client.query("UPDATE mis_salary_holds SET ended_at=$2,ended_how='removed',ended_by=$3,ended_name=$4 WHERE id=$1",[held.id,at_,by.login,by.name]);
   await note(client,run,{action:'hold-removed',role:turnOf(run.status),by,at:at_,person:{number:held.employee_number,name:held.employee_name},remark:held.remark});
   return {site:at.site,month,calcNo:run.calc_no,employeeId:idLabel('CMPL',held.employee_number),name:held.employee_name};
  });
 }
 // RHR's Save and the Director's Approve: every salary not on hold passes on. The roster must still be the one the sheet was made from.
 const move=(refusalOf,status,action,level)=>async function({site,month,scheme,calcNo,user}){
  const at=place(site,month,scheme),role=await viewer(user,at.site),by=actor(user),at_=iso();
  await ensure();
  return transaction(async client=>{
   const run=await current(client,at,calcNo),refusal=refusalOf({status:run.status,role});
   if(refusal)throw stop(refusal,role[level]);
   const outOfDate=await stale(at,run);
   if(outOfDate)throw fail(409,outOfDate);
   const {summary}=reviewSheet(run.lines,(await liveHolds(client,at)).map(holdOut));
   await client.query('UPDATE mis_salary_runs SET status=$2 WHERE id=$1',[run.id,status]);
   await fixHolds(client,run,at_);
   await note(client,run,{action,role:turnOf(run.status),by,at:at_,details:figures(summary)});
   if(status==='rhr_passed')await notices?.queue(client,{site:at.site,siteKey:at.siteKey,month,calcNo:run.calc_no,kind:'passed',actor:by.login,details:{by:by.name,scheme:schemeName(at),...figures(summary)}});
   return {site:at.site,month,calcNo:run.calc_no,status,stage:STAGE[status],...figures(summary)};
  });
 };
 const pass=move(passRefusal,'rhr_passed','rhr-passed','rhr');
 // The Director approves: every salary not on hold passes for payment. Owner, 29 Nov 2026: a passing salary with no
 // bank account no. or IFSC is put on hold by the system ("Hold them automatically", NO_BANK_REMARK) and waits in the
 // hold salary ledger; every other salary not on hold gets its line for the Finance bank file (bank.onApproved).
 async function approve({site,month,scheme,calcNo,user}){
  const at=place(site,month,scheme),role=await viewer(user,at.site),by=actor(user),at_=iso();
  await ensure();
  // The accounts the RHR approved in HR Pulse up to this moment, before the payments are fixed (owner, 31 Dec 2026).
  await salary?.takeApprovedBanks?.({fresh:true});
  const approved=await transaction(async client=>{
   let run=await current(client,at,calcNo);
   const refusal=approveRefusal({status:run.status,role});
   if(refusal)throw stop(refusal,role.director);
   const outOfDate=await stale(at,run);
   if(outOfDate)throw fail(409,outOfDate);
   // An account entered after the sheet was saved is on it before anybody is held for having none.
   if(salary?.fillRunBanks)run=await salary.fillRunBanks(run,client);
   // The system's holds: trial candidates first (their own remark), then everyone left without a bank account.
   const autoHold=async(lines,remark)=>{
    const list=lines.map(line=>({number:String(line.number),name:String(line.name||''),toPay:Math.round(Number(line.toPay)||0)}));
    if(!list.length)return 0;
    // One statement each for the holds and their trail lines: a site's first month can have hundreds of them.
    await client.query(`INSERT INTO mis_salary_holds(site_key,site,month,scheme,employee_number,employee_name,remark,held_role,held_by,held_name,held_at,calc_no,to_pay,fixed_at,auto)
     SELECT $1::text,$2::text,$3::text,$10::text,t.number,t.name,$4::text,'Director',$5::text,$6::text,$7::timestamptz,$8::text,t."toPay",$7::timestamptz,TRUE FROM jsonb_to_recordset($9::jsonb) AS t(number text,name text,"toPay" integer)`,
     [at.siteKey,at.site,month,remark,by.login,by.name,at_,run.calc_no,JSON.stringify(list),at.scheme]);
    await client.query(`INSERT INTO mis_salary_trail(site_key,site,month,scheme,calc_no,action,role,by_login,by_name,at,employee_number,employee_name,remark,details)
     SELECT $1::text,$2::text,$3::text,$10::text,$4::text,'auto-held','System',$5::text,$6::text,$7::timestamptz,t.number,t.name,$8::text,jsonb_build_object('toPay',t."toPay") FROM jsonb_to_recordset($9::jsonb) AS t(number text,name text,"toPay" integer)`,
     [at.siteKey,at.site,month,run.calc_no,by.login,by.name,at_,remark,JSON.stringify(list),at.scheme]);
    return list.length;
   };
   const trialHeld=await autoHold(trialLines(run.lines,(await liveHolds(client,at)).map(holdOut),await trialNumbers(client)),TRIAL_REMARK);
   const noBank=await autoHold(noBankLines(run.lines,(await liveHolds(client,at)).map(holdOut)),NO_BANK_REMARK);
   const holds=(await liveHolds(client,at)).map(holdOut),{summary}=reviewSheet(run.lines,holds);
   await client.query('UPDATE mis_salary_runs SET status=$2 WHERE id=$1',[run.id,'approved']);
   await fixHolds(client,run,at_);
   const paid=bank?await bank.onApproved(client,run,holds,{at:at_,by}):{bankEmployees:0,bankTotal:0,nothingToPay:0};
   const details={...figures(summary),autoHeld:noBank,...(trialHeld?{trialHeld}:{}),...paid};
   await note(client,run,{action:'approved',role:'Director',by,at:at_,details});
   if(paid.bankEmployees>0)await notices?.queue(client,{site:at.site,siteKey:at.siteKey,month,calcNo:run.calc_no,kind:'approved',actor:by.login,details:{by:by.name,scheme:schemeName(at),bankEmployees:paid.bankEmployees,bankTotal:paid.bankTotal}});
   // HR Pulse's loans: what the salaries not on hold deducted is now recovered there.
   await loanSync(client,run,'record',recoveryLines(run.lines,{skip:new Set(holds.map(h=>String(h.number)))}));
   return {site:at.site,month,calcNo:run.calc_no,status:'approved',stage:STAGE.approved,...details};
  });
  hrLoans?.kick?.();
  return approved;
 }
 async function sendBack({site,month,scheme,calcNo,to,remark,user}){
  const at=place(site,month,scheme),role=await viewer(user,at.site),by=actor(user),at_=iso();
  await ensure();
  return transaction(async client=>{
   const run=await current(client,at,calcNo),check=checkReturn({status:run.status,role,to,remark});
   if(check.error)throw stop(check.error,hasTurn(run.status,role));
   await client.query('UPDATE mis_salary_runs SET status=$2 WHERE id=$1',[run.id,check.status]);
   await fixHolds(client,run,at_);
   await cancelOtps(client,run);
   await note(client,run,{action:'sent-back',role:turnOf(run.status),by,at:at_,remark:check.remark,details:{to:check.toLabel}});
   await notices?.queue(client,{site:at.site,siteKey:at.siteKey,month,calcNo:run.calc_no,kind:returnKind(check.status),actor:by.login,details:{by:by.name,scheme:schemeName(at),role:turnOf(run.status),remark:check.remark}});
   return {site:at.site,month,calcNo:run.calc_no,status:check.status,stage:STAGE[check.status],to:check.toLabel,remark:check.remark};
  });
 }

 // ---- Director's OTP: to release a hold, or to open the approved sheet again ----
 // purpose: 'release' (a hold, while the sheet is with the Director), 'ledger' (a held salary of an approved sheet,
 // from the hold salary ledger of step 12) or 'reopen' (the approved sheet).
 async function requestOtp({site,month,scheme,calcNo,purpose,number,reason,user,deliver=null}){
  const at=place(site,month,scheme),role=await viewer(user,at.site),by=actor(user),asked=String(purpose||''),ledger=asked==='ledger',kind=ledger?'release':asked;
  if(!['release','reopen'].includes(kind))throw fail(400,'Choose what the OTP is for.');
  // deliver: another way to send it for this one request (HR Pulse's CALIBER HR bot); else this server's.
  const send=deliver||deliverOtp;
  if(!send)throw fail(503,'OTP delivery is not set up on this server.');
  await ensure();
  const run=await current(pool,at,calcNo,false);
  let held=null,line=null,why='',paidTo=null;
  if(kind==='release'){
   const no=employeeNumber(number);
   held=no?await liveHold(pool,at,no):null;
   line=(run.lines||[]).find(l=>String(l.number)===String(no))||null;
   if(ledger){
    // The account is the one the salary master holds today; it is kept with the request, so the salary is paid to
    // the account the Director's message named.
    paidTo=held&&line&&bank&&salary?.masterBank?await salary.masterBank(line.number):null;
    const refusal=!bank?'The bank file is not set up on this server.':ledgerReleaseRefusal({status:run.status,role,hold:holdOut(held),line,bank:paidTo});
    if(refusal)throw stop(refusal,run.status!=='approved'||!held||role.rhr||role.director);
   }else{
    const refusal=releaseRefusal({status:run.status,role,hold:holdOut(held)});
    if(refusal)throw stop(refusal,!held||run.status!=='rhr_passed'||role.director);
    if(!line)throw fail(409,'This employee is not on the salary sheet.');
   }
  }else{
   const check=checkReopen({status:run.status,role,reason,exported:run.status==='approved'&&bank?await bank.exportedFor(pool,at):''});
   if(check.error)throw stop(check.error);
   why=check.reason;
  }
  // Level 4 of the location and the named Directors (shared/salary-approval.mjs), so there is always someone to ask.
  const directors=salaryDirectors(await approvers(),at.site);
  const live=(await pool.query("SELECT * FROM mis_salary_otps WHERE site_key=$1 AND month=$2 AND scheme=$5 AND purpose=$3 AND COALESCE(hold_id,0)=$4 AND status='sent' ORDER BY requested_at DESC LIMIT 1",[at.siteKey,month,kind,held?.id||0,at.scheme])).rows[0];
  if(live&&resendTooSoon(live.requested_at,{now:now()}))throw fail(429,'An OTP was sent to the Directors less than a minute ago. Wait before asking again.');
  const id=randomUUID(),otp=generateOtp(),heldBy=held?`${held.auto?'System, at the approval by ':''}${held.held_name||held.held_by}${held.auto?'':', '+held.held_role}`:'';
  const message=kind==='reopen'?reopenOtpText({site:at.site,month,calcNo:run.calc_no,requestedBy:by.name,reason:why,otp,minutes:OTP_TTL_MINUTES})
   :ledger?ledgerOtpText({site:at.site,month,calcNo:run.calc_no,employeeId:line.employeeId,name:line.name,toPay:payAmount(line),remark:held.remark,heldBy,accountNo:paidTo.accountNo,ifsc:paidTo.ifsc,bankName:paidTo.bankName,requestedBy:by.name,otp,minutes:OTP_TTL_MINUTES})
   :releaseOtpText({site:at.site,month,calcNo:run.calc_no,employeeId:line.employeeId,name:line.name,toPay:line.toPay,remark:held.remark,heldBy,requestedBy:by.name,otp,minutes:OTP_TTL_MINUTES});
  const delivery=await send({logins:directors,message,otp,eventKey:`salary-${ledger?'ledger-release':kind}-otp:${id}`,request:{id,kind,ledger,site:at.site,month,monthLabel:monthLabel(month),calcNo:run.calc_no,holdId:held?Number(held.id):null,
   employeeId:line?.employeeId||'',name:line?.name||'',toPay:line?Math.round(Number(line.toPay)||0):0,remark:held?.remark||'',heldBy,requestedBy:by.name}});
  if(!delivery?.sentTo?.length)throw fail(409,(`The Directors of ${at.site} have no Telegram or mobile registered. `+(delivery?.failures||[]).join(' ')).trim());
  if(live)await pool.query("UPDATE mis_salary_otps SET status='cancelled' WHERE id=$1 AND status='sent'",[live.id]);
  const saved=(await pool.query(`INSERT INTO mis_salary_otps(id,purpose,site_key,site,month,calc_no,hold_id,employee_number,employee_name,reason,requested_by,requested_name,sent_to,channels,otp_hash,expires_at,requested_at,ledger,bank,scheme)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19::jsonb,$20) RETURNING *`,[id,kind,at.siteKey,at.site,month,run.calc_no,held?.id||null,held?.employee_number||null,held?.employee_name||null,kind==='release'?held.remark:why,
   by.login,by.name,delivery.sentTo,delivery.channels||[],hashOtp(id,otp),otpExpiresAt(now()),iso(),ledger,paidTo?JSON.stringify({accountNo:paidTo.accountNo,ifsc:paidTo.ifsc,bankName:paidTo.bankName||''}):null,at.scheme])).rows[0];
  await note(pool,run,{action:kind==='reopen'?'reopen-asked':ledger?'ledger-release-asked':'release-asked',role:role.director?'Director':role.rhr?'RHR':role.officeHr?'Office HR':'MIS administrator',by,at:saved.requested_at,
   person:held?{number:held.employee_number,name:held.employee_name}:null,remark:kind==='release'?held.remark:why,details:{sentTo:delivery.sentTo,...(paidTo?{paidTo:`a/c ${maskAccount(paidTo.accountNo)} · IFSC ${maskIfsc(paidTo.ifsc)}`}:{})}});
  return otpOut(saved);
 }
 // The OTP entered by the one who asked, or by a Director it was sent to. Wrong: counted, five at most.
 // Cancel a waiting OTP request (owner, 7 Dec 2026): by the person who asked or a Director it was sent to; the OTP stops working at once.
 // The hold, the sheet and the trail of what was done stay as they are: nothing was changed before the OTP.
 async function cancelOtp({id,user}){
  if(!/^[0-9a-f-]{36}$/i.test(String(id||'')))throw fail(400,'Invalid OTP reference.');
  await ensure();
  const by=actor(user),row=(await pool.query('SELECT * FROM mis_salary_otps WHERE id=$1',[id])).rows[0];
  if(!row)throw fail(404,'This OTP request was not found.');
  if(by.login!==row.requested_by&&!(row.sent_to||[]).includes(by.login))throw fail(403,'Only the person who asked, or a Director it was sent to, can cancel this OTP request.');
  const gone=(await pool.query("UPDATE mis_salary_otps SET status='cancelled' WHERE id=$1 AND status='sent' RETURNING id",[id])).rows[0];
  if(!gone)throw fail(409,'This request is no longer waiting: it was used, replaced or cancelled already.');
  return {...otpOut(row),site:row.site,month:row.month,calcNo:row.calc_no,cancelled:true};
 }
 async function verifyOtp({id,otp,user}){
  if(!/^[0-9a-f-]{36}$/i.test(String(id||'')))throw fail(400,'Invalid OTP reference.');
  await ensure();
  const by=actor(user),at_=iso(),client=await pool.connect();
  try{
   await client.query('BEGIN');
   const row=(await client.query('SELECT * FROM mis_salary_otps WHERE id=$1 FOR UPDATE',[id])).rows[0];
   if(row&&by.login!==row.requested_by&&!(row.sent_to||[]).includes(by.login))throw fail(403,'Only the person who asked, or a Director, can enter this OTP.');
   const check=checkOtpAttempt(row,otp,{now:now()});
   if(!check.ok){
    if(row&&check.status!=='missing'&&(check.status!==row.status||(check.attempts??row.attempts)!==row.attempts))await client.query('UPDATE mis_salary_otps SET status=$2,attempts=$3 WHERE id=$1',[row.id,check.status,check.attempts??row.attempts]);
    await client.query('COMMIT');
    throw fail(400,check.message);
   }
   const at={site:row.site,siteKey:row.site_key,month:row.month,scheme:row.scheme||'ALL'},run=await liveRun(client,at,true);
   const lapse=async message=>{await client.query("UPDATE mis_salary_otps SET status='cancelled' WHERE id=$1",[row.id]);await client.query('COMMIT');throw fail(409,message);};
   if(!run||run.calc_no!==row.calc_no)await lapse(`The sheet ${row.calc_no} was saved again. Ask for a new OTP on the sheet as it is now.`);
   const details={approvedBy:row.sent_to||[],askedBy:row.requested_name||row.requested_by,enteredBy:by.name,otpId:row.id};
   let result;
   if(row.purpose==='release'&&row.ledger){
    // Step 12: a held salary of the approved sheet is released from the ledger and goes to Finance in the next bank file.
    const held=(await client.query('SELECT * FROM mis_salary_holds WHERE id=$1 AND ended_at IS NULL FOR UPDATE',[row.hold_id])).rows[0];
    if(!held)await lapse('This salary is not on hold any more.');
    if(run.status!=='approved')await lapse('This sheet is not approved any more. Ask for a new OTP once it is approved again.');
    const line=(run.lines||[]).find(l=>String(l.number)===String(held.employee_number));
    if(!bank||!line||!row.bank?.accountNo||!row.bank?.ifsc)await lapse('This salary cannot be released as it stands now. Ask for a new OTP from the hold salary ledger.');
    await client.query("UPDATE mis_salary_holds SET ended_at=$2,ended_how='released',ended_by=$3,ended_name=$4,otp_id=$5,ledger=TRUE WHERE id=$1",[held.id,at_,row.requested_by,row.requested_name||row.requested_by,row.id]);
    const pay=await bank.onLedgerReleased(client,run,held,line,row.bank,{at:at_,by:{login:row.requested_by,name:row.requested_name||row.requested_by}});
    await note(client,run,{action:'ledger-released',role:'Director\'s OTP',by:{login:row.requested_by,name:row.requested_name||row.requested_by},at:at_,person:{number:held.employee_number,name:held.employee_name},remark:held.remark,
     details:{...details,heldBy:held.held_name||held.held_by,heldRole:held.held_role,toPay:pay.amount,paidTo:`a/c ${maskAccount(pay.accountNo)} · IFSC ${maskIfsc(pay.ifsc)}`}});
    await notices?.queue(client,{site:row.site,siteKey:row.site_key,month:row.month,calcNo:run.calc_no,kind:'released',actor:by.login,details:{scheme:schemeName(at),name:held.employee_name,amount:pay.amount}});
    // The released salary's HR Pulse loans are recovered now.
    await loanSync(client,run,'record',recoveryLines([line]));
    result={purpose:'ledger',site:row.site,month:row.month,calcNo:run.calc_no,employeeId:idLabel('CMPL',held.employee_number),name:held.employee_name,remark:held.remark,toPay:pay.amount,directors:row.sent_to||[]};
   }else if(row.purpose==='release'){
    const held=(await client.query('SELECT * FROM mis_salary_holds WHERE id=$1 AND ended_at IS NULL FOR UPDATE',[row.hold_id])).rows[0];
    if(!held)await lapse('This salary is not on hold any more.');
    if(run.status!=='rhr_passed')await lapse('This sheet is not with the Director any more. Ask for a new OTP.');
    await client.query("UPDATE mis_salary_holds SET ended_at=$2,ended_how='released',ended_by=$3,ended_name=$4,otp_id=$5 WHERE id=$1",[held.id,at_,row.requested_by,row.requested_name||row.requested_by,row.id]);
    await note(client,run,{action:'released',role:'Director',by:{login:row.requested_by,name:row.requested_name||row.requested_by},at:at_,person:{number:held.employee_number,name:held.employee_name},remark:held.remark,details:{...details,heldBy:held.held_name||held.held_by,heldRole:held.held_role}});
    result={purpose:'release',site:row.site,month:row.month,calcNo:run.calc_no,employeeId:idLabel('CMPL',held.employee_number),name:held.employee_name,remark:held.remark,directors:row.sent_to||[]};
   }else{
    if(run.status!=='approved')await lapse('This sheet is not approved any more.');
    // Money that went to the bank cannot be taken back by opening the sheet: an OTP asked before the export lapses.
    const exported=bank?await bank.exportedFor(client,at):'';
    if(exported)await lapse(checkReopen({status:'approved',role:{view:true},reason:row.reason,exported}).error);
    if(bank)await bank.onReopened(client,run,{at:at_});
    await client.query("UPDATE mis_salary_runs SET status='rhr_passed' WHERE id=$1",[run.id]);
    // What the approval told HR Pulse is taken back until the sheet is approved again.
    await loanSync(client,run,'withdraw');
    await note(client,run,{action:'reopened',role:'Director',by:{login:row.requested_by,name:row.requested_name||row.requested_by},at:at_,remark:row.reason,details});
    await notices?.queue(client,{site:row.site,siteKey:row.site_key,month:row.month,calcNo:run.calc_no,kind:'reopened',actor:by.login,details:{scheme:schemeName(at),by:row.requested_name||row.requested_by,reason:row.reason}});
    result={purpose:'reopen',site:row.site,month:row.month,calcNo:run.calc_no,status:'rhr_passed',stage:STAGE.rhr_passed,reason:row.reason,directors:row.sent_to||[]};
   }
   await client.query("UPDATE mis_salary_otps SET status='used',used_at=$2,used_by=$3,attempts=$4 WHERE id=$1",[row.id,at_,by.login,check.attempts]);
   await client.query('COMMIT');
   if(result.purpose==='ledger'||result.purpose==='reopen')hrLoans?.kick?.();
   return result;
  }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}
  finally{client.release();}
 }
 // The Final Attendance Roster asks before a Director's OTP unlocks it: an approved salary sheet is opened again first.
 async function approvedFor({site,month}){
  const name=knownSite(site);
  if(!name||!validMonth(month))return '';
  await ensure();
  // Any scheme's approved calculation of the month stands in the way.
  const approved=(await pool.query("SELECT calc_no,scheme FROM mis_salary_runs WHERE site_key=$1 AND month=$2 AND replaced_at IS NULL AND status='approved' ORDER BY scheme",[canonicalSiteName(name),month])).rows;
  if(!approved.length)return '';
  const which=approved.map(r=>`${RUN_SCHEME_LABEL[r.scheme]||r.scheme} ${r.calc_no}`).join(', ');
  return `The salary of ${name} for ${monthLabel(month)} is approved for payment (${which}). Nothing changes after approval: a Director opens the salary sheet again first (Masters › Salary Processing › Review and approval).`;
 }

 // ---- Step 12: the hold salary ledger. "After Director approval, every held salary moves to RHR's ledger." ----
 // The salaries still on hold with his deck's columns, whether the salary master has the bank account a release
 // needs, the OTPs asked, and the salaries already released with the bank file each went into.
 async function ledger({site,month,scheme,user}){
  const at=place(site,month,scheme),role=await viewer(user,at.site);
  await ensure();
  const run=await liveRun(pool,at),base={site:at.site,month,monthLabel:monthLabel(month),role};
  if(!run||run.status!=='approved')return {...base,run:run?{calcNo:run.calc_no,status:run.status,stage:STAGE[run.status]||run.status}:null,rows:[],summary:null,released:[],requests:[],directors:[],can:{release:false}};
  const holds=(await liveHolds(pool,at)).map(holdOut),released=bank?await bank.releasedOf(pool,at,run.calc_no):[];
  const sheet=ledgerSheet(run.lines,holds,released),banks=salary?.masterBanks?await salary.masterBanks(sheet.rows.map(row=>row.number)):new Map();
  const requests=(await pool.query("SELECT * FROM mis_salary_otps WHERE site_key=$1 AND month=$2 AND calc_no=$3 AND purpose='release' AND ledger AND status='sent' AND expires_at>$4 ORDER BY requested_at DESC",[at.siteKey,month,run.calc_no,iso()])).rows.map(otpOut);
  const approval=(await pool.query("SELECT by_name,by_login,at FROM mis_salary_trail WHERE site_key=$1 AND month=$2 AND calc_no=$3 AND action='approved' ORDER BY at DESC,id DESC LIMIT 1",[at.siteKey,month,run.calc_no])).rows[0];
  return {...base,run:{calcNo:run.calc_no,status:run.status,stage:STAGE[run.status],approvedBy:approval?.by_name||approval?.by_login||'',approvedAt:approval?.at||null},
   rows:sheet.rows.map(row=>{const master=banks.get(row.number);const ready=Boolean(master?.accountNo&&master?.ifsc);
    return {...row,hold:{...row.hold,byLogin:undefined},bankReady:ready,paidTo:ready?`${master.bankName?master.bankName+' ':''}a/c ${maskAccount(master.accountNo)} · IFSC ${maskIfsc(master.ifsc)}`:''};}),
   summary:sheet.summary,released,requests,directors:salaryDirectors(await approvers(),at.site),can:{release:Boolean(bank)&&(role.rhr||role.director)}};
 }
 // ---- HR Pulse › Payroll Management › Salary Hold (owner, 1 Dec 2026) ----
 // A Director taps ✅ Release under a held salary on the CALIBER HR bot. The tap comes from the Director's own linked
 // Telegram (HR Pulse checks that), so it releases the hold as the OTP would: only while the sheet is with the Directors.
 async function releaseByHold({holdId,user,via='CALIBER HR bot'}){
  const id=Number(holdId);
  if(!Number.isSafeInteger(id)||id<1)throw fail(400,'Unknown held salary.');
  await ensure();
  const by=actor(user),at_=iso();
  return transaction(async client=>{
   const held=(await client.query('SELECT * FROM mis_salary_holds WHERE id=$1 FOR UPDATE',[id])).rows[0];
   if(!held)throw fail(404,'This held salary was not found.');
   if(held.ended_at)throw fail(409,held.ended_how==='released'?`Already released by ${held.ended_name||held.ended_by}.`:'This hold was taken off.');
   const at={site:held.site,siteKey:held.site_key,month:held.month,scheme:held.scheme||'ALL'},role=await roleAt(user,held.site);
   if(!role.director)throw fail(403,'Only a Director releases a held salary.');
   const run=await liveRun(client,at,true);
   if(!run)throw fail(409,'The salary sheet of this hold is not saved any more.');
   if(run.status==='approved')throw fail(409,'This sheet is already approved. Release it from the hold salary ledger (Pulse-II › Salary Processing).');
   if(run.status!=='rhr_passed')throw fail(409,'The sheet is not with the Directors now. A hold is released once RHR has passed the sheet.');
   await client.query("UPDATE mis_salary_holds SET ended_at=$2,ended_how='released',ended_by=$3,ended_name=$4 WHERE id=$1",[held.id,at_,by.login,by.name]);
   await client.query("UPDATE mis_salary_otps SET status='cancelled' WHERE hold_id=$1 AND status='sent'",[held.id]);
   await note(client,run,{action:'released',role:'Director',by,at:at_,person:{number:held.employee_number,name:held.employee_name},remark:held.remark,
    details:{via,heldBy:held.held_name||held.held_by,heldRole:held.held_role,toPay:Number(held.to_pay)||0}});
   return {site:held.site,month:held.month,calcNo:run.calc_no,employeeId:idLabel('CMPL',held.employee_number),name:held.employee_name,remark:held.remark,toPay:Number(held.to_pay)||0,by:by.name};
  });
 }
 // The live sheets of a month, every location and scheme: what the Salary Hold page offers to open.
 async function sheets({month}){
  if(!validMonth(month))throw fail(400,'Choose a month from November 2026.');
  await ensure();
  const {rows}=await pool.query(`SELECT r.site,r.site_key,r.scheme,r.calc_no,r.status,r.totals,r.saved_at,(SELECT count(*)::int FROM mis_salary_holds h WHERE h.site_key=r.site_key AND h.month=r.month AND h.scheme=r.scheme AND h.ended_at IS NULL) AS on_hold
   FROM mis_salary_runs r WHERE r.month=$1 AND r.replaced_at IS NULL AND r.calc_no IS NOT NULL ORDER BY r.site,r.scheme`,[month]);
  return {month,monthLabel:monthLabel(month),sheets:rows.map(row=>({site:row.site,scheme:row.scheme,schemeLabel:RUN_SCHEME_LABEL[row.scheme]||'',calcNo:row.calc_no,status:row.status,stage:STAGE[row.status]||row.status,
   employees:Number(row.totals?.employees)||0,toPay:Number(row.totals?.toPay)||0,onHold:Number(row.on_hold)||0,savedAt:row.saved_at}))};
 }
 // HR Pulse › Payroll Management › LPC Salary (owner, 7 Dec 2026: "HPC & non_HPC ko LPC me convert karne ke liye tab do"):
 // the saved sheet of a site, month and scheme, line by line, read only. No bank details, no holds, nothing changed.
 const LPC_FIELDS=['employeeId','number','name','designation','schemeLabel','scheme','skill','rate','monthDays','payableDays','perDay','fixedSalary','earning','unitDays','basicDays','basic','otherAllowance',
  'monthlyOtherIncome','earnedOtherIncome','otherIncome','arrear','gross','pfWage','pfFixed','epf','esic','pt','mess','tds','salaryAdvance','loanAdvance','otherDeduction','deductions','net','otDays','phWorkedDays','phPaidDays','totalDays','exGratia','toPay'];
 async function lpcSheet({site,month,scheme}){
  const at=place(site,month,scheme);
  await ensure();
  const run=await liveRun(pool,at);
  const head={site:at.site,month:at.month,monthLabel:monthLabel(at.month),scheme:at.scheme,schemeLabel:schemeName(at)};
  if(!run)return {...head,run:null,lines:[]};
  const lines=(run.lines||[]).map(line=>Object.fromEntries(LPC_FIELDS.filter(key=>line[key]!==undefined).map(key=>[key,key==='number'?String(line[key]):line[key]])));
  return {...head,run:{calcNo:run.calc_no,status:run.status,stage:STAGE[run.status]||run.status,savedBy:run.saved_name||run.saved_by,savedAt:run.saved_at,totals:run.totals||{}},lines};
 }
 // What happened since HR Pulse last asked, for its CALIBER HR bot: the steps of the trail after trailAfter and the
 // sheets saved after runAfter (ids). With no cursor it answers only the newest ids, so nothing old is told.
 const FEED_ACTIONS=['held','released','ledger-released','rhr-passed','approved','sent-back','reopened'];
 async function events({trailAfter,runAfter}){
  await ensure();
  const last=(await pool.query('SELECT (SELECT COALESCE(max(id),0) FROM mis_salary_trail)::text AS trail,(SELECT COALESCE(max(id),0) FROM mis_salary_runs)::text AS run')).rows[0];
  const cursor=value=>/^\d{1,18}$/.test(String(value??''))?String(value):'';
  const t=cursor(trailAfter),r=cursor(runAfter);
  if(!t||!r)return {trailAfter:String(last.trail),runAfter:String(last.run),steps:[],saves:[]};
  const steps=(await pool.query('SELECT * FROM mis_salary_trail WHERE id>$1::bigint AND action=ANY($2::text[]) ORDER BY id LIMIT 200',[t,FEED_ACTIONS])).rows;
  const saves=(await pool.query('SELECT id,site,month,scheme,calc_no,saved_name,saved_by,totals FROM mis_salary_runs WHERE id>$1::bigint AND calc_no IS NOT NULL ORDER BY id LIMIT 100',[r])).rows;
  const placeKey=row=>`${row.site_key}|${row.month}|${row.scheme||'ALL'}`,passed=new Map();
  for(const step of steps.filter(s=>s.action==='rhr-passed')){
   if(passed.has(placeKey(step)))continue;
   const holds=(await pool.query('SELECT id,employee_number,employee_name,remark,held_role,held_name,held_by,to_pay FROM mis_salary_holds WHERE site_key=$1 AND month=$2 AND scheme=$3 AND ended_at IS NULL ORDER BY held_at,id',[step.site_key,step.month,step.scheme||'ALL'])).rows;
   passed.set(placeKey(step),holds.map(h=>({holdId:Number(h.id),employeeId:idLabel('CMPL',h.employee_number),name:h.employee_name,remark:h.remark,role:h.held_role,by:h.held_name||h.held_by,toPay:Number(h.to_pay)||0})));
  }
  // A full page moves the cursor only to its last line, so the rest comes on the next ask.
  const trailNext=steps.length===200?String(steps[199].id):String(last.trail),runNext=saves.length===100?String(saves[99].id):String(last.run);
  return {trailAfter:trailNext,runAfter:runNext,
   steps:steps.map(step=>({id:String(step.id),action:step.action,site:step.site,month:step.month,monthLabel:monthLabel(step.month),scheme:RUN_SCHEME_LABEL[step.scheme]||'',calcNo:step.calc_no,role:step.role,
    by:step.by_name||step.by_login,byLogin:step.by_login,employeeId:step.employee_number?idLabel('CMPL',step.employee_number):'',name:step.employee_name||'',remark:step.remark||'',details:step.details||{},
    ...(step.action==='rhr-passed'?{holds:passed.get(placeKey(step))||[]}:{})})),
   saves:saves.map(run=>({id:String(run.id),site:run.site,month:run.month,monthLabel:monthLabel(run.month),scheme:RUN_SCHEME_LABEL[run.scheme]||'',calcNo:run.calc_no,by:run.saved_name||run.saved_by,
    employees:Number(run.totals?.employees)||0,toPay:Number(run.totals?.toPay)||0}))};
 }
 // The re-run of the month (server/routes/salary-rerun.mjs) replaces a site's sheets inside its own transaction (client). An approved
 // sheet is first taken back as when a Director opens it again, unless its bank file went out; the run's status is left to the job.
 async function takeBackForRerun(client,run,{at,by,reason,rerunId}){
  if(run.status!=='approved')return;
  const exported=bank?await bank.exportedFor(client,{siteKey:run.site_key,month:run.month,scheme:run.scheme}):'';
  if(exported)throw fail(409,`The approved sheet ${run.calc_no} of ${run.site} went to the bank in file ${exported}, so the month cannot be run again.`);
  if(bank)await bank.onReopened(client,run,{at});
  await loanSync(client,run,'withdraw');
  // Its own step on the trail: the Director's reopening is 'reopened', with the Directors named; this one has no Director.
  await note(client,run,{action:'re-run-reopened',role:'Re-run OTP',by,at,remark:reason,details:{rerunId}});
 }
 // kept: the re-run checked the sheet and its figures came out the same; it keeps its number and stage.
 const noteRerun=(client,run,{by,at,remark='',details={},kept=false})=>note(client,run,{action:kept?'re-run-kept':'re-run',role:'Re-run OTP',by,at,remark,details});
 // Every live hold of a site and month, whatever the scheme: the re-run stops a site where a held person would move scheme.
 const liveHoldsFor=async(db,{siteKey,month})=>(await db.query('SELECT scheme,employee_number,employee_name FROM mis_salary_holds WHERE site_key=$1 AND month=$2 AND ended_at IS NULL ORDER BY id',[siteKey,month])).rows;
 return {ensure,takeBackForRerun,noteRerun,liveHoldsFor,review,hold,unhold,pass,approve,sendBack,requestOtp,verifyOtp,cancelOtp,approvedFor,ledger,releaseByHold,sheets,events,lpcSheet};
}

export function registerSalaryApproval(app,{approval,requireSession,isAdministrator=session=>isMisAdministrator(session)}){
 const wrap=fn=>async(req,res,next)=>{try{res.set('Cache-Control','no-store');await fn(req,res);}catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error);}};
 const user=req=>({login:lower(req.session?.login||req.session?.name),name:String(req.session?.name||req.session?.login||'').trim(),administrator:isAdministrator(req.session)});
 const audit=(req,action,reference,details)=>{req.audit={eventType:'Payroll',module:'Salary approval',action,targetType:'Salary',targetReference:reference,details};};
 const sheet=req=>{const body=req.body||{};return {site:body.site,month:String(body.month||''),scheme:body.scheme,calcNo:body.calcNo,user:user(req)};};
 app.get('/api/salary/review',requireSession,wrap(async(req,res)=>{res.json(await approval.review({site:req.query.site,month:String(req.query.month||''),scheme:req.query.scheme,user:user(req)}));}));
 app.get('/api/salary/ledger',requireSession,wrap(async(req,res)=>{res.json(await approval.ledger({site:req.query.site,month:String(req.query.month||''),scheme:req.query.scheme,user:user(req)}));}));
 app.post('/api/salary/review/hold',requireSession,wrap(async(req,res)=>{
  const result=await approval.hold({...sheet(req),number:req.body?.number,remark:req.body?.remark});
  audit(req,'Hold a salary',`${result.calcNo} ${result.site} ${result.month} ${result.employeeId}`,{employee:result.name,remark:result.remark,heldAs:result.role,toPay:result.toPay});
  res.status(201).json(result);
 }));
 app.post('/api/salary/review/unhold',requireSession,wrap(async(req,res)=>{
  const result=await approval.unhold({...sheet(req),number:req.body?.number});
  audit(req,'Take a salary hold off',`${result.calcNo} ${result.site} ${result.month} ${result.employeeId}`,{employee:result.name});
  res.json(result);
 }));
 app.post('/api/salary/review/pass',requireSession,wrap(async(req,res)=>{
  const result=await approval.pass(sheet(req));
  audit(req,'RHR passes the salary sheet',`${result.calcNo} ${result.site} ${result.month}`,{passing:result.passing,passAmount:result.passAmount,onHold:result.onHold,holdAmount:result.holdAmount});
  res.json(result);
 }));
 app.post('/api/salary/review/approve',requireSession,wrap(async(req,res)=>{
  const result=await approval.approve(sheet(req));
  audit(req,'Director approves the salary sheet',`${result.calcNo} ${result.site} ${result.month}`,{passing:result.passing,passAmount:result.passAmount,onHold:result.onHold,holdAmount:result.holdAmount});
  res.json(result);
 }));
 app.post('/api/salary/review/return',requireSession,wrap(async(req,res)=>{
  const result=await approval.sendBack({...sheet(req),to:req.body?.to,remark:req.body?.remark});
  audit(req,'Send the salary sheet back',`${result.calcNo} ${result.site} ${result.month}`,{to:result.to,remark:result.remark});
  res.json(result);
 }));
 app.post('/api/salary/review/otp',requireSession,wrap(async(req,res)=>{
  const body=req.body||{},request=await approval.requestOtp({...sheet(req),purpose:body.purpose,number:body.number,reason:body.reason});
  audit(req,request.purpose==='release'?'Ask a Director for the OTP to release a held salary':request.purpose==='ledger'?'Ask a Director for the OTP to release a held salary from the hold salary ledger':'Ask a Director for the OTP to open the approved salary sheet',`${clean(body.calcNo,20)} ${clean(body.site,80)} ${clean(body.month,7)}`,{employee:request.name,reason:request.reason,sentTo:request.sentTo,channels:request.channels});
  res.status(201).json({request});
 }));
 app.post('/api/salary/review/otp/cancel',requireSession,wrap(async(req,res)=>{
  const result=await approval.cancelOtp({id:req.body?.id,user:user(req)});
  audit(req,result.purpose==='reopen'?'Cancel the OTP request to open the approved salary sheet':'Cancel the OTP request to release a held salary',`${result.calcNo} ${result.site} ${result.month}`,{employee:result.name,reason:result.reason});
  res.json(result);
 }));
 app.post('/api/salary/review/otp/verify',requireSession,wrap(async(req,res)=>{
  const result=await approval.verifyOtp({id:req.body?.id,otp:req.body?.otp,user:user(req)});
  audit(req,result.purpose==='release'?'Release a held salary with a Director\'s OTP':result.purpose==='ledger'?'Release a held salary from the hold salary ledger with a Director\'s OTP':'Open the approved salary sheet with a Director\'s OTP',
   `${result.calcNo} ${result.site} ${result.month}`,{employee:result.name,remark:result.remark,reason:result.reason,toPay:result.toPay,directors:result.directors});
  res.json(result);
 }));
}
