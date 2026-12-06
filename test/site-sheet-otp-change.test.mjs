// Owner, 6 Dec 2026, on Site Sheet vs Trip Card: "can i make orange a to p with otp to mohit chadda otp only, and also
// give the option of selection of multiple orange", then "Give the option to change blue, orange, purple, and red. All
// can be changed the way I want with Mohit Chadda OTP only, either single or multiple." Asked, he chose: Present or
// Absent each time; the OTP changes a locked day directly; purple made Present is present here and paid once.
//   - one OTP (Mohit Chadda / Manish Chadda, the critical OTP) for every ticked line, all changed or none;
//   - orange / red + P: a Present entry here; purple + P: present here and the other site's duty not counted;
//     blue + A: the card stays, its attendance is not counted; anything else is refused before the OTP;
//   - a day frozen by attendance approval is changed by this OTP, and by nothing else;
//   - a change is taken back with the same OTP.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {UNKNOWN_SHIFT} from '../shared/site-sheet-days.mjs';
import {sheetChangeMoney,sheetMoneyWords,sheetLineSide} from '../shared/site-sheet-otp-change.mjs';
import {SALARY_SCHEMA} from '../server/routes/salary.mjs';
import {SHEET_CHANGE_MAX,sheetLineOps,sheetChangePlan,sheetChangeItem,sheetChangeOtpText,sheetShiftCode} from '../shared/site-sheet-otp-change.mjs';
import {CORRECTION_OTP_LOGINS} from '../shared/roster-correction.mjs';
import {HR_PRESENT_KIND,HR_PRESENT_REASON} from '../shared/hr-attendance-change.mjs';
import {createHrAttendanceChange,readHrAbsences,HR_ATTENDANCE_CHANGE_SCHEMA} from '../server/routes/hr-attendance-change.mjs';
import {ATTENDANCE_APPROVAL_SCHEMA} from '../server/routes/attendance-approval.mjs';
import {SHIFT_ATTENDANCE_SCHEMA} from '../server/routes/shift-attendance.mjs';
import {monthExceptions} from '../shared/payroll-exceptions.mjs';

const source=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const date='2026-11-10',site='Sasti OC';

test('what each colour does: orange, red and purple are made Present, blue is made Absent, nothing else',()=>{
 assert.deepEqual(sheetLineOps({kind:'noCard',to:'P',shift:UNKNOWN_SHIFT}).ops,[{where:'here',mark:'present',shift:'S1'}]);
 assert.deepEqual(sheetLineOps({kind:'uncounted',to:'P',shift:'B'}).ops,[{where:'here',mark:'present',shift:'S2'}]);
 assert.deepEqual(sheetLineOps({kind:'away',to:'P',shift:'C'}).ops,[{where:'away',mark:'absent',shift:'S3'},{where:'here',mark:'present',shift:'S3'}]);
 assert.deepEqual(sheetLineOps({kind:'card',to:'A',shift:'Night'}).ops,[{where:'here',mark:'absent',shift:'N'}]);
 assert.match(sheetLineOps({kind:'card',to:'P',shift:'A'}).error,/already has this person present/);
 for(const kind of ['noCard','away','uncounted'])assert.match(sheetLineOps({kind,to:'A',shift:'A'}).error,/Nothing to make Absent/);
 assert.match(sheetLineOps({kind:'card',to:'A',shift:''}).error,/shift of this duty is not known/);
 assert.equal(sheetShiftCode(UNKNOWN_SHIFT),'');
 const lines=[{id:'CMPL101',kind:'noCard',date,shift:UNKNOWN_SHIFT},{id:'CMPL102',kind:'card',date,shift:'A'}];
 assert.deepEqual([sheetChangePlan(lines,'P').change.length,sheetChangePlan(lines,'P').skip.length,sheetChangePlan(lines,'A').change.length],[1,1,1]);
 assert.deepEqual(sheetChangeItem({id:'CMPL7',pulseName:'X',date,shift:'B',kind:'away',site:'Majri OC'},'P'),{employeeId:'CMPL7',name:'X',date,shift:'B',kind:'away',to:'P',awaySite:'Majri OC'});
 const message=sheetChangeOtpText({site,requestedBy:'Asha',reason:'Verified by the shift in-charge',otp:'123456',lines:[{date,employee:'CMPL101 Driver One',mark:'present',kind:'noCard'},{date,employee:'CMPL102 Driver Two',mark:'absent',kind:'card'}]});
 assert.match(message,/2 lines · Sasti OC/);assert.match(message,/1 Absent → Present · 1 Present → Absent/);assert.match(message,/OTP: 123456/);assert.match(message,/ONE OTP makes all 2 changes/);
});

const fixture=async({sendPdf=null}={})=>{
 const db=new PGlite();
 await db.exec(`
  CREATE TABLE master_records(id BIGINT PRIMARY KEY,master_name TEXT,record_data JSONB);
  CREATE TABLE mis_log_books(id BIGSERIAL PRIMARY KEY,book_type TEXT,book_date DATE,site TEXT,asset_id BIGINT,data JSONB,deleted_at TIMESTAMPTZ);
  ${SHIFT_ATTENDANCE_SCHEMA}${HR_ATTENDANCE_CHANGE_SCHEMA}${ATTENDANCE_APPROVAL_SCHEMA}`);
 await db.query(`INSERT INTO master_records VALUES(21,'Employee master',$1),(22,'Employee master',$2),(23,'Employee master',$3)`,
  [{caliberId:'CMPL101',name:'Driver One'},{caliberId:'CMPL102',name:'Driver Two'},{caliberId:'CMPL103',name:'Driver Three'}].map(JSON.stringify));
 // Driver Two has a trip card here (blue when the sheet is not P); Driver Three has one at Majri OC (purple here).
 await db.query(`INSERT INTO mis_log_books(book_type,book_date,site,asset_id,data) VALUES('vehicle',$1,'Sasti OC',1,$2),('vehicle',$1,'Majri OC',2,$3)`,[date,JSON.stringify({caliberId:'CMPL102',employeeId:22}),JSON.stringify({caliberId:'CMPL103',employeeId:23})]);
 const query=(sql,params)=>!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);
 const pool={query,connect:async()=>({query,release(){}})};
 const otps=[],clock={now:Date.parse('2026-12-06T06:00:00Z')};
 const changes=createHrAttendanceChange({pool,approvers:async()=>[],now:()=>clock.now,today:()=>'2026-12-06',log:()=>{},sendPdf,buildPdf:async()=>Buffer.from('pdf'),
  deliverOtp:async request=>{otps.push(request);return {sentTo:request.logins,channels:['telegram'],failures:[]};}});
 const all={sites:null},ask=(items,extra={})=>changes.sheetRequest({site,items,reason:'Verified by the shift in-charge',scope:all,actor:'Asha.MIS',actorName:'Asha',...extra});
 const orange={employeeId:'CMPL101',date,shift:'',kind:'noCard',to:'P'},blue={employeeId:'CMPL102',date,shift:'A',kind:'card',to:'A'},purple={employeeId:'CMPL103',date,shift:'B',kind:'away',to:'P',awaySite:'Majri OC'};
 const entries=()=>db.query(`SELECT site,shift,employee_id::int AS employee,kind,reason,remarks FROM mis_shift_attendance ORDER BY employee_id`).then(r=>r.rows);
 return {db,pool,changes,otps,clock,all,ask,orange,blue,purple,entries};
};
const refused=(status,message)=>error=>error.status===status&&message.test(error.message);

test('one OTP of Mohit Chadda / Manish Chadda changes every ticked line: orange and purple Present, blue Absent',async()=>{
 const sent=[];
 const {db,pool,changes,otps,all,ask,orange,blue,purple,entries}=await fixture({sendPdf:async request=>{sent.push(request);return request.logins;}});
 const asked=await ask([orange,blue,purple]);
 assert.equal(asked.lines,3);assert.equal(asked.sentTo,'Mohit Chadda / Manish Chadda');assert.equal(asked.minutes,60);
 assert.equal(otps.length,1);assert.deepEqual(otps[0].logins,[...CORRECTION_OTP_LOGINS]);
 assert.match(otps[0].message,/3 lines · Sasti OC/);assert.match(otps[0].message,/CMPL103 Driver Three · A → P .*duty at Majri OC not counted/);
 assert.deepEqual(await entries(),[],'nothing changes before the OTP');
 await assert.rejects(changes.sheetVerify({id:asked.id,otp:otps[0].otp==='000000'?'000001':'000000',scope:all,actor:'asha.mis'}),error=>error.status===400);
 assert.deepEqual(await entries(),[]);
 const done=await changes.sheetVerify({id:asked.id,otp:otps[0].otp,scope:all,actor:'asha.mis'});
 assert.deepEqual([done.present,done.absent,done.back],[2,1,0]);
 const made=await entries();
 assert.deepEqual(made.map(e=>[e.site,e.shift,e.employee,e.kind,e.reason]),[['sasti ob','S1',21,HR_PRESENT_KIND,HR_PRESENT_REASON],['sasti ob','S2',23,HR_PRESENT_KIND,HR_PRESENT_REASON]]);
 assert.match(made[0].remarks,/Site Sheet vs Trip Card · Asha · OTP from mohitchadda, manishchadda · Verified by the shift in-charge/);
 // Blue: the card stays, its attendance is not counted. Purple: the duty at the other site is not counted either.
 const absences=await readHrAbsences(pool,{from:date,to:date});
 assert.deepEqual(absences.map(a=>[a.siteKey,a.shift,a.person]).sort(),[['majri ob','S2','103'],['sasti ob','S1','102']]);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM mis_log_books WHERE deleted_at IS NULL')).rows[0].n,2,'no card is deleted');
 // The days made Present go as the sanction result PDF.
 assert.equal(sent.length,1);assert.match(sent[0].caption,/2 days made Present \(Site Sheet vs Trip Card\)/);
 // The OTP is single use.
 await assert.rejects(changes.sheetVerify({id:asked.id,otp:otps[0].otp,scope:all,actor:'asha.mis'}),error=>error.status===400);
 // The list of this site's changes, and Payroll Dashboard Sr 3 words them as made here.
 const list=await changes.sheetList({site,from:date,to:date,scope:all});
 assert.deepEqual(list.map(c=>[c.employeeId,c.mark,c.site]).sort(),[['CMPL101','present','Sasti OC'],['CMPL102','absent','Sasti OC'],['CMPL103','absent','Majri OC'],['CMPL103','present','Sasti OC']]);
 const rows=(await db.query(`SELECT site_key AS "siteKey",book_date::text AS date,shift,employee_id AS "employeeId",employee_name AS "employeeName",mark,reason,requested_name AS by,used_at AS at FROM mis_hr_attendance_changes WHERE status='used'`)).rows;
 assert.ok(rows.every(r=>r.reason.startsWith('Site Sheet vs Trip Card: ')));
 const told=monthExceptions({hrChanges:rows}).map(line=>line.what);
 assert.ok(told.some(what=>what.startsWith('Made present on Site Sheet vs Trip Card with the Director OTP (no card)')),told.join(' | '));
 assert.ok(told.some(what=>what.startsWith('Made absent on Site Sheet vs Trip Card with the Director OTP (the card stays)')));
});

test('refused before any OTP: a line that changes nothing, too many lines, no reason, a site outside the login',async()=>{
 const {otps,ask,orange,blue,changes}=await fixture();
 await assert.rejects(ask([{...blue,to:'P'}]),refused(400,/already has this person present/));
 await assert.rejects(ask([{...orange,to:'A'}]),refused(400,/Nothing to make Absent/));
 await assert.rejects(ask([{...blue,employeeId:'CMPL101'}]),refused(409,/no trip card and no Present entry/));
 await assert.rejects(ask([orange,orange]),refused(400,/ticked twice/));
 await assert.rejects(ask([]),refused(400,/Tick at least one/));
 await assert.rejects(ask(Array.from({length:SHEET_CHANGE_MAX+1},()=>orange)),refused(400,/Up to 100 lines/));
 await assert.rejects(ask([orange],{reason:'ok'}),refused(400,/at least 10 letters/));
 await assert.rejects(ask([orange],{scope:{sites:['Majri OC']}}),refused(403,/outside your assigned access/));
 await assert.rejects(ask([{...orange,date:'2026-12-07'}]),refused(400,/date cannot be changed/));
 assert.equal(otps.length,0);
 assert.equal(typeof changes.sheetVerify,'function');
});

test('a day frozen by attendance approval is changed by this OTP directly, and by nothing else',async()=>{
 const {db,changes,otps,all,ask,orange,entries}=await fixture();
 await db.query(`INSERT INTO mis_attendance_locked_sites(site,book_date) VALUES('sasti ob',$1)`,[date]);
 // Any other write of a Present entry of the day is still refused by the lock.
 await assert.rejects(db.query(`INSERT INTO mis_shift_attendance(book_date,site,shift,employee_id,kind,reason,recorded_by) VALUES($1,'sasti ob','S1',22,'zero','No work','x')`,[date]),/frozen by attendance approval/);
 const asked=await ask([orange]);
 await changes.sheetVerify({id:asked.id,otp:otps[0].otp,scope:all,actor:'asha.mis'});
 assert.deepEqual((await entries()).map(e=>e.employee),[21]);
 // The pass ends with the transaction.
 await assert.rejects(db.query(`INSERT INTO mis_shift_attendance(book_date,site,shift,employee_id,kind,reason,recorded_by) VALUES($1,'sasti ob','S2',22,'zero','No work','x')`,[date]),/frozen by attendance approval/);
 assert.match(source('server/routes/attendance-approval.mjs'),/TG_TABLE_NAME='mis_shift_attendance' AND current_setting\('mis\.director_otp_change',true\)='1'/);
});

test('a change is taken back with the same OTP; all lines change or none',async()=>{
 const {db,pool,changes,otps,clock,all,ask,orange,blue,entries}=await fixture();
 const first=await ask([orange,blue]);
 await changes.sheetVerify({id:first.id,otp:otps[0].otp,scope:all,actor:'asha.mis'});
 const list=await changes.sheetList({site,from:date,to:date,scope:all});
 assert.equal(list.length,2);
 // A line already changed cannot be asked again.
 clock.now+=2*60000;
 await assert.rejects(ask([orange]),refused(409,/already has a Present entry/));
 await assert.rejects(ask([blue]),refused(409,/already made Absent/));
 const back=await ask(list.map(c=>({changeId:c.id})));
 assert.match(otps.at(-1).message,/2 taken back/);
 const done=await changes.sheetVerify({id:back.id,otp:otps.at(-1).otp,scope:all,actor:'asha.mis'});
 assert.equal(done.back,2);
 assert.deepEqual(await entries(),[]);
 assert.deepEqual(await readHrAbsences(pool,{from:date,to:date}),[]);
 assert.deepEqual(await changes.sheetList({site,from:date,to:date,scope:all}),[]);
 // All or none: a Present entry saved between the request and the OTP stops the whole request.
 clock.now+=2*60000;
 const again=await ask([orange,blue]);
 await db.query(`INSERT INTO mis_shift_attendance(book_date,site,shift,employee_id,kind,reason,remarks,recorded_by) VALUES($1,'sasti ob','S1',21,'zero','No work','','x')`,[date]);
 await assert.rejects(changes.sheetVerify({id:again.id,otp:otps.at(-1).otp,scope:all,actor:'asha.mis'}),refused(409,/already has a Present entry/));
 assert.deepEqual(await readHrAbsences(pool,{from:date,to:date}),[],'the blue line of the same request did not change');
});

test('the screen: tick boxes on Step 3, Make Present / Make Absent under it, the OTP window and Take back',()=>{
 const page=source('src/site-sheet-trip-card.jsx'),part=source('src/site-sheet-otp-change.jsx');
 assert.match(page,/key:'pick',label:'Tick'/);
 assert.match(page,/<ChangeBar rates=\{rates\} ticked=\{tickedLines\}/);
 assert.match(page,/<OtpChangeDialog/);
 assert.match(page,/<ChangesMade/);
 assert.match(part,/Make Present \(A → P\)/);assert.match(part,/Make Absent \(P → A\)/);assert.match(part,/Take back/);
 assert.match(part,/Send OTP to '\+CORRECTION_OTP_NAME/);
 assert.match(source('server/routes/log-book.mjs'),/registerSiteSheetOtpChange\(app,\{changes:sheetOtpChanges,protect\}\)/);
 assert.match(source('server.mjs'),/sheetOtpChanges:hrAttendanceChanges/);
});

// Owner, 6 Dec 2026: "also show tentative loss with orange in amount if made a to p and vice versa for blue if made p to a
// then what is the profit".
test('tentative loss and profit: one day at the per-day rate; orange and red a loss, blue a profit, purple nil',async()=>{
 assert.deepEqual(['noCard','uncounted','card','away'].map(sheetLineSide),['loss','loss','profit','nil']);
 const lines=[{id:'101',date,kind:'noCard'},{id:'102',date,kind:'card'},{id:'103',date,kind:'away'},{id:'104',date,kind:'uncounted'}];
 const money=sheetChangeMoney(lines,{101:{'2026-11':1341},102:{'2026-11':1100}},String);
 assert.deepEqual(money,{loss:1341,lossLines:2,profit:1100,profitLines:1,unknown:1});
 assert.equal(sheetMoneyWords(money),'Tentative loss ₹1,341 (2 made Present) · Tentative profit ₹1,100 (1 made Absent) · 1 with no salary line, not counted');

 const {db,changes,otps,all,ask,orange,blue,purple}=await fixture();
 await db.exec(SALARY_SCHEMA);
 await db.query(`INSERT INTO mis_salary_master(employee_number,scheme,skill,fixed_salary,updated_by) VALUES('101','HPC','A',0,'x'),('102','FIX','',33000,'x')`);
 // Rates are salary: a login that may not see the site's salary gets none; an MIS administrator does.
 const input={site,ids:['CMPL101','CMPL102','CMPL103'],from:date,to:date,scope:all};
 assert.deepEqual(await changes.sheetRates({...input,session:{login:'card.maker'}}),{allowed:false,rates:{}});
 const seen=await changes.sheetRates({...input,session:{login:'admin',role:'super',permissions:{adminLevel:'admin'}}});
 assert.equal(seen.allowed,true);
 assert.deepEqual(seen.rates,{101:{'2026-11':1341},102:{'2026-11':1100}});
 // The Directors are told the amounts with the OTP: HPC A is 1341 a day, 33,000 ÷ 30 days is 1,100.
 await ask([orange,blue,purple]);
 assert.ok(otps[0].message.includes('Tentative loss ₹1,341 (1 made Present) · Tentative profit ₹1,100 (1 made Absent)'),otps[0].message);
});
