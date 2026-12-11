// Repeat opens of the Attendance read (owner, 24 Nov 2026: "instant next, yes, do it").
//
// The read serves Attendance Batch-wise and Month-wise, Site Sheet vs Trip Card, Trip Card vs Bio-punch, the biometric
// check and the HR feed, and several of them read the same dates one after another. Two things are kept in memory, as
// JSON text, and used again only while everything they were built from is unchanged:
//  - a week: its card fingerprints (count, ids and revisions of every locked site-day, with its batches' lock counts),
//    the batch links of those cards, its batches, its zero-trip entries, the masters, the sites of the range, the
//    dates and the login's sites. Only a week that ended at least two days ago is kept: before that the state of an
//    empty shift slot ("not due" / "none") still changes with the clock.
//  - the answer: the keys of all its weeks and the locked days. One that holds a recent week is kept 5 minutes at most,
//    for the same reason.
// Anything that changes a key (a card saved or edited, a batch locked or reopened, a master changed) makes a new key, so
// the old text is simply never asked for again and leaves the cache when it is old or the cache is full.
// ATTENDANCE_CACHE_MB=0 switches it off. The cache lives in each server's memory and is empty after a restart.
//
// 28 Nov 2026 (owner: "plz make the MIS read faster also"). On live the one store was full (190 of 200 MB) with 24 texts and
// had helped 6 times against 73 misses. HR Pulse's roster asks for one day at a time, and each ask kept a week text of
// every site (about 8 MB) that no other ask could use (its dates are that day's own), which pushed out the small answers a
// repeat would have used. So:
//  - the answers have their own store (attendanceReadyAnswers, ATTENDANCE_ANSWER_CACHE_MB, 40 MB), which a week can never
//    push out; the weeks keep the rest (160 MB), so the two together hold what the one held before;
//  - the HR feed no longer keeps a week text per read at all: every date is kept as its own piece, which the reads of
//    the neighbouring days, of the other sites and the saved-days check all use (HR_BUILD_DAYS in
//    server/routes/manpower-report-api.mjs). A month of every site is about thirty pieces.
//
// 29 Nov 2026 (owner: "Yes, build it"). Measured on live the morning the pieces worked: one date of every site is about
// 5 MB of text, and the pieces sat in the weeks' store, so about thirty dates filled its 160 MB. One month read for HR
// Pulse's roster could push out the weeks the Pulse-II attendance screens keep, and two months pushed each other out. The
// live server had no clear room for a second store of that size (2.7 to 4.4 GB in use that noon, read from
// /api/diagnostics/performance). So:
//  - the pieces have a store of their own (attendanceDayPieces, ATTENDANCE_DAY_CACHE_MB, 30 MB), which a week can never
//    push out and which can never push out a week;
//  - a piece is kept packed (gzip, done on the report worker: packDay in server/rules/attendance-read.mjs). With made-up
//    data of live size a date of 4 MB packs to a quarter of a MB in 18 ms and unpacks in 12 ms, also on the worker;
//  - the weeks keep 130 MB, so the three stores together are still the 200 MB the one store had, and what the pieces
//    really hold is a small part of what they held as text;
//  - a packed piece is small, so it is kept three hours, not thirty minutes. A piece is only ever asked for by a key made
//    of everything its lines come from, so an old one is never a wrong one.
//
// 29 Nov 2026, evening (owner: "make the open days faster too"). With the finished OT weeks kept, a repeat open of 1 to 29 Nov
// of every site still took 27 s on live: the weeks that sites were still saving cards into were read again (8.7 s) and
// built again one after the other (10.1 s). Sites save a card about every half minute, so those days are never the same
// twice, but each save changes one site-day only. So the cards of each site-day an OT read uses are kept packed
// (otDayCards, OT_DAY_CACHE_MB, 30 MB, an hour) by a key of that site-day's card fingerprint and batch links, and a week
// that is built again reads only the site-days that changed (readOtWeeks in server/routes/manpower-report-api.mjs).
// Each store has its own setting; 0 switches that store off.
import {createHash} from 'node:crypto';

export const ATTENDANCE_WEEK_KEEP_MS=30*60_000;
export const ATTENDANCE_RECENT_KEEP_MS=5*60_000;
export const ATTENDANCE_DAY_KEEP_MS=3*60*60_000;
export const attendanceCacheBytes=(env=process.env)=>{
 const mb=Number(env.ATTENDANCE_CACHE_MB);
 return (env.ATTENDANCE_CACHE_MB!==undefined&&env.ATTENDANCE_CACHE_MB!==''&&Number.isFinite(mb)&&mb>=0?mb:130)*1024*1024;
};
export const attendanceAnswerBytes=(env=process.env)=>{
 const mb=Number(env.ATTENDANCE_ANSWER_CACHE_MB);
 return (env.ATTENDANCE_ANSWER_CACHE_MB!==undefined&&env.ATTENDANCE_ANSWER_CACHE_MB!==''&&Number.isFinite(mb)&&mb>=0?mb:40)*1024*1024;
};
export const attendanceDayBytes=(env=process.env)=>{
 const mb=Number(env.ATTENDANCE_DAY_CACHE_MB);
 return (env.ATTENDANCE_DAY_CACHE_MB!==undefined&&env.ATTENDANCE_DAY_CACHE_MB!==''&&Number.isFinite(mb)&&mb>=0?mb:30)*1024*1024;
};
// The questions of the kept weeks (6 Dec 2026, server/rules/attendance-week-people.mjs): who each week asks the Employee
// master for. A week's list is small (about 60 KB for a week of every site) and is asked for at every read of its dates, so
// it has a store of its own that a week can never push out (ATTENDANCE_PEOPLE_CACHE_MB, 16 MB), and stays three hours.
export const ATTENDANCE_PEOPLE_KEEP_MS=3*60*60_000;
export const attendancePeopleBytes=(env=process.env)=>{
 const mb=Number(env.ATTENDANCE_PEOPLE_CACHE_MB);
 return (env.ATTENDANCE_PEOPLE_CACHE_MB!==undefined&&env.ATTENDANCE_PEOPLE_CACHE_MB!==''&&Number.isFinite(mb)&&mb>=0?mb:16)*1024*1024;
};
export const OT_DAY_KEEP_MS=60*60_000;
export const otDayBytes=(env=process.env)=>{
 const mb=Number(env.OT_DAY_CACHE_MB);
 return (env.OT_DAY_CACHE_MB!==undefined&&env.OT_DAY_CACHE_MB!==''&&Number.isFinite(mb)&&mb>=0?mb:30)*1024*1024;
};
export const fingerprint=(...parts)=>{const h=createHash('sha256');for(const p of parts)h.update(typeof p==='string'?p:JSON.stringify(p)??'null').update('\u0000');return h.digest('hex');};

// Text (or packed bytes) kept by key, newest use last; at most maxBytes (its length) in all, each until its own time.
export function createTextCache({maxBytes=attendanceCacheBytes(),now=()=>Date.now()}={}){
 const entries=new Map();let bytes=0,hits=0,misses=0;
 const drop=key=>{const e=entries.get(key);if(e){bytes-=e.text.length;entries.delete(key);}};
 return {
  get(key){
   const e=entries.get(key);
   if(!e||e.until<=now()){if(e)drop(key);misses++;return null;}
   entries.delete(key);entries.set(key,e);hits++;return e.text;
  },
  // Whether a live entry is held, without counting a use (report-kept.mjs asks this before reading the database).
  has(key){const e=entries.get(key);return Boolean(e&&e.until>now());},
  set(key,text,keepMs){
   if((typeof text!=='string'&&!(text instanceof Uint8Array))||maxBytes<=0||text.length>maxBytes/2||!(keepMs>0))return;
   drop(key);
   const time=now();
   for(const [k,e] of entries)if(e.until<=time)drop(k);
   while(bytes+text.length>maxBytes&&entries.size)drop(entries.keys().next().value);
   entries.set(key,{text,until:time+keepMs});bytes+=text.length;
  },
  stats:()=>({entries:entries.size,megabytes:Math.round(bytes/1048576),kilobytes:Math.round(bytes/1024),maxMegabytes:Math.round(maxBytes/1048576),hits,misses}),
 };
}
export const attendanceAnswerCache=createTextCache();
// The finished answers (see the note of 28 Nov 2026 above).
export const attendanceReadyAnswers=createTextCache({maxBytes:attendanceAnswerBytes()});
// The built days of the HR feed, packed (see the note of 29 Nov 2026 above).
export const attendanceDayPieces=createTextCache({maxBytes:attendanceDayBytes()});
// The questions of the kept weeks of the register (see ATTENDANCE_PEOPLE_KEEP_MS above).
export const attendanceWeekPeople=createTextCache({maxBytes:attendancePeopleBytes()});
// The cards of each site-day an OT & Multiple Duties read used, packed (see the note of 29 Nov 2026, evening, above).
export const otDayCards=createTextCache({maxBytes:otDayBytes()});
