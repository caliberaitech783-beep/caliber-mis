// HR Pulse › Payroll Management › Salary Hold (owner, 1 Dec 2026): the named RHR hold and the named Directors release
// at every location, from HR Pulse with the shared key; the release OTP is sent by HR Pulse's CALIBER HR bot, and a
// Director's ✅ Release tap there releases the hold while the sheet is with the Directors.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {NAMED_RHR,NAMED_DIRECTORS,SALARY_HOLD_LOGINS,salaryRole,salaryDirectors} from '../shared/salary-approval.mjs';
import {createSalary} from '../server/routes/salary.mjs';
import {createSalaryApproval} from '../server/routes/salary-approval.mjs';
import {registerSalaryHoldHr,keyMatches,hrSalaryUser} from '../server/routes/salary-hold-hr.mjs';

const APPROVERS=[{level:2,scope:'Majri OC',login:'office.hr'},{level:3,scope:'WCL',login:'rhr.wcl'},{level:4,scope:'Majri OC',login:'director.site'}];
const PEOPLE=[{number:'8812',name:'Ramesh Yadav',designation:'Dumper Operator'},{number:'2602',name:'Anita Wankhede',designation:'Store keeper'},{number:'3301',name:'Prakash Rao',designation:'Supervisor'}];
const MASTER=[{employeeId:'CMPL8812',scheme:'FIX',skill:'C',fixedSalary:42270,ptState:'Maharashtra',bankName:'SBI',accountNo:'38200114567',ifsc:'SBIN0010455'},
 {employeeId:'CMPL2602',scheme:'FIX',skill:'B',fixedSalary:28000,ptState:'Maharashtra',bankName:'Axis Bank',accountNo:'921010045518812',ifsc:'UTIB0001720'},
 {employeeId:'CMPL3301',scheme:'FIX',skill:'D',fixedSalary:60000,ptState:'Maharashtra',bankName:'ICICI Bank',accountNo:'012301508877',ifsc:'ICIC0000123'}];
const fixture=async()=>{
 const db=new PGlite();
 const query=(sql,params)=>!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);
 const pool={query,connect:async()=>({query,release(){}})};
 const clock={now:Date.parse('2026-12-02T06:00:00Z')},lockedAt='2026-12-01T10:00:00.000Z',otps=[];
 const people=PEOPLE.map(p=>({employeeId:'CMPL'+p.number,number:p.number,name:p.name,designation:p.designation,category:'staff',payableDays:30,otDays:0,phWorkedDays:0}));
 const roster={monthLocked:async()=>'locked',siteRoster:async({site,month})=>({site,month,locked:true,lockedAt,salary:people})};
 const approvers=async()=>APPROVERS;
 const salary=createSalary({pool,roster,approvers,now:()=>clock.now,readIndex:async()=>({byNumber:new Map(PEOPLE.map(p=>[p.number,[{...p,master:'Employee master',listed:true,siteKeys:['majri ob']}]]))})});
 const approval=createSalaryApproval({pool,salary,roster,approvers,now:()=>clock.now,deliverOtp:async({logins,otp})=>{otps.push({logins,otp});return {sentTo:logins,channels:['telegram'],failures:[]};}});
 const u=(login,name)=>({login,name,administrator:false});
 const who={office:u('office.hr','Office HR'),vinod:u('vinodpinjarkar','Vinod Pinjarkar'),virat:u('viratsingh','Virat Singh'),mohit:u('mohitchadda','Mohit Chadda'),rahul:u('rahulchadda','Rahul Chadda')};
 const at={site:'Majri OC',month:'2026-11',scheme:'FIX'};
 await salary.masterSave({site:'Majri OC',lines:MASTER,user:who.office});
 const save=async()=>(await salary.save({...at,payDate:'2026-12-02',user:who.office})).calcNo;
 return {db,approval,clock,otps,who,at,save,tick:(m=2)=>{clock.now+=m*60000;}};
};
const refused=(promise,status,pattern)=>assert.rejects(promise,error=>{assert.equal(error.status,status,error.message);if(pattern)assert.match(error.message,pattern);return true;});

test('the six named logins: RHR and Director at every location, on top of the levels',()=>{
 assert.deepEqual(NAMED_RHR,['vinodpinjarkar','viratsingh','rohitkarade']);
 assert.deepEqual(NAMED_DIRECTORS,['mohitchadda','manishchadda','rahulchadda']);
 assert.equal(SALARY_HOLD_LOGINS.length,6);
 for(const site of ['Majri OC','Jayant OB','Sasti OB']){
  const rhr=salaryRole(APPROVERS,'VinodPinjarkar',site),director=salaryRole(APPROVERS,'manishchadda',site);
  assert.deepEqual([rhr.rhr,rhr.director,rhr.view,rhr.prepare,director.director,director.rhr,director.view],[true,false,true,false,true,false,true],site);
 }
 assert.deepEqual(salaryDirectors(APPROVERS,'Majri OC'),['director.site',...NAMED_DIRECTORS]);
 assert.deepEqual(salaryDirectors(APPROVERS,'Sasti OB'),[...NAMED_DIRECTORS]);
 assert.equal(salaryRole(APPROVERS,'someone.else','Majri OC').view,false);
});

test('named RHR holds and passes; a named Director releases by an OTP HR Pulse delivers, or by a Telegram tap; the feed tells HR Pulse',async t=>{
 const {db,approval,otps,who,at,save,tick}=await fixture();
 t.after(()=>db.close());
 const start=await approval.events({});
 assert.deepEqual([start.steps,start.saves],[[],[]],'no cursor: only the newest ids, nothing old is told');
 const calcNo=await save();
 const listed=await approval.sheets({month:'2026-11'});
 assert.deepEqual(listed.sheets.map(s=>[s.site,s.scheme,s.calcNo,s.status,s.employees,s.onHold]),[['Majri OC','FIX',calcNo,'saved',3,0]]);
 await refused(approval.sheets({month:'2026-13'}),400,/Choose a month/);
 let feed=await approval.events(start);
 assert.deepEqual(feed.saves.map(s=>[s.site,s.calcNo,s.by,s.employees]),[['Majri OC',calcNo,'Office HR',3]]);
 // Vinod (named RHR) holds two; Virat (another named RHR) cannot take Vinod's hold off.
 await approval.hold({...at,calcNo,number:'2602',remark:'Attendance query',user:who.vinod});
 await approval.hold({...at,calcNo,number:'3301',remark:'Docs pending',user:who.vinod});
 await refused(approval.unhold({...at,calcNo,number:'2602',user:who.virat}),409,/Only a Director/);
 await refused(approval.hold({...at,calcNo,number:'8812',remark:'Attendance query',user:who.mohit}),403,/with RHR for review/);
 await refused(approval.releaseByHold({holdId:1,user:who.mohit}),409,/once RHR has passed/);
 tick();
 await approval.pass({...at,calcNo,user:who.vinod});
 feed=await approval.events({trailAfter:feed.trailAfter,runAfter:feed.runAfter});
 assert.deepEqual(feed.steps.map(s=>[s.action,s.by,s.employeeId]),[['held','Vinod Pinjarkar','CMPL2602'],['held','Vinod Pinjarkar','CMPL3301'],['rhr-passed','Vinod Pinjarkar','']]);
 const holds=feed.steps.at(-1).holds;
 assert.deepEqual(holds.map(h=>[h.employeeId,h.remark,h.role,h.by]),[['CMPL2602','Attendance query','RHR','Vinod Pinjarkar'],['CMPL3301','Docs pending','RHR','Vinod Pinjarkar']]);
 // The OTP goes back to the caller (HR Pulse) instead of this server's Telegram.
 let sent=null;
 const request=await approval.requestOtp({...at,calcNo,purpose:'release',number:'2602',user:who.mohit,deliver:async d=>{sent=d;return {sentTo:[...NAMED_DIRECTORS],channels:['CALIBER HR bot'],failures:[]};}});
 assert.equal(otps.length,0,'this server sent nothing');
 assert.deepEqual(sent.logins,['director.site',...NAMED_DIRECTORS],'the engine offers the location\'s Directors; the HR route keeps the named ones');
 assert.deepEqual([request.sentTo,request.channels,sent.request.holdId,sent.request.name,sent.request.remark],[[...NAMED_DIRECTORS],['CALIBER HR bot'],holds[0].holdId,'Anita Wankhede','Attendance query']);
 assert.match(sent.otp,/^\d{6}$/);
 await refused(approval.verifyOtp({id:request.id,otp:sent.otp,user:who.vinod}),403,/person who asked, or a Director/);
 await approval.verifyOtp({id:request.id,otp:sent.otp,user:who.rahul});
 // The tap: only a Director, once, and not by an RHR.
 await refused(approval.releaseByHold({holdId:holds[1].holdId,user:who.vinod}),403,/Only a Director/);
 await refused(approval.releaseByHold({holdId:'x',user:who.mohit}),400);
 const tapped=await approval.releaseByHold({holdId:holds[1].holdId,user:who.rahul});
 assert.deepEqual([tapped.employeeId,tapped.remark,tapped.by],['CMPL3301','Docs pending','Rahul Chadda']);
 await refused(approval.releaseByHold({holdId:holds[1].holdId,user:who.mohit}),409,/Already released by Rahul Chadda/);
 await refused(approval.releaseByHold({holdId:holds[0].holdId,user:who.mohit}),409,/Already released by Mohit Chadda/);
 feed=await approval.events({trailAfter:feed.trailAfter,runAfter:feed.runAfter});
 assert.deepEqual(feed.steps.map(s=>[s.action,s.employeeId,s.details.via||'otp']),[['released','CMPL2602','otp'],['released','CMPL3301','CALIBER HR bot']]);
 tick();
 const approved=await approval.approve({...at,calcNo,user:who.manish||{login:'manishchadda',name:'Manish Chadda',administrator:false}});
 assert.deepEqual([approved.status,approved.onHold,approved.passing],['approved',0,3]);
 feed=await approval.events({trailAfter:feed.trailAfter,runAfter:feed.runAfter});
 assert.deepEqual(feed.steps.map(s=>[s.action,s.by]),[['approved','Manish Chadda']]);
});

test('the HR Pulse routes: the shared key and one of the six logins, never the browser',async()=>{
 assert.equal(keyMatches('k'.repeat(40),'k'.repeat(40)),true);
 assert.equal(keyMatches('k'.repeat(40),''),false);
 assert.equal(keyMatches(undefined,'abc'),false);
 assert.equal(keyMatches('abd','abc'),false);
 assert.deepEqual(hrSalaryUser({'x-hr-pulse-login':'MohitChadda','x-hr-pulse-name':encodeURIComponent('Mohit Chadda')}),{login:'mohitchadda',name:'Mohit Chadda',administrator:false});
 assert.throws(()=>hrSalaryUser({'x-hr-pulse-login':'office.hr'}),/only for the named/);
 const routes=new Map(),app={get:(path,...h)=>routes.set('GET '+path,h),post:(path,...h)=>routes.set('POST '+path,h)};
 const calls=[];
 const approval=new Proxy({},{get:(_,name)=>async args=>{calls.push([name,args]);return name==='requestOtp'?(await args.deliver({logins:['mohitchadda'],message:'m',otp:'123456',request:{holdId:5}}),{id:'r',name:'A',sentTo:['mohitchadda'],channels:['CALIBER HR bot']}):{calcNo:'SC-1',site:'Majri OC',month:'2026-11',employeeId:'CMPL1'};}});
 registerSalaryHoldHr(app,{approval,key:()=>'secret-key'});
 assert.deepEqual([...routes.keys()].sort(),['GET /api/integrations/hr/salary-hold/events','GET /api/integrations/hr/salary-hold/lpc','GET /api/integrations/hr/salary-hold/review','GET /api/integrations/hr/salary-hold/sheets',
  'POST /api/integrations/hr/salary-hold/approve','POST /api/integrations/hr/salary-hold/hold','POST /api/integrations/hr/salary-hold/otp','POST /api/integrations/hr/salary-hold/otp/cancel','POST /api/integrations/hr/salary-hold/otp/verify',
  'POST /api/integrations/hr/salary-hold/pass','POST /api/integrations/hr/salary-hold/release','POST /api/integrations/hr/salary-hold/unhold']);
 const call=async(route,headers,body={},query={})=>{
  const [guard,handler]=routes.get(route),res={statusCode:200,body:null,set(){return res;},status(c){res.statusCode=c;return res;},json(b){res.body=b;return res;}};
  const req={headers,body,query,get:name=>headers[name.toLowerCase()]};
  let passed=false;guard(req,res,()=>{passed=true;});
  if(passed)await handler(req,res,error=>{throw error;});
  return {res,req};
 };
 const good={'x-hr-pulse-key':'secret-key','x-hr-pulse-login':'mohitchadda','x-hr-pulse-name':'Mohit%20Chadda'};
 assert.equal((await call('POST /api/integrations/hr/salary-hold/release',{...good,'x-hr-pulse-key':'wrong-key!'},{holdId:5})).res.statusCode,401);
 assert.equal((await call('POST /api/integrations/hr/salary-hold/release',{...good,'x-hr-pulse-login':'office.hr'},{holdId:5})).res.statusCode,403);
 const ok=await call('POST /api/integrations/hr/salary-hold/release',good,{holdId:5});
 assert.deepEqual([ok.res.statusCode,calls.at(-1)[0],calls.at(-1)[1].holdId,calls.at(-1)[1].user.login,ok.req.logBookScope,ok.req.session.login],[200,'releaseByHold',5,'mohitchadda',{sites:null},'mohitchadda']);
 const otp=await call('POST /api/integrations/hr/salary-hold/otp',good,{site:'Majri OC',month:'2026-11',scheme:'FIX',calcNo:'SC-1',number:'1'});
 assert.deepEqual([otp.res.statusCode,otp.res.body.otp,otp.res.body.delivery.holdId,otp.res.body.directors,calls.at(-1)[1].purpose],[201,'123456',5,[...NAMED_DIRECTORS],'release']);
 const events=await call('GET /api/integrations/hr/salary-hold/events',{'x-hr-pulse-key':'secret-key'},{}, {trailAfter:'4',runAfter:'2'});
 assert.deepEqual([events.res.statusCode,calls.at(-1)[0]],[200,'events'],'the feed needs the key only');
 const lpc=await call('GET /api/integrations/hr/salary-hold/lpc',{'x-hr-pulse-key':'secret-key'},{},{site:'Majri OC',month:'2026-11',scheme:'HPC'});
 assert.deepEqual([lpc.res.statusCode,calls.at(-1)[0],calls.at(-1)[1]],[200,'lpcSheet',{site:'Majri OC',month:'2026-11',scheme:'HPC'}],'the LPC sheet needs the key only');
 assert.equal((await call('GET /api/integrations/hr/salary-hold/lpc',{'x-hr-pulse-key':'wrong-key!'},{},{site:'Majri OC',month:'2026-11',scheme:'HPC'})).res.statusCode,401);
});

test('HR Pulse LPC Salary reads the saved sheet line by line, without bank details, and changes nothing',async t=>{
 const {db,approval,at,save}=await fixture();
 t.after(()=>db.close());
 const none=await approval.lpcSheet(at);
 assert.deepEqual([none.run,none.lines],[null,[]]);
 const calcNo=await save();
 const before=(await db.query('SELECT calc_no,status,lines,totals FROM mis_salary_runs WHERE calc_no=$1',[calcNo])).rows[0];
 const sheet=await approval.lpcSheet(at);
 assert.deepEqual([sheet.site,sheet.scheme,sheet.run.calcNo,sheet.run.status,sheet.lines.length],['Majri OC','FIX',calcNo,'saved',3]);
 const line=sheet.lines.find(l=>l.number==='8812');
 assert.equal(line.name,'Ramesh Yadav');
 for(const key of ['rate','payableDays','earning','basic','otherAllowance','gross','epf','net','otDays','phWorkedDays','totalDays','exGratia','toPay'])assert.equal(typeof line[key],'number',key);
 assert.equal(line.basic+line.otherAllowance,line.earning);
 for(const key of ['bankName','accountNo','ifsc','tax'])assert.equal(line[key],undefined,key+' is not sent');
 const after=(await db.query('SELECT calc_no,status,lines,totals FROM mis_salary_runs WHERE calc_no=$1',[calcNo])).rows[0];
 assert.deepEqual(after,before,'nothing changed');
 await refused(approval.lpcSheet({...at,month:'2026-13'}),400,/Choose a month/);
});
