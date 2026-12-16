import {VLB_BATCH_RETENTION_SCHEMA} from './vlb-batch-retention-schema.mjs';
import {requireOperationalDate} from '../../shared/operational-start.mjs';
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {vlbRecordShift} from '../../shared/vlb-batch-format.mjs';
import {VLB_TWO_STAGE_SCHEMA,twoStageEnabled} from './vlb-two-stage.mjs';
import {readBatchStageWait} from './vlb-batch-queue.mjs';
import {batchStagesFree as batchLocksPaused} from '../../shared/batch-modules-together.mjs';
import {multiDayBatchesUntil,multiDayBatchesEndAt} from '../../shared/multi-day-batches.mjs';
import {VLB_APPROVAL_OTP_SCHEMA} from '../services/vlb-approval-otp.mjs';

// Read when the server starts: the window's end decides whether the one-VLB-open index is kept.
const multiDayEnd=multiDayBatchesEndAt(multiDayBatchesUntil());
const MULTI_DAY_INDEX_OFF_SQL=multiDayEnd?`NOW()<TIMESTAMPTZ '${multiDayEnd.toISOString()}'`:'FALSE';
export const VLB_BATCH_SCHEMA=`
 CREATE TABLE IF NOT EXISTS mis_vlb_batches(
 id UUID PRIMARY KEY,name TEXT UNIQUE NOT NULL,site TEXT NOT NULL,book_date DATE NOT NULL,shift TEXT NOT NULL,
 sequence INTEGER NOT NULL CHECK(sequence>0),created_by TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 closed_at TIMESTAMPTZ,request_key UUID UNIQUE NOT NULL,UNIQUE(site,book_date,shift,sequence));
 ALTER TABLE mis_vlb_batches ADD COLUMN IF NOT EXISTS amendment_by TEXT;
 ALTER TABLE mis_vlb_batches ADD COLUMN IF NOT EXISTS closure_revision INTEGER NOT NULL DEFAULT 0;
 -- Preserve the legacy per-user open-slot index. Admin batches use creator_login
 -- for attribution and a NULL legacy slot so different authorized sites can stay open.
 ALTER TABLE mis_vlb_batches ADD COLUMN IF NOT EXISTS work_order_id BIGINT;
 ALTER TABLE mis_vlb_batches ADD COLUMN IF NOT EXISTS creator_login TEXT;
 ALTER TABLE mis_vlb_batches ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
 ${VLB_BATCH_RETENTION_SCHEMA}
 ALTER TABLE mis_vlb_batches ALTER COLUMN created_by DROP NOT NULL;
 CREATE UNIQUE INDEX IF NOT EXISTS mis_vlb_one_open_batch_per_user ON mis_vlb_batches(created_by) WHERE closed_at IS NULL;
 CREATE TABLE IF NOT EXISTS mis_vlb_batch_entries(
 batch_id UUID NOT NULL REFERENCES mis_vlb_batches(id),logbook_id BIGINT PRIMARY KEY REFERENCES mis_log_books(id),snapshot JSONB NOT NULL);
 CREATE INDEX IF NOT EXISTS mis_vlb_batch_entries_batch ON mis_vlb_batch_entries(batch_id);
 CREATE TABLE IF NOT EXISTS mis_vlb_batch_scopes(
 site TEXT NOT NULL,book_date DATE NOT NULL,shift TEXT NOT NULL,batch_id UUID UNIQUE NOT NULL REFERENCES mis_vlb_batches(id),PRIMARY KEY(site,book_date,shift));
 INSERT INTO mis_vlb_batch_scopes(site,book_date,shift,batch_id)
 SELECT site,book_date,shift,(array_agg(id))[1] FROM mis_vlb_batches WHERE deleted_at IS NULL AND book_date>=$$2026-11-01$$ GROUP BY site,book_date,shift HAVING count(*)=1 ON CONFLICT DO NOTHING;
 CREATE OR REPLACE FUNCTION mis_vlb_prevent_duplicate_scope() RETURNS trigger LANGUAGE plpgsql AS $guard$
 BEGIN
  LOCK TABLE mis_vlb_batch_scopes IN EXCLUSIVE MODE;
  IF NEW.deleted_at IS NULL AND EXISTS(SELECT 1 FROM mis_vlb_batches b WHERE b.deleted_at IS NULL AND b.site=NEW.site AND b.book_date=NEW.book_date AND b.shift=NEW.shift AND b.id<>NEW.id) THEN
   RAISE EXCEPTION 'A batch already exists for this site, date and shift' USING ERRCODE='23505';
  END IF;
  RETURN NEW;
 END $guard$;
 DROP TRIGGER IF EXISTS mis_vlb_unique_scope_guard ON mis_vlb_batches;
 CREATE TRIGGER mis_vlb_unique_scope_guard BEFORE INSERT OR UPDATE OF site,book_date,shift,deleted_at ON mis_vlb_batches FOR EACH ROW EXECUTE FUNCTION mis_vlb_prevent_duplicate_scope();
 DROP TRIGGER IF EXISTS mis_vlb_one_open_site_guard ON mis_vlb_batches;
 CREATE TABLE IF NOT EXISTS mis_vlb_reopen_requests(
 id UUID PRIMARY KEY,batch_id UUID NOT NULL REFERENCES mis_vlb_batches(id),closure_revision INTEGER NOT NULL,
 requested_by TEXT NOT NULL,reason TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','used')),
 requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),decided_by TEXT,decision_note TEXT,decided_at TIMESTAMPTZ,used_at TIMESTAMPTZ);
 ALTER TABLE mis_vlb_reopen_requests ADD COLUMN IF NOT EXISTS withdrawn_at TIMESTAMPTZ;
 ALTER TABLE mis_vlb_batches ADD COLUMN IF NOT EXISTS trial_reopened_until TIMESTAMPTZ;
 -- PM approval was removed (owner, 18 Nov 2026), so a batch reopened during the old pause no longer expires.
 UPDATE mis_vlb_batches SET trial_reopened_until=NULL WHERE trial_reopened_until IS NOT NULL;
 CREATE TABLE IF NOT EXISTS mis_vlb_pm_trials(id TEXT PRIMARY KEY,started_at TIMESTAMPTZ NOT NULL,ends_at TIMESTAMPTZ NOT NULL,CHECK(ends_at=started_at+INTERVAL '240 hours'));
 DO $trial_duration$
 BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='mis_vlb_pm_trials'::regclass AND conname='mis_vlb_pm_trials_duration_check') THEN
   ALTER TABLE mis_vlb_pm_trials DROP CONSTRAINT IF EXISTS mis_vlb_pm_trials_check;
   ALTER TABLE mis_vlb_pm_trials ADD CONSTRAINT mis_vlb_pm_trials_duration_check
    CHECK(ends_at=started_at+CASE WHEN id='vlb-pm-trial-20261112' THEN INTERVAL '720 hours' ELSE INTERVAL '240 hours' END);
  END IF;
 END $trial_duration$;
 CREATE UNIQUE INDEX IF NOT EXISTS mis_vlb_pending_reopen ON mis_vlb_reopen_requests(batch_id,requested_by,closure_revision) WHERE status='pending';
 CREATE TABLE IF NOT EXISTS mis_vlb_batch_audit(
 id BIGSERIAL PRIMARY KEY,batch_id UUID NOT NULL REFERENCES mis_vlb_batches(id),actor TEXT NOT NULL,action TEXT NOT NULL,
 occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),detail JSONB NOT NULL DEFAULT '{}');
 -- Batch Status, Working now: reads the last day of history every minute per viewer.
 CREATE INDEX IF NOT EXISTS mis_vlb_batch_audit_occurred_idx ON mis_vlb_batch_audit(occurred_at DESC);
 -- The batch page reads its history by batch (newest 200), and the board's 10-second change mark (server/services/vlb-page-reuse.mjs) reads its last id.
 CREATE INDEX IF NOT EXISTS mis_vlb_batch_audit_batch_idx ON mis_vlb_batch_audit(batch_id,id DESC);
 ALTER TABLE mis_vlb_batches ADD COLUMN IF NOT EXISTS continuous_entry BOOLEAN NOT NULL DEFAULT FALSE;
 ALTER TABLE mis_vlb_batches ADD COLUMN IF NOT EXISTS saved_lock_policy BOOLEAN NOT NULL DEFAULT FALSE;
 WITH migrated AS (
  UPDATE mis_vlb_batches SET saved_lock_policy=TRUE,closed_at=COALESCE(closed_at,NOW()),amendment_by=NULL,
   closure_revision=closure_revision+CASE WHEN closed_at IS NULL THEN 1 ELSE 0 END
  WHERE saved_lock_policy=FALSE AND book_date>=$$2026-11-01$$ RETURNING id,created_by
 ) INSERT INTO mis_vlb_batch_audit(batch_id,actor,action,detail)
 SELECT id,created_by,'saved_lock_policy_enabled','{"reason":"Saved batches require PM approval and lock again after saving."}'::jsonb FROM migrated;
 ${VLB_TWO_STAGE_SCHEMA}
 DROP INDEX IF EXISTS mis_vlb_one_open_vlb_per_site;
 -- One VLB-open batch per site and date, except while several shifts may be open together
 -- (shared/multi-day-batches.mjs). After the window the index returns at the next start, but only when
 -- no site and date still holds two VLB-open batches, so a start never fails on it.
 DO $vlbopen$ BEGIN
  IF ${MULTI_DAY_INDEX_OFF_SQL} THEN DROP INDEX IF EXISTS mis_vlb_one_open_vlb_per_site_date;
  ELSIF NOT EXISTS(SELECT 1 FROM mis_vlb_batches WHERE closed_at IS NULL AND archived_at IS NULL AND deleted_at IS NULL AND stage='vlb_open' AND book_date>=DATE '2026-11-01' GROUP BY site,book_date HAVING COUNT(*)>1) THEN
   CREATE UNIQUE INDEX IF NOT EXISTS mis_vlb_one_open_vlb_per_site_date ON mis_vlb_batches(site,book_date)
    WHERE closed_at IS NULL AND archived_at IS NULL AND deleted_at IS NULL AND stage='vlb_open' AND book_date>=DATE '2026-11-01';
  END IF;
 END $vlbopen$;
 ${VLB_APPROVAL_OTP_SCHEMA}`;
export const batchLogin=value=>String(value||'').trim().toLowerCase();
export const batchFail=(message,status=409)=>{throw Object.assign(new Error(message),{status})};
// Batch writers lock one site, date and shift, so six sites save at the same time
// while a save and a close of the same batch still queue behind each other. The
// whole-table lock remains for deletions and restores, which take it exclusively;
// scoped writers hold it shared, so those rare actions wait for every writer.
const BATCH_WRITE_LOCK="hashtext('mis_vlb_saved_batches')";
export const lockVlbBatchWrites=client=>client.query(`SELECT pg_advisory_xact_lock(${BATCH_WRITE_LOCK})`);
export function vlbBatchScope({site,bookDate,shift}){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(String(bookDate||'')))throw new Error('VLB batch scope needs an ISO book date.');
 return [canonicalSiteName(site||''),bookDate,String(shift||'')].join('|');
}
export const vlbRecordScope=data=>({site:data.location,bookDate:data.bookDate,shift:vlbRecordShift(data)});
export async function lockVlbBatchScope(client,scope){
 const key=vlbBatchScope(scope);
 await client.query(`SELECT pg_advisory_xact_lock_shared(${BATCH_WRITE_LOCK})`);
 await client.query('SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))',['mis_vlb_saved_batches',key]);
}
export const lockVlbBatchSite=(client,site)=>client.query('SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))',['mis_vlb_batch_site',canonicalSiteName(site)]);
export const auditVlbBatch=(client,batch,actor,action,detail={})=>client.query('INSERT INTO mis_vlb_batch_audit(batch_id,actor,action,detail) VALUES($1,$2,$3,$4::jsonb)',[batch.id,batchLogin(actor),action,JSON.stringify(detail)]);
export async function matchingVlbBatch(client,data){
 const {rows}=await client.query('SELECT *,book_date::text AS report_date FROM mis_vlb_batches WHERE book_date=$1 AND book_date>=$$2026-11-01$$ AND shift=$2 AND archived_at IS NULL ORDER BY created_at,id',[data.bookDate,vlbRecordShift(data)]);
 const matching=rows.filter(b=>canonicalSiteName(b.site)===canonicalSiteName(data.location));
 if(matching.length>1)batchFail('Multiple historical batches exist for this site/date/shift. They require separate review; no batches or cards were changed.');
 return matching[0]||null;
}
export async function isOpenBatchForDeletion(client,batch,kind,actor,{savedCard=false}={}){
 if(!batch||batch.deleted_at||batch.archived_at||batch.closed_at)return false;
 if(savedCard&&twoStageEnabled()&&batchLocksPaused()&&['vehicle','equipment'].includes(kind))
  return ['vlb_open','lmv_open','dlb_open','elb_open'].includes(batch.stage);
 if(twoStageEnabled()&&batch.stage==='lmv_open')return false;
 if(twoStageEnabled()&&(batch.stage==='elb_open')!==(kind==='equipment'))return false;
 if(twoStageEnabled()&&await readBatchStageWait(client,batch))return false;
 return true;
}
export async function assertVlbBatchWrite(client,data,actor,recordId,{adding=false}={}){
 requireOperationalDate(data.bookDate);
 await lockVlbBatchScope(client,vlbRecordScope(data));
 let linked;
 if(recordId)linked=(await client.query('SELECT b.*,b.book_date::text AS report_date FROM mis_vlb_batch_entries e JOIN mis_vlb_batches b ON b.id=e.batch_id WHERE e.logbook_id=$1',[recordId])).rows[0];
 if(linked&&(canonicalSiteName(linked.site)!==canonicalSiteName(data.location)||linked.report_date!==data.bookDate||linked.shift!==vlbRecordShift(data)))batchFail('A batched card must retain its original site, date and shift.');
 const matching=await matchingVlbBatch(client,data);
 const batch=linked||matching;if(!batch)batchFail('Create or open the site/date/shift batch before saving a VLB entry. Standalone VLB saving is discontinued.',409);
 if(batch.archived_at||batch.deleted_at)batchFail('This batch is unavailable. Open an active site/date/shift batch before saving.');
 requireOperationalDate(batch.report_date);
 // An open batch never stops a user of the site (owner, 19 Nov 2026): anyone allowed to save
 // cards may add or change them, whoever created or reopened the batch, and a reopened batch
 // has no expiry. Only a closed batch has to be reopened first.
 if(batch.closed_at&&!adding)batchFail('This site/date/shift batch is closed. Reopen the existing batch before changing existing cards.');
 // While locking is paused (shared/batch-lock-pause.mjs) a VLB card is added or changed in every open stage.
 if(twoStageEnabled()&&!batchLocksPaused()&&(batch.stage==='lmv_open'||batch.lmv_locked_at||batch.stage==='elb_open'&&!adding))batchFail('VLB is locked for batch '+batch.name+'. Unlock VLB from the batch page before changing existing tipper cards.');
 return batch;
}
// Saving a card never locks its batch (owner, 19 Nov 2026). A reopened batch used to close
// again on the next save; it now stays open until Close batch is pressed. Kept as a call so
// the save paths are unchanged; it answers the ids of the batches it locked, which is now none.
export async function lockSavedVlbBatches(){
 return [];
}
// Reopen already holds the batch lock and the unlinked rows FOR UPDATE.
 // Validate and audit each attachment, then compute the final totals once
 // per affected batch before the surrounding transaction can commit.
export async function syncReopenedVlbRecords(client,records,actor){
 const refresh=new Map();
 for(const record of records)await syncVlbBatchRecord(client,record,actor,{relock:false,refresh});
 if(refresh.size){
  const {refreshLateVlbTrips}=await import('./vlb-batch-stages.mjs');
  for(const batch of refresh.values())await refreshLateVlbTrips(client,batch);
 }
}
export async function syncVlbBatchRecord(client,record,actor,{relock=true,refresh=null}={}){
 if(record.book_type!=='vehicle')return;
 const before=(await client.query('SELECT snapshot FROM mis_vlb_batch_entries WHERE logbook_id=$1',[record.id])).rows[0]?.snapshot;
 const batch=await assertVlbBatchWrite(client,record.data,actor,record.id,{adding:!before});if(!batch)return;
 return writeBatchEntry(client,batch,record,actor,before,relock,false,refresh);
}
// Only insertLogBook may use this path, immediately after INSERT on the same
// transaction client that acquired the site/day/shift lock. A fresh id cannot
// already have a snapshot. A collision must roll back, never update another row.
export async function attachNewVlbRecord(client,batch,record,actor,{relock=true}={}){
 const data=record.data;
 if(!batch||record.book_type!=='vehicle'||canonicalSiteName(batch.site)!==canonicalSiteName(data.location)||batch.report_date!==data.bookDate||batch.shift!==vlbRecordShift(data))batchFail('The inserted card does not match its locked batch.');
 return writeBatchEntry(client,batch,record,actor,null,relock,true);
}
async function writeBatchEntry(client,batch,record,actor,before,relock,fresh=false,refresh=null){
 const conflict=fresh?'':' ON CONFLICT(logbook_id) DO UPDATE SET snapshot=EXCLUDED.snapshot';
 await client.query('INSERT INTO mis_vlb_batch_entries(batch_id,logbook_id,snapshot) VALUES($1,$2,$3::jsonb)'+conflict,[batch.id,record.id,JSON.stringify(record)]);
 await auditVlbBatch(client,batch,actor,before?'card_updated':'card_added',{logbookId:record.id,before:before||null,after:record});
 // A card saved after Lock VLB updates the batch's machine trips; while locking is paused a changed card does too.
 const afterLock=batch.closed_at||batch.stage==='elb_open'||batchLocksPaused()&&batch.stage==='lmv_open';
 if(twoStageEnabled()&&afterLock&&(!before||batchLocksPaused())){
  if(refresh){refresh.set(batch.id,batch);return;}
  const {refreshLateVlbTrips}=await import('./vlb-batch-stages.mjs');await refreshLateVlbTrips(client,batch);}
 if(relock)await lockSavedVlbBatches(client,actor,[record.id]);
}
