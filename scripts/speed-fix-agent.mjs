// The Fix it agent's steps around the AI (.github/workflows/speed-fix-agent.yml; owner, 12 Dec 2026).
//   claim    take the oldest waiting Fix it request from Pulse-II and write the AI's brief (.speed-fix/prompt.md)
//   publish  after the AI: check what it changed, commit it to its own branch, open the pull request, start the checks
//   finish   wait for the checks, ask Mohit Chadda or Dhruv on Telegram, then merge and release (merge-and-release.yml)
// Every way out reports back to Pulse-II, so the Speed report shows how each request ended.
import {execFileSync} from 'node:child_process';
import {appendFileSync,existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {identity,api} from './batch-change-approval.mjs';

const DIR='.speed-fix';
const WAIT_CHECKS_MS=Number(process.env.SPEED_FIX_CHECKS_MS||50*60000),WAIT_TAP_MS=Number(process.env.SPEED_FIX_TAP_MS||21*60000),POLL_MS=Number(process.env.SPEED_FIX_POLL_MS||30000);
// The AI may change app code and tests only. Workflows, scripts, packages and the gates themselves are never its to change.
const ALLOWED=/^(?:server\.mjs$|(?:server|shared|src|test)\/)/;
const NEVER=/^(?:shared\/batch-change-files\.mjs|shared\/speed-report\.mjs|server\/routes\/(?:batch-change-approval|speed-fix|release-otp)\.mjs|server\/services\/github-oidc\.mjs|test\/(?:speed-gate|batch-change-approval|speed-fix)\.test\.mjs)$/;

const say=line=>{console.log(line);if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,line+'\n');};
const output=(name,value)=>{if(process.env.GITHUB_OUTPUT)appendFileSync(process.env.GITHUB_OUTPUT,`${name}=${value}\n`);};
const sh=(cmd,...args)=>execFileSync(cmd,args,{encoding:'utf8',maxBuffer:64*1024*1024}).trim();
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const seconds=ms=>`${(Number(ms||0)/1000).toFixed(1)} s`;
const blockLabel=start=>`${String(start).padStart(2,'0')}:00–${String(start+2).padStart(2,'0')}:00`;

export function changedFilesProblem(files){
 const bad=files.filter(f=>!ALLOWED.test(f)||NEVER.test(f));
 return bad.length?`The AI changed files it may not change: ${bad.join(', ')}.`:'';
}

export function agentBrief(request,context={}){
 const f=request.figures||{};
 return [
  `# Speed fix for Pulse-II MIS: ${request.actionName}`,
  '',
  `A user (${request.requestedBy?.name||request.requestedBy?.login}) pressed Fix it on the dashboard Speed report.`,
  `On ${request.date}, ${blockLabel(request.start)} India time, "${request.actionName}" was ${request.colour==='red'?'over its limit (red)':'close to its limit (orange)'}:`,
  `${f.count} calls, average ${seconds(f.averageMs)}, worst ${seconds(f.maxMs)}, ${f.count?Math.floor(f.within*100/f.count):0}% inside the ${seconds(f.limitMs)} limit.`,
  'The owner\'s hard rule: 95 of every 100 calls finish inside the limit (open scan batch 3 s, scan batch list 2 s, open VLB batch 3 s, card auto-save 3 s, close batch 10 s).',
  '',
  '## Live figures when the fix was taken (JSON)',
  '```json',JSON.stringify(context,null,1).slice(0,12000),'```',
  '',
  '## Your task',
  `1. Find why "${request.actionName}" is slow in this repository's code (its route is in server.mjs and server/routes, rules in server/rules, shared/).`,
  '2. Make it faster WITHOUT changing what it does: the same answers, the same checks, the same rules, the same saved data. A speed fix only: fewer database round trips, a narrower read, a missing plain-column index, work done side by side, a cache of master lists. Never remove a check, a rule or a refusal to save time.',
  '3. Keep the change small and in server.mjs, server/, shared/, src/ or test/ only. Never touch .github/, scripts/, package files, the speed gate or the approval gate.',
  '4. Add or update a test under test/ that shows the change, then run it with `node --test <file>` and run `node --test test/speed-gate.test.mjs` plus the tests of every file you changed. All must pass.',
  '5. Do not commit, push or open a pull request: the workflow does that after you.',
  `6. Write ${DIR}/summary.md: 3 to 6 short lines in plain English for a non-technical owner: what was slow, what you changed, what the tests and speed gate showed. If you found no safe fix, change no code and say why in ${DIR}/summary.md.`,
 ].join('\n');
}

async function claim(){
 const token=await identity();
 const answer=await api(token,'/api/speed-fix/claim',{});
 if(answer.error){say('Speed fix: Pulse-II could not be asked. '+answer.error);output('found','false');return;}
 if(!answer.request){say('Speed fix: no Fix it request is waiting.');output('found','false');return;}
 const r=answer.request;
 mkdirSync(DIR,{recursive:true});
 writeFileSync(`${DIR}/request.json`,JSON.stringify(r));
 const brief=agentBrief(r,answer.context||{});
 writeFileSync(`${DIR}/prompt.md`,brief);
 // The brief for the AI step, as a multi-line step output.
 const mark='BRIEF_'+r.id;
 if(process.env.GITHUB_OUTPUT)appendFileSync(process.env.GITHUB_OUTPUT,`prompt<<${mark}\n${brief}\n${mark}\n`);
 say(`Speed fix ${r.id}: ${r.actionName}, ${r.date} ${blockLabel(r.start)}, asked by ${r.requestedBy?.name||r.requestedBy?.login}.`);
 output('found','true');output('id',r.id);output('branch',`speed-fix/${r.id}`);
}

const request=()=>JSON.parse(readFileSync(`${DIR}/request.json`,'utf8'));
const summary=()=>existsSync(`${DIR}/summary.md`)?readFileSync(`${DIR}/summary.md`,'utf8').trim().slice(0,1500):'';
// A GitHub identity lasts only minutes, and a fix run lasts over an hour: every call to Pulse-II asks for a fresh one.
async function report(token,body){const a=await api(await identity(),'/api/speed-fix/finish',body);if(a.error)console.log('Pulse-II not told: '+a.error);}
async function end(token,id,status,note,extra={}){writeFileSync(`${DIR}/reported`,status);say(`Speed fix ${id}: ${status}. ${note}`);await report(token,{id,status,note,summary:summary(),...extra});if(status==='failed'||status==='rejected')process.exit(1);}

async function publish(){
 const r=request(),token=await identity();
 const files=sh('git','status','--porcelain','--untracked-files=all').split('\n').filter(Boolean).map(l=>l.slice(3).replace(/^"|"$/g,'').split(' -> ').pop()).filter(f=>!f.startsWith(DIR+'/'));
 if(!files.length){output('pr','');return end(token,r.id,'no-fix','The AI found no safe speed fix; nothing was changed.');}
 const problem=changedFilesProblem(files);
 if(problem){output('pr','');return end(token,r.id,'failed',problem+' Nothing was published.');}
 const branch=`speed-fix/${r.id}`,who=r.requestedBy?.name||r.requestedBy?.login||'a user';
 sh('git','config','user.name','Pulse-II speed fix agent');sh('git','config','user.email','speed-fix-agent@users.noreply.github.com');
 sh('git','checkout','-b',branch);sh('git','add','--',...files);
 sh('git','commit','-m',`AI speed fix: ${r.actionName} (${r.date} ${blockLabel(r.start)})\n\n${summary()}\n\nAsked by: ${who} (Fix it on the Speed report)`);
 sh('git','push','origin',branch);
 const body=[`## AI speed fix · ${r.actionName}`,'',`Asked with **Fix it** on the dashboard Speed report for ${r.date}, ${blockLabel(r.start)} (${r.colour}).`,'',summary()||'(The AI wrote no summary.)','',
  `Files: ${files.map(f=>'`'+f+'`').join(', ')}`,'','Goes live only after Mohit Chadda or Dhruv taps Approve on Telegram, and only if every check passes.','',`Asked by: ${who}`].join('\n');
 writeFileSync(`${DIR}/pr-body.md`,body);
 const url=sh('gh','pr','create','--base','main','--head',branch,'--title',`AI speed fix: ${r.actionName} (${r.date} ${blockLabel(r.start)})`,'--body-file',`${DIR}/pr-body.md`);
 const pr=Number(/\/pull\/(\d+)/.exec(url)?.[1]);
 // A pull request opened by the workflow's own token starts no check by itself: start MIS validation on its branch.
 sh('gh','workflow','run','ci.yml','--ref',branch);
 output('pr',String(pr));
 say(`Speed fix ${r.id}: pull request ${url} opened; checks started.`);
 await report(token,{id:r.id,status:'pr',prNumber:pr,summary:summary()});
}

// "passed", "failed: …" or "waiting" for build and logbook-layout on the pull request's head.
export function checksState(rollup){
 const rows=rollup||[],name=r=>r.name||r.context||'',done=r=>(r.status||'COMPLETED')==='COMPLETED'&&!['PENDING','EXPECTED'].includes(r.state);
 const ok=r=>['SUCCESS','NEUTRAL','SKIPPED'].includes(r.conclusion||r.state);
 const failed=rows.filter(r=>done(r)&&!ok(r)).map(name);
 if(failed.length)return 'failed: '+failed.join(', ');
 const need=['build','logbook-layout'];
 return need.every(n=>rows.some(r=>name(r)===n&&done(r)&&ok(r)))&&rows.every(done)?'passed':'waiting';
}

async function finish(){
 const r=request(),pr=Number(process.env.SPEED_FIX_PR),token=await identity();
 const who=r.requestedBy?.name||r.requestedBy?.login||'';
 let info,state='waiting';const until=Date.now()+WAIT_CHECKS_MS;
 while(Date.now()<until){
  await pause(POLL_MS);
  info=JSON.parse(sh('gh','pr','view',String(pr),'--json','headRefOid,files,statusCheckRollup,title'));
  state=checksState(info.statusCheckRollup);
  if(state!=='waiting')break;
 }
 if(state!=='passed')return end(token,r.id,'failed',state==='waiting'?'The checks did not finish within 50 minutes.':`The checks did not pass (${state.slice(8)}). PR #${pr} stays open for a person to look at.`,{prNumber:pr});
 say(`PR #${pr}: every check passed. Asking Mohit Chadda and Dhruv on Telegram.`);
 const files=(info.files||[]).map(f=>f.path);
 const runUrl=`${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`;
 // The approver sees what was asked and by whom (owner, 12 Dec 2026).
 const question=`${who||'A user'} pressed Fix it on the Speed report: "${r.actionName}" on ${r.date}, ${blockLabel(r.start)} India time, was ${r.colour==='red'?'over its limit (red)':'close to its limit (orange)'}.`;
 const asked=await api(await identity(),'/api/batch-approval/request',{headSha:info.headRefOid,prNumber:pr,title:info.title,askedBy:who,madeBy:'AI speed fix agent',question,fix:info.title,files,runUrl});
 if(asked.error)return end(token,r.id,'failed','Approval could not be asked: '+asked.error,{prNumber:pr});
 let decided=asked.status==='approved'?asked.by:'';
 const tapUntil=Date.now()+WAIT_TAP_MS;
 while(!decided&&Date.now()<tapUntil){
  await pause(15000);
  const s=await api(await identity(),'/api/batch-approval/status',{id:asked.id});
  if(s.status==='approved')decided=s.by;
  else if(s.status==='rejected')return end(token,r.id,'rejected',`Rejected by ${s.by} on Telegram. PR #${pr} is not merged.`,{prNumber:pr});
  else if(s.status==='expired'||s.status==='missing')break;
 }
 if(!decided)return end(token,r.id,'failed',`Nobody tapped Approve within 20 minutes. PR #${pr} stays open; it can be merged by hand later.`,{prNumber:pr});
 sh('gh','workflow','run','merge-and-release.yml','--ref','main','-f',`pr=${pr}`,'-f',`requested_by=AI speed fix for ${who}, approved by ${decided}`.slice(0,120));
 await end(token,r.id,'live',`Approved by ${decided}. Merge and release of PR #${pr} started.`,{prNumber:pr});
}

if(process.argv[1]&&import.meta.url===new URL(`file://${process.argv[1].replaceAll('\\','/').replace(/^(?=[A-Za-z]:)/,'/')}`).href){
 const step={claim,publish,finish}[process.argv[2]];
 if(!step){console.log('Use: node scripts/speed-fix-agent.mjs claim|publish|finish');process.exit(1);}
 await step();
}
