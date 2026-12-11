// Salary approval, payroll steps 4, 9 and 10 (owner, 28 Nov 2026), from his payroll deck:
//   - the saved sheet passes Office HR → RHR → Director; each step is kept with the time and the user's name;
//   - RHR holds only the exceptions, each with a remark, and saves once: every salary not on hold passes;
//   - "Only a Director can release it, by OTP"; the Director may hold more, and approves;
//   - any level can send the sheet back with a remark; nothing changes after approval, a change needs approval again;
//   - an MIS administrator never reviews or approves ("It is only up to the director").
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {STAGE,TRAIL,NAMED_DIRECTORS,salaryRole,reviewSheet,subTotal,hasTurn,holdRefusal,removeRefusal,releaseRefusal,passRefusal,approveRefusal,returnTargets,checkReturn,checkReopen,staleRefusal,releaseOtpText,reopenOtpText} from '../shared/salary-approval.mjs';
import {createSalary} from '../server/routes/salary.mjs';
import {createSalaryApproval,registerSalaryApproval} from '../server/routes/salary-approval.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';

const source=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const APPROVERS=[{level:1,scope:'Majri OC',login:'site.hr'},{level:2,scope:'Majri OC',login:'office.hr'},{level:3,scope:'WCL',login:'rhr.wcl'},{level:4,scope:'*',login:'director.one'},{level:4,scope:'*',login:'director.two'}];
const RHR={rhr:true,view:true},DIRECTOR={director:true,view:true},OFFICE={officeHr:true,view:true,prepare:true};

test('who does what: Office HR prepares, RHR reviews, a Director approves, an MIS administrator only reads the review',()=>{
 const role=(login,admin=false)=>salaryRole(APPROVERS,login,'Majri OC',admin);
 assert.deepEqual([role('office.hr').prepare,role('office.hr').rhr,role('RHR.WCL').rhr,role('director.one').director,role('site.hr').view,role('maker1').view],[true,false,true,true,false,false]);
 const admin=role('mis.admin',true);
 assert.deepEqual([admin.view,admin.prepare,admin.rhr,admin.director],[true,true,false,false]);
 for(const status of Object.keys(STAGE))assert.equal(hasTurn(status,admin),false,'an administrator has no turn at '+status);
 assert.deepEqual([hasTurn('saved',RHR),hasTurn('saved',DIRECTOR),hasTurn('rhr_passed',DIRECTOR),hasTurn('rhr_passed',RHR),hasTurn('approved',DIRECTOR),hasTurn('returned',RHR)],[true,false,true,false,false,false]);
 assert.equal(salaryRole(APPROVERS,'rhr.wcl','Sasti OC').rhr,true,'RHR of the region');
});

test('the review sheet: reviewed, on hold with its amount, passing with its amount',()=>{
 const lines=[{employeeId:'CMPL1',number:'1',name:'A',gross:34200,deductions:5880,net:28320,exGratia:1500,toPay:29820,epf:3000,accountNo:'1'},
  {employeeId:'CMPL2',number:'2',name:'B',gross:31450,deductions:5410,net:26040,exGratia:1500,toPay:27540},{employeeId:'CMPL3',number:'3',name:'C',gross:26300,deductions:4520,net:21780,exGratia:1000,toPay:22780,bankProblem:'No account no.'}];
 const sheet=reviewSheet(lines,[{number:'2',remark:'Attendance query',role:'RHR'}]);
 assert.deepEqual(sheet.summary,{employees:3,onHold:1,holdAmount:27540,passing:2,passAmount:52600,passNet:50100,heldByRhr:1,heldByDirector:0,noBank:1});
 assert.deepEqual([sheet.rows[1].hold.remark,sheet.rows[0].hold,Object.hasOwn(sheet.rows[0],'epf'),Object.hasOwn(sheet.rows[0],'accountNo')],['Attendance query',null,false,false],'the reviewer gets the deck\'s columns, no salary breakup');
 assert.deepEqual(subTotal(sheet.rows),{gross:91950,deductions:15810,net:76140,exGratia:4000,toPay:80140});
});

test('a hold needs a remark and the turn; it is taken off only by the one who placed it, until the sheet moves on',()=>{
 assert.equal(holdRefusal({status:'saved',role:RHR,remark:'Attendance query',onSheet:true,held:false}),'');
 assert.match(holdRefusal({status:'saved',role:RHR,remark:'  ok ',onSheet:true,held:false}),/hold remark \(at least 5 letters\)/);
 assert.match(holdRefusal({status:'saved',role:DIRECTOR,remark:'Docs pending',onSheet:true}),/with RHR for review/);
 assert.match(holdRefusal({status:'saved',role:OFFICE,remark:'Docs pending',onSheet:true}),/Only the RHR/);
 assert.match(holdRefusal({status:'rhr_passed',role:RHR,remark:'Docs pending',onSheet:true}),/with the Director/);
 assert.match(holdRefusal({status:'approved',role:DIRECTOR,remark:'Docs pending',onSheet:true}),/Nothing changes after approval/);
 assert.match(holdRefusal({status:'saved',role:RHR,remark:'Docs pending',onSheet:true,held:true}),/already on hold/);
 assert.match(holdRefusal({status:'saved',role:RHR,remark:'Docs pending',onSheet:false}),/not on the salary sheet/);
 const mine={byLogin:'rhr.wcl',fixed:false};
 assert.equal(removeRefusal({status:'saved',role:RHR,hold:mine,login:'RHR.wcl'}),'');
 assert.match(removeRefusal({status:'saved',role:RHR,hold:{...mine,fixed:true},login:'rhr.wcl'}),/Only a Director can release it, with an OTP/);
 assert.match(removeRefusal({status:'saved',role:RHR,hold:mine,login:'rhr.other'}),/Only a Director can release it/);
 assert.match(removeRefusal({status:'rhr_passed',role:DIRECTOR,hold:{byLogin:'director.one',fixed:false},login:'director.two'}),/with an OTP/,'one Director does not take off another\'s hold without the OTP');
 assert.equal(releaseRefusal({status:'rhr_passed',role:DIRECTOR,hold:mine}),'');
 assert.match(releaseRefusal({status:'saved',role:RHR,hold:mine}),/released by the Director/);
 assert.match(releaseRefusal({status:'rhr_passed',role:RHR,hold:mine}),/Only a Director/);
 assert.match(releaseRefusal({status:'approved',role:DIRECTOR,hold:mine}),/hold salary ledger/);
});

test('pass, approve, send back and open again',()=>{
 assert.deepEqual([passRefusal({status:'saved',role:RHR}),approveRefusal({status:'rhr_passed',role:DIRECTOR})],['','']);
 assert.match(passRefusal({status:'saved',role:DIRECTOR}),/Only the RHR/);
 assert.match(passRefusal({status:'rhr_passed',role:RHR}),/already passed/);
 assert.match(approveRefusal({status:'saved',role:DIRECTOR}),/once RHR has reviewed/);
 assert.match(approveRefusal({status:'approved',role:DIRECTOR}),/already approved/);
 assert.deepEqual([returnTargets('saved',RHR),returnTargets('rhr_passed',DIRECTOR),returnTargets('rhr_passed',RHR),returnTargets('approved',DIRECTOR)],[['office'],['rhr','office'],[],[]]);
 assert.deepEqual(checkReturn({status:'saved',role:RHR,remark:'Mess deduction is missing for three people'}),{to:'office',toLabel:'Office HR',status:'returned',remark:'Mess deduction is missing for three people'});
 assert.match(checkReturn({status:'saved',role:RHR,remark:'redo'}).error,/at least 10 letters/);
 assert.match(checkReturn({status:'rhr_passed',role:DIRECTOR,remark:'Check the holds again please'}).error,/RHR or Office HR/);
 assert.deepEqual([checkReturn({status:'rhr_passed',role:DIRECTOR,to:'rhr',remark:'Check the holds again please'}).status,checkReturn({status:'rhr_passed',role:DIRECTOR,to:'office',remark:'Check the holds again please'}).status],['saved','returned']);
 assert.match(checkReturn({status:'approved',role:DIRECTOR,to:'rhr',remark:'Check the holds again please'}).error,/opens it again with an OTP/);
 assert.deepEqual(checkReopen({status:'approved',role:OFFICE,reason:'One advance was entered twice'}),{reason:'One advance was entered twice'});
 assert.match(checkReopen({status:'rhr_passed',role:DIRECTOR,reason:'One advance was entered twice'}).error,/Only an approved sheet/);
 assert.match(checkReopen({status:'approved',role:DIRECTOR,reason:'oops'}).error,/at least 10 letters/);
 const at={calcNo:'SC-0004',site:'Majri OC',month:'2026-11',savedLock:'2026-12-01T10:00:00.000Z'};
 assert.equal(staleRefusal({...at,liveLock:new Date('2026-12-01T10:00:00Z')}),'');
 assert.match(staleRefusal({...at,liveLock:null}),/was unlocked after SC-0004 was saved/);
 assert.match(staleRefusal({...at,liveLock:'2026-12-03T08:00:00.000Z'}),/unlocked and locked again after SC-0004 was saved/);
 assert.match(releaseOtpText({site:'Majri OC',month:'2026-11',calcNo:'SC-0004',employeeId:'CMPL2602',name:'Anita Wankhede',toPay:27540,remark:'Attendance query',heldBy:'RHR, RHR',requestedBy:'Director One',otp:'123456',minutes:10}),
  /Anita Wankhede \(CMPL2602\) at Majri OC · November 2026 · SC-0004\.\nTo pay: ₹27,540\nHold remark: Attendance query[^]*OTP: 123456/);
 assert.match(reopenOtpText({site:'Majri OC',month:'2026-11',calcNo:'SC-0004',requestedBy:'Office HR',reason:'One advance was entered twice',otp:'654321',minutes:10}),/approved salary sheet SC-0004[^]*approved again/);
 for(const action of ['saved','held','hold-removed','release-asked','released','rhr-passed','sent-back','approved','reopen-asked','reopened'])assert.ok(TRAIL[action],action);
});

const PEOPLE=[{number:'8812',name:'Ramesh Yadav',designation:'Dumper Operator'},{number:'2602',name:'Anita Wankhede',designation:'Store keeper'},{number:'3301',name:'Prakash Rao',designation:'Supervisor'}];
const MASTER=[{employeeId:'CMPL8812',scheme:'FIX',skill:'C',fixedSalary:42270,ptState:'Maharashtra',bankName:'SBI',accountNo:'38200114567',ifsc:'SBIN0010455'},
 {employeeId:'CMPL2602',scheme:'FIX',skill:'B',fixedSalary:28000,ptState:'Maharashtra',bankName:'Axis Bank',accountNo:'921010045518812',ifsc:'UTIB0001720'},
 {employeeId:'CMPL3301',scheme:'FIX',skill:'D',fixedSalary:60000,ptState:'Maharashtra',bankName:'ICICI Bank',accountNo:'012301508877',ifsc:'ICIC0000123'}];
const fixture=async(extra={})=>{
 const db=new PGlite();
 const query=(sql,params)=>!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);
 const pool={query,connect:async()=>({query,release(){}})};
 const state={lockedAt:'2026-12-01T10:00:00.000Z'},clock={now:Date.parse('2026-12-02T06:00:00Z')},otps=[];
 const people=PEOPLE.map(p=>({employeeId:'CMPL'+p.number,number:p.number,name:p.name,designation:p.designation,category:'staff',payableDays:30,otDays:0,phWorkedDays:0}));
 const roster={monthLocked:async()=>state.lockedAt?'locked':'',
  siteRoster:async({site,month})=>state.lockedAt?{site,month,locked:true,lockedAt:state.lockedAt,salary:people}:{site,month,locked:false,state:{},people:people.map(p=>({...p,counts:{P:30}}))}};
 const approvers=async()=>APPROVERS;
 const salary=createSalary({pool,roster,approvers,now:()=>clock.now,readIndex:async()=>({byNumber:new Map(PEOPLE.map(p=>[p.number,[{...p,master:'Employee master',listed:true,siteKeys:['majri ob']}]]))})});
 const approval=createSalaryApproval({pool,salary,roster,approvers,now:()=>clock.now,deliverOtp:async({logins,message,otp,eventKey})=>{otps.push({logins,message,otp,eventKey});return {sentTo:logins,channels:['telegram'],failures:[]};},...extra});
 const user=(login,name,administrator=false)=>({login,name,administrator});
 const who={office:user('office.hr','Office HR'),rhr:user('rhr.wcl','RHR West'),d1:user('director.one','Director One'),d2:user('director.two','Director Two'),admin:user('mis.admin','Admin',true),maker:user('maker1','Maker')};
 const at={site:'Majri OC',month:'2026-11',scheme:'FIX'};
 await salary.masterSave({site:'Majri OC',lines:MASTER,user:who.office});
 const save=async()=>(await salary.save({...at,payDate:'2026-12-02',user:who.office})).calcNo;
 const tick=(minutes=2)=>{clock.now+=minutes*60000;};
 return {db,pool,salary,approval,state,clock,otps,who,at,save,tick};
};
const refused=(promise,status,pattern)=>assert.rejects(promise,error=>{assert.equal(error.status,status,error.message);if(pattern)assert.match(error.message,pattern);return true;});

test('step 9: RHR reviews the saved sheet, holds the exceptions with a remark and saves once; the rest passes to the Director',async t=>{
 const {db,salary,approval,who,at,save,tick}=await fixture();
 t.after(()=>db.close());
 const empty=await approval.review({...at,user:who.rhr});
 assert.deepEqual([empty.run,empty.trail],[null,[]],'nothing to review until Office HR saves');
 await refused(approval.review({...at,user:who.maker}),403,/not given to your login/);
 const first=await save();
 const open=await approval.review({...at,user:who.rhr});
 assert.deepEqual([open.run.calcNo,open.run.status,open.run.stage,open.run.turn,open.can.hold,open.can.pass,open.can.approve,open.can.returnTo],[first,'saved','With RHR for review','RHR',true,true,false,['office']]);
 assert.deepEqual([open.summary.employees,open.summary.onHold,open.summary.passing,open.summary.passAmount],[3,0,3,open.rows.reduce((sum,r)=>sum+r.toPay,0)]);
 const office=await approval.review({...at,user:who.office});
 assert.deepEqual([office.can.hold,office.can.pass,office.can.returnTo],[false,false,[]],'Office HR sees where the sheet is and cannot act on it');
 // Only the RHR holds now, and each hold needs a remark.
 for(const user of [who.office,who.d1,who.admin])await refused(approval.hold({...at,calcNo:first,number:'2602',remark:'Attendance query',user}),403,/Only the RHR/);
 await refused(approval.hold({...at,calcNo:first,number:'2602',remark:'',user:who.rhr}),400,/hold remark/);
 await refused(approval.hold({...at,calcNo:first,number:'7777',remark:'Attendance query',user:who.rhr}),409,/not on the salary sheet/);
 const held=await approval.hold({...at,calcNo:first,number:'CMPL2602',remark:'Attendance query',user:who.rhr});
 assert.deepEqual([held.employeeId,held.name,held.role,held.remark],['CMPL2602','Anita Wankhede','RHR','Attendance query']);
 await refused(approval.hold({...at,calcNo:first,number:'2602',remark:'Docs pending',user:who.rhr}),409,/already on hold/);
 // A slip is corrected by the one who placed the hold, before the sheet moves on.
 await approval.hold({...at,calcNo:first,number:'8812',remark:'Pressed by mistake',user:who.rhr});
 assert.equal((await approval.review({...at,user:who.rhr})).rows.find(r=>r.number==='8812').hold.mine,true);
 await approval.unhold({...at,calcNo:first,number:'8812',user:who.rhr});
 await refused(approval.unhold({...at,calcNo:first,number:'8812',user:who.rhr}),409,/not on hold/);
 // Office HR may still save again before RHR passes; the hold stands, and the stale sheet is refused.
 tick();
 const second=await save();
 await refused(approval.pass({...at,calcNo:first,user:who.rhr}),409,new RegExp(`saved again as ${second}`));
 await refused(approval.pass({...at,calcNo:'',user:who.rhr}),400,/Open the salary sheet again/);
 const review=await approval.review({...at,user:who.rhr});
 assert.deepEqual([review.run.calcNo,review.summary.onHold,review.summary.passing,review.summary.heldByRhr],[second,1,2,1]);
 await refused(approval.pass({...at,calcNo:second,user:who.d1}),403,/Only the RHR/);
 tick();
 const passed=await approval.pass({...at,calcNo:second,user:who.rhr});
 assert.deepEqual([passed.status,passed.stage,passed.passing,passed.onHold,passed.holdAmount],['rhr_passed','With the Director for approval',2,1,review.rows.find(r=>r.number==='2602').toPay]);
 await refused(approval.pass({...at,calcNo:second,user:who.rhr}),409,/already passed/);
 // Once it has passed, RHR cannot take the hold off and Office HR cannot change the sheet.
 await refused(approval.unhold({...at,calcNo:second,number:'2602',user:who.rhr}),403,/with the Director/);
 await refused(approval.hold({...at,calcNo:second,number:'3301',remark:'Docs pending',user:who.rhr}),403,/with the Director/);
 await refused(salary.save({...at,payDate:'2026-12-03',user:who.office}),409,/moved on to approval \(With the Director for approval\)/);
 await refused(salary.adjustmentSave({...at,number:'8812',body:{otherIncome:500,remark:'Arrears'},user:who.office}),409,/has to come back to Office HR/);
 const trail=(await approval.review({...at,user:who.rhr})).trail;
 assert.deepEqual(trail.map(step=>[step.action,step.calcNo,step.by,step.role,step.employeeId]),[['saved',first,'Office HR','',''],['held',first,'RHR West','RHR','CMPL2602'],['held',first,'RHR West','RHR','CMPL8812'],['hold-removed',first,'RHR West','RHR','CMPL8812'],
  ['saved',second,'Office HR','',''],['rhr-passed',second,'RHR West','RHR','']],'one trail, each step with the time and the user');
 assert.ok(trail.every(step=>step.at));
 assert.equal((await salary.overview({month:'2026-11',user:who.office})).sites[0].runs.FIX.stage,'With the Director for approval');
});

test('a bank account that reaches the master after the sheet was saved is put on the saved line, and nobody is held for it',async t=>{
 const {db,salary,approval,who,at,save}=await fixture();
 t.after(()=>db.close());
 const withoutBank={...MASTER[1],bankName:'',accountNo:'',ifsc:''};
 await salary.masterSave({site:'Majri OC',lines:[withoutBank],user:who.office});
 const calcNo=await save();
 const line=async()=>(await salary.run({calcNo,user:who.office})).lines.find(l=>l.number==='2602');
 assert.deepEqual([(await line()).accountNo,(await line()).ifsc],['','']);
 const before=await line();
 const beforeFirst=(await salary.run({calcNo,user:who.office})).lines.find(l=>l.number==='8812');
 // The account arrives; another employee's older saved account is replaced by the current salary-master account too.
 await salary.masterSave({site:'Majri OC',lines:[MASTER[1],{...MASTER[0],accountNo:'99999999999'}],user:who.office});
 const after=await line();
 assert.deepEqual([after.bankName,after.accountNo,after.ifsc,after.bankProblem],['Axis Bank','921010045518812','UTIB0001720','']);
 assert.deepEqual([after.toPay,after.net,after.gross],[before.toPay,before.net,before.gross],'no figure moves');
 assert.equal((await salary.run({calcNo,user:who.office})).lines.find(l=>l.number==='8812').accountNo,'99999999999');
 await approval.pass({...at,calcNo,user:who.rhr});
 const approved=await approval.approve({...at,calcNo,user:who.d1});
 assert.equal(approved.autoHeld,0,'nobody is held for no bank details');
 await salary.masterSave({site:'Majri OC',lines:[{...MASTER[0],bankName:'State Bank of India',accountNo:'11111111111',ifsc:'SBIN0099999'}],user:who.office});
 const afterApproval=(await salary.run({calcNo,user:who.office})).lines.find(l=>l.number==='8812');
 assert.deepEqual([afterApproval.bankName,afterApproval.accountNo,afterApproval.ifsc],['State Bank of India','11111111111','SBIN0099999'],'approved salary takes only the current master bank fields without reopening');
 assert.deepEqual([afterApproval.toPay,afterApproval.net,afterApproval.gross],[beforeFirst.toPay,beforeFirst.net,beforeFirst.gross],'approved salary figures stay fixed');
});

test('the approval itself reads the master for a line saved without a bank account',async t=>{
 const {db,salary,approval,who,at,save}=await fixture();
 t.after(()=>db.close());
 await salary.masterSave({site:'Majri OC',lines:[{...MASTER[1],bankName:'',accountNo:'',ifsc:''}],user:who.office});
 const calcNo=await save();
 await approval.pass({...at,calcNo,user:who.rhr});
 await salary.masterSave({site:'Majri OC',lines:[MASTER[1]],user:who.office});
 const approved=await approval.approve({...at,calcNo,user:who.d1});
 assert.equal(approved.autoHeld,0);
 assert.equal((await salary.run({calcNo,user:who.office})).lines.find(l=>l.number==='2602').accountNo,'921010045518812');
});

test('step 10: the Director holds more, releases a hold only with an OTP, and approves; nothing changes after approval',async t=>{
 const {db,salary,approval,otps,who,at,save,tick}=await fixture();
 t.after(()=>db.close());
 const calcNo=await save();
 await approval.hold({...at,calcNo,number:'2602',remark:'Attendance query',user:who.rhr});
 await refused(approval.approve({...at,calcNo,user:who.d1}),409,/once RHR has reviewed and passed/);
 await refused(approval.requestOtp({...at,calcNo,purpose:'release',number:'2602',user:who.rhr}),409,/released by the Director, once RHR has passed/);
 await approval.pass({...at,calcNo,user:who.rhr});
 const sheet=await approval.review({...at,user:who.d1});
 assert.deepEqual([sheet.run.turn,sheet.can.hold,sheet.can.approve,sheet.can.release,sheet.can.returnTo,sheet.directors],['Director',true,true,true,['rhr','office'],['director.one','director.two',...NAMED_DIRECTORS]]);
 const anita=sheet.rows.find(r=>r.number==='2602');
 assert.deepEqual([anita.hold.remark,anita.hold.role,anita.hold.by,anita.hold.fixed,anita.hold.mine],['Attendance query','RHR','RHR West',true,false],'RHR\'s hold and remark are shown to the Director');
 // The Director holds more; another Director cannot take that hold off without the OTP.
 await approval.hold({...at,calcNo,number:'3301',remark:'KYC pending',user:who.d1});
 await refused(approval.unhold({...at,calcNo,number:'3301',user:who.d2}),409,/Only a Director can release it, with an OTP/);
 await refused(approval.unhold({...at,calcNo,number:'2602',user:who.d1}),409,/Only a Director can release it, with an OTP/);
 // Release of RHR's hold: an OTP to the Directors, with the hold remark.
 for(const user of [who.rhr,who.office,who.admin])await refused(approval.requestOtp({...at,calcNo,purpose:'release',number:'2602',user}),403,/Only a Director/);
 await refused(approval.requestOtp({...at,calcNo,purpose:'release',number:'8812',user:who.d1}),409,/not on hold/);
 await refused(approval.requestOtp({...at,calcNo,purpose:'pay',number:'2602',user:who.d1}),400,/what the OTP is for/);
 const request=await approval.requestOtp({...at,calcNo,purpose:'release',number:'2602',user:who.d1});
 assert.deepEqual([request.purpose,request.number,request.sentTo,request.channels,otps.length],['release','2602',['director.one','director.two',...NAMED_DIRECTORS],['telegram'],1]);
 assert.match(otps[0].message,/Director One asks to release the salary of Anita Wankhede \(CMPL2602\)[^]*Hold remark: Attendance query \(held by RHR West, RHR\)/);
 assert.match(otps[0].eventKey,/^salary-release-otp:/);
 await refused(approval.requestOtp({...at,calcNo,purpose:'release',number:'2602',user:who.d1}),429,/less than a minute ago/);
 assert.equal((await approval.review({...at,user:who.d1})).requests[0].id,request.id);
 const wrong=otps[0].otp==='000000'?'111111':'000000';
 await refused(approval.verifyOtp({id:request.id,otp:otps[0].otp,user:who.rhr}),403,/person who asked, or a Director/);
 await refused(approval.verifyOtp({id:request.id,otp:wrong,user:who.d1}),400,/Wrong OTP\. 4 attempts left/);
 assert.equal((await approval.review({...at,user:who.d1})).summary.onHold,2,'a wrong OTP releases nothing');
 tick();
 const released=await approval.verifyOtp({id:request.id,otp:otps[0].otp,user:who.d2});
 assert.deepEqual([released.purpose,released.employeeId,released.remark,released.directors],['release','CMPL2602','Attendance query',['director.one','director.two',...NAMED_DIRECTORS]]);
 await refused(approval.verifyOtp({id:request.id,otp:otps[0].otp,user:who.d1}),400,/already used/);
 const row=(await db.query("SELECT ended_how,ended_by,otp_id::text AS otp_id FROM mis_salary_holds WHERE employee_number='2602'")).rows[0];
 assert.deepEqual(row,{ended_how:'released',ended_by:'director.one',otp_id:request.id});
 // Approve: every salary not on hold passes for payment.
 for(const user of [who.rhr,who.office,who.admin])await refused(approval.approve({...at,calcNo,user}),403,/Only a Director/);
 tick();
 const approved=await approval.approve({...at,calcNo,user:who.d1});
 const kyc=sheet.rows.find(r=>r.number==='3301').toPay;
 assert.deepEqual([approved.status,approved.stage,approved.passing,approved.onHold,approved.holdAmount,approved.passAmount],['approved','Approved for payment',2,1,kyc,sheet.rows.reduce((sum,r)=>sum+r.toPay,0)-kyc]);
 const after=await approval.review({...at,user:who.d1});
 assert.deepEqual([after.run.approvedBy,after.can.hold,after.can.approve,after.can.release,after.can.returnTo,after.can.reopen,after.rows.find(r=>r.number==='3301').hold.fixed],['Director One',false,false,false,[],true,true]);
 // No post-approval edits.
 await refused(approval.hold({...at,calcNo,number:'8812',remark:'Docs pending',user:who.d1}),403,/Nothing changes after approval/);
 await refused(approval.unhold({...at,calcNo,number:'3301',user:who.d1}),403,/Nothing changes after approval/);
 await refused(approval.sendBack({...at,calcNo,to:'office',remark:'Change the advance please',user:who.d1}),403,/opens it again with an OTP/);
 await refused(approval.requestOtp({...at,calcNo,purpose:'release',number:'3301',user:who.d1}),409,/hold salary ledger/);
 await refused(salary.save({...at,payDate:'2026-12-03',user:who.office}),409,/Approved for payment/);
 assert.match(await approval.approvedFor(at),/approved for payment \(Non-HPC \(Fixed\) SC-0001\)[^]*a Director opens the salary sheet again first/);
 assert.equal(await approval.approvedFor({site:'Sasti OC',month:'2026-11'}),'');
 // A change after approval: the sheet is opened again with a Director's OTP, and approved again.
 await refused(approval.requestOtp({...at,calcNo,purpose:'reopen',reason:'oops',user:who.office}),400,/at least 10 letters/);
 await refused(approval.requestOtp({...at,calcNo,purpose:'reopen',reason:'One advance was entered twice',user:who.maker}),403);
 tick();
 // A waiting request is cancelled by the one who asked (or a Director it went to): its OTP stops working, and a new one can be asked at once.
 const dropped=await approval.requestOtp({...at,calcNo,purpose:'reopen',reason:'One advance was entered twice',user:who.office});
 await refused(approval.cancelOtp({id:dropped.id,user:who.maker}),403,/person who asked, or a Director/);
 assert.equal((await approval.cancelOtp({id:dropped.id,user:who.office})).cancelled,true);
 await refused(approval.verifyOtp({id:dropped.id,otp:otps[1].otp,user:who.office}),400,/cancelled/);
 await refused(approval.cancelOtp({id:dropped.id,user:who.office}),409,/no longer waiting/);
 const reopen=await approval.requestOtp({...at,calcNo,purpose:'reopen',reason:'One advance was entered twice',user:who.office});
 assert.match(otps[2].message,/Office HR asks to open the approved salary sheet SC-0001 of Majri OC · November 2026 again\.\nReason: One advance was entered twice/);
 tick();
 const opened=await approval.verifyOtp({id:reopen.id,otp:otps[2].otp,user:who.office});
 assert.deepEqual([opened.purpose,opened.status,opened.reason],['reopen','rhr_passed','One advance was entered twice']);
 assert.equal(await approval.approvedFor(at),'');
 tick();
 await approval.sendBack({...at,calcNo,to:'office',remark:'One advance was entered twice',user:who.d1});
 tick();
 const again=await save();
 assert.equal(again,'SC-0002');
 const fresh=await approval.review({...at,user:who.rhr});
 assert.deepEqual([fresh.run.status,fresh.summary.onHold,fresh.rows.find(r=>r.number==='3301').hold.role],['saved',1,'Director'],'the Director\'s hold stands on the sheet saved again');
 tick();
 await approval.pass({...at,calcNo:again,user:who.rhr});
 tick();
 assert.equal((await approval.approve({...at,calcNo:again,user:who.d2})).status,'approved');
 const actions=(await approval.review({...at,user:who.d1})).trail.map(step=>step.action);
 assert.deepEqual(actions,['saved','held','rhr-passed','held','release-asked','released','approved','reopen-asked','reopen-asked','reopened','sent-back','saved','rhr-passed','approved']);
 const release=(await approval.review({...at,user:who.d1})).trail.find(step=>step.action==='released');
 assert.deepEqual([release.by,release.employeeId,release.details.approvedBy,release.details.enteredBy,release.details.heldBy],['Director One','CMPL2602',['director.one','director.two',...NAMED_DIRECTORS],'Director Two','RHR West']);
});

test('a re-run takes an approved sheet back (bank lines and loan recoveries withdrawn) and writes its trail',async t=>{
 const calls=[],loans=[],state={exported:''};
 const bank={exportedFor:async()=>state.exported,onApproved:async()=>({bankEmployees:0,bankTotal:0,nothingToPay:0}),onReopened:async(c,run)=>{calls.push(run.calc_no);}};
 const hrLoans={queue:async(c,x)=>{loans.push([x.calcNo,x.action]);}};
 const {db,pool,salary,approval,who,at,save,tick}=await fixture({bank,hrLoans});
 t.after(()=>db.close());
 const calcNo=await save();
 tick();await approval.pass({...at,calcNo,user:who.rhr});
 tick();await approval.approve({...at,calcNo,user:who.d1});
 const run=(await salary.liveRunsFor(pool,'majri ob','2026-11'))[0];
 const by={login:'mohitchadda',name:'Mohit Chadda'},time=new Date('2026-12-03T06:00:00Z');
 loans.length=0;
 state.exported='BF-0001';
 await refused(approval.takeBackForRerun(pool,run,{at:time,by,reason:'OT hard rule',rerunId:'r1'}),409,/BF-0001/);
 assert.deepEqual([calls,loans],[[],[]],'nothing taken back once the bank file went out');
 state.exported='';
 await approval.takeBackForRerun(pool,run,{at:time,by,reason:'OT hard rule',rerunId:'r1'});
 assert.deepEqual([calls,loans],[[calcNo],[[calcNo,'withdraw']]]);
 assert.equal((await pool.query('SELECT status FROM mis_salary_runs WHERE id=$1',[run.id])).rows[0].status,'approved','the status is the job\'s to change');
 await approval.noteRerun(pool,run,{by,at:time,remark:'OT hard rule',details:{rerunId:'r1'}});
 const trail=(await approval.review({...at,user:who.d1})).trail.slice(-2);
 assert.deepEqual(trail.map(s=>[s.action,s.role,s.by,s.details.rerunId]),[['re-run-reopened','Re-run OTP','Mohit Chadda','r1'],['re-run','Re-run OTP','Mohit Chadda','r1']]);
 assert.match(TRAIL['re-run'],/Replaced by the re-run of the month \(OTP of Mohit \/ Manish Chadda\)/);
});

test('step 4: any level sends the sheet back with a remark; Office HR saves again and it is reviewed again',async t=>{
 const {db,salary,approval,otps,who,at,save,tick}=await fixture();
 t.after(()=>db.close());
 const calcNo=await save();
 await refused(approval.sendBack({...at,calcNo,remark:'redo',user:who.rhr}),400,/at least 10 letters/);
 await refused(approval.sendBack({...at,calcNo,remark:'Mess deduction is missing',user:who.office}),403,/Only the RHR/);
 tick();
 const back=await approval.sendBack({...at,calcNo,remark:'Mess deduction is missing',user:who.rhr});
 assert.deepEqual([back.status,back.stage,back.to],['returned','Sent back to Office HR','Office HR']);
 const office=await approval.review({...at,user:who.office});
 assert.deepEqual([office.run.status,office.sentBack.by,office.sentBack.role,office.sentBack.remark,office.sentBack.to],['returned','RHR West','RHR','Mess deduction is missing','Office HR']);
 await refused(approval.pass({...at,calcNo,user:who.rhr}),409,/sent back to Office HR/);
 await refused(approval.hold({...at,calcNo,number:'2602',remark:'Docs pending',user:who.rhr}),403,/comes for review again once Office HR saves/);
 // Back with Office HR: the entries open again, and the saved sheet goes to RHR again.
 await salary.adjustmentSave({...at,number:'8812',body:{otherDeduction:4500,remark:'Mess for November'},user:who.office});
 tick();
 const second=await save();
 const again=await approval.review({...at,user:who.rhr});
 assert.deepEqual([again.run.calcNo,again.run.status,again.sentBack,again.can.pass],[second,'saved',null,true]);
 await approval.hold({...at,calcNo:second,number:'2602',remark:'Docs pending',user:who.rhr});
 await approval.pass({...at,calcNo:second,user:who.rhr});
 // The Director sends it back to RHR: the holds stand, an OTP asked meanwhile lapses, RHR passes again.
 await refused(approval.sendBack({...at,calcNo:second,remark:'Check the holds again please',user:who.d1}),400,/RHR or Office HR/);
 const asked=await approval.requestOtp({...at,calcNo:second,purpose:'release',number:'2602',user:who.d1});
 tick();
 const toRhr=await approval.sendBack({...at,calcNo:second,to:'rhr',remark:'Check the holds again please',user:who.d1});
 assert.deepEqual([toRhr.status,toRhr.to],['saved','RHR']);
 await refused(approval.verifyOtp({id:asked.id,otp:otps[0].otp,user:who.d1}),400,/cancelled/);
 const rhr=await approval.review({...at,user:who.rhr});
 assert.deepEqual([rhr.sentBack.by,rhr.sentBack.to,rhr.summary.onHold,rhr.rows.find(r=>r.number==='2602').hold.fixed],['Director One','RHR',1,true]);
 await refused(approval.unhold({...at,calcNo:second,number:'2602',user:who.rhr}),409,/Only a Director can release it, with an OTP/);
 await approval.pass({...at,calcNo:second,user:who.rhr});
 assert.equal((await approval.review({...at,user:who.d1})).sentBack,null);
});

test('a sheet made from a roster that was unlocked since cannot pass or be approved',async t=>{
 const {db,approval,state,who,at,save}=await fixture();
 t.after(()=>db.close());
 const calcNo=await save();
 state.lockedAt='';
 assert.match((await approval.review({...at,user:who.rhr})).stale,/was unlocked after SC-0001 was saved/);
 await refused(approval.pass({...at,calcNo,user:who.rhr}),409,/was unlocked after SC-0001 was saved/);
 state.lockedAt='2026-12-03T08:00:00.000Z';
 await refused(approval.pass({...at,calcNo,user:who.rhr}),409,/unlocked and locked again after SC-0001 was saved/);
 const second=await save();
 assert.equal((await approval.review({...at,user:who.rhr})).stale,'');
 await approval.pass({...at,calcNo:second,user:who.rhr});
 state.lockedAt='2026-12-04T08:00:00.000Z';
 await refused(approval.approve({...at,calcNo:second,user:who.d1}),409,/Office HR has to save the salary again; send this sheet back to Office HR/);
 assert.equal((await approval.sendBack({...at,calcNo:second,to:'office',remark:'The roster was changed after the save',user:who.d1})).status,'returned');
});

test('salary approval: the routes, their access, the roster unlock and the screen are wired',async()=>{
 const login={permissions:{separateMisCredentials:true,misDesktopAccess:['Reports'],misAccess:['Reports']}};
 const allowed=(method,path)=>misRequestAllowed(login,{method,path});
 const posts=['/api/salary/review/hold','/api/salary/review/unhold','/api/salary/review/pass','/api/salary/review/approve','/api/salary/review/return','/api/salary/review/otp','/api/salary/review/otp/verify','/api/salary/review/otp/cancel'];
 assert.equal(allowed('GET','/api/salary/review'),true);
 for(const path of posts){assert.equal(allowed('POST',path),true,path);assert.equal(allowed('GET',path),false,path);}
 assert.equal(allowed('POST','/api/salary/review'),false);
 const routes={},add=method=>(path,...steps)=>{routes[method+' '+path]=steps;};
 const requireSession=()=>{},seen=[];
 registerSalaryApproval({get:add('GET'),post:add('POST')},{requireSession,isAdministrator:session=>session.login==='mis.admin',
  approval:{hold:async input=>{seen.push(input);return {calcNo:'SC-0001',site:'Majri OC',month:'2026-11',employeeId:'CMPL2602',name:'Anita',remark:input.remark,role:'RHR',toPay:1};},pass:async()=>{throw Object.assign(new Error('RHR has already passed this sheet.'),{status:409});}}});
 assert.deepEqual(Object.keys(routes).sort(),['GET /api/salary/ledger','GET /api/salary/review',...posts.map(path=>'POST '+path)].sort());
 for(const steps of Object.values(routes))assert.equal(steps[0],requireSession);
 const call=async(key,req)=>{const out={};const res={set(){return res;},status(code){out.status=code;return res;},json(body){out.body=body;return res;}};const request={session:{login:'RHR.WCL',name:'RHR West'},query:{},body:{},...req};await routes[key].at(-1)(request,res,error=>{out.error=error;});return {...out,audit:request.audit};};
 const held=await call('POST /api/salary/review/hold',{body:{site:'Majri OC',month:'2026-11',scheme:'HPC',calcNo:'SC-0001',number:'2602',remark:'Attendance query'}});
 assert.deepEqual(seen[0],{site:'Majri OC',month:'2026-11',scheme:'HPC',calcNo:'SC-0001',user:{login:'rhr.wcl',name:'RHR West',administrator:false},number:'2602',remark:'Attendance query'});
 assert.deepEqual([held.status,held.audit.module,held.audit.action,held.audit.details.remark],[201,'Salary approval','Hold a salary','Attendance query']);
 assert.deepEqual(await call('POST /api/salary/review/pass',{}),{status:409,body:{error:'RHR has already passed this sheet.'},audit:undefined});
 const server=source('server.mjs'),roster=source('server/routes/final-roster.mjs'),page=source('src/salary-processing.jsx');
 assert.ok(server.includes('const salaryApproval=createSalaryApproval({pool,salary,roster:finalRoster,approvers:()=>attendanceApproval.approvers(),deliverOtp:request=>approvalOtpDelivery.send(request),bank:salaryBank,notices:salaryNotices,hrLoans:salaryHrLoans});'));
 assert.ok(server.includes('registerSalaryApproval(app,{approval:salaryApproval,requireSession});'));
 assert.ok(server.includes('salaryApproved:place=>salaryApproval.approvedFor(place)'),'the roster asks before a Director\'s OTP unlocks it');
 assert.equal(roster.split('await salaryApproved({site:').length,3,'asked when the unlock OTP is requested and again when it is entered');
 assert.match(page,/\['review','Review and approval'\]/);
 assert.match(page,/<SalaryApproval /);
});
