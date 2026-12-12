// HR Pulse › Payroll Management › Salary Processing and Other Income & Deductions (owner, 12 Dec 2026: "i want that fully
// fledged in HR only ... without changing any data and the database"). The two screens are HR Pulse's own pages now, not
// Pulse-II's pages in a frame; the salary is still worked out, saved, approved and paid here, in the same tables.
//
// HR Pulse's server asks with the key both servers share (HR_SYNC_KEY here, MIS_SYNC_KEY there) and the Pulse login of
// the person working. The browser never calls this. Every salary route of Pulse-II answers under one address:
//
//   /api/integrations/hr/salary-processing/api/salary…      the same route, the same handler, as /api/salary…
//
// Nobody does more than in Pulse-II: the request runs as the person's own live Pulse-II sign-in (the one Pulse still
// accepts), the MIS menus of that sign-in are checked as on Pulse-II's own routes, and each handler then applies its
// own rules (Office HR prepares, RHR reviews, the Director approves, Finance exports; the OTPs are unchanged).
// A login with no live Pulse-II sign-in is asked to open Pulse-II once.
import {keyMatches} from './salary-hold-hr.mjs';
import {SIGN_IN_ONCE} from './final-roster-hr.mjs';
import {misRequestAllowed} from '../../shared/mis-application-access.mjs';

export const SALARY_HR_BASE='/api/integrations/hr/salary-processing';
const lower=value=>String(value||'').trim().toLowerCase();
// Only the salary routes are behind this door, whatever else a register function puts on the router.
export const salaryRoute=path=>/^\/api\/salary(\/[a-z-]+){0,3}$/.test(String(path||''));

export function salaryProcessingHrGuard({sessionOf,key=()=>process.env.HR_SYNC_KEY}){
 return async(req,res,next)=>{
  res.set('Cache-Control','private, no-store');
  if(!keyMatches(req.get('x-hr-pulse-key'),key())){req.audit=false;return res.status(401).json({error:'HR Pulse key required.'});}
  if(!salaryRoute(req.path)){req.audit=false;return res.status(404).json({error:'Not found.'});}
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

// router: a new express.Router(); register(router,requireSession): puts Pulse-II's salary routes on it. The session is
// already set by the guard, so the routes' own requireSession only passes on.
export function registerSalaryProcessingHr(app,{router,register,sessionOf,key}){
 register(router,(req,res,next)=>next());
 app.use(SALARY_HR_BASE,salaryProcessingHrGuard({sessionOf,key}),router,(req,res)=>{req.audit=false;res.status(404).json({error:'Not found.'});});
}
