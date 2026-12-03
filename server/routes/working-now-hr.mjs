// HR Pulse › Dashboard › Working now (owner, 3 Dec 2026, on HR Pulse's Dashboard: "also show how many users are working
// on which site"; asked what to count, he chose the logins signed in right now, in both softwares). HR Pulse's server
// asks for Pulse-II's half with the key both servers share (HR_SYNC_KEY here, MIS_SYNC_KEY there), in the header
// X-HR-Pulse-Key. The browser never calls this, and it only reads.
//
//  GET /api/integrations/hr/working-now → {asOf,withinSeconds,logins:[{login,name,scope,sites,place,lastSeenAt}]}
//
// A login is working now when one of its sessions was seen in the last 3 minutes: an open Pulse-II tab reports itself
// every minute (/api/session-heartbeat) and every request touches its session. One line a login, its latest session.
// Tender tracking sessions are not Pulse-II's and are left out. The place is the one the User Sessions screen shows
// (userSessionLocationName): scope says whether it is one site, several, every location or none.
import {keyMatches} from './salary-hold-hr.mjs';
import {assignedUserSiteName,userSessionLocationName} from '../../shared/site-location.mjs';

export const WORKING_WINDOW_SECONDS=180;
export const WORKING_NOW_MAX=2000;

const text=value=>String(value??'').trim();
const clean=(value,max)=>text(value).replace(/[\u0000-\u001f\u007f]+/g,' ').slice(0,max);
const list=value=>(Array.isArray(value)?value:text(value).split('|')).map(item=>clean(item,80)).filter(Boolean);

// Where a login is placed, in the words of the User Sessions screen and as a list of sites HR Pulse can count by.
export function workingPlace(user={},roleLabel=''){
 const place=userSessionLocationName(user||{},roleLabel);
 if(place==='All locations')return {scope:'all',sites:[],place};
 if(place==='Not assigned')return {scope:'none',sites:[],place};
 const assigned=list(assignedUserSiteName(user||{})),sites=assigned.length?assigned:list(user?.managerSites);
 // A region with no sites named is several sites that HR Pulse cannot list: it shows the place as written.
 if(!sites.length)return {scope:'several',sites:[],place};
 return {scope:sites.length>1?'several':'site',sites,place};
}

export const WORKING_NOW_SQL=`SELECT DISTINCT ON (recent.who) recent.name,recent.login,recent."roleLabel",recent."lastSeenAt",user_master.record_data AS "userRecord"
 FROM (
  SELECT sessions.employee_name AS name,sessions.login_name AS login,sessions.last_seen_at AS "lastSeenAt",
   COALESCE(NULLIF(sessions.permissions->>'adminLevel',''),NULLIF(sessions.assigned_role,''),NULLIF(sessions.user_type,''),sessions.role) AS "roleLabel",
   lower(trim(COALESCE(NULLIF(trim(sessions.login_name),''),sessions.employee_name))) AS who
  FROM auth_sessions AS sessions
  WHERE sessions.last_seen_at>NOW()-make_interval(secs=>$1::int)
   AND COALESCE(sessions.permissions->>'application','')<>'Tender'
 ) AS recent
 LEFT JOIN LATERAL (
  SELECT users.record_data
  FROM master_records AS users
  WHERE users.master_name='Users & employees'
   AND ((recent.login<>'' AND lower(trim(users.record_data->>'login'))=lower(trim(recent.login)))
     OR (recent.name<>'' AND lower(trim(users.record_data->>'employee'))=lower(trim(recent.name))))
  ORDER BY CASE WHEN lower(trim(users.record_data->>'login'))=lower(trim(recent.login)) THEN 0 ELSE 1 END,users.created_at DESC
  LIMIT 1
 ) AS user_master ON TRUE
 WHERE recent.who<>''
 ORDER BY recent.who,recent."lastSeenAt" DESC
 LIMIT ${WORKING_NOW_MAX}`;

export function createWorkingNowHr({pool,now=Date.now,locate=workingPlace}){
 return {
  async logins(){
   const {rows}=await pool.query(WORKING_NOW_SQL,[WORKING_WINDOW_SECONDS]);
   return {asOf:new Date(now()).toISOString(),withinSeconds:WORKING_WINDOW_SECONDS,logins:rows.map(row=>{
    const login=clean(row.login,80).toLowerCase(),name=clean(row.name,80);
    return {login:login||name.toLowerCase(),name:name||login,...locate(row.userRecord||{},row.roleLabel),lastSeenAt:new Date(row.lastSeenAt).toISOString()};
   })};
  },
 };
}

export function registerWorkingNowHr(app,{working,key=()=>process.env.HR_SYNC_KEY}){
 // The key and nothing else: no login is acting, and the read is not written to the audit trail (HR Pulse asks twice a minute).
 const guard=(req,res,next)=>{
  res.set('Cache-Control','private, no-store');
  req.audit=false;
  if(!keyMatches(req.get('x-hr-pulse-key'),key()))return res.status(401).json({error:'HR Pulse key required.'});
  return next();
 };
 app.get('/api/integrations/hr/working-now',guard,async(req,res,next)=>{
  try{res.json(await working.logins());}catch(error){next(error);}
 });
}
