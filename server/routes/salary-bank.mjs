// Finance bank file and release bank file, payroll steps 11 and 13 (owner, 29 Nov 2026). Rules: shared/salary-bank.mjs;
// screen: src/salary-bank.jsx. The hold salary ledger of step 12 is in server/routes/salary-approval.mjs, with the OTP.
//
//  GET  /api/salary/bank?site=&month=&kind=   the bank file as it waits (kind main or release): masked lines, the match check, the files exported
//  POST /api/salary/bank/export               {site,month,kind,calcNo}: Finance exports; the file gets its number and its lines are returned whole
//  POST /api/salary/bank/download             {fileNo}: Finance takes an exported file again
//  GET  /api/salary/finance                   the Finance logins (an MIS administrator)
//  PUT  /api/salary/finance                   {list:[{scope,login}]}: an MIS administrator names the Finance logins
//
// One line per salary that is to be paid is kept in mis_salary_payments: written when the Director approves (every
// salary not on hold, kind main) and when a held salary is released from the ledger with a Director's OTP (kind
// release). A person has one live line per site and month, so a salary is in exactly one bank file. An export gives
// the waiting lines of one kind a file number (BF-0001 …, RF-0001 …); "totals must match … or it is blocked".
// Whole account numbers leave the server only in an export or a download, and only for a Finance login.
import {idLabel} from '../../shared/trial-id.mjs';
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {REGION_DATA} from '../../shared/region-scope.mjs';
import {isMisAdministrator} from '../../shared/mis-admin-access.mjs';
import {approversFor} from '../../shared/attendance-approval.mjs';
import {validMonth,monthLabel} from '../../shared/final-roster.mjs';
import {STAGE,FINANCE_LEVEL,salaryRole} from '../../shared/salary-approval.mjs';
import {BANK_KINDS,FILE_NO,validKind,fileNumber,payAmount,paymentOf,approvedPayments,matchCheck,screenRow,exportRefusal,checkFinanceList,scopeLabel,financeScopes} from '../../shared/salary-bank.mjs';
import {SALARY_APPROVAL_SCHEMA} from './salary-approval.mjs';
import {runScheme,RUN_SCHEME_LABEL} from '../../shared/salary-calc.mjs';

export const SALARY_BANK_SCHEMA=`
 CREATE TABLE IF NOT EXISTS mis_salary_finance(id BIGSERIAL PRIMARY KEY,scope TEXT NOT NULL,login TEXT NOT NULL,added_by TEXT NOT NULL,added_name TEXT NOT NULL DEFAULT '',added_at TIMESTAMPTZ NOT NULL,
  removed_at TIMESTAMPTZ,removed_by TEXT);
 CREATE UNIQUE INDEX IF NOT EXISTS mis_salary_finance_live ON mis_salary_finance(scope,login) WHERE removed_at IS NULL;
 CREATE TABLE IF NOT EXISTS mis_salary_bank_files(id BIGSERIAL PRIMARY KEY,file_no TEXT NOT NULL UNIQUE,kind TEXT NOT NULL CHECK(kind IN ('main','release')),seq INTEGER NOT NULL,site_key TEXT NOT NULL,site TEXT NOT NULL,
  month TEXT NOT NULL,calc_no TEXT NOT NULL,employees INTEGER NOT NULL,total BIGINT NOT NULL,expected_total BIGINT NOT NULL,exported_by TEXT NOT NULL,exported_name TEXT NOT NULL DEFAULT '',exported_at TIMESTAMPTZ NOT NULL,
  downloads INTEGER NOT NULL DEFAULT 1);
 CREATE INDEX IF NOT EXISTS mis_salary_bank_files_month ON mis_salary_bank_files(site_key,month,exported_at);
 ALTER TABLE mis_salary_bank_files ADD COLUMN IF NOT EXISTS scheme TEXT NOT NULL DEFAULT 'ALL';
 CREATE TABLE IF NOT EXISTS mis_salary_payments(id BIGSERIAL PRIMARY KEY,site_key TEXT NOT NULL,site TEXT NOT NULL,month TEXT NOT NULL,calc_no TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('main','release')),
  employee_number TEXT NOT NULL,employee_name TEXT NOT NULL DEFAULT '',amount INTEGER NOT NULL CHECK(amount>0),account_no TEXT NOT NULL,ifsc TEXT NOT NULL,bank_name TEXT NOT NULL DEFAULT '',hold_id BIGINT,
  ready_at TIMESTAMPTZ NOT NULL,ready_by TEXT NOT NULL DEFAULT '',file_id BIGINT,cancelled_at TIMESTAMPTZ,cancelled_why TEXT);
 CREATE UNIQUE INDEX IF NOT EXISTS mis_salary_payments_one ON mis_salary_payments(site_key,month,employee_number) WHERE cancelled_at IS NULL;
 CREATE INDEX IF NOT EXISTS mis_salary_payments_file ON mis_salary_payments(file_id);`;

const SITES=REGION_DATA.flatMap(region=>region.sites);
const fail=(status,message)=>Object.assign(new Error(message),{status});
const lower=value=>String(value||'').trim().toLowerCase();
const clean=(value,max)=>String(value??'').replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
const knownSite=value=>SITES.find(name=>canonicalSiteName(name)===canonicalSiteName(value))||'';
const RUN='id,calc_no,site_key,site,month,scheme,status,lines';
const paymentOut=row=>({id:Number(row.id),number:row.employee_number,employeeId:idLabel('CMPL',row.employee_number),name:row.employee_name,amount:Number(row.amount),accountNo:row.account_no,ifsc:row.ifsc,bankName:row.bank_name,holdId:row.hold_id?Number(row.hold_id):null});
const fileOut=row=>row&&{fileNo:row.file_no,kind:row.kind,label:BANK_KINDS[row.kind].label,site:row.site,month:row.month,scheme:row.scheme||'ALL',schemeLabel:RUN_SCHEME_LABEL[row.scheme||'ALL'],monthLabel:monthLabel(row.month),calcNo:row.calc_no,employees:Number(row.employees),total:Number(row.total),
 expectedTotal:Number(row.expected_total),exportedBy:row.exported_name||row.exported_by,exportedAt:row.exported_at,downloads:Number(row.downloads)};

// salary: the salary module (its ensure() makes mis_salary_runs). approvers(): the attendance approvers.
// loginNames(): Map(login → name) of the MIS logins, to check a Finance login against.
// waitingFixes({site,month}) → how many fixes stand and wait for the re-run of the month (the Final Attendance Roster's waitingCount).
export function createSalaryBank({pool,salary,approvers=async()=>[],loginNames=async()=>new Map(),waitingFixes=async()=>0,now=()=>Date.now()}){
 let schema=null;
 // The trail and the holds are the approval's tables; made here too, so either module may be the first one asked.
 const ensure=()=>schema??=Promise.resolve(salary?.ensure?.()).then(()=>pool.query(SALARY_APPROVAL_SCHEMA)).then(()=>pool.query(SALARY_BANK_SCHEMA)).catch(error=>{schema=null;throw error;});
 const iso=()=>new Date(now()).toISOString();
 const transaction=async fn=>{const client=await pool.connect();try{await client.query('BEGIN');const result=await fn(client);await client.query('COMMIT');return result;}catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}finally{client.release();}};
 // A bank file is of one scheme's approved calculation (HPC, FIX, or ALL for one saved before the split).
 const place=(site,month,scheme)=>{
  const name=knownSite(site),which=runScheme(scheme);
  if(!name)throw fail(400,'Choose a location.');
  if(!validMonth(month))throw fail(400,'Choose a month from November 2026.');
  if(!which)throw fail(400,'Choose the salary scheme.');
  return {site:name,siteKey:canonicalSiteName(name),month,scheme:which};
 };
 const actor=user=>({login:lower(user.login),name:clean(user.name,80)||lower(user.login)});
 // The Finance logins as approver-style lines, so the same scope rule (site, region, All sites) applies.
 async function financeList(db=pool){
  await ensure();
  return (await db.query('SELECT scope,login FROM mis_salary_finance WHERE removed_at IS NULL ORDER BY scope,login')).rows.map(row=>({level:FINANCE_LEVEL,scope:row.scope,login:row.login}));
 }
 const roleAt=async(user,site)=>salaryRole(await approvers(),user.login,site,user.administrator,await financeList());
 const viewer=async(user,site)=>{const role=await roleAt(user,site);if(!role.view&&!role.finance)throw fail(403,`The bank file of ${site} is not given to your login.`);return role;};
 const liveRun=async(db,at,forUpdate=false)=>(await db.query(`SELECT ${RUN} FROM mis_salary_runs WHERE site_key=$1 AND month=$2 AND scheme=$3 AND replaced_at IS NULL${forUpdate?' FOR UPDATE':''}`,[at.siteKey,at.month,at.scheme])).rows[0]||null;
 const note=(db,run,{action,role='Finance',by,at,remark='',details={}})=>db.query(`INSERT INTO mis_salary_trail(site_key,site,month,scheme,calc_no,action,role,by_login,by_name,at,remark,details) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)`,
  [run.site_key,run.site,run.month,run.scheme||'ALL',run.calc_no,action,role,by.login,by.name,at,remark,JSON.stringify(details)]);
 const filesOf=async(db,at,kind)=>(await db.query('SELECT * FROM mis_salary_bank_files WHERE site_key=$1 AND month=$2 AND scheme=$4 AND kind=$3 ORDER BY exported_at DESC,id DESC',[at.siteKey,at.month,kind,at.scheme])).rows.map(fileOut);
 // The lines of one kind that wait for a file: of the live calculation, not cancelled, in no file yet.
 const waiting=async(db,at,calcNo,kind,forUpdate=false)=>(await db.query(`SELECT * FROM mis_salary_payments WHERE site_key=$1 AND month=$2 AND calc_no=$3 AND kind=$4 AND cancelled_at IS NULL AND file_id IS NULL ORDER BY employee_name,employee_number${forUpdate?' FOR UPDATE':''}`,
  [at.siteKey,at.month,calcNo,kind])).rows.map(paymentOut);

 // ---- Called by the approval, inside its own transaction ----
 // The Director approves: one line for every salary not on hold. holds: the standing holds, the automatic ones included.
 async function onApproved(client,run,holds,{at,by}){
  const plan=approvedPayments(run.lines,holds);
  if(plan.noBank.length)throw fail(409,`${plan.noBank.length} passing ${plan.noBank.length===1?'salary has':'salaries have'} no bank details and ${plan.noBank.length===1?'is':'are'} not on hold. Open the sheet again.`);
  if(plan.pay.length)await client.query(`INSERT INTO mis_salary_payments(site_key,site,month,calc_no,kind,employee_number,employee_name,amount,account_no,ifsc,bank_name,ready_at,ready_by)
   SELECT $1::text,$2::text,$3::text,$4::text,'main',t.number,t.name,t.amount,t."accountNo",t.ifsc,t."bankName",$6::timestamptz,$7::text
   FROM jsonb_to_recordset($5::jsonb) AS t(number text,name text,amount integer,"accountNo" text,ifsc text,"bankName" text)`,[run.site_key,run.site,run.month,run.calc_no,JSON.stringify(plan.pay),at,by.login]);
  return {bankEmployees:plan.employees,bankTotal:plan.total,nothingToPay:plan.nothingToPay.length};
 }
 // A held salary released from the ledger with the Director's OTP: its own line, for the second bank file.
 async function onLedgerReleased(client,run,hold,line,bank,{at,by}){
  const pay=paymentOf(line,bank);
  await client.query(`INSERT INTO mis_salary_payments(site_key,site,month,calc_no,kind,employee_number,employee_name,amount,account_no,ifsc,bank_name,hold_id,ready_at,ready_by)
   VALUES($1,$2,$3,$4,'release',$5,$6,$7,$8,$9,$10,$11,$12,$13)`,[run.site_key,run.site,run.month,run.calc_no,pay.number,pay.name,pay.amount,pay.accountNo,pay.ifsc,pay.bankName,hold.id,at,by.login]);
  return pay;
 }
 // The first bank file exported for the site and month ('' when none): such a sheet is not opened again.
 async function exportedFor(db,at){
  await ensure();
  return (await db.query('SELECT file_no FROM mis_salary_bank_files WHERE site_key=$1 AND month=$2 AND scheme=$3 ORDER BY exported_at,id LIMIT 1',[at.siteKey,at.month,at.scheme])).rows[0]?.file_no||'';
 }
 // Whether a bank file of any scheme went to the bank for the site and month: the reason a fix cannot reach pay, or ''.
 // db: the client of the caller's transaction, when it holds one (it must not wait on the pool meanwhile); else the pool.
 async function paidFor({site,month},db=pool){
  const name=knownSite(site);
  if(!name||!validMonth(month))return '';
  await ensure();
  const file=(await db.query('SELECT file_no FROM mis_salary_bank_files WHERE site_key=$1 AND month=$2 ORDER BY exported_at,id LIMIT 1',[canonicalSiteName(name),month])).rows[0]?.file_no;
  return file?`The bank file ${file} of ${name} for ${monthLabel(month)} went to the bank. A fix for this month cannot reach pay.`:'';
 }
 // The approved sheet is opened again (only possible before any export): its waiting lines are withdrawn; the
 // approval that follows writes them again. The other scheme's lines are not touched.
 const onReopened=(client,run,{at})=>client.query("UPDATE mis_salary_payments SET cancelled_at=$3,cancelled_why='Approved sheet opened again' WHERE site_key=$1 AND month=$2 AND calc_no=$4 AND cancelled_at IS NULL AND file_id IS NULL",[run.site_key,run.month,at,run.calc_no]);
 // The salaries released from the ledger since the approval, with the file each went into (for the ledger's own page).
 const releasedOf=async(db,at,calcNo)=>(await db.query(`SELECT p.employee_number,p.employee_name,p.amount,p.ready_at,f.file_no FROM mis_salary_payments p LEFT JOIN mis_salary_bank_files f ON f.id=p.file_id
  WHERE p.site_key=$1 AND p.month=$2 AND p.calc_no=$3 AND p.kind='release' AND p.cancelled_at IS NULL ORDER BY p.ready_at,p.id`,[at.siteKey,at.month,calcNo])).rows
  .map(row=>({number:row.employee_number,employeeId:idLabel('CMPL',row.employee_number),name:row.employee_name,amount:Number(row.amount),releasedAt:row.ready_at,fileNo:row.file_no||''}));

 // What the waiting lines must add up to, counted on its own: the approval's trail for the first file; the holds
 // released with an OTP, at the approved sheet's amounts, for the second.
 async function expectedOf(db,at,run,kind,rows){
  if(kind==='main'){
   const step=(await db.query("SELECT details FROM mis_salary_trail WHERE site_key=$1 AND month=$2 AND calc_no=$3 AND action='approved' ORDER BY at DESC,id DESC LIMIT 1",[at.siteKey,at.month,run.calc_no])).rows[0];
   // Less what a file already took: after the export nothing is waiting, and nothing is expected.
   const gone=(await db.query("SELECT count(*) AS employees,COALESCE(sum(amount),0) AS total FROM mis_salary_payments WHERE site_key=$1 AND month=$2 AND calc_no=$3 AND kind='main' AND cancelled_at IS NULL AND file_id IS NOT NULL",[at.siteKey,at.month,run.calc_no])).rows[0];
   return {employees:(Number(step?.details?.bankEmployees)||0)-Number(gone.employees),total:(Number(step?.details?.bankTotal)||0)-Number(gone.total)};
  }
  const ids=rows.map(row=>row.holdId).filter(Boolean);
  const holds=ids.length?(await db.query("SELECT employee_number FROM mis_salary_holds WHERE id=ANY($1::bigint[]) AND ended_how='released' AND ledger AND otp_id IS NOT NULL",[ids])).rows:[];
  const lineOf=new Map((run.lines||[]).map(line=>[String(line.number),line]));
  return {employees:holds.length,total:holds.reduce((total,hold)=>total+payAmount(lineOf.get(String(hold.employee_number))),0)};
 }
 // Every waiting line must still be the approved sheet's amount, and of a person not on hold now.
 async function againstSheet(db,at,run,rows){
  const lineOf=new Map((run.lines||[]).map(line=>[String(line.number),line]));
  const held=new Set((await db.query('SELECT employee_number FROM mis_salary_holds WHERE site_key=$1 AND month=$2 AND scheme=$3 AND ended_at IS NULL',[at.siteKey,at.month,at.scheme])).rows.map(row=>String(row.employee_number)));
  const wrong=rows.filter(row=>held.has(row.number)||payAmount(lineOf.get(row.number))!==row.amount).length;
  return wrong?`${wrong} ${wrong===1?'line is':'lines are'} not as on the approved sheet ${run.calc_no}. The export is blocked; tell the MIS team.`:'';
 }
 async function checked(db,at,run,kind,rows){
  const check=matchCheck({rows,expected:await expectedOf(db,at,run,kind,rows),kind});
  const sheet=check.ok?await againstSheet(db,at,run,rows):'';
  return sheet?{...check,ok:false,problem:sheet,line:sheet}:check;
 }

 // The bank file of one kind as it waits, with what was exported before.
 async function bankFile({site,month,scheme,kind,user}){
  const at=place(site,month,scheme),which=validKind(kind)||'main',role=await viewer(user,at.site);
  await ensure();
  const run=await liveRun(pool,at),files=await filesOf(pool,at,which),names=await loginNames().catch(()=>new Map());
  // A warning only (it refuses nothing): the fixes that wait for the re-run are not in this pay. Not read: no warning.
  const waits=Number(await Promise.resolve().then(()=>waitingFixes({site:at.site,month})).catch(()=>0))||0;
  const base={waitingFixes:waits,waitingPaid:waits>0&&Boolean(await paidFor({site:at.site,month})),site:at.site,month,monthLabel:monthLabel(month),scheme:at.scheme,schemeLabel:RUN_SCHEME_LABEL[at.scheme],kind:which,label:BANK_KINDS[which].label,role:{finance:role.finance,administrator:role.administrator,view:role.view},files,
   financeLogins:approversFor(await financeList(),at.site,FINANCE_LEVEL).map(login=>({login,name:names.get(login)||login}))};
  if(!run)return {...base,run:null,rows:[],check:null,can:{export:false},refusal:`No ${RUN_SCHEME_LABEL[at.scheme]} salary calculation is saved for ${at.site}, ${monthLabel(month)}.`};
  const stage={calcNo:run.calc_no,status:run.status,stage:STAGE[run.status]||run.status};
  if(run.status!=='approved')return {...base,run:stage,rows:[],check:null,can:{export:false},refusal:'The bank file is made once the Director has approved the salary sheet.'};
  const rows=await waiting(pool,at,run.calc_no,which),check=await checked(pool,at,run,which,rows);
  const approval=(await pool.query("SELECT by_name,by_login,at,details FROM mis_salary_trail WHERE site_key=$1 AND month=$2 AND calc_no=$3 AND action='approved' ORDER BY at DESC,id DESC LIMIT 1",[at.siteKey,month,run.calc_no])).rows[0];
  const refusal=exportRefusal({status:run.status,role,check});
  return {...base,run:{...stage,approvedBy:approval?.by_name||approval?.by_login||'',approvedAt:approval?.at||null},rows:rows.map(screenRow),check,can:{export:!refusal},refusal:rows.length?refusal:'',
   onHold:Number(approval?.details?.onHold)||0,nothingToPay:Number(approval?.details?.nothingToPay)||0};
 }
 // Finance exports the waiting lines of one kind: they get the file's number and are returned whole, once.
 async function exportFile({site,month,scheme,kind,calcNo,user}){
  const at=place(site,month,scheme),which=validKind(kind),by=actor(user),at_=iso();
  if(!which)throw fail(400,'Choose the bank file.');
  const role=await viewer(user,at.site);
  await ensure();
  try{
   return await transaction(async client=>{
    const run=await liveRun(client,at,true);
    if(!run)throw fail(404,`No ${RUN_SCHEME_LABEL[at.scheme]} salary calculation is saved for ${at.site}, ${monthLabel(month)}.`);
    if(clean(calcNo,20).toUpperCase()!==run.calc_no)throw fail(409,`The sheet of this location is now ${run.calc_no}. Open the bank file again.`);
    const rows=run.status==='approved'?await waiting(client,at,run.calc_no,which,true):[],check=run.status==='approved'?await checked(client,at,run,which,rows):null;
    const refusal=exportRefusal({status:run.status,role,check});
    if(refusal)throw fail(role.finance?409:403,refusal);
    const seq=Number((await client.query('SELECT COALESCE(MAX(seq),0)+1 AS next FROM mis_salary_bank_files WHERE kind=$1',[which])).rows[0].next),fileNo=fileNumber(which,seq);
    const file=(await client.query(`INSERT INTO mis_salary_bank_files(file_no,kind,seq,site_key,site,month,calc_no,employees,total,expected_total,exported_by,exported_name,exported_at,scheme) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
     [fileNo,which,seq,at.siteKey,at.site,month,run.calc_no,check.employees,check.total,check.expectedTotal,by.login,by.name,at_,at.scheme])).rows[0];
    await client.query('UPDATE mis_salary_payments SET file_id=$1 WHERE id=ANY($2::bigint[])',[file.id,rows.map(row=>row.id)]);
    await note(client,run,{action:'bank-exported',by,at:at_,details:{fileNo,kind:which,employees:check.employees,total:check.total,expectedTotal:check.expectedTotal}});
    return {...fileOut(file),rows:rows.map(({number,employeeId,name,amount,accountNo,ifsc})=>({number,employeeId,name,amount,accountNo,ifsc}))};
   });
  }catch(error){
   // Two exports at the same moment would take the same number: the second is asked to press again.
   if(error?.code==='23505')throw fail(409,'Another bank file was exported at the same moment. Press Export again.');
   throw error;
  }
 }
 // An exported file taken again: the same lines, counted and kept in the trail.
 async function download({fileNo,user}){
  const no=clean(fileNo,20).toUpperCase(),by=actor(user),at_=iso();
  if(!FILE_NO.test(no))throw fail(400,'Choose a bank file.');
  await ensure();
  return transaction(async client=>{
   const file=(await client.query('SELECT * FROM mis_salary_bank_files WHERE file_no=$1 FOR UPDATE',[no])).rows[0];
   if(!file)throw fail(404,'This bank file was not found.');
   const role=await roleAt(user,file.site);
   if(!role.finance)throw fail(403,exportRefusal({status:'approved',role}));
   const rows=(await client.query('SELECT * FROM mis_salary_payments WHERE file_id=$1 ORDER BY employee_name,employee_number',[file.id])).rows.map(paymentOut);
   const counted=(await client.query('UPDATE mis_salary_bank_files SET downloads=downloads+1 WHERE id=$1 RETURNING *',[file.id])).rows[0];
   await note(client,{site_key:file.site_key,site:file.site,month:file.month,scheme:file.scheme,calc_no:file.calc_no},{action:'bank-downloaded',by,at:at_,details:{fileNo:no,kind:file.kind,employees:Number(file.employees),total:Number(file.total),downloads:Number(counted.downloads)}});
   return {...fileOut(counted),rows:rows.map(({number,employeeId,name,amount,accountNo,ifsc})=>({number,employeeId,name,amount,accountNo,ifsc}))};
  });
 }

 // ---- Finance logins: named by an MIS administrator ----
 const financeRows=async db=>(await db.query('SELECT * FROM mis_salary_finance WHERE removed_at IS NULL ORDER BY scope,login')).rows;
 async function financeOverview({user}){
  if(!user.administrator)throw fail(403,'The Finance logins are named by an MIS administrator.');
  await ensure();
  const names=await loginNames().catch(()=>new Map());
  return {entries:(await financeRows(pool)).map(row=>({scope:row.scope,scopeLabel:scopeLabel(row.scope),login:row.login,name:names.get(row.login)||row.login,addedBy:row.added_name||row.added_by,addedAt:row.added_at})),
   scopes:financeScopes(),logins:[...names].map(([login,name])=>({login,name})).sort((a,b)=>a.login.localeCompare(b.login))};
 }
 async function financeSave({list,user}){
  if(!user.administrator)throw fail(403,'The Finance logins are named by an MIS administrator.');
  await ensure();
  const names=await loginNames().catch(()=>new Map()),check=checkFinanceList(list,new Set(names.keys()));
  if(check.error)throw fail(400,check.error);
  const by=actor(user),at_=iso(),key=entry=>entry.scope+'|'+entry.login,wanted=new Map(check.entries.map(entry=>[key(entry),entry]));
  return transaction(async client=>{
   const live=await financeRows(client),have=new Set(live.map(key));
   const removed=live.filter(row=>!wanted.has(key(row))),added=check.entries.filter(entry=>!have.has(key(entry)));
   if(removed.length)await client.query('UPDATE mis_salary_finance SET removed_at=$2,removed_by=$3 WHERE id=ANY($1::bigint[])',[removed.map(row=>row.id),at_,by.login]);
   for(const entry of added)await client.query('INSERT INTO mis_salary_finance(scope,login,added_by,added_name,added_at) VALUES($1,$2,$3,$4,$5)',[entry.scope,entry.login,by.login,by.name,at_]);
   return {saved:check.entries.length,added:added.map(entry=>`${entry.login} (${scopeLabel(entry.scope)})`),removed:removed.map(row=>`${row.login} (${scopeLabel(row.scope)})`)};
  });
 }
 return {ensure,financeList,onApproved,onLedgerReleased,onReopened,exportedFor,paidFor,releasedOf,bankFile,exportFile,download,financeOverview,financeSave};
}

export function registerSalaryBank(app,{bank,requireSession,isAdministrator=session=>isMisAdministrator(session)}){
 const wrap=fn=>async(req,res,next)=>{try{res.set('Cache-Control','no-store');await fn(req,res);}catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error);}};
 const user=req=>({login:lower(req.session?.login||req.session?.name),name:String(req.session?.name||req.session?.login||'').trim(),administrator:isAdministrator(req.session)});
 const audit=(req,action,reference,details)=>{req.audit={eventType:'Payroll',module:'Salary bank file',action,targetType:'Salary',targetReference:reference,details};};
 app.get('/api/salary/bank',requireSession,wrap(async(req,res)=>{res.json(await bank.bankFile({site:req.query.site,month:String(req.query.month||''),scheme:req.query.scheme,kind:req.query.kind,user:user(req)}));}));
 app.post('/api/salary/bank/export',requireSession,wrap(async(req,res)=>{
  const body=req.body||{},file=await bank.exportFile({site:body.site,month:String(body.month||''),scheme:body.scheme,kind:body.kind,calcNo:body.calcNo,user:user(req)});
  audit(req,'Export a salary bank file',`${file.fileNo} ${file.calcNo} ${file.site} ${file.month}`,{kind:file.kind,employees:file.employees,total:file.total,expectedTotal:file.expectedTotal});
  res.status(201).json({file});
 }));
 app.post('/api/salary/bank/download',requireSession,wrap(async(req,res)=>{
  const file=await bank.download({fileNo:req.body?.fileNo,user:user(req)});
  audit(req,'Download a salary bank file again',`${file.fileNo} ${file.calcNo} ${file.site} ${file.month}`,{kind:file.kind,employees:file.employees,total:file.total,downloads:file.downloads});
  res.json({file});
 }));
 app.get('/api/salary/finance',requireSession,wrap(async(req,res)=>{res.json(await bank.financeOverview({user:user(req)}));}));
 app.put('/api/salary/finance',requireSession,wrap(async(req,res)=>{
  const result=await bank.financeSave({list:req.body?.list,user:user(req)});
  audit(req,'Name the Finance logins for salary bank files','Finance logins',{saved:result.saved,added:result.added,removed:result.removed});
  res.json(result);
 }));
}
