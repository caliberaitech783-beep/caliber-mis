// "Changed since" for the VLB batch board (owner, 12 Dec 2026: Pulse-II must carry 5 to 10 users at a time).
// An open board asks for its batch every 10 s. Each ask built the whole page again: 31 database statements, on
// 12 Dec 2026 678 asks between 18:00 and 20:00 at 18.6 s each, nearly all of them for a batch nobody had touched.
// The existing ETag only saved sending the answer; the database work was done every time.
//
// Now a board that already holds the page (it sends If-None-Match) is first answered from one small statement,
// the batch's fingerprint: the row versions (xmin) of everything the page is built from that belongs to this batch.
// PostgreSQL gives a row a new xmin on every insert and update, and a deleted row drops out, so any committed change
// to these rows changes the fingerprint, whichever server instance, job or scan engine made it:
//   - the batch row, and every open batch (the "waits for an older batch" line),
//   - its VLB, ELB and DLB entries and their log books, its ELB fleet lines and their log books, its machines,
//   - its reopen requests, its history (count and last id), its approval OTPs (and whether each has expired),
//   - the LMV log books of its date, and the scans still waiting for its site, date and shift (read the same way
//     the page reads them).
// The page also shows things that are not this batch's rows: the Equipment and Shift masters, Pulse breakdowns
// (already refreshed once a minute), trip handovers from other cards, attendance "Present, 0 trips" and the
// machine roster. For those the page is built in full again at least every MIS_VLB_PAGE_RECHECK_MS (60 s): what
// they change shows within a minute, as Pulse breakdowns already did. Any batch action on this server instance
// forgets every kept fingerprint at once.
//
// The fingerprint is read before the page is built. A change committed while the page is being built is either in
// the page or not, but it is never in an older fingerprint, so the next ask finds the fingerprint changed and
// builds the page again: a board is never left showing an old page.
import {requestEtagMatches} from './response-etag.mjs';

export const VLB_PAGE_FINGERPRINT_SQL=`WITH b AS (SELECT id,site,shift,book_date,book_date::text AS report_date,xmin::text AS x FROM mis_vlb_batches WHERE id=$1)
SELECT (SELECT json_build_object('site',site,'shift',shift,'report_date',report_date) FROM b) AS batch,
 md5(COALESCE(string_agg(k,',' ORDER BY k),'')) AS fingerprint FROM (
 SELECT 'b:'||x AS k FROM b
 UNION ALL SELECT 'q:'||o.id::text||':'||o.xmin::text FROM mis_vlb_batches o WHERE o.closed_at IS NULL AND o.archived_at IS NULL AND o.deleted_at IS NULL AND o.book_date>=$$2026-11-01$$
 UNION ALL SELECT 'v:'||e.logbook_id::text||':'||e.xmin::text||':'||COALESCE(l.xmin::text,'') FROM mis_vlb_batch_entries e LEFT JOIN mis_log_books l ON l.id=e.logbook_id WHERE e.batch_id=$1
 UNION ALL SELECT 'e:'||e.logbook_id::text||':'||e.xmin::text||':'||COALESCE(l.xmin::text,'') FROM mis_elb_batch_entries e LEFT JOIN mis_log_books l ON l.id=e.logbook_id WHERE e.batch_id=$1
 UNION ALL SELECT 'd:'||e.logbook_id::text||':'||e.xmin::text||':'||COALESCE(l.xmin::text,'') FROM mis_dlb_batch_entries e LEFT JOIN mis_log_books l ON l.id=e.logbook_id WHERE e.batch_id=$1
 UNION ALL SELECT 'f:'||f.asset_id::text||':'||f.xmin::text||':'||COALESCE(l.xmin::text,'') FROM mis_vlb_batch_fleet f LEFT JOIN mis_log_books l ON l.id=f.logbook_id WHERE f.batch_id=$1
 UNION ALL SELECT 'm:'||m.asset_id::text||':'||m.xmin::text FROM mis_vlb_batch_machines m WHERE m.batch_id=$1
 UNION ALL SELECT 'r:'||r.id::text||':'||r.xmin::text FROM mis_vlb_reopen_requests r WHERE r.batch_id=$1
 UNION ALL SELECT 'a:'||count(*)::text||':'||COALESCE(max(a.id),0)::text FROM mis_vlb_batch_audit a WHERE a.batch_id=$1
 UNION ALL SELECT 'o:'||o.id::text||':'||o.xmin::text||':'||(o.expires_at>clock_timestamp())::text FROM mis_vlb_approval_otps o WHERE o.batch_id=$1
 UNION ALL SELECT 'l:'||l.id::text||':'||l.xmin::text FROM b JOIN mis_log_books l ON l.book_type='lmv' AND l.book_date=b.book_date
) t`;

export function vlbPageRecheckMs(env=process.env){
 const raw=String(env.MIS_VLB_PAGE_RECHECK_MS??'').trim().toLowerCase();
 if(raw==='off'||raw==='false')return 0;
 const value=Number(raw);
 return raw!==''&&Number.isFinite(value)&&value>=0&&value<=600000?Math.round(value):60000;
}

const stats={asked:0,unchanged:0,built:0,noFingerprint:0};
export const vlbPageFreshnessStats=()=>({...stats});

// readWaitingScans(db,{site,date,shift}): the page's own waiting-scans read (server/rules/vlb-waiting-scans.mjs).
export function createVlbPageFreshness({maxAgeMs=vlbPageRecheckMs(),now=()=>Date.now(),readWaitingScans=null,maxEntries=500}={}){
 const kept=new Map();
 const key=req=>JSON.stringify([String(req.params?.id||''),req.batchActor||null,req.logBookScope?.sites??null,req.session?.login||req.session?.name||'']);
 // The fingerprint, or null when it cannot be read (a table this database does not have yet): the page is then
 // simply built every time, as before.
 const fingerprint=async(db,id)=>{
  if(maxAgeMs<=0)return null;
  try{
   const row=(await db.query(VLB_PAGE_FINGERPRINT_SQL,[id])).rows[0];
   if(!row?.batch)return null;
   let waiting='';
   if(readWaitingScans){
    const batch=typeof row.batch==='string'?JSON.parse(row.batch):row.batch;
    waiting=JSON.stringify(await readWaitingScans(db,{site:batch.site,date:batch.report_date,shift:batch.shift}));
   }
   return row.fingerprint+':'+waiting;
  }catch{stats.noFingerprint++;return null;}
 };
 return {
  key,fingerprint,
  // The board's If-None-Match still names the page built for this same fingerprint, within maxAgeMs.
  unchanged(req,print,asked){
   stats.asked++;
   const hit=print&&asked?kept.get(key(req)):null;
   if(!hit||hit.fingerprint!==print||now()-hit.at>=maxAgeMs||!requestEtagMatches(asked,hit.etag))return null;
   stats.unchanged++;
   return hit.etag;
  },
  // at: when the fingerprint was read, before the page was built.
  remember(req,{fingerprint:print,etag,at}){
   stats.built++;
   if(!print||maxAgeMs<=0)return;
   const id=key(req);kept.delete(id);
   if(kept.size>=maxEntries)kept.delete(kept.keys().next().value);
   kept.set(id,{fingerprint:print,etag,at});
  },
  clear(){kept.clear();},
  size:()=>kept.size,
 };
}
