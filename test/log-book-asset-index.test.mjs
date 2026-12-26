import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {ensureAssetIndex,assetIndexSql} from '../server/services/log-book-asset-index.mjs';

test('vehicle history uses the live asset index and gives the same rows on repeated startup',async t=>{
 const db=new PGlite();
 t.after(()=>db.close());
 await db.exec(`CREATE TABLE mis_log_books(id bigint,asset_id bigint,book_date date,deleted_at timestamptz);
 INSERT INTO mis_log_books SELECT i,i%1000,DATE '2026-11-01'+(i/1000),CASE WHEN i%7=0 THEN now() END FROM generate_series(1,50000) i;
 ANALYZE mis_log_books`);
 let builds=0,releases=0;
 const pool={connect:async()=>({release(){releases++},query(sql,args){
  if(sql===assetIndexSql){
   builds++;
   assert.match(sql,/CREATE INDEX CONCURRENTLY/);
   sql=sql.replace('CONCURRENTLY','');
  }
  return db.query(sql,args);
 }})};
 const sql="SELECT id FROM mis_log_books WHERE asset_id=42 AND deleted_at IS NULL AND book_date<'2026-12-01' ORDER BY id";
 const expected=(await db.query(sql)).rows;
 assert.equal(await ensureAssetIndex(pool),'valid');
 assert.equal(await ensureAssetIndex(pool),'valid');
 assert.equal(builds,1);
 assert.equal(releases,2);
 assert.deepEqual((await db.query(sql)).rows,expected);
 assert.match(JSON.stringify((await db.query('EXPLAIN '+sql)).rows),/mis_log_books_live_asset_day_idx/);
});
