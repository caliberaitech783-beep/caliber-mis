// Salary Tracker (owner, 2 Dec 2026): "keep a track on the November salary site wise ... upon clicking the site, it should
// show where it is standing right now. Is the user working? Are they facing any issues?"
// One read of what the payroll screens already keep, per site across his payroll Sr 1 to 13 (shared/salary-tracker.mjs).
//
// It only reads. Every query here is a plain SELECT, one after the other (never several connections at once), on the
// month and the sites asked. Nothing is read per employee except the people with work in a locked roster (read once for
// each lock and kept), and the salary master is never read here: Salary Processing is asked how it judges those people
// (masterPeek, which builds and saves nothing) and answers a yes or no for each, kept here as counts. It never calls
// the payroll reads that build or settle something on the way, and a table that is not made yet reads as empty. Bank
// details and salary figures of a person never reach this file.
import {REGION_DATA} from '../../shared/region-scope.mjs';
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {isMisAdministrator} from '../../shared/mis-admin-access.mjs';
import {siteKey as approvalSiteKey,siteRegion,levelLabel,indiaDate} from '../../shared/attendance-approval.mjs';
import {validMonth,rosterRange,monthDays,monthEnded,monthLabel} from '../../shared/final-roster.mjs';
import {runScheme} from '../../shared/salary-calc.mjs';
import {TRACKER_STEPS,SIGNED_IN_MINUTES,PROBLEM_DAYS,PAYROLL_PATHS,daysFacts,siteSteps,siteLine,siteRoles,trackerSites,peopleRows,problemSite,requestWords,siteProblems,trailWords,
 defaultTrackerMonth} from '../../shared/salary-tracker.mjs';

const SITES=REGION_DATA.flatMap(region=>region.sites);
const SHEET_LABEL={HPC:'HPC',FIX:'Non-HPC',SITE:'Site Staff',ALL:'HPC + Non-HPC'};
const STAGE_ACTIONS=['rhr-passed','approved','sent-back'];
const ACTIONS_SHOWN=300,EVENTS_READ=2000,DAY_MS=86400000,ROSTERS_KEPT=400;
// A successful request whose work the day, roster or salary trail already tells: it is not told a second time.
const TOLD_BY_TRAIL=new Set(['POST /api/attendance-approval/act','POST /api/attendance-approval/no-work','POST /api/attendance-approval/unlock/verify','POST /api/final-roster/final','POST /api/final-roster/lock',
 'POST /api/final-roster/unlock/verify','POST /api/salary/save','POST /api/salary/review/hold','POST /api/salary/review/unhold','POST /api/salary/review/pass','POST /api/salary/review/approve','POST /api/salary/review/return',
 'POST /api/salary/review/otp','POST /api/salary/review/otp/verify','POST /api/salary/review/otp/cancel','POST /api/salary/bank/export','POST /api/salary/bank/download']);

const lower=value=>String(value||'').trim().toLowerCase();
const fail=(status,message)=>Object.assign(new Error(message),{status});
const iso=value=>{if(!value)return null;const time=new Date(value).getTime();return Number.isFinite(time)?new Date(time).toISOString():null;};
const shortDate=date=>String(date||'').slice(0,10).split('-').reverse().join('-');
const knownSite=asked=>{const key=canonicalSiteName(asked);return key?SITES.find(site=>canonicalSiteName(site)===key)||'':'';};
const keysOf=site=>[...new Set([canonicalSiteName(site),approvalSiteKey(site)].filter(Boolean))];
const list=value=>Array.isArray(value)?value:[];

// masterPeek(people,site): Salary Processing's own judgement of the salary master for the people given (salary.mjs).
// Without it the salary master step is not judged.
export function createSalaryTracker({pool,approvers,finance,loginNames,masterPeek=null,now=()=>Date.now(),env=process.env}){
 // A table the payroll screens have not made yet reads as empty; any other failure is a failure.
 const tableMissing=error=>error?.code==='42P01';
 const read=async(sql,params=[])=>{try{return (await pool.query(sql,params)).rows;}catch(error){if(tableMissing(error))return [];throw error;}};
 const given=async(fn,empty)=>{try{return (await fn())||empty;}catch(error){if(tableMissing(error))return empty;throw error;}};
 const lists=async()=>({approvers:await given(approvers,[]),finance:await given(finance,[]),names:await given(loginNames,new Map())});
 const loginsOf=roles=>[...new Set(['siteHr','officeHr','rhr','director','finance'].flatMap(key=>roles[key]||[]))];

 // The facts of each site for the month, in the order of the sites asked. dayTrail: also the trail of each day (one site).
 async function monthFacts(sites,month,{approvers:approverList,finance:financeList},{dayTrail=false}={}){
  const range=rosterRange(month,env),dates=monthDays(month,env),ended=monthEnded(month,indiaDate(now()),env);
  const siteOf=new Map();for(const site of sites)for(const key of keysOf(site))siteOf.set(key,site);
  const keys=[...siteOf.keys()],by=rows=>{const map=new Map(sites.map(site=>[site,[]]));for(const row of rows)map.get(siteOf.get(row.site_key))?.push(row);return map;};
  const days=by(await read(`SELECT site_key,book_date::text AS date,level,status,updated_at${dayTrail?',trail':''} FROM mis_attendance_days WHERE site_key=ANY($1::text[]) AND book_date BETWEEN $2::date AND $3::date`,[keys,range.from,range.to]));
  const rosters=by(await read('SELECT site_key,roster1,roster2,locked_at,locked_by,locked_name,trail FROM mis_final_roster_months WHERE month=$1 AND site_key=ANY($2::text[])',[month,keys]));
  const runs=by(await read(`SELECT calc_no,site_key,scheme,status,totals->>'employees' AS employees,totals->>'toPay' AS to_pay,roster_locked_at,saved_by,saved_name,saved_at
   FROM mis_salary_runs WHERE replaced_at IS NULL AND calc_no IS NOT NULL AND month=$1 AND site_key=ANY($2::text[]) ORDER BY scheme,saved_at`,[month,keys]));
  const stages=by(await read(`SELECT DISTINCT ON (site_key,calc_no,action) site_key,calc_no,action,role,by_login,by_name,at,remark FROM mis_salary_trail
   WHERE month=$1 AND site_key=ANY($2::text[]) AND action=ANY($3::text[]) ORDER BY site_key,calc_no,action,at DESC`,[month,keys,STAGE_ACTIONS]));
  const lastTrail=by(await read('SELECT site_key,max(at) AS at FROM mis_salary_trail WHERE month=$1 AND site_key=ANY($2::text[]) GROUP BY site_key',[month,keys]));
  const holds=by(await read(`SELECT site_key,count(*) FILTER (WHERE ended_at IS NULL)::int AS on_hold,count(*) FILTER (WHERE ended_at IS NULL AND auto)::int AS by_system,
    count(*) FILTER (WHERE ended_at IS NULL AND NOT auto AND held_role='RHR')::int AS by_rhr,count(*) FILTER (WHERE ended_at IS NULL AND NOT auto AND held_role='Director')::int AS by_director,
    COALESCE(sum(to_pay) FILTER (WHERE ended_at IS NULL),0)::float8 AS amount,count(*) FILTER (WHERE ended_how='released')::int AS released
   FROM mis_salary_holds WHERE month=$1 AND site_key=ANY($2::text[]) GROUP BY site_key`,[month,keys]));
  const files=by(await read('SELECT file_no,kind,site_key,calc_no,employees,total::float8 AS total,exported_by,exported_name,exported_at FROM mis_salary_bank_files WHERE month=$1 AND site_key=ANY($2::text[]) ORDER BY exported_at',[month,keys]));
  const waiting=by(await read(`SELECT site_key,kind,count(*)::int AS count,COALESCE(sum(amount),0)::float8 AS amount FROM mis_salary_payments
   WHERE month=$1 AND site_key=ANY($2::text[]) AND file_id IS NULL AND cancelled_at IS NULL GROUP BY site_key,kind`,[month,keys]));
  const entries=by(await read('SELECT site_key,count(*)::int AS count FROM mis_salary_adjustments WHERE month=$1 AND site_key=ANY($2::text[]) AND replaced_at IS NULL GROUP BY site_key',[month,keys]));
  const sum=(rows,key)=>rows.reduce((total,row)=>total+(Number(row[key])||0),0);
  const masters=await mastersOf(sites.map(site=>rosters.get(site)[0]).filter(row=>row?.locked_at).map(row=>({site_key:row.site_key,locked_at:row.locked_at,site:siteOf.get(row.site_key)})),month);
  return sites.map(site=>{
   const roster=rosters.get(site)[0]||{},stage=(calcNo,action)=>stages.get(site).find(row=>row.calc_no===calcNo&&row.action===action)||null;
   const told=row=>row&&{by:row.by_name||row.by_login,at:iso(row.at)};
   const sheets=runs.get(site).map(run=>{
    const scheme=runScheme(run.scheme)||'ALL',back=stage(run.calc_no,'sent-back');
    return {calcNo:run.calc_no,scheme,schemeLabel:SHEET_LABEL[scheme],status:run.status,savedBy:run.saved_name||run.saved_by,savedAt:iso(run.saved_at),rosterLockedAt:iso(run.roster_locked_at),
     employees:Number(run.employees)||0,toPay:Number(run.to_pay)||0,sentBack:run.status==='returned'&&back?{by:back.by_name||back.by_login,role:back.role,at:iso(back.at),remark:back.remark}:null,
     rhr:['rhr_passed','approved'].includes(run.status)?told(stage(run.calc_no,'rhr-passed')):null,director:run.status==='approved'?told(stage(run.calc_no,'approved')):null};
   });
   const wait=kind=>{const rows=waiting.get(site).filter(row=>row.kind===kind);return {count:sum(rows,'count'),amount:sum(rows,'amount')};};
   const facts={site,month,monthEnded:ended,
    days:daysFacts(days.get(site).map(row=>({date:row.date,level:Number(row.level),status:row.status,updatedAt:iso(row.updated_at)})),dates),
    roster:{roster1:roster.roster1||null,roster2:roster.roster2||null,lockedAt:iso(roster.locked_at),lockedBy:roster.locked_name||roster.locked_by||'',trail:list(roster.trail)},
    sheets,holds:{onHold:sum(holds.get(site),'on_hold'),byRhr:sum(holds.get(site),'by_rhr'),byDirector:sum(holds.get(site),'by_director'),bySystem:sum(holds.get(site),'by_system'),amount:sum(holds.get(site),'amount'),
     released:sum(holds.get(site),'released')},
    bank:{files:files.get(site).map(file=>({fileNo:file.file_no,kind:file.kind,calcNo:file.calc_no,employees:Number(file.employees)||0,total:Number(file.total)||0,exportedBy:file.exported_name||file.exported_by,exportedAt:iso(file.exported_at)})),
     waitingMain:wait('main'),waitingRelease:wait('release')},
    adjustments:sum(entries.get(site),'count'),lastTrailAt:iso(lastTrail.get(site).map(row=>row.at).sort((a,b)=>new Date(b)-new Date(a))[0]),
    roles:siteRoles({approvers:approverList,finance:financeList,site})};
   if(roster.locked_at&&masters.has(roster.site_key))facts.master=masters.get(roster.site_key);
   return {facts,dayRows:days.get(site)};
  });
 }

 // Signed in now (seen in the last 15 minutes) and last seen, per login → Map(login → {lastSeenAt,signedIn}).
 async function sessionsOf(logins){
  const out=new Map();if(!logins.length)return out;
  for(const row of await read('SELECT login,max(last_seen_at) AS seen FROM user_login_history WHERE login=ANY($1::text[]) GROUP BY login',[logins]))out.set(row.login,{lastSeenAt:iso(row.seen),signedIn:false});
  const live=await read('SELECT lower(trim(login_name)) AS login,max(last_seen_at) AS seen FROM auth_sessions WHERE lower(trim(login_name))=ANY($1::text[]) AND created_at>$2::timestamptz GROUP BY 1',[logins,iso(now()-30*DAY_MS)]);
  for(const row of live){
   const seen=new Date(row.seen).getTime(),held=out.get(row.login);
   out.set(row.login,{lastSeenAt:iso(Math.max(seen,held?.lastSeenAt?new Date(held.lastSeenAt).getTime():0)),signedIn:seen>=now()-SIGNED_IN_MINUTES*60000});
  }
  return out;
 }

 // The recorded payroll requests since a moment, newest first: the refused and failed ones (what the person saw is in
 // reason), or the ones that went through for the logins given. The tracker's own requests are never among them.
 const pathSql=first=>'('+PAYROLL_PATHS.map((_,index)=>`request_path LIKE $${first+index}`).join(' OR ')+")";
 const pathParams=PAYROLL_PATHS.map(path=>path+'%');
 const eventOut=row=>({id:Number(row.id),at:iso(row.at),login:row.login,name:row.name,method:row.method,path:row.path,reason:row.reason,status:row.status,changedFields:row.changedFields});
 const EVENT_COLUMNS='id,occurred_at AS at,lower(trim(actor_login)) AS login,actor_name AS name,request_method AS method,request_path AS path,reason,status_code AS status,changed_fields AS "changedFields"';
 const failedSince=async since=>(await read(`SELECT ${EVENT_COLUMNS} FROM audit_events WHERE outcome='Failed' AND occurred_at>=$1::timestamptz AND ${pathSql(2)} AND request_path NOT LIKE '/api/salary/tracker%'
  ORDER BY occurred_at DESC LIMIT ${EVENTS_READ}`,[iso(since),...pathParams])).map(eventOut);
 const doneSince=async(since,logins)=>logins.length?(await read(`SELECT ${EVENT_COLUMNS} FROM audit_events WHERE outcome='Success' AND occurred_at>=$1::timestamptz AND lower(trim(actor_login))=ANY($2::text[]) AND ${pathSql(3)}
  AND request_path NOT LIKE '/api/salary/tracker%' ORDER BY occurred_at DESC LIMIT ${ACTIONS_SHOWN}`,[iso(since),logins,...pathParams])).map(eventOut):[];

 // The people with work (payable days or OT days) in each locked roster → Map(roster key → [{number,name,designation}]).
 // A locked roster does not change until it is unlocked and locked again, so the large stored roster is read once for
 // each lock and the short list kept here; a roster locked again in between is not judged in this reading.
 const worked=new Map();
 async function workersOf(locks,month){
  const keep=(key,lockedAt)=>[key,month,iso(lockedAt)].join('|'),fresh=locks.filter(lock=>!worked.has(keep(lock.site_key,lock.locked_at)));
  if(fresh.length){
   const found=new Map(fresh.map(lock=>[keep(lock.site_key,lock.locked_at),new Map()])),moved=new Set();
   for(const row of await read(`SELECT m.site_key,m.locked_at,p->>'number' AS number,p->>'name' AS name,p->>'designation' AS designation FROM mis_final_roster_months m
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(m.snapshot->'people')='array' THEN m.snapshot->'people' ELSE '[]'::jsonb END) AS p
    WHERE m.site_key=ANY($1::text[]) AND m.month=$2 AND m.locked_at IS NOT NULL
     AND (COALESCE(NULLIF(p->>'payableDays','')::numeric,0)>0 OR COALESCE(NULLIF(p->>'otDays','')::numeric,0)>0)`,[fresh.map(lock=>lock.site_key),month])){
    const people=found.get(keep(row.site_key,row.locked_at)),number=String(row.number||'').trim();
    if(!people){moved.add(row.site_key);continue;}
    if(number&&!people.has(number))people.set(number,{number,name:String(row.name||''),designation:String(row.designation||'')});
   }
   for(const lock of fresh)if(!moved.has(lock.site_key))worked.set(keep(lock.site_key,lock.locked_at),[...found.get(keep(lock.site_key,lock.locked_at)).values()]);
   for(const key of worked.keys()){if(worked.size<=ROSTERS_KEPT)break;worked.delete(key);}
  }
  return new Map(locks.filter(lock=>worked.has(keep(lock.site_key,lock.locked_at))).map(lock=>[lock.site_key,worked.get(keep(lock.site_key,lock.locked_at))]));
 }

 // Those people against the salary master, as Salary Processing judges them at this moment: counts for each scheme, per
 // roster key. locks: [{site_key,locked_at,site}]. Asked for Step 1 and for the pressed site alike, so the two can never
 // name a different step for one site.
 async function mastersOf(locks,month){
  const out=new Map();if(!masterPeek||!locks.length)return out;
  const people=await workersOf(locks,month);
  for(const lock of locks){
   const peek=people.has(lock.site_key)?await given(()=>masterPeek(people.get(lock.site_key),lock.site),null):null;
   if(!peek)continue;
   const schemes={HPC:{working:0,incomplete:0,noBank:0},FIX:{working:0,incomplete:0,noBank:0},SITE:{working:0,incomplete:0,noBank:0}};let noScheme=0;
   for(const person of list(peek.people)){
    const part=schemes[person.scheme];
    if(!part)noScheme+=1;
    else{part.working+=1;if(person.problem)part.incomplete+=1;else if(person.noBank)part.noBank+=1;}
   }
   out.set(lock.site_key,{schemes,noScheme,hrWarning:String(peek.hrWarning||'')});
  }
  return out;
 }

 const head=month=>{const range=rosterRange(month,env);return {month,monthLabel:monthLabel(month),range:{from:range.from,to:range.to,closesOn:range.closesOn||''},readAt:iso(now())};};

 // Step 1: one line per site the login may see.
 async function overview({month,user}){
  if(!validMonth(month))throw fail(400,'Choose a month from November 2026.');
  const known=await lists(),mine=trackerSites({sites:SITES,approvers:known.approvers,login:user.login,administrator:user.administrator});
  if(!mine.length)return {...head(month),steps:TRACKER_STEPS,sites:[]};
  const all=await monthFacts(mine,month,known);
  const sessions=await sessionsOf([...new Set(all.flatMap(({facts})=>loginsOf(facts.roles)))]);
  const failed=await failedSince(now()-DAY_MS);
  return {...head(month),steps:TRACKER_STEPS,sites:all.map(({facts})=>{
   const logins=loginsOf(facts.roles),signed=logins.filter(login=>sessions.get(login)?.signedIn);
   return {...siteLine(facts),region:siteRegion(facts.site),signedIn:signed.length,signedInNames:signed.map(login=>known.names.get(login)||login).slice(0,8),people:logins.length,
    problems24h:siteProblems(failed,{site:facts.site,logins,names:known.names}).length};
  })};
 }

 // Step 2: the pressed site. Where it stands, its people, and the problems they met in the last seven days.
 async function site({site:asked,month,user}){
  if(!validMonth(month))throw fail(400,'Choose a month from November 2026.');
  const name=knownSite(asked);
  if(!name)throw fail(400,'Choose a location.');
  const known=await lists();
  if(!trackerSites({sites:[name],approvers:known.approvers,login:user.login,administrator:user.administrator}).length)throw fail(403,`The Salary Tracker of ${name} is not given to your login.`);
  const [{facts,dayRows}]=await monthFacts([name],month,known,{dayTrail:true}),keys=keysOf(name);
  const line=siteLine(facts),logins=loginsOf(facts.roles),since=now()-PROBLEM_DAYS*DAY_MS;
  const problems=siteProblems(await failedSince(since),{site:name,logins,names:known.names});
  const actions=[];
  const act=(login,person,what,at)=>{const who=lower(login);if(who&&iso(at))actions.push({login:who,name:String(person||'').trim()||known.names.get(who)||who,what,at:iso(at)});};
  const why=entry=>entry?.reason?`: “${entry.reason}”`:'';
  for(const row of dayRows)for(const entry of list(row.trail))act(entry?.by,entry?.name,`${trailWords(entry.action,'day')} · ${shortDate(row.date)}${['approved','sent_back'].includes(entry.action)&&levelLabel(entry.level)?' · '+levelLabel(entry.level):''}${why(entry)}`,entry?.at);
  for(const entry of facts.roster.trail)act(entry?.by,entry?.name,trailWords(entry?.action,'roster')+why(entry),entry?.at);
  // Saving a calculation writes the calculation and no line in the salary trail, so each save is told from the saved
  // calculations themselves, the replaced ones too (the salary screens build their own trail the same way).
  for(const run of await read('SELECT calc_no,scheme,saved_by,saved_name,saved_at FROM mis_salary_runs WHERE calc_no IS NOT NULL AND month=$1 AND site_key=ANY($2::text[]) ORDER BY saved_at DESC LIMIT '+ACTIONS_SHOWN,[month,keys]))
   act(run.saved_by,run.saved_name,[trailWords('saved','salary'),run.calc_no,SHEET_LABEL[runScheme(run.scheme)||'ALL']].join(' · '),run.saved_at);
  for(const row of await read('SELECT action,by_login,by_name,at,calc_no,employee_name,remark FROM mis_salary_trail WHERE site_key=ANY($1::text[]) AND month=$2 ORDER BY at DESC LIMIT '+ACTIONS_SHOWN,[keys,month]))
   act(row.by_login,row.by_name,[trailWords(row.action,'salary'),row.calc_no,row.employee_name].filter(Boolean).join(' · ')+(row.remark?`: “${row.remark}”`:''),row.at);
  for(const event of await doneSince(since,logins)){
   const told=problemSite(event);
   if(TOLD_BY_TRAIL.has(`${String(event.method).toUpperCase()} ${event.path}`)||(told&&approvalSiteKey(told)!==approvalSiteKey(name)))continue;
   act(event.login,event.name,requestWords(event.method,event.path),event.at);
  }
  actions.sort((a,b)=>b.at.localeCompare(a.at));
  const sessions=await sessionsOf([...new Set([...logins,...actions.map(action=>action.login),...problems.map(problem=>problem.login)])]);
  return {...head(month),site:name,region:siteRegion(name),line,steps:siteSteps(facts),days:facts.days.byDate,
   people:peopleRows({roles:facts.roles,turn:line.turn,names:known.names,sessions,actions,problems}),problems,actions:actions.slice(0,ACTIONS_SHOWN)};
 }

 // The Step 1 line of each site given (siteLine), for a caller that decides itself who may see a site: the Payroll
 // Dashboard's Sr 1 shows "Waiting with" from it (owner, 2 Dec 2026: "add waiting with column in Sr 1"). The same facts
 // and the same rule as overview, so the two Sr Nos cannot say different things; no session and no problem is read.
 async function places({month,sites}){
  if(!validMonth(month))throw fail(400,'Choose a month from November 2026.');
  const wanted=[...new Set(list(sites).map(knownSite).filter(Boolean))];
  if(!wanted.length)return [];
  return (await monthFacts(wanted,month,await lists())).map(({facts})=>siteLine(facts));
 }

 return {overview,site,places};
}

export function registerSalaryTracker(app,{tracker,requireSession,isAdministrator=session=>isMisAdministrator(session)}){
 const wrap=fn=>async(req,res,next)=>{try{res.set('Cache-Control','no-store');await fn(req,res);}catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error);}};
 const user=req=>({login:lower(req.session?.login||req.session?.name),name:String(req.session?.name||req.session?.login||'').trim(),administrator:isAdministrator(req.session)});
 const month=req=>String(req.query?.month||'').trim()||defaultTrackerMonth(indiaDate(Date.now()));
 // A read that went through leaves no entry in the audit trail. A refused one is recorded, as every refused payroll
 // request is (server/rules/audit-trail.mjs, auditPayrollRefusal); the tracker never counts its own among the problems.
 app.get('/api/salary/tracker',requireSession,wrap(async(req,res)=>{const answer=await tracker.overview({month:month(req),user:user(req)});req.audit=false;res.json(answer);}));
 app.get('/api/salary/tracker/site',requireSession,wrap(async(req,res)=>{const answer=await tracker.site({site:String(req.query?.site||'').trim(),month:month(req),user:user(req)});req.audit=false;res.json(answer);}));
}
