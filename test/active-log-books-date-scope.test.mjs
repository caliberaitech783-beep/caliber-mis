import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {activeBookReader} from '../shared/active-log-books.mjs';

test('dates without deleted scopes still enforce exact deleted owners, links and tombstones for all four kinds',async()=>{
 const db=new PGlite();try{
  await db.exec(`CREATE TABLE mis_log_books(id bigserial primary key,book_no text,book_type text,book_date date,site text,data jsonb,created_at timestamptz,deleted_at timestamptz);
   CREATE TABLE mis_vlb_batches(id text primary key,site text,book_date date,shift text,created_at timestamptz,deleted_at timestamptz,archived_at timestamptz,purged_at timestamptz);
   CREATE TABLE mis_vlb_batch_entries(batch_id text,logbook_id bigint);
   INSERT INTO mis_vlb_batches VALUES ('active','sasti ob','2026-11-30','S1','2026-11-01',null,null,null),('deleted','sasti ob','2026-12-01','S1','2026-12-01','2026-12-03',null,null);`);
  const add=async(kind,name,date,data={},site='Sasti OC')=>(await db.query("INSERT INTO mis_log_books(book_no,book_type,book_date,site,data,created_at) VALUES($1,$2,$3,$4,$5,'2026-12-02') RETURNING id",[kind+'/'+name,kind,date,site,JSON.stringify({bookShiftCode:'S1',...data})])).rows[0].id;
  const expected=[];
  for(const kind of ['vehicle','equipment','lmv','dlb']){
   for(const [name,date,data,site] of [['valid','2026-11-30',{},'Sasti OC'],['other-site','2026-12-01',{},'Jayant OC'],['other-shift','2026-12-01',{bookShiftCode:'S2'},'Sasti OC']]){await add(kind,name,date,data,site);expected.push(kind+'/'+name);}
   await add(kind,'exact-deleted','2026-11-30',{batchId:'deleted'});
   await add(kind,'purged-card','2026-11-30',{permanentlyDeleted:true});
  }
  const linked=await add('vehicle','linked-deleted','2026-11-30');await db.query("INSERT INTO mis_vlb_batch_entries VALUES('deleted',$1)",[linked]);
  const reader=activeBookReader(db),read=async()=> (await reader.query('SELECT book_no FROM mis_log_books ORDER BY book_no')).rows.map(r=>r.book_no);
  assert.deepEqual(await read(),expected.sort());
  await db.query("UPDATE mis_vlb_batches SET deleted_at=null WHERE id='deleted'");
  assert.equal((await read()).length,17,'restoration adds exact and linked cards but never tombstones');
  assert.equal((await db.query('SELECT count(*)::int AS n FROM mis_log_books')).rows[0].n,21,'retained data is unchanged');
 }finally{await db.close()}
});
