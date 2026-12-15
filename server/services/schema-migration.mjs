import {createHash} from 'node:crypto';

// Staging and production share a database. A slot restart must not replay DDL
// against live reads when its schema is already installed by the other slot.
// Each module has its own key; sharing one fingerprint would make modules
// invalidate one another and replay their DDL on every restart.
export async function applySchemaMigration(pool,sql,repairs=[],{key='schema_fingerprint',force=false}={}) {
  const statements=Array.isArray(sql)?sql:[sql];
  const fingerprint=createHash('sha256').update([...statements,...repairs.map(fn=>fn.toString())].join('\n').replace(/\r\n/g,'\n')).digest('hex');
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout='2s'");
    await client.query('SELECT pg_advisory_xact_lock(783,1)');
    const exists=(await client.query("SELECT to_regclass('app_metadata') AS name")).rows[0]?.name;
    const installed=exists?(await client.query('SELECT value FROM app_metadata WHERE key=$1',[key])).rows[0]?.value:null;
    if(!force&&installed===fingerprint){await client.query('COMMIT');return {skipped:true,fingerprint};}
    if(!exists&&key!=='schema_fingerprint')await client.query('CREATE TABLE IF NOT EXISTS app_metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())');
    for(const statement of statements)await client.query(statement);
    for(const repair of repairs)await repair(client);
    await client.query(`INSERT INTO app_metadata(key,value,updated_at) VALUES ($1,$2,NOW())
      ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=NOW()`,[key,fingerprint]);
    await client.query('COMMIT');
    return {skipped:false,fingerprint};
  } catch(error) {await client.query('ROLLBACK').catch(()=>{});throw error;}
  finally {client.release();}
}
