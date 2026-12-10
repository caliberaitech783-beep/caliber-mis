import test from 'node:test';
import assert from 'node:assert/strict';
import {operationalScanSql} from '../shared/operational-start.mjs';
import {PGlite} from '@electric-sql/pglite';
import {activeBookReader,operationalBookSql} from '../shared/active-log-books.mjs';

test('operational readers exclude deleted ownership for manual and scanned cards of every kind, without deleting recovery data',async()=>{
 const db=new PGlite();try{
  await db.exec(`CREATE TABLE mis_vlb_batches(id text primary key,site text,book_date date,shift text,created_at timestamptz,deleted_at timestamptz,archived_at timestamptz,purged_at timestamptz);
   CREATE TABLE mis_log_books(id bigserial primary key,book_no text,book_type text,site text,book_date date,data jsonb,created_at timestamptz,deleted_at timestamptz);
   CREATE TABLE mis_vlb_batch_entries(batch_id text,logbook_id bigint);
   CREATE TABLE mis_vlb_batch_fleet(batch_id text,logbook_id bigint);
   CREATE TABLE mis_elb_batch_entries(batch_id text,logbook_id bigint);
   CREATE TABLE mis_dlb_batch_entries(batch_id text,logbook_id bigint);
   INSERT INTO mis_vlb_batches VALUES ('old','sasti ob','2026-12-01','S1','2026-12-01','2026-12-03',null,null),('new','sasti ob','2026-12-01','S1','2026-12-04',null,null,null);`);
  const reader=activeBookReader(db),kinds=['vehicle','equipment','lmv','dlb'];
  const add=async(kind,name,data,at='2026-12-02')=>(await db.query("INSERT INTO mis_log_books(book_no,book_type,site,book_date,data,created_at) VALUES($1,$2,'Sasti OC','2026-12-01',$3,$4) RETURNING id",[name,kind,JSON.stringify({bookShiftCode:'S1',...data}),at])).rows[0].id;
  for(const kind of kinds){
   await add(kind,'legacy deleted',{});
   await add(kind,'exact deleted',{batchId:'old',scanCardId:'scan-'+kind});
   await add(kind,'exact active',{batchId:'new'});
   await add(kind,'fresh active',{},'2026-12-05');
  }
  for(const [kind,table] of [['vehicle','mis_vlb_batch_entries'],['equipment','mis_vlb_batch_fleet'],['equipment','mis_elb_batch_entries'],['dlb','mis_dlb_batch_entries']]){
   const id=await add(kind,'linked deleted',{bookShiftCode:'S2'});await db.query(`INSERT INTO ${table} VALUES('old',$1)`,[id]);
  }
  await db.exec(`CREATE TABLE mis_scan_batches(id text primary key,expected_context jsonb);
   CREATE TABLE mis_scan_cards(id bigint,batch_id text,logbook_id bigint,draft jsonb,created_at timestamptz);
   INSERT INTO mis_scan_batches VALUES ('upload','{"bookDate":"2026-12-01"}'),('deleted-upload','{"bookDate":"2026-12-01","deletedVlbBatch":true}');
   INSERT INTO mis_scan_cards SELECT id,'upload',id,'{}'::jsonb,now() FROM mis_log_books;
   INSERT INTO mis_scan_cards VALUES (99,'deleted-upload',null,'{}',now());`);
  assert.equal((await reader.query(`SELECT count(*)::int AS n FROM mis_scan_cards c WHERE ${operationalScanSql('c')}`)).rows[0].n,8,'scan views count only active saved cards and uploads');
  const read=()=>reader.query('SELECT book_type,count(*)::int AS n FROM mis_log_books l GROUP BY book_type ORDER BY book_type');
  assert.deepEqual((await read()).rows.map(r=>r.n),[2,2,2,2]);
  assert.equal((await reader.query('SELECT count(*)::int AS n FROM mis_log_books')).rows[0].n,8);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM mis_log_books')).rows[0].n,20,'recovery connection sees retained rows');
  const join=await reader.query("SELECT b.id,count(l.id)::int AS n FROM mis_vlb_batches b LEFT JOIN mis_log_books l ON l.data->>'batchId'=b.id GROUP BY b.id ORDER BY b.id");
  assert.deepEqual(join.rows,[{id:'new',n:4},{id:'old',n:0}]);
  await reader.query('BEGIN');
  assert.equal((await reader.query('SELECT l.id FROM mis_log_books l FOR UPDATE OF l')).rows.length,8,'active record locks still work');
  await reader.query('ROLLBACK');
  await db.query("UPDATE mis_vlb_batches SET deleted_at=null WHERE id='old'");
  assert.equal((await reader.query('SELECT count(*)::int AS n FROM mis_log_books')).rows[0].n,20,'restore takes effect without restarting');
  await db.query("UPDATE mis_vlb_batches SET deleted_at=now(),purged_at=now() WHERE id='old'");
  assert.equal((await reader.query('SELECT count(*)::int AS n FROM mis_log_books')).rows[0].n,8);
  await db.query("UPDATE mis_vlb_batches SET deleted_at=now() WHERE id='new'");
  assert.equal((await reader.query('SELECT count(*)::int AS n FROM mis_log_books')).rows[0].n,0);
 }finally{await db.close()}
});

test('SQL adapter preserves mutations, comments and literals, and filters nested reads and aliases',async()=>{
 const predicate='mis_log_books.deleted_at IS NULL';
 for(const sql of ["UPDATE mis_log_books SET data='{}' RETURNING *",'DELETE FROM mis_log_books RETURNING *','WITH removed AS (DELETE FROM mis_log_books RETURNING *) SELECT * FROM removed',"SELECT 'FROM mis_log_books' AS note -- FROM mis_log_books\n",'CREATE TABLE copy AS SELECT * FROM mis_log_books'])assert.equal(operationalBookSql(sql,predicate),sql);
 assert.match(operationalBookSql('SELECT * FROM mis_log_books WHERE id IN (SELECT id FROM mis_log_books l)',predicate),/AS mis_log_books WHERE/);
 assert.equal((operationalBookSql('SELECT * FROM mis_log_books WHERE id IN (SELECT id FROM mis_log_books l)',predicate).match(/SELECT mis_log_books\.\* FROM mis_log_books WHERE mis_log_books.deleted_at IS NULL/g)||[]).length,2);
 const calls=[],db={query:async(...args)=>{calls.push(args);return {rows:[]}}};
 await activeBookReader(db).query('DELETE FROM mis_log_books WHERE id=$1',[1]);
 assert.deepEqual(calls,[['DELETE FROM mis_log_books WHERE id=$1',[1]]],'writes gain no capability probe');
});
