// Dashboard Sr 9, Drivers from Other Sites (owner, 10 Dec 2026): which site took how many drivers / operators of other
// sites, their names and the site each came from (shared/other-site-drivers.mjs holds the counting).
//
// Read from the two registers of the rule, not from the cards: mis_employee_day_works (the one-date OTP at a card) and
// HR Pulse's "Working at another site" entries held by the server. Neither table sits behind the site wall of the cards,
// so a site login reads the same lines as the owner, cut down here to its own sites: a duty day is shown when the site
// worked at or the person's own site is the login's.
import {siteAllowed} from '../../shared/log-book-access.mjs';
import {hrDeputations} from '../../shared/hr-deputations.mjs';
import {otherSiteDutyDays,otherSiteSummary} from '../../shared/other-site-drivers.mjs';
import {dashboardFilters} from './log-book-dashboard.mjs';

export const OTHER_SITE_DAY_WORKS_SQL='SELECT employee_number,employee_ref,employee_name,designation,home_site,work_site,work_date,requested_by,requested_name,approved_by,approved_at,card FROM mis_employee_day_works WHERE work_date BETWEEN $1 AND $2 ORDER BY work_date,id';

export function registerOtherSiteDrivers(app,{pool,protect,deputations=hrDeputations}){
 app.get('/api/dashboard/other-site-drivers',...protect,async(req,res,next)=>{
  try{
   const {from,to}=dashboardFilters({from:req.query.from,to:req.query.to});
   let dayWorks=[];
   // Before the first one-date OTP the register does not exist yet: no line, not a fault.
   try{dayWorks=(await pool.query(OTHER_SITE_DAY_WORKS_SQL,[from,to])).rows;}catch(error){if(error?.code!=='42P01')throw error;}
   const allowed=site=>siteAllowed(req.logBookScope,site);
   const days=otherSiteDutyDays({dayWorks,deputations:await deputations(),from,to,allowed});
   res.set('Cache-Control','no-store');
   res.json({from,to,...otherSiteSummary(days,allowed),days,updatedAt:new Date().toISOString()});
  }catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error);}
 });
}
