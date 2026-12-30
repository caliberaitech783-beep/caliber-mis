import test from 'node:test';
import assert from 'node:assert/strict';
import {createReportLane} from '../server/services/report-lane.mjs';
import {waitForRegister} from '../server/services/register-wait.mjs';
import {fetchRegister} from '../src/fetch-register.mjs';

test('a slow register joins one build and takes its finished answer, only for the same scope',async()=>{
 const lane=createReportLane(),signal=new AbortController().signal;
 let builds=0,checks=0,finish;
 const build=()=>{builds++;return new Promise(resolve=>{finish=resolve;});};
 const read=async(url,{headers})=>{
  assert.equal(headers.Authorization,'Bearer test');
  assert.equal(headers['X-Register-Wait'],checks++?'continue':'start');
  const job=lane.run(url,build,{joinOnly:checks>1});
  if(checks===2)finish('done');
  const result=await waitForRegister(job,5);
  return result===null?Response.json({pending:true},{status:202}):Response.json(result);
 };
 const response=await fetchRegister('scope1',{signal,headers:{Authorization:'Bearer test'}},read,0);
 assert.equal(await response.json(),'done');
 assert.equal(await lane.run('scope1',build,{joinOnly:true}),'done');
 await assert.rejects(lane.run('scope2',build,{joinOnly:true}),{status:409});
 assert.equal(builds,1);
 assert.equal(checks,2);
});

test('changing dates before the delay starts no report',async()=>{
 const controller=new AbortController();
 let calls=0;
 const pending=fetchRegister('old',{signal:controller.signal},()=>calls++);
 controller.abort();
 await assert.rejects(pending,{name:'AbortError'});
 assert.equal(calls,0);
});

test('a failed build is reported immediately',async()=>{
 await assert.rejects(waitForRegister(Promise.reject(Error('failed'))),/failed/);
});
