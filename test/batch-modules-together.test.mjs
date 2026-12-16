import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import express from 'express';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {LOG_BOOK_SCHEMA,registerLogBooks} from '../server/routes/log-book.mjs';
import {fixedDrillJobs} from '../shared/drill-log-book.mjs';
import {batchModulesTogether,batchStagesFree,batchStagesFreeInfo,MODULES_TOGETHER_NOTE} from '../shared/batch-modules-together.mjs';
process.env.BATCH_COVERAGE_STOP_FROM='off'; // Every machine needs an answer before close: covered in batch-fleet-coverage.test.mjs and batch-coverage-stop.test.mjs.
process.env.VLB_BATCH_ORDER_FROM='off';
process.env.VLB_MULTI_DAY_BATCHES_UNTIL='off';
process.env.VLB_BATCH_LOCK_PAUSE_UNTIL='off'; // the November pause is over; this file checks the permanent rule

// Owner, 7 Dec 2026, "MIS Discussion Points & Solutions", Sl. No. 6: one batch, its four modules worked in tandem.
const setting=(t,value)=>{const before=process.env.BATCH_MODULES_TOGETHER;value===undefined?delete process.env.BATCH_MODULES_TOGETHER:process.env.BATCH_MODULES_TOGETHER=value;t.after(()=>before===undefined?delete process.env.BATCH_MODULES_TOGETHER:process.env.BATCH_MODULES_TOGETHER=before);};

test('the four modules are worked together by default; the Azure setting brings the stage order back',()=>{
 const later=new Date('2027-03-01T00:00:00Z');
 assert.equal(batchModulesTogether({}),true);
 assert.equal(batchStagesFree({},later),true,'not a window: it does not end');
 for(const off of ['off','0','false','no','OFF']){
  assert.equal(batchModulesTogether({BATCH_MODULES_TOGETHER:off}),false);
  assert.equal(batchStagesFree({BATCH_MODULES_TOGETHER:off},later),false);
 }
 assert.equal(batchStagesFree({BATCH_MODULES_TOGETHER:'off'},new Date('2026-11-25T00:00:00Z')),true,'the old pause still counted in its own days');
 const info=batchStagesFreeInfo({},later);
 assert.deepEqual(info,{active:true,until:null,endsAt:null,together:true,note:MODULES_TOGETHER_NOTE});
 assert.match(info.note,/VLB, LMV, DLB and ELB are worked together/);
 assert.match(info.note,/every VLB, ELB and LMV machine of the site has an answer/);
 const off=batchStagesFreeInfo({BATCH_MODULES_TOGETHER:'off'},later);
 assert.equal(off.active,false);assert.equal(off.together,false);assert.equal(off.note,'');
});

async function site(t){
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB);'+LOG_BOOK_SCHEMA);
 const masters=[
  ['Equipment master',{category:'Vehicle',door:'V1',currentLocation:'Majri OC',equipmentName:'Tipper'}],
  ['Equipment master',{category:'LMV',door:'L1',currentLocation:'Majri OC',equipmentName:'Pickup'}],
  ['Users & employees',{login:'alice',employee:'Alice',employeeId:'CM-1',userRoles:'MIS User',status:'active',site:'Majri OC'}],
  ['Users & employees',{login:'bob',employee:'Bob',employeeId:'CM-2',userRoles:'MIS User',status:'active',site:'Majri OC'}],
  ['Shift Master',{site:'Majri OC',shiftName:'Shift A',shiftCode:'I',startTime:'05:00:00',endTime:'13:00:00'}],
  ['Shift Master',{site:'Majri OC',shiftName:'Shift B',shiftCode:'II',startTime:'13:00:00',endTime:'21:00:00'}],
  ['Equipment master',{category:'Equipment',door:'VPC-019',equipmentName:'VPC 019',group:'Excavator',currentLocation:'Majri OC'}],
  ['Equipment master',{category:'Equipment',door:'D1',equipmentName:'Dozer D1',group:'Dozer',currentLocation:'Majri OC'}],
  ['Equipment master',{category:'Equipment',equipmentGroup:'DRILL',door:'DR-01',equipmentName:'D75K',currentLocation:'Majri OC'}],
 ];
 const ids={};for(const [name,data] of masters){const {rows}=await db.query('INSERT INTO master_records(master_name,record_data) VALUES($1,$2) RETURNING id',[name,JSON.stringify(data)]);ids[data.door||data.login||data.shiftName]=String(rows[0].id);}
 const query=(sql,args)=>sql.includes('pg_advisory_xact_lock')?Promise.resolve({rows:[]}):!args&&sql.includes(';')?db.exec(sql):db.query(sql,args);
 const pool={query,connect:async()=>({query,release(){}})};
 const app=express();app.use(express.json({limit:'5mb'}));
 const requireSession=(req,res,next)=>{if(!req.headers.authorization)return res.status(401).json({error:'Sign in'});req.session={login:req.headers.authorization,role:'super',site:req.headers.authorization==='bob'?'Majri OC':undefined,permissions:{adminLevel:req.headers.authorization==='alice'?'Admin':''}};next()};
 registerLogBooks(app,{pool,requireSession,requireAdministrator:(req,res,next)=>next(),pulseMasterSync:{status:()=>({connected:false}),readBreakdownRequests:async()=>[]}});
 app.use((error,req,res,next)=>res.status(500).json({error:error.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.on('listening',resolve));t.after(()=>{server.closeAllConnections();server.close()});
 const base=`http://127.0.0.1:${server.address().port}`;
 const call=async(route,method='GET',body,auth='alice')=>{const r=await fetch(base+route,{method,headers:{Authorization:auth,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()}};
 const date='2026-12-18';
 const card=(door,trips)=>({bookDate:date,location:'Majri OC',assetId:ids[door],employeeId:ids.alice,shiftId:ids['Shift A'],shiftHours:8,cardShift:'I',openingKmr:1000,closingKmr:1050,openingHmr:100,closingHmr:106,timeMode:'without',trips,requestKey:randomUUID()});
 const elb=(door,hmr=[1,3])=>({bookDate:date,location:'Majri OC',assetId:ids[door],employeeId:ids.bob,shiftId:ids['Shift A'],shiftHours:8,openingHmr:hmr[0],closingHmr:hmr[1],requestKey:randomUUID()});
 const lmv=()=>({...card('L1',[]),shiftId:'',manualShift:'day',shiftHours:12,manualEntry:true});
 const dlb=batchId=>({batchId,bookDate:date,location:'Majri OC',assetId:ids['DR-01'],employeeId:ids.alice,shiftId:ids['Shift A'],shiftPeriod:'day',compressorOpening:1000,compressorClosing:1010,machineOpening:1200,machineClosing:1212,jobRows:fixedDrillJobs().map((row,index)=>index?row:{...row,holes:70,holeLength:6}),breakdowns:[],requestKey:randomUUID()});
 return {db,ids,call,card,elb,lmv,dlb,selection:{site:'Majri OC',date,shift:'S1'}};
}

test('in one open batch VLB, LMV, DLB and ELB cards are saved by different users in any order, and Close batch locks the stages itself',async t=>{
 setting(t,undefined);
 const {db,call,card,elb,lmv,dlb,selection}=await site(t);
 const created=await call('/api/vlb-batches','POST',{...selection,requestKey:randomUUID()});
 assert.equal(created.status,201,JSON.stringify(created.data));
 assert.equal(created.data.lockPaused,true);assert.equal(created.data.lockPause.together,true);assert.equal(created.data.lockPause.note,MODULES_TOGETHER_NOTE);
 const batch='/api/vlb-batches/'+created.data.id;

 // VLB open, nothing locked: bob saves the ELB and the DLB first, alice the LMV and the trip card after them.
 const loader=await call('/api/log-books/equipment','POST',elb('VPC-019',[10,16]),'bob');
 assert.equal(loader.status,201,'ELB before any VLB card: '+JSON.stringify(loader.data));
 const drill=await call('/api/drill-log-books','POST',dlb(created.data.id),'bob');
 assert.equal(drill.status,201,'DLB while VLB is open: '+JSON.stringify(drill.data));
 const pickup=await call('/api/log-books/lmv','POST',lmv());
 assert.equal(pickup.status,201,'LMV while VLB is open: '+JSON.stringify(pickup.data));
 const tipper=await call('/api/log-books/vehicle','POST',card('V1',[{equipmentName:'VPC 019',tripCount:3}]));
 assert.equal(tipper.status,201,JSON.stringify(tipper.data));
 let view=await call(batch);
 assert.equal(view.data.stage,'vlb_open');assert.equal(view.data.stageWait,'');assert.equal(view.data.canClose,true);
 assert.deepEqual(view.data.elbRecords.map(r=>r.id),[loader.data.id]);
 assert.deepEqual(view.data.lmvRecords.map(r=>r.id),[pickup.data.id]);
 assert.deepEqual(view.data.dlbRecords.map(r=>r.id),[drill.data.id]);

 // A DLB card is changed in the same stage.
 const drillChanged=await call('/api/drill-log-books/'+drill.data.id,'PUT',{...dlb(created.data.id),revision:drill.data.revision,compressorClosing:1011,machineClosing:1213},'bob');
 assert.equal(drillChanged.status,200,JSON.stringify(drillChanged.data));

 // One batch at a time is unchanged: another shift of the date still waits for Lock VLB here.
 assert.equal((await call('/api/vlb-batches','POST',{...selection,shift:'S2',requestKey:randomUUID()},'bob')).status,409);

 // Close batch straight from VLB open: it locks VLB, LMV and DLB and closes.
 const closed=await call(batch+'/close','POST',{});
 assert.equal(closed.status,200,JSON.stringify(closed.data));
 view=await call(batch);
 assert.equal(view.data.stage,'closed');assert.ok(view.data.vlb_locked_at);assert.ok(view.data.lmv_locked_at);assert.ok(view.data.dlb_locked_at);
 const actions=(await db.query('SELECT action FROM mis_vlb_batch_audit WHERE batch_id=$1 ORDER BY id',[created.data.id])).rows.map(r=>r.action);
 assert.deepEqual(actions.filter(a=>['vlb_locked','lmv_locked','dlb_locked','saved_and_locked'].includes(a)),['vlb_locked','lmv_locked','dlb_locked','saved_and_locked']);

 // A closed batch is reopened before its cards change, as before.
 assert.equal((await call('/api/log-books/vehicle/'+tipper.data.id,'PUT',{...card('V1',[{equipmentName:'VPC 019',tripCount:4}]),revision:tipper.data.revision})).status,409);
 const late=await call('/api/drill-log-books/'+drill.data.id,'PUT',{...dlb(created.data.id),revision:drillChanged.data.revision},'bob');
 assert.equal(late.status,409);assert.match(late.data.error,/closed\. Reopen it/);
});

test('the saved card exception does not change scan deletion permissions',async t=>{
 setting(t,undefined);
 const {isOpenBatchForDeletion}=await import('../server/rules/vlb-batch-policy.mjs');
 const batch={stage:'elb_open'};
 assert.equal(await isOpenBatchForDeletion(null,batch,'vehicle','alice'),false);
 assert.equal(await isOpenBatchForDeletion(null,batch,'vehicle','alice',{savedCard:true}),true);
});

test('a VLB can be deleted in a reopened ELB stage while modules work together',async t=>{
 setting(t,undefined);
 const {db,call,card,selection}=await site(t);
 const created=await call('/api/vlb-batches','POST',{...selection,requestKey:randomUUID()});
 const id=created.data.id;
 const tipper=await call('/api/log-books/vehicle','POST',card('V1',[{equipmentName:'VPC 019',tripCount:3}]));
 assert.equal(tipper.status,201);
 const remove=()=>call('/api/log-books/vehicle/'+tipper.data.id,'DELETE',{revision:tipper.data.revision});
 await db.query('CREATE TABLE IF NOT EXISTS mis_pulse_trip_verifications(logbook_id bigint)');
 await db.query("UPDATE mis_vlb_batches SET stage='elb_open',closed_at=now() WHERE id=$1",[id]);
 assert.equal((await remove()).status,403);
 await db.query("UPDATE mis_vlb_batches SET closed_at=NULL WHERE id=$1",[id]);
 const stale=await call('/api/log-books/vehicle/'+tipper.data.id,'DELETE',{revision:tipper.data.revision+1});
 assert.equal(stale.status,409);
 assert.equal((await call('/api/vlb-batches/'+id)).data.records.length,1);
 const result=await remove();
 assert.equal(result.status,200,JSON.stringify(result.data));
 assert.equal((await call('/api/vlb-batches/'+id)).data.records.length,0);
});

test('Close batch still needs an ELB for every loading machine, whatever the stage',async t=>{
 setting(t,undefined);
 const {call,card,elb,selection}=await site(t);
 const created=await call('/api/vlb-batches','POST',{...selection,requestKey:randomUUID()});
 const batch='/api/vlb-batches/'+created.data.id;
 assert.equal((await call('/api/log-books/vehicle','POST',card('V1',[{equipmentName:'VPC 019',tripCount:3}]))).status,201);
 const refused=await call(batch+'/close','POST',{});
 assert.equal(refused.status,409);assert.match(refused.data.error,/VPC-019/);
 assert.equal((await call(batch)).data.stage,'vlb_open','a refused close leaves the stage as it was');
 assert.equal((await call('/api/log-books/equipment','POST',elb('VPC-019',[10,16]),'bob')).status,201);
 assert.equal((await call(batch+'/close','POST',{})).status,200);
});

test('with the setting off the stage order is back: ELB and DLB wait for the locks',async t=>{
 setting(t,'off');
 const {call,elb,dlb,selection}=await site(t);
 const created=await call('/api/vlb-batches','POST',{...selection,requestKey:randomUUID()});
 assert.equal(created.data.lockPaused,false);
 const early=await call('/api/log-books/equipment','POST',elb('D1'),'bob');
 assert.equal(early.status,409);assert.match(early.data.error,/Lock VLB, LMV and DLB/);
 const drill=await call('/api/drill-log-books','POST',dlb(created.data.id),'bob');
 assert.equal(drill.status,409);assert.match(drill.data.error,/only after LMV is locked/);
});

test('the batch page offers LMV, DLB and Close in every open stage and says the modules are worked together',()=>{
 const page=readFileSync(new URL('../src/vlb-create-batch.jsx',import.meta.url),'utf8');
 assert.match(page,/lockPaused&&\['vlb_open','lmv_open','dlb_open','elb_open'\]\.includes\(stage\)/);
 assert.match(page,/\{!lmvExcluded&&!lmvOpen&&onLmvManual&&<button/);
 assert.match(page,/\{stage!=='dlb_open'&&onDlbEntry&&Array\.isArray\(viewed\.dlbShifts\)&&viewed\.dlbShifts\.length>0&&<button/);
 assert.match(page,/const dlbLocked=viewed\?\.closed_at\|\|\(stage!=='dlb_open'&&!lockPaused\)/);
 assert.match(page,/lockPaused&&!viewed\.closed_at&&viewed\.lockPause\?\.note/);
 const drill=readFileSync(new URL('../src/drill-log-book.jsx',import.meta.url),'utf8');
 assert.match(drill,/selected\.closed_at\|\|selected\.stage!=='dlb_open'&&!selected\.lockPaused/);
});
