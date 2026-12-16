// The site lists the reports are opened with, and the warm of those reports (Stage 2 of "every report ready at 4 a.m.",
// owner 3 Dec 2026: "fetch the data every day at 4 a.m. ... make this in each and every report").
//
// OT & Multiple Duties, the attendance register, Attendance Shift-wise and the HR feed are built for the login's own sites
// (a duty at another site changes a person's marks), so what they keep (mis_report_kept) belongs to a site list, a "scope".
// Each of those reads notes its scope in app_settings report_prebuild_scopes ({scopeId: {sites, seenAt}}), at most once an
// hour per scope per server; a scope not seen for 14 days drops out.
//
// The nightly (report-prebuild.mjs) then opens, for each scope seen in the 14 days: OT, Shift-wise and the register for the
// dashboard's dates (yesterday-10 to yesterday); the register for the month to yesterday (the menu's dates; the whole
// previous month on the 1st); and the HR feed of every site for the month to yesterday. These are the reads people make,
// so they build what is missing and keep it under the same keys; a piece that still matches is found, not built again.
// In the day, once an hour and only while nobody waits in the report lane, the dashboard's dates are opened again for the
// scopes seen in the last day, so a shift that ended or a card saved since is built before someone opens the report.
export const SCOPES_KEY='report_prebuild_scopes';
const OPERATIONAL_START='2026-11-01';
const HOUR_MS=3600000,DAY_MS=24*HOUR_MS;

// A scope's name in the settings: '*' for every site, else the login's site list as the reads use it (its order kept, as
// the keys of the kept pieces are made from it).
export const scopeId=sites=>sites==null?'*':JSON.stringify(sites);
const isScope=sites=>sites===null||(Array.isArray(sites)&&sites.every(site=>typeof site==='string'));

const SETTINGS_SCHEMA="CREATE TABLE IF NOT EXISTS app_settings(setting_key TEXT PRIMARY KEY,setting_value JSONB NOT NULL DEFAULT '{}'::jsonb,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())";
// One scope is merged into the object, so notes from two servers at once both stay.
const NOTE_SQL=`INSERT INTO app_settings(setting_key,setting_value,updated_at) VALUES($1,jsonb_build_object($2::text,$3::jsonb),NOW())
 ON CONFLICT(setting_key) DO UPDATE SET setting_value=app_settings.setting_value||jsonb_build_object($2::text,$3::jsonb),updated_at=NOW()`;
const RACE_CODES=['42P07','42710','23505'];
const READ_SQL='SELECT setting_value FROM app_settings WHERE setting_key=$1';
const PRUNE_SQL=`UPDATE app_settings SET setting_value=(SELECT COALESCE(jsonb_object_agg(e.key,e.value),'{}'::jsonb)
 FROM jsonb_each(app_settings.setting_value) AS e WHERE e.value->>'seenAt'>=$2),updated_at=NOW() WHERE setting_key=$1`;

export function createReportScopes({pool,now=()=>Date.now(),everyMs=HOUR_MS,keepDays=14,log=console}){
 const noted=new Map();let ready=null;
 // Two servers making the table at the same moment: the second is told the table exists (42P07), its type exists
 // (42710, seen on PostgreSQL 16 about once in 60 races) or the type's name is taken (23505). The other server has then
 // made it, so the same CREATE ... IF NOT EXISTS is asked once more and finds it; only then is a note written. Before,
 // a 42710 was taken as a failure and that server's note was dropped (16 Dec 2026, release #1746).
 const ensure=()=>ready??=pool.query(SETTINGS_SCHEMA)
  .catch(error=>{if(RACE_CODES.includes(error?.code))return pool.query(SETTINGS_SCHEMA);throw error;})
  .catch(error=>{ready=null;throw error;});
 return {
  // A read's scope: the login's sites as the read uses them, or null for every site. Never waits for the write and never
  // fails the read; a note that could not be written is tried again by the next read.
  note(sites){
   if(!isScope(sites))return false;
   const id=scopeId(sites),time=now(),last=noted.get(id);
   if(last!=null&&time-last<everyMs)return false;
   noted.delete(id);noted.set(id,time);
   if(noted.size>2000)noted.delete(noted.keys().next().value);
   void Promise.resolve().then(ensure).then(()=>pool.query(NOTE_SQL,[SCOPES_KEY,id,JSON.stringify({sites,seenAt:new Date(time).toISOString()})]))
    .catch(error=>{if(noted.get(id)===time)noted.delete(id);log.warn?.('Report scopes: a scope was not noted:',error?.code||error?.message||error);});
   return true;
  },
  // The scopes seen within sinceMs (the 14 days kept unless said), every site first, then the most recently seen.
  async list({client=pool,sinceMs=keepDays*DAY_MS}={}){
   await ensure();
   const value=(await client.query(READ_SQL,[SCOPES_KEY])).rows[0]?.setting_value||{},after=now()-sinceMs;
   return Object.values(value).filter(entry=>entry&&isScope(entry.sites)&&Date.parse(entry.seenAt)>=after)
    .sort((a,b)=>Number(b.sites===null)-Number(a.sites===null)||Date.parse(b.seenAt)-Date.parse(a.seenAt))
    .map(entry=>({sites:entry.sites,seenAt:entry.seenAt}));
  },
  // Drops the scopes not seen for keepDays (the nightly does this). seenAt is an ISO time, so text order is time order.
  async prune(client=pool){
   await ensure();
   return (await client.query(PRUNE_SQL,[SCOPES_KEY,new Date(now()-keepDays*DAY_MS).toISOString()])).rowCount??0;
  },
 };
}

const dayFrom=(date,days)=>new Date(Date.parse(date+'T00:00:00Z')+days*DAY_MS).toISOString().slice(0,10);
const notBeforeStart=date=>date<OPERATIONAL_START?OPERATIONAL_START:date;
// The reads of one warm, in order. today: the IST date. month: false for the day-time warm (the dashboard's dates only).
export function warmTasks(today,scopes,{month=true,defaultDays=11}={}){
 const yesterday=dayFrom(today,-1);
 if(yesterday<OPERATIONAL_START)return [];
 const from=notBeforeStart(dayFrom(yesterday,-(defaultDays-1))),monthFrom=notBeforeStart(yesterday.slice(0,8)+'01'),tasks=[];
 for(const {sites} of scopes)for(const family of ['ot','shift-wise','register'])tasks.push({family,sites,from,to:yesterday});
 if(month){
  // The month read gives other weeks than the dashboard's, so it is a read of its own, unless both dates are the same.
  if(monthFrom!==from)for(const {sites} of scopes)tasks.push({family:'register-month',sites,from:monthFrom,to:yesterday});
  tasks.push({family:'hr-feed',sites:null,from:monthFrom,to:yesterday});
 }
 return tasks;
}

// reads: {ot, shiftWise, register, hrFeed}, each ({from,to,sites}) => Promise (server/routes/manpower-report-api.mjs warm).
const READ_OF={ot:'ot','shift-wise':'shiftWise',register:'register','register-month':'register','hr-feed':'hrFeed'};
const nextTurn=()=>new Promise(resolve=>setImmediate(resolve));
// Runs the reads one at a time. Before each: stops when shouldStop() (07:00) or busy() (people waiting) says so. A failed
// read is counted and the rest go on. counts: per family {done, failed, ms}.
export async function runWarm(tasks,reads,{shouldStop=()=>false,busy=()=>false,now=()=>Date.now(),log=console}={}){
 const counts={};let stopped=false,ran=0;
 for(const task of tasks){
  if(shouldStop()||busy()){stopped=true;break;}
  const count=counts[task.family]??={done:0,failed:0,ms:0},started=now();
  try{await reads[READ_OF[task.family]]({from:task.from,to:task.to,sites:task.sites});count.done+=1;}
  catch(error){count.failed+=1;log.warn?.('Report warm ('+task.family+' '+task.from+' to '+task.to+'):',error?.status||error?.code||error?.message||error);}
  count.ms+=now()-started;ran+=1;
  await nextTurn();
 }
 return {tasks:tasks.length,ran,stopped,counts};
}
