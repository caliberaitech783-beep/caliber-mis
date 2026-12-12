// Owner, 12 Dec 2026: a change to MIS batch work goes live only after Mohit Chadda or Dhruv taps Approve on Telegram.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {readFileSync} from 'node:fs';
import {generateKeyPairSync,sign} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {isBatchChangeFile,batchChangeFiles} from '../shared/batch-change-files.mjs';
import {createGithubOidcVerifier} from '../server/services/github-oidc.mjs';
import {registerBatchChangeApproval,BATCH_APPROVER_LOGINS,batchApprovalMessage} from '../server/routes/batch-change-approval.mjs';
import {askedBy,batchCommits} from '../scripts/batch-change-approval.mjs';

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

async function setup({links=[['mohitchadda','111'],['dhruv','222'],['anoop','333']]}={}){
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
  sendButtons:async(chat,text,buttons)=>{sent.push({chat,text,buttons});return true;},audit:(req,entry)=>audits.push(entry)});
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.on('listening',r));
 const call=async(token,path,body={})=>{const r=await fetch(`http://127.0.0.1:${server.address().port}${path}`,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});return {status:r.status,...await r.json()};};
 return {db,approval,call,sent,audits,clock,close:async()=>{server.close();await db.close();}};
}
const ask=(extra={})=>({headSha:HEAD,title:'Open a VLB batch within 3 s',askedBy:'Mohit Chadda',files:['server/routes/vlb-batches.mjs'],runUrl:'https://github.com/x/y/actions/runs/1',...extra});

test('a pull request asks once; only Mohit Chadda or Dhruv can approve; the approval is for that commit and every release sees it',async t=>{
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
 assert.match((await s.approval.handleTelegramCallback({data:`bca:${first.id}:a`,logins:['anoop']})).answer,/Only Mohit Chadda or Dhruv/);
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
 const none=await setup({links:[['anoop','333']]});t.after(none.close);
 const refused=await none.call('pr807','/api/batch-approval/request',ask());
 assert.equal(refused.status,503);assert.match(refused.error,/Neither Mohit Chadda nor Dhruv has Telegram linked/);
 assert.deepEqual(BATCH_APPROVER_LOGINS,['mohitchadda','dhruv']);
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
   env:{...process.env,LIVE_COMMIT:live,RELEASE_COMMIT:git('rev-parse','HEAD'),BATCH_APPROVAL_BASE_URL:base,ACTIONS_ID_TOKEN_REQUEST_URL:base+'/token?x=1',ACTIONS_ID_TOKEN_REQUEST_TOKEN:'t',BATCH_APPROVAL_POLL_MS:'10',BATCH_APPROVAL_WAIT_MS:'2000',GITHUB_STEP_SUMMARY:''}});
  let out='';child.stdout.on('data',d=>out+=d);child.stderr.on('data',d=>out+=d);child.on('close',code=>resolve({code,out}));
 });
 let r=await run();
 assert.equal(r.code,0,r.out);assert.match(r.out,/all 1 batch commit\(s\) since the live version were approved/);assert.equal(state.asked.length,0);
 // Pushed straight to main, after the approved pull request: asked for main itself, with that commit named.
 const direct=commit('shared/scan-auto-save.mjs','d','direct push to main');
 r=await run();
 assert.equal(r.code,0,r.out);assert.match(r.out,/1 batch commit\(s\) on main were not approved/);assert.match(r.out,/Release: approved by mohitchadda/);
 assert.equal(state.asked.length,1);assert.equal(state.asked[0].headSha,direct);assert.deepEqual(state.asked[0].commits.map(c=>c.sha),[direct]);
 assert.deepEqual(state.asked[0].files,['shared/scan-auto-save.mjs']);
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
