// Fix it on the Speed report (owner, 12 Dec 2026): a user asks, an AI agent on GitHub prepares the speed fix,
// Mohit Chadda or Dhruv taps Approve on Telegram, then it is merged and released.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {registerSpeedFix,SPEED_FIX_DAILY} from '../server/routes/speed-fix.mjs';
import {registerBatchChangeApproval} from '../server/routes/batch-change-approval.mjs';
import {addCall,emptyFigures} from '../shared/speed-report.mjs';
import {changedFilesProblem,checksState,agentBrief} from '../scripts/speed-fix-agent.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';

const calls=(limit,list)=>list.reduce((f,ms)=>addCall(f,ms,limit),emptyFigures());
async function setup(){
 const db=new PGlite();
 await db.exec(`CREATE TABLE app_settings(setting_key TEXT PRIMARY KEY,setting_value JSONB,updated_at TIMESTAMPTZ);CREATE TABLE mis_telegram_links(login_name TEXT,chat_id TEXT);INSERT INTO mis_telegram_links VALUES('mohitchadda','111'),('dhruv','222');`);
 let tail=Promise.resolve();
 const pool={query:(q,a)=>db.query(q,a),connect:async()=>{const before=tail;let done;tail=new Promise(r=>done=r);await before;return {query:(q,a)=>db.query(q,a),release(){done();}};}};
 const clock={at:Date.parse('2026-12-12T07:00:00Z')};
 // 10:00–12:00 IST: auto-save red, open VLB batch green, scan list orange.
 const hours={10:{'auto-save':calls(3000,[...Array(8).fill(1000),9000,9000]),'vlb-open':calls(3000,Array(10).fill(900)),'scan-list':calls(2000,Array(10).fill(1900))}};
 const app=express();app.use(express.json());
 const requireSession=(req,res,next)=>{const login=req.headers['x-login'];if(!login)return res.status(401).json({error:'Sign in.'});req.session={login,name:login.toUpperCase()};next();};
 const agentIdentity=async t=>t==='agent'?{run_id:'55'}:Promise.reject(Object.assign(new Error('no'),{status:401}));
 const audits=[];
 registerSpeedFix(app,{pool,requireSession,verifyAgentIdentity:agentIdentity,history:{day:async()=>hours},context:async()=>({speedRule:{figures:[]}}),now:()=>clock.at,audit:(req,e)=>audits.push(e)});
 const sent=[];
 registerBatchChangeApproval(app,{pool,verifyAgentIdentity:agentIdentity,verifyReleaseIdentity:async()=>{throw new Error('no')},verifyPrIdentity:async()=>{throw Object.assign(new Error('no'),{status:401})},
  sendButtons:async(chat,text,buttons)=>{sent.push({chat,text,buttons});return true;},now:()=>clock.at});
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.on('listening',r));
 const call=async(path,{login,token,body,method='POST'}={})=>{const r=await fetch(`http://127.0.0.1:${server.address().port}${path}`,{method,headers:{'Content-Type':'application/json',...(login?{'x-login':login}:{}),...(token?{Authorization:'Bearer '+token}:{})},body:method==='POST'?JSON.stringify(body||{}):undefined});return {code:r.status,...await r.json()};};
 return {call,clock,sent,audits,close:async()=>{server.close();await db.close();}};
}

test('a user asks once per slow action; only a red or orange action; five a day; the agent takes one at a time',async t=>{
 const s=await setup();t.after(s.close);
 assert.equal((await s.call('/api/speed-fix/request',{body:{date:'2026-12-12',start:10,action:'auto-save'}})).code,401);
 assert.equal((await s.call('/api/speed-fix/request',{login:'anoop',body:{date:'2026-12-12',start:10,action:'vlb-open'}})).code,409);
 assert.equal((await s.call('/api/speed-fix/request',{login:'anoop',body:{date:'2026-12-12',start:11,action:'auto-save'}})).code,400);
 const first=await s.call('/api/speed-fix/request',{login:'anoop',body:{date:'2026-12-12',start:10,action:'auto-save'}});
 assert.equal(first.request.status,'waiting');assert.equal(first.request.requestedBy,'ANOOP');assert.equal(first.request.colour,'red');
 // The same slow action again: told it is already in hand, no second request.
 const again=await s.call('/api/speed-fix/request',{login:'dhruv',body:{date:'2026-12-12',start:10,action:'auto-save'}});
 assert.equal(again.already,true);assert.equal(again.request.id,first.request.id);
 assert.equal((await s.call('/api/speed-fix/request',{login:'anoop',body:{date:'2026-12-12',start:10,action:'scan-list'}})).request.colour,'orange');
 assert.equal(s.audits.length,2);
 // The agent: only with its identity; takes the oldest; one at a time.
 assert.equal((await s.call('/api/speed-fix/claim',{token:'nope'})).code,401);
 const taken=await s.call('/api/speed-fix/claim',{token:'agent'});
 assert.equal(taken.request.id,first.request.id);assert.equal(taken.request.status,'working');assert.deepEqual(taken.context,{speedRule:{figures:[]}});
 assert.equal((await s.call('/api/speed-fix/claim',{token:'agent'})).request,null);
 await s.call('/api/speed-fix/finish',{token:'agent',body:{id:first.request.id,status:'pr',prNumber:812,summary:'Reads the entry once.'}});
 const list=(await s.call('/api/speed-fix/requests',{login:'anoop',method:'GET'})).requests;
 assert.deepEqual(list.map(r=>[r.action,r.status,r.prNumber]),[['scan-list','waiting',null],['auto-save','pr',812]]);
 assert.equal((await s.call('/api/speed-fix/claim',{token:'agent'})).request.action,'scan-list');
 // A run that never reports back is marked failed after 3 hours.
 s.clock.at+=3*3600000+1;
 assert.equal((await s.call('/api/speed-fix/requests',{login:'anoop',method:'GET'})).requests[0].status,'working');
 await s.call('/api/speed-fix/claim',{token:'agent'});
 assert.equal((await s.call('/api/speed-fix/requests',{login:'anoop',method:'GET'})).requests[0].status,'failed');
 // Five a day, all users together.
 await s.call('/api/speed-fix/finish',{token:'agent',body:{id:first.request.id,status:'live'}});
 let made=2;
 while(made<SPEED_FIX_DAILY){const r=await s.call('/api/speed-fix/request',{login:'anoop',body:{date:'2026-12-12',start:10,action:'auto-save'}});assert.equal(r.request.status,'waiting');await s.call('/api/speed-fix/finish',{token:'agent',body:{id:r.request.id,status:'no-fix'}});made++;}
 const sixth=await s.call('/api/speed-fix/request',{login:'anoop',body:{date:'2026-12-12',start:10,action:'auto-save'}});
 assert.equal(sixth.code,429);assert.match(sixth.error,/5 fixes were already asked for today/);
});

test('every AI fix asks Mohit Chadda or Dhruv on Telegram, marked as an AI speed fix, for the pull request it names',async t=>{
 const s=await setup();t.after(s.close);
 const ask={headSha:'c'.repeat(40),title:'AI speed fix: Card auto-save',askedBy:'ANOOP',files:['server.mjs'],runUrl:'https://github.com/x/y/actions/runs/1'};
 assert.equal((await s.call('/api/batch-approval/request',{token:'agent',body:ask})).code,400);
 const asked=await s.call('/api/batch-approval/request',{token:'agent',body:{...ask,prNumber:812}});
 assert.equal(asked.status,'awaiting');
 assert.deepEqual(s.sent.map(m=>m.chat).sort(),['111','222']);
 assert.match(s.sent[0].text,/🤖 <b>AI speed fix<\/b> · 📋 <b>PR #812<\/b>/);
 assert.match(s.sent[0].text,/Files changed \(1\)/);assert.match(s.sent[0].text,/merged and goes live at once/);
});

test('the agent may change app code and tests only, never the gates; checks must all pass',()=>{
 assert.equal(changedFilesProblem(['server.mjs','server/routes/vlb-batches.mjs','test/vlb-x.test.mjs','src/a.jsx','shared/b.mjs']),'');
 for(const f of ['.github/workflows/ci.yml','scripts/merge-and-release.sh','package.json','shared/batch-change-files.mjs','server/routes/speed-fix.mjs','test/speed-gate.test.mjs','server/services/github-oidc.mjs','server.mjs.bak','docs/x.md'])
  assert.match(changedFilesProblem([f]),/may not change/,f);
 const ok=n=>({name:n,status:'COMPLETED',conclusion:'SUCCESS'});
 assert.equal(checksState([ok('build'),ok('logbook-layout'),ok('Record the code these checks passed')]),'passed');
 assert.equal(checksState([ok('build')]),'waiting');
 assert.equal(checksState([ok('build'),{name:'logbook-layout',status:'IN_PROGRESS'}]),'waiting');
 assert.equal(checksState([{name:'build',status:'COMPLETED',conclusion:'FAILURE'}]),'failed: build');
 const brief=agentBrief({actionName:'Card auto-save',date:'2026-12-12',start:10,colour:'red',requestedBy:{name:'ANOOP'},figures:{count:10,averageMs:2600,maxMs:9000,within:8,fast:8,limitMs:3000}},{speedRule:{}});
 assert.match(brief,/10:00–12:00/);assert.match(brief,/80% inside the 3\.0 s limit/);assert.match(brief,/Never remove a check, a rule or a refusal/);
 assert.match(brief,/Do not commit, push or open a pull request/);assert.match(brief,/\.speed-fix\/summary\.md/);
});

test('the agent workflow runs from main with the Claude secret, and Fix it is wired on screen and on the server',()=>{
 const wf=readFileSync(new URL('../.github/workflows/speed-fix-agent.yml',import.meta.url),'utf8');
 assert.match(wf,/cron: '\*\/10 \* \* \* \*'/);assert.match(wf,/if: github\.ref == 'refs\/heads\/main'/);assert.match(wf,/id-token: write/);
 assert.match(wf,/uses: anthropics\/claude-code-action@v1/);assert.match(wf,/secrets\.CLAUDE_CODE_OAUTH_TOKEN/);assert.match(wf,/secrets\.ANTHROPIC_API_KEY/);
 for(const step of ['claim','publish','finish'])assert.match(wf,new RegExp(`node scripts/speed-fix-agent\\.mjs ${step}`));
 assert.match(wf,/cancel-in-progress: false/);
 const server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 assert.match(server,/workflowFile:'speed-fix-agent\.yml'\}\);/);
 assert.match(server,/registerBatchChangeApproval\(app,\{pool,verifyAgentIdentity:speedFixAgentIdentity,/);
 assert.match(server,/registerSpeedFix\(app,\{pool,requireSession,verifyAgentIdentity:speedFixAgentIdentity,history:speedHistory,/);
 const screen=readFileSync(new URL('../src/speed-report.jsx',import.meta.url),'utf8');
 assert.match(screen,/'\/api\/speed-fix\/request',\{method:'POST'/);assert.match(screen,/\['red','orange'\]\.includes\(r\.colour\)\?<button/);
 const admin={role:'super',permissions:{separateMisCredentials:true,misDesktopAccess:['Users & employees']}};
 const user={role:'super',permissions:{separateMisCredentials:true,misDesktopAccess:['Dashboard']}};
 assert.equal(misRequestAllowed(admin,{method:'POST',path:'/api/speed-fix/request'}),true);
 assert.equal(misRequestAllowed(user,{method:'POST',path:'/api/speed-fix/request'}),false);
 assert.equal(misRequestAllowed(admin,{method:'GET',path:'/api/speed-fix/requests'}),true);
});
