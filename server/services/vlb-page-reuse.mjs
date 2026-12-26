// The VLB batch board asks for its batch every 10 s. On 12 Dec 2026 (18:00 to 20:00) each answer took 18.6 s on
// average: every ask built the whole page again (several dozen queries, the cards' snapshots, the machine coverage)
// only to find, most of the time, that nothing had changed and answer 304.
//
// Now each ask first reads a small change mark of the batch (a few short queries). When the mark is the one the
// page was built with, and that page is younger than PAGE_REUSE_MAX_AGE_MS, the built page answers (304 to the
// board) without being built again. Any batch action on this server drops every kept page.
//
// What the mark covers, so a change there shows on the next ask:
//  - the batch row itself (stage, locks, close, reopen);
//  - its VLB, ELB and DLB entries and their log books (added, removed, edited, deleted);
//  - every log book of the batch's site and date, of every kind (cards saved, edited or deleted from any screen);
//  - its fleet, machines, machine answers, audit, reopen requests and approval codes;
//  - the scans still waiting for its site, date and shift, the older batches it waits for, and the day's
//    "Present - 0 trips" attendance (the page's own reads, so they match the page exactly).
// Not in the mark, so shown at most PAGE_REUSE_MAX_AGE_MS late: the Equipment master copy, Pulse's breakdown copy,
// trip handovers between vehicles, and time passing (an approval code expiring).
import {normalizedSiteSql,siteSqlSpellings} from '../../shared/site-location-sql.mjs';
import {readWaitingScans} from '../rules/vlb-waiting-scans.mjs';
import {readBatchStageWait} from '../rules/vlb-batch-queue.mjs';
import {readVlbZeroTripEntries} from '../../shared/vlb-zero-trip-entries.mjs';
import {createHash} from 'node:crypto';

export const PAGE_REUSE_MAX_AGE_MS=30_000;
// MIS_VLB_PAGE_REUSE_MS: off / 0 builds every ask (as before 12 Dec 2026); a number of milliseconds up to 120000.
export function vlbPageReuseMs(env=process.env){
 const raw=String(env.MIS_VLB_PAGE_REUSE_MS??'').trim().toLowerCase();
 if(['off','false','no','0'].includes(raw))return 0;
 const value=Number(raw);
 return raw&&Number.isInteger(value)&&value>0&&value<=120_000?value:PAGE_REUSE_MAX_AGE_MS;
}

const entriesMark=table=>`(SELECT count(*)||':'||coalesce(sum(l.revision),0)||':'||coalesce(max(l.updated_at)::text,'')||':'||count(l.deleted_at)||':'||coalesce(max(e.logbook_id),0) FROM ${table} e JOIN LATERAL (SELECT l.revision,l.updated_at,l.deleted_at FROM mis_log_books l WHERE l.id=e.logbook_id OFFSET 0) l ON TRUE WHERE e.batch_id=$1)`;
const rowsMark=(table,alias)=>`(SELECT md5(coalesce(string_agg(${alias}::text,'|' ORDER BY ${alias}::text),'')) FROM ${table} ${alias} WHERE ${alias}.batch_id=$1)`;
// Every table read here is made by the batch routes' schema (VLB_BATCH_SCHEMA, BATCH_MACHINE_ANSWER_SCHEMA) before
// any page is read. A mark that fails anyway is not used: the page is built as before.
export const PAGE_MARK_SQL=`SELECT
 ${entriesMark('mis_vlb_batch_entries')} AS vlb,
 ${entriesMark('mis_elb_batch_entries')} AS elb,
 ${entriesMark('mis_dlb_batch_entries')} AS dlb,
 (SELECT count(*)||':'||coalesce(sum(revision),0)||':'||coalesce(max(updated_at)::text,'')||':'||count(deleted_at)||':'||coalesce(max(id),0)
  FROM mis_log_books WHERE book_type IN ('vehicle','equipment','lmv','dlb') AND book_date=$2::date
   AND (site=ANY($3::text[]) OR ${normalizedSiteSql('site')}=ANY($3::text[]) OR ${normalizedSiteSql("data->>'location'")}=ANY($3::text[]))) AS books,
 ${rowsMark('mis_vlb_batch_fleet','f')} AS fleet,
 ${rowsMark('mis_vlb_batch_machines','m')} AS machines,
 ${rowsMark('mis_batch_machine_answers','a')} AS answers,
 (SELECT coalesce(max(id),0)::text FROM mis_vlb_batch_audit WHERE batch_id=$1) AS audit,
 ${rowsMark('mis_vlb_reopen_requests','r')} AS requests,
 ${rowsMark('mis_vlb_approval_otps','o')} AS otps`;

// The change mark of one batch, read on the page's own connection (outside any transaction).
export async function readPageMark(db,batch,inputs){
 const sites=[...new Set([batch.site,...siteSqlSpellings([batch.site])])];
 const marks=(await db.query(PAGE_MARK_SQL,[batch.id,batch.report_date,sites])).rows[0];
 // A closed board never shows waiting scans. Reopening changes the batch
 // row and restores the live check before any open page can be reused.
 const waiting=batch.closed_at?[]:await readWaitingScans(db,{site:batch.site,date:batch.report_date,shift:batch.shift},{pageOnly:true});
 const stageWait=await readBatchStageWait(db,batch);
 const zeroTrips=await readVlbZeroTripEntries(db,batch);
 if(inputs)Object.assign(inputs,{waiting,stageWait,zeroTrips});
 return createHash('sha256').update(JSON.stringify([batch,marks,waiting,stageWait,zeroTrips])).digest('base64url');
}

// Built pages, one per batch and view (who asks, their sites, the server's batch switches).
let latest=null;
// For /api/diagnostics/speed-test: how many board reads were answered by a kept page.
export const pageReuseStatus=()=>latest?.status()??null;
export function createPageReuse({maxAgeMs=PAGE_REUSE_MAX_AGE_MS,now=Date.now,limit=200,maxBytes=64*1024*1024}={}){
 // A big batch's page is a few MB, so the kept pages are held to maxBytes (oldest dropped first).
 const pages=new Map();let reused=0,built=0,markFailures=0,bytes=0;
 const drop=key=>{const page=pages.get(key);if(page){bytes-=page.size;pages.delete(key);}};
 return latest={
  enabled:maxAgeMs>0,
  get(key,mark){
   const hit=pages.get(key);
   if(!hit||hit.mark!==mark||now()-hit.at>=maxAgeMs)return null;
   reused++;return hit.page;
  },
  set(key,mark,page){
   built++;
   drop(key);
   const size=String(page?.body??'').length;
   if(!mark||size>maxBytes)return;
   while(pages.size&&(pages.size>=limit||bytes+size>maxBytes))drop(pages.keys().next().value);
   pages.set(key,{mark,page,at:now(),size});bytes+=size;
  },
  markFailed(){markFailures++;},
  clear(){pages.clear();bytes=0;},
  status(){return {maxAgeMs,kept:pages.size,keptBytes:bytes,reused,built,markFailures};},
 };
}
