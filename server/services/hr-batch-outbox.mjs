import {activeBookReader} from '../../shared/active-log-books.mjs';
// A closed batch is told to HR Pulse, which asks Site HR → Office HR → RHR → Director to approve it on Telegram
// (caliber-hr server/trip-batch-bot.mjs; asked for on 29 Nov 2026). One closing of one batch is one request,
// whatever the number of trip cards. The approval holds nothing back here: attendance and reports work as before.
//
// Close batch writes one line into mis_hr_batch_outbox in its own transaction, and Reopen writes one too (HR Pulse
// then withdraws the request; closing the batch again raises a new one). This service sends the waiting lines to
// HR Pulse: right after the close, and again every minute until HR Pulse answers. HR Pulse takes an event once
// (its id), so sending one twice is harmless.
//  - Off until the Azure setting HR_BATCH_APPROVAL=1 is set: nothing is written and nothing is sent.
//  - A line that could not be written never stops a batch from closing (savepoint in queue()).
//  - A line still waiting after two days is not sent any more ("expired"), so a long outage does not end in a
//    burst of old requests on the approvers' phones.
import {ACTIVE_VLB_ENTRY_FROM,ACTIVE_VLB_ENTRY_FILTER} from '../rules/vlb-card-counts.mjs';
import {displaySiteName} from '../../shared/region-scope.mjs';
import {vlbRecordTrips} from '../../shared/vlb-batch-format.mjs';
import {SHIFT_LABELS} from '../../shared/batch-status-report.mjs';

export const HR_BATCH_OUTBOX_SCHEMA=`CREATE TABLE IF NOT EXISTS mis_hr_batch_outbox(
 event_id TEXT PRIMARY KEY,payload JSONB NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),tries INTEGER NOT NULL DEFAULT 0,
 last_try_at TIMESTAMPTZ,sent_at TIMESTAMPTZ,outcome TEXT NOT NULL DEFAULT '',detail TEXT NOT NULL DEFAULT '')`;
const QUEUE_SQL='INSERT INTO mis_hr_batch_outbox(event_id,payload) VALUES($1,$2::jsonb) ON CONFLICT(event_id) DO NOTHING';
export const BATCH_EVENT_KEEP_HOURS=48;
const EXPIRE_SQL=`UPDATE mis_hr_batch_outbox SET sent_at=NOW(),outcome='expired',detail='Not sent: HR Pulse could not be reached for ${BATCH_EVENT_KEEP_HOURS} hours.' WHERE sent_at IS NULL AND created_at<NOW()-INTERVAL '${BATCH_EVENT_KEEP_HOURS} hours'`;
const WAITING_SQL='SELECT event_id,payload FROM mis_hr_batch_outbox WHERE sent_at IS NULL ORDER BY created_at,event_id LIMIT 20';
const SENT_SQL='UPDATE mis_hr_batch_outbox SET sent_at=NOW(),last_try_at=NOW(),tries=tries+1,outcome=$2,detail=$3 WHERE event_id=$1 AND sent_at IS NULL';
const FAILED_SQL='UPDATE mis_hr_batch_outbox SET last_try_at=NOW(),tries=tries+1,detail=$2 WHERE event_id=$1 AND sent_at IS NULL';
const STATUS_SQL=`SELECT (SELECT count(*) FROM mis_hr_batch_outbox WHERE sent_at IS NULL) AS waiting,
 (SELECT min(created_at) FROM mis_hr_batch_outbox WHERE sent_at IS NULL) AS waiting_since,
 (SELECT max(sent_at) FROM mis_hr_batch_outbox WHERE outcome NOT IN ('expired')) AS last_sent`;
const RECENT_SQL=`SELECT event_id,payload,created_at,sent_at,tries,outcome,detail FROM mis_hr_batch_outbox
 WHERE sent_at IS NULL OR (outcome IN ('waiting','expired') AND created_at>NOW()-INTERVAL '7 days') ORDER BY created_at DESC LIMIT 50`;
const text=value=>value===null||value===undefined?'':String(value).trim();
export const batchApprovalEnabled=(value=process.env.HR_BATCH_APPROVAL)=>['1','true','on','yes'].includes(text(value).toLowerCase());

/** 29-11-2026 14:41, India time. */
export function indiaTime(at){
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).formatToParts(new Date(at)).map(x=>[x.type,x.value]));
 return `${p.day}-${p.month}-${p.year} ${p.hour}:${p.minute}`;
}

// What HR Pulse is told about a batch. revision counts its closings: a batch closed, reopened and closed again is closing 2.
const base=(batch,kind)=>({eventId:`${batch.id}:${batch.closure_revision}:${kind}`,kind,batchId:text(batch.id),revision:Number(batch.closure_revision),name:text(batch.name),
 site:displaySiteName(batch.site),date:text(batch.report_date).slice(0,10),shift:SHIFT_LABELS[batch.shift]||text(batch.shift)});
export const batchClosedPayload=(batch,counts={},closedBy='')=>({...base(batch,'closed'),vlb:counts.vlb??null,elb:counts.elb??null,lmv:counts.lmv??null,
 employees:counts.employees??null,equipment:counts.equipment??null,trips:counts.trips??null,closedBy:text(closedBy),closedAt:batch.closed_at?indiaTime(batch.closed_at):''});
export const batchReopenedPayload=(batch,reopenedBy='')=>({...base(batch,'reopened'),reopenedBy:text(reopenedBy)});

/** The cards of a batch as its approval request shows them: how many of each book, the people and machines on them, the trips. */
export async function readBatchCounts(client,batch,{lmvRecords=async()=>[]}={}){
 const vlb=(await activeBookReader(client).query(`SELECT e.snapshot FROM ${ACTIVE_VLB_ENTRY_FROM} WHERE e.batch_id=$1 AND ${ACTIVE_VLB_ENTRY_FILTER}`,[batch.id])).rows.map(row=>row.snapshot||{});
 const elb=(await activeBookReader(client).query('SELECT l.asset_id,l.data FROM mis_elb_batch_entries e JOIN LATERAL (SELECT l.* FROM mis_log_books l WHERE l.id=e.logbook_id OFFSET 0) l ON TRUE WHERE e.batch_id=$1 AND l.deleted_at IS NULL',[batch.id])).rows;
 const lmv=await lmvRecords(client,batch);
 const cards=[...vlb,...elb,...lmv],set=values=>new Set(values.map(value=>text(value).toUpperCase()).filter(Boolean)).size;
 return {vlb:vlb.length,elb:elb.length,lmv:lmv.length,
  employees:set(cards.map(card=>card.data?.employeeId||card.data?.caliberId)),
  equipment:set(cards.map(card=>card.asset_id||card.data?.assetId||card.data?.door)),
  trips:vlb.reduce((sum,record)=>sum+(Number(vlbRecordTrips(record))||0),0)};
}

export function createHrBatchOutbox({pool,hr,enabled=batchApprovalEnabled,logger=console}){
 let schema=null,sending=null;
 const ensure=()=>schema??=pool.query(HR_BATCH_OUTBOX_SCHEMA).catch(error=>{schema=null;throw error;});
 // Inside the caller's transaction. A fault here is undone to the savepoint and the batch still closes.
 async function queue(client,build){
  if(!enabled())return false;
  await client.query('SAVEPOINT hr_batch_event');
  try{
   const payload=await build();
   await activeBookReader(client).query(QUEUE_SQL,[payload.eventId,JSON.stringify(payload)]);
   await client.query('RELEASE SAVEPOINT hr_batch_event');
   return true;
  }catch(error){
   await client.query('ROLLBACK TO SAVEPOINT hr_batch_event').catch(()=>{});
   logger.error?.('The batch could not be queued for HR Pulse:',error?.message);
   return false;
  }
 }
 async function send(){
  if(!enabled())return {sent:0,failed:0,skipped:'switched off'};
  await ensure();
  if(!hr.configured())return {sent:0,failed:0,skipped:'not connected'};
  await activeBookReader(pool).query(EXPIRE_SQL);
  const {rows}=await activeBookReader(pool).query(WAITING_SQL);
  let sent=0,failed=0;
  for(const row of rows){
   try{
    const answer=await hr.sendBatchEvent(row.payload);
    await activeBookReader(pool).query(SENT_SQL,[row.event_id,text(answer?.outcome)||'sent',text(answer?.detail).slice(0,500)]);
    sent++;
   }catch(error){
    failed++;
    await activeBookReader(pool).query(FAILED_SQL,[row.event_id,(error?.status?error.message:'HR Pulse did not answer.').slice(0,500)]).catch(()=>{});
   }
  }
  return {sent,failed};
 }
 return {
  enabled,
  // The table must exist before a close writes into it; the batch routes call this with their own set-up.
  ensure:()=>enabled()?ensure():Promise.resolve(),
  queueClosed:(client,batch,{actor='',lmvRecords}={})=>queue(client,async()=>batchClosedPayload(batch,await readBatchCounts(client,batch,{lmvRecords}),actor)),
  queueReopened:(client,batch,{actor=''}={})=>queue(client,async()=>batchReopenedPayload(batch,actor)),
  // One sender at a time in this server; a second call joins the one that is running.
  flush(){return sending??=send().finally(()=>{sending=null;});},
  async status(){
   if(!enabled())return {enabled:false,waiting:0,waitingSince:null,lastSentAt:null,notSent:[],notReached:[]};
   await ensure();
   const totals=(await activeBookReader(pool).query(STATUS_SQL)).rows[0]||{},list=(await activeBookReader(pool).query(RECENT_SQL)).rows;
   const line=row=>({eventId:text(row.event_id),kind:text(row.payload?.kind),batch:text(row.payload?.name),site:text(row.payload?.site),date:text(row.payload?.date),shift:text(row.payload?.shift),
    createdAt:row.created_at,sentAt:row.sent_at,tries:Number(row.tries||0),outcome:text(row.outcome),detail:text(row.detail)});
   return {enabled:true,waiting:Number(totals.waiting||0),waitingSince:totals.waiting_since||null,lastSentAt:totals.last_sent||null,
    notSent:list.filter(row=>!row.sent_at).map(line),notReached:list.filter(row=>row.sent_at).map(line)};
  },
 };
}
