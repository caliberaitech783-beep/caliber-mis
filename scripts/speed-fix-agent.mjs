// The Fix it agent's steps around the AI (.github/workflows/speed-fix-agent.yml; owner, 12 Dec 2026).
//   claim    take the oldest waiting Fix it request from Pulse-II and write the AI's brief (.speed-fix/prompt.md)
//   note     the AI's own update line for the user's progress pop-up ("node scripts/speed-fix-agent.mjs note ...")
//   relay    in the background: sends the AI's update lines, and Claude's own working lines read from its stream
//            (.speed-fix/stream.jsonl: "Reading …", "Editing …", "Running tests …"), to Pulse-II every 15 seconds
//   show     reads Claude's stream on stdin and prints the same working lines in the GitHub log
//   publish  after the AI: check what it changed, commit it to its own branch, open the pull request, start the checks
//   finish   wait for the checks; autopilot (owner, 12 Dec 2026: speed fixes need no approval). Once every check passes,
//            merge and release at once, at any time of day (owner, 12 Dec 2026: no more waiting for 2 AM)
//   release  a fix left "ready" from the old night window: merge, release, and wait until it is live on Pulse-II
// Every way out reports back to Pulse-II, which tells the MIS members on Telegram.
import {execFileSync} from 'node:child_process';
import {appendFileSync,closeSync,existsSync,fstatSync,mkdirSync,openSync,readFileSync,readSync,writeFileSync} from 'node:fs';
import {createInterface} from 'node:readline';
import {identity,api} from './batch-change-approval.mjs';

const DIR='.speed-fix',LOG=`${DIR}/progress.log`,SENT=`${DIR}/progress.sent`,STOP=`${DIR}/relay.stop`,STREAM=`${DIR}/stream.jsonl`;
const WAIT_CHECKS_MS=Number(process.env.SPEED_FIX_CHECKS_MS||50*60000),WAIT_MERGE_MS=Number(process.env.SPEED_FIX_MERGE_MS||20*60000),
 WAIT_LIVE_MS=Number(process.env.SPEED_FIX_LIVE_MS||150*60000),POLL_MS=Number(process.env.SPEED_FIX_POLL_MS||30000);
const HEALTH=process.env.SPEED_FIX_HEALTH_URL||'https://pulse-ll.cmll.in/api/health';
// The AI may change app code and tests only. Workflows, scripts, packages and the gates themselves are never its to change.
const ALLOWED=/^(?:server\.mjs$|(?:server|shared|src|test)\/)/;
const NEVER=/^(?:shared\/batch-change-files\.mjs|shared\/speed-report\.mjs|shared\/speed-fix-steps\.mjs|server\/routes\/(?:batch-change-approval|speed-fix|release-otp)\.mjs|server\/services\/(?:github-oidc|speed-fix-people)\.mjs|test\/(?:speed-gate|batch-change-approval|speed-fix|speed-fix-live)\.test\.mjs)$/;

const say=line=>{console.log(line);if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,line+'\n');};
const output=(name,value)=>{if(process.env.GITHUB_OUTPUT)appendFileSync(process.env.GITHUB_OUTPUT,`${name}=${value}\n`);};
const sh=(cmd,...args)=>execFileSync(cmd,args,{encoding:'utf8',maxBuffer:64*1024*1024}).trim();
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const seconds=ms=>`${(Number(ms||0)/1000).toFixed(1)} s`;
const blockLabel=start=>`${String(start).padStart(2,'0')}:00–${String(start+2).padStart(2,'0')}:00`;

// The files `git status --porcelain` names. Each line is two status letters, a space, then the path; the first line
// of a changed (not new) file starts with a space (" M server/..."), so the output must not be trimmed before it is
// cut: trimmed, the first path lost its first letter and every such fix was refused as "erver/..." (12 Dec 2026).
export function porcelainFiles(output){
 return String(output||'').split('\n').map(line=>line.replace(/\r$/,'')).filter(line=>line.length>3)
  .map(line=>line.slice(3).split(' -> ').pop().replace(/^"|"$/g,''));
}
export function changedFilesProblem(files){
 const bad=files.filter(f=>!ALLOWED.test(f)||NEVER.test(f));
 return bad.length?`The AI changed files it may not change: ${bad.join(', ')}.`:'';
}

// Only the Actions runner reads this snapshot, once per claimed scan-open issue.
// Keep it separate from the size-limited general context so slow reads aren't cut off.
export async function scanEvidence(request,get=fetch){
 if(request.action!=='scan-open')return '';
 const missing='Recent scan timings unavailable. Record the evidence gap and use local tests.';
 try{
  const response=await get(HEALTH,{signal:AbortSignal.timeout(5000)});
  if(!response.ok)return missing;
  const stats=(await response.json())?.scanReading?.entryReadSteps;
  if(!stats?.reads)return missing;
  return [
   'Recent scan reads in milliseconds (entryReadSteps). This rolling sample may differ from the alert window.',
   'Compare full and partial reads and afterWarmup. Separate queue and connection waits from card checks and filling.',
   'Use the slowest individual reads. Do not add maxima across requests or count fillSteps twice.',
   JSON.stringify(stats)
  ].join('\n');
 }catch{return missing;}
}

export function agentBrief(request,context={},evidence=''){
 const f=request.figures||{};
 return [
  `# Speed fix for Pulse-II MIS: ${request.actionName}`,
  '',
  `A user (${request.requestedBy?.name||request.requestedBy?.login}) pressed Fix it on the dashboard Speed report.`,
  `On ${request.date}, ${blockLabel(request.start)} India time, "${request.actionName}" was ${request.colour==='red'?'over its limit (red)':'close to its limit (orange)'}:`,
  `${f.count} calls, average ${seconds(f.averageMs)}, worst ${seconds(f.maxMs)}, ${f.count?Math.floor(f.within*100/f.count):0}% inside the ${seconds(f.limitMs)} limit.`,
  'The owner\'s hard rule: 95 of every 100 calls finish inside the limit (open scan batch 3 s, scan batch list 2 s, open VLB batch 3 s, card auto-save 3 s, close batch 10 s).',
  '',
  ...(evidence?[evidence,'']:[]),
  '## Live figures when the fix was taken (JSON)',
  '```json',JSON.stringify(context,null,1).slice(0,12000),'```',
  '',
  '## Your task',
  `1. Find why "${request.actionName}" is slow in this repository's code (its route is in server.mjs and server/routes, rules in server/rules, shared/).`,
  'Trace the slow step into its helpers and tests. Check at least two plausible causes against the timings and run a relevant local test or synthetic reproduction before concluding. Never run workloads against production.',
  'If a tool fails, retry with a simpler command or another allowed tool. Use Write for the summary. A tool error alone does not explain a slow request.',
  '2. Make it faster WITHOUT changing what it does: the same answers, the same checks, the same rules, the same saved data. A speed fix only: fewer database round trips, a narrower read, a missing plain-column index, work done side by side, a cache of master lists. Never remove a check, a rule or a refusal to save time.',
  '3. Keep the change small and in server.mjs, server/, shared/, src/ or test/ only. Never touch .github/, scripts/, package files, the speed gate or the approval gate.',
  '4. Add or update a test under test/ that shows the change, then run it with `node --test <file>` and run `node --test test/speed-gate.test.mjs` plus the tests of every file you changed. All must pass.',
  '5. Do not commit, push or open a pull request: the workflow does that after you. There is no human approval: it goes live on its own, at once, as soon as every check passes, so be careful.',
  `6. Write ${DIR}/summary.md: 3 to 6 short lines in plain English for a non-technical owner: what was slow, what you changed, what the tests and speed gate showed. If you found no safe fix, change no code and say why in ${DIR}/summary.md.`,
  '',
  'If unchanged, start the summary with a specific reason and the evidence still needed in 220 characters for Telegram. Include the hypotheses checked and test results below it. Omit secrets, personal data, raw errors and links. Never guess a cause or force a change.',
  '## Updates for the user',
  'The user who pressed Fix it watches your progress in a pop-up. Send a short update at each stage with',
  '`node scripts/speed-fix-agent.mjs note "<one short line>"`: when you start reading the code, when you find the cause,',
  'when you start the change, when the tests run, and their result. 4 to 8 updates in all, each one plain-English sentence',
  'a site user understands (no code, no file names), for example: "Found the cause: the save reads the whole site list every time."',
 ].join('\n');
}

async function claim(){
 // A fix left "ready" by the old night window goes live first; then new requests.
 const ready=await api(await identity(),'/api/speed-fix/claim-release',{});
 if(ready.request){
  mkdirSync(DIR,{recursive:true});writeFileSync(`${DIR}/request.json`,JSON.stringify(ready.request));
  say(`Speed fix ${ready.request.id}: PR #${ready.request.prNumber} goes live now.`);
  output('found','true');output('mode','release');output('id',ready.request.id);output('pr',String(ready.request.prNumber||''));return;
 }
 const token=await identity();
 const answer=await api(token,'/api/speed-fix/claim',{});
 if(answer.error){say('Speed fix: Pulse-II could not be asked. '+answer.error);output('found','false');return;}
 if(!answer.request){say('Speed fix: no Fix it request is waiting.');output('found','false');return;}
 const r=answer.request;
 mkdirSync(DIR,{recursive:true});
 writeFileSync(`${DIR}/request.json`,JSON.stringify(r));
 const brief=agentBrief(r,answer.context||{},await scanEvidence(r));
 writeFileSync(`${DIR}/prompt.md`,brief);
 // The brief for the AI step, as a multi-line step output.
 const mark='BRIEF_'+r.id;
 if(process.env.GITHUB_OUTPUT)appendFileSync(process.env.GITHUB_OUTPUT,`prompt<<${mark}\n${brief}\n${mark}\n`);
 say(`Speed fix ${r.id}: ${r.actionName}, ${r.date} ${blockLabel(r.start)}, asked by ${r.requestedBy?.name||r.requestedBy?.login}.`);
 output('found','true');output('mode','fix');output('id',r.id);output('branch',`speed-fix/${r.id}`);
}

const request=()=>JSON.parse(readFileSync(`${DIR}/request.json`,'utf8'));
const summary=()=>existsSync(`${DIR}/summary.md`)?readFileSync(`${DIR}/summary.md`,'utf8').trim().slice(0,1500):'';
// A GitHub identity lasts only minutes, and a fix run lasts hours: every call to Pulse-II asks for a fresh one.
async function tellPulse(path,body){try{const a=await api(await identity(),path,body);if(a.error)console.log('Pulse-II not told: '+a.error);return a;}catch(e){console.log('Pulse-II not told: '+(e?.message||e));return {error:String(e?.message||e)};}}
const progress=(id,text,extra={})=>tellPulse('/api/speed-fix/progress',{id,text,...extra});
async function end(id,status,note,extra={}){writeFileSync(`${DIR}/reported`,status);say(`Speed fix ${id}: ${status}. ${note}`);await tellPulse('/api/speed-fix/finish',{id,status,note,summary:summary(),...extra});if(status==='failed')process.exit(1);}

// The AI's update lines: written to a file by "note", sent by "relay" (the AI step itself needs no identity).
function note(){
 const text=process.argv.slice(3).join(' ').replace(/\s+/g,' ').trim().slice(0,300);
 if(!text){console.log('Use: node scripts/speed-fix-agent.mjs note "one short line"');process.exit(1);}
 mkdirSync(DIR,{recursive:true});appendFileSync(LOG,text+'\n');console.log('Update noted for the user.');
}
async function sendNotes(id){
 const lines=existsSync(LOG)?readFileSync(LOG,'utf8').split('\n').filter(Boolean):[];
 const done=existsSync(SENT)?Number(readFileSync(SENT,'utf8'))||0:0;
 for(let i=done;i<lines.length;i++){await progress(id,'Claude: '+lines[i]);writeFileSync(SENT,String(i+1));}
}
// Claude's stream (claude -p --output-format stream-json --verbose), one JSON event a line, turned into the lines a
// person sees in Claude Code: what it says, each file it reads, searches or edits, each command and test result.
// Thinking is not shown; nor is the note command (its lines come through the updates). Returns [{text,kind}].
const quote=text=>String(text??'').replace(/\s+/g,' ').trim();
const cut=(text,max)=>{const t=quote(text);return t.length>max?t.slice(0,max-1)+'…':t;};
export function streamLines(event,{root=process.env.GITHUB_WORKSPACE||process.cwd()}={}){
 const file=path=>{const p=String(path||'').replaceAll('\\','/'),base=String(root||'').replaceAll('\\','/').replace(/\/$/,'');return base&&p.startsWith(base+'/')?p.slice(base.length+1):p;};
 const out=[];
 if(event?.type==='system'&&event.subtype==='init')out.push({kind:'say',text:'Claude started and is reading the brief.'});
 if(event?.type==='assistant')for(const part of event.message?.content||[]){
  if(part.type==='text'&&quote(part.text))out.push({kind:'say',text:cut(part.text,240)});
  if(part.type!=='tool_use')continue;
  const i=part.input||{};
  if(part.name==='Read')out.push({kind:'read',text:`Reading ${file(i.file_path)}`});
  else if(part.name==='Grep')out.push({kind:'search',text:cut(`Searching the code for "${i.pattern}"${i.path?` in ${file(i.path)}`:''}`,240)});
  else if(part.name==='Glob')out.push({kind:'search',text:cut(`Looking for files: ${i.pattern}`,240)});
  else if(part.name==='Edit'||part.name==='MultiEdit')out.push({kind:'edit',text:`Editing ${file(i.file_path)}`});
  else if(part.name==='Write')out.push({kind:'edit',text:`Writing ${file(i.file_path)}`});
  else if(part.name==='TodoWrite'){const now=(i.todos||[]).find(t=>t.status==='in_progress');if(now)out.push({kind:'plan',text:cut(`Next: ${now.activeForm||now.content}`,240)});}
  else if(part.name==='Bash'){
   const cmd=quote(i.command);
   if(/speed-fix-agent\.mjs note\b/.test(cmd))continue;
   out.push(/node --test|npm test/.test(cmd)?{kind:'test',text:cut(`Running tests: ${cmd}`,240)}:{kind:'run',text:cut(`Running: ${cmd}`,240)});
  }
  else out.push({kind:'run',text:cut(`${part.name} ${i.description||''}`,240)});
 }
 if(event?.type==='user')for(const part of event.message?.content||[]){
  if(part.type!=='tool_result')continue;
  const body=Array.isArray(part.content)?part.content.map(c=>c.text||'').join('\n'):String(part.content||'');
  const pass=/^# pass (\d+)/m.exec(body),failed=/^# fail (\d+)/m.exec(body);
  if(pass&&failed)out.push({kind:Number(failed[1])?'error':'test',text:`Tests: ${pass[1]} passed, ${failed[1]} failed`});
  else if(part.is_error)out.push({kind:'error',text:cut(`That step did not work: ${body}`,200)});
 }
 if(event?.type==='result')out.push({kind:'done',text:event.subtype==='success'?`Claude finished its work (${event.num_turns||0} steps, ${Math.round((event.duration_ms||0)/60000)} min).`
  :event.subtype==='error_max_turns'?`Claude stopped: it reached its step limit (${event.num_turns||0} steps).`:`Claude stopped: ${cut(event.subtype||'error',80)}.`});
 return out;
}
// Claude's steps so far: one for each message it wrote.
export const streamTurn=(event,seen)=>{if(event?.type==='assistant'&&event.message?.id)seen.add(event.message.id);return seen.size;};

// Reads the stream file from where it stopped; only whole lines.
export function readStream(state,file=STREAM){
 if(!existsSync(file))return [];
 const fd=openSync(file,'r');
 try{
  const size=fstatSync(fd).size;if(size<=state.offset)return [];
  const buffer=Buffer.alloc(size-state.offset);readSync(fd,buffer,0,buffer.length,state.offset);
  const text=buffer.toString('utf8'),end=text.lastIndexOf('\n');if(end<0)return [];
  state.offset+=Buffer.byteLength(text.slice(0,end+1));
  const lines=[];
  for(const raw of text.slice(0,end).split('\n')){
   let event;try{event=JSON.parse(raw);}catch{continue;}
   state.turns=streamTurn(event,state.seen);
   for(const line of streamLines(event))lines.push({...line,at:new Date().toISOString()});
  }
  return lines;
 }finally{closeSync(fd);}
}
async function sendActivity(id,state){
 state.pending.push(...readStream(state));
 if(!state.pending.length&&state.turns===state.sentTurns)return;
 const batch=state.pending.slice(0,60);
 const answer=await progress(id,'',{activity:batch,turns:state.turns});
 if(answer?.error)return;
 state.pending.splice(0,batch.length);state.sentTurns=state.turns;
}
export const streamState=()=>({offset:0,seen:new Set(),turns:0,sentTurns:-1,pending:[]});
async function relay(){
 const id=request().id,state=streamState();
 let last=0;
 while(!existsSync(STOP)){
  // The stream file is read every 3 seconds (so each line keeps nearly its own time) and sent every 15 seconds.
  state.pending.push(...readStream(state));
  if(Date.now()-last>=15000){last=Date.now();await sendNotes(id).catch(()=>{});await sendActivity(id,state).catch(()=>{});}
  await pause(3000);
 }
 await sendActivity(id,state).catch(()=>{});
}
// The same lines in the GitHub log, while the raw stream goes to the file.
async function show(){
 for await(const raw of createInterface({input:process.stdin})){
  try{for(const line of streamLines(JSON.parse(raw)))console.log(`[${line.kind}] ${line.text}`);}catch{}
 }
}

export function noFixNote(report){
 const reason=cut(String(report||'').trim().split(/\r?\n/)[0],240);
 return reason?`No change published. ${reason}`:'Neither review produced a change or a usable explanation. Check the investigation log in GitHub Actions.';
}

async function publish(){
 const r=request();
 writeFileSync(STOP,'1');await sendNotes(r.id).catch(()=>{});
 // The relay sends Claude's last working lines itself once it sees the stop file (within 3 seconds).
 const files=porcelainFiles(execFileSync('git',['status','--porcelain','--untracked-files=all'],{encoding:'utf8',maxBuffer:64*1024*1024})).filter(f=>!f.startsWith(DIR+'/'));
 if(!files.length){
  output('pr','');
  const first=`${DIR}/first-review.md`;
  return end(r.id,'no-fix',noFixNote(summary()||(existsSync(first)?readFileSync(first,'utf8'):'')));
 }
 const problem=changedFilesProblem(files);
 if(problem){output('pr','');return end(r.id,'failed',problem+' Nothing was published.');}
 const branch=`speed-fix/${r.id}`,who=r.requestedBy?.name||r.requestedBy?.login||'a user';
 sh('git','config','user.name','Pulse-II speed fix agent');sh('git','config','user.email','speed-fix-agent@users.noreply.github.com');
 sh('git','checkout','-b',branch);sh('git','add','--',...files);
 sh('git','commit','-m',`AI speed fix: ${r.actionName} (${r.date} ${blockLabel(r.start)})\n\n${summary()}\n\nAsked by: ${who} (Fix it on the Speed report)`);
 sh('git','push','origin',branch);
 const body=[`## AI speed fix · ${r.actionName}`,'',`Asked with **Fix it** on the dashboard Speed report for ${r.date}, ${blockLabel(r.start)} (${r.colour}).`,'','## Why',`${r.actionName} was slow.`,'','## Change',summary()||'(The AI wrote no summary.)','',
  `Files: ${files.map(f=>'`'+f+'`').join(', ')}`,'','Autopilot: merged and released on its own once every check passes (owner, 12 Dec 2026).','',`Asked by: ${who}`].join('\n');
 writeFileSync(`${DIR}/pr-body.md`,body);
 const url=sh('gh','pr','create','--base','main','--head',branch,'--title',`AI speed fix: ${r.actionName} (${r.date} ${blockLabel(r.start)})`,'--body-file',`${DIR}/pr-body.md`);
 const pr=Number(/\/pull\/(\d+)/.exec(url)?.[1]);
 // A pull request opened by the workflow's own token starts no check by itself: start MIS validation on its branch.
 sh('gh','workflow','run','ci.yml','--ref',branch);
 output('pr',String(pr));
 say(`Speed fix ${r.id}: pull request ${url} opened; checks started.`);
 await progress(r.id,`Fix written (${files.length} file${files.length===1?'':'s'}). Tests and the speed gate are running now (about 20 minutes).`,{status:'checks',prNumber:pr});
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

// Is the merge commit inside the version Pulse-II runs now?
async function liveHas(commit){
 try{
  const live=String((await (await fetch(HEALTH,{signal:AbortSignal.timeout(20000)})).json())?.commit||'');
  if(!/^[0-9a-f]{40}$/.test(live))return false;
  if(live===commit)return true;
  sh('git','fetch','-q','origin','main');
  execFileSync('git',['merge-base','--is-ancestor',commit,live]);return true;
 }catch{return false;}
}

async function finish(){
 const r=request(),pr=Number(process.env.SPEED_FIX_PR);
 const who=r.requestedBy?.name||r.requestedBy?.login||'';
 let info,state='waiting';const until=Date.now()+WAIT_CHECKS_MS;
 while(Date.now()<until){
  await pause(POLL_MS);
  info=JSON.parse(sh('gh','pr','view',String(pr),'--json','headRefOid,files,statusCheckRollup,title'));
  state=checksState(info.statusCheckRollup);
  if(state!=='waiting')break;
 }
 if(state!=='passed')return end(r.id,'failed',state==='waiting'?'The tests did not finish within 50 minutes.':`The tests did not pass (${state.slice(8)}), so nothing went live. PR #${pr} stays open for a person to look at.`,{prNumber:pr});
 // Immediate (owner, 12 Dec 2026): no waiting for the night window.
 await goLive(r,pr,info);
}

// A fix left "ready" by the old night window. Its pull request must still be open with every check passed.
async function release(){
 const r=request(),pr=Number(r.prNumber);
 if(!pr)return end(r.id,'failed','The fix has no pull request.');
 const info=JSON.parse(sh('gh','pr','view',String(pr),'--json','state,headRefOid,files,statusCheckRollup,title'));
 if(info.state!=='OPEN')return end(r.id,'failed',`PR #${pr} is ${info.state.toLowerCase()}, so it was not released.`,{prNumber:pr});
 const state=checksState(info.statusCheckRollup);
 if(state!=='passed')return end(r.id,'failed',`PR #${pr} no longer has every check passed (${state}), so it was not released.`,{prNumber:pr});
 await goLive(r,pr,info);
}

async function goLive(r,pr,info){
 const who=r.auto?'Autopilot':r.requestedBy?.name||r.requestedBy?.login||'';
 // Autopilot: kept as approved, so the production release's batch gate lets it through with no Telegram tap.
 const files=(info.files||[]).map(f=>f.path);
 const runUrl=`${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`;
 const question=`${who||'A user'} pressed Fix it on the Speed report: "${r.actionName}" on ${r.date}, ${blockLabel(r.start)} India time, was slow.`;
 const approved=await tellPulse('/api/batch-approval/request',{headSha:info.headRefOid,prNumber:pr,title:info.title,askedBy:who,madeBy:'AI speed fix agent',question,fix:info.title,files,runUrl,autopilot:true});
 if(approved.status!=='approved')return end(r.id,'failed','The autopilot pass could not be recorded: '+(approved.error||approved.status),{prNumber:pr});
 sh('gh','workflow','run','merge-and-release.yml','--ref','main','-f',`pr=${pr}`,'-f',`requested_by=AI speed fix (autopilot) for ${who}`.slice(0,120));
 await progress(r.id,`Every test and the speed gate passed. Going live now: merge and release (about 45 minutes; the site may be slow for a few minutes during the switch).`,{status:'releasing',prNumber:pr});
 let merge='';const mergeUntil=Date.now()+WAIT_MERGE_MS;
 while(!merge&&Date.now()<mergeUntil){
  await pause(POLL_MS);
  const view=JSON.parse(sh('gh','pr','view',String(pr),'--json','state,mergeCommit'));
  if(view.state==='MERGED')merge=view.mergeCommit?.oid||'';
  else if(view.state==='CLOSED')return end(r.id,'failed',`PR #${pr} was closed without merging.`,{prNumber:pr});
 }
 if(!merge)return end(r.id,'failed',`PR #${pr} could not be merged within 20 minutes.`,{prNumber:pr});
 await progress(r.id,'Merged. The release to Pulse-II is running.');
 const liveUntil=Date.now()+WAIT_LIVE_MS;
 while(Date.now()<liveUntil){
  if(await liveHas(merge))return end(r.id,'live',`Live on Pulse-II (version ${merge.slice(0,7)}).`,{prNumber:pr});
  await pause(60000);
 }
 await end(r.id,'failed',`Merged, but not live on Pulse-II within 2.5 hours. The release needs a look.`,{prNumber:pr});
}

if(process.argv[1]&&import.meta.url===new URL(`file://${process.argv[1].replaceAll('\\','/').replace(/^(?=[A-Za-z]:)/,'/')}`).href){
 const step={claim,note,relay,show,publish,finish,release}[process.argv[2]];
 if(!step){console.log('Use: node scripts/speed-fix-agent.mjs claim|note|relay|show|publish|finish|release');process.exit(1);}
 await step();
}
