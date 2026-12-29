// Who punched, for the attendance build (owner, 24 Nov 2026: "attendance should be fetched if there is punch", with
// "Card + punch" chosen: a trip card left out of attendance because its driver could not be matched to one Employee
// Master person counts when that Caliber ID punched the biometric machine that day at that site. Nobody is marked
// present without a card).
//
// The punches are the site machines' (from HR Pulse, the same read as Caliber Punch Re-check) and the imported ones
// (mis_biometric_punches). HR Pulse is asked at most once per date range every few minutes and waited for only briefly:
// when it does not answer, the attendance read goes on with the imported punches, exactly as without punches.
import {employeeNumber,hrSiteName} from '../../shared/hr-employee-master.mjs';
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {readHrPunchesWithDayBefore} from './hr-machine-punches.mjs';
import {importedDays,machineDays,mergeBiometricDays} from '../../shared/trip-biometric-check.mjs';

// Fixed blocks of dates (28 Nov 2026). HR Pulse's Attendance roster asks for one day at a time, and each ask reads that day
// with two days on either side. The machine punches were kept by the exact dates asked, so every day asked read about six
// days of every site's punches from HR Pulse again (about 120,000 punches), which no other ask could use. They are now read
// in fixed blocks of PUNCH_BLOCK_DAYS dates counted from 1 Nov 2026, each kept for a few minutes: an ask takes the one or
// two blocks its dates fall in, and the asks for the neighbouring days find them already read. A block is about the size
// of one read before, so HR Pulse is never asked for more at once than it was.
// A block is read with the day before it (hr-machine-punches.mjs), and HR Pulse sends the morning after its last date, so
// a night duty across a block's edge is paired as it was; each block gives only the days of its own dates.
export const PUNCH_BLOCK_DAYS=4;
const BLOCK_START='2026-11-01';
const dayNumber=date=>Math.round((Date.parse(date+'T00:00:00Z')-Date.parse(BLOCK_START+'T00:00:00Z'))/86400000);
// The blocks that hold from … to, as [first date, last date]; dates before 1 Nov 2026 fall in earlier blocks of the same size.
export function punchBlocks(from,to,size=PUNCH_BLOCK_DAYS){
 const out=[];
 for(let n=Math.floor(dayNumber(from)/size);n*size<=dayNumber(to);n++)out.push([addDays(BLOCK_START,n*size),addDays(BLOCK_START,n*size+size-1)]);
 return out;
}
// Old dates are kept longer (owner, 6 Dec 2026, asked "keep old-date punches for 30 minutes?": "Yes, build all"). A month's
// read asks HR Pulse for eight blocks, two at a time: 10 to 29 seconds on live whenever the 5 minutes had passed. A block
// whose every date is more than OLD_PUNCH_DAYS days before today (India) is now kept 30 minutes; today and the 7 days
// before it stay at 5 minutes. The cost, as told to him: a punch HR corrects for an old date shows here up to 30 minutes
// late. The Azure setting ATTENDANCE_OLD_PUNCH_KEEP_MINUTES moves the minutes (5 to 240); "off" keeps every block 5 minutes.
export const OLD_PUNCH_DAYS=7;
export const OLD_PUNCH_KEEP_MS=30*60_000;
export function oldPunchKeepMs(setting=process.env.ATTENDANCE_OLD_PUNCH_KEEP_MINUTES,recentMs=5*60_000){
 const value=String(setting??'').trim().toLowerCase();
 if(value==='off')return recentMs;
 const minutes=value?Number(value):NaN;
 return Math.max(recentMs,Number.isFinite(minutes)&&minutes>=5&&minutes<=240?Math.round(minutes*60_000):OLD_PUNCH_KEEP_MS);
}
const indiaDate=ms=>new Date(Number(ms)+330*60_000).toISOString().slice(0,10);
const IMPORTED_PUNCHES_SQL="SELECT caliber_code,punch_date::text AS date,in_time,out_time,site FROM mis_biometric_punches WHERE punch_date BETWEEN $1 AND $2 LIMIT 100001";
const addDays=(date,days)=>new Date(Date.parse(date+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);

// One key per person, site and date that punched: "number|siteKey|date"; a punch with no site is "number||date".
export function punchKeys(days){
 const keys=new Set();
 for(const day of Array.isArray(days)?days:[]){
  const number=employeeNumber(day?.caliberCode),date=String(day?.date??'').slice(0,10);
  if(number&&/^\d{4}-\d{2}-\d{2}$/.test(date))keys.add(number+'|'+(canonicalSiteName(day.site)||'')+'|'+date);
 }
 return [...keys].sort();
}
// The keys of one date range (a week of the attendance read, with its adjoining days).
export const punchKeysBetween=(keys,from,to)=>keys.filter(key=>{const date=key.slice(key.lastIndexOf('|')+1);return date>=from&&date<=to;});

// hrPunches: ({from,to}) => HR Pulse's answer (createHrEmployeeSync().biometricPunches); none = machine punches not read.
// Returns read({from,to}) => the punch keys of the dates.
// oldKeepMs: how long a block of old dates is kept (see OLD_PUNCH_DAYS); the blocks of the last days are kept keepMs.
export function createAttendancePunches({pool,hrPunches=null,waitMs=10_000,keepMs=5*60_000,oldKeepMs=oldPunchKeepMs(undefined,keepMs),oldDays=OLD_PUNCH_DAYS,failedKeepMs=60_000,refreshAhead=0.3,now=Date.now}={}){
 const kept=new Map();
 const keepFor=to=>to<addDays(indiaDate(now()),-oldDays)?Math.max(keepMs,oldKeepMs):keepMs;
 // 29 Dec 2026: a block is read again a little before its time runs out (refreshAhead of its keep time), behind the read
 // that asked: on live a register read waited 10 to 17 s for HR Pulse each time a block's five minutes had passed. The
 // block held is answered meanwhile and is never older than its keep time, as before; a refresh that fails leaves it
 // until then. A block nobody asks for is not read. Only the blocks of the last days (kept keepMs): a block of old dates
 // is kept 30 minutes and is read when that time has passed, as before.
 const fetchChunk=(from,to)=>{
  let timer;
  const days=Promise.race([
   // Only the days of the block's own dates: the day before it belongs to the block before.
   Promise.resolve().then(()=>readHrPunchesWithDayBefore(hrPunches,{from,to})).then(answer=>machineDays(answer,{siteName:name=>hrSiteName(name)||name}).days.filter(day=>day.date>=from&&day.date<=to)),
   new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('HR Pulse took too long')),waitMs);}),
  ]).finally(()=>clearTimeout(timer));
  return days;
 };
 const machineChunk=(from,to)=>{
  const id=from+'|'+to,held=kept.get(id);
  if(held&&held.until>now()){
   if(held.ok&&!held.refreshing&&refreshAhead>0&&held.keep<=keepMs&&now()>=held.until-held.keep*refreshAhead){
    held.refreshing=true;
    fetchChunk(from,to).then(days=>{
     if(kept.get(id)!==held)return;
     const keep=keepFor(to);
     kept.set(id,{ok:true,keep,until:now()+keep,days:Promise.resolve(days)});
    },()=>{}).finally(()=>{held.refreshing=false;});
   }
   return held;
  }
  // ok: false once HR Pulse did not answer for this block (it is then asked again after failedKeepMs).
  const keep=keepFor(to),entry={ok:true,keep,until:now()+keep};
  entry.days=fetchChunk(from,to).catch(()=>{entry.ok=false;entry.until=now()+failedKeepMs;return [];});
  kept.set(id,entry);
  for(const [key,value] of kept)if(value.until<=now()&&key!==id)kept.delete(key);
  return entry;
 };
 const machine=async(from,to)=>{
  if(!hrPunches)return [];
  // Two blocks at a time, so a month's read does not take every connection of HR Pulse at once.
  const blocks=punchBlocks(from,to),days=[];
  for(let i=0;i<blocks.length;i+=2){
   const round=blocks.slice(i,i+2).map(([start,end])=>machineChunk(start,end));
   days.push(...(await Promise.all(round.map(entry=>entry.days))).flat());
   // HR Pulse did not answer: the blocks still to come are not waited for as well. The read waits once, as it did
   // before the blocks, and goes on with the imported punches.
   if(round.some(entry=>!entry.ok))break;
  }
  return days;
 };
 const imported=(from,to)=>pool.query(IMPORTED_PUNCHES_SQL,[from,to])
  .then(result=>importedDays(result.rows.map(row=>({caliberCode:row.caliber_code,date:row.date,inTime:row.in_time,outTime:row.out_time,site:row.site}))))
  .catch(error=>{if(error?.code==='42P01'||/does not exist/.test(String(error?.message)))return [];throw error;});
 return async({from,to})=>{
  const [fromMachine,fromImport]=await Promise.all([machine(from,to),imported(from,to)]);
  return punchKeys(mergeBiometricDays(fromMachine,fromImport).filter(day=>day.date>=from&&day.date<=to));
 };
}
