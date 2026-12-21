import test from 'node:test';
import assert from 'node:assert/strict';
import {normalise,buildOperationReport} from '../src/operations-report-model.mjs';
import {operationsStepRecord,OPERATIONS_RECORD_FIELDS} from '../server/services/operations-day-store.mjs';
const card=(data={},kind='equipment')=>({id:537,book_no:'CAL/ELB/30-11-26/537',book_type:kind,data:{bookDate:'2026-11-30',location:'Jayant OC',openingHmr:20570,closingHmr:20575,fleetTrips:27,totalTrips:0,completedTrips:0,remark:'',statusReason:'Waiting for loading',...data}});
test('ELB register reads fleet trips and status remarks from full and stored records',()=>{
 const source=card();
 for(const record of [source,operationsStepRecord(source)]){
  const row=buildOperationReport('equipment',normalise([record])).rows[0];
  assert.deepEqual(row.slice(-3),[5,27,'Waiting for loading']);
 }
 assert.ok(OPERATIONS_RECORD_FIELDS.includes('fleetTrips'));
 assert.ok(OPERATIONS_RECORD_FIELDS.includes('statusReason'));
});
test('ELB preserves explicit zero trips and typed remarks, with legacy trip fallback',()=>{
 assert.equal(normalise([card({fleetTrips:0,totalTrips:9,remark:'Operator note'})])[0].tripsTotal,0);
 assert.equal(normalise([card({remark:'Operator note'})])[0].remark,'Operator note');
 assert.equal(normalise([card({fleetTrips:undefined,completedTrips:undefined,totalTrips:9})])[0].tripsTotal,9);
 assert.equal(normalise([card({remark:'  '})])[0].remark,'Waiting for loading');
});
test('vehicle completion and remarks keep their existing meaning',()=>{
 const source=card({completedTrips:3,remark:'Driver note'},'vehicle');
 for(const record of [source,operationsStepRecord(source)]){
  const row=normalise([record])[0];assert.equal(row.tripsTotal,3);assert.equal(row.remark,'Driver note');
 }
});

// 21 Dec 2026: the register showed 0 trips for excavators. An ELB entered from ELB Manual or ELB Scan carries no copy of
// its machine's trips, and a copy made from the fleet list goes stale when tipper cards change. The reading now takes
// the batch's own figure (counted from the tipper cards) for stored and live days alike.
import {PGlite} from '@electric-sql/pglite';
import {OPERATIONS_DAY_STORE_SCHEMA,operationsDayRecords,operationsDayStoreSweep,withElbBatchTrips,elbBatchTrips} from '../server/services/operations-day-store.mjs';
const SITE='Sasti OC',DAY='2026-12-02';
async function database(t,{batchTables=true}={}){
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`CREATE TABLE mis_log_books(id BIGSERIAL PRIMARY KEY,book_no TEXT,book_type TEXT NOT NULL,book_date DATE NOT NULL,site TEXT NOT NULL,asset_id BIGINT NOT NULL,
   data JSONB NOT NULL,deleted_at TIMESTAMPTZ,revision INTEGER NOT NULL DEFAULT 1);
  CREATE TABLE mis_vlb_batches(id BIGSERIAL PRIMARY KEY,name TEXT,site TEXT,book_date DATE,shift TEXT,stage TEXT,closed_at TIMESTAMPTZ,closure_revision INTEGER NOT NULL DEFAULT 0,
   deleted_at TIMESTAMPTZ,archived_at TIMESTAMPTZ);
  CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB);`+OPERATIONS_DAY_STORE_SCHEMA
  +(batchTables?`CREATE TABLE mis_elb_batch_entries(batch_id BIGINT,logbook_id BIGINT PRIMARY KEY,snapshot JSONB);
  CREATE TABLE mis_vlb_batch_fleet(batch_id BIGINT,asset_id BIGINT,trips INTEGER NOT NULL DEFAULT 0,logbook_id BIGINT,PRIMARY KEY(batch_id,asset_id));`:''));
 for(const [code,name] of [['A','Shift A'],['B','Shift B'],['C','Shift C']])await db.query("INSERT INTO master_records(master_name,record_data) VALUES('Shift Master',$1::jsonb)",[JSON.stringify({site:SITE,shiftCode:code,shiftName:name,status:'Active'})]);
 const client={query:(sql,params)=>db.query(sql,params),release(){}};
 return {db,client,pool:{connect:async()=>client,query:client.query}};
}
const elb=async(db,asset,data={})=>(await db.query("INSERT INTO mis_log_books(book_no,book_type,book_date,site,asset_id,data) VALUES($1,'equipment',$2,$3,$4,$5::jsonb) RETURNING id",
 ['CAL/ELB/'+asset+'/'+Math.random().toString(36).slice(2,7),DAY,SITE,asset,JSON.stringify({bookDate:DAY,location:SITE,assetId:String(asset),door:'E'+asset,openingHmr:100,closingHmr:107,...data})])).rows[0].id;
const tripsOf=async(client,useStore=true)=>Object.fromEntries(normalise((await operationsDayRecords(client,{from:DAY,to:DAY},{useStore})).records).filter(r=>r.kind==='equipment').map(r=>[r.id,r.tripsTotal]));

test('an ELB card shows its machine trips from the batch, however it was entered, on live and stored days',async t=>{
 const {db,client,pool}=await database(t);
 const batchId=(await db.query("INSERT INTO mis_vlb_batches(name,site,book_date,shift,stage,closed_at,closure_revision) VALUES('b',$1,$2,'C','closed',$3,1) RETURNING id",[SITE,DAY,DAY+'T23:00:00Z'])).rows[0].id;
 for(const shift of ['A','B'])await db.query("INSERT INTO mis_vlb_batches(name,site,book_date,shift,stage,closed_at,closure_revision) VALUES('b',$1,$2,$3,'closed',$4,1)",[SITE,DAY,shift,DAY+'T23:00:00Z']);
 const manual=await elb(db,11);                              // ELB Manual: no copy on the card
 const stale=await elb(db,12,{fleetTrips:3,entrySource:'batch-fleet'}); // copy made before the tipper cards were complete
 const first=await elb(db,13),relief=await elb(db,13);       // two cards of one machine in the shift
 const loose=await elb(db,14,{fleetTrips:5});                // in no batch: keeps its own
 for(const id of [manual,stale,first,relief])await db.query('INSERT INTO mis_elb_batch_entries(batch_id,logbook_id) VALUES($1,$2)',[batchId,id]);
 for(const [asset,trips] of [[11,42],[12,30],[13,18]])await db.query('INSERT INTO mis_vlb_batch_fleet(batch_id,asset_id,trips) VALUES($1,$2,$3)',[batchId,asset,trips]);
 const expected={[manual]:42,[stale]:30,[first]:18,[relief]:0,[loose]:5};
 assert.deepEqual(await tripsOf(client,false),expected,'live read');
 await operationsDayStoreSweep({pool,now:()=>Date.parse('2026-12-20T06:00:00Z'),log:{error(){}}}).runOnce({all:true});
 const stored=await operationsDayRecords(client,{from:DAY,to:DAY});
 assert.equal(stored.stored,1,'the day is read from the store');
 assert.deepEqual(await tripsOf(client),expected,'stored day');
 // A tipper card changed later: the batch figure moves, no card and no stored day is rewritten, the register follows.
 await db.query('UPDATE mis_vlb_batch_fleet SET trips=45 WHERE asset_id=11');
 assert.equal((await operationsDayRecords(client,{from:DAY,to:DAY})).stored,1);
 assert.equal((await tripsOf(client))[manual],45);
 const row=buildOperationReport('equipment',normalise((await operationsDayRecords(client,{from:DAY,to:DAY})).records)).rows.find(r=>r.includes('E11'));
 assert.equal(row.at(-2),45,'Trips column of the Equipment Logbook Register');
});
test('without the batch tables the reading is as before, and other books are never touched',async t=>{
 const {db,client}=await database(t,{batchTables:false});
 const id=await elb(db,21,{fleetTrips:7});
 assert.deepEqual(await elbBatchTrips(client,{from:DAY,to:DAY}),[]);
 assert.deepEqual(await tripsOf(client,false),{[id]:7});
 const vehicle={id:'9',book_type:'vehicle',data:{completedTrips:4}};
 withElbBatchTrips([vehicle],[['9',99]]);
 assert.equal(vehicle.data.completedTrips,4);
});
