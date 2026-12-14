// HR Pulse › Dashboard › Payroll (owner, 14 Dec 2026: "you build it but i want in HR not in pulse II"; asked how HR
// Pulse should get the salary figures, he chose a read-only connection here). The Payroll Dashboard and the Salary
// Tracker stay Pulse-II's: the days, the roster, the sheets and their rules are kept here. HR Pulse draws its own page
// and reads the same answers through this address. Nothing is added to Pulse-II's screens or menu.
// HR Pulse's server asks with the key both servers share (HR_SYNC_KEY here, MIS_SYNC_KEY there) and the Pulse login of
// the person working. The browser never calls this. The reads of the two reports answer under one address:
//   /api/integrations/hr/payroll-dashboard/api/payroll-dashboard…   the same route, the same handler, as /api/payroll-dashboard…
//   /api/integrations/hr/payroll-dashboard/api/salary/tracker…      the same route, the same handler, as /api/salary/tracker…
// The request runs as the person's own live Pulse-II sign-in, so each route gives the login only the sites whose
// salary it may see, exactly as in Pulse-II. A login with no live Pulse-II sign-in is asked to open Pulse-II once.
// Reads only: anything but a GET is not found here.
import {keyMatches} from './salary-hold-hr.mjs';
import {SIGN_IN_ONCE} from './final-roster-hr.mjs';
import {misRequestAllowed} from '../../shared/mis-application-access.mjs';

export const PAYROLL_DASHBOARD_HR_BASE='/api/integrations/hr/payroll-dashboard';
const lower=value=>String(value||'').trim().toLowerCase();
export const payrollReadRoute=path=>/^\/api\/(?:payroll-dashboard(?:\/[a-z-]+){1,2}|salary\/tracker(?:\/site)?)$/.test(String(path||''));

export function payrollDashboardHrGuard({sessionOf,key=()=>process.env.HR_SYNC_KEY}){
 return async(req,res,next)=>{
  res.set('Cache-Control','private, no-store');
  if(!keyMatches(req.get('x-hr-pulse-key'),key())){req.audit=false;return res.status(401).json({error:'HR Pulse key required.'});}
  if(req.method!=='GET'||!payrollReadRoute(req.path)){req.audit=false;return res.status(404).json({error:'Not found.'});}
  const login=lower(req.get('x-hr-pulse-login'));
  if(!login){req.audit=false;return res.status(403).json({error:'No Pulse login was given.'});}
  try{
   const session=await sessionOf(login);
   if(!session){req.audit=false;return res.status(403).json({error:SIGN_IN_ONCE});}
   if(!misRequestAllowed(session,{path:req.path,method:req.method}))return res.status(403).json({error:'This MIS menu is not assigned to your login.'});
   req.session=session;
   req.securitySession=session;
   req.auditSessionId=session.sessionId;
   req.viaHrPulse=true;
   return next();
  }catch(error){return next(error);}
 };
}

// register(router, pass) puts the Payroll Dashboard's and the Salary Tracker's own routes on the router; the guard
// above has already set the session, so "pass" stands where requireSession stands on the routes of Pulse-II itself.
export function registerPayrollDashboardHr(app,{router,register,sessionOf,key}){
 register(router,(req,res,next)=>next());
 app.use(PAYROLL_DASHBOARD_HR_BASE,payrollDashboardHrGuard({sessionOf,key}),router,(req,res)=>{req.audit=false;res.status(404).json({error:'Not found.'});});
}
