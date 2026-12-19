// Batch change approval (owner, 12 Dec 2026): a change to MIS batch work (shared/batch-change-files.mjs) goes live
// only after Mohit Chadda, Dhruv, Stupal or Anoop taps Approve on Telegram (server/routes/batch-change-approval.mjs).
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

// What was asked and what was done, read from a pull request description or a commit message (owner, 12 Dec 2026:
// the approver must see the question, the fix, and who asked). Recognised sections, as a heading ("## Why"),
// a bold line ("**What changes**") or a label ("Question: …"):
//   question: Why, Question, What was asked, Request, Problem, Issue, Reason, Background
//   fix:      Fix, Fix done, Change(s), What changes, What changed, What it does, What was done, Solution, Answer,
//             Suggestion, How it works, Summary
// Text before the first section is returned as intro. Other sections (Checks, Tests, …) are left out.
const QUESTION_LABEL=/^(?:why|question|the question|what was asked|asked|ask|request|requested|problem|the problem|issue|reason|background)$/i;
const FIX_LABEL=/^(?:fix|fix done|the fix|change|changes|the change|what changes|what changed|what it does|what was done|solution|answer|suggestion|how it works|summary)$/i;
// Sections the approver does not need in the message (they stay on GitHub).
const OTHER_LABEL=/^(?:tests?|testing|checks?|companion pr|after it goes live|not done|not built|notes?)$/i;
const plainMarkdown=line=>line.replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/\*\*|__|`/g,'').replace(/^\s*[-*+]\s+/,'• ').replace(/^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-*:?\s*$/,'')
 .replace(/^\s*\|(.*)\|\s*$/,(m,row)=>row.split('|').map(c=>c.trim()).join(' · ')).trimEnd();
const tidy=lines=>lines.map(plainMarkdown).join('\n').replace(/\n{3,}/g,'\n\n').trim();
export function describe(text){
 const parts={intro:[],question:[],fix:[]};let current='intro';
 for(const raw of String(text||'').replace(/\r\n?/g,'\n').split('\n')){
  const line=raw.trimEnd();
  if(/^\s*\**\s*asked by\s*\**\s*:/i.test(line))continue;
  if(/generated with \[?claude code|^\s*(?:co-authored-by|claude-session|signed-off-by)\s*:|^https:\/\/claude\.ai\/code\//i.test(line))continue;
  const heading=/^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/.exec(line)||/^\s*\*\*([^*]{1,40}?):?\*\*\s*:?\s*$/.exec(line)||/^\s*([A-Za-z][A-Za-z ]{0,30}):\s*$/.exec(line);
  if(heading){const label=heading[1].replace(/[*_`:]/g,'').trim();current=QUESTION_LABEL.test(label)?'question':FIX_LABEL.test(label)?'fix':'skip';continue;}
  const inline=/^\s*\**\s*([A-Za-z][A-Za-z ]{0,30}?)\s*:?\s*\**\s*:\s*\**\s*(\S.*)$/.exec(line);
  if(inline){
   const label=inline[1].trim();
   if(QUESTION_LABEL.test(label)){current='question';parts.question.push(inline[2]);continue;}
   if(FIX_LABEL.test(label)){current='fix';parts.fix.push(inline[2]);continue;}
   if(OTHER_LABEL.test(label)){current='skip';continue;}
  }
  if(current!=='skip')parts[current].push(line);
 }
 return {intro:tidy(parts.intro),question:tidy(parts.question),fix:tidy(parts.fix)};
}
// The GitHub ID in a commit e-mail such as 140054488+Umakant35@users.noreply.github.com.
export const loginFromEmail=email=>/^(?:\d+\+)?([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))@users\.noreply\.github\.com$/i.exec(String(email||'').trim())?.[1]||'';
const personLabel=(name,login)=>name&&login&&name.toLowerCase()!==login.toLowerCase()?`${name} (GitHub ID: ${login})`:login?`GitHub ID: ${login}`:name||'';
const unique=values=>[...new Set(values.map(v=>String(v||'').trim()).filter(Boolean))];

// Best effort: GitHub's own record of a commit (its author's GitHub ID and the pull request it came in by).
async function github(path){
 const repo=process.env.GITHUB_REPOSITORY,token=process.env.GH_TOKEN||process.env.GITHUB_TOKEN;
 if(!repo||process.env.BATCH_APPROVAL_NO_GITHUB==='1')return null;
 try{
  const response=await fetch(`${process.env.GITHUB_API_URL||'https://api.github.com'}/repos/${repo}${path}`,{headers:{Accept:'application/vnd.github+json',...(token?{Authorization:'Bearer '+token}:{})},signal:AbortSignal.timeout(10000)});
  return response.ok?await response.json():null;
 }catch{return null;}
}

// One commit with who made it, when, the files and lines it changed, the pull request it came by, and what was
// asked and done (from its message, else from that pull request's description).
export async function commitDetail(sha,{lookup=github}={}){
 const [author='',email='',date='',message='']=git('show','-s','--format=%an%x1f%ae%x1f%aI%x1f%B',sha).split('\x1f');
 const [subject='',...rest]=message.trim().split('\n');
 const files=git('show','--numstat','--no-renames','--format=',sha).split('\n').filter(Boolean).map(line=>{
  const [add,del,...path]=line.split('\t'),file=path.join('\t');
  return {path:file,additions:/^\d+$/.test(add)?Number(add):null,deletions:/^\d+$/.test(del)?Number(del):null,batch:batchChangeFiles([file]).length>0};
 }).sort((a,b)=>Number(b.batch)-Number(a.batch));
 let login=loginFromEmail(email),pr=null,prBody='',prLogin='';
 const pulls=await lookup(`/commits/${sha}/pulls`);
 const pull=Array.isArray(pulls)?pulls.find(p=>p.merged_at)||pulls[0]:null;
 if(pull){pr=pull.number;prBody=pull.body||'';prLogin=pull.user?.login||'';}
 if(!login){const record=await lookup(`/commits/${sha}`);login=record?.author?.login||'';}
 const own=describe(rest.join('\n')),fromPr=describe(prBody);
 return {sha,subject:subject.trim(),author:author.trim(),login,date:date.trim(),pr,prAuthor:prLogin,
  askedBy:askedBy(message)||askedBy(prBody),
  question:own.question||fromPr.question||(pr?fromPr.intro:''),
  fix:own.fix||own.intro||fromPr.fix,
  files,fileCount:files.length};
}

// The top of the Telegram message for a set of commits: who asked, who made it, the question and the fix.
export function summarise(commits,{askedBy:given='',question='',fix=''}={}){
 const short=c=>c.sha.slice(0,7),many=commits.length>1;
 const questions=unique(commits.map(c=>c.question));
 return {
  askedBy:given||unique(commits.map(c=>c.askedBy)).join(', '),
  madeBy:unique(commits.map(c=>personLabel(c.author,c.login))).join(', '),
  question:question||(questions.length<2?questions[0]||'':commits.filter(c=>c.question).map(c=>`${short(c)}: ${c.question.replace(/\s*\n\s*/g,' ')}`).join('\n')),
  fix:fix||(many?commits.map(c=>`• ${short(c)}: ${c.subject}`).join('\n'):commits[0]?.fix||commits[0]?.subject||''),
 };
}
const forRequest=({prAuthor,...c})=>c;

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
 say(`${what}: Approve / Reject sent on Telegram to Mohit Chadda, Dhruv, Stupal and Anoop. Waiting up to 20 minutes.`);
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
 // The question and the fix come from the description; the commits show who made each part.
 const shas=git('log','--no-merges','--format=%H',`${pr.base.sha}..${pr.head.sha}`).split('\n').filter(Boolean).reverse();
 const commits=[];for(const sha of shas.slice(-12))commits.push(await commitDetail(sha,{lookup:async()=>null}));
 const text=describe(pr.body),top=summarise(commits,{askedBy:who,question:text.question||text.intro,fix:text.fix||pr.title});
 const madeBy=unique([personLabel('',pr.user?.login),...commits.map(c=>personLabel(c.author,c.login))]).join(', ');
 if(!text.question&&!text.intro)say(`PR #${pr.number}: its description does not say what was asked ("## Why" or "Question: …"). Approvers will see "Not written".`);
 await approve(await identity(),{headSha:pr.head.sha,title:pr.title,...top,madeBy,files,commits:commits.map(forRequest),runUrl},`PR #${pr.number}`);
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
 // Who made each commit, the pull request it came by (if any), what was asked and what was done.
 const detailed=[];for(const c of open)detailed.push(await commitDetail(c.sha));
 for(const c of detailed)say(`  ${c.sha.slice(0,7)} ${c.subject} — made by ${personLabel(c.author,c.login)||'unknown'}${c.pr?`, PR #${c.pr}`:', no pull request'}; asked by ${c.askedBy||'not written'}; question ${c.question?'written':'not written'}.`);
 const top=summarise(detailed,{askedBy:process.env.RELEASE_ASKED_BY||''});
 await approve(token,{headSha:head,title:'Release of main',...top,files,commits:detailed.map(forRequest),runUrl},'Release');
}

if(process.argv[1]&&import.meta.url===new URL(`file://${process.argv[1].replaceAll('\\','/').replace(/^(?=[A-Za-z]:)/,'/')}`).href){
 const mode=process.argv[2];
 await (mode==='pr'?pullRequest():mode==='release'?release():stop('Use: node scripts/batch-change-approval.mjs pr|release'));
}
