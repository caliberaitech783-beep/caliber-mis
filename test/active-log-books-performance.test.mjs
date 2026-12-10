import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {activeLogBookFilter,activeBookReader} from '../shared/active-log-books.mjs';

export async function linkedFixture(db){
 await db.exec(`CREATE TABLE mis_vlb_batches(id text primary key,site text,book_date date,shift text,created_at timestamptz,deleted_at timestamptz,archived_at timestamptz,purged_at timestamptz);
 CREATE TABLE mis_log_books(id bigint primary key,book_type text,site text,book_date date,data jsonb,created_at timestamptz,deleted_at timestamptz);
 CREATE TABLE mis_vlb_batch_entries(batch_id text,logbook_id bigint);
 CREATE TABLE mis_vlb_batch_fleet(batch_id text,logbook_id bigint);
 CREATE TABLE mis_elb_batch_entries(batch_id text,logbook_id bigint);
 CREATE TABLE mis_dlb_batch_entries(batch_id text,logbook_id bigint);
 INSERT INTO mis_vlb_batches SELECT 'batch-'||n,'sasti ob','2026-12-01','S1','2026-12-01',CASE WHEN n=1 THEN '2026-12-03'::timestamptz END,NULL,NULL FROM generate_series(1,150) n;
 INSERT INTO mis_log_books SELECT n,'vehicle','Sasti OC','2026-12-01',jsonb_build_object('bookShiftCode','S1','batchId',CASE WHEN n%2=0 THEN 'batch-'||(1+n%150) ELSE NULL END,'trips',repeat('x',1000)),'2026-12-02',NULL FROM generate_series(1,3000) n;
 INSERT INTO mis_vlb_batch_entries SELECT 'batch-'||(1+n%150),n FROM generate_series(1,3000) n;
 CREATE INDEX ON mis_vlb_batch_entries(logbook_id);
 CREATE INDEX ON mis_vlb_batch_fleet(logbook_id);
 CREATE INDEX ON mis_elb_batch_entries(logbook_id);
 CREATE INDEX ON mis_dlb_batch_entries(logbook_id);
 ANALYZE;`);
}

test('linked card reads hash ownership sets once and never run the per-card legacy resolver',async()=>{
 const db=new PGlite();try{
  await linkedFixture(db);
  const predicate=await activeLogBookFilter(db);
  const plan=(await db.query(`EXPLAIN (ANALYZE,FORMAT JSON) SELECT count(*) FROM mis_log_books WHERE ${predicate}`)).rows[0]['QUERY PLAN'][0];
  const subplans=[];const walk=node=>{if(node['Parent Relationship']==='SubPlan')subplans.push(node);for(const child of node.Plans||[])walk(child)};walk(plan.Plan);
  assert.ok(subplans.length>0);
  assert.ok(subplans.every(node=>node['Actual Loops']<=1||node['Node Type'].includes('Index')),'ownership must hash once or use an indexed lookup');
  assert.ok(subplans.some(node=>node['Node Type']==='Limit'&&node['Actual Loops']===0),'known owners must bypass legacy site/shift sorting');
  const reader=activeBookReader(db);
  assert.equal((await reader.query('SELECT count(*)::int AS n FROM mis_log_books')).rows[0].n,2980);
  await db.exec("UPDATE mis_vlb_batches SET deleted_at=NULL WHERE id='batch-1'");
  assert.equal((await reader.query('SELECT count(*)::int AS n FROM mis_log_books')).rows[0].n,3000,'restore is visible immediately');
  // An orphaned link must not override the real legacy owner of a card.
  await db.exec("UPDATE mis_vlb_batches SET deleted_at=now() WHERE id='batch-1'; INSERT INTO mis_log_books VALUES(3001,'vehicle','Sasti OC','2026-12-01','{\"bookShiftCode\":\"S1\"}','2026-12-02',NULL); INSERT INTO mis_vlb_batch_entries VALUES('missing-batch',3001)");
  assert.equal((await reader.query('SELECT count(*)::int AS n FROM mis_log_books WHERE id=3001')).rows[0].n,0);
 }finally{await db.close()}
});

test('large ownership histories do not rescan a spilled materialization for each card',async()=>{
 const db=new PGlite();try{
  await linkedFixture(db);
  await db.exec(`INSERT INTO mis_log_books SELECT n,'vehicle','Sasti OC','2026-12-01',jsonb_build_object('bookShiftCode','S1','batchId',CASE WHEN n%2=0 THEN 'batch-'||(1+n%150) ELSE NULL END),'2026-12-02',NULL FROM generate_series(3001,20000) n;
   INSERT INTO mis_vlb_batch_entries SELECT 'batch-'||(1+n%150),n FROM generate_series(3001,20000) n;
   ANALYZE; SET work_mem='64kB';`);
  const predicate=await activeLogBookFilter(db);
  const plan=(await db.query(`EXPLAIN (ANALYZE,FORMAT JSON) SELECT count(*) FROM mis_log_books WHERE ${predicate}`)).rows[0]['QUERY PLAN'][0];
  const nodes=[];const walk=n=>{nodes.push(n);for(const child of n.Plans||[])walk(child)};walk(plan.Plan);
  assert.ok(!nodes.some(n=>n['Node Type']==='Materialize'&&n['Actual Loops']>1&&n['Actual Rows']>1000),'ownership history must not be materialized and rescanned per card');
  assert.ok(nodes.some(n=>n['Node Type'].includes('Index')&&n['Index Cond']?.includes('logbook_id')),'large ownership checks must retain their indexed alternative');
  assert.equal((await activeBookReader(db).query('SELECT count(*)::int AS n FROM mis_log_books')).rows[0].n,19867);
 }finally{await db.close()}
});
