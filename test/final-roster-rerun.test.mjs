// Re-run salary (owner, 5 Dec 2026): a locked month's roster rebuilt with today's rules, and locked again in place.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {salaryLines} from '../shared/final-roster.mjs';
import {createFinalRoster} from '../server/routes/final-roster.mjs';
import {createSalaryBank} from '../server/routes/salary-bank.mjs';
import {CORRECTION_REASONS} from '../shared/roster-correction.mjs';
import {setStaffOtPaid} from '../shared/ot-switch.mjs';
process.env.FINAL_ROSTER_PRESENT_UNTIL='off';
process.env.FINAL_ROSTER_HD_PRESENT='off';
setStaffOtPaid(true);
process.env.FINAL_ROSTER_CLOSE_ON='off';

const vlb=(date,shift,trips,code='CMPL8812')=>({caliberCode:code,employeeName:'Ramesh Yadav',date,shift,site:'Majri OC',siteKey:'majri ob',logBooks:['VLB'],logBook:'VLB',trips,hours:8});
const elb=(date,shift,hours,code='CMPL8812')=>({caliberCode:code,employeeName:'Ramesh Yadav',date,shift,site:'Majri OC',siteKey:'majri ob',logBooks:['ELB'],logBook:'ELB',trips:null,hours});
const PEOPLE=[{number:'8812',name:'Ramesh Yadav',designation:'Dumper Operator'},{number:'2602',name:'Anita Wankhede',designation:'Store keeper'},{number:'2711',name:'Santosh Kumbhare',designation:'Security'}];
const DUTIES=[vlb('2026-11-02','S1',5),vlb('2026-11-02','S2',4),elb('2026-11-03','S1',7),elb('2026-11-03','S2',0),vlb('2026-11-09','S1',4),{...vlb('2026-11-10','S1',6,'CMPL7002'),employeeName:'Visiting Driver'}];
const PRESENCE=[{caliberCode:'CMPL8812',date:'2026-11-04',flag:'training',site:'Majri OC',siteKey:'majri ob'},{caliberCode:'CMPL8812',date:'2026-11-05',flag:'od',site:'Majri OC',siteKey:'majri ob'}];
const PUNCHES=[{caliberCode:'2602',date:'2026-11-02',inTime:'09:00',outTime:'18:00'},{caliberCode:'2602',date:'2026-11-03',inTime:'09:00',outTime:'14:00'},{caliberCode:'2602',date:'2026-11-04',inTime:'09:00',outTime:''},
 {caliberCode:'2602',date:'2026-11-09',inTime:'09:00',outTime:'18:00'},{caliberCode:'2711',date:'2026-11-02',inTime:'21:00',outTime:'05:30'}];

// hooks.duringBuild: runs inside the roster build, after the holidays and single-punch decisions were read.
// guard: the pool refuses a query while one of its clients is checked out (a transaction must use its own client).
const fixture=async({guard=false,bank=false}={})=>{
 const db=new PGlite(),hooks={},held={out:0},log=[];
 await db.exec(`
  CREATE TABLE mis_attendance_days(site_key TEXT NOT NULL,book_date DATE NOT NULL,site TEXT,level SMALLINT NOT NULL DEFAULT 1,status TEXT,PRIMARY KEY(site_key,book_date));
  CREATE TABLE mis_attendance_masters(id BIGSERIAL PRIMARY KEY,kind TEXT,site TEXT,caliber_code TEXT,book_kind TEXT,from_date DATE,to_date DATE,deleted_at TIMESTAMPTZ);
  INSERT INTO mis_attendance_masters(kind,site,caliber_code,book_kind,from_date,to_date) VALUES('od','Majri OC','CMPL2711','staff','2026-11-05','2026-11-06'),('od','Majri OC','CMPL8812','vehicle','2026-11-05','2026-11-05');
  INSERT INTO mis_attendance_days(site_key,book_date,site,level,status) SELECT 'majri ob',d::date,'Majri OC',5,'locked' FROM generate_series('2026-11-01'::date,'2026-11-30'::date,interval '1 day') AS d;`);
 const query=(sql,params)=>{log.push(String(sql));return run(sql,params);},run=(sql,params)=>!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);
 const pool={query:(sql,params)=>{if(guard&&held.out>0)throw new Error('The pool was asked while a client is checked out: '+String(sql).trim().slice(0,60));return query(sql,params);},
  connect:async()=>{held.out++;return {query,release(){held.out--;}};}};
 const clock={now:Date.parse('2026-12-02T06:00:00Z')},gone=new Set(),hr={login:'hr.one',name:'HR One'},otps=[];
 const salaryBank=bank?createSalaryBank({pool,now:()=>clock.now}):null;
 if(salaryBank)await salaryBank.ensure();
 const roster=createFinalRoster({pool,now:()=>clock.now,salaryApproved:async()=>'',...(salaryBank?{monthPaid:(place,db)=>salaryBank.paidFor(place,db)}:{}),
  attendanceRead:async()=>({otDuties:DUTIES,attendanceEquipment:PRESENCE}),
  readIndex:async()=>({byNumber:new Map(PEOPLE.filter(p=>!gone.has(p.number)).map(p=>[p.number,[{...p,master:'Employee master',listed:true,siteKeys:['majri ob']}]]))}),
  readPunches:async()=>({days:PUNCHES.map(p=>({...p,site:'Majri OC',source:'machine'})),machine:{asked:true,connected:true,error:''},imported:{asked:true,lines:0}}),
  hrFinal:async()=>{await hooks.duringBuild?.();return {attendance:[]};},
  hrLeaveOd:async()=>({leaves:[],ods:[],holidays:[],joinings:[]}),
  approvers:async()=>[{level:4,scope:'*',login:'director.one'}],
  deliverOtp:async({logins,otp})=>{otps.push(otp);return {sentTo:logins,channels:['telegram'],failures:[],otp};}});
 return {db,pool,roster,gone,hr,clock,hooks,otps,salaryBank,log};
};
const lockIt=async(roster,hr)=>{
 await roster.sanction({site:'Majri OC',date:'2026-11-04',number:'2602',decision:'P',reason:'Machine was down at closing time',...hr});
 for(const which of [1,2])await roster.markFinal({site:'Majri OC',month:'2026-11',roster:which,final:true,...hr});
 return roster.lock({site:'Majri OC',month:'2026-11',...hr});
};
const refused=(promise,status,pattern)=>assert.rejects(promise,error=>{assert.equal(error.status,status,error.message);if(pattern)assert.match(error.message,pattern);return true;});

test('rerunRoster: an unlocked month is null; a locked month is rebuilt with the people it was locked with',async t=>{
 const {db,roster,gone,hr}=await fixture();
 t.after(()=>db.close());
 assert.equal(await roster.rerunRoster({site:'Majri OC',month:'2026-11'}),null);
 await lockIt(roster,hr);
 gone.add('2602');
 const run=await roster.rerunRoster({site:'Majri OC',month:'2026-11'});
 assert.deepEqual([run.site,run.siteKey,run.month,run.refusal,run.changed],['Majri OC','majri ob','2026-11','',false]);
 assert.ok(run.lockedAt&&run.old.salary.length&&run.old.people.length);
 assert.ok(run.live.people.some(p=>p.number==='2602'),'a person transferred since the lock stays on the re-run roster');
 assert.deepEqual(run.salary,salaryLines(run.live));
 assert.equal(run.salary.find(l=>l.number==='2602').payableDays,run.old.salary.find(l=>l.number==='2602').payableDays,'his days are as they were locked');
});

test('rerunRoster: a correction made after the lock shows in the salary lines and changed',async t=>{
 const {db,roster,hr}=await fixture();
 t.after(()=>db.close());
 await lockIt(roster,hr);
 await db.query(`INSERT INTO mis_roster_day_corrections(id,site_key,site,book_date,employee_number,employee_name,from_mark,to_mark,reason,remark,requested_by,requested_name,requested_at,status)
  VALUES($1,'majri ob','Majri OC','2026-11-05','2602','Anita Wankhede','A','P','Machine was down','',  'hr.one','HR One',$2,'live')`,[randomUUID(),new Date().toISOString()]);
 const run=await roster.rerunRoster({site:'Majri OC',month:'2026-11'});
 const was=run.old.salary.find(l=>l.number==='2602').payableDays,now=run.salary.find(l=>l.number==='2602').payableDays;
 assert.equal(now,was+1);
 assert.equal(run.changed,true);
});

test('relockForRerun: keeps roster 1 and 2, locks again with a new snapshot and a re-run trail entry',async t=>{
 const {db,pool,roster,hr,clock}=await fixture();
 t.after(()=>db.close());
 await lockIt(roster,hr);
 const before=await roster.siteRoster({site:'Majri OC',month:'2026-11'});
 clock.now+=3_600_000;
 const run=await roster.rerunRoster({site:'Majri OC',month:'2026-11'});
 const by={login:'director.one',name:'Director One'},rerunId=randomUUID(),built={builtAt:run.builtAt,fixes:run.fixes};
 await refused(roster.relockForRerun(pool,{site:'Majri OC',month:'2026-11',live:run.live,expectLockedAt:'2020-01-01T00:00:00.000Z',...built,by,rerunId}),409,/since the preview/);
 await refused(roster.relockForRerun(pool,{site:'Majri OC',month:'2026-11',live:run.live,expectLockedAt:run.lockedAt,by,rerunId}),500,/when the roster was built/);
 const done=await roster.relockForRerun(pool,{site:'Majri OC',month:'2026-11',live:run.live,expectLockedAt:run.lockedAt,...built,by,rerunId});
 assert.ok(done.lockedAt);
 const after=await roster.siteRoster({site:'Majri OC',month:'2026-11'});
 assert.equal(after.locked,true);
 assert.deepEqual([after.state.roster1,after.state.roster2],[before.state.roster1,before.state.roster2]);
 assert.notEqual(String(after.state.lockedAt),String(before.state.lockedAt));
 const entry=after.state.trail.at(-1);
 assert.deepEqual([entry.action,entry.by,entry.name,entry.rerunId,entry.people],['re-run','director.one','Director One',rerunId,run.live.people.length]);
 assert.ok(entry.wasLockedAt);
 assert.deepEqual(after.salary,salaryLines(run.live));
 assert.deepEqual(Object.keys(after).filter(k=>!['locked','state','unlockRequest','directors'].includes(k)).sort(),Object.keys(before).filter(k=>!['locked','state','unlockRequest','directors'].includes(k)).sort(),'the snapshot keeps the shape lock writes');
});

test('waitingForRerun: empty before the lock, lists every fix made after it, and is empty again once the month is locked anew',async t=>{
 const {db,pool,roster,hr,clock}=await fixture();
 t.after(()=>db.close());
 assert.deepEqual(await roster.waitingForRerun({site:'Majri OC',month:'2026-11'}),[],'an unlocked month has nothing waiting');
 await lockIt(roster,hr);
 assert.deepEqual((await roster.siteRoster({site:'Majri OC',month:'2026-11',waiting:true})).waiting,[]);
 clock.now+=61_000;
 const at=new Date(clock.now).toISOString();
 await db.query(`INSERT INTO mis_public_holidays(holiday_date,name,scope,created_by,created_name,created_at,sanctioned_by) VALUES('2026-11-24','Local fair','Majri OC','hr.one','HR One',$1,'Mohit Chadda / Manish Chadda'),('2026-12-08','Next month','Majri OC','hr.one','HR One',$1,''),('2026-11-25','Other site','Sasti OC','hr.one','HR One',$1,'')`,[at]);
 await db.query(`CREATE TABLE mis_leave_records(id BIGSERIAL PRIMARY KEY,site_key TEXT,employee_number TEXT,employee_name TEXT,from_date DATE,to_date DATE,created_by TEXT,created_name TEXT,created_at TIMESTAMPTZ,deleted_by TEXT,deleted_name TEXT,deleted_at TIMESTAMPTZ)`);
 await db.query(`INSERT INTO mis_leave_records(site_key,employee_number,employee_name,from_date,to_date,created_by,created_name,created_at,deleted_at) VALUES('majri ob','2602','Anita Wankhede','2026-11-16','2026-11-17','hr.one','HR One',$1,$1)`,[at]);
 const waiting=await roster.waitingForRerun({site:'Majri OC',month:'2026-11'});
 assert.deepEqual(waiting.map(w=>[w.kind,w.name,w.date,w.what,w.by,w.sanctionedBy,w.takenBack]).sort(),[
  ['holiday','Local fair','2026-11-24','Holiday added','HR One','Mohit Chadda / Manish Chadda',false],
  ['leave','Anita Wankhede','2026-11-16','Leave added: 2026-11-16 to 2026-11-17','HR One','',true]]);
 // The re-run locks the month anew: the lock time moves on, so nothing waits any more.
 const run=await roster.rerunRoster({site:'Majri OC',month:'2026-11'});
 clock.now+=3_600_000;
 await roster.relockForRerun(pool,{site:'Majri OC',month:'2026-11',live:run.live,expectLockedAt:run.lockedAt,builtAt:run.builtAt,fixes:run.fixes,by:{login:'director.one',name:'Director One'},rerunId:randomUUID()});
 assert.deepEqual(await roster.waitingForRerun({site:'Majri OC',month:'2026-11'}),[]);
});

// ---- C1: a fix made while a site is being worked out is never lost ----
const BY={login:'director.one',name:'Director One'};
const absent=(roster,hr,date='2026-11-02')=>roster.correct({site:'Majri OC',date,number:'2602',to:'A',reason:CORRECTION_REASONS.A[0],remark:'Verified by the shift in-charge',...hr});
const skippedAsChanged=promise=>assert.rejects(promise,error=>{assert.equal(error.skip,true,error.message);assert.equal(error.message,'Changed since the preview. Preview again.');return true;});

test('a re-run with no fix in between locks again at the time taken before the roster was built',async t=>{
 const {db,pool,roster,hr,clock}=await fixture();
 t.after(()=>db.close());
 await lockIt(roster,hr);
 clock.now+=60_000;
 const builtAt=new Date(clock.now).toISOString();
 const run=await roster.rerunRoster({site:'Majri OC',month:'2026-11'});
 assert.equal(run.builtAt,builtAt);
 assert.equal(typeof run.fixes,'string');
 clock.now+=30_000;
 const done=await roster.relockForRerun(pool,{site:'Majri OC',month:'2026-11',live:run.live,expectLockedAt:run.lockedAt,builtAt:run.builtAt,fixes:run.fixes,by:BY,rerunId:randomUUID()});
 assert.equal(done.lockedAt,builtAt,'the lock time is the time the build started, not the time of the write');
 assert.equal(new Date((await roster.siteRoster({site:'Majri OC',month:'2026-11'})).state.lockedAt).toISOString(),builtAt);
});

test('a fix committed between the build and the relock: the site is skipped, the old lock stays and the fix still waits',async t=>{
 const {db,pool,roster,hr,clock}=await fixture();
 t.after(()=>db.close());
 const locked=await lockIt(roster,hr);
 clock.now+=60_000;
 const run=await roster.rerunRoster({site:'Majri OC',month:'2026-11'});
 const was=run.salary.find(l=>l.number==='2602').payableDays;
 clock.now+=5_000;
 await absent(roster,hr);
 clock.now+=5_000;
 await skippedAsChanged(roster.relockForRerun(pool,{site:'Majri OC',month:'2026-11',live:run.live,expectLockedAt:run.lockedAt,builtAt:run.builtAt,fixes:run.fixes,by:BY,rerunId:randomUUID()}));
 const after=await roster.siteRoster({site:'Majri OC',month:'2026-11',waiting:true});
 assert.equal(new Date(after.state.lockedAt).toISOString(),new Date(locked.lockedAt).toISOString(),'the old lock stands');
 assert.equal(after.salary.find(l=>l.number==='2602').payableDays,was,'the fix is not in pay');
 assert.deepEqual(after.waiting.map(w=>[w.kind,w.number,w.date,w.takenBack]),[['correction','2602','2026-11-02',false]],'so it is in the Waiting list');
 // The next preview takes it in.
 const next=await roster.rerunRoster({site:'Majri OC',month:'2026-11'});
 assert.equal(next.salary.find(l=>l.number==='2602').payableDays,was-1);
 clock.now+=5_000;
 await roster.relockForRerun(pool,{site:'Majri OC',month:'2026-11',live:next.live,expectLockedAt:next.lockedAt,builtAt:next.builtAt,fixes:next.fixes,by:BY,rerunId:randomUUID()});
 const done=await roster.siteRoster({site:'Majri OC',month:'2026-11',waiting:true});
 assert.deepEqual([done.salary.find(l=>l.number==='2602').payableDays,done.waiting.length],[was-1,0],'in pay, and nothing waits');
});

test('a fix stamped before the build but committed after it (a slow transaction) also skips the site',async t=>{
 const {db,pool,roster,hr,clock}=await fixture();
 t.after(()=>db.close());
 await lockIt(roster,hr);
 clock.now+=60_000;
 const run=await roster.rerunRoster({site:'Majri OC',month:'2026-11'});
 const early=new Date(clock.now-1_000).toISOString();
 await db.query(`INSERT INTO mis_roster_punch_sanctions(site_key,site,book_date,employee_number,employee_name,decision,reason,decided_by,decided_name,decided_at)
  VALUES('majri ob','Majri OC','2026-11-10','2711','Santosh Kumbhare','A','Left without a punch','hr.one','HR One',$1)`,[early]);
 await skippedAsChanged(roster.relockForRerun(pool,{site:'Majri OC',month:'2026-11',live:run.live,expectLockedAt:run.lockedAt,builtAt:run.builtAt,fixes:run.fixes,by:BY,rerunId:randomUUID()}));
});

test('Lock for salary: a holiday committed while the roster is built ends in the snapshot or in the Waiting list',async t=>{
 const {db,roster,hr,clock,hooks}=await fixture();
 t.after(()=>db.close());
 await roster.sanction({site:'Majri OC',date:'2026-11-04',number:'2602',decision:'P',reason:'Machine was down at closing time',...hr});
 for(const which of [1,2])await roster.markFinal({site:'Majri OC',month:'2026-11',roster:which,final:true,...hr});
 hooks.duringBuild=async()=>{
  hooks.duringBuild=null;
  clock.now+=5_000;
  await db.query(`INSERT INTO mis_public_holidays(holiday_date,name,scope,created_by,created_name,created_at,sanctioned_by) VALUES('2026-11-24','Local fair','Majri OC','hr.one','HR One',$1,'Mohit Chadda / Manish Chadda')`,[new Date(clock.now).toISOString()]);
  clock.now+=5_000;
 };
 await roster.lock({site:'Majri OC',month:'2026-11',...hr});
 const after=await roster.siteRoster({site:'Majri OC',month:'2026-11',waiting:true});
 const inSnapshot=(after.holidays||[]).some(h=>h.date==='2026-11-24'),waits=after.waiting.some(w=>w.kind==='holiday'&&w.date==='2026-11-24');
 assert.ok(inSnapshot||waits,'never in neither');
});

// ---- I4: a transaction that holds a client never waits on the pool for the bank-file check ----
test('I4: the bank-file check of a fix runs on the client of its transaction: single punch, Present to Absent, Absent to Present with the OTP',async t=>{
 const {db,roster,hr,otps,salaryBank}=await fixture({guard:true,bank:true});
 t.after(()=>db.close());
 await lockIt(roster,hr);
 const down=await absent(roster,hr);
 assert.equal(down.done,true);
 const asked=await roster.correct({site:'Majri OC',date:'2026-11-02',number:'2602',to:'P',reason:CORRECTION_REASONS.P[0],remark:'Verified by the shift in-charge',...hr});
 assert.equal(asked.done,false);
 const made=await roster.verifyCorrection({id:asked.correction.id,otp:otps.at(-1),login:'mohitchadda'});
 assert.ok(made);
 // The check reads the client it is given, once, and says the file.
 const seen=[],client={query:async sql=>{seen.push(String(sql));return {rows:[{file_no:'BF-0009'}]};}};
 assert.match(await salaryBank.paidFor({site:'Majri OC',month:'2026-11'},client),/BF-0009.*went to the bank/);
 assert.equal(seen.length,1);
 assert.equal(await salaryBank.paidFor({site:'Majri OC',month:'2026-11'}),'','no client given: the pool, as before');
});

// ---- I10: the Waiting list is worked out only for the one who asks for it ----
test('I10: a locked roster is read without the Waiting list unless it is asked for; the roster page asks; the lock time is passed in',async t=>{
 const {db,roster,hr,clock,log}=await fixture();
 t.after(()=>db.close());
 await lockIt(roster,hr);
 clock.now+=60_000;
 await absent(roster,hr);
 const fixRead=sql=>/FROM mis_roster_day_corrections WHERE status='live'|FROM mis_roster_punch_sanctions WHERE site_key|FROM mis_public_holidays|mis_leave_records/.test(sql);
 log.length=0;
 const plain=await roster.siteRoster({site:'Majri OC',month:'2026-11'});
 assert.equal(plain.locked,true);
 assert.equal('waiting' in plain,false,'a salary sheet read gets no Waiting list');
 assert.deepEqual(log.filter(fixRead),[],'and reads none of the four fix tables');
 log.length=0;
 const page=await roster.siteRoster({site:'Majri OC',month:'2026-11',waiting:true});
 assert.deepEqual(page.waiting.map(w=>[w.kind,w.number,w.date]),[['correction','2602','2026-11-02']]);
 assert.equal(log.filter(sql=>sql.includes('FROM mis_final_roster_months')).length,1,'the month row is read once, not again for the Waiting list');
 log.length=0;
 const same=await roster.waitingForRerun({site:'Majri OC',month:'2026-11',lockedAt:plain.state.lockedAt});
 assert.deepEqual(same,page.waiting);
 assert.equal(log.filter(sql=>sql.includes('FROM mis_final_roster_months')).length,0);
 assert.deepEqual(await roster.waitingForRerun({site:'Majri OC',month:'2026-11'}),page.waiting,'no lock time given: it is read');
 const source=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
 assert.ok(source('server/routes/final-roster.mjs').includes("roster.siteRoster({site:mine(req,req.query.site),month:month(req),waiting:true})"),'the roster page asks for it');
 assert.ok(source('server/routes/salary-rerun.mjs').includes("roster.waitingForRerun?.({site:r.site,month,lockedAt:r.lockedAt})"),'the re-run preview passes the lock time');
});

// ---- I6: the fixes that stand and wait for the re-run, counted in one read ----
test('I6: waitingCount counts the standing fixes of a locked month in one query; a fix taken back, another site and an unlocked month count nothing',async t=>{
 const {db,roster,hr,clock,log,salaryBank}=await fixture({bank:true});
 t.after(()=>db.close());
 assert.equal(await roster.waitingCount({site:'Majri OC',month:'2026-11'}),0,'not locked');
 await lockIt(roster,hr);
 assert.equal(await roster.waitingCount({site:'Majri OC',month:'2026-11'}),0);
 clock.now+=61_000;
 const at=new Date(clock.now).toISOString();
 await absent(roster,hr);
 await db.query(`INSERT INTO mis_public_holidays(holiday_date,name,scope,created_by,created_name,created_at,sanctioned_by,deleted_at) VALUES('2026-11-24','Local fair','Majri OC','hr.one','HR One',$1,'',NULL),('2026-11-26','All sites','*','hr.one','HR One',$1,'',NULL),
  ('2026-11-27','Taken back','Majri OC','hr.one','HR One',$1,'',$1),('2026-11-25','Other site','Sasti OC','hr.one','HR One',$1,'',NULL),('2026-12-08','Next month','Majri OC','hr.one','HR One',$1,'',NULL)`,[at]);
 assert.equal(await roster.waitingCount({site:'Majri OC',month:'2026-11'}),3,'the correction, the site holiday and the all-sites holiday');
 const page=await roster.siteRoster({site:'Majri OC',month:'2026-11',waiting:true});
 assert.equal(page.waiting.filter(w=>!w.takenBack).length,3,'the same fixes the Waiting list shows as standing');
 assert.equal(page.waitingPaid,false);
 assert.equal(await roster.waitingCount({site:'Sasti OC',month:'2026-11'}),0);
 // With the Leave Master's table there: a leave added counts, one added and removed does not.
 await db.query(`CREATE TABLE mis_leave_records(id BIGSERIAL PRIMARY KEY,site_key TEXT,employee_number TEXT,employee_name TEXT,from_date DATE,to_date DATE,created_by TEXT,created_name TEXT,created_at TIMESTAMPTZ,deleted_by TEXT,deleted_name TEXT,deleted_at TIMESTAMPTZ)`);
 await db.query(`INSERT INTO mis_leave_records(site_key,employee_number,employee_name,from_date,to_date,created_by,created_name,created_at,deleted_at) VALUES('majri ob','2602','Anita Wankhede','2026-11-16','2026-11-17','hr.one','HR One',$1,$1),('majri ob','2711','Santosh Kumbhare','2026-11-18','2026-11-18','hr.one','HR One',$1,NULL)`,[at]);
 log.length=0;
 assert.equal(await roster.waitingCount({site:'Majri OC',month:'2026-11'}),4);
 assert.equal(log.length,1,'one query');
 // Once a bank file of the month went to the bank the roster page says so.
 await db.query(`INSERT INTO mis_salary_bank_files(file_no,site_key,site,month,scheme,kind,seq,calc_no,exported_by,exported_at,employees,total,expected_total) VALUES('BF-0001','majri ob','Majri OC','2026-11','FIX','main',1,'SC-0001','finance',$1,1,100,100)`,[at]);
 assert.equal((await roster.siteRoster({site:'Majri OC',month:'2026-11',waiting:true})).waitingPaid,true);
 assert.ok(salaryBank);
});
