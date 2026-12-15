import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {randomUUID,createHash} from 'node:crypto';
import {registerLogBooks,LOG_BOOK_SCHEMA} from '../server/routes/log-book.mjs';
import {registerBulkCardScanning,SCAN_SCHEMA} from '../server/routes/bulk-card-scanning.mjs';
import {drawCard} from './scan-card-fixture.mjs';
import {fingerprintScanImage} from '../server/services/scan-fingerprint.mjs';
import {transferScanGroups,summarizeUploadExtraction} from '../src/scan-upload-pipeline.mjs';
import {preloadDuplicateChecks,findEarlierImageDuplicate,applyContentDuplicate,findContentDuplicate,contentIdentityCertain,contentDuplicateMessage,backfillScanFingerprints,listDuplicateCards} from '../server/services/scan-duplicates.mjs';

process.env.VLB_TWO_STAGE_BATCHES='0';

async function harness(t,env={}){
 process.env.SCAN_DUPLICATE_FINGERPRINT='true';process.env.SCAN_DUPLICATE_SKIP_PERCENT=env.skip||'15';process.env.SCAN_DUPLICATE_SUSPECT_PERCENT=env.suspect||'30';
 t.after(()=>{delete process.env.SCAN_DUPLICATE_FINGERPRINT;delete process.env.SCAN_DUPLICATE_SKIP_PERCENT;delete process.env.SCAN_DUPLICATE_SUSPECT_PERCENT;});
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB)');
 await db.exec(LOG_BOOK_SCHEMA);await db.exec(SCAN_SCHEMA);
 const query=(sql,args)=>sql.includes('pg_advisory_xact_lock')?Promise.resolve({rows:[]}):!args&&sql.includes(';')?db.exec(sql):db.query(sql,args);
 const pool={query,connect:async()=>({query,release(){}})};
 const app=express();app.use(express.json({limit:'20mb'}));
 const session=(req,res,next)=>{req.session={login:'alice',name:'Alice',role:'super',permissions:{adminLevel:'Admin'}};next()};
 const authorized=(req,res,next)=>next();
 registerLogBooks(app,{pool,requireSession:session,requireAdministrator:authorized,pulseMasterSync:{status:()=>({connected:true}),readBreakdownRequests:async()=>[]}});
 // The reader is never reached for duplicates; other cards fail to read here, which keeps them live (status error) without a model.
 const scanning=registerBulkCardScanning(app,{pool,requireSession:session,requireAdministrator:authorized,ocr:{recognize:async()=>{throw Error('Not used')}},fingerprintBackfill:false});
 app.use((e,req,res,next)=>res.status(e.status||500).json({error:e.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.on('listening',resolve));t.after(()=>{server.closeAllConnections();server.close()});
 const call=async(route,method='GET',body)=>{const r=await fetch(`http://127.0.0.1:${server.address().port}`+route,{method,headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()}};
 const entry=async(context,name)=>{const r=await call('/api/scan-batches','POST',{kind:'vehicle',expectedContext:context,name});assert.equal(r.status,201,JSON.stringify(r));return r.data;};
 const upload=async(batchId,image,ordinal)=>call('/api/scan-batches/'+batchId+'/cards','POST',{uploadKey:randomUUID(),filename:'card.png',base64:image.toString('base64'),...(ordinal?{ordinal}:{})});
 return {db,pool,call,entry,upload,scanning};
}
const shift1={bookDate:'2026-11-01',location:'Majri OB',cardShift:'I'},shift2={bookDate:'2026-11-01',location:'Majri OB',cardShift:'II'};

test('PDF uploads skip duplicate first and later pages and continue with new cards across files',async t=>{
 const {call,entry,upload,db}=await harness(t);
 const earlier=await entry(shift1,'Earlier'),mixed=await entry(shift1,'Mixed PDFs'),repeat=await entry(shift1,'All duplicates');
 for(const seed of [1,2,3])assert.equal((await upload(earlier.id,drawCard({seed,writing:'S'+seed}),seed)).status,201);
 const pages=[
  {name:'first.pdf · page 1',image:drawCard({seed:1,writing:'S1'})},
  {name:'first.pdf · page 2',image:drawCard({seed:4,writing:'NEW4'})},
  {name:'first.pdf · page 3',image:drawCard({seed:2,writing:'S2',shiftX:9,shiftY:-5,brightness:.05,noise:12})},
  {name:'second.pdf · page 1',image:drawCard({seed:3,writing:'S3'})},
  {name:'second.pdf · page 2',image:drawCard({seed:5,writing:'NEW5'})},
 ];
 async function transfer(target){
  let ordinal=0;const receipts=[];
  const groups=async function*(){for(const page of pages)yield [page];};
  await transferScanGroups(groups(),{concurrency:3,prepare:async group=>group[0].image,send:async(group,image)=>{
   const result=await call('/api/scan-batches/'+target.id+'/cards','POST',{uploadKey:randomUUID(),filename:group[0].name,entrySource:'upload',base64:image.toString('base64'),ordinal:++ordinal});
   assert.ok([200,201].includes(result.status),JSON.stringify(result));
   receipts.push({id:result.data.id,skipped:Boolean(result.data.duplicateSkipped),reason:result.data.reason});
  }});
  return receipts;
 }
 const receipts=await transfer(mixed);
 assert.equal(receipts.length,5,'a duplicate first page must not cancel the remaining pages or files');
 assert.equal(receipts.filter(r=>r.skipped).length,3);
 assert.equal(receipts.filter(r=>!r.skipped).length,2);
 assert.ok(receipts.some(r=>r.reason==='fingerprint'),'visual duplicates still use the same skip decision');
 const stored=(await db.query('SELECT id,ordinal,status,duplicate_of FROM mis_scan_cards WHERE batch_id=$1 ORDER BY ordinal',[mixed.id])).rows;
 assert.deepEqual(stored.filter(r=>!r.duplicate_of).map(r=>r.ordinal),[2,5]);
 assert.deepEqual(stored.filter(r=>r.duplicate_of).map(r=>r.ordinal),[1,3,4]);
 assert.ok(stored.filter(r=>r.duplicate_of).every(r=>r.status==='rejected'),'duplicates never enter the reader queue');
 assert.equal(summarizeUploadExtraction(receipts,stored).skipped,3,'progress retains the skipped count');
 const repeated=await transfer(repeat);
 assert.equal(repeated.length,5);assert.ok(repeated.every(r=>r.skipped),'an all-duplicate PDF completes without an upload failure');
 assert.equal((await db.query('SELECT count(*)::int n FROM mis_scan_cards WHERE batch_id=$1 AND duplicate_of IS NULL',[repeat.id])).rows[0].n,0);
});

test('rescanned cards are skipped at upload across entries for the same date and site, in every shift; new cards are read',async t=>{
 const {call,entry,upload,db}=await harness(t);
 const b01=await entry(shift1,'B01'),b02=await entry(shift1,'B02'),other=await entry(shift2,'shift II');
 const originals=[];
 for(const seed of [1,2,3]){const r=await upload(b01.id,drawCard({seed,writing:'S'+seed}),seed);assert.equal(r.status,201,JSON.stringify(r));originals.push(r.data.id);}
 // Same file again: exact bytes.
 const exact=await upload(b02.id,drawCard({seed:1,writing:'S1'}),1);
 assert.equal(exact.status,200);assert.equal(exact.data.duplicateSkipped,true);assert.equal(exact.data.reason,'exact');assert.equal(exact.data.original.cardId,originals[0]);assert.equal(exact.data.original.entryName,b01.name);assert.equal(exact.data.original.ordinal,1);
 const beforePdf=Number((await db.query('SELECT count(*) n FROM mis_scan_cards WHERE batch_id=$1',[b02.id])).rows[0].n);
 const rejectedPdf=await call('/api/scan-batches/'+b02.id+'/cards','POST',{uploadKey:randomUUID(),filename:'cards.pdf · page 1',entrySource:'upload',rejectDuplicatePdf:true,base64:drawCard({seed:1,writing:'S1'}).toString('base64'),ordinal:9});
 assert.equal(rejectedPdf.status,409);assert.match(rejectedPdf.data.error,/PDF was already uploaded.*first card matches.*upload was cancelled/i);
 assert.equal(Number((await db.query('SELECT count(*) n FROM mis_scan_cards WHERE batch_id=$1',[b02.id])).rows[0].n),beforePdf,'the rejected PDF preflight stores no card');
 const resume=await call('/api/scan-batches/'+b01.id+'/cards','POST',{uploadKey:randomUUID(),filename:'cards.pdf · page 1',entrySource:'upload',resumeInEntry:true,base64:drawCard({seed:1,writing:'S1'}).toString('base64'),ordinal:4});
 assert.equal(resume.status,200,JSON.stringify(resume));
 assert.equal(resume.data.existingCardId,originals[0]);
 assert.equal(Number((await db.query('SELECT count(*) n FROM mis_scan_cards WHERE batch_id=$1',[b01.id])).rows[0].n),3);
 const wrongEntry=await call('/api/scan-batches/'+b02.id+'/cards','POST',{uploadKey:randomUUID(),filename:'cards.pdf · page 1',entrySource:'upload',resumeInEntry:true,rejectDuplicatePdf:true,base64:drawCard({seed:1,writing:'S1'}).toString('base64'),ordinal:9});
 assert.equal(wrongEntry.status,409);
 // Same paper fed again: shifted, brighter, noisy.
 const rescan=await upload(b02.id,drawCard({seed:2,writing:'S2',shiftX:9,shiftY:-5,brightness:.05,noise:12}),2);
 assert.equal(rescan.status,200,JSON.stringify(rescan));assert.equal(rescan.data.duplicateSkipped,true);assert.equal(rescan.data.reason,'fingerprint');assert.equal(rescan.data.original.cardId,originals[1]);
 // Fed upside down.
 const flipped=await upload(b02.id,drawCard({seed:3,writing:'S3',rotate:true,shiftX:4,noise:6}),3);
 assert.equal(flipped.status,200,JSON.stringify(flipped));assert.equal(flipped.data.duplicateSkipped,true);assert.equal(flipped.data.original.cardId,originals[2]);
 // A genuinely new card is accepted and queued.
 const fresh=await upload(b02.id,drawCard({seed:4,writing:'NEW'}),4);
 assert.equal(fresh.status,201,JSON.stringify(fresh));assert.equal(fresh.data.duplicateSuspect,undefined);
 // Owner, 30 Nov 2026 (Pulse errors 6-10): the same paper in another shift's entry of the day is still the same paper.
 const otherShift=await upload(other.id,drawCard({seed:1,writing:'S1',shiftX:3,noise:5}),1);
 assert.equal(otherShift.status,200,JSON.stringify(otherShift));assert.equal(otherShift.data.duplicateSkipped,true);assert.equal(otherShift.data.original.cardId,originals[0]);
 const view=await call('/api/scan-batches/'+b02.id);assert.equal(view.status,200,JSON.stringify(view));
 assert.deepEqual(view.data.cards.map(c=>c.ordinal),[4],'only the new card is in the entry');
 assert.deepEqual(view.data.duplicates.map(d=>[d.ordinal,d.reason,d.original.ordinal,d.original.entryName]),[[1,'exact',1,b01.name],[2,'fingerprint',2,b01.name],[3,'fingerprint',3,b01.name]]);
 assert.equal(view.data.duplicates[1].distance.max<=15,true);
 const listed=await call('/api/scan-batches');const row=listed.data.batches.find(b=>b.id===b02.id);assert.equal(row.cards,1);assert.equal(row.duplicates,3);
 assert.equal((await db.query("SELECT count(*)::int n FROM mis_scan_cards WHERE batch_id=$1 AND status='rejected' AND duplicate_of IS NOT NULL AND review_note LIKE 'Duplicate of card % in entry %'",[b02.id])).rows[0].n,3);
 // Duplicates never reach the reader queue.
 assert.equal((await db.query("SELECT count(*)::int n FROM mis_scan_cards WHERE batch_id=$1 AND duplicate_of IS NOT NULL AND status<>'rejected'",[b02.id])).rows[0].n,0);
 // Duplicates do not use entry space: 40 real cards plus duplicates still fit.
 assert.equal((await db.query("SELECT count(*) FILTER(WHERE duplicate_of IS NULL)::int n FROM mis_scan_cards WHERE batch_id=$1",[b02.id])).rows[0].n,1);
 // Restore: the operator overrules the system and the card is read like any other.
 const dup=view.data.duplicates[1];
 const restored=await call('/api/scan-cards/'+dup.id+'/restore-duplicate','POST',{});assert.equal(restored.status,200,JSON.stringify(restored));
 const after=(await db.query('SELECT status,duplicate_of,review_note,raw_fields FROM mis_scan_cards WHERE id=$1',[dup.id])).rows[0];
 assert.notEqual(after.status,'rejected');assert.equal(after.duplicate_of,null);assert.equal(after.review_note,'');assert.equal(after.raw_fields.duplicateRestored.by,'alice');assert.equal(after.raw_fields.duplicateRestored.original.cardId,originals[1]);
 const again=await call('/api/scan-batches/'+b02.id);assert.deepEqual(again.data.cards.map(c=>c.ordinal).sort(),[2,4]);assert.equal(again.data.duplicates.length,2);
 assert.equal((await call('/api/scan-cards/'+dup.id+'/restore-duplicate','POST',{})).status,409,'restore is one-way');
});

test('a rescan of a card already saved to the log book is skipped and names the book number',async t=>{
 const {entry,upload,db}=await harness(t);
 const b01=await entry(shift1,'B01'),b02=await entry(shift1,'B02');
 const first=await upload(b01.id,drawCard({seed:7,writing:'SAVED'}),1);assert.equal(first.status,201);
 const book=(await db.query("INSERT INTO mis_log_books(book_no,book_type,book_date,site,asset_id,data,request_key,created_by) VALUES('MAJ/0007','vehicle','2026-11-01','Majri OB',1,$1,$2,'alice') RETURNING id",[JSON.stringify({bookDate:'2026-11-01',location:'Majri OB',door:'V1',cardShift:'I',scanCardId:first.data.id,scanCardNumber:'A7'}),randomUUID()])).rows[0];
 await db.query("UPDATE mis_scan_cards SET status='posted',logbook_id=$2,draft=$3::jsonb WHERE id=$1",[first.data.id,book.id,JSON.stringify({bookDate:'2026-11-01',assetId:'1',doorText:'V1',aFormNo:'A7'})]);
 const again=await upload(b02.id,drawCard({seed:7,writing:'SAVED',shiftX:5,noise:8}),1);
 assert.equal(again.status,200,JSON.stringify(again));assert.equal(again.data.duplicateSkipped,true);assert.equal(again.data.original.bookNo,'MAJ/0007');
 // Once the saved record is deleted the paper may be scanned again.
 await db.query('UPDATE mis_log_books SET deleted_at=NOW() WHERE id=$1',[book.id]);
 const afterDelete=await upload(b02.id,drawCard({seed:7,writing:'SAVED',shiftX:5,noise:8}),2);
 assert.equal(afterDelete.status,201,JSON.stringify(afterDelete));
});

test('a borderline scan is read and tagged as a suspect; a certain content match is then rejected, an uncertain one is held for review',async t=>{
 const {entry,upload,db,pool}=await harness(t,{skip:'2',suspect:'60'});
 const b01=await entry(shift1,'B01'),b02=await entry(shift1,'B02');
 const first=await upload(b01.id,drawCard({seed:11,writing:'ELEVEN'}),1);assert.equal(first.status,201);
 const suspect=await upload(b02.id,drawCard({seed:11,writing:'ELEVEN',shiftX:12,shiftY:8,noise:14}),1);
 assert.equal(suspect.status,201,JSON.stringify(suspect));assert.equal(suspect.data.duplicateSuspect.cardId,first.data.id);assert.equal(suspect.data.duplicateSuspect.entryName,b01.name);
 const context={id:b01.id,kind:'vehicle',expected_context:{...shift1,confirmed:true}};
 const draft={bookDate:'2026-11-01',bookDateSource:'scan',location:'Majri OB',assetId:'5',doorText:'V5',aFormNo:'A-11',extractionReviewFields:[]};
 await db.query("UPDATE mis_scan_cards SET status='review',draft=$2::jsonb WHERE id=$1",[first.data.id,JSON.stringify(draft)]);
 // Certain identity (door and card number read cleanly) on the entry date: rejected as a duplicate of the original.
 await db.query("UPDATE mis_scan_cards SET status='review',draft=$2::jsonb WHERE id=$1",[suspect.data.id,JSON.stringify(draft)]);
 const card=(await db.query('SELECT * FROM mis_scan_cards WHERE id=$1',[suspect.data.id])).rows[0];
 assert.equal(contentIdentityCertain(card,'vehicle',context.expected_context),true);
 const original=await applyContentDuplicate(pool,'vehicle',card,{...context,id:b02.id});
 assert.equal(original.cardId,first.data.id);assert.equal(original.entryName,b01.name);
 const rejected=(await db.query('SELECT status,duplicate_of,review_note FROM mis_scan_cards WHERE id=$1',[suspect.data.id])).rows[0];
 assert.equal(rejected.status,'rejected');assert.equal(rejected.duplicate_of,first.data.id);assert.equal(rejected.review_note,'Duplicate of card 1 in entry '+b01.name);
 assert.equal((await listDuplicateCards(pool,b02.id)).map(d=>d.reason).join(),'content');
 // Uncertain identity (door flagged for review): never auto-rejected; the possible duplicate is named for the operator.
 const unsure=await upload(b02.id,drawCard({seed:12,writing:'TWELVE'}),2);assert.equal(unsure.status,201);
 await db.query("UPDATE mis_scan_cards SET status='review',draft=$2::jsonb WHERE id=$1",[unsure.data.id,JSON.stringify({...draft,extractionReviewFields:['assetId']})]);
 const unsureCard=(await db.query('SELECT * FROM mis_scan_cards WHERE id=$1',[unsure.data.id])).rows[0];
 assert.equal(contentIdentityCertain(unsureCard,'vehicle',context.expected_context),false);
 assert.equal(await applyContentDuplicate(pool,'vehicle',unsureCard,{...context,id:b02.id}),null);
 assert.equal((await db.query('SELECT status FROM mis_scan_cards WHERE id=$1',[unsure.data.id])).rows[0].status,'review');
 const found=await findContentDuplicate(pool,'vehicle',unsureCard,{...context,id:b02.id},{bookDate:'2026-11-01',door:'V5',number:'A11'});
 assert.equal(found.cardId,first.data.id);
 const differentDoor={...unsureCard,draft:{...unsureCard.draft,doorText:'V6'}};
 assert.equal(await findContentDuplicate(pool,'vehicle',differentDoor,{...context,id:b02.id},{bookDate:'2026-11-01',door:'V6',number:'A11'}),null,'the same linked asset and card number cannot duplicate a different written door');
 await db.query("INSERT INTO mis_log_books(book_no,book_type,book_date,site,asset_id,data,request_key,created_by) VALUES('MAJ/0012','vehicle','2026-11-01','Majri OB',5,$1,$2,'alice')",[JSON.stringify({door:'V5',scanCardNumber:'A12'}),randomUUID()]);
 assert.equal(await findContentDuplicate(pool,'vehicle',differentDoor,{...context,id:b02.id},{bookDate:'2026-11-01',door:'V6',number:'A12'}),null,'a saved card with the same number but a different written door is not a duplicate');
 assert.equal((await findContentDuplicate(pool,'vehicle',unsureCard,{...context,id:b02.id},{bookDate:'2026-11-01',door:'V5',number:'A12'})).bookNo,'MAJ/0012','a saved card with the same written door remains a duplicate');
 await db.query("INSERT INTO mis_log_books(book_no,book_type,book_date,site,asset_id,data,request_key,created_by) VALUES('MAJ/0013','vehicle','2026-11-01','Majri OB',5,$1,$2,'alice')",[JSON.stringify({door:'V-840',scanCardNumber:'A13'}),randomUUID()]);
 const slashRead={...unsureCard,raw_fields:{...unsureCard.raw_fields,door:'V1840'},draft:{...unsureCard.draft,doorText:'V-840',doorTextWritten:'V1840'}};
 assert.equal((await findContentDuplicate(pool,'vehicle',slashRead,{...context,id:b02.id},{bookDate:'2026-11-01',door:'V1840',number:'A13'})).bookNo,'MAJ/0013','a re-scan reading V/840 as V1840 matches the book saved with the real door V-840');
 assert.equal(contentDuplicateMessage(found,false),'','an uncertain content match does not block a valid card');
 assert.equal(contentDuplicateMessage(found,true),'Same card number, door and date already appear on card 1 in entry '+b01.name+'. Reject this card or correct the values.');
 // A card dated differently from its entry is never certain: the mismatch gate handles it.
 assert.equal(contentIdentityCertain({...card,draft:{...draft,bookDate:'2026-01-11'}},'vehicle',context.expected_context),false);
 assert.equal(contentIdentityCertain({...card,draft:{...draft,bookDateSource:'system-fallback'}},'vehicle',context.expected_context),false);
});

test('fingerprints are computed for older cards so earlier entries can be matched; unavailable images are marked, not retried forever',async t=>{
 const {entry,db,pool}=await harness(t);
 const b01=await entry(shift1,'B01');
 const image=drawCard({seed:21,writing:'OLD'}),hash=createHash('sha256').update(image).digest('hex');
 const withImage=randomUUID(),withoutImage=randomUUID();
 await db.query("INSERT INTO mis_scan_cards(id,batch_id,ordinal,filename,image,image_hash,status) VALUES($1,$2,1,'old.png',$3,$4,'review')",[withImage,b01.id,image,hash]);
 await db.query("INSERT INTO mis_scan_cards(id,batch_id,ordinal,filename,image,image_hash,status,image_blob_key) VALUES($1,$2,2,'blob.png',NULL,'x','review','missing/blob')",[withoutImage,b01.id]);
 const done=await backfillScanFingerprints(pool,{imageStorage:{hydrate:async()=>{throw Error('blob missing')}},log:{log(){},error(){}}});
 assert.equal(done,1);
 const expected=await fingerprintScanImage(image);
 const rows=Object.fromEntries((await db.query('SELECT id,fingerprint FROM mis_scan_cards WHERE batch_id=$1',[b01.id])).rows.map(r=>[r.id,r.fingerprint]));
 assert.equal(rows[withImage].version,expected.version);assert.equal(rows[withImage].up,expected.up);
 assert.equal(rows[withoutImage].version,0);assert.match(rows[withoutImage].error,/blob missing/);
 assert.equal(await backfillScanFingerprints(pool,{log:{log(){},error(){}}}),0,'nothing left to do');
});

test('grouped image checks match individual checks for ties, rejected cards and deleted entries',async t=>{
 const {db,entry}=await harness(t);
 const a=await entry(shift1,'Earlier'),b=await entry(shift2,'Current');
 const insert=async(batch,ordinal,hash,status)=>{
  const id='00000000-0000-4000-8000-'+String(ordinal).padStart(12,'0');
  return (await db.query(`INSERT INTO mis_scan_cards(id,batch_id,ordinal,filename,image,image_hash,status,created_at)
   VALUES($1,$2,$3,'test.png',$4,$5,$6,'2026-12-01 06:00:00+00') RETURNING *`,[id,batch.id,ordinal,Buffer.from('test'),hash,status])).rows[0];
 };
 await insert(a,1,'same','review');
 await insert(a,2,'ignored','rejected');
 const rows=[await insert(b,3,'same','review'),await insert(b,4,'ignored','review'),await insert(b,5,'unique','review')];
 await insert(a,6,'unique','review');
 async function verify(expected){
  const group=await preloadDuplicateChecks(db,b,rows);
  for(const [index,row] of rows.entries()){
   const result=await group.image(row);
   assert.equal(result,expected[index]);assert.equal(result,Boolean(await findEarlierImageDuplicate(db,row)));
  }
 }
 await verify([true,false,false]);
 await db.query(`UPDATE mis_scan_batches SET expected_context=expected_context||'{"deletedScanEntry":true}'::jsonb WHERE id=$1`,[a.id]);
 await verify([false,false,false]);
});
