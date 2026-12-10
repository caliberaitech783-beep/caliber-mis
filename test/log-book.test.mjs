import {prepareVlbFixture} from './operational-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {normalizeLogBook,timeGapMinutes,registerLogBooks,assetBookKind} from '../server/routes/log-book.mjs';
import {isNoTripVehicle} from '../shared/equipment-kind.mjs';

process.env.VLB_TWO_STAGE_BATCHES='0'; // legacy single-step batch expectations
const input=()=>({bookDate:'2026-12-18',location:'Sasti OC',assetId:1,employeeId:2,shiftId:3,shiftHours:8,openingKmr:1000,closingKmr:1050,openingHmr:200,closingHmr:206.5,timeMode:'with',trips:[{equipmentName:'VPC-60',loadingTime:'08:20:00',unloadingTime:'08:40:00',tripCount:1}]});
test('saving unloading-only rows accepts a missing machine without dropping the original unloading',()=>{
 const unloading={equipmentName:'',loadingTime:'',unloadingTime:'08:10',tripCount:1};
 const saved=normalizeLogBook('vehicle',{...input(),trips:[unloading,...input().trips]});
 assert.equal(saved.trips.length,2);assert.equal(saved.trips[0].equipmentName,'');assert.equal(saved.trips[0].unloadingTime,'08:10');
 assert.equal(saved.machineSummary.reduce((sum,row)=>sum+row.tripCount,0),1);
 assert.throws(()=>normalizeLogBook('vehicle',{...input(),trips:[{...unloading,loadingTime:'08:00'}]}),/loading equipment/);
 assert.throws(()=>normalizeLogBook('vehicle',{...input(),timeMode:'without',trips:[unloading]}),/loading equipment/);
});
test('template totals use the correct meter pairs, preserve zero and keep missing integration data unavailable',()=>{
 const row=normalizeLogBook('vehicle',{...input(),totalRunningKmr:999,breakdownHours:0});
 assert.equal(row.docType,'VLB');assert.equal(row.totalRunningKmr,50);assert.equal(row.totalWorkingHmr,6.5);assert.equal(row.trips[0].gapMinutes,null);assert.equal(row.trips[0].durationMinutes,20);assert.equal(row.totalTrips,1);
 const zero=normalizeLogBook('vehicle',{...input(),openingKmr:0,closingKmr:0,openingHmr:0,closingHmr:0});assert.equal(zero.totalRunningKmr,0);assert.equal(zero.totalWorkingHmr,0);
 for(const field of ['breakdownHours','workOrderContract'])assert.equal(row[field],null);
 assert.equal(row.availabilityHours,6.5);assert.equal(row.idleHours,1.5);
 const equipment=normalizeLogBook('equipment',{...input(),openingKmr:'',closingKmr:''});assert.equal(equipment.docType,'QLB');assert.equal(equipment.totalWorkingHmr,6.5);assert.equal(equipment.openingKmr,null);assert.deepEqual(equipment.trips,[]);
});
test('trip modes, overnight times and invalid meter/date inputs are validated',()=>{
 assert.equal(timeGapMinutes('23:50:00','00:10:00'),20);
 assert.equal(normalizeLogBook('vehicle',{...input(),timeMode:'without',trips:[{equipmentName:'L1',tripCount:3}]}).totalTrips,3);
 for(const patch of [{bookDate:'2026-02-31'},{closingHmr:'bad'},{openingKmr:''},{shiftHours:9},{assetId:true},{trips:[null]},{trips:[{equipmentName:'L1',tripCount:0}]},{trips:[{equipmentName:'L1',tripCount:1,loadingTime:'29:00',unloadingTime:'30:00'}]}])assert.throws(()=>normalizeLogBook('vehicle',{...input(),...patch}));
 assert.equal(assetBookKind({category:'Equipment'}),'equipment');assert.equal(assetBookKind({category:'Vehicle'}),'vehicle');
});
test('trip clock validation names the invalid value and permitted HH:MM ranges',()=>{
 assert.throws(()=>normalizeLogBook('vehicle',{...input(),trips:[{equipmentName:'L1',tripCount:1,loadingTime:'06:32',unloadingTime:'00:82'}]}),/Trip row 1 unloading time 00:82 is invalid\. Use HH:MM with hours 00-23 and minutes 00-59\./);
 assert.equal(normalizeLogBook('vehicle',{...input(),trips:[{equipmentName:'L1',tripCount:1,loadingTime:'06:32',unloadingTime:'06:54'}]}).trips[0].unloadingTime,'06:54');
});

test('water tanker, diesel tanker, service van, shift van, bus and LMV cards carry 0 trips with HMR and KMR',()=>{
 for(const asset of [{equipmentGroup:'Diesel Tanker'},{equipmentGroup:'WATER TANKER'},{equipmentGroup:'Service Van'},{equipmentName:'Shift Van'},{equipmentGroup:'BUS'},{category:'LMV',equipmentName:'Bolero'},{lmv:true}])
  assert.equal(isNoTripVehicle(asset),true,JSON.stringify(asset));
 for(const asset of [{equipmentGroup:'Tipper'},{equipmentGroup:'Dumper'},{equipmentName:'Busbar test rig'},undefined])assert.equal(isNoTripVehicle(asset),false,JSON.stringify(asset));
 const zero=normalizeLogBook('vehicle',{...input(),trips:[]},{noTrips:true});
 assert.equal(zero.totalTrips,0);assert.deepEqual(zero.trips,[]);assert.equal(zero.totalWorkingHmr,6.5);assert.equal(zero.totalRunningKmr,50);
 assert.throws(()=>normalizeLogBook('vehicle',input(),{noTrips:true}),/carry no trips/);
 assert.throws(()=>normalizeLogBook('vehicle',{...input(),trips:[],openingHmr:'',closingHmr:''},{noTrips:true}),/Opening HMR is required/);
 assert.throws(()=>normalizeLogBook('vehicle',{...input(),trips:[],openingKmr:'',closingKmr:''},{noTrips:true}),/Opening KMR is required/);
 assert.throws(()=>normalizeLogBook('lmv',{...input(),trips:[],openingHmr:'',closingHmr:''},{noTrips:true}),/Opening HMR is required/);
 assert.throws(()=>normalizeLogBook('vehicle',{...input(),openingHmr:'',closingHmr:''}),/Opening HMR is required/);
});

// Owner, 30 Nov 2026 (Pulse errors 6-10): an estimated time nobody changed is not saved; a typed time is.
test('saved log books drop an untouched estimated time and keep previous-shift provenance',()=>{
 const timeEstimates={loadingTime:{value:'08:00',minutes:22,anchorField:'unloadingTime',anchorValue:'08:22',dayOffset:0}},equipmentProvenance={value:'VPC28',date:'2026-12-28',shift:'III',bookNo:'PREV/1',logBookId:'1'};
 const row=normalizeLogBook('vehicle',{...input(),trips:[{equipmentName:'VPC28',loadingTime:'08:00',unloadingTime:'08:22',tripCount:1,timeEstimates,equipmentProvenance}]}).trips[0];
 assert.equal(row.timeEstimates,undefined);assert.equal(row.loadingTime,'');assert.deepEqual(row.equipmentProvenance,equipmentProvenance);assert.equal(row.equipmentSource,'previous-shift');assert.equal(row.durationMinutes,null);
 const typed=normalizeLogBook('vehicle',{...input(),trips:[{equipmentName:'VPC28',loadingTime:'08:03',unloadingTime:'08:22',tripCount:1,timeEstimates}]}).trips[0];
 assert.equal(typed.loadingTime,'08:03');assert.equal(typed.durationMinutes,19);assert.equal(typed.timeEstimates,undefined);
});

test('database-backed log books enforce access, persist both forms, generate numbers, deduplicate retries and reject stale edits',async t=>{
 const db=new PGlite();t.after(()=>db.close());await db.exec('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB)');
 const masters=[['Equipment master',{category:'Vehicle',door:'V-TEST',currentLocation:'Sasti OC',equipmentName:'Tipper'}],['Users & employees',{employee:'Local form test',employeeId:'CM-TEST',phone:'private-not-exposed',passwordHash:'private-not-exposed'}],['Shift Master',{site:'Sasti OC',shiftName:'Shift A',startTime:'05:00:00',endTime:'13:00:00'}],['Equipment master',{category:'Equipment',door:'EQ-TEST',currentLocation:'Sasti OC',equipmentName:'Excavator'}],['Shift Master',{site:'Jayant OC',shiftName:'Shift A'}],['Work Order master',{woNo:'WO-TEST',site:'Sasti OC'}],['C-Dir Employee master',{name:'Driver test',empId:'EMP-123',site:'Sasti OC'}]];
 masters.push(['Equipment master',{category:'Equipment',door:'Vpc 60',currentLocation:'Sasti OC',equipmentName:'Volvo60'}],['Equipment master',{category:'Equipment',door:'TPC35 - 01150',equipmentName:'TPC35 - 01150',currentLocation:'Sasti OC'}],['Equipment master',{category:'Equipment',door:'VPC49 -62577',equipmentName:'VPC49 -62577',currentLocation:'Sasti OC'}],['Equipment master',{category:'Vehicle',door:'UP64AT9857',equipmentName:'UP64AT9857',currentLocation:'Sasti OC'}],...['L1','L2'].map(door=>['Equipment master',{category:'Equipment',door,currentLocation:'Sasti OC'}]));
 for(const [name,data] of masters)await db.query('INSERT INTO master_records(master_name,record_data) VALUES($1,$2)',[name,JSON.stringify(data)]);
 const query=(sql,args)=>sql.includes('pg_advisory_xact_lock')?Promise.resolve({rows:[]}):!args&&sql.includes(';')?db.exec(sql):db.query(sql,args);
 const pool={query,connect:async()=>({query,release(){}})};
 const app=express();app.use(express.json());
 const requireSession=(req,res,next)=>{if(!req.headers.authorization)return res.status(401).json({error:'Sign in'});req.session={login:'local-test',role:req.headers.authorization==='admin'?'super':'normal',permissions:req.headers.authorization==='admin'?{adminLevel:'Admin'}:{}};next()};
 const requireAdministrator=(req,res,next)=>req.session.role==='super'?next():res.status(403).json({error:'Admin only'});
 let pulseAvailable=true;registerLogBooks(app,{pool,requireSession,requireAdministrator,pulseMasterSync:{status:()=>({connected:true}),readBreakdownRequests:async()=>{if(!pulseAvailable)throw Error('Pulse offline');return[]}}});app.use((error,req,res,next)=>res.status(500).json({error:error.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.on('listening',resolve));t.after(()=>{server.closeAllConnections();server.close()});
 const base=`http://127.0.0.1:${server.address().port}`;
 const call=async(route,method='GET',body,auth='admin')=>{if(body&&['POST','PUT'].includes(method)&&route.startsWith('/api/log-books/vehicle'))await prepareVlbFixture(db,body);const r=await fetch(base+route,{method,headers:{...(auth?{Authorization:auth}:{}),'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,serverTiming:r.headers.get('server-timing'),data:await r.json()}};
 assert.equal((await call('/api/log-books/vehicle','GET',undefined,'')).status,401);assert.equal((await call('/api/log-books/vehicle','GET',undefined,'normal')).status,403);
 for(const name of ['Dudhicua East OC','Dudhichua East OC','Dudhichua East OB'])await db.query('INSERT INTO master_records(master_name,record_data) VALUES($1,$2)',['Site master',JSON.stringify({name})]);
 const lmvAsset=(await db.query('INSERT INTO master_records(master_name,record_data) VALUES($1,$2) RETURNING id',['Equipment master',JSON.stringify({category:'LMV',door:'BUS-TEST',currentLocation:'Sasti OC'})])).rows[0].id;
 const lmvBody={...input(),assetId:lmvAsset,employeeId:7,shiftId:'',manualShift:'day',shiftHours:10.5,trips:[],requestKey:randomUUID()};
 const lmv=await call('/api/log-books/lmv','POST',lmvBody);
 assert.equal(lmv.status,201,JSON.stringify(lmv.data));
 assert.equal(lmv.data.data.shiftId,null);
 assert.equal(lmv.data.data.shiftHours,10.5);
 assert.equal(lmv.data.data.shiftName,'Day');
 const cleared=await call('/api/log-books/lmv/'+lmv.data.id,'PUT',{...lmvBody,manualShift:'',bookShiftCode:lmv.data.data.bookShiftCode,revision:1});
 // Strict shift rule (3 Dec 2026): a December LMV card is Day or Night, so its shift cannot be cleared.
 assert.equal(cleared.status,400,JSON.stringify(cleared.data));assert.match(cleared.data.error,/Select Day or Night/);
 await db.query("INSERT INTO master_records(master_name,record_data) VALUES('Region master',$1)",[{sites:'Dudhicua East OC | Dudhichua East OC | Dudhichua East OB'}]);
 const options=await call('/api/log-books/options');assert.deepEqual(options.data.sites.filter(site=>/east/i.test(site)),['Dudhichua East OC']);assert.equal(options.status,200);assert.equal(options.data.employees[0].caliberId,'EMP-123');assert.ok(!JSON.stringify(options.data).includes('private-not-exposed'));
 assert.equal(options.data.workOrders[0].number,'WO-TEST');const body={...input(),employeeId:7,workOrderId:6,duplicateReason:'Test fixture: repeated cards for the same tipper',trips:[{...input().trips[0],equipmentName:'TA35'},{...input().trips[0],equipmentName:'U49',loadingTime:'08:50:00',unloadingTime:'09:10:00'}],scanMachineSummary:[{equipmentName:'T35',tripCount:1},{equipmentName:'U49',tripCount:1}],requestKey:randomUUID()};const first=await call('/api/log-books/vehicle','POST',body);assert.equal(first.status,201);assert.match(first.data.book_no,/^VLB_M\/18TH-DEC26\/S1\/001$/);assert.equal(first.data.data.totalRunningKmr,50);assert.equal(first.data.data.caliberId,'EMP-123');assert.equal(first.data.data.workOrderContract,'WO-TEST');
 assert.match(first.serverTiming,/validation;dur=/);assert.match(first.serverTiming,/commit;dur=/);t.diagnostic('New manual VLB save: '+first.serverTiming);
 assert.equal(first.data.data.trips[0].equipmentName,'Tpc 35');assert.equal(first.data.data.trips[0].originalEquipmentName,'TA35');assert.equal(first.data.data.scanMachineSummary[0].equipmentName,'Tpc 35');assert.equal(first.data.data.trips[1].equipmentName,'Vpc 49');assert.equal(first.data.data.trips[1].originalEquipmentName,'U49');assert.equal(first.data.data.scanMachineSummary[1].equipmentName,'Vpc 49');
 const invalidLoading={...body,requestKey:randomUUID(),trips:[{...body.trips[0],equipmentName:'V-TEST',equipmentId:'1',equipmentSource:'master-selection'}],scanMachineSummary:[]};assert.equal((await call('/api/log-books/vehicle','POST',invalidLoading)).status,400);
 const repeat=await call('/api/log-books/vehicle','POST',body);assert.equal(repeat.status,200);assert.equal(repeat.data.book_no,first.data.book_no);
 assert.equal((await call('/api/log-books/vehicle')).data.records.length,1);
 const edited=await call(`/api/log-books/vehicle/${first.data.id}`,'PUT',{...body,closingKmr:1070,revision:1,bookShiftCode:'S1',shiftId:'',shiftHours:''});assert.equal(edited.status,200,JSON.stringify(edited.data));assert.equal(edited.data.data.shiftId,null);assert.equal(edited.data.data.shiftHours,8);assert.equal(edited.data.revision,2);assert.equal(edited.data.data.totalRunningKmr,70);
 assert.equal((await call(`/api/log-books/vehicle/${first.data.id}`,'PUT',{...body,revision:1})).status,409);
 assert.equal((await call('/api/log-books/vehicle','POST',{...body,requestKey:randomUUID(),shiftId:5})).status,400);
 assert.equal((await call('/api/log-books/equipment','POST',{...body,requestKey:randomUUID()})).status,400);
 const secondOperatorId=(await db.query("INSERT INTO master_records(master_name,record_data) VALUES('Employee master',$1) RETURNING id",[{name:'Second operator',caliberId:'CM-SECOND',site:'Sasti OC'}])).rows[0].id;
 const otherSiteOperatorId=(await db.query("INSERT INTO master_records(master_name,record_data) VALUES('Employee master',$1) RETURNING id",[{name:'Other site operator',caliberId:'CM-OTHER',site:'Jayant OC'}])).rows[0].id;
 for(const secondOperatorId of [7,otherSiteOperatorId]){const rejected=await call('/api/log-books/equipment','POST',{...body,assetId:4,secondOperatorId,requestKey:randomUUID()});assert.equal(rejected.status,400,JSON.stringify(rejected.data));}
 const handoverToEmployeeId=(await db.query("INSERT INTO master_records(master_name,record_data) VALUES('Employee master',$1) RETURNING id",[{name:'Next shift operator',caliberId:'CM-NEXT',site:'Sasti OC'}])).rows[0].id;
 for(const invalid of [0,otherSiteOperatorId,99999]){const rejected=await call('/api/log-books/equipment','POST',{...body,assetId:4,handoverToEmployeeId:invalid,requestKey:randomUUID()});assert.equal(rejected.status,400,JSON.stringify(rejected.data));}
 for(const handoverHmr of [-1,'invalid'])assert.equal((await call('/api/log-books/equipment','POST',{...body,assetId:4,handoverHmr,requestKey:randomUUID()})).status,400);
 const equipment=await call('/api/log-books/equipment','POST',{...body,assetId:4,secondOperatorId,handoverHmr:'203.125',handoverToEmployeeId,handoverToName:'Forged name',jobDetails:[{jobType:'Loading coal'}],requestKey:randomUUID()});assert.equal(equipment.status,201);assert.match(equipment.data.book_no,/^CAL\/ELB\/18-12-26\/001$/);assert.equal(equipment.data.data.breakdownHours,0);assert.equal(equipment.data.data.hoursSource.runningHours,6.5);assert.equal(equipment.data.data.idleHours,1.5);
 assert.equal(equipment.data.data.handoverHmr,203.125,'handover meter is saved as a reading without changing total hours');
 assert.equal(equipment.data.data.operatorSplit.mode,'shared');
 assert.equal(equipment.data.data.operatorSplit.secondOperatorName,'Second operator');
 assert.equal(equipment.data.data.operatorSplit.secondOperatorCaliberId,'CM-SECOND');
 assert.equal(equipment.data.data.totalWorkingHmr,6.5,'equipment hours count once');
 assert.equal(equipment.data.data.handoverToEmployeeId,String(handoverToEmployeeId));
 assert.equal(equipment.data.data.handoverToName,'Next shift operator');
 assert.equal(equipment.data.data.handoverToCaliberId,'CM-NEXT');
 assert.equal(equipment.data.data.jobDetails[0].jobType,'Loading coal');
 const equipmentPath='/api/log-books/equipment/'+equipment.data.id;
 const editedEquipment=await call(equipmentPath,'PUT',{...body,assetId:4,secondOperatorId,revision:1});
 assert.equal(editedEquipment.status,200,JSON.stringify(editedEquipment.data));
 assert.equal(editedEquipment.data.data.operatorSplit.secondOperatorId,Number(secondOperatorId));
 assert.equal(editedEquipment.data.data.handoverToEmployeeId,String(handoverToEmployeeId),'older clients preserve handover when omitted');
 assert.equal(editedEquipment.data.data.handoverHmr,203.125,'older clients preserve handover HMR when omitted');
 const singleEquipment=await call(equipmentPath,'PUT',{...body,assetId:4,secondOperatorId:'',handoverHmr:'',handoverToEmployeeId:'',revision:2});
 assert.equal(singleEquipment.status,200,JSON.stringify(singleEquipment.data));
 assert.equal(singleEquipment.data.data.handoverToEmployeeId,undefined,'handover is cleared only by an explicit blank');
 assert.equal(singleEquipment.data.data.operatorSplit,undefined,'Single operator removes the optional second operator');
 assert.equal(singleEquipment.data.data.handoverHmr,undefined,'optional Handover HMR can be explicitly cleared');
 assert.equal((await call('/api/log-books/equipment')).data.records.length,1);// The continuation card works later in the shift: one tipper cannot be on two trips at once (owner, 1 Dec 2026, R1).
 const second=await call('/api/log-books/vehicle','POST',{...body,openingHmr:206.5,closingHmr:208,openingKmr:1070,closingKmr:1090,trips:[{...body.trips[0],loadingTime:'10:20:00',unloadingTime:'10:40:00'},{...body.trips[1],loadingTime:'10:50:00',unloadingTime:'11:10:00'}],requestKey:randomUUID(),duplicateReason:'Test fixture: continuation card for the same tipper'});assert.equal(second.data.book_no,'VLB_M/18TH-DEC26/S1/002',JSON.stringify(second.data));
 const nextDay=await call('/api/log-books/vehicle','POST',{...body,assetId:11,bookDate:'2026-12-19',requestKey:randomUUID()});
 assert.equal(nextDay.status,201,JSON.stringify(nextDay.data));assert.equal(nextDay.data.book_no,'VLB_M/19TH-DEC26/S1/001');assert.equal((await call('/api/log-books/vehicle','POST',{...body,workOrderId:5,requestKey:randomUUID()})).status,400);
 const reliefEquipment={...body,assetId:4,openingHmr:206.5,jobCardNo:'RELIEF-TEST'};
 const byAsset=await call('/api/log-books/equipment?assetId=4&location=Sasti+OC&from=2026-12-18&to=2026-12-18');
 assert.equal(byAsset.status,200);
 assert.deepEqual(byAsset.data.records.map(record=>record.id),[equipment.data.id]);
 assert.deepEqual((await call('/api/log-books/equipment?assetId=1')).data.records,[]);
 const overEquipment=await call('/api/log-books/equipment','POST',{...reliefEquipment,closingHmr:209,requestKey:randomUUID()});
 assert.equal(overEquipment.status,409);assert.equal(overEquipment.data.code,'shift_hmr_limit');
 const secondEquipment=await call('/api/log-books/equipment','POST',{...reliefEquipment,closingHmr:208,requestKey:randomUUID()});
 assert.equal(secondEquipment.status,201,JSON.stringify(secondEquipment.data));
 assert.equal((await call('/api/log-books/vehicle?first=1')).data.records[0].id,first.data.id);const last=await call('/api/log-books/vehicle?last=1');assert.equal(last.data.records.length,1);assert.equal(last.data.records[0].id,nextDay.data.id);
 assert.equal((await call('/api/log-books/vehicle/'+first.data.id,'DELETE',{revision:1})).status,409);
 await db.query("UPDATE mis_vlb_batches SET closed_at=NOW() WHERE book_date='2026-12-18'");
 assert.equal((await call('/api/log-books/vehicle/'+first.data.id,'DELETE',{revision:2},'normal')).status,403);
 assert.equal((await call('/api/log-books/vehicle/'+first.data.id,'DELETE',{revision:2})).status,403);
 assert.ok((await call('/api/log-books/vehicle')).data.records.some(r=>r.id===first.data.id));
 // The card's own closing KMR (1070) joins the next card, so only the stale revision is left to refuse.
 {const stale=await call('/api/log-books/vehicle/'+first.data.id,'PUT',{...body,closingKmr:1070,revision:3});assert.equal(stale.status,409,JSON.stringify(stale.data));}
 // Complementary driver cards link even when they arrive in reverse order.
 const handoverAsset=(await db.query('INSERT INTO master_records(master_name,record_data) VALUES($1,$2) RETURNING id',[
  'Equipment master',JSON.stringify({category:'Vehicle',door:'V-HANDOVER',currentLocation:'Sasti OC',equipmentName:'Tipper'}),
 ])).rows[0].id;
 const closingBody={...body,assetId:handoverAsset,scanMachineSummary:[],requestKey:randomUUID(),bookDate:'2026-12-21',
  openingKmr:1050,closingKmr:1100,openingHmr:206.5,closingHmr:213,trips:[{equipmentName:'',loadingTime:'',unloadingTime:'06:30',tripCount:1}]};
 const closing=await call('/api/log-books/vehicle','POST',closingBody);assert.equal(closing.status,201,JSON.stringify(closing.data));assert.equal(closing.data.data.totalTrips,0);assert.equal(closing.data.data.trips[0].equipmentName,'');
 const openingBody={...body,assetId:handoverAsset,scanMachineSummary:[],requestKey:randomUUID(),bookDate:'2026-12-20',trips:[{equipmentName:'L1',loadingTime:'12:30',unloadingTime:'',tripCount:1}]};
 const opening=await call('/api/log-books/vehicle','POST',openingBody);assert.equal(opening.status,201,JSON.stringify(opening.data));assert.equal(opening.data.data.openingTrips,1);
 const linked=(await call('/api/log-books/vehicle')).data.records;
 const end=linked.find(r=>r.id===closing.data.id),start=linked.find(r=>r.id===opening.data.id);
 assert.equal(end.data.totalTrips,0);assert.equal(start.data.totalTrips,1);assert.equal(end.data.endingTrips,1);
 assert.equal(end.data.trips[0].tripStatus,'closed');assert.equal(start.data.trips[0].tripStatus,'closed');
 assert.equal(end.data.trips[0].handoverLinks[0].counterpart.logBookId,String(opening.data.id));
 const olderPage=(await call('/api/log-books/vehicle?before='+opening.data.id)).data.records.find(r=>r.id===closing.data.id);assert.equal(olderPage.data.trips[0].tripStatus,'closed');

 assert.equal((await call('/api/log-books/vehicle/'+opening.data.id,'DELETE',{revision:1})).status,200);
 const retained=(await call('/api/log-books/vehicle')).data.records.find(r=>r.id===closing.data.id);
 assert.equal(retained.id,closing.data.id);assert.equal(retained.data.totalTrips,0);
 const manualAsset=(await db.query('INSERT INTO master_records(master_name,record_data) VALUES($1,$2) RETURNING id',[
  'Equipment master',JSON.stringify({category:'Vehicle',door:'V-MANUAL',currentLocation:'Sasti OC',equipmentName:'Tipper'}),
 ])).rows[0].id;
 for(const kind of ['vehicle','equipment']){
  pulseAvailable=false;const fallbackBody={...body,bookDate:'2026-12-22',assetId:kind==='vehicle'?manualAsset:4,manualBreakdownHours:'1.25',requestKey:randomUUID(),duplicateReason:'Test fixture: repeated card for the same tipper',meterGapReasons:{Hmr:{reason:'Trial run after repair'}}};
  const fallback=await call('/api/log-books/'+kind,'POST',fallbackBody);assert.equal(fallback.status,201,JSON.stringify(fallback.data));assert.equal(fallback.data.data.breakdownHours,1.25);assert.equal(fallback.data.data.breakdownHoursSource,'manual');
  pulseAvailable=true;const recovered=await call('/api/log-books/'+kind+'/'+fallback.data.id,'PUT',{...fallbackBody,revision:1});assert.equal(recovered.status,200);assert.equal(recovered.data.data.breakdownHours,0);assert.equal(recovered.data.data.breakdownHoursSource,'pulse');assert.equal(recovered.data.data.manualBreakdownHours,null);
 }


 // New manual grids round-trip through the existing authenticated save routes.
 const pdf='data:application/pdf;base64,'+Buffer.from('%PDF-1.4\nmanual test').toString('base64');
 const extra={breakdownDetails:[{detail:'Hose leak',startTime:'08:00',endTime:'08:20',actionTaken:'Replaced',mechanic:'Test',tmExecution:'Done',remark:'Checked'},{detail:'',startTime:'',endTime:'',actionTaken:'',mechanic:'',tmExecution:'',remark:''}],manualAttributes:[{name:'Material',value:'Coal'}],manualAttachments:[{name:'manual.pdf',data:pdf}],projectName:'Manual project'};
 for(const kind of ['vehicle','equipment']){
  const payload={...body,...extra,bookDate:'2026-12-23',assetId:kind==='vehicle'?manualAsset:4,requestKey:randomUUID(),...(kind==='vehicle'?
   {openingKmr:1050,closingKmr:1100,openingHmr:206.5,closingHmr:213,trips:[{...body.trips[0],jobType:'Coal haulage',remark:'Trip checked'}],scanMachineSummary:body.scanMachineSummary.slice(0,1)}:
   {openingHmr:206.5,closingHmr:213,jobDetails:[{jobType:'Loading',tripCount:18,uom:'Trips',startDate:'2026-12-18',startTime:'08:00',endDate:'2026-12-18',endTime:'09:00',remark:'Job checked'}]})};
  const made=await call('/api/log-books/'+kind,'POST',payload);assert.equal(made.status,201,JSON.stringify(made.data));assert.equal(made.data.data.breakdownDetails.length,1);assert.equal(made.data.data.breakdownDetails[0].remark,'Checked');assert.equal(made.data.data.manualAttachments[0].data,pdf);
  if(kind==='equipment')assert.equal(made.data.data.jobDetails[0].durationHours,1);else assert.equal(made.data.data.trips[0].remark,'Trip checked');
  const list=(await call('/api/log-books/'+kind)).data.records;const listed=list.find(row=>row.id===made.data.id);assert.equal(listed.data.manualAttachments[0].data,undefined,'register excludes attachment bodies');
  const attached=await call('/api/log-books/'+kind+'/'+made.data.id+'/manual-attachments');assert.equal(attached.status,200);assert.equal(attached.data.attachments[0].data,pdf);
  const edited=await call('/api/log-books/'+kind+'/'+made.data.id,'PUT',{...payload,revision:made.data.revision,breakdownDetails:[{...extra.breakdownDetails[0],remark:'Corrected'}]});assert.equal(edited.status,200);assert.equal(edited.data.data.breakdownDetails[0].remark,'Corrected');
 }

});



import {activeWorkOrders,workOrderJobTypes} from '../shared/trip-card-rules.mjs';
test('a vehicle card preserves coal and OB work contracts and totals within one shift',()=>{
 const contracts=[
  {id:'11',site:'Sasti OC',begin:'2026-12-01',end:'2026-12-31'},
  {id:'12',site:'Sasti OC',begin:'2026-12-18'},
  {id:'13',site:'Sasti OC',end:'2026-12-17'},
  {id:'14',site:'Jayant OC'},
  {id:'15',site:'Sasti OC',status:'inactive'},
 ];
 assert.deepEqual(activeWorkOrders(contracts,'Sasti OC','2026-12-18').map(row=>row.id),['11','12']);
 const card=normalizeLogBook('vehicle',{...input(),timeMode:'without',trips:[
  {equipmentName:'VPC-60',jobType:'Coal',workOrderId:'11',tripCount:4},
  {equipmentName:'VPC-60',jobType:'OB',workOrderId:'12',tripCount:6},
 ]});
 assert.equal(card.totalTrips,10);
 assert.deepEqual(card.trips.map(({workOrderId,jobType,tripCount})=>[workOrderId,jobType,tripCount]),[['11','Coal',4],['12','OB',6]]);
});

test('equipment job rows preserve individual Work Order Master selections',()=>{
 const order={jobs:[{jobType:' Coal '},{jobType:'OB'},{jobType:'Coal'},{jobType:''}]};
 assert.deepEqual(workOrderJobTypes(order),['Coal','OB']);
 const jobs=[{jobType:'Coal',workOrderId:'11',masterJob:true},{jobType:'OB',workOrderId:'12',masterJob:true}];
 const card=normalizeLogBook('equipment',{...input(),jobDetails:jobs});
 assert.deepEqual(card.jobDetails.map(({jobType,workOrderId,masterJob})=>({jobType,workOrderId,masterJob})),jobs);
});
