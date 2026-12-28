import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {loadPerformanceReadings} from '../server/services/performance-mis-readings.mjs';

const FROM='2026-12-01',TO='2026-12-31';
async function fixture(t,{batches=true,links=true}={}){
 const db=new PGlite();t.after(()=>db.close());
 await db.exec([
  "CREATE TABLE mis_log_books(id BIGINT PRIMARY KEY,book_type TEXT,book_date DATE,site TEXT,asset_id BIGINT,data JSONB,deleted_at TIMESTAMPTZ,created_at TIMESTAMPTZ)",
  "CREATE TABLE master_records(id BIGINT PRIMARY KEY,master_name TEXT,record_data JSONB)",
  ...(links?["CREATE TABLE pulse_master_links(master_name TEXT,source_id TEXT,local_id BIGINT,PRIMARY KEY(master_name,source_id),UNIQUE(local_id))"]:[]),
  ...(batches?["CREATE TABLE mis_vlb_batches(id BIGINT PRIMARY KEY,site TEXT,book_date DATE,shift TEXT,deleted_at TIMESTAMPTZ,archived_at TIMESTAMPTZ,purged_at TIMESTAMPTZ,created_at TIMESTAMPTZ)",
   ...['mis_vlb_batch_entries','mis_vlb_batch_fleet','mis_elb_batch_entries','mis_dlb_batch_entries'].map(name=>'CREATE TABLE '+name+'(batch_id BIGINT,logbook_id BIGINT)')]:[])
 ].join(';'));
 let nextId=1;const calls=[],answers=[];
 const pool={query:async(sql,args)=>{
  assert.match(sql,/^\s*SELECT\b/i,'adapter must execute only SELECT statements');
  calls.push({sql,args});const answer=await db.query(sql,args);answers.push(answer);return answer;
 }};
 const master=async(id,pulse,record={})=>{
  await db.query("INSERT INTO master_records VALUES($1,'Equipment master',$2)",[id,{door:'S'+id,registration:'REG'+id,...record}]);
  if(links&&pulse)await db.query("INSERT INTO pulse_master_links VALUES('Equipment master',$1,$2)",[String(pulse),id]);
 };
 const card=async({id=nextId++,asset=42,kind='vehicle',date=FROM,site='Sasti OB',deleted=null,created='2026-12-10T00:00:00Z',...data}={})=>{
  const value={bookDate:date,location:site,assetId:asset,door:'S'+asset,bookShiftCode:'S1',shiftHours:8,openingHmr:100,closingHmr:108,openingKmr:1000,closingKmr:1040,timeMode:'with',trips:[{tripCount:1,loadingTime:'08:00',unloadingTime:'08:30'}],...data};
  await db.query("INSERT INTO mis_log_books VALUES($1,$2,$3,$4,$5,$6,$7,$8)",[id,kind,date,site,asset,value,deleted,created]);return id;
 };
 const batch=async({id,site='Sasti OB',date=FROM,shift='S1',deleted=null,archived=null,purged=null,created='2026-12-01T00:00:00Z'}={})=>{
  await db.query('INSERT INTO mis_vlb_batches VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[id,site,date,shift,deleted,archived,purged,created]);
 };
 const read=(options={})=>loadPerformanceReadings({pool,from:FROM,to:TO,sites:['sasti ob'],...options});
 return {db,pool,calls,answers,card,master,batch,read};
}

test('explicit empty scope and pre-operational dates never query; dates and scope are validated',async()=>{
 const pool={query(){throw Error('must not query');}};
 assert.deepEqual(await loadPerformanceReadings({pool,from:FROM,to:TO,sites:[]}),[]);
 assert.deepEqual(await loadPerformanceReadings({pool,from:'2026-11-01',to:'2026-11-30',sites:['sasti ob']}),[]);
 await assert.rejects(loadPerformanceReadings({pool,from:'2026-12-32',to:'2027-01-01',sites:[]}),/valid MIS/);
 await assert.rejects(loadPerformanceReadings({pool,from:FROM,to:TO}),/authorized sites/);
 await assert.rejects(loadPerformanceReadings({pool,from:'2026-01-01',to:'2027-12-31',sites:[]}),/366 days/);
});

test('scoped SQL preserves historical site, mapped Pulse identity, month boundaries and work order',async t=>{
 const f=await fixture(t);await f.master(42,901,{door:'S42 - REG42',currentLocation:'Majri OC'});
 // Insert/save order is the opposite of operational order.
 await f.card({id:1,date:'2026-12-31',openingHmr:200,closingHmr:208,openingKmr:2000,closingKmr:2040});
 await f.card({id:2,site:'Sasti II'});
 await f.card({id:3,date:'2027-01-01',openingHmr:208,closingHmr:216,openingKmr:2040,closingKmr:2080});
 await f.card({id:4,site:'Majri OC',asset:43});
 await f.card({id:5,date:'2026-11-30',asset:44});
 await f.db.exec('BEGIN READ ONLY');
 const rows=await f.read({to:'2027-01-31'});
 await f.db.exec('ROLLBACK');
 assert.equal(rows.length,2);
 assert.deepEqual(rows[0],{month:'2026-12',site:'sasti ob',door:'S42 - REG42',assetId:'901',registration:'REG42',openingHmr:100,closingHmr:208,openingKmr:1000,closingKmr:2040,totalTrips:2});
 assert.equal(rows[1].month,'2027-01');
 assert.equal(rows[1].openingHmr,208);
 const reading=f.calls.at(-1);
 assert.equal(reading.args[0],'2027-01-01');assert.equal(reading.args[1],'2027-01-31');assert.ok(reading.args[2].includes('sasti ob'));
 assert.match(reading.sql,/ANY\(\$3::text\[\]\)/);
});

test('trip total counts grouped loads once, including pending unloading and without-time cards',async t=>{
 const f=await fixture(t);
 await f.card({date:FROM,totalTrips:999,trips:[
  {tripCount:3,loadingTime:'08:00',unloadingTime:'08:20'},
  {tripCount:2,loadingTime:'09:00',unloadingTime:''},
  {tripCount:4,loadingTime:'',unloadingTime:'09:30'},
  {tripCount:5,loadingTime:'10:00',unloadingTime:'10:30',timeEstimates:{loadingTime:{value:'10:00',anchorField:'unloadingTime',anchorValue:'10:30'}}},
 ]});
 await f.card({date:'2026-12-02',openingHmr:108,closingHmr:116,openingKmr:1040,closingKmr:1080,timeMode:'without',trips:[{tripCount:7}]});
 const [row]=await f.read();
 assert.equal(row.totalTrips,12);assert.equal(row.flags,undefined);
});

test('incomplete trips never erase valid meter endpoints or become invented zero',async t=>{
 const f=await fixture(t);
 await f.card({trips:[{tripCount:2,loadingTime:'invalid'}]});
 await f.card({asset:43,trips:null,totalTrips:5});
 await f.card({asset:44,trips:[null,{tripCount:3,loadingTime:'08:00'}]});
 const rows=await f.read();
 for(const row of rows){assert.equal(row.totalTrips,null);assert.deepEqual(row.flags,['trips-incomplete']);assert.equal(row.openingHmr,100);assert.equal(row.closingHmr,108);}
});

test('marked relief order overrides save/time order; unmarked midnight trips follow operational shift',async t=>{
 const f=await fixture(t);
 await f.card({id:1,shiftCardOrder:{position:2},openingHmr:108,closingHmr:116,openingKmr:1040,closingKmr:1080,trips:[{tripCount:2,loadingTime:'06:00'}]});
 await f.card({id:2,shiftCardOrder:{position:1},trips:[{tripCount:3,loadingTime:'10:00'}]});
 await f.card({id:3,asset:43,bookShiftCode:'S3',openingHmr:108,closingHmr:116,openingKmr:1040,closingKmr:1080,trips:[{tripCount:2,loadingTime:'02:00'}]});
 await f.card({id:4,asset:43,bookShiftCode:'S3',trips:[{tripCount:3,loadingTime:'22:00'}]});
 const rows=await f.read();
 for(const row of rows){assert.equal(row.openingHmr,100);assert.equal(row.closingHmr,116);assert.equal(row.totalTrips,5);assert.equal(row.flags,undefined);}
});

test('ambiguous relief and repeated printed cards cannot fabricate monthly meter/trip figures',async t=>{
 const f=await fixture(t);
 await f.card({timeMode:'without',trips:[{tripCount:2}]});
 await f.card({timeMode:'without',trips:[{tripCount:3}],openingHmr:108,closingHmr:116,openingKmr:1040,closingKmr:1080});
 await f.card({asset:43,aFormNo:'A-17',shiftCardOrder:{position:1}});
 await f.card({asset:43,aFormNo:'A17',shiftCardOrder:{position:2},openingHmr:108,closingHmr:116,openingKmr:1040,closingKmr:1080});
 const rows=await f.read();
 for(const row of rows){assert.equal(row.openingHmr,null);assert.equal(row.closingHmr,null);assert.ok(row.flags.includes('ambiguous-reading'));}
 assert.equal(rows[0].totalTrips,5);
 assert.equal(rows[1].totalTrips,null);assert.ok(rows[1].flags.includes('trips-incomplete'));
});

test('partially marked relief cards with contradictory trip order remain ambiguous',async t=>{
 const f=await fixture(t);
 await f.card({id:1,shiftCardOrder:{position:1},trips:[{tripCount:1,loadingTime:'10:00'}]});
 await f.card({id:2,shiftCardOrder:{position:2},trips:[{tripCount:1,loadingTime:'06:00'}]});
 await f.card({id:3,trips:[{tripCount:1,loadingTime:'08:00'}]});
 const [row]=await f.read();assert.ok(row.flags.includes('ambiguous-reading'));assert.equal(row.openingHmr,null);
});

test('meter faults, replacements and absent readings remain unknown; ELB placeholders and drill meters are handled',async t=>{
 const f=await fixture(t);
 await f.card({asset:1,meterFaultApproval:{id:10,verifiedAt:'2026-12-01T10:00:00Z',meters:['Hmr']},openingHmr:null,closingHmr:null});
 await f.card({asset:2,openingKmr:90000,closingKmr:20,replacementKmr:30});
 await f.card({asset:3,openingHmr:''});
 await f.card({asset:4,kind:'equipment',shiftStatus:'breakdown',openingHmr:0,closingHmr:0});
 await f.card({asset:4,kind:'equipment',date:'2026-12-02',shiftStatus:'working',openingHmr:50,closingHmr:58});
 await f.card({asset:5,kind:'dlb',machineOpening:500,machineClosing:506});
 await f.card({asset:6,replacementHmr:0,replacementKmr:''});
 await f.card({asset:7,openingKmr:null});
 await f.card({asset:8,openingHmr:108,closingHmr:100});
 const rows=await f.read(),byDoor=new Map(rows.map(row=>[row.door,row]));
 assert.deepEqual(byDoor.get('S1').flags,['hmr-faulty']);
 assert.equal(byDoor.get('S1').openingHmr,null);assert.equal(byDoor.get('S1').openingKmr,1000);
 assert.deepEqual(byDoor.get('S2').flags,['kmr-faulty']);assert.equal(byDoor.get('S2').openingKmr,90000);assert.equal(byDoor.get('S2').closingKmr,20);
 assert.deepEqual(byDoor.get('S3').flags,['hmr-incomplete']);assert.equal(byDoor.get('S3').openingHmr,null);assert.equal(byDoor.get('S3').openingKmr,1000);assert.equal(byDoor.get('S3').totalTrips,1);
 assert.equal(byDoor.get('S4').openingHmr,50);assert.equal(byDoor.get('S4').closingHmr,58);assert.equal(byDoor.get('S4').flags,undefined);assert.equal(byDoor.get('S4').totalTrips,null);
 assert.equal(byDoor.get('S5').openingHmr,500);assert.equal(byDoor.get('S5').closingHmr,506);
 assert.equal(byDoor.get('S6').flags,undefined);
 assert.deepEqual(byDoor.get('S7').flags,['kmr-incomplete']);assert.equal(byDoor.get('S7').openingHmr,100);assert.equal(byDoor.get('S7').totalTrips,1);
 assert.deepEqual(byDoor.get('S8').flags,['hmr-faulty']);assert.equal(byDoor.get('S8').openingHmr,108);assert.equal(byDoor.get('S8').closingHmr,100);
});

test('active-card policy excludes every inactive link and preserves exact/restored legacy owners',async t=>{
 const f=await fixture(t);
 await f.card({asset:1,deleted:'2026-12-10T00:00:00Z'});
 await f.card({asset:2,permanentlyDeleted:true});
 for(const [i,field] of ['deleted','archived','purged'].entries()){
  await f.batch({id:10+i,[field]:'2026-12-10T00:00:00Z'});
  await f.card({asset:10+i,batchId:String(10+i)});
 }
 for(const [i,table] of ['mis_vlb_batch_entries','mis_vlb_batch_fleet','mis_elb_batch_entries','mis_dlb_batch_entries'].entries()){
  const id=await f.card({asset:20+i});
  await f.db.query('INSERT INTO '+table+' VALUES(10,$1)',[id]);
 }
 // Legacy card saved against the original inactive batch: replacement must not claim it.
 await f.batch({id:30,date:'2026-12-02',deleted:'2026-12-10T00:00:00Z',created:'2026-12-02T00:00:00Z'});
 await f.batch({id:31,date:'2026-12-02',created:'2026-12-03T00:00:00Z'});
 await f.card({asset:30,date:'2026-12-02',created:'2026-12-02T12:00:00Z'});
 // Restored original is active again even when the replacement batch is inactive.
 await f.batch({id:40,date:'2026-12-03',created:'2026-12-03T00:00:00Z'});
 await f.batch({id:41,date:'2026-12-03',deleted:'2026-12-10T00:00:00Z',created:'2026-12-04T00:00:00Z'});
 await f.card({asset:40,date:'2026-12-03',created:'2026-12-03T12:00:00Z'});
 // Exact active ownership beats inactive batches with the same scope.
 await f.batch({id:50});
 await f.card({asset:50,batchId:'50'});
 const rows=await f.read();
 assert.deepEqual(rows.map(row=>row.door),['S40','S50']);
});

test('older schema with no batches or identity links is read without inventing shared IDs or leaking card payloads',async t=>{
 const f=await fixture(t,{batches:false,links:false});await f.master(42,null);
 await f.card({employeeName:'PRIVATE DRIVER',manualAttachments:[{data:'PRIVATE IMAGE'}],meterFaultApproval:{id:1,verifiedAt:'2026-12-01',meters:[],approverLogin:'PRIVATE APPROVER'}});
 const [row]=await f.read();
 assert.equal(row.assetId,'');assert.equal(row.registration,'REG42');
 const source=JSON.stringify(f.answers.at(-1));
 assert.doesNotMatch(source,/PRIVATE DRIVER|PRIVATE IMAGE|PRIVATE APPROVER/);
 assert.deepEqual(Object.keys(row).sort(),['month','site','door','assetId','registration','openingHmr','closingHmr','openingKmr','closingKmr','totalTrips'].sort());
});

test('full-year reads run one site-month at a time and retain only December-onward summaries',async t=>{
 const f=await fixture(t);
 await f.card({id:1,date:'2026-11-30'});
 await f.card({id:2,date:'2026-12-01'});
 await f.card({id:3,site:'Majri OB',date:'2027-11-30'});
 const rows=await f.read({from:'2026-12-01',to:'2027-11-30',sites:['sasti ob','majri ob']});
 assert.deepEqual(rows.map(row=>[row.month,row.site]),[['2026-12','sasti ob'],['2027-11','majri ob']]);
 const queries=f.calls.filter(call=>call.sql.startsWith('SELECT mis_log_books.id::text'));
 assert.equal(queries.length,24);
 for(const call of queries){
  assert.equal(call.args[0].slice(0,7),call.args[1].slice(0,7));
  assert.ok(call.args[0]>='2026-12-01');
  assert.match(call.sql,/LIMIT 50001$/);
  assert.equal(call.args[2].includes('sasti ob')&&call.args[2].includes('majri ob'),false);
 }
});

test('oversized site-month refuses a partial total',async()=>{
 const pool={query:async sql=>{
  if(sql.includes("to_regclass('pulse_master_links')"))return {rows:[{links:null,masters:null}]};
  if(sql.includes('FROM unnest'))return {rows:[]};
  return {rows:{length:50001}};
 }};
 await assert.rejects(loadPerformanceReadings({pool,from:FROM,to:TO,sites:['sasti ob']}),/Too many MIS cards/);
});

test('an implausible same-asset duplicate stack stays unknown without quadratic comparison',async t=>{
 const f=await fixture(t);
 for(let id=1;id<=97;id++)await f.card({id,shiftCardOrder:{position:id},openingHmr:id,closingHmr:id+1,openingKmr:id*10,closingKmr:id*10+10});
 const [row]=await f.read();
 assert.ok(row.flags.includes('ambiguous-reading'));assert.ok(row.flags.includes('trips-incomplete'));
 assert.equal(row.openingHmr,null);assert.equal(row.totalTrips,null);
});
