import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createSaveTimer,autoSaveStepStats,resetAutoSaveSteps} from '../server/services/auto-save-steps.mjs';

test('the auto-save timer keeps each step, the side-by-side reads apart, and the outcome', async()=>{
 resetAutoSaveSteps();
 let clock=0;const now=()=>clock;const logged=[];
 const timer=createSaveTimer(now,line=>logged.push(JSON.parse(line)));
 clock=40;timer.lap('card');
 const fleet=timer.part('fleet',new Promise(resolve=>setTimeout(()=>{clock=300;resolve('f');},5)));
 assert.equal(await fleet,'f');
 timer.lap('prefetch');
 clock=3100;timer.lap('insert.number');timer.lap('insert');
 timer.done('saved');timer.done('saved');
 const stats=autoSaveStepStats();
 assert.equal(stats.saves,1);
 assert.deepEqual(stats.outcomes,{saved:1});
 assert.equal(stats.medianMs,3100);
 assert.deepEqual(Object.fromEntries(Object.entries(stats.steps).map(([k,v])=>[k,v.medianMs])),{card:40,'prefetch.fleet':260,prefetch:260,'insert.number':2800,insert:0});
 assert.equal(logged.length,1);
 assert.equal(logged[0].event,'scan_auto_save_timing');
 assert.equal(stats.slowest[0].ms,3100);
});

test('only the last 200 saves are kept, and a quick save is not written to the log', ()=>{
 resetAutoSaveSteps();
 const logged=[];
 for(let i=0;i<250;i++){let t=0;const timer=createSaveTimer(()=>t,line=>logged.push(line));t=i;timer.lap('card');timer.done(i%2?'saved':'refused');}
 const stats=autoSaveStepStats();
 assert.equal(stats.saves,200);
 assert.equal(stats.outcomes.saved+stats.outcomes.refused,200);
 assert.equal(logged.length,0);
});

test('the auto-save route times its steps and the speed test shows them', ()=>{
 const route=fs.readFileSync(new URL('../server/routes/bulk-card-scanning.mjs',import.meta.url),'utf8');
 const start=route.indexOf("app.post('/api/scan-cards/:id/auto-save'");
 const body=route.slice(start,route.indexOf("app.post('/api/scan-batches/:id/archive'",start));
 for(const step of ['card','prefetch','connection','locks','lockedCard','context','check','issues','hours','sheet','insert','cardUpdate','archiveQueue','commit'])assert.match(body,new RegExp(`timer\\.lap\\('${step}'\\)`),step);
 for(const part of ['fleet','breakdowns','issueMasters','equipment'])assert.match(body,new RegExp(`timer\\.part\\('${part}',`),part);
 assert.match(body,/insertLogBook\(c,scanBookKind\(batch\),data,card\.id,actor,\{scanTransaction:true,lap:timer\.lap\}\)/);
 const logBook=fs.readFileSync(new URL('../server/routes/log-book.mjs',import.meta.url),'utf8');
 for(const step of ['insert.batch','insert.meters','insert.number','insert.row','insert.verify','insert.attach'])assert.ok(logBook.includes(`lap('${step}')`),step);
 const server=fs.readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 assert.match(server,/handoverPartners:handoverPartnerCacheStats\(\),autoSaveSteps:autoSaveStepStats\(\)\}\)/);
});
