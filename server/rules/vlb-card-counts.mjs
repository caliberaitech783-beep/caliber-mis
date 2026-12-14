import {activeBookReader} from '../../shared/active-log-books.mjs';
// Count saved VLB records, not scan images or retained deletion snapshots.
// Keep this predicate shared by the list, detail and lightweight count endpoint.
// Each saved card is looked up by its own ID (LATERAL ... OFFSET 0), never by a scan of every card ever saved. As a
// plain join, Postgres sometimes chose to read every saved card for one batch (speed gate, 13 Dec 2026: close batch read
// 32,127 card rows instead of 127), because it prices the visibility check of each lookup as if it were built again
// for every card.
export const ACTIVE_VLB_ENTRY_FROM='mis_vlb_batch_entries e JOIN LATERAL (SELECT l.* FROM mis_log_books l WHERE l.id=e.logbook_id OFFSET 0) l ON TRUE';
export const ACTIVE_VLB_ENTRY_FILTER="l.deleted_at IS NULL AND l.book_type='vehicle' AND l.book_date>=$$2026-11-01$$";
// Only count the caller's visible batches; the list's global stage/owner metadata
// is read separately. Keep the same active-record predicates as the old list.
// The lateral boundary fetches selected batch members by ID before applying
// operational visibility, instead of filtering unrelated historical books.
export async function readVlbBatchListCounts(client,batchIds){
 if(!batchIds.length)return [];
 return (await activeBookReader(client).query(`WITH visible_batches AS (
  SELECT unnest($1::uuid[]) AS id
 ), vlb_counts AS (
  SELECT e.batch_id,count(*)::int AS total
  FROM mis_vlb_batch_entries e JOIN visible_batches b ON b.id=e.batch_id
  JOIN LATERAL (SELECT l.* FROM mis_log_books l WHERE l.id=e.logbook_id OFFSET 0) l ON TRUE
  WHERE ${ACTIVE_VLB_ENTRY_FILTER} GROUP BY e.batch_id
 ), elb_counts AS (
  SELECT e.batch_id,count(*)::int AS total
  FROM mis_elb_batch_entries e JOIN visible_batches b ON b.id=e.batch_id
  JOIN LATERAL (SELECT l.* FROM mis_log_books l WHERE l.id=e.logbook_id OFFSET 0) l ON TRUE
  WHERE l.deleted_at IS NULL GROUP BY e.batch_id
 )
 SELECT b.id,COALESCE(v.total,0) AS entry_count,COALESCE(e.total,0) AS elb_entry_count
 FROM visible_batches b LEFT JOIN vlb_counts v ON v.batch_id=b.id
 LEFT JOIN elb_counts e ON e.batch_id=b.id`,[batchIds])).rows;
}
export async function readVlbCardCounts(client,batchId){
 const {rows}=await activeBookReader(client).query(`SELECT count(*)::int AS entry_count,
 count(*) FILTER(WHERE COALESCE(e.snapshot->'data'->>'scanCardId','')='')::int AS manual_count,
 count(*) FILTER(WHERE COALESCE(e.snapshot->'data'->>'scanCardId','')<>'')::int AS scan_count
 FROM ${ACTIVE_VLB_ENTRY_FROM} WHERE e.batch_id=$1 AND ${ACTIVE_VLB_ENTRY_FILTER}`,[batchId]);
 return {batchId,entry_count:rows[0].entry_count,manual_count:rows[0].manual_count,scan_count:rows[0].scan_count};
}
