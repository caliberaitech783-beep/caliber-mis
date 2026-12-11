import test from 'node:test';
import assert from 'node:assert/strict';
import {DUMMY_EMPLOYEE_IDS,isDummyEmployeeId,dummyEmployeeId,isMisOnlyDriver,cardHasDummyEmployee,retiredEmployeeId} from '../shared/dummy-employee-ids.mjs';
import {employeeOnHrList,employeeAtLocation} from '../shared/log-book-access.mjs';
import {fetchRefusal} from '../shared/caliber-id-check.mjs';
import {shareCardOperator} from '../shared/log-book-shared-shift.mjs';
import {assertCombinedShiftMeters} from '../server/rules/log-book-shift-hmr.mjs';
import {buildManpowerReport} from '../server/rules/manpower-report.mjs';

test('the five dummy IDs of temporary drivers are recognised in every spelling',()=>{
 assert.deepEqual(DUMMY_EMPLOYEE_IDS.map(row=>row.id),['CMLL12893','CMLL8856','CMLL12238','CMLL17805','CMLL12227']);
 // Owner, 1 Dec 2026 (R4): the bare number of a dummy ID ("8856", "12238") is the dummy ID too, for duties dated
 // 1 December 2026, Shift A onward (cutoff). An earlier duty, or no date, keeps the earlier reading.
 const december={date:'2026-12-01'},november={date:'2026-11-30'};
 for(const value of ['CMLL12893','cmll 12238','CMPL8856',' CMLL-12227 '])assert.equal(isDummyEmployeeId(value),true,value);
 for(const value of ['8856',' 12238 ','88-56'])assert.equal(isDummyEmployeeId(value,december),true,value);
 for(const value of ['8856',' 12238 ','88-56']){assert.equal(isDummyEmployeeId(value),false,value+' without a date');assert.equal(isDummyEmployeeId(value,november),false,value+' in November');}
 for(const value of ['CMLL3228','CMLL188152','3228','88560','CMXX8856','',null])assert.equal(isDummyEmployeeId(value,december),false,String(value));
 for(const value of ['8856','CMPL8856','cmll 8856'])assert.equal(dummyEmployeeId(value,december),'CMLL8856',value);
 assert.equal(['8856'].some(isDummyEmployeeId),false,'an array index passed by Array.some is not a date');
 assert.equal(cardHasDummyEmployee({employeeCode:'8856',bookDate:'2026-12-01'}),true,'the number written on a December card');
 assert.equal(cardHasDummyEmployee({employeeCode:'8856',bookDate:'2026-11-30'}),false,'a November card keeps the earlier reading');
 assert.equal(isMisOnlyDriver({caliberId:'CMPL12893'}),true);assert.equal(isMisOnlyDriver({caliberId:'CMLL12893'}),true);assert.equal(isMisOnlyDriver({caliberId:'CMLL8856'}),false);
 assert.equal(cardHasDummyEmployee({caliberId:'CMLL12227'}),true);
 assert.equal(cardHasDummyEmployee({caliberId:'CMPL3228'}),false);
});

// Owner, 6 Dec 2026: "Retire CMLL18152" (DCH East's shared ID, about 100 November cards with no driver named).
test('CMLL18152 (DCH East) is retired: no longer a dummy ID, on no list, refused with its own reason',()=>{
 for(const value of ['CMLL18152','CMPL18152','cmpl 18152','18152'])assert.equal(isDummyEmployeeId(value,{date:'2026-12-06'}),false,value);
 assert.equal(cardHasDummyEmployee({caliberId:'CMPL18152',bookDate:'2026-11-01'}),false);
 for(const record of [{employeeId:'CMPL18152'},{caliberId:'CMLL18152'}])assert.equal(retiredEmployeeId(record)?.id,'CMLL18152',JSON.stringify(record));
 assert.equal(retiredEmployeeId({employeeId:'CMPL3000',caliberCode:'CMLL18152'}),null,'a custom Caliber ID that reuses the number is a real person');
 const shared={employeeId:'CMPL18152',caliberId:'CMPL18152',name:'DCH EAST',designation:'DATA ENTRY OPERATOR',site:'DCH EAST OC',hrListed:true};
 assert.equal(employeeOnHrList(shared),false);assert.equal(employeeAtLocation(shared,'DCH EAST OC','2026-12-06'),false);
 assert.match(fetchRefusal(shared,'DCH EAST OC','2026-12-06'),/CMLL18152 \(DCH EAST\) was the shared ID at DCH EAST OC\. It is not used from 06\.12\.2026\. Put the real driver or operator on the card\./);
});

test('CMLL15602 (Gauri Pauni) is retired: no longer a dummy ID, on no list, refused with its own reason',()=>{
 for(const value of ['CMLL15602','CMPL15602','cmpl 15602'])assert.equal(isDummyEmployeeId(value,{date:'2026-12-05'}),false,value);
 assert.equal(cardHasDummyEmployee({caliberId:'CMPL15602',bookDate:'2026-11-18'}),false);
 for(const record of [{employeeId:'CMPL15602'},{caliberId:'CMLL15602'},{employeeId:'CMPL015602'}])assert.equal(retiredEmployeeId(record)?.id,'CMLL15602',JSON.stringify(record));
 assert.equal(retiredEmployeeId({employeeId:'CMPL3000',caliberCode:'CMLL15602'}),null,'a custom Caliber ID that reuses the number is a real person');
 assert.equal(retiredEmployeeId({employeeId:'CMPL1560'}),null);
 const testing={employeeId:'CMPL15602',caliberId:'CMPL15602',name:'TESTING',site:'Gauri Pauni OC'};
 assert.equal(employeeOnHrList(testing),false);assert.equal(employeeOnHrList({...testing,hrListed:true}),false,'an HR mark does not bring it back');
 assert.equal(employeeAtLocation(testing,'Gauri Pauni OC','2026-12-05'),false);
 assert.match(fetchRefusal(testing,'Gauri Pauni OC','2026-12-05'),/CMLL15602 \(TEASTING\) was the shared ID at GAURI POUNI OC\. It is not used from 05\.12\.2026\. Put the real driver or operator on the card\./);
 assert.equal(employeeOnHrList({employeeId:'CMPL3000',caliberCode:'CMLL15602',name:'Real'}),true);
});

test('two cards under one dummy ID are different drivers, except for the second sheet of one trip card',()=>{
 const dummy={employeeId:77,caliberId:'CMLL8856'},real={employeeId:21,caliberId:'CMPL3228'};
 assert.equal(shareCardOperator(dummy,{...dummy}),false);
 assert.equal(shareCardOperator(dummy,{...dummy},{sameDummy:true}),true);
 assert.equal(shareCardOperator(real,{...real}),true);
 assert.equal(shareCardOperator(dummy,real),false);
});

test('a dummy ID may drive several vehicles in one shift without the driver HMR limit; the vehicle limit stays',async()=>{
 const others=[{id:1,book_no:'VLB-1',site:'Jayant OC',asset_id:2,data:{bookShiftCode:'S1',openingHmr:0,closingHmr:8}},{id:2,book_no:'VLB-2',site:'Jayant OC',asset_id:3,data:{bookShiftCode:'S1',openingHmr:0,closingHmr:8}}];
 const client={query:async sql=>({rows:/asset_id,data FROM/.test(sql)?others:[]})};
 const data={assetId:1,location:'Jayant OC',bookDate:'2026-11-15',bookShiftCode:'S1',shiftHours:8,employeeId:77,openingHmr:0,closingHmr:8};
 await assert.rejects(()=>assertCombinedShiftMeters(client,'vehicle',{...data,caliberId:'CMPL3228'}),error=>error.details?.code==='driver_shift_hmr_limit');
 await assertCombinedShiftMeters(client,'vehicle',{...data,caliberId:'CMLL8856'});
 const sameVehicle={query:async sql=>({rows:/asset_id,data FROM/.test(sql)?[]:[{id:3,book_no:'VLB-3',site:'Jayant OC',data:{bookShiftCode:'S1',openingHmr:0,closingHmr:8}}]})};
 await assert.rejects(()=>assertCombinedShiftMeters(sameVehicle,'vehicle',{...data,caliberId:'CMLL8856'}),error=>error.details?.code==='shift_hmr_limit');
});

test('one dummy ID can save several cards on one tipper in the same shift; a real driver cannot',async()=>{
 const {assertSingleVlbCardPerShift}=await import('../server/rules/vlb-duplicate-card.mjs');
 const card=(id,caliberId)=>({id,book_no:'VLB-'+id,data:{location:'Jayant OC',bookShiftCode:'S1',employeeId:77,caliberId,scanCardNumber:'500'}});
 const data=caliberId=>({assetId:1,door:'V1',location:'Jayant OC',bookDate:'2026-11-15',bookShiftCode:'S1',employeeId:77,caliberId,scanCardId:'scan-9',scanCardNumber:'500'});
 const dummy={query:async()=>({rows:[card(1,'CMLL8856'),card(2,'CMLL8856'),card(3,'CMLL8856')]})};
 assert.deepEqual(await assertSingleVlbCardPerShift(dummy,data('CMLL8856')),[]);
 const real={query:async()=>({rows:[card(1,'CMPL3228')]})};
 await assert.rejects(()=>assertSingleVlbCardPerShift(real,data('CMPL3228')),error=>error.details?.code==='duplicate_card');
});

test('a dummy ID in all three shifts of one day raises no OT flag',()=>{
 const site='Jayant OC',date='2026-11-10';
 const shifts=[['A','05:00','13:00'],['B','13:00','21:00'],['C','21:00','05:00']].map(([shiftCode,startTime,endTime],i)=>({id:String(31+i),site,shiftCode,shiftName:'Shift '+shiftCode,startTime,endTime,status:'Active'}));
 const employees=[{id:'21',caliberId:'CMPL3228',caliberCode:'CMLL3228',name:'Driver One'},{id:'77',caliberId:'CMLL8856',caliberCode:'CMLL8856',name:'ABC'}];
 const assets=[1,2,3].map(id=>({id:String(id),door:'V'+id,site,category:'Vehicle',group:'Tipper',make:'Volvo',model:'FMX'}));
 const card=(id,shift,employeeId,caliberId)=>{const data={bookDate:date,location:site,assetId:shift,employeeId,caliberId,shiftId:30+shift,shiftName:'Shift '+['A','B','C'][shift-1],bookShiftCode:'S'+shift,masterShiftStart:shifts[shift-1].startTime,door:'V'+shift,openingHmr:100,closingHmr:108,openingKmr:1000,closingKmr:1100,totalTrips:5,trips:[]};
  return {id,book_no:'CARD-'+id,book_type:'vehicle',book_date:date,site,asset_id:shift,data,batches:[{id:'b'+shift,name:'BATCH-S'+shift,closed_at:'2026-11-11'}]};};
 const report=records=>buildManpowerReport({records,assets,employees,shifts,filters:{from:date,to:date}});
 assert.equal(report([1,2,3].map(s=>card(s,s,21,'CMPL3228'))).ot.length,1);
 const dummy=report([1,2,3].map(s=>card(s,s,77,'CMLL8856')));
 assert.equal(dummy.ot.length,0);
 assert.equal(dummy.performance.length,3);
});

test('the Fetch box refuses CMPL15602 at Gauri Pauni and names the reason',async t=>{
 const {PGlite}=await import('@electric-sql/pglite'),{default:express}=await import('express'),{registerErpEmployees}=await import('../server/routes/erp-employee-source.mjs');
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB)');
 await db.query("INSERT INTO master_records(master_name,record_data) VALUES('Employee master',$1)",[JSON.stringify({caliberId:'CMPL15602',employeeId:'CMPL15602',name:'TESTING',designation:'PC Operator',site:'Gauri Pauni OC'})]);
 const app=express();app.use(express.json());
 registerErpEmployees(app,{getSiteScope:async()=>({sites:null}),pool:{query:(...args)=>db.query(...args)},requireSession:(r,s,n)=>n(),requireAdministrator:(r,s,n)=>n()});
 const server=app.listen(0);t.after(()=>server.close());
 for(const id of ['CMPL15602','CMLL15602','15602']){
  const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/log-books/employee-lookup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({caliberId:id,location:'Gauri Pauni OC',bookDate:'2026-12-05'})});
  const body=await r.json();assert.equal(r.status,403,id);assert.match(body.error,/was the shared ID at GAURI POUNI OC/,id);
 }
});
