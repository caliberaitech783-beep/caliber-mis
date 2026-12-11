// Payroll Dashboard, Sr No wise (owner, 2 Dec 2026): "in serial number one, I need a report like photo number one,
// wherein we get the live status of what is the salary status for the month of November".
//   - Sr 1 is one line per site in the photo's columns, and a total line;
//   - opening it writes nothing (the Salary master screen's own read saves the lines it builds; this one must not);
//   - its salary master counts are the ones that screen shows, and no bank detail leaves the server;
//   - a login sees only the sites whose salary it may see.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {createSalary} from '../server/routes/salary.mjs';
import {createPayrollDashboard,registerPayrollDashboard,WAITING_UNREAD} from '../server/routes/payroll-dashboard.mjs';
import {dayTally,waitingWords,rosterWords,salaryWords,siteLine,totalLine,dayBoxes,dayHolders,monthDates,monthChoices,defaultMonth,PAYROLL_PANELS} from '../shared/payroll-dashboard.mjs';
import {misPageAllowed,misRequestAllowed} from '../shared/mis-application-access.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';

const source=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const WINDOW={month:'2026-11',from:'2026-11-01',until:'2026-11-20'};
const date=day=>'2026-11-'+String(day).padStart(2,'0');
const day=(number,more={})=>({site:'Majri OC',siteKey:canonicalSiteName('Majri OC'),date:date(number),level:1,status:'waiting',approvers:{1:['site.hr'],2:['office.hr'],3:['rhr.wcl'],4:['director.one']},...more});

test('the days of a site: locked, at a level, reopened by OTP, sent back, a batch not closed, no batch',()=>{
 const days=[day(1,{level:5,status:'locked'}),day(2,{level:5,status:'locked',noWork:{reason:'Mine closed for rain'}}),day(3),day(4),day(5,{level:4}),day(6,{status:'sent_back'}),day(7,{status:'not_ready',open:2}),day(8,{status:'unlocked'}),day(9,{level:2})];
 const noBatch=[{siteKey:day(1).siteKey,date:date(10)},{siteKey:day(1).siteKey,date:date(11)}];
 const tally=dayTally({...WINDOW,days,noBatch});
 assert.deepEqual([tally.monthDays,tally.windowDays,tally.locked,tally.levels[1],tally.levels[2],tally.levels[4],tally.reopened,tally.sentBack,tally.notReady,tally.noBatch,tally.waiting],[30,20,2,2,1,1,1,1,1,2,7]);
 assert.equal(waitingWords(tally),'2 at Site HR, 1 at Office HR, 1 at Directors, 1 reopened by OTP, 1 sent back, 1 day with a batch not closed, 2 dates with no batch, not marked "No work at site"');
 assert.equal(waitingWords(dayTally({...WINDOW,days:days.slice(0,2)})),'none');
 // December today: the approval window ends on 20 November, so no date of the month can be approved yet.
 const december=dayTally({month:'2026-12',from:WINDOW.from,until:WINDOW.until,days});
 assert.deepEqual([december.monthDays,december.windowDays,december.locked,december.waiting],[31,0,0,0]);
 assert.equal(waitingWords(december),'no date of this month is in the approval window');
});

// Owner, 2 Dec 2026, asked whether "Days waiting" should show the days reopened by OTP apart so that it agrees with
// "Waiting with": "Yes, show apart". A reopened day is not Site HR's to approve: it waits for a correction at the site.
test('"Days waiting" counts a day reopened by OTP apart, not at Site HR, so it agrees with "Waiting with"',()=>{
 const reopened=number=>day(number,{status:'unlocked'}),many=(from,count,make)=>Array.from({length:count},(_,i)=>make(from+i));
 // Dudhichua OC on 2 Dec 2026: 15 days reopened by OTP and 5 with Site HR; the column said "20 at Site HR".
 const dudhichua=siteLine({site:'Dudhichua OC',siteKey:'dudhichua oc',...WINDOW,days:[...many(1,15,reopened),...many(16,5,n=>day(n))],tracker:{waitingWith:'Site (cards and batches) 15 days · Site HR 5 days'}});
 assert.deepEqual([dudhichua.daysWaiting,dudhichua.waitingWith],['5 at Site HR, 15 reopened by OTP','Site (cards and batches) 15 days · Site HR 5 days']);
 // Dhoptala OC: 8 reopened, 9 with Site HR, 3 with the Directors; the column said "17 at Site HR, 3 at Directors".
 const dhoptala=siteLine({site:'Dhoptala OC',siteKey:'dhoptala oc',...WINDOW,days:[...many(1,8,reopened),...many(9,9,n=>day(n)),...many(18,3,n=>day(n,{level:4}))]});
 assert.equal(dhoptala.daysWaiting,'9 at Site HR, 3 at Directors, 8 reopened by OTP');
 assert.deepEqual([dhoptala.days.levels[1],dhoptala.days.levels[4],dhoptala.days.reopened,dhoptala.days.waiting],[9,3,8,20]);
 // Every day of a site reopened: no level is named at all. One day: the same words.
 assert.equal(siteLine({site:'Sasti OC',siteKey:'sasti oc',...WINDOW,days:many(1,20,reopened)}).daysWaiting,'20 reopened by OTP');
 assert.equal(siteLine({site:'Sasti OC',siteKey:'sasti oc',...WINDOW,days:[reopened(1),day(2,{level:5,status:'locked'})]}).daysWaiting,'1 reopened by OTP');
 // A reopened day is still a day that waits: the line of all sites counts it.
 assert.equal(totalLine([dudhichua,dhoptala]).daysWaiting,'40 waiting');
 // A day locked again after it was reopened is locked, whatever its trail says.
 assert.equal(siteLine({site:'Sasti OC',siteKey:'sasti oc',...WINDOW,days:[day(1,{level:5,status:'locked',trail:[{action:'unlocked'}]})]}).daysWaiting,'none');
});

test('the roster and the salary sheets are said in the words of the screens that own them',()=>{
 assert.equal(rosterWords(null),'not final');
 assert.equal(rosterWords({roster1:{by:'a'}}),'Roster 1 final');
 assert.equal(rosterWords({roster1:{by:'a'},roster2:{by:'a'}}),'Roster 1 + 2 final');
 assert.equal(rosterWords({roster1:{},roster2:{},lockedAt:'2026-11-30T11:01:00.000Z',lockedBy:'ANOOP PAUL'}),'locked for salary 30-11 16:31 · ANOOP PAUL');
 assert.equal(rosterWords({roster1:{},roster2:{},trail:[{action:'locked',at:'2026-11-30T11:01:00.000Z'},{action:'unlocked',at:'2026-12-02T07:44:00.000Z'}]}),'unlocked 02-12 13:14 · Roster 1 + 2 final');
 const at={site:'Majri OC',month:'2026-11',liveLock:'2026-11-30T11:01:00.000Z'};
 assert.equal(salaryWords([],at),'not saved');
 assert.equal(salaryWords([{calcNo:'SC-0002',scheme:'HPC',stage:'With RHR for review',rosterLockedAt:'2026-11-30T11:01:00.000Z'},{calcNo:'SC-0003',scheme:'FIX',stage:'With the Director for approval',rosterLockedAt:'2026-11-30T11:01:00.000Z'}],at),
  'SC-0002 HPC · With RHR for review; SC-0003 Non-HPC · With the Director for approval');
 // A sheet saved from a roster that was unlocked since is not "done": it has to be saved again.
 assert.equal(salaryWords([{calcNo:'SC-0002',scheme:'HPC',stage:'With RHR for review',rosterLockedAt:'2026-11-30T11:01:00.000Z'}],{...at,liveLock:null}),'SC-0002 HPC · out of date, to be saved again');
});

test('one line per site in the photo\'s columns, and a total line',()=>{
 const master=(people,missing,noBank)=>({lines:Array.from({length:people},()=>({})),missing,noBank});
 const majri=siteLine({site:'Majri OC',siteKey:'majri ob',...WINDOW,days:Array.from({length:20},(_,i)=>day(i+1,{level:5,status:'locked'})),roster:{roster1:{},roster2:{},lockedAt:'2026-11-30T11:01:00.000Z',lockedBy:'ANOOP PAUL'},
  runs:[{calcNo:'SC-0002',scheme:'HPC',stage:'With RHR for review',rosterLockedAt:'2026-11-30T11:01:00.000Z'}],master:master(1246,202,1)});
 assert.deepEqual([majri.daysLocked,majri.daysWindow,majri.daysWaiting,majri.rosterLocked,majri.sheets,majri.people,majri.withScheme,majri.notOnMaster,majri.noBank],[20,20,'none',true,1,1246,1044,202,1]);
 const lalpeth=siteLine({site:'Lalpeth OC',siteKey:'lalpeth ob',...WINDOW,noBatch:Array.from({length:20},(_,i)=>({date:date(i+1)})),master:master(516,516,0)});
 assert.deepEqual([lalpeth.daysLocked,lalpeth.daysWaiting,lalpeth.roster,lalpeth.salary,lalpeth.withScheme],[0,'20 dates with no batch, not marked "No work at site"','not final','not saved',0]);
 const total=totalLine([majri,lalpeth]);
 assert.deepEqual(total,{site:'All 2 sites',daysLocked:20,daysWindow:40,daysWaiting:'20 dates with no batch',roster:'1 locked',salary:'1 sheet, 1 site',people:1762,withScheme:1044,notOnMaster:718,noBank:1,waitingWith:''});
});

test('"Waiting with" on a line is the Salary Tracker\'s own words, as given; nothing is worked out for it here',()=>{
 const facts={site:'Majri OC',siteKey:'majri ob',...WINDOW,days:[day(1),day(2,{level:4})]};
 // The days say "1 at Site HR, 1 at Directors"; the tracker may say it differently, and its words are not touched.
 const told=siteLine({...facts,tracker:{site:'Majri OC',waitingWith:'Site (cards and batches) 8 days · Site HR 9 days · Directors 3 days',standsAt:{sr:1},stops:['x']}});
 assert.deepEqual([told.daysWaiting,told.waitingWith],['1 at Site HR, 1 at Directors','Site (cards and batches) 8 days · Site HR 9 days · Directors 3 days']);
 assert.deepEqual(Object.keys(told).filter(key=>/tracker|standsAt|stops/i.test(key)),[],'only the words are carried, not the tracker\'s line');
 // Not read (no tracker, or the tracker gave no line for the site): the cell is empty, never a guess.
 for(const tracker of [undefined,null,{},{waitingWith:null}])assert.equal(siteLine({...facts,tracker}).waitingWith,'');
 assert.equal(totalLine([told,told]).waitingWith,'','the line of all sites has no one person to wait with');
});

test('Step 2 · Days: a box for every date of the month, and who holds the waiting days',()=>{
 const days=[day(1,{level:5,status:'locked'}),day(2,{level:4}),day(3,{status:'not_ready',open:1}),day(4,{status:'sent_back'}),day(5,{status:'unlocked'}),day(6,{level:5,status:'locked',noWork:{}}),day(8)];
 const boxes=dayBoxes({...WINDOW,days,noBatch:[{date:date(7)}]});
 assert.equal(boxes.length,30);
 // A day reopened by OTP is its own kind of day: it is at no level, so no approver is named for it.
 assert.deepEqual(boxes.slice(0,8).map(box=>[box.state,box.label]),[['locked','Locked'],['waiting','With Directors'],['not_ready','1 batch open'],['sent_back','Sent back'],['reopened','Reopened by OTP · for a correction at the site'],['locked','Locked · No work at site'],['no_batch','No batch, not marked "No work at site"'],['waiting','With Site HR']]);
 assert.deepEqual([boxes[4].level,boxes[7].level],[undefined,1]);
 assert.deepEqual([boxes[8].state,boxes[20].state,boxes[29].label],['none','outside','Outside the approval window']);
 // Who holds the waiting days: the reopened day is not one of Site HR's.
 assert.deepEqual(dayHolders({month:'2026-11',days}),[{level:1,label:'Site HR',days:1,logins:['site.hr']},{level:4,label:'Directors',days:1,logins:['director.one']}]);
 assert.deepEqual(dayHolders({month:'2026-11',days:days.filter(one=>one.date!==date(8))}),[{level:4,label:'Directors',days:1,logins:['director.one']}]);
});

test('months: from November 2026, opening on the month that ended; only built Sr Nos have a tab',()=>{
 assert.deepEqual(monthChoices('2026-12-02'),['2026-12','2026-11']);
 assert.equal(defaultMonth('2026-12-02'),'2026-11');
 assert.deepEqual([monthChoices('2027-01-15').length,defaultMonth('2027-01-15'),defaultMonth('2026-11-10')],[3,'2026-12','2026-11']);
 assert.deepEqual([monthDates('2026-11').length,monthDates('2027-02').at(-1)],[30,'2027-02-28']);
 assert.deepEqual(PAYROLL_PANELS,[{sr:1,name:'Salary status, site-wise'},{sr:2,name:'Salary Tracker'},{sr:3,name:'Exceptions, site-wise'},{sr:4,name:'Trip card OT vs Final Roster'}]);
});

const MAJRI=canonicalSiteName('Majri OC'),SASTI=canonicalSiteName('Sasti OC');
const PEOPLE=[['8812','Ramesh Yadav','Dumper Operator',MAJRI],['2602','Anita Wankhede','Store keeper',MAJRI],['3301','Prakash Rao','Supervisor',MAJRI],['9999','New Joiner','Helper',MAJRI],['7002','Sasti Person','Helper',SASTI]];
const HR=[{number:'8812',scheme:'HPC',skill:'C',accountNo:'38200114567',ifsc:'SBIN0010455',bankName:'SBI',pan:'ABCDE1234F'},{number:'2602',scheme:'FIX',fixedSalary:28000},{number:'3301',scheme:'HPC'},{number:'7002',scheme:'HPC',skill:'A',accountNo:'555000111222',ifsc:'UTIB0001720',bankName:'Axis Bank'}];
const fixture=async(over={})=>{
 const db=new PGlite();
 const query=(sql,params)=>!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);
 const pool={query,connect:async()=>({query,release(){}})};
 const clock={now:Date.parse('2026-12-02T14:12:00Z')},calls={overview:0,hr:0};
 const attendance={from:WINDOW.from,until:WINDOW.until,days:[...Array.from({length:17},(_,i)=>day(i+1)),...Array.from({length:3},(_,i)=>day(i+18,{level:4}))],noBatch:Array.from({length:20},(_,i)=>({site:'Sasti OC',siteKey:SASTI,date:date(i+1)}))};
 const approval={overview:async()=>{calls.overview++;return attendance;},loginNames:async()=>new Map([['site.hr','Sunita Site HR'],['director.one','Director One']])};
 const roster={monthLocked:async()=>'',siteRoster:async({site,month})=>({site,month,locked:false,state:{},people:[]}),
  ensure:()=>query('CREATE TABLE IF NOT EXISTS mis_final_roster_months(site_key TEXT NOT NULL,month TEXT NOT NULL,site TEXT NOT NULL,roster1 JSONB,roster2 JSONB,locked_at TIMESTAMPTZ,locked_by TEXT,locked_name TEXT,snapshot JSONB,trail JSONB NOT NULL DEFAULT \'[]\'::jsonb,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(site_key,month))')};
 const salary=createSalary({pool,roster,now:()=>clock.now,hrDetails:async()=>{calls.hr++;return {people:HR};},
  approvers:async()=>[{level:1,scope:'Majri OC',login:'site.hr'},{level:2,scope:'Majri OC',login:'office.hr'},{level:3,scope:'WCL',login:'rhr.wcl'},{level:4,scope:'*',login:'director.one'}],
  finance:async()=>[{level:9,scope:'Majri OC',login:'finance.one'}],
  readIndex:async()=>({byNumber:new Map(PEOPLE.map(([number,name,designation,siteKey])=>[number,[{number,name,designation,master:'Employee master',listed:true,siteKeys:[siteKey]}]]))})});
 const dashboard=createPayrollDashboard({pool,approval,roster,salary,now:()=>clock.now,...over});
 const count=async table=>Number((await db.query(`SELECT COUNT(*)::int AS n FROM ${table}`)).rows[0].n);
 const user=(login,administrator=false)=>({login,name:login,administrator});
 return {db,pool,salary,dashboard,clock,calls,attendance,count,user,settle:()=>new Promise(resolve=>setTimeout(resolve,20))};
};
const refused=(promise,status,pattern)=>assert.rejects(promise,error=>{assert.equal(error.status,status,error.message);if(pattern)assert.match(error.message,pattern);return true;});

test('the salary master is counted as its screen would show it, and nothing is written by the dashboard',async()=>{
 const {salary,count,calls,user,settle}=await fixture();
 // A server that has not read HR Pulse yet does not wait for it: it counts what is saved and says so.
 const first=await salary.masterGlance(),majriFirst=first.sites.find(one=>one.siteKey===MAJRI);
 assert.match(first.hrWarning,/being read/);
 assert.deepEqual([majriFirst.lines.length,majriFirst.missing],[4,4]);
 await settle();
 const glance=await salary.masterGlance(),majri=glance.sites.find(one=>one.siteKey===MAJRI);
 assert.equal(glance.hrWarning,'');
 // 8812 and 2602 can be built; 3301 has a scheme but no skill; 9999 is not in HR Pulse. Only 2602 lacks a bank account.
 assert.deepEqual([majri.lines.length,majri.schemes,majri.missing,majri.noBank],[4,{HPC:2,FIX:1,SITE:0,NONE:1},2,1]);
 assert.deepEqual([await count('mis_salary_master'),await count('mis_salary_master_log'),calls.hr],[0,0,1],'nothing saved by the dashboard\'s read');
 assert.ok(!JSON.stringify(glance).includes('38200114567')&&!JSON.stringify(glance).includes('SBIN0010455'),'no bank detail in the answer');
 // The Salary master screen's own read, for the same people: the same counts (and it saves what it built).
 const screen=await salary.masterList({site:'Majri OC',user:user('office.hr')});
 assert.deepEqual([screen.people.length,screen.schemes,screen.missing,screen.noBank],[majri.lines.length,majri.schemes,majri.missing,majri.noBank]);
 assert.equal(await count('mis_salary_master'),2);
 const after=(await salary.masterGlance()).sites.find(one=>one.siteKey===MAJRI);
 assert.deepEqual([after.schemes,after.missing,after.noBank],[majri.schemes,majri.missing,majri.noBank],'the same once the lines are saved');
});

test('Sr 1: a login sees the lines of its own sites; the answer is kept for a minute; no bank detail leaves the server',async()=>{
 const {db,dashboard,salary,calls,clock,count,user,settle}=await fixture();
 await salary.masterGlance();await settle();
 await db.query('INSERT INTO mis_salary_runs(calc_no,site_key,site,month,pay_date,status,lines,totals,roster_locked_at,saved_by,scheme) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10,$11)',['SC-0002',MAJRI,'Majri OC','2026-11','2026-12-07','saved','[]','{"toPay":999999}','2026-11-30T11:01:00.000Z','office.hr','HPC']);
 await db.exec('CREATE TABLE IF NOT EXISTS mis_final_roster_months(site_key TEXT NOT NULL,month TEXT NOT NULL,site TEXT NOT NULL,roster1 JSONB,roster2 JSONB,locked_at TIMESTAMPTZ,locked_by TEXT,locked_name TEXT,snapshot JSONB,trail JSONB NOT NULL DEFAULT \'[]\'::jsonb,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(site_key,month))');
 await db.query('INSERT INTO mis_final_roster_months(site_key,month,site,roster1,roster2,locked_at,locked_name) VALUES($1,$2,$3,$4::jsonb,$4::jsonb,$5,$6)',[MAJRI,'2026-11','Majri OC','{"by":"office.hr"}','2026-11-30T11:01:00.000Z','ANOOP PAUL']);
 const office=await dashboard.status({month:'2026-11',user:user('office.hr')});
 assert.deepEqual([office.monthLabel,office.sites.map(line=>line.site),office.total,office.window],['November 2026',['Majri OC'],null,{from:'2026-11-01',until:'2026-11-20',daysInMonth:30,daysInWindow:20}]);
 const [majri]=office.sites;
 assert.deepEqual([majri.daysLocked,majri.daysWindow,majri.daysWaiting,majri.roster,majri.salary,majri.people,majri.withScheme,majri.notOnMaster,majri.noBank],
  [0,20,'17 at Site HR, 3 at Directors','locked for salary 30-11 16:31 · ANOOP PAUL','SC-0002 HPC · With RHR for review',4,2,2,1]);
 assert.equal(office.asOf,'2026-12-02T14:12:00.000Z');
 assert.deepEqual([majri.waitingWith,office.waitingWarning],['',''],'with no Salary Tracker given the column is empty and nothing is said about it');
 const admin=await dashboard.status({month:'2026-11',user:user('mis.admin',true)});
 assert.ok(admin.sites.length>=8&&admin.total.site===`All ${admin.sites.length} sites`);
 assert.equal(admin.sites.find(line=>line.site==='Sasti OC').daysWaiting,'20 dates with no batch, not marked "No work at site"');
 assert.deepEqual([admin.total.people,admin.total.daysLocked],[5,0]);
 // The card maker, Site HR alone and a Finance-only login have no site's salary: nothing is listed.
 for(const login of ['maker1','site.hr','finance.one'])assert.deepEqual((await dashboard.status({month:'2026-11',user:user(login)})).sites,[],login);
 assert.equal(calls.overview,1,'one reading served every login');
 clock.now+=61_000;
 await dashboard.status({month:'2026-11',user:user('office.hr')});
 assert.equal(calls.overview,2,'read again after a minute');
 const text=JSON.stringify([office,admin]);
 for(const secret of ['38200114567','SBIN0010455','555000111222','accountNo','ifsc','999999','toPay'])assert.ok(!text.includes(secret),secret);
 assert.deepEqual([await count('mis_salary_master'),await count('mis_salary_master_log')],[0,0],'nothing saved by the dashboard');
 await refused(dashboard.status({month:'2026-10',user:user('mis.admin',true)}),400,/November 2026/);
});

test('Sr 1 · "Waiting with": the Salary Tracker\'s line of each site, read once for everybody, shown to every login that sees the site',async()=>{
 const asked=[];
 const tracker={places:async input=>{asked.push(input);return [{site:'Majri OC',waitingWith:'Site HR 17 days · Directors 3 days'},{site:'Sasti OC',waitingWith:'Site (cards and batches) 20 days'}];}};
 const {dashboard,salary,calls,clock,count,user,settle}=await fixture({tracker});
 await salary.masterGlance();await settle();
 // Office HR sees the salary of Majri OC in Sr 1, so it sees who Majri OC waits with (roles and day counts, no names).
 const office=await dashboard.status({month:'2026-11',user:user('office.hr')});
 assert.deepEqual([office.sites.map(line=>[line.site,line.daysWaiting,line.waitingWith]),office.waitingWarning],[[['Majri OC','17 at Site HR, 3 at Directors','Site HR 17 days · Directors 3 days']],'']);
 const admin=await dashboard.status({month:'2026-11',user:user('mis.admin',true)});
 assert.equal(admin.sites.find(line=>line.site==='Sasti OC').waitingWith,'Site (cards and batches) 20 days');
 assert.deepEqual(admin.sites.filter(line=>!['Majri OC','Sasti OC'].includes(line.site)).map(line=>line.waitingWith).filter(Boolean),[],'a site the tracker gave no line for stays empty');
 assert.equal(admin.total.waitingWith,'');
 assert.deepEqual([asked.length,calls.overview,asked[0].month,asked[0].sites.length],[1,1,'2026-11',admin.sites.length],'one reading of every site served both logins');
 // A login with no site's salary gets no line, so no word of the tracker either.
 assert.deepEqual((await dashboard.status({month:'2026-11',user:user('site.hr')})).sites,[]);
 clock.now+=61_000;
 await dashboard.status({month:'2026-11',user:user('office.hr')});
 assert.equal(asked.length,2,'read again with the rest after a minute');
 assert.deepEqual([await count('mis_salary_master'),await count('mis_salary_master_log')],[0,0],'still nothing saved');
});

test('Sr 1 · a Salary Tracker that cannot be read leaves "Waiting with" empty and says so; every other column stands',async()=>{
 let fails=true;const tracker={places:async()=>{if(fails)throw new Error('connection lost');return [{site:'Majri OC',waitingWith:'Directors'}];}};
 const {dashboard,salary,clock,user,settle}=await fixture({tracker});
 await salary.masterGlance();await settle();
 const said=[],error=console.error;console.error=(...words)=>said.push(words.join(' '));
 let office;try{office=await dashboard.status({month:'2026-11',user:user('office.hr')});}finally{console.error=error;}
 const [majri]=office.sites;
 assert.deepEqual([office.waitingWarning,majri.waitingWith],[WAITING_UNREAD,'']);
 assert.deepEqual([majri.daysLocked,majri.daysWaiting,majri.roster,majri.salary,majri.people,majri.notOnMaster,majri.noBank],[0,'17 at Site HR, 3 at Directors','not final','not saved',4,2,1]);
 assert.ok(said.some(line=>/Waiting with/.test(line)&&/connection lost/.test(line)),'the server keeps why');
 assert.ok(!JSON.stringify(office).includes('connection lost'),'the reason is not sent to the screen');
 // The next reading, a minute on, has the words again and the note is gone.
 fails=false;clock.now+=61_000;
 const next=await dashboard.status({month:'2026-11',user:user('office.hr')});
 assert.deepEqual([next.waitingWarning,next.sites[0].waitingWith],['','Directors']);
});

test('Sr 1 · Step 2: what is behind a figure, only for a site of the login',async()=>{
 const {dashboard,salary,user,settle}=await fixture();
 await salary.masterGlance();await settle();
 const office=user('office.hr');
 const days=await dashboard.site({site:'Majri OC',month:'2026-11',list:'days',user:office});
 assert.deepEqual([days.site,days.boxes.length,days.boxes[0].label,days.boxes[17].label,days.boxes[20].state],['Majri OC',30,'With Site HR','With Directors','outside']);
 assert.deepEqual(days.holders,[{level:1,label:'Site HR',days:17,names:['Sunita Site HR']},{level:4,label:'Directors',days:3,names:['Director One']}]);
 const missing=await dashboard.site({site:'Majri OC',month:'2026-11',list:'not-on-master',user:office});
 assert.deepEqual(missing.people,[{number:'9999',employeeId:'CMPL9999',name:'New Joiner',designation:'Helper',department:'',missing:'Missing: Scheme'},{number:'3301',employeeId:'CMPL3301',name:'Prakash Rao',designation:'Supervisor',department:'',missing:'Missing: Skill'}]);
 const noBank=await dashboard.site({site:'Majri OC',month:'2026-11',list:'no-bank',user:office});
 assert.deepEqual(noBank.people,[{number:'2602',employeeId:'CMPL2602',name:'Anita Wankhede',designation:'Store keeper',department:''}]);
 await refused(dashboard.site({site:'Sasti OC',month:'2026-11',list:'days',user:office}),403,/not given to your login/);
 await refused(dashboard.site({site:'Majri OC',month:'2026-11',list:'bank',user:office}),400,/Choose what to open/);
 await refused(dashboard.site({site:'Nowhere',month:'2026-11',list:'days',user:office}),400,/Choose a site/);
});

test('the routes answer through the MIS allow-list, as reads only, and the server starts the dashboard',async()=>{
 const login=pages=>({permissions:{separateMisCredentials:true,misDesktopAccess:pages,misAccess:pages}});
 assert.equal(misPageAllowed(login(['Reports']),'Payroll Dashboard','desktop'),true);
 for(const path of ['/api/payroll-dashboard/status','/api/payroll-dashboard/site']){
  assert.equal(misRequestAllowed(login(['Reports']),{method:'GET',path}),true,path);
  assert.equal(misRequestAllowed(login(['Reports']),{method:'POST',path}),false,path);
 }
 assert.equal(misRequestAllowed(login(['Reports']),{method:'GET',path:'/api/payroll-dashboard/other'}),false);
 const routes=new Map(),app={get:(path,...handlers)=>routes.set(path,handlers)};
 const seen=[];
 registerPayrollDashboard(app,{dashboard:{status:async input=>{seen.push(input);return {sites:[]};},site:async input=>{seen.push(input);throw Object.assign(new Error('Salary of Sasti OC is not given to your login.'),{status:403});}},requireSession:'guard',isAdministrator:session=>session.role==='admin'});
 // Sr 1's two reads first; the reads of the drill-down and of Sr 3 have their own test (payroll-drill-routes).
 assert.deepEqual([...routes.keys()].slice(0,2),['/api/payroll-dashboard/status','/api/payroll-dashboard/site']);
 assert.ok([...routes.keys()].every(path=>path.startsWith('/api/payroll-dashboard/')));
 const reply=()=>{const res={code:200,headers:{},set(key,value){res.headers[key]=value;return res;},status(code){res.code=code;return res;},json(body){res.body=body;return res;}};return res;};
 const [guard,status]=routes.get('/api/payroll-dashboard/status'),first=reply();
 assert.equal(guard,'guard');
 await status({query:{month:'2026-11'},session:{login:'Office.HR ',name:'Office HR',role:'user'}},first);
 assert.deepEqual([first.body,first.headers['Cache-Control'],seen[0]],[{sites:[]},'no-store',{month:'2026-11',user:{login:'office.hr',name:'Office HR',administrator:false}}]);
 const second=reply();
 await routes.get('/api/payroll-dashboard/site')[1]({query:{site:'Sasti OC',month:'2026-11',list:'days'},session:{login:'office.hr'}},second);
 assert.deepEqual([second.code,second.body],[403,{error:'Salary of Sasti OC is not given to your login.'}]);
 const server=source('server.mjs');
 // "Waiting with" comes from the Salary Tracker the server itself starts, through its places() only.
 // People on duty and the cards are the attendance register's own read, the one the Final Attendance Roster uses.
 assert.ok(server.includes('registerPayrollDashboard(app,{dashboard:createPayrollDashboard({pool,approval:attendanceApproval,roster:finalRoster,salary,tracker:{places:asked=>salaryTracker.places(asked)},attendanceRead:read=>logBooks.attendanceRead(read)}),requireSession});'));
 assert.match(server,/const salaryTracker=createSalaryTracker\(/);
 // The dashboard's own file never reaches for the reads that write.
 const own=source('server/routes/payroll-dashboard.mjs');
 for(const banned of ['masterList','autoBuild','calculate(','readiness(','INSERT ','UPDATE ','DELETE '])assert.ok(!own.includes(banned),banned);
});
