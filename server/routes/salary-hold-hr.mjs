// HR Pulse › Payroll Management › Salary Hold (owner, 1 Dec 2026): the RHR's hold and the Directors' release of the
// salary sheet, from HR Pulse, on the same holds as Salary Processing › Review and approval (server/routes/salary-approval.mjs).
// HR Pulse's server calls these with the key both servers share (HR_SYNC_KEY here, MIS_SYNC_KEY there), in the header
// X-HR-Pulse-Key, and the Pulse login it signed in (X-HR-Pulse-Login, X-HR-Pulse-Name, URI-encoded). Only the six
// named logins (shared/salary-approval.mjs SALARY_HOLD_LOGINS) are taken; their role is the one they have everywhere.
// The browser never calls these: a release OTP comes back in the answer so HR Pulse can send it on its CALIBER HR bot.
//
//  GET  /api/integrations/hr/salary-hold/sheets?month=             the saved sheets of the month, every location
//  GET  /api/integrations/hr/salary-hold/review?site=&month=&scheme= the sheet with its holds (as Review and approval)
//  POST /api/integrations/hr/salary-hold/hold     {site,month,scheme,calcNo,number,remark}
//  POST /api/integrations/hr/salary-hold/unhold   {site,month,scheme,calcNo,number}
//  POST /api/integrations/hr/salary-hold/pass     {site,month,scheme,calcNo}            RHR: Save and pass
//  POST /api/integrations/hr/salary-hold/approve  {site,month,scheme,calcNo}            Director: Approve
//  POST /api/integrations/hr/salary-hold/otp      {site,month,scheme,calcNo,number}     Director: release OTP → {request,otp,message,delivery}
//  POST /api/integrations/hr/salary-hold/otp/verify {id,otp}
//  POST /api/integrations/hr/salary-hold/release  {holdId}                              a Director's ✅ Release tap on Telegram
//  GET  /api/integrations/hr/salary-hold/events?trailAfter=&runAfter=                   what to tell on Telegram (key only)
//  GET  /api/integrations/hr/salary-hold/lpc?site=&month=&scheme=                       the saved sheet's lines for HR Pulse's LPC Salary (key only, read only)
import {timingSafeEqual} from 'node:crypto';
import {SALARY_HOLD_LOGINS,NAMED_DIRECTORS} from '../../shared/salary-approval.mjs';

const lower=value=>String(value||'').trim().toLowerCase();
const fail=(status,message)=>Object.assign(new Error(message),{status});
export function keyMatches(given,expected){
 if(!expected||typeof given!=='string'||!given)return false;
 const a=Buffer.from(given),b=Buffer.from(String(expected));
 return a.length===b.length&&timingSafeEqual(a,b);
}
// The acting login from HR Pulse's headers: one of the six, or refused.
export function hrSalaryUser(headers,named=SALARY_HOLD_LOGINS){
 const login=lower(headers['x-hr-pulse-login']);
 let name='';try{name=decodeURIComponent(String(headers['x-hr-pulse-name']||''));}catch{name='';}
 if(!login||!named.includes(login))throw fail(403,'Salary Hold is only for the named RHR and Director logins.');
 return {login,name:name.replace(/[\u0000-\u001f\u007f]+/g,' ').trim().slice(0,80)||login,administrator:false};
}

export function registerSalaryHoldHr(app,{approval,salary=null,key=()=>process.env.HR_SYNC_KEY}){
 const base='/api/integrations/hr/salary-hold';
 // Key first, then the login; the rest of the request sees a trusted session of that login at every location.
 const guard=(needUser=true)=>(req,res,next)=>{
  res.set('Cache-Control','private, no-store');
  if(!keyMatches(req.get('x-hr-pulse-key'),key())){req.audit=false;return res.status(401).json({error:'HR Pulse key required.'});}
  if(!needUser){req.audit=false;return next();}
  try{req.hrSalaryUser=hrSalaryUser(req.headers);}catch(error){return res.status(error.status||403).json({error:error.message});}
  req.session={login:req.hrSalaryUser.login,name:req.hrSalaryUser.name,assignedRole:'HR Pulse Salary Hold'};
  req.securitySession=req.session;
  req.logBookScope={sites:null};
  return next();
 };
 const wrap=fn=>async(req,res,next)=>{try{await fn(req,res);}catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error);}};
 const audit=(req,action,reference,details)=>{req.audit={eventType:'Payroll',module:'Salary approval',action:action+' (HR Pulse Salary Hold)',targetType:'Salary',targetReference:String(reference).slice(0,160),details};};
 const sheet=req=>{const body=req.body||{};return {site:body.site,month:String(body.month||''),scheme:body.scheme,calcNo:body.calcNo,user:req.hrSalaryUser};};

 app.get(base+'/sheets',guard(),wrap(async(req,res)=>{req.audit=false;res.json(await approval.sheets({month:String(req.query.month||'')}));}));
 app.get(base+'/review',guard(),wrap(async(req,res)=>{req.audit=false;res.json(await approval.review({site:req.query.site,month:String(req.query.month||''),scheme:req.query.scheme,user:req.hrSalaryUser}));}));
 app.post(base+'/hold',guard(),wrap(async(req,res)=>{
  const result=await approval.hold({...sheet(req),number:req.body?.number,remark:req.body?.remark});
  audit(req,'Hold a salary',`${result.calcNo} ${result.site} ${result.month} ${result.employeeId}`,{employee:result.name,remark:result.remark,heldAs:result.role,toPay:result.toPay});
  res.status(201).json(result);
 }));
 app.post(base+'/unhold',guard(),wrap(async(req,res)=>{
  const result=await approval.unhold({...sheet(req),number:req.body?.number});
  audit(req,'Take a salary hold off',`${result.calcNo} ${result.site} ${result.month} ${result.employeeId}`,{employee:result.name});
  res.json(result);
 }));
 app.post(base+'/pass',guard(),wrap(async(req,res)=>{
  const result=await approval.pass(sheet(req));
  audit(req,'RHR passes the salary sheet',`${result.calcNo} ${result.site} ${result.month}`,{passing:result.passing,passAmount:result.passAmount,onHold:result.onHold,holdAmount:result.holdAmount});
  res.json(result);
 }));
 app.post(base+'/approve',guard(),wrap(async(req,res)=>{
  const result=await approval.approve(sheet(req));
  audit(req,'Director approves the salary sheet',`${result.calcNo} ${result.site} ${result.month}`,{passing:result.passing,passAmount:result.passAmount,onHold:result.onHold,holdAmount:result.holdAmount});
  res.json(result);
 }));
 // The OTP is not sent from here: it goes back to HR Pulse's server, which sends it on the CALIBER HR bot to the
 // Directors (the logins it was asked for) with ✅ Release / ✖ Do not release buttons.
 app.post(base+'/otp',guard(),wrap(async(req,res)=>{
  let sent=null;
  // Owner: "only approved by directors whose Pulse username are …": from Salary Hold the OTP goes to the named Directors only.
  const deliver=async({message,otp,request})=>{const logins=[...NAMED_DIRECTORS];sent={logins,message,otp,request};return {sentTo:logins,channels:['CALIBER HR bot'],failures:[]};};
  const request=await approval.requestOtp({...sheet(req),purpose:'release',number:req.body?.number,deliver});
  audit(req,'Ask a Director for the OTP to release a held salary',`${String(req.body?.calcNo||'').slice(0,20)} ${String(req.body?.site||'').slice(0,80)} ${String(req.body?.month||'').slice(0,7)}`,{employee:request.name,sentTo:request.sentTo,channels:request.channels});
  res.status(201).json({request,otp:sent?.otp||'',message:sent?.message||'',delivery:sent?.request||null,directors:sent?.logins||[]});
 }));
 app.post(base+'/otp/cancel',guard(),wrap(async(req,res)=>{
  const result=await approval.cancelOtp({id:req.body?.id,user:req.hrSalaryUser});
  audit(req,'Cancel the OTP request to release a held salary',`${result.calcNo} ${result.site} ${result.month}`,{employee:result.name,reason:result.reason});
  res.json(result);
 }));
 app.post(base+'/otp/verify',guard(),wrap(async(req,res)=>{
  const result=await approval.verifyOtp({id:req.body?.id,otp:req.body?.otp,user:req.hrSalaryUser});
  audit(req,'Release a held salary with a Director\'s OTP',`${result.calcNo} ${result.site} ${result.month}`,{employee:result.name,remark:result.remark,directors:result.directors});
  res.json(result);
 }));
 app.post(base+'/release',guard(),wrap(async(req,res)=>{
  const result=await approval.releaseByHold({holdId:req.body?.holdId,user:req.hrSalaryUser,via:'CALIBER HR bot'});
  audit(req,'Release a held salary from Telegram',`${result.calcNo} ${result.site} ${result.month} ${result.employeeId}`,{employee:result.name,remark:result.remark,toPay:result.toPay});
  res.json(result);
 }));
 app.get(base+'/lpc',guard(false),wrap(async(req,res)=>{res.json(await approval.lpcSheet({site:req.query.site,month:String(req.query.month||''),scheme:req.query.scheme}));}));
 // The approved accounts Salary Processing has taken (HR Pulse's Bank update report; key only, read only): last 4 digits.
 if(salary?.approvedBankList)app.get(base+'/approved-banks',guard(false),wrap(async(req,res)=>{res.json(await salary.approvedBankList());}));
 app.get(base+'/events',guard(false),wrap(async(req,res)=>{res.json(await approval.events({trailAfter:req.query.trailAfter,runAfter:req.query.runAfter}));}));
}
