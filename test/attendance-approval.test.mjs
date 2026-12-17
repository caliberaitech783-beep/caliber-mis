// Owner, 27 Nov 2026: trip card batches up to 20 Nov 2026 are approved day by day for every site, by
// Level 1 Site HR → Level 2 Office HR → Level 3 RHR → Level 4 Directors, and then locked. One Telegram message
// per site, day and approver with Approve / Send back, or the same from Masters › Attendance approval.
// Owner, 28 Nov 2026 ("make it summary"): one Telegram message per approver, site and level with every day due, each
// day with its own Approve / Send back row; a tap takes away only that day's row.
//   - a day starts at Site HR only when every batch of that date is closed;
//   - only the approvers of that level and site may act; RHR is per region, Directors for all sites;
//   - Send back (with a reason, on Telegram the next message) returns the day to the batch creators; a batch
//     reopened and closed again puts it back at Site HR;
//   - a locked day's batches cannot be reopened and its cards and Present entries cannot change.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {APPROVAL_LEVELS,LOCKED_LEVEL,isFrozenLevel,summaryButtons,unlockDay,approvalUntil,approversFor,groupDays,reconcileDay,approveDay,sendBackDay,normalScope,parseCallback,approvalMessage,approvalSummaryMessages,SUMMARY_DAYS_PER_MESSAGE,nextKeyboard,
 withNoWorkDays,noBatchDates,markNoWorkDay,summaryDayLine,dayHistory,earlierWaiting,heldBy,orderRefusal,siteKey as siteKeyOf} from '../shared/attendance-approval.mjs';
import {createAttendanceApproval} from '../server/routes/attendance-approval.mjs';
import {describeServerError} from '../server/middleware/server-error-response.mjs';
import {misRequestAllowed,misPageAllowed} from '../shared/mis-application-access.mjs';

const source=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const APPROVERS=[
 {level:1,scope:'Sasti OC',login:'sasti.hr'},{level:1,scope:'Majri OC',login:'majri.hr'},
 {level:2,scope:'*',login:'office.hr'},{level:3,scope:'WCL',login:'rhr.wcl'},{level:3,scope:'NCL',login:'rhr.ncl'},{level:4,scope:'*',login:'director.one'},
];

test('the window runs from 1 Nov to 31 Dec 2026 unless the setting moves it',()=>{
 assert.equal(approvalUntil({}),'2026-12-31');
 assert.equal(approvalUntil({ATTENDANCE_APPROVAL_UNTIL:'2026-11-30'}),'2026-12-31','the obsolete production override cannot hide December');
 assert.equal(approvalUntil({ATTENDANCE_APPROVAL_UNTIL:'2026-11-25'}),'2026-11-25');
 assert.equal(approvalUntil({ATTENDANCE_APPROVAL_UNTIL:'2027-01-31'}),'2027-01-31');
 assert.equal(approvalUntil({ATTENDANCE_APPROVAL_UNTIL:'soon'}),'2026-12-31');
 assert.deepEqual(APPROVAL_LEVELS.map(l=>l.label),['Site HR','Office HR','RHR','Directors']);
});

test('Attendance Approval has a month selector and filters its day lists to that month',()=>{
 const screen=source('src/attendance-approval.jsx');
 assert.match(screen,/aria-label="Attendance approval month"/);
 assert.match(screen,/day\.date\.startsWith\(activeMonth\)/);
 assert.match(screen,/months\.includes\(indiaMonth\(\)\)/);
});

test('approvers: Site HR per site, RHR per region, Directors for all sites',()=>{
 assert.deepEqual(approversFor(APPROVERS,'Sasti OB',1),['sasti.hr']);
 assert.deepEqual(approversFor(APPROVERS,'Sasti OC',3),['rhr.wcl']);
 assert.deepEqual(approversFor(APPROVERS,'Jayant OC',3),['rhr.ncl']);
 assert.deepEqual(approversFor(APPROVERS,'Jayant OC',1),[]);
 assert.deepEqual(approversFor(APPROVERS,'Dudhichua OC',4),['director.one']);
 assert.equal(normalScope('wcl'),'WCL');assert.equal(normalScope('*'),'*');assert.equal(normalScope('nowhere'),'');
});

test('a day is one site and date, ready only when every batch is closed',()=>{
 const days=groupDays([
  {id:'a',site:'Sasti OC',reportDate:'2026-11-18',shift:'Shift I',closedAt:'2026-11-19T01:00:00Z',createdBy:'maker1'},
  {id:'b',site:'SASTI OB',reportDate:'2026-11-18',shift:'Shift II',closedAt:'2026-11-19T02:00:00Z',createdBy:'maker2'},
  {id:'c',site:'Sasti OC',reportDate:'2026-11-19',shift:'Shift I',closedAt:null,createdBy:'maker1'},
 ]);
 assert.equal(days.length,2);
 assert.equal(days[0].batches.length,2);assert.equal(days[0].ready,true);assert.deepEqual(days[0].creators,['maker1','maker2']);
 assert.equal(days[1].ready,false);
});

test('the levels in order, a send back and a corrected day',()=>{
 const at='2026-11-27T10:00:00Z';
 const day={ready:true,signature:'a:0:x'};
 const first=reconcileDay(null,day,{at}).state;
 assert.equal(first.level,1);assert.equal(isFrozenLevel(first.level),false);
 // Only Site HR sends back; from Office HR on the day is frozen (owner, 29 Nov 2026).
 const back=sendBackDay(first,{login:'sasti.hr',at,reason:'Night duty of 3 drivers missing'});
 assert.equal(back.status,'sent_back');assert.equal(back.level,1);
 assert.throws(()=>approveDay(back,{login:'x',at}),/sent back/);
 assert.throws(()=>sendBackDay(first,{login:'x',at,reason:'no'}),/Write why/);
 let state=first;
 for(let level=1;level<=3;level++){state=approveDay(state,{login:'p'+level,at});assert.equal(state.level,level+1);assert.equal(isFrozenLevel(state.level),true);
  assert.throws(()=>sendBackDay(state,{login:'p',at,reason:'Night duty of 3 drivers missing'}),/frozen since Site HR approved it[\s\S]*Director/);}
 assert.equal(reconcileDay(back,day,{at}).changed,false,'unchanged batches: still sent back');
 const fixed=reconcileDay(back,{ready:true,signature:'a:1:y'},{at}).state;
 assert.equal(fixed.status,'waiting');assert.equal(fixed.level,1);assert.equal(fixed.corrected,true);
 const locked=approveDay(state,{login:'director.one',at});
 assert.equal(locked.level,LOCKED_LEVEL);assert.equal(locked.status,'locked');
 assert.equal(reconcileDay(locked,{ready:false,signature:'z'},{at}).changed,false,'a locked day never moves');
 assert.deepEqual(parseCallback('att:0123456789abcdef:a'),{id:'0123456789abcdef',action:'approve'});
 assert.equal(parseCallback('emd:0123456789abcdef:a'),null);
 assert.match(approvalMessage({site:'Sasti OC',region:'WCL',date:'2026-11-18',level:3,batches:[{shift:'Shift I'}]}),/LEVEL 3 · RHR.*\(WCL\)[\s\S]*18-11-2026/);
});

// extra(sent) → more options for createAttendanceApproval (a slower Telegram, for the speed tests).
const fixture=async(extra=()=>({}))=>{
 const db=new PGlite();
 await db.exec(`
  CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB);
  CREATE TABLE mis_telegram_links(login_name TEXT,chat_id TEXT);
  CREATE TABLE mis_vlb_batches(id TEXT PRIMARY KEY,site TEXT,book_date DATE,shift TEXT,closed_at TIMESTAMPTZ,closure_revision INT DEFAULT 0,
   creator_login TEXT,created_by TEXT,amendment_by TEXT,deleted_at TIMESTAMPTZ,archived_at TIMESTAMPTZ);
  CREATE TABLE mis_log_books(id BIGSERIAL PRIMARY KEY,book_type TEXT,book_date DATE,site TEXT,asset_id BIGINT,data JSONB,deleted_at TIMESTAMPTZ,card_key TEXT);
  CREATE TABLE mis_shift_attendance(book_date DATE,site TEXT,shift TEXT,employee_id BIGINT,reason TEXT);`);
 const logins=['sasti.hr','majri.hr','office.hr','rhr.wcl','rhr.ncl','director.one','maker1'];
 for(const login of logins){
  await db.query("INSERT INTO master_records(master_name,record_data) VALUES('Users & employees',$1)",[JSON.stringify({login,name:login.toUpperCase()})]);
  await db.query('INSERT INTO mis_telegram_links(login_name,chat_id) VALUES($1,$2)',[login,'chat-'+login]);
 }
 for(const [id,shift] of [['b1','Shift I'],['b2','Shift II'],['b3','Shift III']])
  await db.query("INSERT INTO mis_vlb_batches(id,site,book_date,shift,closed_at,creator_login) VALUES($1,'Sasti OC','2026-11-18',$2,'2026-11-19T00:00:00Z','maker1')",[id,shift]);
 await db.query("INSERT INTO mis_vlb_batches(id,site,book_date,shift,closed_at,creator_login) VALUES('b4','Sasti OC','2026-11-19','Shift I',NULL,'maker1')");
 await db.query("INSERT INTO mis_vlb_batches(id,site,book_date,shift,closed_at,creator_login) VALUES('b5','Sasti OC','2026-11-21','Shift I','2026-11-22T00:00:00Z','maker1')");
 await db.query(`INSERT INTO mis_log_books(book_type,book_date,site,asset_id,data) VALUES('vehicle','2026-11-18','Sasti OC',1,'{"employeeRecordId":"11"}'),('equipment','2026-11-18','sasti ob',2,'{"employeeRecordId":"12"}')`);
 await db.query("INSERT INTO mis_shift_attendance VALUES('2026-11-18','Sasti OC','Shift A',13,'VTC Training')");
 // node-postgres runs a parameterless text of several statements at once (the schema); PGlite's query does not.
 const query=(sql,params)=>/pg_(try_)?advisory/.test(sql)?Promise.resolve({rows:[{ok:true}]}):!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);
 const queries=[];
 const pool={query:(sql,params)=>{queries.push(String(sql));return query(sql,params);},connect:async()=>({query,release(){}})};
 const sent=[],texts=[];
 const otps=[],clock={now:Date.parse('2026-11-27T06:00:00Z')};
 const approval=createAttendanceApproval({pool,env:{ATTENDANCE_APPROVAL_UNTIL:'2026-11-20'},now:()=>clock.now,log:()=>{},quietMinutes:0,
  sendButtons:async(chatId,text,buttons)=>{sent.push({chatId,text,buttons});return true;},
  sendText:async(chatId,text,options)=>{texts.push({chatId,text,options});return true;},
  deliverOtp:async request=>{otps.push(request);return {sentTo:request.logins,channels:['telegram'],failures:[]};},...extra(sent)});
 await approval.ensure();
 for(const a of APPROVERS)await db.query('INSERT INTO mis_attendance_approvers(level,scope,login) VALUES($1,$2,$3)',[a.level,a.scope,a.login]);
 return {db,approval,sent,texts,otps,clock,queries};
};
// Telegram goes out after an approval has answered (29 Nov 2026): wait for it before looking at what was sent.
const tap=async(f,chat,action='a')=>{
 await f.approval.idle();
 const message=[...f.sent].reverse().find(m=>m.chatId===chat);
 assert.ok(message,'a message to '+chat);
 const data=message.buttons[0][action==='a'?0:1].callback_data;
 const answer=await f.approval.handleTelegramCallback({data,logins:[chat.replace('chat-','')],chatId:chat});
 await f.approval.idle();
 return answer;
};

test('a day climbs Site HR, Office HR, RHR, Directors and locks the day',async()=>{
 const f=await fixture();
 const run=await f.approval.reconcile();
 assert.equal(run.days,2,'21 Nov is outside the window');
 await f.approval.notifyDue();
 assert.deepEqual(f.sent.map(m=>m.chatId),['chat-sasti.hr'],'only the closed day, only to Site HR of Sasti OC');
 assert.match(f.sent[0].text,/📍 <b>SASTI OC<\/b>\n<b>1 day waiting<\/b> · 18-11-2026/);assert.match(f.sent[0].text,/<pre>Date    Present  People  Batches\n18-11         3       3  S1 S2 S3<\/pre>/);
 await f.approval.notifyDue();assert.equal(f.sent.length,1,'never sent twice');

 assert.match((await f.approval.handleTelegramCallback({data:f.sent[0].buttons[0][0].callback_data,logins:['majri.hr'],chatId:'chat-majri.hr'})).answer,/another login/);
 await assert.rejects(f.approval.act({site:'Sasti OC',date:'2026-11-18',action:'approve',login:'office.hr',source:'MIS'}),/Only Site HR of Sasti OC/);

 assert.match((await tap(f,'chat-sasti.hr')).answer,/^✅ 18-11: Approved\. Sent to Office HR/);
 assert.match((await tap(f,'chat-sasti.hr')).answer,/moved on/,'the old button is spent');
 assert.equal(f.sent.at(-1).chatId,'chat-office.hr');
 await tap(f,'chat-office.hr');
 assert.equal(f.sent.at(-1).chatId,'chat-rhr.wcl','RHR of the region, not of NCL');
 assert.match(f.sent.at(-1).text,/Site HR: SASTI\.HR/);
 await f.approval.act({site:'Sasti OC',date:'2026-11-18',action:'approve',login:'rhr.wcl',name:'RHR WCL',source:'MIS'});
 assert.match((await tap(f,'chat-director.one')).answer,/locked/);
 const day=(await f.db.query("SELECT level,status FROM mis_attendance_days WHERE book_date='2026-11-18'")).rows[0];
 assert.deepEqual(day,{level:LOCKED_LEVEL,status:'locked'});
 assert.ok(f.texts.some(t=>t.chatId==='chat-maker1'&&/locked/.test(t.text)),'the batch creator is told');

 // The lock: cards (every spelling of the site), Present entries and the batches of that day.
 const locked=async(sql,params)=>{const error=await f.db.query(sql,params).then(()=>null,e=>e);assert.ok(error,'refused: '+sql);assert.equal(error.code,'CA423');assert.equal(describeServerError(error).status,423);};
 await locked(`UPDATE mis_log_books SET data='{"employeeRecordId":"99"}' WHERE site='Sasti OC'`);
 await locked("DELETE FROM mis_log_books WHERE site='sasti ob'");
 await locked(`INSERT INTO mis_log_books(book_type,book_date,site,asset_id,data) VALUES('vehicle','2026-11-18','Sasti OC',3,'{}')`);
 await locked("UPDATE mis_vlb_batches SET closed_at=NULL WHERE id='b1'");
 await locked("INSERT INTO mis_shift_attendance VALUES('2026-11-18','Sasti OC','Shift I',14,'Present')");
 await f.db.query("UPDATE mis_log_books SET card_key='k' WHERE site='Sasti OC'");
 await f.db.query(`UPDATE mis_log_books SET data='{}' WHERE book_date='2026-11-19'`);
 await f.db.query("UPDATE mis_vlb_batches SET closed_at=NULL WHERE id='b5'");
 // Days that are not locked keep working: Present entries and cards are saved, changed and deleted as before.
 await f.db.query("INSERT INTO mis_shift_attendance VALUES('2026-11-19','Sasti OC','Shift I',14,'Present')");
 await f.db.query("UPDATE mis_shift_attendance SET reason='No work' WHERE book_date='2026-11-19'");
 await f.db.query("DELETE FROM mis_shift_attendance WHERE book_date='2026-11-19'");
 await f.db.query(`INSERT INTO mis_log_books(book_type,book_date,site,asset_id,data) VALUES('vehicle','2026-11-19','Sasti OC',3,'{}')`);
 await f.db.query("DELETE FROM mis_log_books WHERE book_date='2026-11-19'");
});

test('Send back takes the reason from the next Telegram message; a reopened and closed batch starts again at Site HR',async()=>{
 const f=await fixture();
 await f.approval.reconcile();await f.approval.notifyDue();
 assert.match((await tap(f,'chat-sasti.hr','b')).answer,/reason/);
 assert.equal(f.texts.at(-1).chatId,'chat-sasti.hr');assert.deepEqual(f.texts.at(-1).options,{reply_markup:{force_reply:true}});
 assert.equal(await f.approval.handleTelegramText({chatId:'chat-rhr.wcl',text:'hello',logins:['rhr.wcl']}),null,'other chats are not ours');
 assert.match((await f.approval.handleTelegramText({chatId:'chat-sasti.hr',text:'no',logins:['sasti.hr']})).reply,/Write why/);
 await tap(f,'chat-sasti.hr','b');
 assert.match((await f.approval.handleTelegramText({chatId:'chat-sasti.hr',text:'Night duty of 3 drivers missing',logins:['sasti.hr']})).reply,/sent back/);
 let day=(await f.db.query("SELECT level,status,sent_back FROM mis_attendance_days WHERE book_date='2026-11-18'")).rows[0];
 assert.equal(day.status,'sent_back');assert.equal(day.sent_back.reason,'Night duty of 3 drivers missing');
 await f.approval.idle();
 assert.ok(f.texts.some(t=>t.chatId==='chat-maker1'&&/sent back/.test(t.text)&&/Night duty/.test(t.text)));

 // The creator reopens a batch: not ready. Closes it again: back at Site HR, who gets a new message.
 await f.db.query("UPDATE mis_vlb_batches SET closed_at=NULL WHERE id='b3'");
 await f.approval.reconcile();
 assert.equal((await f.db.query("SELECT status FROM mis_attendance_days WHERE book_date='2026-11-18'")).rows[0].status,'not_ready');
 await f.db.query("UPDATE mis_vlb_batches SET closed_at='2026-11-27T05:00:00Z',closure_revision=1 WHERE id='b3'");
 await f.approval.reconcile();
 day=(await f.db.query("SELECT level,status,corrected FROM mis_attendance_days WHERE book_date='2026-11-18'")).rows[0];
 assert.deepEqual(day,{level:1,status:'waiting',corrected:true});
 const before=f.sent.length;await f.approval.notifyDue();
 assert.equal(f.sent.length,before+1);assert.equal(f.sent.at(-1).chatId,'chat-sasti.hr');assert.match(f.sent.at(-1).text,/S1 S2 S3 \*<\/pre>\n\* corrected after it was sent back/);

 // Owner, 29 Nov 2026: once Site HR approves, no batch of the day changes (not even closed again), so it stays at Office HR.
 await tap(f,'chat-sasti.hr');
 const refused=await f.db.query("UPDATE mis_vlb_batches SET closure_revision=2,closed_at='2026-11-27T05:30:00Z' WHERE id='b2'").then(()=>null,e=>e);
 assert.equal(refused?.code,'CA423');assert.match(refused.message,/frozen by attendance approval[\s\S]*Director/);
 await f.approval.reconcile();
 assert.equal((await f.db.query("SELECT level FROM mis_attendance_days WHERE book_date='2026-11-18'")).rows[0].level,2);
});

// Owner, 29 Nov 2026: "If b approves a, then any batch of a can not be edited, deleted by a and not even by b and similarly
// if c approves any batch of b or a then, a and b cannot edit or delete and if change has to happen then it is only director
// who can do it."
test('a day is frozen once Site HR approves it: no reopen, no card change, no Send back above Site HR',async()=>{
 const f=await fixture();
 await f.approval.reconcile();await f.approval.notifyDue();
 // Before Site HR approves, the batch maker may still reopen and change.
 await f.db.query("UPDATE mis_vlb_batches SET closed_at=NULL WHERE id='b1'");
 await f.db.query("UPDATE mis_vlb_batches SET closed_at='2026-11-19T00:00:00Z' WHERE id='b1'");
 await f.approval.reconcile();await f.approval.notifyDue();
 assert.match((await tap(f,'chat-sasti.hr')).answer,/Approved\. Sent to Office HR/);
 const frozen=async(sql)=>{const error=await f.db.query(sql).then(()=>null,e=>e);assert.equal(error?.code,'CA423','refused: '+sql);};
 await frozen("UPDATE mis_vlb_batches SET closed_at=NULL WHERE id='b1'");
 await frozen("DELETE FROM mis_vlb_batches WHERE id='b2'");
 await frozen("INSERT INTO mis_vlb_batches(id,site,book_date,shift,closed_at,creator_login) VALUES('b9','Sasti OC','2026-11-18','Shift IV',NULL,'maker1')");
 await frozen(`UPDATE mis_log_books SET data='{"employeeRecordId":"99"}' WHERE site='sasti ob'`);
 await frozen("INSERT INTO mis_shift_attendance VALUES('2026-11-18','Sasti OC','Shift I',14,'Present')");
 assert.equal((await f.approval.lockStatus({site:'Sasti OC',date:'2026-11-18'})).locked,true);
 assert.equal((await f.approval.lockStatus({site:'Sasti OC',date:'2026-11-18'})).final,false);
 // Office HR, RHR and Directors only approve: one button a day, and Send back is refused.
 const office=f.sent.at(-1);assert.equal(office.chatId,'chat-office.hr');
 assert.deepEqual(office.buttons.map(row=>row.map(b=>b.text)),[["✅ 18-11"]]);
 assert.match(office.text,/frozen since Site HR approved them[\s\S]*Director for the reopen OTP/);
 await assert.rejects(f.approval.act({site:'Sasti OC',date:'2026-11-18',action:'back',reason:'Night duty missing',login:'office.hr'}),/frozen since Site HR approved it/);
 assert.deepEqual(summaryButtons([{date:'2026-11-18',id:'0123456789abcdef'}],1).map(r=>r.length),[2],'Site HR keeps Send back');
 // A Send back button sent before the freeze answers that the day is frozen and changes nothing.
 const old=await f.db.query("SELECT id FROM mis_attendance_messages WHERE login='office.hr'");
 const answer=await f.approval.handleTelegramCallback({data:'att:'+old.rows[0].id+':b',logins:['office.hr'],chatId:'chat-office.hr'});
 assert.match(answer.answer,/^18-11: Frozen since Site HR approved it[\s\S]*Director/);
 assert.equal((await f.db.query("SELECT count(*)::int AS n FROM mis_attendance_reason_waits")).rows[0].n,0);
 // A day not approved by Site HR (19 Nov, batch open) is not frozen.
 await f.db.query("UPDATE mis_vlb_batches SET closed_at='2026-11-20T00:00:00Z' WHERE id='b4'");
 await f.db.query("UPDATE mis_vlb_batches SET closed_at=NULL WHERE id='b4'");
});

test('a day already past Site HR when the freeze came in is frozen by the next run',async()=>{
 const f=await fixture();
 await f.approval.reconcile();
 // As on live before 29 Nov 2026: the day waits at RHR with no lock line.
 await f.db.query("UPDATE mis_attendance_days SET level=3 WHERE book_date='2026-11-18'");
 await f.db.query("UPDATE mis_vlb_batches SET closure_revision=0 WHERE id='b1'");
 await f.approval.reconcile();
 const error=await f.db.query("UPDATE mis_vlb_batches SET closed_at=NULL WHERE id='b1'").then(()=>null,e=>e);
 assert.equal(error?.code,'CA423');
 const raws=(await f.db.query("SELECT site FROM mis_attendance_locked_sites WHERE book_date='2026-11-18' ORDER BY site")).rows.map(r=>r.site);
 assert.deepEqual(raws,['sasti ob','sasti oc'],'every spelling of the site');
 assert.equal((await f.db.query("SELECT level FROM mis_attendance_days WHERE book_date='2026-11-18'")).rows[0].level,3);
 assert.throws(()=>unlockDay({level:1,status:'waiting'},{login:'x',at:'now',reason:'Wrong driver on a card'}),/not frozen/);
});

test('the screen lists only the sites of the login; an administrator sees all and sets the approvers',async()=>{
 const f=await fixture();
 await f.approval.reconcile();
 assert.equal((await f.approval.overview({login:'majri.hr'})).days.length,0);
 const mine=await f.approval.overview({login:'sasti.hr'});
 assert.equal(mine.days.length,2);assert.equal(mine.days.find(d=>d.date==='2026-11-18').mine,true);
 assert.equal(mine.days.find(d=>d.date==='2026-11-19').status,'not_ready');
 assert.equal((await f.approval.overview({login:'nobody',admin:true})).days.length,2);
 await assert.rejects(f.approval.saveApprovers({list:[{level:1,scope:'Mars OC',login:'sasti.hr'}],login:'admin'}),/not a site/);
 await assert.rejects(f.approval.saveApprovers({list:[{level:1,scope:'Sasti OC',login:'ghost'}],login:'admin'}),/No MIS login/);
 const saved=await f.approval.saveApprovers({list:[{level:1,scope:'sasti oc',login:'Maker1'}],login:'admin'});
 assert.deepEqual(saved,[{level:1,scope:'Sasti OC',login:'maker1'}]);
 const detail=await f.approval.dayDetail({site:'Sasti OC',date:'2026-11-18'});
 assert.deepEqual({vlb:detail.summary.vlb,elb:detail.summary.elb,people:detail.summary.people,training:detail.summary.training},{vlb:1,elb:1,people:3,training:1});
});

test('every MIS login may reach the page and its routes; it is wired into the server and the Masters menu',()=>{
 const session={permissions:{separateMisCredentials:true,misDesktopAccess:[]}};
 assert.equal(misPageAllowed(session,'Attendance approval','desktop'),true);
 assert.equal(misRequestAllowed(session,{path:'/api/attendance-approval',method:'GET'}),true);
 assert.equal(misRequestAllowed(session,{path:'/api/attendance-approval/act',method:'POST'}),true);
 assert.equal(misRequestAllowed(session,{path:'/api/attendance-approval/approvers',method:'PUT'}),true);
 assert.equal(misRequestAllowed(session,{path:'/api/attendance-approval/act',method:'GET'}),false);
 const server=source('server.mjs'),main=source('src/main.jsx');
 assert.match(server,/attendanceApproval\.handleTelegramCallback\(input\)/);
 assert.match(server,/telegramCallbacks\.text=input=>attendanceApproval\.handleTelegramText\(input\)/);
 assert.match(main,/'Machine Roster','Attendance approval'/);
 assert.match(source('server/routes/mis-telegram.mjs'),/onText\(\{chatId,text/);
});

// Owner, 27 Nov 2026: an unlock with reason and OTP for a locked day (then the RHR's). Owner, 29 Nov 2026: "if change has
// to happen then it is only director who can do it": a frozen day (from Site HR's approval on) reopens with a Director's OTP.
test('a frozen day is reopened only with an OTP from a Director, then climbs the four levels again',async()=>{
 const f=await fixture();
 await f.approval.reconcile();await f.approval.notifyDue();
 for(const chat of ['chat-sasti.hr','chat-office.hr','chat-rhr.wcl','chat-director.one'])await tap(f,chat);
 const locked=await f.approval.lockStatus({site:'Sasti OB',date:'2026-11-18'});
 assert.equal(locked.locked,true);assert.equal(locked.final,true);assert.deepEqual(locked.directors,['director.one']);

 await assert.rejects(f.approval.requestUnlock({site:'Sasti OC',date:'2026-11-19',reason:'Wrong driver on a card',login:'maker1'}),/not frozen/);
 await assert.rejects(f.approval.requestUnlock({site:'Sasti OC',date:'2026-11-18',reason:'fix',login:'maker1'}),/at least 10/);
 const request=await f.approval.requestUnlock({site:'Sasti OC',date:'2026-11-18',reason:'Shift III card of DT-112 has the wrong driver',login:'maker1',name:'Maker One'});
 assert.deepEqual(f.otps.at(-1).logins,['director.one'],'only the Directors get the OTP, not RHR');
 assert.match(f.otps.at(-1).message,/Maker One asks to unlock Sasti OC · 18-11-2026 \(WCL\)[\s\S]*wrong driver[\s\S]*OTP \d{6}[\s\S]*Only a Director can reopen/);
 assert.equal(f.otps.at(-1).eventKey,'attendance-unlock-otp:'+request.id);
 await assert.rejects(f.approval.requestUnlock({site:'Sasti OC',date:'2026-11-18',reason:'Shift III card of DT-112 has the wrong driver',login:'maker1'}),/less than a minute/);
 const status=await f.approval.lockStatus({site:'Sasti OC',date:'2026-11-18'});
 assert.equal(status.request.id,request.id);assert.deepEqual(status.rhr,['director.one'],'old screens read rhr');

 await assert.rejects(f.approval.verifyUnlock({id:request.id,otp:f.otps.at(-1).otp,login:'rhr.wcl'}),/Only the person who asked, or a Director/);
 await assert.rejects(f.approval.verifyUnlock({id:request.id,otp:'000000',login:'maker1'}),/Wrong OTP. 4 attempts left/);
 await assert.rejects(f.db.query("UPDATE mis_vlb_batches SET closed_at=NULL WHERE id='b3'"),e=>e.code==='CA423','still locked before the right OTP');
 const unlocked=await f.approval.verifyUnlock({id:request.id,otp:f.otps.at(-1).otp,login:'maker1'});
 assert.equal(unlocked.status,'unlocked');
 await assert.rejects(f.approval.verifyUnlock({id:request.id,otp:f.otps.at(-1).otp,login:'maker1'}),/already used/);
 assert.ok(f.texts.some(t=>t.chatId==='chat-sasti.hr'&&/reopened<\/b> with the OTP of a Director \(director\.one\)/.test(t.text)),'Site HR is told');
 assert.equal((await f.approval.lockStatus({site:'Sasti OC',date:'2026-11-18'})).locked,false);
 await assert.rejects(f.approval.act({site:'Sasti OC',date:'2026-11-18',action:'approve',login:'sasti.hr'}),/reopened with the OTP of a Director/);

 // The batch is reopened, the card corrected, the batch closed: the day is back at Site HR, marked corrected.
 await f.db.query("UPDATE mis_vlb_batches SET closed_at=NULL WHERE id='b3'");
 await f.db.query(`UPDATE mis_log_books SET data='{"employeeRecordId":"21"}' WHERE site='Sasti OC'`);
 await f.approval.reconcile();
 await f.db.query("UPDATE mis_vlb_batches SET closed_at='2026-11-27T07:00:00Z',closure_revision=1 WHERE id='b3'");
 await f.approval.reconcile();
 const day=(await f.db.query("SELECT level,status,corrected,trail FROM mis_attendance_days WHERE book_date='2026-11-18'")).rows[0];
 assert.deepEqual({level:day.level,status:day.status,corrected:day.corrected},{level:1,status:'waiting',corrected:true});
 assert.ok(day.trail.some(t=>t.action==='unlocked'&&t.reason.includes('DT-112')&&t.approvedBy.includes('director.one')&&t.source==='OTP from a Director'));
 const before=f.sent.length;await f.approval.notifyDue();
 assert.equal(f.sent.length,before+1);assert.equal(f.sent.at(-1).chatId,'chat-sasti.hr');
});

test('a day frozen at Office HR (not yet locked) is reopened with a Director OTP too',async()=>{
 const f=await fixture();
 await f.approval.reconcile();await f.approval.notifyDue();
 await tap(f,'chat-sasti.hr');
 const status=await f.approval.lockStatus({site:'Sasti OC',date:'2026-11-18'});
 assert.deepEqual({locked:status.locked,final:status.final,levelLabel:status.levelLabel},{locked:true,final:false,levelLabel:'Office HR'});
 const request=await f.approval.requestUnlock({site:'Sasti OC',date:'2026-11-18',reason:'Shift III card of DT-112 has the wrong driver',login:'office.hr',name:'Office HR'});
 assert.deepEqual(f.otps.at(-1).logins,['director.one']);
 await f.approval.verifyUnlock({id:request.id,otp:f.otps.at(-1).otp,login:'director.one'});
 await f.db.query("UPDATE mis_vlb_batches SET closed_at=NULL WHERE id='b3'");
 assert.equal((await f.db.query("SELECT count(*)::int AS n FROM mis_attendance_locked_sites WHERE book_date='2026-11-18'")).rows[0].n,0);
});

test('one Director OTP reopens exactly the selected dates of one site',async()=>{
 const f=await fixture();
 await f.approval.reconcile();await f.approval.notifyDue();
 for(const chat of ['chat-sasti.hr','chat-office.hr','chat-rhr.wcl','chat-director.one'])await tap(f,chat);
 await f.db.query(`INSERT INTO mis_attendance_days(site_key,book_date,site,level,status,signature,trail,creators,locked_at)
  SELECT site_key,'2026-11-19',site,level,status,signature,trail,creators,locked_at FROM mis_attendance_days WHERE site_key='sasti ob' AND book_date='2026-11-18'`);
 await f.db.query("INSERT INTO mis_attendance_locked_sites(site,book_date) VALUES('sasti ob','2026-11-19')");
 const dates=['2026-11-18','2026-11-19'];
 const request=await f.approval.requestUnlock({site:'Sasti OC',dates,reason:'The selected dates contain cards with the wrong driver',login:'maker1',name:'Maker One'});
 assert.match(f.otps.at(-1).message,/2 selected dates: 18-11-2026, 19-11-2026/);
 const unlocked=await f.approval.verifyUnlock({id:request.id,otp:f.otps.at(-1).otp,login:'maker1'});
 assert.deepEqual(unlocked.dates,dates);
 const rows=(await f.db.query("SELECT book_date::text AS date,status FROM mis_attendance_days WHERE site_key='sasti ob' AND book_date=ANY($1::date[]) ORDER BY book_date",[dates])).rows;
 assert.deepEqual(rows,[{date:'2026-11-18',status:'unlocked'},{date:'2026-11-19',status:'unlocked'}]);
});

test('the OTP request and unlock are reachable for every MIS login, and the reopen window shows the Director OTP panel',()=>{
 const session={permissions:{separateMisCredentials:true,misDesktopAccess:[]}};
 assert.equal(misRequestAllowed(session,{path:'/api/attendance-approval/lock',method:'GET'}),true);
 assert.equal(misRequestAllowed(session,{path:'/api/attendance-approval/unlock',method:'POST'}),true);
 assert.equal(misRequestAllowed(session,{path:'/api/attendance-approval/unlock/verify',method:'POST'}),true);
 const dialog=source('src/vlb-reopen-dialog.jsx');
 assert.match(dialog,/<AttendanceUnlock session=\{session\} site=\{batch\.site\} date=\{batch\.report_date\}/);
 assert.match(dialog,/batch\.canReopen&&!dayLocked&&/,'Reopen batch waits for the unlock');
 assert.match(source("src/attendance-unlock.jsx"),/Send OTP request to Director/);
 assert.match(source('server.mjs'),/deliverOtp:request=>approvalOtpDelivery\.send\(request\)/);
});

// Owner, 27 Nov 2026: "send me the test message in telegram" → a "Send sample to my Telegram" button.
test('Send sample to my Telegram: only to the login\'s own chat, marked SAMPLE, buttons change nothing',async()=>{
 const f=await fixture();
 await assert.rejects(f.approval.sendSample({login:'nobody'}),/has not connected Telegram/);
 const result=await f.approval.sendSample({login:'Office.HR'});
 assert.deepEqual(result,{sent:1,site:'Sasti OC',date:'2026-11-18',realDay:true},'a real closed day is used');
 assert.equal(f.sent.length,1);assert.equal(f.sent[0].chatId,'chat-office.hr');
 assert.match(f.sent[0].text,/^🧪 <b>SAMPLE<\/b>[\s\S]*LEVEL 1 · SITE HR[\s\S]*SASTI OC<\/b>\n<b>1 day waiting<\/b> · 18-11-2026[\s\S]*\n18-11         3       3  S1 S2 S3/);
 assert.deepEqual(f.sent[0].buttons,[[{text:'✅ 18-11',callback_data:'atts:a'},{text:'↩ 18-11',callback_data:'atts:b'}]],'one date: no Approve all');
 assert.match((await f.approval.handleTelegramCallback({data:'atts:g',logins:['office.hr'],chatId:'chat-office.hr'})).answer,/Sample only: nothing was approved\. On a real message "Approve all" asks once more/);
 assert.equal(f.texts.at(-1).chatId,'chat-office.hr');assert.match(f.texts.at(-1).text,/SAMPLE[\s\S]*ATTENDANCE UNLOCK[\s\S]*OTP 123456/);
 assert.match((await f.approval.handleTelegramCallback({data:'atts:a',logins:['office.hr'],chatId:'chat-office.hr'})).answer,/Sample only: nothing was approved/);
 assert.match((await f.approval.handleTelegramCallback({data:'atts:b',logins:['office.hr'],chatId:'chat-office.hr'})).answer,/Sample only: nothing was sent back/);
 await assert.rejects(f.approval.sendSample({login:'office.hr'}),/less than 30 seconds/);
 f.clock.now+=31000;await f.approval.sendSample({login:'office.hr'});assert.equal(f.sent.length,2);
 assert.equal((await f.db.query('SELECT count(*)::int AS n FROM mis_attendance_days')).rows[0].n,0,'a sample saves no approval');
 assert.equal(misRequestAllowed({permissions:{separateMisCredentials:true,misDesktopAccess:[]}},{path:'/api/attendance-approval/sample',method:'POST'}),true);
 assert.match(source('src/attendance-approval.jsx'),/Send sample to my Telegram/);
});

test('one summary message per approver and site holds every day due; a tap approves its own day only',async()=>{
 const f=await fixture();
 for(const [id,date] of [['c17','2026-11-17'],['c20','2026-11-20']])
  await f.db.query("INSERT INTO mis_vlb_batches(id,site,book_date,shift,closed_at,creator_login) VALUES($1,'Sasti OC',$2,'Shift I','2026-11-21T00:00:00Z','maker1')",[id,date]);
 await f.db.query("INSERT INTO mis_vlb_batches(id,site,book_date,shift,closed_at,creator_login) VALUES('m18','Majri OC','2026-11-18','Shift I','2026-11-19T00:00:00Z','maker1')");
 await f.approval.reconcile();await f.approval.notifyDue();
 assert.deepEqual(f.sent.map(m=>m.chatId).sort(),['chat-majri.hr','chat-sasti.hr'],'one message per approver and site, not one per day');
 const sasti=f.sent.find(m=>m.chatId==='chat-sasti.hr');
 assert.match(sasti.text,/^<blockquote>🗓 <b>ATTENDANCE APPROVAL · LEVEL 1 · SITE HR<\/b>[\s\S]*\n📍 <b>SASTI OC<\/b>\n<b>3 days waiting<\/b> · 17-11 to 20-11-2026\n/,'the site name on top');
 assert.match(sasti.text,/\n17-11[^\n]*\n18-11[^\n]*\n20-11[^\n]*\nTotal         3<\/pre>/,'oldest first, with a total');
 assert.deepEqual(sasti.buttons.map(row=>row.map(b=>b.text)),[['✅ 17-11','↩ 17-11','✅ 18-11','↩ 18-11'],['✅ 20-11','↩ 20-11'],['✅ Approve all 3 days']]);
 await f.approval.notifyDue();assert.equal(f.sent.length,2,'never sent twice');

 const answer=await f.approval.handleTelegramCallback({data:sasti.buttons[0][2].callback_data,logins:['sasti.hr'],chatId:'chat-sasti.hr',keyboard:sasti.buttons});
 assert.equal(answer.answer,'✅ 18-11: Approved. Sent to Office HR.');assert.equal(answer.done,true);
 assert.deepEqual(answer.buttons.map(row=>row.map(b=>b.text)),[['✅ 17-11','↩ 17-11'],['✅ 20-11','↩ 20-11'],['✅ Approve all 2 days']],'only that date\'s two buttons go; the count follows');
 await f.approval.idle();
 const levels=Object.fromEntries((await f.db.query("SELECT book_date::text AS d,level FROM mis_attendance_days WHERE site='Sasti OC' ORDER BY 1")).rows.map(r=>[r.d,r.level]));
 assert.deepEqual(levels,{'2026-11-17':1,'2026-11-18':2,'2026-11-20':1},'only the tapped day moved');
 assert.equal(f.sent.at(-1).chatId,'chat-office.hr');assert.match(f.sent.at(-1).text,/<b>1 day waiting<\/b> · 18-11-2026\n✓ Site HR: SASTI\.HR\n<pre>/);
 assert.match((await f.approval.handleTelegramCallback({data:sasti.buttons[0][2].callback_data,logins:['sasti.hr'],chatId:'chat-sasti.hr'})).answer,/^18-11: This day has moved on/);
 assert.match((await f.approval.handleTelegramCallback({data:sasti.buttons[1][1].callback_data,logins:['sasti.hr'],chatId:'chat-sasti.hr'})).answer,/^20-11: Write the reason/);
});

test('Approve all: the first tap asks, Cancel puts it back, Yes approves every date still on the message',async()=>{
 const f=await fixture();
 for(const [id,date] of [['c17','2026-11-17'],['c20','2026-11-20']])
  await f.db.query("INSERT INTO mis_vlb_batches(id,site,book_date,shift,closed_at,creator_login) VALUES($1,'Sasti OC',$2,'Shift I','2026-11-21T00:00:00Z','maker1')",[id,date]);
 await f.approval.reconcile();await f.approval.notifyDue();
 const message=f.sent.find(m=>m.chatId==='chat-sasti.hr');let keyboard=message.buttons;
 const all=keyboard.at(-1)[0].callback_data;assert.match(all,/^atg:[0-9a-f]{16}:a$/);
 assert.deepEqual(parseCallback(all),{group:all.slice(4,20),action:'all'});
 const ask=await f.approval.handleTelegramCallback({data:all,logins:['sasti.hr'],chatId:'chat-sasti.hr',keyboard});
 assert.equal(ask.done,undefined,'nothing approved by the first tap');
 assert.deepEqual(ask.buttons.at(-1).map(b=>b.text),['✔ Yes, approve all 3','✖ Cancel']);
 const cancel=await f.approval.handleTelegramCallback({data:ask.buttons.at(-1)[1].callback_data,logins:['sasti.hr'],chatId:'chat-sasti.hr',keyboard:ask.buttons});
 assert.deepEqual(cancel.buttons,keyboard,'Cancel puts the row back');
 assert.equal((await f.db.query("SELECT count(*)::int AS n FROM mis_attendance_days WHERE level>1")).rows[0].n,0);
 // One date approved on its own first; it is gone from the message, so Yes approves the other two.
 const single=await f.approval.handleTelegramCallback({data:keyboard[0][0].callback_data,logins:['sasti.hr'],chatId:'chat-sasti.hr',keyboard});
 keyboard=single.buttons;
 const yes=nextKeyboard(keyboard,{mode:'confirm'}).at(-1)[0].callback_data;
 assert.match((await f.approval.handleTelegramCallback({data:yes,logins:['majri.hr'],chatId:'chat-majri.hr',keyboard})).answer,/another login/);
 const done=await f.approval.handleTelegramCallback({data:yes,logins:['sasti.hr'],chatId:'chat-sasti.hr',keyboard:nextKeyboard(keyboard,{mode:'confirm'})});
 assert.equal(done.answer,'✅ Approved 2 days: 18-11, 20-11. Sent to Office HR.');assert.deepEqual(done.buttons,[]);assert.equal(done.done,true);
 const levels=(await f.db.query("SELECT book_date::text AS d,level FROM mis_attendance_days WHERE site='Sasti OC' ORDER BY 1")).rows.map(r=>r.level);
 assert.deepEqual(levels,[2,2,2]);
 const trail=(await f.db.query("SELECT trail FROM mis_attendance_days WHERE book_date='2026-11-20'")).rows[0].trail;
 assert.equal(trail.at(-1).source,'Telegram (Approve all)');
 assert.match((await f.approval.handleTelegramCallback({data:yes,logins:['sasti.hr'],chatId:'chat-sasti.hr'})).answer,/Already moved on: 17-11, 18-11, 20-11/,'a second Yes approves nothing again');
});

test('days approved one after another reach the next level as one message, after the approver stops',async()=>{
 const f=await fixture();
 for(const [id,date] of [['c17','2026-11-17'],['c20','2026-11-20']])
  await f.db.query("INSERT INTO mis_vlb_batches(id,site,book_date,shift,closed_at,creator_login) VALUES($1,'Sasti OC',$2,'Shift I','2026-11-21T00:00:00Z','maker1')",[id,date]);
 // The same database and clock, with the production wait (10 minutes quiet, 30 at most).
 const sent=[];
 const approval=createAttendanceApproval({pool:{query:(sql,params)=>/pg_(try_)?advisory/.test(sql)?Promise.resolve({rows:[{ok:true}]}):!params?.length?f.db.exec(sql).then(r=>r.at(-1)||{rows:[]}):f.db.query(sql,params),connect:async()=>({query:(sql,params)=>!params?.length?f.db.exec(sql).then(r=>r.at(-1)||{rows:[]}):f.db.query(sql,params),release(){}})},
  env:{ATTENDANCE_APPROVAL_UNTIL:'2026-11-20'},now:()=>f.clock.now,log:()=>{},sendButtons:async(chatId,text,buttons)=>{sent.push({chatId,text,buttons});return true;},sendText:async()=>true});
 await approval.reconcile();
 await approval.notifyDue();assert.equal(sent.length,0,'Site HR waits too while days are arriving');
 f.clock.now+=10*60000;await approval.notifyDue();assert.equal(sent.length,1);
 const minute=60000;
 for(const date of ['2026-11-17','2026-11-18','2026-11-20']){
  f.clock.now+=3*minute;
  await approval.act({site:'Sasti OC',date,action:'approve',login:'sasti.hr',source:'MIS'});
  await approval.notifyDue();
 }
 assert.equal(sent.length,1,'nothing to Office HR while Site HR is still approving');
 f.clock.now+=9*minute;await approval.notifyDue();assert.equal(sent.length,1,'9 minutes after the last approval: still waiting');
 f.clock.now+=1*minute;await approval.notifyDue();
 assert.equal(sent.length,2);assert.equal(sent[1].chatId,'chat-office.hr');
 assert.match(sent[1].text,/<b>3 days waiting<\/b> · 17-11 to 20-11-2026/,'three approvals, one message');
});

test('a long run of days is split so a message stays within the Telegram size',()=>{
 const days=Array.from({length:31},(_,i)=>({date:'2026-10-'+String(i+1).padStart(2,'0'),batches:[{shift:'Shift I'},{shift:'Shift II'},{shift:'Shift III'}],summary:{present:735,people:705,training:8,cards:710,vlb:522,elb:169,lmv:19},trail:[]}));
 days.push(...Array.from({length:5},(_,i)=>({date:'2026-11-0'+(i+1),batches:[{shift:'Shift I'}],summary:{present:10,people:9},trail:[]})));
 const parts=approvalSummaryMessages({site:'Gauri Pauni OC (2nd)',region:'WCL',level:4,days});
 assert.equal(SUMMARY_DAYS_PER_MESSAGE,31,'a whole month fits one message');
 assert.equal(parts.length,2);assert.equal(parts[0].dates.length,31);assert.equal(parts[1].dates.length,5);
 assert.match(parts[0].text,/LEVEL 4 · DIRECTORS[\s\S]*GAURI PAUNI OC \(2ND\)<\/b>\n<b>31 days waiting<\/b> · 01-10 to 31-10-2026 \(part 1 of 2\)/);
 assert.match(parts[0].text,/\nTotal    22,785<\/pre>/);
 for(const p of parts)assert.ok(p.text.length<3600,'within the Telegram limit: '+p.text.length);
 // 31 dates: 16 rows of buttons and Approve all, within Telegram's 100 buttons.
 const buttons=summaryButtons(parts[0].dates.map((date,i)=>({date,id:String(i).padStart(16,'0')})),{group:'0123456789abcdef'});
 assert.equal(buttons.length,17);assert.ok(buttons.flat().length<=100);assert.deepEqual(buttons.at(-1).map(b=>b.text),['✅ Approve all 31 days']);
 const mixed=approvalSummaryMessages({site:'Sasti OC',level:2,days:[{date:'2026-11-17',trail:[{level:1,action:'approved',name:'A'}]},{date:'2026-11-18',trail:[{level:1,action:'approved',name:'B'}]}]})[0].text;
 assert.match(mixed,/✓ 17-11: Site HR: A\n✓ 18-11: Site HR: B\n<pre>/,'different approvers are shown per day');
});

// Owner, 29 Nov 2026 ("why it is running slow"): Approve took 8.5 s on average and up to 30 s on live, and
// "Approve all 11" sent 11 requests one after another. Approve now answers before Telegram is sent.
test('Approve answers before Telegram is sent; the message follows a moment later',async()=>{
 let open;const gate=new Promise(resolve=>{open=resolve;});
 const f=await fixture(sent=>({notifyDelayMs:20,sendButtons:async(chatId,text,buttons)=>{await gate;sent.push({chatId,text,buttons});return true;}}));
 await f.approval.reconcile();
 let answered=false;
 const result=await Promise.race([
  f.approval.act({site:'Sasti OC',date:'2026-11-18',action:'approve',login:'sasti.hr',source:'MIS'}).then(r=>{answered=true;return r;}),
  new Promise(resolve=>setTimeout(()=>resolve(null),2000))]);
 assert.ok(answered,'Approve answered while Telegram was still held back');
 assert.deepEqual({level:result.level,status:result.status},{level:2,status:'waiting'});
 assert.equal(f.sent.length,0,'nothing sent yet');
 open();await f.approval.idle();
 assert.deepEqual(f.sent.map(m=>m.chatId),['chat-office.hr'],'Office HR gets it once Telegram answers');
});

test('Approve all: one request approves every day, and Office HR gets one summary, not one message per day',async()=>{
 const f=await fixture(()=>({notifyDelayMs:20}));
 for(const [id,date] of [['c16','2026-11-16'],['c17','2026-11-17']])
  await f.db.query("INSERT INTO mis_vlb_batches(id,site,book_date,shift,closed_at,creator_login) VALUES($1,'Sasti OC',$2,'Shift I','2026-11-21T00:00:00Z','maker1')",[id,date]);
 await f.approval.reconcile();await f.approval.notifyDue();
 const before=f.sent.length;
 const result=await f.approval.actMany({site:'Sasti OC',dates:['2026-11-18','2026-11-16','2026-11-17','2026-11-19'],action:'approve',login:'sasti.hr',source:'MIS'});
 assert.deepEqual(result.done.map(d=>[d.date,d.level]),[['2026-11-16',2],['2026-11-17',2],['2026-11-18',2]]);
 assert.deepEqual(result.failed.map(d=>d.date),['2026-11-19'],'the day with an open batch is refused, the others still go through');
 await f.approval.idle();
 const office=f.sent.slice(before).filter(m=>m.chatId==='chat-office.hr');
 assert.equal(office.length,1,'one summary for Office HR');
 assert.match(office[0].text,/SASTI OC<\/b>\n<b>3 days waiting<\/b> · 16-11 to 18-11-2026/);
 assert.deepEqual(office[0].buttons.map(row=>row.map(b=>b.text)),[['✅ 16-11','✅ 17-11','✅ 18-11'],['✅ Approve all 3 days']],'frozen: Approve only, four dates to a row');
 await assert.rejects(f.approval.actMany({site:'Sasti OC',dates:['2026-11-16'],action:'back',login:'sasti.hr'}),/Only Approve/);
 await assert.rejects(f.approval.actMany({site:'Sasti OC',dates:[],action:'approve',login:'sasti.hr'}),/Choose the days/);
 const wrong=await f.approval.actMany({site:'Sasti OC',dates:['2026-11-16'],action:'approve',login:'majri.hr'});
 assert.equal(wrong.done.length,0);assert.match(wrong.failed[0].error,/Only Office HR of Sasti OC/,'a wrong login still cannot approve');
});

test('the day count reads only that site\'s cards, not every site\'s cards of the date',async()=>{
 const f=await fixture();
 await f.db.query(`INSERT INTO mis_log_books(book_type,book_date,site,asset_id,data) VALUES('vehicle','2026-11-18','Majri OC',5,'{"employeeRecordId":"51"}'),('vehicle','2026-11-18',NULL,6,'{"employeeRecordId":"52"}')`);
 await f.approval.reconcile();
 f.queries.length=0;
 const detail=await f.approval.dayDetail({site:'Sasti OC',date:'2026-11-18'});
 assert.deepEqual({cards:detail.summary.cards,vlb:detail.summary.vlb,elb:detail.summary.elb,people:detail.summary.people},{cards:2,vlb:1,elb:1,people:3},'Sasti OC and its spelling "sasti ob" only');
 const cardReads=f.queries.filter(sql=>/FROM mis_log_books/.test(sql)&&/data->>/.test(sql));
 assert.equal(cardReads.length,1);assert.match(cardReads[0],/site=ANY\(\$2::text\[\]\)/,'only the site\'s spellings are opened');
});

// Owner, 30 Nov 2026 ("Lock a day that has no batch"): a date with no batch never reaches Site HR, so it can never be
// locked and the month's Roster 1 can never be final (Lalpeth OC has no batch at all). Site HR marks such a date
// "No work at site" with a reason once it has ended; the mark is Site HR's approval, so the date is frozen at once and
// climbs Office HR, RHR and Directors. Never automatic: sites enter their shifts up to a week late.
test('the rule: a mark never hides a batch day, the dates with neither are listed, the mark is Site HR\'s approval',()=>{
 const batchDay=groupDays([{id:'a',site:'Sasti OC',reportDate:'2026-11-05',shift:'Shift I',closedAt:'2026-11-06T00:00:00Z'}]);
 const marks=[{id:'0123456789abcdef',site:'Sasti OC',siteKey:batchDay[0].siteKey,date:'2026-11-05',reason:'Strike at the mine',markedBy:'sasti.hr'},
  {id:'fedcba9876543210',site:'Sasti OC',siteKey:batchDay[0].siteKey,date:'2026-11-06',reason:'Strike at the mine',markedBy:'sasti.hr'}];
 const days=withNoWorkDays(batchDay,marks);
 assert.deepEqual(days.map(d=>[d.date,d.batches.length,Boolean(d.noWork)]),[['2026-11-05',1,false],['2026-11-06',0,true]]);
 assert.equal(days[1].ready,true);assert.equal(days[1].signature,'no-work:fedcba9876543210');
 const open=noBatchDates({days,sites:['Sasti OC','Lalpeth OC'],from:'2026-11-04',to:'2026-11-07'});
 assert.deepEqual(open.map(d=>`${d.site} ${d.date}`),['Sasti OC 2026-11-04','Sasti OC 2026-11-07','Lalpeth OC 2026-11-04','Lalpeth OC 2026-11-05','Lalpeth OC 2026-11-06','Lalpeth OC 2026-11-07']);
 const state=markNoWorkDay(null,{login:'Sasti.HR',name:'Sasti HR',at:'t',source:'MIS',reason:'  Strike   at the mine ',signature:'no-work:x'});
 assert.deepEqual({level:state.level,status:state.status,frozen:isFrozenLevel(state.level)},{level:2,status:'waiting',frozen:true});
 assert.deepEqual(state.trail.map(t=>[t.action,t.level,t.by]),[['no_work_marked',1,'sasti.hr'],['approved',1,'sasti.hr']]);
 assert.equal(state.trail[0].reason,'Strike at the mine');
 assert.throws(()=>markNoWorkDay(null,{login:'x',reason:'strike',signature:'s'}),/at least 10 letters/);
 assert.throws(()=>markNoWorkDay({level:3,status:'waiting',trail:[]},{login:'x',reason:'Strike at the mine',signature:'s'}),/already frozen/);
 assert.match(summaryDayLine({date:'2026-11-06',batches:[],summary:{present:0,people:0},noWork:{reason:'x'}}),/^06-11\s+0\s+0  No work$/);
});

test('a date with no batch: Site HR marks it "No work at site", it is frozen at once and climbs to the Directors\' lock',async()=>{
 const f=await fixture();
 await f.approval.reconcile();
 const mine=await f.approval.overview({login:'sasti.hr'});
 const sasti=mine.noBatch.filter(d=>d.site==='Sasti OC');
 assert.equal(sasti.length,18,'1 to 20 Nov less 18 Nov (closed batches) and 19 Nov (open batch)');
 assert.ok(sasti.every(d=>d.mayMark));
 assert.equal(mine.noBatch.some(d=>d.site!=='Sasti OC'),false,'only the sites of the login');
 const office=await f.approval.overview({login:'office.hr'});
 assert.ok(office.noBatch.some(d=>d.site==='Lalpeth OC'&&d.date==='2026-11-01'&&!d.mayMark),'Office HR sees every site and marks none');

 await assert.rejects(f.approval.markNoWork({site:'Sasti OC',date:'2026-11-10',reason:'Mine closed for a strike',login:'office.hr'}),/Only Site HR of Sasti OC/);
 await assert.rejects(f.approval.markNoWork({site:'Sasti OC',date:'2026-11-10',reason:'strike',login:'sasti.hr'}),/at least 10 letters/);
 await assert.rejects(f.approval.markNoWork({site:'Sasti OC',date:'2026-11-18',reason:'Mine closed for a strike',login:'sasti.hr'}),/has 3 batches on 18-11-2026/);
 await assert.rejects(f.approval.markNoWork({site:'Sasti OC',date:'2026-11-19',reason:'Mine closed for a strike',login:'sasti.hr'}),/has 1 batch on 19-11-2026/);
 await assert.rejects(f.approval.markNoWork({site:'Sasti OC',date:'2026-11-21',reason:'Mine closed for a strike',login:'sasti.hr'}),/Only days from 01-11-2026 to 20-11-2026/);
 await assert.rejects(f.approval.markNoWork({site:'Mars OC',date:'2026-11-10',reason:'Mine closed for a strike',login:'sasti.hr'}),/Choose a site/);

 const marked=await f.approval.markNoWork({site:'SASTI OB',date:'2026-11-10',reason:'Mine closed for a strike',login:'sasti.hr',name:'Sasti HR'});
 assert.deepEqual(marked,{site:'Sasti OC',date:'2026-11-10',level:2,status:'waiting'});
 await assert.rejects(f.approval.markNoWork({site:'Sasti OC',date:'2026-11-10',reason:'Mine closed for a strike',login:'sasti.hr'}),/already frozen|already marked/);
 // Frozen: no batch, card or Present entry for that date, under any spelling of the site.
 const frozen=async sql=>{const error=await f.db.query(sql).then(()=>null,e=>e);assert.equal(error?.code,'CA423','refused: '+sql);};
 await frozen("INSERT INTO mis_vlb_batches(id,site,book_date,shift,closed_at,creator_login) VALUES('b10','Sasti OC','2026-11-10','Shift I',NULL,'maker1')");
 await frozen("INSERT INTO mis_vlb_batches(id,site,book_date,shift,closed_at,creator_login) VALUES('b11','sasti ob','2026-11-10','Shift II',NULL,'maker1')");
 await frozen(`INSERT INTO mis_log_books(book_type,book_date,site,asset_id,data) VALUES('vehicle','2026-11-10','Sasti OC',5,'{}')`);
 await frozen("INSERT INTO mis_shift_attendance VALUES('2026-11-10','Sasti OC','Shift I',14,'Present')");
 // Another date of the site, and the same date of another site, are not touched.
 await f.db.query("INSERT INTO mis_vlb_batches(id,site,book_date,shift,closed_at,creator_login) VALUES('b12','Sasti OC','2026-11-11','Shift I',NULL,'maker1')");
 await f.db.query("INSERT INTO mis_vlb_batches(id,site,book_date,shift,closed_at,creator_login) VALUES('b13','Majri OC','2026-11-10','Shift I',NULL,'maker1')");

 const day=(await f.db.query("SELECT level,status,trail FROM mis_attendance_days WHERE book_date='2026-11-10' AND site='Sasti OC'")).rows[0];
 assert.deepEqual(day.trail.map(t=>t.action),['no_work_marked','approved']);assert.equal(day.trail[0].name,'Sasti HR');
 const after=await f.approval.overview({login:'sasti.hr'});
 const listed=after.days.find(d=>d.date==='2026-11-10');
 assert.deepEqual({batches:listed.batches,level:listed.level,reason:listed.noWork.reason},{batches:0,level:2,reason:'Mine closed for a strike'});
 assert.equal(after.noBatch.some(d=>d.date==='2026-11-10'||d.date==='2026-11-11'),false);
 assert.match((await f.approval.dayDetail({site:'Sasti OC',date:'2026-11-10'})).noWork.reason,/strike/);
 // Office HR gets it in its summary, ✅ only; RHR; the Directors lock it.
 await f.approval.idle();
 const message=[...f.sent].reverse().find(m=>m.chatId==='chat-office.hr');
 assert.match(message.text,/10-11\s+0\s+0  No work/);
 assert.match(message.text,/No work 10-11: no batch; Site HR \(Sasti HR\) marked no work at the site: “Mine closed for a strike”/);
 assert.deepEqual(message.buttons.map(row=>row.map(b=>b.text)),[['✅ 10-11']]);
 for(const chat of ['chat-office.hr','chat-rhr.wcl','chat-director.one'])await tap(f,chat);
 assert.deepEqual((await f.db.query("SELECT level,status FROM mis_attendance_days WHERE book_date='2026-11-10' AND site='Sasti OC'")).rows[0],{level:LOCKED_LEVEL,status:'locked'});
 // The next run leaves it as it is.
 await f.approval.reconcile();
 assert.equal((await f.db.query("SELECT level FROM mis_attendance_days WHERE book_date='2026-11-10' AND site='Sasti OC'")).rows[0].level,LOCKED_LEVEL);
});

test('a date is marked only after it has ended, and a month locked for salary refuses the mark',async()=>{
 const f=await fixture();
 f.clock.now=Date.parse('2026-11-15T06:00:00Z');
 await assert.rejects(f.approval.markNoWork({site:'Sasti OC',date:'2026-11-15',reason:'Mine closed for a strike',login:'sasti.hr'}),/only after it has ended/);
 const view=await f.approval.overview({login:'sasti.hr'});
 assert.equal(view.noBatch.at(-1).date,'2026-11-14','up to yesterday (India)');
 const query=(sql,params)=>!params?.length?f.db.exec(sql).then(results=>results.at(-1)||{rows:[]}):f.db.query(sql,params);
 const locked=createAttendanceApproval({pool:{query,connect:async()=>({query,release(){}})},env:{ATTENDANCE_APPROVAL_UNTIL:'2026-11-20'},now:()=>f.clock.now,log:()=>{},
  salaryLocked:async()=>'The Final Attendance Roster of Sasti OC for November 2026 is locked for salary. A Director unlocks it with an OTP.'});
 await assert.rejects(locked.markNoWork({site:'Sasti OC',date:'2026-11-10',reason:'Mine closed for a strike',login:'sasti.hr'}),e=>e.status===423&&/locked for salary/.test(e.message));
});

test('a Director\'s OTP reopens a "No work at site" date: the mark goes, the date is listed again and its batches can be made',async()=>{
 const f=await fixture();
 await f.approval.markNoWork({site:'Sasti OC',date:'2026-11-12',reason:'Heavy rain, the pit was flooded',login:'sasti.hr',name:'Sasti HR'});
 assert.equal((await f.approval.lockStatus({site:'Sasti OC',date:'2026-11-12'})).locked,true);
 const request=await f.approval.requestUnlock({site:'Sasti OC',date:'2026-11-12',reason:'Shift III did work, its batch is to be made',login:'maker1',name:'Maker One'});
 await f.approval.verifyUnlock({id:request.id,otp:f.otps.at(-1).otp,login:'director.one'});
 assert.ok(f.texts.some(t=>t.chatId==='chat-sasti.hr'&&/"No work at site" mark is taken away/.test(t.text)),'Site HR is told');
 const mark=(await f.db.query("SELECT removed_at,removed_by FROM mis_attendance_no_work WHERE book_date='2026-11-12'")).rows[0];
 assert.ok(mark.removed_at);assert.equal(mark.removed_by,'Director OTP for maker1');
 const view=await f.approval.overview({login:'sasti.hr'});
 assert.equal(view.days.some(d=>d.date==='2026-11-12'),false);
 assert.ok(view.noBatch.some(d=>d.date==='2026-11-12'));
 await f.db.query("INSERT INTO mis_vlb_batches(id,site,book_date,shift,closed_at,creator_login) VALUES('b14','Sasti OC','2026-11-12','Shift III','2026-11-13T00:00:00Z','maker1')");
 await f.approval.reconcile();
 assert.deepEqual((await f.db.query("SELECT level,status,corrected FROM mis_attendance_days WHERE book_date='2026-11-12'")).rows[0],{level:1,status:'waiting',corrected:true});
 // Marked again once its batch is gone (deleted before Site HR approved it).
 await f.db.query("UPDATE mis_vlb_batches SET deleted_at=NOW() WHERE id='b14'");
 await f.approval.markNoWork({site:'Sasti OC',date:'2026-11-12',reason:'Heavy rain again, pit flooded',login:'sasti.hr'});
 assert.equal((await f.db.query("SELECT count(*)::int AS n FROM mis_attendance_no_work WHERE book_date='2026-11-12' AND removed_at IS NULL")).rows[0].n,1);
});

test('the no-work route is open to every MIS login and the screen offers the mark in Step 2',()=>{
 const session={permissions:{separateMisCredentials:true,misDesktopAccess:[]}};
 assert.equal(misRequestAllowed(session,{path:'/api/attendance-approval/no-work',method:'POST'}),true);
 assert.equal(misRequestAllowed(session,{path:'/api/attendance-approval/no-work',method:'GET'}),false);
 const screen=source('src/attendance-approval.jsx');
 assert.match(screen,/<NoBatchDates key=\{'nb-'\+site\}/);
 assert.match(screen,/Mark no work at site/);
 assert.match(screen,/label:'No batch'/);
});

// Owner, 17 Dec 2026, on Dudhichua East 10-12: "how it is possible when the initiated from site hr and he does approval from telegram?"
test('Step 3 names the batch makers for the batch lines, not Site HR',()=>{
 const t=time=>`2026-12-17T${time}:00.000Z`,ev=(batchId,shift,action,by,time)=>({batchId,shift,action,by,name:by,at:t(time)});
 const events=[ev('1','Shift I','created','nitesh','07:00'),ev('1','Shift I','saved_and_locked','nitesh','08:00'),
  ev('2','Shift II','created','vikas','08:21'),ev('2','Shift II','saved_and_locked','vikas','08:40'),ev('3','Shift III','created','vikas','08:41'),ev('3','Shift III','saved_and_locked','vikas','08:57')];
 const trail=[{level:1,action:'batch_reopened',at:t('08:22')},{level:1,action:'batches_changed',at:t('08:58')},{level:1,action:'approved',by:'ankit',name:'ANKIT',at:t('11:31'),source:'Telegram'}];
 assert.deepEqual(dayHistory(trail,events).map(r=>[r.who,r.what,r.by,r.source]),[
  ['Site (batch makers)','Batches closed (S1), sent to Site HR','nitesh','System (automatic)'],
  ['Site (batch makers)','New batch made (S2)','vikas','System (automatic)'],
  ['Site (batch makers)','Batches closed (S2, S3), sent to Site HR again','vikas','System (automatic)'],
  ['Site HR','Approved','ankit','Telegram']]);
 assert.equal(dayHistory([],events,{ready:true})[0].what,'Batches closed (S1, S2, S3), sent to Site HR');
 assert.deepEqual(dayHistory([],events),[],'a day still open was not sent');
 // Without the batches' history the lines still never read as Site HR's.
 assert.deepEqual(dayHistory(trail).map(r=>[r.who,r.what,r.by]).slice(0,2),[['Site (batch makers)','A batch was reopened or added',''],['Site (batch makers)','Batches closed, sent to Site HR again','']]);
 // A real reopen, at a level above Site HR; and one reopened and closed between two runs.
 const again=[ev('1','Shift I','created','nitesh','07:00'),ev('1','Shift I','saved_and_locked','nitesh','08:00'),ev('1','Shift I','reopened','vikas','09:00'),ev('1','Shift I','saved_and_locked','vikas','09:01')];
 assert.equal(dayHistory([{level:2,action:'batch_reopened',at:t('09:00')}],again)[1].what,'Batch reopened (S1) while at Office HR');
 assert.deepEqual(dayHistory([{level:1,action:'batches_changed',at:t('09:02')}],again).map(r=>[r.what,r.by,r.at]),[['Batches closed (S1), sent to Site HR','nitesh',t('08:00')],['Batches closed (S1), sent to Site HR again','vikas',t('09:02')]]);
});

test('the day names who closed its batches, and a card read that fails is said, not shown as 0',async()=>{
 const f=await fixture();await f.approval.reconcile();
 await f.db.exec(`CREATE TABLE mis_vlb_batch_audit(id BIGSERIAL PRIMARY KEY,batch_id TEXT,actor TEXT,action TEXT,occurred_at TIMESTAMPTZ);
  INSERT INTO mis_vlb_batch_audit(batch_id,actor,action,occurred_at) VALUES('b1','maker1','saved_and_locked','2026-11-19T00:00:00Z'),('b2','maker1','saved_and_locked','2026-11-19T00:00:00Z'),('b3','maker1','saved_and_locked','2026-11-19T00:00:00Z'),('b5','other','saved_and_locked','2026-11-19T00:00:00Z')`);
 const detail=await f.approval.dayDetail({site:'Sasti OC',date:'2026-11-18'});
 assert.deepEqual(detail.history.map(r=>[r.who,r.what,r.by]),[['Site (batch makers)','Batches closed (S1, S2, S3), sent to Site HR','MAKER1']]);
 await f.db.exec('ALTER TABLE mis_log_books RENAME TO gone');
 assert.deepEqual((await f.approval.dayDetail({site:'Sasti OC',date:'2026-11-18'})).summary,{failed:true});
 assert.match(source('src/attendance-approval.jsx'),/Cards could not be read just now/);
});

// Owner, 17 Dec 2026, Dudhichua East OC: 10-12 went past Site HR and Office HR while 05-12 to 09-12 still waited at Site HR
// ("before closing 1 to 9 user directly close 10th day batch?"). From 1 Dec 2026 a date is approved at a level only when
// every earlier date of its site is past that level; an earlier date with no batch holds it too, until it is marked.
test('the rule: earlier dates hold a later one, an empty date stands at Site HR, November is not held',()=>{
 const levels=new Map([['2026-12-01',{level:2}],['2026-12-02',{level:1}],['2026-12-04',{level:1,open:true}]]);
 const waiting=earlierWaiting({date:'2026-12-05',level:2,levels});
 assert.deepEqual(waiting.map(w=>w.date),['2026-12-01','2026-12-02','2026-12-03','2026-12-04'],'same level and lower, empty and open');
 assert.deepEqual(heldBy(waiting,2).map(w=>w.date),['2026-12-02','2026-12-03','2026-12-04'],'the same level is cleared by approving in date order');
 assert.match(orderRefusal({site:'Sasti OB',date:'2026-12-05',waiting}),/Days are approved in date order: Sasti OC · 05-12-2026 waits for the days before it: 02-12 still at Site HR; 01-12 still at Office HR; 04-12 with a batch open; 03-12 with no batch \(make its batches, or Site HR marks it "No work at site"\)/);
 assert.deepEqual(earlierWaiting({date:'2026-12-01',level:1,levels:new Map()}),[],'1 Dec waits for nothing');
 assert.deepEqual(earlierWaiting({date:'2026-12-03',level:1,levels:new Map([['2026-12-01',{level:5}],['2026-12-02',{level:2}]])}),[]);
});

test('days are approved in date order at every level, on the screen and on Telegram',async()=>{
 const f=await fixture(()=>({env:{ATTENDANCE_APPROVAL_UNTIL:'2026-12-31'}}));
 f.clock.now=Date.parse('2026-12-17T06:00:00Z');
 for(const date of ['2026-12-01','2026-12-02','2026-12-03','2026-12-05'])
  await f.db.query("INSERT INTO mis_vlb_batches(id,site,book_date,shift,closed_at,creator_login) VALUES($1,'Sasti OC',$2,'Shift I','2026-12-16T00:00:00Z','maker1')",['d'+date,date]);
 await f.approval.reconcile();
 const sitehr=(date,login='sasti.hr')=>f.approval.act({site:'Sasti OC',date,action:'approve',login,source:'MIS'});

 await assert.rejects(sitehr('2026-12-03'),/Days are approved in date order: Sasti OC · 03-12-2026 waits for the days before it: 01-12, 02-12 still at Site HR/);
 const shown=(await f.approval.overview({login:'sasti.hr'})).days.filter(d=>d.date>='2026-12-01');
 assert.deepEqual(shown.map(d=>[d.date,d.held.map(h=>h.date)]),[['2026-12-01',[]],['2026-12-02',[]],['2026-12-03',[]],['2026-12-05',['2026-12-04']]],
  'Site HR clears 01 to 03 in date order; 05-12 waits for 04-12, which has no batch');
 // Telegram offers Site HR 01 to 03, not 05-12 while 04-12 has no batch.
 await f.approval.notifyDue();
 const toSiteHr=async()=>(await f.db.query("SELECT book_date::text AS date FROM mis_attendance_messages WHERE login='sasti.hr' AND book_date>='2026-12-01' ORDER BY 1")).rows.map(r=>r.date);
 assert.deepEqual(await toSiteHr(),['2026-12-01','2026-12-02','2026-12-03']);
 // "Approve all" goes oldest first, so a run of days at one level is approved in one go; 05-12 is refused.
 const all=await f.approval.actMany({site:'Sasti OC',dates:['2026-12-05','2026-12-03','2026-12-02','2026-12-01'],action:'approve',login:'sasti.hr',source:'MIS'});
 assert.deepEqual(all.done.map(d=>d.date),['2026-12-01','2026-12-02','2026-12-03']);
 assert.match(all.failed[0].error,/04-12 with no batch/);
 await f.approval.markNoWork({site:'Sasti OC',date:'2026-12-04',reason:'Mine closed for a strike',login:'sasti.hr'});
 assert.equal((await sitehr('2026-12-05')).level,2,'once 04-12 is marked, 05-12 goes on');
 await f.approval.idle();

 // Office HR: the same order. The Dudhichua case: 02-12 is back at Site HR (reopened) while 03-12 is past it.
 await assert.rejects(sitehr('2026-12-02','office.hr'),/01-12 still at Office HR/);
 await sitehr('2026-12-01','office.hr');
 await f.db.query("UPDATE mis_attendance_days SET level=1,status='waiting' WHERE site_key=$1 AND book_date='2026-12-02'",[siteKeyOf('Sasti OC')]);
 await assert.rejects(sitehr('2026-12-03','office.hr'),/02-12 still at Site HR/);
 const office=(await f.approval.overview({login:'office.hr'})).days.find(d=>d.date==='2026-12-03');
 assert.deepEqual(office.held.map(h=>[h.date,h.level]),[['2026-12-02',1]],'the screen says what it waits for');
 // A Telegram button of 03-12 sent to Office HR before 02-12 went back is refused the same way.
 const button=(await f.db.query("SELECT id FROM mis_attendance_messages WHERE login='office.hr' AND book_date='2026-12-03'")).rows[0];
 assert.ok(button,'03-12 was offered to Office HR while 01 and 02 were at Office HR too');
 assert.match((await f.approval.handleTelegramCallback({data:'att:'+button.id+':a',logins:['office.hr'],chatId:'chat-office.hr'})).answer,/03-12: Days are approved in date order.*02-12 still at Site HR/);
 assert.equal((await f.db.query("SELECT level FROM mis_attendance_days WHERE book_date='2026-12-03'")).rows[0].level,2,'not approved');
 // November is not held: 18-11 is approved while 1 to 17 Nov have no batch.
 assert.equal((await sitehr('2026-11-18')).level,2);
});
