import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {dashboardActiveBooks} from '../server/rules/dashboard-active-books.mjs';

test('replacement batches do not revive pre-deletion LMV cards; fresh cards, explicit owners and other shifts remain visible',async()=>{
 const db=new PGlite();try{
  await db.exec(`CREATE TABLE mis_vlb_batches(id TEXT,site TEXT,book_date DATE,shift TEXT,created_at TIMESTAMPTZ,deleted_at TIMESTAMPTZ,archived_at TIMESTAMPTZ,purged_at TIMESTAMPTZ);
   CREATE TABLE mis_log_books(id BIGSERIAL,book_no TEXT,book_type TEXT,site TEXT,book_date DATE,data JSONB,created_at TIMESTAMPTZ,deleted_at TIMESTAMPTZ);
   INSERT INTO mis_vlb_batches VALUES ('old','gauri pauni ob 2nd','2026-12-01','S1','2026-12-01','2026-12-03','2026-12-03','2026-12-03'),('new','gauri pauni ob 2nd','2026-12-01','S1','2026-12-04',null,null,null);`);
  const add=async(name,data,at='2026-12-02')=>db.query("INSERT INTO mis_log_books(book_no,book_type,site,book_date,data,created_at) VALUES($1,'lmv','Gauri Pauni OC (2nd)','2026-12-01',$2,$3)",[name,JSON.stringify({location:'Gauri Pauni OC (2nd)',...data}),at]);
  for(const shift of ['S1','I','A','1','Shift A','SHIFT I','1st shift']){
   // The last noncanonical spelling has no supported shift; use shiftName fallback.
   await add('old '+shift,{bookShiftCode:shift,shiftName:'Shift A'});
  }
  await add('old fallback',{bookShiftCode:'unknown',cardShift:'I'});
  await add('fresh',{bookShiftCode:'S1'},'2026-12-05');
  await add('explicit new',{bookShiftCode:'S1',batchId:'new'});
  await add('other shift',{bookShiftCode:'S2'});
  const read=async()=>{const predicate=await dashboardActiveBooks(db);return (await db.query(`SELECT book_no FROM mis_log_books WHERE ${predicate} ORDER BY book_no`)).rows.map(r=>r.book_no)};
  assert.deepEqual(await read(),['explicit new','fresh','other shift']);
  await db.query("UPDATE mis_vlb_batches SET deleted_at='2026-12-06',archived_at='2026-12-06' WHERE id='new'");
  assert.deepEqual(await read(),['other shift'],'deleting the replacement excludes its fresh and explicit cards too');
  await db.query("UPDATE mis_vlb_batches SET deleted_at=null,archived_at=null,purged_at=null WHERE id='old'");
  assert.ok((await read()).includes('old Shift A'),'restoring the original makes its older LMV cards visible');
 }finally{await db.close()}
});
