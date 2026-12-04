// Present ↔ Absent corrections on the Final Attendance Roster (owner, 4 Dec 2026): P → A without an OTP, A → P only with
// Mohit Chadda's OTP (60 minutes), a reason of the list and a remark, and never on a month locked for salary.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {createFinalRoster} from '../server/routes/final-roster.mjs';
import {buildRoster} from '../shared/final-roster.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';
import {CORRECTION_REASONS,CORRECTION_OTP_LOGINS,CORRECTION_OTP_MINUTES,correctionRefusal,correctedDay,correctionTarget,correctionNeedsOtp,correctionExpiresAt,correctionOtpText} from '../shared/roster-correction.mjs';

const TO_A=CORRECTION_REASONS.A[0],TO_P=CORRECTION_REASONS.P[0],REMARK='Verified by the Shift In-charge on the day';

test('the rule: six reasons each way, P or HD to A, A to P, OTP only for A to P and only to Mohit Chadda',()=>{
 assert.deepEqual([CORRECTION_REASONS.A.length,CORRECTION_REASONS.P.length,[...CORRECTION_OTP_LOGINS],CORRECTION_OTP_MINUTES],[6,6,['mohitchadda'],60]);
 assert.deepEqual(['P','HD','A','MP','PH','PH-W','OD','L',''].map(correctionTarget),['A','A','P','','','','','','']);
 assert.deepEqual([correctionNeedsOtp('A'),correctionNeedsOtp('P')],[false,true]);
 assert.equal(correctionExpiresAt(Date.parse('2026-12-04T10:00:00Z')),'2026-12-04T11:00:00.000Z');
 assert.equal(correctionRefusal({mark:'P',to:'A',reason:TO_A,remark:REMARK}),'');
 assert.equal(correctionRefusal({mark:'A',to:'P',reason:TO_P,remark:REMARK}),'');
 assert.match(correctionRefusal({mark:'PH',to:'A',reason:TO_A,remark:REMARK}),/Only a Present \(P\) or Half day \(HD\) day/);
 assert.match(correctionRefusal({mark:'P',to:'P',reason:TO_P,remark:REMARK}),/Only an Absent \(A\) day/);
 assert.match(correctionRefusal({mark:'P',to:'A',reason:TO_P,remark:REMARK}),/Choose the reason from the list/,'a reason of the other list is refused');
 assert.match(correctionRefusal({mark:'P',to:'A',reason:TO_A,remark:'short'}),/at least 10 letters/);
 assert.match(correctionRefusal({mark:'P',to:'X',reason:TO_A,remark:REMARK}),/Choose Present to Absent or Absent to Present/);
 const day=correctedDay({mark:'P',ot:1,note:'Trip card'},{to:'A',reason:TO_A,remark:REMARK,by:'hr.one',name:'HR One',at:'x'});
 assert.deepEqual([day.mark,day.ot,day.corrected.from,day.corrected.to,day.corrected.by],['A',0,'P','A','HR One']);
 assert.match(day.note,/^Trip card · P made A by HR One: /);
 assert.match(correctedDay({mark:'A'},{to:'P',reason:TO_P,remark:REMARK,by:'hr.one'}).note,/A made P by hr.one with Mohit Chadda's OTP/);
 assert.equal(correctedDay({mark:'A'},{to:'A',reason:TO_A,remark:REMARK}).mark,'A','a correction whose starting mark is gone changes nothing');
 assert.match(correctionOtpText({site:'Majri OC',date:'2026-11-12',employee:'CMPL2602 Anita',requestedBy:'HR One',reason:TO_P,remark:REMARK,otp:'123456'}),/Absent → Present[\s\S]*OTP: 123456[\s\S]*Valid 60 minutes/);
 for(const [method,path] of [['POST','/api/final-roster/correction'],['POST','/api/final-roster/correction/verify'],['GET','/api/final-roster/corrections']]){
  assert.equal(misRequestAllowed({permissions:{separateMisCredentials:true,misDesktopAccess:['Employee master'],misAccess:['Employee master'],misMobileAccess:[]}},{path,method}),true,path);
  assert.equal(misRequestAllowed({permissions:{separateMisCredentials:true,misDesktopAccess:['Reports'],misAccess:['Reports'],misMobileAccess:[]}},{path,method}),false,path);
 }
});

const vlb=(date,number,name)=>({caliberCode:'CMPL'+number,employeeName:name,date,shift:'S1',site:'Majri OC',siteKey:'majri ob',logBooks:['VLB'],logBook:'VLB',trips:9,hours:8});
const fixture=async({deliver=true}={})=>{
 const db=new PGlite();
 await db.exec(`CREATE TABLE mis_attendance_days(site_key TEXT NOT NULL,book_date DATE NOT NULL,site TEXT,level SMALLINT NOT NULL DEFAULT 1,status TEXT,PRIMARY KEY(site_key,book_date));
  CREATE TABLE mis_attendance_masters(id BIGSERIAL PRIMARY KEY,kind TEXT,site TEXT,caliber_code TEXT,book_kind TEXT,from_date DATE,to_date DATE,deleted_at TIMESTAMPTZ);
  INSERT INTO mis_attendance_days(site_key,book_date,site,level,status) SELECT 'majri ob',d::date,'Majri OC',5,'locked' FROM generate_series('2026-11-01'::date,'2026-11-30'::date,interval '1 day') AS d;`);
 const query=(sql,params)=>!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);
 const pool={query,connect:async()=>({query,release(){}})};
 const clock={now:Date.parse('2026-12-02T06:00:00Z')},otps=[];
 const people=[{number:'8812',name:'Ramesh Driver',designation:'Dumper Operator'},{number:'2602',name:'Anita Wankhede',designation:'Store keeper'}];
 const roster=createFinalRoster({pool,now:()=>clock.now,salaryApproved:async()=>'',
  attendanceRead:async()=>({otDuties:[vlb('2026-11-10','8812','Ramesh Driver'),vlb('2026-11-11','8812','Ramesh Driver')],attendanceEquipment:[]}),
  readIndex:async()=>({byNumber:new Map(people.map(p=>[p.number,[{...p,master:'Employee master',listed:true,siteKeys:['majri ob']}]]))}),
  readPunches:async()=>({days:[{caliberCode:'2602',date:'2026-11-10',inTime:'09:00',outTime:'18:00',site:'Majri OC',source:'machine'}],machine:{asked:true,connected:true,error:''},imported:{asked:true,lines:0}}),
  hrFinal:async()=>({attendance:[]}),hrLeaveOd:async()=>({leaves:[],ods:[]}),
  approvers:async()=>[{level:4,scope:'*',login:'director.one'}],
  deliverOtp:deliver?async request=>{otps.push(request);return {sentTo:request.logins,channels:['telegram'],failures:[]};}:async()=>({sentTo:[],failures:['Not connected.']})});
 return {db,roster,clock,otps,hr:{login:'hr.one',name:'HR One'}};
};
const refused=(promise,status,pattern)=>assert.rejects(promise,error=>{assert.equal(error.status,status,error.message);if(pattern)assert.match(error.message,pattern);return true;});
const markOf=async(roster,number,date)=>(await roster.siteRoster({site:'Majri OC',month:'2026-11'})).people.find(p=>p.number===number).days[date];

test('Present is made Absent at once, for a driver and for other staff; Absent is made Present only with the OTP sent to Mohit Chadda',async t=>{
 const {db,roster,clock,otps,hr}=await fixture();
 t.after(()=>db.close());
 assert.deepEqual([(await markOf(roster,'8812','2026-11-10')).mark,(await markOf(roster,'2602','2026-11-10')).mark,(await markOf(roster,'8812','2026-11-12')).mark],['P','P','A']);
 await refused(roster.correct({site:'Majri OC',date:'2026-11-10',number:'8812',to:'A',reason:'Any reason',remark:REMARK,...hr}),400,/Choose the reason from the list/);
 await refused(roster.correct({site:'Majri OC',date:'2026-11-10',number:'8812',to:'A',reason:TO_A,remark:'short',...hr}),400,/at least 10 letters/);
 await refused(roster.correct({site:'Majri OC',date:'2026-11-10',number:'8812',to:'P',reason:TO_P,remark:REMARK,...hr}),400,/Only an Absent/);
 await refused(roster.correct({site:'Majri OC',date:'2026-11-10',number:'7777',to:'A',reason:TO_A,remark:REMARK,...hr}),409,/not on the roster/);
 // P → A: no OTP.
 const made=await roster.correct({site:'majri ob',date:'2026-11-10',number:'CMPL8812',to:'A',reason:TO_A,remark:REMARK,...hr});
 assert.deepEqual([made.done,made.correction.from,made.correction.to,made.correction.status,made.correction.date,made.correction.by,otps.length],[true,'P','A','live','2026-11-10','HR One',0]);
 const absent=await markOf(roster,'8812','2026-11-10');
 assert.deepEqual([absent.mark,absent.corrected.from,absent.corrected.reason],['A','P',TO_A]);
 assert.match(absent.note,/P made A by HR One/);
 assert.equal((await roster.correct({site:'Majri OC',date:'2026-11-10',number:'2602',to:'A',reason:CORRECTION_REASONS.A[4],remark:REMARK,...hr})).done,true,'other staff too');
 const before=(await roster.siteRoster({site:'Majri OC',month:'2026-11'})).people.find(p=>p.number==='8812').payableDays;
 // A → P (here: taking the P → A back): an OTP to Mohit Chadda only, 60 minutes.
 const asked=await roster.correct({site:'Majri OC',date:'2026-11-10',number:'8812',to:'P',reason:TO_P,remark:REMARK,...hr});
 assert.deepEqual([asked.done,asked.correction.status,asked.correction.sentTo,asked.correction.expiresAt.toISOString?.()||new Date(asked.correction.expiresAt).toISOString(),otps.length],[false,'sent',['mohitchadda'],'2026-12-02T07:00:00.000Z',1]);
 assert.deepEqual(otps[0].logins,['mohitchadda'],'not to the Directors, not to RHR');
 assert.match(otps[0].message,/Absent → Present[\s\S]*Majri OC · 2026-11-10[\s\S]*CMPL8812 Ramesh Driver[\s\S]*Asked by: HR One/);
 assert.match(otps[0].eventKey,/^final-roster-correction-otp:/);
 assert.equal((await markOf(roster,'8812','2026-11-10')).mark,'A','nothing changes until the OTP is entered');
 assert.equal((await roster.siteRoster({site:'Majri OC',month:'2026-11'})).correctionRequests.length,1);
 await refused(roster.correct({site:'Majri OC',date:'2026-11-10',number:'8812',to:'P',reason:TO_P,remark:REMARK,...hr}),429,/less than a minute ago/);
 await refused(roster.verifyCorrection({id:asked.correction.id,otp:otps[0].otp,login:'hr.two'}),403,/Only the person who asked, or Mohit Chadda/);
 await refused(roster.verifyCorrection({id:asked.correction.id,otp:otps[0].otp==='000000'?'111111':'000000',...hr}),400);
 clock.now+=59*60000;
 const done=await roster.verifyCorrection({id:asked.correction.id,otp:otps[0].otp,...hr});
 assert.deepEqual([done.done,done.correction.status,done.correction.approvedBy],[true,'live','hr.one']);
 const present=await markOf(roster,'8812','2026-11-10');
 assert.equal(present.mark,'P');
 assert.equal((await roster.siteRoster({site:'Majri OC',month:'2026-11'})).people.find(p=>p.number==='8812').payableDays,before+1);
 await refused(roster.verifyCorrection({id:asked.correction.id,otp:otps[0].otp,...hr}),400,undefined);
 // A day Absent from the start: Present only with the OTP, entered here by Mohit Chadda himself.
 clock.now+=2*60000;
 const fresh=await roster.correct({site:'Majri OC',date:'2026-11-12',number:'8812',to:'P',reason:CORRECTION_REASONS.P[2],remark:REMARK,...hr});
 assert.equal((await roster.verifyCorrection({id:fresh.correction.id,otp:otps[1].otp,login:'mohitchadda',allowed:()=>false})).done,true);
 const made12=await markOf(roster,'8812','2026-11-12');
 assert.equal(made12.mark,'P');
 assert.match(made12.note,/A made P by HR One with Mohit Chadda's OTP/);
 const audit=await roster.corrections({month:'2026-11',scope:{sites:null}});
 assert.deepEqual(audit.corrections.map(c=>[c.number,c.date,c.to,c.status]).sort(),[['2602','2026-11-10','A','live'],['8812','2026-11-10','A','replaced'],['8812','2026-11-10','P','live'],['8812','2026-11-12','P','live']]);
});

test('the OTP stops after 60 minutes, and a month locked for salary is not changed until a Director unlocks it',async t=>{
 const {db,roster,clock,otps,hr}=await fixture();
 t.after(()=>db.close());
 const asked=await roster.correct({site:'Majri OC',date:'2026-11-12',number:'8812',to:'P',reason:TO_P,remark:REMARK,...hr});
 clock.now+=61*60000;
 await refused(roster.verifyCorrection({id:asked.correction.id,otp:otps[0].otp,...hr}),400,/expired/i);
 assert.equal((await markOf(roster,'8812','2026-11-12')).mark,'A');
 for(const which of [1,2])await roster.markFinal({site:'Majri OC',month:'2026-11',roster:which,final:true,...hr});
 await roster.lock({site:'Majri OC',month:'2026-11',...hr});
 await refused(roster.correct({site:'Majri OC',date:'2026-11-10',number:'8812',to:'A',reason:TO_A,remark:REMARK,...hr}),423,/locked for salary. A Director unlocks it with an OTP/);
 await refused(roster.correct({site:'Majri OC',date:'2026-11-12',number:'8812',to:'P',reason:TO_P,remark:REMARK,...hr}),423);
 const unlock=await roster.requestUnlock({site:'Majri OC',month:'2026-11',reason:'A Present day is to be made Absent',...hr});
 await roster.verifyUnlock({id:unlock.id,otp:otps[1].otp,...hr});
 assert.equal((await roster.correct({site:'Majri OC',date:'2026-11-10',number:'8812',to:'A',reason:TO_A,remark:REMARK,...hr})).done,true,'unlock first, then the change is allowed');
});

test('no OTP can be sent when Mohit Chadda has no Telegram or mobile: nothing is saved',async t=>{
 const {db,roster,hr}=await fixture({deliver:false});
 t.after(()=>db.close());
 await refused(roster.correct({site:'Majri OC',date:'2026-11-12',number:'8812',to:'P',reason:TO_P,remark:REMARK,...hr}),409,/Mohit Chadda has no Telegram or mobile/);
 assert.equal((await roster.corrections({month:'2026-11',scope:{sites:null}})).corrections.length,0);
});

test('buildRoster applies a live correction to the day and to the payable days',()=>{
 const base={site:'Majri OC',month:'2026-11',today:'2026-12-02',people:[{number:'8812',name:'Ramesh Driver',designation:'Dumper Operator'}],duties:[vlb('2026-11-10','8812','Ramesh Driver')],presence:[],locked:new Set(['2026-11-10']),punches:[],holidays:[]};
 const line=buildRoster(base).people.find(p=>p.number==='8812');
 assert.equal(line.days['2026-11-10'].mark,'P');
 const fixed=buildRoster({...base,corrections:[{number:'8812',date:'2026-11-10',to:'A',reason:TO_A,remark:REMARK,by:'hr.one'}]}).people.find(p=>p.number==='8812');
 assert.equal(fixed.days['2026-11-10'].mark,'A');
 assert.equal(fixed.payableDays,line.payableDays-1);
});
