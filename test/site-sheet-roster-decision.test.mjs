// Site Sheet vs Trip Card decides a mismatch for the Final Attendance Roster only (owner, 15 Dec 2026): "here i dont need
// the punches i only need present absent and OT means double duty and give power here whether to make that A to P or give
// double duty to that OT ... that attendence should only be seen in final attendence roster in HR", then "Yes, as
// recommended" (more OT than the trip cards only with the Director OTP and only here; the change sits on the roster day
// only; Remove OT offered too). shared/roster-sheet-decision.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {markKind,isDoubleMark,checkAttendanceSheet} from '../shared/attendance-sheet-check.mjs';
import {sheetDayLines,UNKNOWN_SHIFT} from '../shared/site-sheet-days.mjs';
import {SHEET_DECISIONS,decisionChoices,decisionDefault,decisionDayChange,decisionOps,decidedDay,decisionStands,decisionOtpText} from '../shared/roster-sheet-decision.mjs';
import {sheetChangeTone,sheetDoneWord,sheetDoneMoney} from '../shared/site-sheet-otp-change.mjs';
import {sheetResultRecord,sheetResultPart} from '../shared/site-sheet-change-result.mjs';
import {buildRoster,salaryLines} from '../shared/final-roster.mjs';
import {createHrAttendanceChange,readSheetDecisions,HR_ATTENDANCE_CHANGE_SCHEMA} from '../server/routes/hr-attendance-change.mjs';
import {ATTENDANCE_APPROVAL_SCHEMA} from '../server/routes/attendance-approval.mjs';
import {SHIFT_ATTENDANCE_SCHEMA} from '../server/routes/shift-attendance.mjs';

const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const SITE='Majri OC',d=n=>'2026-12-'+String(n).padStart(2,'0');

test('the sheet\'s double duty marks are present days, and only these',()=>{
 for(const mark of ['OT','PP','P/P','P+P','P+OT','POT','DD','2','pp',' ot '])assert.deepEqual([markKind(mark),isDoubleMark(mark)],['present',true],mark);
 for(const mark of ['P','P2','HD','A','PL'])assert.equal(isDoubleMark(mark),false,mark);
});

// One sheet: four drivers on two dates. Pulse-II: Ravi one duty on 1st, Suresh two shifts on 1st, Mohan no card on 2nd.
const sheet=(marks)=>({dates:[d(1),d(2)],filledDates:[d(1),d(2)],missingDates:[],noId:[],
 people:marks.map(([id,name,m1,m2],i)=>({row:i+2,sr:String(i+1),id,number:id.replace(/\D/g,'').replace(/^0+/,''),name,designation:'Tipper Driver',marks:[m1,m2]}))});
const people=ids=>ids.map(([id,name])=>({number:id.replace(/\D/g,''),found:true,name,designation:'Tipper Driver',siteLabel:SITE,atSite:true,working:true,left:false}));
const line=(id,date,shift)=>({employeeId:id,caliberCode:id,employeeName:'',date,shift,site:SITE,siteKey:'majri ob',books:'TC-'+id,logBooks:['VLB'],logBook:'VLB'});
const IDS=[['CMPL1001','Ravi'],['CMPL1002','Suresh'],['CMPL1003','Mohan'],['CMPL1004','Kamal']];
const lines=[line('CMPL1001',d(1),'S1'),line('CMPL1002',d(1),'S1'),line('CMPL1002',d(1),'S2'),line('CMPL1004',d(1),'S1'),line('CMPL1004',d(2),'S1'),line('CMPL1001',d(2),'S1'),line('CMPL1002',d(2),'S1')];
const compare=(marks,decided={})=>checkAttendanceSheet({sheet:sheet(marks),site:SITE,lines,lockedDays:['majri ob|'+d(1),'majri ob|'+d(2)],people:people(IDS),sitePeople:[],today:d(14),decided});

test('double duty differs both ways; P against two shifts is a difference only when the sheet writes double duty',()=>{
 const result=compare([['CMPL1001','Ravi','OT','P'],['CMPL1002','Suresh','P','P'],['CMPL1003','Mohan','P','PP'],['CMPL1004','Kamal','P','P']]);
 const found=sheetDayLines(result).map(l=>[l.id,l.date,l.kind,l.double||false]);
 assert.deepEqual(found,[['CMPL1001',d(1),'moreOt',false],['CMPL1002',d(1),'lessOt',false],['CMPL1003',d(1),'noCard',false],['CMPL1003',d(2),'noCard',true]]);
 assert.deepEqual([result.counts['double-one'],result.counts['one-double']],[1,1]);
 // A sheet with no double duty mark anywhere: two shifts against P is not a difference (the site does not write OT).
 const plain=compare([['CMPL1001','Ravi','P','P'],['CMPL1002','Suresh','P','P'],['CMPL1003','Mohan','A','A'],['CMPL1004','Kamal','P','P']]);
 assert.deepEqual(sheetDayLines(plain).map(l=>l.kind),[]);
});

test('a decided day agrees: it leaves the lines and is counted as decided',()=>{
 const marks=[['CMPL1001','Ravi','OT','P'],['CMPL1002','Suresh','P','P'],['CMPL1003','Mohan','P','PP'],['CMPL1004','Kamal','P','P']];
 const result=compare(marks,{['1001|'+d(1)]:{decision:'POT'},['1003|'+d(2)]:{decision:'POT'}});
 assert.deepEqual(sheetDayLines(result).map(l=>[l.id,l.date,l.kind]),[['CMPL1002',d(1),'lessOt'],['CMPL1003',d(1),'noCard']]);
 const mohan=result.rows.find(r=>r.id==='CMPL1003');
 assert.equal(mohan.cells[1].decided.decision,'POT');
 assert.deepEqual([mohan.sheetP,mohan.pulseP],[2,1],'the decided day is present in Pulse-II now');
});

test('the choices of each kind, what the sheet sets first, and the days a decision pays',()=>{
 assert.deepEqual(Object.keys(SHEET_DECISIONS),['P','POT','A','NOOT']);
 assert.deepEqual([decisionChoices('noCard'),decisionChoices('card'),decisionChoices('moreOt'),decisionChoices('lessOt'),decisionChoices('vtc')],[['P','POT'],['A'],['POT'],['NOOT'],[]]);
 assert.deepEqual([decisionDefault({kind:'noCard'}),decisionDefault({kind:'noCard',double:true}),decisionDefault({kind:'card'}),decisionDefault({kind:'vtc'})],['P','POT','A','']);
 assert.deepEqual([decisionDayChange('noCard','P'),decisionDayChange('noCard','POT'),decisionDayChange('card','A'),decisionDayChange('moreOt','POT'),decisionDayChange('lessOt','NOOT'),decisionDayChange('away','P'),decisionDayChange('away','POT')],[1,2,-1,1,-1,0,1]);
 assert.deepEqual(decisionOps({kind:'away',site:'Sasti OC'},'P').ops,[{where:'here',decision:'P'},{where:'away',decision:'A',site:'Sasti OC'}]);
 assert.match(decisionOps({kind:'card'},'P').error,/cannot be chosen/);
 assert.match(decisionOps({kind:'vtc'},'P').error,/VTC/);
});

test('on the roster day a decision only makes sure of what was decided',()=>{
 const by={by:'site.hr',name:'Site HR',otpFrom:'Mohit Chadda',remark:'Verified',at:'2026-12-15T06:00:00Z'};
 const day=(mark,ot=0)=>({mark,ot,note:'cards'});
 const pick=(d0,decision)=>{const r=decidedDay(d0,{...by,decision});return [r.mark,r.ot,Boolean(r.sheetDecided)];};
 assert.deepEqual(pick(day('A'),'P'),['P',0,true]);
 assert.deepEqual(pick(day('A'),'POT'),['P',1,true]);
 assert.deepEqual(pick(day('PH'),'P'),['PH-W',0,true],'a holiday not worked becomes a holiday worked');
 assert.deepEqual(pick(day('P'),'POT'),['P',1,true]);
 assert.deepEqual(pick(day('P',1),'POT'),['P',1,false],'already double duty: nothing to do');
 assert.deepEqual(pick(day('P',1),'A'),['A',0,true]);
 assert.deepEqual(pick(day('PH-W'),'A'),['PH',0,true]);
 assert.deepEqual(pick(day('P',1),'NOOT'),['P',0,true]);
 assert.deepEqual(pick(day('P'),'P'),['P',0,false]);
 for(const mark of ['L','OD','?','LWP'])assert.deepEqual(pick(day(mark),'P'),[mark,0,false],'leave, OD and a day not locked stay as they are: '+mark);
 const made=decidedDay(day('A'),{...by,decision:'POT',sheetSays:'OT'});
 assert.deepEqual(made.sheetDecided,{decision:'POT',from:'A',to:'P + 1 OT',sheetSays:'OT',remark:'Verified',reason:'',by:'Site HR',otpFrom:'Mohit Chadda',at:by.at});
 assert.match(made.note,/Site Sheet vs Trip Card: A made P \+ 1 OT by Site HR with the OTP of Mohit Chadda: Verified/);
 // A correction made on the roster after the decision wins.
 assert.equal(decisionStands({at:'2026-12-15T06:00:00Z'},{at:'2026-12-15T05:00:00Z'}),true);
 assert.equal(decisionStands({at:'2026-12-15T06:00:00Z'},{at:'2026-12-15T07:00:00Z'}),false);
});

test('the Final Attendance Roster and the salary read the decisions; the trip cards stay as they are',()=>{
 const december=Array.from({length:14},(_,i)=>d(i+1));
 const duty=(date,shift)=>({caliberCode:'CMPL8812',employeeName:'Ramesh Yadav',date,shift,site:SITE,siteKey:'majri ob',logBooks:['VLB'],logBook:'VLB',trips:5,hours:8});
 const roster=(sheetDecisions=[],corrections=[])=>buildRoster({site:SITE,month:'2026-12',today:'2026-12-15',locked:new Set(december),sheetDecisions,corrections,
  people:[{number:'8812',name:'Ramesh Yadav',designation:'Dumper Operator'}],duties:[duty(d(2),'S1'),duty(d(3),'S1'),duty(d(3),'S2')]});
 const before=roster().people[0];
 assert.deepEqual([before.days[d(1)].mark,before.days[d(2)].ot,before.days[d(3)].ot,before.otDays],['A',0,1,1]);
 const at='2026-12-15T06:00:00Z',by={by:'site.hr',name:'Site HR',otpFrom:'Mohit Chadda / Manish Chadda',at};
 const after=roster([{number:'8812',date:d(1),decision:'POT',...by},{number:'8812',date:d(2),decision:'POT',...by},{number:'8812',date:d(3),decision:'NOOT',...by}]);
 const [ramesh]=after.people;
 assert.deepEqual([ramesh.days[d(1)].mark,ramesh.days[d(1)].ot,ramesh.days[d(2)].ot,ramesh.days[d(3)].ot],['P',1,1,0]);
 assert.equal(ramesh.otDays,2,'1st and 2nd double duty, 3rd OT taken off');
 assert.equal(salaryLines(after)[0].otDays,2);
 assert.ok(ramesh.days[d(1)].sheetDecided);
 // A Present ↔ Absent correction made on the roster later than the decision wins.
 const later=roster([{number:'8812',date:d(2),decision:'A',...by}],[{number:'8812',date:d(2),to:'A',at:'2026-12-15T07:00:00Z',name:'HR'}]).people[0].days[d(2)];
 assert.equal(later.sheetDecided,undefined);
});

test('the OTP message names every line, its decision and that only the roster changes',()=>{
 const message=decisionOtpText({site:SITE,requestedBy:'Asha',reason:'Verified by the shift in-charge',otp:'123456',lines:[
  {date:d(1),employee:'CMPL1001 Ravi',decision:'POT',sheetSays:'OT'},{date:d(2),employee:'CMPL1003 Mohan',decision:'P',sheetSays:'P'},{date:d(2),employee:'CMPL1005 Ajay',decision:'P',sheetSays:'P',site:'Sasti OC'}],back:1,money:{loss:4227,profit:0}});
 assert.match(message,/Final Attendance Roster/);
 assert.match(message,/4 lines · Majri OC/);
 assert.match(message,/2 A → P · 1 → P \+ OT \(double duty\) · 1 taken back/);
 assert.match(message,/01-12-2026 · CMPL1001 Ravi · sheet OT → → P \+ OT \(double duty\)/);
 assert.match(message,/made A at Sasti OC/);
 assert.match(message,/Tentative loss ₹4,227/);
 assert.match(message,/Only the Final Attendance Roster changes\. The trip cards stay as they are\./);
 assert.match(message,/OTP: 123456/);
});

const fixture=async()=>{
 const db=new PGlite();
 await db.exec(`
  CREATE TABLE master_records(id BIGINT PRIMARY KEY,master_name TEXT,record_data JSONB);
  CREATE TABLE mis_log_books(id BIGSERIAL PRIMARY KEY,book_type TEXT,book_date DATE,site TEXT,asset_id BIGINT,data JSONB,deleted_at TIMESTAMPTZ);
  ${SHIFT_ATTENDANCE_SCHEMA}${HR_ATTENDANCE_CHANGE_SCHEMA}${ATTENDANCE_APPROVAL_SCHEMA}`);
 await db.query(`INSERT INTO master_records VALUES(21,'Employee master',$1),(22,'Employee master',$2),(23,'Employee master',$3)`,
  [{caliberId:'CMPL1001',name:'Ravi'},{caliberId:'CMPL1002',name:'Suresh'},{caliberId:'CMPL1003',name:'Mohan'}].map(JSON.stringify));
 const query=(sql,params)=>!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);
 const pool={query,connect:async()=>({query,release(){}})};
 const otps=[],clock={now:Date.parse('2026-12-15T06:00:00Z')};
 const changes=createHrAttendanceChange({pool,approvers:async()=>[],now:()=>clock.now,today:()=>'2026-12-15',log:()=>{},
  deliverOtp:async request=>{otps.push(request);return {sentTo:request.logins,channels:['telegram'],failures:[]};}});
 const all={sites:null},ask=(items,extra={})=>changes.sheetRequest({site:SITE,items,reason:'Verified by the shift in-charge',scope:all,actor:'Asha.MIS',actorName:'Asha',...extra});
 return {db,changes,otps,clock,all,ask};
};

test('one Director OTP decides every ticked line for the roster only; nothing of the trip cards or the register is written; taken back with the OTP',async t=>{
 const {db,changes,otps,clock,all,ask}=await fixture();
 t.after(()=>db.close());
 const items=[{decision:'POT',kind:'moreOt',employeeId:'CMPL1001',date:d(1),sheetSays:'OT',remark:'Two shifts, in-charge confirmed'},
  {decision:'P',kind:'away',employeeId:'CMPL1003',date:d(2),sheetSays:'P',awaySite:'Sasti OC'},
  {decision:'NOOT',kind:'lessOt',employeeId:'CMPL1002',date:d(1),sheetSays:'P'}];
 const asked=await ask(items);
 assert.equal(asked.lines,3,'the purple line is one line');
 assert.match(otps[0].message,/Final Attendance Roster/);
 assert.match(otps[0].message,/made A at Sasti OC/);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM mis_roster_sheet_decisions')).rows[0].n,0,'nothing before the OTP');
 const done=await changes.sheetVerify({id:asked.id,otp:otps[0].otp,scope:all,actor:'asha.mis'});
 assert.deepEqual([done.decided,done.present,done.absent],[3,0,0],'three lines: the purple line is one line, with its day at Sasti OC');
 assert.equal((await db.query('SELECT count(*)::int AS n FROM mis_shift_attendance')).rows[0].n,0,'no Present entry: the register is not changed');
 assert.equal((await db.query('SELECT count(*)::int AS n FROM mis_hr_attendance_changes')).rows[0].n,0);
 const here=await readSheetDecisions(db,{siteKey:'majri ob',from:d(1),to:d(14)});
 assert.deepEqual(here.map(r=>[r.number,r.date,r.decision]).sort(),[['1001',d(1),'POT'],['1002',d(1),'NOOT'],['1003',d(2),'P']]);
 const there=await readSheetDecisions(db,{siteKey:'sasti ob',from:d(1),to:d(14)});
 assert.deepEqual(there.map(r=>[r.number,r.date,r.decision,r.where]),[['1003',d(2),'A','away']]);
 // The list of the sheet's site holds all four, with what the comparison needs.
 const listed=(await changes.sheetList({site:SITE,from:d(1),to:d(14),scope:all})).changes.filter(c=>c.decision);
 assert.equal(listed.length,4);
 assert.ok(listed.every(c=>c.number&&c.otpFrom));
 const purple=listed.filter(c=>c.kind==='away');
 assert.deepEqual(purple.map(c=>[c.where,c.paired]).sort(),[['away',true],['here',true]]);
 assert.equal(sheetDoneWord(listed.find(c=>c.decision==='POT')),'→ P + OT (double duty) in the Final Attendance Roster');
 assert.deepEqual(sheetChangeTone(listed.find(c=>c.decision==='POT')),{kind:'moreOt',from:'cyan',to:'black',label:'Teal / black',back:false});
 // Taken back: the purple line's two days go together.
 clock.now+=61_000;
 const back=await ask([{decisionId:purple.find(c=>c.where==='here').id}]);
 assert.equal(back.lines,1);
 const undone=await changes.sheetVerify({id:back.id,otp:otps.at(-1).otp,scope:all,actor:'asha.mis'});
 assert.equal(undone.back,1,'one line taken back, its two days with it');
 assert.deepEqual((await readSheetDecisions(db,{siteKey:'sasti ob',from:d(1),to:d(14)})),[]);
 assert.equal((await readSheetDecisions(db,{siteKey:'majri ob',from:d(1),to:d(14)})).length,2);
 // Deciding a day again replaces its live decision and keeps the earlier one.
 clock.now+=61_000;
 const again=await ask([{decision:'P',kind:'moreOt',employeeId:'CMPL1001',date:d(1)}]).catch(error=>error);
 assert.equal(again.status,400,'a double duty line is given P + OT, not A → P');
 const redo=await ask([{decision:'POT',kind:'moreOt',employeeId:'CMPL1001',date:d(1),remark:'Again'}]);
 await changes.sheetVerify({id:redo.id,otp:otps.at(-1).otp,scope:all,actor:'asha.mis'});
 assert.equal((await db.query("SELECT count(*)::int AS n FROM mis_roster_sheet_decisions WHERE employee_number='1001'")).rows[0].n,2);
 assert.equal((await readSheetDecisions(db,{siteKey:'majri ob',from:d(1),to:d(14)})).find(r=>r.number==='1001').remark,'Again');
});

test('refused before the OTP: a brown line, a wrong decision, two decisions of one day',async t=>{
 const {db,ask}=await fixture();
 t.after(()=>db.close());
 await assert.rejects(ask([{decision:'P',kind:'vtc',employeeId:'CMPL1001',date:d(1)}]),error=>error.status===400);
 await assert.rejects(ask([{decision:'A',kind:'noCard',employeeId:'CMPL1001',date:d(1)}]),error=>error.status===400&&/cannot be chosen/.test(error.message));
 await assert.rejects(ask([{decision:'X',kind:'noCard',employeeId:'CMPL1001',date:d(1)}]),error=>error.status===400);
 await assert.rejects(ask([{decision:'A',kind:'card',employeeId:'CMPL1001',date:d(1)},{decision:'P',kind:'noCard',employeeId:'CMPL1001',date:d(1)}]),error=>error.status===400&&/different decisions/.test(error.message));
 await assert.rejects(ask([{decision:'P',kind:'noCard',employeeId:'CMPL9999',date:d(1)}]),error=>error.status===404);
});

test('the result PDF says the decisions, in English and Hindi, without a rupee figure; the money of the decisions made',()=>{
 const row={id:'r1',site:SITE,reason:'Verified',requested_by:'asha.mis',requested_name:'Asha',requested_at:'2026-12-15T06:00:00Z',used_at:'2026-12-15T06:05:00Z',used_by:'asha.mis',sent_to:['mohitchadda'],
  ops:[{mark:'decide',decision:'POT',where:'here',kind:'moreOt',date:d(1),shift:'',person:'1001',employeeId:'CMPL1001',name:'Ravi'},
   {mark:'decide',decision:'P',where:'here',kind:'away',date:d(2),shift:'',person:'1003',employeeId:'CMPL1003',name:'Mohan'},
   {mark:'decide',decision:'A',where:'away',kind:'away',site:'Sasti OC',date:d(2),shift:'',person:'1003',employeeId:'CMPL1003',name:'Mohan'}]};
 const record=sheetResultRecord(row);
 assert.equal(record.counts.decided,2);
 const en=sheetResultPart(record,'en'),hi=sheetResultPart(record,'hi');
 assert.match(en.subtitle,/2 decided for the Final Attendance Roster/);
 assert.ok(en.notes.some(n=>/Final Attendance Roster only/.test(n)));
 assert.ok(hi.notes.some(n=>/फ़ाइनल अटेंडेंस रोस्टर/.test(n)));
 assert.deepEqual(en.tables[0].rows.map(r=>r.at(-1)),['→ P + OT','A → P']);
 assert.ok(!JSON.stringify([en,hi]).includes('₹'));
 const money=sheetDoneMoney([{decision:'POT',kind:'noCard',where:'here',rate:1409},{decision:'A',kind:'card',where:'here',rate:1409},{decision:'P',kind:'away',where:'here',rate:1409},{decision:'A',kind:'away',where:'away',rate:1409}]);
 assert.deepEqual([money.loss,money.lossLines,money.profit,money.profitLines,money.nilLines],[2818,1,1409,1,1]);
});

test('the screen: a decision on each line, set for the ticked ones, the OTP window; the roster marks a decided day',()=>{
 const page=read('../src/site-sheet-trip-card.jsx'),bar=read('../src/site-sheet-otp-change.jsx'),roster=read('../src/final-roster.jsx');
 assert.match(page,/label:'Decision'/);
 assert.match(page,/decided:decidedOf\(made,tab\.run\.done\.site\)/,'the views read the decisions of their site');
 assert.match(bar,/Send for the Director OTP/);
 assert.match(bar,/Set ticked to:/);
 assert.match(bar,/Remark \(optional\)/);
 assert.match(bar,/decisionId:c\.id/,'a decision is taken back by its id');
 assert.match(roster,/fr-sheet-decided/);
 assert.match(roster,/Decided on Site Sheet vs Trip Card/);
 assert.match(read('../src/final-roster.css'),/\.fr-mark\.fr-sheet-decided\{/);
});

// Draws the real bar and OTP window (the way test/site-sheet-otp-change.test.mjs draws the list of changes).
test('drawn: the bar sets the ticked lines and sends for the OTP; the window lists each line with its decision and remark',async()=>{
 const React=(await import('react')).default,{renderToStaticMarkup}=await import('react-dom/server'),{transformWithOxc}=await import('vite');
 const rules=await import('../shared/site-sheet-otp-change.mjs'),decisions=await import('../shared/roster-sheet-decision.mjs');
 const {dmy}=await import('../shared/attendance-sheet-check.mjs'),{kindLabel}=await import('../shared/site-sheet-days.mjs');
 const {employeeNumber}=await import('../shared/hr-employee-master.mjs'),{CORRECTION_OTP_NAME}=await import('../shared/roster-correction.mjs'),{formatDisplayDateTime}=await import('../shared/date-time-format.mjs');
 const code=(await transformWithOxc(read('../src/site-sheet-otp-change.jsx').replace(/^import .*;\r?\n/gm,'').replace(/^export /gm,''),'site-sheet-otp-change.jsx',{jsx:{runtime:'classic'}})).code;
 const env={React,dmy,kindLabel,...rules,...decisions,employeeNumber,CORRECTION_OTP_NAME,formatDisplayDateTime,sheetApi:async()=>({})};
 const parts=new Function(...Object.keys(env),code+'\n;return {ChangeBar,OtpChangeDialog};')(...Object.values(env));
 const h=React.createElement;
 const ticked=[{id:'CMPL1001',name:'Ravi',date:d(1),kind:'moreOt',decision:'POT',sheetSays:'OT',pulseSays:'One duty: Shift A'},{id:'CMPL1003',name:'Mohan',date:d(2),kind:'noCard',decision:'P',sheetSays:'P',pulseSays:'No duty saved'},
  {id:'CMPL1004',name:'Kamal',date:d(2),kind:'vtc',sheetSays:'V'}];
 const bar=renderToStaticMarkup(h(parts.ChangeBar,{ticked,shown:3,rates:{1001:{'2026-12':1409},1003:{'2026-12':1409}},onTickShown(){},onClear(){},onAsk(){}}));
 assert.match(bar,/3 lines ticked/);
 assert.match(bar,/Send for the Director OTP · 2/,'the brown line is not sent');
 assert.match(bar,/Tentative loss ₹2,818/,'one OT day and one present day');
 for(const label of ['A → P','→ P + OT (double duty)','→ A','P + OT → P (remove OT)'])assert.ok(bar.includes(label),label);
 assert.match(bar,/<button type="button" class="ssc-ask-cancel" disabled="">→ A<\/button>/,'no ticked line takes A');
 const window=renderToStaticMarkup(h(parts.OtpChangeDialog,{session:{},site:SITE,to:'decide',lines:ticked,onDone(){},onCancel(){}}));
 assert.match(window,/Decide for the Final Attendance Roster · 2 lines · Majri OC/);
 assert.match(window,/1 · A → P/);assert.match(window,/1 · → P \+ OT \(double duty\)/);
 assert.match(window,/aria-label="Decision for CMPL1001 01-12-2026"/);
 assert.match(window,/aria-label="Remark for CMPL1003 02-12-2026"/);
 assert.match(window,/1 ticked line will not change/);
 assert.match(window,/The trip cards, their trips and hours, the register and the reports stay as they are/);
});
