// Speed report, 12 Dec 2026 (owner): the hour by hour cells say whether each hour was faster (green) or slower (red)
// than the hour before; the Fix it pop-up shows the percentage done and left, the time left, and Claude's own working
// lines as they happen ("Reading …", "Editing …", "Running tests …"), read from its stream on GitHub.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {hourTrend,addCall,emptyFigures} from '../shared/speed-report.mjs';
import {fixProgress,WORK_MINUTES} from '../shared/speed-fix-steps.mjs';
import {registerSpeedFix,ACTIVITY_KEEP} from '../server/routes/speed-fix.mjs';
import {streamLines,streamTurn,readStream,streamState} from '../scripts/speed-fix-agent.mjs';
import {mkdtempSync,writeFileSync,appendFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const calls=(limit,list)=>list.reduce((f,ms)=>addCall(f,ms,limit),emptyFigures());

test('each hour against the hour before: 10 → 8 green, → 6 green, → 9 red, → 9 grey; empty hours are skipped',()=>{
 const hours={9:{'auto-save':calls(3000,[10000])},10:{'auto-save':calls(3000,[8000,8000])},12:{'auto-save':calls(3000,[6000])},13:{'auto-save':calls(3000,[9000])},14:{'auto-save':calls(3000,[9040])},15:{'auto-save':calls(3000,[8960])}};
 const t=hourTrend(hours,'auto-save');
 assert.equal(t.length,24);
 assert.deepEqual(t.map(h=>h.trend).slice(8,16),['none','first','better','none','better','worse','same','same']);
 assert.equal(t[10].changeMs,-2000);assert.equal(t[10].previousHour,9);
 // 11 had no calls: 12 is compared with 10.
 assert.equal(t[12].previousHour,10);assert.equal(t[12].previousMs,8000);
 assert.equal(t[13].changeMs,3000);
 // Equal to 0.1 s as shown on screen (9.0 and 9.0) is the same, not better or worse.
 assert.equal(t[14].averageMs,9040);assert.equal(t[15].trend,'same');
 assert.deepEqual(hourTrend({},'close').map(h=>h.trend),Array(24).fill('none'));
});

test('the percentage: only the work moves it (Claude, the tests, the release), never the waits; the time left has no night wait',()=>{
 const at=Date.parse('2026-12-12T13:50:00Z'),ago=m=>new Date(at-m*60000).toISOString(); // 19:20 IST
 assert.equal(WORK_MINUTES,85);
 const waiting=fixProgress({status:'waiting',stageAt:ago(3)},{now:at});
 assert.equal(waiting.percent,0);assert.equal(waiting.left,100);assert.equal(waiting.late,null);
 // No night window (owner, 12 Dec 2026): 7 minutes more for Claude to start, then 85 minutes of work.
 assert.equal(waiting.minutesLeft,92);assert.equal(waiting.workMinutesLeft,85);
 assert.deepEqual(fixProgress({status:'waiting',stageAt:ago(200)},{now:at}).late,{step:'waiting',minutes:200,usual:10});
 const working=fixProgress({status:'working',stageAt:ago(10)},{now:at});
 assert.equal(working.percent,11);assert.equal(working.workMinutesLeft,75);
 // A step never shows done before the next one starts.
 assert.equal(fixProgress({status:'working',stageAt:ago(90)},{now:at}).percent,22);
 assert.equal(fixProgress({status:'checks',stageAt:ago(10)},{now:at}).percent,35);
 // A fix left "ready" by the old night window counts as going live.
 assert.equal(fixProgress({status:'ready',stageAt:ago(20)},{now:at}).percent,70);
 assert.equal(fixProgress({status:'releasing',stageAt:ago(20)},{now:at}).percent,70);
 assert.deepEqual(fixProgress({status:'live'},{now:at}),{percent:100,left:0,minutesLeft:0,late:null});
 assert.equal(fixProgress({status:'failed'},{now:at}),null);
});

test('Claude\'s stream becomes the lines a person sees in Claude Code',()=>{
 const root='/home/runner/work/caliber-mis/caliber-mis';
 const lines=e=>streamLines(e,{root});
 assert.deepEqual(lines({type:'system',subtype:'init'}),[{kind:'say',text:'Claude started and is reading the brief.'}]);
 assert.deepEqual(lines({type:'assistant',message:{id:'m1',content:[
  {type:'thinking',thinking:'secret'},
  {type:'text',text:'  Found it:\n the page reads   every card. '},
  {type:'tool_use',name:'Read',input:{file_path:root+'/server/routes/scan-batches.mjs'}},
  {type:'tool_use',name:'Grep',input:{pattern:'readBatch',path:root+'/server'}},
  {type:'tool_use',name:'Edit',input:{file_path:root+'/server.mjs'}},
  {type:'tool_use',name:'Bash',input:{command:'node --test test/a.test.mjs'}},
  {type:'tool_use',name:'Bash',input:{command:'node scripts/speed-fix-agent.mjs note "Found the cause"'}},
  {type:'tool_use',name:'Bash',input:{command:'git diff --stat'}},
  {type:'tool_use',name:'TodoWrite',input:{todos:[{content:'Read code',status:'completed'},{content:'Write the test',activeForm:'Writing the test',status:'in_progress'}]}},
 ]}}),[
  {kind:'say',text:'Found it: the page reads every card.'},
  {kind:'read',text:'Reading server/routes/scan-batches.mjs'},
  {kind:'search',text:'Searching the code for "readBatch" in server'},
  {kind:'edit',text:'Editing server.mjs'},
  {kind:'test',text:'Running tests: node --test test/a.test.mjs'},
  {kind:'run',text:'Running: git diff --stat'},
  {kind:'plan',text:'Next: Writing the test'},
 ]);
 assert.deepEqual(lines({type:'user',message:{content:[{type:'tool_result',content:'# tests 3\n# pass 2\n# fail 1\n'}]}}),[{kind:'error',text:'Tests: 2 passed, 1 failed'}]);
 assert.deepEqual(lines({type:'user',message:{content:[{type:'tool_result',content:[{type:'text',text:'# pass 14\n# fail 0'}]}]}}),[{kind:'test',text:'Tests: 14 passed, 0 failed'}]);
 assert.deepEqual(lines({type:'user',message:{content:[{type:'tool_result',is_error:true,content:'File not found'}]}}),[{kind:'error',text:'That step did not work: File not found'}]);
 assert.deepEqual(lines({type:'user',message:{content:[{type:'tool_result',content:'ok'}]}}),[]);
 assert.deepEqual(lines({type:'result',subtype:'success',num_turns:31,duration_ms:1260000}),[{kind:'done',text:'Claude finished its work (31 steps, 21 min).'}]);
 assert.match(lines({type:'result',subtype:'error_max_turns',num_turns:80})[0].text,/step limit \(80 steps\)/);
 assert.ok(lines({type:'assistant',message:{content:[{type:'text',text:'x'.repeat(500)}]}})[0].text.length<=240);
 const seen=new Set();
 assert.equal(streamTurn({type:'assistant',message:{id:'a'}},seen),1);assert.equal(streamTurn({type:'assistant',message:{id:'a'}},seen),1);
 assert.equal(streamTurn({type:'user'},seen),1);assert.equal(streamTurn({type:'assistant',message:{id:'b'}},seen),2);
});

test('the relay reads the stream file as it grows, whole lines only, from where it stopped',()=>{
 const file=join(mkdtempSync(join(tmpdir(),'speed-fix-')),'stream.jsonl'),state=streamState();
 assert.deepEqual(readStream(state,file),[]);
 writeFileSync(file,'{"type":"system","subtype":"init"}\n{"type":"assistant","message":{"id":"a","content":[{"type":"text","text":"Hal');
 assert.deepEqual(readStream(state,file).map(l=>l.text),['Claude started and is reading the brief.']);
 appendFileSync(file,'f done"}]}}\nnot json\n');
 const next=readStream(state,file);
 assert.deepEqual(next.map(l=>[l.kind,l.text]),[['say','Half done']]);assert.ok(Date.parse(next[0].at));
 assert.equal(state.turns,1);assert.deepEqual(readStream(state,file),[]);
});

test('the agent sends Claude\'s lines; the pop-up reads them with the percentage; other requests only the last line',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`CREATE TABLE app_settings(setting_key TEXT PRIMARY KEY,setting_value JSONB,updated_at TIMESTAMPTZ);CREATE TABLE mis_telegram_links(login_name TEXT,chat_id TEXT);CREATE TABLE mis_telegram_outbox(id SERIAL PRIMARY KEY,event_key TEXT UNIQUE,chat_id TEXT,message TEXT);`);
 let tail=Promise.resolve();
 const pool={query:(q,a)=>db.query(q,a),connect:async()=>{const before=tail;let done;tail=new Promise(r=>done=r);await before;return {query:(q,a)=>db.query(q,a),release(){done();}};}};
 const clock={at:Date.parse('2026-12-12T07:00:00Z')};
 const hours={10:{'auto-save':calls(3000,[...Array(8).fill(1000),9000,9000])}};
 const app=express();app.use(express.json());
 const requireSession=(req,res,next)=>{const login=req.headers['x-login'];if(!login)return res.status(401).json({error:'Sign in.'});req.session={login,name:login.toUpperCase()};next();};
 registerSpeedFix(app,{pool,requireSession,verifyAgentIdentity:async tok=>tok==='agent'?{run_id:'1'}:Promise.reject(Object.assign(new Error('no'),{status:401})),history:{day:async()=>hours},now:()=>clock.at});
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.on('listening',r));t.after(()=>server.close());
 const call=async(path,{login,token,body,method='POST'}={})=>{const r=await fetch(`http://127.0.0.1:${server.address().port}${path}`,{method,headers:{'Content-Type':'application/json',...(login?{'x-login':login}:{}),...(token?{Authorization:'Bearer '+token}:{})},body:method==='POST'?JSON.stringify(body||{}):undefined});return {code:r.status,...await r.json()};};
 const asked=await call('/api/speed-fix/request',{login:'anoop',body:{date:'2026-12-12',start:10,action:'auto-save'}});
 const id=asked.request.id;
 assert.equal(asked.request.progress.percent,0);
 // Only the agent may send lines.
 assert.equal((await call('/api/speed-fix/progress',{token:'nope',body:{id,activity:[{text:'x'}]}})).code,401);
 await call('/api/speed-fix/claim',{token:'agent'});
 clock.at+=10*60000;
 const sent=await call('/api/speed-fix/progress',{token:'agent',body:{id,turns:7,activity:[
  {at:'2026-12-12T07:05:00Z',kind:'read',text:'Reading server/routes/log-book.mjs'},{kind:'nonsense',text:'Thinking out loud'},{kind:'say',text:'   '}]}});
 assert.equal(sent.code,200);assert.equal(sent.activity,2);
 assert.equal((await call('/api/speed-fix/progress',{token:'agent',body:{id:'nope',activity:[{text:'x'}]}})).code,404);
 // The list of requests is not written for working lines: its updates are unchanged.
 const plain=(await call('/api/speed-fix/requests',{login:'anoop',method:'GET'})).requests[0];
 assert.equal(plain.activity,undefined);
 assert.deepEqual(plain.live,{text:'Thinking out loud',at:new Date(clock.at).toISOString(),turns:7,lines:2});
 assert.equal(plain.status,'working');assert.equal(plain.progress.percent,11);
 const shown=(await call('/api/speed-fix/requests?id='+id,{login:'anoop',method:'GET'})).requests[0];
 assert.deepEqual(shown.activity.map(l=>[l.kind,l.text]),[['read','Reading server/routes/log-book.mjs'],['say','Thinking out loud']]);
 assert.equal(shown.activity[0].at,'2026-12-12T07:05:00.000Z');
 // Kept: the last ACTIVITY_KEEP lines.
 await call('/api/speed-fix/progress',{token:'agent',body:{id,activity:Array.from({length:ACTIVITY_KEEP},(_,i)=>({kind:'run',text:'line '+i}))}});
 const full=(await call('/api/speed-fix/requests?id='+id,{login:'anoop',method:'GET'})).requests[0];
 assert.equal(full.activity.length,ACTIVITY_KEEP);assert.equal(full.activity.at(-1).text,'line '+(ACTIVITY_KEEP-1));assert.equal(full.live.turns,7);
 // A text update with lines still adds the update.
 await call('/api/speed-fix/progress',{token:'agent',body:{id,text:'Found the cause.',activity:[{kind:'say',text:'Found it'}]}});
 const after=(await call('/api/speed-fix/requests',{login:'anoop',method:'GET'})).requests[0];
 assert.equal(after.updates.at(-1).text,'Found the cause.');assert.equal(after.live.text,'Found it');
 // Once it has ended no more lines are kept.
 await call('/api/speed-fix/finish',{token:'agent',body:{id,status:'no-fix',note:'Nothing safe.'}});
 await call('/api/speed-fix/progress',{token:'agent',body:{id,activity:[{kind:'say',text:'late line'}]}});
 const ended=(await call('/api/speed-fix/requests?id='+id,{login:'anoop',method:'GET'})).requests[0];
 assert.equal(ended.activity.at(-1).text,'Found it');assert.equal(ended.progress,null);
});

test('on screen: the pop-up is drawn on the page, read every 10 s with its lines; the hour cells use the trend',()=>{
 const screen=readFileSync(new URL('../src/speed-report.jsx',import.meta.url),'utf8');
 assert.match(screen,/createPortal\(popup,document\.body\)/);
 assert.match(screen,/'\/api\/speed-fix\/requests'\+\(shownFix\?'\?id='\+encodeURIComponent\(shownFix\):''\)/);
 assert.match(screen,/shownFix\?setInterval\(read,10000\)/);
 assert.match(screen,/<LiveFeed fix=\{fix\}\/>/);assert.match(screen,/<ProgressBar fix=\{fix\}\/>/);
 assert.match(screen,/hourTrend\(hours,a\.key\)/);assert.match(screen,/'sr-cell sr-trend '\+t\.trend/);
 const css=readFileSync(new URL('../src/speed-report.css',import.meta.url),'utf8');
 assert.match(css,/td\.sr-trend\.better\{background:#cdeed5!important/);assert.match(css,/td\.sr-trend\.worse\{background:#ffd0d0!important/);
 assert.match(css,/\.sr-modal\{color:#1d2330/);assert.match(css,/:root\[data-theme="dark"\] \.speed-report\{background:#241d27/);
 const script=readFileSync(new URL('../scripts/speed-fix-agent.mjs',import.meta.url),'utf8');
 assert.match(script,/const step=\{claim,note,relay,show,publish,finish,release\}/);
});
