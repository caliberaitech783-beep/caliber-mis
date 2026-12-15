// The intent commits with the cards. A crash between COMMIT and the HTTP
// response cannot lose a folder. A newer enqueue supersedes an old lease.
export const ARCHIVE_QUEUE_SCHEMA=`
 CREATE SEQUENCE IF NOT EXISTS mis_scan_archive_generation;
 CREATE TABLE IF NOT EXISTS mis_scan_archive_queue(
  batch_id uuid PRIMARY KEY REFERENCES mis_scan_batches(id) ON DELETE CASCADE,
  due_at timestamptz NOT NULL DEFAULT NOW(), generation bigint NOT NULL DEFAULT 1,
  attempts integer NOT NULL DEFAULT 0);
 CREATE INDEX IF NOT EXISTS mis_scan_archive_due ON mis_scan_archive_queue(due_at);`;

export async function enqueueArchive(client,id){
 return (await client.query(`INSERT INTO mis_scan_archive_queue(batch_id,due_at,generation) VALUES($1,NOW()+interval '30 seconds',nextval('mis_scan_archive_generation'))
 ON CONFLICT(batch_id) DO UPDATE SET generation=EXCLUDED.generation,
 due_at=EXCLUDED.due_at,attempts=0 RETURNING generation`,[id])).rows[0].generation;
}
export function archiveWorker(pool,archive,{warn=console.warn}={}){
 let work=null,timer=null;
 async function retry(){
  if(pool.waitingCount>0)return;
  // No transaction or database connection is retained during file I/O.
  const job=(await pool.query(`WITH candidate AS (
    SELECT q.batch_id FROM mis_scan_archive_queue q
    WHERE due_at<=NOW() ORDER BY due_at LIMIT 1 FOR UPDATE SKIP LOCKED)
   UPDATE mis_scan_archive_queue q SET due_at=NOW()+interval '15 minutes',
    attempts=attempts+1,generation=nextval('mis_scan_archive_generation') FROM candidate
   WHERE q.batch_id=candidate.batch_id RETURNING q.batch_id,q.generation,q.attempts`)).rows[0];
  if(!job)return;
  const args=[job.batch_id,job.generation];
  try{
   const batch=(await pool.query('SELECT * FROM mis_scan_batches WHERE id=$1',[job.batch_id])).rows[0];
   if(batch&&!batch.expected_context?.deletedVlbBatch&&!batch.expected_context?.deletedScanEntry){
    const remaining=await pool.query("SELECT 1 FROM mis_scan_cards WHERE batch_id=$1 AND status<>'posted' AND review_note IS DISTINCT FROM $2 LIMIT 1",[job.batch_id,'Removed from batch: wrong date, site or shift']);
    // The next committed save requeues an unfinished entry.
    if(!remaining.rows.length){
     const result=await archive(batch);
     if(result?.status!=='saved')throw Error('Archive not confirmed');
    }
   }
   await pool.query('DELETE FROM mis_scan_archive_queue WHERE batch_id=$1 AND generation=$2',args);
  }catch(error){
   warn('Scan archive retry pending',job.batch_id,error.code||error.name);
   await pool.query("UPDATE mis_scan_archive_queue SET due_at=NOW()+($3::int*interval '1 second') WHERE batch_id=$1 AND generation=$2",[...args,Math.min(3600,30*2**Math.min(job.attempts,7))]);
  }
 }
 const tick=()=>work??=retry().catch(e=>warn('Scan archive queue unavailable',e.code||e.name)).finally(()=>{work=null});
 return {tick,start(){if(!timer){timer=setInterval(tick,15000);timer.unref?.()}},stop(){clearInterval(timer);timer=null;return work}};
}
