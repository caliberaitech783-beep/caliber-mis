// MIS, 26 Dec 2026: "DLB Entry not editable - Need all features Editable", and "IN ELB Negative Entry is Taking in the
// HMR This Should Not Happen". A saved Drill Log Book can change its rig, operator, shift, Day / Night and Work Order
// (never its batch, site or date), each change passing the checks of a new card; an ELB never saves a negative HMR.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {fixedDrillJobs} from '../shared/drill-log-book.mjs';
import {normalizeLogBook,registerLogBooks} from '../server/routes/log-book.mjs';

const MASTERS=[
 ['Equipment master',{category:'Equipment',equipmentGroup:'DRILL',door:'DR-01',equipmentName:'D75K',currentLocation:'Sasti OB'}],   // 1
 ['C-Dir Employee master',{name:'Drill Operator',empId:'CMPL100',site:'Sasti OB'}],                                                   // 2
 ['Shift Master',{site:'Sasti OB',shiftName:'Shift A',startTime:'05:00:00',endTime:'13:00:00'}],                                      // 3
 ['Shift Master',{site:'Sasti OB',shiftName:'Shift C',startTime:'21:00:00',endTime:'05:00:00'}],                                      // 4
 ['Equipment master',{category:'Equipment',equipmentGroup:'DRILL',door:'DR-02',equipmentName:'D50K',currentLocation:'Sasti OB'}],   // 5
 ['Equipment master',{category:'Equipment',equipmentGroup:'Excavator',door:'E-9',equipmentName:'PC 1250',currentLocation:'Sasti OB'}],// 6
 ['C-Dir Employee master',{name:'Second Operator',empId:'CMPL200',site:'Sasti OB'}],                                                  // 7
 ['C-Dir Employee master',{name:'Majri Operator',empId:'CMPL300',site:'Majri OB'}],                                                   // 8
 ['Equipment master',{category:'Equipment',equipmentGroup:'DRILL',door:'DR-77',equipmentName:'D75K',currentLocation:'Majri OB'}],   // 9
];
async function site(t){
 const db=new PGlite();t.after(()=>db.close());await db.exec('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB)');
 for(const [name,data] of MASTERS)await db.query('INSERT INTO master_records(master_name,record_data) VALUES($1,$2)',[name,JSON.stringify(data)]);
 const query=(sql,args)=>sql.includes('pg_advisory_xact_lock')?Promise.resolve({rows:[]}):!args&&sql.includes(';')?db.exec(sql):db.query(sql,args),pool={query,connect:async()=>({query,release(){}})};
 const app=express();app.use(express.json());const auth=(req,res,next)=>{req.session={login:'dlb-test',role:'super',permissions:{adminLevel:'Admin'}};next()};registerLogBooks(app,{pool,requireSession:auth,requireAdministrator:auth});app.use((e,req,res,next)=>res.status(500).json({error:e.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.on('listening',resolve));t.after(()=>{server.closeAllConnections();server.close()});const url=`http://127.0.0.1:${server.address().port}`;
 const call=async(path,method='GET',body)=>{const response=await fetch(url+path,{method,headers:{Authorization:'admin','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:response.status,data:await response.json()}};
 assert.equal((await call('/api/log-books/options')).status,200);
 const batchId=randomUUID();await db.query("INSERT INTO mis_vlb_batches(id,name,site,book_date,shift,sequence,created_by,request_key,stage,vlb_locked_at,lmv_locked_at) VALUES($1,'DLB edit batch','Sasti OB','2026-12-08','S1',1,'dlb-test',$2,'dlb_open',NOW(),NOW())",[batchId,randomUUID()]);
 const body=(more={})=>({bookDate:'2026-12-08',location:'Sasti OB',assetId:'1',employeeId:'2',shiftId:'3',shiftPeriod:'day',batchId,compressorOpening:1000,compressorClosing:1010,machineOpening:1200,machineClosing:1212,jobRows:fixedDrillJobs(),breakdowns:[],requestKey:randomUUID(),...more});
 return {db,call,body};
}

test('a saved DLB changes its rig and its operator, and keeps what it held before',async t=>{
 const {db,call,body}=await site(t);
 const first=body(),saved=await call('/api/drill-log-books','POST',first);assert.equal(saved.status,201,JSON.stringify(saved.data));
 const rig=await call('/api/drill-log-books/'+saved.data.id,'PUT',{...first,assetId:'5',revision:saved.data.revision});
 assert.equal(rig.status,200,JSON.stringify(rig.data));assert.equal(rig.data.data.rigNo,'DR-02');assert.equal(rig.data.data.rigName,'D50K');assert.equal(rig.data.data.operatorName,'Drill Operator');
 assert.equal(String((await db.query('SELECT asset_id FROM mis_log_books WHERE id=$1',[saved.data.id])).rows[0].asset_id),'5');
 assert.equal(rig.data.data.requestKey,saved.data.data.requestKey,'the save reference stays the card\'s own');
 assert.deepEqual(rig.data.data.identityChanges.map(row=>[row.by,row.from,row.to]),[['dlb-test',{rigNo:'DR-01'},{rigNo:'DR-02'}]]);
 const operator=await call('/api/drill-log-books/'+saved.data.id,'PUT',{...first,assetId:'5',employeeId:'7',revision:rig.data.revision});
 assert.equal(operator.status,200,JSON.stringify(operator.data));assert.equal(operator.data.data.operatorName,'Second Operator');assert.equal(operator.data.data.caliberId,'CMPL200');assert.equal(operator.data.data.rigNo,'DR-02');
 assert.equal(operator.data.data.identityChanges.length,2);
 // The batch's own copy follows, and the freed rig takes a new card.
 assert.equal((await db.query('SELECT snapshot FROM mis_dlb_batch_entries WHERE logbook_id=$1',[saved.data.id])).rows[0].snapshot.data.rigNo,'DR-02');
 assert.equal((await call('/api/drill-log-books','POST',body())).status,201);
});

test('a changed rig, operator or shift passes the checks of a new card',async t=>{
 const {call,body}=await site(t);
 const first=body(),saved=await call('/api/drill-log-books','POST',first);assert.equal(saved.status,201,JSON.stringify(saved.data));
 const put=more=>call('/api/drill-log-books/'+saved.data.id,'PUT',{...first,...more,revision:saved.data.revision});
 const excavator=await put({assetId:'6'});assert.equal(excavator.status,400);assert.match(excavator.data.error,/drill machine/);
 const otherSiteRig=await put({assetId:'9'});assert.equal(otherSiteRig.status,400);assert.match(otherSiteRig.data.error,/not assigned to this site/);
 const otherSiteOperator=await put({employeeId:'8'});assert.equal(otherSiteOperator.status,400);assert.match(otherSiteOperator.data.error,/operator assigned to this location/);
 const night=await put({shiftPeriod:'night'});assert.equal(night.status,409);assert.match(night.data.error,/Shift III \(C\)|belonging to this batch/);
 const date=await put({bookDate:'2026-12-09'});assert.equal(date.status,409);assert.match(date.data.error,/retain its batch, site and date/);
 // A second card of the batch cannot be moved onto the first card's rig and drill shift.
 const second=body({assetId:'5',employeeId:'7',compressorOpening:500,compressorClosing:505,machineOpening:700,machineClosing:706}),other=await call('/api/drill-log-books','POST',second);assert.equal(other.status,201,JSON.stringify(other.data));
 const clash=await call('/api/drill-log-books/'+other.data.id,'PUT',{...second,assetId:'1',revision:other.data.revision});assert.equal(clash.status,409);assert.match(clash.data.error,/already exists for this rig, date and drill shift/);
 // Nothing was written by the refused edits.
 const still=await call('/api/drill-log-books');assert.deepEqual(still.data.records.map(row=>[row.data.rigNo,row.revision]).sort(),[['DR-01',1],['DR-02',1]]);
});

test('the DLB edit screen leaves rig, Work Order, operator, shift and Shift Hrs open, and the date closed',()=>{
 const source=readFileSync(new URL('../src/drill-log-book.jsx',import.meta.url),'utf8');
 assert.equal(source.split('disabled={Boolean(initialRecord)').length-1,0);
 assert.match(source,/<input required readOnly=\{Boolean\(initialRecord\)\} type="date"/);
});

test('an ELB never saves a negative HMR or negative working hours',()=>{
 const elb=more=>normalizeLogBook('equipment',{bookDate:'2026-12-08',location:'Sasti OB',assetId:1,employeeId:2,shiftId:3,shiftHours:8,openingHmr:100,closingHmr:106,...more});
 assert.equal(elb().totalWorkingHmr,6);
 assert.equal(elb({openingHmr:0,closingHmr:0}).totalWorkingHmr,0);
 assert.throws(()=>elb({openingHmr:-10,closingHmr:-5}),/Opening HMR cannot be negative/);
 assert.throws(()=>elb({openingHmr:-2,closingHmr:3}),/Opening HMR cannot be negative/);
 assert.throws(()=>elb({openingHmr:100,closingHmr:-1}),/Closing HMR cannot be negative/);
 assert.throws(()=>elb({openingHmr:100,closingHmr:95}),/Closing HMR 95 is below opening HMR 100\. Negative working hours cannot be saved/);
 // A machine that did not work keeps its blank or equal readings, and may not hold a negative one either.
 assert.equal(elb({shiftStatus:'breakdown',employeeId:'',openingHmr:'',closingHmr:''}).totalWorkingHmr,0);
 assert.throws(()=>elb({shiftStatus:'breakdown',employeeId:'',openingHmr:-4,closingHmr:''}),/Opening HMR cannot be negative/);
});
