// The 4 a.m. run (owner, 3 Dec 2026: "fetch the data every day at 4 a.m. So whenever somebody logs in, so this data has
// to be pre-applied, so it will not take much of the time to open").
//
// Nightly, from 04:00 IST: the log book pieces (logbook-pieces.mjs) of yesterday and the 44 days before it are built where
// they are missing or no longer match their cards — the default 11 days of the reports (yesterday-10..yesterday) first,
// newest day first, then the rest. Once the 11 days are ready the Trip Timing & Gap reading of those days is read
// (timing-steps-api.mjs prime), so the first open of the morning is already held. Pieces older than 45 days are removed.
// If the run is not finished by 07:00 IST it stops; people are working by then, and the catch-up does the default days.
//
// Day-time catch-up, every 10 minutes: within the default 11 days, the site-days whose cards changed since their piece was
// built are built again, newest first, at most `perPass` a pass, and only while the report lane is not busy. An open never
// waits for it: it reads a changed day live itself (readLogbookRows), so a card saved after 4 a.m. shows at once.
//
// One run for the whole database: an advisory lock while it works, and a claim row in app_settings
// (report_prebuild_nightly: {date,startedAt,doneAt,stoppedAt,built,failed,bytes}) that says how far tonight's run got. A run
// cut by a release or restart carries on from what is missing (what matches is never built again), and once the claim
// for the date is done the nightly does not run again that day. The staging slot never runs it.
// REPORT_PREBUILD=0 turns off the run and the catch-up (and the use of pieces at an open).
//
// Stage 2 (4 Dec 2026): after the default 11 days and the Trip Timing reading, the nightly opens OT & Multiple Duties,
// Shift-wise and the attendance register (the dashboard's dates and the month) for every site list used in the last 14
// days, and the HR feed of the month (report-scopes.mjs warmTasks), then builds the older days. What those reads keep
// (mis_report_kept) past 45 days is removed with the pieces. In the day, once in each clock hour (IST) and only while
// nobody waits in the report lane, the catch-up opens the dashboard's dates again for the lists used in the last day, so
// a shift that ended or a card saved since is built before the first open: the first idle catch-up after 06:00 warms the
// end of Shift C at once (review, 4 Dec 2026). A warm cut by 07:00 or by people waiting is carried on at the next idle
// catch-up with the reads not made this hour. The hour is kept per server: each server's memory gets warm, and the
// database keeps one copy.
import {LOGBOOK_FAMILY,logbookDaySignatures,buildLogbookPieces} from './logbook-pieces.mjs';
import {readPieceFingerprints,purgePieces,reportPrebuildEnabled,pieceKey} from './report-pieces.mjs';
import {purgeKept,keptSize} from './report-kept.mjs';
import {warmTasks,runWarm} from './report-scopes.mjs';
import {isLiveSlot} from './health-report.mjs';

export const PREBUILD_CLAIM_KEY='report_prebuild_nightly';
const LOCK_SQL="SELECT pg_try_advisory_lock(hashtext('mis_report_pieces')) AS ok";
const UNLOCK_SQL="SELECT pg_advisory_unlock(hashtext('mis_report_pieces'))";
const SETTINGS_SCHEMA="CREATE TABLE IF NOT EXISTS app_settings(setting_key TEXT PRIMARY KEY,setting_value JSONB NOT NULL DEFAULT '{}'::jsonb,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())";
const READ_CLAIM_SQL='SELECT setting_value FROM app_settings WHERE setting_key=$1';
const SAVE_CLAIM_SQL=`INSERT INTO app_settings (setting_key,setting_value,updated_at) VALUES ($1,$2::jsonb,NOW())
 ON CONFLICT (setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=NOW()`;

const DAY_MS=86400000,IST_MS=330*60000;
// India keeps one clock all year (UTC+05:30), so the date and minute of the day are worked out from a fixed offset.
const istClock=ms=>{const shifted=new Date(ms+IST_MS);return {date:shifted.toISOString().slice(0,10),minutes:shifted.getUTCHours()*60+shifted.getUTCMinutes()};};
// The clock hour (IST) a moment falls in, e.g. 2026-12-04T06: the day-time warm runs once in each.
const hourOf=ms=>{const {date,minutes}=istClock(ms);return date+'T'+String(Math.floor(minutes/60)).padStart(2,'0');};
const warmKey=task=>[task.family,task.from,task.to,JSON.stringify(task.sites??null)].join('|');
const dayFrom=(date,days)=>new Date(Date.parse(date+'T00:00:00Z')+days*DAY_MS).toISOString().slice(0,10);
const iso=ms=>new Date(ms).toISOString();
const nextTurn=()=>new Promise(resolve=>setImmediate(resolve));

// Milliseconds from `nowMs` to the next `minutes` past midnight IST, plus 5 seconds so the timer never fires a moment early.
export function nextNightlyDelay(nowMs,minutes){
 const midnight=Date.parse(istClock(nowMs).date+'T00:00:00Z')-IST_MS;
 let target=midnight+minutes*60000;
 if(target<=nowMs)target+=DAY_MS;
 return target-nowMs+5000;
}

// The log book family: the site-day fingerprints of the cards, the stored fingerprints, the build and the removal.
const LOGBOOK_STORE={
 signatures:(client,range)=>logbookDaySignatures(client,range),
 fingerprints:(client,range)=>readPieceFingerprints(client,{family:LOGBOOK_FAMILY,...range}),
 build:(client,days)=>buildLogbookPieces(client,days),
 purge:(client,before)=>purgePieces(client,{family:LOGBOOK_FAMILY,before}),
};

// runner: {prime({from,to})} (timing-steps-api.mjs). busy(): true while the report lane has people waiting.
// batch: site-days built per statement; the run yields to other work between batches.
// scopes: report-scopes.mjs createReportScopes. warmReads: manpower-report-api.mjs warm ({ot,shiftWise,register,hrFeed}).
export function reportPrebuild({pool,ensure=async()=>{},now=()=>Date.now(),log=console,runner=null,intervalMs=10*60000,
 nightlyMinutes=4*60,stopMinutes=7*60,keepDays=45,defaultDays=11,perPass=40,batch=6,firstRunMs=3*60000,
 isLive=()=>isLiveSlot(),busy=()=>false,env=process.env,store=LOGBOOK_STORE,scopes=null,warmReads=null,unusedDays=14,kept=null}){
 // warmHour: the clock hour whose warm is finished. tried: the reads made (or failed) in the current hour's warm.
 let running=false,settingsReady=false,lastRun=null,lastClaim=null,lastWarm=null,warmHour=null,tried={hour:null,keys:new Set()};
 let interval=null,first=null,nightlyTimer=null;

 const readClaim=async client=>(await client.query(READ_CLAIM_SQL,[PREBUILD_CLAIM_KEY])).rows[0]?.setting_value||null;
 const saveClaim=async(client,claim)=>{await client.query(SAVE_CLAIM_SQL,[PREBUILD_CLAIM_KEY,JSON.stringify(claim)]);lastClaim={...claim};};
 // The site-days of the dates whose stored piece is missing or was built from other cards, newest day first.
 const staleDays=async(client,range)=>{
  const [cards,stored]=[await store.signatures(client,range),await store.fingerprints(client,range)];
  return [...cards.values()].filter(day=>stored.get(pieceKey(day.site,day.date))!==day.fingerprint)
   .sort((a,b)=>b.date.localeCompare(a.date)||a.site.localeCompare(b.site));
 };
 // Builds the days a batch at a time; stops early when shouldStop() says so. A failed batch is counted and the run goes on.
 const buildDays=async(client,days,result,{shouldStop=()=>false,claim=null}={})=>{
  for(let i=0;i<days.length;i+=batch){
   if(shouldStop()){result.stopped=true;return false;}
   const part=days.slice(i,i+batch);
   try{
    const {written=0,bytes=0}=await store.build(client,part);
    result.built+=written;result.bytes+=bytes;
    if(claim){claim.built+=written;claim.bytes+=bytes;}
   }catch(error){
    result.failed+=part.length;if(claim)claim.failed+=part.length;
    log.error?.('Report pre-build:',part.map(d=>d.site+' '+d.date).join(', '),error?.code||error?.message||error);
   }
   if(claim)await saveClaim(client,claim);
   await nextTurn();
  }
  return true;
 };
 // One warm: the site lists, then their reads one at a time, leaving out the reads already made this hour. A warm that was
 // cut (07:00, or people waiting) leaves the hour open, so the next idle catch-up carries on with the reads not made; a
 // failed list read waits the hour like a finished warm.
 const warm=async(client,mode,date,{shouldStop=()=>false,stopWhenBusy=false,month,sinceMs})=>{
  if(!scopes||!warmReads)return null;
  const started=now(),hour=hourOf(started);
  if(tried.hour!==hour)tried={hour,keys:new Set()};
  try{
   const lists=await scopes.list({client,...(sinceMs?{sinceMs}:{})});
   const tasks=warmTasks(date,lists,{month,defaultDays}),todo=tasks.filter(task=>!tried.keys.has(warmKey(task)));
   const outcome=await runWarm(todo,warmReads,{shouldStop,busy:stopWhenBusy?busy:()=>false,now,log});
   for(const task of todo.slice(0,outcome.ran))tried.keys.add(warmKey(task));
   if(!outcome.stopped)warmHour=hour;
   return lastWarm={mode,startedAt:iso(started),...outcome,madeThisHour:tasks.length-todo.length,ms:now()-started};
  }catch(error){
   warmHour=hour;
   log.warn?.('Report warm: the site lists were not read:',error?.code||error?.message||error);
   return lastWarm={mode,startedAt:iso(started),error:String(error?.code||error?.message||error)};
  }
 };

 const runOnce=async()=>{
  if(!reportPrebuildEnabled(env))return {skipped:'off'};
  if(!isLive())return {skipped:'not live'};
  if(running)return {skipped:'busy'};
  const started=now(),clock=istClock(started);
  const inWindow=clock.minutes>=nightlyMinutes&&clock.minutes<stopMinutes;
  if(!inWindow&&busy())return {skipped:'report lane busy'};
  running=true;let client=null,locked=false;
  try{
   await ensure();
   client=await pool.connect();
   locked=(await client.query(LOCK_SQL)).rows[0]?.ok===true;
   if(!locked)return {skipped:'another instance'};
   if(!settingsReady){await client.query(SETTINGS_SCHEMA);settingsReady=true;}
   let claim=await readClaim(client);lastClaim=claim;
   const nightly=inWindow&&!(claim?.date===clock.date&&claim?.doneAt);
   if(!nightly&&busy())return {skipped:'report lane busy'};
   const yesterday=dayFrom(clock.date,-1),from=dayFrom(yesterday,-(defaultDays-1)),keepFrom=dayFrom(yesterday,-(keepDays-1));
   const result={mode:nightly?'nightly':'catch-up',startedAt:iso(started),built:0,failed:0,bytes:0,stopped:false};
   if(!nightly){
    await buildDays(client,(await staleDays(client,{from,to:yesterday})).slice(0,perPass),result);
    if(warmHour!==hourOf(now())&&!busy()){
     const warmed=await warm(client,'day',clock.date,{stopWhenBusy:true,month:false,sinceMs:DAY_MS});
     if(warmed)result.warm=warmed;
    }
   }else{
    // Tonight's claim: a new one for a new date, or the one a cut run left (it carries on from what is missing).
    claim=claim?.date===clock.date?{...claim,stoppedAt:null}:{date:clock.date,startedAt:iso(started),doneAt:null,stoppedAt:null,built:0,failed:0,bytes:0};
    await saveClaim(client,claim);
    result.purged=await store.purge(client,keepFrom);
    try{
     result.purgedKept=await purgeKept(client,keepFrom,iso(now()-unusedDays*DAY_MS));
     claim.keptMegabytes=result.keptMegabytes=Math.round(await keptSize(client)/104857.6)/10;
    }catch(error){log.warn?.('Report pre-build: kept report pieces were not removed:',error?.code||error?.message||error);}
    if(scopes)await scopes.prune(client).catch(error=>log.warn?.('Report pre-build: old site lists were not dropped:',error?.code||error?.message||error));
    const shouldStop=()=>{const t=istClock(now());return t.date!==clock.date||t.minutes>=stopMinutes;};
    const near=await buildDays(client,await staleDays(client,{from,to:yesterday}),result,{shouldStop,claim});
    if(near){
     try{await runner?.prime?.({from,to:yesterday});result.primed=true;}
     catch(error){result.primed=false;log.warn?.('Report pre-build: the Trip Timing reading was not read ahead:',error?.message||error);}
     const warmed=await warm(client,'nightly',clock.date,{shouldStop,month:true});
     if(warmed){
      result.warm=warmed;claim.warm=warmed.counts??null;
      if(warmed.stopped)result.stopped=true;
      await saveClaim(client,claim);
     }
     if(!result.stopped)await buildDays(client,await staleDays(client,{from:keepFrom,to:dayFrom(from,-1)}),result,{shouldStop,claim});
    }
    if(result.stopped)claim.stoppedAt=iso(now());else claim.doneAt=iso(now());
    await saveClaim(client,claim);
   }
   lastRun={...result,endedAt:iso(now()),ms:now()-started};
   return result;
  }finally{
   if(client){if(locked)await client.query(UNLOCK_SQL).catch(()=>{});client.release();}
   running=false;
  }
 };

 const tick=()=>void runOnce().catch(error=>log.error?.('Report pre-build:',error?.code||error?.message||error));
 return {
  runOnce,
  // The catch-up every intervalMs (the first a few minutes after start, so a restart in the night carries on soon), and a
  // timer aimed at 04:00 IST so the nightly starts on time rather than at the next catch-up.
  start(){
   if(interval||!reportPrebuildEnabled(env)||!isLive())return false;
   interval=setInterval(tick,intervalMs);interval.unref?.();
   first=setTimeout(tick,firstRunMs);first.unref?.();
   const aim=()=>{nightlyTimer=setTimeout(()=>{tick();aim();},nextNightlyDelay(now(),nightlyMinutes));nightlyTimer.unref?.();};
   aim();
   return true;
  },
  stop(){clearInterval(interval);clearTimeout(first);clearTimeout(nightlyTimer);interval=first=nightlyTimer=null;},
  // /api/health performance.prebuild: tonight's claim as this server last saw it, the last pass it made and its last warm.
  // kept: the kept stores' figures (asked, found, written, failed, megabytes per family); the table's size is in nightly.
  // masters: how often the master lists' mark moved, how many of those kept the same key (no field the reports read
  // changed), the text reads, and the last change by list (createKeptMasters in manpower-report-api.mjs).
  stats:()=>({enabled:reportPrebuildEnabled(env),live:isLive(),running,nightly:lastClaim,lastRun,warm:lastWarm,kept:kept?.stats?.()??null,masters:kept?.masters?.()??null,
   // weekPeople (6 Dec 2026): the register's weeks checked against the employee lists after an edit of them: how many kept
   // their mark (same: the week stays kept), how many moved (built again), and builds that asked outside their list.
   weekPeople:kept?.people?.()??null,
   // weekFlights (6 Dec 2026): the register's weeks a read took from another read that was building them at that moment
   // (shared), the builds waited for that failed (the week was then built by the waiting read), those building now and the
   // reads waiting for one now.
   weekFlights:kept?.flights?.()??null}),
 };
}
