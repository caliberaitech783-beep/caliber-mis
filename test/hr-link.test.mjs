// The link between Pulse-II and HR Pulse under many users (asked 29 Dec 2026).
import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {createHrLink,hrLinkAtOnce,HR_LINK_AT_ONCE} from '../server/services/hr-link.mjs';
import {createHrEmployeeSync} from '../server/services/hr-employee-sync.mjs';
import {createHrGrantCheck,requireHrAttendance,HR_GRANT_KEEP_MS,HR_GRANT_DOWN_KEEP_MS} from '../server/routes/hr-attendance-access.mjs';

const KEY='k'.repeat(40);
const tick=(ms=5)=>new Promise(resolve=>setTimeout(resolve,ms));
// A stand-in for HR Pulse: every request waits until it is let go.
function standIn(answer=url=>({ok:true,path:new URL(url).pathname+new URL(url).search})){
 const calls=[];let open=0,most=0;
 const request=(url,init)=>new Promise((resolve,reject)=>{
  open++;most=Math.max(most,open);
  const call={url:String(url),method:init.method||'GET',finish(value){open--;resolve(value??new Response(JSON.stringify(answer(url))));},fail(error){open--;reject(error);}};
  init.signal?.addEventListener('abort',()=>{if(calls.includes(call)&&!call.over){call.over=true;open--;reject(init.signal.reason);}});
  calls.push(call);
 });
 return {request,calls,most:()=>most,open:()=>open,finishAll(){for(const call of calls)if(!call.over){call.over=true;call.finish();}}};
}
const syncOf=(hr,options={})=>createHrEmployeeSync({pool:null,key:KEY,base:'https://hr.test',request:hr.request,...options});

test('the same read asked again while it runs is one request to HR Pulse, and nothing is kept after it ends',async()=>{
 const hr=standIn(),sync=syncOf(hr),range={from:'2026-12-01',to:'2026-12-31'};
 const together=[sync.leaveOd(range),sync.leaveOd(range),sync.leaveOd(range),sync.finalAttendance(range),sync.leaveOd({from:'2026-11-01',to:'2026-11-30'})];
 await tick();
 assert.deepEqual(hr.calls.map(call=>new URL(call.url).pathname.split('/').pop()+new URL(call.url).search),
  ['leave-od?from=2026-12-01&to=2026-12-31','final-attendance?from=2026-12-01&to=2026-12-31','leave-od?from=2026-11-01&to=2026-11-30']);
 hr.finishAll();
 const answers=await Promise.all(together);
 assert.deepEqual(answers[0],answers[1]);
 // Each caller has an answer of its own: changing one does not change another's.
 assert.notEqual(answers[0],answers[1]);
 answers[0].changed=true;assert.equal(answers[1].changed,undefined);
 // After the request ended the next one asks HR Pulse again.
 const again=sync.leaveOd(range);await tick();assert.equal(hr.calls.length,4);hr.finishAll();await again;
});

test('a change sent to HR Pulse is never shared with another',async()=>{
 const hr=standIn(()=>({ok:true})),sync=syncOf(hr),event={id:'7',batch:'B01'};
 const both=[sync.sendBatchEvent(event),sync.sendBatchEvent(event)];
 await tick();assert.equal(hr.calls.length,2);assert.ok(hr.calls.every(call=>call.method==='POST'));
 hr.finishAll();await Promise.all(both);
});

test('only so many requests are with HR Pulse at a time; the others wait their turn in arrival order',async()=>{
 const hr=standIn(),link=createHrLink({atOnce:2}),sync=syncOf(hr,{link});
 const months=['01','02','03','04','05','06'].map(m=>sync.loanDues('2026-'+m));
 await tick();
 assert.equal(hr.calls.length,2);assert.deepEqual(link.status().waiting,4);assert.equal(link.status().running,2);
 for(let round=0;round<6;round++){hr.finishAll();await tick();}
 const answers=await Promise.all(months);
 assert.equal(hr.most(),2);
 assert.deepEqual(hr.calls.map(call=>new URL(call.url).searchParams.get('month')),['2026-01','2026-02','2026-03','2026-04','2026-05','2026-06']);
 assert.equal(answers.length,6);
 const status=link.status();
 assert.equal(status.running,0);assert.equal(status.waiting,0);assert.equal(status.calls['loan-dues'].calls,6);assert.equal(status.calls['loan-dues'].failed,0);
});

test('a request that waited too long for its turn is given up as one HR Pulse did not answer, and the line recovers',async()=>{
 const hr=standIn(),link=createHrLink({atOnce:1,waitMs:30}),sync=syncOf(hr,{link});
 // The line's own wait timer does not keep a process open, so the test keeps it open meanwhile.
 const alive=setInterval(()=>{},5);
 const stuck=sync.deputations(),late=sync.salaryDetails();
 await assert.rejects(late,error=>error.status===502&&error.message==='HR did not answer. Existing data retained.');
 assert.equal(hr.calls.length,1);assert.equal(link.status().turnedAway,1);assert.equal(link.status().calls['salary-details'].failed,1);
 hr.finishAll();await stuck;
 const next=sync.salaryDetails();await tick();hr.finishAll();assert.ok(await next);
 assert.equal(link.status().running,0);
 clearInterval(alive);
});

test('what HR Pulse answers reaches the caller in the words used before',async()=>{
 const refused=createHrEmployeeSync({pool:null,key:KEY,request:async()=>new Response(JSON.stringify({error:'Invalid Pulse-II sync key'}),{status:401})});
 await assert.rejects(refused.employees(),/HR refused the copy \(401: Invalid Pulse-II sync key\)\. Existing data retained\./);
 await assert.rejects(refused.sendSiteMove({}),/HR Pulse refused the site move \(401: Invalid Pulse-II sync key\)\./);
 await assert.rejects(refused.sendLoanRecoveries({}),/HR Pulse refused the loan recoveries \(401/);
 const down=createHrEmployeeSync({pool:null,key:KEY,request:async()=>{throw new Error('ECONNRESET');}});
 await assert.rejects(down.employees(),error=>error.status===502&&error.message==='HR did not answer. Existing data retained.');
 await assert.rejects(down.sendBatchEvent({}),error=>error.status===502&&error.message==='HR Pulse did not answer.');
 const notJson=createHrEmployeeSync({pool:null,key:KEY,request:async()=>new Response('<html>busy</html>',{status:200})});
 await assert.rejects(notJson.employees(),/HR refused the copy \(200\)/);
 await assert.rejects(createHrEmployeeSync({pool:null,key:'short'}).employees(),error=>error.status===503);
});

test('the transfer copy asks HR Pulse before it takes a database connection',async()=>{
 const order=[];
 const client={query:async sql=>{order.push('db:'+String(sql).slice(0,12));return {rows:[]};},release(){order.push('release');}};
 const pool={query:async()=>({rows:[]}),connect:async()=>{order.push('connect');return client;}};
 const sync=createHrEmployeeSync({pool,key:KEY,request:async()=>{order.push('hr');await tick();order.push('hr answered');return new Response(JSON.stringify({transfers:[]}));}});
 await sync.sync('Employee transfer',{by:'tester'});
 assert.deepEqual(order.slice(0,3),['hr','hr answered','connect']);
 assert.equal(order.filter(step=>step==='hr').length,1);
 assert.equal(order.at(-1),'release');
});

test('the number of requests at a time is 6 unless the setting gives a whole number from 1 to 20',()=>{
 assert.equal(HR_LINK_AT_ONCE,6);
 assert.equal(hrLinkAtOnce(undefined),6);assert.equal(hrLinkAtOnce('3'),3);assert.equal(hrLinkAtOnce('0'),6);assert.equal(hrLinkAtOnce('50'),6);assert.equal(hrLinkAtOnce('abc'),6);
});

// ---- HR Pulse's requests to Pulse-II: the Pulse HR grant ----
const profile={permissions:{application:'HR',hrDesktopAccess:['Employee Master'],site:'Jayant OB'}};
function pulse(){
 const state={asked:0,mode:'ok',hold:null};
 const fetcher=async()=>{
  state.asked++;
  if(state.hold)await state.hold;
  if(state.mode==='down')throw new Error('fetch failed');
  if(state.mode==='busy')return new Response('{}',{status:503});
  if(state.mode==='expired')return new Response('{}',{status:401});
  return Response.json({profile});
 };
 return {state,fetcher};
}
const grant='g'.repeat(43);
async function call(guard,method='GET',token=grant){
 const req={method,headers:{authorization:'Bearer '+token}},res={code:200,set(){},status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
 let passed=false;await guard(req,res,()=>{passed=true;});
 return {passed,code:res.code,req};
}

test('Pulse is asked once for a grant, not for every request: the answer is kept a minute and shared by requests that arrive together',async()=>{
 const {state,fetcher}=pulse();let clock=1_000_000;
 const grants=createHrGrantCheck({fetcher,now:()=>clock}),guard=requireHrAttendance(fetcher,grants);
 let release;state.hold=new Promise(resolve=>{release=resolve;});
 const together=[call(guard),call(guard),call(guard,'POST')];
 await tick();release();state.hold=null;
 const answers=await Promise.all(together);
 assert.ok(answers.every(answer=>answer.passed));assert.equal(state.asked,1);
 assert.deepEqual(answers[0].req.logBookScope,{sites:['jayant ob']});
 // Each request has a profile of its own.
 assert.notEqual(answers[0].req.securitySession,answers[1].req.securitySession);
 assert.deepEqual(answers[0].req.securitySession,profile);
 clock+=HR_GRANT_KEEP_MS-1;assert.ok((await call(guard)).passed);assert.equal(state.asked,1);
 clock+=2;assert.ok((await call(guard)).passed);assert.equal(state.asked,2);
 // Another grant is asked for itself.
 assert.ok((await call(guard,'GET','h'.repeat(43))).passed);assert.equal(state.asked,3);
 assert.deepEqual((({asked,kept,shared})=>({asked,kept,shared}))(grants.status()),{asked:3,kept:1,shared:2});
});

test('a grant Pulse refuses is forgotten at once and never let through on an old answer',async()=>{
 const {state,fetcher}=pulse();let clock=1_000_000;
 const grants=createHrGrantCheck({fetcher,now:()=>clock}),guard=requireHrAttendance(fetcher,grants);
 assert.ok((await call(guard)).passed);
 clock+=HR_GRANT_KEEP_MS+1;state.mode='expired';
 const refused=await call(guard);assert.equal(refused.passed,false);assert.equal(refused.code,401);
 state.mode='down';
 const after=await call(guard);assert.equal(after.passed,false);assert.equal(after.code,503);
 assert.equal(grants.status().grantsKept,0);
});

test('while Pulse does not answer, a read goes on for five minutes on the answer Pulse gave; a change never does',async()=>{
 for(const mode of ['down','busy']){
  const {state,fetcher}=pulse();let clock=1_000_000;
  const grants=createHrGrantCheck({fetcher,now:()=>clock}),guard=requireHrAttendance(fetcher,grants);
  assert.ok((await call(guard)).passed);
  clock+=HR_GRANT_KEEP_MS+1;state.mode=mode;
  const read=await call(guard,'GET');assert.ok(read.passed,mode);assert.deepEqual(read.req.logBookScope,{sites:['jayant ob']});
  for(const method of ['POST','PUT']){const change=await call(guard,method);assert.equal(change.passed,false);assert.equal(change.code,503);}
  // A grant Pulse never answered for is not let through.
  const unknown=await call(guard,'GET','n'.repeat(43));assert.equal(unknown.passed,false);assert.equal(unknown.code,503);
  clock=1_000_000+HR_GRANT_DOWN_KEEP_MS+1;
  const late=await call(guard,'GET');assert.equal(late.passed,false);assert.equal(late.code,503);
  assert.equal(grants.status().usedOld,1);assert.ok(grants.status().lastError);
  // Pulse answers again: asked afresh.
  state.mode='ok';assert.ok((await call(guard,'POST')).passed);
 }
});

test('a request without a proper grant never reaches Pulse',async()=>{
 const {state,fetcher}=pulse(),guard=requireHrAttendance(fetcher);
 const none=await call(guard,'GET','short');assert.equal(none.passed,false);assert.equal(none.code,401);assert.equal(state.asked,0);
});

test('wired in the server: every call to HR Pulse takes the one line, and health shows it',()=>{
 const sync=readFileSync(new URL('../server/services/hr-employee-sync.mjs',import.meta.url),'utf8');
 // No call to HR Pulse outside the line.
 assert.equal(/await request\(/.test(sync),false);
 assert.ok(sync.includes('link.read(request,')&&sync.includes('link.send(request,'));
 assert.ok(sync.includes('link=request===fetch?sharedHrLink():createHrLink()'));
 const server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 assert.ok(server.includes('hrLink:{...sharedHrLink().status(),grants:sharedHrGrantCheck().status()}'));
 const status=createHrLink().status();
 assert.deepEqual(Object.keys(status),['atOnce','running','waiting','longestWaitMs','turnedAway','calls']);
});
