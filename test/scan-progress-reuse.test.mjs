// "Changed since" for the scan screen's progress check (owner, 12 Dec 2026: "now do the same changed-since fix for
// the scan screens"). Rules held here:
// 1. An unchanged entry is answered from its change mark: the cards (OCR fields and drafts) are not read again, and
//    the answer is the one built before. The entry is still asked for reading on every ask.
// 2. Any change to the entry, its cards or their saved log books, made straight in the database (as the scan engine
//    or another server instance would), builds the answer again, and it shows the change.
// 3. The ask's own "requested" stamp is not a change. After MIS_SCAN_PROGRESS_REUSE_MS the answer is built again;
//    an entry action on this server drops every kept answer; the off switch builds every time.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import express from 'express';
import {registerBulkCardScanning,SCAN_SCHEMA} from '../server/routes/bulk-card-scanning.mjs';
import {LOG_BOOK_SCHEMA} from '../server/routes/log-book.mjs';
import {createReportLane} from '../server/services/report-lane.mjs';
import {createScanProgressReuse,scanProgressReuseMs,SCAN_PROGRESS_MARK_SQL} from '../server/services/scan-progress-reuse.mjs';

const CARDS_READ=/jsonb_build_object\('fleetReview'/;

async function harness(t,{reuse='30000'}={}){
 const previous=process.env.MIS_SCAN_PROGRESS_REUSE_MS;process.env.MIS_SCAN_PROGRESS_REUSE_MS=reuse;
 t.after(()=>{if(previous===undefined)delete process.env.MIS_SCAN_PROGRESS_REUSE_MS;else process.env.MIS_SCAN_PROGRESS_REUSE_MS=previous;});
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB)');
 await db.exec(LOG_BOOK_SCHEMA);await db.exec(SCAN_SCHEMA);
 const log=[];
 const query=(sql,args)=>{log.push(sql);return sql.includes('pg_advisory_xact_lock')?Promise.resolve({rows:[]}):!args&&sql.includes(';')?db.exec(sql):db.query(sql,args);};
 const pool={query,connect:async()=>({query,release(){}})};
 const app=express();app.use(express.json());
 const session=(req,res,next)=>{req.session={login:'alice',name:'Alice',role:'super',permissions:{adminLevel:'Admin'}};next()};
 // cacheMs 0: no sharing between asks, so every ask below is its own read.
 registerBulkCardScanning(app,{pool,requireSession:session,requireAdministrator:(req,res,next)=>next(),ocr:{recognize:async()=>{throw Error('Not used')}},readLane:createReportLane({slots:1,cacheMs:0}),progressLane:createReportLane({slots:1,cacheMs:0})});
 app.use((e,req,res,next)=>res.status(e.status||500).json({error:e.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.on('listening',resolve));t.after(()=>{server.closeAllConnections();server.close()});
 const call=async(route,method='GET',body)=>{const r=await fetch(`http://127.0.0.1:${server.address().port}`+route,{method,headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()}};
 const entry=(await call('/api/scan-batches','POST',{kind:'equipment',name:'Entry'})).data.id;assert.ok(entry);
 const trips=rows=>JSON.stringify({trips:rows.map(n=>({tripCount:n,loadingTime:'08:00',unloadingTime:'08:20'}))});
 const card=async(ordinal,{status='review',draft=trips([]),raw='{}',logbookId=null}={})=>{const id=randomUUID();await db.query('INSERT INTO mis_scan_cards(id,batch_id,ordinal,filename,image_hash,status,draft,raw_fields,logbook_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[id,entry,ordinal,'card'+ordinal+'.webp','hash'+id,status,draft,raw,logbookId]);return id;};
 const poll=async()=>{log.length=0;const answer=await call('/api/scan-batches/'+entry+'?progress=1');assert.equal(answer.status,200,JSON.stringify(answer.data));return {...answer,cardsRead:log.some(sql=>CARDS_READ.test(sql)),requested:log.some(sql=>/SET extraction_requested_at=NOW\(\)/.test(sql)),statements:log.length};};
 return {db,call,entry,card,trips,poll};
}

test('an unchanged entry is answered from its mark without reading the cards again',async t=>{
 const h=await harness(t);
 await h.card(1,{draft:h.trips([2])});await h.card(2,{status:'approved',draft:h.trips([3])});
 const first=await h.poll();
 assert.ok(first.cardsRead,'the first ask reads the cards');
 assert.equal(first.data.cards.length,2);
 for(let i=0;i<3;i++){
  const again=await h.poll();
  assert.equal(again.cardsRead,false,'ask '+(i+2)+': the cards are not read again');
  assert.ok(again.requested,'the entry is still asked for reading');
  assert.deepEqual(again.data,first.data,'the same answer');
  assert.ok(again.statements<first.statements,'fewer statements ('+again.statements+' against '+first.statements+')');
 }
 // The ask's own "requested" stamp moved the entry row, and that is not a change.
 await h.db.query("UPDATE mis_scan_batches SET extraction_requested_at=NOW()-INTERVAL '1 minute' WHERE id=$1",[h.entry]);
 assert.equal((await h.poll()).cardsRead,false);
});

test('any change to the entry, its cards or their log books builds the answer again',async t=>{
 const h=await harness(t);
 const a=await h.card(1,{draft:h.trips([2])}),b=await h.card(2,{status:'reading'});
 const book=(await h.db.query('INSERT INTO mis_log_books(book_no,book_type,book_date,site,asset_id,data,request_key,created_by) VALUES($1,$2,$3,$4,1,$5,$6,$7) RETURNING id',['SAVED-1','equipment','2026-12-12','Sasti OC',JSON.stringify({bookDate:'2026-12-12',location:'Sasti OC',trips:[{tripCount:7,loadingTime:'09:00',unloadingTime:'09:20'}]}),randomUUID(),'alice'])).rows[0].id;
 const c=await h.card(3,{status:'posted',logbookId:book});
 const find=(answer,id)=>answer.data.cards.find(card=>card.id===id);
 const changes=[
  ['a card finishes reading',()=>h.db.query("UPDATE mis_scan_cards SET status='review',revision=revision+1 WHERE id=$1",[b]),answer=>assert.equal(find(answer,b).status,'review')],
  ['a Pulse equipment check comes back',()=>h.db.query(`UPDATE mis_scan_cards SET raw_fields='{"fleetReview":{"checkedAt":"t2"}}' WHERE id=$1`,[a]),answer=>assert.deepEqual(find(answer,a).raw_fields.fleetReview,{checkedAt:'t2'})],
  ['a draft\'s trips change',()=>h.db.query('UPDATE mis_scan_cards SET draft=$2 WHERE id=$1',[a,h.trips([2,4])]),answer=>assert.equal(find(answer,a).trip_total,6)],
  ['a saved card\'s log book changes',()=>h.db.query(`UPDATE mis_log_books SET data=jsonb_set(data,'{trips,0,tripCount}','9') WHERE id=$1`,[book]),answer=>assert.equal(find(answer,c).trip_total,9)],
  ['a card is deleted by hand',()=>h.db.query(`UPDATE mis_scan_cards SET raw_fields='{"manualDeletion":{"vehicle":"EQ1"}}',review_note='Card deleted manually by user bob' WHERE id=$1`,[a]),answer=>{assert.equal(find(answer,a),undefined);assert.deepEqual(answer.data.batch.deletedCards.map(row=>row.id),[a]);}],
  ['a new card arrives',()=>h.card(4,{status:'review'}),answer=>assert.equal(answer.data.cards.length,3)],
  ['the entry is renamed',()=>h.db.query("UPDATE mis_scan_batches SET name='Renamed' WHERE id=$1",[h.entry]),answer=>assert.equal(answer.data.batch.name,'Renamed')],
 ];
 await h.poll();
 for(const [what,change,check] of changes){
  assert.equal((await h.poll()).cardsRead,false,what+': kept before');
  await change();
  const after=await h.poll();
  assert.ok(after.cardsRead,what+': read again');
  check(after);
  const next=await h.poll();
  assert.equal(next.cardsRead,false,what+': kept again after');
  assert.deepEqual(next.data,after.data);
 }
});

test('the answer is built again after the reuse time, after an entry action, and every time when switched off',async t=>{
 const h=await harness(t,{reuse:'250'});
 await h.card(1);
 await h.poll();
 assert.equal((await h.poll()).cardsRead,false);
 await new Promise(resolve=>setTimeout(resolve,300));
 assert.ok((await h.poll()).cardsRead,'older than the reuse time');
 assert.equal((await h.poll()).cardsRead,false);
 assert.equal((await h.call('/api/scan-batches','POST',{kind:'equipment',name:'Another'})).status,201);
 assert.ok((await h.poll()).cardsRead,'an entry action on this server drops the kept answers');
});

test('the off switch reads the cards on every ask',async t=>{
 const h=await harness(t,{reuse:'off'});
 await h.card(1);
 await h.poll();
 const again=await h.poll();
 assert.ok(again.cardsRead);
 assert.equal(again.statements>0,true);
});

test('kept answers: per view, within the reuse time, at most maxEntries',async()=>{
 let clock=0;
 const reuse=createScanProgressReuse({maxAgeMs:30000,now:()=>clock,maxEntries:2});
 reuse.keep('alice','m1',{x:1},0);
 assert.deepEqual(reuse.reuse('alice','m1'),{x:1});
 assert.equal(reuse.reuse('alice','m2'),null,'another mark');
 assert.equal(reuse.reuse('bob','m1'),null,'another view');
 assert.equal(reuse.reuse('alice',null),null,'no mark');
 clock=29999;assert.deepEqual(reuse.reuse('alice','m1'),{x:1});
 clock=30000;assert.equal(reuse.reuse('alice','m1'),null,'30 s old');
 reuse.keep('a','m',{},clock);reuse.keep('b','m',{},clock);reuse.keep('c','m',{},clock);
 assert.equal(reuse.size(),2);assert.equal(reuse.reuse('a','m'),null,'the oldest dropped');
 reuse.clear();assert.equal(reuse.size(),0);
 reuse.keep('a',null,{},clock);assert.equal(reuse.size(),0,'nothing kept without a mark');
 assert.equal(await reuse.mark({query:async()=>{throw Error('no such table')}},'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),null,'a mark that cannot be read');
 assert.equal(await reuse.mark({query:async()=>({rows:[{entry:null,cards:''}]})},'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),null,'no such entry');
 assert.equal(await reuse.mark({query:async()=>{throw Error('not called')}},'not-a-uuid'),null,'an invalid id is not read');
 assert.equal(scanProgressReuseMs({}),30000);
 assert.equal(scanProgressReuseMs({MIS_SCAN_PROGRESS_REUSE_MS:'off'}),0);
 assert.equal(scanProgressReuseMs({MIS_SCAN_PROGRESS_REUSE_MS:'5000'}),5000);
 assert.equal(scanProgressReuseMs({MIS_SCAN_PROGRESS_REUSE_MS:'999999'}),30000);
});

test('the mark reads no OCR fields or drafts, and is read before the answer is built',()=>{
 assert.doesNotMatch(SCAN_PROGRESS_MARK_SQL,/raw_fields|draft|ocr_text|image/);
 assert.match(SCAN_PROGRESS_MARK_SQL,/-'extraction_requested_at'/);
 const route=readFileSync(new URL('../server/routes/bulk-card-scanning.mjs',import.meta.url),'utf8');
 assert.match(route,/const at=Date\.now\(\),mark=await progressReuse\.mark\(db,req\.params\.id\),kept=progressReuse\.reuse\(key,mark\);\s*if\(kept\)\{const requested=await requestScanBatch\(db,req\.params\.id\);if\(requested\.rowCount!==0\)void pump\(\);return kept;\}\s*const batch=await getBatch\(db,req\.params\.id\);/);
 assert.match(route,/progressReuse\.keep\(key,mark,built,at\);/);
});
