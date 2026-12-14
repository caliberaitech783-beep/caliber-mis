// HR Pulse › Dashboard › Payroll: the read-only connection HR Pulse's server uses for the Payroll Dashboard and the
// Salary Tracker (server/routes/payroll-dashboard-hr.mjs). The people below are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PAYROLL_DASHBOARD_HR_BASE,payrollReadRoute,payrollDashboardHrGuard,registerPayrollDashboardHr} from '../server/routes/payroll-dashboard-hr.mjs';
import {registerPayrollDashboard} from '../server/routes/payroll-dashboard.mjs';
import {registerSalaryTracker} from '../server/routes/salary-tracker.mjs';
import {SIGN_IN_ONCE} from '../server/routes/final-roster-hr.mjs';

const admin={login:'office.hr',name:'Office HR',role:'super',sessionId:'s1',permissions:{application:'MIS',adminLevel:'Super Admin'}};
async function ask({path='/api/payroll-dashboard/status',method='GET',headers={'x-hr-pulse-key':'k','x-hr-pulse-login':'Office.HR '},session=admin}={}){
 const asked=[],req={path,method,get:name=>headers[name]},out={status:200,body:null,passed:false,req,asked};
 const res={set(){},status(code){out.status=code;return res;},json(body){out.body=body;return res;}};
 await payrollDashboardHrGuard({sessionOf:async name=>{asked.push(name);return session;},key:()=>'k'})(req,res,error=>{if(error)throw error;out.passed=true;});
 return out;
}

test('only the reads of the Payroll Dashboard and the Salary Tracker are routes here',()=>{
 for(const path of ['/api/payroll-dashboard/status','/api/payroll-dashboard/site','/api/payroll-dashboard/day-people','/api/payroll-dashboard/exceptions/site','/api/payroll-dashboard/ot-difference/sites','/api/salary/tracker','/api/salary/tracker/site'])assert.equal(payrollReadRoute(path),true,path);
 for(const path of ['/api/payroll-dashboard','/api/salary','/api/salary/master','/api/salary/tracker/site/x','/api/payroll-dashboard/a/b/c','/api/final-roster','/api/payroll-dashboard/../salary','']) assert.equal(payrollReadRoute(path),false,path);
});

test('the key comes first, then the person: nobody is looked up for a wrong key',async()=>{
 const wrong=await ask({headers:{'x-hr-pulse-key':'no','x-hr-pulse-login':'office.hr'}});
 assert.deepEqual([wrong.status,wrong.passed,wrong.asked,wrong.req.audit],[401,false,[],false]);
 const other=await ask({path:'/api/salary/master'});
 assert.deepEqual([other.status,other.passed,other.asked],[404,false,[]]);
 const write=await ask({method:'POST'});
 assert.deepEqual([write.status,write.passed,write.asked],[404,false,[]]);
 const nobody=await ask({headers:{'x-hr-pulse-key':'k','x-hr-pulse-login':' '}});
 assert.deepEqual([nobody.status,nobody.passed],[403,false]);
 const away=await ask({session:null});
 assert.deepEqual([away.status,away.body,away.asked],[403,{error:SIGN_IN_ONCE},['office.hr']]);
});

test('a request that passes runs as the person\'s own Pulse-II sign-in',async()=>{
 for(const path of ['/api/payroll-dashboard/status','/api/salary/tracker/site']){
  const through=await ask({path});
  assert.deepEqual([through.passed,through.status,through.req.session.login,through.req.securitySession,through.req.auditSessionId,through.req.viaHrPulse],[true,200,'office.hr',admin,'s1',true],path);
 }
});

test('the two reports\' own routes are mounted under one address, behind the guard',async()=>{
 const mounted=[],routes=new Map(),router={get:(path,...handlers)=>routes.set(path,handlers)};
 const seen=[];
 registerPayrollDashboardHr({use:(...parts)=>mounted.push(parts)},{router,sessionOf:async()=>admin,key:()=>'k',register:(to,requireSession)=>{
  registerPayrollDashboard(to,{dashboard:{status:async input=>{seen.push(input);return {sites:[]};}},requireSession,isAdministrator:()=>true});
  registerSalaryTracker(to,{tracker:{overview:async input=>{seen.push(input);return {sites:[]};}},requireSession,isAdministrator:()=>true});
 }});
 assert.equal(mounted.length,1);
 assert.equal(mounted[0][0],PAYROLL_DASHBOARD_HR_BASE);
 assert.equal(mounted[0][2],router);
 assert.equal(mounted[0].length,4);
 for(const path of ['/api/payroll-dashboard/status','/api/payroll-dashboard/site','/api/payroll-dashboard/exceptions','/api/payroll-dashboard/ot-difference','/api/salary/tracker','/api/salary/tracker/site'])assert.ok(routes.has(path),path);
 for(const path of routes.keys())assert.equal(payrollReadRoute(path),true,path);
 const reply=()=>{const res={code:200,headers:{},set(key,value){res.headers[key]=value;return res;},status(code){res.code=code;return res;},json(body){res.body=body;return res;}};return res;};
 const [pass,status]=routes.get('/api/payroll-dashboard/status'),first=reply();
 let went=false;pass({}, {}, ()=>{went=true;});
 assert.equal(went,true);
 await status({query:{month:'2026-11'},session:admin},first);
 assert.deepEqual([first.body,seen[0]],[{sites:[]},{month:'2026-11',user:{login:'office.hr',name:'Office HR',administrator:true}}]);
 const last=reply();mounted[0][3]({},last);
 assert.equal(last.code,404);
});

test('the server gives this address the dashboard and the tracker it already runs',()=>{
 const server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 assert.match(server,/const payrollDashboard=registerPayrollDashboard\(app,/);
 assert.match(server,/registerPayrollDashboardHr\(app,\{router:express\.Router\(\),sessionOf:misSessionOfHrLogin,register:\(router,requireSession\)=>\{\s*registerPayrollDashboard\(router,\{dashboard:payrollDashboard,requireSession\}\);\s*registerSalaryTracker\(router,\{tracker:salaryTracker,requireSession\}\);/);
 // The connection's own file reads no table and writes nothing.
 const own=readFileSync(new URL('../server/routes/payroll-dashboard-hr.mjs',import.meta.url),'utf8');
 for(const banned of ['pool','SELECT ','INSERT ','UPDATE ','DELETE ','.post(','.put(','.delete('])assert.ok(!own.includes(banned),banned);
});
