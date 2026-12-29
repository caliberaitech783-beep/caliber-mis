// 29 Dec 2026 (owner: "fix the attendance register read and Open batch slowness"): the batch page's step figures name
// the slowest reads with their own steps, and /api/health carries them, so the live server names the slow step.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createPageTimer,pageStepStats,resetPageSteps} from '../server/services/vlb-page-steps.mjs';

test('the batch page figures list the three slowest reads with their steps',async()=>{
 resetPageSteps();
 let time=0;const now=()=>time;
 for(const [connection,cards] of [[5,100],[4000,50],[10,20],[30,900]]){
  const timer=createPageTimer(now);
  await timer.step('connection',(async()=>{await null;time+=connection;})());
  await timer.step('cards',(async()=>{await null;time+=cards;})());
  timer.done();
 }
 const stats=pageStepStats();
 assert.equal(stats.reads,4);
 assert.deepEqual(stats.slowest.map(r=>r.ms),[4050,930,105]);
 assert.deepEqual(stats.slowest[0].steps,{connection:4000,cards:50});
 assert.match(stats.slowest[0].at,/^\d{4}-\d{2}-\d{2}T/);
 resetPageSteps();
});

test('/api/health carries the batch page figures, and the page times its connection, batch row and change mark',()=>{
 const server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8'),route=readFileSync(new URL('../server/routes/vlb-batches.mjs',import.meta.url),'utf8');
 const health=server.slice(server.indexOf('performance:{...releaseHealth.health(workflowTimings.snapshot())')).slice(0,1500);
 assert.match(health,/vlbPageSteps:pageStepStats\(\)/);
 assert.match(health,/vlbPageReuse:pageReuseStatus\(\)/);
 for(const step of ["timer.step('connection',pool.connect())","timer.step('batch',visible(","options.timer.step('mark',readPageMark("])assert.ok(route.includes(step),step);
});
