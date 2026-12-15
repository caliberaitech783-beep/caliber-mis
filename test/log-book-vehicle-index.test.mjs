// A card save reads its own vehicle's cards, not every site's (owner, 14 Dec 2026: card saving slows down when all
// sites work together). The speed gate counts statements on a small database and cannot see how many rows one
// statement reads; this test counts the rows, on a company-sized table with the site wall on.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {LOG_BOOK_SCHEMA} from '../server/routes/log-book.mjs';
import {initializeRowSecurity} from '../server/services/row-security.mjs';
import {activeBookReader} from '../shared/active-log-books.mjs';
import {ensureVehicleDateIndex,vehicleDateIndexState,VEHICLE_DATE_INDEX} from '../server/services/log-book-vehicle-index.mjs';
import {METER_NEIGHBOUR_SQL} from '../server/rules/vlb-meter-continuity.mjs';
import {PREVIOUS_READINGS_SQL} from '../shared/previous-readings.mjs';
import {readVlbOpeningMeterRows} from '../server/rules/vlb-scan-opening-meters.mjs';
import {findOtherVlbCards} from '../server/rules/vlb-duplicate-card.mjs';

const quiet={log:{log(){}}};
const SITES=['Sasti OC','Jayant OC','Nigahi OC','Amlohri OC','Dudhichua OC','Khadia OC'];
const VEHICLES=300,DAYS=20,CARDS=30000,DATE='2026-12-10';

// 30,000 Trip Cards: 300 vehicles of six sites over 20 days, 100 cards a vehicle, five on each date.
async function company(t,{wall=true}={}){
 const db=new PGlite();t.after(()=>db.close());
 if(wall)await db.exec('CREATE ROLE mis_app NOSUPERUSER NOBYPASSRLS;GRANT CREATE,USAGE ON SCHEMA public TO mis_app;GRANT CREATE ON DATABASE postgres TO mis_app;SET ROLE mis_app;');
 await db.exec('CREATE TABLE master_records(id BIGINT PRIMARY KEY,master_name TEXT,record_data JSONB);'+LOG_BOOK_SCHEMA);
 await db.query(`INSERT INTO mis_log_books(book_no,book_type,book_date,site,asset_id,data,request_key,created_by)
  SELECT 'VLB-'||n,'vehicle',DATE '2026-12-01'+((n/${VEHICLES})%${DAYS}),($1::text[])[1+(n%${VEHICLES})%${SITES.length}],1+n%${VEHICLES},
   jsonb_build_object('location',($1::text[])[1+(n%${VEHICLES})%${SITES.length}],'bookDate',to_char(DATE '2026-12-01'+((n/${VEHICLES})%${DAYS}),'YYYY-MM-DD'),'bookShiftCode','S'||(1+(n/(${VEHICLES}*${DAYS}))%3),'employeeId',(1000+n%900)::text,'caliberId','CMPL'||(1000+n%900)),
   gen_random_uuid(),'test' FROM generate_series(1,${CARDS}) n`,[SITES]);
 await db.exec('ANALYZE mis_log_books');
 if(wall){
  const native={query:(...args)=>db.query(...args),connect:async()=>({query:(...args)=>db.query(...args),release(){}})};
  await initializeRowSecurity(native,{enabled:true});
  // A login of one site, as a request of the app sets it on its connection.
  await db.query("SELECT set_config('mis.request_scope',jsonb_build_object('sites',jsonb_build_array(mis_security.canonical_site($1)))::text,false)",[SITES[0]]);
 }
 return db;
}
// The statement exactly as the app sends it (with the operational filter of shared/active-log-books.mjs), and the rows
// it reads from mis_log_books to answer: those it returns and those it reads and throws away.
async function rowsRead(db,run){
 let sent=null;
 const answer=await run(activeBookReader({query:(sql,args)=>{if(/\bmis_log_books\b/.test(sql)&&/^\s*(SELECT|WITH)\b/i.test(sql))sent={sql,args};return db.query(sql,args);}}));
 assert.ok(sent,'the statement was sent');
 const plan=(await db.query('EXPLAIN (ANALYZE,FORMAT JSON) '+sent.sql,sent.args)).rows[0]['QUERY PLAN'];
 let read=0,index=false;
 const walk=node=>{
  if(node['Relation Name']==='mis_log_books'||String(node['Index Name']||'').startsWith('mis_log_books'))read+=(node['Actual Rows']+(node['Rows Removed by Filter']||0)+(node['Rows Removed by Index Recheck']||0))*(node['Actual Loops']||1);
  if(node['Index Name']===VEHICLE_DATE_INDEX)index=true;
  (node.Plans||[]).forEach(walk);
 };
 walk((Array.isArray(plan)?plan:JSON.parse(plan))[0].Plan);
 return {read,index,answer};
}
const card={bookDate:DATE,assetId:'7',location:SITES[6%SITES.length],bookShiftCode:'S1'};
const STATEMENTS={
 'meter neighbours':reader=>reader.query(METER_NEIGHBOUR_SQL,[card.assetId,card.bookDate,null]),
 'previous readings':reader=>reader.query(PREVIOUS_READINGS_SQL,['vehicle',card.assetId,card.bookDate,null]),
 'opening meters':reader=>readVlbOpeningMeterRows(reader,card.assetId,card.bookDate,null),
 'one card per vehicle and shift':reader=>findOtherVlbCards(reader,card),
};

test('the vehicle index is built once and rebuilt when a build was left invalid',async t=>{
 const db=await company(t,{wall:false});
 assert.equal(await ensureVehicleDateIndex(db,quiet),true);
 assert.equal(await ensureVehicleDateIndex(db,quiet),false,'a valid index is kept');
 await db.query('UPDATE pg_index SET indisvalid=false WHERE indexrelid=$1::regclass',[VEHICLE_DATE_INDEX]);
 assert.equal(await ensureVehicleDateIndex(db,quiet),true,'an invalid index is dropped and built again');
 assert.equal((await db.query('SELECT i.indisvalid AS valid FROM pg_index i WHERE i.indexrelid=$1::regclass',[VEHICLE_DATE_INDEX])).rows[0].valid,true);
 assert.equal(vehicleDateIndexState().state,'valid');
 assert.equal(vehicleDateIndexState().usedByPlanner,true);
});

test('with the site wall on, each own-vehicle question of a save reads that vehicle\'s cards only',async t=>{
 const db=await company(t);
 const before={};
 for(const [name,run] of Object.entries(STATEMENTS))before[name]=await rowsRead(db,run);
 for(const [name,was] of Object.entries(before))assert.ok((was.answer.rows??was.answer).length>0,name+' finds cards of the vehicle');
 // Without the index a save reads the cards of every vehicle of every site for the days it asks about.
 assert.ok(before['meter neighbours'].read>10000,'the test table shows the problem: '+before['meter neighbours'].read+' rows read');
 await ensureVehicleDateIndex(db,quiet);
 assert.equal(vehicleDateIndexState().usedByPlanner,true,'the planner searches the index under the row policy');
 for(const [name,run] of Object.entries(STATEMENTS)){
  const after=await rowsRead(db,run);
  assert.equal(after.index,true,name+' is answered from the vehicle index');
  // The vehicle has 100 cards in all; a question over its 20 days reads no more than those (twice for a sub-query).
  assert.ok(after.read<=200,name+' read '+after.read+' rows');
  if(process.env.SHOW_ROWS_READ)console.log(name+': '+before[name].read+' -> '+after.read+' rows read');
  assert.deepEqual(after.answer.rows??after.answer,before[name].answer.rows??before[name].answer,name+' gives the same answer as before the index');
 }
});

test('the vehicle compared as a number finds the same cards as the text comparison did',async t=>{
 const db=await company(t,{wall:false});
 const old=async(data,recordId=null)=>(await activeBookReader(db).query(`SELECT id FROM mis_log_books WHERE book_type='vehicle' AND deleted_at IS NULL AND book_date=$1 AND asset_id::text=$2::text AND ($3::bigint IS NULL OR id<>$3::bigint) ORDER BY id`,[data.bookDate,String(data.assetId),recordId])).rows
  .map(row=>String(row.id));
 const all=async(data,recordId=null)=>{
  // Every site and shift of the day, so the comparison is of the database question and not of the filter after it.
  const found=[];
  for(const location of SITES)for(const bookShiftCode of ['S1','S2','S3'])found.push(...(await findOtherVlbCards(db,{...data,location,bookShiftCode},recordId)).map(row=>row.id));
  return found.sort((a,b)=>a-b);
 };
 for(const assetId of ['7',7,'300','0','007',' 7','7 ','-7','7.0','abc','9999999999999999999999','1e2']){
  const data={bookDate:DATE,assetId};
  assert.deepEqual(await all(data),(await old(data)).sort((a,b)=>a-b),'vehicle '+JSON.stringify(assetId));
 }
 const [first]=await old({bookDate:DATE,assetId:'7'});
 assert.ok(first,'vehicle 7 has cards on the date');
 assert.ok(!(await all({bookDate:DATE,assetId:'7'},first)).includes(first),'the card being edited is left out');
 assert.deepEqual(await findOtherVlbCards(db,{bookDate:DATE,assetId:'',location:SITES[0],bookShiftCode:'S1'}),[]);
});
