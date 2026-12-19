import {randomUUID} from 'node:crypto';

// Owner, 12 Dec 2026: a change to MIS batch work (shared/batch-change-files.mjs) goes live only after Mohit Chadda,
// Dhruv, Stupal or Anoop taps Approve on Telegram (Stupal and Anoop added 19 Dec 2026). One tap is enough. Two GitHub
// workflows ask, each with its own GitHub identity:
//   - "Batch change approval" (.github/workflows/batch-change-approval.yml), a check on every pull request:
//     before the merge, for the pull request's head commit;
//   - the production release (main_caliber-mis-783.yml), when main holds a batch change that no Approve covers
//     (a direct push to main, or a merge made while its check was not green): for main's commit.
// An Approve covers the approved commit and every commit before it (the release checks that with git).
//   POST /api/batch-approval/request         sends Approve / Reject, or answers "approved" if this commit already is;
//   POST /api/batch-approval/status {id}     what was tapped;
//   POST /api/batch-approval/approved-heads  approved commits of the last 90 days (release only).
export const BATCH_APPROVAL_KEY='batch_change_approvals';
export const BATCH_APPROVAL_TTL_MINUTES=20;
// MIS logins of the approvers (owner, 12 Dec 2026: "me, dhruv"; stupal and anoop added 19 Dec 2026, with the owner's
// agreement as told by Stupal). Logins, not numbers: no phone number in this code.
export const BATCH_APPROVER_LOGINS=Object.freeze(['mohitchadda','dhruv','stupal','anoop']);
// Who "approves" an AI speed fix on autopilot (owner, 12 Dec 2026: speed fixes need no tap).
export const AUTOPILOT='Autopilot (AI speed fix)';
const KEEP=300,HEADS_DAYS=90;
const clean=(value,max)=>String(value??'').replace(/[\u0000-\u001f\u007f]+/g,' ').trim().slice(0,max);
// Like clean, but keeps line breaks (a question or a fix is often a few lines).
const cleanText=(value,max)=>String(value??'').replace(/\r\n?/g,'\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g,' ')
 .split('\n').map(l=>l.trimEnd()).join('\n').replace(/\n{3,}/g,'\n\n').trim().slice(0,max);
const sha=value=>/^[0-9a-f]{40}$/i.test(String(value||''))?String(value).toLowerCase():'';
const html=value=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const fail=(message,status)=>{throw Object.assign(new Error(message),{status});};
const cut=(text,max)=>{const t=String(text||'');return t.length>max?t.slice(0,Math.max(0,max-1)).trimEnd()+'…':t;};
const count=n=>Number.isSafeInteger(n)&&n>=0?n:null;
const login=value=>/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})(?:\[bot\])?$/.test(String(value||''))?String(value):'';
// "Umakant Shinde (GitHub ID: Umakant35)".
export const personLabel=(name,id)=>{const n=clean(name,80),l=login(id);return n&&l&&n.toLowerCase()!==l.toLowerCase()?`${n} (GitHub ID: ${l})`:l?`GitHub ID: ${l}`:n;};
const istTime=iso=>{const d=new Date(iso);return Number.isNaN(d.getTime())?'':new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hour12:false}).format(d)+' IST';};
// Telegram refuses a message over 4,096 characters (counted without the HTML tags).
export const TELEGRAM_TEXT_LIMIT=4096;
// The MIS bot's send (routes/mis-telegram.mjs sendButtons) cuts the text at 4,000 characters, HTML tags included: a
// longer message lost its closing tags there and Telegram refused it (13 Dec 2026, PR #825: two commits and a long
// description; Pulse-II then said nobody had Telegram linked). Every message is kept within that cut, tags counted.
export const TELEGRAM_SEND_LIMIT=4000;
const visibleLength=text=>String(text).replace(/<[^>]+>/g,'').replace(/&(?:amp|lt|gt|quot);/g,'x').length;

// The commits of a request, with the detail the approvers asked for (owner, 12 Dec 2026: Dhruv could not tell
// what was asked, who asked, and what the fix was).
function cleanCommit(c){
 const files=(Array.isArray(c?.files)?c.files:[]).slice(0,30).map(f=>typeof f==='string'?{path:clean(f,160)}:{path:clean(f?.path,160),additions:count(f?.additions),deletions:count(f?.deletions),batch:f?.batch===true})
  .filter(f=>f.path);
 return {sha:sha(c?.sha),subject:clean(c?.subject,120),author:clean(c?.author,80),login:login(c?.login),date:clean(c?.date,40),
  pr:Number.isSafeInteger(Number(c?.pr))&&Number(c?.pr)>0?Number(c.pr):null,askedBy:clean(c?.askedBy,80),
  question:cleanText(c?.question,600),fix:cleanText(c?.fix,800),files,fileCount:count(c?.fileCount)??files.length};
}
// At most 12 kept with each request (the message shows 6); commitCount keeps the real number.
export const cleanBatchCommits=commits=>(Array.isArray(commits)?commits:[]).slice(0,12).map(cleanCommit).filter(c=>c.sha);

// One commit of the detailed note. With one commit the question and the fix are already shown above it.
function commitNote(c,i,level,kind,single){
 const oneLine=(text,max)=>html(cut(String(text||'').replace(/\s*\n\s*/g,' '),max));
 const lines=[`<b>${i+1}. <code>${html(c.sha.slice(0,7))}</code></b>${c.date&&istTime(c.date)?` · ${html(istTime(c.date))}`:''}`];
 lines.push(`   Made by: ${html(personLabel(c.author,c.login)||'unknown')}${kind==='release'?` · ${c.pr?`PR #${c.pr}`:'no pull request (pushed straight to main)'}`:''}`);
 lines.push(`   Title: ${html(c.subject)}`);
 if(!single&&level<2){
  lines.push(`   Asked by: ${c.askedBy?html(c.askedBy):'<i>not written</i>'}`);
  lines.push(`   Question: ${c.question?oneLine(c.question,level?200:400):'<i>not written</i>'}`);
 }
 if(!single&&level<2&&c.fix)lines.push(`   Fix: ${oneLine(c.fix,level?250:500)}`);
 if(level<3&&c.files.length){
  const max=level?4:8,shown=c.files.slice(0,max),counted=c.files.every(f=>f.additions!=null&&f.deletions!=null);
  const line=f=>`${html(f.path)}${f.additions!=null&&f.deletions!=null?` (+${f.additions} −${f.deletions})`:''}${f.batch?' 🔸':''}`;
  const plus=c.files.reduce((n,f)=>n+(f.additions||0),0),minus=c.files.reduce((n,f)=>n+(f.deletions||0),0);
  lines.push(`   Files (${c.fileCount}${counted?`, +${plus} −${minus} lines`:''}): ${shown.map(line).join('; ')}${c.fileCount>shown.length?`; … ${c.fileCount-shown.length} more`:''}`);
 }
 return lines.join('\n');
}

function buildMessage({kind,pr,title,head,askedBy,madeBy,question,fix,files=[],fileCount=files.length,commits=[],commitCount,runUrl,actor},level){
 const total=Math.max(Number.isSafeInteger(commitCount)?commitCount:0,commits.length);
 const shown=files.slice(0,level>=3?5:8),detailed=commits.slice(0,level>=3?4:6);
 const anyDetail=commits.some(c=>c.author||c.login||c.question||c.fix||c.files?.length);
 const writtenQuestion=String(question||'').trim();
 const textBlock=(value,max)=>html(cut(String(value||'').trim(),max));
 const qMax=[1500,900,600,400,400][level],fMax=[1800,1000,700,400,400][level];
 return [
  `<blockquote>🛡 <b>PULSE-II · BATCH CHANGE APPROVAL</b>\nApproval required · valid for ${BATCH_APPROVAL_TTL_MINUTES} minutes</blockquote>`,
  '',
  kind==='release'
   ?'⚠️ <b>Main holds a batch change that nobody approved</b> (pushed straight to main, or merged before its approval).'
   :`${kind==='fix'?'🤖 <b>AI speed fix</b> · ':''}📋 <b>PR #${pr}</b>${title?' — '+html(title):''}`,
  `Version <code>${html(head.slice(0,7))}</code>`,
  '',
  '👤 <b>Asked by</b> (who raised the question)',
  askedBy?html(askedBy):kind==='release'&&commits.length&&commits.every(c=>!c.pr)
   ?'<i>Not written</i> — pushed straight to main without a pull request, so nobody wrote who asked.':'<i>Not written</i>',
  ...(madeBy?[`🧑‍💻 <b>Change made by:</b> ${html(madeBy)}`]:[]),
  `<b>${kind==='release'?'Release started by':'Checked by'}:</b> GitHub ID ${html(actor||'unknown')} ✓${/^https:\/\/github\.com\//.test(runUrl||'')?` · <a href="${html(runUrl)}">run</a>`:''}`,
  '',
  '❓ <b>Question</b> (what was asked)',
  writtenQuestion?textBlock(writtenQuestion,qMax)
   :`<i>Not written.</i> Nobody wrote what was asked${madeBy?`. Ask ${html(madeBy)} before approving`:''}.`,
  '',
  '🛠 <b>Fix done</b> (the answer)',
  fix?textBlock(fix,fMax):detailed.length?detailed.map(c=>`• ${html(c.subject)}`).join('\n'):html(title||'Not written'),
  ...(detailed.length&&(anyDetail&&level<4)?['',`📝 <b>Detailed note — ${kind==='release'?'commits not approved':'commit by commit'} (${total})</b>`,
   ...detailed.map((c,i)=>commitNote(c,i,level,kind,total===1)),...(detailed.some(c=>c.files.some(f=>f.batch))?['🔸 = batch file']:[]),...(total>detailed.length?[`… and ${total-detailed.length} more`]:[])]
   :commits.length?['',kind==='release'?'🔖 <b>Commits not approved</b>':'🔖 <b>Commits</b>',...commits.slice(0,6).map(c=>`• <code>${html(String(c.sha||'').slice(0,7))}</code> ${html(clean(c.subject,90))}`),...(total>6?[`… and ${total-6} more`]:[])]:[]),
  '',
  `📂 <b>${kind==='fix'?'Files changed':'Batch files changed'} (${fileCount})</b>`,
  ...shown.map(f=>`• <code>${html(f)}</code>`),
  ...(fileCount>shown.length?[`… and ${fileCount-shown.length} more`]:[]),
  '━━━━━━━━━━━━━━━━',
  kind==='release'?'Approve = release main with these changes now.':kind==='fix'?`Approve = PR #${pr} is merged and goes live at once.`:`Approve = PR #${pr} may be merged and go live.`,
  '<b>Mr Mohit Chadda</b>, <b>Mr Dhruv</b>, <b>Mr Stupal</b> or <b>Mr Anoop</b> — the first tap decides.',
 ].join('\n').replace(/\n{3,}/g,'\n\n');
}

// The Telegram text: as much detail as fits in one message (less detail per commit before anything is left out).
export function batchApprovalMessage(request){
 const commits=cleanBatchCommits(request.commits);
 for(let level=0;level<5;level++){
  const text=buildMessage({...request,commits},level);
  if(visibleLength(text)<=TELEGRAM_TEXT_LIMIT-96&&text.length<=TELEGRAM_SEND_LIMIT||level===4)return text;
 }
}

// channelFor (owner, 12 Dec 2026, "OTP OPEN BATCHES"): the chat id of the Telegram channel linked to Automation Centre
// line A36, or null. Each request is posted there too, with the same buttons, so it is not lost among the speed alerts in a
// muted bot chat. A tap there counts only for Mohit Chadda, Dhruv, Stupal or Anoop (mis-telegram.mjs knows the person who tapped).
export function registerBatchChangeApproval(app,{pool,verifyPrIdentity,verifyReleaseIdentity,verifyAgentIdentity=null,sendButtons,channelFor=async()=>null,approverLogins=BATCH_APPROVER_LOGINS,now=()=>Date.now(),audit=()=>{}}){
 const approvers=approverLogins.map(l=>String(l).trim().toLowerCase()).filter(Boolean);
 const token=req=>String(req.headers.authorization||'').replace(/^Bearer\s+/i,'').trim();
 // Which workflow is asking: a pull request run (its number from GitHub's own claim) or the production release.
 const caller=async req=>{
  try{const claims=await verifyReleaseIdentity(token(req));return {kind:'release',claims,pr:null};}catch{}
  // The speed fix agent (speed-fix-agent.yml on main) asks for the pull request it opened: every AI fix needs the tap.
  if(verifyAgentIdentity){
   let claims=null;try{claims=await verifyAgentIdentity(token(req));}catch{}
   if(claims){const pr=Number(req.body?.prNumber);if(!Number.isSafeInteger(pr)||pr<1)fail('The pull request number is required.',400);return {kind:'fix',claims,pr};}
  }
  const claims=await verifyPrIdentity(token(req));
  const pr=Number(/^refs\/pull\/(\d+)\/merge$/.exec(String(claims.ref||''))?.[1]);
  if(!Number.isSafeInteger(pr)||pr<1)fail('A pull request run is required.',401);
  return {kind:'pr',claims,pr};
 };
 const withList=async work=>{
  const client=await pool.connect();
  try{
   await client.query('BEGIN');
   const value=(await client.query('SELECT setting_value FROM app_settings WHERE setting_key=$1 FOR UPDATE',[BATCH_APPROVAL_KEY])).rows[0]?.setting_value;
   const list=Array.isArray(value?.requests)?value.requests:[];
   const save=next=>client.query(`INSERT INTO app_settings (setting_key,setting_value,updated_at) VALUES ($1,$2::jsonb,NOW())
     ON CONFLICT (setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=NOW()`,[BATCH_APPROVAL_KEY,JSON.stringify({requests:next.slice(-KEEP)})]);
   const result=await work(list,save,client);
   await client.query('COMMIT');
   return result;
  }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error}
  finally{client.release()}
 };
 const expired=row=>row.status==='awaiting'&&new Date(row.expiresAt).getTime()<=now();
 const failRes=(res,error)=>res.status(error.status||500).json({error:error.status?error.message:'The batch change approval could not be processed.'});

 app.post('/api/batch-approval/request',async(req,res)=>{
  try{
   const {kind,claims,pr}=await caller(req),body=req.body||{};
   const head=sha(body.headSha);if(!head)fail('The commit to approve is required.',400);
   const files=(Array.isArray(body.files)?body.files:[]).map(f=>clean(f,160)).filter(Boolean);
   if(!files.length)fail('No batch file was named, so nothing needs approval.',400);
   const commits=cleanBatchCommits(body.commits),commitCount=Math.min(Array.isArray(body.commits)?body.commits.length:0,50);
   const request={kind,pr,head,title:clean(body.title,200),askedBy:clean(body.askedBy,80),madeBy:clean(body.madeBy,200),
    question:cleanText(body.question,1500),fix:cleanText(body.fix,1800),files:files.slice(0,40),fileCount:files.length,commits,commitCount,
    runId:String(claims.run_id||''),runUrl:clean(body.runUrl,300),actor:String(claims.triggering_actor||claims.actor||'')};
   const answer=await withList(async(list,save,client)=>{
    const done=list.find(r=>r.head===head&&r.status==='approved');
    if(done)return {status:'approved',id:done.id,by:done.decidedBy,already:true};
    const open=list.find(r=>r.head===head&&r.kind===kind&&r.status==='awaiting'&&!expired(r));
    if(open)return {status:'awaiting',id:open.id,expiresAt:open.expiresAt,already:true};
    const id=randomUUID().replace(/-/g,'').slice(0,16);
    // Autopilot (owner, 12 Dec 2026): an AI speed fix whose checks all passed needs no tap. It is kept as approved
    // by "Autopilot", so the production release's gate lets it through like a tapped one. Only the speed fix agent.
    if(kind==='fix'&&body.autopilot===true){
     const at=new Date(now()).toISOString(),row={id,...request,status:'approved',decidedBy:AUTOPILOT,decidedAt:at,requestedAt:at,expiresAt:at};
     await save([...list.map(r=>expired(r)?{...r,status:'expired'}:r),row]);
     return {status:'approved',id,by:AUTOPILOT};
    }
    const {rows}=await client.query('SELECT DISTINCT chat_id FROM mis_telegram_links WHERE login_name=ANY($1::text[])',[approvers]);
    const buttons=[[{text:kind==='release'?'✅ Approve release':`✅ Approve PR #${pr}`,callback_data:`bca:${id}:a`},{text:'❌ Reject',callback_data:`bca:${id}:r`}]];
    const text=batchApprovalMessage(request);
    // Why nothing was sent, in the check's log (13 Dec 2026: every failure read "nobody linked", whatever the cause).
    let sent=0,off=false,refused='';for(const row of rows){try{if(await sendButtons(row.chat_id,text,buttons,{parse_mode:'HTML'}))sent++;else off=true;}catch(error){refused||=clean(error?.publicMessage||error?.message||'',200);}}
    if(!sent)fail(!rows.length?'None of Mohit Chadda, Dhruv, Stupal and Anoop has Telegram linked to MIS, so no approval could be asked.'
     :refused?`Telegram did not take the approval message: ${refused}`
     :off?'The Pulse-II Telegram bot is switched off or its webhook is not ready (Telegram Integration page), so no approval could be asked.'
     :'No approval could be asked on Telegram.',503);
    // The channel copy: a failed post never stops the request, the approvers already have it.
    let channel=false;try{const chatId=await channelFor();if(chatId)channel=Boolean(await sendButtons(chatId,text,buttons,{parse_mode:'HTML'}));}catch{}
    const at=now(),row={id,...request,status:'awaiting',requestedAt:new Date(at).toISOString(),expiresAt:new Date(at+BATCH_APPROVAL_TTL_MINUTES*60000).toISOString()};
    await save([...list.map(r=>expired(r)?{...r,status:'expired'}:r),row]);
    return {status:'awaiting',id,expiresAt:row.expiresAt,sentTo:sent,channel};
   });
   if(!answer.already)audit(req,{action:'Batch change approval asked on Telegram',reference:request.runId,details:{kind,pr,head,askedBy:request.askedBy,fileCount:request.fileCount}});
   res.json(answer);
  }catch(error){failRes(res,error)}
 });

 app.post('/api/batch-approval/status',async(req,res)=>{
  try{
   await caller(req);
   const id=String(req.body?.id||'');
   const answer=await withList(async(list,save)=>{
    const row=list.find(r=>r.id===id);
    if(!row)return {status:'missing'};
    if(expired(row)){await save(list.map(r=>r.id===id?{...r,status:'expired'}:r));return {status:'expired'};}
    return {status:row.status,by:row.decidedBy||'',at:row.decidedAt||''};
   });
   res.json(answer);
  }catch(error){failRes(res,error)}
 });

 app.post('/api/batch-approval/approved-heads',async(req,res)=>{
  try{
   const {kind}=await caller(req);if(kind!=='release')fail('Only the production release reads this.',403);
   const since=now()-HEADS_DAYS*86400000;
   const {rows}=await pool.query('SELECT setting_value FROM app_settings WHERE setting_key=$1',[BATCH_APPROVAL_KEY]);
   const list=Array.isArray(rows[0]?.setting_value?.requests)?rows[0].setting_value.requests:[];
   res.json({heads:list.filter(r=>r.status==='approved'&&new Date(r.decidedAt).getTime()>=since).map(r=>({sha:r.head,pr:r.pr,by:r.decidedBy,at:r.decidedAt}))});
  }catch(error){failRes(res,error)}
 });

 return {
  // A tapped button; logins = the MIS logins linked to that Telegram chat.
  async handleTelegramCallback({data,logins}){
   const match=/^bca:([0-9a-f]{16}):([ar])$/.exec(String(data||''));
   if(!match)return null;
   const by=(logins||[]).map(l=>String(l).trim().toLowerCase()).find(l=>approvers.includes(l));
   if(!by)return {answer:'Only Mohit Chadda, Dhruv, Stupal or Anoop can approve a batch change.'};
   const approve=match[2]==='a';
   return withList(async(list,save)=>{
    const row=list.find(r=>r.id===match[1]);
    if(!row)return {answer:'This approval request is no longer active.',done:true};
    if(row.status!=='awaiting')return {answer:row.decidedBy?`Already ${row.status==='rejected'?'rejected':'approved'} by ${row.decidedBy}.`:'This approval request is closed.',done:true};
    if(expired(row)){await save(list.map(r=>r.id===row.id?{...r,status:'expired'}:r));return {answer:'This approval request has expired. Ask again from GitHub (re-run the check).',done:true};}
    const at=new Date(now()).toISOString();
    await save(list.map(r=>r.id===row.id?{...r,status:approve?'approved':'rejected',decidedBy:by,decidedAt:at}:r));
    const when=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(at));
    return {answer:`${approve?'✅ Approved':'❌ Rejected'} by ${by} at ${when} IST.`,done:true};
   });
  }
 };
}
