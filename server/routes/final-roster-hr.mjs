// HR Pulse › Payroll Management › Final Attendance Roster, view only (owner, 12 Dec 2026: the roster as a real HR Pulse
// page instead of Pulse-II's page in a frame). HR Pulse's server asks with the key both servers share (HR_SYNC_KEY here,
// MIS_SYNC_KEY there) and the Pulse login of the person looking. The browser never calls this.
//
//  GET /api/integrations/hr/final-roster/sites?month=YYYY-MM        as GET /api/final-roster
//  GET /api/integrations/hr/final-roster/site?site=&month=YYYY-MM   as GET /api/final-roster/site, with the marks
//
// The lock panel (owner, 12 Dec 2026: "Yes, make them work"), each as the roster's own route of the same name, with the
// same refusals and Director OTP, and recorded in the Audit Trail under the person's login:
//  POST .../final  .../lock  .../unlock  .../unlock/verify
//
// Nobody sees more than in Pulse-II: the rights and sites are those of the person's own Pulse-II sign-in, checked with
// Pulse on every request. A login with no live Pulse-II sign-in is asked to open Pulse-II once.
import {keyMatches} from './salary-hold-hr.mjs';
import {misRequestAllowed} from '../../shared/mis-application-access.mjs';
import {requireLogBookSite,siteAllowed} from '../../shared/log-book-access.mjs';
import {MARKS,CATEGORY_LABEL} from '../../shared/final-roster.mjs';

const lower=value=>String(value||'').trim().toLowerCase();
export const SIGN_IN_ONCE='Open Pulse-II once and sign in, then come back and press Refresh.';

// The person's Pulse-II session as it stands now: the latest sign-ins of the login, the first one Pulse still accepts.
export function misSessionOfLogin({pool,sessionStore,validateSession}){
 return async login=>{
  const {rows}=await pool.query(`SELECT s.token FROM auth_sessions s JOIN mis_credential_sessions c ON c.session_token=s.token
    WHERE lower(s.login_name)=$1 ORDER BY s.last_seen_at DESC LIMIT 3`,[login]);
  for(const {token} of rows){
   const stored=await sessionStore.get(token);
   const session=stored&&await validateSession(token,stored);
   if(session&&lower(session.login)===login)return session;
  }
  return null;
 };
}

// The rule of the roster's own routes: an Admin or Super Admin whose MIS menus hold the page.
export function mayViewRoster(session,path='/api/final-roster',method='GET'){
 const level=lower(session?.permissions?.adminLevel);
 return session?.role==='super'&&['admin','super admin'].includes(level)&&misRequestAllowed(session,{path,method});
}

export function registerFinalRosterHr(app,{roster,sessionOf,getSiteScope,signInLocationGuard=null,key=()=>process.env.HR_SYNC_KEY}){
 const base='/api/integrations/hr/final-roster';
 const guard=(path,method='GET')=>async(req,res,next)=>{
  res.set('Cache-Control','private, no-store');
  req.audit=false;
  if(!keyMatches(req.get('x-hr-pulse-key'),key()))return res.status(401).json({error:'HR Pulse key required.'});
  const login=lower(req.get('x-hr-pulse-login'));
  if(!login)return res.status(403).json({error:'No Pulse login was given.'});
  try{
   const session=await sessionOf(login);
   if(!session)return res.status(403).json({error:SIGN_IN_ONCE});
   if(!mayViewRoster(session,path,method))return res.status(403).json({error:'The Final Attendance Roster is not assigned to your Pulse-II login.'});
   req.session=session;
   req.securitySession=session;
   // A change also waits for the sign-in's location, as it does in Pulse-II (only when that rule is switched on).
   if(method!=='GET'&&signInLocationGuard&&await signInLocationGuard(req,res,session))return;
   req.logBookScope=await getSiteScope(session);
   return next();
  }catch(error){return next(error);}
 };
 const wrap=fn=>async(req,res,next)=>{try{await fn(req,res);}catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error);}};
 const month=req=>String(req.query?.month||'');

 app.get(base+'/sites',guard('/api/final-roster'),wrap(async(req,res)=>{res.json(await roster.overview({month:month(req),scope:req.logBookScope}));}));
 app.get(base+'/site',guard('/api/final-roster/site'),wrap(async(req,res)=>{
  const site=String(req.query?.site||'').trim();
  if(!site)return res.status(400).json({error:'Choose a site.'});
  requireLogBookSite(req.logBookScope,site);
  // The kept view (final-roster.mjs viewRoster): fresh=1 is the page's Refresh.
  res.json({...await roster.viewRoster({site,month:month(req),fresh:req.query?.fresh==='1'}),marks:MARKS,categoryLabel:CATEGORY_LABEL});
 }));

 // ---- The lock panel ----
 const who=req=>({login:req.session.login,name:req.session.name});
 const audit=(req,action,reference,details)=>{req.audit={eventType:'Attendance',module:'Final Attendance Roster',action:action+' (from HR Pulse)',targetType:'Site month',targetReference:reference,details};};
 const change=(path,fn)=>app.post(base+path,guard('/api/final-roster'+path,'POST'),wrap(async(req,res)=>{delete req.audit;await fn(req,res,req.body||{});}));
 const mine=(req,body)=>{const site=String(body.site||'').trim();if(!site)throw Object.assign(new Error('Choose a site.'),{status:400});requireLogBookSite(req.logBookScope,site);return site;};
 change('/final',async(req,res,body)=>{
  const site=mine(req,body),result=await roster.markFinal({site,month:body.month,roster:body.roster,final:body.final!==false,reason:body.reason,...who(req)});
  audit(req,result.final?`Mark Roster ${result.roster} final`:`Take Roster ${result.roster} back`,`${site} ${result.month}`,{reason:String(body.reason||'').slice(0,500)});
  res.json(result);
 });
 change('/lock',async(req,res,body)=>{
  const site=mine(req,body),result=await roster.lock({site,month:body.month,...who(req)});
  audit(req,'Lock the roster for salary',`${site} ${result.month}`,{people:result.people,payableDays:result.payableDays,otDays:result.otDays});
  res.json(result);
 });
 change('/unlock',async(req,res,body)=>{
  const site=mine(req,body),request=await roster.requestUnlock({site,month:body.month,reason:body.reason,...who(req)});
  audit(req,'Ask a Director for the unlock OTP',`${site} ${body.month}`,{reason:String(body.reason||'').slice(0,500),sentTo:request.sentTo,channels:request.channels});
  res.json({request});
 });
 change('/unlock/verify',async(req,res,body)=>{
  const result=await roster.verifyUnlock({id:body.id,otp:body.otp,...who(req),allowed:site=>siteAllowed(req.logBookScope,site)});
  audit(req,"Unlock the roster with a Director's OTP",`${result.site} ${result.month}`,{reason:result.reason,directors:result.directors});
  res.json(result);
 });
}
