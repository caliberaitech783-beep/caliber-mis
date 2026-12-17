import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {activeBookReader,fewCardsReader,activeLogBookFilter} from '../shared/active-log-books.mjs';
import {createSaveTimer} from '../server/services/auto-save-steps.mjs';

// 17 Dec 2026: half of a slow card auto-save was its check step, whose questions about one machine, driver or card number
// each read every batch entry ever saved. fewCardsReader asks the link tables about the found cards alone. It must show
// exactly the cards activeBookReader shows.
const KINDS=['vehicle','equipment','lmv','dlb'];
const LINKS=['mis_vlb_batch_entries','mis_vlb_batch_fleet','mis_elb_batch_entries','mis_dlb_batch_entries'];
async function database(){
 const db=new PGlite();
 await db.exec(`CREATE TABLE mis_vlb_batches(id text primary key,site text,book_date date,shift text,created_at timestamptz,deleted_at timestamptz,archived_at timestamptz,purged_at timestamptz);
  CREATE TABLE mis_log_books(id bigserial primary key,book_no text,book_type text,site text,book_date date,asset_id bigint,data jsonb,created_at timestamptz,deleted_at timestamptz);
  ${LINKS.map(t=>`CREATE TABLE ${t}(batch_id text,logbook_id bigint);CREATE INDEX ON ${t}(logbook_id);`).join('')}`);
 const states=['active','deleted_at','archived_at','purged_at'];
 for(const date of ['2026-12-01','2026-12-02'])for(const shift of ['S1','S3'])for(const state of date==='2026-12-02'?['active']:states)for(const at of ['2026-12-01','2026-12-04'])
  await db.query(`INSERT INTO mis_vlb_batches(id,site,book_date,shift,created_at${state==='active'?'':','+state}) VALUES($1,'sasti ob',$2,$3,$4${state==='active'?'':",'2026-12-05'"})`,[[date,shift,state,at].join('|'),date,shift,at]);
 await db.exec(`INSERT INTO mis_vlb_batches(id,site,book_date,shift,created_at,deleted_at) VALUES('gone-jayant','jayant ob','2026-12-01','S2','2026-12-01','2026-12-05')`);
 const batches=[null,'unknown-batch',...(await db.query('SELECT id FROM mis_vlb_batches ORDER BY id')).rows.map(r=>r.id)];
 let n=0;
 for(const kind of KINDS)for(const date of ['2026-12-01','2026-12-02'])for(const owner of batches)for(const link of batches){
  n++;const shift=['S1','S2','S3','D','N'][n%5],site=n%4?'Sasti OC':'Jayant OC';
  const id=(await db.query(`INSERT INTO mis_log_books(book_no,book_type,site,book_date,asset_id,data,created_at,deleted_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
   ['B'+n,kind,site,date,n%40,JSON.stringify({bookShiftCode:shift,location:site,...(owner?{batchId:owner}:{}),...(n%37===0?{permanentlyDeleted:true}:{})}),n%2?'2026-12-02':'2026-12-06',n%41===0?'2026-12-07':null])).rows[0].id;
  if(link)await db.query(`INSERT INTO ${LINKS[n%LINKS.length]} VALUES($1,$2)`,[link,id]);
 }
 await db.exec('ANALYZE');return {db,total:n};
}

test('the few-cards reader shows exactly the cards of the normal reader, also after a batch is deleted or restored',async()=>{
 const {db,total}=await database();try{
  const read=async reader=>(await reader.query('SELECT l.book_no FROM mis_log_books l ORDER BY l.id')).rows.map(r=>r.book_no);
  const same=async()=>{const [all,few]=[await read(activeBookReader(db)),await read(fewCardsReader(db))];assert.deepEqual(few,all);return all.length;};
  const before=await same();assert.ok(before>0&&before<total,`${before} of ${total} cards are active`);
  await db.exec("UPDATE mis_vlb_batches SET deleted_at=NULL,archived_at=NULL,purged_at=NULL");
  assert.ok(await same()>before,'restored batches bring their cards back at once');
  await db.exec("UPDATE mis_vlb_batches SET deleted_at=now() WHERE book_date='2026-12-02'");
  await same();
  for(let asset=0;asset<40;asset++){const sql='SELECT id,data FROM mis_log_books WHERE asset_id=$1 AND book_date=$2 ORDER BY id',args=[asset,'2026-12-02'];
   assert.deepEqual((await fewCardsReader(db).query(sql,args)).rows,(await activeBookReader(db).query(sql,args)).rows);}
 }finally{await db.close()}
});

test('the few-cards reader also agrees where link tables are missing, and leaves writes and other reads alone',async()=>{
 const db=new PGlite();try{
  await db.exec(`CREATE TABLE mis_log_books(id bigint primary key,book_type text,site text,book_date date,data jsonb,created_at timestamptz,deleted_at timestamptz);
   INSERT INTO mis_log_books VALUES(1,'vehicle','Sasti OC','2026-12-01','{}',now(),NULL),(2,'vehicle','Sasti OC','2026-12-01','{}',now(),now()),(3,'vehicle','Sasti OC','2026-12-01','{"batchId":"old"}',now(),NULL)`);
  const ids=async()=>(await fewCardsReader(db).query('SELECT id::int AS id FROM mis_log_books ORDER BY id')).rows.map(r=>r.id);
  assert.deepEqual(await ids(),[1,3]);
  await db.exec("CREATE TABLE mis_vlb_batches(id text primary key,deleted_at timestamptz);INSERT INTO mis_vlb_batches VALUES('old',now())");
  assert.deepEqual(await ids(),[1]);
 }finally{await db.close()}
 const calls=[],fake={query:async(...args)=>{calls.push(args);return {rows:[]}}};
 await fewCardsReader(fake).query('UPDATE mis_log_books SET site=$1',['x']);await fewCardsReader(fake).query('SELECT 1 FROM mis_scan_cards',[]);
 assert.deepEqual(calls.map(c=>c[0]),['UPDATE mis_log_books SET site=$1','SELECT 1 FROM mis_scan_cards']);
 const wrapped=activeBookReader(fake);assert.equal(fewCardsReader(wrapped),wrapped,'a reader that already filters is not filtered twice');
});

test('one machine\'s cards are found without reading the batch entry tables',async()=>{
 const {db}=await database();try{
  await db.exec(`INSERT INTO mis_vlb_batch_entries SELECT '2026-12-02|S1|active|2026-12-01',100000+n FROM generate_series(1,30000) n;ANALYZE`);
  const scans=async few=>{const plan=(await db.query(`EXPLAIN (ANALYZE,FORMAT JSON) SELECT mis_log_books.id FROM mis_log_books WHERE asset_id=7 AND book_date='2026-12-02' AND ${await activeLogBookFilter(db,{fewCards:few})}`)).rows[0]['QUERY PLAN'][0].Plan;
   const out=[];const walk=n=>{if(n['Node Type']==='Seq Scan'&&n['Relation Name']==='mis_vlb_batch_entries'&&n['Actual Loops']>0)out.push(n);for(const c of n.Plans||[])walk(c)};walk(plan);return out.length;};
  assert.ok(await scans(false)>0,'the normal filter reads the whole table once');
  assert.equal(await scans(true),0);
 }finally{await db.close()}
});

test('the check step of a card auto-save is timed part by part',()=>{
 const route=fs.readFileSync(new URL('../server/routes/bulk-card-scanning.mjs',import.meta.url),'utf8'),book=fs.readFileSync(new URL('../server/routes/log-book.mjs',import.meta.url),'utf8');
 assert.match(route,/transactional:true,lap:timer\.lap\}\);timer\.lap\('check'\)/);
 for(const step of ['card','rules','image','sameCard'])assert.ok(route.includes(`lap('check.${step}')`),step);
 for(const step of ['trips','masters','oneSite','times','meters','openTrip','overlap'])assert.ok(book.includes(`lap('check.${step}')`),step);
 let clock=0;const logged=[],timer=createSaveTimer(()=>clock,line=>logged.push(JSON.parse(line)));
 clock=2000;timer.lap('check.oneSite');clock=3000;timer.lap('check.meters');clock=3100;timer.lap('check');timer.done('saved');
 assert.deepEqual(logged[0].steps,{'check.oneSite':2000,'check.meters':1000,check:100});
});
