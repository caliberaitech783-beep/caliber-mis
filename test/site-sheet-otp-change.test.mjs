// Owner, 6 Dec 2026, on Site Sheet vs Trip Card: "can i make orange a to p with otp to mohit chadda otp only, and also
// give the option of selection of multiple orange", then "Give the option to change blue, orange, purple, and red. All
// can be changed the way I want with Mohit Chadda OTP only, either single or multiple." Asked, he chose: Present or
// Absent each time; the OTP changes a locked day directly; purple made Present is present here and paid once.
//   - one OTP (Mohit Chadda / Manish Chadda, the critical OTP) for every ticked line, all changed or none;
//   - orange / red + P: a Present entry here; purple + P: present here and the other site's duty not counted;
//     blue + A: the card stays, its attendance is not counted; anything else is refused before the OTP;
//   - a day frozen by attendance approval is changed by this OTP, and by nothing else;
//   - a change is taken back with the same OTP.
// His second word the same day: "once done make the colour dual after changes done like orange/black or purple/black
// and viceversa ... also make it blue/green colour ... plz give me pdf in english and hindi and also send to all the 19
// telegram people." Asked, he chose: the two colours only in the list of changes; the result after every change; one
// PDF, English then Hindi; the rupees of the changes made for logins that may see salary.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transformWithOxc} from 'vite';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {PGlite} from '@electric-sql/pglite';
import {UNKNOWN_SHIFT,kindLabel} from '../shared/site-sheet-days.mjs';
import * as rules from '../shared/site-sheet-otp-change.mjs';
import {dmy} from '../shared/attendance-sheet-check.mjs';
import {employeeNumber} from '../shared/hr-employee-master.mjs';
import {formatDisplayDateTime} from '../shared/date-time-format.mjs';
import {sheetChangeMoney,sheetMoneyWords,sheetLineSide,SHEET_TONE_LEGEND,SHEET_TONE_HEX,sheetChangeTone,sheetChangeKind,sheetDoneWord,sheetDoneMoney,sheetDoneMoneyWords,sheetDoneLineMoney,sheetOpLines} from '../shared/site-sheet-otp-change.mjs';
import {SHEET_RESULT_LANGUAGES,sheetResultRecord,sheetResultPart,sheetResultParts,sheetResultCaption,sheetResultFileName} from '../shared/site-sheet-change-result.mjs';
import {buildSheetChangeResultPdf} from '../server/services/pay-list-pdf.mjs';
import {SALARY_SCHEMA} from '../server/routes/salary.mjs';
import {SHEET_CHANGE_MAX,sheetLineOps,sheetChangePlan,sheetChangeItem,sheetChangeOtpText,sheetShiftCode} from '../shared/site-sheet-otp-change.mjs';
import {CORRECTION_OTP_LOGINS,CORRECTION_OTP_NAME} from '../shared/roster-correction.mjs';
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

// telegramPeople: the logins on the MIS Telegram bot as the server would read them; links: the same, kept in the table
// (a login, or [login, chat] for a login connected from another login's Telegram chat).
const fixture=async({sendPdf=null,telegramPeople=null,links=null,buildSheetPdf=async()=>Buffer.from('sheet pdf')}={})=>{
 const db=new PGlite();
 await db.exec(`
  CREATE TABLE master_records(id BIGINT PRIMARY KEY,master_name TEXT,record_data JSONB);
  CREATE TABLE mis_log_books(id BIGSERIAL PRIMARY KEY,book_type TEXT,book_date DATE,site TEXT,asset_id BIGINT,data JSONB,deleted_at TIMESTAMPTZ);
  ${SHIFT_ATTENDANCE_SCHEMA}${HR_ATTENDANCE_CHANGE_SCHEMA}${ATTENDANCE_APPROVAL_SCHEMA}`);
 await db.query(`INSERT INTO master_records VALUES(21,'Employee master',$1),(22,'Employee master',$2),(23,'Employee master',$3)`,
  [{caliberId:'CMPL101',name:'Driver One'},{caliberId:'CMPL102',name:'Driver Two'},{caliberId:'CMPL103',name:'Driver Three'}].map(JSON.stringify));
 if(links){await db.exec('CREATE TABLE mis_telegram_links(login_name TEXT PRIMARY KEY,chat_id TEXT)');for(const link of links){const [login,chat]=Array.isArray(link)?link:[link,'chat-'+link];await db.query('INSERT INTO mis_telegram_links VALUES($1,$2)',[login,chat]);}}
 // Driver Two has a trip card here (blue when the sheet is not P); Driver Three has one at Majri OC (purple here).
 await db.query(`INSERT INTO mis_log_books(book_type,book_date,site,asset_id,data) VALUES('vehicle',$1,'Sasti OC',1,$2),('vehicle',$1,'Majri OC',2,$3)`,[date,JSON.stringify({caliberId:'CMPL102',employeeId:22}),JSON.stringify({caliberId:'CMPL103',employeeId:23})]);
 const query=(sql,params)=>!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);
 const pool={query,connect:async()=>({query,release(){}})};
 const otps=[],clock={now:Date.parse('2026-12-06T06:00:00Z')};
 const changes=createHrAttendanceChange({pool,approvers:async()=>[],now:()=>clock.now,today:()=>'2026-12-06',log:()=>{},sendPdf,buildPdf:async()=>Buffer.from('pdf'),buildSheetPdf,telegramPeople,
  deliverOtp:async request=>{otps.push(request);return {sentTo:request.logins,channels:['telegram'],failures:[]};}});
 const all={sites:null},ask=(items,extra={})=>changes.sheetRequest({site,items,reason:'Verified by the shift in-charge',scope:all,actor:'Asha.MIS',actorName:'Asha',...extra});
 const orange={employeeId:'CMPL101',date,shift:'',kind:'noCard',to:'P'},blue={employeeId:'CMPL102',date,shift:'A',kind:'card',to:'A'},purple={employeeId:'CMPL103',date,shift:'B',kind:'away',to:'P',awaySite:'Majri OC'};
 const entries=()=>db.query(`SELECT site,shift,employee_id::int AS employee,kind,reason,remarks FROM mis_shift_attendance ORDER BY employee_id`).then(r=>r.rows);
 return {db,pool,changes,otps,clock,all,ask,orange,blue,purple,entries};
};
const refused=(status,message)=>error=>error.status===status&&message.test(error.message);

test('one OTP of Mohit Chadda / Manish Chadda changes every ticked line: orange and purple Present, blue Absent',async()=>{
 const sent=[];
 const {db,pool,changes,otps,all,ask,orange,blue,purple,entries}=await fixture({sendPdf:async request=>{sent.push(request);return request.logins;},telegramPeople:async()=>['Asha.MIS','mohitchadda','site.hr','asha.mis','']});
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
 // The result goes as ONE PDF to every login on the MIS Telegram bot (also the one who asked), with no rupee figure.
 assert.equal(sent.length,1);
 assert.deepEqual(sent[0].logins,['asha.mis','mohitchadda','site.hr']);assert.deepEqual(done.resultSentTo,['asha.mis','mohitchadda','site.hr']);
 assert.equal(sent[0].eventKey,'site-sheet-change-result:'+asked.id);assert.equal(sent[0].filename,'Site-Sheet-Change-Sasti-OC-2026-12-06-1130.pdf');
 assert.equal(sent[0].buffer.toString(),'sheet pdf');
 assert.match(sent[0].caption,/^Pulse-II Site Sheet vs Trip Card · Sasti OC\n2 made Present · 1 made Absent\nSanctioned by the OTP of Mohit Chadda \/ Manish Chadda on 06-12-26 11:30:00 AM\nAsked by Asha\nReason: Verified by the shift in-charge\n/);
 assert.match(sent[0].caption,/\nसाइट शीट बनाम ट्रिप कार्ड · Sasti OC\n2 प्रेज़ेंट किए गए · 1 एब्सेंट किया गया\n/);
 assert.ok(sent[0].caption.length<=1024&&!/₹|Rs\.?\s?\d/.test(sent[0].caption));
 // The OTP is single use.
 await assert.rejects(changes.sheetVerify({id:asked.id,otp:otps[0].otp,scope:all,actor:'asha.mis'}),error=>error.status===400);
 // The list of this site's changes, and Payroll Dashboard Sr 3 words them as made here.
 // Each change of the list carries the colour of its line (kind) and whether it is the duty at the other site.
 const read=await changes.sheetList({site,from:date,to:date,scope:all});
 assert.equal(read.money,true,'every login of the site sees the tentative amount (owner, 7 Dec 2026)');
 assert.deepEqual(read.changes.map(c=>[c.employeeId,c.mark,c.site,c.kind,c.where]).sort(),[['CMPL101','present','Sasti OC','noCard','here'],['CMPL102','absent','Sasti OC','card','here'],['CMPL103','absent','Majri OC','away','away'],['CMPL103','present','Sasti OC','away','here']]);
 assert.ok(read.changes.every(c=>'rate' in c));
 assert.deepEqual(read.changes.map(c=>[c.employeeId,c.where,sheetChangeTone(c).label,c.paired]).sort(),[['CMPL101','here','Orange / black',undefined],['CMPL102','here','Blue / green',undefined],['CMPL103','away','Purple / black',true],['CMPL103','here','Purple / black',true]]);
 assert.deepEqual((await db.query(`SELECT employee_id,site,sheet_kind FROM mis_hr_attendance_changes WHERE status='used' ORDER BY employee_id,site`)).rows.map(r=>[r.employee_id,r.site,r.sheet_kind]),[['CMPL101','Sasti OC','noCard'],['CMPL102','Sasti OC','card'],['CMPL103','Majri OC','away'],['CMPL103','Sasti OC','away']]);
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
 const list=(await changes.sheetList({site,from:date,to:date,scope:all})).changes;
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
 assert.deepEqual(await changes.sheetList({site,from:date,to:date,scope:all}),{money:true,changes:[]});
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
 // Owner, 7 Dec 2026: everybody sees the loss or profit, so the rates go to every login of the site.
 const input={site,ids:['CMPL101','CMPL102','CMPL103'],from:date,to:date,scope:all};
 assert.deepEqual(await changes.sheetRates({...input,session:{login:'card.maker'}}),{allowed:true,rates:{101:{'2026-11':1341},102:{'2026-11':1100}}});
 const seen=await changes.sheetRates({...input,session:{login:'admin',role:'super',permissions:{adminLevel:'admin'}}});
 assert.equal(seen.allowed,true);
 assert.deepEqual(seen.rates,{101:{'2026-11':1341},102:{'2026-11':1100}});
 // The Directors are told the amounts with the OTP: HPC A is 1341 a day, 33,000 ÷ 30 days is 1,100.
 await ask([orange,blue,purple]);
 assert.ok(otps[0].message.includes('Tentative loss ₹1,341 (1 made Present) · Tentative profit ₹1,100 (1 made Absent)'),otps[0].message);
});

// ---- After a change: two colours in the list, the rupees of the changes made, and the result PDF (owner, 6 Dec 2026) ----
const pdfText=async buffer=>{
 const task=getDocument({data:new Uint8Array(buffer),isEvalSupported:false,verbosity:0,standardFontDataUrl:fileURLToPath(new URL('../node_modules/pdfjs-dist/standard_fonts/',import.meta.url))+'/'});
 const pdf=await task.promise,pages=[];
 for(let n=1;n<=pdf.numPages;n++)pages.push((await (await pdf.getPage(n)).getTextContent()).items.map(item=>item.str).join(' '));
 await task.destroy();return pages;
};
const SALARY_LINES=`INSERT INTO mis_salary_master(employee_number,scheme,skill,fixed_salary,updated_by) VALUES('101','HPC','A',0,'x'),('102','FIX','',33000,'x')`;
const NO_RUPEES=/₹|Rs\.?\s?\d|rupee|1,?341|1,?100/i;

test('two colours of a change made: the colour of its line, then black for made Present or green for made Absent',()=>{
 const tone=change=>{const t=sheetChangeTone(change);return [t.from,t.to,t.label,t.back];};
 assert.deepEqual(tone({kind:'noCard',mark:'present'}),['orange','black','Orange / black',false]);
 assert.deepEqual(tone({kind:'uncounted',mark:'present'}),['pink','black','Red / black',false],'the pink line is the owner\'s red');
 assert.deepEqual(tone({kind:'away',mark:'present'}),['purple','black','Purple / black',false]);
 assert.deepEqual(tone({kind:'away',mark:'absent',where:'away'}),['purple','black','Purple / black',false],'the duty at the other site of a purple line');
 assert.deepEqual(tone({kind:'card',mark:'absent'}),['blue','green','Blue / green',false]);
 // Taken back: the line's own colour alone again.
 assert.deepEqual(tone({kind:'noCard',mark:'card',undo:'present'}),['orange','orange','Orange',true]);
 assert.deepEqual(tone({kind:'card',mark:'card',undo:'absent'}),['blue','blue','Blue',true]);
 // A change kept before the colour was stored: Present was orange, Absent blue.
 assert.deepEqual([{mark:'present'},{mark:'absent'},{mark:'card',undo:'absent'},{mark:'card',undo:'present'}].map(sheetChangeKind),['noCard','card','card','noCard']);
 assert.deepEqual(SHEET_TONE_LEGEND.map(item=>sheetChangeTone(item).label),['Orange / black','Red / black','Purple / black','Blue / green']);
 assert.ok(SHEET_TONE_LEGEND.every(item=>item.text.startsWith(sheetChangeTone(item).label+': ')));
 for(const name of ['orange','pink','purple','blue','black','green'])assert.match(SHEET_TONE_HEX[name],/^#[0-9a-f]{6}$/);
 // What a line of the list says it was.
 assert.equal(sheetDoneWord({kind:'noCard',mark:'present',where:'here'}),'A → P');
 assert.equal(sheetDoneWord({kind:'card',mark:'absent',where:'here'}),'P → A');
 assert.equal(sheetDoneWord({kind:'away',mark:'present',where:'here',paired:true}),'A → P (trip card at another site, not counted there)');
 assert.equal(sheetDoneWord({kind:'away',mark:'absent',where:'away',paired:true}),'Not counted at this site: made Present at the sheet\'s site');
 assert.equal(sheetDoneWord({kind:'away',mark:'present',where:'here',paired:false}),'A → P (the duty at the other site is counted again)');
 assert.match(sheetDoneWord({kind:'away',mark:'absent',where:'away',paired:false}),/no longer stands/);
 // A request as people read it: a purple line is one line; a change at the other site alone is a line of its own.
 const here={where:'here',mark:'present',person:'103',date,shift:'S2'},there={where:'away',mark:'absent',person:'103',date,shift:'S2',site:'Majri OC'};
 assert.deepEqual(sheetOpLines([there,here]).map(l=>[l.op.where,l.other?.site||'',l.alone]),[['here','Majri OC',false]]);
 assert.deepEqual(sheetOpLines([there]).map(l=>[l.op.where,l.alone]),[['away',true]]);
 assert.deepEqual(sheetOpLines([{mark:'card',undo:'present',person:'101',date,shift:'S1'}]).map(l=>l.alone),[false],'a request kept before "where" was stored');
 assert.deepEqual(sheetOpLines(null),[]);
});

test('the rupees of the changes made: orange and red a loss, blue a profit, a purple line nil and said once',()=>{
 const made=[{kind:'noCard',mark:'present',where:'here',rate:1341},{kind:'uncounted',mark:'present',where:'here',rate:0},{kind:'card',mark:'absent',where:'here',rate:1100},
  {kind:'away',mark:'present',where:'here',paired:true,rate:999},{kind:'away',mark:'absent',where:'away',paired:true,rate:999}];
 const money=sheetDoneMoney(made);
 assert.deepEqual(money,{loss:1341,lossLines:2,profit:1100,profitLines:1,nilLines:1,unknown:1});
 assert.equal(sheetDoneMoneyWords(money),'2 made Present, tentative loss ₹1,341 · 1 made Present with the trip card at another site, nil · 1 made Absent, tentative profit ₹1,100 · 1 with no salary line, not counted');
 assert.deepEqual(made.map(sheetDoneLineMoney),['Loss ₹1,341','No salary line','Profit ₹1,100','Nil: paid once, here or there','With the line made Present']);
 assert.equal(sheetDoneMoneyWords(sheetDoneMoney([])),'');
 // Only one change of a purple line still stands: present here with the other site counted again is a loss; not counted
 // there and no longer present here is a profit.
 assert.deepEqual(sheetDoneMoney([{kind:'away',mark:'present',where:'here',paired:false,rate:500}]),{loss:500,lossLines:1,profit:0,profitLines:0,nilLines:0,unknown:0});
 assert.deepEqual(sheetDoneMoney([{kind:'away',mark:'absent',where:'away',paired:false,rate:500}]),{loss:0,lossLines:0,profit:500,profitLines:1,nilLines:0,unknown:0});
 assert.deepEqual([{kind:'away',mark:'present',where:'here',paired:false,rate:500},{kind:'away',mark:'absent',where:'away',paired:false,rate:500}].map(sheetDoneLineMoney),['Loss ₹500','Profit ₹500']);
});

test('the list gives the per-day rate of each change only to a login that may see the salary of the site',async()=>{
 const {db,changes,otps,all,ask,orange,blue,purple}=await fixture();
 await db.exec(SALARY_SCHEMA);await db.query(SALARY_LINES);
 const asked=await ask([orange,blue,purple]);
 await changes.sheetVerify({id:asked.id,otp:otps[0].otp,scope:all,actor:'asha.mis'});
 const input={site,from:date,to:date,scope:all};
 const plain=await changes.sheetList({...input,session:{login:'card.maker'}});
 assert.equal(plain.money,true);assert.ok(plain.changes.length===4&&plain.changes.every(c=>'rate' in c),'a card maker sees the amounts too');
 const seen=await changes.sheetList({...input,session:{login:'admin',role:'super',permissions:{adminLevel:'admin'}}});
 assert.equal(seen.money,true);
 assert.deepEqual(seen.changes.map(c=>[c.employeeId,c.where,c.rate]).sort(),[['CMPL101','here',1341],['CMPL102','here',1100],['CMPL103','away',0],['CMPL103','here',0]]);
 assert.equal(sheetDoneMoneyWords(sheetDoneMoney(seen.changes)),'1 made Present, tentative loss ₹1,341 · 1 made Present with the trip card at another site, nil · 1 made Absent, tentative profit ₹1,100');
});

test('a purple line made Present is taken back whole: a tick on either of its two changes takes both back',async()=>{
 const sent=[];
 const {db,pool,changes,otps,clock,all,ask,orange,purple,entries}=await fixture({sendPdf:async request=>{sent.push(request);return request.logins;},telegramPeople:async()=>['site.hr']});
 const first=await ask([purple,orange]);
 await changes.sheetVerify({id:first.id,otp:otps[0].otp,scope:all,actor:'asha.mis'});
 const list=(await changes.sheetList({site,from:date,to:date,scope:all})).changes;
 assert.deepEqual(list.map(c=>[c.employeeId,c.site,c.mark,c.where]).sort(),[['CMPL101','Sasti OC','present','here'],['CMPL103','Majri OC','absent','away'],['CMPL103','Sasti OC','present','here']]);
 // Only the duty at the other site is ticked: the Present entry here goes back with it, as one line.
 clock.now+=2*60000;
 const back=await ask([{changeId:list.find(c=>c.where==='away').id}]);
 assert.equal(back.lines,1);
 assert.match(otps.at(-1).message,/1 line · Sasti OC\n1 taken back\n/);
 assert.match(otps.at(-1).message,/CMPL103 Driver Three · taken back .*duty at Majri OC counted again/);
 const done=await changes.sheetVerify({id:back.id,otp:otps.at(-1).otp,scope:all,actor:'asha.mis'});
 assert.deepEqual([done.present,done.absent,done.back],[0,0,1]);
 assert.deepEqual((await entries()).map(e=>e.employee),[21],'only the Present entry of the orange line is left');
 assert.deepEqual(await readHrAbsences(pool,{from:date,to:date}),[],'the duty at Majri OC is counted again');
 assert.deepEqual((await changes.sheetList({site,from:date,to:date,scope:all})).changes.map(c=>c.employeeId),['CMPL101']);
 // Its result names the other site, in one line of one colour (the line is purple again).
 const record=sheetResultRecord((await db.query('SELECT * FROM mis_site_sheet_otp_changes WHERE id=$1',[back.id])).rows[0]);
 assert.deepEqual(record.lines.map(l=>[l.employeeId,l.mark,l.undo,l.kind,l.awaySite]),[['CMPL103','card','present','away','Majri OC']]);
 const part=sheetResultPart(record,'en');
 assert.deepEqual(part.tables[0].rows[0].slice(5),[{chip:[SHEET_TONE_HEX.purple,SHEET_TONE_HEX.purple],text:'Purple'},'Back: was A → P']);
 assert.deepEqual(part.tables.map(t=>t.title),['Lines changed','Taken back: the duty at the other site is counted again']);
 assert.deepEqual(part.tables[1].rows,[[1,'10-11-2026','CMPL103','Driver Three','Majri OC']]);
 assert.match(sent.at(-1).caption,/\n1 taken back\n/);
 // Both of its changes ticked: still one line, never "ticked twice".
 clock.now+=2*60000;
 const again=await ask([purple]);
 await changes.sheetVerify({id:again.id,otp:otps.at(-1).otp,scope:all,actor:'asha.mis'});
 const pair=(await changes.sheetList({site,from:date,to:date,scope:all})).changes.filter(c=>c.employeeId==='CMPL103');
 assert.deepEqual(pair.map(c=>c.paired),[true,true]);
 clock.now+=2*60000;
 const both=await ask(pair.map(c=>({changeId:c.id})));
 assert.equal(both.lines,1);
 assert.equal((await changes.sheetVerify({id:both.id,otp:otps.at(-1).otp,scope:all,actor:'asha.mis'})).back,1);
 assert.deepEqual((await entries()).map(e=>e.employee),[21]);
 assert.deepEqual(await readHrAbsences(pool,{from:date,to:date}),[]);
});

test('the result of a change: one PDF, the English page then the Hindi page, two colours on every line and no rupee figure',async()=>{
 const sent=[];
 const {db,changes,otps,all,ask,orange,blue,purple}=await fixture({sendPdf:async request=>{sent.push(request);return request.logins;},telegramPeople:async()=>['site.hr'],buildSheetPdf:buildSheetChangeResultPdf});
 // Salary lines exist: none of their figures may reach this PDF, which goes to people who may not see salary.
 await db.exec(SALARY_SCHEMA);await db.query(SALARY_LINES);
 const asked=await ask([orange,blue,purple]);
 await changes.sheetVerify({id:asked.id,otp:otps[0].otp,scope:all,actor:'asha.mis'});
 const record=sheetResultRecord((await db.query('SELECT * FROM mis_site_sheet_otp_changes WHERE id=$1',[asked.id])).rows[0]);
 assert.deepEqual(record.lines.map(l=>[l.employeeId,l.shift,l.mark,l.kind,l.awaySite,l.otherSite]),[['CMPL101','S1','present','noCard','',false],['CMPL102','S1','absent','card','',false],['CMPL103','S2','present','away','Majri OC',false]]);
 assert.deepEqual(record.counts,{present:2,absent:1,back:0});
 assert.deepEqual([record.site,record.askedBy,record.askedLogin,record.enteredBy,record.sanctionedBy,record.requestId,record.reason],['Sasti OC','Asha','asha.mis','asha.mis','Mohit Chadda / Manish Chadda',asked.id,'Verified by the shift in-charge']);
 assert.deepEqual([...SHEET_RESULT_LANGUAGES],['en','hi']);
 const {en,hi}=sheetResultParts(record);
 assert.equal(en.title,'Pulse-II · Site Sheet vs Trip Card · attendance changed');assert.equal(en.subtitle,'Sasti OC · 2 made Present · 1 made Absent');
 assert.equal(hi.title,'Pulse-II · साइट शीट बनाम ट्रिप कार्ड · हाज़िरी बदली गई');assert.equal(hi.subtitle,'Sasti OC · 2 प्रेज़ेंट किए गए · 1 एब्सेंट किया गया');
 // The same lines in both languages; the Colour cell is two squares and their names.
 assert.deepEqual(en.tables[0].rows.map(r=>[r[1],r[2],r[3],r[4],r[5].text,r[5].chip,r[6]]),[
  ['10-11-2026','A','CMPL101','Driver One','Orange / black',[SHEET_TONE_HEX.orange,SHEET_TONE_HEX.black],'A → P'],
  ['10-11-2026','A','CMPL102','Driver Two','Blue / green',[SHEET_TONE_HEX.blue,SHEET_TONE_HEX.green],'P → A'],
  ['10-11-2026','B','CMPL103','Driver Three','Purple / black',[SHEET_TONE_HEX.purple,SHEET_TONE_HEX.black],'A → P']]);
 assert.deepEqual(hi.tables[0].rows.map(r=>[r[3],r[5].text,r[5].chip,r[6]]),[['CMPL101','नारंगी / काला',[SHEET_TONE_HEX.orange,SHEET_TONE_HEX.black],'A → P'],['CMPL102','नीला / हरा',[SHEET_TONE_HEX.blue,SHEET_TONE_HEX.green],'P → A'],['CMPL103','बैंगनी / काला',[SHEET_TONE_HEX.purple,SHEET_TONE_HEX.black],'A → P']]);
 assert.deepEqual(en.tables[1].rows,[[1,'10-11-2026','CMPL103','Driver Three','Majri OC']]);assert.deepEqual(hi.tables[1].rows,en.tables[1].rows);
 assert.deepEqual([en.facts.length,en.notes.length,en.tables.length],[hi.facts.length,hi.notes.length,hi.tables.length],'the Hindi part says everything the English part says');
 assert.ok(en.notes.includes('Reason: Verified by the shift in-charge')&&hi.notes.includes('कारण: Verified by the shift in-charge'));
 assert.equal(sheetResultPart(record,'xx').title,en.title,'a language not known is written in English');
 for(const part of [en,hi,{caption:sheetResultCaption(record)}])assert.ok(!NO_RUPEES.test(JSON.stringify(part)),'no rupee figure');
 assert.equal(sheetResultFileName(record),'Site-Sheet-Change-Sasti-OC-2026-12-06-1130.pdf');
 // The PDF as it is sent: one file, page 1 in English, page 2 in Hindi.
 assert.equal(sent.length,1);
 const pdf=sent[0].buffer;
 assert.equal(pdf.subarray(0,5).toString(),'%PDF-');assert.ok(pdf.length<200*1024,`${pdf.length} bytes`);
 const pages=await pdfText(pdf);
 assert.equal(pages.length,2);
 for(const words of ['Site Sheet vs Trip Card','attendance changed','Sasti OC','Mohit Chadda / Manish Chadda','Asha','CMPL101','Driver One','Orange / black','Blue / green','Purple / black','A -> P','P -> A','Majri OC','Verified by the shift in-charge','Page 1 of 2'])assert.ok(pages[0].includes(words),'page 1: '+words);
 assert.ok(!/[ऀ-ॿ]/.test(pages[0]),'page 1 is English');
 assert.ok((pages[1].match(/[ऀ-ॿ]/g)||[]).length>200,'page 2 is Hindi');
 for(const words of ['CMPL101','Driver One','CMPL103','Majri OC','Page 2 of 2'])assert.ok(pages[1].includes(words),'page 2: '+words);
 assert.ok(pages.every(text=>!NO_RUPEES.test(text)),'no rupee figure in the PDF');
});

test('a result of many lines: its table runs over the pages and says so in the language of the page',async()=>{
 // Found on the run of a real month (Gauri Pauni OC (2nd), November 2026, 100 lines in one OTP): the Hindi pages said
 // "(continued)" in English above the table.
 const ops=Array.from({length:70},(_,i)=>({mark:'present',kind:'noCard',where:'here',site:'Sasti OC',siteKey:'sasti ob',date:'2026-11-'+String(1+i%30).padStart(2,'0'),shift:'S1',person:String(500+i),employeeId:'CMPL'+(500+i),name:'Driver '+(500+i)}));
 const record=sheetResultRecord({id:'00000000-0000-4000-8000-000000000070',site:'Sasti OC',reason:'Verified by the shift in-charge',ops,requested_by:'asha.mis',requested_name:'Asha',requested_at:'2026-12-06T06:00:00Z',
  sent_to:['mohitchadda','manishchadda'],used_by:'asha.mis',used_at:'2026-12-06T06:05:00Z'});
 assert.deepEqual([record.lines.length,record.counts.present],[70,70]);
 assert.deepEqual([sheetResultPart(record,'en').continued,sheetResultPart(record,'hi').continued],['continued','जारी']);
 const pages=await pdfText(await buildSheetChangeResultPdf(record)),hindi=pages.map(text=>(text.match(/[\u0900-\u097f]/g)||[]).length>10),first=hindi.indexOf(true);
 assert.ok(pages.length>=4&&first>=2,'more than one page a language');
 assert.ok(hindi.slice(0,first).every(page=>!page)&&hindi.slice(first).every(Boolean),'the English pages first, the Hindi pages after them');
 const squeezed=pages.map(text=>text.replace(/\s+/g,''));
 assert.ok(squeezed.slice(1,first).every(text=>text.includes('Lineschanged(continued)')),'English pages: (continued)');
 assert.ok(squeezed.slice(first+1).every(text=>text.includes('(जारी)')&&!text.includes('(continued)')),'Hindi pages: (जारी), never the English word');
 // Every line is in both languages, and the heading of each language is on its first page only.
 for(const part of [squeezed.slice(0,first).join(''),squeezed.slice(first).join('')])assert.ok(ops.every(op=>part.includes(op.employeeId)));
 assert.ok(!squeezed[0].includes('(continued)')&&!squeezed[first].includes('(जारी)'));
 assert.ok(pages.every(text=>!NO_RUPEES.test(text)));
});

test('the result PDF goes after every change, to everyone on the MIS Telegram bot; a PDF that fails undoes nothing',async()=>{
 // No list from the server: the logins are read from mis_telegram_links. Made Absent only still sends the result.
 const sent=[];
 const {db,changes,otps,clock,all,ask,blue}=await fixture({sendPdf:async request=>{sent.push(request);return request.logins;},links:['site.hr','office.hr','director.one']});
 const first=await ask([blue]);
 const done=await changes.sheetVerify({id:first.id,otp:otps[0].otp,scope:all,actor:'asha.mis'});
 assert.deepEqual([done.present,done.absent,done.back],[0,1,0]);
 assert.equal(sent.length,1);
 assert.deepEqual([...sent[0].logins].sort(),['director.one','office.hr','site.hr']);assert.deepEqual([...done.resultSentTo].sort(),['director.one','office.hr','site.hr']);
 assert.match(sent[0].caption,/\n1 made Absent\n/);assert.match(sent[0].caption,/\n1 एब्सेंट किया गया\n/);
 // A take back sends its result too, under its own request.
 clock.now+=2*60000;
 const list=(await changes.sheetList({site,from:date,to:date,scope:all})).changes;
 const back=await ask(list.map(c=>({changeId:c.id})));
 await changes.sheetVerify({id:back.id,otp:otps.at(-1).otp,scope:all,actor:'asha.mis'});
 assert.equal(sent.length,2);
 assert.equal(sent[1].eventKey,'site-sheet-change-result:'+back.id);assert.notEqual(sent[1].eventKey,sent[0].eventKey);
 assert.match(sent[1].caption,/\n1 taken back\n/);assert.match(sent[1].caption,/\n1 वापस लिया गया\n/);
 const record=sheetResultRecord((await db.query('SELECT * FROM mis_site_sheet_otp_changes WHERE id=$1',[back.id])).rows[0]);
 assert.deepEqual(record.lines.map(l=>[l.employeeId,l.mark,l.undo,l.kind]),[['CMPL102','card','absent','card']]);
 const part=sheetResultPart(record,'en');
 assert.deepEqual(part.tables[0].rows[0].slice(5),[{chip:[SHEET_TONE_HEX.blue,SHEET_TONE_HEX.blue],text:'Blue'},'Back: was P → A']);
 assert.ok(part.notes.includes('Taken back: attendance is again what the trip cards say.'));
 assert.equal(sheetResultPart(record,'hi').tables[0].rows[0][6],'वापस: पहले P → A');
 // Nobody has connected the bot: the people every critical OTP result goes to.
 const none=[],other=await fixture({sendPdf:async request=>{none.push(request);return request.logins;}});
 const asked=await other.ask([other.orange]);
 await other.changes.sheetVerify({id:asked.id,otp:other.otps[0].otp,scope:other.all,actor:'asha.mis'});
 assert.deepEqual(none.map(request=>request.logins),[['mohitchadda','manishchadda','rohitkarade']]);
 // Two logins connected from one Telegram chat (one phone): that chat gets the PDF once, not twice.
 const one=[],shared=await fixture({sendPdf:async request=>{one.push(request);return request.logins;},links:['site.hr',['office.hr','chat-site.hr'],'director.one']});
 const again=await shared.ask([shared.orange]);
 const told=await shared.changes.sheetVerify({id:again.id,otp:shared.otps[0].otp,scope:shared.all,actor:'asha.mis'});
 assert.deepEqual(one.map(request=>request.logins),[['director.one','office.hr']]);assert.deepEqual(told.resultSentTo,['director.one','office.hr']);
 // A PDF that cannot be built or sent never undoes the change.
 for(const broken of [{sendPdf:async()=>{throw new Error('Telegram is down');}},{sendPdf:async request=>request.logins,buildSheetPdf:async()=>{throw new Error('no font');}}]){
  const f=await fixture({telegramPeople:async()=>['site.hr'],...broken});
  const third=await f.ask([f.orange]);
  const made=await f.changes.sheetVerify({id:third.id,otp:f.otps[0].otp,scope:f.all,actor:'asha.mis'});
  assert.deepEqual([made.present,made.resultSentTo],[1,[]]);
  assert.equal((await f.entries()).length,1);
 }
 // The server hands over no list of its own: the bot's table is the list.
 const server=source('server.mjs');
 assert.match(server,/createHrAttendanceChange\(\{pool,approvers:\(\)=>attendanceApproval\.approvers\(\),sendPdf:sendSanctionResultPdf,/);
 assert.ok(!server.includes('telegramPeople'));
});

// Draws the real list of changes with a stand-in for the app's ReportSection that keeps its rule: children are drawn IN
// PLACE OF the table (so the legend must be its controls, never its children).
async function changeScreen(){
 const code=(await transformWithOxc(source('src/site-sheet-otp-change.jsx').replace(/^import .*;\r?\n/gm,'').replace(/^export /gm,''),'site-sheet-otp-change.jsx',{jsx:{runtime:'classic'}})).code;
 const env={React,dmy,kindLabel,...rules,employeeNumber,CORRECTION_OTP_NAME,formatDisplayDateTime,sheetApi:async()=>({})};
 const parts=new Function(...Object.keys(env),code+'\n;return {ChangesMade,DualChip,DoneMoneyLine,OtpChangeDialog};')(...Object.values(env));
 const h=React.createElement;
 const ReportSection=({title,rows=[],columns=[],controls=null,emptyMessage,children})=>h('section',{'data-title':title},h('h2',null,title),controls,
  children||h('table',null,h('thead',null,h('tr',null,columns.map(column=>h('th',{key:column.key},column.label)))),
   h('tbody',null,rows.length?rows.map((row,index)=>h('tr',{key:index},columns.map(column=>h('td',{key:column.key},column.render?column.render(row):String(column.value(row)))))):h('tr',null,h('td',null,emptyMessage)))));
 return {ask:props=>renderToStaticMarkup(h(parts.OtpChangeDialog,{session:{},site:'Sasti OC',onDone(){},onCancel(){},...props})),
  draw:props=>renderToStaticMarkup(h(parts.ChangesMade,{ReportSection,site:'Sasti OC',period:'10-11-2026 to 10-11-2026',ticked:{},onTick(){},onTakeBack(){},...props})),
  total:changes=>renderToStaticMarkup(h(parts.DoneMoneyLine,{changes}))};
}
test('the list of changes as drawn: two colours on every change, the legend above the table, amounts only for salary logins',async()=>{
 const {draw,total}=await changeScreen();
 const base={reason:'Verified by the shift in-charge',by:'Asha',otpFrom:'Mohit Chadda / Manish Chadda',at:'2026-12-06T06:00:00.000Z',date,shift:'S1'};
 const changes=[{...base,id:'a',site:'Sasti OC',employeeId:'CMPL101',employeeName:'Driver One',mark:'present',kind:'noCard',where:'here',rate:1341},
  {...base,id:'b',site:'Sasti OC',employeeId:'CMPL102',employeeName:'Driver Two',mark:'absent',kind:'card',where:'here',rate:1100},
  {...base,id:'c',site:'Sasti OC',employeeId:'CMPL103',employeeName:'Driver Three',mark:'present',kind:'away',where:'here',paired:true,rate:0,shift:'S2'},
  {...base,id:'d',site:'Majri OC',employeeId:'CMPL103',employeeName:'Driver Three',mark:'absent',kind:'away',where:'away',paired:true,rate:0,shift:'S2'},
  {...base,id:'e',site:'Sasti OC',employeeId:'CMPL104',employeeName:'Driver Four',mark:'present',kind:'uncounted',where:'here',rate:0,shift:'S3'}];
 const plain=draw({changes});
 assert.match(source('src/main.jsx'),/\{children \|\| \(\s*<TableViewport className="reports-detail-table emptytable">/,'the app\'s ReportSection draws its children in place of its table: the stand-in here does the same');
 assert.doesNotMatch(source('src/site-sheet-otp-change.jsx'),/<\/ReportSection>/,'so the list hands it no children');
 assert.match(plain,/<table>/,'the list is on the page');
 assert.ok(plain.indexOf('ssc-dual-legend')>0&&plain.indexOf('ssc-dual-legend')<plain.indexOf('<table>'),'the legend is above the list');
 for(const item of SHEET_TONE_LEGEND)assert.ok(plain.slice(0,plain.indexOf('<table>')).includes(`<span>${item.text}</span>`),item.text);
 // Each change: the colour of its line, then black with P (made Present) or green with A (made Absent).
 const chip=(from,to,letter,label)=>`<span class="ssc-dual" title="${label}"><i class="ssc-dual-${from}" aria-hidden="true"></i><i class="ssc-dual-${to}" aria-hidden="true">${letter}</i><span>${label}</span></span>`;
 const body=plain.slice(plain.indexOf('<tbody>'));
 for(const [from,to,letter,label] of [['orange','black','P','Orange / black'],['blue','green','A','Blue / green'],['purple','black','P','Purple / black'],['pink','black','P','Red / black']])assert.ok(body.includes(chip(from,to,letter,label)),label);
 assert.equal(body.split('class="ssc-dual-purple"').length-1,2,'both changes of a purple line carry purple / black');
 assert.match(plain,/<th>Tick<\/th><th>Colour<\/th><th>Date<\/th>/);
 assert.ok(!plain.includes('Tentative amount')&&!plain.includes('₹'),'no rupee figure for a login that may not see salary');
 // A login that may see salary: the amount of each change, and what the changes made come to.
 const priced=draw({changes,money:true});
 for(const words of ['<th>Tentative amount</th>','Loss ₹1,341','Profit ₹1,100','Nil: paid once, here or there','With the line made Present','No salary line'])assert.ok(priced.includes(words),words);
 const line=total(changes);
 assert.ok(line.includes('<b>Changed with the Director OTP:</b> 2 made Present, tentative loss ₹1,341 · 1 made Present with the trip card at another site, nil · 1 made Absent, tentative profit ₹1,100 · 1 with no salary line, not counted'),line);
 assert.equal(total([]),'');
 // Where it is on the page: only in the list under the steps (his choice). Steps 1 to 3 are as they were.
 const page=source('src/site-sheet-trip-card.jsx'),css=source('src/site-sheet-trip-card.css');
 assert.ok(!page.includes('DualChip')&&!page.includes('ssc-dual'),'Steps 1 to 3 carry no second colour');
 assert.match(page,/\{made\.money&&made\.list\.length>0&&<DoneMoneyLine changes=\{made\.list\}\/>\}/);
 assert.match(page,/<ChangesMade [^>]*changes=\{made\.list\} money=\{made\.money\}/);
 assert.match(page,/The result PDF \(English and Hindi\) is sent to /);
 for(const name of ['orange','pink','purple','blue','black','green'])assert.ok(css.includes(`.ssc-dual-${name}{background:${SHEET_TONE_HEX[name]}}`),'the screen and the PDF use the same '+name);
});

// Owner, 6 Dec 2026 ("no detail of driver given from the sheet or from pulse-2"): the OTP window listed only how many
// lines it changes. It names every person, date and shift, the sheet beside Pulse-II, before the OTP is asked.
test('the OTP window lists the people, dates and shifts it changes',async()=>{
 const {ask}=await changeScreen();
 const line=(id,name,kind,extra={})=>({row:2,id,name,pulseName:name,designation:'TIPPER DRIVER',kind,date:'2026-11-10',shift:'S1',sheetSays:'P',pulseSays:'No trip card',books:'',site:'Sasti OC',...extra});
 const present=ask({to:'P',lines:[line('CMPL902001','RAM DRIVER','noCard'),line('CMPL902002','SHYAM DRIVER','noCard',{date:'2026-11-11',shift:'S2'})]});
 assert.match(present,/class="ssc-ask ssc-ask-wide"/);
 assert.ok(present.includes('The people this OTP changes · 2'));
 for(const words of ['<td>CMPL902001</td><td>RAM DRIVER</td><td>TIPPER DRIVER</td><td>10-11-2026</td><td>Shift A</td><td>P</td><td>No trip card</td>','<td>CMPL902002</td><td>SHYAM DRIVER</td><td>TIPPER DRIVER</td><td>11-11-2026</td><td>Shift B</td>','<b>Present</b>'])assert.ok(present.includes(words),words);
 const absent=ask({to:'A',lines:[line('CMPL902003','HARI DRIVER','card',{sheetSays:'A',pulseSays:'Duty in Shift A',books:'TC-77'})]});
 assert.ok(absent.includes('<td>A</td><td>Duty in Shift A</td><td>TC-77</td><td><b>Absent</b></td>'));
 const back=ask({to:'back',changes:[{id:'c1',employeeId:'CMPL902001',employeeName:'RAM DRIVER',date:'2026-11-10',shift:'S1',site:'Sasti OC',mark:'present',sheetKind:'noCard'}]});
 assert.ok(back.includes('The changes this OTP takes back · 1')&&back.includes('<td>CMPL902001</td><td>RAM DRIVER</td><td>10-11-2026</td><td>Shift A</td>'));
});
