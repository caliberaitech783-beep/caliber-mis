// Owner, 7 and 8 Dec 2026 ("MIS Discussion Points & Solutions", Hard Rule to Be Implemented): MIS may be at most
// 10 days (30 shifts) ahead of HR. A batch of day 11 opens only when Site HR has approved day 1, or Mohit Chadda /
// Manish Chadda let the day pass with an OTP.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import express from 'express';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {LOG_BOOK_SCHEMA,registerLogBooks} from '../server/routes/log-book.mjs';
import {HR_GATE_DAYS,HR_GATE_FROM,LOCK_GATE_DAYS,LOCK_GATE_FROM,hrGateFrom,lockGateFrom,hrGateLastDate,lockGateLastDate,hrGateWaiting,lockGateWaiting,hrGateMessage,hrGateOtpText} from '../shared/batch-hr-gate.mjs';
import {APPROVAL_UNTIL_DEFAULT,approvalUntil,siteKey} from '../shared/attendance-approval.mjs';
import {CORRECTION_OTP_LOGINS} from '../shared/roster-correction.mjs';

process.env.BATCH_COVERAGE_STOP_FROM='off';
process.env.VLB_BATCH_ORDER_FROM='off';
process.env.VLB_MULTI_DAY_BATCHES_UNTIL='off';
process.env.SHIFT_CARD_ORDER_FROM='off';

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');

test('the rule: 10 days, from 1 December, rolling by days',()=>{
 assert.equal(HR_GATE_DAYS,10);assert.equal(HR_GATE_FROM,'2026-12-01');
 assert.equal(hrGateFrom({}),'2026-12-01');assert.equal(hrGateFrom({BATCH_HR_GATE_FROM:'2026-12-15'}),'2026-12-15');assert.equal(hrGateFrom({BATCH_HR_GATE_FROM:'off'}),null);
 assert.equal(hrGateLastDate('2026-12-11'),'2026-12-01');assert.equal(hrGateLastDate('2026-12-12'),'2026-12-02');
 const batchDates=['2026-11-30','2026-12-01','2026-12-02','2026-12-03'],env={};
 // days 1 to 10 of the month are free
 assert.deepEqual(hrGateWaiting({date:'2026-12-10',batchDates,env}),[]);
 // day 11 needs day 1, day 12 needs days 1 and 2; November is never waited for
 assert.deepEqual(hrGateWaiting({date:'2026-12-11',batchDates,env}),['2026-12-01']);
 assert.deepEqual(hrGateWaiting({date:'2026-12-12',batchDates,env}),['2026-12-01','2026-12-02']);
 // approved by Site HR, or let pass by the OTP: no longer waited for
 assert.deepEqual(hrGateWaiting({date:'2026-12-12',batchDates,closedDates:['2026-12-01'],env}),['2026-12-02']);
 assert.deepEqual(hrGateWaiting({date:'2026-12-12',batchDates,closedDates:['2026-12-01'],passedDates:['2026-12-02'],env}),[]);
 // a date with no batch has nothing for HR to verify
 assert.deepEqual(hrGateWaiting({date:'2026-12-15',batchDates:['2026-12-01'],closedDates:['2026-12-01'],env}),[]);
 // a date that cannot reach attendance approval is not waited for
 assert.deepEqual(hrGateWaiting({date:'2027-01-20',batchDates:['2026-12-31','2027-01-05'],until:'2026-12-31',env:{BATCH_LOCK_GATE_FROM:'off'}}),['2026-12-31']);
 // switched off
 assert.deepEqual(hrGateWaiting({date:'2026-12-12',batchDates,env:{BATCH_HR_GATE_FROM:'off'}}),[]);
 const message=hrGateMessage({site:'Sasti OC',date:'2026-12-12',waiting:['2026-12-01','2026-12-02']});
 assert.match(message,/HR has not verified Sasti OC for 01-12-2026, 02-12-2026/);assert.match(message,/up to 02-12-2026/);assert.match(message,/Mohit Chadda \/ Manish Chadda/);
 assert.match(hrGateOtpText({site:'Sasti OC',date:'2026-12-12',waiting:['2026-12-01'],requestedBy:'Alice',reason:'Site HR on leave',otp:'123456'}),/OTP: 123456/);
});

test('December goes through attendance approval',()=>{
 assert.equal(APPROVAL_UNTIL_DEFAULT,'2026-12-31');assert.equal(approvalUntil({}),'2026-12-31');
 assert.equal(approvalUntil({ATTENDANCE_APPROVAL_UNTIL:'2027-01-31'}),'2027-01-31');
});

async function site(t){
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB);'+LOG_BOOK_SCHEMA);
 await db.exec("CREATE TABLE mis_attendance_days(site_key TEXT NOT NULL,book_date DATE NOT NULL,site TEXT NOT NULL,level SMALLINT NOT NULL DEFAULT 1,status TEXT NOT NULL DEFAULT 'pending',PRIMARY KEY(site_key,book_date));");
 const masters=[
  ['Equipment master',{category:'Vehicle',door:'V1',currentLocation:'Sasti OC',equipmentName:'Tipper'}],
  ['Users & employees',{login:'alice',employee:'Alice',employeeId:'CM-1',userRoles:'MIS User',status:'active',site:'Sasti OC'}],
  ['Shift Master',{site:'Sasti OC',shiftName:'Shift A',shiftCode:'I',startTime:'05:00:00',endTime:'13:00:00'}],
 ];
 for(const [name,data] of masters)await db.query('INSERT INTO master_records(master_name,record_data) VALUES($1,$2)',[name,JSON.stringify(data)]);
 const query=(sql,args)=>sql.includes('pg_advisory_xact_lock')?Promise.resolve({rows:[]}):!args&&sql.includes(';')?db.exec(sql):db.query(sql,args);
 const pool={query,connect:async()=>({query,release(){}})};
 const sent=[];
 const deliver=async request=>{sent.push(request);return {sentTo:['mohitchadda'],channels:['telegram'],failures:[]};};
 const app=express();app.use(express.json({limit:'5mb'}));
 const requireSession=(req,res,next)=>{if(!req.headers.authorization)return res.status(401).json({error:'Sign in'});req.session={login:req.headers.authorization,name:'Alice',role:'super',permissions:{adminLevel:'Admin'}};next()};
 registerLogBooks(app,{pool,requireSession,requireAdministrator:(req,res,next)=>next(),pulseMasterSync:{status:()=>({connected:false}),readBreakdownRequests:async()=>[]},approvalOtp:{deliver}});
 app.use((error,req,res,next)=>res.status(error.status||500).json({error:error.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.on('listening',resolve));t.after(()=>{server.closeAllConnections();server.close()});
 const base=`http://127.0.0.1:${server.address().port}`;
 const call=async(route,method='GET',body,auth='alice')=>{const r=await fetch(base+route,{method,headers:{Authorization:auth,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()}};
 const make=(date,shift='S1')=>call('/api/vlb-batches','POST',{site:'Sasti OC',date,shift,requestKey:randomUUID()});
 const closed=async date=>{const made=await make(date);assert.equal(made.status,201,JSON.stringify(made.data));await db.query('UPDATE mis_vlb_batches SET closed_at=NOW() WHERE id=$1',[made.data.id]);};
 return {db,call,make,closed,sent};
}

test('through the batch routes: day 11 waits for day 1, Site HR or the OTP lets it open',async t=>{
 const {db,call,make,closed,sent}=await site(t);
 await closed('2026-12-01');await closed('2026-12-02');
 // day 10 opens freely
 await closed('2026-12-10');
 // day 11 waits for day 1
 const preview=await call('/api/vlb-batches/preview?'+new URLSearchParams({site:'Sasti OC',date:'2026-12-11',shift:'S1'}));
 assert.equal(preview.status,200,JSON.stringify(preview.data));assert.deepEqual(preview.data.hrGate.waiting,['2026-12-01']);
 let refused=await make('2026-12-11');
 assert.equal(refused.status,423);assert.match(refused.data.error,/HR has not verified .* for 01-12-2026/);
 // Site HR approves day 1 (level 2 = frozen): day 11 opens
 await db.query("INSERT INTO mis_attendance_days(site_key,book_date,site,level,status) VALUES($1,'2026-12-01','Sasti OC',1,'pending')",[siteKey('Sasti OC')]);
 refused=await make('2026-12-11');assert.equal(refused.status,423,'a day still at Site HR does not count');
 await db.query("UPDATE mis_attendance_days SET level=2,status='approved'");
 await closed('2026-12-11');
 // day 12 waits for day 2; the OTP of Mohit / Manish Chadda lets it pass
 refused=await make('2026-12-12');assert.equal(refused.status,423);assert.match(refused.data.error,/02-12-2026/);
 const short=await call('/api/vlb-batches/hr-gate/otp','POST',{site:'Sasti OC',date:'2026-12-12',shift:'S1',reason:'late'});
 assert.equal(short.status,400);assert.equal(sent.length,0);
 const asked=await call('/api/vlb-batches/hr-gate/otp','POST',{site:'Sasti OC',date:'2026-12-12',shift:'S1',reason:'Site HR is on leave this week'});
 assert.equal(asked.status,200,JSON.stringify(asked.data));assert.deepEqual(asked.data.dates,['2026-12-02']);
 assert.equal(sent.length,1);assert.deepEqual(sent[0].logins,[...CORRECTION_OTP_LOGINS]);assert.match(sent[0].message,/Not verified by Site HR \(1 day\): 02-12-2026/);
 assert.equal(JSON.stringify(asked.data).includes(sent[0].otp),false,'the OTP is not in the answer');
 const wrong=await call('/api/vlb-batches/hr-gate/otp/verify','POST',{id:asked.data.id,otp:sent[0].otp==='000000'?'111111':'000000'});
 assert.equal(wrong.status,400);assert.match(wrong.data.error,/Wrong OTP/);
 refused=await make('2026-12-12');assert.equal(refused.status,423,'a wrong OTP lets nothing pass');
 const right=await call('/api/vlb-batches/hr-gate/otp/verify','POST',{id:asked.data.id,otp:sent[0].otp});
 assert.equal(right.status,200,JSON.stringify(right.data));assert.deepEqual(right.data.dates,['2026-12-02']);
 const again=await call('/api/vlb-batches/hr-gate/otp/verify','POST',{id:asked.data.id,otp:sent[0].otp});assert.equal(again.status,400);
 await closed('2026-12-12');
 const passes=(await db.query('SELECT book_date::text AS date,passed_by,reason FROM mis_batch_hr_gate_passes')).rows;
 assert.deepEqual(passes.map(p=>[p.date,p.passed_by]),[['2026-12-02','alice']]);
 // the pass is for that day only: day 13 has no batch on day 3, so nothing waits; nothing is waited for with no OTP to ask
 const none=await call('/api/vlb-batches/hr-gate/otp','POST',{site:'Sasti OC',date:'2026-12-13',shift:'S1',reason:'Site HR is on leave this week'});
 assert.equal(none.status,409);
});

test('the screen',()=>{
 const screen=read('src/vlb-create-batch.jsx');
 assert.match(screen,/<BatchHrGate key=\{selection\.site\+'\|'\+selection\.date\} gate=\{preview\?\.hrGate\}/);
 assert.match(screen,/Boolean\(preview\?\.hrGate\)\|\|/,'Create Batch is off while the batch waits for HR');
 const box=read('src/batch-hr-gate.jsx');
 assert.match(box,/Send OTP to Mohit \/ Manish Chadda/);assert.match(box,/Let these days pass/);
});

// Owner, 12 Dec 2026: every day is locked within 2 days ("1 tarik ka lock 3 ko hona hi chhiye ... tabhi 4 tarik ka shift
// ban payega"), the lock is the Directors', from 18 December 2026.
const ON={BATCH_LOCK_GATE_FROM:'on'};
test('the locked rule: from 18 December a batch waits for the Directors lock of every date up to 3 days before it',()=>{
 assert.equal(LOCK_GATE_DAYS,3);assert.equal(LOCK_GATE_FROM,'2026-12-18');
 assert.equal(lockGateFrom({}),null);assert.equal(lockGateFrom(ON),'2026-12-18');assert.equal(lockGateFrom({BATCH_LOCK_GATE_FROM:'2026-12-25'}),'2026-12-25');
 assert.equal(lockGateFrom({BATCH_LOCK_GATE_FROM:'off'}),null);assert.equal(lockGateFrom({BATCH_HR_GATE_FROM:'off'}),null);
 assert.equal(lockGateLastDate('2026-12-21'),'2026-12-18');
 // batches of 18, 19 and 20 Dec wait for no lock; 21 needs 18, 22 needs 18 and 19
 for(const date of ['2026-12-18','2026-12-19','2026-12-20'])assert.deepEqual(lockGateWaiting({date,env:ON}),[]);
 assert.deepEqual(lockGateWaiting({date:'2026-12-21',env:ON}),['2026-12-18']);
 assert.deepEqual(lockGateWaiting({date:'2026-12-22',env:ON}),['2026-12-18','2026-12-19']);
 // locked by the Directors, or let pass by the OTP: no longer waited for; a date with no batch is waited for too
 assert.deepEqual(lockGateWaiting({date:'2026-12-22',lockedDates:['2026-12-18'],env:ON}),['2026-12-19']);
 assert.deepEqual(lockGateWaiting({date:'2026-12-22',lockedDates:['2026-12-18'],passedDates:['2026-12-19'],env:ON}),[]);
 // a date after the approval window cannot be locked and is not waited for
 assert.deepEqual(lockGateWaiting({date:'2027-01-05',lockedDates:[],until:'2026-12-19',env:ON}),['2026-12-18','2026-12-19']);
 // the 10-day rule keeps the dates before 18 Dec only
 const batchDates=['2026-12-16','2026-12-17','2026-12-18','2026-12-19'];
 assert.deepEqual(hrGateWaiting({date:'2026-12-30',batchDates,env:ON}),['2026-12-16','2026-12-17']);
 assert.deepEqual(hrGateWaiting({date:'2026-12-30',batchDates,env:{BATCH_LOCK_GATE_FROM:'off'}}),batchDates);
 const message=hrGateMessage({site:'Sasti OC',date:'2026-12-30',waiting:['2026-12-17','2026-12-18'],notLocked:['2026-12-18']});
 assert.match(message,/HR has not verified Sasti OC for 17-12-2026\./);assert.match(message,/Sasti OC is not locked for 18-12-2026\./);
 assert.match(message,/up to 27-12-2026 is locked by the Directors/);assert.match(message,/No work at site/);assert.match(message,/Mohit Chadda \/ Manish Chadda let them pass/);
 const otp=hrGateOtpText({site:'Sasti OC',date:'2026-12-30',waiting:['2026-12-17','2026-12-18'],notLocked:['2026-12-18'],requestedBy:'Alice',reason:'Director travelling',otp:'123456'});
 assert.match(otp,/Not verified by Site HR \(1 day\): 17-12-2026/);assert.match(otp,/Not locked by the Directors \(1 day\): 18-12-2026/);
});

test('through the batch routes: the batch of 21 Dec waits until the Directors lock 18 Dec; Site HR approval is not enough',async t=>{
 process.env.BATCH_LOCK_GATE_FROM='on';t.after(()=>{delete process.env.BATCH_LOCK_GATE_FROM;});
 const {db,call,make,closed,sent}=await site(t);
 const key=siteKey('Sasti OC');
 await closed('2026-12-18');await closed('2026-12-19');await closed('2026-12-20');
 let refused=await make('2026-12-21');
 assert.equal(refused.status,423);assert.match(refused.data.error,/is not locked for 18-12-2026\./);
 const preview=await call('/api/vlb-batches/preview?'+new URLSearchParams({site:'Sasti OC',date:'2026-12-21',shift:'S1'}));
 assert.deepEqual(preview.data.hrGate.waiting,['2026-12-18']);assert.deepEqual(preview.data.hrGate.notLocked,['2026-12-18']);
 // approved by Site HR, Office HR and RHR (levels 2 to 4): frozen, still not locked
 await db.query("INSERT INTO mis_attendance_days(site_key,book_date,site,level,status) VALUES($1,'2026-12-18','Sasti OC',2,'waiting')",[key]);
 for(const level of [2,3,4]){await db.query('UPDATE mis_attendance_days SET level=$1',[level]);refused=await make('2026-12-21');assert.equal(refused.status,423,'level '+level+' is not the lock');}
 // the Directors approve: locked (level 5), the batch opens
 await db.query("UPDATE mis_attendance_days SET level=5,status='locked'");
 await closed('2026-12-21');
 // 23 Dec: 19 Dec has a batch and is not locked, 20 Dec too; a second shift of 21 Dec waits for nothing new
 refused=await make('2026-12-23');assert.equal(refused.status,423);assert.match(refused.data.error,/19-12-2026, 20-12-2026/);
 // a date with no batch is waited for as well: 22 Dec has none, so 25 Dec names it
 await db.query("INSERT INTO mis_attendance_days(site_key,book_date,site,level,status) VALUES($1,'2026-12-19','Sasti OC',5,'locked'),($1,'2026-12-20','Sasti OC',5,'locked'),($1,'2026-12-21','Sasti OC',5,'locked')",[key]);
 refused=await make('2026-12-25');assert.equal(refused.status,423);assert.match(refused.data.error,/is not locked for 22-12-2026\./);
 // "No work at site" marked and locked by the Directors is the answer of such a date
 await db.query("INSERT INTO mis_attendance_days(site_key,book_date,site,level,status) VALUES($1,'2026-12-22','Sasti OC',5,'locked')",[key]);
 await closed('2026-12-25');
 // the OTP of Mohit / Manish Chadda lets a day that is not locked pass
 refused=await make('2026-12-26');assert.equal(refused.status,423);assert.match(refused.data.error,/23-12-2026/);
 const asked=await call('/api/vlb-batches/hr-gate/otp','POST',{site:'Sasti OC',date:'2026-12-26',shift:'S1',reason:'Director is travelling this week'});
 assert.equal(asked.status,200,JSON.stringify(asked.data));assert.deepEqual(asked.data.dates,['2026-12-23']);
 assert.match(sent[0].message,/Not locked by the Directors \(1 day\): 23-12-2026/);
 const right=await call('/api/vlb-batches/hr-gate/otp/verify','POST',{id:asked.data.id,otp:sent[0].otp});assert.equal(right.status,200,JSON.stringify(right.data));
 await closed('2026-12-26');
});
