// Finance bank file, hold salary ledger and release bank file: payroll steps 11, 12 and 13 (owner, 29 Nov 2026), from his deck:
//   - step 11 "Finance gets only the bank file, matched to approval": Employee ID, Account No., Name, Amount, IFSC; no salary
//     breakup; held salaries excluded; "Bank file total must equal the Director-approved net, or it is blocked";
//   - step 12 "RHR releases held salaries only with a Director OTP", from the hold salary ledger after the approval;
//   - step 13 "Finance pays released hold salaries in a separate bank file".
// His rulings of 29 Nov 2026: the bank file pays To pay (net payment + ex-gratia); a passing salary with no bank account is
// put on hold automatically at the Director's approval.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {TRAIL,NO_BANK_REMARK,NAMED_DIRECTORS,FINANCE_LEVEL,salaryRole,noBankLines,checkReopen} from '../shared/salary-approval.mjs';
import {BANK_KINDS,fileNumber,maskAccount,maskIfsc,payAmount,approvedPayments,matchCheck,screenRow,exportRefusal,ledgerSheet,ledgerReleaseRefusal,ledgerOtpText,checkFinanceList,bankFileSheets,bankFileName} from '../shared/salary-bank.mjs';
import {buildXlsxSheetsWorkbook} from '../shared/report-xlsx.mjs';
import {createSalary} from '../server/routes/salary.mjs';
import {createSalaryApproval,registerSalaryApproval} from '../server/routes/salary-approval.mjs';
import {createSalaryBank,registerSalaryBank} from '../server/routes/salary-bank.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';

const source=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const APPROVERS=[{level:2,scope:'Majri OC',login:'office.hr'},{level:3,scope:'WCL',login:'rhr.wcl'},{level:4,scope:'*',login:'director.one'},{level:4,scope:'*',login:'director.two'}];
const FINANCE=[{level:FINANCE_LEVEL,scope:'WCL',login:'finance.wcl'}];
const RHR={rhr:true,view:true},DIRECTOR={director:true,view:true},OFFICE={officeHr:true,view:true,prepare:true},MONEY={finance:true};

test('Finance is a login of its own: it gets the bank file and no view of the salary',()=>{
 const role=(login,admin=false)=>salaryRole(APPROVERS,login,'Majri OC',admin,FINANCE);
 assert.deepEqual([role('Finance.WCL').finance,role('finance.wcl').view,role('finance.wcl').prepare],[true,false,false]);
 assert.deepEqual([role('director.one').finance,role('mis.admin',true).finance,role('office.hr').finance],[false,false,false],'nobody is Finance by being something else');
 assert.equal(salaryRole(APPROVERS,'finance.wcl','Jayant OC',false,FINANCE).finance,false,'Finance of one region is not Finance of another');
 assert.equal(salaryRole(APPROVERS,'finance.wcl','Majri OC').finance,false,'with no Finance list nobody is Finance');
 assert.match(exportRefusal({status:'approved',role:DIRECTOR,check:{ok:true}}),/only by a Finance login/);
 assert.match(exportRefusal({status:'approved',role:{administrator:true,view:true},check:{ok:true}}),/only by a Finance login/);
 assert.match(exportRefusal({status:'rhr_passed',role:MONEY,check:{ok:true}}),/once the Director has approved/);
 assert.equal(exportRefusal({status:'approved',role:MONEY,check:{ok:true}}),'');
 assert.equal(exportRefusal({status:'approved',role:MONEY,check:{ok:false,problem:'blocked'}}),'blocked');
});

test('the bank file pays To pay; held salaries and salaries with nothing to pay are left out; totals must match or it is blocked',()=>{
 const lines=[{employeeId:'CMPL1',number:'1',name:'A',net:28320,exGratia:1500,toPay:29820,accountNo:'38200114567',ifsc:'SBIN0010455',bankName:'SBI'},
  {employeeId:'CMPL2',number:'2',name:'B',net:26040,exGratia:1500,toPay:27540,accountNo:'012301508877',ifsc:'ICIC0000123'},
  {employeeId:'CMPL3',number:'3',name:'C',net:21780,exGratia:1000,toPay:22780,accountNo:'',ifsc:''},
  {employeeId:'CMPL4',number:'4',name:'D',net:-500,exGratia:0,toPay:-500,accountNo:'555000111222',ifsc:'UTIB0001720'}];
 assert.equal(payAmount(lines[0]),29820,'net payment + ex-gratia');
 assert.deepEqual(noBankLines(lines,[{number:'2'}]).map(line=>line.number),['3'],'a passing salary with no account no. or IFSC');
 const plan=approvedPayments(lines,[{number:'2'},{number:'3'}]);
 assert.deepEqual([plan.employees,plan.total,plan.pay[0].amount,plan.pay[0].accountNo,plan.nothingToPay.map(p=>p.number),plan.noBank],[1,29820,29820,'38200114567',['4'],[]]);
 assert.deepEqual(approvedPayments(lines,[]).noBank.map(p=>p.number),['3'],'reported, so the approval can refuse rather than lose it');
 assert.deepEqual([maskAccount('38200114567'),maskIfsc('sbin0010455'),maskAccount(''),maskIfsc('')],['XXXXXX4567','XXXX0010455','',''],'as his deck: XXXXXX4521, XXXX0001234');
 assert.deepEqual(screenRow(plan.pay[0]),{number:'1',employeeId:'CMPL1',name:'A',amount:29820,accountNo:'XXXXXX4567',ifsc:'XXXX0010455'});
 const ok=matchCheck({rows:plan.pay,expected:{employees:1,total:29820}});
 assert.deepEqual([ok.ok,ok.total,ok.employees,ok.line],[true,29820,1,'Director approved ₹29,820 = Bank file ₹29,820 · Ready to export']);
 const short=matchCheck({rows:plan.pay,expected:{employees:2,total:57360}});
 assert.equal(short.ok,false);
 assert.match(short.problem,/Bank file ₹29,820 for 1 employee is not the director approved ₹57,360 for 2\. The export is blocked/);
 assert.match(matchCheck({rows:[{...plan.pay[0],accountNo:''}],expected:{employees:1,total:29820}}).problem,/1 line has no account no\./);
 assert.deepEqual([matchCheck({rows:[],expected:{employees:0,total:0}}).ok,matchCheck({rows:[],expected:{employees:0,total:0}}).problem],[false,'No salary is waiting for the bank file.']);
 assert.match(matchCheck({rows:plan.pay,expected:{employees:1,total:29820},kind:'release'}).line,/^Released by Director ₹29,820 = Bank file ₹29,820/);
 assert.deepEqual([fileNumber('main',1),fileNumber('release',12),BANK_KINDS.main.step,BANK_KINDS.release.step],['BF-0001','RF-0012',5,7]);
});

test('the hold salary ledger: who held, the amount on hold, and what a release needs',()=>{
 const lines=[{employeeId:'CMPL2',number:'2',name:'Sunil Pawar',gross:31450,deductions:5410,net:26040,exGratia:1500,toPay:27540},{employeeId:'CMPL5',number:'5',name:'Anil Dhurve',gross:26300,deductions:4520,net:21780,exGratia:1000,toPay:22780},
  {employeeId:'CMPL8',number:'8',name:'Deepak Raut',gross:25900,deductions:3770,net:22130,exGratia:1500,toPay:23630}];
 const holds=[{number:'2',remark:'Attendance query',role:'RHR'},{number:'5',remark:'Docs pending',role:'RHR'},{number:'8',remark:'KYC pending',role:'Director'}];
 const sheet=ledgerSheet(lines,holds);
 assert.deepEqual(sheet.summary,{onHold:3,heldByRhr:2,heldByDirector:1,holdAmount:73950,released:0,releasedAmount:0,held:3,heldAmount:73950},'his deck: on hold 3, held by RHR 2, by Director 1, ₹73,950');
 assert.deepEqual([sheet.rows[0].employeeId,sheet.rows[0].toPay,sheet.rows[0].hold.remark],['CMPL2',27540,'Attendance query']);
 const after=ledgerSheet(lines,holds.slice(1),[{number:'2',amount:27540}]).summary;
 assert.deepEqual([after.onHold,after.released,after.releasedAmount,after.held,after.heldAmount],[2,1,27540,3,73950]);
 const bank={accountNo:'38200114567',ifsc:'SBIN0010455'},hold=holds[0],line=lines[0];
 assert.equal(ledgerReleaseRefusal({status:'approved',role:RHR,hold,line,bank}),'');
 assert.equal(ledgerReleaseRefusal({status:'approved',role:DIRECTOR,hold,line,bank}),'');
 assert.match(ledgerReleaseRefusal({status:'rhr_passed',role:RHR,hold,line,bank}),/opens once the Director has approved/);
 assert.match(ledgerReleaseRefusal({status:'approved',role:RHR,hold:null,line,bank}),/not on hold/);
 assert.match(ledgerReleaseRefusal({status:'approved',role:OFFICE,hold,line,bank}),/released by the RHR or a Director/);
 assert.match(ledgerReleaseRefusal({status:'approved',role:{administrator:true,view:true},hold,line,bank}),/released by the RHR or a Director/,'an MIS administrator releases nothing');
 assert.match(ledgerReleaseRefusal({status:'approved',role:RHR,hold,line,bank:{accountNo:'38200114567',ifsc:''}}),/Bank account no\. or IFSC of Sunil Pawar is missing in the salary master/);
 assert.match(ledgerReleaseRefusal({status:'approved',role:RHR,hold,line:{...line,toPay:0},bank}),/nothing to pay/);
 assert.match(ledgerOtpText({site:'Majri OC',month:'2026-11',calcNo:'SC-0004',employeeId:'CMPL2',name:'Sunil Pawar',toPay:27540,remark:'Attendance query',heldBy:'RHR West, RHR',accountNo:'38200114567',ifsc:'SBIN0010455',bankName:'SBI',requestedBy:'RHR West',otp:'123456',minutes:10}),
  /RHR West asks to release the held salary of Sunil Pawar \(CMPL2\) at Majri OC · November 2026 · SC-0004[^]*To pay: ₹27,540\nHold remark: Attendance query \(held by RHR West, RHR\)\nPaid to: SBI a\/c XXXXXX4567 · IFSC SBIN0010455[^]*OTP: 123456[^]*next bank file/);
 assert.match(checkReopen({status:'approved',role:OFFICE,reason:'One advance was entered twice',exported:'BF-0003'}).error,/bank file BF-0003 of this sheet was exported by Finance[^]*not opened again/);
 for(const action of ['auto-held','ledger-release-asked','ledger-released','bank-exported','bank-downloaded'])assert.ok(TRAIL[action],action);
});

test('the Finance logins and the Excel file',async()=>{
 assert.deepEqual(checkFinanceList([{scope:'wcl',login:'Finance.WCL'},{scope:'*',login:'cfo'},{scope:'WCL',login:'finance.wcl'}],new Set(['finance.wcl','cfo'])).entries,[{level:FINANCE_LEVEL,scope:'WCL',login:'finance.wcl'},{level:FINANCE_LEVEL,scope:'*',login:'cfo'}]);
 assert.match(checkFinanceList([{scope:'Nowhere',login:'cfo'}]).error,/not a site, a region or All sites/);
 assert.match(checkFinanceList([{scope:'WCL',login:'no such'}]).error,/is not a login/);
 assert.match(checkFinanceList([{scope:'WCL',login:'ghost'}],new Set(['cfo'])).error,/No MIS login "ghost" in Login Details/);
 assert.match(checkFinanceList('all').error,/Send the Finance logins/);
 const file={fileNo:'BF-0001',kind:'main',site:'Majri OC',month:'2026-11',calcNo:'SC-0001',expectedTotal:57360,exportedBy:'Finance West',exportedAt:'2026-12-03T06:00:00.000Z',
  rows:[{employeeId:'CMPL1',accountNo:'38200114567',name:'A',amount:29820,ifsc:'SBIN0010455'},{employeeId:'CMPL2',accountNo:'012301508877',name:'B',amount:27540,ifsc:'ICIC0000123'}]};
 const [sheet]=bankFileSheets(file,{stamp:()=>'03-12-2026 11:30'});
 assert.deepEqual(sheet.columns.map(column=>column.label),['Sr. No.','Employee ID','Account No.','Name','Amount','IFSC Code'],'his five columns');
 assert.equal(sheet.columns[2].text,true,'the account number is kept as text');
 assert.deepEqual(sheet.rows,[['1','CMPL1','38200114567','A','29820','SBIN0010455'],['2','CMPL2','012301508877','B','27540','ICIC0000123'],['','','','Total','57360','']]);
 assert.match(sheet.headerRows[1][0],/SC-0001 · 2 employees · Bank file ₹57,360 · Director approved ₹57,360 · Amounts match/);
 assert.equal(bankFileName(file),'BF-0001-Majri-OC-2026-11.xlsx');
 // In the workbook the amounts are numbers and an all-digit account number is still text (no 3.82E+10, no lost zero).
 const xml=Buffer.from(await buildXlsxSheetsWorkbook('Bank payment file BF-0001',[{...sheet,rows:[sheet.rows[0],sheet.rows[2]]}]).arrayBuffer()).toString('utf8');
 assert.match(xml,/t="inlineStr"><is><t xml:space="preserve">38200114567<\/t>/);
 assert.doesNotMatch(xml,/<v>38200114567<\/v>/);
 assert.match(xml,/<v>29820<\/v>/);
});

const PEOPLE=[{number:'8812',name:'Ramesh Yadav',designation:'Dumper Operator'},{number:'2602',name:'Anita Wankhede',designation:'Store keeper'},{number:'3301',name:'Prakash Rao',designation:'Supervisor'},{number:'4410',name:'Sunita Meshram',designation:'Clerk'}];
const MASTER=[{employeeId:'CMPL8812',scheme:'FIX',skill:'C',fixedSalary:42270,ptState:'Maharashtra',bankName:'SBI',accountNo:'38200114567',ifsc:'SBIN0010455'},
 {employeeId:'CMPL2602',scheme:'FIX',skill:'B',fixedSalary:28000,ptState:'Maharashtra',bankName:'Axis Bank',accountNo:'921010045518812',ifsc:'UTIB0001720'},
 {employeeId:'CMPL3301',scheme:'FIX',skill:'D',fixedSalary:60000,ptState:'Maharashtra',bankName:'ICICI Bank',accountNo:'012301508877',ifsc:'ICIC0000123'},
 {employeeId:'CMPL4410',scheme:'FIX',skill:'A',fixedSalary:24000,ptState:'Maharashtra'}];
const SUNITA={...MASTER[3],bankName:'Bank of India',accountNo:'960110110004455',ifsc:'BKID0009601'};
const fixture=async(extra={})=>{
 const db=new PGlite();
 const query=(sql,params)=>!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);
 const pool={query,connect:async()=>({query,release(){}})};
 const state={lockedAt:'2026-12-01T10:00:00.000Z'},clock={now:Date.parse('2026-12-02T06:00:00Z')},otps=[];
 const people=PEOPLE.map(p=>({employeeId:'CMPL'+p.number,number:p.number,name:p.name,designation:p.designation,category:'staff',payableDays:30,otDays:0,phWorkedDays:0}));
 const roster={waitingCount:async()=>state.waitingFixes||0,monthLocked:async()=>state.lockedAt?'locked':'',siteRoster:async({site,month})=>({site,month,locked:true,lockedAt:state.lockedAt,salary:people})};
 const approvers=async()=>APPROVERS;
 let bank=null;
 const salary=createSalary({...extra,pool,roster,approvers,finance:()=>bank.financeList(),now:()=>clock.now,readIndex:async()=>({byNumber:new Map(PEOPLE.map(p=>[p.number,[{...p,master:'Employee master',listed:true,siteKeys:['majri ob']}]]))})});
 bank=createSalaryBank({pool,salary,approvers,now:()=>clock.now,waitingFixes:place=>roster.waitingCount(place),loginNames:async()=>new Map([['finance.wcl','Finance West'],['cfo','Chief Finance'],['office.hr','Office HR']])});
 const approval=createSalaryApproval({pool,salary,roster,approvers,bank,now:()=>clock.now,deliverOtp:async({logins,message,otp,eventKey})=>{otps.push({logins,message,otp,eventKey});return {sentTo:logins,channels:['telegram'],failures:[]};}});
 const user=(login,name,administrator=false)=>({login,name,administrator});
 const who={office:user('office.hr','Office HR'),rhr:user('rhr.wcl','RHR West'),d1:user('director.one','Director One'),d2:user('director.two','Director Two'),admin:user('mis.admin','Admin',true),maker:user('maker1','Maker'),finance:user('finance.wcl','Finance West')};
 const at={site:'Majri OC',month:'2026-11',scheme:'FIX'};
 const tick=(minutes=2)=>{clock.now+=minutes*60000;};
 await salary.masterSave({site:'Majri OC',lines:MASTER,user:who.office});
 await bank.financeSave({list:[{scope:'WCL',login:'finance.wcl'}],user:who.admin});
 const save=async()=>(await salary.save({...at,payDate:'2026-12-02',user:who.office})).calcNo;
 // Office HR saves, RHR holds Anita and passes, the Director approves.
 const approved=async()=>{
  const calcNo=await save();
  await approval.hold({...at,calcNo,number:'2602',remark:'Attendance query',user:who.rhr});
  tick();await approval.pass({...at,calcNo,user:who.rhr});
  tick();return {calcNo,result:await approval.approve({...at,calcNo,user:who.d1})};
 };
 const release=async(number,asker,enterer=asker)=>{
  tick();const calcNo=(await approval.ledger({...at,user:who.rhr})).run.calcNo;
  const request=await approval.requestOtp({...at,calcNo,purpose:'ledger',number,user:asker});
  tick();return {request,result:await approval.verifyOtp({id:request.id,otp:otps.at(-1).otp,user:enterer})};
 };
 return {db,salary,approval,bank,state,clock,otps,who,at,save,approved,release,tick};
};
const refused=(promise,status,pattern)=>assert.rejects(promise,error=>{assert.equal(error.status,status,error.message);if(pattern)assert.match(error.message,pattern);return true;});

test('step 11: at the approval a salary with no bank details is held by the system; Finance exports the rest once, matched to the approval',async t=>{
 const {db,salary,approval,bank,who,at,approved,tick}=await fixture();
 t.after(()=>db.close());
 const before=await bank.bankFile({...at,kind:'main',user:who.finance});
 assert.deepEqual([before.run,before.rows,before.can.export],[null,[],false]);
 const {calcNo,result}=await approved();
 const sheet=await approval.review({...at,user:who.d1}),pay=number=>sheet.rows.find(r=>r.number===number).toPay;
 // "Hold them automatically": Sunita has no account, so she is on hold with the system's remark; Anita is RHR's hold.
 assert.deepEqual([result.status,result.autoHeld,result.onHold,result.passing,result.bankEmployees,result.bankTotal,result.passAmount,result.nothingToPay],['approved',1,2,2,2,pay('8812')+pay('3301'),pay('8812')+pay('3301'),0]);
 const sunita=sheet.rows.find(r=>r.number==='4410').hold;
 assert.deepEqual([sunita.remark,sunita.role,sunita.auto,sunita.fixed,sunita.by],[NO_BANK_REMARK,'Director',true,true,'Director One']);
 const auto=sheet.trail.find(step=>step.action==='auto-held');
 assert.deepEqual([auto.role,auto.employeeId,auto.remark,auto.details.toPay],['System','CMPL4410',NO_BANK_REMARK,pay('4410')]);
 assert.deepEqual(sheet.trail.map(step=>step.action),['saved','held','rhr-passed','auto-held','approved']);
 // Finance sees the bank file only: no review, no master, no sheet, and no totals in the location list.
 const list=await salary.overview({month:'2026-11',user:who.finance}),majri=list.sites.find(s=>s.site==='Majri OC');
 assert.deepEqual([list.sites.map(s=>s.site),majri.role.finance,majri.role.view,majri.runs.FIX.calcNo,majri.runs.FIX.stage,majri.runs.FIX.totals,list.runs],[['Sasti OC','Majri OC','Dhoptala OC (2nd)','Gauri Pauni OC (2nd)','Lalpeth OC'],true,false,calcNo,'Approved for payment',{},[]],
  'the locations of its region, where each sheet is, and no figures');
 for(const ask of [approval.review({...at,user:who.finance}),approval.ledger({...at,user:who.finance}),salary.masterList({site:'Majri OC',user:who.finance}),salary.calculate({...at,user:who.finance}),salary.run({calcNo,user:who.finance})])await refused(ask,403,/not given to your login/);
 await refused(bank.bankFile({...at,kind:'main',user:who.maker}),403,/bank file of Majri OC is not given to your login/);
 const file=await bank.bankFile({...at,kind:'main',user:who.finance});
 assert.deepEqual(file.rows,[{number:'3301',employeeId:'CMPL3301',name:'Prakash Rao',amount:pay('3301'),accountNo:'XXXXXX8877',ifsc:'XXXX0000123'},{number:'8812',employeeId:'CMPL8812',name:'Ramesh Yadav',amount:pay('8812'),accountNo:'XXXXXX4567',ifsc:'XXXX0010455'}],
  'ID, account, name, amount and IFSC: masked on the screen, no salary breakup, held salaries left out');
 assert.deepEqual([file.check.ok,file.check.total,file.check.expectedTotal,file.check.employees,file.can.export,file.onHold,file.run.approvedBy,file.financeLogins],[true,result.bankTotal,result.bankTotal,2,true,2,'Director One',[{login:'finance.wcl',name:'Finance West'}]]);
 // A Director, RHR, Office HR and an MIS administrator may look; only Finance exports.
 for(const user of [who.d1,who.rhr,who.office,who.admin]){
  const seen=await bank.bankFile({...at,kind:'main',user});
  assert.deepEqual([seen.rows.length,seen.can.export,seen.rows[0].accountNo],[2,false,'XXXXXX8877']);
  assert.match(seen.refusal,/only by a Finance login/);
  await refused(bank.exportFile({...at,kind:'main',calcNo,user}),403,/only by a Finance login/);
 }
 await refused(bank.exportFile({...at,kind:'main',calcNo:'SC-0099',user:who.finance}),409,/is now SC-0001\. Open the bank file again/);
 await refused(bank.exportFile({...at,kind:'cash',calcNo,user:who.finance}),400,/Choose the bank file/);
 assert.equal(await bank.paidFor({site:at.site,month:at.month}),'','no bank file has gone yet: a fix can still reach pay');
 tick();
 const exported=await bank.exportFile({...at,kind:'main',calcNo,user:who.finance});
 assert.deepEqual([exported.fileNo,exported.kind,exported.employees,exported.total,exported.expectedTotal,exported.exportedBy,exported.downloads],['BF-0001','main',2,result.bankTotal,result.bankTotal,'Finance West',1]);
 assert.deepEqual(exported.rows.map(row=>[row.employeeId,row.accountNo,row.name,row.amount,row.ifsc]),[['CMPL3301','012301508877','Prakash Rao',pay('3301'),'ICIC0000123'],['CMPL8812','38200114567','Ramesh Yadav',pay('8812'),'SBIN0010455']],'the whole account number, to Finance, in the export');
 assert.equal(Object.hasOwn(exported.rows[0],'bankName')||Object.hasOwn(exported.rows[0],'gross'),false);
 assert.match(await bank.paidFor({site:at.site,month:at.month}),/^The bank file BF-0001 of Majri OC for November 2026 went to the bank\. A fix for this month cannot reach pay\.$/);
 assert.equal(await bank.paidFor({site:'Sasti OC',month:at.month}),'');
 // Each salary is in one bank file only.
 await refused(bank.exportFile({...at,kind:'main',calcNo,user:who.finance}),409,/No salary is waiting for the bank file/);
 const after=await bank.bankFile({...at,kind:'main',user:who.finance});
 assert.deepEqual([after.rows,after.can.export,after.files.map(f=>[f.fileNo,f.employees,f.total,f.downloads])],[[],false,[['BF-0001',2,result.bankTotal,1]]]);
 tick();
 const again=await bank.download({fileNo:'bf-0001',user:who.finance});
 assert.deepEqual([again.fileNo,again.downloads,again.rows.map(row=>row.accountNo)],['BF-0001',2,['012301508877','38200114567']]);
 for(const user of [who.d1,who.admin,who.office])await refused(bank.download({fileNo:'BF-0001',user}),403,/only by a Finance login/);
 await refused(bank.download({fileNo:'BF-0042',user:who.finance}),404,/not found/);
 await refused(bank.download({fileNo:'x',user:who.finance}),400,/Choose a bank file/);
 // Money that went to the bank is not taken back: the sheet is not opened again.
 const closed=await approval.review({...at,user:who.d1});
 assert.deepEqual([closed.exported,closed.can.reopen],['BF-0001',false]);
 await refused(approval.requestOtp({...at,calcNo,purpose:'reopen',reason:'One advance was entered twice',user:who.office}),409,/bank file BF-0001 of this sheet was exported by Finance/);
 const trail=(await approval.review({...at,user:who.d1})).trail.filter(step=>step.action.startsWith('bank-'));
 assert.deepEqual(trail.map(step=>[step.action,step.role,step.by,step.details.fileNo,step.details.employees,step.details.total]),[['bank-exported','Finance','Finance West','BF-0001',2,result.bankTotal],['bank-downloaded','Finance','Finance West','BF-0001',2,result.bankTotal]]);
});

test('an account the RHR approved in HR Pulse just before the Director approves is the one paid; an approved sheet keeps the account it was approved with',async t=>{
 let banks=[];const {db,approved,clock,salary}=await fixture({hrBanks:async()=>({banks})});t.after(()=>db.close());
 const paidTo=async()=>(await db.query("SELECT account_no,ifsc FROM mis_salary_payments WHERE employee_number='8812' AND cancelled_at IS NULL")).rows;
 // The sheet is saved and passed with the old account; the new one is approved in HR Pulse only seconds before the approval.
 banks=[{number:'8812',bankName:'Canara Bank',accountNo:'705000044561',ifsc:'CNRB0000007',approvedAt:'2026-12-02T06:03:00.000Z'}];
 await approved();
 assert.deepEqual(await paidTo(),[{account_no:'705000044561',ifsc:'CNRB0000007'}]);
 banks=[{number:'8812',bankName:'Union Bank',accountNo:'304000033071',ifsc:'UBIN0530005',approvedAt:'2026-12-04T06:00:00.000Z'}];clock.now+=61_000;await salary.takeApprovedBanks();
 assert.deepEqual(await paidTo(),[{account_no:'705000044561',ifsc:'CNRB0000007'}]);
});

test('steps 12 and 13: a held salary is released from the ledger only with a Director\'s OTP, and Finance pays it in a separate bank file',async t=>{
 const {db,salary,approval,bank,otps,who,at,approved,release,tick}=await fixture();
 t.after(()=>db.close());
 assert.deepEqual([(await approval.ledger({...at,user:who.rhr})).run,(await approval.ledger({...at,user:who.rhr})).rows],[null,[]],'the ledger opens after the approval');
 const {calcNo}=await approved();
 const ledger=await approval.ledger({...at,user:who.rhr});
 assert.deepEqual(ledger.rows.map(row=>[row.employeeId,row.hold.remark,row.hold.role,row.hold.auto,row.bankReady,row.paidTo]),[['CMPL2602','Attendance query','RHR',false,true,'Axis Bank a/c XXXXXX8812 · IFSC XXXX0001720'],['CMPL4410',NO_BANK_REMARK,'Director',true,false,'']]);
 assert.deepEqual([ledger.summary.onHold,ledger.summary.heldByRhr,ledger.summary.heldByDirector,ledger.summary.holdAmount,ledger.can.release,ledger.directors,Object.hasOwn(ledger.rows[0],'epf')],[2,1,1,ledger.rows[0].toPay+ledger.rows[1].toPay,true,['director.one','director.two',...NAMED_DIRECTORS],false]);
 assert.equal((await approval.ledger({...at,user:who.admin})).can.release,false,'an MIS administrator reads the ledger and releases nothing');
 // After approval a hold is released from the ledger, not on the review.
 await refused(approval.requestOtp({...at,calcNo,purpose:'release',number:'2602',user:who.d1}),409,/hold salary ledger/);
 for(const user of [who.office,who.admin])await refused(approval.requestOtp({...at,calcNo,purpose:'ledger',number:'2602',user}),403,/released by the RHR or a Director/);
 await refused(approval.requestOtp({...at,calcNo,purpose:'ledger',number:'8812',user:who.rhr}),409,/not on hold/);
 // Held for no bank details: the salary master gets the account first.
 await refused(approval.requestOtp({...at,calcNo,purpose:'ledger',number:'4410',user:who.rhr}),409,/Bank account no\. or IFSC of Sunita Meshram is missing in the salary master/);
 await salary.masterSave({site:'Majri OC',lines:[SUNITA],user:who.office});
 assert.equal((await approval.ledger({...at,user:who.rhr})).rows[1].paidTo,'Bank of India a/c XXXXXX4455 · IFSC XXXX0009601');
 // "RHR clicks Release. The Director gets an OTP Telegram with the hold remark. RHR enters the Director's OTP."
 tick();
 const request=await approval.requestOtp({...at,calcNo,purpose:'ledger',number:'CMPL4410',user:who.rhr});
 assert.deepEqual([request.purpose,request.number,request.sentTo,request.paidTo],['ledger','4410',['director.one','director.two',...NAMED_DIRECTORS],'Bank of India a/c XXXXXX4455 · IFSC XXXX0009601']);
 assert.match(otps[0].message,/RELEASE A HELD SALARY FOR PAYMENT\nRHR West asks to release the held salary of Sunita Meshram \(CMPL4410\)[^]*Hold remark: No bank details \(held by System, at the approval by Director One\)\nPaid to: Bank of India a\/c XXXXXX4455 · IFSC BKID0009601/);
 assert.match(otps[0].eventKey,/^salary-ledger-release-otp:/);
 await refused(approval.requestOtp({...at,calcNo,purpose:'ledger',number:'4410',user:who.rhr}),429,/less than a minute ago/);
 assert.equal((await approval.ledger({...at,user:who.rhr})).requests[0].id,request.id);
 const wrong=otps[0].otp==='000000'?'111111':'000000';
 await refused(approval.verifyOtp({id:request.id,otp:otps[0].otp,user:who.office}),403,/person who asked, or a Director/);
 await refused(approval.verifyOtp({id:request.id,otp:wrong,user:who.rhr}),400,/Wrong OTP\. 4 attempts left/);
 assert.equal((await bank.bankFile({...at,kind:'release',user:who.finance})).rows.length,0,'a wrong OTP releases nothing');
 // The account is the one the Director's message named, even if the master changes before the OTP is entered.
 await salary.masterSave({site:'Majri OC',lines:[{...SUNITA,accountNo:'111122223333'}],user:who.office});
 tick();
 const released=await approval.verifyOtp({id:request.id,otp:otps[0].otp,user:who.rhr});
 assert.deepEqual([released.purpose,released.employeeId,released.remark,released.toPay,released.directors],['ledger','CMPL4410',NO_BANK_REMARK,ledger.rows[1].toPay,['director.one','director.two',...NAMED_DIRECTORS]]);
 assert.deepEqual((await db.query("SELECT ended_how,ledger,otp_id::text AS otp_id FROM mis_salary_holds WHERE employee_number='4410'")).rows[0],{ended_how:'released',ledger:true,otp_id:request.id});
 const now=await approval.ledger({...at,user:who.rhr});
 assert.deepEqual([now.rows.map(r=>r.number),now.summary.onHold,now.summary.released,now.summary.held,now.released.map(r=>[r.employeeId,r.amount,r.fileNo])],[['2602'],1,1,2,[['CMPL4410',ledger.rows[1].toPay,'']]]);
 // Step 13: the second bank file has only what was released; the first has only what passed at the approval.
 const second=await bank.bankFile({...at,kind:'release',user:who.finance});
 assert.deepEqual([second.rows,second.check.ok,second.check.line,second.can.export],[[{number:'4410',employeeId:'CMPL4410',name:'Sunita Meshram',amount:ledger.rows[1].toPay,accountNo:'XXXXXX4455',ifsc:'XXXX0009601'}],true,
  `Released by Director ₹${ledger.rows[1].toPay.toLocaleString('en-IN')} = Bank file ₹${ledger.rows[1].toPay.toLocaleString('en-IN')} · Ready to export`,true]);
 await refused(bank.exportFile({...at,kind:'release',calcNo,user:who.d1}),403,/only by a Finance login/);
 tick();
 const rf1=await bank.exportFile({...at,kind:'release',calcNo,user:who.finance});
 assert.deepEqual([rf1.fileNo,rf1.kind,rf1.employees,rf1.total,rf1.rows.map(row=>[row.employeeId,row.accountNo,row.ifsc])],['RF-0001','release',1,ledger.rows[1].toPay,[['CMPL4410','960110110004455','BKID0009601']]]);
 const bf=await bank.exportFile({...at,kind:'main',calcNo,user:who.finance});
 assert.deepEqual([bf.fileNo,bf.rows.map(row=>row.employeeId)],['BF-0001',['CMPL3301','CMPL8812']]);
 // A Director may release too; that salary goes into the next release file.
 const {result}=await release('2602',who.d2,who.d1);
 assert.deepEqual([result.purpose,result.employeeId],['ledger','CMPL2602']);
 tick();
 const rf2=await bank.exportFile({...at,kind:'release',calcNo,user:who.finance});
 assert.deepEqual([rf2.fileNo,rf2.rows.map(row=>[row.employeeId,row.accountNo])],['RF-0002',[['CMPL2602','921010045518812']]]);
 await refused(bank.exportFile({...at,kind:'release',calcNo,user:who.finance}),409,/No released hold salary is waiting/);
 const end=await approval.ledger({...at,user:who.rhr});
 assert.deepEqual([end.rows,end.summary.onHold,end.summary.released,end.released.map(r=>[r.employeeId,r.fileNo])],[[],0,2,[['CMPL4410','RF-0001'],['CMPL2602','RF-0002']]]);
 // Every salary of the sheet is in exactly one bank file.
 const paid=(await db.query("SELECT p.employee_number,f.file_no FROM mis_salary_payments p JOIN mis_salary_bank_files f ON f.id=p.file_id WHERE p.cancelled_at IS NULL ORDER BY p.employee_number")).rows;
 assert.deepEqual(paid,[{employee_number:'2602',file_no:'RF-0002'},{employee_number:'3301',file_no:'BF-0001'},{employee_number:'4410',file_no:'RF-0001'},{employee_number:'8812',file_no:'BF-0001'}]);
 const steps=(await approval.review({...at,user:who.d1})).trail.map(step=>step.action);
 assert.deepEqual(steps,['saved','held','rhr-passed','auto-held','approved','ledger-release-asked','ledger-released','bank-exported','bank-exported','ledger-release-asked','ledger-released','bank-exported']);
 const step=(await approval.review({...at,user:who.d1})).trail.find(s=>s.action==='ledger-released');
 assert.deepEqual([step.by,step.role,step.employeeId,step.details.enteredBy,step.details.approvedBy,step.details.paidTo,step.details.toPay],['RHR West','Director\'s OTP','CMPL4410','RHR West',['director.one','director.two',...NAMED_DIRECTORS],'a/c XXXXXX4455 · IFSC XXXX0009601',ledger.rows[1].toPay],'asked and entered by RHR, on the Directors\' OTP');
});

test('an approved sheet opened again before any export takes its bank lines back; a changed line blocks the export',async t=>{
 const {db,approval,bank,otps,who,at,save,approved,tick}=await fixture();
 t.after(()=>db.close());
 const {calcNo,result}=await approved();
 // A line that is not the approved sheet's amount blocks the export.
 await db.query("UPDATE mis_salary_payments SET amount=amount+100 WHERE employee_number='8812'");
 const bad=await bank.bankFile({...at,kind:'main',user:who.finance});
 assert.deepEqual([bad.check.ok,bad.can.export],[false,false]);
 assert.match(bad.check.problem,/is not the director approved ₹[\d,]+ for 2\. The export is blocked/);
 await refused(bank.exportFile({...at,kind:'main',calcNo,user:who.finance}),409,/The export is blocked/);
 await db.query("UPDATE mis_salary_payments SET amount=amount-100 WHERE employee_number='8812'");
 // Two wrongs that add up to the right total are caught against the sheet.
 await db.query("UPDATE mis_salary_payments SET amount=amount+100 WHERE employee_number='8812'");
 await db.query("UPDATE mis_salary_payments SET amount=amount-100 WHERE employee_number='3301'");
 assert.match((await bank.bankFile({...at,kind:'main',user:who.finance})).check.problem,/2 lines are not as on the approved sheet SC-0001\. The export is blocked/);
 await db.query("UPDATE mis_salary_payments SET amount=amount-100 WHERE employee_number='8812'");
 await db.query("UPDATE mis_salary_payments SET amount=amount+100 WHERE employee_number='3301'");
 assert.equal((await bank.bankFile({...at,kind:'main',user:who.finance})).check.ok,true);
 // Opened again with a Director's OTP before any export: the waiting lines are withdrawn.
 tick();
 const reopen=await approval.requestOtp({...at,calcNo,purpose:'reopen',reason:'One advance was entered twice',user:who.office});
 tick();
 assert.equal((await approval.verifyOtp({id:reopen.id,otp:otps.at(-1).otp,user:who.d1})).status,'rhr_passed');
 const open=await bank.bankFile({...at,kind:'main',user:who.finance});
 assert.deepEqual([open.rows,open.can.export],[[],false]);
 assert.match(open.refusal,/once the Director has approved/);
 await refused(bank.exportFile({...at,kind:'main',calcNo,user:who.finance}),409,/once the Director has approved/);
 assert.equal(Number((await db.query('SELECT count(*) AS n FROM mis_salary_payments WHERE cancelled_at IS NULL')).rows[0].n),0);
 // Sent back, saved again and approved again: the lines are written again under the new calculation; the holds stand.
 tick();await approval.sendBack({...at,calcNo,to:'office',remark:'One advance was entered twice',user:who.d1});
 tick();const again=await save();
 tick();await approval.pass({...at,calcNo:again,user:who.rhr});
 tick();const second=await approval.approve({...at,calcNo:again,user:who.d2});
 assert.deepEqual([again,second.autoHeld,second.onHold,second.bankEmployees,second.bankTotal],['SC-0002',0,2,2,result.bankTotal],'the system\'s hold of the first approval stands');
 await refused(bank.exportFile({...at,kind:'main',calcNo,user:who.finance}),409,/is now SC-0002/);
 tick();
 const file=await bank.exportFile({...at,kind:'main',calcNo:again,user:who.finance});
 assert.deepEqual([file.fileNo,file.calcNo,file.employees,file.total],['BF-0001','SC-0002',2,result.bankTotal]);
 // An OTP to open the sheet that was asked before the export lapses once the file has gone.
 const live=await db.query("SELECT count(*) AS n FROM mis_salary_otps WHERE purpose='reopen' AND status='sent'");
 assert.equal(Number(live.rows[0].n),0);
});

test('an OTP to open the sheet, asked before the export, opens nothing once the bank file has gone',async t=>{
 const {db,approval,bank,otps,who,at,approved,tick}=await fixture();
 t.after(()=>db.close());
 const {calcNo}=await approved();
 tick();
 const reopen=await approval.requestOtp({...at,calcNo,purpose:'reopen',reason:'One advance was entered twice',user:who.office});
 tick();
 await bank.exportFile({...at,kind:'main',calcNo,user:who.finance});
 await refused(approval.verifyOtp({id:reopen.id,otp:otps.at(-1).otp,user:who.d1}),409,/bank file BF-0001 of this sheet was exported by Finance/);
 assert.equal((await approval.review({...at,user:who.d1})).run.status,'approved');
});

test('the Finance logins are named by an MIS administrator',async t=>{
 const {db,bank,who}=await fixture();
 t.after(()=>db.close());
 for(const user of [who.d1,who.office,who.finance]){
  await refused(bank.financeOverview({user}),403,/named by an MIS administrator/);
  await refused(bank.financeSave({list:[{scope:'*',login:'cfo'}],user}),403,/named by an MIS administrator/);
 }
 const list=await bank.financeOverview({user:who.admin});
 assert.deepEqual([list.entries.map(e=>[e.scope,e.scopeLabel,e.login,e.name,e.addedBy]),list.logins.map(l=>l.login),list.scopes[0]],[[['WCL','Region WCL (all its sites)','finance.wcl','Finance West','Admin']],['cfo','finance.wcl','office.hr'],{value:'*',label:'All sites'}]);
 await refused(bank.financeSave({list:[{scope:'WCL',login:'ghost'}],user:who.admin}),400,/No MIS login "ghost"/);
 const saved=await bank.financeSave({list:[{scope:'*',login:'cfo'},{scope:'Majri OC',login:'office.hr'}],user:who.admin});
 assert.deepEqual(saved,{saved:2,added:['cfo (All sites)','office.hr (Majri OC)'],removed:['finance.wcl (Region WCL (all its sites))']});
 assert.deepEqual((await bank.financeList()).map(e=>[e.level,e.scope,e.login]),[[FINANCE_LEVEL,'*','cfo'],[FINANCE_LEVEL,'Majri OC','office.hr']]);
 assert.deepEqual(await bank.financeSave({list:[{scope:'*',login:'cfo'},{scope:'Majri OC',login:'office.hr'}],user:who.admin}),{saved:2,added:[],removed:[]},'saving the same list changes nothing');
 assert.equal(Number((await db.query('SELECT count(*) AS n FROM mis_salary_finance')).rows[0].n),3,'a removed line is kept, marked removed');
});

test('bank file and ledger: the routes, their access and the screen are wired',async()=>{
 const login={permissions:{separateMisCredentials:true,misDesktopAccess:['Reports'],misAccess:['Reports']}};
 const allowed=(method,path)=>misRequestAllowed(login,{method,path});
 assert.deepEqual([allowed('GET','/api/salary/bank'),allowed('GET','/api/salary/ledger'),allowed('GET','/api/salary/finance'),allowed('PUT','/api/salary/finance'),allowed('POST','/api/salary/bank/export'),allowed('POST','/api/salary/bank/download')],[true,true,true,true,true,true]);
 assert.deepEqual([allowed('POST','/api/salary/bank'),allowed('POST','/api/salary/ledger'),allowed('POST','/api/salary/finance'),allowed('GET','/api/salary/bank/export'),allowed('GET','/api/salary/bank/download'),allowed('DELETE','/api/salary/finance')],[false,false,false,false,false,false]);
 const routes={},add=method=>(path,...steps)=>{routes[method+' '+path]=steps;};
 const requireSession=()=>{},seen=[];
 registerSalaryBank({get:add('GET'),post:add('POST'),put:add('PUT')},{requireSession,isAdministrator:session=>session.login==='mis.admin',
  bank:{exportFile:async input=>{seen.push(input);return {fileNo:'BF-0001',kind:'main',calcNo:'SC-0001',site:'Majri OC',month:'2026-11',employees:2,total:100,expectedTotal:100,rows:[]};},financeSave:async input=>{seen.push(input);return {saved:1,added:['cfo (All sites)'],removed:[]};},
   download:async()=>{throw Object.assign(new Error('A bank file is exported only by a Finance login of this location.'),{status:403});}}});
 assert.deepEqual(Object.keys(routes).sort(),['GET /api/salary/bank','GET /api/salary/finance','POST /api/salary/bank/download','POST /api/salary/bank/export','PUT /api/salary/finance']);
 for(const steps of Object.values(routes))assert.equal(steps[0],requireSession);
 const call=async(key,req)=>{const out={};const res={set(){return res;},status(code){out.status=code;return res;},json(body){out.body=body;return res;}};const request={session:{login:'Finance.WCL',name:'Finance West'},query:{},body:{},...req};await routes[key].at(-1)(request,res,error=>{out.error=error;});return {...out,audit:request.audit};};
 const exported=await call('POST /api/salary/bank/export',{body:{site:'Majri OC',month:'2026-11',scheme:'HPC',kind:'main',calcNo:'SC-0001'}});
 assert.deepEqual(seen[0],{site:'Majri OC',month:'2026-11',scheme:'HPC',kind:'main',calcNo:'SC-0001',user:{login:'finance.wcl',name:'Finance West',administrator:false}});
 assert.deepEqual([exported.status,exported.body.file.fileNo,exported.audit.module,exported.audit.action,exported.audit.details.total],[201,'BF-0001','Salary bank file','Export a salary bank file',100]);
 const named=await call('PUT /api/salary/finance',{session:{login:'mis.admin',name:'Admin'},body:{list:[{scope:'*',login:'cfo'}]}});
 assert.deepEqual([seen[1].user.administrator,named.body.saved,named.audit.action],[true,1,'Name the Finance logins for salary bank files']);
 assert.deepEqual(await call('POST /api/salary/bank/download',{body:{fileNo:'BF-0001'}}),{status:403,body:{error:'A bank file is exported only by a Finance login of this location.'},audit:undefined});
 const ledgerRoutes={};
 registerSalaryApproval({get:(path,...steps)=>{ledgerRoutes[path]=steps;},post:()=>{}},{requireSession,approval:{}});
 assert.equal(ledgerRoutes['/api/salary/ledger'][0],requireSession);
 const server=source('server.mjs'),page=source('src/salary-processing.jsx'),bankPage=source('src/salary-bank.jsx');
 assert.ok(server.includes('const salary=createSalary({pool,roster:finalRoster,hrDetails:()=>hrEmployeeSync.salaryDetails(),approvers:()=>attendanceApproval.approvers(),finance:()=>salaryBank.financeList(),notices:salaryNotices,hrLoans:salaryHrLoans,hrIncrements:salaryHrIncrements,hrHeadcount:salaryHrHeadcount,payLists,hrBanks:hrEmployeeSync.configured()?()=>hrEmployeeSync.approvedBanks():null});'));
 assert.ok(server.includes('const salaryBank=createSalaryBank({pool,salary,approvers:()=>attendanceApproval.approvers(),loginNames:()=>attendanceApproval.loginNames(),waitingFixes:place=>finalRoster.waitingCount(place)});'));
 assert.ok(server.includes('registerSalaryBank(app,{bank:salaryBank,requireSession});'));
 assert.ok(server.includes('deliverOtp:request=>approvalOtpDelivery.send(request),bank:salaryBank,notices:salaryNotices,hrLoans:salaryHrLoans});'),'the approval writes the bank lines');
 for(const tab of ["['ledger','Hold salary ledger']","['bank','Bank file']","['released','Released hold salaries']"])assert.ok(page.includes(tab),tab);
 assert.match(page,/const FINANCE_TABS=\['bank','released'\];/,'a login that is only Finance gets the two bank file tabs');
 assert.match(page,/<HoldLedger /);
 assert.equal(page.split('<BankFile ').length,3,'the bank file and the released hold salaries');
 assert.match(bankPage,/Export to Excel/);
 assert.match(bankPage,/Release \(OTP\): send the OTP to the Director/);
});

// I6 (owner's controller, 6 Dec 2026: warn, do not refuse): the fixes waiting for the re-run are counted on the approval
// screen and the bank-file screen; nothing is blocked.
test('I6: the review and the bank file say how many fixes wait for the re-run, and that they are not in this pay; nothing is refused',async t=>{
 const {db,approval,bank,state,who,at,approved}=await fixture();
 t.after(()=>db.close());
 const {waitingFixesNote,waitingHeading}=await import('../shared/salary-rerun.mjs');
 assert.equal(waitingFixesNote(3),'3 fixes at this site wait for the re-run of the month\'s salary. They are NOT in this pay. Mohit / Manish Chadda re-run the month with an OTP before the bank file.');
 assert.equal(waitingFixesNote(1),'1 fix at this site waits for the re-run of the month\'s salary. It is NOT in this pay. Mohit / Manish Chadda re-run the month with an OTP before the bank file.');
 assert.equal(waitingFixesNote(0),'');
 assert.equal(waitingFixesNote(2,true),'2 fixes at this site were not re-run before the bank file. They are NOT in this pay.');
 assert.deepEqual([waitingHeading(2,false),waitingHeading(2,true)],['Waiting for re-run (2)','Not re-run before the bank file (2)']);
 state.waitingFixes=3;
 const {calcNo}=await approved();
 const review=await approval.review({...at,user:who.d1});
 assert.deepEqual([review.waitingFixes,review.waitingPaid],[3,false]);
 const file=await bank.bankFile({...at,kind:'main',user:who.finance});
 assert.deepEqual([file.waitingFixes,file.waitingPaid,file.can.export],[3,false,true],'the export is not blocked');
 await bank.exportFile({...at,kind:'main',calcNo,user:who.finance});
 const after=await bank.bankFile({...at,kind:'main',user:who.finance});
 assert.deepEqual([after.waitingFixes,after.waitingPaid],[3,true],'after the bank file the fixes can no longer reach this pay');
 assert.equal((await approval.review({...at,user:who.d1})).waitingPaid,true);
 state.waitingFixes=0;
 assert.equal((await bank.bankFile({...at,kind:'main',user:who.finance})).waitingFixes,0);
 const source=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
 for(const page of ['src/salary-approval.jsx','src/salary-bank.jsx'])assert.ok(source(page).includes('<p className="cr-refused" role="status">{waitingFixesNote(data.waitingFixes,data.waitingPaid)}</p>'),page);
 assert.ok(source('src/final-roster.jsx').includes('waitingHeading((roster.waiting||[]).length,roster.waitingPaid)'));
});
