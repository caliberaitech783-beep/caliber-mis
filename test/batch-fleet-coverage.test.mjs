// Owner, 25 Nov 2026: when a batch closes, every VLB, ELB and LMV machine of the site needs an answer for
// the shift: a card, its breakdown in Pulse-1, or an idle reason. The batch page counts and lists them. It only warns.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pulseShiftStatus,sitePulseRequests,shiftWindow,pulseTime} from '../shared/pulse-shift-status.mjs';
import {PGlite} from '@electric-sql/pglite';
import express from 'express';
import {randomUUID} from 'node:crypto';
import {registerVlbBatches} from '../server/routes/vlb-batches.mjs';
import {LOG_BOOK_SCHEMA} from '../server/routes/log-book.mjs';
import {enforceContentDeletionPolicy} from '../server/rules/content-deletion-policy.mjs';
import {batchFleetCoverage,siteRoster,assetCoverageKind,idleAnswerIssue,answerMachineIssue,isLmvDieselGenerator,IDLE_REASONS,HAND_ANSWERS,rosterCode} from '../shared/batch-fleet-coverage.mjs';
import {elbFleetRows,machineCoverage} from '../server/rules/vlb-batch-stages.mjs';
import {BATCH_MACHINE_ANSWER_SCHEMA,readBatchMachineAnswers,saveIdleAnswer,clearMachineAnswer,saveBulkAnswers,clearBulkAnswers} from '../server/rules/batch-machine-answers.mjs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const asset=(id,door,category,site='Sasti OC',extra={})=>({id,door,category,currentLocation:site,equipmentName:door+' machine',...extra});
const assets=[
 asset(1,'DT-01','Vehicle'),asset(2,'DT-02','Vehicle'),asset(3,'DT-03','Vehicle'),
 asset(4,'EX-01','Equipment'),asset(5,'EX-02','Equipment'),
 asset(6,'LMV-01','LMV'),asset(7,'LMV-02','LMV'),
 asset(8,'DT-09','Vehicle','Durgapur'),
 asset(9,'DT-OLD','Vehicle','Sasti OC',{status:'Inactive'}),
 asset(10,'DT-GONE','Vehicle','Sasti OC',{sourceMissing:true}),
 asset(11,'DG-49','LMV'),
];

test('the site roster takes each active machine of the site into its book by the Equipment Master category',()=>{
 const roster=siteRoster(assets,'Sasti OC');
 assert.deepEqual(roster.vehicle.map(r=>r.door),['DT-01','DT-02','DT-03'],'inactive, missing and other-site machines are left out');
 assert.deepEqual(roster.equipment.map(r=>r.door),['EX-01','EX-02']);
 assert.deepEqual(roster.lmv.map(r=>r.door),['LMV-01','LMV-02'],'LMV Diesel Generators are excluded from the roster entirely');
 assert.equal(assetCoverageKind({group:'Excavator'}),'equipment','no category: judged by its group');
 assert.equal(assetCoverageKind({lmv:true,category:'Vehicle'}),'lmv');
});

test('a machine with a saved card of the batch is answered; the rest are listed as no answer yet',()=>{
 const coverage=batchFleetCoverage({assets,site:'Sasti OC',
  vlbRecords:[{asset_id:'1',book_no:'V-11',data:{}},{asset_id:'1',book_no:'V-12',data:{}},{asset_id:'8',book_no:'V-90',data:{}}],
  lmvRecords:[{book_no:'L-1',data:{assetId:'6'}}],
  elbFleet:[{assetId:'4',door:'EX-01',saved_at:'2026-11-25',shift_status:'breakdown',book_no:'E-4'},{assetId:'5',door:'EX-02',saved_at:null,shift_status:null}],
 });
 assert.equal(coverage.mode,'warning');
 const {vlb,elb,lmv}=coverage.books;
 assert.deepEqual([vlb.total,vlb.answered,vlb.remaining,vlb.otherSite],[3,1,2,1]);
 assert.deepEqual(vlb.missing.map(r=>r.door),['DT-02','DT-03']);
 assert.deepEqual(vlb.rows.find(r=>r.door==='DT-01').cards,['V-11','V-12']);
 assert.equal(vlb.rows.find(r=>r.door==='DT-09').atSite,false,'a card for a machine of another site counts, shown apart');
 assert.deepEqual([elb.total,elb.answered,elb.remaining],[2,1,1],'an ELB saved with a status (breakdown too) is an answer');
 assert.deepEqual(elb.rows.map(r=>r.code),['BD','NA'],'an ELB saved as breakdown on the fleet list is BD');
 assert.deepEqual(vlb.codes,{T:1,BD:0,ID:0,NA:2},'the codes count the machines of the site only');
 assert.deepEqual([lmv.total,lmv.answered,lmv.remaining],[2,1,1]);
 assert.equal(coverage.complete,false);
 assert.equal(coverage.warnings[0],'VLB 1/3 machines answered; no answer yet: DT-02, DT-03.');
});

test('before the ELB list is made the site Equipment is the ELB roster; an ELB card answers it',()=>{
 const coverage=batchFleetCoverage({assets,site:'Sasti OC',elbRecords:[{asset_id:'5',book_no:'E-5',data:{}}]});
 assert.deepEqual(coverage.books.elb.missing.map(r=>r.door),['EX-01']);
});

test('all answered: complete with no warning',()=>{
 const coverage=batchFleetCoverage({assets,site:'Sasti OC',
  vlbRecords:[1,2,3].map(id=>({asset_id:String(id),data:{}})),lmvRecords:[6,7].map(id=>({data:{assetId:String(id)}})),
  elbRecords:[4,5].map(id=>({asset_id:String(id),data:{}}))});
 assert.equal(coverage.complete,true);
 assert.deepEqual(coverage.warnings,[]);
});

test('the batch page gets the coverage from the stage details and shows it',()=>{
 const route=read('server/routes/vlb-batches.mjs');
 assert.match(route,/stageDetails\(client,batch,\{assets,vlbCards:records,lmvRecords,/);
 const stages=read('server/rules/vlb-batch-stages.mjs');
 assert.match(stages,/coverage=rosterShown\|\|coverageStop\(batch\)\.active\?await (?:step\('coverage',)?machineCoverage\(/);
 assert.match(stages,/fleetCoverage=rosterShown\?coverage:null/,'the panel waits for its first day (shared/batch-roster-show.mjs)');
 const page=read('src/vlb-create-batch.jsx');
 assert.match(page,/<BatchFleetCoverage key=\{viewed\.id\} coverage=\{viewed\.fleetCoverage\}/);
 const panel=read('src/batch-fleet-coverage.jsx');
 assert.ok(panel.includes("'Step 1 · Machine roster · '"));
 assert.match(panel,/books\.filter\(book=>opened\[book\.book\]\)\.map\([\s\S]*?<ReportSection[^>]*'Step 2 · '\+book\.label\+' roster · '/,'each book opens its own Step 2 under Step 1');
});


// Part 2 (owner, 25 Nov 2026): "if any vehicle or equipment is in maintenance or idle it should fetch from pulse.cmll.in".
// What Pulse-1 holds for the shift is read by itself for every VLB and LMV machine; only the rest take a reason by hand.
const window=shiftWindow('2026-11-20','05:00:00',8);// 05:00-13:00 IST
const NOW=Date.parse('2026-11-21T00:00:00+05:30');
const request=(door,start,closedAt,extra={})=>({ref:'BD-'+door,site:'Sasti OC',door,start,closedAt,description:'Engine work',...extra});

test('the shift window is the report date and Shift Master start in India, for its hours',()=>{
 assert.equal(new Date(window.start).toISOString(),'2026-11-19T23:30:00.000Z');
 assert.equal(window.hours,8);
 assert.equal(shiftWindow('2026-11-20','5:00',8).start,window.start,'a one-digit hour reads the same');
 assert.equal(shiftWindow('2026-11-20','',8),null);
 assert.ok(Number.isNaN(pulseTime('—')));
});

test('Pulse-1: a breakdown covering the shift is whole; part of it is not; an idle request gives its reason; other sites and machines do not count',()=>{
 const requests=sitePulseRequests([
  request('DT-01','2026-11-19 22:00','2026-11-20 14:00'),
  request('DT-02','2026-11-20 07:00','2026-11-20 09:30'),
  request('DT-02','2026-11-20 09:00','2026-11-20 10:00'),
  request('DT-03','2026-11-18 10:00','—',{vehicleIdle:true,idealApprovedAt:'2026-11-20 08:00',idleReason:'No work',description:'Face closed'}),
  request('DT-01','2026-11-20 06:00','2026-11-20 08:00',{site:'Durgapur'}),
  request('DT-01','2026-11-20 06:00','2026-11-20 08:00',{archivedAt:'2026-11-20'}),
 ],'Sasti OC');
 const one=pulseShiftStatus(assets[0],requests,window,NOW);
 assert.deepEqual([one.breakdownHours,one.wholeShift,one.idle],[8,true,null]);
 assert.deepEqual(one.references,['BD-DT-01']);
 const two=pulseShiftStatus(assets[1],requests,window,NOW);
 assert.deepEqual([two.breakdownHours,two.wholeShift],[3,false],'overlapping requests are merged: 07:00-10:00');
 const three=pulseShiftStatus(assets[2],requests,window,NOW);
 assert.deepEqual(three.idle,{reason:'No work',remarks:'Face closed',reference:'BD-DT-03'});
 assert.equal(three.breakdownHours,3,'the time before the idle approval (05:00-08:00) is breakdown');
 const lmv=pulseShiftStatus(assets[5],requests,window,NOW);
 assert.deepEqual([lmv.breakdownHours,lmv.idle],[0,null]);
});

test('a shift still running counts a breakdown from its start until now as whole',()=>{
 const requests=sitePulseRequests([request('DT-01','2026-11-20 04:00','—')],'Sasti OC');
 const status=pulseShiftStatus(assets[0],requests,window,Date.parse('2026-11-20T09:00:00+05:30'));
 assert.deepEqual([status.breakdownHours,status.wholeShift],[4,true]);
});

test('coverage: Pulse-1 answers a whole-shift breakdown and an idle request; a part-shift breakdown and a card stay as they are',()=>{
 const rows=[request('DT-02','2026-11-19 22:00','2026-11-20 14:00'),request('DT-03','2026-11-20 06:00','2026-11-20 07:00'),
  request('LMV-01','2026-11-19 10:00','—',{vehicleIdle:true,idleReason:'Standby'}),request('DT-01','2026-11-19 22:00','2026-11-20 14:00')];
 const coverage=batchFleetCoverage({assets,site:'Sasti OC',vlbRecords:[{asset_id:'1',data:{}}],pulse:{rows,window,now:NOW,readAt:NOW}});
 const {vlb,lmv}=coverage.books;
 assert.equal(coverage.pulseRead.ok,true);
 assert.equal(vlb.rows.find(r=>r.door==='DT-01').answer,'card','a card wins over Pulse-1');
 assert.equal(vlb.rows.find(r=>r.door==='DT-01').pulse.wholeShift,true,'Pulse-1 is still shown beside it');
 assert.equal(vlb.rows.find(r=>r.door==='DT-02').answer,'pulse');
 assert.equal(vlb.rows.find(r=>r.door==='DT-03').answer,'');
 assert.match(vlb.rows.find(r=>r.door==='DT-03').note,/card needed/);
 assert.deepEqual([vlb.total,vlb.cards,vlb.pulse,vlb.idle,vlb.remaining],[3,1,1,0,1]);
 assert.equal(lmv.rows.find(r=>r.door==='LMV-01').answer,'pulse_idle');
 assert.deepEqual([lmv.idle,lmv.remaining],[1,1]);
 // A reason saved by hand wins over Pulse-1; without the Pulse copy, nothing is taken from it and the page says so.
 const byHand=batchFleetCoverage({assets,site:'Sasti OC',pulse:{rows,window,now:NOW},answers:[{book:'vlb',assetId:'2',status:'no_work',reason:'Face closed'}]});
 assert.equal(byHand.books.vlb.rows.find(r=>r.door==='DT-02').answer,'no_work');
 const unread=batchFleetCoverage({assets,site:'Sasti OC',pulse:{error:'Pulse-1 did not answer in time.'}});
 assert.deepEqual(unread.pulseRead,{ok:false,error:'Pulse-1 did not answer in time.'});
 assert.equal(unread.books.vlb.remaining,3);
});

test('an idle reason needs a VLB / LMV book, a listed reason and written details; the machine must be of the site and book',()=>{
 assert.equal(idleAnswerIssue({book:'elb',status:'no_work',reason:'abc'}),'','an ELB machine takes an answer by hand too (26 Nov 2026)');
 assert.match(idleAnswerIssue({book:'dumper',status:'no_work',reason:'abc'}),/VLB, ELB, LMV or DLB/);
 assert.equal(idleAnswerIssue({book:'vlb',status:'breakdown_not_in_pulse',reason:'Tyre burst'}),'');
 assert.deepEqual(Object.values(HAND_ANSWERS),['No operator','Not in use','No work','Standby','Transferred out / at another site','Breakdown not in Pulse-1','Already used in shift 1 for 12 HRS','Custom']);
 assert.match(idleAnswerIssue({book:'vlb',status:'holiday',reason:'abc'}),/Choose why/);
 assert.match(idleAnswerIssue({book:'vlb',status:'no_work',reason:'  '}),/Write the reason/);
 assert.equal(idleAnswerIssue({book:'vlb',status:'no_work',reason:'No face'}),'');
 assert.equal(idleAnswerIssue({book:'lmv',status:'standby',reason:'',reasonOptional:true}),'','an LMV Diesel Generator does not need a written reason');
 assert.match(idleAnswerIssue({book:'lmv',status:'custom',reason:'',reasonOptional:true}),/Write the reason/,'a custom answer still needs its own text');
 assert.match(idleAnswerIssue({book:'vlb',status:'standby',reason:'',reasonOptional:true}),/Write the reason/,'the exception cannot affect VLB');
 assert.deepEqual(Object.keys(IDLE_REASONS),['no_operator','not_in_use','no_work','standby','transferred_out','used_shift1_12h','custom']);
 assert.equal(answerMachineIssue(assets[0],{site:'Sasti OC',book:'vlb'}),'');
 assert.match(answerMachineIssue(assets[0],{site:'Sasti OC',book:'lmv'}),/does not belong to the LMV book/);
 assert.match(answerMachineIssue(assets[7],{site:'Sasti OC',book:'vlb'}),/does not put this machine at this site/);
 assert.match(answerMachineIssue(assets[8],{site:'Sasti OC',book:'vlb'}),/not active/);
});

test('only LMV Diesel Generators are marked as not needing a written roster reason',()=>{
 assert.equal(isLmvDieselGenerator({lmv:true,door:'DG10 - 2222028 PARSA SV 2'}),true);
 assert.equal(isLmvDieselGenerator({lmv:true,door:'DG-49'}),true);
 assert.equal(isLmvDieselGenerator({lmv:true,door:'GEN-1',equipmentName:'Diesel Generator'}),true);
 assert.equal(isLmvDieselGenerator({lmv:true,door:'BUS-7'}),false);
 assert.equal(isLmvDieselGenerator({category:'Vehicle',door:'DG-1'}),false,'a non-LMV DG cannot receive the LMV exception');
});

test('answers by hand are saved once per batch and machine, replaced, cleared, and refused on a closed batch',async()=>{
 const db=new PGlite();
 await db.exec('CREATE TABLE mis_vlb_batches(id UUID PRIMARY KEY);CREATE TABLE master_records(id BIGINT PRIMARY KEY,master_name TEXT,record_data JSONB);');
 await db.exec(BATCH_MACHINE_ANSWER_SCHEMA);
 const id='6f1c1d1e-0000-4000-8000-000000000001';
 await db.query('INSERT INTO mis_vlb_batches VALUES($1)',[id]);
 for(const one of assets)await db.query("INSERT INTO master_records VALUES($1,'Equipment master',$2::jsonb)",[one.id,JSON.stringify(one)]);
 const batch={id,name:'B1',site:'Sasti OC',closed_at:null};
 const saved=await saveIdleAnswer(db,batch,'2',{book:'vlb',status:'no_operator',reason:'Driver absent'},'mis1');
 assert.deepEqual([saved.status,saved.reason],['no_operator','Driver absent']);
 await saveIdleAnswer(db,batch,'2',{book:'vlb',status:'standby',reason:'GM visit'},'mis1');
 await assert.rejects(saveIdleAnswer(db,batch,'6',{book:'vlb',status:'no_work',reason:'xyz'},'mis1'),/does not belong to the VLB book/);
 const rows=await readBatchMachineAnswers(db,batch);
 assert.deepEqual(rows.map(r=>[r.assetId,r.status,r.reason]),[['2','standby','GM visit']]);
 assert.deepEqual(await clearMachineAnswer(db,batch,'2'),{cleared:true});
 assert.equal((await readBatchMachineAnswers(db,batch)).length,0);
 await assert.rejects(saveIdleAnswer(db,{...batch,closed_at:new Date()},'2',{book:'vlb',status:'no_work',reason:'xyz'},'mis1'),/closed/);
 await db.close();
});

test('an LMV Diesel Generator saves without a written reason, while other and mixed LMV selections still require one',async()=>{
 const db=new PGlite();
 await db.exec('CREATE TABLE mis_vlb_batches(id UUID PRIMARY KEY);CREATE TABLE master_records(id BIGINT PRIMARY KEY,master_name TEXT,record_data JSONB);');
 await db.exec(BATCH_MACHINE_ANSWER_SCHEMA);
 const id='6f1c1d1e-0000-4000-8000-000000000011',batch={id,name:'DG batch',site:'Sasti OC',closed_at:null};
 await db.query('INSERT INTO mis_vlb_batches VALUES($1)',[id]);
 const dg=asset(101,'DG10 - 2222028 PARSA SV 2','LMV'),bus=asset(102,'BUS-7','LMV');
 for(const one of [dg,bus])await db.query("INSERT INTO master_records VALUES($1,'Equipment master',$2::jsonb)",[one.id,JSON.stringify(one)]);
 const single=await saveIdleAnswer(db,batch,'101',{book:'lmv',status:'standby',reason:''},'mis1');
 assert.deepEqual([single.status,single.reason],['standby','']);
 const bulk=await saveBulkAnswers(db,batch,{book:'lmv',status:'no_work',reason:'',assetIds:['101']},'mis1');
 assert.equal(bulk.saved,1);
 await assert.rejects(saveIdleAnswer(db,batch,'102',{book:'lmv',status:'standby',reason:''},'mis1'),/Write the reason/);
 await assert.rejects(saveBulkAnswers(db,batch,{book:'lmv',status:'standby',reason:'',assetIds:['101','102']},'mis1'),/Write the reason/);
 await db.close();
});

test('the batch routes read the Pulse-1 copy before the batch lock, with a time limit, for the page, Lock VLB, Lock LMV and Close',()=>{
 const route=read('server/routes/vlb-batches.mjs');
 assert.doesNotMatch(route,/machines\/:assetId\/pulse/,'no Fetch Pulse-1 by hand any more');
 assert.match(route,/const coveragePulseRows=async req=>\{[\s\S]*?Promise\.race\(\[prefetchFleetBreakdownRows\(req\.batchActor\?\.login\)[\s\S]*?5000/);
 for(const action of ['close','lock-vlb','lock-lmv']){
  const beforeLock=route.split("app.post('/api/vlb-batches/:id/"+action+"'")[1].split('await batchTransaction(')[0];
  assert.ok(beforeLock.includes('coveragePulseRows(req)'),action+' reads Pulse-1 before its lock');
  if(action!=='lock-lmv')assert.ok(beforeLock.includes('await Promise.all([coveragePulseRows(req),req.readVehicleTransfers?.()])'),action+' also awaits transfers before its lock');
 }
 assert.match(route,/app\.put\('\/api\/vlb-batches\/:id\/machines\/:assetId\/answer'[\s\S]*?machine_answer_idle/);
 assert.match(route,/app\.delete\('\/api\/vlb-batches\/:id\/machines\/:assetId\/answer'[\s\S]*?machine_answer_cleared/);
 assert.match(route,/await pool\.query\(BATCH_MACHINE_ANSWER_SCHEMA\)/);
 const stages=read('server/rules/vlb-batch-stages.mjs');
 assert.match(stages,/answers:await readBatchMachineAnswers\(client,batch\),pulse\}/);
 const panel=read('src/batch-fleet-coverage.jsx');
 assert.doesNotMatch(panel,/Fetch Pulse-1/);
 for(const label of ["label:'Pulse-1 (this shift)'",'Answer for ticked…','Save for ticked','Tick all NA','Clear answer','are read from Pulse-1 (pulse.cmll.in)'])assert.ok(panel.includes(label),label);
});

// Machine roster (owner, 26 Nov 2026): every machine shows T / BD / ID / NA; the MIS user ticks machines of a book and
// gives one answer to all of them; ELB machines take an answer here too and are read from Pulse-1 like VLB and LMV.
test('roster codes: T card, BD breakdown (Pulse-1, ELB list or by hand), ID idle, NA nothing',()=>{
 assert.equal(rosterCode({answer:''}),'NA');
 assert.equal(rosterCode({answer:'card'}),'T');
 assert.equal(rosterCode({answer:'card',fleetStatus:'working_partial_breakdown'}),'T');
 assert.equal(rosterCode({answer:'card',fleetStatus:'maintenance'}),'BD');
 assert.equal(rosterCode({answer:'card',fleetStatus:'no_operator'}),'ID');
 assert.equal(rosterCode({answer:'pulse'}),'BD');
 assert.equal(rosterCode({answer:'breakdown_not_in_pulse'}),'BD');
 assert.equal(rosterCode({answer:'pulse_idle'}),'ID');
 assert.equal(rosterCode({answer:'standby'}),'ID');
});

test('an ELB machine is answered by Pulse-1 or by hand; a breakdown by hand is BD and not idle',()=>{
 const rows=[request('EX-01','2026-11-19 22:00','2026-11-20 14:00')];
 const coverage=batchFleetCoverage({assets,site:'Sasti OC',pulse:{rows,window,now:NOW},
  answers:[{book:'elb',assetId:'5',status:'no_operator',reason:'Operator on leave'},{book:'vlb',assetId:'2',status:'breakdown_not_in_pulse',reason:'Tyre burst'}]});
 const {elb,vlb}=coverage.books;
 assert.deepEqual(elb.rows.map(r=>[r.door,r.answer,r.code]),[['EX-01','pulse','BD'],['EX-02','no_operator','ID']]);
 assert.equal(elb.complete,true);
 assert.deepEqual(vlb.codes,{T:0,BD:1,ID:0,NA:2});
 assert.equal(vlb.idle,0,'a breakdown by hand is not counted as idle');
 assert.equal(coverage.idleReasons.breakdown_not_in_pulse,'Breakdown not in Pulse-1');
});

test('one answer for several ticked machines: all saved or none; an ELB machine too; cleared together',async()=>{
 const db=new PGlite();
 await db.exec('CREATE TABLE mis_vlb_batches(id UUID PRIMARY KEY);CREATE TABLE master_records(id BIGINT PRIMARY KEY,master_name TEXT,record_data JSONB);');
 await db.exec(BATCH_MACHINE_ANSWER_SCHEMA);
 const id='6f1c1d1e-0000-4000-8000-000000000002';
 await db.query('INSERT INTO mis_vlb_batches VALUES($1)',[id]);
 for(const one of assets)await db.query("INSERT INTO master_records VALUES($1,'Equipment master',$2::jsonb)",[one.id,JSON.stringify(one)]);
 const batch={id,name:'B2',site:'Sasti OC',closed_at:null};
 const saved=await saveBulkAnswers(db,batch,{book:'vlb',status:'no_work',reason:'Face closed',assetIds:['2','3','3']},'mis1');
 assert.deepEqual([saved.saved,saved.assetIds],[2,['2','3']],'each machine once');
 await assert.rejects(saveBulkAnswers(db,batch,{book:'vlb',status:'standby',reason:'GM visit',assetIds:['1','6','8']},'mis1'),
  /Nothing saved\. 2 ticked machines cannot take this answer\. LMV-01: [^.]*VLB book[\s\S]*DT-09: [^.]*at this site/);
 assert.deepEqual((await readBatchMachineAnswers(db,batch)).map(r=>[r.assetId,r.status]).sort(),[['2','no_work'],['3','no_work']],'the refused save changed nothing');
 await saveBulkAnswers(db,batch,{book:'elb',status:'breakdown_not_in_pulse',reason:'Hydraulic leak',assetIds:['4']},'mis1');
 assert.equal((await readBatchMachineAnswers(db,batch)).find(r=>r.assetId==='4').book,'elb');
 await assert.rejects(saveBulkAnswers(db,batch,{book:'vlb',status:'no_work',reason:'xyz',assetIds:[]},'mis1'),/Tick at least one/);
 await assert.rejects(saveBulkAnswers(db,batch,{book:'vlb',status:'no_work',reason:'xyz',assetIds:['1;DROP']},'mis1'),/Invalid machine/);
 await assert.rejects(saveBulkAnswers(db,batch,{book:'vlb',status:'no_work',reason:'',assetIds:['1']},'mis1'),/Write the reason/);
 await assert.rejects(saveBulkAnswers(db,{...batch,closed_at:new Date()},{book:'vlb',status:'no_work',reason:'xyz',assetIds:['1']},'mis1'),/closed/);
 assert.deepEqual((await clearBulkAnswers(db,batch,{assetIds:['2','4','7']})).assetIds.sort(),['2','4']);
 assert.deepEqual((await readBatchMachineAnswers(db,batch)).map(r=>r.assetId),['3']);
 await db.close();
});

test('a machine answer table made for VLB and LMV only lets ELB in at the next start',async()=>{
 const db=new PGlite();
 await db.exec('CREATE TABLE mis_vlb_batches(id UUID PRIMARY KEY);');
 await db.exec(BATCH_MACHINE_ANSWER_SCHEMA.replace("CHECK(book IN ('vlb','elb','lmv','dlb'))","CHECK(book IN ('vlb','lmv'))").replace(/-- A table[\s\S]*END\$\$;/,''));
 const id='6f1c1d1e-0000-4000-8000-000000000003';
 await db.query('INSERT INTO mis_vlb_batches VALUES($1)',[id]);
 await assert.rejects(db.query("INSERT INTO mis_batch_machine_answers(batch_id,asset_id,book,status,saved_by) VALUES($1,4,'elb','no_work','x')",[id]));
 await db.exec(BATCH_MACHINE_ANSWER_SCHEMA);
 await db.exec(BATCH_MACHINE_ANSWER_SCHEMA);
 await db.query("INSERT INTO mis_batch_machine_answers(batch_id,asset_id,book,status,saved_by) VALUES($1,4,'elb','no_work','x')",[id]);
 await assert.rejects(db.query("INSERT INTO mis_batch_machine_answers(batch_id,asset_id,book,status,saved_by) VALUES($1,5,'dumper','no_work','x')",[id]));
 await db.close();
});

test('the routes save and clear several machines at once, each with a batch audit line',()=>{
 const route=read('server/routes/vlb-batches.mjs');
 assert.match(route,/app\.put\('\/api\/vlb-batches\/:id\/machines\/answers'[\s\S]*?mayEnterFleet[\s\S]*?saveBulkAnswers[\s\S]*?machine_answer_bulk/);
 assert.match(route,/app\.post\('\/api\/vlb-batches\/:id\/machines\/answers\/clear'[\s\S]*?mayEnterFleet[\s\S]*?clearBulkAnswers[\s\S]*?machine_answer_cleared/);
});

// Until 6 Dec 2026 the tests above passed while Clear answer did not work on the live site: its address ends in
// "clear", so the server's deletion guard (server/rules/content-deletion-policy.mjs) answered 403 before the route
// ran. This test goes the way the server goes: the guard first, then the real routes. Owner, 6 Dec 2026, asked
// "Should I make those two buttons work as they were designed?": "Yes, make both work".
test('Clear answer runs behind the deletion guard of the server',async t=>{
 const kept={two:process.env.VLB_TWO_STAGE_BATCHES,from:process.env.VLB_BATCH_ORDER_FROM,multi:process.env.VLB_MULTI_DAY_BATCHES_UNTIL,pause:process.env.VLB_BATCH_LOCK_PAUSE_UNTIL};
 process.env.VLB_TWO_STAGE_BATCHES='1';process.env.VLB_BATCH_ORDER_FROM='2026-11-19';process.env.VLB_MULTI_DAY_BATCHES_UNTIL='2099-12-31';process.env.VLB_BATCH_LOCK_PAUSE_UNTIL='off';
 t.after(()=>{for(const [key,value] of [['VLB_TWO_STAGE_BATCHES',kept.two],['VLB_BATCH_ORDER_FROM',kept.from],['VLB_MULTI_DAY_BATCHES_UNTIL',kept.multi],['VLB_BATCH_LOCK_PAUSE_UNTIL',kept.pause]])value===undefined?delete process.env[key]:process.env[key]=value;});
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB);'+LOG_BOOK_SCHEMA);
 await db.exec(BATCH_MACHINE_ANSWER_SCHEMA);
 for(const one of assets)await db.query("INSERT INTO master_records(id,master_name,record_data) VALUES($1,'Equipment master',$2::jsonb)",[one.id,JSON.stringify(one)]);
 const query=(sql,args)=>sql.includes('pg_advisory_xact_lock')?Promise.resolve({rows:[]}):!args&&sql.includes(';')?db.exec(sql):db.query(sql,args);
 const pool={query,connect:async()=>({query,release(){}})};
 const app=express();app.use(express.json());
 app.use(enforceContentDeletionPolicy);
 const session=(req,_res,next)=>{req.session={login:'alice'};req.logBookScope={sites:['sasti ob']};next();};
 registerVlbBatches(app,{pool,protect:[session],ensureBooks:async()=>{},getActor:async who=>({login:who.login,mis:true,admin:true,pm:false,pmScope:{sites:[]}})});
 app.use((error,_req,res,_next)=>res.status(error.status||500).json({error:error.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
 t.after(()=>{server.closeAllConnections();server.close();});
 const call=async(route,method='GET',body)=>{const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/vlb-batches'+route,{method,headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:response.status,data:await response.json()};};
 const made=await call('','POST',{site:'Sasti OC',date:'2026-11-25',shift:'S1',requestKey:randomUUID()});
 assert.equal(made.status,201,JSON.stringify(made.data));
 const id=(await db.query('SELECT id FROM mis_vlb_batches')).rows[0].id;
 const answers=async()=>(await db.query('SELECT asset_id::text AS id,status FROM mis_batch_machine_answers WHERE batch_id=$1 ORDER BY asset_id',[id])).rows;
 const typed=await call('/'+id+'/machines/answers','PUT',{book:'vlb',status:'no_work',reason:'Face closed',assetIds:['2','3']});
 assert.equal(typed.status,200,JSON.stringify(typed.data));
 assert.deepEqual(await answers(),[{id:'2',status:'no_work'},{id:'3',status:'no_work'}]);
 // The button: the ticked machines answered by hand are cleared together, with a batch audit line.
 const cleared=await call('/'+id+'/machines/answers/clear','POST',{assetIds:['2','3']});
 assert.equal(cleared.status,200,'the guard lets Clear answer through: '+JSON.stringify(cleared.data));
 assert.equal(cleared.data.cleared,2);assert.deepEqual([...cleared.data.assetIds].sort(),['2','3']);
 assert.deepEqual(await answers(),[],'both answers are gone');
 const audit=(await db.query("SELECT actor,detail FROM mis_vlb_batch_audit WHERE batch_id=$1 AND action='machine_answer_cleared'",[id])).rows;
 assert.equal(audit.length,1);assert.equal(audit[0].actor,'alice');assert.deepEqual([...audit[0].detail.assetIds].sort(),['2','3']);
 // The address of one machine has no screen; it and every other shape stay stopped by the guard.
 for(const [method,route] of [['DELETE','/'+id+'/machines/2/answer'],['POST','/'+id+'/machines/clear'],['DELETE','/'+id+'/machines/answers/clear']]){
  const stopped=await call(route,method);
  assert.equal(stopped.status,403,method+' '+route);assert.equal(stopped.data.code,'DELETION_APPROVAL_REQUIRED',method+' '+route);
 }
});

// Owner, 10 Dec 2026, Dhoptala 1 Dec Shift A: LDM4, LDM15 and LDM26 stayed NA in ELB because the batch's ELB list was
// stored before drills left ELB, and no answer could be saved for them.
test('an open batch drops from its stored ELB list a machine that has left the ELB book, unless an ELB is saved on it',()=>{
 const drill=asset(201,'LDM4 - 0586','Equipment'),saved=asset(202,'LDM15-23388','Equipment'),excavator=asset(203,'EX-1','Equipment');
 const all=[drill,saved,excavator];
 const stored=[{assetId:'201',door:'LDM4 - 0586',logbook_id:null},{assetId:'202',door:'LDM15-23388',logbook_id:7,book_no:'ELB/1',saved_at:'2026-12-01',shift_status:'working'},{assetId:'203',door:'EX-1',logbook_id:null}];
 assert.deepEqual(elbFleetRows(stored,all,{closed_at:null}).map(row=>row.door),['LDM15-23388','EX-1']);
 assert.equal(elbFleetRows(stored,all,{closed_at:new Date()}).length,3,'a closed batch is left as it was');
 const coverage=batchFleetCoverage({assets:all,site:'Sasti OC',elbFleet:elbFleetRows(stored,all,{})});
 assert.deepEqual(coverage.books.elb.missing.map(row=>row.door),['EX-1']);
 const source=read('server/rules/vlb-batch-stages.mjs');
 assert.equal(source.split('elbFleetRows(').length-1,3,'the batch page and the coverage both use it');
});

test('Shift B skips LMV roster and reason writes from December onward',async()=>{
 const client={query:async()=>{throw new Error('Unexpected database query');}};
 const batch={site:'Sasti OC',report_date:'2026-12-01',shift:'S2'};
 const options={assets,vlbRecords:[],fleet:[],elbRecords:[],lmvRecords:[]};
 const coverage=await machineCoverage({query:async()=>({rows:[]})},batch,options);
 assert.deepEqual(Object.keys(coverage.books),['vlb','elb']);
 assert.ok(coverage.warnings.every(warning=>!warning.startsWith('LMV')));
 for(const other of [{...batch,shift:'S1'},{...batch,shift:'S3'},{...batch,report_date:'2026-11-30'}]){
  const coverage=await machineCoverage({query:async()=>({rows:[]})},other,options);
  assert.equal(coverage.books.lmv.total,2);
 }
 const answer={book:'lmv',status:'idle',reason:'No operator',assetIds:['6']};
 await assert.rejects(saveIdleAnswer(client,batch,'6',answer,'tester'),{status:409});
 await assert.rejects(saveBulkAnswers(client,batch,answer,'tester'),{status:409});
});
