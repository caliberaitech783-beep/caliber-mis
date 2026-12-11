// The Audit Trail keeps the safe details of an action (owner, 6 Dec 2026: "Yes, build both").
// Part 1: the details a screen hands the Audit Trail are kept when the list of that screen names them; never a pay
// figure, a bank detail, an OTP or a number a person is reached on (shared/audit-details.mjs). Part 2: a salary screen's
// request keeps in "Changes" only its site, month, sheet no., employee no., remark and reason (server/rules/audit-trail.mjs).
// Every audit line of the server is read here: a detail that no list names fails this test until someone decides it.
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {AUDIT_DETAIL_LIMITS,AUDIT_DETAIL_RULES,AUDIT_DETAILS_CUT,auditDetailKept,auditDetailNever,auditDetailsRecord,auditDetailsText} from '../shared/audit-details.mjs';
import {AUDIT_HIDDEN_EVENT_TYPES,AUDIT_NOT_RECORDED,auditPayrollPath,auditPayrollRefusal,auditRepeatGate,auditRouteDetails,auditShouldRecord,auditSubmittedFields} from '../server/rules/audit-trail.mjs';
import {problemSite} from '../shared/salary-tracker.mjs';
import {SAVED_COUNTS} from '../shared/site-sheet-saved.mjs';
import {publicAlias,publicAliasOtp} from '../shared/equipment-aliases.mjs';
import {vehicleTransferAuditDetails} from '../shared/vehicle-transfer-workflow.mjs';
import {registerSalary} from '../server/routes/salary.mjs';
import {registerSalaryApproval} from '../server/routes/salary-approval.mjs';
import {registerSalaryBank} from '../server/routes/salary-bank.mjs';
import {WIRED_HELPERS,auditLines,matchClose,objectProps} from './helpers/audit-lines.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
const server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8').replace(/\r\n/g,'\n');
const client=readFileSync(new URL('../src/main.jsx',import.meta.url),'utf8').replace(/\r\n/g,'\n');
const changes=line=>line.changedFields.map(change=>[change.field,change.after]);

// ---- The rules of shared/audit-details.mjs ----

test('a detail is kept only when the list of its screen names it; anything else is not stored', () => {
 assert.deepEqual(auditDetailsRecord({aFormNo:'AF-1002',before:'AF-1001',lines:3,mobile:'9876543210',otp:'482913',note:'not on the list'},{module:'A Form master'}),
  {aFormNo:'AF-1002',before:'AF-1001',lines:3});
 // A screen with no list keeps nothing, and only a plain object is read.
 assert.deepEqual(auditDetailsRecord({reason:'Changed'},{module:'A screen added later'}),{});
 for(const value of [null,undefined,'text',12,['reason'],new Date()])assert.deepEqual(auditDetailsRecord(value,{module:'A Form master'}),{});
 // At every depth: the names inside a list of days are held against the same list.
 assert.deepEqual(auditDetailsRecord({approved:[{date:'2026-11-08',level:'Site HR',status:'approved',toPay:48217,bankName:'State Bank'}],refused:[{date:'2026-11-09',error:'Frozen'}]},{module:'Attendance approval'}),
  {approved:[{date:'2026-11-08',level:'Site HR',status:'approved'}],refused:[{date:'2026-11-09',error:'Frozen'}]});
 // An action can keep less than its screen: the reason of a leave can name an illness, the reason it was removed cannot.
 assert.deepEqual(auditDetailsRecord({employee:'RAMESH KUMAR',days:3,reason:'Fever'},{module:'Leave Master',action:'Add a leave'}),{employee:'RAMESH KUMAR',days:3});
 assert.deepEqual(auditDetailsRecord({employee:'RAMESH KUMAR',reason:'Entered twice'},{module:'Leave Master',action:'Remove a leave'}),{employee:'RAMESH KUMAR',reason:'Entered twice'});
 // A handler cannot write the name the writer uses for what it left out.
 assert.equal(auditDetailKept('Site Sheet vs Trip Card',AUDIT_DETAILS_CUT),false);
 assert.deepEqual(auditDetailsRecord({[AUDIT_DETAILS_CUT]:['reason'],reason:'Kept'},{module:'Site Sheet vs Trip Card'}),{reason:'Kept'});
});

test('a long number inside a kept value is hidden; an EMP. ID, a date and an id are not', () => {
 const kept=auditDetailsRecord({reason:'Call 9876543210 or +919876543210 about CMPL21365 on 2026-11-08',remark:'Account 012345678901 moved'},{module:'Salary approval'});
 assert.equal(kept.reason,'Call [number hidden] or [number hidden] about CMPL21365 on 2026-11-08');
 assert.equal(kept.remark,'Account [number hidden] moved');
 assert.equal(auditDetailsRecord({people:9876543210},{module:'Site Sheet vs Trip Card'}).people,'[number hidden]');
 assert.equal(auditDetailsRecord({people:745},{module:'Site Sheet vs Trip Card'}).people,745);
 const id='3f2b8c1e-1234-4abc-9def-1234567890ab';
 assert.equal(auditDetailsRecord({id},{module:'Equipment master'}).id,id);
 assert.equal(auditDetailsRecord({approvedAt:new Date('2026-12-06T05:30:00Z')},{module:'Equipment master'}).approvedAt,'2026-12-06T05:30:00.000Z');
 assert.deepEqual(auditDetailsRecord({reason:'  two   spaces\n and a line  ',checks:Number.NaN,people:Infinity},{module:'Site Sheet vs Trip Card'}),{reason:'two spaces and a line'});
});

test('a value is cut to 240 letters, a list to 20 items, three levels deep, and a full line says what it left out', () => {
 const reason=auditDetailsRecord({reason:'x'.repeat(500)},{module:'Salary approval'}).reason;
 assert.equal(reason.length,AUDIT_DETAIL_LIMITS.text);
 assert.ok(reason.endsWith('…'));
 const sentTo=auditDetailsRecord({sentTo:Array.from({length:25},(_,i)=>'login'+i)},{module:'Salary approval'}).sentTo;
 assert.equal(sentTo.length,AUDIT_DETAIL_LIMITS.items+1);
 assert.equal(sentTo.at(-1),'… and 5 more');
 // details › approved › one day › its fields: a fourth level is not opened.
 assert.deepEqual(auditDetailsRecord({approved:[{date:'2026-11-08',level:['Site HR']}]},{module:'Attendance approval'}),{approved:[{date:'2026-11-08'}]});
 const full=auditDetailsRecord({reason:'Entered twice',ranBy:Array.from({length:20},(_,i)=>`login.${i}.`+'y'.repeat(225)),checks:3},{module:'Site Sheet vs Trip Card'});
 assert.deepEqual(full,{reason:'Entered twice',checks:3,[AUDIT_DETAILS_CUT]:['ranBy']});
 assert.ok(JSON.stringify(full).length<=AUDIT_DETAIL_LIMITS.line);
 assert.equal(auditDetailsText(full,'Site Sheet vs Trip Card'),'Reason: Entered twice · Checks: 3 · Left out, the line was full: Run by');
});

test('the details are shown in words, with the labels of their screen', () => {
 assert.equal(auditDetailsText({employee:'ABDUL MAJID',remark:'Bank account under correction',heldAs:'RHR'},'Salary approval'),
  'Employee: ABDUL MAJID · Remark: Bank account under correction · Held as: RHR');
 assert.equal(auditDetailsText({aFormNo:'AF-1002',before:'AF-1001'},'A Form master'),'A Form no.: AF-1002 · A Form no. before: AF-1001');
 assert.equal(auditDetailsText({enabled:true,popup:false,people:3},'Automation Centre'),'Switched on: Yes · Pop-up: No · People: 3');
 assert.equal(auditDetailsText({approved:[{date:'2026-11-08',level:'Site HR'},{date:'2026-11-09',level:'Site HR'}]},'Attendance approval'),
  'Days approved: (Date: 2026-11-08, Level: Site HR); (Date: 2026-11-09, Level: Site HR)');
 assert.equal(auditDetailsText({sentTo:['mohitchadda','manishchadda'],linesRead:4},'A screen added later'),'Sent to: mohitchadda, manishchadda · Lines read: 4');
 for(const value of [{},null,undefined,'text',[]])assert.equal(auditDetailsText(value,'Salary approval'),'');
});

// ---- The lists ----

test('no name a screen keeps is on the never-list, and the never-list catches every pay figure, bank detail, OTP and contact', () => {
 for(const [module,rule] of Object.entries(AUDIT_DETAIL_RULES))for(const name of rule.keep){
  assert.equal(auditDetailNever(name),false,`${module}: "${name}" is kept and on the never-list`);
  assert.ok(!rule.never.includes(name),`${module}: "${name}" is on both of its lists`);
  for(const [action,{never=[]}] of Object.entries(rule.actions))assert.ok(rule.keep.some(kept=>never.includes(kept))||!never.length,`${module} › ${action}`);
 }
 for(const name of ['toPay','grossSalary','netPay','wageRate','basic','ctc','epf','tds','salaryAdvance','loanAdvance','otherIncome','otherDeduction','arrearAmount','passAmount',
  'bankName','accountNo','ifsc','pan','uan','aadhaar','aadhaarLast4','otp','otpCode','code','password','passwordHash','apiKey','token','secret',
  'mobile','phoneNo','contactNumber','email','chatId','ip','ipAddress','address'])assert.equal(auditDetailNever(name),true,name);
 // Who gave an OTP, and how many were sent, are not the OTP.
 for(const name of ['otpFrom','nitishOtpCount','sentTo','reason','remark','employee','employeeId','people'])assert.equal(auditDetailNever(name),false,name);
 // Rupees under a plain name are on the screen's own never-list.
 assert.equal(auditDetailKept('Salary bank file','total'),false);
 assert.equal(auditDetailKept('Salary bank file','expectedTotal'),false);
 assert.equal(auditDetailKept('Final Attendance Roster','total'),true,'the total of the roster is people');
 // Every count a saved Site Sheet vs Trip Card check keeps.
 for(const name of SAVED_COUNTS)assert.equal(auditDetailKept('Site Sheet vs Trip Card',name),true,name);
});

// What a value handed over whole can hold (an audit line that passes a variable, not an object written out).
// A new one fails the test below until its names are put here, read from the code that makes it.
const everyField=new Proxy({},{get:(_,key)=>key==='all_sites'?true:'x'});
const aliasFields=Object.keys(publicAlias(everyField));
const WHOLE_VALUES={
 // approval.sendSample: {sent, site, date, realDay}
 'server/routes/attendance-approval.mjs|result':['sent','site','date','realDay'],
 // A24 scanBatchReporter.sendSample {batch, people, sent}; A25 healthReporter.sendSample {verdict, people, sent}
 'server/routes/automation-centre.mjs|result':['batch','people','sent','verdict'],
 // The summary Pulse answers with: {add, edit, delete, total}
 'server/routes/equipment-master-otp.mjs|result?.summary':['add','edit','delete','total'],
 // The FORM A confirmation of a scanned card
 'server/routes/erp-employee-source.mjs|said':['aForm','own','boxNames','site','bookDate'],
 // The release request: who asked from where, the pull request and its words
 'server/routes/release-otp.mjs|...requester ...(pr||{}) ...(brief.length?{brief}:{})':['requestedBy','computer','ip','runUrl','prNumber','prTitle','changes','brief'],
 'server/routes/release-otp.mjs|...(result.prNumber?{prNumber:result.prNumber}:{})':['prNumber'],
 'server/routes/vehicle-transfer-express.mjs|audit':Object.keys(vehicleTransferAuditDetails({})),
 // The person who approved an alias: {login, name, caliberId}
 'shared/equipment-aliases.mjs|approver':['login','name','caliberId'],
 'shared/equipment-aliases.mjs|publicAlias(row)':aliasFields,
 'shared/equipment-aliases.mjs|publicAlias(result.alias)':aliasFields,
 'shared/equipment-aliases.mjs|publicAliasOtp(row)':Object.keys(publicAliasOtp(everyField)),
};
const lines=auditLines(root);
const decided=(line,name)=>{
 const rule=AUDIT_DETAIL_RULES[line.module];
 return auditDetailKept(line.module,name,line.action)||auditDetailNever(name)||rule.never.includes(name)||Boolean(rule.actions[line.action]?.never?.includes(name));
};

test('every audit line of the server names a screen with a list, and every detail it hands over is kept or never kept', () => {
 assert.ok(lines.length>=120,`the reader found ${lines.length} audit lines`);
 assert.ok(new Set(lines.map(line=>line.file)).size>=25);
 assert.deepEqual(lines.filter(line=>line.module.startsWith('?')).map(line=>`${line.file}:${line.line} ${line.module}`),[],'a module the reader could not name');
 for(const [file,module] of [['server/routes/salary.mjs','Salary processing'],['server/routes/salary-approval.mjs','Salary approval'],['server/routes/salary-bank.mjs','Salary bank file'],
  ['server/routes/site-sheet-checks.mjs','Site Sheet vs Trip Card'],['shared/equipment-aliases.mjs','Equipment master'],['server/routes/release-otp.mjs','Production release'],
  ['server/routes/automation-centre.mjs','Automation Centre'],['server/routes/final-roster.mjs','Final Attendance Roster']])
  assert.ok(lines.some(line=>line.file===file&&line.module===module),`${file} ${module}`);
 const undecided=[],unread=[];
 for(const line of lines){
  if(!AUDIT_DETAIL_RULES[line.module]){undecided.push(`${line.file}:${line.line} has no list for its screen "${line.module}"`);continue;}
  let names=line.keys;
  if(line.whole){
   const whole=WHOLE_VALUES[`${line.file}|${line.whole}`];
   if(!whole){unread.push(`${line.file}:${line.line} hands over ${line.whole}`);continue;}
   names=[...names,...whole];
  }
  for(const name of names)if(!decided(line,name))undecided.push(`${line.file}:${line.line} ${line.module} › ${name}`);
 }
 assert.deepEqual(unread,[],'Read what the value holds and add its names to WHOLE_VALUES');
 assert.deepEqual(undecided,[],'Put each name on the keep-list of its screen, or on a never-list (shared/audit-details.mjs)');
 // No list is left for a screen that hands over nothing.
 const modules=new Set(lines.map(line=>line.module));
 assert.deepEqual(Object.keys(AUDIT_DETAIL_RULES).filter(module=>!modules.has(module)),[]);
 // The bank file's rupees and the hold's to-pay figure are handed over today: they are never kept.
 assert.ok(lines.some(line=>line.module==='Salary bank file'&&line.keys.includes('total')));
 assert.ok(lines.some(line=>line.module==='Salary approval'&&line.keys.includes('toPay')));
});

test('each audit helper that server.mjs hands a route file names its screen and passes the details on', () => {
 for(const entry of WIRED_HELPERS){
  const at=server.indexOf(entry.register+'(app,');
  assert.ok(at>=0,entry.register);
  const open=server.indexOf('{',at);
  const prop=objectProps(server.slice(open,matchClose(server,open)+1)).find(one=>one.key===entry.helper);
  assert.ok(prop,`${entry.register} is handed ${entry.helper}`);
  let body=prop.value;
  if(/^\w+$/.test(body)){
   const defined=server.indexOf(`const ${body}=`);
   assert.ok(defined>=0,`${entry.register}: ${body} is defined in server.mjs`);
   body=server.slice(defined,server.indexOf('\n',defined));
  }
  assert.match(body,new RegExp(`module:'${entry.module}'`),`${entry.register} names ${entry.module}`);
  assert.match(body,/req\.audit=\{[^}]*\bdetails\s*[,}]/,`${entry.register} passes the details on`);
 }
});

// ---- Where the details are stored and shown ----

test('the details are stored in their own column, read with every line, and shown on the screen, in its exports and in the A21 Excel', () => {
 // JSON, not JSONB: JSONB would sort the names, and "Remark" would come before "Employee".
 assert.match(server,/ALTER TABLE audit_events ADD COLUMN IF NOT EXISTS details JSON NOT NULL DEFAULT '\{\}'::json;/);
 assert.match(server,/\$21,\$22::json\)`/);
 assert.match(server,/const details=auditDetailsRecord\(event\.details,\{module:auditModule,action\}\);/);
 const columns=new Function(`return ${server.slice(server.indexOf('const AUDIT_EXPORT_COLUMNS=')+'const AUDIT_EXPORT_COLUMNS='.length,matchClose(server,server.indexOf('const AUDIT_EXPORT_COLUMNS=[')+'const AUDIT_EXPORT_COLUMNS='.length)+1)};`)();
 const labels=columns.map(column=>column.label);
 assert.equal(labels[labels.indexOf('Changes')+1],'Details');
 const cellAt=server.indexOf('function auditExportCell(');
 const cell=new Function('formatDisplayDateTime','auditDetailsText',`${server.slice(cellAt,matchClose(server,server.indexOf('{',cellAt))+1)} return auditExportCell;`)(value=>String(value),auditDetailsText);
 assert.equal(cell({module:'Salary approval',details:{employee:'ABDUL MAJID',remark:'Bank account under correction'}},'details'),'Employee: ABDUL MAJID · Remark: Bank account under correction');
 assert.equal(cell({module:'Salary approval'},'details'),'','a line written before 6 Dec 2026 has no details');
 // The A21 export builds its Excel from the same columns and cells.
 assert.match(server,/buildXlsxWorkbookBuffer\('Caliber Pulse Audit Trail',AUDIT_EXPORT_COLUMNS,eventRows\.map\(\(event\)=>AUDIT_EXPORT_COLUMNS\.map\(\(\{key\}\)=>auditExportCell\(event,key\)\)\)\)/);
 // The screen: a Details column after Changes, its cell, and its Excel and PDF from the same columns.
 assert.match(client,/import \{auditDetailsText\} from "\.\.\/shared\/audit-details\.mjs";/);
 assert.match(client,/details: auditDetailsText\(event\.details, event\.module\),/);
 assert.match(client,/\["changes", "Changes"\], \["details", "Details"\],/);
 assert.match(client,/<td className="audit-wrap-cell" title=\{valueFor\(event,"details"\)\}>\{valueFor\(event,"details"\)\}<\/td>/);
 assert.match(client,/const exportColumns = columns\.map\(\(\[key, label\]\) => \(\{label, value:\(event\) => valueFor\(event, key\)\}\)\);/);
});

// ---- Part 2: the salary screens' "Changes" ----

test('Part 2: a salary screen keeps in Changes only its site, month, sheet no., employee no., remark and reason', () => {
 const fields=(body,path='/api/salary/adjustments')=>auditSubmittedFields(body,{path}).map(change=>[change.field,change.after]);
 assert.deepEqual(fields({site:'Majri OC',month:'2026-11',scheme:'FIX',calcNo:'SC-0003',number:'21365',remark:'Diwali advance',reason:'Paid in cash',
  otherIncome:48217,otherDeduction:'',salaryAdvance:null,pan:'ABCDE1234F',accountNo:'012345678901',otp:'482913'}),
  [['site','Majri OC'],['month','2026-11'],['scheme','FIX'],['calcNo','SC-0003'],['number','21365'],['remark','Diwali advance'],['reason','Paid in cash'],
   ['otherIncome',AUDIT_NOT_RECORDED],['otherDeduction',''],['salaryAdvance',''],['pan',AUDIT_NOT_RECORDED],['accountNo',AUDIT_NOT_RECORDED],['otp','[protected]']]);
 // A salary master line, with its salary, PAN and bank: not recorded at all.
 assert.deepEqual(fields({site:'Majri OC',lines:[{employeeId:'CMPL21365',fixedSalary:33000,pan:'ABCDE1234F',ifsc:'SBIN0001234'}],source:'edit'},'/api/salary/master'),
  [['site','Majri OC'],['lines',AUDIT_NOT_RECORDED],['source','edit']]);
 // HR Pulse's Salary Hold page calls the same sheets.
 assert.deepEqual(fields({site:'Majri OC',calcNo:'SC-0003',number:'21365',toPay:28411},'/api/integrations/hr/salary-hold/release'),
  [['site','Majri OC'],['calcNo','SC-0003'],['number','21365'],['toPay',AUDIT_NOT_RECORDED]]);
 // A refused salary request: the Salary Tracker still finds its site.
 const refusal=auditPayrollRefusal('POST','/api/salary/master',{statusCode:409,signedIn:true,body:{site:'Majri OC',lines:[{fixedSalary:33000}],source:'edit'}});
 assert.deepEqual(changes(refusal),[['site','Majri OC'],['lines',AUDIT_NOT_RECORDED],['source','edit']]);
 assert.equal(problemSite(refusal),'Majri OC');
 // Every other screen as before.
 assert.deepEqual(fields({fixedSalary:33000},'/api/salary-slips'),[['fixedSalary','33000']]);
 assert.deepEqual(auditSubmittedFields({fixedSalary:33000}).map(change=>change.after),['33000']);
 assert.deepEqual(['/api/salary','/api/salary/','/api/salary/master','/api/integrations/hr/salary-hold/release'].map(auditPayrollPath),[true,true,true,true]);
 assert.deepEqual(['/api/salary-slips','/api/salaryx','/api/final-roster/salary','/api/integrations/hr/salary-holds'].map(auditPayrollPath),[false,false,false,false]);
});

// ---- Through the real writer: the server's own middleware and appendAuditEvent, into PostgreSQL ----

// The audit table, the writer and the middleware are taken from server.mjs as they are, and real salary routes are
// mounted behind them; only the salary services are stand-ins.
async function auditServer(t,mount){
 const db=new PGlite();
 const ddlStart=server.indexOf('CREATE TABLE IF NOT EXISTS audit_events (');
 const ddlEnd='CREATE INDEX IF NOT EXISTS audit_events_outcome_idx ON audit_events (outcome, occurred_at DESC);';
 assert.ok(ddlStart>=0&&server.indexOf(ddlEnd)>ddlStart,'the audit table of server.mjs');
 await db.exec(server.slice(ddlStart,server.indexOf(ddlEnd)+ddlEnd.length));
 const writer=server.slice(server.indexOf('const auditClean='),server.indexOf('async function appendScheduledBackupAudit('));
 const useAt=server.indexOf("app.use((req,res,next)=>{\n  if(!req.path.startsWith('/api/')||['/api/health'");
 assert.ok(useAt>=0&&writer.includes('async function appendAuditEvent(req,event={}){'),'the writer and the audit middleware of server.mjs');
 const middleware=server.slice(useAt,matchClose(server,useAt+'app.use'.length)+1);
 const header=name=>new RegExp(`const ${name}='([^']+)';`).exec(server)[1];
 const failures=[],original=console.error;
 console.error=(...args)=>{failures.push(args.join(' '));};
 const app=express();
 const {AUDIT_EVENT_PROJECTION}=new Function('pool','createHash','randomUUID','auditRouteDetails','AUDIT_HIDDEN_EVENT_TYPES','auditSubmittedFields','auditRepeatGate',
  'auditShouldRecord','auditPayrollRefusal','auditDetailsRecord','AUDIT_REASON_HEADER','AUDIT_DEVICE_ID_HEADER','app',
  `${writer}\n${middleware};\nreturn {AUDIT_EVENT_PROJECTION};`)(
  {query:(sql,params)=>db.query(sql,params)},createHash,randomUUID,auditRouteDetails,AUDIT_HIDDEN_EVENT_TYPES,auditSubmittedFields,auditRepeatGate,
  auditShouldRecord,auditPayrollRefusal,auditDetailsRecord,header('AUDIT_REASON_HEADER'),header('AUDIT_DEVICE_ID_HEADER'),app);
 app.use(express.json());
 const requireSession=(req,res,next)=>{req.session={login:'office.hr',name:'Office HR Majri',permissions:{adminLevel:'User'}};next();};
 mount(app,requireSession);
 const http=createServer(app);
 await new Promise(resolve=>http.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{console.error=original;await new Promise(resolve=>{http.close(resolve);http.closeAllConnections?.();});await db.close();});
 const base=`http://127.0.0.1:${http.address().port}`;
 const post=async(path,body)=>{
  const response=await fetch(base+path,{method:'POST',headers:{'content-type':'application/json','x-request-id':'audit-details-test'},body:JSON.stringify(body)});
  return {status:response.status,body:await response.json()};
 };
 const stored=async count=>{
  for(let tries=0;tries<200;tries++){
   const {rows}=await db.query(`SELECT ${AUDIT_EVENT_PROJECTION} FROM audit_events ORDER BY id`);
   if(rows.length>=count)return rows;
   await new Promise(resolve=>setTimeout(resolve,10));
  }
  throw new Error(`The Audit Trail line was not written. ${failures.join(' ')}`);
 };
 return {post,stored};
}

test('the real writer: other income entered keeps the employee and the remark, never an amount; Changes keep the site, month and employee no.', async t => {
 const amounts={otherIncome:48217,otherDeduction:73519,salaryAdvance:61943,loanAdvance:0};
 const {post,stored}=await auditServer(t,(app,requireSession)=>registerSalary(app,{requireSession,isAdministrator:()=>false,salary:{
  adjustmentSave:async({site,month,number,body})=>({site,month,number,name:'ABDUL MAJID',...amounts,remark:String(body.remark)}),
 }}));
 const answer=await post('/api/salary/adjustments',{site:'Majri OC',month:'2026-11',number:'21365',...amounts,remark:'Diwali advance'});
 assert.equal(answer.status,200);
 const [line]=await stored(1);
 assert.deepEqual([line.eventType,line.module,line.action,line.targetReference,line.actorLogin],['Payroll','Salary processing','Enter other income or deduction','Majri OC 2026-11 CMPL21365','office.hr']);
 assert.deepEqual(line.details,{employee:'ABDUL MAJID',remark:'Diwali advance'});
 assert.deepEqual(changes(line),[['site','Majri OC'],['month','2026-11'],['number','21365'],['otherIncome',AUDIT_NOT_RECORDED],['otherDeduction',AUDIT_NOT_RECORDED],
  ['salaryAdvance',AUDIT_NOT_RECORDED],['loanAdvance',AUDIT_NOT_RECORDED],['remark','Diwali advance']]);
 for(const amount of [48217,73519,61943])assert.ok(!JSON.stringify(line).includes(String(amount)),`${amount} is not in the Audit Trail`);
 assert.equal(auditDetailsText(line.details,line.module),'Employee: ABDUL MAJID · Remark: Diwali advance');
});

test('the real writer: a bank file exported keeps its kind and how many employees, never the total or a bank detail', async t => {
 const {post,stored}=await auditServer(t,(app,requireSession)=>registerSalaryBank(app,{requireSession,isAdministrator:()=>false,bank:{
  exportFile:async({site,month,kind,calcNo})=>({fileNo:'BF-0007',calcNo,site,month,kind,employees:612,total:7351942,expectedTotal:7351942,
   lines:[{employeeId:'CMPL21365',accountNo:'012345678901',ifsc:'SBIN0001234',amount:28411}]}),
 }}));
 const answer=await post('/api/salary/bank/export',{site:'Majri OC',month:'2026-11',scheme:'FIX',kind:'main',calcNo:'SC-0003'});
 assert.equal(answer.status,201);
 assert.equal(answer.body.file.lines[0].accountNo,'012345678901','Finance still gets the whole file');
 const [line]=await stored(1);
 assert.equal(line.module,'Salary bank file');
 assert.deepEqual(line.details,{kind:'main',employees:612});
 assert.deepEqual(changes(line),[['site','Majri OC'],['month','2026-11'],['scheme','FIX'],['kind','main'],['calcNo','SC-0003']]);
 for(const secret of ['7351942','012345678901','SBIN0001234','28411'])assert.ok(!JSON.stringify(line).includes(secret),`${secret} is not in the Audit Trail`);
});

test('the real writer: a salary hold keeps its remark, a release keeps who gave the OTP and why; the to-pay figure and the OTP are never kept', async t => {
 const {post,stored}=await auditServer(t,(app,requireSession)=>registerSalaryApproval(app,{requireSession,isAdministrator:()=>false,approval:{
  hold:async({site,month,calcNo,number,remark})=>({calcNo,site,month,employeeId:'CMPL'+number,name:'ABDUL MAJID',remark,role:'RHR',toPay:28411}),
  verifyOtp:async()=>({purpose:'release',calcNo:'SC-0003',site:'Majri OC',month:'2026-11',name:'ABDUL MAJID',remark:'Bank account under correction',
   reason:'Account corrected by HR',toPay:28411,directors:['mohitchadda']}),
 }}));
 assert.equal((await post('/api/salary/review/hold',{site:'Majri OC',month:'2026-11',scheme:'FIX',calcNo:'SC-0003',number:'21365',remark:'Bank account under correction'})).status,201);
 assert.equal((await post('/api/salary/review/otp/verify',{id:41,otp:'482913'})).status,200);
 const [hold,release]=await stored(2);
 assert.equal(hold.action,'Hold a salary');
 assert.deepEqual(hold.details,{employee:'ABDUL MAJID',remark:'Bank account under correction',heldAs:'RHR'});
 assert.deepEqual(changes(hold),[['site','Majri OC'],['month','2026-11'],['scheme','FIX'],['calcNo','SC-0003'],['number','21365'],['remark','Bank account under correction']]);
 assert.equal(release.action,'Release a held salary with a Director\'s OTP');
 assert.deepEqual(release.details,{employee:'ABDUL MAJID',remark:'Bank account under correction',reason:'Account corrected by HR',directors:['mohitchadda']});
 assert.deepEqual(changes(release),[['id','41'],['otp','[protected]']]);
 for(const line of [hold,release])for(const secret of ['28411','482913'])assert.ok(!JSON.stringify(line).includes(secret),`${secret} is not in the Audit Trail`);
});

test('the real writer: a salary master change refused or saved keeps the site in Changes, never the salary, PAN or bank of its lines', async t => {
 let refuse=true;
 const {post,stored}=await auditServer(t,(app,requireSession)=>registerSalary(app,{requireSession,isAdministrator:()=>false,salary:{
  masterSave:async({site,lines})=>{if(refuse)throw Object.assign(new Error('Choose a scheme for every line.'),{status:409});return {site,saved:lines.length};},
 }}));
 const body={site:'Majri OC',lines:[{employeeId:'CMPL21365',scheme:'FIX',fixedSalary:33917,pan:'ABCDE1234F',uan:'100123456789',accountNo:'012345678901',ifsc:'SBIN0001234'}],source:'edit'};
 assert.equal((await post('/api/salary/master',body)).status,409);
 refuse=false;
 assert.equal((await post('/api/salary/master',body)).status,200);
 const [refused,saved]=await stored(2);
 assert.deepEqual([refused.outcome,refused.module,refused.reason],['Failed','Salary processing','Choose a scheme for every line.']);
 assert.equal(problemSite(refused),'Majri OC','the Salary Tracker finds the site of the problem');
 assert.deepEqual([saved.outcome,saved.action],['Success','Change a salary master line']);
 assert.deepEqual(saved.details,{lines:1});
 for(const line of [refused,saved]){
  assert.deepEqual(changes(line),[['site','Majri OC'],['lines',AUDIT_NOT_RECORDED],['source','edit']]);
  for(const secret of ['33917','ABCDE1234F','100123456789','012345678901','SBIN0001234'])assert.ok(!JSON.stringify(line).includes(secret),`${secret} is not in the Audit Trail`);
 }
});


test('the bank import audit keeps numeric row counts and excludes bank details',()=>{
 assert.deepEqual(auditDetailsRecord({lines:3,changed:2,accountNo:'123456789012',bankName:'Bank',ifsc:'TEST0001234'},{module:'Salary processing',action:'Import employee bank details'}),{lines:3,changed:2});
});
