// The index that lets a card save read only its own vehicle's cards (owner, 14 Dec 2026: card saving slows down when
// all sites work together).
// Before it, mis_log_books had no index that starts with the vehicle. The checks of a save that ask for "this vehicle's
// cards" (meter neighbours over 15 days, previous readings over 45 days, the opening meters, the shift's combined
// meters, one card per vehicle and shift) were answered from (book_type, book_date): every card of those days, of every
// site, was read and the site wall (mis_security.site_allowed) was asked for each of them before the vehicle was
// compared. A save therefore cost more the more cards the whole company had saved, whatever its own site had done.
// asset_id = ... and the date comparisons are leakproof, so the planner searches this index with the row policy in
// place (the same reasoning as card_number_key in scan-duplicates.mjs); a cast on the column (asset_id::text) is not,
// which is why vlb-duplicate-card.mjs compares the number.
// CONCURRENTLY keeps log book saves running while the index is built; a build that stopped half way leaves an invalid
// index, which is dropped and built again. Both Pulse-II slots and every instance start this, so only the one that
// holds VEHICLE_DATE_INDEX_LOCK builds, and an index another server is still building is never dropped.
// Nothing waits for it: the same statements run with or without the index and give the same rows; /api/health shows
// the outcome.
export const VEHICLE_DATE_INDEX='mis_log_books_asset_date';
const VEHICLE_DATE_INDEX_LOCK=709224191;
const INDEX_STATE_SQL='SELECT i.indisvalid AS valid FROM pg_class c JOIN pg_index i ON i.indexrelid=c.oid WHERE c.relname=$1';
// A vehicle's cards around a date, as the meter neighbour question asks for them.
export const VEHICLE_DATE_INDEX_PROBE=`SELECT id FROM mis_log_books WHERE book_type='vehicle' AND deleted_at IS NULL AND asset_id=$1 AND book_date BETWEEN ($2::date-7) AND ($2::date+7)`;
const indexState={state:'not-started'};
export const vehicleDateIndexState=()=>({...indexState});

/** Builds the index when it is missing or invalid. Answers true when it built it, false when it was already valid, and
 * 'busy' when another server is building it. */
export async function ensureVehicleDateIndex(pool,{log=console,now=()=>Date.now()}={}){
 const client=typeof pool.connect==='function'?await pool.connect():pool;
 let locked=false;
 const mark=(state,extra={})=>Object.assign(indexState,{state,...extra,checkedAt:new Date(now()).toISOString()});
 try{
  const state=async()=>(await client.query(INDEX_STATE_SQL,[VEHICLE_DATE_INDEX])).rows[0];
  let existing=await state(),built=false;
  if(!existing?.valid){
   locked=(await client.query('SELECT pg_try_advisory_lock($1) AS locked',[VEHICLE_DATE_INDEX_LOCK])).rows[0].locked;
   if(!locked){mark('building-elsewhere');return 'busy';}
   existing=await state();
  }
  if(!existing?.valid){
   let buildingElsewhere=false;
   try{buildingElsewhere=Boolean((await client.query('SELECT 1 FROM pg_stat_progress_create_index p JOIN pg_class c ON c.oid=p.index_relid WHERE c.relname=$1',[VEHICLE_DATE_INDEX])).rows.length);}catch{buildingElsewhere=false;}
   if(buildingElsewhere){mark('building-elsewhere');return 'busy';}
   const started=now();
   mark('building',{startedAt:new Date(started).toISOString()});
   if(existing)await client.query(`DROP INDEX CONCURRENTLY IF EXISTS ${VEHICLE_DATE_INDEX}`);
   await client.query(`CREATE INDEX CONCURRENTLY IF NOT EXISTS ${VEHICLE_DATE_INDEX} ON mis_log_books (asset_id,book_date DESC,id DESC)`);
   await client.query('ANALYZE mis_log_books');
   indexState.buildMs=now()-started;
   log.log?.(`Log book vehicle index built in ${indexState.buildMs} ms.`);
   built=true;
  }
  // Whether the planner searches the index by vehicle (no rows are read). The table's row policy applies to this
  // question as to every other one.
  const plan=(await client.query('EXPLAIN '+VEHICLE_DATE_INDEX_PROBE,['0',new Date(now()).toISOString().slice(0,10)])).rows.map(row=>Object.values(row)[0]).join('\n');
  delete indexState.error;
  mark('valid',{usedByPlanner:plan.includes(VEHICLE_DATE_INDEX)});
  return built;
 }catch(error){
  mark('failed',{error:String(error?.message||error).slice(0,200)});
  throw error;
 }finally{
  if(locked)await client.query('SELECT pg_advisory_unlock($1)',[VEHICLE_DATE_INDEX_LOCK]).catch(()=>{});
  if(client!==pool)client.release?.();
 }
}
