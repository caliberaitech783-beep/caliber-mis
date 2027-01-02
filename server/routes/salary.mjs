// Salary processing, payroll steps 5 to 8 (owner, 28 Nov 2026). Rules: shared/salary-calc.mjs; screen: src/salary-processing.jsx.
//
//  GET  /api/salary?month=YYYY-MM              the sites the login handles salary for, their roster lock and saved calculation
//  GET  /api/salary/master?site=               the salary master of the site's people
//  POST /api/salary/master                     {site,lines:[…]}: an Excel import or one edited line; all saved or none
//  GET  /api/salary/rules?site=                the Designation Salary Rule, with the designations of the site and their head-count
//  POST /api/salary/rules                      {rules:[{designation,scheme,skill,fixedSalary}]}: an MIS administrator; scheme '' removes
//  (The salary master and the sheet build missing lines themselves from HR Pulse and the rule: autoBuild below.)
//  GET  /api/salary/arrears?site=&month=     the arrear prepared to be paid with the month
//  POST /api/salary/arrears                    {site,month,from,to,arrearDate} prepares it; {action:'delete',site,month,reason} deletes it
//  POST /api/salary/delete                     {site,month,reason}: Delete salary for given month (while with Office HR)
//  GET  /api/salary/adjustments?site=&month=   other income / deductions entered for the month
//  POST /api/salary/adjustments                {site,month,number,otherIncome,otherDeduction,salaryAdvance,loanAdvance,remark}
//  GET  /api/salary/calculate?site=&month=     the salary sheet worked out now (a preview until the roster is locked)
//  POST /api/salary/save                       {site,month,payDate}: Office HR saves the calculation (SC-0001 …)
//  GET  /api/salary/run?calcNo=                one saved calculation
//  GET  /api/salary/statutory?site=&month=     the PF return lines and the salary TDS register of the month
//
// Who: salary is not for everyone who makes cards. A login handles a site's salary when Masters › Attendance Approval (Trip Cards)
// names it Office HR (Level 2), RHR (Level 3) or Director (Level 4) for that site, or it is an MIS administrator.
// Office HR and administrators prepare (master, adjustments, save); RHR reviews and the Director approves the saved
// calculation (server/routes/salary-approval.mjs). Salary is worked out only from the Final Attendance Roster: a preview while the roster is
// live, and it can be saved only once the roster of the site and month is locked for salary.
import {idLabel} from '../../shared/trial-id.mjs';
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {REGION_DATA} from '../../shared/region-scope.mjs';
import {isMisAdministrator} from '../../shared/mis-admin-access.mjs';
import {employeeNumber} from '../../shared/hr-employee-master.mjs';
import {preferredPeople} from '../../shared/a-form-people.mjs';
import {STAGE,OFFICE_MAY_SAVE,salaryRole} from '../../shared/salary-approval.mjs';
import {monthRange} from '../../shared/attendance-masters.mjs';
import {validMonth,monthLabel,salaryLines,OT_PAID} from '../../shared/final-roster.mjs';
import {readAFormPeople} from '../services/a-form-people-index.mjs';
import {hrSiteKey,requireHrAttendance} from './hr-attendance-access.mjs';
import {checkMasterLine,checkBankLine,masterProblem,bankProblem,checkAdjustment,salaryLine,salaryTotals,financialYear,pfLine,pfSummary,ecrText,tdsLine,calcNumber,SCHEME_LABEL,
 designationKey,checkRule,builtMaster,sameMaster,sitePtState,arrearsFor,monthsBetween,SCHEMES,RUN_SCHEME_LABEL,runScheme,personScheme,schemeReadiness} from '../../shared/salary-calc.mjs';
import {withHrLoans,typedAdvanceRefusal,HR_LOANS_LABEL} from '../../shared/salary-hr-loans.mjs';
import {withHrIncrementArrear,HR_INCREMENTS_LABEL} from '../../shared/salary-hr-increments.mjs';
import {headcountStop,HR_HEADCOUNT_LABEL} from '../../shared/salary-hr-headcount.mjs';

export const SALARY_SCHEMA=`
 CREATE TABLE IF NOT EXISTS mis_salary_master(employee_number TEXT PRIMARY KEY,employee_name TEXT NOT NULL DEFAULT '',scheme TEXT NOT NULL CHECK(scheme IN ('HPC','FIX','SITE')),
  skill TEXT NOT NULL CHECK((scheme='HPC' AND skill IN ('A','B','C','D')) OR (scheme IN ('FIX','SITE') AND skill='')),fixed_salary NUMERIC(12,2) NOT NULL DEFAULT 0,pt_state TEXT NOT NULL DEFAULT 'None',mess_unit TEXT NOT NULL DEFAULT 'none',
  mess_amount NUMERIC(10,2) NOT NULL DEFAULT 0,pf_applicable BOOLEAN NOT NULL DEFAULT TRUE,pan TEXT NOT NULL DEFAULT '',uan TEXT NOT NULL DEFAULT '',bank_name TEXT NOT NULL DEFAULT '',
  account_no TEXT NOT NULL DEFAULT '',ifsc TEXT NOT NULL DEFAULT '',aadhaar_last4 TEXT NOT NULL DEFAULT '',updated_by TEXT NOT NULL,updated_name TEXT NOT NULL DEFAULT '',updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
 CREATE TABLE IF NOT EXISTS mis_salary_master_log(id BIGSERIAL PRIMARY KEY,employee_number TEXT NOT NULL,before JSONB,after JSONB NOT NULL,source TEXT NOT NULL,by_login TEXT NOT NULL,by_name TEXT NOT NULL DEFAULT '',at TIMESTAMPTZ NOT NULL DEFAULT NOW());
 CREATE INDEX IF NOT EXISTS mis_salary_master_log_person ON mis_salary_master_log(employee_number,at DESC);
 CREATE TABLE IF NOT EXISTS mis_salary_adjustments(id BIGSERIAL PRIMARY KEY,site_key TEXT NOT NULL,site TEXT NOT NULL,month TEXT NOT NULL,employee_number TEXT NOT NULL,employee_name TEXT NOT NULL DEFAULT '',
  other_income INTEGER NOT NULL DEFAULT 0,other_deduction INTEGER NOT NULL DEFAULT 0,salary_advance INTEGER NOT NULL DEFAULT 0,loan_advance INTEGER NOT NULL DEFAULT 0,remark TEXT NOT NULL DEFAULT '',
  entered_by TEXT NOT NULL,entered_name TEXT NOT NULL DEFAULT '',entered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),replaced_at TIMESTAMPTZ,replaced_by TEXT);
 ALTER TABLE mis_salary_adjustments ADD COLUMN IF NOT EXISTS entry_date DATE;
 CREATE UNIQUE INDEX IF NOT EXISTS mis_salary_adjustments_live ON mis_salary_adjustments(site_key,month,employee_number) WHERE replaced_at IS NULL;
 CREATE TABLE IF NOT EXISTS mis_salary_runs(id BIGSERIAL PRIMARY KEY,calc_no TEXT UNIQUE,site_key TEXT NOT NULL,site TEXT NOT NULL,month TEXT NOT NULL,pay_date DATE NOT NULL,status TEXT NOT NULL DEFAULT 'saved',
  lines JSONB NOT NULL,totals JSONB NOT NULL,roster_locked_at TIMESTAMPTZ,saved_by TEXT NOT NULL,saved_name TEXT NOT NULL DEFAULT '',saved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),replaced_at TIMESTAMPTZ,replaced_by TEXT);
 ALTER TABLE mis_salary_runs ADD COLUMN IF NOT EXISTS scheme TEXT NOT NULL DEFAULT 'ALL';
 DROP INDEX IF EXISTS mis_salary_runs_live;
 CREATE UNIQUE INDEX IF NOT EXISTS mis_salary_runs_live_scheme ON mis_salary_runs(site_key,month,scheme) WHERE replaced_at IS NULL;
 CREATE INDEX IF NOT EXISTS mis_salary_runs_month ON mis_salary_runs(month) WHERE replaced_at IS NULL;
 ALTER TABLE mis_salary_master ADD COLUMN IF NOT EXISTS origin TEXT NOT NULL DEFAULT 'manual';
 ALTER TABLE mis_salary_master ADD COLUMN IF NOT EXISTS monthly_other_income NUMERIC(12,2) NOT NULL DEFAULT 0;
 ALTER TABLE mis_salary_master ADD COLUMN IF NOT EXISTS bank_imported BOOLEAN NOT NULL DEFAULT FALSE;
 -- The bank of the line is the account approved in HR Pulse with the RHR's OTP at bank_approved_at, taken here at bank_received_at.
 ALTER TABLE mis_salary_master ADD COLUMN IF NOT EXISTS bank_approved_at TIMESTAMPTZ;
 ALTER TABLE mis_salary_master ADD COLUMN IF NOT EXISTS bank_received_at TIMESTAMPTZ;
 -- Bank details imported before the line was marked: put them back where HR Pulse's replaced them, and mark the line.
 UPDATE mis_salary_master m SET bank_imported=TRUE,bank_name=l.after->>'bankName',account_no=l.after->>'accountNo',ifsc=l.after->>'ifsc'
  FROM (SELECT DISTINCT ON (employee_number) employee_number,after,id FROM mis_salary_master_log WHERE source='bank import' ORDER BY employee_number,id DESC) l
  WHERE m.employee_number=l.employee_number AND NOT m.bank_imported AND m.origin<>'manual'
   AND NOT EXISTS (SELECT 1 FROM mis_salary_master_log a WHERE a.employee_number=l.employee_number AND a.source='hr approved bank' AND a.id>l.id);
 CREATE TABLE IF NOT EXISTS mis_salary_designation_rules(designation_key TEXT PRIMARY KEY,designation TEXT NOT NULL,scheme TEXT NOT NULL CHECK(scheme IN ('HPC','FIX','SITE')),
  skill TEXT NOT NULL CHECK((scheme='HPC' AND skill IN ('A','B','C','D')) OR (scheme IN ('FIX','SITE') AND skill='')),fixed_salary NUMERIC(12,2) NOT NULL DEFAULT 0,updated_by TEXT NOT NULL,updated_name TEXT NOT NULL DEFAULT '',updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
 ALTER TABLE mis_salary_master DROP CONSTRAINT IF EXISTS mis_salary_master_skill_check;
 UPDATE mis_salary_master SET skill='' WHERE scheme='FIX' AND skill<>'';
 ALTER TABLE mis_salary_master ADD CONSTRAINT mis_salary_master_skill_check CHECK((scheme='HPC' AND skill IN ('A','B','C','D')) OR (scheme IN ('FIX','SITE') AND skill=''));
 ALTER TABLE mis_salary_master DROP CONSTRAINT IF EXISTS mis_salary_master_scheme_check;
 ALTER TABLE mis_salary_master ADD CONSTRAINT mis_salary_master_scheme_check CHECK(scheme IN ('HPC','FIX','SITE'));
 ALTER TABLE mis_salary_designation_rules DROP CONSTRAINT IF EXISTS mis_salary_designation_rules_skill_check;
 UPDATE mis_salary_designation_rules SET skill='' WHERE scheme='FIX' AND skill<>'';
 ALTER TABLE mis_salary_designation_rules ADD CONSTRAINT mis_salary_designation_rules_skill_check CHECK((scheme='HPC' AND skill IN ('A','B','C','D')) OR (scheme IN ('FIX','SITE') AND skill=''));
 ALTER TABLE mis_salary_designation_rules DROP CONSTRAINT IF EXISTS mis_salary_designation_rules_scheme_check;
 ALTER TABLE mis_salary_designation_rules ADD CONSTRAINT mis_salary_designation_rules_scheme_check CHECK(scheme IN ('HPC','FIX','SITE'));
 CREATE TABLE IF NOT EXISTS mis_salary_arrears(id BIGSERIAL PRIMARY KEY,ar_no TEXT UNIQUE,site_key TEXT NOT NULL,site TEXT NOT NULL,month TEXT NOT NULL,from_month TEXT NOT NULL,to_month TEXT NOT NULL,
  arrear_date DATE NOT NULL,lines JSONB NOT NULL,totals JSONB NOT NULL,saved_by TEXT NOT NULL,saved_name TEXT NOT NULL DEFAULT '',saved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),replaced_at TIMESTAMPTZ,replaced_by TEXT);
 CREATE UNIQUE INDEX IF NOT EXISTS mis_salary_arrears_live ON mis_salary_arrears(site_key,month) WHERE replaced_at IS NULL;
 CREATE TABLE IF NOT EXISTS mis_salary_rule_log(id BIGSERIAL PRIMARY KEY,designation_key TEXT NOT NULL,before JSONB,after JSONB,by_login TEXT NOT NULL,by_name TEXT NOT NULL DEFAULT '',at TIMESTAMPTZ NOT NULL DEFAULT NOW());`;

const SITES=REGION_DATA.flatMap(region=>region.sites);
export const IMPORT_MAX_LINES=5000;
const fail=(status,message)=>Object.assign(new Error(message),{status});
const lower=value=>String(value||'').trim().toLowerCase();
const clean=(value,max)=>String(value??'').replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
const knownSite=value=>SITES.find(name=>canonicalSiteName(name)===canonicalSiteName(value))||'';
const validDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value||''))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
const masterOut=row=>row&&{number:row.employee_number,scheme:row.scheme,skill:row.skill,fixedSalary:Number(row.fixed_salary),monthlyOtherIncome:Number(row.monthly_other_income)||0,ptState:row.pt_state,messUnit:row.mess_unit,messAmount:Number(row.mess_amount),
 pfApplicable:row.pf_applicable!==false,pan:row.pan,uan:row.uan,bankName:row.bank_name,accountNo:row.account_no,ifsc:row.ifsc,aadhaarLast4:row.aadhaar_last4,origin:row.origin||'manual',...(row.bank_imported?{bankImported:true}:{}),...(row.bank_approved_at?{bankApprovedAt:row.bank_approved_at}:{}),updatedBy:row.updated_name||row.updated_by,updatedAt:row.updated_at};
// The counts of a salary master list: one rule for its screen and for the Payroll Dashboard, so the two cannot differ.
const masterTally=lines=>({schemes:Object.fromEntries([...SCHEMES,'NONE'].map(scheme=>[scheme,lines.filter(line=>line.scheme===scheme).length])),missing:lines.filter(line=>line.problem).length,noBank:lines.filter(line=>!line.problem&&line.bankProblem).length});
const ruleOut=row=>({designation:row.designation,key:row.designation_key,scheme:row.scheme,skill:row.skill,fixedSalary:Number(row.fixed_salary),updatedBy:row.updated_name||row.updated_by,updatedAt:row.updated_at});
// HR Pulse's salary details are read at most every 10 minutes; a failed read keeps the last answer.
const HR_DETAILS_KEEP_MS=10*60_000;
// The accounts approved in HR Pulse are asked again after a minute; right before a Director's approval after 5 seconds.
const HR_BANKS_KEEP_MS=60_000,HR_BANKS_FRESH_MS=5_000;
const adjustOut=row=>({number:row.employee_number,name:row.employee_name,otherIncome:Number(row.other_income),otherDeduction:Number(row.other_deduction),salaryAdvance:Number(row.salary_advance),loanAdvance:Number(row.loan_advance),
 remark:row.remark,by:row.entered_name||row.entered_by,at:row.entered_at,date:row.entry_date_text||''});
const runSchemeOf=row=>runScheme(row?.scheme)||'ALL';
const runOut=row=>row&&{calcNo:row.calc_no,site:row.site,siteKey:row.site_key,month:row.month,monthLabel:monthLabel(row.month),scheme:runSchemeOf(row),schemeLabel:RUN_SCHEME_LABEL[runSchemeOf(row)],payDate:row.pay_date,status:row.status,stage:STAGE[row.status]||row.status,totals:row.totals,
 schemes:runSchemeOf(row)==='ALL'?`HPC ${row.totals?.hpc||0} · Non-HPC ${row.totals?.fixed||0}`:`${RUN_SCHEME_LABEL[runSchemeOf(row)]} ${row.totals?.employees||0}`,savedBy:row.saved_name||row.saved_by,savedAt:row.saved_at,rosterLockedAt:row.roster_locked_at};
const RUN_COLUMNS='id,calc_no,site_key,site,month,scheme,pay_date::text AS pay_date,status,totals,roster_locked_at,saved_by,saved_name,saved_at';

// roster: the Final Attendance Roster (server/routes/final-roster.mjs): siteRoster({site,month}) gives the roster as
// locked, or as it stands now. approvers(): the attendance approvers ([{level,scope,login}]).
// finance(): the Finance logins as approver-style lines (server/routes/salary-bank.mjs). A Finance login is listed its
// locations here and nothing else: no totals, no master, no sheet ("Finance Dept receives bank sheet only").
// notices: the Telegram notice of each salary stage (server/routes/salary-notices.mjs); a save tells the site's RHR.
// hrDetails(): HR Pulse's salary details ({people:[{number,bankName,accountNo,ifsc,pan,uan,scheme,skill,fixedSalary,ptState,messUnit?,messAmount?}]},
// caliber-hr server/mis-salary-details.mjs), or null where HR Pulse is not connected.
// hrLoans: HR Pulse's loans and salary advances (server/routes/salary-hr-loans.mjs; owner, 1 Dec 2026): dues(month) gives
// the month's dues by employee number, null where HR Pulse is not connected. A person with a loan there has the Salary
// advance and Loan advance of the month from HR Pulse, read only here (shared/salary-hr-loans.mjs).
// hrIncrements: HR Pulse's salary increment arrears (server/routes/salary-hr-increments.mjs; owner, 9 Dec 2026): arrears(month)
// gives the month's approved arrears by employee number, paid in the Arrear column (shared/salary-hr-increments.mjs).
// payLists.forSite(site) → {noPh,messExempt}: the employee numbers on the site's No-PH list and Mess exemption list (server/routes/pay-lists.mjs).
export function createSalary({pool,roster,approvers=async()=>[],finance=async()=>[],readIndex=readAFormPeople,notices=null,now=()=>Date.now(),hrDetails=null,hrBanks=null,hrLoans=null,hrIncrements=null,hrHeadcount=null,payLists=null}){
 let schema=null;
 const ensure=()=>schema??=pool.query(SALARY_SCHEMA).catch(error=>{schema=null;throw error;});
 const iso=()=>new Date(now()).toISOString();
 const transaction=async fn=>{const client=await pool.connect();try{await client.query('BEGIN');const result=await fn(client);await client.query('COMMIT');return result;}catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}finally{client.release();}};
 const place=(site,month)=>{
  const name=knownSite(site);
  if(!name)throw fail(400,'Choose a location.');
  if(month!==undefined&&!validMonth(month))throw fail(400,'Choose a month from November 2026.');
  return {site:name,siteKey:canonicalSiteName(name),month};
 };
 // The salary scheme a calculation is for: HPC or FIX for a new one; 'ALL' also for one saved before the split.
 const schemeOf=(value,{saving=false}={})=>{
  const scheme=runScheme(value);
  if(saving?!SCHEMES.includes(scheme):!scheme)throw fail(400,saving?'Choose the salary scheme: HPC or Non-HPC (Fixed), or Site Staff. Salary is saved scheme by scheme.':'Choose the salary scheme.');
  return scheme;
 };
 // The roles of a login at a site: Office HR prepares; RHR and Directors read; an MIS administrator does both.
 async function rolesOf({login,administrator},financeList=[]){
  const list=await approvers();
  return site=>salaryRole(list,login,site,administrator,financeList);
 }
 async function allow(user,site,what='view'){
  const role=(await rolesOf(user))(site);
  if(!role[what])throw fail(403,what==='prepare'?`Salary of ${site} is prepared by its Office HR (Level 2 on Masters › Attendance Approval (Trip Cards)) or an MIS administrator.`:`Salary of ${site} is not given to your login.`);
  return role;
 }
 // Employee Master's people of the site, one line per CMLL number.
 const peopleOf=(index,siteKey)=>{
  const people=new Map();
  for(const [number,everyone] of index.byNumber){
   const one=preferredPeople(everyone.filter(p=>p.listed&&p.siteKeys.includes(siteKey)))[0];
   if(one)people.set(String(number),{number:String(number),employeeId:idLabel('CMPL',number),name:one.name,designation:one.designation,department:one.department||''});
  }
  return people;
 };
 const sitePeople=async siteKey=>peopleOf(await readIndex(pool),siteKey);
 const readMasters=async(db,numbers)=>new Map((numbers.length?(await db.query('SELECT * FROM mis_salary_master WHERE employee_number=ANY($1::text[])',[numbers])).rows:[]).map(row=>[row.employee_number,masterOut(row)]));
 const liveRun=async(db,siteKey,month,scheme,forUpdate=false)=>(await db.query(`SELECT ${RUN_COLUMNS},lines FROM mis_salary_runs WHERE site_key=$1 AND month=$2 AND scheme=$3 AND replaced_at IS NULL${forUpdate?' FOR UPDATE':''}`,[siteKey,month,scheme])).rows[0]||null;
 // Every live calculation of the site and month: one per scheme, or the one saved before the split.
 const liveRuns=async(db,siteKey,month,forUpdate=false)=>(await db.query(`SELECT ${RUN_COLUMNS},lines FROM mis_salary_runs WHERE site_key=$1 AND month=$2 AND replaced_at IS NULL ORDER BY scheme${forUpdate?' FOR UPDATE':''}`,[siteKey,month])).rows;
 const onRun=(run,number)=>(run?.lines||[]).some(line=>String(line.number)===String(number));
 const liveArrear=async(db,siteKey,month,forUpdate=false)=>(await db.query(`SELECT id,ar_no,site,month,from_month,to_month,arrear_date::text AS arrear_date,lines,totals,saved_name,saved_by,saved_at FROM mis_salary_arrears WHERE site_key=$1 AND month=$2 AND replaced_at IS NULL${forUpdate?' FOR UPDATE':''}`,[siteKey,month])).rows[0]||null;
 const arrearOut=row=>row&&{arNo:row.ar_no,site:row.site,month:row.month,from:row.from_month,to:row.to_month,arrearDate:row.arrear_date,lines:row.lines,totals:row.totals,savedBy:row.saved_name||row.saved_by,savedAt:row.saved_at};
 const liveAdjustments=async(db,siteKey,month,mayDelete)=>(await db.query('SELECT *,entry_date::text AS entry_date_text FROM mis_salary_adjustments WHERE site_key=$1 AND month=$2 AND replaced_at IS NULL ORDER BY employee_name,employee_number',[siteKey,month])).rows.map(row=>{
  const entry=adjustOut(row);
  return mayDelete&&(entry.otherIncome||entry.otherDeduction)?{...entry,deleteId:String(row.id)}:entry;
 });

 async function overview({month,user}){
  if(!validMonth(month))throw fail(400,'Choose a month from November 2026.');
  await ensure();
  const role=await rolesOf(user,await Promise.resolve(finance()).catch(()=>[])),mine=SITES.filter(site=>role(site).view||role(site).finance);
  const {rows}=await pool.query(`SELECT ${RUN_COLUMNS} FROM mis_salary_runs WHERE replaced_at IS NULL AND site_key=ANY($1::text[]) ORDER BY saved_at DESC LIMIT 200`,[mine.map(canonicalSiteName)]);
  // A login that is only Finance at a site sees where the sheet is, never its figures.
  const bankOnly=row=>row&&{calcNo:row.calc_no,site:row.site,siteKey:row.site_key,month:row.month,monthLabel:monthLabel(row.month),scheme:runSchemeOf(row),schemeLabel:RUN_SCHEME_LABEL[runSchemeOf(row)],status:row.status,stage:STAGE[row.status]||row.status,totals:{}};
  const sites=[];
  for(const site of mine){
   const siteKey=canonicalSiteName(site),mineAs=role(site),out=mineAs.view?runOut:bankOnly;
   // One calculation per scheme ({HPC, FIX}), or ALL for a month saved before the split.
   const runs=Object.fromEntries(rows.filter(r=>r.site_key===siteKey&&r.month===month).map(r=>[runSchemeOf(r),out(r)]));
   sites.push({site,siteKey,role:mineAs,rosterLocked:Boolean(await roster.monthLocked({site,month})),runs});
  }
  return {month,monthLabel:monthLabel(month),financialYear:financialYear(month).label,sites,runs:rows.filter(row=>role(row.site).view).map(runOut)};
 }
 // The bank account the salary master holds for a person now: a held salary released from the hold salary ledger is
 // paid to it (server/routes/salary-approval.mjs). → Map(number → {accountNo,ifsc,bankName}).
 async function masterBanks(numbers,db=pool){
  await ensure();
  // Not inside another's transaction (db): HR Pulse is never asked while a connection is held.
  if(db===pool)await takeApprovedBanks();
  const masters=await readMasters(db,[...new Set((numbers||[]).map(String))]);
  return new Map([...masters].map(([number,master])=>[number,{accountNo:master.accountNo,ifsc:master.ifsc,bankName:master.bankName}]));
 }
 // A live saved line takes the person's current account from the salary master. This covers both a late account and an
 // account corrected after the sheet was saved. Only a complete master account is copied; no salary figure moves and an
 // approved sheet may take these bank fields too, without reopening it or moving any salary or approval figure.
 // run: a live mis_salary_runs row with its lines. → the row with synchronized bank fields, which are saved.
 async function fillRunBanks(run,db=pool){
  if(!run||!(run.lines||[]).length)return run;
  const banks=await masterBanks(run.lines.map(line=>line.number),db),at_=iso();
  let filled=0;
  const lines=run.lines.map(line=>{
   const bank=banks.get(String(line.number));
   if(!bank?.accountNo||!bank?.ifsc)return line;
   if(line.accountNo===bank.accountNo&&line.ifsc===bank.ifsc&&line.bankName===bank.bankName)return line;
   filled++;
   return {...line,accountNo:bank.accountNo,ifsc:bank.ifsc,bankName:bank.bankName,bankProblem:'',bankFilledAt:at_};
  });
  if(!filled)return run;
  await db.query('UPDATE mis_salary_runs SET lines=$2::jsonb WHERE id=$1 AND replaced_at IS NULL',[run.id,JSON.stringify(lines)]);
  return {...run,lines};
 }
 const masterBank=async(number,db=pool)=>(await masterBanks([number],db)).get(String(number))||null;

 // ---- The salary master builds itself (owner, 30 Nov 2026) from HR Pulse's details and the Designation Salary Rule ----
 let hrKept={at:0,people:new Map(),warning:''},hrReading=null;
 async function hrPeople(){
  if(!hrDetails)return {people:new Map(),warning:''};
  if(now()-hrKept.at<HR_DETAILS_KEEP_MS)return hrKept;
  hrReading??=Promise.resolve().then(hrDetails).then(answer=>{
   hrKept={at:now(),people:new Map((answer?.people||[]).map(p=>[String(employeeNumber(p.number)||p.number),p])),warning:''};
  },error=>{hrKept={...hrKept,at:now()-HR_DETAILS_KEEP_MS+60_000,warning:`Bank details could not be read from HR Pulse (${error?.message||'no answer'}); the last copy is used.`};})
   .finally(()=>{hrReading=null;});
  await hrReading;
  return hrKept;
 }
 // An account approved in HR Pulse with the RHR's OTP (owner, 31 Dec 2026: "it should be directly saved into employee master so that no
 // errors should become while ... generating salaries in salary processing"; point 10 of his 16) is the bank of the salary master line,
 // over a bank imported or typed here. It stays until HR Pulse no longer names it (another approved account, or the bank changed there by
 // another road); then the line follows HR Pulse's ordinary copy again. HR Pulse not answering changes nothing.
 let banksKept={at:0,list:null},banksReading=null;
 async function approvedBanksOf(keepMs){
  if(!hrBanks)return null;
  if(now()-banksKept.at<keepMs)return banksKept.list;
  banksReading??=Promise.resolve().then(hrBanks).then(answer=>{if(!Array.isArray(answer?.banks))throw new Error('no list');
    banksKept={at:now(),list:answer.banks.map(b=>({number:String(employeeNumber(b.number)||b.number),bankName:clean(b.bankName,80),accountNo:String(b.accountNo||''),ifsc:String(b.ifsc||''),at:String(b.approvedAt||'')})).filter(b=>b.accountNo&&b.ifsc&&!Number.isNaN(Date.parse(b.at)))};},
   ()=>{banksKept={at:now(),list:null};}).catch(()=>{banksKept={at:now(),list:null};}).finally(()=>{banksReading=null;});
  await banksReading;
  return banksKept.list;
 }
 async function takeApprovedBanks({fresh=false}={}){
  const list=await approvedBanksOf(fresh?HR_BANKS_FRESH_MS:HR_BANKS_KEEP_MS);
  if(!list)return {read:false,taken:0};
  await ensure();
  const named=new Map(list.map(b=>[b.number,b])),{rows}=await pool.query('SELECT * FROM mis_salary_master WHERE employee_number=ANY($1::text[]) OR bank_approved_at IS NOT NULL',[[...named.keys()]]);
  const due=rows.filter(row=>{const b=named.get(row.employee_number);return !b||row.account_no!==b.accountNo||row.ifsc!==b.ifsc||row.bank_name!==b.bankName||new Date(row.bank_approved_at||0).getTime()!==Date.parse(b.at);});
  if(!due.length)return {read:true,taken:0};
  let taken=0;
  await transaction(async client=>{
   const at_=iso();
   for(const row of due){
    const b=named.get(row.employee_number);
    if(!b){await client.query('UPDATE mis_salary_master SET bank_approved_at=NULL,bank_received_at=NULL WHERE employee_number=$1',[row.employee_number]);continue;}
    // Only over the line as it was read: a change made meanwhile is looked at again a minute later.
    const done=await client.query('UPDATE mis_salary_master SET bank_name=$2,account_no=$3,ifsc=$4,bank_imported=FALSE,bank_approved_at=$5,bank_received_at=$6,updated_at=$6 WHERE employee_number=$1 AND account_no=$7 AND ifsc=$8',[row.employee_number,b.bankName,b.accountNo,b.ifsc,b.at,at_,row.account_no,row.ifsc]);
    if(!done.rowCount)continue;
    taken++;
    const {updatedBy,updatedAt,...was}=masterOut(row);
    await client.query('INSERT INTO mis_salary_master_log(employee_number,before,after,source,by_login,by_name,at) VALUES($1,$2::jsonb,$3::jsonb,$4,$5,$6,$7)',
     [row.employee_number,JSON.stringify(was),JSON.stringify({...was,bankName:b.bankName,accountNo:b.accountNo,ifsc:b.ifsc,bankImported:undefined,bankApprovedAt:b.at}),'hr approved bank','system','Approved in HR Pulse (RHR OTP)',at_]);
   }
  });
  return {read:true,taken};
 }
 // For HR Pulse's Bank update report: the lines that hold an approved account, by its last 4 digits, and when it was taken.
 async function approvedBankList(){
  const {read}=await takeApprovedBanks({fresh:true});
  if(!read)throw fail(503,'The approved accounts could not be read from HR Pulse.');
  const {rows}=await pool.query('SELECT employee_number,right(account_no,4) AS last4,bank_approved_at,bank_received_at FROM mis_salary_master WHERE bank_approved_at IS NOT NULL ORDER BY employee_number');
  return {banks:rows.map(row=>({number:row.employee_number,last4:row.last4,approvedAt:row.bank_approved_at,receivedAt:row.bank_received_at}))};
 }
 const readRules=async(db=pool)=>new Map((await db.query('SELECT * FROM mis_salary_designation_rules')).rows.map(row=>[row.designation_key,ruleOut(row)]));
 const ptOf=site=>{const region=REGION_DATA.find(region=>region.sites.includes(site));return sitePtState(region?.state,region?.code);};
 // The copy of HR Pulse's details as it is kept at this moment, never waited for (Payroll Dashboard): one older than
 // its keep time is asked again behind, and a server that has not read HR Pulse yet says so.
 function hrKeptNow(){
  if(!hrDetails)return {people:new Map(),warning:''};
  if(now()-hrKept.at>=HR_DETAILS_KEEP_MS)void hrPeople().catch(()=>{});
  return hrKept.at?hrKept:{...hrKept,warning:'HR Pulse\'s salary details are being read. Until they arrive the salary master is counted as it is saved.'};
 }
 // people: [{number,name,designation}] of one site. What the salary master would hold for them now: the lines to write
 // and the ones still incomplete. Reads only. hr: a copy of HR Pulse's details already in hand (hrKeptNow), so that
 // nothing waits for HR Pulse and every site of one reading is judged by the same copy.
 async function planBuild(people,site,{hr:given=null}={}){
  const [rules,hr,masters]=await Promise.all([readRules(),given||hrPeople(),readMasters(pool,people.map(p=>String(p.number)))]);
  const writes=[],partial=new Map();
  for(const person of people){
   const number=String(person.number),existing=masters.get(number)||null;
   const built=builtMaster({rule:rules.get(designationKey(person.designation))||null,hr:hr.people.get(number)||null,existing,ptState:ptOf(site)});
   if(built&&masterProblem(built)){partial.set(number,built);continue;}
   if(built&&!sameMaster({origin:'manual',...built},existing))writes.push({number,name:person.name,line:{origin:'manual',...built},existing});
  }
  return {writes,partial,masters,hr};
 }
 // people: [{number,name,designation}] of one site. Each person as Salary Processing would judge them at this moment:
 // the scheme of their line (NONE while none is chosen), whether the line cannot be used yet, and whether it has no
 // bank details. A line a visit to the screen would write is counted as written. Reads only, never waits for HR Pulse,
 // and tells a yes or no for each: no bank detail and no figure leaves it (Salary Tracker, owner 2 Dec 2026).
 async function masterPeek(people,site){
  const hr=hrKeptNow();
  if(!people?.length)return {people:[],hrWarning:hr.warning||''};
  const plan=await planBuild(people,site,{hr}),planned=new Map(plan.writes.map(write=>[write.number,write.line]));
  return {hrWarning:hr.warning||'',people:people.map(person=>{
   const number=String(person.number),master=plan.partial.get(number)||planned.get(number)||plan.masters.get(number)||null;
   return {number,scheme:personScheme(master),problem:Boolean(masterProblem(master)),noBank:Boolean(master&&bankProblem(master))};
  })};
 }
 // Writes what planBuild found changed; a line HR entered keeps its choices.
 async function autoBuild(people,site){
  await takeApprovedBanks();
  const {writes,partial,hr}=await planBuild(people,site);
  if(writes.length)await transaction(async client=>{
   const at_=iso();
   for(const {number,name,line,existing} of writes){
    if(line.origin==='manual'){
     // Only the blanks of HR's own line and HR Pulse's mess, and only while it is still HR's own line as it was read.
     // Only the blanks, HR Pulse's mess and HR Pulse's choice between Non-HPC and Site Staff (builtMaster).
     await client.query(`UPDATE mis_salary_master SET bank_name=$2,account_no=$3,ifsc=$4,pan=$5,uan=$6,updated_at=$7,mess_unit=$11,mess_amount=$12,scheme=$15,aadhaar_last4=$17
      WHERE employee_number=$1 AND origin='manual' AND account_no=$8 AND pan=$9 AND uan=$10 AND mess_unit=$13 AND mess_amount=$14 AND scheme=$16 AND aadhaar_last4=$18`,
      [number,line.bankName,line.accountNo,line.ifsc,line.pan,line.uan,at_,existing.accountNo,existing.pan,existing.uan,line.messUnit,line.messAmount,existing.messUnit,existing.messAmount,line.scheme,existing.scheme,line.aadhaarLast4||'',existing.aadhaarLast4||'']);
    }else{
     await client.query(`INSERT INTO mis_salary_master(employee_number,employee_name,scheme,skill,fixed_salary,pt_state,mess_unit,mess_amount,pf_applicable,pan,uan,bank_name,account_no,ifsc,aadhaar_last4,origin,updated_by,updated_name,updated_at,monthly_other_income)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'system','Built from masters',$17,$18)
      ON CONFLICT(employee_number) DO UPDATE SET employee_name=EXCLUDED.employee_name,scheme=EXCLUDED.scheme,skill=EXCLUDED.skill,fixed_salary=EXCLUDED.fixed_salary,pt_state=EXCLUDED.pt_state,
       mess_unit=EXCLUDED.mess_unit,mess_amount=EXCLUDED.mess_amount,pf_applicable=EXCLUDED.pf_applicable,pan=EXCLUDED.pan,uan=EXCLUDED.uan,aadhaar_last4=EXCLUDED.aadhaar_last4,
       bank_name=CASE WHEN mis_salary_master.bank_imported OR mis_salary_master.bank_approved_at IS NOT NULL THEN mis_salary_master.bank_name ELSE EXCLUDED.bank_name END,
       account_no=CASE WHEN mis_salary_master.bank_imported OR mis_salary_master.bank_approved_at IS NOT NULL THEN mis_salary_master.account_no ELSE EXCLUDED.account_no END,
       ifsc=CASE WHEN mis_salary_master.bank_imported OR mis_salary_master.bank_approved_at IS NOT NULL THEN mis_salary_master.ifsc ELSE EXCLUDED.ifsc END,origin=EXCLUDED.origin,monthly_other_income=EXCLUDED.monthly_other_income,updated_by=EXCLUDED.updated_by,updated_name=EXCLUDED.updated_name,updated_at=EXCLUDED.updated_at
      WHERE mis_salary_master.origin<>'manual'`,
      [number,name||'',line.scheme,line.skill,line.fixedSalary,line.ptState,line.messUnit,line.messAmount,line.pfApplicable,line.pan,line.uan,line.bankName,line.accountNo,line.ifsc,line.aadhaarLast4||'',line.origin,at_,line.monthlyOtherIncome||0]);
    }
    const {updatedBy,updatedAt,...before}=existing||{};
    await client.query('INSERT INTO mis_salary_master_log(employee_number,before,after,source,by_login,by_name,at) VALUES($1,$2::jsonb,$3::jsonb,$4,$5,$6,$7)',
     [number,existing?JSON.stringify(before):null,JSON.stringify(line),'auto','system','Built from masters',at_]);
   }
  });
  // A line built just now from the ordinary copy, which can be minutes older than the approval.
  if(writes.some(write=>!write.existing))await takeApprovedBanks();
  return {built:writes.length,partial,hr,hrWarning:hr.warning,hrConnected:Boolean(hrDetails)};
 }

 // ---- Designation Salary Rule: one scheme and category per designation, for every site ----
 async function rules({site,user}){
  await ensure();
  const at=site?place(site):null;
  if(at)await allow(user,at.site);else if(!user.administrator)throw fail(403,'Choose a location.');
  const saved=await readRules(),counts=new Map();
  if(at)for(const person of (await sitePeople(at.siteKey)).values()){
   const key=designationKey(person.designation);if(!key)continue;
   const one=counts.get(key)||{designation:person.designation,key,people:0};one.people++;counts.set(key,one);
  }
  const keys=new Set([...counts.keys(),...(at?[]:saved.keys())]);
  const list=[...keys].map(key=>({designation:counts.get(key)?.designation||saved.get(key)?.designation||key,key,people:counts.get(key)?.people||0,rule:saved.get(key)||null}))
   .sort((a,b)=>b.people-a.people||a.designation.localeCompare(b.designation));
  return {site:at?.site||'',designations:list,canEdit:Boolean(user.administrator)};
 }
 async function rulesSave({rules:list,user}){
  if(!user.administrator)throw fail(403,'The Designation Salary Rule is set by an MIS administrator: it applies to every site.');
  if(!Array.isArray(list)||!list.length||list.length>500)throw fail(400,'Send 1 to 500 designation rules.');
  await ensure();
  const checked=list.map(checkRule),wrong=checked.filter(r=>r.error);
  if(wrong.length)throw Object.assign(fail(400,`${wrong.length} rule${wrong.length===1?' is':'s are'} not complete. Nothing was saved.`),{problems:wrong.map((r,i)=>({line:i+1,employeeId:'',problem:r.error}))});
  const who=lower(user.login),label=clean(user.name,80)||who,at_=iso();let saved=0,removed=0;
  await transaction(async client=>{
   const before=await readRules(client);
   for(const rule of checked){
    const old=before.get(rule.key)||null;
    if(rule.remove){if(!old)continue;await client.query('DELETE FROM mis_salary_designation_rules WHERE designation_key=$1',[rule.key]);removed++;}
    else{
     if(old&&old.scheme===rule.scheme&&old.skill===rule.skill&&old.fixedSalary===rule.fixedSalary)continue;
     await client.query(`INSERT INTO mis_salary_designation_rules(designation_key,designation,scheme,skill,fixed_salary,updated_by,updated_name,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT(designation_key) DO UPDATE SET designation=EXCLUDED.designation,scheme=EXCLUDED.scheme,skill=EXCLUDED.skill,fixed_salary=EXCLUDED.fixed_salary,updated_by=EXCLUDED.updated_by,updated_name=EXCLUDED.updated_name,updated_at=EXCLUDED.updated_at`,
      [rule.key,rule.designation,rule.scheme,rule.skill,rule.fixedSalary,who,label,at_]);saved++;
    }
    await client.query('INSERT INTO mis_salary_rule_log(designation_key,before,after,by_login,by_name,at) VALUES($1,$2::jsonb,$3::jsonb,$4,$5,$6)',
     [rule.key,old?JSON.stringify(old):null,rule.remove?null:JSON.stringify(rule),who,label,at_]);
   }
  });
  return {saved,removed};
 }

 // ---- Salary master ----
 async function masterClassification(siteKey,numbers){
  const people=await sitePeople(siteKey);
  const assigned=numbers.filter(number=>people.has(number));
  if(!assigned.length)return [];
  const {rows}=await pool.query('SELECT employee_number AS number,scheme,skill FROM mis_salary_master WHERE employee_number=ANY($1::text[])',[assigned]);
  return rows;
 }

 async function masterList({site,user}){
  const at=place(site);
  await allow(user,at.site);
  await ensure();
  const people=await sitePeople(at.siteKey),build=await autoBuild([...people.values()],at.site),masters=await readMasters(pool,[...people.keys()]);
  const lines=[...people.values()].map(person=>{const master=build.partial.get(String(person.number))||masters.get(person.number)||null;return {...person,master,scheme:personScheme(master),problem:masterProblem(master),bankProblem:master?bankProblem(master):''};}).sort((a,b)=>a.name.localeCompare(b.name));
  return {site:at.site,people:lines,...masterTally(lines),
   built:build.built,hrWarning:build.hrWarning,hrConnected:build.hrConnected,origins:Object.fromEntries(['rule','hr','manual'].map(o=>[o,lines.filter(l=>l.master?.origin===o).length]))};
 }
 // The salary master of every site as its screen would show it at this moment, with nothing written and no wait for
 // HR Pulse (Payroll Dashboard, owner 2 Dec 2026). A line a visit to the screen would write is counted as written.
 // No bank detail leaves this function: a line says only that one is missing. One site after another, so the
 // dashboard never holds more than two connections.
 async function masterGlance(){
  await ensure();
  const index=await readIndex(pool),hr=hrKeptNow(),sites=[];
  for(const site of SITES){
   const siteKey=canonicalSiteName(site),people=[...peopleOf(index,siteKey).values()],plan=await planBuild(people,site,{hr}),planned=new Map(plan.writes.map(write=>[write.number,write.line]));
   const lines=people.map(person=>{
    const master=plan.partial.get(person.number)||planned.get(person.number)||plan.masters.get(person.number)||null;
    return {...person,scheme:personScheme(master),problem:masterProblem(master),bankProblem:master?bankProblem(master):''};
   }).sort((a,b)=>a.name.localeCompare(b.name));
   sites.push({site,siteKey,lines,...masterTally(lines)});
  }
  return {sites,hrWarning:hr.warning||''};
 }
 // The live salary sheets of a month at every site: number, scheme and stage, never an amount (Payroll Dashboard).
 async function monthRuns({month}){
  if(!validMonth(month))throw fail(400,'Choose a month from November 2026.');
  await ensure();
  const {rows}=await pool.query('SELECT calc_no,site_key,site,scheme,status,roster_locked_at,saved_at FROM mis_salary_runs WHERE replaced_at IS NULL AND month=$1 ORDER BY calc_no',[month]);
  return rows.map(row=>({calcNo:row.calc_no,site:row.site,siteKey:row.site_key,scheme:runSchemeOf(row),schemeLabel:RUN_SCHEME_LABEL[runSchemeOf(row)],status:row.status,stage:STAGE[row.status]||row.status,rosterLockedAt:row.roster_locked_at,savedAt:row.saved_at}));
 }
 // site → the login's salary role there, with Finance (the rule of the overview above), for pages that list sites.
 const rolesFor=async user=>rolesOf(user,await Promise.resolve(finance()).catch(()=>[]));
 // lines: salary master lines as entered or read from the Excel. Every person must be of this site; all saved or none.
 async function masterSave({site,lines,source='edit',user}){
  const at=place(site);
  await allow(user,at.site,'prepare');
  if(!Array.isArray(lines)||!lines.length)throw fail(400,'No salary master line to save.');
  if(lines.length>IMPORT_MAX_LINES)throw fail(400,`Save up to ${IMPORT_MAX_LINES.toLocaleString('en-IN')} lines at a time.`);
  await ensure();
  const people=await sitePeople(at.siteKey),checked=[],problems=[],seen=new Set();
  lines.forEach((raw,index)=>{
   const line=checkMasterLine(raw),where=Number(raw?.line)||index+1,id=line.number?idLabel('CMPL',line.number):clean(raw?.employeeId,30)||'(blank)';
   if(line.error)return problems.push({line:where,employeeId:id,problem:line.error});
   if(seen.has(line.number))return problems.push({line:where,employeeId:id,problem:'This employee is on two lines. Keep one.'});
   if(!people.has(line.number))return problems.push({line:where,employeeId:id,problem:`Not an employee of ${at.site} in Employee Master.`});
   seen.add(line.number);checked.push(line);
  });
  if(problems.length)throw Object.assign(fail(400,`${problems.length} line${problems.length===1?' has':'s have'} a problem. Nothing was saved.`),{problems:problems.slice(0,200)});
  const who=lower(user.login),label=clean(user.name,80)||who,at_=iso();
  let added=0,bankKept=0;
  await takeApprovedBanks();
  await transaction(async client=>{
   const before=await readMasters(client,checked.map(l=>l.number));
   // An account approved in HR Pulse stays, whatever the line sends: it is changed there only.
   for(const line of checked){const old=before.get(line.number);if(!old?.bankApprovedAt)continue;if((line.accountNo||line.ifsc)&&(line.accountNo!==old.accountNo||line.ifsc!==old.ifsc))bankKept++;Object.assign(line,{bankName:old.bankName,accountNo:old.accountNo,ifsc:old.ifsc});}
   added=checked.filter(line=>!before.has(line.number)).length;
   for(const line of checked){
    await client.query(`INSERT INTO mis_salary_master(employee_number,employee_name,scheme,skill,fixed_salary,pt_state,mess_unit,mess_amount,pf_applicable,pan,uan,bank_name,account_no,ifsc,aadhaar_last4,updated_by,updated_name,updated_at,origin,monthly_other_income)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,'manual',$19)
     ON CONFLICT(employee_number) DO UPDATE SET employee_name=EXCLUDED.employee_name,scheme=EXCLUDED.scheme,skill=EXCLUDED.skill,fixed_salary=EXCLUDED.fixed_salary,pt_state=EXCLUDED.pt_state,mess_unit=EXCLUDED.mess_unit,
      mess_amount=EXCLUDED.mess_amount,pf_applicable=EXCLUDED.pf_applicable,pan=EXCLUDED.pan,uan=EXCLUDED.uan,bank_name=CASE WHEN mis_salary_master.bank_approved_at IS NULL THEN EXCLUDED.bank_name ELSE mis_salary_master.bank_name END,
      account_no=CASE WHEN mis_salary_master.bank_approved_at IS NULL THEN EXCLUDED.account_no ELSE mis_salary_master.account_no END,ifsc=CASE WHEN mis_salary_master.bank_approved_at IS NULL THEN EXCLUDED.ifsc ELSE mis_salary_master.ifsc END,
      aadhaar_last4=CASE WHEN EXCLUDED.aadhaar_last4='' THEN mis_salary_master.aadhaar_last4 ELSE EXCLUDED.aadhaar_last4 END,origin='manual',monthly_other_income=EXCLUDED.monthly_other_income,updated_by=EXCLUDED.updated_by,updated_name=EXCLUDED.updated_name,updated_at=EXCLUDED.updated_at`,
     [line.number,people.get(line.number).name,line.scheme,line.skill,line.fixedSalary,line.ptState,line.messUnit,line.messAmount,line.pfApplicable,line.pan,line.uan,line.bankName,line.accountNo,line.ifsc,line.aadhaarLast4,who,label,at_,line.monthlyOtherIncome||0]);
    const {updatedBy,updatedAt,...old}=before.get(line.number)||{};
    await client.query('INSERT INTO mis_salary_master_log(employee_number,before,after,source,by_login,by_name,at) VALUES($1,$2::jsonb,$3::jsonb,$4,$5,$6,$7)',[line.number,before.has(line.number)?JSON.stringify(old):null,JSON.stringify(line),source==='import'?'import':'edit',who,label,at_]);
   }
  });
  return {site:at.site,saved:checked.length,added,changed:checked.length-added,...(bankKept?{bankKept}:{})};
 }

 // Bank-only import: Employee ID chooses an existing salary master line. No salary scheme, rate, deduction or
 // calculation field is accepted from this route, so importing a bank workbook cannot alter payroll figures.
 async function bankSave({site,lines,user}){
  const at=place(site);
  await allow(user,at.site,'prepare');
  if(!Array.isArray(lines)||!lines.length)throw fail(400,'No bank detail line to save.');
  if(lines.length>IMPORT_MAX_LINES)throw fail(400,`Save up to ${IMPORT_MAX_LINES.toLocaleString('en-IN')} lines at a time.`);
  await ensure();
  const people=await sitePeople(at.siteKey),checked=[],problems=[],seen=new Set();
  lines.forEach((raw,index)=>{
   const line=checkBankLine(raw),where=Number(raw?.line)||index+1,id=line.number?idLabel('CMPL',line.number):clean(raw?.employeeId,30)||'(blank)';
   if(line.error)return problems.push({line:where,employeeId:id,problem:line.error});
   if(seen.has(line.number))return problems.push({line:where,employeeId:id,problem:'This employee is on two lines. Keep one.'});
   if(!people.has(line.number))return problems.push({line:where,employeeId:id,problem:`Not an employee of ${at.site} in Employee Master.`});
   seen.add(line.number);checked.push({...line,line:where});
  });
  await takeApprovedBanks();
  const before=await readMasters(pool,checked.map(line=>line.number));
  for(const line of checked){const old=before.get(line.number);if(old?.bankApprovedAt&&(old.accountNo!==line.accountNo||old.ifsc!==line.ifsc))problems.push({line:line.line,employeeId:idLabel('CMPL',line.number),problem:'The bank of this employee is approved in HR Pulse with the RHR’s OTP. Change it in HR Pulse › Bank accounts.'});}
  for(const line of checked)if(!before.has(line.number))problems.push({line:line.line,employeeId:idLabel('CMPL',line.number),problem:'Set this employee’s salary master first; the bank import changes bank details only.'});
  if(problems.length)throw Object.assign(fail(400,`${problems.length} line${problems.length===1?' has':'s have'} a problem. Nothing was saved.`),{problems:problems.slice(0,200)});
  const who=lower(user.login),label=clean(user.name,80)||who,at_=iso();let changed=0;
  await transaction(async client=>{
   const locked=await readMasters(client,checked.map(line=>line.number));
   for(const line of checked){
    const old=locked.get(line.number);
    if(!old)throw fail(409,`${idLabel('CMPL',line.number)} no longer has a salary master line. Nothing was saved.`);
    const different=old.bankName!==line.bankName||old.accountNo!==line.accountNo||old.ifsc!==line.ifsc;
    if(different)changed++;
    await client.query('UPDATE mis_salary_master SET employee_name=$2,bank_name=$3,account_no=$4,ifsc=$5,bank_imported=TRUE,updated_by=$6,updated_name=$7,updated_at=$8 WHERE employee_number=$1',[line.number,people.get(line.number).name,line.bankName,line.accountNo,line.ifsc,who,label,at_]);
    const {updatedBy,updatedAt,...was}=old,after={...was,bankName:line.bankName,accountNo:line.accountNo,ifsc:line.ifsc};
    await client.query('INSERT INTO mis_salary_master_log(employee_number,before,after,source,by_login,by_name,at) VALUES($1,$2::jsonb,$3::jsonb,$4,$5,$6,$7)',[line.number,JSON.stringify(was),JSON.stringify(after),'bank import',who,label,at_]);
   }
  });
  return {site:at.site,saved:checked.length,changed,unchanged:checked.length-changed};
 }

 // ---- Other income and deductions of the month ----
 // Office HR changes the entries and saves again only while the sheet has not passed RHR, or once it was sent back (shared/salary-approval.mjs).
 const refuseAfterSave=run=>{if(run&&!OFFICE_MAY_SAVE.includes(run.status))throw fail(409,`${run.calc_no} of this location and month has moved on to approval (${STAGE[run.status]||run.status}). It has to come back to Office HR before anything changes.`);};
 // HR Pulse's loan dues of the month: {dues (Map by number, or null where HR Pulse is not connected), problem}.
 async function hrLoanDues(month){
  if(!hrLoans)return {dues:null,problem:''};
  try{return {dues:await hrLoans.dues(month),problem:''};}
  catch(error){return {dues:null,problem:`The salary advance and loan dues of ${HR_LOANS_LABEL} could not be read (${error.message}).`};}
 }
 // The headcount stop (owner, 30 Dec 2026; shared/salary-hr-headcount.mjs): {stop (why the site's salary of the month cannot be
 // saved, or ''), problem (HR Pulse could not be read), status}. A site HR Pulse does not reconcile is never stopped.
 async function hrHeadcountOf(site,month){
  if(!hrHeadcount)return {connected:false,problem:'',stop:'',status:''};
  try{const line=await hrHeadcount.status(site,month);return {connected:line!==null,problem:'',stop:headcountStop(line,site,monthLabel(month)),status:line?.status||''};}
  catch(error){return {connected:false,problem:`The headcount reconciliation of ${HR_HEADCOUNT_LABEL} could not be read (${error.message}).`,stop:'',status:''};}
 }
 // HR Pulse's increment arrears of the month: {dues (Map by number, or null where HR Pulse is not connected), problem}.
 async function hrIncrementArrears(month){
  if(!hrIncrements)return {dues:null,problem:''};
  try{return {dues:await hrIncrements.arrears(month),problem:''};}
  catch(error){return {dues:null,problem:`The salary increment arrears of ${HR_INCREMENTS_LABEL} could not be read (${error.message}).`};}
 }
 // Paid once (owner, 9 Dec 2026): before a sheet is saved (or re-run), the exact HR Pulse arrear lines it pays (by id) are
 // taken in HR Pulse, all or none, so HR Pulse's own payroll leaves them out; a line approved after the sheet was worked out
 // is never taken by it. A line paid meanwhile in an HR Pulse payslip, or held by another sheet, stops the save. After the
 // save, the sheet's lines no longer on it are freed (settleArrears); a failed save frees what it took, a deleted sheet all.
 // ref: the sheet's place, the same for every save of it.
 const arrearRef=(site,month,scheme)=>`${site} ${month} ${scheme}`.slice(0,40);
 const arrearIds=lines=>(lines||[]).flatMap(l=>(l.hrIncrements||[]).map(a=>a.id)).filter(Boolean);
 async function claimArrears({site,month,scheme,sheet}){
  const ids=arrearIds(sheet.lines);
  if(!ids.length||!hrIncrements?.claim)return [];
  let answer;
  try{answer=await hrIncrements.claim({ref:arrearRef(site,month,scheme),month,ids});}
  catch(error){throw fail(503,`The salary increment arrears could not be taken in ${HR_INCREMENTS_LABEL} (${error.message}). Save again in a minute.`);}
  const refused=answer?.refused||[];
  if(refused.length){
   const who=[...new Set(refused.map(r=>{const line=sheet.lines.find(l=>(l.hrIncrements||[]).some(a=>a.id===r.id));return `${line?.employeeId||r.number} (${r.reason})`;}))];
   throw fail(409,`${who.length} salary increment arrear${who.length===1?'':'s'} of this sheet changed in ${HR_INCREMENTS_LABEL} just now: ${who.slice(0,5).join(', ')}. Open the sheet again and save.`);
  }
  return ids;
 }
 const freeArrears=async(input)=>{
  try{await hrIncrements.release(input);return '';}
  catch(error){return `Some increment arrears stay taken by this sheet in ${HR_INCREMENTS_LABEL} (${error.message}); save the sheet again to put it right.`;}
 };
 // After a save: every line of the place's sheet but those it now pays is free again (people no longer on it).
 const settleArrears=({site,month,scheme,ids})=>hrIncrements?.release?freeArrears({ref:arrearRef(site,month,scheme),month,keep:ids}):'';
 // A save that failed: what it took is freed, except the lines the live sheet of the place still pays.
 async function releaseArrears({site,siteKey,month,scheme,ids}){
  if(!hrIncrements?.release||!ids?.length)return '';
  const kept=new Set(arrearIds((await liveRun(pool,siteKey,month,scheme))?.lines));
  const give=ids.filter(id=>!kept.has(id));
  return give.length?freeArrears({ref:arrearRef(site,month,scheme),month,ids:give}):'';
 }
 async function adjustments({site,month,user}){
  const at=place(site,month);
  const role=await allow(user,at.site);
  await ensure();
  const [entries,loans,people]=await Promise.all([liveAdjustments(pool,at.siteKey,month,role.prepare),hrLoanDues(month),hrLoans?sitePeople(at.siteKey):new Map()]);
  // The people of the site whose Salary advance and Loan advance come from HR Pulse this month (read only on the screen).
  const fromHr=loans.dues?Object.fromEntries([...people.keys()].filter(n=>loans.dues.has(n)).map(n=>{const due=loans.dues.get(n);return [n,{salaryAdvance:due.salaryAdvance,loanAdvance:due.loanAdvance}];})):{};
  return {site:at.site,month,entries,hrLoans:{connected:Boolean(loans.dues),problem:loans.problem,people:fromHr}};
 }
 async function adjustmentSave({site,month,number,body,user,otherOnly=false}){
  const at=place(site,month),no=employeeNumber(number);
  const entry=checkAdjustment(otherOnly?{otherIncome:body.otherIncome,otherDeduction:body.otherDeduction,remark:body.remark}:body);
  const date=otherOnly?String(body.date||''):null;
  await allow(user,at.site,'prepare');
  if(!no)throw fail(400,'Choose the employee.');
  if(entry.error)throw fail(400,entry.error);
  if(otherOnly){
   if(!date||!Number.isFinite(Date.parse(date+'T00:00:00Z'))||!validDate(date))throw fail(400,'Choose a valid entry date.');
   if(!entry.otherIncome&&!entry.otherDeduction)throw fail(400,'Enter an amount for other income or other deduction.');
  }
  await ensure();
  const person=(await sitePeople(at.siteKey)).get(no);
  if(!person)throw fail(409,`Choose an employee of ${at.site}.`);
  // A person with a loan in HR Pulse: the two boxes come from there (HR Pulse not answering never stops other entries).
  if(entry.salaryAdvance||entry.loanAdvance){
   const refusal=typedAdvanceRefusal(entry,(await hrLoanDues(month)).dues?.get(no),person.name);
   if(refusal)throw fail(409,refusal);
  }
  const who=lower(user.login),label=clean(user.name,80)||who;
  return transaction(async client=>{
   await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',['salary-run:'+at.siteKey+':'+month]);
   // The calculation the person is paid in: of their scheme, one they are already on, or the one saved before the split.
   const scheme=personScheme((await readMasters(client,[no])).get(no));
   for(const run of await liveRuns(client,at.siteKey,month,true))if(run.scheme==='ALL'||run.scheme===scheme||onRun(run,no))refuseAfterSave(run);
   const previous=(await client.query('UPDATE mis_salary_adjustments SET replaced_at=$4,replaced_by=$5 WHERE site_key=$1 AND month=$2 AND employee_number=$3 AND replaced_at IS NULL RETURNING salary_advance,loan_advance,entry_date::text AS entry_date',[at.siteKey,month,no,iso(),who])).rows[0];
   if(otherOnly&&previous){
    entry.salaryAdvance=Number(previous.salary_advance);
    entry.loanAdvance=Number(previous.loan_advance);
   }
   const nothing=!entry.otherIncome&&!entry.otherDeduction&&!entry.salaryAdvance&&!entry.loanAdvance;
   const added=nothing?null:(await client.query(`INSERT INTO mis_salary_adjustments(site_key,site,month,employee_number,employee_name,other_income,other_deduction,salary_advance,loan_advance,remark,entered_by,entered_name,entered_at,entry_date)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,[at.siteKey,at.site,month,no,person.name,entry.otherIncome,entry.otherDeduction,entry.salaryAdvance,entry.loanAdvance,entry.remark,who,label,iso(),date||previous?.entry_date||null])).rows[0];
   return {site:at.site,month,number:no,name:person.name,...entry,date,cleared:nothing,...(otherOnly&&added?{deleteId:String(added.id)}:{})};
  });
 }

 async function deleteOtherAdjustment({site,month,number,deleteId,user}){
  const at=place(site,month),no=employeeNumber(number),who=lower(user.login);
  await allow(user,at.site,'prepare');
  if(!no||!/^\d{1,19}$/.test(String(deleteId||'')))throw fail(400,'Choose a saved entry to delete.');
  await ensure();
  return transaction(async client=>{
   await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',['salary-run:'+at.siteKey+':'+month]);
   const row=(await client.query('SELECT * FROM mis_salary_adjustments WHERE site_key=$1 AND month=$2 AND employee_number=$3 AND replaced_at IS NULL',[at.siteKey,month,no])).rows[0];
   if(!row||String(row.id)!==String(deleteId)||(!Number(row.other_income)&&!Number(row.other_deduction)))throw fail(409,'This entry has changed or already been deleted. Reload Saved entries.');
   const scheme=personScheme((await readMasters(client,[no])).get(no));
   for(const run of await liveRuns(client,at.siteKey,month,true))if(run.scheme==='ALL'||run.scheme===scheme||onRun(run,no))refuseAfterSave(run);
   await client.query('UPDATE mis_salary_adjustments SET replaced_at=$2,replaced_by=$3 WHERE id=$1',[row.id,iso(),who]);
   if(Number(row.salary_advance)||Number(row.loan_advance)){
    await client.query(`INSERT INTO mis_salary_adjustments(site_key,site,month,employee_number,employee_name,other_income,other_deduction,salary_advance,loan_advance,remark,entered_by,entered_name,entered_at)
     SELECT site_key,site,month,employee_number,employee_name,0,0,salary_advance,loan_advance,remark,entered_by,entered_name,entered_at FROM mis_salary_adjustments WHERE id=$1`,[row.id]);
   }
   return {site:at.site,month,...adjustOut(row)};
  });
 }

 async function bulkOtherAdjustments({site,month,date,lines,apply=false,user}){
  const at=place(site,month);
  await allow(user,at.site,'prepare');
  if(!validDate(date))throw fail(400,'Choose a valid entry date.');
  if(!Array.isArray(lines)||!lines.length||lines.length>IMPORT_MAX_LINES)throw fail(400,`Import 1 to ${IMPORT_MAX_LINES} Excel rows.`);
  await ensure();
  const people=await sitePeople(at.siteKey),seen=new Set(),checked=[];
  for(const [index,line] of lines.entries()){
   const employeeId=clean(line?.employeeId,40),no=employeeNumber(employeeId),person=no&&people.get(no);
   const entry=checkAdjustment({otherIncome:line?.otherIncome,otherDeduction:line?.otherDeduction,remark:line?.remark});
   let problem='';
   if(!no)problem='Write a valid Employee ID.';
   else if(seen.has(no))problem='Employee ID is repeated in the file.';
   else if(!person)problem=`Employee is not active at ${at.site}.`;
   else if(entry.error)problem=entry.error;
   else if(!entry.otherIncome&&!entry.otherDeduction)problem='Enter other income or other deduction.';
   if(no)seen.add(no);
   checked.push({line:index+1,employeeId:employeeId||'',number:no||'',name:person?.name||clean(line?.name,120),otherIncome:entry.otherIncome||0,otherDeduction:entry.otherDeduction||0,remark:entry.remark||'',problem});
  }
  const problems=checked.filter(line=>line.problem);
  if(apply&&problems.length)throw Object.assign(fail(400,`${problems.length} imported row${problems.length===1?' has':'s have'} a problem. Nothing was saved.`),{problems});
  if(!apply)return {site:at.site,month,date,lines:checked,ready:checked.length-problems.length,problems:problems.length};
  const saved=[];
  for(const line of checked)saved.push(await adjustmentSave({site:at.site,month,number:line.number,body:{date,otherIncome:line.otherIncome,otherDeduction:line.otherDeduction,remark:line.remark},user,otherOnly:true}));
  return {site:at.site,month,date,saved:saved.length,lines:checked};
 }

 async function deleteSiteOtherAdjustments({site,month,confirmation,user}){
  const at=place(site,month),phrase='DELETE OTHER INCOME DEDUCTIONS';
  await allow(user,at.site,'prepare');
  if(String(confirmation||'').trim()!==phrase)throw fail(400,`Type ${phrase} to permanently delete this site's data.`);
  await ensure();
  const who=lower(user.login),label=clean(user.name,80)||who;
  return transaction(async client=>{
   await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',['salary-run:'+at.siteKey+':'+month]);
   const current=(await client.query(`SELECT * FROM mis_salary_adjustments WHERE site_key=$1 AND month=$2 AND replaced_at IS NULL AND (other_income<>0 OR other_deduction<>0) FOR UPDATE`,[at.siteKey,month])).rows;
   const numbers=[...new Set(current.map(row=>row.employee_number))],masters=await readMasters(client,numbers);
   for(const run of await liveRuns(client,at.siteKey,month,true))if(run.scheme==='ALL'||numbers.some(no=>run.scheme===personScheme(masters.get(no))||onRun(run,no)))refuseAfterSave(run);
   const removed=(await client.query(`DELETE FROM mis_salary_adjustments WHERE site_key=$1 AND month=$2 AND (other_income<>0 OR other_deduction<>0) RETURNING id`,[at.siteKey,month])).rowCount;
   for(const row of current.filter(row=>Number(row.salary_advance)||Number(row.loan_advance)))await client.query(`INSERT INTO mis_salary_adjustments(site_key,site,month,employee_number,employee_name,other_income,other_deduction,salary_advance,loan_advance,remark,entered_by,entered_name,entered_at,entry_date)
    VALUES($1,$2,$3,$4,$5,0,0,$6,$7,$8,$9,$10,$11,$12)`,[row.site_key,row.site,row.month,row.employee_number,row.employee_name,row.salary_advance,row.loan_advance,row.remark,who,label,iso(),row.entry_date]);
   return {site:at.site,month,deleted:removed,current:current.length,preservedAdvances:current.filter(row=>Number(row.salary_advance)||Number(row.loan_advance)).length};
  });
 }

 // What each person was already paid in saved calculations of this financial year, before this month (any site).
 async function priorPaid(month){
  const fy=financialYear(month),paid=new Map();
  if(month<=fy.from)return paid;
  const {rows}=await pool.query('SELECT month,lines FROM mis_salary_runs WHERE replaced_at IS NULL AND month>=$1 AND month<$2',[fy.from,month]);
  for(const run of rows)for(const line of run.lines||[]){
   const one=paid.get(line.number)||paid.set(line.number,{months:new Set(),paid:0,tds:0}).get(line.number);
   one.months.add(run.month);one.paid+=Number(line.gross||0)+Number(line.exGratia||0);one.tds+=Number(line.tds||0);
  }
  return new Map([...paid].map(([number,one])=>[number,{months:one.months.size,paid:one.paid,tds:one.tds}]));
 }
 // The salary sheet of a site, month and scheme as it works out now, from the roster (as locked, or as it stands).
 // scheme HPC or FIX: only the people of that scheme; a person already paid in the other scheme's live calculation of the
 // month is left out (`elsewhere`), so nobody is paid twice; people with payable days and no scheme are named (`noScheme`).
 // scheme ALL (or none): everybody, as before the split.
 async function calculate({site,month,scheme:asked,user}){
  const at=place(site,month),scheme=runScheme(asked)||'ALL';
  await allow(user,at.site);
  await ensure();
  const sheet=await roster.siteRoster({site:at.site,month}),people=sheet.locked&&Array.isArray(sheet.salary)?sheet.salary:salaryLines(sheet);
  return sheetOf({site:at.site,month,scheme,people,locked:Boolean(sheet.locked),rosterLockedAt:sheet.lockedAt||sheet.state?.lockedAt||null});
 }
 // The sheet of the given roster people, already checked for access. write false: the salary master lines are only planned
 // (as masterPeek does) and nothing is written. ignoreOtherSchemes: a person goes by the scheme on their master alone, the
 // other scheme's live run is not read for `elsewhere` (a re-run replaces both schemes together).
 async function sheetOf({site,month,scheme,people,locked,rosterLockedAt,write=true,ignoreOtherSchemes=false}){
  const at=place(site,month);
  const plan=write?null:await planBuild(people,at.site),planned=new Map((plan?.writes||[]).map(w=>[w.number,w.line]));
  const partial=write?(await autoBuild(people,at.site)).partial:plan.partial;
  const [masters,entries,prior,index,arrearRun,runs,loans,increments,headcount]=await Promise.all([readMasters(pool,people.map(p=>p.number)),liveAdjustments(pool,at.siteKey,month),priorPaid(month),readIndex(pool),liveArrear(pool,at.siteKey,month),liveRuns(pool,at.siteKey,month),hrLoanDues(month),hrIncrementArrears(month),hrHeadcountOf(at.site,month)]);
  const adjustOf=new Map(entries.map(e=>[e.number,e])),lines=[],problems=[],noScheme=[],elsewhere=[];let idle=0;
  // The skill category HR Pulse holds for a Non-HPC / Site Staff person: their LPC wage rate (salaryLine wageSkill). The copy
  // planBuild has just read; a person HR Pulse has none for keeps the earned salary as Basic.
  const hrNow=hrKeptNow().people||new Map(),wageSkillOf=number=>String(hrNow.get(String(number))?.skill||'');
  // The site's No-PH list and Mess exemption list (owner, 4 Dec 2026). Not read: no sheet is worked out on a wrong list.
  const listed=payLists?await payLists.forSite(at.site).catch(error=>{throw fail(503,`The No-PH list and the Mess exemption list of ${at.site} could not be read just now (${error?.message||'no answer'}), so the salary sheet is not worked out.`);}):{noPh:new Set(),messExempt:new Set()};
  const others=scheme==='ALL'||ignoreOtherSchemes?[]:runs.filter(r=>r.scheme!==scheme&&r.scheme!=='ALL');
  // A prepared arrear is paid with this month's salary.
  const arrearOf=new Map((arrearRun?.lines||[]).map(a=>[String(a.number),a]));
  for(const [number,a] of arrearOf){const entered=adjustOf.get(number)||{};adjustOf.set(number,{...entered,arrear:a.amount,arrearEpf:a.epf,arrearMonths:a.months.map(m=>monthLabel(m.month)).join(', ')});}
  // The person's gender in Employee Master, for Maharashtra's Professional Tax slab for women (owner, 30 Nov 2026).
  const genderOf=number=>{
   const everyone=index?.byNumber?.get(String(number))||index?.byNumber?.get(Number(number))||[];
   return (preferredPeople(everyone.filter(p=>p.listed))[0]?.gender||everyone.find(p=>p.gender)?.gender||'').trim();
  };
  for(const person of people){
   const master=partial.get(String(person.number))||planned.get(String(person.number))||masters.get(person.number)||null,problem=masterProblem(master),works=Number(person.payableDays)>0||(OT_PAID&&Number(person.otDays)>0)||adjustOf.has(person.number);
   const own=personScheme(master),who={employeeId:person.employeeId,number:person.number,name:person.name,designation:person.designation,payableDays:person.payableDays};
   if(scheme!=='ALL'){
    const paidIn=others.find(r=>onRun(r,person.number));
    if(paidIn){if(own===scheme)elsewhere.push({...who,calcNo:paidIn.calc_no,scheme:paidIn.scheme,schemeLabel:RUN_SCHEME_LABEL[paidIn.scheme]});continue;}
    if(own!==scheme){if(own==='NONE'&&works)noScheme.push({...who,problem});continue;}
   }
   if(problem){if(works)problems.push({...who,scheme:own,problem});else idle++;continue;}
   if(!works){idle++;continue;}
   const gender=genderOf(person.number);
   // HR Pulse's loans of the month take the place of the typed Salary advance and Loan advance (owner, 1 Dec 2026).
   // HR Pulse's approved increment arrears of the month are the month's arrear (owner, 9 Dec 2026).
   const adjust=withHrIncrementArrear(withHrLoans(adjustOf.get(person.number)||{},loans.dues?.get(String(person.number))),increments.dues?.get(String(person.number))),figures=salaryLine({master,roster:person,month,adjust,prior:prior.get(person.number),gender,number:person.number,wageSkill:wageSkillOf(person.number),noPh:listed.noPh.has(String(person.number)),messExempt:listed.messExempt.has(String(person.number))});
   lines.push({employeeId:person.employeeId,number:person.number,name:person.name,designation:person.designation,category:person.category,site:at.site,schemeLabel:SCHEME_LABEL[master.scheme],gender,ptState:master.ptState,
    // The roster's day counts, for the employee's salary head by head (salaryHeads).
    present:Number(person.present)||0,holidays:Number(person.holidays)||0,od:Number(person.od)||0,paidLeave:Number(person.paidLeave)||0,absent:Number(person.absent)||0,
    ...figures,arrearMonths:adjust.arrearMonths||'',remark:adjust.remark||'',pan:master.pan,uan:master.uan,bankName:master.bankName,accountNo:master.accountNo,ifsc:master.ifsc,aadhaar:master.aadhaarLast4?'XXXX XXXX '+master.aadhaarLast4:'',
    bankProblem:bankProblem(master),
    // The HR Pulse loans this line deducts: kept with the saved sheet, so the Director's approval tells HR Pulse exactly these.
    ...(adjust.hrLoans?.length?{hrLoans:adjust.hrLoans}:{}),
    ...(adjust.hrIncrements?.length?{hrIncrements:adjust.hrIncrements}:{})});
  }
  lines.sort((a,b)=>(a.scheme===b.scheme?0:a.scheme==='HPC'?-1:1)||a.name.localeCompare(b.name));
  const run=runs.find(r=>r.scheme===scheme)||null,combined=scheme==='ALL'?null:runs.find(r=>r.scheme==='ALL')||null;
  return {site:at.site,month,monthLabel:monthLabel(month),scheme,schemeLabel:RUN_SCHEME_LABEL[scheme],locked:Boolean(locked),rosterLockedAt:rosterLockedAt||null,lines,problems,noScheme,elsewhere,idle,totals:salaryTotals(lines),
   noBank:lines.filter(l=>l.bankProblem).length,saved:runOut(run),combined:runOut(combined),
   // Maharashtra PT with no gender in Employee Master: taxed on the general slab until HR fills it in.
   noGender:lines.filter(l=>l.ptState==='Maharashtra'&&!l.gender).map(l=>({employeeId:l.employeeId,name:l.name})),
   hrLoans:{connected:Boolean(loans.dues),problem:loans.problem,people:lines.filter(l=>l.hrLoans).length},
   hrIncrements:{connected:Boolean(increments.dues),problem:increments.problem,people:lines.filter(l=>l.hrIncrements).length},
   // The headcount stop (owner, 30 Dec 2026): why this site's sheet of the month cannot be saved yet, or ''.
   hrHeadcount:headcount};
 }
 // Each scheme's readiness for the month, from one reading of the sheet (owner, 1 Dec 2026): HPC and Non-HPC are each ready,
 // blocked (and why) or saved; the people with no scheme are never processed and are counted apart.
 async function readiness({site,month,user}){
  const at=place(site,month);
  await allow(user,at.site);
  await ensure();
  const [sheet,runs]=await Promise.all([calculate({site:at.site,month,scheme:'ALL',user}),liveRuns(pool,at.siteKey,month)]);
  const combined=runs.find(r=>r.scheme==='ALL')||null,schemes={};
  for(const scheme of SCHEMES){
   const lines=sheet.lines.filter(l=>l.scheme===scheme),missing=sheet.problems.filter(p=>p.scheme===scheme).length,run=runs.find(r=>r.scheme===scheme)||null;
   const toPay=lines.reduce((total,l)=>total+(Number(l.toPay)||0),0);
   schemes[scheme]={...schemeReadiness({locked:sheet.locked,combined:runOut(combined),run:runOut(run),employees:lines.length,toPay,missing}),employees:lines.length,toPay,missing,noBank:lines.filter(l=>l.bankProblem).length};
  }
  const noScheme=sheet.problems.filter(p=>p.scheme==='NONE');
  return {site:at.site,month,monthLabel:monthLabel(month),locked:Boolean(sheet.locked),schemes,combined:runOut(combined),hrHeadcount:sheet.hrHeadcount,
   noScheme:{withDays:noScheme.length,people:noScheme.slice(0,50).map(p=>({employeeId:p.employeeId,name:p.name,designation:p.designation,payableDays:p.payableDays}))}};
 }
 // Office HR saves the calculation of one scheme: only from a roster locked for salary, with every working person of the
 // scheme on the salary master. The other scheme's people never hold it up.
 async function save({site,month,scheme:asked,payDate,user}){
  const at=place(site,month),scheme=schemeOf(asked,{saving:true}),name=RUN_SCHEME_LABEL[scheme];
  await allow(user,at.site,'prepare');
  if(!validDate(payDate))throw fail(400,'Choose the date of the salary calculation.');
  const sheet=await calculate({site:at.site,month,scheme,user});
  if(!sheet.locked)throw fail(409,`The Final Attendance Roster of ${at.site} for ${monthLabel(month)} is not locked for salary yet. Salary is saved only from a locked roster.`);
  if(sheet.combined)throw fail(409,`${sheet.combined.calcNo} holds the salary of both schemes for ${monthLabel(month)} (saved before the split by scheme). ${OFFICE_MAY_SAVE.includes(sheet.combined.status)?'Delete it first, then save HPC and Non-HPC separately.':'It is with '+(sheet.combined.stage||sheet.combined.status)+'; the month is paid from it.'}`);
  if(sheet.problems.length)throw fail(409,`${sheet.problems.length} ${name} employee${sheet.problems.length===1?' has':'s have'} payable days but no usable salary master line. Complete the salary master first.`);
  if(!sheet.lines.length)throw fail(409,`No ${name} employee has payable days in this roster.`);
  // The headcount stop (owner, 30 Dec 2026): no sheet of a site is saved until its headcount is passed in HR Pulse.
  if(sheet.hrHeadcount.problem)throw fail(503,`${sheet.hrHeadcount.problem} Save again in a minute.`);
  if(sheet.hrHeadcount.stop)throw fail(409,sheet.hrHeadcount.stop);
  // A sheet saved without HR Pulse's loans would miss their deductions: it waits until HR Pulse answers.
  if(sheet.hrLoans.problem)throw fail(503,`${sheet.hrLoans.problem} Save again in a minute.`);
  // Nor without HR Pulse's increment arrears, which would go unpaid.
  if(sheet.hrIncrements.problem)throw fail(503,`${sheet.hrIncrements.problem} Save again in a minute.`);
  const who=lower(user.login),label=clean(user.name,80)||who;
  const claimed=await claimArrears({site:at.site,month,scheme,sheet});
  let saved;
  try{saved=await transaction(async client=>{
   // One save of a site and month at a time, so a person moved between schemes is never saved in both.
   await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',['salary-run:'+at.siteKey+':'+month]);
   const runs=await liveRuns(client,at.siteKey,month,true),old=runs.find(r=>r.scheme===scheme)||null;
   refuseAfterSave(old);
   if(runs.some(r=>r.scheme==='ALL'))throw fail(409,`A calculation of both schemes is saved for ${monthLabel(month)}. Open the sheet again.`);
   const twice=sheet.lines.filter(line=>runs.some(r=>r.scheme!==scheme&&onRun(r,line.number)));
   if(twice.length)throw fail(409,`${twice.length} of these employees ${twice.length===1?'is':'are'} already in the other scheme's calculation of ${monthLabel(month)} (${twice.slice(0,5).map(l=>l.employeeId).join(', ')}). Open the sheet again.`);
   const {calcNo,replaced}=await writeRun(client,{site:at.site,siteKey:at.siteKey,month,scheme,payDate,sheet,by:{login:who,name:label},old});
   return {calcNo,site:at.site,month,scheme,schemeLabel:name,payDate,totals:sheet.totals,replaced};
  });}
  catch(error){await releaseArrears({site:at.site,siteKey:at.siteKey,month,scheme,ids:claimed});throw error;}
  const note=await settleArrears({site:at.site,month,scheme,ids:claimed});
  return note?{...saved,hrIncrementsNote:note}:saved;
 }
 // The body of save's transaction after its checks, on the client given (no BEGIN or COMMIT here): the old run of the scheme is
 // marked replaced, the new one inserted and numbered, and the 'saved' notice queued. old may be null. rerun: {reason} marks
 // the notice as written by a salary re-run.
 async function writeRun(client,{site,siteKey,month,scheme,payDate,sheet,by,old,rerun=null}){
  const at_=iso(),name=RUN_SCHEME_LABEL[scheme];
  if(old)await client.query('UPDATE mis_salary_runs SET replaced_at=$2,replaced_by=$3 WHERE id=$1',[old.id,at_,by.login]);
  const row=(await client.query(`INSERT INTO mis_salary_runs(site_key,site,month,scheme,pay_date,lines,totals,roster_locked_at,saved_by,saved_name,saved_at) VALUES($1,$2,$3,$4,$5::date,$6::jsonb,$7::jsonb,$8,$9,$10,$11) RETURNING id`,
   [siteKey,site,month,scheme,payDate,JSON.stringify(sheet.lines),JSON.stringify(sheet.totals),sheet.rosterLockedAt,by.login,by.name,at_])).rows[0];
  const calcNo=calcNumber(row.id);
  await client.query('UPDATE mis_salary_runs SET calc_no=$2 WHERE id=$1',[row.id,calcNo]);
  await notices?.queue(client,{site,siteKey,month,calcNo,kind:'saved',actor:by.login,details:{by:by.name,scheme:name,employees:sheet.totals.employees,toPay:sheet.totals.toPay,...(rerun?{rerun:true,reason:rerun.reason}:{})}});
  return {calcNo,replaced:old?.calc_no||''};
 }
 // A run kept as it is moves with its roster's new lock time (a re-run that changed nothing for this scheme).
 const moveRunLock=async(client,{runId,rosterLockedAt})=>{await client.query('UPDATE mis_salary_runs SET roster_locked_at=$2 WHERE id=$1',[runId,rosterLockedAt]);};
 async function run({calcNo,user}){
  await ensure();
  const row=(await pool.query(`SELECT ${RUN_COLUMNS},lines FROM mis_salary_runs WHERE calc_no=$1`,[clean(calcNo,20).toUpperCase()])).rows[0];
  if(!row)throw fail(404,'This salary calculation was not found.');
  await allow(user,row.site);
  // A replaced sheet is read as it was saved.
  const live=(await liveRuns(pool,row.site_key,row.month)).some(r=>r.calc_no===row.calc_no);
  return {...runOut(row),lines:(live?await fillRunBanks(row):row).lines};
 }
 // The PF return lines and the salary TDS register of the whole location (one return for both schemes): each scheme from
 // its saved calculation when there is one, else as it works out now.
 async function statutory({site,month,user}){
  const at=place(site,month);
  await allow(user,at.site);
  await ensure();
  const runs=await liveRuns(pool,at.siteKey,month),combined=runs.find(r=>r.scheme==='ALL');
  // A scheme with nobody to pay and nothing saved (Site Staff at most sites) is left out, so it never makes the return "partly saved".
  const parts=combined?[{scheme:'ALL',run:combined}]:(await Promise.all(SCHEMES.map(async scheme=>{const run=runs.find(r=>r.scheme===scheme);return {scheme,run,lines:run?null:(await calculate({site:at.site,month,scheme,user})).lines};}))).filter(p=>p.run||p.lines.length||p.scheme!=='SITE');
  const lines=parts.flatMap(p=>p.run?p.run.lines:p.lines);
  const saved=parts.every(p=>p.run)?{calc_no:parts.map(p=>p.run.calc_no).join(' and ')}:null;
  const pfLines=lines.filter(l=>l.pfWage>0).map(l=>({employeeId:l.employeeId,...pfLine(l,l)})),tdsLines=lines.map(l=>({employeeId:l.employeeId,...tdsLine(l,l)}));
  // source: 'preview' while no scheme is saved; else the calculations it is read from, and which scheme is still a preview.
  const source=saved?saved.calc_no:parts.some(p=>p.run)?parts.map(p=>p.run?`${RUN_SCHEME_LABEL[p.scheme]} from ${p.run.calc_no}`:`${RUN_SCHEME_LABEL[p.scheme]} as a preview`).join('; '):'preview';
  return {site:at.site,month,monthLabel:monthLabel(month),financialYear:financialYear(month).label,source,partly:!saved&&parts.some(p=>p.run),
   pf:{lines:pfLines,summary:pfSummary(pfLines),noUan:pfLines.filter(l=>!l.uan).length,ecr:ecrText(pfLines.filter(l=>l.uan))},
   tds:{lines:tdsLines,paid:tdsLines.reduce((t,l)=>t+l.paid,0),tds:tdsLines.reduce((t,l)=>t+l.tds,0),deducted:tdsLines.filter(l=>l.tds>0).length,noPan:tdsLines.filter(l=>l.tds>0&&!l.pan).length}};
 }
 // ---- Arrears: "Prepare Arrear" / "Delete Arrear for Given Month" (owner's ERP salary screen, 30 Nov 2026) ----
 // A salary revised after months were paid: Office HR prepares the arrear of those months (from…to, before the month it
 // is paid with); it is the revised salary less what each saved calculation paid, on the same days (arrearsFor), and is
 // paid with the month's salary (calculate adds it), so it goes through RHR, the Director and the bank file as the month.
 async function arrears({site,month,user}){
  const at=place(site,month);
  await allow(user,at.site);
  await ensure();
  return {site:at.site,month,arrear:arrearOut(await liveArrear(pool,at.siteKey,month))};
 }
 async function prepareArrear({site,month,from,to,arrearDate,user}){
  const at=place(site,month);
  await allow(user,at.site,'prepare');
  if(!validMonth(from)||!validMonth(to)||from>to)throw fail(400,'Choose the arrear from and to months (from November 2026).');
  if(to>=month)throw fail(400,`The arrear months must be before ${monthLabel(month)}, the month it is paid with.`);
  if(!validDate(arrearDate))throw fail(400,'Choose the arrear date.');
  await ensure();
  const span=monthsBetween(from,to);
  const {rows}=await pool.query(`SELECT month,lines FROM mis_salary_runs WHERE site_key=$1 AND replaced_at IS NULL AND month=ANY($2::text[]) ORDER BY month`,[at.siteKey,span]);
  if(!rows.length)throw fail(409,`No salary of ${at.site} is saved for ${monthLabel(from)}${from===to?'':' to '+monthLabel(to)}, so there is nothing to revise.`);
  const numbers=[...new Set(rows.flatMap(r=>(r.lines||[]).map(l=>String(l.number))))];
  const lines=arrearsFor(rows,await readMasters(pool,numbers));
  const totals={employees:lines.length,amount:lines.reduce((s,l)=>s+l.amount,0),epf:lines.reduce((s,l)=>s+l.epf,0),months:rows.map(r=>r.month)};
  const who=lower(user.login),label=clean(user.name,80)||who,at_=iso();
  return transaction(async client=>{
   for(const run of await liveRuns(client,at.siteKey,month,true))refuseAfterSave(run);
   const old=await liveArrear(client,at.siteKey,month,true);
   if(old)await client.query('UPDATE mis_salary_arrears SET replaced_at=$2,replaced_by=$3 WHERE id=$1',[old.id,at_,who]);
   const row=(await client.query(`INSERT INTO mis_salary_arrears(site_key,site,month,from_month,to_month,arrear_date,lines,totals,saved_by,saved_name,saved_at) VALUES($1,$2,$3,$4,$5,$6::date,$7::jsonb,$8::jsonb,$9,$10,$11) RETURNING id`,
    [at.siteKey,at.site,month,from,to,arrearDate,JSON.stringify(lines),JSON.stringify(totals),who,label,at_])).rows[0];
   const arNo='AR-'+String(row.id).padStart(4,'0');
   await client.query('UPDATE mis_salary_arrears SET ar_no=$2 WHERE id=$1',[row.id,arNo]);
   return {site:at.site,month,arNo,from,to,totals,replaced:old?.ar_no||''};
  });
 }
 async function deleteArrear({site,month,reason,user}){
  const at=place(site,month);
  await allow(user,at.site,'prepare');
  const why=clean(reason,300);
  if(why.length<10)throw fail(400,'Write why the arrear is deleted (at least 10 letters).');
  await ensure();
  const who=lower(user.login),label=clean(user.name,80)||who;
  return transaction(async client=>{
   for(const run of await liveRuns(client,at.siteKey,month,true))refuseAfterSave(run);
   const old=await liveArrear(client,at.siteKey,month,true);
   if(!old)throw fail(404,`No arrear is prepared for ${at.site} in ${monthLabel(month)}.`);
   await client.query('UPDATE mis_salary_arrears SET replaced_at=$2,replaced_by=$3 WHERE id=$1',[old.id,iso(),`deleted by ${who} (${label}): ${why}`.slice(0,400)]);
   return {site:at.site,month,arNo:old.ar_no,deleted:true};
  });
 }

 // "Delete Salary for Given Month" (owner's ERP screen, 30 Nov 2026): Office HR takes the saved calculation back while it is
 // still with Office HR (saved, or returned). It is kept, marked replaced with who deleted it and why; nothing is paid from it.
 // One scheme's calculation at a time (or the one saved before the split, scheme ALL); the other scheme's stays.
 async function remove({site,month,scheme:asked,reason,user}){
  const at=place(site,month),scheme=schemeOf(asked),name=RUN_SCHEME_LABEL[scheme];
  await allow(user,at.site,'prepare');
  const why=clean(reason,300);
  if(why.length<10)throw fail(400,'Write why the salary of this month is deleted (at least 10 letters).');
  await ensure();
  const who=lower(user.login),label=clean(user.name,80)||who;
  const done=await transaction(async client=>{
   const old=await liveRun(client,at.siteKey,month,scheme,true);
   if(!old)throw fail(404,`No ${name} salary of ${at.site} for ${monthLabel(month)} is saved.`);
   refuseAfterSave(old);
   await client.query('UPDATE mis_salary_runs SET replaced_at=$2,replaced_by=$3 WHERE id=$1',[old.id,iso(),`deleted by ${who} (${label}): ${why}`.slice(0,400)]);
   return {site:at.site,month,scheme,schemeLabel:name,calcNo:old.calc_no,deleted:true};
  });
  // The HR Pulse increment arrears it was to pay are free again (HR Pulse's payroll may pay them).
  const note=await settleArrears({site:at.site,month,scheme,ids:[]});
  return note?{...done,hrIncrementsNote:note}:done;
 }
 return {ensure,overview,masterGlance,masterPeek,monthRuns,rolesFor,masterList,masterClassification,masterSave,bankSave,takeApprovedBanks,approvedBankList,rules,rulesSave,autoBuild,adjustments,adjustmentSave,deleteOtherAdjustment,bulkOtherAdjustments,deleteSiteOtherAdjustments,calculate,sheetOf,writeRun,moveRunLock,claimArrears,settleArrears,releaseArrears,liveRunsFor:liveRuns,readiness,save,remove,arrears,prepareArrear,deleteArrear,run,statutory,masterBank,masterBanks,fillRunBanks};
}

export function registerSalary(app,{salary,requireSession,isAdministrator=session=>isMisAdministrator(session)}){
 const wrap=fn=>async(req,res,next)=>{try{res.set('Cache-Control','no-store');await fn(req,res);}catch(error){if(error.status)return res.status(error.status).json({error:error.message,...(error.problems?{problems:error.problems}:{})});next(error);}};
 const user=req=>({login:lower(req.session?.login||req.session?.name),name:String(req.session?.name||req.session?.login||'').trim(),administrator:isAdministrator(req.session)});
 const audit=(req,action,reference,details)=>{req.audit={eventType:'Payroll',module:'Salary processing',action,targetType:'Salary',targetReference:reference,details};};
 app.get('/api/integrations/hr/salary-classification',requireHrAttendance(),wrap(async(req,res)=>{
  const site=hrSiteKey(String(req.query.site||''));
  const numbers=String(req.query.numbers||'').split(',');
  if(!site||numbers.length>50||numbers.some(number=>!/^[1-9]\d{0,8}$/.test(number)))throw fail(400,'A site and up to 50 employee numbers are required.');
  const {sites}=req.logBookScope;
  if(sites&&!sites.includes(site))throw fail(403,'Salary classification is outside your assigned site access.');
  res.json({people:await salary.masterClassification(site,[...new Set(numbers)])});
 }));
 app.get('/api/salary',requireSession,wrap(async(req,res)=>{res.json(await salary.overview({month:String(req.query.month||''),user:user(req)}));}));
 app.get('/api/salary/master',requireSession,wrap(async(req,res)=>{res.json(await salary.masterList({site:req.query.site,user:user(req)}));}));
 app.post('/api/salary/master',requireSession,wrap(async(req,res)=>{
  const body=req.body||{},result=await salary.masterSave({site:body.site,lines:body.lines,source:body.source,user:user(req)});
  audit(req,body.source==='import'?'Import the salary master':'Change a salary master line',result.site,{lines:result.saved});
  res.json(result);
 }));
 app.post('/api/salary/master/bank',requireSession,wrap(async(req,res)=>{
  const body=req.body||{},result=await salary.bankSave({site:body.site,lines:body.lines,user:user(req)});
  audit(req,'Import employee bank details',result.site,{lines:result.saved,changed:result.changed});
  res.json(result);
 }));
 app.get('/api/salary/rules',requireSession,wrap(async(req,res)=>{res.json(await salary.rules({site:req.query.site||'',user:user(req)}));}));
 app.post('/api/salary/rules',requireSession,wrap(async(req,res)=>{
  const result=await salary.rulesSave({rules:req.body?.rules,user:user(req)});
  audit(req,'Change the Designation Salary Rule','Every site',{saved:result.saved,removed:result.removed});
  res.json(result);
 }));
 app.get('/api/salary/adjustments',requireSession,wrap(async(req,res)=>{res.json(await salary.adjustments({site:req.query.site,month:String(req.query.month||''),user:user(req)}));}));
 app.post('/api/salary/adjustments',requireSession,wrap(async(req,res)=>{
  const body=req.body||{},result=await salary.adjustmentSave({site:body.site,month:String(body.month||''),number:body.number,body,user:user(req)});
  audit(req,'Enter other income or deduction',`${result.site} ${result.month} ${idLabel('CMPL',result.number)}`,{employee:result.name,otherIncome:result.otherIncome,otherDeduction:result.otherDeduction,salaryAdvance:result.salaryAdvance,loanAdvance:result.loanAdvance,remark:result.remark});
  res.json(result);
 }));
 app.post('/api/salary/other-adjustments',requireSession,wrap(async(req,res)=>{
  const body=req.body||{},result=await salary.adjustmentSave({site:body.site,month:String(body.month||''),number:body.number,body,user:user(req),otherOnly:true});
  audit(req,'Enter other income or deduction',`${result.site} ${result.month} ${idLabel('CMPL',result.number)}`,{employee:result.name,date:result.date,otherIncome:result.otherIncome,otherDeduction:result.otherDeduction,remark:result.remark});
  res.json(result);
 }));
 app.post('/api/salary/other-adjustments/bulk',requireSession,wrap(async(req,res)=>{
  const body=req.body||{},result=await salary.bulkOtherAdjustments({site:body.site,month:String(body.month||''),date:String(body.date||''),lines:body.lines,apply:Boolean(body.apply),user:user(req)});
  audit(req,body.apply?'Import other income and deductions':'Preview other income and deductions import',`${result.site} ${result.month}`,{rows:result.lines?.length||0,saved:result.saved||0,problems:result.problems||0});
  res.status(body.apply?201:200).json(result);
 }));
 app.get('/api/salary/readiness',requireSession,wrap(async(req,res)=>{res.json(await salary.readiness({site:req.query.site,month:String(req.query.month||''),user:user(req)}));}));
 app.get('/api/salary/calculate',requireSession,wrap(async(req,res)=>{res.json(await salary.calculate({site:req.query.site,month:String(req.query.month||''),scheme:req.query.scheme,user:user(req)}));}));
 app.get('/api/salary/arrears',requireSession,wrap(async(req,res)=>{res.json(await salary.arrears({site:req.query.site,month:String(req.query.month||''),user:user(req)}));}));
 app.post('/api/salary/arrears',requireSession,wrap(async(req,res)=>{
  const body=req.body||{};
  if(body.action==='delete'){const result=await salary.deleteArrear({site:body.site,month:String(body.month||''),reason:body.reason,user:user(req)});audit(req,'Delete the arrear of a month',`${result.arNo} ${result.site} ${result.month}`,{reason:String(body.reason||'').slice(0,300)});return res.json(result);}
  const result=await salary.prepareArrear({site:body.site,month:String(body.month||''),from:String(body.from||''),to:String(body.to||''),arrearDate:body.arrearDate,user:user(req)});
  audit(req,'Prepare the arrear',`${result.arNo} ${result.site} ${result.month}`,{from:result.from,to:result.to,employees:result.totals.employees,amount:result.totals.amount,replaced:result.replaced});
  res.status(201).json(result);
 }));
 app.post('/api/salary/other-adjustments/delete',requireSession,wrap(async(req,res)=>{
  const body=req.body||{},result=await salary.deleteOtherAdjustment({site:body.site,month:String(body.month||''),number:body.number,deleteId:body.deleteId,user:user(req)});
  audit(req,'Delete other income or deduction',`${result.site} ${result.month} ${idLabel('CMPL',result.number)}`,{employee:result.name,otherIncome:result.otherIncome,otherDeduction:result.otherDeduction,remark:result.remark});
  res.json({number:result.number});
 }));
 app.post('/api/salary/other-adjustments/delete-site',requireSession,wrap(async(req,res)=>{
  const body=req.body||{},result=await salary.deleteSiteOtherAdjustments({site:body.site,month:String(body.month||''),confirmation:body.confirmation,user:user(req)});
  audit(req,'Permanently delete site other income and deductions',`${result.site} ${result.month}`,{deletedRows:result.deleted,currentEntries:result.current,preservedAdvances:result.preservedAdvances});
  res.json(result);
 }));
 app.post('/api/salary/delete',requireSession,wrap(async(req,res)=>{
  const body=req.body||{},result=await salary.remove({site:body.site,month:String(body.month||''),scheme:body.scheme,reason:body.reason,user:user(req)});
  audit(req,'Delete the salary of a month',`${result.calcNo} ${result.site} ${result.month}`,{scheme:result.schemeLabel,reason:String(body.reason||'').slice(0,300)});
  res.json(result);
 }));
 app.post('/api/salary/save',requireSession,wrap(async(req,res)=>{
  const body=req.body||{},result=await salary.save({site:body.site,month:String(body.month||''),scheme:body.scheme,payDate:body.payDate,user:user(req)});
  audit(req,'Save the salary calculation',`${result.calcNo} ${result.site} ${result.month}`,{scheme:result.schemeLabel,employees:result.totals.employees,gross:result.totals.gross,toPay:result.totals.toPay,replaced:result.replaced});
  res.status(201).json(result);
 }));
 app.get('/api/salary/run',requireSession,wrap(async(req,res)=>{res.json(await salary.run({calcNo:req.query.calcNo,user:user(req)}));}));
 app.get('/api/salary/statutory',requireSession,wrap(async(req,res)=>{res.json(await salary.statutory({site:req.query.site,month:String(req.query.month||''),user:user(req)}));}));
}
