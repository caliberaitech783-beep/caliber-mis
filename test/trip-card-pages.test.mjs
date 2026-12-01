import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {randomUUID} from 'node:crypto';
import {insertLogBook,registerLogBooks,resolveLogBookData,joinVlbCardSheet} from '../server/routes/log-book.mjs';
import {findVlbSheetTarget} from '../server/rules/vlb-duplicate-card.mjs';
import {joinSheetTrips,savedCardPages,tagSheetTrips,tripSourceFields} from '../shared/trip-card-sheet.mjs';
import {prepareVlbFixture} from './operational-fixture.mjs';

// Owner's brief "MIS - five errors and prevention rules" (1 Dec 2026), errors 2 and 3: a card written on several
// sheets keeps its pages in page order whatever order they were uploaded in (from 1 December 2026, Shift A, by duty
// date), every trip remembers its page and printed row, and the saved card shows every page, page 1 first.
process.env.VLB_TWO_STAGE_BATCHES='0';

const permutations=list=>list.length<2?[list]:list.flatMap((item,i)=>permutations([...list.slice(0,i),...list.slice(i+1)]).map(rest=>[item,...rest]));
const PAGE_TRIPS={1:['05:30','06:10'],2:['08:10'],3:['10:20']};
const pageTrips=page=>PAGE_TRIPS[page].map((at,i)=>({equipmentName:'VPC28',loadingTime:at,unloadingTime:at.replace(/:(\d)0$/,':$15'),tripCount:1,rowNumber:i+1}));

test('every upload order of a three-page and a two-page card joins in page order',()=>{
 for(const [total,orders] of [[3,permutations([1,2,3])],[2,permutations([1,2])]]){
  for(const order of orders){
   const [first,...later]=order;
   let saved={tripCardSheet:first+'/'+total,trips:tagSheetTrips(pageTrips(first),{sheetNo:first}),joinedSheets:[]};
   for(const page of later){
    const trips=joinSheetTrips(saved,tagSheetTrips(pageTrips(page),{sheetNo:page}),page);
    assert.ok(trips,order.join('→'));
    saved={...saved,trips,joinedSheets:[...saved.joinedSheets,{sheet:page+'/'+total}]};
   }
   const expected=[1,2,3].slice(0,total).flatMap(page=>PAGE_TRIPS[page]);
   assert.deepEqual(saved.trips.map(trip=>trip.loadingTime),expected,order.join('→'));
   assert.deepEqual(saved.trips.map(trip=>trip.sourceRow),[1,2,3].slice(0,total).flatMap(page=>PAGE_TRIPS[page].map((_,i)=>i+1)));
  }
 }
});

test('saved trips that cannot be placed on their pages keep the earlier joining',()=>{
 // Two pages already joined before trips carried their page: no guess.
 assert.equal(joinSheetTrips({tripCardSheet:'1/3',joinedSheets:[{sheet:'3/3'}],trips:[{loadingTime:'05:30'},{loadingTime:'10:20'}]},pageTrips(2),2),null);
 // One page held: its untagged trips are that page.
 assert.deepEqual(joinSheetTrips({tripCardSheet:'2/2',trips:[{loadingTime:'08:10'}]},pageTrips(1),1).map(trip=>trip.sourceSheet),[1,1,2]);
 // A saved card whose box was never read is page 1.
 assert.deepEqual(joinSheetTrips({trips:[{loadingTime:'05:30'}]},pageTrips(2),2).map(trip=>trip.sourceSheet),[1,2]);
});

test('a trip keeps its scan, page and printed row; junk is dropped',()=>{
 const id=randomUUID();
 assert.deepEqual(tripSourceFields({rowNumber:2,sourceSheet:1,sourceScanId:id}),{sourceScanId:id,sourceSheet:1,sourceRow:2});
 assert.deepEqual(tripSourceFields({rowNumber:'x',sourceSheet:12,sourceScanId:'nope'}),{});
});

test('pages show in page order, page 1 first, whichever sheet was saved first',()=>{
 const [a,b,c]=[randomUUID(),randomUUID(),randomUUID()];
 // The V410 card at Jayant: page 2 was saved first, page 1 joined later.
 const v410=savedCardPages({scanCardId:b,tripCardSheet:'2/2',joinedSheets:[{sheet:'1/2',scanCardId:a}]});
 assert.deepEqual(v410.map(page=>[page.scanCardId,page.page,page.label]),[[a,1,'Page 1 of 2'],[b,2,'Page 2 of 2']]);
 assert.deepEqual(savedCardPages({scanCardId:c,tripCardSheet:'3/3',joinedSheets:[{sheet:'1/3',scanCardId:a},{sheet:'2/3',scanCardId:b}]}).map(page=>page.scanCardId),[a,b,c]);
 assert.deepEqual(savedCardPages({scanCardId:a}).map(page=>page.label),['Original scan']);
 assert.deepEqual(savedCardPages({}),[]);
});

async function harness(t){
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE master_records(id BIGINT PRIMARY KEY,master_name TEXT,record_data JSONB)');
 const masters=[
  [1,'Equipment master',{category:'Vehicle',door:'V07',currentLocation:'Sasti OC',equipmentName:'Tipper'}],
  [2,'C-Dir Employee master',{employee:'Driver',employeeId:'EMP1',site:'Sasti OC'}],
  [3,'Shift Master',{site:'Sasti OC',shiftName:'Shift A',shiftCode:'I'}],
  [10,'Users & employees',{login:'alice',userType:'Mobile User',userGroup:'MIS User',site:'Sasti OC'}],
  [30,'Equipment master',{category:'Equipment',door:'VPC28',currentLocation:'Sasti OC'}],
 ];
 for(const [id,name,row] of masters)await db.query('INSERT INTO master_records VALUES($1,$2,$3)',[id,name,JSON.stringify(row)]);
 const query=(sql,args)=>!args&&sql.includes(';')?db.exec(sql):db.query(sql,args);
 const pool={query,connect:async()=>({query,release(){}})};
 const app=express();app.use(express.json());
 const requireSession=(req,res,next)=>{const login=req.headers.authorization;if(!login)return res.status(401).json({error:'Sign in'});req.session={login,role:'super',permissions:{adminLevel:'Admin',separateMisCredentials:true,misDesktopAccess:['Vehicle Log Book']}};next()};
 registerLogBooks(app,{pool,requireSession,requireAdministrator:(_req,_res,next)=>next(),getSiteScope:async()=>({sites:['sasti ob']})});
 app.use((e,req,res,next)=>res.status(500).json({error:e.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.on('listening',resolve));t.after(()=>{server.closeAllConnections();server.close()});
 const call=async path=>{const r=await fetch(`http://127.0.0.1:${server.address().port}`+path,{headers:{Authorization:'alice'}});return{status:r.status,type:r.headers.get('content-type'),body:r.headers.get('content-type')?.includes('json')?await r.json():Buffer.from(await r.arrayBuffer())}};
 assert.equal((await call('/api/log-books/options')).status,200);
 return {db,call};
}
const base={location:'Sasti OC',assetId:1,employeeId:2,shiftId:3,cardShift:'I',shiftHours:8,openingKmr:1000,closingKmr:1010,openingHmr:100,closingHmr:106,manualBreakdownHours:0,timeMode:'with',aFormNo:'2266'};
async function uploadInOrder(db,bookDate,order,total=3,trips=pageTrips){
 const input={...base,bookDate};
 const sheet=async page=>({...(await resolveLogBookData(db,'vehicle',{...input,trips:trips(page)})),scanCardId:randomUUID(),scanCardNumber:'2266',tripCardSheet:page+'/'+total});
 const [first,...later]=order;
 const firstSheet=await sheet(first);
 let record=await insertLogBook(db,'vehicle',firstSheet,randomUUID(),'alice');
 const scans={[first]:firstSheet.scanCardId};
 for(const page of later){
  const next=await sheet(page);scans[page]=next.scanCardId;
  record=await joinVlbCardSheet(db,await findVlbSheetTarget(db,next),next,{actor:'alice'});
 }
 return {record,scans};
}

test('December: the middle sheet uploaded last joins in page order instead of being refused',async t=>{
 for(const order of [[1,3,2],[3,1,2],[2,3,1]]){
  const {db}=await harness(t);
  await prepareVlbFixture(db,{...base,bookDate:'2026-12-01'},'alice');
  const {record,scans}=await uploadInOrder(db,'2026-12-01',order);
  assert.deepEqual(record.data.trips.map(trip=>trip.loadingTime),['05:30','06:10','08:10','10:20'],order.join('→'));
  assert.deepEqual(record.data.trips.map(trip=>[trip.sourceSheet,trip.sourceRow,trip.sourceScanId]),[[1,1,scans[1]],[1,2,scans[1]],[2,1,scans[2]],[3,1,scans[3]]]);
 }
});

test('December: a genuine overlap between pages still blocks the save',async t=>{
 const {db}=await harness(t);
 await prepareVlbFixture(db,{...base,bookDate:'2026-12-02'},'alice');
 const overlapping=page=>page===2?[{equipmentName:'VPC28',loadingTime:'10:25',unloadingTime:'10:40',tripCount:1,rowNumber:1}]:pageTrips(page);
 await assert.rejects(()=>uploadInOrder(db,'2026-12-02',[1,3,2],3,overlapping),error=>error.status>=400);
});

test('November cards keep the earlier joining: 1 → 3 → 2 is still refused, 30 November included',async t=>{
 const {db}=await harness(t);
 await prepareVlbFixture(db,{...base,bookDate:'2026-11-30'},'alice');
 await assert.rejects(()=>uploadInOrder(db,'2026-11-30',[1,3,2]),error=>error.status>=400);
});

test('the saved card serves every page in page order, page 1 by default',async t=>{
 const {db,call}=await harness(t);
 await prepareVlbFixture(db,{...base,bookDate:'2026-12-03'},'alice');
 const {record,scans}=await uploadInOrder(db,'2026-12-03',[2,1],2);
 await db.exec('CREATE TABLE IF NOT EXISTS mis_scan_cards(id UUID PRIMARY KEY,logbook_id BIGINT,image BYTEA,image_blob_key TEXT,image_hash TEXT)');
 const insertScan=(id,bytes)=>db.query('INSERT INTO mis_scan_cards(id,logbook_id,image) VALUES($1,$2,$3)',[id,record.id,Buffer.from(bytes)]);
 // Small JPEG-looking payloads: page 1 and page 2 are told apart by their last byte.
 await insertScan(scans[1],[0xff,0xd8,0xff,0xe0,1]);await insertScan(scans[2],[0xff,0xd8,0xff,0xe0,2]);
 const pages=await call(`/api/log-books/vehicle/${record.id}/source-pages`);
 assert.equal(pages.status,200,JSON.stringify(pages.body));
 assert.deepEqual(pages.body.pages.map(page=>[page.page,page.label]),[[1,'Page 1 of 2'],[2,'Page 2 of 2']]);
 assert.equal((await call(`/api/log-books/vehicle/${record.id}/source-image`)).body.at(-1),1,'page 1 opens first although page 2 was saved first');
 assert.equal((await call(`/api/log-books/vehicle/${record.id}/source-image?page=2`)).body.at(-1),2);
 assert.equal((await call(`/api/log-books/vehicle/${record.id}/source-image?page=3`)).status,404);
 // A page whose scan is no longer posted to this card is not served.
 await db.query('UPDATE mis_scan_cards SET logbook_id=NULL WHERE id=$1',[scans[2]]);
 assert.deepEqual((await call(`/api/log-books/vehicle/${record.id}/source-pages`)).body.pages.map(page=>page.page),[1]);
 assert.equal((await call(`/api/log-books/vehicle/${record.id}/source-image?page=2`)).status,404);
});
