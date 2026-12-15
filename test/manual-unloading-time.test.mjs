// Owner, 7 Dec 2026 ("MIS Discussion Points & Solutions", Sl. No. 8): a tipper loaded at shift end is unloaded by the
// next driver, who does not write the unloading time. "If the unloading time is not there, you should provide a manual
// unloading-time row ... the MIS user will put the time manually, the entry will get closed".
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import express from 'express';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {LOG_BOOK_SCHEMA,registerLogBooks} from '../server/routes/log-book.mjs';
import {addManualUnloading,assertTripsFinished,openTripBefore,openTripAnswer,MANUAL_UNLOADING_REMARK} from '../server/rules/vlb-unfinished-trip.mjs';
import {isUnloadingOnlyTrip} from '../shared/trip-card-rules.mjs';
import {vlbCountedTrips} from '../shared/vlb-trip-handover.mjs';

process.env.BATCH_COVERAGE_STOP_FROM='off';
process.env.VLB_BATCH_ORDER_FROM='off';
process.env.VLB_MULTI_DAY_BATCHES_UNTIL='off';

const row=(loadingTime,unloadingTime,equipmentName='EX1')=>({equipmentName,loadingTime,unloadingTime,tripCount:1});
const card=(trips,extra={})=>({bookDate:'2026-12-08',cardShift:'II',assetId:118,timeMode:'with',masterShiftStart:'13:00',shiftHours:8,trips,...extra});
const client=previous=>({query:async sql=>({rows:/pg_advisory/.test(sql)?[]:previous})});
// S38 is loaded at 12:30 in Shift A, which ends at 13:00, and is not unloaded.
const openPrevious=[{id:9,book_no:'VLB_M/08TH-DEC26/S1/009',data:card([row('11:40','12:00'),row('12:30','')],{cardShift:'I',masterShiftStart:'05:00'})}];
const closedPrevious=[{id:9,book_no:'VLB_M/08TH-DEC26/S1/009',data:card([row('11:40','12:00')],{cardShift:'I',masterShiftStart:'05:00'})}];

test('the time typed by MIS becomes the first row and closes the previous card\'s open trip',async()=>{
 const next=card([row('13:40','14:00')]);
 assert.equal(await addManualUnloading(client(openPrevious),next,{manualUnloadingTime:'13:20'}),true);
 assert.equal(next.trips.length,2);
 assert.deepEqual({...next.trips[0]},{equipmentName:'',originalEquipmentName:'',loadingTime:'',unloadingTime:'13:20',tripCount:1,remark:MANUAL_UNLOADING_REMARK,manualUnloading:true});
 assert.equal(isUnloadingOnlyTrip(next.trips[0]),true);
 assert.equal(vlbCountedTrips(next.trips[0],'with'),0,'the trip stays counted on the card that loaded it');
 await assertTripsFinished(client(openPrevious),next);
 assert.deepEqual(next.trips[0].handoverFrom,{logBookId:'9',bookNo:'VLB_M/08TH-DEC26/S1/009',row:2,loadingTime:'12:30',bookDate:'2026-12-08'});
});

test('without a typed time the card is refused as before, and the refusal still names the open trip',async()=>{
 const next=card([row('13:40','14:00')]);
 assert.equal(await addManualUnloading(client(openPrevious),next,{}),false);
 assert.equal(next.trips.length,1);
 await assert.rejects(assertTripsFinished(client(openPrevious),next),/loaded at 12:30 and never unloaded/);
});

test('a time already on the card wins: nothing is added',async()=>{
 const next=card([row('','13:15',''),row('13:40','14:00')]);
 assert.equal(await addManualUnloading(client(openPrevious),next,{manualUnloadingTime:'13:20'}),false);
 assert.equal(next.trips.length,2);assert.equal(next.trips[0].unloadingTime,'13:15');
});

test('no open trip before the card, a November card and a card without trip times take no manual row',async()=>{
 const fresh=card([row('13:40','14:00')]);
 assert.equal(await addManualUnloading(client(closedPrevious),fresh,{manualUnloadingTime:'13:20'}),false);
 const november=card([row('13:40','14:00')],{bookDate:'2026-11-20'});
 assert.equal(await addManualUnloading(client(openPrevious),november,{manualUnloadingTime:'13:20'}),false);
 const untimed=card([{equipmentName:'EX1',loadingTime:'',unloadingTime:'',tripCount:4}],{timeMode:'without'});
 assert.equal(await addManualUnloading(client(openPrevious),untimed,{manualUnloadingTime:'13:20'}),false);
 assert.equal(fresh.trips.length+november.trips.length+untimed.trips.length,3);
});

test('a typed time is judged like a written one: it must be a time, and after the loading',async()=>{
 await assert.rejects(addManualUnloading(client(openPrevious),card([row('13:40','14:00')]),{manualUnloadingTime:'25:10'}),/is not a time/);
 const early=card([row('13:40','14:00')],{cardShift:'I',masterShiftStart:'05:00'});
 // a second card of the same shift, later than the open one: 12:10 is before the 12:30 loading
 assert.equal(await addManualUnloading(client(openPrevious),early,{manualUnloadingTime:'12:10'}),true);
 await assert.rejects(assertTripsFinished(client(openPrevious),early),/comes before that loading/);
 const nextDay=[{id:9,book_no:'VLB_M/07TH-DEC26/S3/009',data:card([row('04:50','')],{bookDate:'2026-12-07',cardShift:'III',masterShiftStart:'21:00'})}];
 const morning=card([row('05:30','05:50')],{cardShift:'I',masterShiftStart:'05:00'});
 assert.equal(await addManualUnloading(client(nextDay),morning,{manualUnloadingTime:'04:45'}),true);
 await assert.rejects(assertTripsFinished(client(nextDay),morning),/comes before that loading/);
});

test('the screen is told the open trip of the previous card',async()=>{
 const found=await openTripBefore(client(openPrevious),{assetId:118,bookDate:'2026-12-08',bookShiftCode:'S2',timeMode:'without'});
 assert.deepEqual(openTripAnswer(found),{logBookId:'9',bookNo:'VLB_M/08TH-DEC26/S1/009',bookDate:'2026-12-08',shift:'Shift A',row:2,loadingTime:'12:30',tripCount:1,equipmentName:'EX1'});
 assert.equal(openTripAnswer(await openTripBefore(client(closedPrevious),{assetId:118,bookDate:'2026-12-08',bookShiftCode:'S2'})),null);
 assert.equal(openTripAnswer(null),null);
});

test('the save, the answer and the two screens carry it',()=>{
 const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
 const save=read('server/routes/log-book.mjs');
 assert.match(save,/await addManualUnloading\(client,data,input,\{recordId,lock\}\)/);
 assert.ok(save.indexOf('addManualUnloading(client,data,input')<save.indexOf('assertTripTimesInOrder(data);'),'the row is added before the times are judged');
 assert.match(save,/row\.manualUnloading===true&&!loadingTime&&unloadingTime\?\{manualUnloading:true\}/);
 assert.match(save,/openTrip:openTripAnswer\(await openTripBefore\(/);
 const panel=read('src/previous-readings.jsx');
 assert.match(panel,/Manual unloading time \(not on the card\)/);
 assert.match(panel,/needsManualUnloading\(result,unloading\)&&<ManualUnloading/);
 assert.match(read('src/log-book-form.jsx'),/unloading=\{kind==='vehicle'\?\{value:form\.manualUnloadingTime/);
 assert.match(read('src/meter-gap-scan.jsx'),/update\('manualUnloadingTime',value\)/);
});

async function site(t){
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB);'+LOG_BOOK_SCHEMA);
 const masters=[
  ['Equipment master',{category:'Vehicle',door:'V1',currentLocation:'Sasti OC',equipmentName:'Tipper'}],
  ['Equipment master',{category:'LMV',door:'L1',currentLocation:'Sasti OC',equipmentName:'Pickup'}],
  ['Users & employees',{login:'alice',employee:'Alice',employeeId:'CM-1',userRoles:'MIS User',status:'active',site:'Sasti OC'}],
  ['Users & employees',{login:'bob',employee:'Bob',employeeId:'CM-2',userRoles:'MIS User',status:'active',site:'Sasti OC'}],
  ['Shift Master',{site:'Sasti OC',shiftName:'Shift A',shiftCode:'I',startTime:'05:00:00',endTime:'13:00:00'}],
  ['Shift Master',{site:'Sasti OC',shiftName:'Shift B',shiftCode:'II',startTime:'13:00:00',endTime:'21:00:00'}],
  ['Equipment master',{category:'Equipment',door:'D1',equipmentName:'Dozer D1',group:'Dozer',currentLocation:'Sasti OC'}],
  ['Equipment master',{category:'Equipment',equipmentGroup:'DRILL',door:'DR-01',equipmentName:'D75K',currentLocation:'Sasti OC'}],
 ];
 const ids={};for(const [name,data] of masters){const {rows}=await db.query('INSERT INTO master_records(master_name,record_data) VALUES($1,$2) RETURNING id',[name,JSON.stringify(data)]);ids[data.door||data.login||data.shiftName]=String(rows[0].id);}
 const query=(sql,args)=>sql.includes('pg_advisory_xact_lock')?Promise.resolve({rows:[]}):!args&&sql.includes(';')?db.exec(sql):db.query(sql,args);
 const pool={query,connect:async()=>({query,release(){}})};
 const app=express();app.use(express.json({limit:'5mb'}));
 const requireSession=(req,res,next)=>{if(!req.headers.authorization)return res.status(401).json({error:'Sign in'});req.session={login:req.headers.authorization,role:'super',site:req.headers.authorization==='bob'?'Sasti OC':undefined,permissions:{adminLevel:req.headers.authorization==='alice'?'Admin':''}};next()};
 registerLogBooks(app,{pool,requireSession,requireAdministrator:(req,res,next)=>next(),pulseMasterSync:{status:()=>({connected:false}),readBreakdownRequests:async()=>[]}});
 app.use((error,req,res,next)=>res.status(500).json({error:error.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.on('listening',resolve));t.after(()=>{server.closeAllConnections();server.close()});
 const base=`http://127.0.0.1:${server.address().port}`;
 const call=async(route,method='GET',body,auth='alice')=>{const r=await fetch(base+route,{method,headers:{Authorization:auth,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()}};
 const batch=async(date,shift='S1')=>{const made=await call('/api/vlb-batches','POST',{site:'Sasti OC',date,shift,requestKey:randomUUID()});assert.equal(made.status,201,JSON.stringify(made.data));return made.data.id;};
 const close=async id=>{const closed=await call('/api/vlb-batches/'+id+'/close','POST',{});assert.equal(closed.status,200,JSON.stringify(closed.data));};
 return {db,ids,call,batch,close};
}

test('through the save: the card of the next shift is refused, the screen is told the open trip, and the typed time closes it',async t=>{
 const {ids,call,batch,close}=await site(t);
 const vlb=(shift,hmr,kmr,trips,more={})=>({bookDate:'2026-12-18',location:'Sasti OC',assetId:ids.V1,employeeId:ids.alice,shiftId:ids[shift==='I'?'Shift A':'Shift B'],shiftHours:8,cardShift:shift,openingKmr:kmr[0],closingKmr:kmr[1],openingHmr:hmr[0],closingHmr:hmr[1],timeMode:'with',trips,requestKey:randomUUID(),...more});
 const trip=(loadingTime,unloadingTime)=>({equipmentName:'D1',loadingTime,unloadingTime,tripCount:1});
 const first=await batch('2026-12-18');
 const loaded=await call('/api/log-books/vehicle','POST',vlb('I',[100,106],[1000,1050],[trip('08:00','08:20'),trip('12:30','')]));
 assert.equal(loaded.status,201,JSON.stringify(loaded.data));
 const elb=await call('/api/log-books/equipment','POST',{bookDate:'2026-12-18',location:'Sasti OC',assetId:ids.D1,employeeId:ids.bob,shiftId:ids['Shift A'],shiftHours:8,openingHmr:1,closingHmr:3,requestKey:randomUUID()});
 assert.equal(elb.status,201,JSON.stringify(elb.data));
 await close(first);
 await batch('2026-12-18','S2');
 const next=vlb('II',[106,110],[1050,1080],[trip('13:40','14:00')]);
 const refused=await call('/api/log-books/vehicle','POST',next);
 assert.equal(refused.status,400);assert.match(refused.data.error,/ends with trip 2 loaded at 12:30 and never unloaded/);
 const asked=await call('/api/log-book-previous-readings?kind=vehicle&assetId='+ids.V1+'&bookDate=2026-12-18&shift=S2&location=Sasti+OC');
 assert.equal(asked.status,200,JSON.stringify(asked.data));
 assert.equal(asked.data.openTrip.loadingTime,'12:30');assert.equal(asked.data.openTrip.row,2);assert.equal(asked.data.openTrip.bookNo,loaded.data.book_no);
 const early=await call('/api/log-books/vehicle','POST',{...next,manualUnloadingTime:'13:50'});
 assert.equal(early.status,400,'a typed time after the first loading of this card is refused like a written one: '+JSON.stringify(early.data));
 const saved=await call('/api/log-books/vehicle','POST',{...next,manualUnloadingTime:'13:20'});
 assert.equal(saved.status,201,JSON.stringify(saved.data));
 const rows=saved.data.data.trips;
 assert.equal(rows.length,2);assert.equal(rows[0].manualUnloading,true);assert.equal(String(rows[0].unloadingTime).slice(0,5),'13:20');assert.equal(rows[0].loadingTime,'');
 assert.equal(rows[0].handoverFrom.bookNo,loaded.data.book_no);assert.equal(rows[1].gapMinutes,20);
 assert.equal(saved.data.data.totalTrips,1,'the carried trip is counted on the card that loaded it');
 const after=await call('/api/log-book-previous-readings?kind=vehicle&assetId='+ids.V1+'&bookDate=2026-12-19&shift=S1&location=Sasti+OC');
 assert.equal(after.data.openTrip,null);
});
