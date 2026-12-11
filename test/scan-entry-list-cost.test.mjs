// The scan entry list (GET /api/scan-batches) holds two rules:
//  1. Same list: a site login gets exactly the entries, in the order and with the counts, that it got when the
//     server first worked out every entry the login may see from the whole card table.
//  2. Speed limit: the list reads cards only for the entries of its page. A change that makes it read the whole
//     card table again fails here before it can be released, because that read grows with every day of scanning.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {registerBulkCardScanning} from '../server/routes/bulk-card-scanning.mjs';
import {LOG_BOOK_SCHEMA} from '../server/routes/log-book.mjs';
import {allowedScanBatches} from '../shared/log-book-access.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';

// The most statements one page of the list may send, and the most entries one card read may cover.
const LIST_QUERY_LIMIT=14,ENTRIES_PER_CARD_READ=150;

test('the entry list shows a site login the same entries and reads cards for its page only',{timeout:240000},async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE master_records(id BIGINT PRIMARY KEY,master_name TEXT,record_data JSONB);');
 await db.exec(LOG_BOOK_SCHEMA);
 let seen=[];
 const query=(q,a)=>{seen.push([q,a]);return !a&&q.includes(';')?db.exec(q):db.query(q,a);};
 const pool={query,connect:async()=>({query,release(){}})};
 let scope={sites:null};
 const app=express();app.use(express.json());
 const requireSession=(req,res,next)=>{req.session={login:'site-user'};next()},requireAdministrator=(req,res,next)=>next();
 const service=registerBulkCardScanning(app,{pool,requireSession,requireAdministrator,getSiteScope:async()=>scope,ocr:{recognize:async()=>({text:'',confidence:0}),close(){}},localDrafts:true});
 await service.start();await service.stop();
 app.use((e,req,res,next)=>res.status(e.status||500).json({error:e.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.on('listening',r));t.after(()=>{server.closeAllConnections();server.close()});
 const base='http://127.0.0.1:'+server.address().port;

 // 900 entries over four sites and four months, 6 cards each. Every 12th is the login's own entry.
 const SITES=['Sasti OC','Majri OC','Gauri Pauni','Dudhichua East'];
 await db.query(`INSERT INTO mis_scan_batches(id,kind,name,created_by,created_at,expected_context)
  SELECT gen_random_uuid(),CASE WHEN g%3=0 THEN 'equipment' ELSE 'vehicle' END,'Entry '||g,CASE WHEN g%12=0 THEN 'site-user' ELSE 'user'||(g%7) END,
   TIMESTAMPTZ '2026-10-28 06:00+05:30'+(g*interval '3 hours'),
   jsonb_build_object('bookDate',to_char(DATE '2026-10-28'+(g/8),'YYYY-MM-DD'),'cardShift','I')
    ||CASE WHEN g%10=0 THEN '{}'::jsonb ELSE jsonb_build_object('location',($1::text[])[1+g%4]) END
    ||CASE WHEN g%17=0 THEN '{"logBookKind":"lmv"}'::jsonb ELSE '{}'::jsonb END
    ||CASE WHEN g%41=0 THEN '{"deletedScanEntry":true}'::jsonb ELSE '{}'::jsonb END
  FROM generate_series(1,900) g`,[SITES]);
 await db.query(`INSERT INTO mis_scan_cards(id,batch_id,ordinal,filename,image,image_hash,raw_fields,draft,status,review_note,duplicate_of)
  SELECT gen_random_uuid(),b.id,n,'scan'||n||'.jpg',NULL,md5(b.id::text||n),
   CASE WHEN (g+n)%29=0 THEN '{"manualDeletion":{"by":"x"}}'::jsonb ELSE '{}'::jsonb END,
   jsonb_build_object('bookDate',b.expected_context->>'bookDate','trips',jsonb_build_array(jsonb_build_object('machine','LPC01','tripCount',1+n%3)))
    ||CASE WHEN (g*7+n)%23=0 THEN '{}'::jsonb
           WHEN g%10=0 AND g%20<>0 AND n=2 THEN '{"location":"Majri OC"}'::jsonb
           WHEN g%35=0 AND n=3 THEN '{"location":"Gauri Pauni"}'::jsonb
           ELSE jsonb_build_object('location',($1::text[])[1+g%4]) END,
   CASE WHEN g%24=0 THEN 'posted' WHEN n%4=0 THEN 'approved' WHEN n%5=0 THEN 'posted' WHEN n%6=0 THEN 'rejected' ELSE 'review' END,
   CASE WHEN (g+n)%31=0 THEN 'Removed from batch: wrong date, site or shift' WHEN (g+n)%37=0 THEN 'Card deleted manually by user: test' ELSE '' END,
   CASE WHEN (g+n)%19=0 THEN gen_random_uuid() END
  FROM (SELECT id,expected_context,row_number() OVER(ORDER BY created_at)::int AS g FROM mis_scan_batches) b,generate_series(1,6) n
  WHERE b.g%45<>0`,[SITES]);

 const page=async query=>{seen=[];const r=await fetch(base+'/api/scan-batches'+query);assert.equal(r.status,200);return {...await r.json(),seen};};
 const all=async extra=>{const list=[];for(let offset=0;offset!==null;){const data=await page('?offset='+offset+extra);list.push(...data.batches);assert.ok(data.batches.length<=100);offset=data.nextOffset;}return list;};
 // The list as it was built before: every card of every entry counted, then the newest 100 kept.
 const countedTheOldWay=async()=>new Map((await db.query(`SELECT b.id,count(c.id) FILTER(WHERE c.review_note<>'Removed from batch: wrong date, site or shift' AND c.review_note NOT LIKE 'Card deleted manually by user%' AND c.duplicate_of IS NULL)::int AS cards,count(c.id) FILTER(WHERE c.duplicate_of IS NOT NULL)::int AS duplicates,count(c.id) FILTER(WHERE c.status='approved')::int AS approved,count(c.id) FILTER(WHERE c.status='posted' AND c.review_note NOT LIKE 'Card deleted manually by user%')::int AS posted FROM mis_scan_batches b LEFT JOIN mis_scan_cards c ON c.batch_id=b.id GROUP BY b.id`)).rows.map(row=>[row.id,row]));

 for(const extra of ['','&logBookKind=lmv','&bookDate=2026-11-20']){
  scope={sites:null};
  const everyone=await all(extra),counted=await countedTheOldWay();
  if(!extra){
   assert.ok(everyone.length>500,'the list pages ('+everyone.length+' entries)');
   assert.ok(everyone.every(b=>b.expected_context.bookDate>='2026-11-01'&&!b.expected_context.deletedScanEntry&&!b.expected_context.logBookKind));
   assert.deepEqual(everyone.map(b=>b.id),[...everyone].sort((a,b)=>b.created_at.localeCompare(a.created_at)||b.id.localeCompare(a.id)).map(b=>b.id),'newest first');
   assert.ok(everyone.some(b=>b.cards===0)&&everyone.some(b=>b.duplicates>0)&&everyone.some(b=>b.approved>0)&&everyone.some(b=>b.posted>0)&&everyone.some(b=>b.trip_total>0));
  }
  for(const b of everyone){const old=counted.get(b.id);assert.deepEqual([b.cards,b.duplicates,b.approved,b.posted],[old.cards,old.duplicates,old.approved,old.posted],'counts of '+b.name);}
  for(const sites of [['Sasti OC'],['Majri OC','Gauri Pauni'],['Dudhichua East'],['Lalpeth OC']]){
   scope={sites:sites.map(canonicalSiteName)};
   // What the login may see, worked out from the whole card table as before.
   const allowed=new Set(await allowedScanBatches(db,scope,'site-user'));
   const expected=everyone.filter(b=>allowed.has(b.id)),shown=await all(extra);
   assert.deepEqual(shown,expected,sites.join('+')+' '+extra);
   if(!extra&&sites[0]==='Sasti OC'){
    assert.ok(expected.length>100,'a site login pages too ('+expected.length+')');
    assert.ok(expected.some(b=>!b.expected_context.location),'an entry with no site of its own is judged by its cards');
    assert.ok(everyone.some(b=>!b.expected_context.location&&!allowed.has(b.id)),'and is hidden when a card belongs elsewhere');
    assert.ok(expected.some(b=>b.cards===0&&b.created_by==='site-user'),'the login\'s own empty entry shows');
   }
   if(sites[0]==='Lalpeth OC')assert.ok(shown.every(b=>b.created_by==='site-user'&&!b.expected_context.location),'a site with no cards sees only its login\'s own entries that name no site');
  }
 }

 // Speed limit. Cards are read for the entries of the page only, never for the whole table.
 const cardReads=data=>data.seen.filter(([q])=>/mis_scan_cards/.test(q));
 const bounded=(data,label)=>{
  assert.ok(data.seen.length<=LIST_QUERY_LIMIT,`${label}: the list sent ${data.seen.length} statements, over the limit of ${LIST_QUERY_LIMIT}`);
  for(const [q,a] of cardReads(data)){
   const lists=(a||[]).filter(Array.isArray).filter(list=>list.length&&/^[0-9a-f-]{36}$/.test(list[0]));
   const pageRead=/LIMIT 100 OFFSET[\s\S]*mis_scan_cards c WHERE c\.batch_id=b\.id/.test(q);
   assert.ok(pageRead||lists.length,`${label}: this statement reads cards without naming its entries: ${q.slice(0,160)}`);
   for(const list of lists)assert.ok(list.length<=ENTRIES_PER_CARD_READ,`${label}: one card read covers ${list.length} entries`);
  }
 };
 scope={sites:null};bounded(await page(''),'all sites');
 scope={sites:[canonicalSiteName('Sasti OC')]};
 const first=await page('');bounded(first,'one site');
 // The cost does not follow the size of the card table: 2,000 older entries with 12,000 cards change nothing.
 await db.query(`INSERT INTO mis_scan_batches(id,kind,name,created_by,created_at,expected_context) SELECT gen_random_uuid(),'vehicle','Old '||g,'user1',TIMESTAMPTZ '2026-11-02 06:00+05:30'+(g*interval '1 minute'),jsonb_build_object('bookDate','2026-11-02','location',($1::text[])[1+g%4]) FROM generate_series(1,2000) g`,[SITES]);
 await db.query(`INSERT INTO mis_scan_cards(id,batch_id,ordinal,filename,image,image_hash,draft,status) SELECT gen_random_uuid(),b.id,n,'old.jpg',NULL,md5(b.id::text||n),jsonb_build_object('location',b.expected_context->>'location'),'review' FROM mis_scan_batches b,generate_series(1,6) n WHERE b.name LIKE 'Old %'`);
 const later=await page('');bounded(later,'one site, larger table');
 assert.deepEqual(later.batches,first.batches,'the first page is unchanged');
 assert.equal(later.seen.length,first.seen.length,'and costs the same number of statements');
 assert.ok(cardReads(later).length<=cardReads(first).length,'and no more card reads');
});
