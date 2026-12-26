// Meter history and automatic save checks ask for a machine across dates.
const name='mis_log_books_live_asset_day_idx',lock=709224192;
export const assetIndexSql='CREATE INDEX CONCURRENTLY IF NOT EXISTS '+name+' ON mis_log_books(asset_id,book_date,id) WHERE deleted_at IS NULL';
let state='pending';
export const assetIndexState=()=>state;
export async function ensureAssetIndex(pool){
 const client=await pool.connect();
 let locked=false,discard=false;
 try{
  const inspect=async()=>(await client.query("SELECT indisvalid AS valid FROM pg_index WHERE indexrelid=to_regclass($1) AND indrelid=to_regclass('mis_log_books')",[name])).rows[0];
  if((await inspect())?.valid)return state='valid';
  locked=(await client.query('SELECT pg_try_advisory_lock($1) AS locked',[lock])).rows[0].locked;
  if(!locked)return state='busy';
  const existing=await inspect();
  if(existing?.valid)return state='valid';
  state='building';
  if(existing)await client.query('DROP INDEX CONCURRENTLY IF EXISTS '+name);
  await client.query(assetIndexSql);
  if(!(await inspect())?.valid)throw Error('Invalid log book asset index');
  return state='valid';
 }catch(error){state='failed';throw error;}
 finally{
  if(locked)await client.query('SELECT pg_advisory_unlock($1)',[lock]).catch(()=>{discard=true;});
  client.release(discard);
 }
}
