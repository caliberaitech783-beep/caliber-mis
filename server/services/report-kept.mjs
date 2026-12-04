// Kept report pieces in the database (Stage 2 of "every report ready at 4 a.m.", owner 3 Dec 2026: "fetch the data every
// day at 4 a.m. ... make this in each and every report ... in complete MIS with the same rule of 10 days and complete HR").
//
// OT & Multiple Duties, the attendance register, the HR feed and the four Manpower views already keep their work in
// memory by a key made of everything a piece is built from (server/routes/manpower-report-api.mjs): the cards' fingerprints,
// the batches, the masters, the entries, HR's changes, the login's sites, the dates and the filters. Every release (several
// a day) emptied those stores, so the first opens after each release built everything again, and the 4 a.m. run had
// nowhere to put its work. mis_report_kept holds the same pieces by the same keys:
//  - key: the piece's key. A key is only ever made from what the piece is built from, so a piece found is never a wrong one.
//  - slot: what the piece is for (the report, the login's sites, the dates and filters). A newer piece of the same slot
//    replaces the older one, so a day that sites keep saving cards into holds one row, not one per save.
//  - book_date: the last date the piece covers; pieces older than the days kept are removed by the nightly run.
//  - sites: the sites of the login the piece was built for (canonical names), NULL for every site. The table carries a
//    site rule like the log books (server/services/row-security.mjs): a login sees a piece only when it may see every
//    site the piece was built for, and a piece for every site only when it sees every site.
// The memory store in front stays as it was (createTextCache): a piece is read from the database once, then from memory.
// Reading is done inside the read's own transaction under a savepoint, so a missing table or a failed read leaves the
// read usable and simply builds; writing is queued, one at a time, after the build, and a failed write is only counted.
// REPORT_PREBUILD=0 turns the database tier off: the memory stores work as before.
import {packJsonAsync} from '../rules/packed-json.mjs';
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {reportPrebuildEnabled} from './report-pieces.mjs';

export const REPORT_KEPT_SCHEMA=`CREATE TABLE IF NOT EXISTS mis_report_kept(
 key TEXT PRIMARY KEY,family TEXT NOT NULL,slot TEXT NOT NULL,book_date DATE NOT NULL,sites TEXT[],
 piece BYTEA NOT NULL,bytes INTEGER NOT NULL,built_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE INDEX IF NOT EXISTS mis_report_kept_slot ON mis_report_kept(slot);
CREATE INDEX IF NOT EXISTS mis_report_kept_date ON mis_report_kept(book_date);`;

// The sites a piece is written with: the login's sites once each, canonical and sorted; null (every site) stays null.
export const keptSites=sites=>Array.isArray(sites)?[...new Set(sites.map(canonicalSiteName))].sort():null;

const READ_SQL='SELECT key,piece FROM mis_report_kept WHERE key=ANY($1::text[])';
const WRITE_SQL=`INSERT INTO mis_report_kept(key,family,slot,book_date,sites,piece,bytes,built_at) VALUES($1,$2,$3,$4,$5,$6,$7,NOW())
 ON CONFLICT(key) DO UPDATE SET built_at=NOW()`;
const REPLACE_SQL='DELETE FROM mis_report_kept WHERE slot=$1 AND key<>$2';
const asBuffer=value=>Buffer.isBuffer(value)?value:Buffer.from(value.buffer,value.byteOffset,value.byteLength);

// memory: the store in front (createTextCache: get, set, has). keepMs: how long a piece read from the database stays in memory.
// version: the version of the code that builds the pieces (report-rules-version.mjs). In the database a piece's key holds it,
// so a release with other rules never reads what older rules built, and its piece replaces the older one in the slot.
// Memory keeps the plain key: a release starts with empty memory.
export function createKeptPieces({pool,memory,family,keepMs,enabled=reportPrebuildEnabled(),version='',log=console}){
 // lastError: the last failed write, by its code or its first 120 characters, for /api/health ('' while none failed).
 let queue=Promise.resolve(),pending=0,lastError='';
 const stored=key=>version?key+'@'+version:key;
 const counts={asked:0,found:0,written:0,failed:0,bytes:0};
 const write=async(key,value,{slot,date,sites})=>{
  const piece=typeof value==='string'?await packJsonAsync(value):asBuffer(value);
  await pool.query(WRITE_SQL,[stored(key),family,slot,date,keptSites(sites),piece,piece.length]);
  await pool.query(REPLACE_SQL,[slot,stored(key)]);
  counts.written+=1;counts.bytes+=piece.length;
 };
 return {
  // Reads the keys memory does not hold, in one query on the read's own connection, and puts them in memory.
  async load(client,keys){
   if(!enabled)return 0;
   const want=[...new Set(keys.filter(key=>typeof key==='string'&&key&&!memory.has(key)))];
   if(!want.length)return 0;
   counts.asked+=want.length;
   // Inside a transaction (a report read's snapshot) the read is fenced by a savepoint; outside one (25P01: no
   // transaction) a failed statement leaves nothing behind, so it runs plainly.
   let saved=true;
   try{
    try{await client.query('SAVEPOINT report_kept');}catch(error){if(error?.code!=='25P01')throw error;saved=false;}
    const plain=new Map(want.map(key=>[stored(key),key]));
    const {rows}=await client.query(READ_SQL,[[...plain.keys()]]);
    if(saved)await client.query('RELEASE SAVEPOINT report_kept');
    for(const row of rows)memory.set(plain.get(row.key),asBuffer(row.piece),keepMs);
    counts.found+=rows.length;
    return rows.length;
   }catch(error){
    if(saved)await client.query('ROLLBACK TO SAVEPOINT report_kept').catch(()=>{});
    log.warn?.('Kept report pieces ('+family+') could not be read:',error?.code||error?.message||error);
    return 0;
   }
  },
  get:key=>memory.get(key),
  // meta {slot,date,sites}: without it the piece stays in memory only.
  set(key,value,keepTime,meta){
   memory.set(key,value,keepTime);
   if(!enabled||!meta)return;
   pending+=1;
   queue=queue.then(()=>write(key,value,meta)).catch(error=>{
    counts.failed+=1;lastError=String(error?.code||error?.message||error).slice(0,120);
    log.warn?.('Kept report piece ('+family+') not written:',error?.code||error?.message||error);
   }).finally(()=>{pending-=1;});
  },
  // Resolves when every write queued so far has been made (or failed).
  flush:()=>queue,
  stats:()=>({family,version,...counts,pending,megabytes:Math.round(counts.bytes/104857.6)/10,lastError}),
 };
}

// The nightly removes pieces of dates before `before` (45 days) and, with unusedBefore, pieces not built again since then
// (14 days): slots follow the dates and site lists people open, so a slot nobody opens again goes (review, 4 Dec 2026).
export async function purgeKept(client,before,unusedBefore=null){
 const result=unusedBefore==null?await client.query('DELETE FROM mis_report_kept WHERE book_date<$1',[before])
  :await client.query('DELETE FROM mis_report_kept WHERE book_date<$1 OR built_at<$2',[before,unusedBefore]);
 return result.rowCount??result.affectedRows??0;
}
// The table's size on disk in bytes, for /api/health (spec: a few hundred MB expected, a look at 1 GB).
export async function keptSize(client){
 const {rows:[row]}=await client.query("SELECT pg_total_relation_size('mis_report_kept')::bigint AS bytes");
 return Number(row?.bytes||0);
}
