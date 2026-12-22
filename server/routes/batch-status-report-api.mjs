import {activeBookReader} from '../../shared/active-log-books.mjs';
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {siteAllowed,requireLogBookSite} from '../../shared/log-book-access.mjs';
import {vlbRecordShift} from '../../shared/vlb-batch-format.mjs';
import {OPERATIONAL_START} from '../../shared/operational-start.mjs';
import {batchStatusFilters,buildBatchStatusReport,buildBatchDetail,batchDetailsReading,DETAIL_EVENT_LIMIT,DETAIL_DLB_LIMIT} from '../../shared/batch-status-report.mjs';
import {directLane,reportKey} from '../services/report-lane.mjs';
import {buildWorkingNow,buildRecentLocks,LAST_ACTION_HOURS} from '../../shared/batch-status-live.mjs';
import {RECENT_WINDOWS} from '../../shared/recent-activity.mjs';
import {bookShiftCode} from '../../shared/trip-card-rules.mjs';

const BATCH_COLUMNS=`b.id,b.name,b.site,b.book_date::text AS date,b.shift,b.stage,b.created_at,b.vlb_locked_at,b.lmv_locked_at,to_jsonb(b)->>'dlb_locked_at' AS dlb_locked_at,b.closed_at,COALESCE(b.creator_login,b.created_by,'') AS created_by`;
const shiftMaster=async client=>(await client.query("SELECT id,record_data FROM master_records WHERE master_name='Shift Master' ORDER BY id")).rows.map(r=>({...r.record_data,id:String(r.id)}));
// LMV log books are kept by site, date and shift, not by batch. Only what the report needs is read.
async function lmvBooks(client,from,to){
 const {rows}=await activeBookReader(client).query(`SELECT book_no,site,book_date::text AS date,created_at AS at,created_by AS by,
  jsonb_build_object('location',data->'location','bookShiftCode',data->'bookShiftCode','cardShift',data->'cardShift','shiftName',data->'shiftName') AS data
  FROM mis_log_books WHERE book_type='lmv' AND deleted_at IS NULL AND book_date BETWEEN $1 AND $2 ORDER BY id LIMIT 50001`,[from,to]);
 if(rows.length>50000)throw Object.assign(new Error('This range contains too many LMV log books. Select a shorter date range.'),{status:400});
 return rows.map(r=>({book_no:r.book_no,site:r.data.location||r.site,date:r.date,shift:vlbRecordShift(r.data),at:r.at,by:r.by}));
}

export function registerBatchStatusReport(app,{pool,protect,ensureBooks,now=()=>Date.now(),lane=directLane}){
 // Steps 1 and 2: every permitted site, every due shift in the range. With them goes what Steps 3 and 4 of every batch
 // are worked out from in the browser (details: batchDetailsReading in shared/batch-status-report.mjs; owner, 7 Dec 2026),
 // so pressing a batch never waits for the server. It is read in the same transaction as the report it goes with.
 app.get('/api/reports/batch-status',...protect,async(req,res,next)=>{
  try{
   const filters=batchStatusFilters(req.query);
   await ensureBooks();
   const report=await lane.run(reportKey('batch-status',req),async()=>{
   let client;
   try{
   client=await pool.connect();
   await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
   const allowed=row=>siteAllowed(req.logBookScope,row.site);
   // A site is counted from the date of its first batch, so a site that started later is not shown as behind before that.
   const siteStarts=(await client.query(`SELECT site,min(book_date)::text AS "firstDate" FROM mis_vlb_batches
    WHERE deleted_at IS NULL AND archived_at IS NULL AND book_date>=$1 AND book_date<=$2 GROUP BY site`,[OPERATIONAL_START,filters.to])).rows.filter(allowed);
   const batches=(await activeBookReader(client).query(`SELECT ${BATCH_COLUMNS},
    (SELECT count(*)::int FROM mis_vlb_batch_entries e JOIN mis_log_books l ON l.id=e.logbook_id AND l.deleted_at IS NULL WHERE e.batch_id=b.id) AS cards,
    (SELECT count(*)::int FROM mis_vlb_batch_fleet f WHERE f.batch_id=b.id) AS machines_total,
    (SELECT count(*)::int FROM mis_vlb_batch_fleet f JOIN mis_log_books l ON l.id=f.logbook_id AND l.deleted_at IS NULL WHERE f.batch_id=b.id) AS machines_saved
    FROM mis_vlb_batches b WHERE b.deleted_at IS NULL AND b.archived_at IS NULL AND b.book_date BETWEEN $1 AND $2 ORDER BY b.book_date,b.id`,[filters.from,filters.to])).rows.filter(allowed);
   const events=batches.length?(await client.query(`SELECT batch_id,action,actor,occurred_at AS at FROM mis_vlb_batch_audit WHERE batch_id=ANY($1::uuid[]) ORDER BY occurred_at,id LIMIT 300001`,[batches.map(b=>b.id)])).rows:[];
   if(events.length>300000)throw Object.assign(new Error('This range contains too much batch history. Select a shorter date range.'),{status:400});
   const everyLmv=await lmvBooks(client,filters.from,filters.to),books=everyLmv.filter(allowed);
   const shifts=await shiftMaster(client);
   // The DLB log books of these batches, as the batch route reads them for one batch.
   const dlbBooks=batches.length&&(await client.query("SELECT to_regclass('mis_dlb_batch_entries') IS NOT NULL AS ready")).rows[0]?.ready
    ?(await activeBookReader(client).query('SELECT e.batch_id,l.book_no,l.created_at AS at,l.created_by AS by FROM mis_dlb_batch_entries e JOIN mis_log_books l ON l.id=e.logbook_id AND l.deleted_at IS NULL WHERE e.batch_id=ANY($1::uuid[]) ORDER BY l.id',[batches.map(b=>b.id)])).rows:[];
   await client.query('COMMIT');
   // The connection goes back to the pool before the report is put together.
   client.release();client=null;
   return {...buildBatchStatusReport({...filters,now:now(),siteStarts,shifts,batches,events,lmvBooks:books}),details:batchDetailsReading({batches,events,lmvBooks:everyLmv,dlbBooks,shifts})};
   }catch(error){if(client)await client.query('ROLLBACK').catch(()=>{});throw error;}
   finally{client?.release();}
   });
   res.set('Cache-Control','private, no-store').json(report);
  }catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error);}
 });
 // Working now: who saved something in a batch in the last 10 minutes, and when each site last saw a save.
 // Reads one day of batch history (index mis_vlb_batch_audit_occurred_idx) and that day's LMV log books.
 app.get('/api/reports/batch-status/live',...protect,async(req,res,next)=>{
  try{
   await ensureBooks();
   const live=await lane.run(reportKey('batch-status-live',req),async()=>{
   let client;
   try{
   client=await pool.connect();
   await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
   const allowed=row=>siteAllowed(req.logBookScope,row.site);
   const current=now(),since=new Date(current-LAST_ACTION_HOURS*3600000).toISOString();
   // The time of the save decides, not the date of the batch: sites enter shifts a week or more late
   // (11 Nov: saves going into 2-4 Nov batches), so every operational batch date is included.
   const earliest=OPERATIONAL_START;
   const audit=(await client.query(`SELECT a.actor,a.action,a.occurred_at AS at,b.id AS "batchId",b.name AS "batchName",b.site,b.book_date::text AS date,b.shift
    FROM mis_vlb_batch_audit a JOIN mis_vlb_batches b ON b.id=a.batch_id
    WHERE a.occurred_at>=$1 AND b.deleted_at IS NULL AND b.archived_at IS NULL AND b.book_date>=$2
    ORDER BY a.occurred_at DESC LIMIT 20000`,[since,earliest])).rows.filter(allowed);
   // LMV log books are saved outside the batch history; each is matched to its batch by site, date and shift.
   const lmv=(await activeBookReader(client).query(`SELECT created_by AS actor,created_at AS at,site,book_date::text AS date,
    jsonb_build_object('location',data->'location','bookShiftCode',data->'bookShiftCode','cardShift',data->'cardShift','shiftName',data->'shiftName') AS data
    FROM mis_log_books WHERE book_type='lmv' AND deleted_at IS NULL AND book_date>=$2 AND created_at>=$1 ORDER BY created_at DESC LIMIT 5000`,[since,earliest])).rows
    .map(r=>({actor:r.actor,action:'lmv_saved',at:r.at,site:r.data.location||r.site,date:r.date,shift:vlbRecordShift(r.data)})).filter(allowed);
   if(lmv.length){
    const scope=(site,date,shift)=>canonicalSiteName(site)+'|'+date+'|'+(bookShiftCode(shift)||shift);
    const batches=(await client.query(`SELECT id,name,site,book_date::text AS date,shift FROM mis_vlb_batches
     WHERE deleted_at IS NULL AND archived_at IS NULL AND book_date=ANY($1::date[])`,[[...new Set(lmv.map(b=>b.date))]])).rows;
    const byScope=new Map(batches.map(b=>[scope(b.site,b.date,b.shift),b]));
    for(const book of lmv){const batch=byScope.get(scope(book.site,book.date,book.shift));if(batch){book.batchId=batch.id;book.batchName=batch.name;book.shift=batch.shift;}}
   }
   const actions=[...audit,...lmv];
   // Batches locked at each site in the last 6, 12 and 24 hours and its last lock, by the time of the lock whatever
   // the date on the batch: the same batches the dashboard counts as Batches locked.
   const at=hours=>new Date(current-hours*3600000).toISOString();
   const lockRows=(await client.query(`SELECT site,count(*) FILTER (WHERE closed_at>=$1::timestamptz)::int AS h6,
    count(*) FILTER (WHERE closed_at>=$2::timestamptz)::int AS h12,count(*) FILTER (WHERE closed_at>=$3::timestamptz)::int AS h24,max(closed_at) AS last_at,
    json_agg(json_build_object('date',book_date::text,'shift',shift)) FILTER (WHERE closed_at>=$3::timestamptz) AS locked
    FROM mis_vlb_batches WHERE deleted_at IS NULL AND archived_at IS NULL AND book_date>=$4::date AND closed_at IS NOT NULL AND closed_at<=$5::timestamptz
    GROUP BY site`,[...RECENT_WINDOWS.map(at),earliest,new Date(current+60000).toISOString()])).rows.filter(allowed);
   const logins=[...new Set(actions.map(a=>String(a.actor||'').trim().toLowerCase()).filter(Boolean))];
   const names=logins.length?Object.fromEntries((await client.query(`SELECT lower(trim(record_data->>'login')) AS login,
    COALESCE(NULLIF(trim(record_data->>'employee'),''),NULLIF(trim(record_data->>'name'),'')) AS name
    FROM master_records WHERE master_name='Users & employees' AND lower(trim(record_data->>'login'))=ANY($1::text[])`,[logins])).rows.filter(r=>r.name).map(r=>[r.login,r.name])):{};
   await client.query('COMMIT');
   client.release();client=null;
   return {...buildWorkingNow({now:current,actions,names}),locks:buildRecentLocks({now:current,rows:lockRows})};
   }catch(error){if(client)await client.query('ROLLBACK').catch(()=>{});throw error;}
   finally{client?.release();}
   });
   res.set('Cache-Control','private, no-store').json(live);
  }catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error);}
 });
 // Steps 3 and 4: one batch, its milestones and every recorded action. The screen works these out itself from the
 // report's details and asks here, behind the steps, only for the Item of each action (it sits inside the saved card's
 // own history record). The limits are the ones the details are cut to, so both give the same lines.
 app.get('/api/reports/batch-status/batch',...protect,async(req,res,next)=>{
  let client;
  try{
   const id=String(req.query.id||'');
   if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))return res.status(400).json({error:'Open a batch from the list.'});
   await ensureBooks();client=await pool.connect();
   await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
   const batch=(await activeBookReader(client).query(`SELECT ${BATCH_COLUMNS} FROM mis_vlb_batches b WHERE b.id=$1 AND b.deleted_at IS NULL AND b.archived_at IS NULL AND b.book_date>=$2`,[id,OPERATIONAL_START])).rows[0];
   if(!batch){await client.query('ROLLBACK');return res.status(404).json({error:'This batch is no longer in the batch list.'});}
   requireLogBookSite(req.logBookScope,batch.site);
   const events=(await activeBookReader(client).query(`SELECT action,actor,occurred_at AS at,
    COALESCE(NULLIF(concat_ws(' · ',NULLIF(detail->'after'->>'book_no',''),NULLIF(detail->'after'->'data'->>'door','')),''),NULLIF(detail->>'bookNo',''),NULLIF(detail->>'door',''),'') AS item
    FROM mis_vlb_batch_audit WHERE batch_id=$1 ORDER BY occurred_at,id LIMIT ${DETAIL_EVENT_LIMIT}`,[id])).rows;
   const books=(await lmvBooks(client,batch.date,batch.date)).filter(b=>canonicalSiteName(b.site)===canonicalSiteName(batch.site)&&b.shift===batch.shift);
   // DLB log books of this batch (owner's brief, 1 Dec 2026, error 5): their saves are DLB work.
   const dlb=(await client.query("SELECT to_regclass('mis_dlb_batch_entries') IS NOT NULL AS ready")).rows[0]?.ready?(await activeBookReader(client).query(`SELECT l.book_no,l.created_at AS at,l.created_by AS by FROM mis_dlb_batch_entries e JOIN mis_log_books l ON l.id=e.logbook_id AND l.deleted_at IS NULL WHERE e.batch_id=$1 ORDER BY l.id LIMIT ${DETAIL_DLB_LIMIT}`,[id])).rows:[];
   const detail=buildBatchDetail({batch,shifts:await shiftMaster(client),events,lmvBooks:books,dlbBooks:dlb,now:now()});
   await client.query('COMMIT');
   res.set('Cache-Control','private, no-store').json({...detail,asOf:new Date(now()).toISOString()});
  }catch(error){if(client)await client.query('ROLLBACK').catch(()=>{});if(error.status)return res.status(error.status).json({error:error.message});next(error);}
  finally{client?.release();}
 });
}
