import test from 'node:test';
import assert from 'node:assert/strict';
import {assetAtSiteOnDate,transferForAsset,attachTransferHistory,assetForSiteOnDate} from '../shared/equipment-transfer-history.mjs';
import {PGlite} from '@electric-sql/pglite';
import {resolveLogBookData} from '../server/routes/log-book.mjs';

const asset={id:'42',door:'VPC 60',currentLocation:'Gauri Pauni'};
const transfer={equipmentMasterId:'42',source:'Majari',destination:'Gauri Pauni',transferDate:'2026-11-12',status:'Completed'};
test('source can enter through transfer date and destination afterwards',()=>{
 assert.equal(assetAtSiteOnDate(asset,[transfer],'Majari','2026-11-08'),true);
 assert.equal(assetAtSiteOnDate(asset,[transfer],'Majari','2026-11-12'),true);
 assert.equal(assetAtSiteOnDate(asset,[transfer],'Majari','2026-11-13'),false);
 assert.equal(assetAtSiteOnDate(asset,[transfer],'Gauri Pauni','2026-11-12'),true);
 assert.equal(assetAtSiteOnDate(asset,[transfer],'Gauri Pauni','2026-11-11'),false);
});
test('only completed, matching and continuous transfers are used',()=>{
 assert.equal(assetAtSiteOnDate(asset,[{...transfer,status:'Awaiting source approval'}],'Majari','2026-11-12'),false);
 assert.equal(transferForAsset({...transfer,equipmentMasterId:'99'},asset),false);
 assert.equal(assetAtSiteOnDate(asset,[{...transfer,destination:'Other'}],'Majari','2026-11-12'),false);
});
test('ambiguous door numbers do not attach another asset’s history',()=>{
 const assets=[asset,{...asset,id:'43'}];
 const history=attachTransferHistory(assets,[{...transfer,equipmentMasterId:'',equipment:'VPC 60'}]);
 assert.equal(history[0].transferHistory.length,0);
 assert.equal(history[1].transferHistory.length,0);
});
test('a move made in Pulse is read from the vehicle record when there is no transfer row',()=>{
 const moved={id:'1990',door:'E51- MH34BZ5365',location:'Gauri Pauni OC (2nd)',currentLocation:'Sasti OC',lastTransferNo:'VT-1796884081802-49F0',lastTransferDate:'2026-12-10'};
 const [{transferHistory}]=attachTransferHistory([moved],[]);
 assert.equal(assetAtSiteOnDate(moved,transferHistory,'Gauri Pauni OC (2nd)','2026-12-02'),true);
 assert.equal(assetAtSiteOnDate(moved,transferHistory,'Gauri Pauni OC (2nd)','2026-12-10'),true);
 assert.equal(assetAtSiteOnDate(moved,transferHistory,'Gauri Pauni OC (2nd)','2026-12-11'),false);
 assert.equal(assetAtSiteOnDate(moved,transferHistory,'Sasti OC','2026-12-10'),true);
 assert.equal(assetAtSiteOnDate(moved,transferHistory,'Sasti OC','2026-12-09'),false);
 const row={equipmentMasterId:'1990',source:'Majri OC',destination:'Sasti OC',transferDate:'2026-12-05',status:'Completed'};
 assert.deepEqual(attachTransferHistory([moved],[row])[0].transferHistory,[row]);
 for(const other of [{...moved,lastTransferNo:'123'},{...moved,lastTransferDate:''},{...moved,location:'Sasti OC'}])
  assert.equal(attachTransferHistory([other],[])[0].transferHistory.length,0);
});
test('dated options include the prior site through the transfer date',()=>{
 const record={...asset,site:asset.currentLocation,transferHistory:[transfer]};
 assert.equal(assetForSiteOnDate(record,'Majari','2026-11-12').site,'Majari');
 assert.equal(assetForSiteOnDate(record,'Majari','2026-11-13').site,'Gauri Pauni');
});

test('VPC52 and VPC53 remain at Jayant through 17 November only',()=>{
 for(const door of ['VPC52','VPC 53 - 01702']){
  const moved={id:door,door,currentLocation:'Dudhichua OB'};
  assert.equal(assetAtSiteOnDate(moved,[],'Jayant OB','2026-11-01'),true,door);
  assert.equal(assetAtSiteOnDate(moved,[],'Jayant OB','2026-11-17'),true,door);
  assert.equal(assetAtSiteOnDate(moved,[],'Dudhichua OB','2026-11-17'),false,door);
  assert.equal(assetAtSiteOnDate(moved,[],'Jayant OB','2026-11-18'),false,door);
  assert.equal(assetAtSiteOnDate(moved,[],'Dudhichua OB','2026-11-18'),true,door);
 }
});

test('manual and scan validation use the transfer date for a previous site',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY, master_name TEXT, record_data JSONB)');
 await db.exec('CREATE TABLE mis_log_books(id BIGSERIAL PRIMARY KEY,book_no TEXT,book_type TEXT,book_date DATE,site TEXT,asset_id BIGINT,data JSONB,created_at TIMESTAMPTZ DEFAULT NOW(),deleted_at TIMESTAMPTZ)'); // read by the unfinished-trip and meter continuity checks
 const add=async(name,data)=>(await db.query('INSERT INTO master_records(master_name,record_data) VALUES($1,$2) RETURNING id',[name,data])).rows[0].id;
 const id=await add('Equipment master',{category:'Vehicle',door:'VPC60',currentLocation:'Gauri Pauni'});
 const machine=await add('Equipment master',{category:'Equipment',door:'TPC 63',currentLocation:'Gauri Pauni'});
 const employee=await add('Employee master',{name:'Driver',employeeId:'111',site:'Majari'});
 const shift=await add('Shift Master',{name:'Shift A',site:'Majari',shiftCode:'S1'});
 await add('Vehicle transfers',{equipmentMasterId:String(id),source:'Majari',destination:'Gauri Pauni',transferDate:'2026-11-12',status:'Completed'});
 await add('Vehicle transfers',{equipmentMasterId:String(machine),source:'Majari',destination:'Gauri Pauni',transferDate:'2026-11-12',status:'Completed'});
 const input={bookDate:'2026-11-12',location:'Majari',assetId:id,employeeId:employee,shiftId:shift,shiftHours:8,openingKmr:10,closingKmr:20,openingHmr:10,closingHmr:11,trips:[]};
 const previous=process.env.VLB_TWO_STAGE_BATCHES;process.env.VLB_TWO_STAGE_BATCHES='0';
 t.after(()=>{if(previous===undefined)delete process.env.VLB_TWO_STAGE_BATCHES;else process.env.VLB_TWO_STAGE_BATCHES=previous;});
 for(const manualEntry of [true,false]){
  const result=await resolveLogBookData(db,'vehicle',input,{manualEntry});
  assert.deepEqual(result.siteHolds,[]);
  await assert.rejects(()=>resolveLogBookData(db,'vehicle',{...input,bookDate:'2026-11-13'},{manualEntry}),/different location|not assigned/);
  const equipment={...input,assetId:machine};
  assert.deepEqual((await resolveLogBookData(db,'equipment',equipment,{manualEntry})).siteHolds,[]);
  await assert.rejects(()=>resolveLogBookData(db,'equipment',{...equipment,bookDate:'2026-11-13'},{manualEntry}),/different location|not assigned/);
 }
});

// 16 Nov 2026: a transfer waits about three days for approvals; the destination's pending log books
// must not fail with "must belong to this location" meanwhile.
test('a pending transfer lets the destination enter log books from the transfer date',async()=>{
 const {entryAssignmentWindows:assignmentWindows,logBookAssignment}=await import('../shared/log-book-transfers.mjs');
 const atSource={id:'42',door:'VPC 52',currentLocation:'Majari'};
 for(const status of ['Awaiting source approval','Awaiting destination MIS verification','Awaiting destination PM acceptance']){
  const pending={...transfer,status};
  assert.equal(assetAtSiteOnDate(atSource,[pending],'Gauri Pauni','2026-11-12'),true,status);
  assert.equal(assetAtSiteOnDate(atSource,[pending],'Gauri Pauni','2026-11-14'),true,status);
  assert.equal(assetAtSiteOnDate(atSource,[pending],'Gauri Pauni','2026-11-11'),false,status);
  assert.equal(assetAtSiteOnDate(atSource,[pending],'Majari','2026-11-14'),false,status);
  assert.equal(assetForSiteOnDate({...atSource,transferHistory:[pending]},'Gauri Pauni','2026-11-13').currentLocation,'Gauri Pauni');
 }
 // A pending transfer from another site, a cancelled one or another machine's is not evidence.
 assert.equal(assetAtSiteOnDate({...atSource,currentLocation:'Other'},[{...transfer,status:'Awaiting destination PM acceptance'}],'Gauri Pauni','2026-11-13'),false);
 assert.equal(assetAtSiteOnDate(atSource,[{...transfer,status:'Cancelled'}],'Gauri Pauni','2026-11-13'),false);
 assert.equal(assetAtSiteOnDate(atSource,[{...transfer,equipmentMasterId:'99',status:'Awaiting destination PM acceptance'}],'Gauri Pauni','2026-11-13'),false);
 // Pending eligibility follows the book date at both sites, even while approvals wait.
 const history=[{equipmentMasterId:'42',source:'Gauri Pauni',destination:'Majari',transferDate:'2026-11-01',transferTime:'06:00',status:'Completed'},{...transfer,transferTime:'14:00',status:'Awaiting destination PM acceptance'}];
 const windows=assignmentWindows(atSource,history);
 assert.equal(logBookAssignment(windows,'Gauri Pauni','2026-11-13','06:00',8),null);
 assert.throws(()=>logBookAssignment(windows,'Majari','2026-11-13','06:00',8),/not assigned/);
 assert.equal(logBookAssignment(windows,'Gauri Pauni','2026-11-12','10:00',8),null);
 assert.throws(()=>logBookAssignment(windows,'Gauri Pauni','2026-11-11','06:00',8),/not assigned to this site/);
});

test('dated asset projection is safe when manual and scan selectors apply it twice',()=>{
 const record={...asset,site:asset.currentLocation,transferHistory:[transfer]};
 const first=assetForSiteOnDate(record,'Majari','2026-11-12');
 assert.equal(assetForSiteOnDate(first,'Majari','2026-11-12').site,'Majari');
 assert.equal(assetForSiteOnDate(record,'Gauri Pauni','2026-11-11').site,'Unassigned');
 assert.equal(assetForSiteOnDate(assetForSiteOnDate(record,'Gauri Pauni','2026-11-11'),'Gauri Pauni','2026-11-12').site,'Gauri Pauni');
});

test('an incomplete review draft keeps master matches until an entry date is selected',()=>{
 const record={...asset,site:asset.currentLocation,transferHistory:[transfer]};
 assert.equal(assetForSiteOnDate(record,'Gauri Pauni',''),record);
 assert.equal(assetForSiteOnDate(record,'','2026-11-12'),record);
});
