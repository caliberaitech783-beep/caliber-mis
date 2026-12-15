// Owner, 15 Dec 2026: "I NEED THE MACHINE ROASTER FOR LMV AND DLV", chosen "Batch page: add DLB". The batch page's machine
// roster lists the site's drills as a DLB book (T / BD / ID / NA), answered by hand like the other books, but a Drill Log
// Book stays optional (27 Nov 2026): DLB never stops Lock VLB, Lock LMV or Close batch. It is shown only in a batch a drill
// shift starts in (shared/drill-batch-shift.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {batchFleetCoverage,siteRoster,ANSWER_BOOKS,OPTIONAL_NOTE} from '../shared/batch-fleet-coverage.mjs';
import {coverageBlockers} from '../shared/batch-coverage-stop.mjs';
import {machineCoverage} from '../server/rules/vlb-batch-stages.mjs';
import {BATCH_MACHINE_ANSWER_SCHEMA,saveIdleAnswer,saveBulkAnswers,readBatchMachineAnswers,DLB_NOT_IN_BATCH} from '../server/rules/batch-machine-answers.mjs';

const asset=(id,door,extra={})=>({id,door,currentLocation:'Sasti OC',equipmentName:door+' machine',...extra});
const assets=[
 asset(1,'DT-01',{category:'Vehicle'}),
 asset(4,'EX-01',{category:'Equipment'}),
 asset(6,'LMV-01',{category:'LMV'}),
 asset(20,'LDM-11',{category:'Equipment',equipmentName:'Chassis 1234'}),
 asset(21,'RIG-2',{category:'Equipment',group:'Drill rig'}),
 asset(22,'EX-07',{category:'Equipment',misCategory:'dlb'}),
 asset(23,'LDM-30',{category:'Equipment',currentLocation:'Majri OC'}),
];
const stop={active:true,from:'2026-11-27'};

test('the drills of the site are the DLB roster, apart from ELB',()=>{
 const roster=siteRoster(assets,'Sasti OC');
 assert.deepEqual(roster.dlb.map(r=>r.door),['LDM-11','RIG-2','EX-07'],'an LDM door, a drill group and a machine transferred to DLB');
 assert.deepEqual(roster.equipment.map(r=>r.door),['EX-01']);
 assert.ok(ANSWER_BOOKS.includes('dlb'));
});

test('DLB is counted T / NA like the other books but never makes the roster incomplete or stops a close',()=>{
 const base={assets,site:'Sasti OC',vlbRecords:[{asset_id:'1',data:{}}],lmvRecords:[{data:{assetId:'6'}}],elbRecords:[{asset_id:'4',data:{}}]};
 assert.equal(batchFleetCoverage(base).books.dlb,undefined,'not shown unless the batch takes a drill shift');
 const coverage=batchFleetCoverage({...base,includeDlb:true,dlbRecords:[{book_no:'D-1',data:{assetId:'20'}}]});
 const {dlb}=coverage.books;
 assert.deepEqual([dlb.label,dlb.total,dlb.answered,dlb.remaining,dlb.optional],['DLB',3,1,2,true]);
 assert.deepEqual(dlb.codes,{T:1,BD:0,ID:0,NA:2});
 assert.deepEqual(dlb.rows.find(r=>r.door==='LDM-11').cards,['D-1']);
 assert.equal(coverage.complete,true,'VLB, ELB and LMV are all answered');
 assert.deepEqual(coverage.warnings,[]);
 assert.deepEqual(coverage.optionalWarnings,['DLB 1/3 machines answered; no answer yet: EX-07, RIG-2. '+OPTIONAL_NOTE]);
 assert.deepEqual(coverageBlockers(coverage,['vlb','elb','lmv','dlb'],stop),[],'even if DLB were asked for, it stops nothing');
});

test('the batch gets a DLB roster only when a drill shift starts in it',async()=>{
 const client={query:async()=>({rows:[]})};
 const options={assets,vlbRecords:[],fleet:[],elbRecords:[],lmvRecords:[]};
 const books=async shift=>Object.keys((await machineCoverage(client,{site:'Sasti OC',report_date:'2026-12-15',shift},options)).books);
 assert.deepEqual(await books('S1'),['vlb','elb','lmv','dlb'],'Shift I takes the Day drill shift');
 assert.deepEqual(await books('S2'),['vlb','elb'],'no drill shift starts in Shift II');
 assert.deepEqual(await books('S3'),['vlb','elb','lmv','dlb'],'Shift III takes the Night drill shift');
});

test('a drill takes an answer by hand in a batch a drill shift starts in, and is refused in another',async()=>{
 const db=new PGlite();
 await db.exec('CREATE TABLE mis_vlb_batches(id UUID PRIMARY KEY);CREATE TABLE master_records(id BIGINT PRIMARY KEY,master_name TEXT,record_data JSONB);');
 await db.exec(BATCH_MACHINE_ANSWER_SCHEMA);
 const id='6f1c1d1e-0000-4000-8000-0000000000d1';
 await db.query('INSERT INTO mis_vlb_batches VALUES($1)',[id]);
 for(const one of assets)await db.query("INSERT INTO master_records VALUES($1,'Equipment master',$2::jsonb)",[one.id,JSON.stringify(one)]);
 const batch={id,name:'B1',site:'Sasti OC',shift:'S1',report_date:'2026-12-15',closed_at:null};
 await saveBulkAnswers(db,batch,{book:'dlb',status:'not_in_use',reason:'No blasting today',assetIds:['21','22']},'mis1');
 assert.deepEqual((await readBatchMachineAnswers(db,batch)).map(r=>[r.assetId,r.book,r.status]).sort(),[['21','dlb','not_in_use'],['22','dlb','not_in_use']]);
 await assert.rejects(saveIdleAnswer(db,batch,'4',{book:'dlb',status:'no_work',reason:'xyz'},'mis1'),/does not belong to the DLB book/);
 await assert.rejects(saveIdleAnswer(db,batch,'23',{book:'dlb',status:'no_work',reason:'xyz'},'mis1'),/does not put this machine at this site/);
 const shiftB={...batch,shift:'S2'};
 await assert.rejects(saveIdleAnswer(db,shiftB,'21',{book:'dlb',status:'no_work',reason:'xyz'},'mis1'),error=>error.status===409&&error.message===DLB_NOT_IN_BATCH);
 await assert.rejects(saveBulkAnswers(db,shiftB,{book:'dlb',status:'no_work',reason:'xyz',assetIds:['21']},'mis1'),{status:409});
 const coverage=batchFleetCoverage({assets,site:'Sasti OC',includeDlb:true,answers:await readBatchMachineAnswers(db,batch)});
 assert.deepEqual(coverage.books.dlb.codes,{T:0,BD:0,ID:2,NA:1});
 await db.close();
});

test('an answer table made before DLB lets DLB in at the next start',async()=>{
 const db=new PGlite();
 await db.exec('CREATE TABLE mis_vlb_batches(id UUID PRIMARY KEY);');
 await db.exec(BATCH_MACHINE_ANSWER_SCHEMA.replace("CHECK(book IN ('vlb','elb','lmv','dlb'))","CHECK(book IN ('vlb','elb','lmv'))").replace(/-- A table[\s\S]*END\$\$;/,''));
 const id='6f1c1d1e-0000-4000-8000-0000000000d2';
 await db.query('INSERT INTO mis_vlb_batches VALUES($1)',[id]);
 await assert.rejects(db.query("INSERT INTO mis_batch_machine_answers(batch_id,asset_id,book,status,saved_by) VALUES($1,21,'dlb','no_work','x')",[id]));
 await db.exec(BATCH_MACHINE_ANSWER_SCHEMA);
 await db.exec(BATCH_MACHINE_ANSWER_SCHEMA);
 await db.query("INSERT INTO mis_batch_machine_answers(batch_id,asset_id,book,status,saved_by) VALUES($1,21,'dlb','no_work','x')",[id]);
 await db.query("INSERT INTO mis_batch_machine_answers(batch_id,asset_id,book,status,saved_by) VALUES($1,4,'elb','no_work','x')",[id]);
 await db.close();
});

test('the batch page draws the DLB book and its optional line, and the close check asks for DLB',()=>{
 const panel=readFileSync(new URL('../src/batch-fleet-coverage.jsx',import.meta.url),'utf8');
 assert.ok(panel.includes("['vlb','elb','lmv','dlb'].map("));
 assert.ok(panel.includes('coverage.optionalWarnings'));
 const stages=readFileSync(new URL('../server/rules/vlb-batch-stages.mjs',import.meta.url),'utf8');
 assert.ok(stages.includes("coverageBlockers(coverage,['vlb','elb','lmv','dlb'],stop)"));
 assert.ok(stages.includes('dlbRecords:dlb'));
});
