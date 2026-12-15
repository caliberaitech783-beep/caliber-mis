// Owner, 15 Dec 2026, "Haan, DLB zaroori": in a batch a drill shift starts in, every drill of the site needs an answer
// (a DLB card, Pulse-1 or an answer by hand) before Lock DLB and Close batch, for batches of DLB_STOP_FROM (16 Dec 2026)
// or later. A batch before that day keeps DLB optional.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {LOG_BOOK_SCHEMA,registerLogBooks} from '../server/routes/log-book.mjs';
import {DLB_STOP_FROM,dlbStopFrom,dlbCoverageStop,coverageStopNote,coverageBlockers} from '../shared/batch-coverage-stop.mjs';
import {batchFleetCoverage,OPTIONAL_NOTE} from '../shared/batch-fleet-coverage.mjs';
import {machineCoverage} from '../server/rules/vlb-batch-stages.mjs';
process.env.VLB_BATCH_ORDER_FROM='off';

const at=iso=>new Date(iso);

test('DLB is required for batches of 16 Dec 2026 or later, only while the machine stop applies, and the setting moves it',()=>{
 assert.equal(DLB_STOP_FROM,'2026-12-16');
 assert.equal(dlbStopFrom({}),'2026-12-16');
 assert.equal(dlbCoverageStop({report_date:'2026-12-16'},{},at('2026-12-15T18:29:59Z')).active,false,'23:59 IST on 15 Dec: not yet');
 assert.equal(dlbCoverageStop({report_date:'2026-12-16'},{},at('2026-12-15T18:30:00Z')).active,true,'00:00 IST on 16 Dec');
 assert.equal(dlbCoverageStop({report_date:'2026-12-15'},{},at('2026-12-20T00:00:00Z')).active,false,'a batch already made keeps DLB optional');
 assert.equal(dlbCoverageStop({report_date:'2026-12-10'},{BATCH_DLB_STOP_FROM:'2026-12-01'},at('2026-12-20T00:00:00Z')).active,true,'the setting moves the day');
 for(const off of ['off','0','false','no'])assert.equal(dlbCoverageStop({report_date:'2026-12-20'},{BATCH_DLB_STOP_FROM:off},at('2026-12-20T00:00:00Z')).active,false);
 assert.equal(dlbCoverageStop({report_date:'2026-12-20'},{BATCH_COVERAGE_STOP_FROM:'off'},at('2026-12-20T00:00:00Z')).active,false,'no DLB stop while the machine stop is only a warning');
 assert.match(coverageStopNote({active:true,dlb:true}),/Lock VLB, Lock LMV, Lock DLB and Close batch are stopped/);
 assert.match(coverageStopNote({active:true,dlb:false}),/Lock VLB, Lock LMV and Close batch are stopped/);
});

test('a required DLB book counts in the warnings and stops; an optional one keeps its own line',()=>{
 const assets=[{id:1,door:'DT-01',category:'Vehicle',currentLocation:'Sasti OC'},{id:20,door:'LDM-11',category:'Equipment',equipmentName:'Chassis 1234',currentLocation:'Sasti OC'}];
 const base={assets,site:'Sasti OC',vlbRecords:[{book_no:'V-1',data:{assetId:'1'}}],includeLmv:false,includeDlb:true};
 const optional=batchFleetCoverage(base);
 assert.deepEqual([optional.books.dlb.optional,optional.complete,optional.warnings],[true,true,[]]);
 assert.deepEqual(optional.optionalWarnings,['DLB 0/1 machines answered; no answer yet: LDM-11. '+OPTIONAL_NOTE]);
 assert.deepEqual(coverageBlockers(optional,['dlb'],{active:true}),[]);
 const required=batchFleetCoverage({...base,dlbRequired:true});
 assert.deepEqual([required.books.dlb.optional,required.complete,required.optionalWarnings],[false,false,[]]);
 assert.deepEqual(required.warnings,['DLB 0/1 machines answered; no answer yet: LDM-11.']);
 assert.deepEqual(coverageBlockers(required,['vlb','elb','dlb'],{active:true}).slice(0,1),['Every DLB machine needs an answer: 0/1 answered; no answer yet: LDM-11. Add its Drill Log Book card, or tick it under Machine roster and give the answer.']);
});

test('the batch reads DLB as required from its report date, and only where a drill shift starts',async t=>{
 const saved={stop:process.env.BATCH_COVERAGE_STOP_FROM,dlb:process.env.BATCH_DLB_STOP_FROM};Object.assign(process.env,{BATCH_COVERAGE_STOP_FROM:'2026-11-01',BATCH_DLB_STOP_FROM:'2026-12-01'});
 t.after(()=>{for(const [key,value] of [['BATCH_COVERAGE_STOP_FROM',saved.stop],['BATCH_DLB_STOP_FROM',saved.dlb]])value===undefined?delete process.env[key]:process.env[key]=value;});
 const client={query:async()=>({rows:[]})};
 const options={assets:[{id:20,door:'LDM-11',category:'Equipment',currentLocation:'Sasti OC'}],vlbRecords:[],fleet:[],elbRecords:[],lmvRecords:[]};
 const read=(date,shift)=>machineCoverage(client,{site:'Sasti OC',report_date:date,shift},options);
 const later=await read('2026-12-10','S1');
 assert.deepEqual([later.stop.dlb,later.books.dlb.optional],[true,false]);
 const earlier=await read('2026-11-30','S1');
 assert.deepEqual([earlier.stop.dlb,earlier.books.dlb.optional],[false,true]);
 const shiftTwo=await read('2026-12-10','S2');
 assert.deepEqual([shiftTwo.stop.dlb,shiftTwo.books.dlb],[false,undefined],'no drill shift starts in Shift II');
});

test('Lock DLB and Close batch wait for every drill of the site; an answer by hand lets them through',async t=>{
 const keys=['VLB_TWO_STAGE_BATCHES','VLB_BATCH_LOCK_PAUSE_UNTIL','BATCH_COVERAGE_STOP_FROM','BATCH_ROSTER_SHOW_FROM','BATCH_DLB_STOP_FROM','BATCH_MODULES_TOGETHER'];
 const saved=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
 delete process.env.VLB_TWO_STAGE_BATCHES;delete process.env.BATCH_MODULES_TOGETHER;
 Object.assign(process.env,{VLB_BATCH_LOCK_PAUSE_UNTIL:'off',BATCH_COVERAGE_STOP_FROM:'2026-11-01',BATCH_ROSTER_SHOW_FROM:'now',BATCH_DLB_STOP_FROM:'2026-11-20'});
 t.after(()=>{for(const key of keys)saved[key]===undefined?delete process.env[key]:process.env[key]=saved[key];});
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB);'+LOG_BOOK_SCHEMA);
 const masters=[
  ['Equipment master',{category:'Vehicle',door:'V1',currentLocation:'Sasti OC',equipmentName:'Tipper'}],
  ['Equipment master',{category:'Equipment',door:'VPC-019',equipmentName:'VPC 019',group:'Excavator',currentLocation:'Sasti OC'}],
  ['Equipment master',{category:'Equipment',door:'LDM-11',equipmentName:'Chassis 1234',currentLocation:'Sasti OC'}],
  ['Users & employees',{login:'alice',employee:'Alice',employeeId:'CM-1',userRoles:'MIS User',status:'active',site:'Sasti OC'}],
  ['Shift Master',{site:'Sasti OC',shiftName:'Shift A',shiftCode:'I',startTime:'05:00:00',endTime:'13:00:00'}],
 ];
 const ids={};for(const [name,data] of masters){const {rows}=await db.query('INSERT INTO master_records(master_name,record_data) VALUES($1,$2) RETURNING id',[name,JSON.stringify(data)]);ids[data.door||data.login||data.shiftName]=String(rows[0].id);}
 const query=(sql,args)=>sql.includes('pg_advisory_xact_lock')?Promise.resolve({rows:[]}):!args&&sql.includes(';')?db.exec(sql):db.query(sql,args);
 const pool={query,connect:async()=>({query,release(){}})};
 const app=express();app.use(express.json({limit:'5mb'}));
 const requireSession=(req,res,next)=>{if(!req.headers.authorization)return res.status(401).json({error:'Sign in'});req.session={login:req.headers.authorization,role:'super',permissions:{adminLevel:'Admin'}};next()};
 registerLogBooks(app,{pool,requireSession,requireAdministrator:(req,res,next)=>next(),pulseMasterSync:{status:()=>({connected:false}),readBreakdownRequests:async()=>[]}});
 app.use((error,req,res,next)=>res.status(500).json({error:error.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.on('listening',resolve));t.after(()=>{server.closeAllConnections();server.close()});
 const base=`http://127.0.0.1:${server.address().port}`;
 const call=async(route,method='GET',body)=>{const r=await fetch(base+route,{method,headers:{Authorization:'alice','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()}};
 const created=await call('/api/vlb-batches','POST',{site:'Sasti OC',date:'2026-11-20',shift:'S1',requestKey:randomUUID()});
 assert.equal(created.status,201,JSON.stringify(created.data));
 const batch='/api/vlb-batches/'+created.data.id;
 const card=await call('/api/log-books/vehicle','POST',{bookDate:'2026-11-20',location:'Sasti OC',assetId:ids.V1,employeeId:ids.alice,shiftId:ids['Shift A'],shiftHours:8,cardShift:'I',openingKmr:1000,closingKmr:1050,openingHmr:100,closingHmr:106,timeMode:'without',trips:[{equipmentName:'VPC 019',tripCount:3}],requestKey:randomUUID()});
 assert.equal(card.status,201,JSON.stringify(card.data));
 assert.equal((await call(batch+'/lock-vlb','POST',{})).data.stage,'lmv_open');
 assert.equal((await call(batch+'/lock-lmv','POST',{})).data.stage,'dlb_open');

 // LDM-11 has no card, nothing in Pulse-1 and no answer: Lock DLB is refused, and so is Close (which locks DLB itself).
 let view=await call(batch);
 assert.equal(view.data.fleetCoverage.stop.dlb,true);
 assert.equal(view.data.canLockDlb,false);
 assert.match(view.data.dlbLockBlockers.join(' '),/Every DLB machine needs an answer: 0\/1 answered; no answer yet: LDM-11\. Add its Drill Log Book card/);
 const dlbRefusal=/Every DLB machine needs an answer: 0\/1 answered; no answer yet: LDM-11\./;
 let lock=await call(batch+'/lock-dlb','POST',{});
 assert.equal(lock.status,409);assert.match(lock.data.error,dlbRefusal);
 const close=await call(batch+'/close','POST',{});
 assert.equal(close.status,409);assert.match(close.data.error,dlbRefusal);

 // An answer by hand answers the drill (no DLB card needed); Lock DLB goes through and Close no longer names DLB.
 const answer=await call(batch+'/machines/'+ids['LDM-11']+'/answer','PUT',{book:'dlb',status:'no_work',reason:'No blasting this shift'});
 assert.equal(answer.status,200,JSON.stringify(answer.data));
 view=await call(batch);
 assert.equal(view.data.canLockDlb,true);
 lock=await call(batch+'/lock-dlb','POST',{});
 assert.equal(lock.status,200,JSON.stringify(lock.data));assert.equal(lock.data.stage,'elb_open');
 view=await call(batch);
 assert.doesNotMatch(view.data.closeBlockers.join(' '),/DLB/);
 assert.match(view.data.closeBlockers.join(' '),/VPC-019/,'Close still waits for the loading machine ELB');
});

test('the close check and the page ask for DLB, and the route gates the Lock DLB button',()=>{
 const stages=readFileSync(new URL('../server/rules/vlb-batch-stages.mjs',import.meta.url),'utf8');
 assert.ok(stages.includes("coverageBlockers(coverage,['vlb','elb','lmv','dlb'],stop)"));
 assert.ok(stages.includes("dlbLockBlockers:stage==='dlb_open'?coverageBlockers(coverage,['dlb'],stop):[]"));
 const routes=readFileSync(new URL('../server/routes/vlb-batches.mjs',import.meta.url),'utf8');
 assert.ok(routes.includes('!stageInfo.dlbLockBlockers?.length'));
});
