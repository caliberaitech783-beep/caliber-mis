import {readSaveBreakdownRequests} from '../../shared/log-book-save-deadline.mjs';
import {createHash} from 'node:crypto';

// Pulse-II's own copy of Pulse's breakdown list (15 Nov 2026).
//
// Before this, every VLB/ELB card asked Pulse live for its BD hours, through the reviewer's own
// Pulse sign-in. A slow Pulse (gateway 504), a reviewer whose Pulse sign-in was older than seven
// days, or a Pulse deploy held cards at "Enter breakdown hours manually because Pulse could not
// provide them". The server now reads the whole list in the background (once a minute while Pulse answers quickly) and keeps it
// in memory and in the database, so card checks read Pulse-II's copy and never wait on Pulse.
// If Pulse cannot be read, the last good copy keeps answering and its age is shown.

export const PULSE_MIRROR_REFRESH_MS=60_000;
// The read is paced by how long Pulse takes (26 Dec 2026). The list had grown to 45,000 rows and one
// read kept Pulse busy for 30 to 40 s; asked again every minute, also after a 504 (Pulse still
// finishes a read the gateway gave up on), it left Pulse too busy to open its sign-in page, which is
// Pulse-II's sign-in too. So the next read starts no sooner than PULSE_MIRROR_REST times the last
// read's duration after it ended (never sooner than a minute), a failed read doubles the wait for
// each failure in a row, and no wait is longer than PULSE_MIRROR_MAX_WAIT_MS. A Pulse that answers
// in a few seconds is read once a minute, as before. Never go back to a fixed interval.
export const PULSE_MIRROR_REST=5;
export const PULSE_MIRROR_MAX_WAIT_MS=10*60_000;
/** How long to wait after a read ended before the next one starts. */
export function nextMirrorReadDelay({tookMs=0,failuresInRow=0,refreshMs=PULSE_MIRROR_REFRESH_MS,maxMs=PULSE_MIRROR_MAX_WAIT_MS}={}){
 const rest=Math.max(refreshMs,PULSE_MIRROR_REST*Math.max(0,Number(tookMs)||0));
 const backoff=failuresInRow>0?refreshMs*2**Math.min(failuresInRow,10):0;
 return Math.min(Math.max(maxMs,refreshMs),Math.max(rest,backoff));
}
// A copy younger than this answers on its own; an older one first tries Pulse live.
export const PULSE_MIRROR_FRESH_MS=15*60_000;
// The oldest copy still used when Pulse cannot be read at all.
export const PULSE_MIRROR_MAX_AGE_MS=24*60*60_000;
// A changed list is written to the database at most this often. The stored copy only serves a
// restart (the first read after a start replaces it at once), so it may lag the memory copy.
// 29 Dec 2026: every 30 minutes (it was 5). The list is about 60 MB as text, and writing it into the
// database Pulse and Pulse-II share every 5 minutes was a steady load on it all day.
export const PULSE_MIRROR_STORE_MS=30*60_000;

// Changes only (29 Dec 2026). Reading the whole list took Pulse 20 to 40 s each time, and Pulse is
// the sign-in of Pulse-II, HR Pulse and Diesel: while it sent the list, everyone's sign-in and pages
// waited. Pulse now also answers "what changed since your last read" (its mis-breakdown-changes.mjs):
// {cursor,total,full,rows,removed}. The copy applies the changed rows, drops the removed ones and
// checks that it then holds exactly `total` rows; if not (a breakdown deleted in Pulse), or every
// PULSE_MIRROR_WHOLE_MS as a safeguard, it reads the whole list again. A Pulse that does not know
// the changes read yet (an older release) is read the old way, and asked again after
// PULSE_MIRROR_CHANGES_RETRY_MS.
export const PULSE_MIRROR_WHOLE_MS=30*60_000;
export const PULSE_MIRROR_CHANGES_RETRY_MS=10*60_000;
const validChanges=answer=>Boolean(answer)&&typeof answer.cursor==='string'&&answer.cursor!==''&&Array.isArray(answer.rows)&&Array.isArray(answer.removed)&&Number.isInteger(answer.total)&&typeof answer.full==='boolean';
const newestFirst=(a,b)=>{const x=String(a?.createdAt||''),y=String(b?.createdAt||'');return x<y?1:x>y?-1:0;};
/** The list after Pulse's changes: changed rows replaced where they stand, new rows added, removed rows dropped, newest first as Pulse sends it. Never changes `rows` itself. */
export function applyBreakdownChanges(rows,{rows:changed=[],removed=[]}={}){
 const gone=new Set(removed),incoming=new Map(changed.map(row=>[row.ref,row])),next=[];
 for(const row of rows){
  if(gone.has(row.ref))continue;
  const replacement=incoming.get(row.ref);
  if(replacement){next.push(replacement);incoming.delete(row.ref);}else next.push(row);
 }
 next.unshift(...incoming.values());
 return next.sort(newestFirst);
}

// Why the list is read as raw bytes (24 Nov 2026): the whole list is about 26,000 rows. Parsing
// it, turning it back into text to compare and again to store held the server's main thread for
// about a second every minute ("freezes" in /api/diagnostics/performance, one a minute at the
// same second). Now the bytes are compared first; an unchanged list is never parsed, and a
// changed one is parsed once and stored from the bytes Pulse sent.

const TABLE='CREATE TABLE IF NOT EXISTS pulse_breakdown_mirror(id SMALLINT PRIMARY KEY CHECK(id=1),rows JSONB NOT NULL,row_count INTEGER NOT NULL,content_hash TEXT NOT NULL,read_at TIMESTAMPTZ NOT NULL)';
const hashText=text=>createHash('sha256').update(text).digest('hex');
const INSERT='INSERT INTO pulse_breakdown_mirror(id,rows,row_count,content_hash,read_at) VALUES(1,$1::jsonb,$2,$3,$4) ON CONFLICT(id) DO UPDATE SET rows=EXCLUDED.rows,row_count=EXCLUDED.row_count,content_hash=EXCLUDED.content_hash,read_at=EXCLUDED.read_at';

// Rows handed out from the copy carry the time Pulse was last read; readHours uses it.
const readTimes=new WeakMap();
export function mirrorReadAt(rows){return rows&&typeof rows==='object'?readTimes.get(rows)??null:null;}
const tag=(rows,readAt)=>{readTimes.set(rows,readAt);return rows;};

// readFeedRaw: Pulse's answer as bytes (Buffer or string), preferred. readFeed: the parsed rows,
// used only when no raw reader is given.
// readChanges({since}): Pulse's changes since the cursor `since` (the whole list when it is null).
export function createPulseBreakdownMirror({pool,readFeed,readFeedRaw=null,readChanges=null,now=Date.now,refreshMs=PULSE_MIRROR_REFRESH_MS,storeMs=PULSE_MIRROR_STORE_MS,wholeMs=PULSE_MIRROR_WHOLE_MS,changesRetryMs=PULSE_MIRROR_CHANGES_RETRY_MS,log=console}){
 // The cursor of the last changes read, when the whole list was last read through it, and until when
 // the changes read is not tried (Pulse did not answer it).
 let cursor=null,wholeAt=null,changesOffUntil=0,changeReads=0,wholeReads=0,changesError='',serial=0;
 let copy=null,loaded=false,lastAttempt=null,lastError='',refreshing=null,timer=null,started=false,refreshes=0,failures=0,writes=0,unchangedReads=0,parses=0;
 // The last read of Pulse: how long it took, how many have failed in a row, when the next one is due.
 let lastTookMs=null,failuresInRow=0,nextAt=null;
 // What the database holds (hash, when written) and a changed list not written yet.
 let storedHash=null,storedAt=null,unstored=null;
 const ensure=async()=>{await pool.query(TABLE);};
 const load=async()=>{
  if(loaded)return copy;loaded=true;
  try{await ensure();const row=(await pool.query('SELECT rows,content_hash,read_at FROM pulse_breakdown_mirror WHERE id=1')).rows[0];
   if(row&&Array.isArray(row.rows)){storedHash=row.content_hash;if(!copy)copy={rows:row.rows,hash:row.content_hash,readAt:new Date(row.read_at).getTime()};}}
  catch(e){log.error?.('[pulse-mirror] stored copy could not be read:',e?.message||e);}
  return copy;
 };
 // Pulse's answer: its hash, and the rows only when they differ from the copy held now.
 const readByChanges=async()=>{
  const whole=!copy||!cursor||wholeAt==null||now()-wholeAt>=wholeMs;
  let answer=await readChanges({since:whole?null:cursor});
  if(!validChanges(answer))throw new Error('Pulse did not answer the changes read.');
  let rows=null;
  if(!answer.full){
   if(!answer.rows.length&&!answer.removed.length&&copy.rows.length===answer.total){cursor=answer.cursor;changeReads++;return {hash:copy.hash,rows:null};}
   rows=applyBreakdownChanges(copy.rows,answer);
   // Not the number Pulse holds: a breakdown was deleted there. Read the whole list.
   if(rows.length!==answer.total){answer=await readChanges({since:null});if(!validChanges(answer)||!answer.full)throw new Error('Pulse did not answer the whole-list read.');}
   else changeReads++;
  }
  if(answer.full){
   if(answer.rows.length!==answer.total)throw new Error('Pulse returned an incomplete breakdown list.');
   rows=answer.rows;wholeAt=now();wholeReads++;
  }
  cursor=answer.cursor;
  return {hash:`changes:${cursor}:${++serial}`,rows};
 };
 const readPulse=async()=>{
  if(readChanges&&now()>=changesOffUntil){
   try{const answer=await readByChanges();changesError='';return answer;}
   catch(e){
    // The whole list is read the old way below; the changes read is tried again later.
    changesError=e?.message||String(e);changesOffUntil=now()+changesRetryMs;cursor=null;
    log.warn?.('[pulse-mirror] changes read not used:',changesError);
   }
  }
  if(readFeedRaw){
   const raw=await readFeedRaw();
   if(raw==null||(typeof raw!=='string'&&!Buffer.isBuffer(raw)))throw new Error('Pulse returned an invalid breakdown feed.');
   const hash=hashText(raw);
   if(copy&&hash===copy.hash)return {hash,rows:null};
   const text=typeof raw==='string'?raw:raw.toString('utf8');
   let rows;try{rows=JSON.parse(text);}catch{rows=null;}
   parses++;
   if(!Array.isArray(rows))throw new Error('Pulse returned an invalid breakdown feed.');
   return {hash,rows,text};
  }
  const rows=await readFeed();
  if(!Array.isArray(rows))throw new Error('Pulse returned an invalid breakdown feed.');
  const text=JSON.stringify(rows);
  return {hash:hashText(text),rows,text};
 };
 const refresh=()=>{
  if(refreshing)return refreshing;
  refreshing=(async()=>{
   lastAttempt=now();
   try{
    await load();
    let answer;
    try{answer=await readPulse();failuresInRow=0;}catch(e){failuresInRow++;throw e;}finally{lastTookMs=now()-lastAttempt;}
    const {hash,rows,text}=answer;
    const readAt=now(),changed=hash!==copy?.hash;
    copy={rows:rows||copy.rows,hash,readAt};lastError='';refreshes++;
    if(!changed)unchangedReads++;
    else unstored=hash===storedHash?null:{text,rows:copy.rows,count:copy.rows.length,hash};
    // A changed list is written at most once every storeMs; an unchanged list that the
    // database already holds only moves the read time, so a quiet night writes almost nothing.
    if(unstored&&(storedAt==null||readAt-storedAt>=storeMs)){
     const {text:kept,rows:list,count,hash:written}=unstored;
     // A list built from changes has no text from Pulse; it is written out only here, when stored.
     const body=kept??JSON.stringify(list);
     await ensure();await pool.query(INSERT,[body,count,written,new Date(readAt).toISOString()]);
     storedHash=written;storedAt=readAt;unstored=null;writes++;
    }else if(!unstored&&storedHash===hash)await pool.query('UPDATE pulse_breakdown_mirror SET read_at=$1 WHERE id=1',[new Date(readAt).toISOString()]).catch(()=>{});
    return copy;
   }catch(e){lastError=e?.message||String(e);failures++;throw e;}
   finally{refreshing=null;}
  })();
  return refreshing;
 };
 const ageMs=()=>copy?now()-copy.readAt:null;
 return {
  /** The copy, if it is young enough; null otherwise. Never calls Pulse. */
  async read({maxAgeMs=PULSE_MIRROR_FRESH_MS}={}){
   await load();
   if(!copy||ageMs()>maxAgeMs)return null;
   return tag(copy.rows,copy.readAt);
  },
  refresh,
  status(){const age=ageMs();return {enabled:true,readAt:copy?new Date(copy.readAt).toISOString():null,ageSeconds:age==null?null:Math.round(age/1000),rows:copy?.rows.length??0,fresh:age!=null&&age<=PULSE_MIRROR_FRESH_MS,lastAttempt:lastAttempt?new Date(lastAttempt).toISOString():null,lastError,refreshes,failures,writes,unchangedReads,parses,lastTookMs,failuresInRow,nextReadAt:nextAt?new Date(nextAt).toISOString():null,storedAt:storedAt?new Date(storedAt).toISOString():null,storePending:Boolean(unstored),changes:readChanges?{inUse:Boolean(cursor),changeReads,wholeReads,wholeAt:wholeAt?new Date(wholeAt).toISOString():null,lastError:changesError}:null};},
  async start(){
   if(started)return;started=true;
   await load();
   const tick=async()=>{
    try{await refresh();}catch{/* kept in lastError */}
    if(!started)return;
    const wait=nextMirrorReadDelay({tookMs:lastTookMs??0,failuresInRow,refreshMs});
    nextAt=now()+wait;timer=setTimeout(tick,wait);timer.unref?.();
   };
   void tick();
  },
  stop(){clearTimeout(timer);timer=null;started=false;nextAt=null;},
 };
}

/**
 * Breakdown rows for BD hours: the copy when it is fresh, else Pulse live, else the last good copy
 * up to a day old. `readLive` is the old per-user live read.
 */
export async function readBreakdownRowsWithMirror(mirror,readLive,{liveTimeoutMs}={}){
 if(!mirror)return readLive();
 const fresh=await mirror.read();
 if(fresh)return fresh;
 // Leave room inside the five-second save deadline for the existing last-good-copy
 // fallback. Preview and report reads keep their normal live request timeout.
 try{return liveTimeoutMs==null?await readLive():await readSaveBreakdownRequests(readLive,{timeoutMs:liveTimeoutMs});}
 catch(error){
  const old=await mirror.read({maxAgeMs:PULSE_MIRROR_MAX_AGE_MS});
  if(old)return old;
  throw error;
 }
}

const STALE_NOTE_MS=5*60_000;
/** Adds when Pulse was read to a BD-hours answer built from the copy, and a note when the copy is old enough to miss part of the shift. */
export function withPulseCopyTime(summary,readAt,now=Date.now()){
 const asOf=new Date(readAt),out={...summary,pulseAsOf:asOf.toISOString(),pulseSource:'copy'};
 if(now-readAt>STALE_NOTE_MS&&Date.parse(summary.shiftEnd)>readAt){
  const time=asOf.toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',hour12:false});
  out.warnings=[...(summary.warnings||[]),'Pulse could not be read since '+time+' IST; breakdowns after that are not counted yet.'];
 }
 return out;
}
