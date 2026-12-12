// "Changed since" for the scan screen's progress check (owner, 12 Dec 2026: "now do the same changed-since fix for
// the scan screens"). The open scan entry asks ?progress=1 every 4 s while any card is queued, being read or waits
// for its Pulse equipment check, and every 15 s otherwise. Each ask read every card of the entry with its OCR fields
// and draft (large JSON, read in full to pick out the fleet check and the trips), its log book, the deletion state and
// the reader. A card can wait minutes for its Pulse check, and all that time the 4 s asks found nothing new.
//
// Now each ask first reads the entry's change mark, one short statement that reads no OCR fields or drafts:
//  - the entry row, except extraction_requested_at (which the ask itself sets every 15 s while cards are queued);
//  - every card of the entry: its row version (xmin), so any status, fields, draft, check or deletion changes it;
//  - each card's saved log book: its row version (saved trips, book number, deletion).
// When the mark and the view (entry, user, site access) match an answer built less than SCAN_PROGRESS_REUSE_MS ago,
// that answer is sent again. The entry is still asked for reading (requestScanBatch) on every ask, as before.
// Not in the mark, so shown at most SCAN_PROGRESS_REUSE_MS late: whether the VLB batch is open for deleting cards,
// and a reader outage note. Any scan entry action on this server instance (POST under /api/scan-batches) drops every
// kept answer; card saves and checks change the mark themselves.
// The mark is read before the answer is built: a change committed while it is built is never hidden.
import {createHash} from 'node:crypto';

export const SCAN_PROGRESS_REUSE_MS=30_000;
// MIS_SCAN_PROGRESS_REUSE_MS: off / 0 builds every ask (as before 12 Dec 2026); a number of milliseconds up to 120000.
export function scanProgressReuseMs(env=process.env){
 const raw=String(env.MIS_SCAN_PROGRESS_REUSE_MS??'').trim().toLowerCase();
 if(['off','false','no','0'].includes(raw))return 0;
 const value=Number(raw);
 return raw&&Number.isInteger(value)&&value>0&&value<=120_000?value:SCAN_PROGRESS_REUSE_MS;
}

export const SCAN_PROGRESS_MARK_SQL=`SELECT
 (SELECT md5((to_jsonb(b)-'extraction_requested_at')::text) FROM mis_scan_batches b WHERE b.id=$1) AS entry,
 (SELECT md5(coalesce(string_agg(c.id::text||':'||c.xmin::text||':'||coalesce(l.xmin::text,'-'),'|' ORDER BY c.id),''))
  FROM mis_scan_cards c LEFT JOIN mis_log_books l ON l.id=c.logbook_id WHERE c.batch_id=$1) AS cards`;

const uuid=value=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value||''));
const stats={asks:0,reused:0,built:0,noMark:0};
export const scanProgressReuseStatus=()=>({maxAgeMs:scanProgressReuseMs(),...stats});

export function createScanProgressReuse({maxAgeMs=scanProgressReuseMs(),now=()=>Date.now(),maxEntries=100}={}){
 const kept=new Map();
 return {
  // The entry's change mark, or null (no such entry, or a table this database lacks): the answer is then built.
  async mark(db,id){
   stats.asks++;
   if(maxAgeMs<=0||!uuid(id))return null;
   try{
    const row=(await db.query(SCAN_PROGRESS_MARK_SQL,[id])).rows[0];
    return row?.entry?createHash('sha256').update(row.entry+':'+row.cards).digest('base64url'):null;
   }catch{stats.noMark++;return null;}
  },
  reuse(key,mark){
   const hit=mark?kept.get(key):null;
   if(!hit||hit.mark!==mark||now()-hit.at>=maxAgeMs)return null;
   stats.reused++;
   return hit.payload;
  },
  // at: when the mark was read, before the answer was built.
  keep(key,mark,payload,at){
   stats.built++;
   if(!mark||maxAgeMs<=0)return;
   kept.delete(key);
   if(kept.size>=maxEntries)kept.delete(kept.keys().next().value);
   kept.set(key,{mark,payload,at});
  },
  clear(){kept.clear();},
  size:()=>kept.size,
 };
}
