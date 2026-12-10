import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transformWithOxc} from 'vite';
import {otherSiteDutyDays,otherSiteSummary,otherSitePeople,siteCounts,dmy,OTHER_SITE_HOW} from '../shared/other-site-drivers.mjs';
import {cleanDeputations} from '../shared/hr-deputations.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';
import {siteAllowed} from '../shared/log-book-access.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';
import {registerOtherSiteDrivers,OTHER_SITE_DAY_WORKS_SQL} from '../server/routes/other-site-drivers.mjs';
import {formatDisplayDateTime} from '../shared/date-time-format.mjs';

// Dashboard Sr 9 · Drivers from Other Sites (owner, 10 Dec 2026): "Dudhichua East took 5 drivers from Dudhichua West. So
// it should show in Dudhichua East 5 driver names ... these 5 have come from which site".
// The app's name for Dudhichua West is Dudhichua OC.
const EAST='Dudhichua East OC',WEST='Dudhichua OC',JAYANT='Jayant OC',SASTI='Sasti OC';
const key=canonicalSiteName;
let serial=0;
const otp=(number,name,home,work,date,more={})=>({id:++serial,employee_number:String(number),employee_ref:'CMLL'+number,employee_name:name,designation:'Volvo Driver',home_site:home,work_site:work,work_date:date,
 requested_by:'east.scan',requested_name:'East Scan Operator',approved_by:['PM West'],approved_at:'2026-12-09T04:30:00Z',card:{door:'V-'+number,cardNo:'77'+number,book:'vehicle'},...more});
// The owner's example: five drivers of Dudhichua West at Dudhichua East, one of them on two dates; one Jayant driver at
// Sasti; one East driver at Jayant.
const register=[
 otp(101,'ASHOK KUMAR',WEST,EAST,'2026-12-08'),otp(101,'ASHOK KUMAR',WEST,EAST,'2026-12-09'),
 otp(102,'BABLU SINGH',WEST,EAST,'2026-12-08'),otp(103,'CHANDAN YADAV',WEST,EAST,'2026-12-08'),
 otp(104,'DINESH PAL',WEST,EAST,'2026-12-09'),otp(105,'ESHWAR RAO',WEST,EAST,'2026-12-09'),
 otp(201,'FAIZ KHAN',JAYANT,SASTI,'2026-12-09'),
 otp(301,'GOPAL DAS',EAST,JAYANT,'2026-12-08')];
const range={from:'2026-12-01',to:'2026-12-09'};
const everything=()=>true;

test('the owner\'s example: Dudhichua East took 5 drivers from Dudhichua West, and the names say where each came from',()=>{
 const days=otherSiteDutyDays({dayWorks:register,...range});
 assert.equal(days.length,8,'one duty day per person, site and date');
 const {rows,total}=otherSiteSummary(days);
 const east=rows.find(row=>row.site===EAST);
 assert.equal(rows[0],east,'the site that took the most people is on top');
 assert.equal(east.came,5);assert.equal(east.cameDays,6,'ASHOK KUMAR worked two dates: one person, two duty days');
 assert.equal(siteCounts(east.cameFrom),'Dudhichua OC 5');
 assert.equal(east.went,1);assert.equal(siteCounts(east.wentTo),'Jayant OC 1');
 const west=rows.find(row=>row.site===WEST);
 assert.deepEqual([west.came,west.went,siteCounts(west.wentTo)],[0,5,'Dudhichua East OC 5']);
 assert.deepEqual([total.site,total.came,total.cameDays,total.went],['All sites',7,8,7],'every person who came to a site went from another');
 const people=otherSitePeople(days,key(EAST));
 assert.deepEqual(people.filter(p=>p.direction==='came').map(p=>[p.employeeId,p.name,p.otherSite,p.count,p.dates]),[
  ['CMLL101','ASHOK KUMAR','Dudhichua OC',2,'08-12-2026, 09-12-2026'],['CMLL102','BABLU SINGH','Dudhichua OC',1,'08-12-2026'],['CMLL103','CHANDAN YADAV','Dudhichua OC',1,'08-12-2026'],
  ['CMLL104','DINESH PAL','Dudhichua OC',1,'09-12-2026'],['CMLL105','ESHWAR RAO','Dudhichua OC',1,'09-12-2026']]);
 assert.deepEqual(people.filter(p=>p.direction==='went').map(p=>[p.name,p.otherSite]),[['GOPAL DAS','Jayant OC']],'the site\'s own people who went elsewhere follow the people who came');
 assert.equal(people[0].how,OTHER_SITE_HOW.day);assert.equal(people[0].approvedBy,'PM West');
 assert.deepEqual([people[0].days[0].door,people[0].days[0].cardNo,people[0].days[0].askedBy],['V-101','77101','East Scan Operator']);
});

test('only the dates asked are counted; a line with one site, no site or no number is not a line',()=>{
 const days=otherSiteDutyDays({dayWorks:[...register,otp(401,'OLD ENTRY',WEST,EAST,'2026-11-30'),otp(402,'SAME SITE',EAST,'Dudhichua OB East','2026-12-08'),otp(403,'NO HOME','',EAST,'2026-12-08'),
  {...otp(404,'NO NUMBER',WEST,EAST,'2026-12-08'),employee_number:'',employee_ref:''}],from:'2026-12-09',to:'2026-12-09'});
 assert.deepEqual(days.map(d=>d.name).sort(),['ASHOK KUMAR','DINESH PAL','ESHWAR RAO','FAIZ KHAN']);
 assert.deepEqual(otherSiteDutyDays({dayWorks:register,from:'2026-12-09',to:'2026-12-01'}),[],'From after To gives nothing');
});

test('HR Pulse\'s "Working at another site" entry counts each of its dates inside the dates asked; a date the OTP also holds is counted once',()=>{
 const deputations=cleanDeputations([{number:'CMLL501',employeeCode:'CMLL501',name:'HARI OM',homeSite:JAYANT,workSite:SASTI,from:'2026-11-28',to:'2026-12-03'},
  {number:'CMLL101',employeeCode:'CMLL101',name:'ASHOK KUMAR',homeSite:WEST,workSite:EAST,from:'2026-12-09',to:'2026-12-10'}]);
 const days=otherSiteDutyDays({dayWorks:register,deputations,...range});
 const hari=days.filter(d=>d.name==='HARI OM');
 assert.deepEqual(hari.map(d=>d.date),['2026-12-01','2026-12-02','2026-12-03'],'28 to 30 Nov are before the dates asked');
 assert.equal(hari[0].how,'hr');assert.equal(hari[0].entry,'28-11-2026 to 03-12-2026');
 const ashok=days.filter(d=>d.name==='ASHOK KUMAR');
 assert.deepEqual(ashok.map(d=>[d.date,d.how]),[['2026-12-08','day'],['2026-12-09','day']],'9 Dec is held by both and stays the OTP\'s; 10 Dec is after the dates asked');
 const sasti=otherSiteSummary(days).rows.find(row=>row.site===SASTI);
 assert.deepEqual([sasti.came,sasti.cameDays,siteCounts(sasti.cameFrom)],[2,4,'Jayant OC 2']);
 assert.equal(otherSitePeople(days,key(SASTI)).find(p=>p.name==='HARI OM').how,OTHER_SITE_HOW.hr);
});

test('the site wall: a login of one site sees the people who came to it and its own people who went away, and no other site\'s line',()=>{
 const scope={sites:[key(EAST)]},allowed=site=>siteAllowed(scope,site);
 const days=otherSiteDutyDays({dayWorks:register,...range,allowed});
 assert.ok(days.every(d=>d.workSite===EAST||d.homeSite===EAST));assert.ok(!days.some(d=>d.name==='FAIZ KHAN'),'Jayant to Sasti is not this login\'s');
 const {rows,total}=otherSiteSummary(days,allowed);
 assert.deepEqual(rows.map(row=>[row.site,row.came,row.went]),[[EAST,5,1]],'only its own site has a line');
 assert.deepEqual([total.came,total.went],[5,1]);
 assert.deepEqual(otherSiteDutyDays({dayWorks:register,...range,allowed:site=>siteAllowed({sites:[key('Majri OC')]},site)}),[],'a site with no such person sees nothing');
});

// The address as the server answers it: a stand-in app that keeps the handler, and a pool that answers the one reading.
function server({rows=register,fail=null,deputations=()=>[],scope={sites:null}}={}){
 const routes={},asked=[];
 const app={get:(path,...handlers)=>{routes[path]=handlers;}};
 const pool={query:async(sql,params)=>{asked.push({sql,params});if(fail)throw fail;return {rows:rows.filter(r=>r.work_date>=params[0]&&r.work_date<=params[1])};}};
 registerOtherSiteDrivers(app,{pool,protect:[(req,res,next)=>{req.logBookScope=scope;next();}],deputations});
 const call=async query=>{
  const req={query},res={statusCode:200,headers:{},set(name,value){this.headers[name]=value;return this;},status(code){this.statusCode=code;return this;},json(body){this.body=body;return this;}};
  let thrown=null;
  const handlers=routes['/api/dashboard/other-site-drivers'];
  for(let i=0,go=true;go&&i<handlers.length;i++){go=false;await handlers[i](req,res,error=>{if(error)thrown=error;else go=true;});}
  return {res,thrown};
 };
 return {call,asked};
}

test('the dashboard address answers the sites, the total and the duty days of the dates asked',async()=>{
 const {call,asked}=server();
 const {res}=await call({from:'2026-12-01',to:'2026-12-09'});
 assert.equal(res.statusCode,200);assert.equal(res.headers['Cache-Control'],'no-store');
 assert.deepEqual(asked,[{sql:OTHER_SITE_DAY_WORKS_SQL,params:['2026-12-01','2026-12-09']}],'one reading, by the dates');
 assert.match(OTHER_SITE_DAY_WORKS_SQL,/FROM mis_employee_day_works WHERE work_date BETWEEN \$1 AND \$2/);
 assert.deepEqual([res.body.from,res.body.to,res.body.days.length,res.body.total.came],['2026-12-01','2026-12-09',8,7]);
 assert.equal(res.body.rows[0].site,EAST);assert.equal(res.body.rows[0].came,5);
});
test('a site login is answered for its own site only; before the first one-date OTP there is nothing, not a fault',async()=>{
 const east=await server({scope:{sites:[key(EAST)]}}).call({from:'2026-12-01',to:'2026-12-09'});
 assert.deepEqual(east.res.body.rows.map(row=>row.site),[EAST]);assert.ok(!JSON.stringify(east.res.body).includes('FAIZ KHAN'));
 const none=await server({fail:Object.assign(Error('relation "mis_employee_day_works" does not exist'),{code:'42P01'})}).call({from:'2026-12-01',to:'2026-12-09'});
 assert.equal(none.res.statusCode,200);assert.deepEqual([none.res.body.rows,none.res.body.days],[[],[]]);
 const broken=await server({fail:Object.assign(Error('connection lost'),{code:'08006'})}).call({from:'2026-12-01',to:'2026-12-09'});
 assert.equal(broken.thrown?.message,'connection lost','any other fault is not swallowed');
 const wrong=await server().call({from:'2026-12-09',to:'2026-12-01'});
 assert.equal(wrong.res.statusCode,400);
});
test('HR Pulse\'s entries held by the server are read with the register',async()=>{
 const deputations=()=>cleanDeputations([{number:'CMLL501',employeeCode:'CMLL501',name:'HARI OM',homeSite:JAYANT,workSite:SASTI,from:'2026-12-02',to:'2026-12-03'}]);
 const {res}=await server({rows:[],deputations}).call({from:'2026-12-01',to:'2026-12-09'});
 assert.deepEqual(res.body.rows.map(row=>[row.site,row.came,row.went]),[[SASTI,1,0],[JAYANT,0,1]]);
});

// New addresses fail closed for MIS logins (shared/mis-application-access.mjs). This one is the Dashboard's.
test('a login with the Dashboard page may read it; a login without the Dashboard may not',()=>{
 const login=pages=>({permissions:{separateMisCredentials:true,misDesktopAccess:pages,misMobileAccess:[]}});
 const request={path:'/api/dashboard/other-site-drivers',method:'GET'};
 assert.equal(misRequestAllowed(login(['Dashboard']),request),true);
 assert.equal(misRequestAllowed(login(['Vehicle Log Book','Trip Card Bulk Scan']),request),false);
});

// The screen, drawn once with its states set by hand, in the order of its useState calls: data, error, loading, refresh,
// site pressed, person line pressed.
const source=readFileSync(new URL('../src/other-site-drivers.jsx',import.meta.url),'utf8');
async function screen({data,error='',loading=false,site='',person=''}){
 const code=(await transformWithOxc(source.replace(/^import .*;\r?\n/gm,'').replaceAll('export default function','function').replaceAll('export function','function').replaceAll('export const','const'),'other-site-drivers.jsx',{jsx:{runtime:'classic'}})).code;
 const states=[data,error,loading,0,site,person];let cursor=0;
 const sections=[];
 const cell=(row,column)=>React.createElement('td',{key:column.key},column.render?.(row)??String(column.value(row)));
 const line=props=>row=>React.createElement('tr',{key:props.rowKey(row),className:props.rowClassName?.(row)||undefined},props.columns.map(column=>cell(row,column)));
 const ReportSection=props=>{
  sections.push(props);
  const table=React.createElement('table',null,React.createElement('tbody',null,props.rows.map(line(props))));
  return React.createElement('section',{'data-title':props.title},table,props.rows.length?null:React.createElement('p',null,props.emptyMessage));
 };
 const environment={React,useEffect:()=>{},useState:()=>[states[cursor++],()=>{}],otherSitePeople,siteCounts,dmy,OTHER_SITE_HOW,formatDisplayDateTime};
 const api=new Function(...Object.keys(environment),code+';return {OtherSiteDrivers,siteColumns,peopleColumns,dayColumns,REPORT_NAME}')(...Object.values(environment));
 const html=renderToStaticMarkup(api.OtherSiteDrivers({session:{token:'t'},ReportSection,initialFrom:range.from,initialTo:range.to}));
 assert.equal(cursor,states.length,'every state of the screen was set by the test');
 return {html,sections,api,plain:html.replace(/<[^>]+>/g,' ').replace(/&#x27;/g,"'").replace(/\s+/g,' ')};
}
const answer=(()=>{const days=otherSiteDutyDays({dayWorks:register,...range});return {...range,...otherSiteSummary(days),days};})();

test('Step 1 is one line per site with the All sites line; nothing else is open until a site is pressed',async()=>{
 const view=await screen({data:answer});
 assert.deepEqual(view.sections.map(s=>s.title),['Step 1 · Drivers from Other Sites · All sites · 01-12-2026 to 09-12-2026']);
 assert.deepEqual(view.api.siteColumns.map(c=>c.label),['Site','Drivers taken from other sites','Their duty days here','Came from (site and people)','Own drivers given to other sites','Went to (site and people)']);
 const step=view.sections[0];
 assert.deepEqual(step.rows.map(row=>row.site),[EAST,JAYANT,SASTI,WEST,'All sites']);
 assert.ok(step.isTotalRow(step.rows.at(-1)));
 assert.match(view.plain,/Dudhichua East OC 5 6 Dudhichua OC 5 1 Jayant OC 1/);
 assert.match(view.plain,/Working here on this date only \(OTP\)[\s\S]*Working at another site[\s\S]*transferred permanently is not listed/);
});
test('pressing a site opens Step 2 under Step 1 with the names and the site each came from; pressing a name opens Step 3 with the dates',async()=>{
 let view=await screen({data:answer,site:key(EAST)});
 assert.deepEqual(view.sections.map(s=>s.title),['Step 1 · Drivers from Other Sites · All sites · 01-12-2026 to 09-12-2026','Step 2 · Drivers from Other Sites · Dudhichua East OC · 5 came from other sites · 1 went to other sites · 01-12-2026 to 09-12-2026']);
 assert.match(view.html,/<tr class=" report-row-picked">/,'the site pressed is marked in Step 1');
 assert.match(view.plain,/Came here CMLL101 ASHOK KUMAR Volvo Driver From Dudhichua OC 2 08-12-2026, 09-12-2026 This date only \(OTP\) PM West/);
 assert.match(view.plain,/Went from here CMLL301 GOPAL DAS Volvo Driver To Jayant OC 1 08-12-2026/);
 assert.equal(view.sections[1].rows.length,6,'five who came and one who went');
 const ashok=view.sections[1].rows[0];
 view=await screen({data:answer,site:key(EAST),person:ashok.id});
 assert.equal(view.sections.length,3);
 assert.equal(view.sections[2].title,'Step 3 · Drivers from Other Sites · ASHOK KUMAR (CMLL101) · from Dudhichua OC');
 assert.deepEqual(view.api.dayColumns.map(c=>c.label),['Date','Worked at','Own site','Vehicle / machine','Card no.','Allowed by','Asked by','OTP given by','OTP given on']);
 assert.deepEqual(view.sections[2].rows.map(row=>row.date),['2026-12-08','2026-12-09']);
 assert.match(view.plain,/08-12-2026 Dudhichua East OC Dudhichua OC V-101 77101 This date only \(OTP\) East Scan Operator PM West/);
});
test('while it reads, when it fails and when no one worked at another site',async()=>{
 assert.match((await screen({data:null,loading:true})).plain,/Reading Drivers from Other Sites…/);
 const failed=await screen({data:null,error:'Dashboard is not assigned to your login.'});
 assert.match(failed.html,/role="alert"[^>]*>Dashboard is not assigned to your login\./);assert.equal(failed.sections.length,0);
 const empty=await screen({data:{...range,rows:[],total:{site:'All sites',total:true,came:0,went:0},days:[]}});
 assert.match(empty.plain,/No driver or operator worked at another site in these dates\./);
});
