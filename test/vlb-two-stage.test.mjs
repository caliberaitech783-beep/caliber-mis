import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {LOG_BOOK_SCHEMA,registerLogBooks} from '../server/routes/log-book.mjs';
import {twoStageEnabled,validateFleetEntry,buildMachineSnapshot,buildFleetList,closureBlockers,fleetProgress,activeSiteHolds,holdSummary,machineReportRows} from '../server/rules/vlb-two-stage.mjs';
process.env.BATCH_COVERAGE_STOP_FROM='off'; // Every machine needs an answer before lock / close: covered in batch-fleet-coverage.test.mjs.
process.env.VLB_BATCH_ORDER_FROM='off'; // The configured shift-order gate is covered separately.
process.env.BATCH_MODULES_TOGETHER='off'; // the stage order is tested here; the four modules worked together are in batch-modules-together.test.mjs
process.env.VLB_BATCH_LOCK_PAUSE_UNTIL='off'; // The stage locks are tested here; the five-day pause is covered in batch-lock-pause.test.mjs.
process.env.VLB_MULTI_DAY_BATCHES_UNTIL='off'; // The seven-day multi-day window is covered in multi-day-batches.test.mjs.

const assets=[
 {id:'1',category:'Vehicle',door:'V1',currentLocation:'Sasti OC'},
 {id:'10',category:'Equipment',door:'VPC-019',equipmentName:'VPC 019',group:'Excavator',currentLocation:'Sasti OC'},
 {id:'11',category:'Equipment',door:'D1',equipmentName:'Dozer D1',group:'Dozer',currentLocation:'Sasti OC'},
 {id:'12',category:'Equipment',door:'VPC-077',equipmentName:'VPC 077',group:'Excavator',currentLocation:'Jayant OC'},
];

test('feature flag reads the environment per call',()=>{
 assert.equal(twoStageEnabled({}),true);assert.equal(twoStageEnabled({VLB_TWO_STAGE_BATCHES:'1'}),true);assert.equal(twoStageEnabled({VLB_TWO_STAGE_BATCHES:'off'}),false);assert.equal(twoStageEnabled({VLB_TWO_STAGE_BATCHES:'0'}),false);
});

test('machine snapshot reconciles labels to one master id and skips held cards',()=>{
 const records=[
  {id:1,book_no:'A',data:{location:'Sasti OC',trips:[{equipmentName:'V19',tripCount:5},{equipmentName:'VPC 019',equipmentId:'10',tripCount:3}]}},
  {id:2,book_no:'B',data:{location:'Sasti OC',trips:[{equipmentName:'VPC-019',tripCount:2}]}},
  {id:3,book_no:'C',data:{location:'Sasti OC',siteHolds:[{role:'vlb_loader',assetId:'12',assetSite:'Jayant OC'}],trips:[{equipmentName:'VPC 77',equipmentId:'12',tripCount:9}]}},
  {id:4,book_no:'D',data:{location:'Sasti OC',trips:[{equipmentName:'ZZ9',tripCount:1}]}},
 ];
 const {machines,unresolved}=buildMachineSnapshot(records,assets,'Sasti OC');
 assert.deepEqual(machines.map(m=>[m.assetId,m.trips,m.sourceCards]),[['10',10,2]]);
 assert.equal(unresolved.length,1);assert.equal(unresolved[0].bookNo,'D');
 const fleet=buildFleetList(assets,'Sasti OC',machines);
 assert.deepEqual(fleet.map(r=>[r.door,r.trips]),[['VPC-019',10],['D1',0]],'manual ELB includes every site machine, with VLB loaders first');
 const transferred=assets.map(a=>a.id==='12'?{...a,currentLocation:'Sasti OC'}:a);
 assert.equal(activeSiteHolds(records[2],assets).length,1);assert.equal(activeSiteHolds(records[2],transferred).length,0);
 assert.equal(holdSummary(records,assets)[0].assetId,'12');
 assert.equal(buildMachineSnapshot(records,transferred,'Sasti OC').machines.find(m=>m.assetId==='12').trips,9);
});

test('shift status rules tie trips and hours to a working machine',()=>{
 const errors=(input,trips)=>Object.values(validateFleetEntry(input,{trips,shiftHours:8}).errors);
 assert.match(errors({shiftStatus:'breakdown',statusReason:'Engine'},5).join(' '),/loaded 5 trips/);
 assert.match(errors({shiftStatus:'working',employeeId:'7',openingHmr:100,closingHmr:100},0).join(' '),/Zero trips and zero hours/);
 assert.match(errors({shiftStatus:'working',employeeId:'7',openingHmr:100,closingHmr:100},4).join(' '),/greater than zero/);
 assert.deepEqual(errors({shiftStatus:'working',employeeId:'7',openingHmr:100,closingHmr:103.5},0),[]);
 assert.deepEqual(errors({shiftStatus:'no_operator'},0),[]);
 assert.match(errors({shiftStatus:'maintenance'},0).join(' '),/reason or the job card/);
 assert.deepEqual(errors({shiftStatus:'maintenance',jobCardNo:'JC-1'},0),[]);
 assert.match(errors({shiftStatus:'working_partial_breakdown',employeeId:'7',openingHmr:1,closingHmr:3,manualBreakdownHours:8,statusReason:'x'},2).join(' '),/full-shift breakdown/);
 assert.equal(validateFleetEntry({shiftStatus:'breakdown',statusReason:'Engine'},{trips:0,shiftHours:12}).breakdownHours,12);
 // Extra time above the shift is accepted since 26 Dec 2026: the hours are counted as the shift hours (test/elb-hours-capped.test.mjs).
 assert.deepEqual(errors({shiftStatus:'working',employeeId:'7',openingHmr:1,closingHmr:10},1),[]);
});

test('closure requires loading machines and the machine report totals hours and trips',()=>{
 const fleet=[{assetId:'11',door:'D1',trips:0,saved_at:null},{assetId:'10',door:'VPC-019',trips:10,saved_at:'x',shift_status:'working'},{assetId:'13',door:'G1',trips:0,saved_at:null}];
 const blockers=closureBlockers({stage:'elb_open',fleet,holds:[]});
 assert.deepEqual(blockers,[]);
 assert.match(closureBlockers({stage:'elb_open',fleet:[...fleet,{door:'VPC-077',trips:4,skipped:true}],holds:[{label:'VPC-077',assetSite:'Jayant OC',cardCount:2,trips:17}]}).join(' '),/VPC-077 loaded 4 trips, no ELB saved/);
 assert.match(closureBlockers({stage:'vlb_open',fleet:[]})[0],/Lock VLB/);
 const report=machineReportRows([{assetId:'10',door:'VPC-019',trips:10,shift_status:'working'},{assetId:'11',door:'D1',trips:0,shift_status:'no_operator'}],[{asset_id:10,book_no:'E1',data:{openingHmr:100,closingHmr:105,employeeName:'Op'}}]);
 assert.equal(report.loaders[0].tripsPerHour,2);assert.equal(report.others[0].statusLabel,'No operator');assert.deepEqual([report.totals.trips,report.totals.hours,report.totals.working,report.totals.idle],[10,5,1,1]);
});

test('39 saved ELBs can close a 52-machine fleet with 13 unused machines',()=>{
 const fleet=Array.from({length:52},(_,index)=>({
  door:'E'+index,trips:index<20?1:0,
  ...(index<39?{saved_at:'2026-11-01',shift_status:'working'}:{}),
 }));
 assert.deepEqual(fleetProgress(fleet),{total:52,saved:39,remaining:0,optionalUnsaved:13,skipped:0,drafts:0,loaders:20});
 assert.deepEqual(closureBlockers({stage:'elb_open',fleet}),[]);
});

test('two-stage batch: holds wait for transfer, lock builds the fleet, stepper enforces status rules, closure permits unused equipment to remain blank',async t=>{
 const previous=process.env.VLB_TWO_STAGE_BATCHES;delete process.env.VLB_TWO_STAGE_BATCHES;t.after(()=>{if(previous===undefined)delete process.env.VLB_TWO_STAGE_BATCHES;else process.env.VLB_TWO_STAGE_BATCHES=previous;});
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB);'+LOG_BOOK_SCHEMA);
 const masters=[
  ['Equipment master',{category:'Vehicle',door:'V1',currentLocation:'Sasti OC',equipmentName:'Tipper'}],
  ['Equipment master',{category:'LMV',door:'L1',currentLocation:'Sasti OC',equipmentName:'Pickup'}],
  ['Equipment master',{category:'Vehicle',door:'V2',currentLocation:'Sasti OC',equipmentName:'Tipper'}],
  ['Users & employees',{login:'alice',employee:'Alice',employeeId:'CM-1',userRoles:'MIS User',status:'active',site:'Sasti OC'}],
  ['Users & employees',{login:'bob',employee:'Bob',employeeId:'CM-2',userRoles:'MIS User',status:'active',site:'Sasti OC'}],
  ['Shift Master',{site:'Sasti OC',shiftName:'Shift A',shiftCode:'I',startTime:'05:00:00',endTime:'13:00:00'}],
  ['Shift Master',{site:'Sasti OC',shiftName:'Shift B',shiftCode:'II',startTime:'13:00:00',endTime:'21:00:00'}],
  ['Equipment master',{category:'Equipment',door:'VPC-019',equipmentName:'VPC 019',group:'Excavator',currentLocation:'Sasti OC'}],
  ['Equipment master',{category:'Equipment',door:'D1',equipmentName:'Dozer D1',group:'Dozer',currentLocation:'Sasti OC'}],
  ['Equipment master',{category:'Equipment',door:'DR1',equipmentName:'Blast Hole Drill Rig',group:'DRILL',currentLocation:'Sasti OC'}],
  ['Equipment master',{category:'Equipment',door:'VPC-077',equipmentName:'VPC 077',group:'Excavator',currentLocation:'Jayant OC'}],
  ['Equipment master',{category:'Equipment',door:'G9',equipmentName:'Grader G9',group:'Grader',currentLocation:'Jayant OC'}],
 ];
 const ids={};for(const [name,data] of masters){const {rows}=await db.query('INSERT INTO master_records(master_name,record_data) VALUES($1,$2) RETURNING id',[name,JSON.stringify(data)]);ids[data.door||data.login||data.shiftName]=String(rows[0].id);}
 const statements=[];let taken=0,returned=0;
 const query=(sql,args)=>{statements.push(sql);return sql.includes('pg_advisory_xact_lock')?Promise.resolve({rows:[]}):!args&&sql.includes(';')?db.exec(sql):db.query(sql,args);};
 const pool={query,connect:async()=>{taken++;return {query,release(){returned++;}};}};
 const app=express();app.use(express.json({limit:'5mb'}));
 const requireSession=(req,res,next)=>{if(!req.headers.authorization)return res.status(401).json({error:'Sign in'});req.session={login:req.headers.authorization,role:'super',site:req.headers.authorization==='bob'?'Sasti OC':undefined,permissions:{adminLevel:['alice','admin'].includes(req.headers.authorization)?'Admin':''}};next()};
 registerLogBooks(app,{pool,requireSession,requireAdministrator:(req,res,next)=>next(),pulseMasterSync:{status:()=>({connected:false}),readBreakdownRequests:async()=>[]}});
 app.use((error,req,res,next)=>res.status(500).json({error:error.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.on('listening',resolve));t.after(()=>{server.closeAllConnections();server.close()});
 const base=`http://127.0.0.1:${server.address().port}`;
 // A machine entry names its Shift and Shift Hrs (mandatory since 24 Nov 2026); the batch shift at 8 Hrs unless a test says otherwise.
 const call=async(route,method='GET',body,auth='alice')=>{if(method==='POST'&&/\/fleet\/[^/]+$/.test(route)&&body&&!('manualShift' in body))body={manualShift:'batch',shiftHours:8,...body};const r=await fetch(base+route,{method,headers:{Authorization:auth,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()}};
 const selection={site:'Sasti OC',date:'2026-12-18',shift:'S1'};
 const created=await call('/api/vlb-batches','POST',{...selection,requestKey:randomUUID()});
 assert.equal(created.status,201,JSON.stringify(created.data));assert.equal(created.data.twoStage,true);assert.equal(created.data.stage,'vlb_open');assert.equal(created.data.canLockVlb,false,'empty batch cannot lock');
 const batch='/api/vlb-batches/'+created.data.id;
 const card=(door,trips)=>({bookDate:'2026-12-18',location:'Sasti OC',assetId:ids[door],employeeId:ids.alice,shiftId:ids['Shift A'],shiftHours:8,cardShift:'I',openingKmr:1000,closingKmr:1050,openingHmr:100,closingHmr:106,timeMode:'without',trips,requestKey:randomUUID()});
 // Strict shift rule (3 Dec 2026): an LMV card in a Shift A batch is Day.
 const lmv=()=>({...card('L1',[]),shiftId:'',manualShift:'day',shiftHours:12,manualEntry:true});
 assert.equal((await call('/api/log-books/lmv','POST',{...lmv(),bookDate:'2026-12-19'})).status,409,'LMV requires an existing batch for its site, date and shift');
 assert.equal((await call(batch+'/lock-lmv','POST',{})).status,409);
 const first=await call('/api/log-books/vehicle','POST',card('V1',[{equipmentName:'V19',tripCount:5},{equipmentName:'VPC 019',tripCount:3}]));
 assert.equal(first.status,201,JSON.stringify(first.data));assert.deepEqual(first.data.data.siteHolds,[]);
 const elbEarly=await call('/api/log-books/equipment','POST',{bookDate:'2026-12-18',location:'Sasti OC',assetId:ids.D1,employeeId:ids.alice,shiftId:ids['Shift A'],shiftHours:8,openingHmr:1,closingHmr:3,requestKey:randomUUID()});
 assert.equal(elbEarly.status,409);assert.match(elbEarly.data.error,/Lock VLB/);
 const elbNoBatch=await call('/api/log-books/equipment','POST',{bookDate:'2026-12-19',location:'Sasti OC',assetId:ids.D1,employeeId:ids.alice,shiftId:ids['Shift A'],shiftHours:8,openingHmr:1,closingHmr:3,requestKey:randomUUID()});
 assert.equal(elbNoBatch.status,409,'ELB without any batch for its site, date and shift is refused');assert.match(elbNoBatch.data.error,/Standalone ELB saving is discontinued/);
 assert.equal((await db.query("SELECT count(*)::int AS n FROM mis_log_books WHERE book_type='equipment'")).rows[0].n,0,'no ELB record or book number is left behind');
 const held=await call('/api/log-books/vehicle','POST',{...card('V2',[{equipmentName:'VPC 77',tripCount:4}]),employeeId:ids.bob});
 assert.equal(held.status,201,JSON.stringify(held.data));assert.equal(held.data.data.siteHolds.length,1);assert.equal(held.data.data.siteHolds[0].role,'vlb_loader');assert.equal(held.data.data.siteHolds[0].assetSite,'Jayant OC');
 let view=await call(batch);assert.equal(view.data.holds.length,1);assert.equal(view.data.holds[0].cardCount,1);assert.equal(view.data.holds[0].trips,4);
 const blocked=await call(batch+'/lock-vlb','POST',{});assert.equal(blocked.status,409);assert.match(blocked.data.error,/Awaiting transfer: VPC-077 from Jayant OC \(1 card, 4 trips\)/);
 await db.query("UPDATE master_records SET record_data=record_data||'{\"currentLocation\":\"Sasti OC\"}' WHERE id=$1",[ids['VPC-077']]);
 view=await call(batch);assert.equal(view.data.holds.length,0,'transfer clears the hold without any batch action');
 {const bob=await call(batch+'/lock-vlb','POST',{},'bob');assert.equal(bob.status,403,JSON.stringify(bob.data));}
 assert.equal((await call('/api/log-books/lmv','POST',lmv())).status,409,'LMV waits for its own VLB lock');
 const secondSelection={...selection,shift:'S2'},thirdSelection={...selection,shift:'S3'},tomorrow={...selection,date:'2026-12-19'};
 const createBatch=(scope,actor='alice')=>call('/api/vlb-batches','POST',{...scope,requestKey:randomUUID()},actor);
 const previewBatch=scope=>call('/api/vlb-batches/preview?'+new URLSearchParams(scope));
 assert.equal((await createBatch(secondSelection)).status,409,'another shift on the same date waits for VLB');
 const preview=await previewBatch(tomorrow);
 assert.equal(preview.status,200,JSON.stringify(preview.data));
 assert.equal(preview.data.siteOpenBatch.id,created.data.id);
 assert.match(preview.data.creationBlocker,/Fully close/);
 assert.equal((await createBatch(tomorrow)).status,409);
 // 14 Nov 2026: a shift was locked with 42 scanned trip cards still in review. A card still waiting in a
 // scan entry for this site/date/shift now holds Lock VLB; another shift's or another site's does not.
 await db.exec("CREATE TABLE mis_scan_batches(id UUID PRIMARY KEY,kind TEXT NOT NULL,name TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),expected_context JSONB);CREATE TABLE mis_scan_cards(id UUID PRIMARY KEY,batch_id UUID NOT NULL,filename TEXT NOT NULL DEFAULT '',logbook_id BIGINT,revision INTEGER NOT NULL DEFAULT 1,status TEXT NOT NULL,duplicate_of UUID,review_note TEXT NOT NULL DEFAULT '',raw_fields JSONB NOT NULL DEFAULT '{}')");
 const scanEntry=async(name,context,statuses)=>{const id=randomUUID();await db.query('INSERT INTO mis_scan_batches(id,kind,name,expected_context) VALUES($1,$2,$3,$4)',[id,'vehicle',name,JSON.stringify(context)]);for(const status of statuses)await db.query('INSERT INTO mis_scan_cards(id,batch_id,status) VALUES($1,$2,$3)',[randomUUID(),id,status]);return id;};
 const waitingEntry=await scanEntry('CMLL/2026-12-18/SASTI OB/S1/ALICE/B02',{bookDate:'2026-12-18',location:'Sasti OB',cardShift:'I',confirmed:true},['review','review','error','posted','rejected']);
 const otherShiftScan=await scanEntry('other shift',{bookDate:'2026-12-18',location:'Sasti OC',cardShift:'II'},['review']);
 await scanEntry('other site',{bookDate:'2026-12-18',location:'Jayant OC',cardShift:'I'},['review']);
 await scanEntry('cancelled',{bookDate:'2026-12-18',location:'Sasti OC',cardShift:'I',cancelled:true},['review']);
 view=await call(batch);assert.equal(view.data.canLockVlb,false,'waiting scanned cards disable Lock VLB');
 assert.deepEqual(view.data.waitingScans.map(e=>[e.name,e.waiting,e.failed]),[['CMLL/2026-12-18/SASTI OB/S1/ALICE/B02',3,1]]);
 const waitingRefused=await call(batch+'/lock-vlb','POST',{});assert.equal(waitingRefused.status,409);
 assert.match(waitingRefused.data.error,/3 scanned trip cards not saved yet: 3 in CMLL\/2026-12-18\/SASTI OB\/S1\/ALICE\/B02 \(1 failed\)\. Save or delete each card/);
 assert.equal(view.data.waitingScanMessage,waitingRefused.data.error);
 await db.query("UPDATE mis_scan_cards SET status='posted' WHERE batch_id=$1 AND status='review'",[waitingEntry]);
 await db.query("UPDATE mis_scan_cards SET status='rejected',review_note='Card deleted manually by user. Upload again if needed.' WHERE batch_id=$1 AND status='error'",[waitingEntry]);
 view=await call(batch);assert.deepEqual(view.data.waitingScans,[],'saved and deleted cards no longer wait');
 const vlbLocked=await call(batch+'/lock-vlb','POST',{});
 assert.equal(vlbLocked.status,200,JSON.stringify(vlbLocked.data));
 assert.equal(vlbLocked.data.stage,'lmv_open');
 assert.equal(vlbLocked.data.canClose,false);
 const deletableLmv=await call('/api/log-books/lmv','POST',lmv());
 assert.equal(deletableLmv.status,201,JSON.stringify(deletableLmv.data));
 const deleteLmv='/api/log-books/lmv/'+deletableLmv.data.id;
 assert.equal((await call(deleteLmv,'DELETE',{revision:99},'bob')).status,409,'stale revisions cannot delete LMV');
 const removedLmv=await call(deleteLmv,'DELETE',{revision:deletableLmv.data.revision},'bob');
 assert.equal(removedLmv.status,200,JSON.stringify(removedLmv.data));
 assert.ok((await db.query('SELECT deleted_at FROM mis_log_books WHERE id=$1',[deletableLmv.data.id])).rows[0].deleted_at);
 assert.equal((await call(deleteLmv,'DELETE',{revision:deletableLmv.data.revision},'bob')).status,404);
 const savedLmv=await call('/api/log-books/lmv','POST',lmv());
 assert.equal(savedLmv.status,201,JSON.stringify(savedLmv.data));
 assert.equal((await createBatch(tomorrow)).status,409,'locking VLB alone does not release the next report date');
 const sameDayPreview=await previewBatch(secondSelection);
 assert.equal(sameDayPreview.data.siteOpenBatch,null);
 const next=await createBatch(secondSelection,'bob');
 assert.equal(next.status,201,JSON.stringify(next.data));
 const nextPath='/api/vlb-batches/'+next.data.id;
 assert.equal(next.data.stage,'vlb_open');
 assert.equal((await createBatch(thirdSelection)).status,409);
 const nextCard=await call('/api/log-books/vehicle','POST',{...card('V1',[{equipmentName:'V19',tripCount:1}]),shiftId:ids['Shift B'],cardShift:'II',openingHmr:106,closingHmr:110,openingKmr:1050,closingKmr:1060});
 assert.equal(nextCard.status,201,JSON.stringify(nextCard.data));
 await db.query("UPDATE mis_scan_cards SET status='posted' WHERE batch_id=$1",[otherShiftScan]);
 const nextVlb=await call(nextPath+'/lock-vlb','POST',{},'bob');
 assert.equal(nextVlb.status,200,JSON.stringify(nextVlb.data));
 assert.match(nextVlb.data.stageWait,/Lock LMV/);
 const third=await createBatch(thirdSelection);
 assert.equal(third.status,201,JSON.stringify(third.data));
 const nextLmv={...lmv(),shiftId:ids['Shift B'],cardShift:'II',openingHmr:106,closingHmr:110,openingKmr:1050,closingKmr:1060};
 // Strict shift rule (3 Dec 2026): a Shift B batch takes no LMV entry at all.
 const refusedLmv=await call('/api/log-books/lmv','POST',nextLmv);
 assert.equal(refusedLmv.status,400,JSON.stringify(refusedLmv.data));assert.match(refusedLmv.data.error,/Shift B/);
 assert.equal((await call(nextPath+'/lock-lmv','POST',{},'bob')).status,409);
 assert.equal((await call(batch+'/close','POST',{})).status,409);
 assert.equal((await call('/api/log-books/equipment','POST',{...card('D1',[]),openingHmr:1,closingHmr:3})).status,409,'ELB waits for the LMV lock');
 assert.deepEqual((await call(batch)).data.lmvRecords.map(row=>row.id),[savedLmv.data.id]);
 assert.equal((await call(batch+'/lock-lmv','POST',{},'bob')).status,403);
 const locked=await call(batch+'/lock-lmv','POST',{});
 assert.equal(locked.status,200,JSON.stringify(locked.data));
 assert.deepEqual(locked.data.lmvRecords.map(row=>row.id),[savedLmv.data.id],'saved LMV cards remain visible after LMV is locked');
 assert.equal((await call(nextPath)).data.stageWait,'');
 // The Shift B batch still takes no LMV entry once the earlier batch's LMV is locked; its own LMV stage locks empty.
 assert.equal((await call('/api/log-books/lmv','POST',nextLmv)).status,400);
 const nextElb=await call(nextPath+'/lock-lmv','POST',{},'bob');
 assert.equal(nextElb.status,200,JSON.stringify(nextElb.data));
 assert.match(nextElb.data.stageWait,/Close DLB/);
 assert.equal((await call('/api/vlb-batches')).data.batches.find(row=>row.id===next.data.id).stageWait,nextElb.data.stageWait);
 const lockedDlb=await call(batch+'/lock-dlb','POST',{}); // DLB is optional even when the site has a drill machine.
 assert.equal(lockedDlb.status,200,JSON.stringify(lockedDlb.data));
 assert.equal(lockedDlb.data.stage,'elb_open');
 const nextDlb=await call(nextPath+'/lock-dlb','POST',{},'bob');
 assert.equal(nextDlb.status,200,JSON.stringify(nextDlb.data));
 assert.match(nextDlb.data.stageWait,/Lock ELB/);
 assert.equal((await call(nextPath+'/fleet/'+ids['VPC-019']+'/draft','PUT',{draft:{skipped:true}},'bob')).status,409);
 assert.equal((await call(nextPath+'/close','POST',{},'bob')).status,409);
 assert.equal((await call('/api/log-books/lmv','POST',{...lmv(),meterGapReasons:{Kmr:{reason:'Trial run after repair'},Hmr:{reason:'Trial run after repair'}}})).status,409);
 assert.equal((await call('/api/log-books/lmv/'+savedLmv.data.id,'DELETE',{revision:savedLmv.data.revision})).status,409);
 assert.ok(lockedDlb.data.vlb_locked_at);assert.ok(lockedDlb.data.dlb_locked_at);assert.equal(lockedDlb.data.canClose,true);assert.equal(lockedDlb.data.canContinue,false);
 assert.deepEqual(lockedDlb.data.machines.map(m=>[m.label,m.trips,m.sourceCards]),[['VPC-019',8,1],['VPC-077',4,1]]);
 assert.deepEqual(lockedDlb.data.fleet.map(r=>[r.door,r.trips]),[['VPC-019',8],['VPC-077',4],['D1',0]],'manual ELB contains loaders and unused ELB equipment; the drill belongs to DLB');
 assert.equal(lockedDlb.data.fleetProgress.total,3);
 // The batch page reads the batch every 10 s. A read writes the machine list only when a machine is
 // missing from it, in one statement, and uses one connection that it always returns.
 const fleetWrites=()=>statements.filter(sql=>sql.includes('INSERT INTO mis_vlb_batch_fleet')).length;
 for(const route of [batch,batch+'/fleet']){
  statements.length=0;taken=returned=0;
  const read=await call(route);assert.equal(read.status,200);
  assert.equal(fleetWrites(),0,route+' writes nothing when every machine is listed');
  assert.deepEqual([taken,returned],[1,1],route+' reads on one connection and returns it');
 }
 await db.query("DELETE FROM mis_vlb_batch_fleet WHERE batch_id=$1 AND door='D1'",[created.data.id]);
 statements.length=0;
 assert.deepEqual((await call(batch)).data.fleet.map(r=>[r.door,r.trips]),[['VPC-019',8],['VPC-077',4],['D1',0]],'a machine missing from the list is added by the read');
 assert.equal(fleetWrites(),1,'all missing machines are added in one statement');
 statements.length=0;assert.equal((await call(batch)).data.fleet.length,3);assert.equal(fleetWrites(),0);
 statements.length=0;taken=returned=0;
 assert.equal((await call('/api/vlb-batches/not-a-batch')).status,400);assert.deepEqual([taken,returned],[1,1],'a refused read returns its connection too');
 await db.query('DELETE FROM mis_vlb_batch_fleet WHERE batch_id=$1 AND asset_id=$2',[created.data.id,ids.D1]);
 assert.deepEqual((await call(batch)).data.fleet.map(row=>row.door),['VPC-019','VPC-077','D1'],'an older open batch automatically gains its missing zero-trip site equipment');
 assert.equal((await call(batch+'/lock-vlb','POST',{})).status,409,'cannot lock twice');
 assert.equal((await call('/api/log-books/vehicle','POST',card('V1',[{equipmentName:'V19',tripCount:1}]))).status,409,'VLB frozen after lock');
 const fleet=assetId=>batch+'/fleet/'+assetId;
 const noShift=await call(fleet(ids['VPC-019']),'POST',{manualShift:'',shiftHours:8,shiftStatus:'working',employeeId:ids.alice,openingHmr:500,closingHmr:505});
 assert.equal(noShift.status,400);assert.match(noShift.data.error,/Shift is mandatory/);
 const dayAt8=await call(fleet(ids['VPC-019']),'POST',{manualShift:'day',shiftHours:8,shiftStatus:'working',employeeId:ids.alice,openingHmr:500,closingHmr:505});
 assert.equal(dayAt8.status,400);assert.match(dayAt8.data.error,/LMV only/);
 const tripsAsBreakdown=await call(fleet(ids['VPC-019']),'POST',{shiftStatus:'breakdown',statusReason:'Engine'});
 assert.equal(tripsAsBreakdown.status,400);assert.match(tripsAsBreakdown.data.error,/loaded 8 trips/);
 const zeroHours=await call(fleet(ids['VPC-019']),'POST',{shiftStatus:'working',employeeId:ids.alice,openingHmr:500,closingHmr:500});
 assert.equal(zeroHours.status,400);assert.match(zeroHours.data.error,/greater than zero/);
 const pulse=await call(fleet(ids['VPC-019'])+'/breakdowns');assert.equal(pulse.status,200,JSON.stringify(pulse.data));assert.equal(pulse.data.breakdownHours,0);assert.equal(pulse.data.assetId,ids['VPC-019']);assert.equal(pulse.data.bookDate,selection.date);assert.equal(pulse.data.shiftHours,8);assert.deepEqual(pulse.data.breakdowns,[]);
 assert.equal((await call(fleet(ids.G9)+'/breakdowns')).status,404,'cannot read an equipment outside the batch fleet');
 const denied=await call(fleet(ids['VPC-019'])+'/breakdowns','GET',undefined,'unassigned-user');assert.ok(denied.status>=400,'site scope is checked before the Pulse request');
 const draft=await call(fleet(ids['VPC-019'])+'/draft','PUT',{draft:{shiftStatus:'working',openingHmr:500}});assert.equal(draft.status,200);
 assert.equal((await call(batch+'/fleet')).data.fleet[0].draft,null,'incomplete ELB values are not persisted as drafts');
 const loader=await call(fleet(ids['VPC-019']),'POST',{shiftStatus:'working',employeeId:ids.alice,openingHmr:500,closingHmr:505,jobCardNo:'JC-7'});
 assert.equal(loader.status,200,JSON.stringify(loader.data));assert.equal(loader.data.record.book_type,'equipment');assert.equal(loader.data.record.data.shiftStatus,'working');assert.equal(loader.data.record.data.fleetTrips,8);
 assert.equal(loader.data.fleetProgress.saved,1);assert.equal(loader.data.fleet[0].draft,null);
 const withTripCards=(await call(batch)).data;
 assert.equal(withTripCards.canEditSavedFleet,true,'admin capability is supplied by the server');
 assert.deepEqual(withTripCards.elbTripCardRows,{[ids['VPC-019']]:{[first.data.id]:[0,1]}},'the ELB links only to the same-batch rows loaded by its equipment');
 const editInput={shiftStatus:'working',employeeId:ids.alice,openingHmr:500,closingHmr:505,jobCardNo:'JC-7',remark:'Admin correction',revision:loader.data.record.revision};
 const edited=await call(fleet(ids['VPC-019']),'POST',editInput);
 assert.equal(edited.status,200,JSON.stringify(edited.data));
 assert.equal(edited.data.record.id,loader.data.record.id,'editing updates the existing record');
 assert.equal(edited.data.record.book_no,loader.data.record.book_no,'editing preserves the ELB number');
 assert.equal(edited.data.record.data.remark,'Admin correction');
 assert.equal((await call(fleet(ids['VPC-019']),'POST',editInput)).status,409,'stale edits cannot overwrite the new revision');
 let closeTry=await call(batch+'/close','POST',{});assert.equal(closeTry.status,409);assert.match(closeTry.data.error,/VPC-077 loaded 4 trips, no ELB saved/);
 const elbForm=await call('/api/log-books/equipment','POST',{bookDate:'2026-12-18',location:'Sasti OC',assetId:ids['VPC-077'],employeeId:ids.alice,shiftId:ids['Shift A'],shiftHours:8,openingHmr:40,closingHmr:44,shiftStatus:'working',requestKey:randomUUID()});
 assert.equal(elbForm.status,201,JSON.stringify(elbForm.data));
 view=await call(batch);assert.deepEqual(view.data.fleetProgress,{total:3,saved:2,remaining:0,optionalUnsaved:1,skipped:0,drafts:0,loaders:2});assert.deepEqual(view.data.closeBlockers,[]);
 const relief={...editInput,additionalCard:true,employeeId:ids.bob,openingHmr:505,closingHmr:508,requestKey:randomUUID()};
 const over=await call(fleet(ids['VPC-019']),'POST',{...relief,closingHmr:508.001});
 assert.equal(over.status,409,JSON.stringify(over.data));
 assert.match(over.data.error,/Combined working HMR/);
 const added=await call(fleet(ids['VPC-019']),'POST',relief);
 assert.equal(added.status,200,JSON.stringify(added.data));
 assert.notEqual(added.data.record.id,loader.data.record.id);
 assert.equal((await call(fleet(ids['VPC-019']),'POST',relief)).data.record.id,added.data.record.id);
 view=await call(batch);
 assert.deepEqual(view.data.closeBlockers,[]);
 assert.equal(view.data.fleetProgress.saved,2);
 assert.equal(view.data.machineReport.totals.trips,12);
 assert.equal(view.data.machineReport.totals.hours,12);
 assert.equal(view.data.machineReport.loaders[0].tripsPerHour,1);
 assert.equal(view.data.fleet[0].shiftSummary.hours,8);
 assert.match(view.data.fleet[0].shiftSummary.operator,/Alice, Bob/);
 const reliefPath='/api/log-books/equipment/'+added.data.record.id;
 assert.equal((await call(reliefPath,'DELETE',{revision:added.data.record.revision})).status,200);
 view=await call(batch);
 assert.equal(view.data.fleet[0].logbook_id,loader.data.record.id);
 assert.equal(view.data.fleet[0].shiftSummary.hours,5);
 assert.deepEqual(view.data.closeBlockers,[]);
 assert.equal((await call(fleet(ids['VPC-019']),'POST',{...relief,requestKey:randomUUID()})).status,200);
 const adminView=await call(batch,'GET',undefined,'admin');assert.equal(adminView.data.canClose,true);
 const adminList=await call('/api/vlb-batches','GET',undefined,'admin');assert.equal(adminList.data.batches.find(row=>row.id===created.data.id)?.canClose,true);
 assert.equal((await call(batch+'/close','POST',{},'bob')).status,403,'non-owner MIS users cannot close');
 const elbPath='/api/log-books/equipment/'+elbForm.data.id;
 assert.equal((await call(elbPath,'DELETE',{revision:elbForm.data.revision+1})).status,409);
 assert.equal((await call(elbPath,'DELETE',{revision:elbForm.data.revision})).status,200);
 assert.equal((await call(batch)).data.fleet.find(row=>row.door==='VPC-077').saved_at,null);
 const replacement=await call('/api/log-books/equipment','POST',{bookDate:'2026-12-18',location:'Sasti OC',assetId:ids['VPC-077'],employeeId:ids.alice,shiftId:ids['Shift A'],shiftHours:8,openingHmr:40,closingHmr:44,shiftStatus:'working',requestKey:randomUUID()});
 assert.equal(replacement.status,201,JSON.stringify(replacement.data));

 // D30 regression: retain both original ELBs of one job with consecutive HMR ranges.
 const segmentData={...replacement.data.data,jobCardNo:'2527',openingHmr:13090.6,closingHmr:13095.1,totalWorkingHmr:4.5,availabilityHours:4.5,runningHours:4.5,idleHours:3.5};
 await db.query('UPDATE mis_log_books SET data=$2 WHERE id=$1',[replacement.data.id,JSON.stringify(segmentData)]);
 const earlierData={...segmentData,openingHmr:13086.9,closingHmr:13090.6,totalWorkingHmr:3.7,availabilityHours:3.7,runningHours:3.7,idleHours:4.3};
 const earlier=(await db.query("INSERT INTO mis_log_books(book_no,book_type,book_date,site,asset_id,data,request_key,created_by) VALUES('ELB-D30-earlier','equipment',$1,$2,$3,$4,$5,'alice') RETURNING *",[selection.date,selection.site,ids['VPC-077'],JSON.stringify(earlierData),randomUUID()])).rows[0];
 await db.query('INSERT INTO mis_elb_batch_entries(batch_id,logbook_id,snapshot) VALUES($1,$2,$3)',[created.data.id,earlier.id,JSON.stringify(earlier)]);
 assert.deepEqual((await call(batch)).data.closeBlockers,[],'separate D30 segments need no deletion');
 await db.query('UPDATE mis_log_books SET data=$2 WHERE id=$1',[earlier.id,JSON.stringify({...earlierData,closingHmr:13090.7,totalWorkingHmr:3.8})]);
 const overlapping=await call(batch+'/close','POST',{},'admin');assert.equal(overlapping.status,409);assert.match(overlapping.data.error,/Duplicate ELB/);
 await db.query('UPDATE mis_log_books SET data=$2 WHERE id=$1',[earlier.id,JSON.stringify(earlierData)]);
 const closed=await call(batch+'/close','POST',{},'admin');assert.equal(closed.status,200,JSON.stringify(closed.data));assert.equal(closed.data.stage,'closed');assert.ok(closed.data.closed_at);
 const retained=(await db.query('SELECT id,data,deleted_at FROM mis_log_books WHERE id=ANY($1::bigint[]) ORDER BY id',[[replacement.data.id,earlier.id]])).rows;
 assert.equal(retained.length,2);assert.ok(retained.every(r=>r.deleted_at===null));
 assert.deepEqual(retained.map(r=>r.data),[segmentData,earlierData],'closing changes neither ELB meter evidence');

 assert.equal(closed.data.audit.find(entry=>entry.action==='saved_and_locked').actor,'admin');
 assert.equal((await call(nextPath)).data.stageWait,'');
 const nextFleet=await call(nextPath+'/fleet/'+ids['VPC-019'],'POST',{shiftStatus:'working',employeeId:ids.alice,openingHmr:200,closingHmr:205,meterGapReasons:{Hmr:{reason:'Meter replaced or reset'}}},'bob');
 assert.equal(nextFleet.status,200,JSON.stringify(nextFleet.data));
 const closedNext=await call(nextPath+'/close','POST',{},'bob');
 assert.equal(closedNext.status,200,JSON.stringify(closedNext.data));
 assert.equal(closedNext.data.stage,'closed');
 assert.equal((await previewBatch(tomorrow)).data.siteOpenBatch.id,third.data.id);
 assert.equal((await createBatch(tomorrow)).status,409,'the last unfinished shift still blocks the next date');
 await db.query("UPDATE mis_vlb_batches SET stage='closed',closed_at=NOW() WHERE id=$1",[third.data.id]);
 assert.equal((await previewBatch(tomorrow)).data.siteOpenBatch,null);
 const tomorrowBatch=await createBatch(tomorrow);
 assert.equal(tomorrowBatch.status,201,JSON.stringify(tomorrowBatch.data));
 assert.equal((await call('/api/log-books/equipment/'+replacement.data.id,'DELETE',{revision:replacement.data.revision})).status,403);
 assert.equal((await call(fleet(ids['VPC-019']),'POST',{shiftStatus:'not_in_use'})).status,409,'closed batch freezes machines');
 const list=await call('/api/vlb-batches');assert.equal(list.data.twoStage,true);assert.equal(list.data.batches.find(row=>row.id===created.data.id).stage,'closed');
 assert.ok(closed.data.audit.some(e=>e.action==='vlb_locked')&&closed.data.audit.some(e=>e.action==='machine_saved')&&closed.data.audit.some(e=>e.action==='elb_card_linked'));
 // Both manual and scanned inserts may append to locked batches; existing cards remain protected.
 const frozen=(await db.query('SELECT closed_at,stage,vlb_locked_at,closure_revision FROM mis_vlb_batches WHERE id=$1',[created.data.id])).rows[0];
 const lateDrivers={};
 for(const door of ['V3','V4','V5']){
  const result=await db.query("INSERT INTO master_records(master_name,record_data) VALUES('Equipment master',$1) RETURNING id",[JSON.stringify({category:'Vehicle',door,currentLocation:'Sasti OC',equipmentName:'Tipper'})]);
  ids[door]=String(result.rows[0].id);
  const driver=await db.query("INSERT INTO master_records(master_name,record_data) VALUES('C-Dir Employee master',$1) RETURNING id",[JSON.stringify({name:'Driver '+door,empId:'EMP-'+door,site:'Sasti OC'})]);
  lateDrivers[door]=String(driver.rows[0].id);
 }
 const lateCard=(door,tripCount)=>({...card(door,[{equipmentName:'V19',tripCount}]),employeeId:lateDrivers[door]});
 const lateInput=lateCard('V3',2);
 assert.equal((await call('/api/log-books/vehicle','POST',lateInput)).status,409,'the final lock prevents late VLB additions');
 // Batches closed before the LMV stage still accept legacy late entries.
 await db.query('UPDATE mis_vlb_batches SET lmv_locked_at=NULL WHERE id=$1',[created.data.id]);
 const lateStart=statements.length,lateTime=performance.now();
 const late=await call('/api/log-books/vehicle','POST',lateInput);assert.equal(late.status,201,JSON.stringify(late.data));
 t.diagnostic('Late manual VLB save in locked batch: '+Math.round(performance.now()-lateTime)+' ms');
 const lateWrites=statements.slice(lateStart).filter(sql=>/^INSERT INTO mis_vlb_batch_(machines|fleet)\(/.test(sql));
 assert.equal(lateWrites.length,2,'late VLB refresh uses two bulk writes regardless of fleet size');
 assert.ok(lateWrites.every(sql=>sql.includes('jsonb_array_elements')));
 assert.equal((await call('/api/log-books/vehicle','POST',lateInput)).status,200,'retry remains idempotent');
 assert.equal((await call('/api/log-books/vehicle/'+late.data.id,'PUT',{...lateInput,revision:late.data.revision,remark:'changed'})).status,409,'late VLB is immediately locked');
 const {insertLogBook,resolveLogBookData}=await import('../server/routes/log-book.mjs');
 await db.exec('BEGIN');try{const data=await resolveLogBookData(pool,'vehicle',lateCard('V4',3));data.scanCardId=randomUUID();await insertLogBook(pool,'vehicle',data,randomUUID(),'alice');await db.exec('COMMIT');}catch(error){await db.exec('ROLLBACK');throw error;}
 const newMachine=(await db.query("INSERT INTO master_records(master_name,record_data) VALUES('Equipment master',$1) RETURNING id",[JSON.stringify({category:'Equipment',door:'G2',equipmentName:'Grader G2',group:'Grader',currentLocation:'Sasti OC'})])).rows[0].id;
 const lateElbInput={bookDate:'2026-12-18',location:'Sasti OC',assetId:String(newMachine),employeeId:ids.alice,shiftId:ids['Shift A'],shiftHours:8,openingHmr:20,closingHmr:22,requestKey:randomUUID()};
 const lateElb=await call('/api/log-books/equipment','POST',lateElbInput);assert.equal(lateElb.status,201,JSON.stringify(lateElb.data));
 assert.equal((await call('/api/log-books/equipment/'+lateElb.data.id,'PUT',{...lateElbInput,revision:lateElb.data.revision,remark:'changed'})).status,409,'late ELB is immediately locked');
 const afterLate=await call(batch);assert.equal(afterLate.data.entry_count,4);assert.equal(afterLate.data.machineReport.totals.trips,17,'late VLB trips reach the machine report');
 assert.ok(afterLate.data.elbRecords.some(r=>r.id===lateElb.data.id));
 assert.deepEqual((await db.query('SELECT closed_at,stage,vlb_locked_at,closure_revision FROM mis_vlb_batches WHERE id=$1',[created.data.id])).rows[0],frozen,'adding cards leaves closure and locks untouched');
 assert.equal((await db.query('SELECT data FROM mis_log_books WHERE id=$1',[first.data.id])).rows[0].data.remark,first.data.data.remark,'existing cards remain unchanged');
 await db.query("UPDATE mis_vlb_batches SET closed_at=NULL,stage='elb_open' WHERE id=$1",[created.data.id]);
 const lateLocked=await call('/api/log-books/vehicle','POST',lateCard('V5',1));assert.equal(lateLocked.status,201,JSON.stringify(lateLocked.data));
 assert.equal((await call('/api/log-books/vehicle/'+first.data.id,'PUT',{...card('V1',first.data.data.trips),revision:first.data.revision})).status,409,'VLB stage lock still protects existing cards');
 assert.equal((await call(batch)).data.stage,'elb_open');

});

test('LDM drills with legacy trip counts do not block ELB closure at any site', () => {
 const fleet=[
  {door:'LDM10 - 1243',site:'Sasti',trips:1},
  {door:'DR-08',equipment_name:'ldm 08',site:'Jayant',trips:2},
  {door:'VPC43 - 80069',site:'Sasti',trips:3},
 ];
 assert.deepEqual(closureBlockers({stage:'elb_open',fleet:fleet.slice(0,2)}),[]);
 assert.match(closureBlockers({stage:'elb_open',fleet})[0],/VPC43.*3 trips/);
 assert.equal(fleetProgress(fleet).remaining,1);
 assert.equal(machineReportRows(fleet).totals.trips,3);
});
