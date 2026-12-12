// Daily mapping of a site's day, Roster 1 and Roster 2 (owner, 12 Dec 2026): shared/daily-mapping.mjs,
// server/routes/daily-mapping.mjs, src/daily-mapping.jsx. The roster behind it is the real Final Attendance Roster.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {createFinalRoster} from '../server/routes/final-roster.mjs';
import {createDailyMapping} from '../server/routes/daily-mapping.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';
import {enforceContentDeletionPolicy} from '../server/rules/content-deletion-policy.mjs';
import {DAILY_MAPPING_FROM,roster1State,roster2State,mapRoster,changedSince,snapshotRows,statusWords,dailyOtpText,isIssue} from '../shared/daily-mapping.mjs';
import {lockGateFrom} from '../shared/batch-hr-gate.mjs';

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const refused=(promise,status,pattern)=>assert.rejects(promise,error=>{assert.equal(error.status,status,error.message);if(pattern)assert.match(error.message,pattern);return true;});
const vlb=(date,number,name)=>({caliberCode:'CMPL'+number,employeeName:name,date,shift:'S1',site:'Majri OC',siteKey:'majri ob',logBooks:['VLB'],logBook:'VLB',trips:9,hours:8});

test('the rule: what is matched and what is an issue',()=>{
 assert.equal(DAILY_MAPPING_FROM,'2026-12-01');
 const punch={inTime:'05:02',outTime:'13:10'};
 assert.equal(roster1State({mark:'P'},punch),'match');
 assert.equal(roster1State({mark:'P'},null),'card-no-punch');
 assert.equal(roster1State({mark:'PH-W'},{inTime:'05:00'}),'match');
 assert.equal(roster1State({mark:'A'},punch),'punch-no-card');
 assert.equal(roster1State({mark:'A'},null),'absent');
 assert.equal(roster1State({mark:'OD'},punch),'away');
 assert.equal(roster1State({mark:'PH-W',onDuty:true},null),'away');
 assert.equal(roster1State({mark:'?'},punch),'open');
 assert.equal(roster2State({mark:'P'}),'match');assert.equal(roster2State({mark:'MP'}),'single');
 assert.equal(roster2State({mark:'A'}),'absent');assert.equal(roster2State({mark:'L'}),'away');
 for(const [state,issue] of [['match',false],['card-no-punch',true],['punch-no-card',true],['single',true],['absent',false],['away',false],['open',true]])assert.equal(isIssue(state),issue,state);
 const people=[{number:'8812',employeeId:'CMPL8812',name:'Ramesh',category:'driver',day:{mark:'P'}},{number:'9001',employeeId:'CMPL9001',name:'Suresh',category:'driver',day:{mark:'P'}},
  {number:'2602',employeeId:'CMPL2602',name:'Anita',category:'staff',day:{mark:'MP',inTime:'09:00'}}];
 const one=mapRoster(1,{people,punches:[{caliberCode:'CMPL08812',inTime:'05:00',outTime:'13:00'}],batches:{total:3,open:0},date:'2026-12-10',today:'2026-12-12'});
 assert.deepEqual(one.rows.map(r=>[r.number,r.state]),[['9001','card-no-punch'],['8812','match']],'issues first; CMPL08812 is 8812');
 assert.equal(one.issues,1);assert.deepEqual(one.blockers,[]);assert.match(one.issueLines[0],/1 person: trip card, no punch/);
 const two=mapRoster(2,{people,punches:[],batches:{total:3,open:0},date:'2026-12-10',today:'2026-12-12'});
 assert.deepEqual(two.rows.map(r=>[r.number,r.state,r.punch]),[['2602','single','In 09:00']]);
 // what stops a lock whatever the OTP: an open batch (Roster 1), the day not ended, punches not read
 assert.match(mapRoster(1,{people,batches:{total:3,open:1},date:'2026-12-10',today:'2026-12-12'}).blockers[0],/1 batch of this date is not closed/);
 assert.deepEqual(mapRoster(2,{people,batches:{total:3,open:1},date:'2026-12-10',today:'2026-12-12'}).blockers,[],'Roster 2 does not wait for the batches');
 assert.match(mapRoster(2,{people,date:'2026-12-12',today:'2026-12-12'}).blockers[0],/has not ended/);
 assert.match(mapRoster(2,{people,biometric:{machineAsked:true,machineRead:false,machineError:'HR Pulse did not answer.'},date:'2026-12-10',today:'2026-12-12'}).blockers[0],/could not be read.*HR Pulse did not answer/);
 // no batch at all is an issue of Roster 1, not a stop
 const none=mapRoster(1,{people:[],batches:{total:0,open:0},date:'2026-12-10',today:'2026-12-12'});
 assert.equal(none.issues,1);assert.match(none.issueLines[0],/No batch is made/);
 // changed since the lock
 const snap=snapshotRows(one.rows);
 assert.deepEqual(changedSince(snap,one.rows),[]);
 const later=one.rows.map(r=>r.number==='9001'?{...r,state:'match'}:r);
 assert.deepEqual(changedSince(snap,later).map(c=>[c.number,c.was,c.now]),[['9001','P · Trip card, no punch','P · Matched']]);
 assert.equal(statusWords(null),'Not locked');assert.equal(statusWords({status:'locked',via:'direct'}),'Locked');
 assert.equal(statusWords({status:'locked',via:'director-otp'}),'Locked (Director OTP)');assert.equal(statusWords({status:'open',trail:[{}]}),'Opened again (Director OTP)');
 const message=dailyOtpText({action:'lock',site:'Majri OC',date:'2026-12-10',roster:1,requestedBy:'HR One',reason:'Machine was down',otp:'123456',minutes:10,counts:one.counts,issueLines:one.issueLines});
 assert.match(message,/APPROVE THE LOCK[\s\S]*Majri OC[\s\S]*10-12-2026[\s\S]*Roster 1[\s\S]*Issue: 1 person: trip card, no punch[\s\S]*Asked by: HR One[\s\S]*OTP: 123456/);
 assert.match(dailyOtpText({action:'undo',site:'Majri OC',date:'2026-12-10',roster:2,requestedBy:'x',reason:'y',otp:'1',minutes:10}),/OPEN A LOCKED DAY AGAIN \(UNDO\)/);
});

const fixture=async()=>{
 const db=new PGlite();
 await db.exec(`CREATE TABLE mis_attendance_days(site_key TEXT NOT NULL,book_date DATE NOT NULL,site TEXT,level SMALLINT NOT NULL DEFAULT 1,status TEXT,PRIMARY KEY(site_key,book_date));
  CREATE TABLE mis_attendance_masters(id BIGSERIAL PRIMARY KEY,kind TEXT,site TEXT,caliber_code TEXT,book_kind TEXT,from_date DATE,to_date DATE,deleted_at TIMESTAMPTZ);
  CREATE TABLE mis_vlb_batches(id BIGSERIAL PRIMARY KEY,site TEXT,book_date DATE,shift TEXT,closed_at TIMESTAMPTZ,deleted_at TIMESTAMPTZ,archived_at TIMESTAMPTZ);
  INSERT INTO mis_vlb_batches(site,book_date,shift,closed_at) VALUES('Majri OC','2026-12-09','S1',NOW()),('Majri OC','2026-12-10','S1',NOW()),('Majri OC','2026-12-11','S1',NULL),('Sasti OC','2026-12-10','S1',NULL);`);
 const query=(sql,params)=>!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);
 const pool={query,connect:async()=>({query,release(){}})};
 const clock={now:Date.parse('2026-12-12T06:00:00Z')},otps=[];
 const people=[{number:'8812',name:'Ramesh Driver',designation:'Dumper Operator'},{number:'9001',name:'Suresh Driver',designation:'Dumper Operator'},{number:'9002',name:'Mahesh Driver',designation:'Dumper Operator'},
  {number:'2602',name:'Anita Wankhede',designation:'Store keeper'},{number:'2603',name:'Bharat Clerk',designation:'Clerk'},{number:'2604',name:'Chhaya Clerk',designation:'Clerk'}];
 const punches=[{caliberCode:'8812',date:'2026-12-09',inTime:'05:00',outTime:'13:05'},{caliberCode:'2602',date:'2026-12-09',inTime:'09:00',outTime:'18:00'},
  {caliberCode:'8812',date:'2026-12-10',inTime:'05:00',outTime:'13:05'},{caliberCode:'9002',date:'2026-12-10',inTime:'05:10',outTime:'13:00'},
  {caliberCode:'2602',date:'2026-12-10',inTime:'09:00',outTime:'18:00'},{caliberCode:'2603',date:'2026-12-10',inTime:'09:00',outTime:''}].map(p=>({...p,site:'Majri OC',source:'machine'}));
 const deliverOtp=async request=>{otps.push(request);return {sentTo:request.logins,channels:['telegram'],failures:[]};};
 const approvers=async()=>[{level:4,scope:'*',login:'director.one'},{level:1,scope:'Majri OC',login:'hr.one'}];
 const roster=createFinalRoster({pool,now:()=>clock.now,salaryApproved:async()=>'',monthPaid:async()=>'',
  attendanceRead:async()=>({otDuties:[vlb('2026-12-09','8812','Ramesh Driver'),vlb('2026-12-10','8812','Ramesh Driver'),vlb('2026-12-10','9001','Suresh Driver')],attendanceEquipment:[]}),
  readIndex:async()=>({byNumber:new Map(people.map(p=>[p.number,[{...p,master:'Employee master',listed:true,siteKeys:['majri ob']}]]))}),
  readPunches:async({from,to})=>({days:punches.filter(p=>p.date>=from&&p.date<=to),machine:{asked:true,connected:true,error:''},imported:{asked:true,lines:0}}),
  hrFinal:async()=>({attendance:[]}),hrLeaveOd:async()=>({leaves:[],ods:[]}),approvers,deliverOtp});
 const mapping=createDailyMapping({pool,roster,approvers,deliverOtp,now:()=>clock.now});
 return {db,roster,mapping,clock,otps,punches,hr:{login:'hr.one',name:'HR One'}};
};
const stateOf=(day,no)=>Object.fromEntries(day.rosters.find(r=>r.roster===no).rows.map(r=>[r.number,r.state]));

test('a day is mapped to Roster 1 and Roster 2; with no issue it is locked at once, with no Director',async t=>{
 const {db,roster,mapping,otps,hr}=await fixture();
 t.after(()=>db.close());
 const day=await mapping.day({site:'Majri OC',date:'2026-12-09'});
 assert.deepEqual(stateOf(day,1),{8812:'match',9001:'absent',9002:'absent'});
 assert.deepEqual(stateOf(day,2),{2602:'match',2603:'absent',2604:'absent'});
 assert.deepEqual(day.rosters.map(r=>[r.issues,r.blockers.length,r.state.words]),[[0,0,'Not locked'],[0,0,'Not locked']]);
 const row=day.rosters[0].rows.find(r=>r.number==='8812');
 assert.equal(row.mark,'P');assert.equal(row.punch,'In 05:00, Out 13:05');assert.match(row.note,/VLB/);
 // the Final Attendance Roster itself is not changed by the read: the day the Directors have not locked is still "?"
 assert.equal((await roster.siteRoster({site:'Majri OC',month:'2026-12'})).people.find(p=>p.number==='8812').days['2026-12-09'].mark,'?');
 const done=await mapping.lock({site:'Majri OC',date:'2026-12-09',roster:1,...hr});
 assert.equal(done.locked,true);assert.equal(otps.length,0,'no OTP for a day with no issue');
 await refused(mapping.lock({site:'Majri OC',date:'2026-12-09',roster:1,...hr}),409,/already locked/);
 assert.equal((await mapping.lock({site:'Majri OC',date:'2026-12-09',roster:2,...hr})).locked,true);
 const list=await mapping.overview({site:'Majri OC',month:'2026-12'});
 assert.deepEqual(list.days.map(d=>d.date).slice(0,3),['2026-12-11','2026-12-10','2026-12-09'],'newest first, up to yesterday');
 assert.equal(list.days.at(-1).date,'2026-12-01');
 const nine=list.days.find(d=>d.date==='2026-12-09');
 assert.deepEqual([nine.roster1.words,nine.roster2.words,nine.roster1.by,nine.roster1.counts.match,nine.batches,nine.openBatches],['Locked','Locked','HR One',1,1,0]);
 assert.deepEqual([list.days[0].batches,list.days[0].openBatches,list.days[0].roster1.words],[1,1,'Not locked']);
 // nothing but the mapping's own two tables is written
 assert.equal((await db.query('SELECT count(*)::int AS n FROM mis_attendance_days')).rows[0].n,0);
});

test('a day with issues is locked only with the Director OTP; what changed after the lock is shown; Undo needs the OTP too',async t=>{
 const {db,mapping,otps,punches,hr,clock}=await fixture();
 t.after(()=>db.close());
 const day=await mapping.day({site:'Majri OC',date:'2026-12-10'});
 assert.deepEqual(stateOf(day,1),{8812:'match',9001:'card-no-punch',9002:'punch-no-card'});
 assert.deepEqual(stateOf(day,2),{2602:'match',2603:'single',2604:'absent'});
 assert.deepEqual(day.rosters.map(r=>r.issues),[2,1]);
 await refused(mapping.lock({site:'Majri OC',date:'2026-12-10',roster:1,reason:'short',...hr}),400,/at least 10 letters/);
 const asked=await mapping.lock({site:'Majri OC',date:'2026-12-10',roster:1,reason:'Biometric machine was down in Shift A',...hr});
 assert.equal(asked.locked,undefined);assert.deepEqual(asked.request.sentTo,['director.one']);
 assert.deepEqual(otps[0].logins,['director.one']);assert.match(otps[0].eventKey,/^daily-mapping-otp:/);
 assert.match(otps[0].message,/APPROVE THE LOCK[\s\S]*Majri OC[\s\S]*10-12-2026[\s\S]*trip card, no punch[\s\S]*punch, no trip card[\s\S]*Asked by: HR One[\s\S]*Biometric machine was down/);
 assert.equal((await mapping.day({site:'Majri OC',date:'2026-12-10'})).rosters[0].waiting.id,asked.request.id);
 assert.equal((await mapping.overview({site:'Majri OC',month:'2026-12'})).days.find(d=>d.date==='2026-12-10').roster1.words,'Not locked','nothing is locked before the OTP');
 await refused(mapping.lock({site:'Majri OC',date:'2026-12-10',roster:1,reason:'Biometric machine was down in Shift A',...hr}),429,/less than a minute ago/);
 await refused(mapping.verify({id:asked.request.id,otp:otps[0].otp,login:'someone.else'}),403,/Only the person who asked, or a Director/);
 await refused(mapping.verify({id:asked.request.id,otp:otps[0].otp==='000000'?'111111':'000000',...hr}),400,/Wrong OTP\. 4 attempts left/);
 const done=await mapping.verify({id:asked.request.id,otp:otps[0].otp,login:'director.one',name:'Director One'});
 assert.equal(done.done,'Locked with a Director OTP');
 await refused(mapping.verify({id:asked.request.id,otp:otps[0].otp,...hr}),400,/already used/);
 let after=await mapping.day({site:'Majri OC',date:'2026-12-10'});
 assert.deepEqual([after.rosters[0].state.words,after.rosters[0].state.issues,after.rosters[0].changed.length,after.rosters[0].waiting],['Locked (Director OTP)',2,0,null]);
 assert.equal(after.rosters[0].state.trail[0].step,'locked-otp');assert.deepEqual(after.rosters[0].state.trail[0].directors,['director.one']);
 // a punch that comes later: the locked mapping is kept, the change is listed
 punches.push({caliberCode:'9001',date:'2026-12-10',inTime:'05:20',outTime:'13:00',site:'Majri OC',source:'machine'});
 clock.now+=2*60_000;
 after=await mapping.day({site:'Majri OC',date:'2026-12-10'});
 assert.deepEqual(after.rosters[0].changed.map(c=>[c.number,c.was,c.now]),[['9001','P · Trip card, no punch','P · Matched']]);
 // Undo: only on a locked mapping, only with the Director OTP
 await refused(mapping.undo({site:'Majri OC',date:'2026-12-10',roster:2,reason:'Roster 2 is not locked at all',...hr}),409,/is not locked/);
 const undo=await mapping.undo({site:'Majri OC',date:'2026-12-10',roster:1,reason:'A late punch has to be taken in',...hr});
 assert.match(otps[1].message,/OPEN A LOCKED DAY AGAIN \(UNDO\)/);
 assert.equal((await mapping.day({site:'Majri OC',date:'2026-12-10'})).rosters[0].state.status,'locked','still locked until the OTP');
 assert.equal((await mapping.verify({id:undo.request.id,otp:otps[1].otp,...hr})).done,'Opened again with a Director OTP');
 after=await mapping.day({site:'Majri OC',date:'2026-12-10'});
 assert.deepEqual([after.rosters[0].state.status,after.rosters[0].state.words,after.rosters[0].state.trail.map(e=>e.step).join()],['open','Opened again (Director OTP)','locked-otp,undone-otp']);
 assert.equal(after.rosters[0].issues,1,'the late punch matched one line; the other issue is still there');
});

test('Reject needs the Director OTP; a request can be cancelled; an open batch, today and a future date stop the lock',async t=>{
 const {db,mapping,otps,hr,clock}=await fixture();
 t.after(()=>db.close());
 await refused(mapping.reject({site:'Majri OC',date:'2026-12-10',roster:2,reason:'',...hr}),400,/Write why/);
 const asked=await mapping.reject({site:'Majri OC',date:'2026-12-10',roster:2,reason:'Single punches are not decided',...hr});
 assert.match(otps[0].message,/DAILY MAPPING: REJECT[\s\S]*Roster 2/);
 assert.equal((await mapping.verify({id:asked.request.id,otp:otps[0].otp,...hr})).done,'Rejected with a Director OTP');
 const list=await mapping.overview({site:'Majri OC',month:'2026-12'});
 assert.deepEqual([list.days.find(d=>d.date==='2026-12-10').roster2.words,list.days.find(d=>d.date==='2026-12-10').roster2.reason],['Rejected (Director OTP)','Single punches are not decided']);
 // a rejected mapping is locked again like any other (here it still has its issue, so the OTP is asked)
 clock.now+=2*60_000;
 const again=await mapping.lock({site:'Majri OC',date:'2026-12-10',roster:2,reason:'HR will decide the punch tomorrow',...hr});
 await refused(mapping.cancel({id:again.request.id,login:'someone.else'}),403);
 assert.equal((await mapping.cancel({id:again.request.id,...hr})).cancelled,true);
 await refused(mapping.verify({id:again.request.id,otp:otps[1].otp,...hr}),400,/cancelled/);
 await refused(mapping.cancel({id:again.request.id,...hr}),409);
 // stops
 await refused(mapping.lock({site:'Majri OC',date:'2026-12-11',roster:1,reason:'Please lock it anyway now',...hr}),409,/1 batch of this date is not closed/);
 await refused(mapping.lock({site:'Majri OC',date:'2026-12-12',roster:2,reason:'Please lock it anyway now',...hr}),409,/has not ended/);
 await refused(mapping.day({site:'Majri OC',date:'2026-12-13'}),400,/has not come yet/);
 await refused(mapping.day({site:'Majri OC',date:'2026-11-30'}),400,/from 01-12-2026/);
 await refused(mapping.lock({site:'Majri OC',date:'2026-12-10',roster:3,...hr}),400,/Roster 1 or Roster 2/);
 await refused(mapping.day({site:'Nowhere',date:'2026-12-10'}),400,/Choose a site/);
});

test('the page, its routes and the batch lock rule left off',()=>{
 const hrLogin={permissions:{separateMisCredentials:true,misDesktopAccess:['Employee master'],misAccess:['Employee master'],misMobileAccess:[]}};
 const reports={permissions:{separateMisCredentials:true,misDesktopAccess:['Reports'],misAccess:['Reports'],misMobileAccess:[]}};
 for(const [path,method] of [['/api/daily-mapping','GET'],['/api/daily-mapping/day','GET'],['/api/daily-mapping/lock','POST'],['/api/daily-mapping/reject','POST'],['/api/daily-mapping/undo','POST'],['/api/daily-mapping/verify','POST'],['/api/daily-mapping/cancel','POST']]){
  assert.equal(misRequestAllowed(hrLogin,{path,method}),true,path);
  assert.equal(misRequestAllowed(reports,{path,method}),false,path);
  // the server's deletion guard lets every one of them through
  let passed=false;
  enforceContentDeletionPolicy({method,path,originalUrl:path,url:path},{status:()=>({json:()=>{}})},()=>{passed=true;});
  assert.equal(passed,true,path);
 }
 assert.equal(misRequestAllowed(hrLogin,{path:'/api/daily-mapping/lock',method:'GET'}),false);
 const main=read('src/main.jsx'),screen=read('src/daily-mapping.jsx'),server=read('server.mjs');
 assert.match(main,/'Attendance approval','Daily Mapping',/);assert.match(main,/renderedActive==='Daily Mapping' \? \(<DailyMapping /);
 assert.match(read('src/mis-navigation.mjs'),/'daily-mapping':'Daily Mapping'/);
 assert.match(server,/registerDailyMapping\(app,/);
 assert.match(screen,/title=\{`Step 1 · \$\{site\} · Days`\}/);assert.match(screen,/Step \$\{map\.roster\+1\} · /);
 assert.match(screen,/Lock with Director OTP/);assert.match(screen,/Reject \(Director OTP\)/);assert.match(screen,/Undo \(Director OTP\)/);assert.match(screen,/Cancel this request/);
 // "abhi ke liye aap lock mat karo": the 18 December batch rule is off unless the setting starts it
 assert.equal(lockGateFrom({}),null);
 assert.match(read('AGENTS.md'),/Daily mapping/);
});
