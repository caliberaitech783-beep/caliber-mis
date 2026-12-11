import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
const execFileAsync=promisify(execFile);
const script=path.resolve('scripts/merge-and-release.sh');
const HEAD='b'.repeat(40);

// "Merge a PR and make it live": since 5 Dec 2026 it asks nobody. The pull request's checks must
// have passed; it is merged and the production release is started. No OTP, no Telegram approval.

// A fake gh: answers from the PR JSON in FAKE_PR and records every call in FAKE_GH_LOG.
const FAKE_GH=`#!/usr/bin/env bash
echo "$*" >> "$FAKE_GH_LOG"
case "$*" in
  "pr view "*"--jq .mergeCommit.oid"*) echo "cccccccccccccccccccccccccccccccccccccccc";;
  "pr view "*) cat "$FAKE_PR";;
  "pr merge "*) exit "\${FAKE_MERGE_EXIT:-0}";;
  "workflow run "*) exit "\${FAKE_RELEASE_EXIT:-0}";;
  *) exit 3;;
esac
`;
const pr=(extra={})=>({state:'OPEN',isDraft:false,baseRefName:'main',headRefOid:HEAD,title:'Join sheet 2 of a VLB trip card to sheet 1',mergeable:'MERGEABLE',additions:176,deletions:20,changedFiles:11,
 statusCheckRollup:[{name:'build',status:'COMPLETED',conclusion:'SUCCESS'},{name:'logbook-layout',status:'COMPLETED',conclusion:'SUCCESS'}],url:'https://github.com/x/pull/300',
 body:'## Why\n- A second trip card sheet joins the saved first sheet\n## Tests\n- x',...extra});

async function run({prJson=pr(),mergeExit=0,releaseExit=0,input='300',requestedBy='Claude Code session for Mohit'}={}){
 const dir=mkdtempSync(path.join(tmpdir(),'merge-release-')),fake=path.join(dir,'bin');mkdirSync(fake);
 writeFileSync(path.join(fake,'gh'),FAKE_GH,{mode:0o755});
 const prFile=path.join(dir,'pr.json'),log=path.join(dir,'gh.log'),summary=path.join(dir,'summary');
 writeFileSync(prFile,JSON.stringify(prJson));writeFileSync(log,'');writeFileSync(summary,'');
 let code=0;
 try{
  // No Pulse-II address and no GitHub identity: the run must not need either.
  await execFileAsync('bash',[script],{encoding:'utf8',env:{...process.env,PATH:fake+path.delimiter+process.env.PATH,FAKE_PR:prFile,FAKE_GH_LOG:log,FAKE_MERGE_EXIT:String(mergeExit),FAKE_RELEASE_EXIT:String(releaseExit),
   MERGE_PR:input,MERGE_REQUESTED_BY:requestedBy,GITHUB_STEP_SUMMARY:summary,RELEASE_OTP_BASE_URL:'http://127.0.0.1:9',ACTIONS_ID_TOKEN_REQUEST_URL:'',ACTIONS_ID_TOKEN_REQUEST_TOKEN:'',GH_REPO:'caliberaitech783-beep/caliber-mis'}});
 }catch(error){code=error.code;}
 const result={code,gh:readFileSync(log,'utf8').trim().split('\n').filter(Boolean),summary:readFileSync(summary,'utf8')};
 rmSync(dir,{recursive:true,force:true});
 return result;
}
const touched=r=>r.gh.some(line=>line.startsWith('pr merge')||line.startsWith('workflow run'));

test('a pull request whose checks passed is merged at its checked head commit and the release is started, with nothing asked',async()=>{
 const r=await run();
 assert.equal(r.code,0,r.summary);
 assert.ok(r.gh.includes(`pr merge 300 --merge --match-head-commit ${HEAD}`),r.gh.join('\n'));
 const release=r.gh.find(line=>line.startsWith('workflow run main_caliber-mis-783.yml'));
 assert.ok(release&&release.includes('--ref main')&&release.includes('when=Merged PR #300 for Claude Code session for Mohit'),release);
 assert.ok(!/otp=|approval=|Urgent/.test(release),release);
 assert.ok(r.gh.indexOf(release)>r.gh.findIndex(line=>line.startsWith('pr merge')),'the release starts after the merge');
 assert.ok(r.summary.includes('checks passed (2).'),r.summary);
 assert.ok(r.summary.includes('PR #300 merged into main (ccccccc).'),r.summary);
 assert.ok(r.summary.includes('Production release started:'),r.summary);
 const plain=await run({requestedBy:''});
 assert.ok(plain.gh.some(line=>line.includes('when=Merged PR #300')&&!line.includes(' for ')),plain.gh.join('\n'));
});

test('the script asks nobody: no OTP, no Telegram approval, no call to Pulse-II',()=>{
 const source=readFileSync(script,'utf8'),workflow=readFileSync(path.resolve('.github/workflows/merge-and-release.yml'),'utf8');
 assert.doesNotMatch(source,/release_api|request-approval|release-otp\/|mint_identity|RELEASE_APPROVAL/);
 assert.doesNotMatch(workflow,/id-token/);
 assert.match(workflow,/^name: Merge a PR and make it live$/m);
});

test('a refused merge releases nothing; a release that cannot start says how to start it',async()=>{
 const refused=await run({mergeExit:1});
 assert.equal(refused.code,1);assert.ok(refused.summary.includes('GitHub refused to merge PR #300. Nothing was released.'),refused.summary);
 assert.ok(!refused.gh.some(line=>line.startsWith('workflow run')));
 const stuck=await run({releaseExit:1});
 assert.equal(stuck.code,1);assert.ok(stuck.summary.includes('PR #300 is merged, but the production release could not be started.'),stuck.summary);
});

test('a PR that is not ready is never merged',async()=>{
 const cases=[
  [pr({state:'MERGED'}),'is not open'],[pr({isDraft:true}),'is a draft'],[pr({baseRefName:'release'}),'does not target main'],
  [pr({mergeable:'CONFLICTING'}),'cannot be merged as it is (CONFLICTING)'],
  [pr({statusCheckRollup:[{name:'build',status:'IN_PROGRESS',conclusion:''}]}),'not all green (waiting: build)'],
  [pr({statusCheckRollup:[{name:'build',status:'COMPLETED',conclusion:'FAILURE'}]}),'not all green (failed: build)'],
 ];
 for(const [prJson,text] of cases){
  const r=await run({prJson});
  assert.equal(r.code,1);assert.ok(r.summary.includes(text),r.summary);assert.ok(!touched(r),r.gh.join('\n'));
 }
 const bad=await run({input:'abc'});
 assert.equal(bad.code,1);assert.ok(bad.summary.includes('Enter the pull request number'));assert.equal(bad.gh.length,0);
});

// 2 Dec 2026: GitHub started no check on PR 692; its empty list read "passed (0)".
const passed=name=>({name,status:'COMPLETED',conclusion:'SUCCESS'});
test('a pull request whose check has not run is never merged: no check listed is not a pass',async()=>{
 const cases=[
  [[],'has no passed check named build, logbook-layout'],
  // logbook-layout is listed only once build has ended: build alone is half a check.
  [[passed('build')],'has no passed check named logbook-layout'],
  [[passed('build'),{name:'logbook-layout',status:'COMPLETED',conclusion:'SKIPPED'}],'has no passed check named logbook-layout'],
  [[{name:'build',status:'COMPLETED',conclusion:'SKIPPED'},passed('logbook-layout')],'has no passed check named build'],
  [[passed('Some other check')],'has no passed check named build, logbook-layout'],
 ];
 for(const [statusCheckRollup,text] of cases){
  const r=await run({prJson:pr({statusCheckRollup})});
  assert.equal(r.code,1,r.summary);assert.ok(r.summary.includes(text)&&r.summary.includes('Nothing was merged.'),r.summary);
  assert.ok(!touched(r),r.gh.join('\n'));
 }
});

test('both named checks passed, and anything else listed is finished: the PR is merged with the count',async()=>{
 const r=await run({prJson:pr({statusCheckRollup:[passed('build'),passed('logbook-layout'),{name:'Record the code these checks passed',status:'COMPLETED',conclusion:'SKIPPED'}]})});
 assert.equal(r.code,0,r.summary);
 assert.ok(r.summary.includes('11 files, +176 / -20; checks passed (3).'),r.summary);
});

test('the two checks the release asks for are the jobs MIS validation runs on a pull request',()=>{
 const workflow=readFileSync(path.resolve('.github/workflows/ci.yml'),'utf8'),source=readFileSync(script,'utf8');
 assert.match(workflow,/^name: MIS validation$/m);
 const asked=source.match(/\['build','logbook-layout'\]/);
 assert.ok(asked,'merge-and-release.sh names the checks it asks for');
 for(const job of ['build','logbook-layout'])assert.match(workflow,new RegExp(`^  ${job}:$`,'m'),`ci.yml has a job named ${job}`);
});
