// Batch change approval (owner, 12 Dec 2026): a change to MIS batch work (shared/batch-change-files.mjs) goes live
// only after Mohit Chadda or Dhruv taps Approve on Telegram (server/routes/batch-change-approval.mjs).
//   node scripts/batch-change-approval.mjs pr       the pull request check (.github/workflows/batch-change-approval.yml):
//        every pull request names who asked for it ("Asked by: <name>" in its description); one that changes a batch
//        file waits up to 20 minutes for the tap on its head commit.
//   node scripts/batch-change-approval.mjs release  the production release (main_caliber-mis-783.yml, plan job):
//        every commit since the live version that changes a batch file must sit inside an approved commit; if one
//        does not (pushed straight to main, or merged before its approval), Approve is asked for main itself.
import {execFileSync} from 'node:child_process';
import {readFileSync,appendFileSync} from 'node:fs';
import {batchChangeFiles} from '../shared/batch-change-files.mjs';

const BASE_URL=process.env.BATCH_APPROVAL_BASE_URL||'https://pulse-ll.cmll.in';
const WAIT_MS=Number(process.env.BATCH_APPROVAL_WAIT_MS||21*60*1000),POLL_MS=Number(process.env.BATCH_APPROVAL_POLL_MS||15000);
const ASKED_BY=/^\s*\**\s*asked by\s*\**\s*:\s*\**\s*(\S.*)$/im;

const say=line=>{console.log(line);if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,line+'\n');};
const stop=line=>{say(line);console.log('::error::'+line.replace(/\n/g,' '));process.exit(1);};
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',maxBuffer:64*1024*1024}).trim();
const gitOk=(...args)=>{try{execFileSync('git',args,{stdio:'ignore'});return true;}catch{return false;}};

export const askedBy=body=>(ASKED_BY.exec(String(body||''))?.[1]||'').replace(/\*+/g,'').trim().slice(0,80);

export async function identity(){
 const url=process.env.ACTIONS_ID_TOKEN_REQUEST_URL,token=process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
 if(!url||!token)stop('GitHub gave this run no identity (the workflow needs "id-token: write"), so Telegram approval cannot be asked.');
 const response=await fetch(url+'&audience=pulse-ii-release',{headers:{Authorization:'bearer '+token}});
 const value=(await response.json().catch(()=>({}))).value;
 if(!value)stop('GitHub did not issue an identity for this run.');
 console.log('::add-mask::'+value);
 return value;
}
export async function api(token,path,body){
 let response;
 try{response=await fetch(BASE_URL+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(30000)});}
 catch{return {error:'Pulse-II did not answer.'};}
 const data=await response.json().catch(()=>({}));
 if(response.ok)return data;
 return {error:data.error||(response.status===404?'Pulse-II answered HTTP 404: the batch change approval is not live there yet.':`Pulse-II answered HTTP ${response.status}.`)};
}
// Ask, then wait for the tap. Returns who approved; stops the run on Reject, no tap or an error.
async function approve(token,request,what){
 const asked=await api(token,'/api/batch-approval/request',request);
 if(asked.error)stop(`${what}: approval could not be asked. ${asked.error}`);
 if(asked.status==='approved'){say(`${what}: already approved by ${asked.by} on Telegram.`);return asked.by;}
 say(`${what}: Approve / Reject sent on Telegram to Mohit Chadda and Dhruv. Waiting up to 20 minutes.`);
 const until=Date.now()+WAIT_MS;
 while(Date.now()<until){
  await new Promise(r=>setTimeout(r,POLL_MS));
  // A GitHub identity lasts only minutes: ask for a fresh one for every read of the tap.
  const state=await api(await identity(),'/api/batch-approval/status',{id:asked.id});
  if(state.error){console.log('Status not read this time: '+state.error);continue;}
  if(state.status==='approved'){say(`${what}: approved by ${state.by} on Telegram.`);return state.by;}
  if(state.status==='rejected')stop(`${what}: rejected by ${state.by} on Telegram. Nothing goes live.`);
  if(state.status==='expired'||state.status==='missing')break;
 }
 stop(`${what}: nobody tapped Approve within 20 minutes. Re-run this check (or the release) to ask again.`);
}

async function pullRequest(){
 const event=JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,'utf8'));
 const pr=event.pull_request;if(!pr)stop('This check runs on pull requests only.');
 const who=askedBy(pr.body);
 if(!who)stop(`PR #${pr.number} does not say who asked for it. Add a line "Asked by: <name>" to its description; this check then runs again by itself.`);
 say(`PR #${pr.number}: asked by ${who}.`);
 const files=batchChangeFiles(git('diff','--name-only',`${pr.base.sha}...${pr.head.sha}`).split('\n'));
 if(!files.length){say(`PR #${pr.number} changes no batch file: no approval needed.`);return;}
 say(`PR #${pr.number} changes ${files.length} batch file(s): ${files.slice(0,10).join(', ')}${files.length>10?' …':''}`);
 const runUrl=`${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`;
 await approve(await identity(),{headSha:pr.head.sha,title:pr.title,askedBy:who,files,runUrl},`PR #${pr.number}`);
}

// The commits since the live version that change a batch file, oldest first.
export function batchCommits(log){
 const commits=[];let current=null;
 for(const line of String(log||'').split('\n')){
  const head=/^([0-9a-f]{40})\t(.*)$/.exec(line);
  if(head){current={sha:head[1],subject:head[2],files:[]};commits.push(current);continue;}
  if(current&&line.trim())current.files.push(line.trim());
 }
 return commits.map(c=>({...c,files:batchChangeFiles(c.files)})).filter(c=>c.files.length).reverse();
}

async function release(){
 const live=process.env.LIVE_COMMIT||'',head=process.env.RELEASE_COMMIT||git('rev-parse','HEAD');
 // The release checkout is shallow: enough history to link the live version to main.
 gitOk('fetch','--quiet','--deepen=200','origin');
 if(!/^[0-9a-f]{40}$/.test(live)||!gitOk('cat-file','-e',`${live}^{commit}`)||!gitOk('merge-base','--is-ancestor',live,head)){
  say('Batch change approval: the live version could not be read or is not part of main, so the batch check was skipped for this release.');
  console.log('::warning::Batch change approval skipped: live version unknown.');
  return;
 }
 const commits=batchCommits(git('log','--no-merges','--format=%H%x09%s','--name-only',`${live}..${head}`));
 if(!commits.length){say('Batch change approval: no batch file changed since the live version.');return;}
 const token=await identity();
 const known=await api(token,'/api/batch-approval/approved-heads',{});
 if(known.error)stop('Batch change approval: approved changes could not be read. '+known.error);
 const heads=(known.heads||[]).map(h=>h.sha).filter(sha=>/^[0-9a-f]{40}$/.test(sha));
 for(const sha of heads)if(!gitOk('cat-file','-e',`${sha}^{commit}`))gitOk('fetch','--quiet','--depth=200','origin',sha);
 const open=commits.filter(c=>!heads.some(h=>gitOk('merge-base','--is-ancestor',c.sha,h)));
 if(!open.length){say(`Batch change approval: all ${commits.length} batch commit(s) since the live version were approved.`);return;}
 const files=[...new Set(open.flatMap(c=>c.files))];
 say(`Batch change approval: ${open.length} batch commit(s) on main were not approved: ${open.map(c=>c.sha.slice(0,7)).join(', ')}.`);
 const runUrl=`${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`;
 await approve(token,{headSha:head,title:'Release of main',askedBy:process.env.RELEASE_ASKED_BY||'',files,commits:open.map(({sha,subject})=>({sha,subject})),runUrl},'Release');
}

if(process.argv[1]&&import.meta.url===new URL(`file://${process.argv[1].replaceAll('\\','/').replace(/^(?=[A-Za-z]:)/,'/')}`).href){
 const mode=process.argv[2];
 await (mode==='pr'?pullRequest():mode==='release'?release():stop('Use: node scripts/batch-change-approval.mjs pr|release'));
}
