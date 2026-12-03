// Salary Tracker: the reads and the two routes (owner, 2 Dec 2026). The tracker only reads what the payroll screens keep:
// it writes nothing, builds nothing, and a table that is not made yet reads as empty.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {createSalaryTracker,registerSalaryTracker} from '../server/routes/salary-tracker.mjs';
import {createSalary} from '../server/routes/salary.mjs';
import {misPageAllowed,misRequestAllowed} from '../shared/mis-application-access.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';
import {REGION_DATA} from '../shared/region-scope.mjs';
import {AUDIT_HIDDEN_EVENT_TYPES,auditPayrollRefusal,auditRouteDetails,auditShouldRecord,auditSubmittedFields} from '../server/rules/audit-trail.mjs';

const source=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const NOW=Date.parse('2026-12-02T13:30:00.000Z'); // 19:00 India time on 2 Dec 2026
const ago=minutes=>new Date(NOW-minutes*60000).toISOString();
const APPROVERS=[{level:1,scope:'Majri OC',login:'site.majri'},{level:2,scope:'WCL',login:'office.hr'},{level:3,scope:'WCL',login:'rhr.wcl'},{level:4,scope:'*',login:'director.one'}];
const FINANCE=[{level:5,scope:'WCL',login:'finance.wcl'}];
const NAMES=new Map([['site.majri','Site HR Majri'],['office.hr','Anoop Paul'],['rhr.wcl','RHR West'],['director.one','Director One'],['mis.admin','MIS Admin']]);
const ADMIN={login:'mis.admin',name:'MIS Admin',administrator:true},DIRECTOR={login:'Director.One',name:'Director One',administrator:false};
// Salary Processing itself, on the same database: it makes the salary tables as the live server does, and the tracker is
// given its own reading of the salary master (masterPeek), as server.mjs gives it.
const salaryOn=db=>{
 const query=(sql,params)=>!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);
 return createSalary({pool:{query,connect:async()=>({query,release(){}})},roster:{},now:()=>NOW,readIndex:async()=>({byNumber:new Map()})});
};
const make=(db,over={})=>createSalaryTracker({pool:{query:(sql,params)=>db.query(sql,params)},approvers:async()=>APPROVERS,finance:async()=>FINANCE,loginNames:async()=>NAMES,
 masterPeek:(people,site)=>salaryOn(db).masterPeek(people,site),now:()=>NOW,env:{FINAL_ROSTER_CLOSE_ON:'2026-11-20'},...over});
const SITES=REGION_DATA.flatMap(region=>region.sites);
const refused=async run=>{try{await run();}catch(error){return {status:error.status,message:error.message};}return null;};

// The tables as the payroll routes make them, with the columns the tracker reads.
const TABLES=`
 CREATE TABLE mis_attendance_days(site_key TEXT NOT NULL,book_date DATE NOT NULL,site TEXT NOT NULL,level SMALLINT NOT NULL DEFAULT 1,status TEXT NOT NULL,trail JSONB NOT NULL DEFAULT '[]'::jsonb,
  locked_at TIMESTAMPTZ,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(site_key,book_date));
 CREATE TABLE mis_final_roster_months(site_key TEXT NOT NULL,month TEXT NOT NULL,site TEXT NOT NULL,roster1 JSONB,roster2 JSONB,locked_at TIMESTAMPTZ,locked_by TEXT,locked_name TEXT,snapshot JSONB,
  trail JSONB NOT NULL DEFAULT '[]'::jsonb,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(site_key,month));
 CREATE TABLE mis_salary_trail(id BIGSERIAL PRIMARY KEY,site_key TEXT NOT NULL,site TEXT NOT NULL,month TEXT NOT NULL,calc_no TEXT NOT NULL,action TEXT NOT NULL,role TEXT NOT NULL DEFAULT '',by_login TEXT NOT NULL,
  by_name TEXT NOT NULL DEFAULT '',at TIMESTAMPTZ NOT NULL,employee_number TEXT,employee_name TEXT,remark TEXT NOT NULL DEFAULT '',details JSONB NOT NULL DEFAULT '{}'::jsonb,scheme TEXT NOT NULL DEFAULT 'ALL');
 CREATE TABLE mis_salary_holds(id BIGSERIAL PRIMARY KEY,site_key TEXT NOT NULL,site TEXT NOT NULL,month TEXT NOT NULL,employee_number TEXT NOT NULL,employee_name TEXT NOT NULL DEFAULT '',remark TEXT NOT NULL,
  held_role TEXT NOT NULL,held_by TEXT NOT NULL,held_name TEXT NOT NULL DEFAULT '',held_at TIMESTAMPTZ NOT NULL,calc_no TEXT NOT NULL,to_pay INTEGER NOT NULL DEFAULT 0,ended_at TIMESTAMPTZ,ended_how TEXT,
  auto BOOLEAN NOT NULL DEFAULT FALSE,ledger BOOLEAN NOT NULL DEFAULT FALSE,scheme TEXT NOT NULL DEFAULT 'ALL');
 CREATE TABLE mis_salary_bank_files(id BIGSERIAL PRIMARY KEY,file_no TEXT NOT NULL UNIQUE,kind TEXT NOT NULL,seq INTEGER NOT NULL,site_key TEXT NOT NULL,site TEXT NOT NULL,month TEXT NOT NULL,calc_no TEXT NOT NULL,
  employees INTEGER NOT NULL,total BIGINT NOT NULL,expected_total BIGINT NOT NULL,exported_by TEXT NOT NULL,exported_name TEXT NOT NULL DEFAULT '',exported_at TIMESTAMPTZ NOT NULL,scheme TEXT NOT NULL DEFAULT 'ALL');
 CREATE TABLE mis_salary_payments(id BIGSERIAL PRIMARY KEY,site_key TEXT NOT NULL,site TEXT NOT NULL,month TEXT NOT NULL,calc_no TEXT NOT NULL,kind TEXT NOT NULL,employee_number TEXT NOT NULL,amount INTEGER NOT NULL,
  account_no TEXT NOT NULL,ifsc TEXT NOT NULL,ready_at TIMESTAMPTZ NOT NULL,file_id BIGINT,cancelled_at TIMESTAMPTZ);
 CREATE TABLE auth_sessions(token UUID PRIMARY KEY DEFAULT gen_random_uuid(),login_name TEXT NOT NULL DEFAULT '',created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
 CREATE TABLE user_login_history(session_id TEXT PRIMARY KEY,login TEXT NOT NULL,name TEXT NOT NULL DEFAULT '',started_at TIMESTAMPTZ NOT NULL,last_seen_at TIMESTAMPTZ NOT NULL);
 CREATE TABLE audit_events(id BIGSERIAL PRIMARY KEY,event_type TEXT NOT NULL,outcome TEXT NOT NULL DEFAULT 'Success',actor_login TEXT NOT NULL DEFAULT '',actor_name TEXT NOT NULL DEFAULT '',reason TEXT NOT NULL DEFAULT '',
  changed_fields JSONB NOT NULL DEFAULT '[]'::jsonb,request_method TEXT NOT NULL DEFAULT '',request_path TEXT NOT NULL DEFAULT '',status_code INTEGER,occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW());`;
const MAJRI=canonicalSiteName('Majri OC'),SASTI=canonicalSiteName('Sasti OC');
const LOCK='2026-12-01T12:24:00.000Z',FINAL={by:'office.hr',name:'Anoop Paul',at:'2026-11-30T11:01:00.000Z'};
const ACCOUNT='38200114567',IFSC='SBIN0010455';
// A request as the audit trail keeps it (server.mjs, the 'finish' step of the audit middleware): a refused payroll request
// of a signed-in person under the rule's event type, with what was asked; one that went through under the event type its
// handler named, with the body it sent. A request the audit trail does not keep is not put in the table (false comes
// back), so no test here can lean on a row the live server never writes.
async function kept(run,{login,name,method,path,status,message='',query={},body={},handler='',at}){
 const failed=status>=400,refusal=auditPayrollRefusal(method,path,{statusCode:status,signedIn:Boolean(login),eventType:handler,query,body});
 const eventType=handler||refusal?.eventType||auditRouteDetails(method,path).eventType;
 if(!auditShouldRecord(method,path,{statusCode:status,eventType:handler})||AUDIT_HIDDEN_EVENT_TYPES.has(eventType))return false;
 await run('INSERT INTO audit_events(event_type,outcome,actor_login,actor_name,request_method,request_path,reason,status_code,changed_fields,occurred_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10)',
  [eventType,failed?'Failed':'Success',login,name,method,path,message||(failed?`HTTP ${status}`:''),status,JSON.stringify(refusal?.changedFields||auditSubmittedFields(body)),at]);
 return true;
}
const OFFICE={login:'office.hr',name:'Anoop Paul'},NOVEMBER={month:'2026-11'};

async function seeded(){
 const db=new PGlite();await salaryOn(db).ensure();await db.exec(TABLES);
 const run=(sql,params)=>db.query(sql,params);
 for(const key of [MAJRI,SASTI])for(let day=1;day<=20;day+=1){
  const date=`2026-11-${String(day).padStart(2,'0')}`;
  await run('INSERT INTO mis_attendance_days(site_key,book_date,site,level,status,trail,locked_at,updated_at) VALUES($1,$2,$3,5,$4,$5::jsonb,$6,$6)',[key,date,key,'locked',
   JSON.stringify([{level:3,action:'approved',by:'rhr.wcl',name:'RHR West',at:'2026-11-27T05:00:00.000Z'},{level:4,action:'approved',by:'director.one',name:'Director One',at:'2026-11-28T06:00:00.000Z'}]),'2026-11-28T06:00:00.000Z']);
 }
 // Majri OC: two HPC people with payable days and one with none. Sasti OC: the same, a Non-HPC person with payable days,
 // and one who is in no salary master at all and has OT days only.
 const person=(number,payableDays,otDays=0)=>({number,name:'Employee '+number,designation:'Operator',payableDays,otDays});
 const people={[MAJRI]:[person('101',20),person('103',0),person('104',5)],[SASTI]:[person('101',20),person('102',18),person('103',0),person('104',5),person('105',0,2)]};
 for(const key of [MAJRI,SASTI])await run('INSERT INTO mis_final_roster_months(site_key,month,site,roster1,roster2,locked_at,locked_by,locked_name,snapshot,trail) VALUES($1,$2,$1,$3::jsonb,$3::jsonb,$4,$5,$6,$7::jsonb,$8::jsonb)',
  [key,'2026-11',JSON.stringify(FINAL),LOCK,'office.hr','Anoop Paul',JSON.stringify({people:people[key]}),
   JSON.stringify([{action:'roster1-final',...FINAL},{action:'roster2-final',...FINAL},{action:'locked',by:'office.hr',name:'Anoop Paul',at:LOCK}])]);
 // Majri OC: an older calculation that was replaced, and the live HPC sheet RHR has passed to the Director.
 await run("INSERT INTO mis_salary_runs(calc_no,site_key,site,month,pay_date,status,lines,totals,roster_locked_at,saved_by,saved_name,saved_at,replaced_at,scheme) VALUES('SC-0001',$1,$1,'2026-11','2026-12-07','saved','[]','{\"employees\":9,\"toPay\":1}',$2,'office.hr','Anoop Paul',$3,$3,'HPC')",[MAJRI,LOCK,'2026-12-01T12:25:00.000Z']);
 await run("INSERT INTO mis_salary_runs(calc_no,site_key,site,month,pay_date,status,lines,totals,roster_locked_at,saved_by,saved_name,saved_at,scheme) VALUES('SC-0002',$1,$1,'2026-11','2026-12-07','rhr_passed','[]','{\"employees\":2,\"toPay\":57360}',$2,'office.hr','Anoop Paul',$3,'HPC')",[MAJRI,LOCK,'2026-12-01T12:30:00.000Z']);
 // Saving a calculation writes the run and no line in the salary trail (server/routes/salary.mjs); the trail starts with RHR.
 await run("INSERT INTO mis_salary_trail(site_key,site,month,calc_no,action,role,by_login,by_name,at,scheme) VALUES($1,$1,'2026-11','SC-0002','rhr-passed','RHR','rhr.wcl','RHR West','2026-12-02T04:00:00.000Z','HPC')",[MAJRI]);
 await run("INSERT INTO mis_salary_trail(site_key,site,month,calc_no,action,role,by_login,by_name,at,employee_number,employee_name,remark,scheme) VALUES($1,$1,'2026-11','SC-0002','held','RHR','rhr.wcl','RHR West','2026-12-02T03:50:00.000Z','102','B','check OT','HPC')",[MAJRI]);
 await run("INSERT INTO mis_salary_holds(site_key,site,month,employee_number,employee_name,remark,held_role,held_by,held_name,held_at,calc_no,to_pay,scheme) VALUES($1,$1,'2026-11','102','B','check OT','RHR','rhr.wcl','RHR West','2026-12-02T03:50:00.000Z','SC-0002',22780,'HPC')",[MAJRI]);
 await run("INSERT INTO mis_salary_adjustments(site_key,site,month,employee_number,entered_by) VALUES($1,$1,'2026-11','101','office.hr'),($1,$1,'2026-11','102','office.hr')",[MAJRI]);
 await run("INSERT INTO mis_salary_adjustments(site_key,site,month,employee_number,entered_by,replaced_at) VALUES($1,$1,'2026-11','101','office.hr',NOW())",[MAJRI]);
 // The salary master: 101 complete, 102 Non-HPC with no fixed salary, 104 with no bank details; 103 has no payable days.
 await run("INSERT INTO mis_salary_master(employee_number,scheme,skill,fixed_salary,account_no,ifsc,updated_by) VALUES('101','HPC','A',0,$1,$2,'office.hr'),('102','FIX','',0,$1,$2,'office.hr'),('104','HPC','B',0,'','','office.hr')",[ACCOUNT,IFSC]);
 await run('INSERT INTO auth_sessions(login_name,created_at,last_seen_at) VALUES($1,$2,$3),($4,$2,$5)',['Director.One',ago(600),ago(5),'office.hr',ago(120)]);
 await run("INSERT INTO user_login_history(session_id,login,name,started_at,last_seen_at) VALUES('a','director.one','Director One',$1,$2),('b','office.hr','Anoop Paul',$1,$3),('c','rhr.wcl','RHR West',$4,$5)",[ago(600),ago(5),ago(120),ago(3000),ago(2880)]);
 const event=row=>kept(run,row);
 const recorded=[
  await event({login:'Director.One',name:'Director One',method:'POST',path:'/api/salary/review/approve',status:409,message:'A salary on hold has to be decided before the sheet is approved.',body:{site:'Majri OC',...NOVEMBER,scheme:'HPC'},at:ago(60)}),
  // A refused read names its site in the address; one that names no site (the opening read of the page) is told for the people of the site.
  await event({...OFFICE,method:'GET',path:'/api/salary/calculate',status:409,message:'1 Non-HPC employee has payable days but no usable salary master line. Complete the salary master first.',query:{site:'Sasti OC',...NOVEMBER,scheme:'FIX'},at:ago(2*1440)}),
  await event({...OFFICE,method:'GET',path:'/api/salary',status:500,query:NOVEMBER,at:ago(3*1440)}),
  await event({...OFFICE,method:'POST',path:'/api/salary/save',status:409,message:'1 Non-HPC employee has payable days but no usable salary master line. Complete the salary master first.',body:{site:'Sasti OC',...NOVEMBER,scheme:'FIX'},at:ago(30)}),
  await event({login:'director.one',name:'Director One',method:'GET',path:'/api/salary/tracker/site',status:403,message:'The Salary Tracker of Jayant OC is not given to your login.',query:{site:'Jayant OC',...NOVEMBER},at:ago(10)}),
  await event({...OFFICE,method:'POST',path:'/api/masters/Employees',status:500,message:'Something else failed.',body:{site:'Majri OC'},at:ago(20)}),
  await event({...OFFICE,method:'POST',path:'/api/salary/save',status:409,message:'Old trouble.',body:{site:'Majri OC',...NOVEMBER,scheme:'HPC'},at:ago(9*1440)}),
  await event({...OFFICE,method:'POST',path:'/api/salary/master',status:200,handler:'Payroll',body:{number:'104'},at:ago(90)}),
  await event({...OFFICE,method:'POST',path:'/api/salary/save',status:201,handler:'Payroll',body:{site:'Majri OC',...NOVEMBER,scheme:'HPC'},at:ago(1500)}),
 ];
 assert.ok(recorded.every(Boolean),'every request of this fixture is one the live audit trail keeps');
 // What the live server does not keep is not in the table: a signed-out refusal, and a payroll read that went through.
 assert.equal(await event({login:'',name:'',method:'POST',path:'/api/salary/save',status:401,message:'Sign in again.',body:{site:'Majri OC'},at:ago(15)}),false);
 assert.equal(await event({...OFFICE,method:'GET',path:'/api/salary',status:200,query:NOVEMBER,at:ago(15)}),false);
 return db;
}

test('missing tables: before any payroll table is made every site reads as not started',async()=>{
 const tracker=make(new PGlite()),overview=await tracker.overview({month:'2026-11',user:ADMIN});
 assert.deepEqual(overview.sites.map(line=>line.site),SITES);
 assert.deepEqual([overview.month,overview.monthLabel,overview.range],['2026-11','November 2026',{from:'2026-11-01',to:'2026-11-20',closesOn:'2026-11-20'}]);
 assert.equal(overview.readAt,new Date(NOW).toISOString());
 assert.equal(overview.steps.length,13);
 for(const line of overview.sites){
  assert.equal(line.standsAt.sr,1,line.site);
  assert.equal(line.steps.length,13);
  assert.deepEqual([line.signedIn,line.problems24h,line.lastMovementAt],[0,0,null]);
 }
 const lalpeth=overview.sites.find(line=>line.site==='Lalpeth OC');
 assert.equal(lalpeth.region,'WCL');
 assert.match(lalpeth.stops.join(' '),/No Site HR is named for this site/);
 const site=await tracker.site({site:'Lalpeth OC',month:'2026-11',user:ADMIN});
 assert.deepEqual([site.steps.length,site.days.length,site.problems.length,site.actions.length],[13,20,0,0]);
 assert.ok(site.people.some(person=>person.login==='mohitchadda'&&person.roles.includes('Director')),'the named Directors are people of every site');
});

test('Step 1 and the pressed site tell the same place: the salary master of every locked site is read for both',async()=>{
 const tracker=make(await seeded()),overview=await tracker.overview({month:'2026-11',user:ADMIN});
 const sasti=overview.sites.find(line=>line.site==='Sasti OC');
 assert.deepEqual([sasti.standsAt.sr,sasti.standsAt.state,sasti.steps[4].state],[5,'stop','stop'],'a locked site whose salary master is not complete is stopped on Step 1 too');
 assert.match(sasti.stops.join(' '),/1 person with payable days has no usable salary master line/);
 const place=line=>({site:line.site,steps:line.steps,standsAt:line.standsAt,waitingWith:line.waitingWith,turn:line.turn,stops:line.stops,lastMovementAt:line.lastMovementAt});
 for(const line of overview.sites){
  const pressed=await tracker.site({site:line.site,month:'2026-11',user:ADMIN});
  assert.deepEqual(place(pressed.line),place(line),line.site);
 }
 const text=JSON.stringify(overview);assert.ok(!text.includes(ACCOUNT)&&!text.includes(IFSC),'no bank details leave the server');
});

test('a site through the stages: where it stands, its people, its problems',async()=>{
 const tracker=make(await seeded()),overview=await tracker.overview({month:'2026-11',user:ADMIN});
 const majri=overview.sites.find(line=>line.site==='Majri OC'),sasti=overview.sites.find(line=>line.site==='Sasti OC');
 assert.deepEqual([majri.standsAt.sr,majri.waitingWith,majri.turn],[10,'Directors',['director']]);
 assert.deepEqual(majri.steps.filter(step=>step.state==='done').map(step=>step.sr),[1,2,3,5,7,8,9]);
 assert.equal(majri.lastMovementAt,'2026-12-02T04:00:00.000Z','RHR passing the sheet is the last movement');
 assert.deepEqual([majri.problems24h,majri.signedIn,majri.signedInNames,majri.people],[1,1,['Director One'],11],'one refused approval today; the Director is signed in; 11 people named');
 assert.deepEqual([sasti.standsAt.sr,sasti.waitingWith,sasti.problems24h],[5,'Office HR (salary master)',1],'locked, nothing saved; the refused save named Sasti OC');

 const site=await tracker.site({site:'Majri OC',month:'2026-11',user:DIRECTOR});
 assert.deepEqual([site.site,site.month,site.monthLabel,site.line.standsAt.sr],['Majri OC','2026-11','November 2026',10]);
 const step=sr=>site.steps.find(one=>one.sr===sr);
 assert.match(step(7).text,/SC-0002 HPC · 2 employees · ₹57,360/);
 assert.doesNotMatch(step(7).text,/SC-0001/,'a replaced calculation is not a sheet');
 assert.deepEqual([step(9).state,step(9).by,step(9).at],['done','RHR West','2026-12-02T04:00:00.000Z']);
 assert.deepEqual([step(10).state,step(10).text],['work','With the Director: SC-0002.']);
 assert.equal(step(6).text,'2 entries for the month');
 assert.deepEqual([step(3).state,step(3).by,step(3).at],['done','Anoop Paul',LOCK]);
 assert.deepEqual([site.days.length,site.days[0]],[20,{date:'2026-11-01',level:5,status:'locked'}]);

 const person=login=>site.people.find(one=>one.login===login);
 assert.deepEqual([person('director.one').signedIn,person('director.one').turn,person('director.one').problems,person('director.one').lastSeenAt],[true,true,1,ago(5)]);
 assert.deepEqual([person('office.hr').signedIn,person('office.hr').lastSeenAt,person('office.hr').turn],[false,ago(120),false]);
 assert.deepEqual(person('office.hr').lastAction,{what:'Save a salary master line',at:ago(90)},'a payroll save that leaves no trail is still a payroll action');
 assert.deepEqual([person('rhr.wcl').lastSeenAt,person('rhr.wcl').lastAction.what],[ago(2880),'Reviewed by RHR and passed to the Director · SC-0002']);
 assert.deepEqual([person('site.majri').signedIn,person('site.majri').lastSeenAt,person('site.majri').lastAction],[false,null,null]);

 assert.deepEqual(site.problems.map(problem=>[problem.login,problem.what,problem.message,problem.siteNamed]),[
  ['director.one','Approve the salary sheet','A salary on hold has to be decided before the sheet is approved.',true],
  ['office.hr','Open Salary Processing','HTTP 500',false]],'seven days, payroll requests only, this site or no site, never the tracker itself, never a read refused for another site');
 const words=site.actions.map(action=>action.what);
 for(const expected of ['Locked the roster for salary','Marked Roster 1 final','Salary put on hold · SC-0002'])assert.ok(words.some(what=>what.startsWith(expected)),expected);
 // Saving a calculation leaves no line in the salary trail: each save is told from the saved calculation itself, a replaced one too.
 assert.deepEqual(site.actions.filter(action=>action.what.startsWith('Salary calculation saved for approval')).map(action=>[action.what,action.login,action.name,action.at]),[
  ['Salary calculation saved for approval · SC-0002 · HPC','office.hr','Anoop Paul','2026-12-01T12:30:00.000Z'],
  ['Salary calculation saved for approval · SC-0001 · HPC','office.hr','Anoop Paul','2026-12-01T12:25:00.000Z']]);
 assert.ok(words.some(what=>/^Approved a day · 20-11-2026 · Directors/.test(what)),'the approvals of the days');
 assert.equal(words.filter(what=>what==='Save the salary calculation').length,0,'a save the salary trail already tells is not told twice');
 assert.deepEqual(site.actions.map(action=>action.at),[...site.actions.map(action=>action.at)].sort().reverse(),'newest first');
 assert.ok(site.actions.length<=300);

 const sastiSite=await tracker.site({site:'Sasti OC',month:'2026-11',user:ADMIN}),five=sastiSite.steps.find(one=>one.sr===5);
 assert.equal(five.state,'stop');
 assert.equal(five.text,'4 people have payable days in the locked roster: HPC 2, Non-HPC 1, no scheme 1. 1 without bank details (their salary goes on hold at approval).');
 assert.deepEqual(five.stops,['Non-HPC: 1 person with payable days has no usable salary master line. Office HR completes the salary master before Non-HPC can be saved.',
  '1 person with payable days has no scheme (HPC or Non-HPC) in the salary master. No salary is calculated for them until Office HR chooses one.']);
 assert.deepEqual([sastiSite.steps.find(one=>one.sr===7).state,sastiSite.steps.find(one=>one.sr===7).text],['work','Office HR calculates the salary and saves it.'],'HPC is not held up by Non-HPC');
 assert.equal(site.steps.find(one=>one.sr===5).text,'2 people have payable days in the locked roster: HPC 2, Non-HPC 0. 1 without bank details (their salary goes on hold at approval).');
 assert.equal(sastiSite.line.standsAt.sr,5);
 assert.deepEqual(sastiSite.problems.map(problem=>[problem.what,problem.siteNamed]),[['Save the salary calculation',true],['Calculate the salary',true],['Open Salary Processing',false]],
  'the refused save and the refused read that named Sasti OC, then the one that named no site');
 for(const answer of [overview,site,sastiSite]){const text=JSON.stringify(answer);assert.ok(!text.includes(ACCOUNT)&&!text.includes(IFSC),'no bank details leave the server');}
});

test('a scheme never saved keeps the site with Office HR, however far the other scheme has gone',async()=>{
 const db=await seeded(),tracker=make(db);
 // Sasti OC: the Non-HPC line is completed, and the HPC sheet is saved and approved. Non-HPC was never saved.
 await db.query("UPDATE mis_salary_master SET fixed_salary=30000 WHERE employee_number='102'");
 await db.query("INSERT INTO mis_salary_runs(calc_no,site_key,site,month,pay_date,status,lines,totals,roster_locked_at,saved_by,saved_name,saved_at,scheme) VALUES('SC-0009',$1,$1,'2026-11','2026-12-07','approved','[]','{\"employees\":2,\"toPay\":57360}',$2,'office.hr','Anoop Paul',$3,'HPC')",[SASTI,LOCK,'2026-12-01T13:00:00.000Z']);
 const line=(await tracker.overview({month:'2026-11',user:ADMIN})).sites.find(one=>one.site==='Sasti OC');
 assert.deepEqual([line.standsAt.sr,line.standsAt.state,line.waitingWith],[7,'work','Office HR'],'never told as complete');
 const site=await tracker.site({site:'Sasti OC',month:'2026-11',user:ADMIN}),step=sr=>site.steps.find(one=>one.sr===sr);
 assert.equal(step(7).text,'SC-0009 HPC · 2 employees · ₹57,360. Not saved yet: Non-HPC (1 person with payable days).');
 assert.deepEqual([step(5).state,step(5).stops],['done',['1 person with payable days has no scheme (HPC or Non-HPC) in the salary master. No salary is calculated for them until Office HR chooses one.']]);
 assert.deepEqual([step(4).state,step(10).text],['work','Approved for payment: SC-0009. Not saved yet: Non-HPC.']);
 // A tracker that is not given Salary Processing's reading of the master does not judge it.
 const blind=await make(db,{masterPeek:null}).site({site:'Sasti OC',month:'2026-11',user:ADMIN});
 assert.equal(blind.steps.find(one=>one.sr===5).text,'A salary sheet was saved from the locked roster.');
});

test('a locked roster is read once for as long as its lock stands, not on every reading of the tracker',async()=>{
 const db=await seeded(),reads=[];
 const tracker=make(db,{pool:{query:(sql,params)=>{if(sql.includes("snapshot->'people'"))reads.push([...params[0]].sort());return db.query(sql,params);}}});
 await tracker.overview({month:'2026-11',user:ADMIN});
 assert.deepEqual(reads,[[MAJRI,SASTI].sort()],'one read for the two locked sites');
 await tracker.overview({month:'2026-11',user:ADMIN});
 await tracker.site({site:'Sasti OC',month:'2026-11',user:ADMIN});
 assert.equal(reads.length,1,'the locked rosters are not read again');
 // Unlocked and locked again: the roster of that site alone is read afresh, and its people are counted as locked now.
 await db.query("UPDATE mis_final_roster_months SET locked_at='2026-12-02T10:00:00.000Z',snapshot=$2::jsonb WHERE site_key=$1",[SASTI,JSON.stringify({people:[{number:'101',name:'Employee 101',designation:'Operator',payableDays:20,otDays:0}]})]);
 const again=await tracker.site({site:'Sasti OC',month:'2026-11',user:ADMIN});
 assert.deepEqual(reads.slice(1),[[SASTI]]);
 assert.equal(again.steps.find(one=>one.sr===5).text,'1 person has payable days in the locked roster: HPC 1, Non-HPC 0.');
 await tracker.overview({month:'2026-11',user:ADMIN});
 assert.equal(reads.length,2);
});

test('access: Directors and RHR for their sites, MIS administrators for all, nobody else',async()=>{
 const tracker=make(await seeded());
 const office=await tracker.overview({month:'2026-11',user:{login:'office.hr',name:'Anoop Paul',administrator:false}});
 assert.deepEqual(office.sites,[]);
 assert.deepEqual((await tracker.overview({month:'2026-11',user:{login:'RHR.WCL',name:'RHR West',administrator:false}})).sites.map(line=>line.site),REGION_DATA.find(region=>region.code==='WCL').sites);
 assert.deepEqual(await refused(()=>tracker.site({site:'Majri OC',month:'2026-11',user:{login:'office.hr',name:'Anoop Paul',administrator:false}})),{status:403,message:'The Salary Tracker of Majri OC is not given to your login.'});
 assert.deepEqual(await refused(()=>tracker.site({site:'Jayant OC',month:'2026-11',user:{login:'rhr.wcl',name:'RHR West',administrator:false}})),{status:403,message:'The Salary Tracker of Jayant OC is not given to your login.'});
 assert.deepEqual(await refused(()=>tracker.site({site:'Nowhere',month:'2026-11',user:ADMIN})),{status:400,message:'Choose a location.'});
 assert.deepEqual(await refused(()=>tracker.overview({month:'2026-10',user:ADMIN})),{status:400,message:'Choose a month from November 2026.'});
 assert.deepEqual(await refused(()=>tracker.site({site:'Majri OC',month:'next',user:ADMIN})),{status:400,message:'Choose a month from November 2026.'});
});

test('a read that fails for another reason is not hidden as an empty table',async()=>{
 const tracker=make(null,{pool:{query:async()=>{throw Object.assign(new Error('connection lost'),{code:'08006'});}}});
 await assert.rejects(()=>tracker.overview({month:'2026-11',user:ADMIN}),/connection lost/);
});

test('the routes: signed-in reads, never cached, never written to the audit trail',async()=>{
 const routes={},requireSession=()=>{},seen=[];
 const tracker={overview:async input=>{seen.push(input);return {month:input.month,sites:[]};},site:async input=>{seen.push(input);if(input.site==='Jayant OC')throw Object.assign(new Error('The Salary Tracker of Jayant OC is not given to your login.'),{status:403});return {site:input.site};}};
 registerSalaryTracker({get:(path,...steps)=>{routes['GET '+path]=steps;}},{tracker,requireSession,isAdministrator:session=>session.login==='mis.admin'});
 assert.deepEqual(Object.keys(routes).sort(),['GET /api/salary/tracker','GET /api/salary/tracker/site']);
 for(const steps of Object.values(routes))assert.equal(steps[0],requireSession);
 const call=async(key,req)=>{const out={headers:{}};const res={set(name,value){out.headers[name]=value;return res;},status(code){out.status=code;return res;},json(body){out.body=body;return res;}};
  const request={session:{login:'Director.One',name:'Director One'},query:{},...req};await routes[key][1](request,res,error=>{out.error=error;});return {...out,audit:request.audit};};
 const all=await call('GET /api/salary/tracker',{query:{month:'2026-11'}});
 assert.deepEqual(seen[0],{month:'2026-11',user:{login:'director.one',name:'Director One',administrator:false}});
 assert.deepEqual([all.body,all.headers['Cache-Control'],all.audit],[{month:'2026-11',sites:[]},'no-store',false]);
 const one=await call('GET /api/salary/tracker/site',{session:{login:'mis.admin',name:'Admin'},query:{site:'Majri OC',month:'2026-11'}});
 assert.deepEqual([seen[1],one.body],[{site:'Majri OC',month:'2026-11',user:{login:'mis.admin',name:'Admin',administrator:true}},{site:'Majri OC'}]);
 const no=await call('GET /api/salary/tracker/site',{query:{site:'Jayant OC',month:'2026-11'}});
 assert.deepEqual([no.status,no.body],[403,{error:'The Salary Tracker of Jayant OC is not given to your login.'}]);
 const month=await call('GET /api/salary/tracker',{query:{}});
 assert.match(seen[3].month,/^\d{4}-\d{2}$/,'with no month asked, the month before today');
 assert.equal(month.status,undefined);
});

test('never writes: the tracker only reads, and never calls the reads that build or reconcile',()=>{
 const code=source('server/routes/salary-tracker.mjs');
 assert.doesNotMatch(code,/\b(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|TRUNCATE|FOR UPDATE)\b/);
 assert.doesNotMatch(code,/masterList|calculate|readiness|reconcile|siteRoster|ensure\(/);
 assert.doesNotMatch(code,/Promise\.all/,'one read at a time: the tracker never takes several connections at once');
 for(const column of ['account_no AS','ifsc AS','lines','snapshot AS'])assert.ok(!code.includes(column),column);
 const server=source('server.mjs');
 assert.ok(server.includes("import {createSalaryTracker,registerSalaryTracker} from './server/routes/salary-tracker.mjs';"));
 assert.ok(!code.includes('mis_salary_master'),'the salary master is judged by Salary Processing\'s own reading (masterPeek), never read here');
 assert.ok(server.includes('const salaryTracker=createSalaryTracker({pool,approvers:()=>attendanceApproval.approvers(),finance:()=>salaryBank.financeList(),loginNames:()=>attendanceApproval.loginNames(),masterPeek:(people,site)=>salary.masterPeek(people,site)});'));
 // That reading writes nothing either: it plans what the salary master screen would build, and stops there.
 const peek=source('server/routes/salary.mjs').match(/async function masterPeek\(people,site\)\{[\s\S]*?\n \}\r?\n/)?.[0]||'';
 assert.match(peek,/planBuild\(people,site,\{hr\}\)/);
 assert.doesNotMatch(peek,/autoBuild|ensure\(|transaction|INSERT|UPDATE|hrPeople\(/);
 assert.ok(server.includes('registerSalaryTracker(app,{tracker:salaryTracker,requireSession});'));
});

test('allow-list: an MIS login may open the page and read the two routes, and nothing else on them',()=>{
 const login={permissions:{separateMisCredentials:true,misDesktopAccess:['Reports'],misAccess:['Reports']}};
 const allowed=(method,path)=>misRequestAllowed(login,{method,path});
 assert.deepEqual([allowed('GET','/api/salary/tracker'),allowed('GET','/api/salary/tracker/site')],[true,true]);
 assert.deepEqual([allowed('POST','/api/salary/tracker'),allowed('POST','/api/salary/tracker/site'),allowed('PUT','/api/salary/tracker'),allowed('GET','/api/salary/tracker/other')],[false,false,false,false]);
 assert.equal(misPageAllowed(login,'Salary Tracker','desktop'),true);
});
