// A new card opens at the reading its machine's previous card closed at (7 Dec 2026): the previous card closed at 100,
// so the new card starts at 100, not 105.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {previousReadings,sameReading,registerPreviousReadings,PREVIOUS_READINGS_SQL} from '../shared/previous-readings.mjs';
import {fillVlbScanOpeningMeters} from '../server/rules/vlb-scan-opening-meters.mjs';

let serial=0;
const card=(date,data,{site='Site A'}={})=>({id:++serial,book_no:'B-'+serial,book_date:date,site,data:{bookDate:date,...data}});

test('the previous card is the latest by date and shift, never by save time',()=>{
 const cards=[
  card('2026-12-03',{bookShiftCode:'S3',openingKmr:30,closingKmr:100,openingHmr:2303,closingHmr:2310.5}),
  card('2026-12-03',{bookShiftCode:'S1',openingKmr:0,closingKmr:12,openingHmr:2289.5,closingHmr:2296}),
  // Saved last, but worked in the middle shift.
  card('2026-12-03',{bookShiftCode:'S2',openingKmr:12,closingKmr:30,openingHmr:2296,closingHmr:2303}),
  // A later shift of the card's own date and a later date are not previous.
  card('2026-12-04',{bookShiftCode:'S2',openingKmr:140,closingKmr:150,openingHmr:2320,closingHmr:2325}),
  card('2026-12-05',{bookShiftCode:'S1',openingKmr:150,closingKmr:160,openingHmr:2325,closingHmr:2330})
 ];
 const answer=previousReadings({kind:'vehicle',bookDate:'2026-12-04',shift:'I'},cards);
 assert.equal(answer.previous.openingKmr.value,100);
 assert.equal(answer.previous.openingHmr.value,2310.5);
 assert.equal(answer.previous.openingKmr.bookNo,cards[0].book_no);
 assert.deepEqual(answer.cards.map(row=>row.shift),['S3','S2','S1']);
 assert.equal(sameReading(105,answer.previous.openingKmr.value),false);
 assert.equal(sameReading('100.0',answer.previous.openingKmr.value),true);
});

test('a card of the same date and shift saved earlier counts, and the highest closing is the latest',()=>{
 const cards=[card('2026-12-04',{bookShiftCode:'S1',openingHmr:100,closingHmr:104}),card('2026-12-04',{bookShiftCode:'S1',openingHmr:104,closingHmr:107}),card('2026-12-03',{bookShiftCode:'S3',openingHmr:95,closingHmr:100})];
 assert.equal(previousReadings({kind:'equipment',bookDate:'2026-12-04',shift:'S1'},cards).previous.openingHmr.value,107);
 // Without a shift only earlier dates are previous.
 assert.equal(previousReadings({kind:'equipment',bookDate:'2026-12-04',shift:''},cards).previous.openingHmr.value,100);
});

test('readings that say nothing about the meter are skipped',()=>{
 const idle=[card('2026-12-03',{bookShiftCode:'S3',shiftStatus:'idle',openingHmr:0,closingHmr:0}),card('2026-12-03',{bookShiftCode:'S2',shiftStatus:'working',openingHmr:111,closingHmr:118})];
 assert.equal(previousReadings({kind:'equipment',bookDate:'2026-12-04',shift:'S1'},idle).previous.openingHmr.value,118);
 const blankKmr=[card('2026-12-03',{bookShiftCode:'S3',openingKmr:'',closingKmr:'',openingHmr:5,closingHmr:9}),card('2026-12-03',{bookShiftCode:'S2',openingKmr:40,closingKmr:52,openingHmr:1,closingHmr:5})];
 const answer=previousReadings({kind:'lmv',bookDate:'2026-12-04',shift:'D'},blankKmr);
 assert.equal(answer.previous.openingHmr.value,9);
 assert.equal(answer.previous.openingKmr.value,52);
 assert.deepEqual(previousReadings({kind:'vehicle',bookDate:'2026-12-04',shift:'S1'},[]),{cards:[],previous:{}});
});

test('a Drill Log Book answers both of its meters',()=>{
 const cards=[card('2026-12-03',{shiftPeriod:'night',compressorOpening:80,compressorClosing:88,machineOpening:116,machineClosing:125}),card('2026-12-03',{shiftPeriod:'day',compressorOpening:72,compressorClosing:80,machineOpening:105,machineClosing:116})];
 const answer=previousReadings({kind:'dlb',bookDate:'2026-12-04',shift:'day'},cards);
 assert.equal(answer.previous.machineOpening.value,125);
 assert.equal(answer.previous.compressorOpening.value,88);
});

test('the route reads one machine across sites, leaves out deleted cards and the card itself, and checks the site',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE mis_log_books(id bigserial PRIMARY KEY,book_no text,book_type text,book_date date,site text,asset_id bigint,data jsonb,deleted_at timestamptz)');
 await db.exec("CREATE TABLE mis_vlb_batches(id text PRIMARY KEY,deleted_at timestamptz); INSERT INTO mis_vlb_batches VALUES ('active-batch',NULL),('deleted-batch',now())");
 const save=(type,date,site,asset,data,deleted=false)=>db.query('INSERT INTO mis_log_books(book_no,book_type,book_date,site,asset_id,data,deleted_at) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id',['N-'+(++serial),type,date,site,asset,JSON.stringify({bookDate:date,...data}),deleted?new Date():null]);
 await save('equipment','2026-12-02','Site B',7,{batchId:'active-batch',bookShiftCode:'S3',openingHmr:90,closingHmr:100});
 await save('equipment','2026-12-03','Site A',7,{batchId:'deleted-batch',bookShiftCode:'S2',openingHmr:100,closingHmr:999});
 await save('equipment','2026-12-03','Site A',7,{bookShiftCode:'S1',openingHmr:100,closingHmr:105},true);
 await save('equipment','2026-12-03','Site A',8,{bookShiftCode:'S1',openingHmr:1,closingHmr:999});
 await save('vehicle','2026-12-03','Site A',7,{bookShiftCode:'S1',openingHmr:1,closingHmr:888});
 const own=(await save('equipment','2026-12-04','Site A',7,{bookShiftCode:'S1',openingHmr:105,closingHmr:110})).rows[0].id;
 let handler;const asserted=[];
 registerPreviousReadings({get:(path,...handlers)=>{assert.equal(path,'/api/log-book-previous-readings');handler=handlers.at(-1);}},{pool:db,access:[],ensureBooks:async()=>{},assertSite:(req,site)=>{asserted.push(site);if(site!=='Site A')throw Object.assign(new Error('This location is not assigned to your login.'),{status:403});}});
 const ask=async query=>{const res={code:200,set(){return res},status(code){res.code=code;return res},json(body){res.body=body;return res}};await handler({query},res,error=>{throw error});return res;};
 const answer=await ask({kind:'equipment',assetId:'7',bookDate:'2026-12-04',shift:'S1',location:'Site A',excludeId:String(own)});
 assert.equal(answer.code,200);
 assert.equal(answer.body.previous.openingHmr.value,100);
 assert.equal(answer.body.previous.openingHmr.site,'Site B');
 assert.equal(answer.body.cards.length,1);
 assert.deepEqual(asserted,['Site A']);
 assert.equal((await ask({kind:'equipment',assetId:'7',bookDate:'2026-12-04',location:'Site C'})).code,403);
 assert.equal((await ask({kind:'pump',assetId:'7',bookDate:'2026-12-04',location:'Site A'})).code,400);
 assert.equal((await ask({kind:'equipment',assetId:'7 OR 1=1',bookDate:'2026-12-04',location:'Site A'})).code,400);
 assert.match(PREVIOUS_READINGS_SQL,/deleted_at IS NULL/);
});

test('a carried scan opening follows the previous card when its closing is corrected',async()=>{
 let closing=105;
 const readRows=async()=>[{date:'2026-12-03',bookShiftCode:'S3',openingKmr:closing,openingHmr:50}];
 const fill=draft=>fillVlbScanOpeningMeters(null,draft,{sites:null,extraction:{},readRows});
 const first=await fill({assetId:'1',location:'Site A',bookDate:'2026-12-04',cardShift:'I',openingKmr:'',openingHmr:'',closingKmr:'',closingHmr:''});
 assert.equal(first.openingKmr,105);
 closing=100;
 const second=await fill(first);
 assert.equal(second.openingKmr,100);
 assert.equal(second.openingHmr,50);
 assert.equal(second.openingMeterCarryover.values.openingKmr,100);
 // An opening the user typed is theirs and is left alone.
 assert.equal((await fill({...second,openingKmr:'101'})).openingKmr,'101');
});

test('the four manual screens fill a blank opening and show the previous readings',()=>{
 const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
 for(const file of ['log-book-form.jsx','drill-log-book.jsx','vlb-fleet-stepper.jsx']){
  const source=read(file);
  assert.match(source,/useOpeningFromPrevious\(previousReadings,form,/,file);
  assert.match(source,/<PreviousReadings result=\{previousReadings\}/,file);
 }
 assert.match(read('log-book-form.jsx'),/enabled:editing&&!saved&&!initialRecord&&!inlineEdit&&!form\.scanCardId/);
 assert.match(readFileSync(new URL('../server/routes/log-book.mjs',import.meta.url),'utf8'),/registerPreviousReadings\(app,\{pool,access:\[requireSession,batchScope\]/);
});
