// Re-run salary for the month with one OTP: the real Final Attendance Roster, the real salary, the real approval, the real
// bank file store and the real re-run job in one database, through preview, OTP and the run. The other re-run tests use a
// stub roster (test/salary-rerun.test.mjs) or the roster alone (test/final-roster-rerun.test.mjs). Made-up people.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {createFinalRoster} from '../server/routes/final-roster.mjs';
import {createSalary} from '../server/routes/salary.mjs';
import {createSalaryApproval} from '../server/routes/salary-approval.mjs';
import {createSalaryBank} from '../server/routes/salary-bank.mjs';
import {createSalaryRerun} from '../server/routes/salary-rerun.mjs';
import {CORRECTION_REASONS} from '../shared/roster-correction.mjs';
import {setStaffOtPaid} from '../shared/ot-switch.mjs';

process.env.FINAL_ROSTER_PRESENT_UNTIL='off';
process.env.FINAL_ROSTER_HD_PRESENT='off';
setStaffOtPaid(true);
process.env.FINAL_ROSTER_CLOSE_ON='off';

const MONTH='2026-11',KEY='majri ob';
const vlb=(date,shift,trips)=>({caliberCode:'CMPL8812',employeeName:'Ramesh Yadav',date,shift,site:'Majri OC',siteKey:KEY,logBooks:['VLB'],logBook:'VLB',trips,hours:8});
const PEOPLE=[{number:'8812',name:'Ramesh Yadav',designation:'Dumper Operator'},{number:'2602',name:'Anita Wankhede',designation:'Store keeper'},{number:'2711',name:'Santosh Kumbhare',designation:'Security'}];
const DUTIES=[vlb('2026-11-02','S1',5),vlb('2026-11-03','S1',4),vlb('2026-11-09','S1',4)];
const PUNCHES=[{caliberCode:'2602',date:'2026-11-02',inTime:'09:00',outTime:'18:00'},{caliberCode:'2602',date:'2026-11-03',inTime:'09:00',outTime:'18:00'},{caliberCode:'2602',date:'2026-11-09',inTime:'09:00',outTime:'18:00'},
 {caliberCode:'2711',date:'2026-11-02',inTime:'09:00',outTime:'18:00'}];
const bank={bankName:'SBI',accountNo:'38200114567',ifsc:'SBIN0010455'};
const APPROVERS=[{level:1,scope:'Majri OC',login:'site.hr'},{level:2,scope:'Majri OC',login:'office.hr'},{level:3,scope:'WCL',login:'rhr.wcl'},{level:4,scope:'*',login:'director.one'}];
const office={login:'office.hr',name:'Office HR',administrator:false},mohit={login:'mohitchadda',name:'Mohit Chadda',administrator:false},hr={login:'hr.one',name:'HR One'};
const FORBIDDEN=['mis_attendance_days','mis_attendance_masters'];

test('the real roster and the real salary together: a fix made after the lock waits, the preview names it, the OTP runs it, the new sheet carries it and the roster is locked anew',async t=>{
 const db=new PGlite();
 t.after(()=>db.close());
 await db.exec(`
  CREATE TABLE mis_attendance_days(site_key TEXT NOT NULL,book_date DATE NOT NULL,site TEXT,level SMALLINT NOT NULL DEFAULT 1,status TEXT,PRIMARY KEY(site_key,book_date));
  CREATE TABLE mis_attendance_masters(id BIGSERIAL PRIMARY KEY,kind TEXT,site TEXT,caliber_code TEXT,book_kind TEXT,from_date DATE,to_date DATE,deleted_at TIMESTAMPTZ);
  INSERT INTO mis_attendance_days(site_key,book_date,site,level,status) SELECT 'majri ob',d::date,'Majri OC',5,'locked' FROM generate_series('2026-11-01'::date,'2026-11-30'::date,interval '1 day') AS d;`);
 const written=[];
 const query=(sql,params)=>{written.push(String(sql));return !params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);};
 const pool={query,connect:async()=>({query,release(){}})};
 const clock={now:Date.parse('2026-12-02T06:00:00Z')},now=()=>clock.now,otps=[];
 const approvers=async()=>APPROVERS;
 const readIndex=async()=>({byNumber:new Map(PEOPLE.map(p=>[p.number,[{...p,site:KEY,master:'Employee master',listed:true,siteKeys:[KEY]}]]))});
 const salaryBank=createSalaryBank({pool,now});
 const roster=createFinalRoster({pool,now,salaryApproved:async()=>'',monthPaid:(place,client)=>salaryBank.paidFor(place,client),
  attendanceRead:async()=>({otDuties:DUTIES,attendanceEquipment:[]}),readIndex,
  readPunches:async()=>({days:PUNCHES.map(p=>({...p,site:'Majri OC',source:'machine'})),machine:{asked:true,connected:true,error:''},imported:{asked:true,lines:0}}),
  hrFinal:async()=>({attendance:[]}),hrLeaveOd:async()=>({leaves:[],ods:[],holidays:[],joinings:[]}),approvers,
  deliverOtp:async({logins})=>({sentTo:logins,channels:['telegram'],failures:[]})});
 const hrLoans={dues:async()=>null,queue:async()=>{},kick(){}},notices={queue:async()=>{}};
 const salary=createSalary({pool,roster,approvers,now,readIndex,hrLoans,notices});
 const deliverOtp=async request=>{otps.push(request);return {sentTo:request.logins,channels:['telegram'],failures:[]};};
 const approval=createSalaryApproval({pool,salary,roster,approvers,now,deliverOtp,bank:salaryBank,hrLoans,notices});
 const rerun=createSalaryRerun({pool,roster,salary,approval,bank:salaryBank,hrLoans,approvers,deliverOtp,now,sendPdf:null});

 // The month is locked and its sheet saved.
 for(const which of [1,2])await roster.markFinal({site:'Majri OC',month:MONTH,roster:which,final:true,...hr});
 await roster.lock({site:'Majri OC',month:MONTH,...hr});
 await salary.masterSave({site:'Majri OC',lines:PEOPLE.map(p=>({employeeId:'CMPL'+p.number,ptState:'Maharashtra',scheme:'FIX',fixedSalary:30000,...bank})),user:office});
 await salaryBank.ensure();
 await rerun.ensure();
 clock.now+=60_000;
 const calcNo=(await salary.save({site:'Majri OC',month:MONTH,scheme:'FIX',payDate:'2026-12-02',user:office})).calcNo;
 const locked=await roster.siteRoster({site:'Majri OC',month:MONTH});
 const daysWas=locked.salary.find(l=>l.number==='2602').payableDays;

 // A fix on the locked roster: saved, waiting for the re-run, not in the pay yet.
 clock.now+=61_000;
 await roster.correct({site:'Majri OC',date:'2026-11-02',number:'2602',to:'A',reason:CORRECTION_REASONS.A[0],remark:'Verified by the shift in-charge',...hr});
 assert.equal((await roster.waitingForRerun({site:'Majri OC',month:MONTH})).length,1);
 assert.equal(await roster.waitingCount({site:'Majri OC',month:MONTH}),1);
 assert.equal((await roster.siteRoster({site:'Majri OC',month:MONTH})).salary.find(l=>l.number==='2602').payableDays,daysWas,'the locked roster still pays the old days');
 const dump=async()=>JSON.stringify(await Promise.all(FORBIDDEN.map(async table=>(await db.query(`SELECT * FROM ${table} ORDER BY 1,2`)).rows)));
 const before=await dump(),from=written.length;

 // Preview: nothing written to the roster or the sheets.
 clock.now+=60_000;
 const started=await rerun.startPreview({month:MONTH,sites:['Majri OC'],user:office});
 await started.done;
 const previewed=await rerun.status({id:started.id,user:office});
 const site=previewed.preview.sites[0];
 assert.deepEqual([previewed.status,site.action],['previewed','rerun'],site.reason);
 assert.equal(site.waiting.length,1,'the preview names the fix that waits');
 assert.ok(site.difference<0,'one day less is less pay');
 assert.equal(new Date((await roster.siteRoster({site:'Majri OC',month:MONTH})).state.lockedAt).getTime(),new Date(locked.state.lockedAt).getTime(),'the preview leaves the lock');

 // OTP, then the run.
 clock.now+=60_000;
 await rerun.requestOtp({id:started.id,reason:'A day marked absent after the lock',user:office});
 const otp=/OTP: (\d{6})/.exec(otps.at(-1).message)[1];
 const running=await rerun.verifyOtp({id:started.id,otp,user:mohit});
 await running.done;
 const done=await rerun.status({id:started.id,user:mohit});
 assert.deepEqual([done.status,done.result.sites[0].outcome],['done','done'],done.result.sites[0].reason);

 const after=await roster.siteRoster({site:'Majri OC',month:MONTH});
 assert.equal(after.locked,true);
 assert.ok(new Date(after.state.lockedAt).getTime()>new Date(locked.state.lockedAt).getTime(),'the roster is locked anew');
 assert.equal(after.state.trail.at(-1).action,'re-run');
 assert.equal(after.salary.find(l=>l.number==='2602').payableDays,daysWas-1,'the new snapshot pays one day less');
 assert.deepEqual(await roster.waitingForRerun({site:'Majri OC',month:MONTH}),[],'nothing waits after the re-run');
 const sheets=(await db.query('SELECT calc_no,status,replaced_at,roster_locked_at,lines FROM mis_salary_runs WHERE site_key=$1 ORDER BY id',[KEY])).rows;
 assert.equal(sheets.length,2);
 assert.deepEqual([sheets[0].calc_no,Boolean(sheets[0].replaced_at),Boolean(sheets[1].replaced_at)],[calcNo,true,false]);
 assert.notEqual(sheets[1].calc_no,calcNo);
 assert.equal(new Date(sheets[1].roster_locked_at).getTime(),new Date(after.state.lockedAt).getTime(),'the new sheet stands on the new lock');
 assert.equal(done.result.sites[0].newToPay,site.newToPay,'the run pays what the preview showed');
 assert.equal(await dump(),before,'attendance days and masters are as they were');
 const touched=written.slice(from).filter(sql=>/\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+(mis_log_books|mis_vlb_batches|mis_scan_batches|mis_attendance_days|mis_shift_attendance|mis_hr_attendance_changes|master_records)\b/i.test(sql));
 assert.deepEqual(touched,[],'no statement of the preview or the run writes a log book, a batch, attendance or the Employee Master');
});
