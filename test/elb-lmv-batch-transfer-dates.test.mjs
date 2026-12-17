// 17 Dec 2026: the batch page's machine list (Lock LMV, Lock ELB and Close batch check it) placed ELB and LMV machines by
// their site today, so a machine transferred on 10 Dec was asked for in the destination's 8 Dec batch, where no card of it
// can be saved, and not in the source's. They now follow the entry-date rule of vehicles and drills
// (shared/equipment-transfer-history.mjs): the source through the transfer date, the destination from that date.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {LOG_BOOK_SCHEMA} from '../server/routes/log-book.mjs';
import {batchVehicles} from '../server/rules/batch-vehicles.mjs';
import {saveIdleAnswer,saveBulkAnswers,BATCH_MACHINE_ANSWER_SCHEMA} from '../server/rules/batch-machine-answers.mjs';
import {buildMachineSnapshot,holdSummary} from '../server/rules/vlb-two-stage.mjs';
import {stageDetails,machineCoverage,lockLmv,lockVlb,refreshLateVlbTrips} from '../server/rules/vlb-batch-stages.mjs';
import {siteRoster} from '../shared/batch-fleet-coverage.mjs';
process.env.VLB_BATCH_ORDER_FROM='off';

const FROM='Sasti OC',TO='Dudhichua OC',MOVED='2026-12-10';
// [batch date, asked at the site it left, asked at the site it went to]
const DATES=[['2026-12-08',true,false],['2026-12-09',true,false],[MOVED,true,true],['2026-12-11',false,true]];
const MACHINES={
 elb:{id:'1',category:'Equipment',door:'D1',equipmentName:'Dozer D1',group:'Dozer',currentLocation:TO},
 lmv:{id:'2',category:'LMV',door:'L1',equipmentName:'Pickup',currentLocation:TO},
};
const LOADER={id:'3',category:'Equipment',door:'VPC-019',equipmentName:'VPC 019',group:'Excavator',currentLocation:TO};
const STAYS={id:'4',category:'Equipment',door:'D9',equipmentName:'Dozer D9',group:'Dozer',currentLocation:TO};
const DRILL={id:'5',category:'Equipment',door:'LDM-55',equipmentName:'D75K',equipmentGroup:'DRILL',currentLocation:TO};
const move=(id,extra={})=>({transferNo:'VT-'+id,equipmentMasterId:id,source:FROM,destination:TO,transferDate:MOVED,transferTime:'13:00',status:'Completed',...extra});
const MOVES=['1','2','3','5'].map(id=>move(id));
const bothSites=([,left,arrived])=>[[FROM,left],[TO,arrived]];

async function database(t,transfers=MOVES){
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB);'+LOG_BOOK_SCHEMA+BATCH_MACHINE_ANSWER_SCHEMA);
 for(const {id,...data} of [MACHINES.elb,MACHINES.lmv,LOADER,STAYS,DRILL])await db.query("INSERT INTO master_records(id,master_name,record_data) VALUES($1,'Equipment master',$2)",[id,JSON.stringify(data)]);
 await db.query("SELECT setval(pg_get_serial_sequence('master_records','id'),100)");
 for(const row of transfers)await db.query("INSERT INTO master_records(master_name,record_data) VALUES('Vehicle transfers',$1)",[JSON.stringify(row)]);
 const writes=[];
 const client={query:(sql,args)=>{if(sql.includes('pg_advisory_xact_lock'))return Promise.resolve({rows:[]});if(/^\s*(INSERT|UPDATE|DELETE)/i.test(sql))writes.push(sql);return db.query(sql,args);}};
 const batch=async(site,date,stage='elb_open',shift='S1')=>{
  const id=randomUUID();
  return (await db.query(`INSERT INTO mis_vlb_batches(id,name,site,book_date,shift,sequence,created_by,request_key,stage,closed_at) VALUES($1::uuid,$1::text,$2,$3,$4,1,$5,$6,$7,${stage==='closed'?'NOW()':'NULL'}) RETURNING *,book_date::text AS report_date`,[id,site,date,shift,'mis-'+id,randomUUID(),stage])).rows[0];
 };
 const line=(b,asset,{trips=0,logbookId=null}={})=>db.query('INSERT INTO mis_vlb_batch_fleet(batch_id,asset_id,door,equipment_name,trips,source_cards,logbook_id,shift_status,saved_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[b.id,asset.id,asset.door,asset.equipmentName,trips,trips?1:0,logbookId,logbookId?'working':null,logbookId?new Date():null]);
 const elb=async(b,asset)=>(await db.query("INSERT INTO mis_log_books(book_no,book_type,site,book_date,asset_id,data,request_key,created_by) VALUES($1,'equipment',$2,$3,$4,$5,$6,'mis') RETURNING id",['ELB/'+randomUUID(),b.site,b.report_date,asset.id,JSON.stringify({assetId:asset.id,location:b.site,bookDate:b.report_date}),randomUUID()])).rows[0].id;
 const vlb=async(b,trips,siteHolds=[])=>{
  const data={location:b.site,bookDate:b.report_date,assetId:'90',trips,siteHolds};
  const row=(await db.query("INSERT INTO mis_log_books(book_no,book_type,site,book_date,asset_id,data,request_key,created_by) VALUES($1,'vehicle',$2,$3,90,$4,$5,'mis') RETURNING id,book_no,book_type,data",['VLB/'+randomUUID(),b.site,b.report_date,JSON.stringify(data),randomUUID()])).rows[0];
  await db.query('INSERT INTO mis_vlb_batch_entries(batch_id,logbook_id,snapshot) VALUES($1,$2,$3)',[b.id,row.id,JSON.stringify(row)]);
 };
 const stored=async b=>(await db.query('SELECT door,trips FROM mis_vlb_batch_fleet WHERE batch_id=$1 ORDER BY door',[b.id])).rows;
 return {db,client,writes,batch,line,elb,vlb,stored};
}
const doors=rows=>rows.map(row=>row.door).sort();

for(const book of ['elb','lmv'])for(const [name,asset,moves] of [
 ['completed',MACHINES[book],MOVES],
 ['waiting for its approvals, the master at the source',{...MACHINES[book],currentLocation:FROM},[move(MACHINES[book].id,{status:'Awaiting source approval'})]],
])test('an '+book.toUpperCase()+' machine whose transfer is '+name+' is asked for at its site on the batch date',async()=>{
 const kind={elb:'equipment',lmv:'lmv'}[book];
 for(const row of DATES)for(const [site,asked] of bothSites(row)){
  const assets=await batchVehicles(null,{site,report_date:row[0]},[asset],moves);
  assert.equal(siteRoster(assets,site)[kind].length,Number(asked),site+' '+row[0]);
 }
});

test('a machine with no transfer is asked for at its own site on any date, and a closed batch is read as before',async()=>{
 for(const asset of Object.values(MACHINES)){
  const assets=await batchVehicles(null,{site:TO,report_date:'2026-12-08'},[asset],[]);
  assert.equal(assets[0].currentLocation,TO);
  assert.equal((await batchVehicles(null,{site:FROM,report_date:'2026-12-08'},[asset],[]))[0].currentLocation,TO);
  const list=[asset];
  assert.equal(await batchVehicles(null,{site:FROM,report_date:'2026-12-08',closed_at:new Date()},list,MOVES),list);
 }
});

test('the ELB list stored by an open batch follows the dates: the source gets its machine, the destination stops being asked',async t=>{
 const {client,batch,line,stored}=await database(t);
 for(const row of DATES)for(const [site,asked] of bothSites(row)){
  // As stored before this rule: every machine the master held at the destination, and none at the source.
  const b=await batch(site,row[0]);
  if(site===TO)for(const asset of [MACHINES.elb,LOADER,STAYS])await line(b,asset);
  const info=await stageDetails(client,b,{});
  const expected=[...(asked?['D1','VPC-019']:[]),...(site===TO?['D9']:[])].sort();
  assert.deepEqual(doors(info.fleet),expected,site+' '+row[0]);
  assert.equal(info.fleetProgress.total,expected.length);
  const coverage=await machineCoverage(client,b,{});
  assert.deepEqual(doors(coverage.books.elb.missing),expected,site+' '+row[0]);
  assert.deepEqual(doors(coverage.books.lmv.missing),asked?['L1']:[],site+' '+row[0]);
  if(site===TO)assert.equal((await stored(b)).length,3,'no stored line is deleted');
 }
});

test('a saved ELB card and a machine that loaded tippers stay on the list, whatever the dates say',async t=>{
 const {client,batch,line,elb}=await database(t);
 const b=await batch(TO,'2026-12-08');
 const id=await elb(b,MACHINES.elb);
 await line(b,MACHINES.elb,{logbookId:id});await line(b,LOADER,{trips:6});await line(b,STAYS);
 const info=await stageDetails(client,b,{});
 assert.deepEqual(doors(info.fleet),['D1','D9','VPC-019']);
 assert.equal(info.fleet.find(row=>row.door==='VPC-019').trips,6);
 assert.match(info.closeBlockers.join(' '),/VPC-019 loaded 6 trips, no ELB saved/);
 assert.equal(info.fleetProgress.saved,1);
});

test('a closed batch keeps its list and nothing is written to it',async t=>{
 const {client,writes,batch,line,stored}=await database(t);
 const left=await batch(FROM,'2026-12-08','closed'),arrived=await batch(TO,'2026-12-08','closed');
 for(const asset of [MACHINES.elb,LOADER,STAYS])await line(arrived,asset);
 const before=await stored(arrived);writes.length=0;
 assert.deepEqual(doors((await stageDetails(client,arrived,{})).fleet),['D1','D9','VPC-019']);
 assert.deepEqual((await stageDetails(client,left,{})).fleet,[]);
 assert.deepEqual(writes,[]);
 assert.deepEqual(await stored(arrived),before);
});

test('loaders are counted from the tipper cards at both sites on every date',async t=>{
 const {client,batch,vlb,stored}=await database(t);
 for(const row of DATES)for(const [site] of bothSites(row)){
  const b=await batch(site,row[0],'vlb_open');
  // One trip linked to the machine by the save, one only named (an old card), at either side of the transfer.
  await vlb(b,[{equipmentId:'3',equipmentName:'Vpc 19',tripCount:4},...(site===TO||row[1]?[{equipmentName:'VPC 019',tripCount:2}]:[])]);
  const trips=site===TO||row[1]?6:4;
  const info=await stageDetails(client,b,{});
  assert.deepEqual(info.machines.map(m=>[m.door,m.trips]),[['VPC-019',trips]],site+' '+row[0]);
  assert.doesNotMatch(info.lockBlockers.join(' '),/do not resolve/,site+' '+row[0]);
  await refreshLateVlbTrips(client,b);
  assert.equal((await stored(b)).find(line=>line.door==='VPC-019').trips,trips,site+' '+row[0]);
 }
});

test('a loader held for its transfer is released by the transfer, as before, and its trips are counted',async()=>{
 const card={id:'7',book_no:'VLB/7',data:{location:TO,trips:[{equipmentId:'3',equipmentName:'Vpc 19',equipmentSite:FROM,tripCount:4}],siteHolds:[{role:'vlb_loader',assetId:'3',assetSite:FROM,trips:4}]}};
 const batch={site:TO,report_date:'2026-12-08'};
 const held=await batchVehicles(null,batch,[{...LOADER,currentLocation:FROM}],[]);
 assert.deepEqual(holdSummary([card],held).map(hold=>hold.assetSite),[FROM]);
 // Moved in the master, with a transfer dated after the batch.
 const released=await batchVehicles(null,batch,[LOADER],MOVES);
 assert.deepEqual(holdSummary([card],released),[]);
 assert.equal(buildMachineSnapshot([card],released,TO).machines[0].trips,4);
 // A transfer still waiting for its approvals counts from its date.
 const waiting=[move('3',{status:'Awaiting source approval'})];
 for(const [date,count] of [['2026-12-08',1],[MOVED,0]])assert.equal(holdSummary([card],await batchVehicles(null,{site:TO,report_date:date},[{...LOADER,currentLocation:FROM}],waiting)).length,count,date);
 // The site it left: a card of 8 Dec is not held once the master shows the machine at its new site.
 const left=await batchVehicles(null,{site:FROM,report_date:'2026-12-08'},[LOADER],MOVES);
 assert.deepEqual(holdSummary([{...card,data:{...card.data,location:FROM}}],left),[]);
});

test('an answer by hand is taken where the machine is asked for, in every book',async t=>{
 const {client,batch}=await database(t);
 for(const row of DATES)for(const [site,asked] of bothSites(row)){
  const b=await batch(site,row[0]);
  for(const [book,id] of [['elb','1'],['lmv','2'],['dlb','5']]){
   const answer={book,status:'standby',reason:'Waiting for work',assetIds:[id]};
   for(const save of [()=>saveIdleAnswer(client,b,id,answer,'mis'),()=>saveBulkAnswers(client,b,answer,'mis',MOVES)]){
    if(asked)await save();else await assert.rejects(save,{status:409},book+' '+site+' '+row[0]);
   }
  }
 }
});

test('Lock VLB stores the list of the batch date, and Lock LMV asks for the LMV of that date',async t=>{
 const saved={stop:process.env.BATCH_COVERAGE_STOP_FROM,order:process.env.VLB_TWO_STAGE_BATCHES};
 process.env.BATCH_COVERAGE_STOP_FROM='2026-11-01';delete process.env.VLB_TWO_STAGE_BATCHES;
 t.after(()=>{for(const [key,value] of [['BATCH_COVERAGE_STOP_FROM',saved.stop],['VLB_TWO_STAGE_BATCHES',saved.order]])value===undefined?delete process.env[key]:process.env[key]=value;});
 const {client,batch,vlb,stored}=await database(t,[]);
 for(const row of DATES)for(const [site,asked] of bothSites(row)){
  let b=await batch(site,row[0],'vlb_open');
  await vlb(b,[]);
  // The transfer is known only from Pulse: the lock is handed it, as the batch page is.
  await lockVlb(client,b,'mis',{transfers:MOVES});
  assert.deepEqual(doors(await stored(b)),[...(asked?['D1','VPC-019']:[]),...(site===TO?['D9']:[])].sort(),site+' '+row[0]);
  b={...b,stage:'lmv_open'};
  if(asked)await assert.rejects(lockLmv(client,b,'mis',{transfers:MOVES}),/Every LMV machine needs an answer.*L1/s,site+' '+row[0]);
  else assert.equal((await lockLmv(client,b,'mis',{transfers:MOVES})).stage,'dlb_open',site+' '+row[0]);
  await client.query('UPDATE mis_vlb_batches SET closed_at=NOW() WHERE id=$1',[b.id]);
 }
 const route=readFileSync(new URL('../server/routes/vlb-batches.mjs',import.meta.url),'utf8');
 for(const lock of ['lockLmv','lockDlb'])assert.match(route,new RegExp('await '+lock+'\\(client,batch,req\\.batchActor\\.login,\\{pulseRows,transfers\\}\\)'));
 assert.doesNotMatch(route,/book\)\.trim\(\)==='vlb'\?await req\.readVehicleTransfers/,'an answer reads the transfers for every book');
});
