// Owner, 12 Dec 2026: a change to MIS batch work goes live only after Mohit Chadda, Dhruv, Stupal or Anoop taps Approve on Telegram.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {readFileSync} from 'node:fs';
import {generateKeyPairSync,sign} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {isBatchChangeFile,batchChangeFiles} from '../shared/batch-change-files.mjs';
import {createGithubOidcVerifier} from '../server/services/github-oidc.mjs';
import {registerBatchChangeApproval,BATCH_APPROVER_LOGINS,batchApprovalMessage,TELEGRAM_TEXT_LIMIT,TELEGRAM_SEND_LIMIT} from '../server/routes/batch-change-approval.mjs';
import {askedBy,batchCommits,describe,loginFromEmail,summarise} from '../scripts/batch-change-approval.mjs';

const HEAD='a'.repeat(40),OTHER='b'.repeat(40);

test('batch work is decided by the files a change touches; reports, tests and documents are not batch work',()=>{
 for(const file of ['server/routes/vlb-batches.mjs','server/rules/vlb-waiting-scans.mjs','server/routes/bulk-card-scanning.mjs','server/services/scan-duplicates.mjs',
  'shared/scan-auto-save.mjs','shared/log-book-transfers.mjs','src/bulk-card-scanning.jsx','src/elb-batch-manual.jsx','shared/drill-log-book.mjs',
  'server/services/gemini-card-reader.mjs','shared/trip-card-rules.mjs','server/rules/batch-machine-answers.mjs','src\\log-book-form.jsx'])
  assert.equal(isBatchChangeFile(file),true,file);
 for(const file of ['server.mjs','test/vlb-two-stage.test.mjs','docs/VLB-guide.pdf','src/vlb-batch-reports.jsx','shared/batch-status-report.mjs',
  'src/log-book-dashboard.jsx','server/routes/batch-change-approval.mjs','shared/batch-change-files.mjs','src/attendance-report.jsx','server/routes/payroll.mjs','README.md'])
  assert.equal(isBatchChangeFile(file),false,file);
 assert.deepEqual(batchChangeFiles(['server/routes/vlb-batches.mjs','server.mjs','server/routes/vlb-batches.mjs']),['server/routes/vlb-batches.mjs']);
});

test('who asked is read from the pull request description; commits that change batch files are picked from git log',()=>{
 assert.equal(askedBy('## Why\nfaster\n\nAsked by: Mohit Chadda\n'),'Mohit Chadda');
 assert.equal(askedBy('**Asked by:** Dhruv'),'Dhruv');
 assert.equal(askedBy('asked by:   Site team Sasti '),'Site team Sasti');
 assert.equal(askedBy('No name here'),'');
 assert.equal(askedBy('Asked by:'),'');
 const log=[`${OTHER}\tSecond: report only`,'src/vlb-batch-reports.jsx','',`${HEAD}\tFirst: batch page`,'server/routes/vlb-batches.mjs','test/x.test.mjs',''].join('\n');
 assert.deepEqual(batchCommits(log),[{sha:HEAD,subject:'First: batch page',files:['server/routes/vlb-batches.mjs']}]);
});

test('the pull request identity is accepted only from the approval workflow on a pull request ref of this repository',async()=>{
 const repository='caliberaitech783-beep/caliber-mis',NOW=Date.parse('2026-12-12T10:00:00Z');
 const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 const jwk={...publicKey.export({format:'jwk'}),kid:'k1',alg:'RS256',use:'sig'};
 const b64=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
 const jwt=claims=>{const unsigned=`${b64({alg:'RS256',kid:'k1'})}.${b64({iss:'https://token.actions.githubusercontent.com',aud:'pulse-ii-release',repository,exp:NOW/1000+300,iat:NOW/1000,...claims})}`;return `${unsigned}.${sign('RSA-SHA256',Buffer.from(unsigned),privateKey).toString('base64url')}`;};
 const verify=createGithubOidcVerifier({audience:'pulse-ii-release',repository,workflowFile:'batch-change-approval.yml',refPattern:/^refs\/pull\/\d+\/merge$/,now:()=>NOW,fetchImpl:async()=>({ok:true,json:async()=>({keys:[jwk]})})});
 const pr=ref=>({ref,workflow_ref:`${repository}/.github/workflows/batch-change-approval.yml@${ref}`});
 assert.equal((await verify(jwt(pr('refs/pull/805/merge')))).ref,'refs/pull/805/merge');
 for(const claims of [pr('refs/heads/main'),pr('refs/heads/feature'),{...pr('refs/pull/805/merge'),repository:'someone/fork'},
  {ref:'refs/pull/805/merge',workflow_ref:`${repository}/.github/workflows/ci.yml@refs/pull/805/merge`},
  {ref:'refs/pull/805/merge',workflow_ref:`${repository}/.github/workflows/batch-change-approval.yml@refs/pull/9/merge`}])
  await assert.rejects(verify(jwt(claims)),/accepted only/,JSON.stringify(claims));
});

async function setup({links=[['mohitchadda','111'],['dhruv','222'],['sitemis','333']],send=null}={}){
 const db=new PGlite();
 await db.exec(`CREATE TABLE app_settings(setting_key TEXT PRIMARY KEY,setting_value JSONB,updated_at TIMESTAMPTZ);
  CREATE TABLE mis_telegram_links(login_name TEXT,chat_id TEXT);`);
 for(const [login,chat] of links)await db.query('INSERT INTO mis_telegram_links VALUES($1,$2)',[login,chat]);
 let tail=Promise.resolve();
 const pool={query:(q,a)=>db.query(q,a),connect:async()=>{const before=tail;let done;tail=new Promise(r=>done=r);await before;return {query:(q,a)=>db.query(q,a),release(){done();}};}};
 const clock={now:Date.parse('2026-12-12T05:00:00Z')},sent=[],audits=[];
 const identity=token=>{
  if(token==='release')return {kind:'release',claims:{run_id:'900',actor:'caliberaitech783-beep'}};
  const pr=/^pr(\d+)$/.exec(token)?.[1];
  return pr?{kind:'pr',claims:{ref:`refs/pull/${pr}/merge`,run_id:'800',actor:'caliberaitech783-beep'}}:null;
 };
 const app=express();app.use(express.json());
 const approval=registerBatchChangeApproval(app,{pool,now:()=>clock.now,
  verifyReleaseIdentity:async t=>identity(t)?.kind==='release'?identity(t).claims:Promise.reject(Object.assign(new Error('no'),{status:401})),
  verifyPrIdentity:async t=>identity(t)?.kind==='pr'?identity(t).claims:Promise.reject(Object.assign(new Error('Releases are accepted only from main.'),{status:401})),
  sendButtons:send||(async(chat,text,buttons)=>{sent.push({chat,text,buttons});return true;}),audit:(req,entry)=>audits.push(entry)});
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.on('listening',r));
 const call=async(token,path,body={})=>{const r=await fetch(`http://127.0.0.1:${server.address().port}${path}`,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});return {status:r.status,...await r.json()};};
 return {db,approval,call,sent,audits,clock,close:async()=>{server.close();await db.close();}};
}
const ask=(extra={})=>({headSha:HEAD,title:'Open a VLB batch within 3 s',askedBy:'Mohit Chadda',files:['server/routes/vlb-batches.mjs'],runUrl:'https://github.com/x/y/actions/runs/1',...extra});

test('a pull request asks once; only Mohit Chadda, Dhruv, Stupal or Anoop can approve; the approval is for that commit and every release sees it',async t=>{
 const s=await setup();t.after(s.close);
 const first=await s.call('pr805','/api/batch-approval/request',ask());
 assert.equal(first.status,'awaiting');
 // Sent to the approvers' Telegram chats only, never to another linked login.
 assert.deepEqual(s.sent.map(m=>m.chat).sort(),['111','222']);
 assert.match(s.sent[0].text,/PR #805<\/b> — Open a VLB batch within 3 s/);
 assert.match(s.sent[0].text,/Mohit Chadda/);assert.match(s.sent[0].text,/vlb-batches\.mjs/);
 assert.deepEqual(s.sent[0].buttons[0].map(b=>b.callback_data),[`bca:${first.id}:a`,`bca:${first.id}:r`]);
 // Asking again for the same commit (a re-run) does not send it again.
 assert.equal((await s.call('pr805','/api/batch-approval/request',ask())).id,first.id);
 assert.equal(s.sent.length,2);
 assert.equal((await s.call('pr805','/api/batch-approval/status',{id:first.id})).status,'awaiting');
 // A tap from anyone else changes nothing.
 assert.match((await s.approval.handleTelegramCallback({data:`bca:${first.id}:a`,logins:['sitemis']})).answer,/Only Mohit Chadda, Dhruv, Stupal or Anoop/);
 assert.equal((await s.call('pr805','/api/batch-approval/status',{id:first.id})).status,'awaiting');
 assert.match((await s.approval.handleTelegramCallback({data:`bca:${first.id}:a`,logins:['Dhruv']})).answer,/Approved by dhruv/);
 assert.deepEqual(await s.call('pr805','/api/batch-approval/status',{id:first.id}),{status:'approved',by:'dhruv',at:new Date(s.clock.now).toISOString()});
 // The second tap is told it is already decided.
 assert.match((await s.approval.handleTelegramCallback({data:`bca:${first.id}:r`,logins:['mohitchadda']})).answer,/Already approved by dhruv/);
 // The same commit asked again (by the release, say) is approved at once.
 const again=await s.call('release','/api/batch-approval/request',ask({title:'Release of main'}));
 assert.equal(again.status,'approved');assert.equal(again.by,'dhruv');assert.equal(s.sent.length,2);
 // Only the release reads the approved commits.
 assert.equal((await s.call('pr805','/api/batch-approval/approved-heads')).status,403);
 const heads=await s.call('release','/api/batch-approval/approved-heads');
 assert.deepEqual(heads.heads.map(h=>[h.sha,h.pr,h.by]),[[HEAD,805,'dhruv']]);
 assert.equal(s.audits.length,1);
});

test('Reject stops it; no tap within 20 minutes expires it; a new commit asks again; nobody linked means no approval can be asked',async t=>{
 const s=await setup();t.after(s.close);
 const a=await s.call('pr806','/api/batch-approval/request',ask());
 await s.approval.handleTelegramCallback({data:`bca:${a.id}:r`,logins:['mohitchadda']});
 assert.equal((await s.call('pr806','/api/batch-approval/status',{id:a.id})).status,'rejected');
 const b=await s.call('pr806','/api/batch-approval/request',ask({headSha:OTHER}));
 assert.notEqual(b.id,a.id);assert.equal(b.status,'awaiting');
 s.clock.now+=21*60000;
 assert.equal((await s.call('pr806','/api/batch-approval/status',{id:b.id})).status,'expired');
 assert.match((await s.approval.handleTelegramCallback({data:`bca:${b.id}:a`,logins:['dhruv']})).answer,/no longer|closed|expired/i);
 assert.equal((await s.call('release','/api/batch-approval/approved-heads')).heads.length,0);
 // A request without a commit or without a batch file is refused; an unknown caller too.
 assert.equal((await s.call('pr806','/api/batch-approval/request',ask({headSha:'nope'}))).status,400);
 assert.equal((await s.call('pr806','/api/batch-approval/request',ask({files:[]}))).status,400);
 assert.equal((await s.call('stranger','/api/batch-approval/request',ask())).status,401);
 const none=await setup({links:[['sitemis','333']]});t.after(none.close);
 const refused=await none.call('pr807','/api/batch-approval/request',ask());
 assert.equal(refused.status,503);assert.match(refused.error,/None of Mohit Chadda, Dhruv, Stupal and Anoop has Telegram linked/);
 assert.deepEqual(BATCH_APPROVER_LOGINS,['mohitchadda','dhruv','stupal','anoop']);
 // 19 Dec 2026: Stupal and Anoop approve too; each gets the request in their own Telegram and their tap decides.
 for(const [login,chat] of [['stupal','444'],['anoop','555']]){
  const added=await setup({links:[[login,chat]]});t.after(added.close);
  const asked=await added.call('pr805','/api/batch-approval/request',ask());
  assert.equal(asked.status,'awaiting');assert.equal(asked.sentTo,1);
  assert.match((await added.approval.handleTelegramCallback({data:`bca:${asked.id}:a`,logins:[login]})).answer,new RegExp(`Approved by ${login}`));
 }
 assert.equal(isBatchChangeFile('server/routes/batch-change-approval.mjs'),false);
});

test('a batch change merged without approval is shown commit by commit when the release asks',()=>{
 const text=batchApprovalMessage({kind:'release',head:HEAD,askedBy:'',files:['server/routes/vlb-batches.mjs'],commits:[{sha:OTHER,subject:'Pushed straight to <main>'}],actor:'bot'});
 assert.match(text,/nobody approved/);assert.match(text,/bbbbbbb<\/code> Pushed straight to &lt;main&gt;/);assert.match(text,/Approve = release main/);
});

test('the pull request check and the release step are wired to the script, with a GitHub identity',()=>{
 const check=readFileSync(new URL('../.github/workflows/batch-change-approval.yml',import.meta.url),'utf8');
 assert.match(check,/pull_request:\s*\n\s*branches: \[main\]/);assert.match(check,/types: \[opened, synchronize, reopened, edited, ready_for_review\]/);
 assert.match(check,/id-token: write/);assert.match(check,/node scripts\/batch-change-approval\.mjs pr/);assert.match(check,/fetch-depth: 0/);
 const release=readFileSync(new URL('../.github/workflows/main_caliber-mis-783.yml',import.meta.url),'utf8');
 const plan=release.slice(release.indexOf('  plan:'),release.indexOf('\n  full_tests:'));
 assert.match(plan,/id-token: write/);assert.match(plan,/echo "LIVE_COMMIT=\$LIVE_COMMIT" >> "\$GITHUB_ENV"/);
 assert.match(plan,/name: Batch changes approved on Telegram\s*\n\s*if: steps\.window\.outputs\.deploy == 'true'\s*\n\s*run: node scripts\/batch-change-approval\.mjs release/);
 const server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 assert.match(server,/workflowFile:'batch-change-approval\.yml',refPattern:\/\^refs\\\/pull\\\/\\d\+\\\/merge\$\//);
 assert.match(server,/\(await batchChangeApproval\.handleTelegramCallback\(input\)\)\?\?/);
});

test('the release passes approved batch commits, asks for one pushed straight to main, and stops on Reject',{timeout:60000},async t=>{
 const {mkdtempSync,writeFileSync,mkdirSync}=await import('node:fs');
 const {tmpdir}=await import('node:os');const {join}=await import('node:path');const {execFileSync,spawn}=await import('node:child_process');
 const dir=mkdtempSync(join(tmpdir(),'batch-gate-'));
 const git=(...a)=>execFileSync('git',a,{cwd:dir,encoding:'utf8'}).trim();
 git('init','-q','-b','main');git('config','user.email','t@example.invalid');git('config','user.name','t');git('config','core.autocrlf','false');
 const commit=(file,text,subject)=>{mkdirSync(join(dir,file,'..'),{recursive:true});writeFileSync(join(dir,file),text);git('add','.');git('commit','-qm',subject);return git('rev-parse','HEAD');};
 const live=commit('README.md','x','live version');
 const approved=commit('server/routes/vlb-batches.mjs','a','PR 805: batch page');
 commit('src/attendance-report.jsx','r','report change');
 // The fake Pulse-II and GitHub identity.
 const state={heads:[approved],asked:[],answer:'approved'};
 const app=express();app.use(express.json());
 app.get('/token',(req,res)=>res.json({value:'release'}));
 app.post('/api/batch-approval/approved-heads',(req,res)=>res.json({heads:state.heads.map(sha=>({sha}))}));
 app.post('/api/batch-approval/request',(req,res)=>{state.asked.push(req.body);res.json({status:'awaiting',id:'0123456789abcdef'});});
 app.post('/api/batch-approval/status',(req,res)=>res.json({status:state.answer,by:'mohitchadda'}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.on('listening',r));t.after(()=>server.close());
 const base=`http://127.0.0.1:${server.address().port}`;
 const run=()=>new Promise(resolve=>{
  const child=spawn(process.execPath,[new URL('../scripts/batch-change-approval.mjs',import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/,''),'release'],{cwd:dir,
   env:{...process.env,LIVE_COMMIT:live,RELEASE_COMMIT:git('rev-parse','HEAD'),BATCH_APPROVAL_BASE_URL:base,ACTIONS_ID_TOKEN_REQUEST_URL:base+'/token?x=1',ACTIONS_ID_TOKEN_REQUEST_TOKEN:'t',BATCH_APPROVAL_POLL_MS:'10',BATCH_APPROVAL_WAIT_MS:'2000',GITHUB_STEP_SUMMARY:'',BATCH_APPROVAL_NO_GITHUB:'1'}});
  let out='';child.stdout.on('data',d=>out+=d);child.stderr.on('data',d=>out+=d);child.on('close',code=>resolve({code,out}));
 });
 let r=await run();
 assert.equal(r.code,0,r.out);assert.match(r.out,/all 1 batch commit\(s\) since the live version were approved/);assert.equal(state.asked.length,0);
 // Pushed straight to main, after the approved pull request: asked for main itself, with that commit named.
 git('config','user.name','Umakant Shinde');git('config','user.email','140054488+Umakant35@users.noreply.github.com');
 const direct=commit('shared/scan-auto-save.mjs','d','direct push to main\n\nQuestion: 2nd shift closing <not> shown in 3rd shift opening\nAsked by: Dhruv\nFix: read the approved card first');
 r=await run();
 assert.equal(r.code,0,r.out);assert.match(r.out,/1 batch commit\(s\) on main were not approved/);assert.match(r.out,/Release: approved by mohitchadda/);
 assert.equal(state.asked.length,1);assert.equal(state.asked[0].headSha,direct);assert.deepEqual(state.asked[0].commits.map(c=>c.sha),[direct]);
 assert.deepEqual(state.asked[0].files,['shared/scan-auto-save.mjs']);
 // Who made it, who asked, the question and the fix go with the request (owner, 12 Dec 2026).
 const sent=state.asked[0],c=sent.commits[0];
 assert.equal(c.author,'Umakant Shinde');assert.equal(c.login,'Umakant35');assert.equal(c.askedBy,'Dhruv');assert.equal(c.pr,null);
 assert.equal(c.question,'2nd shift closing <not> shown in 3rd shift opening');assert.equal(c.fix,'read the approved card first');
 assert.deepEqual(c.files,[{path:'shared/scan-auto-save.mjs',additions:1,deletions:0,batch:true}]);
 assert.equal(sent.askedBy,'Dhruv');assert.equal(sent.madeBy,'Umakant Shinde (GitHub ID: Umakant35)');
 assert.equal(sent.question,c.question);assert.equal(sent.fix,'read the approved card first');
 assert.match(r.out,/made by Umakant Shinde \(GitHub ID: Umakant35\), no pull request; asked by Dhruv; question written/);
 state.answer='rejected';
 r=await run();
 assert.equal(r.code,1,r.out);assert.match(r.out,/rejected by mohitchadda/);
 // Nothing new for batches since the live version: no question at all.
 state.answer='approved';state.heads=[direct];state.asked=[];
 r=await run();
 assert.equal(r.code,0,r.out);assert.equal(state.asked.length,0);
});

test('every read of the Telegram tap asks GitHub for a fresh identity, because one lasts only minutes',()=>{
 const gate=readFileSync(new URL('../scripts/batch-change-approval.mjs',import.meta.url),'utf8');
 assert.match(gate,/api\(await identity\(\),'\/api\/batch-approval\/status'/);
 assert.doesNotMatch(gate,/api\(token,'\/api\/batch-approval\/status'/);
 const agent=readFileSync(new URL('../scripts/speed-fix-agent.mjs',import.meta.url),'utf8');
 assert.doesNotMatch(agent,/api\(token,'\/api\/(?:batch-approval|speed-fix\/finish)/);
});

test('the question, the fix and who asked are read from a pull request description or a commit message',()=>{
 const pr=describe(['Intro line.','','## Why','Dhruv could not tell **what** was asked.','','## Change','- `server/x.mjs`: shows the [question](https://x)','',
  '## Checks','- 13 of 13 pass','','Asked by: Mohit Chadda','','🤖 Generated with [Claude Code](https://claude.com/claude-code)'].join('\n'));
 assert.deepEqual(pr,{intro:'Intro line.',question:'Dhruv could not tell what was asked.',fix:'• server/x.mjs: shows the question'});
 const bold=describe('Trial candidates (owner).\n\n**What changes**\n- marks them\n\n**Tests**: 230 of 230 pass\n');
 assert.deepEqual(bold,{intro:'Trial candidates (owner).',question:'',fix:'• marks them'});
 const commit=describe('Question: 2nd shift closing not shown\nAsked by: Dhruv\nFix: read the approved card\n\nCo-Authored-By: X <x@y>\nClaude-Session: https://claude.ai/code/s');
 assert.deepEqual(commit,{intro:'',question:'2nd shift closing not shown',fix:'read the approved card'});
 assert.deepEqual(describe(''),{intro:'',question:'',fix:''});
 assert.equal(loginFromEmail('140054488+Umakant35@users.noreply.github.com'),'Umakant35');
 assert.equal(loginFromEmail('caliberaitech783-beep@users.noreply.github.com'),'caliberaitech783-beep');
 assert.equal(loginFromEmail('caliberaitech783@gmail.com'),'');
 const two=[{sha:HEAD,subject:'First',author:'Umakant Shinde',login:'Umakant35',question:'Q1',askedBy:'Dhruv'},{sha:OTHER,subject:'Second',author:'Umakant Shinde',login:'Umakant35',question:'',askedBy:''}];
 assert.deepEqual(summarise(two),{askedBy:'Dhruv',madeBy:'Umakant Shinde (GitHub ID: Umakant35)',question:'Q1',fix:'• aaaaaaa: First\n• bbbbbbb: Second'});
});

test('the Telegram message shows the question, the fix, who asked and who made each commit, and always fits one message',()=>{
 const commit=(sha,extra={})=>({sha,subject:'Allow 1 Dec VLB baseline corrections',author:'Umakant Shinde',login:'Umakant35',date:'2026-12-12T07:38:00Z',pr:null,askedBy:'',question:'',fix:'',
  files:[{path:'server/routes/vlb-card-correction.mjs',additions:3,deletions:1,batch:true},{path:'test/request-correction.test.mjs',additions:18,deletions:0,batch:false}],fileCount:2,...extra});
 const unwritten=batchApprovalMessage({kind:'release',head:HEAD,askedBy:'',madeBy:'Umakant Shinde (GitHub ID: Umakant35)',question:'',fix:'• bbbbbbb: Allow 1 Dec VLB baseline corrections',
  files:['server/routes/vlb-card-correction.mjs'],commits:[commit(OTHER)],runUrl:'https://github.com/x/y/actions/runs/1',actor:'caliberaitech783-beep'});
 assert.match(unwritten,/<i>Not written<\/i> — pushed straight to main without a pull request/);
 assert.match(unwritten,/Change made by:<\/b> Umakant Shinde \(GitHub ID: Umakant35\)/);
 assert.match(unwritten,/❓ <b>Question<\/b> \(what was asked\)\n<i>Not written\.<\/i> Nobody wrote what was asked\. Ask Umakant Shinde \(GitHub ID: Umakant35\) before approving\./);
 assert.match(unwritten,/🛠 <b>Fix done<\/b> \(the answer\)\n• bbbbbbb: Allow 1 Dec/);
 assert.match(unwritten,/1\. <code>bbbbbbb<\/code><\/b> · 12 Dec, 13:08 IST/);
 assert.match(unwritten,/Made by: Umakant Shinde \(GitHub ID: Umakant35\) · no pull request \(pushed straight to main\)/);
 assert.match(unwritten,/Files \(2, \+21 −1 lines\): server\/routes\/vlb-card-correction\.mjs \(\+3 −1\) 🔸; test\/request-correction\.test\.mjs \(\+18 −0\)/);
 assert.match(unwritten,/Release started by:<\/b> GitHub ID caliberaitech783-beep ✓/);
 const written=batchApprovalMessage({kind:'pr',pr:812,title:'Previous closing <fix>',head:HEAD,askedBy:'Dhruv',madeBy:'GitHub ID: caliberaitech783-beep',
  question:'2nd shift closing not shown in 3rd shift opening',fix:'Read the approved card first',files:['shared/previous-readings.mjs'],commits:[commit(HEAD,{askedBy:'Dhruv'})],actor:'bot'});
 assert.match(written,/👤 <b>Asked by<\/b> \(who raised the question\)\nDhruv/);
 assert.match(written,/\(what was asked\)\n2nd shift closing not shown in 3rd shift opening/);
 assert.match(written,/\(the answer\)\nRead the approved card first/);
 assert.match(written,/PR #812<\/b> — Previous closing &lt;fix&gt;/);
 // Twelve long commits: less detail per commit, but still one Telegram message with every part.
 const long='x'.repeat(600);
 const big=batchApprovalMessage({kind:'release',head:HEAD,askedBy:'Dhruv',madeBy:'Umakant Shinde',question:long.repeat(3),fix:long.repeat(3),files:Array(40).fill('server/routes/vlb-batches.mjs'),
  commits:Array.from({length:12},(_,i)=>commit(String(i).padStart(40,'c'),{question:long,fix:long,askedBy:'Dhruv',files:Array(30).fill({path:'server/routes/vlb-'+long.slice(0,100)+'.mjs',additions:1,deletions:1,batch:true}),fileCount:30})),commitCount:20,actor:'bot'});
 assert.ok(big.replace(/<[^>]+>/g,'').length<=TELEGRAM_TEXT_LIMIT,String(big.replace(/<[^>]+>/g,'').length));
 for(const part of ['Asked by','Question','Fix done','Batch files changed','Approve = release main','… and 16 more'])assert.ok(big.includes(part),part);
});

test('the request keeps the question, the fix and each commit\'s detail and sends them to the approvers',async t=>{
 const s=await setup();t.after(s.close);
 const r=await s.call('release','/api/batch-approval/request',ask({question:'Why\u0007is it slow?\nline two',fix:'Made it fast',madeBy:'Umakant Shinde (GitHub ID: Umakant35)',
  commits:[{sha:OTHER,subject:'Fast',author:'Umakant Shinde',login:'Umakant35; rm',files:[{path:'server/routes/vlb-batches.mjs',additions:'9',deletions:2,batch:true}]}]}));
 assert.equal(r.status,'awaiting');
 assert.match(s.sent[0].text,/\(what was asked\)\nWhy is it slow\?\nline two/);
 assert.match(s.sent[0].text,/\(the answer\)\nMade it fast/);
 const saved=(await s.db.query("SELECT setting_value FROM app_settings")).rows[0].setting_value.requests[0];
 assert.equal(saved.question,'Why is it slow?\nline two');assert.equal(saved.commitCount,1);
 // A GitHub ID that is not one is dropped; a line count that is not a number is not shown.
 assert.equal(saved.commits[0].login,'');assert.equal(saved.commits[0].files[0].additions,null);
});

// 13 Dec 2026, PR #825: two commits and a long description made a 4,080-character message (tags counted). The bot's send
// cut it at 4,000, its closing tags went, Telegram refused it, and Pulse-II said nobody had Telegram linked.
test('an approval message fits the bot\'s 4,000-character send with its tags whole',()=>{
 const point='• server/services/scan-progress-reuse.mjs and sendScanProgress: each ask first reads the entry\'s change mark in one statement.\n';
 const commit=(sha,n)=>({sha:sha.repeat(40),subject:'Scan screen progress check: an unchanged entry answers without reading its cards again',author:'Claude',
  date:'2026-12-12T18:04:00Z',question:'',fix:'The open scan entry asks ?progress=1 every 4 s and each ask read every card\'s OCR fields. '.repeat(6),
  files:Array.from({length:n},(_,i)=>({path:`server/routes/file-${i}.mjs`,additions:12,deletions:2,batch:i<2}))});
 const text=batchApprovalMessage({kind:'pr',pr:825,title:'Scan screen progress check: an unchanged entry answers without reading its cards again',
  head:'2c9f3c9cbce58d2b52271dd41ebcaf2c5234428a',askedBy:'Mohit Chadda',madeBy:'GitHub ID: caliberaitech783-beep, Claude',
  question:'Owner, 12 Dec 2026: "now do the same changed-since fix for the scan screens". '.repeat(8),fix:point.repeat(6),
  files:['server/routes/bulk-card-scanning.mjs','server/services/scan-progress-reuse.mjs'],commits:[commit('a',6),commit('b',2)]});
 assert.ok(text.length<=TELEGRAM_SEND_LIMIT,`${text.length} characters`);
 const sent=text.slice(0,TELEGRAM_SEND_LIMIT),tags=[...sent.matchAll(/<(\/?)(b|i|code|blockquote|a)\b[^>]*>/g)];
 const stack=[];for(const [,close,name] of tags){if(close)assert.equal(stack.pop(),name);else stack.push(name);}
 assert.deepEqual(stack,[],'every tag closed');
 assert.match(text,/the first tap decides/);
});

// 13 Dec 2026: every send that failed read "None of Mohit Chadda, Dhruv, Stupal and Anoop has Telegram linked", so nobody could tell
// a switched-off bot or a Telegram refusal from a missing link. The check's log now says which.
test('when no approval could be sent, the check is told why',async t=>{
 const cases=[
  [{links:[]},/has Telegram linked to MIS/],
  [{send:async()=>false},/bot is switched off or its webhook is not ready/],
  [{send:async()=>{throw Object.assign(new Error('x'),{publicMessage:'Telegram refused the request: Bad Request: chat not found'});}},/Telegram did not take the approval message: Telegram refused the request: Bad Request: chat not found/],
 ];
 for(const [options,reason] of cases){
  const s=await setup(options);t.after(s.close);
  const answer=await s.call('pr805','/api/batch-approval/request',ask());
  assert.equal(answer.status,503);assert.match(answer.error,reason);
 }
});
