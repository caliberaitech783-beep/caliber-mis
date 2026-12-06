// A driver's or operator's OT days reduced by hand on the Final Attendance Roster (owner, 6 Dec 2026): per date, reduce
// only (never above the trip card shifts), with the OTP of the site's RHR; back to the shifts with the same OTP.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {createFinalRoster} from '../server/routes/final-roster.mjs';
import {otReductionRefusal,reducedDay,otReductionOtpText} from '../shared/ot-reduction.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';

const WHY='Second shift was not worked, per shift in-charge';

test('the rule: reduce only, below what the shifts give; back to the shifts only over a live reduction',()=>{
 assert.equal(otReductionRefusal({shiftOt:1,days:0,reason:WHY}),'');
 assert.equal(otReductionRefusal({shiftOt:2,days:1,reason:WHY}),'');
 assert.match(otReductionRefusal({shiftOt:0,days:0,reason:WHY}),/gives no OT/);
 assert.match(otReductionRefusal({shiftOt:1,days:2,reason:WHY}),/can only be reduced/);
 assert.match(otReductionRefusal({shiftOt:1,days:1,reason:WHY}),/already has the 1 OT day/);
 assert.equal(otReductionRefusal({shiftOt:1,days:1,reason:WHY,reduced:{days:0}}),'','back to the shifts');
 assert.match(otReductionRefusal({shiftOt:2,days:1,reason:WHY,reduced:{days:1}}),/already reduced to 1/);
 assert.match(otReductionRefusal({shiftOt:1,days:-1,reason:WHY}),/whole number/);
 assert.match(otReductionRefusal({shiftOt:1,days:0,reason:'short'}),/at least 10 letters/);
 const day=reducedDay({mark:'P',ot:2,note:'VLB S1, VLB S2, VLB S3'},{days:1,reason:WHY,by:'hr.one',name:'HR One',approvedBy:['rhr.one']});
 assert.deepEqual([day.mark,day.ot,day.shiftOt,day.otReduced.from,day.otReduced.to],['P',1,2,2,1]);
 assert.match(day.note,/OT reduced 2 → 1 by HR One with the RHR's OTP \(rhr.one\)/);
 assert.equal(reducedDay({mark:'P',ot:1},{days:1}).ot,1,'never raises nor keeps an equal number');
 assert.equal(reducedDay({mark:'P',ot:0},{days:0}).otReduced,undefined,'a card changed since: nothing to reduce');
 assert.match(otReductionOtpText({site:'Majri OC',date:'2026-11-10',employee:'CMPL8812 Ramesh',from:1,to:0,requestedBy:'HR One',reason:WHY,otp:'123456',minutes:10}),/OT reduced · 1 → 0 OT days[\s\S]*10-11-2026[\s\S]*OTP: 123456[\s\S]*Valid 10 minutes/);
 for(const [method,path] of [['POST','/api/final-roster/ot-reduction'],['POST','/api/final-roster/ot-reduction/verify'],['GET','/api/final-roster/ot-reductions']])
  assert.equal(misRequestAllowed({permissions:{separateMisCredentials:true,misDesktopAccess:['Employee master'],misAccess:['Employee master'],misMobileAccess:[]}},{path,method}),true,path);
});

const vlb=(date,shift)=>({caliberCode:'CMPL8812',employeeName:'Ramesh Driver',date,shift,site:'Majri OC',siteKey:'majri ob',logBooks:['VLB'],logBook:'VLB',trips:9,hours:8});
const fixture=async({approvers=[{level:3,scope:'*',login:'rhr.one'},{level:4,scope:'*',login:'director.one'}]}={})=>{
 const db=new PGlite();
 await db.exec(`CREATE TABLE mis_attendance_days(site_key TEXT NOT NULL,book_date DATE NOT NULL,site TEXT,level SMALLINT NOT NULL DEFAULT 1,status TEXT,PRIMARY KEY(site_key,book_date));
  CREATE TABLE mis_attendance_masters(id BIGSERIAL PRIMARY KEY,kind TEXT,site TEXT,caliber_code TEXT,book_kind TEXT,from_date DATE,to_date DATE,deleted_at TIMESTAMPTZ);
  INSERT INTO mis_attendance_days(site_key,book_date,site,level,status) SELECT 'majri ob',d::date,'Majri OC',5,'locked' FROM generate_series('2026-11-01'::date,'2026-11-30'::date,interval '1 day') AS d;`);
 const query=(sql,params)=>!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);
 const pool={query,connect:async()=>({query,release(){}})};
 const clock={now:Date.parse('2026-12-02T06:00:00Z')},otps=[];
 const people=[{number:'8812',name:'Ramesh Driver',designation:'Dumper Operator'}];
 const roster=createFinalRoster({pool,now:()=>clock.now,salaryApproved:async()=>'',monthPaid:async()=>'',
  attendanceRead:async()=>({otDuties:[vlb('2026-11-10','S1'),vlb('2026-11-10','S2'),vlb('2026-11-11','S1'),vlb('2026-11-11','S2'),vlb('2026-11-11','S3'),vlb('2026-11-12','S1')],attendanceEquipment:[]}),
  readIndex:async()=>({byNumber:new Map(people.map(p=>[p.number,[{...p,master:'Employee master',listed:true,siteKeys:['majri ob']}]]))}),
  readPunches:async()=>({days:[],machine:{asked:true,connected:true,error:''},imported:{asked:true,lines:0}}),
  hrFinal:async()=>({attendance:[]}),hrLeaveOd:async()=>({leaves:[],ods:[]}),approvers:async()=>approvers,
  deliverOtp:async request=>{otps.push(request);return {sentTo:request.logins,channels:['telegram'],failures:[]};}});
 return {db,roster,clock,otps,hr:{login:'hr.one',name:'HR One'}};
};
const refused=(promise,status,pattern)=>assert.rejects(promise,error=>{assert.equal(error.status,status,error.message);if(pattern)assert.match(error.message,pattern);return true;});
const personOf=async roster=>(await roster.siteRoster({site:'Majri OC',month:'2026-11'})).people.find(p=>p.number==='8812');
const otpOf=request=>/OTP: (\d{6})/.exec(request.message)[1];

test('OT of a date is reduced only with the RHR\'s OTP, and goes back to the shifts the same way',async t=>{
 const {db,roster,otps,hr}=await fixture();
 t.after(()=>db.close());
 const before=await personOf(roster);
 assert.deepEqual([before.days['2026-11-10'].ot,before.days['2026-11-11'].ot,before.days['2026-11-12'].ot,before.otDays],[1,2,0,3]);
 await refused(roster.requestOtReduction({site:'Majri OC',date:'2026-11-12',number:'8812',days:0,reason:WHY,...hr}),400,/gives no OT/);
 await refused(roster.requestOtReduction({site:'Majri OC',date:'2026-11-10',number:'8812',days:2,reason:WHY,...hr}),400,/can only be reduced/);
 // Asked: the OTP goes to the RHR only; nothing changes yet.
 const asked=await roster.requestOtReduction({site:'Majri OC',date:'2026-11-11',number:'CMPL8812',days:1,reason:WHY,...hr});
 assert.deepEqual([asked.waiting.status,asked.waiting.from,asked.waiting.to,asked.waiting.sentTo,otps.length],['sent',2,1,['rhr.one'],1]);
 assert.match(otps[0].message,/OT reduced · 2 → 1 OT day[\s\S]*CMPL8812 Ramesh Driver/);
 const live=await roster.siteRoster({site:'Majri OC',month:'2026-11'});
 assert.equal(live.otReductionRequests.length,1);
 assert.equal(live.people[0].days['2026-11-11'].ot,2,'nothing changes before the OTP');
 // Someone else cannot enter it; a wrong OTP is counted.
 await refused(roster.verifyOtReduction({id:asked.waiting.id,otp:otpOf(otps[0]),login:'someone.else'}),403);
 await refused(roster.verifyOtReduction({id:asked.waiting.id,otp:otpOf(otps[0])==='000000'?'111111':'000000',login:'rhr.one'}),400,/Wrong OTP/);
 const done=await roster.verifyOtReduction({id:asked.waiting.id,otp:otpOf(otps[0]),login:'rhr.one'});
 assert.deepEqual([done.back,done.reduction.status],[false,'live']);
 const after=await personOf(roster);
 assert.deepEqual([after.days['2026-11-11'].ot,after.days['2026-11-11'].shiftOt,after.days['2026-11-11'].mark,after.otDays],[1,2,'P',2]);
 assert.match(after.days['2026-11-11'].note,/OT reduced 2 → 1 by HR One/);
 await refused(roster.verifyOtReduction({id:asked.waiting.id,otp:otpOf(otps[0]),login:'rhr.one'}),400,/already used/);
 // Back to the shifts.
 const back=await roster.requestOtReduction({site:'Majri OC',date:'2026-11-11',number:'8812',days:2,reason:'Second shift confirmed worked after all',...hr});
 assert.equal((await roster.verifyOtReduction({id:back.waiting.id,otp:otpOf(otps[1]),...hr})).back,true,'the person who asked may enter it');
 assert.deepEqual([(await personOf(roster)).days['2026-11-11'].ot,(await personOf(roster)).otDays],[2,3]);
 const audit=await roster.otReductions({month:'2026-11',scope:{sites:null}});
 assert.deepEqual(audit.reductions.map(r=>r.status).sort(),['replaced','restored']);
});

test('no RHR for the site, or a roster locked for salary, stops the request',async t=>{
 const {db,roster,hr}=await fixture({approvers:[{level:4,scope:'*',login:'director.one'}]});
 t.after(()=>db.close());
 await refused(roster.requestOtReduction({site:'Majri OC',date:'2026-11-10',number:'8812',days:0,reason:WHY,...hr}),409,/No RHR is set for Majri OC/);
 await db.query(`INSERT INTO mis_final_roster_months(site_key,month,site,locked_at,locked_by) VALUES('majri ob','2026-11','Majri OC',NOW(),'x')`);
 await refused(roster.requestOtReduction({site:'Majri OC',date:'2026-11-10',number:'8812',days:0,reason:WHY,...hr}),423,/locked for salary/);
});
