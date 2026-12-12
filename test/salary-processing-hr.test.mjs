// HR Pulse's own Salary Processing and Other Income & Deductions pages: key first, then the person's own Pulse-II sign-in,
// its MIS menus, and only the salary routes.
import test from 'node:test';
import assert from 'node:assert/strict';
import {registerSalaryProcessingHr,salaryProcessingHrGuard,salaryRoute,SALARY_HR_BASE} from '../server/routes/salary-processing-hr.mjs';
import {SIGN_IN_ONCE} from '../server/routes/final-roster-hr.mjs';
import {auditPayrollPath} from '../server/rules/audit-trail.mjs';

const person=(pages=['Salary processing'])=>({login:'office.hr',name:'Office HR',sessionId:'s1',role:'super',permissions:{separateMisCredentials:true,adminLevel:'Admin',misDesktopAccess:pages}});
const ask=async({session=person(),key='k',login='Office.HR',path='/api/salary',method='GET'}={})=>{
 const headers={'x-hr-pulse-key':key,'x-hr-pulse-login':login},asked=[];
 const req={path,method,get:name=>headers[name]},out={status:200,body:null,passed:false,req,asked};
 const res={set(){},status(code){out.status=code;return res;},json(body){out.body=body;return res;}};
 await salaryProcessingHrGuard({sessionOf:async name=>{asked.push(name);return session;},key:()=>'k'})(req,res,error=>{if(error)throw error;out.passed=true;});
 return out;
};

test('the key is needed before anything else, and only salary routes are behind the door',async()=>{
 const wrong=await ask({key:'wrong'});
 assert.equal(wrong.status,401);assert.deepEqual(wrong.asked,[]);
 assert.equal((await ask({path:'/api/integrations/hr/salary-classification'})).status,404);
 assert.equal((await ask({path:'/api/final-roster'})).status,404);
 assert.ok(salaryRoute('/api/salary'));assert.ok(salaryRoute('/api/salary/review/otp/verify'));assert.ok(salaryRoute('/api/salary/other-adjustments/delete-site'));
 assert.ok(!salaryRoute('/api/salary/../requests'));assert.ok(!salaryRoute('/api/salaryx'));
});

test('a login with no live Pulse-II sign-in is asked to sign in once',async()=>{
 assert.equal((await ask({login:''})).status,403);
 const none=await ask({session:null});
 assert.equal(none.status,403);assert.equal(none.body.error,SIGN_IN_ONCE);assert.equal(none.passed,false);
});

test('the request runs as the person\'s own Pulse-II sign-in, with its MIS menus checked',async()=>{
 const ok=await ask({path:'/api/salary/other-adjustments',method:'POST'});
 assert.equal(ok.passed,true);assert.deepEqual(ok.asked,['office.hr']);
 assert.equal(ok.req.session.login,'office.hr');assert.equal(ok.req.auditSessionId,'s1');assert.equal(ok.req.viaHrPulse,true);
 // The salary routes have no menu of their own: each handler checks Office HR / RHR / Director / Finance at the site.
 // A route that only reads refuses a write, as on Pulse-II.
 assert.equal((await ask({path:'/api/salary/calculate',method:'POST'})).status,403);
});

test('the salary routes are registered on the router, mounted under one address, and audited as payroll',()=>{
 const mounted=[],router={name:'router'},seen=[];
 registerSalaryProcessingHr({use:(...args)=>mounted.push(args)},{router,sessionOf:async()=>null,key:()=>'k',register:(given,requireSession)=>{seen.push(given);let passed=false;requireSession({}, {}, ()=>{passed=true;});assert.ok(passed);}});
 assert.deepEqual(seen,[router]);
 assert.equal(mounted[0][0],SALARY_HR_BASE);assert.equal(mounted[0][2],router);assert.equal(mounted[0].length,4);
 assert.ok(auditPayrollPath(SALARY_HR_BASE+'/api/salary/save'));
});
