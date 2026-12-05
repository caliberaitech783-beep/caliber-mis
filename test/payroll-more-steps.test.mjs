// Payroll Dashboard · Sr 1, the second part of the drill-down (owner, 3 Dec 2026: "give me drill down option till the
// end and give me all the details step wise"): the roster, the salary sheets and the people of a site, to the end.
// Words: shared/payroll-steps.mjs. Reads: server/routes/payroll-dashboard.mjs. Screens: src/payroll-more-steps.jsx.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React,{useEffect,useRef,useState} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transformWithOxc} from 'vite';
import {PGlite} from '@electric-sql/pglite';
import {createPayrollDashboard} from '../server/routes/payroll-dashboard.mjs';
import {rosterHistory,rosterPeople,personDays,personHead,sheetLines,sheetHistory,peopleLines,MARK_LEGEND} from '../shared/payroll-steps.mjs';
import {monthLabel,DRIVER,STAFF} from '../shared/final-roster.mjs';
import {istTime} from '../shared/attendance-approval.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';

const MAJRI=canonicalSiteName('Majri OC'),MONTH='2026-11';
const at=(day,hour,minute=0)=>`2026-11-${String(day).padStart(2,'0')}T${String(hour).padStart(2,'0')}:${String(minute).padStart(2,'0')}:00.000Z`;
const TRAIL=[{action:'roster1-final',by:'hr.one',name:'HR ONE',at:at(30,9)},{action:'roster2-final',by:'hr.one',name:'HR ONE',at:at(30,10)},
 {action:'locked',by:'office.hr',name:'OFFICE HR',at:at(30,11),people:812,payableDays:14206,otDays:0},
 {action:'unlocked',by:'office.hr',name:'OFFICE HR',at:at(30,12),reason:'two people left out',source:'OTP from a Director',approvedBy:'DIRECTOR ONE'},
 {action:'locked',by:'office.hr',name:'OFFICE HR',at:at(30,13),people:2,payableDays:41.5,otDays:0}];
const days=marks=>Object.fromEntries(marks.map(([day,mark,note])=>[`2026-11-${String(day).padStart(2,'0')}`,{mark,note,ot:0}]));
const PEOPLE=[{number:'8812',employeeId:'CMPL8812',name:'RAM KUMAR',designation:'Dumper Operator',category:DRIVER,payableDays:22,days:days([[1,'P','VLB Shift A'],[2,'A','No trip card'],[3,'PH-W','Diwali: worked · VLB Shift B'],[4,'OD','On Duty (OD)']])},
 {number:'3040',employeeId:'CMPL3040',name:'MOHAN DAS',designation:'Clerk',category:STAFF,payableDays:19.5,days:days([[1,'P','In 09:01 · Out 18:10'],[2,'LWP','Leave: fever · not paid'],[3,'L','Leave: fever · paid']])}];
const SALARY=[{employeeId:'CMPL8812',number:'8812',name:'RAM KUMAR',designation:'Dumper Operator',category:DRIVER,present:20,phWorked:1,od:1,paidLeave:0,unpaidLeave:0,halfDays:0,holidays:1,vtc:0,absent:7,payableDays:22,gatePassMinutes:0,gatePassCut:0,otDays:0,phWorkedDays:1},
 {employeeId:'CMPL3040',number:'3040',name:'MOHAN DAS',designation:'Clerk',category:STAFF,present:18,phWorked:0,od:0,paidLeave:2,unpaidLeave:1,halfDays:0,holidays:2,vtc:0,absent:7,payableDays:19.5,gatePassMinutes:95,gatePassCut:0.5,otDays:0,phWorkedDays:0}];

test('the roster\'s history: every final mark, lock and unlocking in order, and only the lock that stands opens',()=>{
 const lines=rosterHistory({lockedAt:at(30,13),trail:TRAIL});
 assert.deepEqual(lines.map(line=>[line.n,line.what,line.by,line.reason,line.moment,line.live]),[
  [1,'Marked Roster 1 final','HR ONE','','',false],[2,'Marked Roster 2 final','HR ONE','','',false],
  [3,'Locked the roster for salary','OFFICE HR','','812 people · 14,206 payable days',false],
  [4,'Unlocked the roster with a Director\'s OTP','OFFICE HR','two people left out','OTP from a Director · OTP sent to DIRECTOR ONE',false],
  [5,'Locked the roster for salary','OFFICE HR','','2 people · 41.5 payable days',true]]);
 assert.equal(rosterHistory({lockedAt:null,trail:TRAIL.slice(0,4)}).some(line=>line.live),false,'an unlocked roster has no line that opens');
 assert.deepEqual(rosterHistory(null),[]);
});
test('the people of the locked roster: the day counts of each person and a total that adds up; no amount',()=>{
 const {lines,total}=rosterPeople(SALARY);
 assert.deepEqual(lines[1],{number:'3040',employeeId:'CMPL3040',name:'MOHAN DAS',designation:'Clerk',category:'Other staff',present:18,phWorked:0,od:0,vtc:0,paidLeave:2,unpaidLeave:1,halfDays:0,holidays:2,absent:7,gatePassCut:0.5,otDays:0,payableDays:19.5});
 assert.deepEqual([total.name,total.present,total.absent,total.gatePassCut,total.payableDays],['All 2 people',38,14,0.5,41.5]);
 assert.equal(rosterPeople([SALARY[0]]).total,null,'one person needs no total');
});
test('one person day by day: every date of the roster\'s month, the mark as the roster shows it, and which days open cards',()=>{
 const driver=personDays(PEOPLE[0],MONTH),staff=personDays(PEOPLE[1],MONTH);
 assert.ok(driver.length>=20&&driver[0].date==='2026-11-01');
 assert.deepEqual(driver.slice(0,4).map(day=>[day.weekday,day.mark,day.note,day.opens]),[['Sun','P','VLB Shift A',true],['Mon','A','No trip card',false],['Tue','PH-W','Diwali: worked · VLB Shift B',true],['Wed','OD','On Duty (OD)',false]]);
 assert.deepEqual(staff.slice(0,3).map(day=>[day.mark,day.markLabel.slice(0,2),day.opens]),[['P','Pr',false],['L','L:',false],['PL','PL',false]],'leave is shown as the roster shows it (PL paid, L not paid); other staff have no card');
 assert.deepEqual(driver[10],{date:'2026-11-11',weekday:'Wed',mark:'',markLabel:'',note:'',opens:false});
 assert.deepEqual(personHead(PEOPLE[0]),{number:'8812',employeeId:'CMPL8812',name:'RAM KUMAR',designation:'Dumper Operator',category:'Driver / operator',payableDays:22});
 assert.match(MARK_LEGEND,/^P = Present · PH-W = /);
});
test('a salary sheet line: who saved, passed and approved it; an RHR pass before a send-back does not stand',()=>{
 const runs=[{calcNo:'SC-0003',scheme:'HPC',status:'rhr_passed',stage:'With the Director for approval',rosterLockedAt:at(30,13),savedAt:at(30,14)}];
 const trail=[{calcNo:'SC-0003',action:'rhr-passed',by:'RHR ONE',at:at(30,15)},{calcNo:'SC-0003',action:'sent-back',by:'DIRECTOR ONE',at:at(30,16)},{calcNo:'SC-0003',action:'rhr-passed',by:'RHR TWO',at:at(30,17)},{calcNo:'SC-0009',action:'approved',by:'X',at:at(30,18)}];
 const [line]=sheetLines({site:'Majri OC',month:MONTH,liveLock:at(30,13),runs,saved:[{calcNo:'SC-0003',savedBy:'OFFICE HR',savedAt:at(30,14),employees:2}],trail,holds:[{calcNo:'SC-0003'},{calcNo:'SC-0003'},{calcNo:'SC-0001'}],files:[{calcNo:'SC-0003',fileNo:'BF-0007',exportedAt:at(30,20),exportedBy:'FINANCE ONE'}]});
 assert.deepEqual(line,{calcNo:'SC-0003',scheme:'HPC',stage:'With the Director for approval',stale:false,employees:2,savedBy:'OFFICE HR',savedAt:at(30,14),passedBy:'RHR TWO',passedAt:at(30,17),approvedBy:'',approvedAt:null,onHold:2,bankFile:'BF-0007',bankAt:at(30,20),bankBy:'FINANCE ONE'});
 const [stale]=sheetLines({site:'Majri OC',month:MONTH,liveLock:at(30,19),runs});
 assert.deepEqual([stale.stale,stale.stage,stale.employees],[true,'out of date, to be saved again',null],'a sheet saved before the roster was locked again is out of date, as in Step 1');
});
test('a sheet\'s history: the salary screens\' own words, oldest first, numbered; no figure of money',()=>{
 const lines=sheetHistory({run:{savedBy:'OFFICE HR',savedAt:at(30,14)},trail:[{action:'approved',role:'Director',by:'DIRECTOR ONE',at:at(30,18),remark:''},{action:'held',role:'RHR',by:'RHR ONE',at:at(30,15),employeeNumber:'8812',employeeName:'RAM KUMAR',remark:'left without notice'}]});
 assert.deepEqual(lines.map(line=>[line.n,line.what,line.by,line.role,line.employee,line.remark]),[[1,'Salary calculation saved for approval','OFFICE HR','Office HR','',''],[2,'Salary put on hold','RHR ONE','RHR','CMPL8812 RAM KUMAR','left without notice'],[3,'Approved by the Director','DIRECTOR ONE','Director','','']]);
 assert.equal(sheetHistory({run:{savedBy:'A'},trail:[{action:'saved',by:'B',at:at(1,1)}]}).length,1,'a trail that has its own saved step is not given a second one');
});
const MASTER=[{number:'8812',employeeId:'CMPL8812',name:'RAM KUMAR',designation:'Dumper Operator',department:'Mining',scheme:'HPC',problem:'',bankProblem:''},
 {number:'2602',employeeId:'CMPL2602',name:'ANITA W',designation:'Store keeper',department:'Stores',scheme:'FIX',problem:'',bankProblem:'No bank account number'},
 {number:'9999',employeeId:'CMPL9999',name:'NEW JOINER',designation:'Helper',department:'',scheme:'NONE',problem:'Missing: Scheme',bankProblem:''}];
test('the people of a site: scheme, on the master or what is missing, bank details yes or no only',()=>{
 assert.deepEqual(peopleLines(MASTER,'people').map(line=>[line.number,line.scheme,line.onMaster,line.bank]),[['8812','HPC','Yes','Yes'],['2602','Non-HPC','Yes','No'],['9999','Not set','Missing: Scheme','']]);
 assert.deepEqual(peopleLines(MASTER,'with-scheme').map(line=>line.number),['8812','2602']);
 assert.deepEqual(peopleLines(MASTER,'not-on-master').map(line=>[line.number,line.missing]),[['9999','Missing: Scheme']]);
 assert.deepEqual(peopleLines(MASTER,'no-bank').map(line=>line.number),['2602']);
 assert.doesNotMatch(JSON.stringify(peopleLines(MASTER,'people')),/account number/i,'what is missing of the bank details is never said, only yes or no');
});

// ---- The reads ----
const TABLES=`
 CREATE TABLE mis_final_roster_months(site_key TEXT NOT NULL,month TEXT NOT NULL,site TEXT NOT NULL,roster1 JSONB,roster2 JSONB,locked_at TIMESTAMPTZ,locked_by TEXT,locked_name TEXT,snapshot JSONB,trail JSONB NOT NULL DEFAULT '[]'::jsonb,PRIMARY KEY(site_key,month));
 CREATE TABLE mis_salary_runs(id BIGSERIAL PRIMARY KEY,calc_no TEXT UNIQUE,site_key TEXT NOT NULL,site TEXT NOT NULL,month TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'saved',lines JSONB NOT NULL,totals JSONB NOT NULL,scheme TEXT NOT NULL DEFAULT 'ALL',roster_locked_at TIMESTAMPTZ,saved_by TEXT NOT NULL,saved_name TEXT NOT NULL DEFAULT '',saved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),replaced_at TIMESTAMPTZ,replaced_by TEXT);
 CREATE TABLE mis_salary_trail(id BIGSERIAL PRIMARY KEY,site_key TEXT NOT NULL,site TEXT NOT NULL DEFAULT '',month TEXT NOT NULL,calc_no TEXT NOT NULL,action TEXT NOT NULL,role TEXT NOT NULL DEFAULT '',by_login TEXT NOT NULL,by_name TEXT NOT NULL DEFAULT '',at TIMESTAMPTZ NOT NULL,employee_number TEXT,employee_name TEXT,remark TEXT NOT NULL DEFAULT '',details JSONB NOT NULL DEFAULT '{}'::jsonb);
 CREATE TABLE mis_salary_holds(id BIGSERIAL PRIMARY KEY,site_key TEXT NOT NULL,month TEXT NOT NULL,employee_number TEXT NOT NULL,remark TEXT NOT NULL DEFAULT '',calc_no TEXT NOT NULL,to_pay INTEGER NOT NULL DEFAULT 0,ended_at TIMESTAMPTZ);
 CREATE TABLE mis_salary_bank_files(id BIGSERIAL PRIMARY KEY,file_no TEXT NOT NULL UNIQUE,kind TEXT NOT NULL,site_key TEXT NOT NULL,month TEXT NOT NULL,calc_no TEXT NOT NULL,employees INTEGER NOT NULL DEFAULT 0,total BIGINT NOT NULL DEFAULT 0,exported_by TEXT NOT NULL,exported_name TEXT NOT NULL DEFAULT '',exported_at TIMESTAMPTZ NOT NULL);`;
const fixture=async({locked=true}={})=>{
 const db=new PGlite();
 await db.exec(TABLES);
 const pool={query:(sql,params)=>!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params)};
 await db.query('INSERT INTO mis_final_roster_months(site_key,month,site,locked_at,locked_by,locked_name,snapshot,trail) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb)',
  [MAJRI,MONTH,'Majri OC',locked?at(30,13):null,locked?'office.hr':null,locked?'OFFICE HR':null,locked?JSON.stringify({people:PEOPLE,salary:SALARY,summary:{payableDays:41.5}}):null,JSON.stringify(locked?TRAIL:TRAIL.slice(0,4))]);
 await db.query(`INSERT INTO mis_salary_runs(calc_no,site_key,site,month,status,lines,totals,scheme,roster_locked_at,saved_by,saved_name,saved_at) VALUES('SC-0003',$1,'Majri OC',$2,'rhr_passed','[{"gross":51000,"accountNo":"38200114567"},{"gross":40000}]','{"toPay":91000}','HPC',$3,'office.hr','OFFICE HR',$4)`,[MAJRI,MONTH,at(30,13),at(30,14)]);
 await db.query(`INSERT INTO mis_salary_trail(site_key,month,calc_no,action,role,by_login,by_name,at,employee_number,employee_name,remark,details) VALUES($1,$2,'SC-0003','saved','Office HR','office.hr','OFFICE HR',$3,NULL,NULL,'','{"toPay":91000}'),
  ($1,$2,'SC-0003','held','RHR','rhr.one','RHR ONE',$4,'8812','RAM KUMAR','left without notice','{"toPay":51234}'),($1,$2,'SC-0003','rhr-passed','RHR','rhr.one','RHR ONE',$5,NULL,NULL,'','{"total":900000}')`,[MAJRI,MONTH,at(30,14),at(30,15),at(30,16)]);
 await db.query(`INSERT INTO mis_salary_holds(site_key,month,employee_number,calc_no,to_pay,ended_at) VALUES($1,$2,'8812','SC-0003',51234,NULL),($1,$2,'3040','SC-0003',40000,$3)`,[MAJRI,MONTH,at(30,17)]);
 await db.query(`INSERT INTO mis_salary_bank_files(file_no,kind,site_key,month,calc_no,employees,total,exported_by,exported_name,exported_at) VALUES('BF-0007','main',$1,$2,'SC-0003',1,40000,'fin.one','FINANCE ONE',$3)`,[MAJRI,MONTH,at(30,20)]);
 const attendance={from:'2026-11-01',until:'2026-11-30',noBatch:[],days:[]};
 const approval={overview:async()=>attendance,loginNames:async()=>new Map(),dayDetail:async()=>({batches:[],summary:{}})};
 const salary={rolesFor:async user=>site=>({view:user.administrator||canonicalSiteName(site)===MAJRI&&user.login==='office.hr'}),
  monthRuns:async()=>[{calcNo:'SC-0003',site:'Majri OC',siteKey:MAJRI,scheme:'HPC',status:'rhr_passed',stage:'With the Director for approval',rosterLockedAt:at(30,13),savedAt:at(30,14)}],
  masterGlance:async()=>({sites:[{site:'Majri OC',siteKey:MAJRI,lines:MASTER,missing:1,noBank:1}],hrWarning:''})};
 const calls=[];
 const register={lockedDays:[MAJRI+'|2026-11-01'],otDuties:[{id:'k1',date:'2026-11-01',shift:'Shift A',siteKey:MAJRI,employeeKey:'e8812',employeeId:'CMPL8812',employeeName:'RAM KUMAR',doors:'D-14',logBook:'VLB',books:'VLB-0111-0001',source:'scanned',flag:'normal'}],attendanceEquipment:[],exceptions:[]};
 const dashboard=createPayrollDashboard({pool,approval,roster:{ensure:async()=>{}},salary,attendanceRead:async asked=>{calls.push(asked);return register;},now:()=>Date.parse('2026-12-03T05:00:00Z')});
 return {db,dashboard,calls,office:{login:'office.hr',name:'Office HR',administrator:false},other:{login:'someone',name:'Someone',administrator:false}};
};
const refused=(promise,status,pattern)=>assert.rejects(promise,error=>error.status===status&&pattern.test(error.message));

test('Step 2 of the roster, the salary sheets and the people, only for a site of the login',async()=>{
 const {dashboard,office,other}=await fixture();
 const roster=await dashboard.site({site:'Majri OC',month:MONTH,list:'roster',user:office});
 assert.deepEqual([roster.locked,roster.history.length,roster.history[4].live,roster.history[4].moment],[true,5,true,'2 people · 41.5 payable days']);
 const {sheets}=await dashboard.site({site:'Majri OC',month:MONTH,list:'sheets',user:office});
 assert.deepEqual(sheets.map(line=>[line.calcNo,line.scheme,line.stage,line.employees,line.savedBy,line.passedBy,line.approvedBy,line.onHold,line.bankFile]),[['SC-0003','HPC','With the Director for approval',2,'OFFICE HR','RHR ONE','',1,'BF-0007']]);
 const people=await dashboard.site({site:'Majri OC',month:MONTH,list:'people',user:office});
 assert.deepEqual([people.listLabel,people.rosterLocked,people.people.length,people.people[1].bank],['People',true,3,'No']);
 assert.equal((await dashboard.site({site:'Majri OC',month:MONTH,list:'with-scheme',user:office})).people.length,2);
 for(const list of ['roster','sheets','people','with-scheme'])await refused(dashboard.site({site:'Majri OC',month:MONTH,list,user:other}),403,/not given to your login/);
 // Nothing of money or of a bank account is in any of these answers.
 assert.doesNotMatch(JSON.stringify([roster,sheets,people]),/51000|91000|51234|40000|38200114567|toPay|gross|accountNo/);
});
test('the people of the locked roster, one person day by day, and the cards of a day by the employee number',async()=>{
 const {dashboard,office,other,calls}=await fixture();
 const people=await dashboard.rosterPeople({site:'Majri OC',month:MONTH,user:office});
 assert.deepEqual([people.locked,people.lockedBy,people.lines.length,people.total.payableDays,people.lines[0].category],[true,'OFFICE HR',2,41.5,'Driver / operator']);
 const person=await dashboard.person({site:'Majri OC',month:MONTH,employee:'8812',user:office});
 assert.deepEqual([person.locked,person.found,person.name,person.payableDays,person.days[0].mark,person.days[0].opens,person.days[1].opens],[true,true,'RAM KUMAR',22,'P',true,false]);
 assert.deepEqual([(await dashboard.person({site:'Majri OC',month:MONTH,employee:'7777',user:office})).found,calls.length],[false,0],'the roster is read, never the register');
 for(const employee of ['','abc','0','8812; DROP','12345678901'])await refused(dashboard.person({site:'Majri OC',month:MONTH,employee,user:office}),400,/Choose a person/);
 await refused(dashboard.person({site:'Majri OC',month:MONTH,employee:'8812',user:other}),403,/not given to your login/);
 await refused(dashboard.rosterPeople({site:'Majri OC',month:MONTH,user:other}),403,/not given to your login/);
 await refused(dashboard.rosterPeople({site:'Majri OC',month:'2026-10',user:office}),400,/Choose a month/);
 // A day of the roster opens that person's cards of the date, known by the employee number.
 const cards=await dashboard.cards({site:'Majri OC',date:'2026-11-01',employee:'n:8812',user:office});
 assert.deepEqual([cards.employeeName,cards.cards.map(card=>card.cardNo)],['RAM KUMAR',['VLB-0111-0001']]);
 await refused(dashboard.cards({site:'Majri OC',date:'2026-11-01',employee:'n:3040',user:office}),404,/no duty on this date/);
});
test('a roster that is not locked opens no people and no days',async()=>{
 const {dashboard,office}=await fixture({locked:false});
 const roster=await dashboard.site({site:'Majri OC',month:MONTH,list:'roster',user:office});
 assert.deepEqual([roster.locked,roster.history.length,roster.history.some(line=>line.live)],[false,4,false]);
 assert.deepEqual(await dashboard.rosterPeople({site:'Majri OC',month:MONTH,user:office}).then(answer=>[answer.locked,answer.lines]),[false,[]]);
 assert.deepEqual(await dashboard.person({site:'Majri OC',month:MONTH,employee:'8812',user:office}).then(answer=>[answer.locked,answer.found,answer.days]),[false,false,[]]);
});
test('the history of one sheet: its steps with who and when, no amount, and only a sheet of that site and month',async()=>{
 const {dashboard,office,other}=await fixture();
 const answer=await dashboard.sheet({site:'Majri OC',month:MONTH,calc:'SC-0003',user:office});
 assert.deepEqual([answer.calcNo,answer.scheme,answer.history.map(line=>[line.n,line.what,line.by,line.role,line.employee,line.remark])],['SC-0003','HPC',[[1,'Salary calculation saved for approval','OFFICE HR','Office HR','',''],
  [2,'Salary put on hold','RHR ONE','RHR','CMPL8812 RAM KUMAR','left without notice'],[3,'Reviewed by RHR and passed to the Director','RHR ONE','RHR','','']]]);
 assert.doesNotMatch(JSON.stringify(answer),/51234|900000|91000|toPay|total/);
 await refused(dashboard.sheet({site:'Majri OC',month:MONTH,calc:'SC-0099',user:office}),404,/not of this site and month/);
 await refused(dashboard.sheet({site:'Majri OC',month:MONTH,calc:"SC-0003' OR 1=1",user:office}),400,/Choose a salary sheet/);
 await refused(dashboard.sheet({site:'Majri OC',month:MONTH,calc:'SC-0003',user:other}),403,/not given to your login/);
});

// ---- The screens ----
const h=React.createElement,read=file=>fs.readFileSync(new URL('../'+file,import.meta.url),'utf8');
async function load(file,given,wanted){
 const source=read(file).replace(/^import .*;\r?\n/gm,'').replace(/^export default /gm,'').replace(/^export /gm,'');
 const {code}=await transformWithOxc(source,file.split('/').at(-1),{jsx:{runtime:'classic'}});
 return new Function(...Object.keys(given),`${code};return {${wanted}};`)(...Object.values(given));
}
const Section=({title,description,rows,columns,rowKey,rowClassName,onRowClick,emptyMessage})=>h('section',{'data-title':title},h('h2',null,title),h('p',{className:'words'},description),
 rows.length?h('table',null,h('thead',null,h('tr',null,columns.map(c=>h('th',{key:c.key},c.label)))),
  h('tbody',null,rows.map(r=>h('tr',{key:rowKey(r),className:rowClassName?rowClassName(r):undefined,'data-opens':onRowClick?'yes':undefined},columns.map(c=>h('td',{key:c.key},c.render?c.render(r):String(c.value(r)??'')))))))
  :h('p',{className:'empty'},emptyMessage));
const views=()=>load('src/payroll-more-steps.jsx',{React,useEffect,useRef,useState,monthLabel,istTime,MARK_LEGEND,payrollReader:()=>async()=>({}),PersonCards:()=>null},'PersonDaysView,RosterView,SheetsView,PeopleView,MoreSteps,MORE_LISTS');
const text=html=>html.replace(/<[^>]+>/g,' ').replace(/&#x27;/g,"'").replace(/&quot;/g,'"').replace(/&amp;/g,'&').replace(/\s+/g,' ');
const heads=html=>[...html.matchAll(/<th>([^<]*)<\/th>/g)].map(m=>m[1]);
const pick={site:'Majri OC',siteKey:MAJRI,list:'roster'};

test('the roster as drawn: Step 2 its history, Step 3 the people of the locked roster, then the person\'s steps',async()=>{
 const {RosterView}=await views(),detail={locked:true,history:rosterHistory({lockedAt:at(30,13),trail:TRAIL})},people={locked:true,lockedAt:at(30,13),lockedBy:'OFFICE HR',...rosterPeople(SALARY)};
 let html=renderToStaticMarkup(h(RosterView,{ReportSection:Section,pick,month:MONTH,detail,onOpenPeople(){},onOpenPerson(){}}));
 assert.match(html,/data-title="Step 2 · Roster of Majri OC · November 2026"/);
 assert.deepEqual(heads(html),['What','By','When','Reason','At that moment']);
 assert.match(text(html),/Press the "Locked the roster for salary" line that stands now for the people of the locked roster\./);
 assert.doesNotMatch(html,/Step 3/);
 html=renderToStaticMarkup(h(RosterView,{ReportSection:Section,pick,month:MONTH,detail,people,peopleOpen:true,personPick:'8812',personSteps:h('div',{'data-person':'steps'}),onOpenPeople(){},onOpenPerson(){}}));
 const step=html.slice(html.indexOf('data-title="Step 3 · Majri OC · People of the locked roster"'));
 assert.deepEqual(heads(step),['Emp. ID','Employee','Designation','Driver / operator or Other staff','Present','Public holiday worked','OD','VTC','Paid leave','Unpaid leave','Half days','Public holidays','Absent','Gate pass cut (days)','OT days','Payable days']);
 assert.match(step,/<tr class="report-row-picked" data-opens="yes"><td>CMPL8812<\/td>/);
 assert.match(step,/<tr class="tt-total" data-opens="yes"><td><\/td><td>All 2 people<\/td>/);
 assert.match(step,/data-person="steps"/);
 html=renderToStaticMarkup(h(RosterView,{ReportSection:Section,pick,month:MONTH,detail:{locked:false,history:[]},onOpenPeople(){},onOpenPerson(){}}));
 assert.match(text(html),/The people open once the roster is locked for salary\./);
 assert.match(text(html),/Nothing is saved for this roster yet/);
});
test('a person as drawn: the month day by day; not locked or not on the roster is said plainly',async()=>{
 const {PersonDaysView}=await views(),person={locked:true,found:true,...personHead(PEOPLE[0]),days:personDays(PEOPLE[0],MONTH)};
 let html=renderToStaticMarkup(h(PersonDaysView,{ReportSection:Section,first:4,site:'Majri OC',month:MONTH,number:'8812',person,dayPick:'2026-11-01',cards:h('div',{'data-cards':'step'}),onOpenDay(){}}));
 assert.match(html,/data-title="Step 4 · CMPL8812 RAM KUMAR · November 2026, day by day"/);
 assert.deepEqual(heads(html),['Date','Day','Mark','What the mark means','What the roster wrote on the day']);
 assert.match(html,/<tr class="report-row-picked" data-opens="yes"><td>01-11-26<\/td><td>Sun<\/td><td>P<\/td>/);
 assert.match(text(html),/Dumper Operator · Driver \/ operator · payable days 22, from the roster as it was locked\. Press a day worked from a card for its cards\./);
 assert.match(html,/data-cards="step"/);
 html=renderToStaticMarkup(h(PersonDaysView,{ReportSection:Section,first:3,site:'Majri OC',month:MONTH,number:'8812',person:{locked:false},onOpenDay(){}}));
 assert.match(text(html),/The days open once the roster of Majri OC is locked for salary\./);
 html=renderToStaticMarkup(h(PersonDaysView,{ReportSection:Section,first:3,site:'Majri OC',month:MONTH,number:'7777',person:{locked:true,found:false,employeeId:'CMPL7777'},onOpenDay(){}}));
 assert.match(text(html),/CMPL7777 is not on the locked roster of Majri OC for November 2026\./);
 html=renderToStaticMarkup(h(PersonDaysView,{ReportSection:Section,first:3,site:'Majri OC',month:MONTH,number:'8812',error:'Salary of Majri OC is not given to your login.',onOpenDay(){}}));
 assert.match(html,/role="alert">Salary of Majri OC is not given to your login\./);
});
test('the salary sheets as drawn: Step 2 one line per sheet, Step 3 the history, which is the end',async()=>{
 const {SheetsView}=await views(),sheets=[{calcNo:'SC-0003',scheme:'HPC',stage:'With the Director for approval',stale:false,employees:2,savedBy:'OFFICE HR',savedAt:at(30,14),passedBy:'RHR ONE',passedAt:at(30,16),approvedBy:'',approvedAt:null,onHold:1,bankFile:'',bankAt:null}];
 const history={scheme:'HPC',history:sheetHistory({trail:[{action:'saved',role:'Office HR',by:'OFFICE HR',at:at(30,14)}]})};
 const html=renderToStaticMarkup(h(SheetsView,{ReportSection:Section,pick:{...pick,list:'sheets'},month:MONTH,detail:{sheets},sheetPick:'SC-0003',history,onOpenSheet(){}}));
 assert.match(html,/data-title="Step 2 · Salary sheets of Majri OC · November 2026"/);
 assert.deepEqual(heads(html.slice(0,html.indexOf('data-title="Step 3'))),['SC number','Scheme','Stage','Employees','Saved by','Saved on','Passed by RHR','Passed on','Approved by Director','Approved on','On hold now','Bank file','Exported on']);
 const step=html.slice(html.indexOf('data-title="Step 3 · SC-0003 · History"'));
 assert.deepEqual(heads(step),['What','By','Role','When','Employee','Remark']);
 assert.match(text(step),/No amount is shown\. This is the last step\./);
 assert.match(text(renderToStaticMarkup(h(SheetsView,{ReportSection:Section,pick:{...pick,list:'sheets'},month:MONTH,detail:{sheets:[]},onOpenSheet(){}}))),/No salary sheet is saved for Majri OC in November 2026\./);
});
test('the people as drawn: one list with scheme, master and bank details, and a person opens under it',async()=>{
 const {PeopleView,MORE_LISTS}=await views();
 const html=renderToStaticMarkup(h(PeopleView,{ReportSection:Section,pick:{...pick,list:'with-scheme'},detail:{listLabel:'With scheme',rosterLocked:true,people:peopleLines(MASTER,'with-scheme')},personPick:'2602',personSteps:h('div',{'data-person':'steps'}),onOpenPerson(){}}));
 assert.match(html,/data-title="Step 2 · With scheme · Majri OC"/);
 assert.deepEqual(heads(html),['Emp. ID','Employee','Designation','Department','Scheme','On the salary master','Bank details']);
 assert.match(html,/<tr class="report-row-picked" data-opens="yes"><td>CMPL2602<\/td><td>ANITA W<\/td><td>Store keeper<\/td><td>Stores<\/td><td>Non-HPC<\/td><td>Yes<\/td><td>No<\/td>/);
 assert.match(html,/data-person="steps"/);
 assert.deepEqual(MORE_LISTS,['roster','sheets','people','with-scheme']);
});
test('the page wires the new steps: every figure of Step 1 opens, and the new files stay read-only',()=>{
 const page=read('src/payroll-dashboard.jsx'),more=read('src/payroll-more-steps.jsx');
 for(const list of ["'roster'","'sheets'","'people'","'with-scheme'"])assert.ok(page.includes(`opener(r,${list},`),list);
 assert.match(page,/<MoreSteps key=\{pick\.siteKey\+pick\.list\+month\}/);
 assert.doesNotMatch(more,/method:\s*'(POST|PUT|PATCH|DELETE)'/);
 for(const path of ['/api/payroll-dashboard/roster-people?','/api/payroll-dashboard/person?','/api/payroll-dashboard/sheet?'])assert.ok(more.includes(path),path);
});
