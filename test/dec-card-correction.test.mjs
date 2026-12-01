// Owner, 1 Dec 2026 (R7): MIS corrects one card of a closed batch from its source paper; the batch stays closed.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {applyCardCorrection,newCardProblems,registerCardCorrection} from '../server/routes/vlb-card-correction.mjs';

const trip=(loadingTime,unloadingTime)=>({equipmentName:'EX1',loadingTime,unloadingTime,tripCount:1});
// 30 Nov Shift B, VLB_S/30TH-NOV26/S2/008: trip 10 loaded at 20:37 with no unloading captured.
const card=()=>({bookDate:'2026-11-30',location:'Sasti OC',cardShift:'II',masterShiftStart:'13:00',shiftHours:8,timeMode:'with',assetId:118,door:'V118',
 openingHmr:100,closingHmr:107,openingKmr:1000,closingKmr:1040,totalWorkingHmr:7,totalRunningKmr:40,trips:[trip('20:00','20:20'),trip('20:37','')]});

test('a missed unloading is corrected on its own row; minutes and gaps follow',()=>{
 const {next,done}=applyCardCorrection(card(),[{field:'trips.1.unloadingTime',value:'20:52'}]);
 assert.equal(next.trips[1].unloadingTime,'20:52');assert.equal(next.trips[1].durationMinutes,15);assert.equal(next.trips[1].gapMinutes,17);
 assert.deepEqual(done,[{field:'trips.1.unloadingTime',before:'',after:'20:52'}]);
 assert.equal(next.trips[0].unloadingTime,'20:20','other rows stay as they were');
});

test('only times and meters, no guessed or empty rows; a meter change recomputes the hours',()=>{
 assert.throws(()=>applyCardCorrection(card(),[{field:'employeeId',value:'9'}]),/cannot be corrected here/);
 assert.throws(()=>applyCardCorrection(card(),[{field:'trips.1.unloadingTime',value:'8:5'}]),/HH:MM/);
 assert.throws(()=>applyCardCorrection(card(),[{field:'trips.1.loadingTime',value:''}]),/no time at all/);
 assert.throws(()=>applyCardCorrection(card(),[{field:'trips.7.loadingTime',value:'20:00'}]),/not on this card/);
 const {next}=applyCardCorrection(card(),[{field:'closingHmr',value:108}]);
 assert.equal(next.totalWorkingHmr,8);assert.equal(next.idleHours,0);
});

test('a correction may not add a new problem to the card',()=>{
 const before=card(),{next}=applyCardCorrection(before,[{field:'trips.1.unloadingTime',value:'20:30'}]);
 assert.match(newCardProblems(before,next).join(' '),/unloading 20:30 comes before loading 20:37/);
 const meter=applyCardCorrection(before,[{field:'closingHmr',value:90}]).next;
 assert.match(newCardProblems(before,meter).join(' '),/Closing HMR 90 is below opening HMR 100/);
});

async function harness(t,{mis=true}={}){
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB);
  CREATE TABLE mis_log_books(id BIGSERIAL PRIMARY KEY,book_no TEXT,book_type TEXT,book_date DATE,site TEXT,asset_id BIGINT,data JSONB,revision INTEGER NOT NULL DEFAULT 1,created_at TIMESTAMPTZ DEFAULT NOW(),updated_at TIMESTAMPTZ DEFAULT NOW(),deleted_at TIMESTAMPTZ);
  CREATE TABLE mis_vlb_batch_entries(batch_id UUID,logbook_id BIGINT PRIMARY KEY,snapshot JSONB);
  CREATE TABLE mis_vlb_batch_audit(id BIGSERIAL PRIMARY KEY,batch_id UUID,actor TEXT,action TEXT,detail JSONB,created_at TIMESTAMPTZ DEFAULT NOW());`);
 await db.query("INSERT INTO master_records(master_name,record_data) VALUES('Users & employees',$1)",[JSON.stringify({login:'mis.user',roles:mis?['MIS User']:[],assignedRole:mis?'MIS User':''})]);
 const id=(await db.query("INSERT INTO mis_log_books(book_no,book_type,book_date,site,asset_id,data) VALUES('VLB_S/30TH-NOV26/S2/008','vehicle','2026-11-30','Sasti OC',118,$1) RETURNING id",[JSON.stringify(card())])).rows[0].id;
 const batch=randomUUID();await db.query('INSERT INTO mis_vlb_batch_entries VALUES($1,$2,$3)',[batch,id,JSON.stringify({})]);
 const query=(q,a)=>!a&&q.includes(';')?db.exec(q):db.query(q,a);const pool={query,connect:async()=>({query,release(){}})};
 const app=express();app.use(express.json());
 registerCardCorrection(app,{pool,protect:[(req,res,next)=>{req.session={login:'mis.user'};req.logBookScope={sites:null};next();}]});
 app.use((e,q,s,n)=>s.status(e.status||500).json({error:e.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>server.close());
 const call=async body=>{const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/log-books/card-corrections',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});return {status:r.status,data:await r.json()};};
 return {db,id:String(id),batch,call};
}
const request=(id,extra={})=>({logbookId:id,revision:1,changes:[{field:'trips.1.unloadingTime',value:'20:52'}],reason:'Unloading 20:52 is on the B paper',evidence:'Original Shift B paper',requestKey:randomUUID(),...extra});

test('MIS corrects one card: revision checked, history and audit kept, a retry changes nothing',async t=>{
 const {db,id,call}=await harness(t);
 const body=request(id);
 const saved=await call(body);
 assert.equal(saved.status,200,JSON.stringify(saved.data));assert.equal(saved.data.revision,2);
 const history=saved.data.data.correctionHistory;assert.equal(history.length,1);assert.equal(history[0].by,'mis.user');assert.equal(history[0].evidence,'Original Shift B paper');
 assert.deepEqual(history[0].changes,[{field:'trips.1.unloadingTime',before:'',after:'20:52'}]);
 const repeat=await call(body);assert.equal(repeat.status,200);assert.equal(repeat.data.repeated,true);assert.equal(repeat.data.revision,2);
 assert.equal((await call(request(id))).status,409,'a stale revision is refused');
 const audit=(await db.query('SELECT action,detail FROM mis_vlb_batch_audit')).rows;assert.equal(audit.length,1);assert.equal(audit[0].action,'card_corrected');
 assert.equal((await db.query('SELECT snapshot FROM mis_vlb_batch_entries')).rows[0].snapshot.revision,2);
});

test('only MIS, with a reason and the source named',async t=>{
 const outsider=await harness(t,{mis:false});
 assert.equal((await outsider.call(request(outsider.id))).status,403);
 const {id,call}=await harness(t);
 assert.equal((await call(request(id,{reason:'fix'}))).status,400);
 assert.equal((await call(request(id,{evidence:''}))).status,400);
 assert.equal((await call(request('999999'))).status,404);
});
