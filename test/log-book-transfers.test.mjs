import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {resolveLogBookData} from '../server/routes/log-book.mjs';

test('both books allow the source through transfer date and destination from transfer date',async t=>{
 const db=new PGlite();
 t.after(()=>db.close());
 await db.exec('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB)');
 await db.exec('CREATE TABLE mis_log_books(id BIGSERIAL PRIMARY KEY,book_no TEXT,book_type TEXT,book_date DATE,site TEXT,asset_id BIGINT,data JSONB,created_at TIMESTAMPTZ DEFAULT NOW(),deleted_at TIMESTAMPTZ)'); // read by the unfinished-trip and meter continuity checks
 const source='Majari',destination='Gauri Pauni';
 const date='2026-11-12',next='2026-11-13';
 const move={status:'Completed',transferDate:next,transferTime:'02:30:15',source,destination};
 const masters=[
  ['Equipment master',{category:'Vehicle',door:'VPC 60',currentLocation:destination}],
  ['Equipment master',{category:'Equipment',door:'L1',currentLocation:destination}],
  ['Users & employees',{employee:'Operator'}],
  ['Shift Master',{site:source,shiftName:'III',startTime:'21:00:00'}],
  ['Shift Master',{site:destination,shiftName:'III',startTime:'21:00:00'}],
  ['Vehicle transfers',{...move,equipmentMasterId:'1'}],
  ['Vehicle transfers',{...move,equipmentMasterId:'2'}],
  ['Vehicle transfers',{...move,equipmentMasterId:'1',status:'Awaiting source approval',transferDate:'2026-11-09'}],
 ];
 for(const [name,data] of masters)await db.query('INSERT INTO master_records(master_name,record_data) VALUES($1,$2)',[name,JSON.stringify(data)]);
 const input={bookDate:date,location:source,shiftHours:8,assetId:1,shiftId:4,employeeId:3,openingHmr:100,closingHmr:102,openingKmr:10,closingKmr:15};
 const trip={equipmentName:'L1',tripCount:1,loadingTime:'02:15:00',unloadingTime:'02:30:15'};
 const vehicle=patch=>resolveLogBookData(db,'vehicle',{...input,trips:[trip],...patch});
 const equipment=patch=>resolveLogBookData(db,'equipment',{...input,assetId:2,...patch});
 for(const save of [vehicle,equipment]){
  const previous=await save({bookDate:'2026-11-08'});
  assert.equal(previous.scheduledHours,undefined);
  const old=await save({});
  assert.equal(old.location,source);
  assert.equal(old.transferPeriod,undefined);
  assert.equal(old.scheduledHours,undefined);
  const moved=await save({location:destination,shiftId:5,bookDate:next,trips:[]});
  assert.equal(moved.transferPeriod,undefined);
  assert.equal((await save({bookDate:next})).location,source);
  await assert.rejects(save({bookDate:'2026-11-14'}),/not assigned/);
  await assert.rejects(save({location:destination,shiftId:5,bookDate:'2026-11-08',trips:[]}),/not assigned/);
 }
 assert.equal((await vehicle({trips:[{...trip,unloadingTime:'02:30:16'}]})).totalTrips,1);
 assert.equal((await vehicle({trips:[{...trip,loadingTime:'02:30:15',unloadingTime:'02:31:00'}]})).totalTrips,1);
 const destinationTrip=await vehicle({location:destination,shiftId:5,bookDate:next,trips:[{...trip,loadingTime:'02:30:15',unloadingTime:'02:31:00'}]});
 assert.equal(destinationTrip.totalTrips,1);
 const job={jobType:'Loading',startDate:date,startTime:'22:00:00',endDate:next,endTime:'02:30:15'};
 assert.equal((await equipment({jobDetails:[job]})).jobDetails.length,1);
 assert.equal((await equipment({jobDetails:[{...job,endTime:'02:30:16'}]})).jobDetails.length,1);
 assert.equal((await equipment({closingHmr:106})).transferPeriod,undefined);
});


// 11 Dec 2026: both sites can enter the transfer date, independently of transfer time.
test('Sasti and Majri can both enter the full transfer date for VLB, ELB and LMV',async t=>{
 const db=new PGlite();
 t.after(()=>db.close());
 await db.exec('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB)');
 await db.exec('CREATE TABLE mis_log_books(id BIGSERIAL PRIMARY KEY,book_no TEXT,book_type TEXT,book_date DATE,site TEXT,asset_id BIGINT,data JSONB,created_at TIMESTAMPTZ DEFAULT NOW(),deleted_at TIMESTAMPTZ)'); // read by the unfinished-trip and meter continuity checks
 const source='Sasti',destination='Majri',day='2026-11-15';
 const move={status:'Completed',transferDate:day,transferTime:'12:00:00',source,destination};
 const masters=[
  ['Equipment master',{category:'Vehicle',door:'V1',currentLocation:destination}],
  ['Equipment master',{category:'Equipment',door:'L1',currentLocation:destination}],
  ['Equipment master',{category:'LMV',door:'LMV1',currentLocation:destination}],
  ['Users & employees',{employee:'Operator'}],
  ['Shift Master',{site:source,shiftName:'I',startTime:'06:00:00'}],
  ['Shift Master',{site:destination,shiftName:'I',startTime:'06:00:00'}],
  ['Vehicle transfers',{...move,equipmentMasterId:'1'}],
  ['Vehicle transfers',{...move,equipmentMasterId:'2'}],
  ['Vehicle transfers',{...move,equipmentMasterId:'3'}],
 ];
 for(const [name,data] of masters)await db.query('INSERT INTO master_records(master_name,record_data) VALUES($1,$2)',[name,JSON.stringify(data)]);
 const input={location:source,shiftHours:8,shiftId:5,employeeId:4,openingHmr:100,closingHmr:102,openingKmr:10,closingKmr:15};
 for(const [kind,assetId] of [['vehicle',1],['equipment',2],['lmv',3]]){
  const save=patch=>resolveLogBookData(db,kind,{...input,assetId,bookDate:day,...(kind==='vehicle'?{trips:[]}:{}),...patch});
  for(const bookDate of ['2026-11-01','2026-11-12','2026-11-13','2026-11-14'])assert.equal((await save({bookDate})).location,source,kind+' '+bookDate);
  const sasti=await save({});
  assert.equal(sasti.transferPeriod,undefined,kind);
  assert.equal(sasti.scheduledHours,undefined,kind);
  const majri=await save({location:destination,shiftId:6});
  assert.equal(majri.transferPeriod,undefined,kind);
  assert.equal(majri.scheduledHours,undefined,kind);
  await assert.rejects(save({bookDate:'2026-11-16'}),/not assigned|different location/,kind);
  await assert.rejects(save({location:destination,shiftId:6,bookDate:'2026-11-14'}),/not assigned|different location/,kind);
 }
 // Approval timestamps do not change date eligibility.
 await db.query("UPDATE master_records SET record_data=record_data-'transferTime'||jsonb_build_object('sourceApprovedAt','2026-11-15T09:00:00+05:30','destinationAcceptedAt','2026-11-15T12:00:00+05:30') WHERE master_name='Vehicle transfers'");
 for(const [kind,assetId] of [['vehicle',1],['equipment',2],['lmv',3]]){
  const sasti=await resolveLogBookData(db,kind,{...input,assetId,bookDate:day,...(kind==='vehicle'?{trips:[]}:{})});
  assert.equal(sasti.transferPeriod,undefined,kind);
 }
});
