// Re-run salary (owner, 5 Dec 2026): a locked month's roster rebuilt with today's rules, and locked again in place.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {salaryLines} from '../shared/final-roster.mjs';
import {createFinalRoster} from '../server/routes/final-roster.mjs';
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

const fixture=async()=>{
 const db=new PGlite();
 await db.exec(`
  CREATE TABLE mis_attendance_days(site_key TEXT NOT NULL,book_date DATE NOT NULL,site TEXT,level SMALLINT NOT NULL DEFAULT 1,status TEXT,PRIMARY KEY(site_key,book_date));
  CREATE TABLE mis_attendance_masters(id BIGSERIAL PRIMARY KEY,kind TEXT,site TEXT,caliber_code TEXT,book_kind TEXT,from_date DATE,to_date DATE,deleted_at TIMESTAMPTZ);
  INSERT INTO mis_attendance_masters(kind,site,caliber_code,book_kind,from_date,to_date) VALUES('od','Majri OC','CMPL2711','staff','2026-11-05','2026-11-06'),('od','Majri OC','CMPL8812','vehicle','2026-11-05','2026-11-05');
  INSERT INTO mis_attendance_days(site_key,book_date,site,level,status) SELECT 'majri ob',d::date,'Majri OC',5,'locked' FROM generate_series('2026-11-01'::date,'2026-11-30'::date,interval '1 day') AS d;`);
 const query=(sql,params)=>!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);
 const pool={query,connect:async()=>({query,release(){}})};
 const clock={now:Date.parse('2026-12-02T06:00:00Z')},gone=new Set(),hr={login:'hr.one',name:'HR One'};
 const roster=createFinalRoster({pool,now:()=>clock.now,salaryApproved:async()=>'',
  attendanceRead:async()=>({otDuties:DUTIES,attendanceEquipment:PRESENCE}),
  readIndex:async()=>({byNumber:new Map(PEOPLE.filter(p=>!gone.has(p.number)).map(p=>[p.number,[{...p,master:'Employee master',listed:true,siteKeys:['majri ob']}]]))}),
  readPunches:async()=>({days:PUNCHES.map(p=>({...p,site:'Majri OC',source:'machine'})),machine:{asked:true,connected:true,error:''},imported:{asked:true,lines:0}}),
  hrFinal:async()=>({attendance:[]}),
  hrLeaveOd:async()=>({leaves:[],ods:[],holidays:[],joinings:[]}),
  approvers:async()=>[{level:4,scope:'*',login:'director.one'}],
  deliverOtp:async({logins,otp})=>({sentTo:logins,channels:['telegram'],failures:[],otp})});
 return {db,pool,roster,gone,hr,clock};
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
 const run=await roster.rerunRoster({site:'Majri OC',month:'2026-11'});
 const by={login:'director.one',name:'Director One'},rerunId=randomUUID();
 clock.now+=3_600_000;
 await refused(roster.relockForRerun(pool,{site:'Majri OC',month:'2026-11',live:run.live,expectLockedAt:'2020-01-01T00:00:00.000Z',by,rerunId}),409,/since the preview/);
 const done=await roster.relockForRerun(pool,{site:'Majri OC',month:'2026-11',live:run.live,expectLockedAt:run.lockedAt,by,rerunId});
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
 assert.deepEqual((await roster.siteRoster({site:'Majri OC',month:'2026-11'})).waiting,[]);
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
 await roster.relockForRerun(pool,{site:'Majri OC',month:'2026-11',live:run.live,expectLockedAt:run.lockedAt,by:{login:'director.one',name:'Director One'},rerunId:randomUUID()});
 assert.deepEqual(await roster.waitingForRerun({site:'Majri OC',month:'2026-11'}),[]);
});
