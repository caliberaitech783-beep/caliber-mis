// HR Pulse's loans and salary advances in Salary Processing (owner, 1 Dec 2026: "add loan deduction to Pulse-II salary
// processing"): the dues come from HR Pulse and fill Salary advance / Loan advance (read only for those people), the full due
// every month, and HR Pulse counts it recovered when the Director approves (a held salary when released; reopening takes it back).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {duesByNumber,withHrLoans,recoveryLines,typedAdvanceRefusal} from '../shared/salary-hr-loans.mjs';
import {createSalary} from '../server/routes/salary.mjs';
import {createSalaryApproval} from '../server/routes/salary-approval.mjs';
import {createSalaryHrLoans} from '../server/routes/salary-hr-loans.mjs';

const L1='60000000-0000-4000-8000-000000000001',L2='60000000-0000-4000-8000-000000000002',L3='60000000-0000-4000-8000-000000000003';
const DUES={month:'2026-11',people:[
 {number:'8812',lines:[{loanId:L1,type:'Salary Advance',amount:2777.78},{loanId:L2,type:'Loan',amount:3000}]},
 {number:'2602',lines:[{loanId:L3,type:'Loan',amount:5000}]},
 {number:'CMPL0099',lines:[{loanId:'x',type:'Loan',amount:0.4}]}]};

test('the dues by number, each loan rounded to whole rupees; they take the place of the typed boxes',()=>{
 const dues=duesByNumber(DUES);
 assert.deepEqual([...dues.keys()],['8812','2602']);
 assert.deepEqual(dues.get('8812'),{salaryAdvance:2778,loanAdvance:3000,lines:[{loanId:L1,type:'Salary Advance',purpose:'',amount:2778},{loanId:L2,type:'Loan',purpose:'',amount:3000}]});
 const adjust=withHrLoans({otherIncome:500,salaryAdvance:1000,remark:'Arrears'},dues.get('8812'));
 assert.deepEqual([adjust.otherIncome,adjust.salaryAdvance,adjust.loanAdvance,adjust.typedAdvance,adjust.hrLoans.length],[500,2778,3000,1000,2]);
 assert.deepEqual(withHrLoans({salaryAdvance:1000},undefined),{salaryAdvance:1000});
 const lines=[{number:'8812',hrLoans:dues.get('8812').lines},{number:'2602',hrLoans:dues.get('2602').lines},{number:'3301'}];
 assert.deepEqual(recoveryLines(lines,{skip:new Set(['2602'])}),[{number:'8812',loanId:L1,amount:2778},{number:'8812',loanId:L2,amount:3000}]);
 assert.match(typedAdvanceRefusal({salaryAdvance:500},dues.get('8812'),'Ramesh Yadav'),/Ramesh Yadav has a loan in HR Pulse › Loan and Advances: this month's salary advance ₹2,778 and loan advance ₹3,000 come from there/);
 assert.equal(typedAdvanceRefusal({otherDeduction:500},dues.get('8812'),'R'),'');
 assert.equal(typedAdvanceRefusal({salaryAdvance:500},undefined,'R'),'');
});

const APPROVERS=[{level:2,scope:'Majri OC',login:'office.hr'},{level:3,scope:'WCL',login:'rhr.wcl'},{level:4,scope:'*',login:'director.one'}];
const PEOPLE=[{number:'8812',name:'Ramesh Yadav',designation:'Dumper Operator'},{number:'2602',name:'Anita Wankhede',designation:'Store keeper'},{number:'3301',name:'Prakash Rao',designation:'Supervisor'}];
const MASTER=[{employeeId:'CMPL8812',scheme:'FIX',skill:'C',fixedSalary:42270,ptState:'Maharashtra',bankName:'SBI',accountNo:'38200114567',ifsc:'SBIN0010455'},
 {employeeId:'CMPL2602',scheme:'FIX',skill:'B',fixedSalary:28000,ptState:'Maharashtra',bankName:'Axis Bank',accountNo:'921010045518812',ifsc:'UTIB0001720'},
 {employeeId:'CMPL3301',scheme:'FIX',skill:'D',fixedSalary:60000,ptState:'Maharashtra',bankName:'ICICI Bank',accountNo:'012301508877',ifsc:'ICIC0000123'}];
async function fixture(){
 const db=new PGlite();
 const query=(sql,params)=>!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);
 const pool={query,connect:async()=>({query,release(){}})};
 const clock={now:Date.parse('2026-12-02T06:00:00Z')},otps=[],sent=[],hr={down:false,refuse:0};
 const people=PEOPLE.map(p=>({employeeId:'CMPL'+p.number,number:p.number,name:p.name,designation:p.designation,category:'staff',payableDays:30,otDays:0,phWorkedDays:0}));
 const roster={monthLocked:async()=>'locked',siteRoster:async({site,month})=>({site,month,locked:true,lockedAt:'2026-12-01T10:00:00.000Z',salary:people})};
 const connection={configured:()=>true,
  loanDues:async month=>{if(hr.down)throw new Error('HR Pulse did not answer.');return {...DUES,month};},
  sendLoanRecoveries:async body=>{if(hr.refuse>0){hr.refuse--;throw new Error('HR Pulse did not answer.');}sent.push(body);return {recorded:body.lines?.length||0};}};
 const hrLoans=createSalaryHrLoans({pool,hr:connection,now:()=>clock.now,cacheMs:0});
 const approvers=async()=>APPROVERS;
 const readIndex=async()=>({byNumber:new Map(PEOPLE.map(p=>[p.number,[{...p,master:'Employee master',listed:true,siteKeys:['majri ob']}]]))});
 const salary=createSalary({pool,roster,approvers,now:()=>clock.now,readIndex,hrLoans});
 const approval=createSalaryApproval({pool,salary,roster,approvers,now:()=>clock.now,hrLoans,deliverOtp:async({logins,message,otp})=>{otps.push({logins,message,otp});return {sentTo:logins,channels:['telegram'],failures:[]};}});
 const user=(login,name)=>({login,name,administrator:false});
 const who={office:user('office.hr','Office HR'),rhr:user('rhr.wcl','RHR West'),d1:user('director.one','Director One')};
 await salary.masterSave({site:'Majri OC',lines:MASTER,user:who.office});
 return {db,salary,approval,hrLoans,hr,sent,otps,who,clock,at:{site:'Majri OC',month:'2026-11',scheme:'FIX'}};
}
const refused=(promise,status,pattern)=>assert.rejects(promise,error=>{assert.equal(error.status,status,error.message);if(pattern)assert.match(error.message,pattern);return true;});

test('the sheet deducts HR Pulse\'s dues; the boxes cannot be typed for those people; approval tells HR Pulse what passed, reopening takes it back',async t=>{
 const {db,salary,approval,hrLoans,hr,sent,otps,who,clock,at}=await fixture();
 t.after(()=>db.close());
 // Step 2: the two boxes of a person with an HR Pulse loan are not typed here; other people and other amounts are.
 await refused(salary.adjustmentSave({site:at.site,month:at.month,number:'8812',body:{salaryAdvance:1000,remark:'Advance given'},user:who.office}),409,/Ramesh Yadav has a loan in HR Pulse/);
 await salary.adjustmentSave({site:at.site,month:at.month,number:'8812',body:{otherDeduction:250,remark:'Canteen dues'},user:who.office});
 await salary.adjustmentSave({site:at.site,month:at.month,number:'3301',body:{salaryAdvance:1500,remark:'Advance given'},user:who.office});
 const step2=await salary.adjustments({site:at.site,month:at.month,user:who.office});
 assert.deepEqual(step2.hrLoans,{connected:true,problem:'',people:{'2602':{salaryAdvance:0,loanAdvance:5000},'8812':{salaryAdvance:2778,loanAdvance:3000}}});
 // The sheet: HR Pulse's dues in the two columns, the typed advance of a person without a loan as typed.
 const sheet=await salary.calculate({...at,user:who.office});
 const line=number=>sheet.lines.find(l=>l.number===number);
 assert.deepEqual([line('8812').salaryAdvance,line('8812').loanAdvance,line('8812').otherDeduction,line('8812').hrLoans.length],[2778,3000,250,2]);
 assert.deepEqual([line('2602').loanAdvance,line('3301').salaryAdvance,'hrLoans' in line('3301')],[5000,1500,false]);
 assert.deepEqual(sheet.hrLoans,{connected:true,problem:'',people:2});
 // HR Pulse not answering: the sheet is not saved without its loans.
 hr.down=true;
 assert.match((await salary.calculate({...at,user:who.office})).hrLoans.problem,/could not be read/);
 await refused(salary.save({...at,payDate:'2026-12-02',user:who.office}),503,/could not be read[^]*Save again in a minute/);
 hr.down=false;
 const {calcNo}=await salary.save({...at,payDate:'2026-12-02',user:who.office});
 // RHR holds Anita's salary; the Director approves: only Ramesh's loans are told to HR Pulse.
 await approval.hold({...at,calcNo,number:'2602',remark:'Attendance query',user:who.rhr});
 await approval.pass({...at,calcNo,user:who.rhr});
 assert.equal(sent.length,0,'nothing is told before the approval');
 hr.refuse=1;
 await approval.approve({...at,calcNo,user:who.d1});
 await hrLoans.sendDue();
 assert.equal(sent.length,0,'HR Pulse down: the line waits');
 assert.equal(await hrLoans.waiting(),1);
 await hrLoans.sendDue();
 assert.deepEqual(sent.map(s=>[s.action,s.calcNo,s.site,s.month,s.lines]),[['record',calcNo,'Majri OC','2026-11',[{number:'8812',loanId:L1,amount:2778},{number:'8812',loanId:L2,amount:3000}]]]);
 assert.equal(await hrLoans.waiting(),0);
 // Opening the approved sheet again with a Director's OTP takes it back in HR Pulse.
 clock.now+=120000;
 const reopen=await approval.requestOtp({...at,calcNo,purpose:'reopen',reason:'One advance was entered twice',user:who.office});
 clock.now+=60000;
 await approval.verifyOtp({id:reopen.id,otp:otps.at(-1).otp,user:who.office});
 await hrLoans.sendDue();
 assert.deepEqual([sent.at(-1).action,sent.at(-1).run,sent.at(-1).lines],['withdraw',sent[0].run,[]]);
 // Approved again: told again (HR Pulse records it once more after the withdraw).
 await approval.approve({...at,calcNo,user:who.d1});
 await hrLoans.sendDue();
 assert.deepEqual([sent.length,sent.at(-1).action,sent.at(-1).lines.length],[3,'record',2]);
});

test('wired in the server: the queue starts once HR\'s connection exists, and both salary routes get it',()=>{
 const server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 assert.ok(server.includes("import {createSalaryHrLoans} from './server/routes/salary-hr-loans.mjs';"));
 assert.ok(server.indexOf('salaryHrLoans.start();')>server.indexOf('const hrEmployeeSync=createHrEmployeeSync({pool});'));
 assert.ok(server.includes('notices:salaryNotices,hrLoans:salaryHrLoans});'));
 const sync=readFileSync(new URL('../server/services/hr-employee-sync.mjs',import.meta.url),'utf8');
 assert.ok(sync.includes("loanDues:month=>read('loan-dues?'+new URLSearchParams({month}))"));
 assert.ok(sync.includes("'/api/integrations/mis/loan-recoveries'"));
});
