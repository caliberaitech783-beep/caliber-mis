import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,readFileSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

// scripts/release-window.sh decides whether a run of the production workflow releases main.
// 5 Dec 2026: every merge to main is released at once, at any time, with no OTP and no
// Telegram approval. Before that main went out at seven fixed windows a day.
const script=fileURLToPath(new URL('../scripts/release-window.sh',import.meta.url));
const git=(cwd,...args)=>execFileSync('git',args,{cwd,encoding:'utf8'}).trim();

const repo=()=>{
  const dir=mkdtempSync(path.join(tmpdir(),'release-window-'));
  git(dir,'init','-q');
  git(dir,'config','user.email','test@example.com');
  git(dir,'config','user.name','test');
  git(dir,'config','commit.gpgsign','false');
  return dir;
};
const commit=(dir,file,text)=>{
  mkdirSync(path.dirname(path.join(dir,file)),{recursive:true});
  writeFileSync(path.join(dir,file),text);
  git(dir,'add','-A');
  git(dir,'commit','-q','-m',file);
  return git(dir,'rev-parse','HEAD');
};
// `live` is the commit Pulse-II serves ('' = its health answer names none); `env` adds to the run.
const decide=(dir,{event='push',live,head,env={}})=>{
  const scratch=mkdtempSync(path.join(tmpdir(),'release-window-io-')),output=path.join(scratch,'output'),summary=path.join(scratch,'summary');
  const health=path.join(scratch,'health.json');
  writeFileSync(output,'');writeFileSync(summary,'');
  writeFileSync(health,JSON.stringify({status:'ok',commit:live}));
  let code=0;
  try{
    execFileSync('bash',[script],{cwd:dir,encoding:'utf8',env:{...process.env,GITHUB_EVENT_NAME:event,RELEASE_COMMIT:head,GITHUB_OUTPUT:output,GITHUB_STEP_SUMMARY:summary,RELEASE_WINDOW_HEALTH_FILE:health,...env}});
  }catch(error){code=error.status;}
  const text=readFileSync(output,'utf8');
  const result={code,deploy:/deploy=(true|false)/.exec(text)?.[1]||'',approval:/approval=(\w+)/.exec(text)?.[1]||'',summary:readFileSync(summary,'utf8')};
  rmSync(scratch,{recursive:true,force:true});
  return result;
};

test('a merge to main releases everything merged since the live commit',()=>{
  const dir=repo();
  try{
    const live=commit(dir,'server.mjs','a');
    commit(dir,'src/app.jsx','b');
    const head=commit(dir,'server/routes/x.mjs','c');
    const r=decide(dir,{live,head});
    assert.equal(r.code,0);assert.equal(r.deploy,'true');assert.equal(r.approval,'merge');
    assert.match(r.summary,/Merged to main: releasing now\./);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('a merge releases at any time of day: there is no release window and no start date',()=>{
  const dir=repo();
  try{
    const live=commit(dir,'server.mjs','a');
    const head=commit(dir,'server.mjs','b');
    // What the window rule read: the clock, today's date and the day the schedule began. None of it matters now.
    for(const now of ['2026-12-05T03:10:00Z','2026-12-05T08:47:00Z','2026-12-05T20:20:00Z']){
      const r=decide(dir,{live,head,env:{RELEASE_WINDOW_NOW_MS:String(Date.parse(now)),RELEASE_WINDOW_TODAY:'2026-11-14',SCHEDULE_STARTS:'2026-11-15'}});
      assert.equal(r.deploy,'true',now);assert.equal(r.approval,'merge');
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('a merge with nothing new or only documentation deploys nothing',()=>{
  const dir=repo();
  try{
    const live=commit(dir,'server.mjs','a');
    const same=decide(dir,{live,head:live});
    assert.equal(same.deploy,'false');assert.equal(same.approval,'');assert.match(same.summary,/Nothing new on main/);
    commit(dir,'docs/notes.md','b');
    const head=commit(dir,'README.md','c');
    const docs=decide(dir,{live,head});
    assert.equal(docs.deploy,'false');assert.match(docs.summary,/Only documentation changed/);
    // Documentation together with code is a release.
    const code=commit(dir,'server.mjs','d');
    assert.equal(decide(dir,{live,head:code}).deploy,'true');
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('an unknown live commit releases, so production never stays behind main',()=>{
  const dir=repo();
  try{
    const head=commit(dir,'server.mjs','a');
    assert.equal(decide(dir,{live:'',head}).deploy,'true');
    // A live commit this repository does not have (a rewritten main) releases too.
    const other=decide(dir,{live:'f'.repeat(40),head});
    assert.equal(other.deploy,'true');assert.equal(other.approval,'merge');
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('Run workflow releases main now: no OTP, no Telegram approval, nothing asked of Pulse-II',()=>{
  const dir=repo();
  try{
    const live=commit(dir,'server.mjs','a');
    const head=commit(dir,'server.mjs','b');
    // An address nothing listens on: the run must not need Pulse-II's release OTP service.
    const env={RELEASE_OTP_BASE_URL:'http://127.0.0.1:9',RELEASE_WHEN:'',RELEASE_OTP:'',ACTIONS_ID_TOKEN_REQUEST_URL:'',ACTIONS_ID_TOKEN_REQUEST_TOKEN:''};
    const r=decide(dir,{event:'workflow_dispatch',live,head,env});
    assert.equal(r.code,0);assert.equal(r.deploy,'true');assert.equal(r.approval,'manual');
    assert.match(r.summary,/Run workflow: releasing main now\./);
    // Also when main is what Pulse-II already serves: a manual run is how a release is repeated.
    assert.equal(decide(dir,{event:'workflow_dispatch',live:head,head,env}).deploy,'true');
    // Started by "Merge a PR and make it live" with its note.
    assert.equal(decide(dir,{event:'workflow_dispatch',live,head,env:{...env,RELEASE_WHEN:'Merged PR #300 for Mohit'}}).deploy,'true');
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('any other start (an old timer) deploys nothing',()=>{
  const dir=repo();
  try{
    const live=commit(dir,'server.mjs','a');
    const head=commit(dir,'server.mjs','b');
    const r=decide(dir,{event:'schedule',live,head});
    assert.equal(r.code,0);assert.equal(r.deploy,'false');
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('the release decision holds no OTP, approval or window rule',()=>{
  const source=readFileSync(script,'utf8');
  assert.doesNotMatch(source,/release-otp|request-approval|RELEASE_OTP\b|WINDOW_GRACE|next_window|mint_identity/);
});
