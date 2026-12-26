// OT & Multiple Duties › Duties at another site (MIS, 26 Dec 2026, "Point 01 - Other Site OT Details in MIS").
// The rule (shared/other-site-duties.mjs), the worker job, and the route read with the database's site wall ON, as a
// one-site login: without reading as the server such a login gets only its own site's cards and the list is empty.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {otherSiteDuties,otherSiteDutySites,OTHER_SITE_ALLOWED,OTHER_SITE_PEOPLE_FIELDS} from '../shared/other-site-duties.mjs';
import {cleanDeputations} from '../shared/hr-deputations.mjs';
import {siteAllowed} from '../shared/log-book-access.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';

const WEST='Dudhichua OC',EAST='Dudhichua East OC',JAYANT='Jayant OC';
const line=(id,name,site,date,shift,extra={})=>({id:id+'|'+site+'|'+date+'|'+shift,date,shift,site,siteKey:site==='Dudhichua OC'?'dudhichua ob':site==='Dudhichua East OC'?'dudhichua east ob':'jayant ob',
 employeeKey:'k'+id,employeeId:'CMLL'+id,caliberCode:'CMLL'+id,employeeName:name,category:'DRIVER',logBooks:['VLB'],logBook:'VLB',doors:'V-'+id,books:'VLB/'+id,trips:6,hours:7.5,...extra});
const person=(id,site,extra={})=>({caliberId:'CMLL'+id,employeeId:'CMLL'+id,site,...extra});
const people=[person(101,WEST),person(102,WEST),person(103,EAST),person(104,WEST,{siteMoves:[{from:EAST,to:WEST,fromDate:'2026-12-10'}]}),person(105,WEST),person(105,JAYANT)];
const lines=[
 line(101,'ASHOK KUMAR',WEST,'2026-12-08','S1',{trips:9,hours:8}),line(101,'ASHOK KUMAR',EAST,'2026-12-08','S2'),
 line(102,'BABLU SINGH',EAST,'2026-12-08','S1',{trips:null,hours:null,logBooks:['ELB'],logBook:'ELB'}),line(102,'BABLU SINGH',EAST,'2026-12-09','S1'),
 line(103,'CHANDAN YADAV',EAST,'2026-12-08','S1'),
 line(104,'DINESH PAL',EAST,'2026-12-08','S1'),line(104,'DINESH PAL',EAST,'2026-12-11','S1'),
 line(105,'ESHWAR RAO',EAST,'2026-12-08','S1'),
 line(999,'NOT IN MASTER',EAST,'2026-12-08','S1'),
 line(12893,'DCH WEST',EAST,'2026-12-08','S1')];
const dayWorks=[{employee_number:'102',employee_ref:'CMLL102',work_site:EAST,work_date:'2026-12-08',approved_by:['PM West']}];
const deputations=cleanDeputations([{number:'101',employeeCode:'CMLL101',name:'ASHOK KUMAR',homeSite:WEST,workSite:EAST,from:'2026-12-01',to:'2026-12-15'}]);

test('every duty on a card of a site other than the own site, with shift, trips, hours and Allowed by',()=>{
 const {duties,sites,counts}=otherSiteDuties({lines,people,dayWorks,deputations});
 assert.deepEqual(duties.map(d=>[d.date,d.employeeId,d.ownSite,d.workSite,d.shiftName,d.logBook,d.trips,d.hours,d.allowedBy]),[
  ['2026-12-08','CMLL101',WEST,EAST,'Shift B','VLB',6,7.5,'HR Pulse entry 01-12-2026 to 15-12-2026'],
  ['2026-12-08','CMLL102',WEST,EAST,'Shift A','ELB',null,null,OTHER_SITE_ALLOWED.day],
  ['2026-12-09','CMLL102',WEST,EAST,'Shift A','VLB',6,7.5,OTHER_SITE_ALLOWED.none],
  ['2026-12-11','CMLL104',WEST,EAST,'Shift A','VLB',6,7.5,OTHER_SITE_ALLOWED.none]]);
 // CHANDAN is an East man at East; DINESH was an East man on 8 Dec (moved to West from 10 Dec), so only his 11 Dec duty.
 assert.deepEqual(counts,{duties:4,people:3,unknown:1,undecided:1},'999 is in no Employee Master line; 105 is held at two sites; the shared ID is not a person');
 // The second shift of the day, with the duty at the own site named beside it.
 const ashok=duties[0];
 assert.equal(ashok.second,true);assert.equal(ashok.otherDuties,'Shift A at Dudhichua OC · 9 trips · 8 h');
 assert.equal(ashok.counted,'Counted at Dudhichua OC (HR Pulse entry) · second shift of the day: OT there');
 assert.equal(duties[1].counted,'Counted at Dudhichua OC (one-date OTP)');assert.equal(duties[1].approvedBy,'PM West');
 assert.equal(duties[2].counted,'No entry: counted at Dudhichua East OC, not at Dudhichua OC');assert.equal(duties[2].second,false);
 assert.deepEqual(sites,[{id:'own-dudhichua ob',key:'dudhichua ob',site:WEST,people:3,duties:4,withEntry:2,noEntry:2,second:1,workedAt:'Dudhichua East OC 4'}]);
});

test('a login gets the duties of its own people and of people who came to it; card numbers and vehicle only of its own site',()=>{
 const as=sites=>otherSiteDuties({lines,people,dayWorks,deputations,allowed:site=>siteAllowed({sites},site)});
 const west=as(['dudhichua ob']);
 assert.equal(west.duties.length,4,'West sees its four duties at East');
 assert.ok(west.duties.every(d=>d.doors===''&&d.books===''),'never the vehicle or the card number of a site the login does not have');
 assert.ok(west.duties.every(d=>d.shift&&d.logBook),'the shift and the kind of log book always');
 assert.deepEqual([west.duties[0].trips,west.duties[0].hours],[6,7.5],'trips and hours are what was asked for');
 const east=as(['dudhichua east ob']);
 assert.equal(east.duties.length,4,'East sees the West people who worked on its cards');
 assert.deepEqual([east.duties[0].doors,east.duties[0].books],['V-101','VLB/101'],'its own cards are its own');
 assert.deepEqual(east.sites,[],'no own-site line: none of them is an East person');
 const jayant=as(['jayant ob']);
 assert.deepEqual([jayant.duties.length,jayant.sites.length],[0,0],'a login of neither site gets nothing');
 // Two own sites: a line each and All sites.
 const two=otherSiteDuties({lines:[...lines,line(103,'CHANDAN YADAV',WEST,'2026-12-09','S3')],people,dayWorks,deputations});
 assert.deepEqual(two.sites.map(s=>[s.site,s.duties,s.people]),[[WEST,4,3],[EAST,1,1],['All sites',5,4]]);
 assert.equal(otherSiteDutySites(two.duties,site=>siteAllowed({sites:['dudhichua east ob']},site)).length,1);
});

test('the worker job joins the dates for every site and hands back only the other-site duties, cut to the login',async()=>{
 const {otherSiteDutiesJson}=await import('../server/rules/manpower-week.mjs');
 const {REPORT_BUILDS}=await import('../server/services/report-builds.mjs');
 assert.equal(REPORT_BUILDS['manpower-other-site'],otherSiteDutiesJson);
 const piece=date=>JSON.stringify({otDuties:lines.filter(l=>l.date===date),ot:[],otSites:[],attendanceSites:[],attendanceShifts:[],attendanceEquipment:[],exceptions:[],hrChanges:[],options:{sites:[],shifts:[],assets:[],employees:[],batches:[]},notes:[]});
 const days=['2026-12-08','2026-12-09'].map(date=>({date,json:piece(date)}));
 const answer=JSON.parse(otherSiteDutiesJson({days,filters:{from:'2026-12-08',to:'2026-12-09'},peopleJson:JSON.stringify(people),dayWorks,deputations,sites:['dudhichua ob'],generatedAt:'2026-12-26T00:00:00.000Z'}));
 assert.deepEqual(Object.keys(answer),['from','to','duties','sites','counts','generatedAt']);
 assert.equal(answer.duties.length,3);assert.ok(answer.duties.every(d=>d.ownSite===WEST&&d.doors===''));
 assert.ok(!JSON.stringify(answer).includes('CHANDAN'),'nothing else of the other site leaves the worker');
});

// The route, with the site wall of the live database on (server/services/row-security.mjs).
async function walled(t){
 const {rowSecurityPool,rowSecurityContext,initializeRowSecurity}=await import('../server/services/row-security.mjs');
 const {SHIFT_ATTENDANCE_SCHEMA}=await import('../server/routes/shift-attendance.mjs');
 const {VLB_TRIP_HANDOVER_SCHEMA}=await import('../server/rules/vlb-trip-handover-schema.mjs');
 const pg=new PGlite();t.after(()=>pg.close());
 await pg.exec(`CREATE ROLE mis_app NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  GRANT CREATE,USAGE ON SCHEMA public TO mis_app;GRANT CREATE ON DATABASE postgres TO mis_app;SET ROLE mis_app;
  CREATE TABLE master_records(id BIGINT PRIMARY KEY,master_name TEXT,record_data JSONB);
  CREATE TABLE mis_log_books(id BIGINT PRIMARY KEY,book_no TEXT,book_type TEXT,book_date DATE,site TEXT,asset_id BIGINT,data JSONB,deleted_at TIMESTAMPTZ,revision INTEGER NOT NULL DEFAULT 1,created_at TIMESTAMPTZ DEFAULT NOW());
  CREATE TABLE mis_vlb_batches(id UUID PRIMARY KEY,name TEXT,site TEXT,book_date DATE,closed_at TIMESTAMPTZ,archived_at TIMESTAMPTZ,deleted_at TIMESTAMPTZ,shift TEXT,stage TEXT,closure_revision INTEGER NOT NULL DEFAULT 0,created_at TIMESTAMPTZ DEFAULT NOW());
  CREATE TABLE mis_vlb_batch_entries(batch_id UUID,logbook_id BIGINT);CREATE TABLE mis_elb_batch_entries(batch_id UUID,logbook_id BIGINT);CREATE TABLE mis_dlb_batch_entries(batch_id UUID,logbook_id BIGINT,snapshot JSONB);`+SHIFT_ATTENDANCE_SCHEMA+VLB_TRIP_HANDOVER_SCHEMA);
 const native={query:(...args)=>pg.query(...args),connect:async()=>({query:(...args)=>pg.query(...args),release(){}})};
 await initializeRowSecurity(native,{enabled:true});
 const pool=rowSecurityPool(native,{enabled:true,resolveScope:async req=>req.logBookScope});
 const masters=[[1,'Equipment master',{door:'V1',site:WEST,category:'Vehicle',group:'Tipper',make:'Volvo',model:'FMX'}],[2,'Equipment master',{door:'V2',site:EAST,category:'Vehicle',group:'Tipper',make:'Volvo',model:'FMX'}],
  [21,'Employee master',{caliberId:'501',caliberCode:'CMLL501',name:'RAM WEST',site:WEST}],[22,'Employee master',{caliberId:'502',caliberCode:'CMLL502',name:'SHYAM EAST',site:EAST}],
  ...[WEST,EAST].flatMap((site,i)=>[[31+i*2,'Shift Master',{site,shiftCode:'A',startTime:'05:00',endTime:'13:00'}],[32+i*2,'Shift Master',{site,shiftCode:'B',startTime:'13:00',endTime:'21:00'}]])];
 for(const [id,name,data] of masters)await pg.query('INSERT INTO master_records VALUES($1,$2,$3)',[id,name,JSON.stringify(data)]);
 const card=(id,site,shift,asset,employee,caliber)=>pg.query("INSERT INTO mis_log_books(id,book_no,book_type,book_date,site,asset_id,data) VALUES($1,$2,'vehicle','2026-12-10',$3,$4,$5)",[id,'CARD-'+id,site,asset,
  JSON.stringify({bookDate:'2026-12-10',location:site,door:'V'+asset,assetId:asset,employeeId:employee,caliberId:caliber,shiftId:(site===WEST?30:32)+shift,bookShiftCode:'S'+shift,shiftName:'Shift '+(shift===1?'A':'B'),masterShiftStart:shift===1?'05:00':'13:00',
   openingHmr:100,closingHmr:107,openingKmr:100,closingKmr:140,trips:[{equipmentName:'E1',tripCount:5}],timeMode:'without'})]);
 await card(1,WEST,1,1,21,'501');await card(2,EAST,2,2,21,'501');await card(3,EAST,1,2,22,'502');
 const {registerManpowerReports}=await import('../server/routes/manpower-report-api.mjs');
 const {createTextCache}=await import('../server/services/attendance-answer-cache.mjs');
 const {REPORT_BUILDS}=await import('../server/services/report-builds.mjs');
 const handlers={},app={get(path,...steps){handlers[path]=steps.at(-1);},post(path,...steps){handlers['POST '+path]=steps.at(-1);}};
 let entries=[];
 registerManpowerReports(app,{pool,protect:[],ensureBooks:async()=>{},answerCache:createTextCache(),otDays:createTextCache(),keep:false,readPunches:async()=>[],
  buildInWorker:async(task,input)=>REPORT_BUILDS[task](input),otherSiteDeputations:async()=>entries});
 // One HTTP request of a login whose sites are `sites` (null: every site), as rowSecurityContext runs it on the server.
 const ask=(sites,path,query)=>new Promise((resolve,reject)=>{
  const req={query,logBookScope:{sites},securitySession:{login:'site-mis'}};
  const res={code:200,set(){return res;},type(){return res;},status(code){res.code=code;return res;},json(body){resolve({status:res.code,body});},send(text){resolve({status:res.code,body:JSON.parse(text)});}};
  rowSecurityContext(req,null,()=>Promise.resolve(handlers[path](req,res,reject)).catch(reject));
 });
 return {ask,pg,setEntries:list=>{entries=list;}};
}

test('wall on: a login of West alone is given the West driver\'s Shift B at East; its own OT read still holds West only',async t=>{
 const {ask,pg,setEntries}=await walled(t);
 const dates={from:'2026-12-10',to:'2026-12-10'};
 // The wall is really on: the OT report itself, read as the West login, holds no East duty.
 const own=await ask(['dudhichua ob'],'/api/reports/manpower',{...dates,view:'ot'});
 assert.equal(own.status,200,JSON.stringify(own.body));
 assert.deepEqual(own.body.otDuties.map(d=>d.site),[WEST],'the existing report is unchanged: West cards only');
 const west=await ask(['dudhichua ob'],'/api/reports/manpower/other-site-duties',dates);
 assert.equal(west.status,200,JSON.stringify(west.body));
 assert.deepEqual(west.body.duties.map(d=>[d.employeeName,d.ownSite,d.workSite,d.shiftName,d.logBook,d.trips,d.allowedBy,d.second,d.doors,d.books]),
  [['RAM WEST',WEST,EAST,'Shift B','VLB',5,'No entry',true,'','']]);
 assert.match(west.body.duties[0].otherDuties,/^Shift A at Dudhichua OC · 5 trips/);
 assert.deepEqual(west.body.sites.map(s=>[s.site,s.people,s.duties,s.noEntry,s.second]),[[WEST,1,1,1,1]]);
 assert.ok(!JSON.stringify(west.body).includes('SHYAM'),'East\'s own driver is not sent to a West login');
 // The site worked at sees the same duty, with its own card and vehicle.
 const east=await ask(['dudhichua east ob'],'/api/reports/manpower/other-site-duties',dates);
 assert.deepEqual(east.body.duties.map(d=>[d.employeeName,d.doors,d.books]),[['RAM WEST','V2','CARD-2']]);
 // A login of another site: nothing. Every site: the duty.
 assert.deepEqual((await ask(['jayant ob'],'/api/reports/manpower/other-site-duties',dates)).body.duties,[]);
 assert.equal((await ask(null,'/api/reports/manpower/other-site-duties',dates)).body.duties.length,1);
 // The one-date OTP register (made by the first OTP; absent until now) and HR Pulse's entry name what allowed the duty.
 await pg.exec(`CREATE TABLE mis_employee_day_works(id BIGSERIAL PRIMARY KEY,employee_number TEXT,employee_ref TEXT,employee_name TEXT,designation TEXT,home_site TEXT,work_site TEXT,work_date DATE,requested_by TEXT,requested_name TEXT,approved_by JSONB,approved_at TIMESTAMPTZ,card JSONB);
  INSERT INTO mis_employee_day_works(employee_number,employee_ref,home_site,work_site,work_date,approved_by) VALUES('501','CMLL501','Dudhichua OC','Dudhichua East OC','2026-12-10','["PM West"]')`);
 const otp=await ask(['dudhichua ob'],'/api/reports/manpower/other-site-duties',{...dates,fresh:'1'});
 assert.deepEqual([otp.body.duties[0].allowedBy,otp.body.duties[0].approvedBy,otp.body.duties[0].counted],[OTHER_SITE_ALLOWED.day,'PM West','Counted at Dudhichua OC (one-date OTP) · second shift of the day: OT there']);
 await pg.exec('DELETE FROM mis_employee_day_works');
 setEntries(cleanDeputations([{number:'501',homeSite:WEST,workSite:EAST,from:'2026-12-01',to:'2026-12-31'}]));
 const hr=await ask(['dudhichua ob'],'/api/reports/manpower/other-site-duties',{...dates,fresh:'1'});
 assert.equal(hr.body.duties[0].allowedBy,'HR Pulse entry 01-12-2026 to 31-12-2026');
 // Dates are the report's own limits.
 assert.equal((await ask(['dudhichua ob'],'/api/reports/manpower/other-site-duties',{from:'2026-11-01',to:'2026-12-10'})).status,400);
});

test('the read runs as the server, only reads, and is open to a login with the Reports page, as the OT report is',()=>{
 const route=readFileSync(new URL('../server/routes/manpower-report-api.mjs',import.meta.url),'utf8');
 const handler=route.slice(route.indexOf("app.get('/api/reports/manpower/other-site-duties'"),route.indexOf('// OT counts per driver for the month'));
 assert.match(handler,/asServer\(\(\)=>readOtWeeks\(every,filters/,'read outside the caller\'s login');
 assert.match(route,/asServer=withoutRowSecurityRequest/);
 assert.doesNotMatch(handler,/INSERT|UPDATE|DELETE/);
 assert.deepEqual([...OTHER_SITE_PEOPLE_FIELDS],['caliberId','employeeId','caliberCode','trialId','site','location','currentLocation','siteMoves'],'no pay, bank or personal field is read of a person');
 // The MIS login list: the same gate as the OT report itself (the Reports page), a read only.
 const session=pages=>({permissions:{separateMisCredentials:true,misDesktopAccess:pages}}),path='/api/reports/manpower/other-site-duties';
 assert.equal(misRequestAllowed(session(['Reports']),{path,method:'GET',query:{}}),true);
 assert.equal(misRequestAllowed(session(['Vehicle Log Book']),{path,method:'GET',query:{}}),false);
});

test('the screen draws the list under the OT steps, in its own sections, and reads it apart from the report',()=>{
 const screen=readFileSync(new URL('../src/other-site-duties.jsx',import.meta.url),'utf8'),page=readFileSync(new URL('../src/manpower-reports.jsx',import.meta.url),'utf8');
 assert.match(page,/<OtherSiteDuties session=\{session\} filters=\{filters\} refresh=\{refresh\} ReportSection=\{ReportSection\}\/>/);
 assert.match(screen,/\/api\/reports\/manpower\/other-site-duties\?/);
 assert.doesNotMatch(screen,/title=\{?['"`]Step \d/,'not a Step N title: the OT steps above keep their own numbers and Back buttons');
 for(const heading of ['Shift','Trips','Hours','Allowed by','Own site','Worked at','Other duties of the day'])assert.ok(screen.includes("'"+heading+"'"),heading);
});
