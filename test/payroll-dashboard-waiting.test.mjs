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

// Majri OC: every date of the window locked by the Directors. Sasti OC: 17 dates with Site HR, 3 with the Directors.
// Every other site: nothing saved yet.
async function seeded(){
 const db=new PGlite(),asked=[];
 const query=(sql,params)=>{asked.push(sql);return !params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);};
 const pool={query,connect:async()=>({query,release(){}})};
 await db.exec(TABLES);
 for(let day=1;day<=20;day+=1){
  await db.query('INSERT INTO mis_attendance_days(site_key,book_date,site,level,status,locked_at,updated_at) VALUES($1,$2,$3,5,$4,$5,$5)',[MAJRI,date(day),'Majri OC','locked','2026-11-28T06:00:00.000Z']);
  await db.query('INSERT INTO mis_attendance_days(site_key,book_date,site,level,status,updated_at) VALUES($1,$2,$3,$4,$5,$6)',[SASTI,date(day),'Sasti OC',day<=17?1:4,'pending','2026-11-25T06:00:00.000Z']);
 }
 const roster={ensure:async()=>{}};
 const salary=createSalary({pool,roster,now:()=>NOW,hrDetails:async()=>({people:[]}),approvers:async()=>APPROVERS,finance:async()=>[],readIndex:async()=>({byNumber:new Map()})});
 const tracker=createSalaryTracker({pool:{query:(sql,params)=>{asked.push(sql);return db.query(sql,params);}},approvers:async()=>APPROVERS,finance:async()=>[],loginNames:async()=>new Map(),
  masterPeek:(people,site)=>salary.masterPeek(people,site),now:()=>NOW,env:{}});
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

test('Sr 1 shows for every site the words Sr 2 · Step 1 shows, to every login that sees the site in Sr 1',async()=>{
 const {pool,roster,salary,tracker}=await seeded();
 // The attendance approval's own answer is a stand-in here; "Waiting with" is not worked out from it.
 const approval={overview:async()=>({from:'2026-11-01',until:'2026-11-20',days:[],noBatch:[]}),loginNames:async()=>new Map()};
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
