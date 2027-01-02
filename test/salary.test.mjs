// Salary processing, payroll steps 5 to 8 (owner, 28 Nov 2026), from his salary sheet prototype "Step - 8 Pay Roll.html":
//   - the figures of the prototype's own formulas are the target (test/fixtures/salary-prototype-figures.json holds them for its
//     16 sample employees in October 2026, November 2026 and February 2027);
//   - salary above the HPC daily rate: Basic on the HPC rate for the payable days up to 26, the rest Other allowance;
//   - salary is worked out only from the Final Attendance Roster and saved only once that roster is locked;
//   - salary is for the site's Office HR, RHR and Directors, not for everyone who makes cards;
//   - PF and TDS reports are laid out as the statutory returns need them.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {schemeReadiness,salaryLine,salaryTotals,hpcRate,financialYear,newRegimeTax,professionalTax,checkMasterLine,quickMasterLine,pickChanges,sitePtState,checkRule,builtMaster,hrMess,designationKey,salaryHeads,arrearsFor,arrearMonth,monthsBetween,readMasterSheet,readBankSheet,masterProblem,bankProblem,checkAdjustment,pfLine,pfSummary,ecrText,tdsLine,calcNumber,monthDaysOf} from '../shared/salary-calc.mjs';
import {createSalary,registerSalary,SALARY_SCHEMA} from '../server/routes/salary.mjs';
import express from 'express';
import {enforceContentDeletionPolicy} from '../server/rules/content-deletion-policy.mjs';
import {misPageAllowed,misRequestAllowed} from '../shared/mis-application-access.mjs';
// Shift OT is always paid (shared/ot-switch.mjs, test/ot-pay-hard-rule.test.mjs).

test('sitewise other income bulk import validates first and permanent deletion preserves advances',async t=>{
 const {db,salary,office}=await fixture();
 t.after(()=>db.close());
 const scope={site:'Majri OC',month:'2026-11',date:'2026-12-03',user:office};
 await salary.masterSave({site:scope.site,user:office,lines:MASTER});
 const lines=[{employeeId:'CMPL8812',otherIncome:1200,otherDeduction:100,remark:'November arrears'},{employeeId:'CMPL7002',otherIncome:500,remark:'Wrong location'}];
 const preview=await salary.bulkOtherAdjustments({...scope,lines});
 assert.deepEqual([preview.ready,preview.problems,preview.lines[1].problem],[1,1,'Employee is not active at Majri OC.']);
 await refused(salary.bulkOtherAdjustments({...scope,lines,apply:true}),400,/Nothing was saved/);
 assert.equal((await salary.adjustments(scope)).entries.length,0);
 await salary.adjustmentSave({site:scope.site,month:scope.month,number:'8812',body:{loanAdvance:750,remark:'Loan instalment'},user:office});
 const applied=await salary.bulkOtherAdjustments({...scope,lines:[lines[0]],apply:true});
 assert.equal(applied.saved,1);
 assert.deepEqual((await salary.adjustments(scope)).entries.map(row=>[row.otherIncome,row.otherDeduction,row.loanAdvance]),[[1200,100,750]]);
 await refused(salary.deleteSiteOtherAdjustments({...scope,confirmation:'DELETE'}),400,/Type DELETE OTHER INCOME DEDUCTIONS/);
 const removed=await salary.deleteSiteOtherAdjustments({...scope,confirmation:'DELETE OTHER INCOME DEDUCTIONS'});
 assert.deepEqual([removed.current,removed.preservedAdvances],[1,1]);
 assert.deepEqual((await salary.adjustments(scope)).entries.map(row=>[row.otherIncome,row.otherDeduction,row.loanAdvance]),[[0,0,750]]);
});

const source=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const PROTOTYPE=JSON.parse(source('test/fixtures/salary-prototype-figures.json'));
const MONTH={'October 2026':'2026-10','November 2026':'2026-11','February 2027':'2027-02'};
const hpc=(skill,more={})=>({scheme:'HPC',skill,fixedSalary:0,ptState:'Maharashtra',messUnit:'none',messAmount:0,pfApplicable:true,...more});
const fixed=(skill,fixedSalary,more={})=>({scheme:'FIX',skill,fixedSalary,ptState:'Maharashtra',messUnit:'none',messAmount:0,pfApplicable:true,...more});

test('every figure of the owner\'s salary sheet prototype is reproduced: 16 employees in three months',()=>{
 // Owner, 30 Nov 2026: a fixed salary's per-day salary is no longer rounded ("keep the actual"); only the month is.
 // HPC lines are the prototype's figures as they were; a Non-HPC line differs from it only by that rounding.
 let lines=0,fixedLines=0;
 for(const [label,rows] of Object.entries(PROTOTYPE))for(const r of rows){
  const line=salaryLine({month:MONTH[label],master:{scheme:r.t,skill:r.skill,fixedSalary:r.sal,ptState:r.pt,messUnit:r.mu,messAmount:r.ma,pfApplicable:true},
   roster:{payableDays:r.paid,otDays:r.ot,phWorkedDays:r.ph},adjust:{otherIncome:r.oi,otherDeduction:r.od,salaryAdvance:r.sa,loanAdvance:r.la}});
  if(r.t==='FIX'){
   const exact=r.sal/monthDaysOf(MONTH[label]);
   assert.deepEqual([line.perDay,line.earning,line.exGratia],[Math.round(exact*100)/100,Math.round(exact*line.payableDays),Math.round(exact*(r.ot+r.ph))],`${label} ${r.id}: exact per day, rounded once`);
   assert.ok(Math.abs(line.earning-r.earn)<=Math.ceil(r.paid/2),`${label} ${r.id}: only the per-day rounding differs from the prototype`);
   assert.deepEqual([line.net,line.toPay],[line.gross-line.deductions,line.net+line.exGratia]);
   fixedLines++;
  }else{
   // Owner, 4 Dec 2026: the mess is kept to the paisa (the prototype rounded ₹102.50 × 25 = ₹2,562.50 to ₹2,563).
   const mess=r.mu==='day'?Math.round(r.ma*r.paidUsed*100)/100:r.mess,diff=mess-r.mess;
   assert.deepEqual([line.perDay,line.earning,line.basic,line.gross,line.epf,line.pt,line.mess,line.tds,line.deductions,line.net,line.exGratia,line.toPay],
   [r.perDay,r.earn,r.basic,r.gross,r.epf,r.pt_,mess,r.tds,r.ded+diff,r.net-diff,r.exg,r.total-diff],`${label} ${r.id}`);
  }
  lines++;
 }
 assert.deepEqual([lines,fixedLines>0],[48,true]);
});

test('HPC: wage rate × payable days; Basic on up to 26 days, the rest is Other allowance',()=>{
 assert.deepEqual(['A','B','C','D'].map(s=>hpcRate(s,'2026-11')),[1341,1375,1409,1443]);
 assert.deepEqual([monthDaysOf('2026-11'),monthDaysOf('2027-02')],[30,28]);
 const line=salaryLine({month:'2026-11',master:hpc('C'),roster:{payableDays:28,otDays:2,phWorkedDays:1}});
 assert.deepEqual([line.perDay,line.earning,line.basicDays,line.basic,line.otherAllowance,line.gross],[1409,39452,26,36634,2818,39452]);
 assert.deepEqual([line.exGratia,line.toPay-line.net],[4227,4227],'ex-gratia = (2 OT days + 1 public holiday worked) × rate, paid over the net');
 const half=salaryLine({month:'2026-11',master:hpc('A'),roster:{payableDays:17.5}});
 assert.deepEqual([half.earning,half.basicDays,half.basic,half.otherAllowance,half.epf],[23468,17.5,23468,0,2816],'a half day is half a day of wage; EPF is 12% while Basic is up to ₹25,000');
 assert.equal(salaryLine({month:'2026-11',master:hpc('C'),roster:{payableDays:40}}).payableDays,30,'never more than the days of the month');
 const none=salaryLine({month:'2026-11',master:hpc('C',{messUnit:'month',messAmount:500}),roster:{payableDays:0}});
 assert.deepEqual([none.gross,none.deductions,none.net],[0,0,0],'nobody goes negative on a month with no payable day');
});

test('Site Staff (SITE, HR Pulse SITE_STAFF): its own scheme, fixed salary with no public holiday paid, worked or not',()=>{
 const master={scheme:'FIX',skill:'',fixedSalary:31000,ptState:'None',messUnit:'none',messAmount:0,pfApplicable:true};
 // 26 payable days: 23 P + 1 PH-W + 2 PH-P (holiday paid for being present around it).
 const roster={payableDays:26,phPaid:2,phWorkedDays:1,otDays:0};
 const non=salaryLine({month:'2026-12',master,roster,otPaid:false});
 const site=salaryLine({month:'2026-12',master:{...master,scheme:'SITE'},roster,otPaid:false});
 assert.deepEqual([non.payableDays,non.earning,non.exGratia,non.phDays,non.phWorkedDays,non.phPaidDays,non.totalDays],[24,24000,3000,3,1,2,27],'Non-HPC: the 2 PH-P out of the salary, ex-gratia = 1 PH worked + 2 PH-P: 24 + 3 = 27');
 assert.deepEqual([site.scheme,site.payableDays,site.earning,site.exGratia,site.phDays,site.phWorkedDays,site.phNotPaid,site.totalDays],['SITE',24,24000,0,0,0,2,24],'Site Staff: PH-P out of payable days, no ex-gratia');
 assert.equal(non.phNotPaid,undefined);
 const read=checkMasterLine({employeeId:'CMPL1',scheme:'SITE_STAFF',fixedSalary:'31000',ptState:'None',messUnit:'none'});
 assert.equal(read.error,undefined);assert.equal(JSON.stringify(read).includes('"scheme":"SITE"'),true,'SITE_STAFF in the master sheet is Site Staff');
 assert.equal(salaryTotals([non,site]).siteStaff,1);
});

test('HPC: the PH days are in the working days and a PH worked is a day apart (owner, 4 Dec 2026)',()=>{
 const hpc=salaryLine({month:'2026-12',master:{scheme:'HPC',skill:'C',fixedSalary:0,ptState:'None',messUnit:'none',messAmount:0,pfApplicable:true},roster:{payableDays:26,phPaid:0,phWorkedDays:1,otDays:0},otPaid:false});
 assert.deepEqual([hpc.payableDays,hpc.phDays,hpc.phWorkedDays,hpc.totalDays,hpc.exGratia],[26,1,1,27,hpc.rate],'26 working days with the PH, 1 PH worked as ex-gratia: 27');
});

test('HR Pulse SITE_STAFF (FIX with phPaid false) builds a Site Staff line; plain FIX stays Non-HPC',()=>{
 assert.deepEqual([builtMaster({hr:{scheme:'FIX',fixedSalary:30000,phPaid:false,salaryScheme:'SITE_STAFF'}}).scheme,builtMaster({hr:{scheme:'FIX',fixedSalary:30000}}).scheme],['SITE','FIX']);
 assert.equal(builtMaster({hr:{scheme:'FIX',fixedSalary:30000,phPaid:false},rule:{scheme:'FIX',fixedSalary:20000}}).fixedSalary,30000);
 const manual={origin:'manual',scheme:'FIX',skill:'',fixedSalary:25000};
 assert.equal(builtMaster({hr:{scheme:'FIX',phPaid:false},existing:manual}).scheme,'SITE','a line HR entered moves to Site Staff when HR Pulse says SITE_STAFF');
 assert.equal(builtMaster({hr:{scheme:'FIX'},existing:{...manual,scheme:'SITE'}}).scheme,'FIX','and back to Non-HPC');
 assert.equal(builtMaster({hr:{scheme:'FIX',phPaid:false},existing:{...manual,scheme:'HPC',skill:'C'}}).scheme,'HPC','an HPC line HR entered is left alone');
});

test('a salary above the HPC daily rate: the LPC rule too, whole days of earned ÷ rate, at most 26',()=>{
 // Owner's note, 7 Dec 2026: earned ÷ wage rate, whatever the salary a day (before it, the payable days were the Basic days).
 const above=salaryLine({month:'2026-11',master:fixed('C',50000),roster:{payableDays:20}});
 assert.deepEqual([above.perDay,above.earning,above.unitDays,above.basicDays,above.basic,above.otherAllowance],[1666.67,33333,23.66,23,32407,926],'33,333 ÷ 1,409 = 23.66 → 23 days');
 assert.equal(above.otherAllowance,33333-1409*23);
 const full=salaryLine({month:'2026-11',master:fixed('C',50000),roster:{payableDays:30}});
 assert.deepEqual([full.basicDays,full.basic,full.otherAllowance],[26,36634,50000-36634],'a full month earns exactly the fixed salary');
 // Below the HPC daily rate the prototype's unit days stay: whole days of earning ÷ HPC rate, up to 26.
 const below=salaryLine({month:'2026-11',master:fixed('B',28000),roster:{payableDays:30}});
 assert.deepEqual([below.perDay,below.earning,below.unitDays,below.basicDays,below.basic,below.otherAllowance],[933.33,28000,20.36,20,27500,500]);
});

test('deductions: EPF, PT by state, mess, TDS year to date, and what was entered',()=>{
 assert.equal(salaryLine({month:'2026-11',master:hpc('C',{pfApplicable:false}),roster:{payableDays:26}}).epf,0);
 assert.equal(salaryLine({month:'2026-11',master:hpc('C'),roster:{payableDays:26}}).epf,3000,'Basic above ₹25,000 → ₹3,000');
 assert.deepEqual([professionalTax('Madhya Pradesh',18000,'2026-11'),professionalTax('Madhya Pradesh',20000,'2026-11'),professionalTax('Madhya Pradesh',30000,'2026-11'),professionalTax('Madhya Pradesh',40000,'2026-11')],[0,125,167,208]);
 assert.deepEqual([professionalTax('Maharashtra',7000,'2026-11'),professionalTax('Maharashtra',9000,'2026-11'),professionalTax('Maharashtra',30000,'2026-11'),professionalTax('Maharashtra',30000,'2027-02'),professionalTax('None',90000,'2026-11')],[0,175,200,300,0]);
 const mess=salaryLine({month:'2026-11',master:hpc('C',{messUnit:'day',messAmount:150}),roster:{payableDays:28}});
 assert.equal(mess.mess,4200);
 // Owner, 4 Dec 2026: "my mess amount is 102.50 ... dont make it roundup to 103": the mess is kept to the paisa.
 const paisa=salaryLine({month:'2026-11',master:hpc('C',{messUnit:'day',messAmount:102.5}),roster:{payableDays:1}}),paisa27=salaryLine({month:'2026-11',master:hpc('C',{messUnit:'day',messAmount:102.5}),roster:{payableDays:27}});
 assert.deepEqual([paisa.mess,paisa27.mess,paisa27.net],[102.5,2767.5,Math.round((paisa27.gross-paisa27.deductions)*100)/100]);
 // Owner, 4 Dec 2026, with his 7 / 8 (PH) / 9 Nov table: "if any user works on PH day, his mess should be deducted".
 // [roster of the three days, total days (his SAL), mess days]: a PH worked takes mess once, a PH not worked none.
 const daily=hpc('C',{messUnit:'day',messAmount:205});
 for(const [label,roster,sal,food] of [
  ['Y PH Y',{payableDays:3,phPaid:1},3,2],['Y PH N',{payableDays:2,phPaid:1},2,1],['N PH Y',{payableDays:2,phPaid:1},2,1],
  ['N Y Y',{payableDays:2,phWorkedDays:1},3,2],['N Y N',{payableDays:1,phWorkedDays:1},2,1],['Y Y Y',{payableDays:3,phWorkedDays:1},4,3],
  ['N PH N',{payableDays:0},0,0]]){
  const line=salaryLine({month:'2026-11',master:daily,roster,otPaid:false});
  assert.deepEqual([line.totalDays,line.mess],[sal,205*food],label);
 }
 const site=salaryLine({month:'2026-11',master:{...daily,scheme:'SITE'},roster:{payableDays:3,phPaid:1}});
 assert.deepEqual([site.payableDays,site.mess,site.messDays],[2,410,undefined],'Site Staff: the PH is already out of the payable days');
 assert.equal(salaryLine({month:'2026-11',master:hpc('C',{messUnit:'month',messAmount:500}),roster:{payableDays:1,phPaid:1}}).mess,0,'only a PH not worked: no food, no month mess');
 const entered=salaryLine({month:'2026-11',master:hpc('C'),roster:{payableDays:28},adjust:{otherIncome:1000,otherDeduction:500,salaryAdvance:2000,loanAdvance:5000}});
 assert.deepEqual([entered.gross,entered.deductions,entered.net],[40452,3000+200+500+2000+5000,40452-10700]);
 // TDS: nil up to ₹12 lakh of income; above it the year's tax is spread over the months left.
 assert.deepEqual([newRegimeTax(1200000),newRegimeTax(1275000-75000),newRegimeTax(1845000)],[0,0,175760]);
 assert.deepEqual(financialYear('2026-11'),{from:'2026-04',to:'2027-03',label:'2026-27',before:7,after:4});
 assert.deepEqual([financialYear('2027-03').before,financialYear('2027-04').before,financialYear('2027-04').label],[11,0,'2027-28']);
 const expected=salaryLine({month:'2026-11',master:fixed('D',160000),roster:{payableDays:30}});
 assert.equal(expected.tds,14647,'with no saved month, earlier months are taken at the fixed salary, as the prototype does');
 // Saved months replace the assumption: less paid and no TDS so far → the balance is spread over the months left.
 const actual=salaryLine({month:'2026-11',master:fixed('D',160000),roster:{payableDays:30},prior:{months:7,paid:7*100000,tds:0}});
 assert.equal(actual.tax.annualIncome,7*100000+160000+4*160000);
 assert.equal(actual.tds,Math.round(newRegimeTax(actual.tax.annualIncome-75000)/5));
 assert.deepEqual([actual.tax.deductedBefore,actual.tax.deductedToDate,actual.tax.monthsLeft],[0,actual.tds,4]);
});

test('a salary master line is checked; an Excel with one bad line saves nothing',()=>{
 const good={employeeId:'CMPL8812',scheme:'hpc',skill:'c',ptState:'mh',messUnit:'day',messAmount:'150',pfApplicable:'Y',pan:'abcde1234f',uan:'100091234567',bankName:'SBI',accountNo:"'38200114567",ifsc:'sbin0010455',aadhaar:'1234 5678 3381'};
 assert.deepEqual(checkMasterLine(good),{number:'8812',scheme:'HPC',skill:'C',fixedSalary:0,monthlyOtherIncome:0,ptState:'Maharashtra',messUnit:'day',messAmount:150,pfApplicable:true,pan:'ABCDE1234F',uan:'100091234567',bankName:'SBI',accountNo:'38200114567',ifsc:'SBIN0010455',aadhaarLast4:'3381'});
 assert.deepEqual(checkMasterLine({...good,scheme:'Non-HPC',skill:'',fixedSalary:'50,000'}).skill,'');
 assert.equal(checkMasterLine({...good,scheme:'Non-HPC',skill:'C',fixedSalary:'50,000'}).fixedSalary,50000);
 assert.equal(checkMasterLine({...good,scheme:'Non-HPC',skill:'C',fixedSalary:'50,000'}).skill,'','a Non-HPC line clears a stale skill');
 assert.equal(checkMasterLine({...good,pfApplicable:'No'}).pfApplicable,false);
 assert.match(checkMasterLine({...good,employeeId:''}).error,/Employee ID/);
 assert.match(checkMasterLine({...good,scheme:'Daily'}).error,/HPC or FIX/);
 assert.match(checkMasterLine({...good,skill:'E'}).error,/A, B, C or D/);
 assert.match(checkMasterLine({...good,scheme:'FIX'}).error,/fixed monthly salary/);
 assert.match(checkMasterLine({...good,ptState:'Goa'}).error,/PT state/);
 assert.match(checkMasterLine({...good,messAmount:''}).error,/mess amount/);
 assert.match(checkMasterLine({...good,pan:'ABC'}).error,/PAN/);
 assert.match(checkMasterLine({...good,uan:'123'}).error,/UAN/);
 assert.match(checkMasterLine({...good,ifsc:'SBIN'}).error,/IFSC/);
 assert.match(checkMasterLine({...good,accountNo:'12'}).error,/Account/);
 assert.deepEqual([masterProblem(null)!=='',masterProblem(checkMasterLine(good)),bankProblem(checkMasterLine(good)),bankProblem(checkMasterLine({...good,ifsc:''}))!==''],[true,'','',true]);
 const header=['Emp ID','Scheme','Skill','Fixed salary','PT state','Mess unit','Mess amount','PF','PAN','UAN','Bank','Account No.','IFSC'];
 const sheet=readMasterSheet([['CMLL salary master'],header,['CMPL8812','HPC','C','','Maharashtra','day',150,'Y','ABCDE1234F','100091234567','SBI','38200114567','SBIN0010455'],[],['CMPL2602','FIX','B',28000,'MP','none','','Y','','','','','']]);
 assert.deepEqual([sheet.lines.length,sheet.problems.length,sheet.lines[1].number,sheet.lines[1].ptState,sheet.lines[1].line],[2,0,'2602','Madhya Pradesh',5]);
 const bad=readMasterSheet([header,['CMPL8812','HPC','C'],['CMPL8812','HPC','D'],['CMPL1','Weekly','A']]);
 assert.deepEqual([bad.lines.length,bad.problems.map(p=>p.line)],[0,[3,4]],'a file with a problem line gives no lines');
 assert.throws(()=>readMasterSheet([['Name','City']]),/EMP ID, SCHEME and SKILL/);
 assert.deepEqual(checkAdjustment({otherIncome:'1,000',remark:'Arrears'}),{otherIncome:1000,otherDeduction:0,salaryAdvance:0,loanAdvance:0,remark:'Arrears'});
 assert.match(checkAdjustment({otherDeduction:500}).error,/remark/);
 assert.match(checkAdjustment({otherIncome:-5,remark:'x y z'}).error,/whole rupees/);
 assert.deepEqual(checkAdjustment({}),{otherIncome:0,otherDeduction:0,salaryAdvance:0,loanAdvance:0,remark:''});
});

test('bank-only Excel accepts the HR workbook layouts, joins by employee ID and refuses conflicting duplicates',()=>{
 const rows=[[],[],[1,'CMLL20748','','','BANTU BIYAR','UBIN0539171','391702010111784','45638361481','','UNION BANK OF INDIA'],
  [2,'CMPL16752','','','GUDDU YADAV','SBIN0003767','45714369610','110158644260','','STATE BANK OF INDIA'],
  ['', 'CMPL20759','UNION BANK OF INDIA','650302010006425','UBIN0565032'],
  ['', 'CMPL20748','UNION BANK OF INDIA','391702010111784','UBIN0539171']];
 const sheet=readBankSheet(rows);
 assert.deepEqual(sheet.goodLines.map(line=>[line.number,line.accountNo,line.ifsc,line.bankName]),[
  ['20748','391702010111784','UBIN0539171','UNION BANK OF INDIA'],
  ['16752','45714369610','SBIN0003767','STATE BANK OF INDIA'],
  ['20759','650302010006425','UBIN0565032','UNION BANK OF INDIA']]);
 assert.equal(sheet.problems.length,0,'an identical duplicate is one employee-wise update');
 const headed=readBankSheet([['Employee ID','Bank Name','Account Number','IFSC Code'],['CMPL42','Axis Bank',"'001234567890",'UTIB0000123']]);
 assert.deepEqual(headed.lines[0],{number:'42',bankName:'Axis Bank',accountNo:'001234567890',ifsc:'UTIB0000123',line:2,employeeId:'CMPL42'});
 const conflict=readBankSheet([['Employee ID','Bank','Account No.','IFSC'],['CMPL42','Axis Bank','001234567890','UTIB0000123'],['CMPL42','Axis Bank','999999999999','UTIB0000123']]);
 assert.deepEqual([conflict.lines.length,conflict.problems.length],[0,1]);
});

test('bank import changes only employee name and the three bank fields',async t=>{
 const {db,salary,office}=await fixture();t.after(()=>db.close());
 await salary.masterSave({site:'Majri OC',lines:MASTER,user:office});
 const before=(await db.query("SELECT * FROM mis_salary_master WHERE employee_number='8812'")).rows[0];
 assert.deepEqual(await salary.bankSave({site:'Majri OC',lines:[{employeeId:'CMPL8812',bankName:'Axis Bank',accountNo:'001234567890',ifsc:'UTIB0000123'}],user:office}),{site:'Majri OC',saved:1,changed:1,unchanged:0});
 const after=(await db.query("SELECT * FROM mis_salary_master WHERE employee_number='8812'")).rows[0];
 const allowed=new Set(['employee_name','bank_name','account_no','ifsc','bank_imported','updated_by','updated_name','updated_at']);
 for(const key of Object.keys(before))if(!allowed.has(key))assert.deepEqual(after[key],before[key],key);
 assert.deepEqual([after.bank_name,after.account_no,after.ifsc],['Axis Bank','001234567890','UTIB0000123']);
 assert.equal((await salary.calculate({site:'Majri OC',month:'2026-11',scheme:'HPC',user:office})).lines.find(line=>line.number==='8812').accountNo,'001234567890');
 const log=(await db.query("SELECT source,after->>'accountNo' AS account FROM mis_salary_master_log WHERE employee_number='8812' ORDER BY id DESC LIMIT 1")).rows[0];
 assert.deepEqual(log,{source:'bank import',account:'001234567890'});
});

test('imported bank details stay when HR Pulse holds other ones, and an earlier import is put back',async t=>{
 const hrBank={bankName:'HR Bank',accountNo:'111111111111',ifsc:'SBIN0000001'};
 let hrAnswer={people:[{number:'8812',scheme:'HPC',skill:'C',...hrBank},{number:'2602',scheme:'HPC',skill:'B',...hrBank}]};
 const {db,salary,clock,office}=await fixture({hrDetails:async()=>hrAnswer});t.after(()=>db.close());
 const master=async n=>(await salary.masterList({site:'Majri OC',user:office})).people.find(p=>p.number===n).master;
 assert.deepEqual([(await master('8812')).origin,(await master('8812')).accountNo],['hr','111111111111']);
 await salary.bankSave({site:'Majri OC',lines:[{employeeId:'CMPL8812',bankName:'Axis Bank',accountNo:'001234567890',ifsc:'UTIB0000123'}],user:office});
 const imported=['Axis Bank','001234567890','UTIB0000123'],held=async n=>{const m=await master(n);return [m.bankName,m.accountNo,m.ifsc];};
 // HR Pulse is read again and changes the rest of the line: the line follows, the imported bank stays.
 hrAnswer={people:[{number:'8812',scheme:'HPC',skill:'D',...hrBank},{number:'2602',scheme:'HPC',skill:'B',...hrBank}]};clock.now+=11*60_000;
 assert.deepEqual(await held('8812'),imported);
 assert.equal((await master('8812')).skill,'D');
 assert.equal((await salary.calculate({site:'Majri OC',month:'2026-11',scheme:'HPC',user:office})).lines.find(l=>l.number==='8812').accountNo,'001234567890');
 assert.deepEqual(await held('2602'),['HR Bank','111111111111','SBIN0000001'],'a line nothing was imported for follows HR Pulse');
 // An import saved before the mark existed, already replaced by HR Pulse's details.
 await db.query("UPDATE mis_salary_master SET bank_imported=FALSE,bank_name='HR Bank',account_no='111111111111',ifsc='SBIN0000001' WHERE employee_number='8812'");
 await db.exec(SALARY_SCHEMA);
 assert.deepEqual(await held('8812'),imported);
});

test('an account approved in HR Pulse with the RHR\'s OTP is the bank of the salary, over one imported or typed here',async t=>{
 const old={bankName:'HR Bank',accountNo:'111111111111',ifsc:'SBIN0000001'},fresh={bankName:'Canara Bank',accountNo:'705000044561',ifsc:'CNRB0000007'};
 let banks=[],down=false;
 const {db,salary,clock,office}=await fixture({hrDetails:async()=>({people:[{number:'8812',scheme:'HPC',skill:'C',...old},{number:'2602',scheme:'HPC',skill:'B',...old}]}),hrBanks:async()=>{if(down)throw new Error('down');return {banks};}});t.after(()=>db.close());
 const held=async n=>{const m=(await salary.masterList({site:'Majri OC',user:office})).people.find(p=>p.number===n).master;return [m.bankName,m.accountNo,m.ifsc];},imported={employeeId:'CMPL8812',bankName:'Axis Bank',accountNo:'001234567890',ifsc:'UTIB0000123'};
 await held('8812');await salary.bankSave({site:'Majri OC',lines:[imported],user:office});
 assert.deepEqual(await held('8812'),['Axis Bank','001234567890','UTIB0000123']);
 // Approved in HR Pulse: a minute later it is here, though the ordinary copy still holds the old bank.
 banks=[{number:'8812',...fresh,approvedAt:'2026-12-02T06:01:00.000Z'}];clock.now+=61_000;
 assert.deepEqual(await held('8812'),Object.values(fresh));assert.deepEqual(await held('2602'),Object.values(old),'nobody else moves');
 assert.equal((await salary.calculate({site:'Majri OC',month:'2026-11',scheme:'HPC',user:office})).lines.find(l=>l.number==='8812').accountNo,fresh.accountNo);
 clock.now+=11*60_000;assert.deepEqual(await held('8812'),Object.values(fresh),'the ordinary copy does not put the old one back');
 await db.exec(SALARY_SCHEMA);assert.deepEqual(await held('8812'),Object.values(fresh),'a start of the server does not put the import back');
 const log=(await db.query("SELECT source,by_name,before->>'accountNo' AS was FROM mis_salary_master_log WHERE employee_number='8812' AND source='hr approved bank'")).rows;
 assert.deepEqual(log,[{source:'hr approved bank',by_name:'Approved in HR Pulse (RHR OTP)',was:'001234567890'}],'written once');
 assert.deepEqual((await salary.approvedBankList()).banks.map(b=>[b.number,b.last4,Boolean(b.receivedAt)]),[['8812','4561',true]]);
 // Another account is no longer imported or typed over it here.
 await refused(salary.bankSave({site:'Majri OC',lines:[imported],user:office}),400,/problem/);
 const kept=await salary.masterSave({site:'Majri OC',lines:[{employeeId:'CMPL8812',scheme:'HPC',skill:'D',bankName:'Axis Bank',accountNo:'001234567890',ifsc:'UTIB0000123'}],user:office});
 assert.equal(kept.bankKept,1);assert.deepEqual(await held('8812'),Object.values(fresh));
 // HR Pulse not answering changes nothing; a new approval replaces it; no longer named there, the line may be imported again.
 down=true;clock.now+=61_000;assert.deepEqual(await held('8812'),Object.values(fresh));await refused(salary.approvedBankList(),503);
 down=false;banks=[{number:'8812',bankName:'Union Bank',accountNo:'304000033071',ifsc:'UBIN0530005',approvedAt:'2026-12-03T06:00:00.000Z'}];
 clock.now+=6_000;await salary.takeApprovedBanks({fresh:true});assert.equal((await salary.masterBanks(['8812'])).get('8812').accountNo,'304000033071','right before the Director approves it is asked afresh');
 banks=[];clock.now+=61_000;await held('8812');assert.deepEqual((await salary.approvedBankList()).banks,[]);
 assert.equal((await salary.bankSave({site:'Majri OC',lines:[imported],user:office})).changed,1);
});

test('an employee with no salary master line yet gets the approved account with the line itself',async t=>{
 const {db,salary,office}=await fixture({hrDetails:async()=>({people:[{number:'3301',scheme:'HPC',skill:'A',bankName:'HR Bank',accountNo:'111111111111',ifsc:'SBIN0000001'}]}),
  hrBanks:async()=>({banks:[{number:'3301',bankName:'Canara Bank',accountNo:'705000044561',ifsc:'CNRB0000007',approvedAt:'2026-12-02T05:00:00.000Z'}]})});t.after(()=>db.close());
 const {master}=(await salary.masterList({site:'Majri OC',user:office})).people.find(p=>p.number==='3301');
 assert.deepEqual([master.accountNo,master.ifsc],['705000044561','CNRB0000007']);
});

test('salary master by dropdown: scheme, category and PT state picked on the line; the rest of the line is kept',()=>{
 // A person with no master yet: the picks and the site's PT state make a whole line.
 const fresh={number:'19880',employeeId:'CMPL19880',name:'AAR MOHAMMAD',designation:'TIPPER DRIVER',master:null};
 assert.deepEqual(checkMasterLine(quickMasterLine(fresh,{scheme:'HPC',skill:'C'},'Maharashtra')),
  {number:'19880',scheme:'HPC',skill:'C',fixedSalary:0,monthlyOtherIncome:0,ptState:'Maharashtra',messUnit:'none',messAmount:0,pfApplicable:true,pan:'',uan:'',bankName:'',accountNo:'',ifsc:'',aadhaarLast4:''});
 assert.match(checkMasterLine(quickMasterLine(fresh,{scheme:'HPC'},'Maharashtra')).error,/A, B, C or D/,'a scheme alone is not enough');
 assert.match(checkMasterLine(quickMasterLine(fresh,{scheme:'FIX',skill:'B'},'Maharashtra')).error,/fixed monthly salary/);
 assert.equal(checkMasterLine(quickMasterLine(fresh,{scheme:'FIX',fixedSalary:'28000'},'Maharashtra')).fixedSalary,28000);
 assert.equal(checkMasterLine(quickMasterLine(fresh,{scheme:'FIX',skill:'B',fixedSalary:'28000'},'Maharashtra')).skill,'');
 // A person already on the master: changing the category keeps mess, PF, PAN, UAN and bank as saved.
 const saved={...fresh,master:{scheme:'HPC',skill:'A',fixedSalary:0,ptState:'Madhya Pradesh',messUnit:'day',messAmount:150,pfApplicable:false,pan:'ABCDE1234F',uan:'100091234567',bankName:'SBI',accountNo:'38200114567',ifsc:'SBIN0010455',aadhaarLast4:'3381'}};
 const line=checkMasterLine(quickMasterLine(saved,{skill:'D'},'Maharashtra'));
 assert.deepEqual([line.skill,line.ptState,line.messUnit,line.messAmount,line.pfApplicable,line.pan,line.accountNo,line.ifsc,line.aadhaarLast4],['D','Madhya Pradesh','day',150,false,'ABCDE1234F','38200114567','SBIN0010455',''],
  'the saved PT state stays; Aadhaar is sent blank so the saved last four digits stay');
 // Only real changes are saved.
 assert.deepEqual([pickChanges(saved,{skill:'A'}),pickChanges(saved,{skill:'D'}),pickChanges(fresh,{}),pickChanges(fresh,{scheme:'HPC'})],[false,true,false,true]);
 assert.deepEqual([sitePtState('MH'),sitePtState('MP'),sitePtState('UP'),sitePtState(undefined)],['Maharashtra','Madhya Pradesh','None','None']);
 // Owner, 6 Dec 2026: "MP default for NCL" (Jayant and Dudhichua are in Singrauli, MP; the region list marks NCL UP).
 assert.deepEqual([sitePtState('UP','NCL'),sitePtState('MH','WCL'),sitePtState('UP','XYZ')],['Madhya Pradesh','Maharashtra','None']);
 // A line the salary master built itself takes the site's PT state in place of the None it was given before; HR's own
 // line, a state HR Pulse sends and a state already saved stay.
 const builtNone={origin:'hr',scheme:'FIX',fixedSalary:30000,ptState:'None',messUnit:'none',messAmount:0};
 assert.equal(builtMaster({hr:{scheme:'FIX',fixedSalary:30000},existing:builtNone,ptState:'Madhya Pradesh'}).ptState,'Madhya Pradesh');
 assert.equal(builtMaster({hr:{scheme:'FIX',fixedSalary:30000},existing:{...builtNone,ptState:'Maharashtra'},ptState:'Madhya Pradesh'}).ptState,'Maharashtra');
 assert.equal(builtMaster({hr:{scheme:'FIX',fixedSalary:30000,ptState:'Maharashtra'},existing:builtNone,ptState:'Madhya Pradesh'}).ptState,'Maharashtra');
 assert.equal(builtMaster({hr:{scheme:'FIX',fixedSalary:30000},existing:{...builtNone,origin:'manual'},ptState:'Madhya Pradesh'}).ptState,'None');
 const page=source('src/salary-processing.jsx');
 assert.match(page,/aria-label=\{`Scheme of \$\{r\.name\}`\}/,'every line has a scheme dropdown');
 assert.match(page,/fixedScheme\(current\(r,'scheme'\)\)\?'—'/,'Non-HPC and Site Staff lines show skill as not applicable');
 assert.match(page,/form\.scheme===\'HPC\'&&<label>Skill category/,'the edit form asks Skill only for HPC');
 assert.match(page,/send\(lines,'edit'/,'the dropdown lines are saved by the same salary master save');
});

test('PF return lines and the salary TDS register',()=>{
 const line=salaryLine({month:'2026-11',master:hpc('C'),roster:{payableDays:28}}),small=salaryLine({month:'2026-11',master:hpc('A'),roster:{payableDays:10}});
 const pf=[pfLine(line,{uan:'100091234567',name:'Ramesh Yadav'}),pfLine(small,{uan:'100091379380',name:'Sanjay Kol'})];
 assert.deepEqual(pf[0],{uan:'100091234567',name:'Ramesh Yadav',grossWages:39452,epfWages:25000,epsWages:15000,edliWages:15000,employee:3000,eps:1250,employerDiff:1750,ncpDays:2,refund:0});
 assert.deepEqual([pf[1].epfWages,pf[1].epsWages,pf[1].employee,pf[1].eps,pf[1].employerDiff,pf[1].ncpDays],[13410,13410,1609,1117,492,20]);
 const summary=pfSummary(pf);
 assert.deepEqual([summary.members,summary.account1,summary.account10,summary.account2,summary.account21,summary.total],[2,3000+1750+1609+492,2367,500,142,6851+2367+500+142]);
 assert.equal(ecrText(pf),'100091234567#~#RAMESH YADAV#~#39452#~#25000#~#15000#~#15000#~#3000#~#1250#~#1750#~#2#~#0\r\n100091379380#~#SANJAY KOL#~#13410#~#13410#~#13410#~#13410#~#1609#~#1117#~#492#~#20#~#0');
 const high=salaryLine({month:'2026-11',master:fixed('D',160000),roster:{payableDays:30}}),tds=tdsLine(high,{pan:'ABCDE1234F',name:'Anil Shukla'});
 assert.deepEqual([tds.pan,tds.paid,tds.tds,tds.standardDeduction,tds.taxableIncome,tds.monthsLeft],['ABCDE1234F',160000,14647,75000,high.tax.annualIncome-75000,4]);
 assert.equal(tds.yearTax,tds.deductedToDate+tds.balance);
 const totals=salaryTotals([line,small,high]);
 assert.deepEqual([totals.employees,totals.hpc,totals.fixed,totals.toPay],[3,2,1,line.toPay+small.toPay+high.toPay]);
 assert.deepEqual([calcNumber(1),calcNumber(12345)],['SC-0001','SC-12345']);
});

const PEOPLE=[{number:'8812',name:'Ramesh Yadav',designation:'Dumper Operator'},{number:'2602',name:'Anita Wankhede',designation:'Store keeper'},{number:'3301',name:'Prakash Rao',designation:'Supervisor'},{number:'9999',name:'New Joiner',designation:'Helper'}];
const MASTER=[{employeeId:'CMPL8812',scheme:'HPC',skill:'C',ptState:'Maharashtra',messUnit:'day',messAmount:150,pan:'ABCDE1234F',uan:'100091234567',bankName:'SBI',accountNo:'38200114567',ifsc:'SBIN0010455',aadhaar:'123456783381'},
 {employeeId:'CMPL2602',scheme:'FIX',skill:'B',fixedSalary:28000,ptState:'Maharashtra',messUnit:'none',uan:'100091475922',bankName:'Axis Bank',accountNo:'921010045518812',ifsc:'UTIB0001720'},
 {employeeId:'CMPL3301',scheme:'FIX',skill:'D',fixedSalary:160000,ptState:'Maharashtra',messUnit:'month',messAmount:500,pan:'PQRSX6789K'}];
const rosterLine=(number,payableDays,more={})=>{const p=PEOPLE.find(x=>x.number===number);return {employeeId:'CMPL'+number,number,name:p.name,designation:p.designation,category:number==='8812'?'driver':'staff',payableDays,otDays:0,phWorkedDays:0,...more};};

const fixture=async({hrDetails=null,hrBanks=null}={})=>{
 const db=new PGlite();
 const query=(sql,params)=>!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);
 const pool={query,connect:async()=>({query,release(){}})};
 const state={locked:false,people:[rosterLine('8812',28,{otDays:2,phWorkedDays:1}),rosterLine('2602',30),rosterLine('3301',30),rosterLine('9999',0)]},clock={now:Date.parse('2026-12-02T06:00:00Z')};
 const roster={monthLocked:async()=>state.locked?'locked':'',
  siteRoster:async({site,month})=>state.locked?{site,month,locked:true,lockedAt:'2026-12-01T10:00:00.000Z',salary:state.people}:{site,month,locked:false,state:{},people:state.people.map(p=>({...p,counts:{P:p.payableDays},phWorkedDays:p.phWorkedDays}))}};
 const salary=createSalary({pool,roster,now:()=>clock.now,hrDetails,hrBanks,
  approvers:async()=>[{level:1,scope:'Majri OC',login:'site.hr'},{level:2,scope:'Majri OC',login:'office.hr'},{level:3,scope:'WCL',login:'rhr.wcl'},{level:4,scope:'*',login:'director.one'}],
  readIndex:async()=>({byNumber:new Map([...PEOPLE.map(p=>[p.number,[{...p,master:'Employee master',listed:true,siteKeys:['majri ob']}]]),['7002',[{number:'7002',name:'Sasti Person',designation:'Helper',master:'Employee master',listed:true,siteKeys:['sasti ob']}]]])})});
 const office={login:'office.hr',name:'Office HR',administrator:false};
 return {db,salary,state,clock,office,rhr:{login:'rhr.wcl',name:'RHR',administrator:false},cardMaker:{login:'maker1',name:'Maker',administrator:false},admin:{login:'mis.admin',name:'Admin',administrator:true}};
};
const refused=(promise,status,pattern)=>assert.rejects(promise,error=>{assert.equal(error.status,status,error.message);if(pattern)assert.match(error.message,pattern);return true;});

test('salary is for the site\'s Office HR, RHR and Directors: who sees, who prepares',async t=>{
 const {db,salary,office,rhr,cardMaker,admin}=await fixture();
 t.after(()=>db.close());
 const sitesOf=async user=>(await salary.overview({month:'2026-11',user})).sites.map(s=>s.site);
 assert.deepEqual(await sitesOf(office),['Majri OC']);
 assert.deepEqual((await sitesOf(rhr)).sort(),['Dhoptala OC (2nd)','Gauri Pauni OC (2nd)','Lalpeth OC','Majri OC','Sasti OC'],'RHR of WCL reads its region');
 assert.deepEqual(await sitesOf(cardMaker),[],'a card maker sees no salary');
 assert.deepEqual(await sitesOf({login:'site.hr',name:'Site HR',administrator:false}),[],'Site HR (Level 1) is not a salary role');
 assert.equal((await sitesOf(admin)).length,8);
 await refused(salary.masterList({site:'Majri OC',user:cardMaker}),403,/not given to your login/);
 await refused(salary.calculate({site:'Sasti OC',month:'2026-11',user:office}),403);
 await refused(salary.masterSave({site:'Majri OC',lines:MASTER,user:rhr}),403,/prepared by its Office HR/);
 assert.equal((await salary.masterList({site:'Majri OC',user:rhr})).people.length,4,'RHR may read');
});

test('salary master, other income, the sheet from the roster, and the saved calculation',async t=>{
 const {db,salary,state,office,admin}=await fixture();
 t.after(()=>db.close());
 // The master: all saved or none; only people of the site.
 const bad=await salary.masterSave({site:'Majri OC',lines:[...MASTER,{employeeId:'CMPL7002',scheme:'HPC',skill:'A'},{employeeId:'CMPL9999',scheme:'FIX',skill:'A'}],source:'import',user:office}).catch(error=>error);
 assert.deepEqual([bad.status,bad.problems.map(p=>p.employeeId),bad.problems.map(p=>p.problem.slice(0,22))],[400,['CMPL7002','CMPL9999'],['Not an employee of Maj','A fixed-salary employe']]);
 assert.equal((await db.query('SELECT to_regclass(\'mis_salary_master\') IS NOT NULL AS made')).rows[0].made,true);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM mis_salary_master')).rows[0].n,0,'nothing was saved');
 assert.deepEqual(await salary.masterSave({site:'Majri OC',lines:MASTER,source:'import',user:office}),{site:'Majri OC',saved:3,added:3,changed:0});
 const list=await salary.masterList({site:'Majri OC',user:office});
 assert.deepEqual([list.people.length,list.missing,list.noBank],[4,1,1],'New Joiner has no line; Prakash Rao has no bank account yet');
 assert.deepEqual(await salary.masterSave({site:'Majri OC',lines:[{...MASTER[2],bankName:'ICICI Bank',accountNo:'012301508877',ifsc:'ICIC0000123'}],user:admin}),{site:'Majri OC',saved:1,added:0,changed:1});
 const log=(await db.query('SELECT employee_number,source,by_login,before IS NULL AS first,after->>\'accountNo\' AS account FROM mis_salary_master_log ORDER BY id')).rows;
 assert.deepEqual([log.length,log[3]],[4,{employee_number:'3301',source:'edit',by_login:'mis.admin',first:false,account:'012301508877'}],'every change of the master is kept');
 // Other income and deductions, with a remark.
 await refused(salary.adjustmentSave({site:'Majri OC',month:'2026-11',number:'8812',body:{otherIncome:8715},user:office}),400,/remark/);
 await refused(salary.adjustmentSave({site:'Majri OC',month:'2026-11',number:'7002',body:{otherIncome:100,remark:'Arrears'},user:office}),409,/employee of Majri OC/);
 await salary.adjustmentSave({site:'Majri OC',month:'2026-11',number:'CMPL8812',body:{otherIncome:8715,loanAdvance:5000,remark:'Arrears; loan instalment'},user:office});
 await salary.adjustmentSave({site:'Majri OC',month:'2026-11',number:'2602',body:{otherDeduction:500,remark:'Canteen dues'},user:office});
 await salary.adjustmentSave({site:'Majri OC',month:'2026-11',number:'2602',body:{},user:office});
 assert.deepEqual((await salary.adjustments({site:'Majri OC',month:'2026-11',user:office})).entries.map(e=>[e.number,e.otherIncome,e.loanAdvance,e.by]),[['8812',8715,5000,'Office HR']],'an entry set back to nothing is cleared');
 const other={site:'Majri OC',month:'2026-11',number:'8812',otherOnly:true,user:office};
 await refused(salary.adjustmentSave({...other,body:{date:'2026-11-31',otherIncome:9000,remark:'November adjustment'}}),400,/entry date/);
 const otherSaved=await salary.adjustmentSave({...other,body:{date:'2026-12-02',otherIncome:9000,otherDeduction:350,remark:'November adjustment'}});
 assert.deepEqual([otherSaved.otherIncome,otherSaved.otherDeduction,otherSaved.loanAdvance],[9000,350,5000]);
 const updated=(await salary.calculate({site:'Majri OC',month:'2026-11',scheme:'HPC',user:office})).lines.find(line=>line.number==='8812');
 assert.deepEqual([updated.otherIncome,updated.otherDeduction,updated.loanAdvance],[9000,350,5000]);
 assert.equal((await salary.adjustments({site:'Majri OC',month:'2026-11',user:office})).entries[0].date,'2026-12-02');
 await salary.adjustmentSave({site:'Majri OC',month:'2026-11',number:'8812',body:{otherIncome:8715,loanAdvance:5000,remark:'Arrears; loan instalment'},user:office});
 // The sheet, as a preview while the roster is live.
 const preview=await salary.calculate({site:'Majri OC',month:'2026-11',user:office});
 assert.deepEqual([preview.locked,preview.lines.map(l=>l.employeeId),preview.problems.length,preview.idle],[false,['CMPL8812','CMPL2602','CMPL3301'],0,1],'HPC first; a person with no payable day is left out');
 const ramesh=preview.lines[0],expected=salaryLine({month:'2026-11',master:checkMasterLine(MASTER[0]),roster:{payableDays:28,otDays:2,phWorkedDays:1},adjust:{otherIncome:8715,loanAdvance:5000}});
 assert.deepEqual([ramesh.gross,ramesh.epf,ramesh.pt,ramesh.mess,ramesh.loanAdvance,ramesh.net,ramesh.exGratia,ramesh.toPay],[expected.gross,3000,200,4200,5000,expected.net,4227,expected.toPay]);
 assert.deepEqual([ramesh.aadhaar,ramesh.accountNo,ramesh.remark,ramesh.schemeLabel],['XXXX XXXX 3381','38200114567','Arrears; loan instalment','HPC Rate'],'Aadhaar is kept and shown as its last four only');
 assert.equal(preview.totals.toPay,preview.lines.reduce((sum,l)=>sum+l.toPay,0));
 // Owner, 1 Dec 2026: salary is saved scheme by scheme.
 await refused(salary.save({site:'Majri OC',month:'2026-11',payDate:'2026-12-02',user:office}),400,/Choose the salary scheme: HPC or Non-HPC/);
 await refused(salary.save({site:'Majri OC',month:'2026-11',scheme:'ALL',payDate:'2026-12-02',user:office}),400,/saved scheme by scheme/);
 await refused(salary.save({site:'Majri OC',month:'2026-11',scheme:'HPC',payDate:'2026-12-02',user:office}),409,/not locked for salary yet/);
 // Locked roster: a person with payable days and no master line is named, but no longer stops the other scheme.
 state.locked=true;state.people=[...state.people.slice(0,3),rosterLine('9999',12)];
 const held=await salary.calculate({site:'Majri OC',month:'2026-11',user:office});
 assert.deepEqual([held.locked,held.scheme,held.problems.map(p=>[p.employeeId,p.payableDays])],[true,'ALL',[['CMPL9999',12]]],'without a scheme the sheet is everybody, as before');
 const hpcSheet=await salary.calculate({site:'Majri OC',month:'2026-11',scheme:'HPC',user:office}),fixSheet=await salary.calculate({site:'Majri OC',month:'2026-11',scheme:'FIX',user:office});
 assert.deepEqual([hpcSheet.lines.map(l=>l.employeeId),hpcSheet.problems,hpcSheet.noScheme.map(p=>[p.employeeId,p.payableDays]),hpcSheet.schemeLabel],[['CMPL8812'],[],[['CMPL9999',12]],'HPC']);
 assert.deepEqual([fixSheet.lines.map(l=>l.employeeId),fixSheet.problems,fixSheet.noScheme.length,fixSheet.totals.employees],[['CMPL2602','CMPL3301'],[],1,2],'only the scheme\'s people, and its own totals');
 await refused(salary.save({site:'Majri OC',month:'2026-11',scheme:'HPC',payDate:'soon',user:office}),400,/date/);
 const saved=await salary.save({site:'Majri OC',month:'2026-11',scheme:'HPC',payDate:'2026-12-02',user:office});
 assert.deepEqual([saved.calcNo,saved.scheme,saved.totals.employees,saved.totals.hpc,saved.totals.fixed,saved.replaced],['SC-0001','HPC',1,1,0,''],'HPC is saved while a person has no scheme yet');
 // A person whose scheme is HPC with an incomplete line stops the HPC save only.
 await salary.masterSave({site:'Majri OC',lines:[{employeeId:'CMPL9999',scheme:'HPC',skill:'A',ptState:'Maharashtra'}],user:office});
 const again=await salary.save({site:'Majri OC',month:'2026-11',scheme:'HPC',payDate:'2026-12-03',user:office});
 assert.deepEqual([again.calcNo,again.replaced,again.totals.employees],['SC-0002','SC-0001',2],'saving again replaces the earlier calculation of the scheme, which is kept');
 const fixed=await salary.save({site:'Majri OC',month:'2026-11',scheme:'FIX',payDate:'2026-12-03',user:office});
 assert.deepEqual([fixed.calcNo,fixed.replaced,fixed.totals.employees,fixed.totals.fixed],['SC-0003','',2,2],'Non-HPC has its own calculation; HPC stays');
 const overview=await salary.overview({month:'2026-11',user:office}),majri=overview.sites[0];
 assert.deepEqual([majri.rosterLocked,majri.runs.HPC.calcNo,majri.runs.HPC.schemes,majri.runs.FIX.calcNo,majri.runs.FIX.schemeLabel,majri.runs.ALL,overview.runs.length,overview.financialYear],
  [true,'SC-0002','HPC 2','SC-0003','Non-HPC (Fixed)',undefined,2,'2026-27']);
 const run=await salary.run({calcNo:'sc-0002',user:office});
 assert.deepEqual([run.lines.length,run.scheme,run.payDate,run.savedBy,run.totals.toPay],[2,'HPC','2026-12-03','Office HR',again.totals.toPay]);
 await refused(salary.run({calcNo:'SC-0002',user:{login:'maker1',administrator:false}}),403);
 await refused(salary.run({calcNo:'SC-9999',user:office}),404);
 // Nobody is paid twice: a person moved to HPC after the Non-HPC calculation is saved stays in it.
 await salary.masterSave({site:'Majri OC',lines:[{...MASTER[1],scheme:'HPC',fixedSalary:0}],user:office});
 const moved=await salary.calculate({site:'Majri OC',month:'2026-11',scheme:'HPC',user:office});
 assert.deepEqual([moved.lines.map(l=>l.number).sort(),moved.elsewhere.map(p=>[p.employeeId,p.calcNo,p.schemeLabel])],[['8812','9999'],[['CMPL2602','SC-0003','Non-HPC (Fixed)']]],'left out of the HPC sheet');
 await salary.masterSave({site:'Majri OC',lines:[MASTER[1]],user:office});
 // The statutory reports read both schemes' saved calculations: one PF return for the location.
 const reports=await salary.statutory({site:'Majri OC',month:'2026-11',user:office});
 assert.deepEqual([reports.source,reports.pf.lines.length,reports.pf.noUan,reports.pf.ecr.split('\r\n').length,reports.tds.lines.length,reports.tds.deducted,reports.tds.noPan],['SC-0002 and SC-0003',4,2,2,4,1,0]);
 assert.equal(reports.pf.summary.employee,reports.pf.lines.reduce((sum,l)=>sum+l.employee,0));
 const fixedRun=await salary.run({calcNo:'SC-0003',user:office});
 assert.equal(reports.tds.tds,run.totals.tds+fixedRun.totals.tds);
 // The next month takes what November actually paid, instead of assuming it.
 state.people=[rosterLine('3301',31)];
 const december=(await salary.calculate({site:'Majri OC',month:'2026-12',user:office})).lines[0],nov=fixedRun.lines.find(l=>l.number==='3301');
 const assumed=salaryLine({month:'2026-12',master:checkMasterLine({...MASTER[2]}),roster:{payableDays:31}});
 assert.equal(december.tax.annualIncome,nov.gross+nov.exGratia+7*160000+december.gross+3*160000,'seven months assumed, November as saved');
 assert.equal(december.tax.deductedBefore,nov.tds+Math.round(newRegimeTax(160000*12-75000)/12*7));
 assert.ok(Math.abs(december.tds-assumed.tds)<50,'and the TDS stays close to the assumed one when November was paid in full');
});

test('an authorized payroll preparer can delete one current adjustment before approval, with advances preserved',async t=>{
 const {db,salary,state,office,admin}=await fixture();
 t.after(()=>db.close());
 const scope={site:'Majri OC',month:'2026-11',user:office};
 const entry={...scope,number:'8812'};
 await salary.masterSave({site:scope.site,user:office,lines:MASTER});
 await salary.adjustmentSave({...entry,body:{loanAdvance:500,remark:'Loan instalment'}});
 const body={date:'2026-12-02',otherIncome:2000,otherDeduction:500,remark:'November adjustment'};
 const first=await salary.adjustmentSave({...entry,otherOnly:true,body});
 const latest=await salary.adjustmentSave({...entry,otherOnly:true,body});
 const remove={...entry,deleteId:latest.deleteId};
 assert.equal((await salary.adjustments(scope)).entries[0].deleteId,latest.deleteId);
 assert.equal((await salary.adjustments({...scope,user:admin})).entries[0].deleteId,latest.deleteId,'any authorized payroll preparer gets the exact row delete action');
 await salary.deleteOtherAdjustment({...remove,user:admin});
 const afterAdminDelete=(await salary.adjustments(scope)).entries[0];
 assert.deepEqual([afterAdminDelete.otherIncome,afterAdminDelete.otherDeduction,afterAdminDelete.loanAdvance],[0,0,500],'another authorized payroll preparer deletes only the income and deduction, preserving the advance');
 assert.equal((await db.query('SELECT replaced_by FROM mis_salary_adjustments WHERE id=$1',[latest.deleteId])).rows[0].replaced_by,admin.login);
 const restored=await salary.adjustmentSave({...entry,otherOnly:true,body});
 remove.deleteId=restored.deleteId;
 await refused(salary.deleteOtherAdjustment({...remove,deleteId:first.deleteId}),409,/changed/);
 const amounts=async()=>{
  const {lines}=await salary.calculate({...scope,scheme:'HPC'});
  const {otherIncome,otherDeduction,loanAdvance}=lines.find(line=>line.number==='8812');
  return [otherIncome,otherDeduction,loanAdvance];
 };
 assert.deepEqual(await amounts(),[2000,500,500]);
 state.locked=true;
 const saved=await salary.save({...scope,scheme:'HPC',payDate:'2026-12-02'});
 await db.query("UPDATE mis_salary_runs SET status='rhr_passed' WHERE calc_no=$1",[saved.calcNo]);
 await refused(salary.deleteOtherAdjustment(remove),409,/come back to Office HR/);
 await db.query("UPDATE mis_salary_runs SET status='saved' WHERE calc_no=$1",[saved.calcNo]);
 await salary.deleteOtherAdjustment(remove);
 assert.deepEqual(await amounts(),[0,0,500]);
 assert.equal((await db.query('SELECT replaced_by FROM mis_salary_adjustments WHERE id=$1',[restored.deleteId])).rows[0].replaced_by,office.login);
 await refused(salary.deleteOtherAdjustment(remove),409,/already been deleted/);
});

test('Salary Processing: every login may open the page, the routes check the role, wired into the server and the menu',async()=>{
 const login=pages=>({permissions:{separateMisCredentials:true,misDesktopAccess:pages,misAccess:pages}});
 assert.equal(misPageAllowed(login(['Reports']),'Salary Processing','desktop'),true);
 assert.equal(misPageAllowed(login(['Reports']),'Other Income & Deductions','desktop'),true);
 const allowed=(method,path)=>misRequestAllowed(login(['Reports']),{method,path});
 for(const path of ['/api/salary','/api/salary/master','/api/salary/adjustments','/api/salary/calculate','/api/salary/run','/api/salary/statutory'])assert.equal(allowed('GET',path),true,path);
 for(const path of ['/api/salary/master','/api/salary/master/bank','/api/salary/adjustments','/api/salary/save'])assert.equal(allowed('POST',path),true,path);
 assert.equal(allowed('POST','/api/salary/calculate'),false);
 assert.equal(allowed('DELETE','/api/salary/master'),false);
 const routes={},add=method=>(path,...steps)=>{routes[method+' '+path]=steps;};
 const requireSession=()=>{},seen=[];
 registerSalary({get:add('GET'),post:add('POST')},{requireSession,isAdministrator:session=>session.login==='mis.admin',
  salary:{masterClassification:async(site,numbers)=>{seen.push({site,numbers});return [{number:'42',scheme:'FIX',skill:'B'}];},
   calculate:async input=>{seen.push(input);return {lines:[]};},bankSave:async()=>({site:'Majri OC',saved:1,changed:1,unchanged:0}),masterSave:async()=>{throw Object.assign(new Error('2 lines have a problem. Nothing was saved.'),{status:400,problems:[{line:3,employeeId:'CMPL1',problem:'x'}]});}}});
 const classification='GET /api/integrations/hr/salary-classification';
 const classificationSteps=routes[classification];
 delete routes[classification];
 assert.deepEqual(Object.keys(routes).sort(),['GET /api/salary','GET /api/salary/adjustments','GET /api/salary/arrears','GET /api/salary/calculate','GET /api/salary/master','GET /api/salary/readiness','GET /api/salary/rules','GET /api/salary/run','GET /api/salary/statutory','POST /api/salary/adjustments','POST /api/salary/arrears','POST /api/salary/delete','POST /api/salary/master','POST /api/salary/master/bank','POST /api/salary/other-adjustments','POST /api/salary/other-adjustments/bulk','POST /api/salary/other-adjustments/delete','POST /api/salary/other-adjustments/delete-site','POST /api/salary/rules','POST /api/salary/save']);
 for(const steps of Object.values(routes))assert.equal(steps[0],requireSession);
 // Every salary route the page calls passes the MIS menu check (30 Nov 2026: rules, arrears and delete had been left off).
 for(const key of Object.keys(routes)){const [method,path]=key.split(' ');assert.equal(allowed(method,path),true,key);}
 const call=async(key,req)=>{const out={};const res={set(){return res;},status(code){out.status=code;return res;},json(body){out.body=body;return res;}};await routes[key].at(-1)({session:{login:'Office.HR',name:'Office HR'},query:{},body:{},...req},res,error=>{out.error=error;});return out;};
 await call('GET /api/salary/calculate',{query:{site:'Majri OC',month:'2026-11',scheme:'HPC'}});
 assert.deepEqual(seen[0],{site:'Majri OC',month:'2026-11',scheme:'HPC',user:{login:'office.hr',name:'Office HR',administrator:false}});
 assert.deepEqual(await call('POST /api/salary/master',{body:{site:'Majri OC',lines:[]}}),{status:400,body:{error:'2 lines have a problem. Nothing was saved.',problems:[{line:3,employeeId:'CMPL1',problem:'x'}]}});
 assert.equal(classificationSteps.length,2);
 routes[classification]=classificationSteps;
 const query={site:'Majri OB',numbers:'42'};
 assert.equal((await call(classification,{query,logBookScope:{sites:['sasti ob']}})).status,403);
 assert.deepEqual(await call(classification,{query,logBookScope:{sites:['majri ob']}}),{body:{people:[{number:'42',scheme:'FIX',skill:'B'}]}});
 assert.deepEqual(seen.at(-1),{site:'majri ob',numbers:['42']});
 const server=source('server.mjs'),main=source('src/main.jsx');
 assert.ok(server.includes('const salary=createSalary({pool,roster:finalRoster,hrDetails:()=>hrEmployeeSync.salaryDetails(),approvers:()=>attendanceApproval.approvers(),finance:()=>salaryBank.financeList(),notices:salaryNotices,hrLoans:salaryHrLoans,hrIncrements:salaryHrIncrements,hrHeadcount:salaryHrHeadcount,payLists,hrBanks:hrEmployeeSync.configured()?()=>hrEmployeeSync.approvedBanks():null});'));
 assert.ok(server.includes('registerSalary(app,{salary,requireSession});'));
 assert.doesNotMatch(main.match(/\{name:'Masters',pages:[^\n]*/)[0],/'Final Attendance Roster'|'Salary Processing'/,'moved to HR Pulse › Payroll Management (owner, 30 Nov 2026)');
 assert.match(main,/renderedActive==='Salary Processing' \? \(<SalaryProcessing /);
 assert.match(source('src/mis-navigation.mjs'),/'salary-processing':'Salary Processing'/);
});

test('the salary master builds itself: HR Pulse details and the Designation Salary Rule, never over what HR entered',async t=>{
 // Pure rules first.
 assert.equal(designationKey('Asst. Mechanic  Tipper'),designationKey('ASST MECHANIC TIPPER'));
 assert.deepEqual(checkRule({designation:'Tipper Driver',scheme:'hpc',skill:'c'}),{designation:'Tipper Driver',key:'TIPPERDRIVER',scheme:'HPC',skill:'C',fixedSalary:0});
 assert.match(checkRule({designation:'Supervisor',scheme:'FIX',skill:''}).error,/fixed monthly salary/);
 assert.deepEqual(checkRule({designation:'Supervisor',scheme:'FIX',skill:'D',fixedSalary:45000}),{designation:'Supervisor',key:'SUPERVISOR',scheme:'FIX',skill:'',fixedSalary:45000});
 assert.equal(checkRule({designation:'Helper',scheme:''}).remove,true);
 const rule={scheme:'HPC',skill:'B',fixedSalary:0},hrBank={bankName:'SBI',accountNo:'38200114567',ifsc:'SBIN0010455',pan:'',uan:''};
 assert.deepEqual(builtMaster({rule,hr:hrBank,ptState:'Maharashtra'}),{scheme:'HPC',skill:'B',fixedSalary:0,origin:'rule',monthlyOtherIncome:0,ptState:'Maharashtra',messUnit:'none',messAmount:0,pfApplicable:true,pan:'',uan:'',bankName:'SBI',accountNo:'38200114567',ifsc:'SBIN0010455',aadhaarLast4:''});
 assert.equal(builtMaster({rule,hr:{...hrBank,scheme:'FIX',skill:'D',fixedSalary:45000}}).origin,'hr','the person\'s own joining record comes before the rule');
 assert.equal(builtMaster({hr:hrBank}),null,'no rule and no own salary: nothing is built');
 const incomplete=builtMaster({rule,hr:{scheme:'FIX',skill:'D'}});
 assert.deepEqual([incomplete.scheme,incomplete.skill,masterProblem(incomplete)],['FIX','','Missing: Fixed Salary (Non-HPC)']);
 assert.equal(masterProblem(builtMaster({hr:{skill:'C'}})),'Missing: Scheme');
 assert.equal(builtMaster({rule,hr:{skill:'D'}}).skill,'D');
 const manual={scheme:'HPC',skill:'A',fixedSalary:0,ptState:'Maharashtra',messUnit:'day',messAmount:150,pfApplicable:true,pan:'',uan:'',bankName:'',accountNo:'',ifsc:'',origin:'manual'};
 assert.deepEqual(builtMaster({rule:{scheme:'HPC',skill:'D'},hr:hrBank,existing:manual}),{...manual,bankName:'SBI',accountNo:'38200114567',ifsc:'SBIN0010455'},'HR\'s own line keeps its choices; only its blank bank is filled');

 // On the database: Majri OC has Dumper Operator 8812, Store keeper 2602, Supervisor 3301 and Helper 9999.
 let hrAnswer={people:[{number:'8812',bankName:'SBI',accountNo:'38200114567',ifsc:'SBIN0010455',pan:'ABCDE1234F',uan:'',scheme:'',skill:'',fixedSalary:0,ptState:''},
  {number:'3301',bankName:'',accountNo:'',ifsc:'',pan:'',uan:'',scheme:'FIX',skill:'D',fixedSalary:52000,ptState:''}]},hrCalls=0;
 const {db,salary,clock,office,admin}=await fixture({hrDetails:async()=>{hrCalls++;if(hrAnswer instanceof Error)throw hrAnswer;return hrAnswer;}});
 t.after(()=>db.close());
 await refused(salary.rulesSave({rules:[{designation:'Helper',scheme:'HPC',skill:'A'}],user:office}),403,/MIS administrator/);
 assert.deepEqual(await salary.rulesSave({rules:[{designation:'DUMPER OPERATOR',scheme:'HPC',skill:'C'},{designation:'Helper',scheme:'HPC',skill:'A'},{designation:'Store Keeper',scheme:'HPC',skill:'B'}],user:admin}),{saved:3,removed:0});
 const ruleList=await salary.rules({site:'Majri OC',user:office});
 assert.deepEqual(ruleList.designations.map(d=>[d.designation,d.people,d.rule?.skill||'']),[['Dumper Operator',1,'C'],['Helper',1,'A'],['Store keeper',1,'B'],['Supervisor',1,'']]);
 assert.equal(ruleList.canEdit,false,'Office HR reads the rule; an MIS administrator sets it');
 // Nobody entered anything: opening the master builds every line it can.
 const first=await salary.masterList({site:'Majri OC',user:office});
 const line=n=>first.people.find(p=>p.number===n).master;
 assert.deepEqual([first.built,first.missing,first.origins],[4,0,{rule:3,hr:1,manual:0}]);
 assert.deepEqual([line('8812').scheme,line('8812').skill,line('8812').accountNo,line('8812').pan,line('8812').ptState,line('8812').origin],['HPC','C','38200114567','ABCDE1234F','Maharashtra','rule']);
 assert.deepEqual([line('3301').scheme,line('3301').fixedSalary,line('3301').origin],['FIX',52000,'hr']);
 assert.equal((await salary.masterList({site:'Majri OC',user:office})).built,0,'a second read writes nothing');
 assert.equal(hrCalls,1,'HR Pulse is read at most every 10 minutes');
 // HR changes one line by hand: from then on the rule leaves it alone.
 await salary.masterSave({site:'Majri OC',lines:[{employeeId:'CMPL9999',scheme:'HPC',skill:'D',ptState:'Maharashtra'}],user:office});
 await salary.rulesSave({rules:[{designation:'Helper',scheme:'HPC',skill:'B'},{designation:'Dumper Operator',scheme:'HPC',skill:'D'}],user:admin});
 const after=await salary.masterList({site:'Majri OC',user:office});
 const now=n=>after.people.find(p=>p.number===n).master;
 assert.deepEqual([now('9999').skill,now('9999').origin,now('8812').skill,now('8812').origin],['D','manual','D','rule'],'a rule change follows on built lines, not on HR\'s own');
 // HR Pulse not answering: the last copy is used and the page is told.
 hrAnswer=new Error('HR did not answer');clock.now+=11*60_000;
 const offline=await salary.masterList({site:'Majri OC',user:office});
 assert.match(offline.hrWarning,/could not be read from HR Pulse/);
 assert.equal(offline.people.find(p=>p.number==='8812').master.accountNo,'38200114567');
 // The sheet uses the built lines too.
 const sheet=await salary.calculate({site:'Majri OC',month:'2026-11',user:office});
 assert.deepEqual([sheet.problems.length,sheet.lines.find(l=>l.number==='8812').skill],[0,'D']);
 const log=(await db.query("SELECT count(*)::int AS n FROM mis_salary_master_log WHERE source='auto' AND by_login='system'")).rows[0].n;
 assert.ok(log>=5,'every built line is kept in the master log');
});

// Owner, 2 Dec 2026: HR Pulse's Mess Master reaches salary; a person HR Pulse sends no mess for keeps the line's own.
test('the mess comes from the HR Pulse Mess Master when it sends one, on built lines and on lines HR entered',async t=>{
 assert.deepEqual([hrMess({messUnit:'day',messAmount:205}),hrMess({messUnit:'none',messAmount:9}),hrMess({}),hrMess({messUnit:'day',messAmount:0}),hrMess({messUnit:'week',messAmount:5})],
  [{messUnit:'day',messAmount:205},{messUnit:'none',messAmount:0},null,null,null]);
 const manual={scheme:'HPC',skill:'A',fixedSalary:0,ptState:'Maharashtra',messUnit:'day',messAmount:150,pfApplicable:true,pan:'',uan:'',bankName:'',accountNo:'',ifsc:'',origin:'manual'};
 assert.deepEqual(builtMaster({hr:{messUnit:'month',messAmount:500},existing:manual}),{...manual,messUnit:'month',messAmount:500});
 assert.deepEqual(builtMaster({hr:{},existing:manual}),manual,'no mess from HR Pulse: the line keeps its own');
 assert.deepEqual(builtMaster({rule:{scheme:'HPC',skill:'B'},hr:{messUnit:'day',messAmount:102.5},existing:{origin:'rule',messUnit:'month',messAmount:500}}).messAmount,102.5);
 assert.equal(builtMaster({rule:{scheme:'HPC',skill:'B'},hr:{},existing:{origin:'rule',messUnit:'month',messAmount:500}}).messUnit,'month');
 let hrAnswer={people:[{number:'8812',scheme:'HPC',skill:'C',messUnit:'day',messAmount:205},{number:'2602',scheme:'HPC',skill:'B'}]};
 const {db,salary,clock,office}=await fixture({hrDetails:async()=>hrAnswer});
 t.after(()=>db.close());
 const master=async n=>(await salary.masterList({site:'Majri OC',user:office})).people.find(p=>p.number===n).master;
 assert.deepEqual([(await master('8812')).messUnit,(await master('8812')).messAmount],['day',205]);
 assert.equal((await master('2602')).messUnit,'none','no Camp / Non-Camp in HR Pulse: no mess');
 // Office HR sets a mess by hand; it stays until HR Pulse sends one for the person.
 await salary.masterSave({site:'Majri OC',lines:[{employeeId:'CMPL2602',scheme:'HPC',skill:'B',ptState:'Maharashtra',messUnit:'day',messAmount:'150'}],user:office});
 assert.deepEqual([(await master('2602')).messUnit,(await master('2602')).messAmount,(await master('2602')).origin],['day',150,'manual']);
 hrAnswer={people:[{number:'8812',scheme:'HPC',skill:'C',messUnit:'day',messAmount:220},{number:'2602',scheme:'HPC',skill:'B',messUnit:'month',messAmount:500}]};clock.now+=11*60_000;
 assert.deepEqual([(await master('2602')).messUnit,(await master('2602')).messAmount,(await master('2602')).skill],['month',500,'B'],'the HR Pulse mess on a line HR entered; its other choices stay');
 assert.equal((await master('8812')).messAmount,220,'a rate changed in the Mess Master follows');
 const sheet=await salary.calculate({site:'Majri OC',month:'2026-11',user:office});
 const line=sheet.lines.find(l=>l.number==='8812');
 assert.ok(line.payableDays>0,'the fixture pays some days');assert.equal(line.mess,Math.round(220*line.payableDays));
});

// Owner, 2 Jan 2027: the salary sheet's Aadhaar column was blank although Employee Master holds the numbers.
test('the last 4 digits of Aadhaar come from HR Pulse, on built lines and in the blank of a line HR entered',async t=>{
 const rule={scheme:'HPC',skill:'B'};
 assert.equal(builtMaster({rule,hr:{aadhaarLast4:'3381'}}).aadhaarLast4,'3381');
 assert.equal(builtMaster({rule,hr:{},existing:{origin:'rule',aadhaarLast4:'3381'}}).aadhaarLast4,'3381','none sent: the saved digits stay');
 assert.equal(builtMaster({rule,hr:{aadhaarLast4:'123456783381'}}).aadhaarLast4,'','a full number is never taken');
 let hrAnswer={people:[{number:'8812',scheme:'HPC',skill:'C'},{number:'2602',scheme:'HPC',skill:'B'}]};
 const {db,salary,clock,office}=await fixture({hrDetails:async()=>hrAnswer});
 t.after(()=>db.close());
 const master=async n=>(await salary.masterList({site:'Majri OC',user:office})).people.find(p=>p.number===n).master;
 assert.equal((await master('8812')).aadhaarLast4,'');
 await salary.masterSave({site:'Majri OC',lines:[{employeeId:'CMPL2602',scheme:'HPC',skill:'B',ptState:'Maharashtra'}],user:office});
 const before=await salary.calculate({site:'Majri OC',month:'2026-11',user:office});
 hrAnswer={people:[{number:'8812',scheme:'HPC',skill:'C',aadhaarLast4:'3381'},{number:'2602',scheme:'HPC',skill:'B',aadhaarLast4:'0042'}]};clock.now+=11*60_000;
 assert.deepEqual([(await master('8812')).aadhaarLast4,(await master('2602')).aadhaarLast4,(await master('2602')).origin],['3381','0042','manual'],'lines already in the master are filled too');
 const sheet=await salary.calculate({site:'Majri OC',month:'2026-11',user:office});
 assert.equal(sheet.lines.find(l=>l.number==='8812').aadhaar,'XXXX XXXX 3381');
 assert.deepEqual(sheet.totals,before.totals,'no salary figure changes');
 assert.equal((await salary.masterList({site:'Majri OC',user:office})).built,0,'a second read writes nothing');
 // Digits Office HR typed on the line stay.
 await salary.masterSave({site:'Majri OC',lines:[{employeeId:'CMPL2602',scheme:'HPC',skill:'B',ptState:'Maharashtra',aadhaar:'123456787777'}],user:office});
 assert.equal((await master('2602')).aadhaarLast4,'7777');
});

test('an incomplete HR salary is shown in the master and blocks just that employee in calculation',async t=>{
 const {db,salary,office}=await fixture({hrDetails:async()=>({people:[
  {number:'8812',scheme:'FIX',skill:'C'},
  {number:'2602',scheme:'HPC',skill:'B'},
 ]})});
 t.after(()=>db.close());
 const master=await salary.masterList({site:'Majri OC',user:office});
 const employee=master.people.find(p=>p.number==='8812');
 assert.deepEqual([employee.master.scheme,employee.master.skill,employee.problem],['FIX','','Missing: Fixed Salary (Non-HPC)']);
 const sheet=await salary.calculate({site:'Majri OC',month:'2026-11',user:office});
 assert.equal(sheet.problems.find(p=>p.number==='8812').problem,employee.problem);
 assert.ok(sheet.lines.some(p=>p.number==='2602'));
});

test('the salary master prompts only for missing employee details; Excel is optional',()=>{
 const page=source('src/salary-processing.jsx');
 assert.doesNotMatch(page,/DesignationRules|Fill every/);
 assert.match(page,/!r.master\?\.scheme/);
 assert.match(page,/!r.master\?\.skill/);
 assert.match(page,/key:'origin',label:'From'/);
 assert.match(page,/<summary>Import the salary master from Excel \(optional/);
 assert.match(page,/<summary>Import employee bank details from Excel<\/summary>/);
 assert.match(source('server/services/hr-employee-sync.mjs'),/salaryDetails:\(\)=>read\('salary-details'\)/);
});

test('the ERP salary screen: other income a month paid pro rata, the heads in its order, and Delete salary for given month',async t=>{
 // CMPL20457, Majri, October 2026: Non-HPC Basic 33,000, 25 paid days of 31.
 const master=checkMasterLine({employeeId:'CMPL20457',scheme:'FIX',skill:'C',fixedSalary:33000,monthlyOtherIncome:'1,321',ptState:'Maharashtra'});
 assert.equal(master.monthlyOtherIncome,1321);
 const line={...salaryLine({master,roster:{payableDays:25},month:'2026-10'}),present:25,holidays:0,od:0,paidLeave:0};
 assert.deepEqual([line.earning,line.unitDays,line.basicDays,line.basic,line.otherAllowance,line.earnedOtherIncome],[26613,null,25,26613,0,1065],'Non-HPC has no Skill rate: earned fixed salary is Basic; other income stays pro rata');
 assert.equal(line.gross,line.earning+line.earnedOtherIncome);
 assert.deepEqual([line.pfWage,line.epf],[26613,3000],'other income is not PF wages; earned basic above ₹25,000 takes the fixed ₹3,000');
 const heads=salaryHeads(line),value=name=>heads.find(h=>h.head===name)?.value;
 assert.deepEqual(heads.slice(0,4).map(h=>h.head),['TOTAL DAYS','PRESENT DAYS','OVER TIME','ACTUAL PAID DAYS']);
 assert.deepEqual([value('TOTAL DAYS'),value('PRESENT DAYS'),value('ACTUAL PAID DAYS'),value('BASIC'),value('PAID DAYS'),value('EARNEDBASICACT'),value('CTC'),value('GOVBASIC'),value('CALCULATEPAIDDAYS'),value('LPC DAYS'),value('A-BASIC'),value('B-OTHER ALLOWANCE'),value('EARNED OTHER INCOME'),value('GROSS EARNING')],
  [31,25,25,33000,25,26613,26613,0,25,25,26613,0,1065,27678],'the Non-HPC slip does not invent an HPC Skill rate');
 assert.equal(value('B-OTHER ALLOWANCE'),0);
 assert.equal(value('PERFORMANCE INCENTIVE'),undefined,'owner, 7 Dec 2026: "change Performance incentive name to B-Other Allowance"');
 assert.equal(heads.at(-1).head,'TO PAY');
 // Delete salary for given month: only Office HR, with a reason, only while the sheet is with Office HR.
 const {db,salary,state,office,rhr}=await fixture();
 t.after(()=>db.close());
 await salary.masterSave({site:'Majri OC',lines:[...MASTER,{employeeId:'CMPL9999',scheme:'HPC',skill:'A',ptState:'Maharashtra'}],source:'import',user:office});
 state.locked=true;
 const saved=await salary.save({site:'Majri OC',month:'2026-11',scheme:'HPC',payDate:'2026-12-02',user:office});
 const fixed=await salary.save({site:'Majri OC',month:'2026-11',scheme:'FIX',payDate:'2026-12-02',user:office});
 await refused(salary.remove({site:'Majri OC',month:'2026-11',scheme:'HPC',reason:'Wrong roster lock',user:rhr}),403);
 await refused(salary.remove({site:'Majri OC',month:'2026-11',scheme:'HPC',reason:'oops',user:office}),400,/at least 10 letters/);
 await refused(salary.remove({site:'Majri OC',month:'2026-11',reason:'Roster to be corrected',user:office}),400,/salary scheme/);
 assert.deepEqual(await salary.remove({site:'Majri OC',month:'2026-11',scheme:'HPC',reason:'Roster to be corrected',user:office}),{site:'Majri OC',month:'2026-11',scheme:'HPC',schemeLabel:'HPC',calcNo:saved.calcNo,deleted:true});
 assert.equal((await salary.calculate({site:'Majri OC',month:'2026-11',scheme:'HPC',user:office})).saved,null,'the month is no longer saved for HPC');
 assert.equal((await salary.calculate({site:'Majri OC',month:'2026-11',scheme:'FIX',user:office})).saved.calcNo,fixed.calcNo,'the Non-HPC calculation stays');
 const kept=(await db.query('SELECT replaced_by FROM mis_salary_runs WHERE calc_no=$1',[saved.calcNo])).rows[0].replaced_by;
 assert.match(kept,/^deleted by office\.hr \(Office HR\): Roster to be corrected$/,'the deleted calculation is kept with who and why');
 await refused(salary.remove({site:'Majri OC',month:'2026-11',scheme:'HPC',reason:'Roster to be corrected',user:office}),404,/No HPC salary/);
 assert.equal((await salary.save({site:'Majri OC',month:'2026-11',scheme:'HPC',payDate:'2026-12-03',user:office})).replaced,'','it can be prepared again');
 const page=source('src/salary-processing.jsx');
 assert.match(page,/\['employee','Employee salary'\]/);
 assert.match(page,/Prepare for all<\/button>/);
 assert.match(page,/Delete salary for given month<\/button>/);
});

// Until 6 Dec 2026 the lines above passed while the button did not work on the live site: the server's deletion
// guard (server/rules/content-deletion-policy.mjs) answered 403 before the route ran. This test goes the way the
// server goes: the guard first, then the real route. Owner, 6 Dec 2026: "Yes, make both work".
test('Delete salary for given month runs behind the deletion guard of the server',async t=>{
 const {db,salary,state,office}=await fixture();
 t.after(()=>db.close());
 await salary.masterSave({site:'Majri OC',lines:[...MASTER,{employeeId:'CMPL9999',scheme:'HPC',skill:'A',ptState:'Maharashtra'}],source:'import',user:office});
 state.locked=true;
 const saved=await salary.save({site:'Majri OC',month:'2026-11',scheme:'HPC',payDate:'2026-12-02',user:office});
 let session={login:'office.hr',name:'Office HR'};
 const app=express();
 app.use(express.json());
 app.use(enforceContentDeletionPolicy);
 registerSalary(app,{salary,requireSession:(req,_res,next)=>{req.session=session;next();},isAdministrator:who=>who.login==='mis.admin'});
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
 t.after(()=>{server.closeAllConnections();server.close();});
 const call=async(path,body,method='POST')=>{const response=await fetch('http://127.0.0.1:'+server.address().port+path,{method,headers:{'content-type':'application/json'},body:JSON.stringify(body)});return {status:response.status,json:await response.json()};};
 const ask={site:'Majri OC',month:'2026-11',scheme:'HPC',reason:'Roster to be corrected'};
 // The route's own checks answer now, not the guard: RHR may not delete, and a short reason is refused.
 session={login:'rhr.wcl',name:'RHR'};
 const notTheirs=await call('/api/salary/delete',ask);
 assert.equal(notTheirs.status,403);assert.equal(notTheirs.json.code,undefined,'the route answers, not the guard: '+JSON.stringify(notTheirs.json));
 session={login:'office.hr',name:'Office HR'};
 const short=await call('/api/salary/delete',{...ask,reason:'oops'});
 assert.equal(short.status,400);assert.match(short.json.error,/at least 10 letters/);
 const gone=await call('/api/salary/delete',ask);
 assert.equal(gone.status,200,JSON.stringify(gone.json));
 assert.deepEqual(gone.json,{site:'Majri OC',month:'2026-11',scheme:'HPC',schemeLabel:'HPC',calcNo:saved.calcNo,deleted:true});
 assert.match((await db.query('SELECT replaced_by FROM mis_salary_runs WHERE calc_no=$1',[saved.calcNo])).rows[0].replaced_by,/^deleted by office\.hr \(Office HR\): Roster to be corrected$/,'kept, with who and why');
 assert.equal((await call('/api/salary/delete',ask)).status,404,'nothing is left to delete');
 // Every other way to the same words stays stopped by the guard.
 for(const [method,path] of [['DELETE','/api/salary/delete'],['POST','/api/salary/delete/all'],['POST','/api/salary/run/delete']]){
  const stopped=await call(path,ask,method);
  assert.equal(stopped.status,403,method+' '+path);assert.equal(stopped.json.code,'DELETION_APPROVAL_REQUIRED',method+' '+path);
 }
});

test('arrears: a revised salary pays the difference of the months already saved, with the month\'s salary',async t=>{
 assert.deepEqual(monthsBetween('2026-11','2027-02'),['2026-11','2026-12','2027-01','2027-02']);
 const {db,salary,state,office,rhr}=await fixture();
 t.after(()=>db.close());
 await salary.masterSave({site:'Majri OC',lines:[...MASTER,{employeeId:'CMPL9999',scheme:'HPC',skill:'A',ptState:'Maharashtra'}],source:'import',user:office});
 state.locked=true;
 const november=await salary.save({site:'Majri OC',month:'2026-11',scheme:'HPC',payDate:'2026-12-02',user:office});
 await salary.save({site:'Majri OC',month:'2026-11',scheme:'FIX',payDate:'2026-12-02',user:office});
 // Anita Wankhede (2602) is revised from ₹28,000 to ₹31,000; Ramesh Yadav (8812, HPC C) to category D.
 await salary.masterSave({site:'Majri OC',lines:[{...MASTER[1],fixedSalary:31000},{...MASTER[0],skill:'D'}],user:office});
 await refused(salary.prepareArrear({site:'Majri OC',month:'2026-12',from:'2026-11',to:'2026-12',arrearDate:'2027-01-02',user:office}),400,/before December 2026/);
 await refused(salary.prepareArrear({site:'Majri OC',month:'2026-12',from:'2026-11',to:'2026-11',arrearDate:'2027-01-02',user:rhr}),403);
 const prepared=await salary.prepareArrear({site:'Majri OC',month:'2026-12',from:'2026-11',to:'2026-11',arrearDate:'2027-01-02',user:office});
 const list=(await salary.arrears({site:'Majri OC',month:'2026-12',user:office})).arrear;
 const anita=list.lines.find(l=>l.number==='2602'),ramesh=list.lines.find(l=>l.number==='8812');
 assert.deepEqual([prepared.arNo,anita.amount,anita.months[0].paidSalary,anita.months[0].revisedSalary],['AR-0001',3000,28000,31000],'(31,000 − 28,000) × 30 ÷ 30 days');
 assert.equal(ramesh.amount,(1443-1409)*(28+2+1),'HPC C → D on 28 paid days, 2 OT days and 1 PH worked');
 assert.equal(list.lines.length,2,'nobody else changed');
 // Paid with December's salary.
 const december=await salary.calculate({site:'Majri OC',month:'2026-12',user:office});
 const line=december.lines.find(l=>l.number==='2602');
 assert.deepEqual([line.arrear,line.arrearMonths,line.gross],[3000,'November 2026',line.earning+line.earnedOtherIncome+3000]);
 assert.ok(salaryHeads(line).some(h=>h.head==='ARREAR AMOUNT'&&h.value===3000));
 // Deleting it takes it out of December; once December has moved on to RHR nothing changes.
 await refused(salary.deleteArrear({site:'Majri OC',month:'2026-12',reason:'short',user:office}),400);
 assert.equal((await salary.deleteArrear({site:'Majri OC',month:'2026-12',reason:'Revision entered twice',user:office})).arNo,'AR-0001');
 assert.equal((await salary.calculate({site:'Majri OC',month:'2026-12',user:office})).lines.find(l=>l.number==='2602').arrear,0);
 assert.equal((await salary.prepareArrear({site:'Majri OC',month:'2026-12',from:'2026-11',to:'2026-11',arrearDate:'2027-01-02',user:office})).arNo,'AR-0002');
 await salary.save({site:'Majri OC',month:'2026-12',scheme:'FIX',payDate:'2027-01-02',user:office});
 await db.query("UPDATE mis_salary_runs SET status='rhr_passed' WHERE month='2026-12' AND replaced_at IS NULL");
 await refused(salary.deleteArrear({site:'Majri OC',month:'2026-12',reason:'Revision entered twice',user:office}),409,/moved on to approval/);
 assert.ok(november.calcNo);
 const page=source('src/salary-processing.jsx');
 assert.match(page,/Prepare arrear/);assert.match(page,/Delete arrear for given month/);
});

test('salary by scheme (owner, 1 Dec 2026): one calculation per scheme; a month saved before the split stays as it is',async t=>{
 const {db,salary,state,office}=await fixture();
 t.after(()=>db.close());
 await salary.masterSave({site:'Majri OC',lines:[...MASTER,{employeeId:'CMPL9999',scheme:'HPC',skill:'A',ptState:'Maharashtra'}],source:'import',user:office});
 state.locked=true;state.people=[...state.people.slice(0,3),rosterLine('9999',12)];
 const list=await salary.masterList({site:'Majri OC',user:office});
 assert.deepEqual([list.schemes,list.people.find(p=>p.number==='2602').scheme],[{HPC:2,FIX:2,SITE:0,NONE:0},'FIX'],'the master says each person\'s scheme and counts them');
 // A calculation saved before the split (both schemes in one) is scheme ALL: it holds the month until it is deleted.
 await salary.calculate({site:'Majri OC',month:'2026-11',user:office});
 await db.query(`INSERT INTO mis_salary_runs(calc_no,site_key,site,month,pay_date,lines,totals,saved_by) VALUES('SC-0900','majri ob','Majri OC','2026-11','2026-12-02','[{"number":"8812"}]'::jsonb,'{"employees":1,"hpc":1,"fixed":0}'::jsonb,'office.hr')`);
 const hpc=await salary.calculate({site:'Majri OC',month:'2026-11',scheme:'HPC',user:office});
 assert.deepEqual([hpc.combined.calcNo,hpc.combined.scheme,hpc.saved],['SC-0900','ALL',null]);
 await refused(salary.save({site:'Majri OC',month:'2026-11',scheme:'HPC',payDate:'2026-12-02',user:office}),409,/SC-0900 holds the salary of both schemes[^]*Delete it first/);
 assert.deepEqual((await salary.overview({month:'2026-11',user:office})).sites[0].runs.ALL.schemes,'HPC 1 · Non-HPC 0');
 // Other income is closed by the calculation the person is paid in.
 await db.query("UPDATE mis_salary_runs SET status='rhr_passed' WHERE calc_no='SC-0900'");
 await refused(salary.adjustmentSave({site:'Majri OC',month:'2026-11',number:'2602',body:{otherIncome:100,remark:'Arrears'},user:office}),409,/SC-0900/);
 await db.query("UPDATE mis_salary_runs SET status='saved' WHERE calc_no='SC-0900'");
 await salary.remove({site:'Majri OC',month:'2026-11',scheme:'ALL',reason:'Split by scheme now',user:office});
 const hpcRun=await salary.save({site:'Majri OC',month:'2026-11',scheme:'HPC',payDate:'2026-12-02',user:office});
 // Once HPC has moved on, a Non-HPC person's other income can still change; an HPC person's cannot.
 await db.query("UPDATE mis_salary_runs SET status='rhr_passed' WHERE calc_no=$1",[hpcRun.calcNo]);
 await salary.adjustmentSave({site:'Majri OC',month:'2026-11',number:'2602',body:{otherIncome:100,remark:'Arrears'},user:office});
 await refused(salary.adjustmentSave({site:'Majri OC',month:'2026-11',number:'8812',body:{otherIncome:100,remark:'Arrears'},user:office}),409,new RegExp(hpcRun.calcNo));
 const fix=await salary.save({site:'Majri OC',month:'2026-11',scheme:'FIX',payDate:'2026-12-02',user:office});
 const fixLines=(await salary.run({calcNo:fix.calcNo,user:office})).lines;
 assert.deepEqual([fix.totals.employees,fixLines.find(l=>l.number==='2602').otherIncome],[2,100],'the Non-HPC sheet takes the entry made after HPC moved on');
 assert.equal((await db.query("SELECT count(*)::int AS n FROM mis_salary_runs WHERE month='2026-11' AND replaced_at IS NULL")).rows[0].n,2,'HPC and Non-HPC, one each');
});

test('readiness by scheme (owner, 1 Dec 2026): a scheme that is all right processes; Scheme not set is never processed',async t=>{
 assert.deepEqual(schemeReadiness({locked:false,employees:5}).state,'blocked');
 assert.match(schemeReadiness({locked:false,employees:5}).reason,/not locked/);
 assert.match(schemeReadiness({locked:true,employees:5,missing:2}).reason,/2 people with payable days and missing salary details/);
 assert.deepEqual([schemeReadiness({locked:true,employees:0}).state,schemeReadiness({locked:true,employees:3,toPay:1500}).state],['empty','ready']);
 assert.equal(schemeReadiness({locked:true,employees:3,run:{calcNo:'SC-0001',stage:'With RHR for review'}}).reason,'Saved as SC-0001 · With RHR for review');
 assert.match(schemeReadiness({locked:true,employees:3,combined:{calcNo:'SC-0900'}}).reason,/SC-0900 holds both schemes/);
 const {db,salary,state,office}=await fixture();
 t.after(()=>db.close());
 // 8812 HPC and 2602, 3301 Non-HPC on the master; 9999 has payable days and no scheme.
 await salary.masterSave({site:'Majri OC',lines:[MASTER[0],MASTER[1]],source:'import',user:office});
 state.people=[...state.people.slice(0,3),rosterLine('9999',12)];
 let r=await salary.readiness({site:'Majri OC',month:'2026-11',user:office});
 assert.deepEqual([r.schemes.HPC.state,r.schemes.FIX.state,r.noScheme.withDays],['blocked','blocked',2],'roster not locked; 3301 and 9999 have no salary master line');
 state.locked=true;
 r=await salary.readiness({site:'Majri OC',month:'2026-11',user:office});
 assert.deepEqual([r.schemes.HPC.state,r.schemes.HPC.employees,r.schemes.FIX.state,r.noScheme.people.map(p=>p.employeeId).sort()],['ready',1,'ready',['CMPL3301','CMPL9999']],'HPC ready; Non-HPC ready for 2602; the people with no scheme are counted apart and not processed');
 const hpc=await salary.save({site:'Majri OC',month:'2026-11',scheme:'HPC',payDate:'2026-12-02',user:office});
 r=await salary.readiness({site:'Majri OC',month:'2026-11',user:office});
 assert.deepEqual([r.schemes.HPC.state,r.schemes.HPC.run.calcNo,r.schemes.FIX.state],['saved',hpc.calcNo,'ready']);
 await refused(salary.save({site:'Majri OC',month:'2026-11',scheme:'NONE',payDate:'2026-12-02',user:office}),400,/HPC or Non-HPC/);
 const page=source('src/salary-processing.jsx');
 assert.match(page,/\/api\/salary\/readiness\?site=/);
 assert.match(page,/Salary is not processed for these/);
});

// Re-run salary (owner, 5 Dec 2026): a sheet worked out without writing, and a run written inside a transaction the caller owns.
test('sheetOf with write false reads the master as it would be built and writes nothing; calculate answers the same',async t=>{
 let hrAnswer={people:[{number:'8812',bankName:'SBI',accountNo:'38200114567',ifsc:'SBIN0010455',pan:'',uan:'',scheme:'',skill:'',fixedSalary:0,ptState:''}]};
 const {db,salary,state,office,admin}=await fixture({hrDetails:async()=>hrAnswer});
 t.after(()=>db.close());
 await salary.rulesSave({rules:[{designation:'DUMPER OPERATOR',scheme:'HPC',skill:'C'}],user:admin});
 state.locked=true;
 const count=async table=>(await db.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;
 const given={site:'Majri OC',month:'2026-11',scheme:'HPC',people:state.people,locked:true,rosterLockedAt:'2026-12-01T10:00:00.000Z'};
 const peek=await salary.sheetOf({...given,write:false});
 assert.deepEqual([await count('mis_salary_master'),await count('mis_salary_master_log')],[0,0],'nothing written to the salary master');
 assert.deepEqual(peek.lines.map(l=>l.employeeId),['CMPL8812'],'the planned line of the person with no master line is used');
 const real=await salary.calculate({site:'Majri OC',month:'2026-11',scheme:'HPC',user:office});
 assert.equal(await count('mis_salary_master'),1,'calculate still builds the line');
 assert.deepEqual(peek,real,'the same sheet');
 assert.deepEqual((await salary.sheetOf({...given,write:true})).lines,real.lines);
});

test('sheetOf ignoreOtherSchemes: a person on the other scheme\'s live run goes by the master alone',async t=>{
 const {db,salary,state,office}=await fixture();
 t.after(()=>db.close());
 await salary.masterSave({site:'Majri OC',lines:MASTER,source:'import',user:office});
 state.locked=true;
 await salary.save({site:'Majri OC',month:'2026-11',scheme:'HPC',payDate:'2026-12-02',user:office});
 await salary.masterSave({site:'Majri OC',lines:[{...MASTER[0],scheme:'FIX',skill:'C',fixedSalary:30000}],user:office});
 const given={site:'Majri OC',month:'2026-11',scheme:'FIX',people:state.people,locked:true,rosterLockedAt:'2026-12-01T10:00:00.000Z'};
 const by=await salary.sheetOf(given),ignoring=await salary.sheetOf({...given,ignoreOtherSchemes:true});
 assert.deepEqual([by.elsewhere.map(p=>p.employeeId),by.lines.some(l=>l.number==='8812')],[['CMPL8812'],false]);
 assert.deepEqual([ignoring.elsewhere,ignoring.lines.some(l=>l.number==='8812')],[[],true]);
 assert.deepEqual([ignoring.saved,ignoring.rosterLockedAt,ignoring.locked],[null,'2026-12-01T10:00:00.000Z',true],'saved still comes from the live runs');
 assert.equal((await salary.liveRunsFor(db,'majri ob','2026-11')).length,1);
});

test('writeRun writes inside the given transaction and moveRunLock moves a run\'s roster lock',async t=>{
 const {db,salary,state,office}=await fixture();
 t.after(()=>db.close());
 await salary.masterSave({site:'Majri OC',lines:MASTER,source:'import',user:office});
 state.locked=true;
 const sheet=await salary.calculate({site:'Majri OC',month:'2026-11',scheme:'HPC',user:office});
 const runs=async()=>(await db.query('SELECT id,calc_no,replaced_at,roster_locked_at FROM mis_salary_runs ORDER BY id')).rows;
 const args={site:'Majri OC',siteKey:'majri ob',month:'2026-11',scheme:'HPC',payDate:'2026-12-02',sheet,by:{login:'office.hr',name:'Office HR'},old:null};
 await db.exec('BEGIN');
 const inside=await salary.writeRun(db,args);
 assert.deepEqual([inside.calcNo,inside.replaced,(await runs()).length],['SC-0001','',1]);
 await db.exec('ROLLBACK');
 assert.deepEqual(await runs(),[],'rolled back: no run is left');
 await db.exec('BEGIN');
 const first=await salary.writeRun(db,args),old=(await salary.liveRunsFor(db,'majri ob','2026-11'))[0];
 const second=await salary.writeRun(db,{...args,old,rerun:{reason:'Rule changed'}});
 await db.exec('COMMIT');
 assert.deepEqual([second.replaced,first.calcNo===second.calcNo,(await runs()).filter(r=>!r.replaced_at).length],[first.calcNo,false,1]);
 await salary.moveRunLock(db,{runId:old.id,rosterLockedAt:'2026-12-04T00:00:00.000Z'});
 assert.equal(new Date((await runs())[0].roster_locked_at).toISOString(),'2026-12-04T00:00:00.000Z');
});

test('Non-HPC by the LPC rule with the skill category from HR Pulse (owner, 7 Dec 2026): A-Basic, B-Other allowance, EPF on A-Basic',()=>{
 const master=fixed('',30000);
 // The owner's note: 30,000 ÷ 1,409 = 21.29 → 21 days; A-Basic 29,589, B 411; EPF on A-Basic, fixed ₹3,000 above ₹25,000.
 const note=salaryLine({month:'2026-11',master,roster:{payableDays:30},wageSkill:'c'});
 assert.deepEqual([note.skill,note.rate,note.unitDays,note.basicDays,note.basic,note.otherAllowance,note.pfWage,note.epf],['C',1409,21.29,21,29589,411,29589,3000]);
 // CMPL3482 (owner's sheet P-1): earned ₹3,083, category B ₹1,375 → 2 days, A-Basic ₹2,750, B ₹333, PF ₹330 (it was ₹370 on ₹3,083).
 const abhay=salaryLine({month:'2026-11',master:fixed('',30830),roster:{payableDays:3},wageSkill:'B'});
 assert.deepEqual([abhay.earning,abhay.basicDays,abhay.basic,abhay.otherAllowance,abhay.pfWage,abhay.epf,abhay.gross],[3083,2,2750,333,2750,330,3083]);
 const before=salaryLine({month:'2026-11',master:fixed('',30830),roster:{payableDays:3}});
 assert.deepEqual([before.basic,before.otherAllowance,before.epf,before.gross],[3083,0,370,3083],'no category from HR Pulse: the earned salary is the Basic, as before');
 assert.equal(abhay.net-before.net,40,'only the PF changes: net up by ₹40');
 const site=salaryLine({month:'2026-11',master:fixed('',30000,{scheme:'SITE'}),roster:{payableDays:30},wageSkill:'C'});
 assert.deepEqual([site.basic,site.otherAllowance],[29589,411],'Site Staff too');
 assert.equal(salaryLine({month:'2026-11',master:fixed('',30000),roster:{payableDays:30},wageSkill:'X'}).basic,30000,'an unknown category gives no rate');
 const hpcLine=salaryLine({month:'2026-11',master:hpc('C'),roster:{payableDays:30},wageSkill:'A'});
 assert.deepEqual([hpcLine.rate,hpcLine.basicDays,hpcLine.basic,hpcLine.otherAllowance],[1409,26,36634,5636],'HPC is unchanged: its own category, 26 + x');
});

test('the sheet takes the Non-HPC wage rate from the skill category HR Pulse sends (LPC rule in Salary Processing)',async t=>{
 const {db,salary,office}=await fixture({hrDetails:async()=>({people:[{number:'2602',scheme:'FIX',skill:'B'}]})});
 t.after(()=>db.close());
 await salary.masterSave({site:'Majri OC',lines:MASTER,source:'import',user:office});
 const line=(await salary.calculate({site:'Majri OC',month:'2026-11',scheme:'FIX',user:office})).lines.find(p=>p.number==='2602');
 // ₹28,000 for 30 of 30 days, category B ₹1,375: 20.36 → 20 days, A-Basic ₹27,500, B-Other allowance ₹500, EPF on ₹25,000 → ₹3,000.
 assert.deepEqual([line.skill,line.rate,line.unitDays,line.basicDays,line.basic,line.otherAllowance,line.pfWage,line.epf],['B',1375,20.36,20,27500,500,27500,3000]);
});

test('PH not worked but paid (PH-P) is ex-gratia, never in gross, PF or PT, HPC and Non-HPC (owner, 7 Dec 2026)',()=>{
 // November (30 days), Maharashtra: 29 days present and the PH of 8 Nov not worked, present on 7 Nov: 1 PH-P.
 const roster={payableDays:30,phPaid:1,phWorkedDays:0,otDays:0};
 const hpc=salaryLine({month:'2026-11',master:{scheme:'HPC',skill:'C',fixedSalary:0,ptState:'Maharashtra',messUnit:'day',messAmount:100,pfApplicable:true},roster,otPaid:false});
 assert.deepEqual([hpc.payableDays,hpc.earning,hpc.basicDays,hpc.basic,hpc.otherAllowance,hpc.gross,hpc.exGratia,hpc.phDays,hpc.phPaidDays,hpc.totalDays,hpc.mess],
  [29,1409*29,26,1409*26,1409*3,1409*29,1409,1,1,30,2900],'HPC: 29 days in the salary, the PH-P at the wage rate as ex-gratia');
 assert.equal(hpc.toPay,hpc.net+1409);
 const non=salaryLine({month:'2026-11',master:{scheme:'FIX',skill:'',fixedSalary:30000,ptState:'Maharashtra',messUnit:'none',messAmount:0,pfApplicable:true},roster,wageSkill:'C',otPaid:false});
 // LPC on the salary only: 29,000 ÷ 1,409 = 20.58 → 20 days, A-Basic 28,180, EPF fixed 3,000; PT on gross 29,000.
 assert.deepEqual([non.payableDays,non.earning,non.basicDays,non.basic,non.gross,non.epf,non.pt,non.exGratia,non.totalDays],[29,29000,20,28180,29000,3000,200,1000,30]);
 // A PH worked is unchanged: one day in the salary, one in ex-gratia.
 const worked=salaryLine({month:'2026-11',master:{scheme:'FIX',skill:'',fixedSalary:30000,ptState:'None',messUnit:'none',messAmount:0,pfApplicable:true},roster:{payableDays:30,phPaid:0,phWorkedDays:1,otDays:0},otPaid:false});
 assert.deepEqual([worked.payableDays,worked.earning,worked.exGratia,worked.phPaidDays,worked.totalDays],[30,30000,1000,0,31]);
 // An arrear of a line saved with PH-P in ex-gratia revises it on the same days.
 const line=salaryLine({month:'2026-11',master:{scheme:'FIX',skill:'',fixedSalary:30000,ptState:'None',messUnit:'none',messAmount:0,pfApplicable:true},roster,otPaid:false});
 const arrear=arrearMonth({master:{scheme:'FIX',skill:'',fixedSalary:33000,ptState:'None',messUnit:'none',messAmount:0,pfApplicable:true},paid:line,month:'2026-11'});
 assert.equal(arrear.amount,3000,'30 paid days (29 salary + 1 PH-P ex-gratia) × ₹100 more a day');
 assert.ok(salaryHeads(hpc).some(h=>h.head==='PH NOT WORKED (EX-GRATIA DAYS)'&&h.value===1));
});
