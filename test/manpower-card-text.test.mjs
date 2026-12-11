import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {slimCards} from '../server/routes/manpower-report-api.mjs';
import {buildManpowerWeek} from '../server/rules/manpower-week.mjs';

test('weekly text read preserves bigint IDs, ordering, fields and SQL site/date/deletion filters',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE mis_log_books(id BIGINT,book_no TEXT,book_type TEXT,book_date DATE,site TEXT,asset_id BIGINT,data JSONB,deleted_at TIMESTAMPTZ)');
 await db.exec(`CREATE TABLE mis_vlb_batches(id UUID PRIMARY KEY,deleted_at TIMESTAMPTZ);
  CREATE TABLE mis_elb_batch_entries(batch_id UUID,logbook_id BIGINT);`);
 for(const [id,site,date,deleted] of [['9007199254740993','Sasti OC','2026-11-10',null],['2','Sasti OC','2026-11-10',null],['3','Jayant OC','2026-11-10',null],['4','Sasti OC','2026-11-09',null],['5','Sasti OC','2026-11-10','2026-11-11']]){
  await db.query("INSERT INTO mis_log_books VALUES($1::bigint,$1::text,'vehicle',$2,$3,$1::bigint,$4,$5)",[id,date,site,JSON.stringify({employeeId:'21',privateExtra:'omit',trips:[{tripCount:2}]}),deleted]);
 }
 const range={contextFrom:'2026-11-10',contextTo:'2026-11-10'},fields=['employeeId','trips'];
 const rows=await slimCards(db,range,['Sasti OC'],fields);
 const text=await slimCards(db,range,['Sasti OC'],fields,{asText:true});
 // pg returns int8 as text; PGlite uses numbers/bigints for its row mode.
 assert.equal(typeof text,'string');assert.deepEqual(JSON.parse(text),rows.map(row=>({...row,id:String(row.id),asset_id:String(row.asset_id)})));
 assert.deepEqual(JSON.parse(text).map(r=>r.id),['2','9007199254740993']);
 assert.ok(!text.includes('privateExtra'));
 assert.equal(await slimCards(db,range,[],fields,{asText:true}),'[]');
});

test('HTTP-side text read never parses its card payload and still enforces the card ceiling',async()=>{
 const query=async()=>({rows:[{card_count:1,cards_json:'opaque database JSON'}]});
 const range={contextFrom:'2026-11-10',contextTo:'2026-11-10'};
 assert.equal(await slimCards({query},range,null,[],{asText:true}),'opaque database JSON');
 await assert.rejects(slimCards({query:async()=>({rows:[{card_count:50001,cards_json:'opaque'}]})},range,null,[],{asText:true}),e=>e.status===400);
});

test('worker-side site filter excludes unauthorized card payloads before building',()=>{
 const input={rowsJson:JSON.stringify([{id:'1',site:'Jayant OC',book_type:'vehicle',data:{bookDate:'2026-11-10',location:'Jayant OC'}}]),mastersJson:JSON.stringify({assets:[],employees:[],shifts:[]}),attendance:[],batches:[],filters:{from:'2026-11-10',to:'2026-11-10'},view:'category-cards',scope:{sites:['sasti ob']}};
 assert.deepEqual(buildManpowerWeek(input),buildManpowerWeek({...input,rowsJson:'[]'}));
});
