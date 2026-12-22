// An index to find one vehicle's saved log books (22 Dec 2026, Speed report: card auto-save).
//
// A card save asks several times for the cards of its own vehicle: the shift's combined meters, the earlier and later
// meter readings, the previous card's closing, one card a shift. No index of mis_log_books led on the vehicle, so each
// question read every card of its date or dates and threw away the other vehicles'. asset_id and book_date are plain
// columns compared with leakproof operators, so PostgreSQL may search this index under the table's row security
// (unlike a condition on the card's JSON, see log-book-people.mjs). It changes no answer, only what is read to find it.
export const ASSET_INDEX='mis_log_books_asset_date';
const ASSET_INDEX_LOCK=709224192;
const INDEX_STATE_SQL='SELECT i.indisvalid AS valid FROM pg_class c JOIN pg_index i ON i.indexrelid=c.oid WHERE c.relname=$1';

/**
 * Builds the index once, without stopping card saves (CONCURRENTLY). Run by the app server at start; only the server
 * holding the lock builds. Answers 'busy' when another server is at it, true when it built, false when it was there.
 * A build that stopped half way leaves an invalid index, which is dropped and built again.
 */
export async function ensureLogBookAssetIndex(pool,{log=console}={}){
 const client=typeof pool.connect==='function'?await pool.connect():pool;
 let locked=false;
 try{
  const index=async()=>(await client.query(INDEX_STATE_SQL,[ASSET_INDEX])).rows[0];
  if((await index())?.valid)return false;
  locked=(await client.query('SELECT pg_try_advisory_lock($1) AS locked',[ASSET_INDEX_LOCK])).rows[0].locked;
  if(!locked)return 'busy';
  const existing=await index();
  if(existing?.valid)return false;
  const started=Date.now();
  if(existing)await client.query(`DROP INDEX CONCURRENTLY IF EXISTS ${ASSET_INDEX}`);
  await client.query(`CREATE INDEX CONCURRENTLY IF NOT EXISTS ${ASSET_INDEX} ON mis_log_books (asset_id,book_date) WHERE deleted_at IS NULL`);
  log.log?.(`Log book vehicle index built in ${Date.now()-started} ms.`);
  return true;
 }finally{
  if(locked)await client.query('SELECT pg_advisory_unlock($1)',[ASSET_INDEX_LOCK]).catch(()=>{});
  if(client!==pool)client.release?.();
 }
}
