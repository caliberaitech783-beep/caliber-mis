// Payroll Dashboard · Sr 1 · "Waiting with" (owner, 2 Dec 2026: "add waiting with column in Sr 1"), with the real Salary
// Tracker behind it, wired as server.mjs wires it. The rule of who a site waits with is the tracker's alone
// (shared/salary-tracker.mjs siteLine); Sr 1 must show for each site the very words Sr 2 · Step 1 shows.
// The dashboard's own counting and its stand-in tracker are in test/payroll-dashboard.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {createSalary} from '../server/routes/salary.mjs';
import {createSalaryTracker} from '../server/routes/salary-tracker.mjs';
import {createPayrollDashboard} from '../server/routes/payroll-dashboard.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';
import {REGION_DATA} from '../shared/region-scope.mjs';

const NOW=Date.parse('2026-12-02T13:30:00.000Z'); // 19:00 India time on 2 Dec 2026
const SITES=REGION_DATA.flatMap(region=>region.sites);
const MAJRI=canonicalSiteName('Majri OC'),SASTI=canonicalSiteName('Sasti OC');
const APPROVERS=[{level:1,scope:'Majri OC',login:'site.majri'},{level:1,scope:'Sasti OC',login:'site.sasti'},{level:2,scope:'WCL',login:'office.hr'},{level:3,scope:'WCL',login:'rhr.wcl'},{level:4,scope:'*',login:'director.one'}];
const ADMIN={login:'mis.admin',name:'MIS Admin',administrator:true},OFFICE={login:'office.hr',name:'Anoop Paul',administrator:false};
const date=day=>'2026-11-'+String(day).padStart(2,'0');
// The two tables of the attendance approval and the roster, with the columns the tracker and the dashboard read.
const TABLES=`
 CREATE TABLE mis_attendance_days(site_key TEXT NOT NULL,book_date DATE NOT NULL,site TEXT NOT NULL,level SMALLINT NOT NULL DEFAULT 1,status TEXT NOT NULL,trail JSONB NOT NULL DEFAULT '[]'::jsonb,
  locked_at TIMESTAMPTZ,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(site_key,book_date));
 CREATE TABLE mis_final_roster_months(site_key TEXT NOT NULL,month TEXT NOT NULL,site TEXT NOT NULL,roster1 JSONB,roster2 JSONB,locked_at TIMESTAMPTZ,locked_by TEXT,locked_name TEXT,snapshot JSONB,
  trail JSONB NOT NULL DEFAULT '[]'::jsonb,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(site_key,month));`;

// Majri OC: every date of the window locked by the Directors. Sasti OC: 17 dates with Site HR, 3 with the Directors,
// and the remaining 10 already locked.
// Every other site: nothing saved yet.
async function seeded(){
 const db=new PGlite(),asked=[];
 const query=(sql,params)=>{asked.push(sql);return !params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);};
 const pool={query,connect:async()=>({query,release(){}})};
 await db.exec(TABLES);
 for(let day=1;day<=30;day+=1){
  await db.query('INSERT INTO mis_attendance_days(site_key,book_date,site,level,status,locked_at,updated_at) VALUES($1,$2,$3,5,$4,$5,$5)',[MAJRI,date(day),'Majri OC','locked','2026-11-28T06:00:00.000Z']);
  await db.query('INSERT INTO mis_attendance_days(site_key,book_date,site,level,status,updated_at) VALUES($1,$2,$3,$4,$5,$6)',[SASTI,date(day),'Sasti OC',day<=17?1:day<=20?4:5,day<=20?'pending':'locked','2026-11-25T06:00:00.000Z']);
 }
 const roster={ensure:async()=>{}};
 const salary=createSalary({pool,roster,now:()=>NOW,hrDetails:async()=>({people:[]}),approvers:async()=>APPROVERS,finance:async()=>[],readIndex:async()=>({byNumber:new Map()})});
 const tracker=createSalaryTracker({pool:{query:(sql,params)=>{asked.push(sql);return db.query(sql,params);}},approvers:async()=>APPROVERS,finance:async()=>[],loginNames:async()=>new Map(),
  masterPeek:(people,site)=>salary.masterPeek(people,site),now:()=>NOW,env:{FINAL_ROSTER_CLOSE_ON:'2026-11-20'}});
 return {db,pool,roster,salary,tracker,asked};
}
const place=line=>({site:line.site,steps:line.steps,standsAt:line.standsAt,waitingWith:line.waitingWith,turn:line.turn,stops:line.stops,lastMovementAt:line.lastMovementAt});

test('the tracker\'s places() are its Step 1 lines, site for site, with no session and no problem read',async()=>{
 const {tracker,asked}=await seeded();
 const overview=await tracker.overview({month:'2026-11',user:ADMIN});
 asked.length=0;
 const lines=await tracker.places({month:'2026-11',sites:SITES});
 assert.deepEqual(lines.map(line=>line.site),SITES,'one line per site asked, in the order asked');
 lines.forEach((line,index)=>assert.deepEqual(place(line),place(overview.sites[index]),line.site));
 for(const line of lines){
  assert.ok(line.waitingWith,'every site says who it waits with: '+line.site);
  for(const key of ['signedIn','signedInNames','people','problems24h'])assert.ok(!(key in line),key+' is not part of the line');
 }
 assert.deepEqual(asked.filter(sql=>/auth_sessions|user_login_history|audit_events/.test(sql)),[],'who is signed in and what failed are not read for it');
 assert.ok(asked.length&&asked.every(sql=>/^\s*SELECT/i.test(sql)),'reads only');
 // Only the sites named are read; a name that is no site is dropped; the same site twice is one line.
 assert.deepEqual((await tracker.places({month:'2026-11',sites:['majri oc','Nowhere','Majri OC']})).map(line=>line.site),['Majri OC']);
 assert.deepEqual([await tracker.places({month:'2026-11',sites:[]}),await tracker.places({month:'2026-11'})],[[],[]]);
 await assert.rejects(tracker.places({month:'2026-10',sites:SITES}),error=>error.status===400&&/November 2026/.test(error.message));
});

// Owner, 2 Dec 2026: "Yes, show apart". On the live figures of that night Dudhichua OC had 15 days reopened by OTP and
// 5 with Site HR: "Days waiting" said "20 at Site HR" beside the tracker's "Site (cards and batches) 15 days · Site HR
// 5 days". Both columns now give the reopened days to the site, from the same saved days.
test('"Days waiting" and "Waiting with" count the days reopened by OTP the same way, from the same saved days',async()=>{
 const {db,pool,roster,salary,tracker}=await seeded(),DUDHICHUA=canonicalSiteName('Dudhichua OC'),DHOPTALA=canonicalSiteName('Dhoptala OC (2nd)');
 for(let day=1;day<=30;day+=1){
  await db.query('INSERT INTO mis_attendance_days(site_key,book_date,site,level,status,updated_at) VALUES($1,$2,$3,$4,$5,$6)',[DUDHICHUA,date(day),'Dudhichua OC',day<=20?1:5,day<=15?'unlocked':day<=20?'pending':'locked','2026-11-25T06:00:00.000Z']);
  await db.query('INSERT INTO mis_attendance_days(site_key,book_date,site,level,status,updated_at) VALUES($1,$2,$3,$4,$5,$6)',[DHOPTALA,date(day),'Dhoptala OC (2nd)',day<=17?1:day<=20?4:5,day<=8?'unlocked':day<=20?'pending':'locked','2026-11-25T06:00:00.000Z']);
 }
 // The attendance approval's answer, made of the very rows the tracker reads.
 const saved=(await db.query('SELECT site_key,site,book_date::text AS date,level,status FROM mis_attendance_days')).rows.map(row=>({siteKey:row.site_key,site:row.site,date:row.date,level:row.level,status:row.status,approvers:{}}));
 const approval={overview:async()=>({from:'2026-11-01',until:'2026-11-30',days:saved,noBatch:[]}),loginNames:async()=>new Map()};
 const dashboard=createPayrollDashboard({pool,approval,roster,salary,tracker:{places:asked=>tracker.places(asked)},now:()=>NOW});
 const status=await dashboard.status({month:'2026-11',user:ADMIN}),line=site=>status.sites.find(one=>one.site===site);
 assert.deepEqual([line('Dudhichua OC').daysWaiting,line('Dudhichua OC').waitingWith],['5 at Site HR, 15 reopened by OTP','Site (cards and batches) 15 days · Site HR 5 days']);
 assert.deepEqual([line('Dhoptala OC (2nd)').daysWaiting,line('Dhoptala OC (2nd)').waitingWith],['9 at Site HR, 3 at Directors, 8 reopened by OTP','Site (cards and batches) 8 days · Site HR 9 days · Directors 3 days']);
 // A site with no reopened day reads as before.
 assert.deepEqual([line('Sasti OC').daysWaiting,line('Sasti OC').waitingWith],['17 at Site HR, 3 at Directors','Site HR 17 days · Directors 3 days']);
 // Step 2 behind the column: the 15 reopened days name no level and no approver; Site HR holds 5 days, not 20.
 const days=await dashboard.site({site:'Dudhichua OC',month:'2026-11',list:'days',user:ADMIN});
 assert.deepEqual([days.boxes.filter(box=>box.state==='reopened').length,days.boxes.filter(box=>box.state==='waiting').length],[15,5]);
 assert.deepEqual(days.holders.map(holder=>[holder.label,holder.days]),[['Site HR',5]]);
});

test('Sr 1 shows for every site the words Sr 2 · Step 1 shows, to every login that sees the site in Sr 1',async()=>{
 const {pool,roster,salary,tracker}=await seeded();
 // The attendance approval's own answer is a stand-in here; "Waiting with" is not worked out from it.
 const approval={overview:async()=>({from:'2026-11-01',until:'2026-11-30',days:[],noBatch:[]}),loginNames:async()=>new Map()};
 const dashboard=createPayrollDashboard({pool,approval,roster,salary,tracker:{places:asked=>tracker.places(asked)},now:()=>NOW});
 const overview=await tracker.overview({month:'2026-11',user:ADMIN}),wordsOf=new Map(overview.sites.map(line=>[line.site,line.waitingWith]));
 const status=await dashboard.status({month:'2026-11',user:ADMIN});
 assert.deepEqual([status.sites.map(line=>line.site),status.waitingWarning],[SITES,'']);
 for(const line of status.sites)assert.equal(line.waitingWith,wordsOf.get(line.site),line.site);
 // The tracker's own words, for the three kinds of site of this month.
 const said=site=>status.sites.find(line=>line.site===site).waitingWith;
 assert.deepEqual([said('Majri OC'),said('Sasti OC'),said('Lalpeth OC')],[wordsOf.get('Majri OC'),wordsOf.get('Sasti OC'),wordsOf.get('Lalpeth OC')]);
 assert.match(said('Sasti OC'),/Site HR 17 days/);assert.match(said('Sasti OC'),/Directors 3 days/);
 assert.match(said('Majri OC'),/^HR \(/,'all dates locked: the roster is next, with HR');
 // Office HR of WCL is no approver the tracker lists sites for by itself, yet Sr 1 gives it the salary of its sites:
 // it reads the same words there.
 const office=await dashboard.status({month:'2026-11',user:OFFICE});
 assert.ok(office.sites.length&&office.sites.length<SITES.length);
 for(const line of office.sites)assert.equal(line.waitingWith,wordsOf.get(line.site),line.site);
 const text=JSON.stringify(status);
 for(const name of ['site.majri','site.sasti','office.hr','rhr.wcl','director.one'])assert.ok(!text.includes(name),'no login name in Sr 1: '+name);
});
