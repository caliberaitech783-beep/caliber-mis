import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {scanValidationClient} from '../server/rules/scan-validation-cache.mjs';
import {activeBookReader} from '../shared/active-log-books.mjs';
import {METER_NEIGHBOUR_SQL} from '../server/rules/vlb-meter-continuity.mjs';
import {readFileSync} from 'node:fs';
import {repeatedOriginal} from '../shared/scan-pdf-render.mjs';

test('entry checks share vehicle history without mixing vehicles, dates, exclusions or visibility',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE mis_log_books(id INT,book_no TEXT,book_type TEXT,book_date DATE,asset_id BIGINT,deleted_at TIMESTAMPTZ,data JSONB)');
 for(const [id,asset,date,deleted,data] of [[1,1,'2026-12-01',null,{}],[2,2,'2026-12-01',null,{}],[3,3,'2026-12-01',null,{}],[4,1,'2026-12-01','2026-12-02',{}],[5,1,'2026-11-01',null,{}],[6,1,'2026-12-01',null,{permanentlyDeleted:'true'}]])await db.query('INSERT INTO mis_log_books VALUES($1,$2,$3,$4,$5,$6,$7)',[id,'VLB/'+id,'vehicle',date,asset,deleted,data]);
 let reads=0;
 const client={query:(sql,args)=>{if(sql.includes('SELECT id,book_no,data'))reads++;return db.query(sql,args)}};
 const grouped=activeBookReader(scanValidationClient(client,{assetIds:['1','2','2','bad']}));
 const direct=activeBookReader(db);
 const together=await Promise.all([1,2].map(asset=>grouped.query(METER_NEIGHBOUR_SQL,[asset,'2026-12-01',null])));
 assert.equal(reads,1,'concurrent checks share the in-flight history read');
 together[0].rows[0].data.changed=true;
 for(const asset of [1,2,1,2]){
  const actual=await grouped.query(METER_NEIGHBOUR_SQL,[asset,'2026-12-01',null]);
  const expected=await direct.query(METER_NEIGHBOUR_SQL,[asset,'2026-12-01',null]);
  assert.deepEqual(actual.rows,expected.rows);
  assert.ok(actual.rows.every(row=>!Object.hasOwn(row,'__scan_asset_id')));
 }
 assert.equal(reads,1,'two checks on each of two vehicles take one history query');
 assert.deepEqual((await grouped.query(METER_NEIGHBOUR_SQL,[1,'2026-12-01',1])).rows,[]);
 assert.equal(reads,2,'an exclusion has its own snapshot');
 await grouped.query(METER_NEIGHBOUR_SQL,[1,'2026-11-01',null]);assert.equal(reads,3);
 await grouped.query(METER_NEIGHBOUR_SQL,[3,'2026-12-01',null]);assert.equal(reads,4,'a vehicle outside the entry falls back to a direct read');
 await db.query("INSERT INTO mis_log_books VALUES(7,'NEW','vehicle','2026-12-01',1,NULL,'{}')");
 const fresh=activeBookReader(scanValidationClient(client,{assetIds:['1','2']}));
 assert.equal((await fresh.query(METER_NEIGHBOUR_SQL,[1,'2026-12-01',null])).rows.length,2,'another request reads fresh saved cards');
 const save=scanValidationClient(client);await save.query(METER_NEIGHBOUR_SQL,[1,'2026-12-01',null]);await save.query(METER_NEIGHBOUR_SQL,[1,'2026-12-01',null]);
 assert.equal(reads,7,'save checks do not opt into history reuse');
});

test('a successful upload is acknowledged without waiting for entry validation, and refresh failures are reported separately',async()=>{
 const source=readFileSync(new URL('../src/bulk-card-scanning.jsx',import.meta.url),'utf8');
 const tail=source.slice(source.indexOf('transferred=true;'),source.indexOf('}catch(e){setUploadStopped'));
 let transferred=false,notice='',connectionError='',resolveRead;
 const scope={repeatedOriginal,attempt:{originals:[]},load:()=>new Promise(resolve=>resolveRead=resolve),list:async()=>{throw Error('refresh offline')},id:'entry',setConnectionError:v=>connectionError=v,setNotice:v=>notice=v,scanUploadNotice:()=> 'Upload complete',addon:false,count:40,duplicateCount:0,duplicateEntries:new Set(),entryTotal:1,formatExtractionTime:()=> '1s',uploadStarted:{current:0},performance:{now:()=>1000}};
 const run=new Function(...Object.keys(scope),'return async()=>{let transferred=false;'+tail+';return transferred}')(...Object.values(scope));
 let timer;try{transferred=await Promise.race([run(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('upload waited for card validation')),100)})]);}finally{clearTimeout(timer);}
 assert.equal(transferred,true);assert.equal(notice,'Upload complete');assert.equal(connectionError,'');
 resolveRead([]);await new Promise(resolve=>setImmediate(resolve));assert.match(connectionError,/Upload complete.*refresh offline/);
});

test('a failed shared history lookup is retried and cannot poison the entry',async()=>{
 let calls=0;const client=scanValidationClient({query:async()=>{if(++calls===1)throw Error('temporary database error');return {rows:[{id:1,book_no:'ONE',data:{},__scan_asset_id:'1'}]};}},{assetIds:['1','2']});
 await assert.rejects(client.query(METER_NEIGHBOUR_SQL,[1,'2026-12-01',null]),/temporary/);
 assert.equal((await client.query(METER_NEIGHBOUR_SQL,[1,'2026-12-01',null])).rows[0].book_no,'ONE');
 assert.equal(calls,2);
});
