// Fix it on the Speed report (owner, 12 Dec 2026): a user asks, an AI agent on GitHub prepares the speed fix and,
// on autopilot, it is merged and released once every check passes. The MIS members are told on Telegram when it
// starts and when it is resolved; the user follows Claude's updates and the expected time in a pop-up.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {registerSpeedFix,SPEED_FIX_DAILY,SPEED_FIX_AUTO_DAILY,speedFixStartMessage,speedFixEndMessage} from '../server/routes/speed-fix.mjs';
import {registerBatchChangeApproval,AUTOPILOT} from '../server/routes/batch-change-approval.mjs';
import {fixEstimate,stepKey,isOpenFix} from '../shared/speed-fix-steps.mjs';
import {addCall,emptyFigures} from '../shared/speed-report.mjs';
import {changedFilesProblem,checksState,agentBrief,scanEvidence,noFixNote,porcelainFiles} from '../scripts/speed-fix-agent.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';

const calls=(limit,list)=>list.reduce((f,ms)=>addCall(f,ms,limit),emptyFigures());
async function setup({recipients=async()=>[],autoOn=async()=>true,startedAt=Date.parse('2026-12-11T20:00:00Z'),at='2026-12-12T07:00:00Z'}={}){
 const db=new PGlite();
 await db.exec(`CREATE TABLE app_settings(setting_key TEXT PRIMARY KEY,setting_value JSONB,updated_at TIMESTAMPTZ);CREATE TABLE mis_telegram_links(login_name TEXT,chat_id TEXT);INSERT INTO mis_telegram_links VALUES('mohitchadda','111'),('dhruv','222'),('amitrao','333'),('anoop','444');CREATE TABLE mis_telegram_outbox(id SERIAL PRIMARY KEY,event_key TEXT UNIQUE,chat_id TEXT,message TEXT);`);
 let tail=Promise.resolve();
 const pool={query:(q,a)=>db.query(q,a),connect:async()=>{const before=tail;let done;tail=new Promise(r=>done=r);await before;return {query:(q,a)=>db.query(q,a),release(){done();}};}};
 const clock={at:Date.parse(at)};
 // 10:00–12:00 IST: auto-save red, open VLB batch green, scan list orange.
 const hours={10:{'auto-save':calls(3000,[...Array(8).fill(1000),9000,9000]),'vlb-open':calls(3000,Array(10).fill(900)),'scan-list':calls(2000,Array(10).fill(1900))}};
 const app=express();app.use(express.json());
 const requireSession=(req,res,next)=>{const login=req.headers['x-login'];if(!login)return res.status(401).json({error:'Sign in.'});req.session={login,name:login.toUpperCase()};next();};
 const agentIdentity=async t=>t==='agent'?{run_id:'55'}:Promise.reject(Object.assign(new Error('no'),{status:401}));
 const audits=[],drains={n:0};
 const fix=registerSpeedFix(app,{pool,requireSession,verifyAgentIdentity:agentIdentity,history:{day:async()=>hours},context:async()=>({speedRule:{figures:[]}}),recipients,drain:()=>{drains.n++;},now:()=>clock.at,audit:(req,e)=>audits.push(e),autoOn,startedAt});
 const sent=[];
 registerBatchChangeApproval(app,{pool,verifyAgentIdentity:agentIdentity,verifyReleaseIdentity:async()=>{throw new Error('no')},verifyPrIdentity:async()=>{throw Object.assign(new Error('no'),{status:401})},
  sendButtons:async(chat,text,buttons)=>{sent.push({chat,text,buttons});return true;},now:()=>clock.at});
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.on('listening',r));
 const call=async(path,{login,token,body,method='POST'}={})=>{const r=await fetch(`http://127.0.0.1:${server.address().port}${path}`,{method,headers:{'Content-Type':'application/json',...(login?{'x-login':login}:{}),...(token?{Authorization:'Bearer '+token}:{})},body:method==='POST'?JSON.stringify(body||{}):undefined});return {code:r.status,...await r.json()};};
 const outbox=async()=>(await db.query('SELECT event_key,chat_id,message FROM mis_telegram_outbox ORDER BY id')).rows;
 return {call,clock,sent,audits,drains,outbox,fix,hours,calls,close:async()=>{server.close();await db.close();}};
}

test('a user asks once per slow action; only a red or orange action; one fix open at a time; five a day',async t=>{
 const s=await setup();t.after(s.close);
 assert.equal((await s.call('/api/speed-fix/request',{body:{date:'2026-12-12',start:10,action:'auto-save'}})).code,401);
 assert.equal((await s.call('/api/speed-fix/request',{login:'anoop',body:{date:'2026-12-12',start:10,action:'vlb-open'}})).code,409);
 assert.equal((await s.call('/api/speed-fix/request',{login:'anoop',body:{date:'2026-12-12',start:11,action:'auto-save'}})).code,400);
 const first=await s.call('/api/speed-fix/request',{login:'anoop',body:{date:'2026-12-12',start:10,action:'auto-save'}});
 assert.equal(first.request.status,'waiting');assert.equal(first.request.requestedBy,'ANOOP');assert.equal(first.request.colour,'red');
 // The same slow action again: told it is already in hand, no second request.
 const again=await s.call('/api/speed-fix/request',{login:'dhruv',body:{date:'2026-12-12',start:10,action:'auto-save'}});
 assert.equal(again.already,true);assert.equal(again.request.id,first.request.id);
 // One fix at a time (owner, 12 Dec): while it is open nobody may start another, whatever the action.
 const blocked=await s.call('/api/speed-fix/request',{login:'dhruv',body:{date:'2026-12-12',start:10,action:'scan-list'}});
 assert.equal(blocked.code,409);assert.match(blocked.error,/Another fix is still open: Card auto-save, started by ANOOP\. Fix it opens again once that one is live or has ended\./);
 assert.equal(s.audits.length,1);
 // The agent: only with its identity; takes the oldest; one at a time.
 assert.equal((await s.call('/api/speed-fix/claim',{token:'nope'})).code,401);
 const taken=await s.call('/api/speed-fix/claim',{token:'agent'});
 assert.equal(taken.request.id,first.request.id);assert.equal(taken.request.status,'working');assert.deepEqual(taken.context,{speedRule:{figures:[]}});
 assert.equal((await s.call('/api/speed-fix/claim',{token:'agent'})).request,null);
 await s.call('/api/speed-fix/finish',{token:'agent',body:{id:first.request.id,status:'pr',prNumber:812,summary:'Reads the entry once.'}});
 const list=(await s.call('/api/speed-fix/requests',{login:'anoop',method:'GET'})).requests;
 assert.deepEqual(list.map(r=>[r.action,r.status,r.prNumber]),[['auto-save','checks',812]]);
 assert.equal((await s.call('/api/speed-fix/request',{login:'dhruv',body:{date:'2026-12-12',start:10,action:'scan-list'}})).code,409);
 // Once it is live, Fix it opens again.
 await s.call('/api/speed-fix/finish',{token:'agent',body:{id:first.request.id,status:'live'}});
 assert.equal((await s.call('/api/speed-fix/request',{login:'dhruv',body:{date:'2026-12-12',start:10,action:'scan-list'}})).request.colour,'orange');
 assert.equal((await s.call('/api/speed-fix/claim',{token:'agent'})).request.action,'scan-list');
 // A run that never reports back is marked failed after 3 hours.
 s.clock.at+=3*3600000+1;
 assert.equal((await s.call('/api/speed-fix/requests',{login:'anoop',method:'GET'})).requests[0].status,'working');
 await s.call('/api/speed-fix/claim',{token:'agent'});
 assert.equal((await s.call('/api/speed-fix/requests',{login:'anoop',method:'GET'})).requests[0].status,'failed');
 // Five a day, all users together.
 let made=2;
 while(made<SPEED_FIX_DAILY){const r=await s.call('/api/speed-fix/request',{login:'anoop',body:{date:'2026-12-12',start:10,action:'auto-save'}});assert.equal(r.request.status,'waiting');await s.call('/api/speed-fix/finish',{token:'agent',body:{id:r.request.id,status:'no-fix'}});made++;}
 const sixth=await s.call('/api/speed-fix/request',{login:'anoop',body:{date:'2026-12-12',start:10,action:'auto-save'}});
 assert.equal(sixth.code,429);assert.match(sixth.error,/5 fixes were already asked for today/);
});

test('without autopilot an AI fix still asks Mohit Chadda, Dhruv, Stupal or Anoop on Telegram, marked as an AI speed fix',async t=>{
 const s=await setup();t.after(s.close);
 const ask={headSha:'c'.repeat(40),title:'AI speed fix: Card auto-save',askedBy:'ANOOP',files:['server.mjs'],runUrl:'https://github.com/x/y/actions/runs/1'};
 assert.equal((await s.call('/api/batch-approval/request',{token:'agent',body:ask})).code,400);
 const asked=await s.call('/api/batch-approval/request',{token:'agent',body:{...ask,prNumber:812}});
 assert.equal(asked.status,'awaiting');
 assert.deepEqual(s.sent.map(m=>m.chat).sort(),['111','222','444']);
 assert.match(s.sent[0].text,/🤖 <b>AI speed fix<\/b> · 📋 <b>PR #812<\/b>/);
 assert.match(s.sent[0].text,/Files changed \(1\)/);assert.match(s.sent[0].text,/merged and goes live at once/);
});

test('the MIS members are told on Telegram when a fix starts and when it is resolved; the pop-up gets every update',async t=>{
 const s=await setup({recipients:async()=>['AMITRAO','mohitchadda','nobody']});t.after(s.close);
 const asked=await s.call('/api/speed-fix/request',{login:'anoop',body:{date:'2026-12-12',start:10,action:'auto-save'}});
 const r=asked.request;
 assert.equal(r.userId,'ANOOP');
 // 12:30 IST: Claude and the tests by about 13:20, then straight on to the release: live by about 14:05 today.
 assert.equal(r.estimate.minutes,95);assert.equal(r.estimate.readyAt,'2026-12-12T08:35:00.000Z');
 // The list, the owner and the person who pressed it; one message each; nobody without Telegram.
 let sent=await s.outbox();
 assert.deepEqual(sent.map(m=>m.chat_id).sort(),['111','333','444']);
 assert.match(sent[0].message,/SPEED ISSUE OPENED/);assert.match(sent[0].message,/Fix started by: ANOOP|user ID ANOOP/);
 assert.match(sent[0].message,/Card auto-save was over its limit \(red\) on 2026-12-12, 10 AM–12 PM India time/);
 assert.match(sent[0].message,/Expected to be resolved by: about 14:05 IST \(in about 1 h 35 min\)/);assert.match(sent[0].message,/goes live as soon as every test and the speed gate pass/);assert.doesNotMatch(sent[0].message,/night|2 to 5 AM/);
 assert.match(r.updates.at(-1).text,/Telegram sent to 3 chats \(4 people on the list\): issue opened/);
 assert.equal(s.drains.n,1);
 // A second press of the same slow action sends nothing new.
 await s.call('/api/speed-fix/request',{login:'amitrao',body:{date:'2026-12-12',start:10,action:'auto-save'}});
 assert.equal((await s.outbox()).length,3);
 // Claude's updates and the steps, as the pop-up reads them.
 await s.call('/api/speed-fix/claim',{token:'agent'});
 s.clock.at+=5*60000;
 await s.call('/api/speed-fix/progress',{token:'agent',body:{id:r.id,text:'Claude: Found the cause: the save reads the site list every time.'}});
 assert.equal((await s.call('/api/speed-fix/progress',{token:'nope',body:{id:r.id,text:'x'}})).code,401);
 let seen=(await s.call('/api/speed-fix/requests',{login:'anoop',method:'GET'})).requests[0];
 assert.equal(seen.status,'working');assert.equal(seen.estimate.minutes,80);
 assert.deepEqual(seen.updates.slice(-2).map(u=>u.text),['Claude has started: reading the speed figures and the code of this action.','Claude: Found the cause: the save reads the site list every time.']);
 await s.call('/api/speed-fix/progress',{token:'agent',body:{id:r.id,text:'Tests running.',status:'checks',prNumber:820}});
 await s.call('/api/speed-fix/progress',{token:'agent',body:{id:r.id,text:'Going live.',status:'releasing'}});
 seen=(await s.call('/api/speed-fix/requests',{login:'anoop',method:'GET'})).requests[0];
 assert.equal(seen.status,'releasing');assert.equal(seen.prNumber,820);assert.equal(seen.estimate.minutes,45);
 // Resolved: one more message each, and the request says so.
 s.clock.at+=40*60000;
 const done=await s.call('/api/speed-fix/finish',{token:'agent',body:{id:r.id,status:'live',summary:'The save reads the site list once a minute instead of every time.',prNumber:820}});
 assert.equal(done.request.status,'live');assert.equal(done.request.estimate,null);
 sent=await s.outbox();
 const end=sent.filter(m=>m.event_key.includes(':end:'));
 assert.equal(end.length,3);assert.match(end[0].message,/SPEED ISSUE RESOLVED/);assert.match(end[0].message,/live on Pulse-II since 13:15 IST/);assert.match(end[0].message,/once a minute/);
 seen=(await s.call('/api/speed-fix/requests',{login:'anoop',method:'GET'})).requests[0];
 assert.match(seen.updates.at(-1).text,/issue resolved/);
 // Finishing twice tells nobody again.
 await s.call('/api/speed-fix/finish',{token:'agent',body:{id:r.id,status:'live'}});
 assert.equal((await s.outbox()).length,6);
});

test('not resolved: the members are told it could not be fixed, and why',()=>{
 const r={actionName:'Close batch',date:'2026-12-12',start:14,colour:'orange',requestedBy:{login:'vikaslakada',name:'Vikas Lakada'},status:'failed',note:'The tests did not pass (build).',finishedAt:'2026-12-12T10:00:00Z'};
 const text=speedFixEndMessage(r);
 assert.match(text,/SPEED ISSUE NOT RESOLVED/);assert.match(text,/Vikas Lakada \(user ID VIKASLAKADA\)/);assert.match(text,/The tests did not pass \(build\)/);assert.match(text,/IT team/);
 assert.match(speedFixStartMessage({...r,status:'waiting'},null),/close to its limit \(orange\)/);
});

test('the expected time: each step\'s usual minutes, then straight on to the release, at any hour (no night window)',()=>{
 const ist=t=>Date.parse(`2026-12-12T${t}:00+05:30`),iso=ms=>new Date(ms).toISOString();
 for(const at of [ist('13:30'),ist('02:30'),ist('21:42')]){
  // Waiting, Claude, tests, release: 10 + 20 + 20 + 45. A request one place behind waits 50 minutes for the one ahead.
  assert.equal(fixEstimate({status:'waiting',requestedAt:iso(at)},{now:at}).minutes,95);
  assert.equal(fixEstimate({status:'waiting',requestedAt:iso(at)},{now:at,ahead:1}).minutes,50+95);
  assert.equal(fixEstimate({status:'pr',stageAt:iso(at-30*60000)},{now:at}).minutes,2+45);
  assert.equal(fixEstimate({status:'releasing',stageAt:iso(at)},{now:at}).minutes,45);
 }
 // A fix left "ready" by the old night window is still open and goes live at the next run.
 assert.equal(stepKey('ready'),'releasing');assert.equal(isOpenFix('ready'),true);
 assert.equal(fixEstimate({status:'ready',stageAt:iso(ist('13:30'))},{now:ist('13:30')}).minutes,45);
 assert.equal(fixEstimate({status:'live'},{now:ist('13:30')}),null);
});

test('automatic Fix it: a red block starts a fix by itself; orange does not; each block is judged once',async t=>{
 const s=await setup({recipients:async()=>['amitrao']});t.after(s.close);
 // 12:30 IST: the block 10:00–12:00 has ended. Auto-save red, scan list orange.
 const first=await s.fix.autoCheck();
 assert.deepEqual(first,{block:'2026-12-12:10',started:['auto-save'],skipped:''});
 assert.deepEqual((await s.fix.autoCheck()).skipped,'already judged');
 const list=(await s.call('/api/speed-fix/requests',{login:'anoop',method:'GET'})).requests;
 assert.equal(list.length,1);assert.equal(list[0].auto,true);assert.equal(list[0].requestedBy,'Autopilot');assert.equal(list[0].userId,'');
 assert.match(list[0].updates[0].text,/Autopilot: Card auto-save was red in 10 AM–12 PM/);
 const sent=await s.outbox();
 assert.deepEqual(sent.map(m=>m.chat_id),['333']);assert.match(sent[0].message,/Fix started by: Autopilot \(the Speed report found it red; nobody pressed Fix it\)/);
 // A press for the same action is told the fix is already in hand; the button cap does not count automatic fixes.
 assert.equal((await s.call('/api/speed-fix/request',{login:'anoop',body:{date:'2026-12-12',start:10,action:'auto-save'}})).already,true);
 // The next block: the same action again within 24 hours is not started again, even after "no safe fix found".
 await s.call('/api/speed-fix/finish',{token:'agent',body:{id:list[0].id,status:'no-fix'}});
 s.hours[12]={'auto-save':s.calls(3000,[...Array(8).fill(1000),9000,9000])};
 s.clock.at+=2*3600000;
 assert.deepEqual(await s.fix.autoCheck(),{block:'2026-12-12:12',started:[],skipped:'auto-save: asked in the last 24 hours'});
 // 24 hours later it may start again.
 s.hours[10]=s.hours[12];s.clock.at+=22*3600000;
 assert.deepEqual((await s.fix.autoCheck()).started,['auto-save']);
});

test('automatic Fix it: not after a release, not when A35 is OFF, at most 3 a day',async t=>{
 const red=calls=>calls(3000,[...Array(8).fill(1000),9000,9000]);
 // The server started at 11:00 IST, inside the block: the release itself made it slow.
 const a=await setup({startedAt:Date.parse('2026-12-12T11:00:00+05:30')});t.after(a.close);
 assert.deepEqual(await a.fix.autoCheck(),{block:'2026-12-12:10',started:[],skipped:'a release in the block'});
 // Started 09:50 IST: the first 20 minutes after it fall in the block too.
 const b=await setup({startedAt:Date.parse('2026-12-12T09:50:00+05:30')});t.after(b.close);
 assert.equal((await b.fix.autoCheck()).skipped,'a release in the block');
 const c=await setup({autoOn:async()=>false});t.after(c.close);
 assert.deepEqual(await c.fix.autoCheck(),{block:'2026-12-12:10',started:[],skipped:'A35 is OFF'});
 const d=await setup();t.after(d.close);
 d.hours[10]={'auto-save':red(d.calls),'vlb-open':d.calls(3000,[...Array(8).fill(1000),9000,9000]),'scan-open':d.calls(3000,[...Array(8).fill(1000),9000,9000]),'scan-list':d.calls(2000,[...Array(8).fill(500),9000,9000])};
 // One fix open at a time: the first red action starts, the others wait for a later block.
 const r=await d.fix.autoCheck();
 assert.equal(r.started.length,1);assert.equal(r.skipped.split('; ').length,3);assert.match(r.skipped,/: a fix is still open \(/);
 const finish=async()=>{const open=(await d.call('/api/speed-fix/requests',{login:'anoop',method:'GET'})).requests.find(x=>x.status==='waiting');await d.call('/api/speed-fix/finish',{token:'agent',body:{id:open.id,status:'no-fix'}});};
 for(const block of [12,14]){await finish();d.hours[block]=d.hours[10];d.clock.at+=2*3600000;assert.equal((await d.fix.autoCheck()).started.length,1);}
 await finish();d.hours[16]=d.hours[10];d.clock.at+=2*3600000;
 const fourth=await d.fix.autoCheck();
 assert.deepEqual(fourth.started,[]);assert.match(fourth.skipped,/3 automatic fixes today/);
});

test('no night window: a fix left ready goes live in the day at the next run; no other fix starts meanwhile',async t=>{
 const s=await setup();t.after(s.close);
 const one=(await s.call('/api/speed-fix/request',{login:'anoop',body:{date:'2026-12-12',start:10,action:'auto-save'}})).request;
 await s.call('/api/speed-fix/claim',{token:'agent'});
 await s.call('/api/speed-fix/progress',{token:'agent',body:{id:one.id,status:'ready',prNumber:830,text:'Every test passed.'}});
 // While it is open, no other fix may be asked for.
 assert.equal((await s.call('/api/speed-fix/request',{login:'anoop',body:{date:'2026-12-12',start:10,action:'scan-list'}})).code,409);
 // 12:30 IST, the middle of the day: it is taken to go live at once.
 const now=await s.call('/api/speed-fix/claim-release',{token:'agent'});
 assert.equal(now.request.id,one.id);assert.equal(now.request.status,'releasing');assert.equal(now.request.prNumber,830);
 assert.equal(now.request.updates.at(-1).text,'Going live now (about 45 minutes).');
 assert.equal((await s.call('/api/speed-fix/claim-release',{token:'agent'})).request,null);
 await s.call('/api/speed-fix/finish',{token:'agent',body:{id:one.id,status:'live'}});
 assert.equal((await s.call('/api/speed-fix/request',{login:'anoop',body:{date:'2026-12-12',start:10,action:'scan-list'}})).request.status,'waiting');
 assert.equal((await s.call('/api/speed-fix/claim-release',{token:'nope'})).code,401);
});

test('autopilot: an AI speed fix is kept as approved with no Telegram tap; only the speed fix agent may do so',async t=>{
 const s=await setup();t.after(s.close);
 const ask={headSha:'d'.repeat(40),prNumber:821,title:'AI speed fix: Card auto-save',askedBy:'ANOOP',files:['server.mjs'],autopilot:true};
 const answer=await s.call('/api/batch-approval/request',{token:'agent',body:ask});
 assert.equal(answer.status,'approved');assert.equal(answer.by,AUTOPILOT);assert.equal(s.sent.length,0);
 assert.equal((await s.call('/api/batch-approval/status',{token:'agent',body:{id:answer.id,prNumber:821}})).status,'approved');
 // Asked again for the same commit: already approved.
 assert.equal((await s.call('/api/batch-approval/request',{token:'agent',body:ask})).already,true);
 // Anyone else: refused.
 assert.equal((await s.call('/api/batch-approval/request',{token:'nope',body:ask})).code,401);
});

test('the agent may change app code and tests only, never the gates; checks must all pass',()=>{
 assert.equal(changedFilesProblem(['server.mjs','server/routes/vlb-batches.mjs','test/vlb-x.test.mjs','src/a.jsx','shared/b.mjs']),'');
 for(const f of ['.github/workflows/ci.yml','scripts/merge-and-release.sh','package.json','shared/batch-change-files.mjs','shared/speed-fix-steps.mjs','server/routes/speed-fix.mjs','server/services/speed-fix-people.mjs','test/speed-gate.test.mjs','server/services/github-oidc.mjs','server.mjs.bak','docs/x.md'])
  assert.match(changedFilesProblem([f]),/may not change/,f);
 const ok=n=>({name:n,status:'COMPLETED',conclusion:'SUCCESS'});
 assert.equal(checksState([ok('build'),ok('logbook-layout'),ok('Record the code these checks passed')]),'passed');
 assert.equal(checksState([ok('build')]),'waiting');
 assert.equal(checksState([ok('build'),{name:'logbook-layout',status:'IN_PROGRESS'}]),'waiting');
 assert.equal(checksState([{name:'build',status:'COMPLETED',conclusion:'FAILURE'}]),'failed: build');
 const brief=agentBrief({actionName:'Card auto-save',date:'2026-12-12',start:10,colour:'red',requestedBy:{name:'ANOOP'},figures:{count:10,averageMs:2600,maxMs:9000,within:8,fast:8,limitMs:3000}},{speedRule:{}});
 assert.match(brief,/10:00–12:00/);assert.match(brief,/80% inside the 3\.0 s limit/);assert.match(brief,/Never remove a check, a rule or a refusal/);
 assert.match(brief,/Do not commit, push or open a pull request/);assert.match(brief,/\.speed-fix\/summary\.md/);
 assert.match(brief,/node scripts\/speed-fix-agent\.mjs note/);assert.match(brief,/goes live on its own/);
});

test('the agent workflow runs from main with the Claude secret, and Fix it is wired on screen and on the server',()=>{
 const wf=readFileSync(new URL('../.github/workflows/speed-fix-agent.yml',import.meta.url),'utf8');
 assert.match(wf,/cron: '4-59\/10 \* \* \* \*'/);assert.match(wf,/workflow_run:\r?\n    workflows: \['MIS validation'\]/);assert.match(wf,/if: github\.ref == 'refs\/heads\/main'/);assert.match(wf,/id-token: write/);
 assert.match(wf,/claude -p "\$\(cat \.speed-fix\/prompt\.md\)" --output-format stream-json --verbose --max-turns 80/);assert.match(wf,/\| tee \.speed-fix\/stream\.jsonl \| node scripts\/speed-fix-agent\.mjs show/);assert.match(wf,/secrets\.CLAUDE_CODE_OAUTH_TOKEN/);assert.match(wf,/secrets\.ANTHROPIC_API_KEY/);
 for(const step of ['claim','relay','publish','finish','release'])assert.match(wf,new RegExp(`node scripts/speed-fix-agent\\.mjs ${step}`));
 assert.match(wf,/cancel-in-progress: false/);assert.match(wf,/timeout-minutes: 300/);
 const script=readFileSync(new URL('../scripts/speed-fix-agent.mjs',import.meta.url),'utf8');
 assert.match(script,/autopilot:true/);assert.doesNotMatch(script,/inReleaseWindow|status:'ready'/);assert.match(script,/no waiting for the night window\.\r?\n await goLive\(r,pr,info\);/);assert.match(wf,/steps\.claim\.outputs\.mode == 'release'/);assert.doesNotMatch(script,/WAIT_TAP/);assert.match(script,/merge-base','--is-ancestor',commit,live/);
 const server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 assert.match(server,/workflowFile:'speed-fix-agent\.yml'\}\);/);
 assert.match(server,/if\(isLiveSlot\(\)\)speedFix\.start\(\);/);assert.match(server,/autoOn:\(\)=>automationOn\('speed-fix'\)/);
 assert.match(server,/recipients:\(\)=>speedFixPeopleLogins\(pool\),drain:\(\)=>misTelegram\.drain\(\)/);
 assert.match(server,/registerBatchChangeApproval\(app,\{pool,verifyAgentIdentity:speedFixAgentIdentity,/);
 assert.match(server,/registerSpeedFix\(app,\{pool,requireSession,verifyAgentIdentity:speedFixAgentIdentity,history:speedHistory,/);
 const screen=readFileSync(new URL('../src/speed-report.jsx',import.meta.url),'utf8');
 assert.match(screen,/'\/api\/speed-fix\/request',\{method:'POST'/);assert.match(screen,/\['red','orange'\]\.includes\(r\.colour\)\?<button/);
 const admin={role:'super',permissions:{separateMisCredentials:true,misDesktopAccess:['Users & employees']}};
 const user={role:'super',permissions:{separateMisCredentials:true,misDesktopAccess:['Dashboard']}};
 assert.equal(misRequestAllowed(admin,{method:'POST',path:'/api/speed-fix/request'}),true);
 assert.equal(misRequestAllowed(user,{method:'POST',path:'/api/speed-fix/request'}),false);
 assert.equal(misRequestAllowed(admin,{method:'GET',path:'/api/speed-fix/requests'}),true);
 assert.equal(misRequestAllowed(admin,{method:'PUT',path:'/api/automation-centre/speed-fix/people'}),true);
 assert.equal(misRequestAllowed(user,{method:'PUT',path:'/api/automation-centre/speed-fix/people'}),false);
 assert.match(screen,/<FixProgress fix=\{popup\}/);assert.match(screen,/setShownFix\(d\.request\.id\)/);
});

// 12 Dec 2026: the agent's first two runs did the work and passed their tests, then publishing refused
// "erver/routes/bulk-card-scanning.mjs": git's output was trimmed before the paths were cut out of it.
test('the changed files are read whole from git status, first line included',()=>{
 const output=' M server/routes/bulk-card-scanning.mjs\n?? test/auto-save-issue-ids-outside-lock.test.mjs\nR  old name.mjs -> server/new.mjs\n?? "server/a b.mjs"\n M .speed-fix/summary.md\n';
 assert.deepEqual(porcelainFiles(output),['server/routes/bulk-card-scanning.mjs','test/auto-save-issue-ids-outside-lock.test.mjs','server/new.mjs','server/a b.mjs','.speed-fix/summary.md']);
 assert.deepEqual(porcelainFiles(' M server/x.mjs\r\n'),['server/x.mjs'],'a Windows line end');
 assert.deepEqual(porcelainFiles(''),[]);
 assert.equal(changedFilesProblem(porcelainFiles(output).slice(0,2)),'','the run of 12 Dec 2026 is allowed');
 const agent=readFileSync(new URL('../scripts/speed-fix-agent.mjs',import.meta.url),'utf8');
 assert.match(agent,/const files=porcelainFiles\(execFileSync\('git',\['status','--porcelain','--untracked-files=all'\]/,'not through the trimming sh()');
});

test('only a scan-open investigation reads the bounded health snapshot, independently of general context',async()=>{
 const r={action:'scan-open',actionName:'Open scan batch',start:10};
 let calls=0;
 const get=async(url,{signal})=>{
  calls++;
  assert.ok(signal instanceof AbortSignal);
  return {ok:true,json:async()=>({private:'unrelated',scanReading:{entryReadSteps:{
   reads:4,afterWarmup:{reads:2},slowest:[{cards:38,partial:false,steps:{'card-check':1273}}]
  }}})};
 };
 assert.equal(await scanEvidence({action:'auto-save'},get),'');
 const brief=agentBrief(r,{large:'x'.repeat(16000)},await scanEvidence(r,get));
 assert.equal(calls,1);
 assert.match(brief,/"card-check":1273/);
 assert.match(brief,/"afterWarmup":/);
 assert.doesNotMatch(brief,/unrelated/);
 for(const fail of [async()=>{throw Error('timeout')},async()=>({ok:false}),async()=>({ok:true,json:async()=>({})})]){
  assert.match(await scanEvidence(r,fail),/unavailable/);
 }
});

test('Telegram explains an unchanged review without including private working notes',()=>{
 const note=noFixNote('Only four reads were recorded. Need a slow full read.\nInternal test detail');
 const message=speedFixEndMessage({status:'no-fix',actionName:'Open scan batch',date:'2026-12-18',start:10,note});
 assert.match(message,/Need a slow full read/);
 assert.doesNotMatch(message,/Internal test detail/);
 assert.ok(noFixNote('x'.repeat(600)).length<=300);
 assert.match(noFixNote(''),/investigation log/);
});
