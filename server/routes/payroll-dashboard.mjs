// Payroll Dashboard (owner, 2 Dec 2026): a page of its own, Sr No wise. Sr 1 · Salary status, site-wise is the table
// of his photo read live: one line per site with the days locked and waiting, the roster, the salary sheets and the
// salary master's counts (shared/payroll-dashboard.mjs).
// Reads only. It never calls the Salary master screen's read (that one saves the lines it builds), never waits for
// HR Pulse, and no bank detail or amount leaves it. The answer of all sites is worked out once and kept for a minute;
// each login gets the sites whose salary it may see (Office HR, RHR, Director of the site, or an MIS administrator).
// "Waiting with" (owner, 2 Dec 2026: "add waiting with column in Sr 1") is never worked out here: it is the Salary
// Tracker's own line of the site (tracker.places), so Sr 1 and Sr 2 cannot say different things.
import {isMisAdministrator} from '../../shared/mis-admin-access.mjs';
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {REGION_DATA} from '../../shared/region-scope.mjs';
import {validMonth,monthLabel} from '../../shared/final-roster.mjs';
import {siteLine,totalLine,dayBoxes,dayHolders,monthDates,PAYROLL_LISTS} from '../../shared/payroll-dashboard.mjs';

const SITES=REGION_DATA.flatMap(region=>region.sites);
export const PAYROLL_DASHBOARD_KEEP_MS=60_000;
const fail=(status,message)=>Object.assign(new Error(message),{status});
const lower=value=>String(value||'').trim().toLowerCase();

export const WAITING_UNREAD='"Waiting with" could not be read just now; the other columns are as they stand. Press Refresh in a minute.';

// tracker: the Salary Tracker ({places({month,sites}) → its Step 1 line of each site}); without one the column stays empty.
export function createPayrollDashboard({pool,approval,roster,salary,tracker=null,now=()=>Date.now(),keepMs=PAYROLL_DASHBOARD_KEEP_MS}){
 const kept=new Map();
 // One reading serves everybody for keepMs; a failed one is not kept.
 const keep=(key,read)=>{
  const held=kept.get(key);
  if(held&&now()-held.at<keepMs)return held.answer;
  const answer=Promise.resolve().then(read);
  kept.set(key,{at:now(),answer});
  answer.catch(()=>{if(kept.get(key)?.answer===answer)kept.delete(key);});
  return answer;
 };
 async function rosters(month){
  await roster.ensure();
  const {rows}=await pool.query('SELECT site_key,roster1,roster2,locked_at,locked_by,locked_name,trail FROM mis_final_roster_months WHERE month=$1',[month]);
  return new Map(rows.map(row=>[row.site_key,{roster1:row.roster1||null,roster2:row.roster2||null,lockedAt:row.locked_at||null,lockedBy:row.locked_name||row.locked_by||'',trail:row.trail||[]}]));
 }
 // Everything of one month for every site. One group of reads after another, so no more than two connections are held.
 const facts=month=>keep('month:'+month,async()=>{
  const attendance=await approval.overview({login:'',admin:true});
  const [rosterOf,runs]=await Promise.all([rosters(month),salary.monthRuns({month})]);
  const master=await keep('master',()=>salary.masterGlance());
  const waits=await waiting(month);
  return {at:new Date(now()).toISOString(),attendance,rosterOf,runs,masterOf:new Map(master.sites.map(one=>[one.siteKey,one])),hrWarning:master.hrWarning||'',waitingOf:waits.of,waitingWarning:waits.warning};
 });
 // The tracker's line of every site, after the other reads (its queries run one after the other). A tracker read that
 // fails must not take Sr 1 down: the column is left empty and the page says so.
 async function waiting(month){
  if(!tracker)return {of:new Map(),warning:''};
  try{return {of:new Map((await tracker.places({month,sites:SITES})).map(line=>[canonicalSiteName(line.site),line])),warning:''};}
  catch(error){console.error('[payroll-dashboard] "Waiting with" was not read:',error?.message||error);return {of:new Map(),warning:WAITING_UNREAD};}
 }
 const siteFacts=(all,site,month)=>{
  const siteKey=canonicalSiteName(site);
  return {site,siteKey,month,from:all.attendance.from,until:all.attendance.until,days:all.attendance.days.filter(day=>day.siteKey===siteKey),noBatch:all.attendance.noBatch.filter(one=>one.siteKey===siteKey),
   roster:all.rosterOf.get(siteKey)||null,runs:all.runs.filter(run=>run.siteKey===siteKey),master:all.masterOf.get(siteKey)||null,tracker:all.waitingOf.get(siteKey)||null};
 };
 const month_=value=>{if(!validMonth(value))throw fail(400,'Choose a month from November 2026.');return value;};

 // Sr 1 · Step 1: the lines of the login's sites and their total.
 async function status({month,user}){
  month_(month);
  const [roles,all]=await Promise.all([salary.rolesFor(user),facts(month)]);
  const lines=SITES.filter(site=>roles(site).view).map(site=>siteLine(siteFacts(all,site,month)));
  const {from,until}=all.attendance,dates=monthDates(month);
  return {month,monthLabel:monthLabel(month),asOf:all.at,window:{from,until,daysInMonth:dates.length,daysInWindow:dates.filter(date=>date>=from&&date<=until).length},
   hrWarning:all.hrWarning,waitingWarning:all.waitingWarning,sites:lines,total:lines.length>1?totalLine(lines):null};
 }
 // Sr 1 · Step 2: what is behind a figure of one site.
 async function site({site:asked,month,list,user}){
  month_(month);
  const name=SITES.find(one=>canonicalSiteName(one)===canonicalSiteName(asked));
  if(!name)throw fail(400,'Choose a site.');
  if(!PAYROLL_LISTS.includes(list))throw fail(400,'Choose what to open: days, not on master, or no bank details.');
  if(!(await salary.rolesFor(user))(name).view)throw fail(403,`Salary of ${name} is not given to your login.`);
  const one=siteFacts(await facts(month),name,month),head={site:name,month,monthLabel:monthLabel(month),list};
  if(list==='days'){
   const names=await approval.loginNames();
   return {...head,boxes:dayBoxes(one),holders:dayHolders(one).map(({logins,...holder})=>({...holder,names:logins.map(login=>names.get(lower(login))||login)}))};
  }
  const people=(one.master?.lines||[]).filter(line=>list==='not-on-master'?line.problem:!line.problem&&line.bankProblem);
  return {...head,people:people.map(line=>({employeeId:line.employeeId,name:line.name,designation:line.designation,department:line.department,...(list==='not-on-master'?{missing:line.problem}:{})}))};
 }
 return {status,site};
}

export function registerPayrollDashboard(app,{dashboard,requireSession,isAdministrator=session=>isMisAdministrator(session)}){
 const wrap=fn=>async(req,res,next)=>{try{res.set('Cache-Control','no-store');await fn(req,res);}catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error);}};
 const user=req=>({login:lower(req.session?.login||req.session?.name),name:String(req.session?.name||req.session?.login||'').trim(),administrator:isAdministrator(req.session)});
 app.get('/api/payroll-dashboard/status',requireSession,wrap(async(req,res)=>{res.json(await dashboard.status({month:String(req.query.month||''),user:user(req)}));}));
 app.get('/api/payroll-dashboard/site',requireSession,wrap(async(req,res)=>{res.json(await dashboard.site({site:req.query.site,month:String(req.query.month||''),list:String(req.query.list||''),user:user(req)}));}));
}
