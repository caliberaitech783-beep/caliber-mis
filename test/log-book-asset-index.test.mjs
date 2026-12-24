import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {LOG_BOOK_SCHEMA} from '../server/routes/log-book.mjs';
import {ensureLogBookAssetIndex,ASSET_INDEX} from '../server/services/log-book-asset-index.mjs';
import {METER_NEIGHBOUR_SQL} from '../server/rules/vlb-meter-continuity.mjs';
import {PREVIOUS_READINGS_SQL} from '../shared/previous-readings.mjs';

const quiet={log:{log(){}}};
const SHIFT_METERS_SQL=`SELECT id,book_no,site,data FROM mis_log_books
 WHERE book_type=$1 AND book_date=$2 AND asset_id=$3 AND deleted_at IS NULL AND ($4::bigint IS NULL OR id<>$4::bigint)`;
const QUESTIONS=[
 ['the shift meters of one vehicle',SHIFT_METERS_SQL,['vehicle','2026-12-14',7,null]],
 ['the meter neighbours',METER_NEIGHBOUR_SQL,[7,'2026-12-14',null]],
 ['the previous reading',PREVIOUS_READINGS_SQL,['vehicle',7,'2026-12-14',null]],
];

test('a save finds one vehicle\'s cards through the index, under row security, with the same cards as before',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE master_records(id BIGINT PRIMARY KEY,master_name TEXT,record_data JSONB);'+LOG_BOOK_SCHEMA);
 await db.exec('CREATE TABLE IF NOT EXISTS mis_vlb_batches(id UUID PRIMARY KEY,deleted_at TIMESTAMPTZ)');
 // 20 days of 100 vehicles.
 await db.query(`INSERT INTO mis_log_books(book_no,book_type,book_date,site,asset_id,data,request_key,created_by,deleted_at)
  SELECT 'B-'||d||'-'||v,'vehicle',DATE '2026-12-01'+d,'Sasti OC',v,'{"trips":[]}'::jsonb,gen_random_uuid(),'test',CASE WHEN v=7 AND d=12 THEN NOW() END
  FROM generate_series(0,19) d, generate_series(1,100) v`);
 // The live table has FORCEd row security; a policy that is not leakproof, asked by a role it applies to.
 await db.exec(`ALTER TABLE mis_log_books ENABLE ROW LEVEL SECURITY;ALTER TABLE mis_log_books FORCE ROW LEVEL SECURITY;
  CREATE POLICY site_wall ON mis_log_books USING (lower(site)=lower(current_setting('app.site',true)));
  CREATE ROLE app_user;GRANT SELECT ON mis_log_books,mis_vlb_batches TO app_user;ANALYZE mis_log_books;`);
 const asUser=async work=>{await db.exec(`SET ROLE app_user;SELECT set_config('app.site','Sasti OC',false)`);try{return await work();}finally{await db.exec('RESET ROLE');}};
 const answers=()=>asUser(async()=>{const out=[];for(const [,sql,args] of QUESTIONS)out.push((await db.query(sql,args)).rows.map(row=>String(row.id)).sort());return out;});
 const plan=(sql,args)=>asUser(async()=>(await db.query('EXPLAIN '+sql,args)).rows.map(row=>row['QUERY PLAN']).join('\n'));

 const before=await answers();
 assert.ok(before.every(ids=>ids.length>0));
 assert.equal(await ensureLogBookAssetIndex(db,quiet),true);
 await db.exec('ANALYZE mis_log_books');
 assert.deepEqual(await answers(),before,'the index changes no answer');
 for(const [name,sql,args] of QUESTIONS){
  const text=await plan(sql,args);
  assert.match(text,new RegExp(ASSET_INDEX),name+' uses the index:\n'+text);
  assert.match(text,/Index Cond:.*asset_id/,name+' searches by the vehicle:\n'+text);
 }
});

test('the index is built once, rebuilt when a build was left invalid, and left to the server that holds the lock',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE master_records(id BIGINT PRIMARY KEY,master_name TEXT,record_data JSONB);'+LOG_BOOK_SCHEMA);
 assert.equal(await ensureLogBookAssetIndex(db,quiet),true);
 assert.equal(await ensureLogBookAssetIndex(db,quiet),false);
 await db.query('UPDATE pg_index SET indisvalid=false WHERE indexrelid=$1::regclass',[ASSET_INDEX]);
 assert.equal(await ensureLogBookAssetIndex(db,quiet),true);
 assert.equal((await db.query('SELECT indisvalid AS valid FROM pg_index WHERE indexrelid=$1::regclass',[ASSET_INDEX])).rows[0].valid,true);
 const busy={query:(sql,args)=>sql.includes('pg_try_advisory_lock')?{rows:[{locked:false}]}:sql.includes('indisvalid')?{rows:[]}:assert.fail('nothing else is run: '+randomUUID()+sql)};
 assert.equal(await ensureLogBookAssetIndex(busy,quiet),'busy');
});
