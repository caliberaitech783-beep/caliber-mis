import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {activeBookReader} from '../shared/active-log-books.mjs';
import {readVlbBatchListCounts} from '../server/rules/vlb-card-counts.mjs';
const originalSql="WITH visible_batches AS (\n  SELECT unnest($1::uuid[]) AS id\n ), vlb_counts AS (\n  SELECT e.batch_id,count(*)::int AS total\n  FROM mis_vlb_batch_entries e JOIN mis_log_books l ON l.id=e.logbook_id JOIN visible_batches b ON b.id=e.batch_id\n  WHERE l.deleted_at IS NULL AND l.book_type='vehicle' AND l.book_date>=$$2026-11-01$$ GROUP BY e.batch_id\n ), elb_counts AS (\n  SELECT e.batch_id,count(*)::int AS total\n  FROM mis_elb_batch_entries e JOIN mis_log_books l ON l.id=e.logbook_id\n  JOIN visible_batches b ON b.id=e.batch_id\n  WHERE l.deleted_at IS NULL GROUP BY e.batch_id\n )\n SELECT b.id,COALESCE(v.total,0) AS entry_count,COALESCE(e.total,0) AS elb_entry_count\n FROM visible_batches b LEFT JOIN vlb_counts v ON v.batch_id=b.id\n LEFT JOIN elb_counts e ON e.batch_id=b.id";
test('indexed counts match old query for active/deleted/archived/purged ownership, duplicates and restoration',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`CREATE TABLE mis_vlb_batches(id uuid primary key,site text,book_date date,shift text,created_at timestamptz,deleted_at timestamptz,archived_at timestamptz,purged_at timestamptz);
 CREATE TABLE mis_log_books(id bigserial primary key,book_type text,site text,book_date date,data jsonb,created_at timestamptz,deleted_at timestamptz);
 CREATE TABLE mis_vlb_batch_entries(batch_id uuid,logbook_id bigint);
 CREATE TABLE mis_elb_batch_entries(batch_id uuid,logbook_id bigint);
 CREATE TABLE mis_vlb_batch_fleet(batch_id uuid,logbook_id bigint);
 CREATE TABLE mis_dlb_batch_entries(batch_id uuid,logbook_id bigint);`);
 const ids=Array.from({length:5},()=>randomUUID());
 for(let i=0;i<ids.length;i++)await db.query("INSERT INTO mis_vlb_batches VALUES($1,'Sasti OC','2026-12-01','S1',$2,$3,$4,$5)",[ids[i],i===0?'2026-12-01':'2026-12-04',i===1?'2026-12-05':null,i===2?'2026-12-05':null,i===3?'2026-12-05':null]);
 for(let i=0;i<24;i++){
  const data={bookShiftCode:'S1',...(i%6===0?{permanentlyDeleted:true}:{}),...(i%6===1?{}:{batchId:ids[i%4]})};
  const id=(await db.query("INSERT INTO mis_log_books(book_type,site,book_date,data,created_at,deleted_at) VALUES($1,'Sasti OC',$2,$3,'2026-12-02',$4) RETURNING id",[i%2?'equipment':'vehicle',i===22?'2026-10-31':'2026-12-01',JSON.stringify(data),i===20?'2026-12-03':null])).rows[0].id;
  await db.query('INSERT INTO mis_vlb_batch_entries VALUES($1,$2)',[ids[0],id]);
  await db.query('INSERT INTO mis_elb_batch_entries VALUES($1,$2)',[ids[0],id]);
  if(i%5===0)await db.query('INSERT INTO mis_vlb_batch_entries VALUES($1,$2)',[ids[0],id]);
  if(i%7===0)await db.query('INSERT INTO mis_elb_batch_entries VALUES($1,$2)',[ids[2],id]);
 }
 const compare=async scope=>{
  const old=(await activeBookReader(db).query(originalSql,[scope])).rows;
  const actual=await readVlbBatchListCounts(db,scope);
  assert.deepEqual(new Map(actual.map(x=>[x.id,x])),new Map(old.map(x=>[x.id,x])));
 };
 await compare(ids);await compare([ids[0]]);await compare([ids[4]]);
 const orphanBatch=randomUUID();
 const orphan=(await db.query("INSERT INTO mis_log_books(book_type,site,book_date,data,created_at) VALUES('vehicle','Sasti OC','2026-12-01',$1,'2026-12-02') RETURNING id",[JSON.stringify({bookShiftCode:'S1'})])).rows[0].id;
 await db.query('INSERT INTO mis_vlb_batch_entries VALUES($1,$2)',[orphanBatch,orphan]);
 await compare([...ids,orphanBatch]);
 await db.exec('UPDATE mis_vlb_batches SET deleted_at=NULL,archived_at=NULL,purged_at=NULL');
 await compare(ids);
 await db.query('UPDATE mis_vlb_batches SET deleted_at=now() WHERE id=$1',[ids[0]]);
 await compare(ids);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM mis_log_books')).rows[0].n,25);
});
