// Payroll Dashboard, the reads behind the drill-down and Sr 3 · Exceptions (owner, 3 Dec 2026: "give me drill down
// option till the end and give me all the details step wise and also give me a note serial no wise where are we
// making some exceptions").
//   - a date opens its approvals, the people on duty (the attendance register's own answer) and one person's cards;
//   - Sr 3 lists what the payroll screens kept about things done differently, site-wise;
//   - a login sees only its sites at every read, nothing is written, and no amount or bank detail leaves the server.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {createPayrollDashboard,registerPayrollDashboard} from '../server/routes/payroll-dashboard.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';
import {OT_PAID} from '../shared/ot-switch.mjs';

const MAJRI=canonicalSiteName('Majri OC'),SASTI=canonicalSiteName('Sasti OC');
// A time of November 2026 by the Indian clock.
const at=(day,hour,minute=0)=>new Date(Date.UTC(2026,10,day,hour,minute)-330*60000).toISOString();
const date=day=>'2026-11-'+String(day).padStart(2,'0');
const approved=(level,day,hour,name)=>({level,action:'approved',by:'login'+level,name,at:at(day,hour),source:'Telegram'});
const straight=[approved(1,28,10,'SITE HR'),approved(2,28,12,'OFFICE HR'),approved(3,29,9,'RHR ONE'),approved(4,29,18,'DIRECTOR ONE')];
const unlocked={level:5,action:'unlocked',by:'office.hr',name:'OFFICE HR',at:at(29,19),source:'OTP from a Director',reason:'wrong driver on a card'};
const reopenedDay=[...straight,unlocked,{level:1,action:'batch_reopened',at:at(29,19,10)},{level:1,action:'batches_changed',at:at(29,19,40)},...straight];
const noWorkDay=[{level:1,action:'no_work_marked',by:'site.hr',name:'SITE HR',at:at(28,8),source:'MIS',reason:'mine closed, heavy rain'},...straight];
const TABLES=`
 CREATE TABLE mis_attendance_days(site_key TEXT NOT NULL,book_date DATE NOT NULL,site TEXT NOT NULL,level SMALLINT NOT NULL DEFAULT 1,status TEXT NOT NULL,trail JSONB NOT NULL DEFAULT '[]'::jsonb,locked_at TIMESTAMPTZ,PRIMARY KEY(site_key,book_date));
 CREATE TABLE mis_attendance_no_work(id TEXT PRIMARY KEY,site_key TEXT NOT NULL,book_date DATE NOT NULL,site TEXT NOT NULL,reason TEXT NOT NULL,marked_by TEXT NOT NULL,marked_name TEXT,marked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),removed_at TIMESTAMPTZ,removed_by TEXT,removed_reason TEXT);
 CREATE TABLE mis_vlb_batches(id BIGSERIAL PRIMARY KEY,site TEXT NOT NULL,book_date DATE NOT NULL,shift TEXT,closed_at TIMESTAMPTZ,deleted_at TIMESTAMPTZ,archived_at TIMESTAMPTZ);
 CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT NOT NULL,record_data JSONB NOT NULL);
 CREATE TABLE mis_log_books(id BIGSERIAL PRIMARY KEY,book_no TEXT UNIQUE,book_type TEXT NOT NULL,book_date DATE NOT NULL,site TEXT NOT NULL,data JSONB NOT NULL,created_by TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),revision INTEGER NOT NULL DEFAULT 1,deleted_at TIMESTAMPTZ);
 CREATE TABLE mis_final_roster_months(site_key TEXT NOT NULL,month TEXT NOT NULL,site TEXT NOT NULL,roster1 JSONB,roster2 JSONB,locked_at TIMESTAMPTZ,locked_by TEXT,locked_name TEXT,snapshot JSONB,trail JSONB NOT NULL DEFAULT '[]'::jsonb,PRIMARY KEY(site_key,month));
 CREATE TABLE mis_hr_attendance_changes(id TEXT PRIMARY KEY,site_key TEXT NOT NULL,site TEXT NOT NULL,book_date DATE NOT NULL,shift TEXT NOT NULL,employee_id TEXT NOT NULL,employee_name TEXT,mark TEXT NOT NULL,reason TEXT NOT NULL,requested_by TEXT NOT NULL,requested_name TEXT,otp_hash TEXT NOT NULL DEFAULT 'x',status TEXT NOT NULL DEFAULT 'sent',used_at TIMESTAMPTZ,start_time TEXT,end_time TEXT);
 CREATE TABLE mis_roster_punch_sanctions(id BIGSERIAL PRIMARY KEY,site_key TEXT NOT NULL,book_date DATE NOT NULL,employee_number TEXT NOT NULL,employee_name TEXT NOT NULL DEFAULT '',decision TEXT NOT NULL,reason TEXT NOT NULL,decided_by TEXT NOT NULL,decided_name TEXT NOT NULL DEFAULT '',decided_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
 CREATE TABLE mis_roster_staff_ot(id BIGSERIAL PRIMARY KEY,site_key TEXT NOT NULL,month TEXT NOT NULL,employee_number TEXT NOT NULL,employee_name TEXT NOT NULL DEFAULT '',ot_days INTEGER NOT NULL,reason TEXT NOT NULL,entered_by TEXT NOT NULL,entered_name TEXT NOT NULL DEFAULT '',entered_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
 CREATE TABLE mis_salary_runs(id BIGSERIAL PRIMARY KEY,calc_no TEXT UNIQUE,site_key TEXT NOT NULL,site TEXT NOT NULL,month TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'saved',lines JSONB NOT NULL,totals JSONB NOT NULL,scheme TEXT NOT NULL DEFAULT 'ALL',saved_by TEXT NOT NULL,saved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),replaced_at TIMESTAMPTZ,replaced_by TEXT);
 CREATE TABLE mis_salary_trail(id BIGSERIAL PRIMARY KEY,site_key TEXT NOT NULL,month TEXT NOT NULL,calc_no TEXT NOT NULL,action TEXT NOT NULL,by_login TEXT NOT NULL,by_name TEXT NOT NULL DEFAULT '',at TIMESTAMPTZ NOT NULL,employee_number TEXT,employee_name TEXT,remark TEXT NOT NULL DEFAULT '',details JSONB NOT NULL DEFAULT '{}'::jsonb);`;
const ALL_TABLES=['mis_attendance_days','mis_attendance_no_work','mis_vlb_batches','master_records','mis_log_books','mis_final_roster_months','mis_hr_attendance_changes','mis_roster_punch_sanctions','mis_roster_staff_ot','mis_salary_runs','mis_salary_trail'];

// The attendance register's answer, as server/rules/attendance-read.mjs sends it: Majri OC and Sasti OC on 8 November.
const REGISTER={lockedDays:[MAJRI+'|'+date(8),SASTI+'|'+date(8)],
 otDuties:[{id:'k1',date:date(8),shift:'Shift A',site:'Majri OC',siteKey:MAJRI,employeeKey:'e8812',employeeId:'CMPL8812',caliberCode:'CMPL8812',employeeName:'RAM KUMAR',doors:'D-14',makeModel:'BEML BH60',logBook:'VLB',flag:'normal',flagLabel:'Normal duty',hours:7.5,trips:14,books:'VLB-0811-0001; VLB-0811-0002',source:'scanned',batches:'Majri Shift A'},
  {id:'k2',date:date(8),shift:'Shift B',site:'Majri OC',siteKey:MAJRI,employeeKey:'e1721',employeeId:'CMPL1721',employeeName:'SHYAM LAL',doors:'EX-2',makeModel:'',logBook:'ELB',flag:'orange',flagLabel:'ORANGE — two shifts back to back',hours:8,trips:null,books:'ELB-0811-0007',source:'manual',batches:'Majri Shift B'},
  {id:'k3',date:date(7),shift:'Shift A',site:'Majri OC',siteKey:MAJRI,employeeKey:'e8812',employeeId:'CMPL8812',employeeName:'RAM KUMAR',books:'VLB-0711-0001',logBook:'VLB',source:'scanned'},
  {id:'k4',date:date(8),shift:'Shift A',site:'Sasti OC',siteKey:SASTI,employeeKey:'e7002',employeeId:'CMPL7002',employeeName:'OTHER SITE',books:'VLB-0811-0900',logBook:'VLB',source:'scanned'}],
 // The register's presence list holds the card duties too, one line per machine (server/rules/manpower-report.mjs):
 // they must not be listed a second time beside the duty lines.
 attendanceEquipment:[{id:'p1',date:date(8),shift:'Shift A',site:'Majri OC',siteKey:MAJRI,employeeKey:'e8812',employeeId:'CMPL8812',employeeName:'RAM KUMAR',doors:'D-14',makeModel:'BEML BH60',status:'Present — with trips',trips:9,actual:true,actualLabel:'Yes',flag:'normal',flagLabel:'Normal duty',source:'scanned',batches:'Majri Shift A'},
  {id:'p2',date:date(8),shift:'Shift A',site:'Majri OC',siteKey:MAJRI,employeeKey:'e8812',employeeId:'CMPL8812',employeeName:'RAM KUMAR',doors:'D-15',makeModel:'BEML BH60',status:'Present — with trips',trips:5,actual:false,actualLabel:'No — second machine',flag:'normal',flagLabel:'Normal duty',source:'scanned',batches:'Majri Shift A'},
  {id:'p3',date:date(8),shift:'Shift B',site:'Majri OC',siteKey:MAJRI,employeeKey:'e1721',employeeId:'CMPL1721',employeeName:'SHYAM LAL',doors:'EX-2',makeModel:'',status:'Present',trips:null,actual:true,actualLabel:'Yes',flag:'orange',flagLabel:'ORANGE — two shifts back to back',source:'manual',batches:'Majri Shift B'},
  {date:date(8),shift:'Shift A',site:'Majri OC',siteKey:MAJRI,employeeKey:'e3040',employeeId:'CMPL3040',employeeName:'MOHAN DAS',doors:'D-20',makeModel:'',flag:'zero',flagLabel:'BLUE — Present with 0 trips',trips:0,actual:true},
  {date:date(8),shift:'',site:'Majri OC',siteKey:MAJRI,employeeKey:'e5050',employeeId:'CMPL5050',employeeName:'SITA RAM',doors:'',flag:'vtc',flagLabel:'VTC Training',actual:true}],
 exceptions:[{id:'x1',date:date(8),site:'Majri OC',shift:'Shift C',door:'D-31',employeeId:'CMPL9090',employeeName:'GOPAL RAO',book:'VLB-0811-0044',batches:'Majri Shift C',reason:'Attendance not counted: marked absent in HR Pulse with OTP by HR ONE (left at 10). The card and its trips are kept.',record:{data:{accountNo:'never sent'}}},
  {id:'x2',date:date(8),site:'Majri OC',shift:'Shift A',door:'D-14',employeeId:'CMPL8812',employeeName:'RAM KUMAR',book:'VLB-0811-0001',batches:'Majri Shift A',reason:'Equipment master match is missing.'},
  {id:'x3',date:date(8),site:'Majri OC',shift:'Shift C',door:'D-40',employeeId:'',employeeName:'UNKNOWN DRIVER',book:'VLB-0811-0050',batches:'Majri Shift C',reason:'Caliber ID is not in Employee Master.'},
  {id:'x4',date:date(9),site:'Majri OC',shift:'Shift A',book:'VLB-0911-0001',reason:'Another date.'}],hrChanges:[]};

const fixture=async(over={})=>{
 const db=new PGlite();
 await db.exec(TABLES);
 const query=(sql,params)=>!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);
 const pool={query},clock={now:Date.parse('2026-12-03T05:00:00Z')},calls={detail:[],register:[]};
 const day=(number,more={})=>({site:'Majri OC',siteKey:MAJRI,date:date(number),batches:3,open:0,shifts:['Shift A','Shift B','Shift C'],noWork:null,level:5,status:'locked',corrected:false,sentBack:null,trail:straight,lockedAt:at(29,18),approvers:{1:['site.hr'],4:['director.one']},...more});
 const attendance={from:'2026-11-01',until:'2026-11-20',noBatch:[{site:'Majri OC',siteKey:MAJRI,date:date(4)}],
  days:[day(8,{trail:reopenedDay,lockedAt:at(30,11)}),day(9,{batches:1,shifts:['Shift A']}),day(15,{batches:0,shifts:[],noWork:{reason:'mine closed, heavy rain'},trail:noWorkDay}),{...day(8),site:'Sasti OC',siteKey:SASTI}]};
 const approval={overview:async()=>attendance,loginNames:async()=>new Map([['maker.one','MAKER ONE'],['rhr.one','RHR ONE']]),
  // The approval screen's own read of a date: its batches (no closing time) and the count of its cards.
  dayDetail:async asked=>{calls.detail.push(asked);if(asked.date===date(15))return {site:asked.site,date:asked.date,batches:[],noWork:{reason:'mine closed, heavy rain'},summary:{cards:0,vlb:0,elb:0,lmv:0,present:0,people:0,training:0,od:0}};
   return {site:asked.site,date:asked.date,batches:[{id:1,shift:'Shift A',closed:true,createdBy:'maker.one'},{id:2,shift:'Shift B',closed:true,createdBy:'maker.two'},{id:3,shift:'Shift C',closed:true,createdBy:'maker.one'}],noWork:null,summary:{cards:212,vlb:150,elb:50,lmv:12,present:214,people:198,training:1,od:0}};}};
 const roster={ensure:async()=>{}};
 // Office HR of Majri OC only; a Director of every site.
 const salary={monthRuns:async()=>[],masterGlance:async()=>({sites:[],hrWarning:''}),rolesFor:async user=>site=>({view:user.login==='director.one'||user.login==='office.hr'&&canonicalSiteName(site)===MAJRI})};
 const attendanceRead=async asked=>{calls.register.push(asked);return REGISTER;};
 const dashboard=createPayrollDashboard({pool,approval,roster,salary,attendanceRead,now:()=>clock.now,...over});
 const counts=async()=>Object.fromEntries(await Promise.all(ALL_TABLES.map(async table=>[table,Number((await db.query(`SELECT COUNT(*)::int AS n FROM ${table}`)).rows[0].n)])));
 // Majri OC made all three shifts on the 8th, and only Shift A on the 9th.
 for(const [n,shift] of [[8,'Shift A'],[8,'Shift B'],[8,'Shift C'],[9,'Shift A']])await db.query('INSERT INTO mis_vlb_batches(site,book_date,shift,closed_at) VALUES($1,$2,$3,$4)',['Majri OC',date(n),shift,at(n+1,6,10)]);
 return {db,dashboard,clock,calls,counts,office:{login:'office.hr',name:'Office HR',administrator:false},director:{login:'director.one',name:'Director One',administrator:false}};
};
const refused=(promise,status,pattern)=>assert.rejects(promise,error=>{assert.equal(error.status,status,error.message);if(pattern)assert.match(error.message,pattern);return true;});
// Nothing of a bank account, an identity number or an amount.
const NEVER=/accountNo|ifsc|"pan"|"uan"|aadhaar|to_pay|toPay|"details"|"totals"|"gross"|₹/i;

test('Step 2 · Days: each date says its batches, who locked it, whether the register counts it and what was done differently',async()=>{
 const {dashboard,office}=await fixture();
 const answer=await dashboard.site({site:'Majri OC',month:'2026-11',list:'days',user:office}),of=number=>answer.boxes[number-1];
 assert.equal(answer.registerRead,true);
 assert.deepEqual([of(8).label,of(8).batches,of(8).shifts,of(8).lockedBy,of(8).lockedAt,of(8).countedLabel,of(8).different,of(8).opens],['Locked',3,['Shift A','Shift B','Shift C'],'DIRECTOR ONE',at(30,11),'Yes','Reopened by OTP once',true]);
 // Locked by the Directors with only Shift A made: the register does not hold the date.
 assert.deepEqual([of(9).label,of(9).countedLabel,of(9).different],['Locked','No: its shifts do not make the whole day','']);
 assert.deepEqual([of(15).label,of(15).countedLabel,of(15).different],['Locked · No work at site','No work at site','No work at site']);
 assert.deepEqual([of(4).state,of(4).opens,of(21).state,of(21).opens],['no_batch',false,'outside',false]);
});

test('Step 3 · Approvals: the history of a date, its batches with their closing times, and the cards in words',async()=>{
 const {dashboard,calls,office,db}=await fixture();
 const day=await dashboard.day({site:'Majri OC',date:date(8),user:office});
 assert.deepEqual([day.site,day.siteKey,day.date,day.stands,day.countedLabel,day.lockedBy],['Majri OC',MAJRI,date(8),'Locked','Yes','DIRECTOR ONE']);
 assert.equal(day.trail.length,11);
 assert.deepEqual(day.trail.slice(3,7).map(line=>[line.level,line.what,line.by,line.from,line.reason]),[['Directors','Approved','DIRECTOR ONE','Telegram',''],['Locked day','Reopened with an OTP','OFFICE HR','OTP from a Director','wrong driver on a card'],
  ['Site HR','Batch reopened or added at the site','at the site (name not kept)','',''],['Site HR','Batches changed: the day starts again at Site HR','at the site (name not kept)','','']]);
 assert.deepEqual(day.batches.map(batch=>[batch.shift,batch.closed,new Date(batch.closedAt).toISOString(),batch.createdBy]),[['Shift A',true,at(9,6,10),'MAKER ONE'],['Shift B',true,at(9,6,10),'maker.two'],['Shift C',true,at(9,6,10),'MAKER ONE']]);
 assert.deepEqual(day.words,['Batches: Shift A (closed 09-11 06:10, made by MAKER ONE); Shift B (closed 09-11 06:10, made by maker.two); Shift C (closed 09-11 06:10, made by MAKER ONE).',
  'Cards: 212 (VLB 150, ELB 50, LMV 12) · duties present 214 · people 198 · VTC Training 1 · On Duty (OD) 0.']);
 assert.deepEqual(calls.detail,[{site:'Majri OC',date:date(8)}]);
 // A "No work at site" date: who marked it, when and why. It has no card, so no count of cards is said.
 await db.query("INSERT INTO mis_attendance_no_work(id,site_key,book_date,site,reason,marked_by,marked_name,marked_at) VALUES('n1',$1,$2,'Majri OC','mine closed, heavy rain','site.hr','SITE HR',$3)",[MAJRI,date(15),at(28,8)]);
 const noWork=await dashboard.day({site:'Majri OC',date:date(15),user:office});
 assert.deepEqual([noWork.stands,noWork.trail[0].what,noWork.trail[0].reason,noWork.words],['Locked · No work at site','Marked "No work at site"','mine closed, heavy rain',['Marked "No work at site" by SITE HR 28-11 08:00: "mine closed, heavy rain".']]);
});

test('Step 3: a date that left the approval list keeps its history; a date with nothing says so and asks nobody',async()=>{
 const {dashboard,calls,office,db}=await fixture();
 // 12 November was marked "No work at site", then reopened with an OTP: the mark is taken off and the date leaves the list.
 const trail=[{level:1,action:'no_work_marked',by:'site.hr',name:'SITE HR',at:at(28,8),source:'MIS',reason:'strike at the mine'},approved(1,28,8,'SITE HR'),{...unlocked,level:2,reason:'work was done after all'}];
 await db.query("INSERT INTO mis_attendance_days(site_key,book_date,site,level,status,trail) VALUES($1,$2,'Majri OC',1,'unlocked',$3::jsonb)",[MAJRI,date(12),JSON.stringify(trail)]);
 await db.query("INSERT INTO mis_attendance_no_work(id,site_key,book_date,site,reason,marked_by,marked_name,marked_at,removed_at,removed_by,removed_reason) VALUES('n2',$1,$2,'Majri OC','strike at the mine','site.hr','SITE HR',$3,$4,'Director OTP for office.hr','work was done after all')",[MAJRI,date(12),at(28,8),at(29,19)]);
 const gone=await dashboard.day({site:'Majri OC',date:date(12),user:office});
 assert.deepEqual(gone.trail.map(line=>[line.level,line.what]),[['Site HR','Marked "No work at site"'],['Site HR','Approved'],['Office HR','Reopened with an OTP']]);
 assert.deepEqual(gone.words,['Marked "No work at site" by SITE HR 28-11 08:00: "strike at the mine". The mark was taken off 29-11 19:00 (Director OTP for office.hr): "work was done after all".']);
 // Nothing kept: no batch, no mark, no saved day. The approval screen is not asked (it refuses such a date).
 const none=await dashboard.day({site:'Majri OC',date:date(5),user:office});
 assert.deepEqual([none.trail,none.batches,none.summary,none.words],[[],[],null,['Not due yet: nothing is kept for this date yet.']]);
 const outside=await dashboard.day({site:'Majri OC',date:date(25),user:office});
 assert.deepEqual(outside.words,['Outside the approval window: nothing is kept for this date yet.']);
 assert.deepEqual(calls.detail,[]);
 for(const bad of ['2026-11-31','2026-11-8','2026-10-31','',undefined])await refused(dashboard.day({site:'Majri OC',date:bad,user:office}),400,/Choose a date/);
 await refused(dashboard.day({site:'Nowhere',date:date(8),user:office}),400,/Choose a site/);
});

test('Step 4 · People on duty are exactly the attendance register\'s, read once a minute for a site and date',async()=>{
 const {dashboard,calls,clock,office}=await fixture();
 const people=await dashboard.dayPeople({site:'Majri OC',date:date(8),user:office});
 assert.deepEqual([people.counted,people.reason,people.duties,people.people],[true,'',4,4]);
 assert.deepEqual(people.lines.map(line=>[line.employeeId,line.employeeName,line.shift,line.cameFrom,line.machine,line.trips,line.entered,line.batch,line.cards,line.counted]),[
  ['CMPL8812','RAM KUMAR','Shift A','VLB card','D-14 · BEML BH60',14,'Scanned','Majri Shift A','VLB-0811-0001; VLB-0811-0002',true],
  ['CMPL1721','SHYAM LAL','Shift B','ELB card','EX-2',null,'Manual','Majri Shift B','ELB-0811-0007',true],
  ['CMPL3040','MOHAN DAS','Shift A','Present — 0 trips','D-20',0,'Manual','','',true],
  ['CMPL5050','SITA RAM','','VTC Training','',null,'Manual','','',true],
  ['CMPL9090','GOPAL RAO','Shift C','Card VLB-0811-0044','D-31',null,'','Majri Shift C','VLB-0811-0044',false],
  ['','UNKNOWN DRIVER','Shift C','Card VLB-0811-0050','D-40',null,'','Majri Shift C','VLB-0811-0050',false]]);
 // The register's own reason for a card it left out; an OT colour is said on the duty; a review line that does not
 // touch attendance (the equipment master) is not listed here, it is on the card in Step 5.
 assert.deepEqual(people.lines.map(line=>line.note),['','ORANGE — two shifts back to back','','','Not counted: Attendance not counted: marked absent in HR Pulse with OTP by HR ONE (left at 10). The card and its trips are kept.','Not counted: Caliber ID is not in Employee Master.']);
 assert.deepEqual(people.lines.map(line=>line.open),['e8812','e1721','e3040','e5050','card:VLB-0811-0044','card:VLB-0811-0050']);
 assert.ok(people.lines.every(line=>!('employeeKey' in line)&&!('books' in line)));
 assert.doesNotMatch(JSON.stringify(people),NEVER);
 // The register is asked for that one site and date, as the Final Attendance Roster asks it, and its answer is kept a minute.
 await dashboard.dayPeople({site:'Majri OC',date:date(8),user:office});
 assert.deepEqual(calls.register,[{from:date(8),to:date(8),scope:{sites:[MAJRI]}}]);
 clock.now+=61_000;
 await dashboard.dayPeople({site:'Majri OC',date:date(8),user:office});
 assert.equal(calls.register.length,2);
 // A date the register leaves out, though the Directors locked it: nobody is worked out here, and the reason is said.
 const left=await dashboard.dayPeople({site:'Majri OC',date:date(9),user:office});
 assert.deepEqual([left.counted,left.reason,left.lines,left.duties,left.people],[false,'No: its shifts do not make the whole day',[],0,0]);
 // No register handed in: the step cannot open, and says so.
 const bare=await fixture({attendanceRead:null});
 await refused(bare.dashboard.dayPeople({site:'Majri OC',date:date(8),user:bare.office}),503,/attendance register/);
});

test('Step 5 · Cards: the saved cards behind one person\'s duties, and an entry that has no card',async()=>{
 const {dashboard,db,office}=await fixture();
 const card=(no,type,site,data,more={})=>db.query('INSERT INTO mis_log_books(book_no,book_type,book_date,site,data,created_by,created_at,updated_at,revision,deleted_at) VALUES($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10)',[no,type,more.date||date(8),site,JSON.stringify(data),more.by||'maker.one',at(9,5),at(9,5,30),more.revision||1,more.deleted||null]);
 await card('VLB-0811-0001','vehicle','Majri OC',{manualShift:'Shift A',door:'D-14',openingHmr:1200.5,closingHmr:1204,openingKmr:8000,closingKmr:8061,completedTrips:8,scanCardId:'scan-1',accountNo:'never sent'});
 await card('VLB-0811-0002','vehicle','Majri OB',{manualShift:'Shift A',door:'D-14',openingHmr:1204,closingHmr:1208,totalTrips:6},{revision:3,by:'maker.two'});
 await card('VLB-0811-0900','vehicle','Sasti OC',{manualShift:'Shift A',door:'S-1'});
 const answer=await dashboard.cards({site:'Majri OC',date:date(8),employee:'e8812',user:office});
 assert.deepEqual([answer.employeeId,answer.employeeName,answer.cards.length,answer.entries],['CMPL8812','RAM KUMAR',2,[]]);
 assert.deepEqual(answer.cards.map(one=>[one.cardNo,one.book,one.shift,one.machine,one.openingHmr,one.closingHmr,one.openingKmr,one.closingKmr,one.trips,one.entered,one.savedBy,one.revision,one.batch,one.review]),[
  ['VLB-0811-0001','VLB','Shift A','D-14',1200.5,1204,8000,8061,8,'Scanned','MAKER ONE',1,'Majri Shift A','Equipment master match is missing.'],
  ['VLB-0811-0002','VLB','Shift A','D-14',1204,1208,null,null,6,'Manual','maker.two',3,'Majri Shift A','']]);
 assert.deepEqual([new Date(answer.cards[0].savedAt).toISOString(),answer.cards[0].changedAt,new Date(answer.cards[1].changedAt).toISOString()],[at(9,5),null,at(9,5,30)]);
 assert.doesNotMatch(JSON.stringify(answer),NEVER);
 // A zero-trip entry has no card: the step shows the entry.
 const entry=await dashboard.cards({site:'Majri OC',date:date(8),employee:'e3040',user:office});
 assert.deepEqual([entry.cards,entry.entries],[[],[{what:'Present — 0 trips',shift:'Shift A',machine:'D-20',note:''}]]);
 // A card the register left out opens by its number; one that is not saved any more says so.
 const left=await dashboard.cards({site:'Majri OC',date:date(8),employee:'card:VLB-0811-0044',user:office});
 assert.deepEqual(left.cards.map(one=>[one.cardNo,one.book,one.review]),[['VLB-0811-0044','','Attendance not counted: marked absent in HR Pulse with OTP by HR ONE (left at 10). The card and its trips are kept.']]);
 const lost=await dashboard.cards({site:'Majri OC',date:date(8),employee:'e1721',user:office});
 assert.deepEqual(lost.cards.map(one=>[one.cardNo,one.review]),[['ELB-0811-0007','This card is not among the saved cards of this date any more.']]);
 await refused(dashboard.cards({site:'Majri OC',date:date(8),employee:'e7002',user:office}),404,/no duty on this date/);
 await refused(dashboard.cards({site:'Majri OC',date:date(9),employee:'e8812',user:office}),404,/no duty on this date/);
 await refused(dashboard.cards({site:'Majri OC',date:date(8),employee:'',user:office}),400,/Choose a person/);
});

const seedMonth=async db=>{
 const savedDay=(siteKey,site,n,status,trail,level=5)=>db.query('INSERT INTO mis_attendance_days(site_key,book_date,site,level,status,trail,locked_at) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7)',[siteKey,date(n),site,level,status,JSON.stringify(trail),level>=5?at(29,18):null]);
 await savedDay(MAJRI,'Majri OC',8,'locked',reopenedDay);
 await savedDay(MAJRI,'Majri OC',9,'locked',straight);
 await savedDay(MAJRI,'Majri OC',15,'locked',noWorkDay);
 await savedDay(SASTI,'Sasti OC',8,'sent_back',[{level:1,action:'sent_back',by:'s.hr',name:'SASTI HR',at:at(28,9),source:'Telegram',reason:'two cards missing'}],1);
 await db.query("INSERT INTO mis_attendance_no_work(id,site_key,book_date,site,reason,marked_by) VALUES('n1',$1,$2,'Majri OC','mine closed, heavy rain','site.hr')",[MAJRI,date(15)]);
 await db.query("INSERT INTO mis_hr_attendance_changes(id,site_key,site,book_date,shift,employee_id,employee_name,mark,reason,requested_by,requested_name,status,used_at) VALUES('h1',$1,'Majri OC',$2,'Shift A','CMPL8812','RAM KUMAR','present','card missed at the site','hr.one','HR ONE','used',$3),('h2',$1,'Majri OC',$2,'Shift B','CMPL1721','SHYAM LAL','absent','asked, never entered','hr.one','HR ONE','sent',NULL)",[MAJRI,date(8),at(28,11,2)]);
 await db.query("INSERT INTO mis_roster_punch_sanctions(site_key,book_date,employee_number,employee_name,decision,reason,decided_by,decided_name,decided_at) VALUES($1,$2,'3040','MOHAN DAS','HD','left early, sick','hr.two','HR TWO',$3)",[MAJRI,date(12),at(30,12)]);
 await db.query("INSERT INTO mis_roster_staff_ot(site_key,month,employee_number,employee_name,ot_days,reason,entered_by,entered_at) VALUES($1,'2026-11','3040','MOHAN DAS',2,'two extra shifts','hr.two',$2),($1,'2026-12','3040','MOHAN DAS',1,'another month','hr.two',$2)",[MAJRI,at(30,12,30)]);
 await db.query("INSERT INTO mis_final_roster_months(site_key,month,site,trail) VALUES($1,'2026-11','Majri OC',$2::jsonb)",[MAJRI,JSON.stringify([{action:'roster1-final',name:'HR ONE',at:at(30,15)},{action:'locked',name:'HR ONE',at:at(30,16)},{action:'unlocked',by:'office.hr',name:'OFFICE HR',at:at(30,17),reason:'two people left out'}])]);
 await db.query(`INSERT INTO mis_salary_runs(calc_no,site_key,site,month,lines,totals,scheme,saved_by,replaced_at,replaced_by) VALUES('SC-0002',$1,'Majri OC','2026-11','[{"gross":51000,"accountNo":"38200114567"}]','{"toPay":51000}','HPC','office.hr',$2,'office.hr'),('SC-0003',$1,'Majri OC','2026-11','[{"gross":40000}]','{"toPay":40000}','HPC','office.hr',NULL,NULL)`,[MAJRI,at(30,18)]);
 await db.query(`INSERT INTO mis_salary_trail(site_key,month,calc_no,action,by_login,by_name,at,employee_number,employee_name,remark,details) VALUES($1,'2026-11','SC-0003','held','rhr.one','RHR ONE',$2,'8812','RAM KUMAR','left without notice','{"toPay":51234}'),
  ($1,'2026-11','SC-0003','approved','director.one','DIRECTOR ONE',$3,NULL,NULL,'','{"total":900000}'),($1,'2026-11','SC-0003','sent-back','rhr.one','',$3,NULL,NULL,'advance not deducted','{}')`,[MAJRI,at(30,19,30),at(30,20)]);
};

test('Sr 3 · Exceptions: one line for each thing done differently, counted per site, with who, when and why',async()=>{
 const {dashboard,db,office,director}=await fixture();
 await seedMonth(db);
 const step1=await dashboard.exceptions({month:'2026-11',user:director}),line=name=>step1.sites.find(one=>one.site===name);
 assert.deepEqual(step1.groups.map(group=>group.key),['noWork','reopened','sentBack','batches','notCounted','hrPulse','punchOt','roster','sheets','holds']);
 assert.deepEqual(line('Majri OC').counts,{noWork:1,reopened:1,sentBack:0,batches:0,notCounted:1,hrPulse:1,punchOt:2,roster:1,sheets:2,holds:1,all:10});
 assert.deepEqual(line('Sasti OC').counts,{noWork:0,reopened:0,sentBack:1,batches:0,notCounted:0,hrPulse:0,punchOt:0,roster:0,sheets:0,holds:0,all:1});
 assert.deepEqual([step1.total.site,step1.total.counts.all,step1.total.counts.sentBack,step1.total.counts.holds],[`All ${step1.sites.length} sites`,11,1,1]);
 assert.deepEqual(step1.standing,['Days are approved for 01-11-26 to 20-11-26 only. The other dates of the month are in no count, and salary still divides by the month\'s 30 days.',...(OT_PAID?[]:['OT is not calculated at present: everybody has 0 OT days.'])]);
 const step2=await dashboard.exceptionsOf({site:'Majri OC',month:'2026-11',user:office});
 // Oldest first, as each was done.
 assert.deepEqual(step2.lines.map(one=>one.kind),[1,5,15,2,6,7,9,10,13,11]);
 assert.deepEqual(step2.lines.slice(0,7).map(one=>[one.date,one.payrollSr,one.what,one.employee,one.by,one.reason,one.opensDay]),[
  [date(15),'1','Locked as "No work at site" (no batch)','','SITE HR','mine closed, heavy rain',true],
  [date(8),'1','Marked present from HR Pulse with OTP (no card) · Shift A','CMPL8812 RAM KUMAR','HR ONE','card missed at the site',true],
  [date(9),'1','Locked by the Directors but not counted in attendance: its shifts do not make the whole day','','DIRECTOR ONE','',true],
  [date(8),'1','Day reopened with an OTP from a Director · then the batch was reopened 29-11 19:10 and closed again 29-11 19:40','','OFFICE HR','wrong driver on a card',true],
  [date(12),'2','Single punch decided by HR: Half day','3040 MOHAN DAS','HR TWO','left early, sick',false],
  [null,'2','OT days of other staff entered by HR: 2','3040 MOHAN DAS','hr.two','two extra shifts',false],
  [null,'3','Roster unlocked with a Director\'s OTP','','OFFICE HR','two people left out',false]]);
 // A row that kept only the login says the person's name where the approval screens know it.
 assert.deepEqual(step2.lines.slice(7).map(one=>[one.payrollSr,one.what,one.employee,one.by,one.reason]),[['7','Salary sheet SC-0002 (HPC) saved again','','office.hr',''],['9, 10','Salary put on hold · SC-0003','8812 RAM KUMAR','RHR ONE','left without notice'],['4, 9, 10','Sheet sent back · SC-0003','','RHR ONE','advance not deducted']]);
 assert.deepEqual(new Date(step2.lines[3].at).toISOString(),at(29,19));
 assert.ok(step2.lines.every(one=>!('siteKey' in one)));
 // One column of the site.
 const holds=await dashboard.exceptionsOf({site:'Majri OC',month:'2026-11',group:'holds',user:office});
 assert.deepEqual([holds.groupLabel,holds.lines.length,holds.lines[0].employee],['Holds put and taken off',1,'8812 RAM KUMAR']);
 await refused(dashboard.exceptionsOf({site:'Majri OC',month:'2026-11',group:'everything',user:office}),400,/Choose a column/);
 await refused(dashboard.exceptions({month:'2026-10',user:office}),400,/Choose a month/);
 // No amount, no bank detail, no line of a sheet: the saved figures stay where they are.
 assert.doesNotMatch(JSON.stringify([step1,step2,holds]),NEVER);
 assert.doesNotMatch(JSON.stringify([step1,step2,holds]),/51000|51234|900000|40000|38200114567/);
});

test('Sr 3 reads a server where a payroll screen was never opened: a table not made yet is no exception, any other fault is said',async()=>{
 const {dashboard,db,director}=await fixture();
 await seedMonth(db);
 await db.exec('DROP TABLE mis_roster_staff_ot;DROP TABLE mis_salary_trail;DROP TABLE mis_hr_attendance_changes;');
 const answer=await dashboard.exceptions({month:'2026-11',user:director});
 assert.deepEqual(answer.sites.find(one=>one.site==='Majri OC').counts,{noWork:1,reopened:1,sentBack:0,batches:0,notCounted:1,hrPulse:0,punchOt:1,roster:1,sheets:1,holds:0,all:6});
 // The batches cannot be read: no date is called "not counted" on a guess.
 const blind=await fixture();
 await seedMonth(blind.db);
 await blind.db.exec('DROP TABLE mis_vlb_batches;');
 const days=await blind.dashboard.site({site:'Majri OC',month:'2026-11',list:'days',user:blind.office});
 assert.deepEqual([days.registerRead,days.boxes[8].countedLabel,days.boxes[7].countedLabel],[false,'','']);
 assert.equal((await blind.dashboard.exceptions({month:'2026-11',user:blind.director})).sites.find(one=>one.site==='Majri OC').counts.notCounted,0);
 // A fault that is not a missing table is not swallowed.
 const broken=await fixture();
 await broken.db.exec('ALTER TABLE mis_roster_punch_sanctions DROP COLUMN decision;');
 await assert.rejects(broken.dashboard.exceptions({month:'2026-11',user:broken.director}),/decision/);
});

test('a login sees only its sites at every read, and nothing is written by any of them',async()=>{
 const {dashboard,db,counts,office,director}=await fixture();
 await seedMonth(db);
 const before=await counts();
 for(const read of [()=>dashboard.day({site:'Sasti OC',date:date(8),user:office}),()=>dashboard.dayPeople({site:'Sasti OC',date:date(8),user:office}),()=>dashboard.cards({site:'Sasti OC',date:date(8),employee:'e7002',user:office}),
  ()=>dashboard.exceptionsOf({site:'Sasti OC',month:'2026-11',user:office}),()=>dashboard.site({site:'Sasti OC',month:'2026-11',list:'days',user:office})])await refused(read(),403,/Salary of Sasti OC is not given to your login/);
 const mine=await dashboard.exceptions({month:'2026-11',user:office});
 assert.deepEqual(mine.sites.map(one=>one.site),['Majri OC']);
 assert.equal(mine.total,null);
 assert.doesNotMatch(JSON.stringify(mine),/Sasti|two cards missing/);
 // The Director sees both, and the other site's people only under that site.
 const all=await dashboard.exceptions({month:'2026-11',user:director});
 assert.equal(all.sites.find(one=>one.site==='Sasti OC').counts.sentBack,1);
 assert.deepEqual((await dashboard.exceptionsOf({site:'Sasti OC',month:'2026-11',user:director})).lines.map(one=>[one.what,one.by,one.reason]),[['Day sent back by Site HR','SASTI HR','two cards missing']]);
 assert.deepEqual((await dashboard.dayPeople({site:'Sasti OC',date:date(8),user:director})).lines.map(line=>line.employeeName),['OTHER SITE']);
 assert.deepEqual((await dashboard.dayPeople({site:'Majri OC',date:date(8),user:director})).lines.map(line=>line.employeeName).includes('OTHER SITE'),false);
 await dashboard.day({site:'Majri OC',date:date(8),user:office});await dashboard.dayPeople({site:'Majri OC',date:date(8),user:office});await dashboard.cards({site:'Majri OC',date:date(8),employee:'e8812',user:office});
 assert.deepEqual(await counts(),before);
});

test('the new reads go through the MIS allow-list as reads only, and the file reaches for nothing that writes',async()=>{
 const login=pages=>({permissions:{separateMisCredentials:true,misDesktopAccess:pages,misAccess:pages}});
 const paths=['/api/payroll-dashboard/day','/api/payroll-dashboard/day-people','/api/payroll-dashboard/cards','/api/payroll-dashboard/exceptions','/api/payroll-dashboard/exceptions/site','/api/payroll-dashboard/roster-people','/api/payroll-dashboard/person','/api/payroll-dashboard/sheet'];
 for(const path of paths){
  assert.equal(misRequestAllowed(login(['Reports']),{method:'GET',path}),true,path);
  assert.equal(misRequestAllowed(login(['Reports']),{method:'POST',path}),false,path);
 }
 assert.equal(misRequestAllowed(login(['Reports']),{method:'GET',path:'/api/payroll-dashboard/exceptions/other'}),false);
 const routes=new Map(),app={get:(path,...handlers)=>routes.set(path,handlers)},seen=[];
 const stand=name=>async input=>{seen.push([name,input]);if(name==='cards')throw Object.assign(new Error('Salary of Sasti OC is not given to your login.'),{status:403});return {ok:name};};
 registerPayrollDashboard(app,{dashboard:{status:stand('status'),site:stand('site'),day:stand('day'),dayPeople:stand('dayPeople'),cards:stand('cards'),exceptions:stand('exceptions'),exceptionsOf:stand('exceptionsOf'),rosterPeople:stand('rosterPeople'),person:stand('person'),sheet:stand('sheet')},requireSession:'guard',isAdministrator:()=>false});
 const reply=()=>{const res={code:200,headers:{},set(key,value){res.headers[key]=value;return res;},status(code){res.code=code;return res;},json(body){res.body=body;return res;}};return res;};
 for(const path of paths)assert.equal(routes.get(path)[0],'guard',path);
 const first=reply();
 // A value sent twice (an array) is not passed on as a site or a date.
 await routes.get('/api/payroll-dashboard/day')[1]({query:{site:'Majri OC',date:['2026-11-08','2026-11-09']},session:{login:'Office.HR',name:'Office HR'}},first);
 assert.deepEqual([first.body,first.headers['Cache-Control'],seen[0]],[{ok:'day'},'no-store',['day',{site:'Majri OC',date:'',user:{login:'office.hr',name:'Office HR',administrator:false}}]]);
 const second=reply();
 await routes.get('/api/payroll-dashboard/cards')[1]({query:{site:'Sasti OC',date:'2026-11-08',employee:'e1'},session:{login:'office.hr'}},second);
 assert.deepEqual([second.code,second.body],[403,{error:'Salary of Sasti OC is not given to your login.'}]);
 const third=reply();
 await routes.get('/api/payroll-dashboard/exceptions/site')[1]({query:{site:'Majri OC',month:'2026-11',group:'holds'},session:{login:'office.hr'}},third);
 assert.deepEqual(seen.at(-1),['exceptionsOf',{site:'Majri OC',month:'2026-11',group:'holds',user:{login:'office.hr',name:'office.hr',administrator:false}}]);
 // The file asks for no saved figure of a sheet and no bank detail, and has no statement that writes.
 const own=readFileSync(new URL('../server/routes/payroll-dashboard.mjs',import.meta.url),'utf8');
 for(const banned of ['masterList','autoBuild','calculate(','readiness(','siteRoster(','INSERT ','UPDATE ','DELETE ','to_pay','account_no','ifsc'])assert.ok(!own.includes(banned),banned);
 const selects=own.match(/SELECT[\s\S]*?FROM/g);
 assert.ok(selects.length>=12);
 // Three named readings are allowed and nothing else of those columns: how many lines a sheet holds (the count
 // only), and the stored roster's day counts and one person's days (no amount is in either).
 const allowed=text=>text.replaceAll(String.fromCharCode(92)+"'","'").replace("jsonb_array_length(lines) AS employees",'').replace("snapshot->'salary' AS salary",'').replace("jsonb_array_elements(m.snapshot->'people') AS p",'');
 for(const sql of selects)assert.doesNotMatch(allowed(sql),/\b(lines|totals|details|snapshot)\b|\*/,sql);
});
