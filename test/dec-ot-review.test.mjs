// Owner, 1 Dec 2026 (R6): Check and resolve for OT REVIEW rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {registerOtReview,parseDutyKey,linkedCardProblems} from '../server/routes/ot-review.mjs';
import {otPayStatus,otDutyUnits,otUnitsLine} from '../src/ot-duty-units.mjs';

const trip=(loadingTime,unloadingTime)=>({equipmentName:'EX1',loadingTime,unloadingTime,tripCount:1});
const vlb=(bookDate,cardShift,start,trips,extra={})=>({bookDate,cardShift,masterShiftStart:start,shiftHours:8,timeMode:'with',assetId:'118',door:'V118',employeeId:'501',caliberId:'CMLL20856',employeeName:'PRAMOD',location:'Jayant OC',trips,...extra});
const dutyKey=(date,shift)=>JSON.stringify(['person:20856','jayant ob',date,shift]);

async function harness(t,{mis=true}={}){
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB);
  CREATE TABLE mis_log_books(id BIGSERIAL PRIMARY KEY,book_no TEXT,book_type TEXT,book_date DATE,site TEXT,asset_id BIGINT,data JSONB,revision INTEGER NOT NULL DEFAULT 1,deleted_at TIMESTAMPTZ);`);
 await db.query("INSERT INTO master_records(master_name,record_data) VALUES('Users & employees',$1)",[JSON.stringify({login:'mis.user',roles:mis?['MIS User']:[],assignedRole:mis?'MIS User':''})]);
 const add=async(book,type,data,asset=118)=>(await db.query('INSERT INTO mis_log_books(book_no,book_type,book_date,site,asset_id,data) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',[book,type,data.bookDate,'Jayant OC',asset,JSON.stringify(data)])).rows[0].id;
 const query=(q,a)=>!a&&q.includes(';')?db.exec(q):db.query(q,a);const pool={query,connect:async()=>({query,release(){}})};
 const app=express();app.use(express.json());
 registerOtReview(app,{pool,protect:[(req,res,next)=>{req.session={login:'mis.user'};req.logBookScope={sites:null};next();}]});
 app.use((e,q,s,n)=>s.status(e.status||500).json({error:e.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>server.close());
 const call=async(path,body)=>{const r=await fetch('http://127.0.0.1:'+server.address().port+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()};};
 return {db,add,call};
}

test('a duty key is the OT report row id',()=>{
 assert.deepEqual(parseDutyKey(dutyKey('2026-12-02','S3')),{employeeKey:'person:20856',siteKey:'jayant ob',date:'2026-12-02',shift:'S3'});
 assert.throws(()=>parseDutyKey('nonsense'),/cannot be checked/);
});

test('genuinely separate A and C duties: the checks pass and MIS records a resolution; a changed card needs a new check',async t=>{
 const {db,add,call}=await harness(t);
 const a=await add('VLB/A','vehicle',vlb('2026-12-02','I','05:00',[trip('06:00','06:20')],{aFormNo:'11'}));
 await add('VLB/C','vehicle',vlb('2026-12-02','III','21:00',[trip('22:00','22:20')],{aFormNo:'12'}));
 const check=await call('/api/reports/ot-review/check',{dutyKey:dutyKey('2026-12-02','S3'),books:['VLB/A; VLB/C']});
 assert.equal(check.status,200,JSON.stringify(check.data));
 assert.deepEqual(check.data.cards.map(c=>[c.bookNo,c.shift,c.firstTime,c.lastTime]),[['VLB/A','Shift A','06:00','06:20'],['VLB/C','Shift C','22:00','22:20']]);
 assert.deepEqual(check.data.problems,[]);assert.equal(check.data.resolvable,true);
 const revisions=Object.fromEntries(check.data.cards.map(c=>[c.id,c.revision]));
 const body={dutyKey:dutyKey('2026-12-02','S3'),books:['VLB/A','VLB/C'],revisions,reason:'Both papers checked: A ended 13:00, C started 21:00',evidence:'Original A and C papers'};
 assert.equal((await call('/api/reports/ot-review/resolve',{...body,reason:'ok'})).status,400,'a reason is required');
 const saved=await call('/api/reports/ot-review/resolve',body);
 assert.equal(saved.status,200,JSON.stringify(saved.data));assert.equal(saved.data.by,'mis.user');assert.equal(saved.data.outcome,'separate-duties-verified');
 let list=(await call('/api/reports/ot-review/resolutions?from=2026-12-01&to=2026-12-03')).data.resolutions;
 assert.deepEqual(list.map(r=>[r.dutyKey,r.valid]),[[body.dutyKey,true]]);
 await db.query('UPDATE mis_log_books SET revision=revision+1 WHERE id=$1',[a]);
 list=(await call('/api/reports/ot-review/resolutions?from=2026-12-01&to=2026-12-03')).data.resolutions;
 assert.equal(list[0].valid,false,'a card changed after the resolution: the row is REVIEW again');
 assert.equal((await call('/api/reports/ot-review/resolve',body)).status,409,'resolving with the old revisions is refused');
});

test('an overlap or the same paper twice cannot be marked valid',async t=>{
 const {add,call}=await harness(t);
 await add('VLB/B','vehicle',vlb('2026-12-02','II','13:00',[trip('14:00','14:30')],{aFormNo:'21'}));
 await add('LMV/D','lmv',{...vlb('2026-12-02','Day','08:00',[trip('14:10','14:20')],{aFormNo:'22'}),shiftHours:12},700);
 const check=await call('/api/reports/ot-review/check',{dutyKey:dutyKey('2026-12-02','S2'),books:['VLB/B','LMV/D']});
 assert.equal(check.data.problems.length>0,true);assert.match(check.data.problems.join(' '),/the same driver \/ operator cannot be on two jobs at once/);
 const revisions=Object.fromEntries(check.data.cards.map(c=>[c.id,c.revision]));
 const refused=await call('/api/reports/ot-review/resolve',{dutyKey:dutyKey('2026-12-02','S2'),books:['VLB/B','LMV/D'],revisions,reason:'Looks fine to me, separate',evidence:'roster'});
 assert.equal(refused.status,400);assert.match(refused.data.error,/cannot be marked valid/);
 const paper={bookDate:'2026-12-03',door:'V118',aFormNo:'31'};
 assert.match(linkedCardProblems([{book_no:'X',book_type:'vehicle',data:{...paper,timeMode:'without'}},{book_no:'Y',book_type:'vehicle',data:{...paper,timeMode:'without'}}]).join(' '),/same paper saved twice/);
});

test('a November REVIEW row opens read-only; only MIS resolves',async t=>{
 const {add,call}=await harness(t);
 await add('VLB/N1','vehicle',vlb('2026-11-30','I','05:00',[trip('06:00','06:20')],{aFormNo:'41'}));
 await add('VLB/N3','vehicle',vlb('2026-11-30','III','21:00',[trip('22:00','22:20')],{aFormNo:'42'}));
 const check=await call('/api/reports/ot-review/check',{dutyKey:dutyKey('2026-11-30','S3'),books:['VLB/N1','VLB/N3']});
 assert.equal(check.data.resolvable,false);assert.match(check.data.note,/read-only/);
 const revisions=Object.fromEntries(check.data.cards.map(c=>[c.id,c.revision]));
 assert.equal((await call('/api/reports/ot-review/resolve',{dutyKey:dutyKey('2026-11-30','S3'),books:['VLB/N1','VLB/N3'],revisions,reason:'Separate duties, checked',evidence:'papers'})).status,409);
 const outsider=await harness(t,{mis:false});
 await outsider.add('VLB/A','vehicle',vlb('2026-12-02','I','05:00',[trip('06:00','06:20')],{aFormNo:'11'}));
 await outsider.add('VLB/C','vehicle',vlb('2026-12-02','III','21:00',[trip('22:00','22:20')],{aFormNo:'12'}));
 const c=await outsider.call('/api/reports/ot-review/check',{dutyKey:dutyKey('2026-12-02','S3'),books:['VLB/A','VLB/C']});
 const r=Object.fromEntries(c.data.cards.map(x=>[x.id,x.revision]));
 assert.equal((await outsider.call('/api/reports/ot-review/resolve',{dutyKey:dutyKey('2026-12-02','S3'),books:['VLB/A','VLB/C'],revisions:r,reason:'Separate duties, checked',evidence:'papers'})).status,403);
});

test('a resolved REVIEW row stays brown, says who resolved it, and is counted apart',()=>{
 const resolved={flag:'review',reviewResolved:{by:'mis.user'}},open={flag:'review'};
 assert.match(otPayStatus(resolved),/^REVIEW resolved · separate duties verified by mis\.user · not a payroll approval$/);
 assert.match(otPayStatus(open),/not payable until resolved/);
 const units=otDutyUnits([{...resolved,date:'2026-12-02',employeeId:'CMPL1'},{...open,date:'2026-12-02',employeeId:'CMPL2'}]);
 assert.equal(units.review,2);assert.equal(units.reviewResolved,1);
 assert.match(otUnitsLine(units),/2 REVIEW \(brown, not confirmed OT; 1 checked and resolved\)/);
});
