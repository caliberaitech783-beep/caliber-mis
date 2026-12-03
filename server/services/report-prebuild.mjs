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
import {LOGBOOK_FAMILY,logbookDaySignatures,buildLogbookPieces} from './logbook-pieces.mjs';
import {readPieceFingerprints,purgePieces,reportPrebuildEnabled,pieceKey} from './report-pieces.mjs';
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
export function reportPrebuild({pool,ensure=async()=>{},now=()=>Date.now(),log=console,runner=null,intervalMs=10*60000,
 nightlyMinutes=4*60,stopMinutes=7*60,keepDays=45,defaultDays=11,perPass=40,batch=6,firstRunMs=3*60000,
 isLive=()=>isLiveSlot(),busy=()=>false,env=process.env,store=LOGBOOK_STORE}){
 let running=false,settingsReady=false,lastRun=null,lastClaim=null;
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
   }else{
    // Tonight's claim: a new one for a new date, or the one a cut run left (it carries on from what is missing).
    claim=claim?.date===clock.date?{...claim,stoppedAt:null}:{date:clock.date,startedAt:iso(started),doneAt:null,stoppedAt:null,built:0,failed:0,bytes:0};
    await saveClaim(client,claim);
    result.purged=await store.purge(client,keepFrom);
    const shouldStop=()=>{const t=istClock(now());return t.date!==clock.date||t.minutes>=stopMinutes;};
    const near=await buildDays(client,await staleDays(client,{from,to:yesterday}),result,{shouldStop,claim});
    if(near){
     try{await runner?.prime?.({from,to:yesterday});result.primed=true;}
     catch(error){result.primed=false;log.warn?.('Report pre-build: the Trip Timing reading was not read ahead:',error?.message||error);}
     await buildDays(client,await staleDays(client,{from:keepFrom,to:dayFrom(from,-1)}),result,{shouldStop,claim});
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
  // /api/health performance.prebuild: tonight's claim as this server last saw it, and the last pass it made.
  stats:()=>({enabled:reportPrebuildEnabled(env),live:isLive(),running,nightly:lastClaim,lastRun}),
 };
}
