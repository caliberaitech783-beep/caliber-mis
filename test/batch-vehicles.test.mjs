import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {batchVehicles} from '../server/rules/batch-vehicles.mjs';
import {batchFleetCoverage} from '../shared/batch-fleet-coverage.mjs';
import {coverageBlockers} from '../shared/batch-coverage-stop.mjs';
import {BATCH_MACHINE_ANSWER_SCHEMA,saveIdleAnswer,saveBulkAnswers} from '../server/rules/batch-machine-answers.mjs';
import {transferMasterRecord} from '../server/rules/equipment-transfer-sync.mjs';
import {holdSummary} from '../server/rules/vlb-two-stage.mjs';

const source='Jayant OC',destination='Dudhichua OC',transferDate='2026-12-16';
const vehicle={id:'1',door:'DT-01',category:'Vehicle',currentLocation:destination,oracleEquipmentTno:'5001'};
const move=transferMasterRecord({equipmentTno:'5001',source,destination,transferDate,transferNo:'123'});
const batch=(site,report_date)=>({id:'00000000-0000-4000-8000-000000000001',site,report_date,shift:'S1'});

test('3 December Jayant closure excludes 11 December arrivals, but still requires the original fleet',async()=>{
 const fleet=Array.from({length:19},(_,i)=>({...vehicle,id:String(i+1),door:'DT-'+i,oracleEquipmentTno:String(5001+i),currentLocation:source}));
 const moves=fleet.map(v=>({...move,source:destination,destination:source,transferDate:'2026-12-11',oracleEquipmentTno:v.oracleEquipmentTno}));
 fleet.push({...vehicle,id:'20',door:'Local',oracleEquipmentTno:'9999',currentLocation:source});
 const assets=await batchVehicles(null,batch(source,'2026-12-03'),fleet,moves);
 const blockers=vlbRecords=>coverageBlockers(batchFleetCoverage({assets,site:source,vlbRecords}),['vlb'],{active:true});
 assert.match(blockers([]).join(),/Local/);
 assert.deepEqual(blockers([{asset_id:'20',book_no:'VLB-1'}]),[]);
 assert.equal(fleet[0].currentLocation,source);
});

test('Pulse transfer date controls both sites, holds and single and bulk saves',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE mis_vlb_batches(id UUID PRIMARY KEY);CREATE TABLE master_records(id BIGINT PRIMARY KEY,master_name TEXT,record_data JSONB);'+BATCH_MACHINE_ANSWER_SCHEMA);
 await db.query('INSERT INTO mis_vlb_batches VALUES($1)',[batch().id]);
 await db.query("INSERT INTO master_records VALUES(1,'Equipment master',$1),(2,'Vehicle transfers',$2)",[JSON.stringify(vehicle),JSON.stringify(move)]);
 const answer={book:'vlb',status:'standby',reason:'Waiting for work',assetIds:['1']};
 for(const [date,oldSite,newSite] of [['2026-12-03',true,false],[transferDate,true,true],['2026-12-17',false,true]]){
  for(const [site,allowed] of [[source,oldSite],[destination,newSite]]){
   const b=batch(site,date);
   const assets=await batchVehicles(db,b);
   assert.equal(batchFleetCoverage({assets,site}).books.vlb.total,Number(allowed),site+' '+date);
   const holds=holdSummary([{data:{location:site,siteHolds:[{assetId:'1',role:'vlb_door'}]}}],assets);
   assert.equal(holds.length,Number(!allowed));
   for(const save of [()=>saveIdleAnswer(db,b,'1',answer,'mis'),()=>saveBulkAnswers(db,b,answer,'mis',[move])]){
    if(allowed)await save();else await assert.rejects(save,{status:409});
   }
  }
 }
});

test('the options list keeps both authorized sites while Pulse and the master catch up',async()=>{
 const {visibleForEntry,assetForSiteOnDate}=await import('../shared/equipment-transfer-history.mjs');
 for(const status of ['Completed','Awaiting source approval']){
  const asset={...vehicle,currentLocation:source,transferHistory:[{...move,status}]};
  assert.equal(visibleForEntry(asset,site=>site===source),true);
  assert.equal(visibleForEntry(asset,site=>site===destination),true);
  assert.equal(visibleForEntry(asset,site=>site==='Other'),false);
  assert.notEqual(assetForSiteOnDate(asset,destination,'2026-12-03').site,destination);
  assert.equal(assetForSiteOnDate(asset,destination,transferDate).site,destination);
 }
 assert.equal(visibleForEntry({...vehicle,currentLocation:source,transferHistory:[{...move,status:'Cancelled'}]},site=>site===destination),false);
});
