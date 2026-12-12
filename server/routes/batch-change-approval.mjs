import {randomUUID} from 'node:crypto';

// Owner, 12 Dec 2026: a change to MIS batch work (shared/batch-change-files.mjs) goes live only after Mohit Chadda
// or Dhruv taps Approve on Telegram. One tap is enough. Two GitHub workflows ask, each with its own GitHub identity:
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
// MIS logins of the approvers (owner, 12 Dec 2026: "me, dhruv"). Logins, not numbers: no phone number in this code.
export const BATCH_APPROVER_LOGINS=Object.freeze(['mohitchadda','dhruv']);
const KEEP=300,HEADS_DAYS=90;
const clean=(value,max)=>String(value??'').replace(/[\u0000-\u001f\u007f]+/g,' ').trim().slice(0,max);
const sha=value=>/^[0-9a-f]{40}$/i.test(String(value||''))?String(value).toLowerCase():'';
const html=value=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const fail=(message,status)=>{throw Object.assign(new Error(message),{status});};

export function batchApprovalMessage({kind,pr,title,head,askedBy,files=[],fileCount=files.length,commits=[],runUrl,actor}){
 const shown=files.slice(0,8);
 return [
  `<blockquote>🛡 <b>PULSE-II · BATCH CHANGE APPROVAL</b>\nApproval required · valid for ${BATCH_APPROVAL_TTL_MINUTES} minutes</blockquote>`,
  '',
  kind==='release'
   ?'⚠️ <b>Main holds a batch change that nobody approved</b> (pushed straight to main, or merged before its approval).'
   :`${kind==='fix'?'🤖 <b>AI speed fix</b> · ':''}📋 <b>PR #${pr}</b>${title?' — '+html(title):''}`,
  `Version <code>${html(head.slice(0,7))}</code>`,
  '',
  '👤 <b>Asked by</b>',
  html(askedBy||'(not written in the pull request)'),
  `<b>GitHub:</b> ${html(actor||'unknown')} ✓${/^https:\/\/github\.com\//.test(runUrl||'')?` · <a href="${html(runUrl)}">run</a>`:''}`,
  '',
  `📂 <b>${kind==='fix'?'Files changed':'Batch files changed'} (${fileCount})</b>`,
  ...shown.map(f=>`• <code>${html(f)}</code>`),
  ...(fileCount>shown.length?[`… and ${fileCount-shown.length} more`]:[]),
  ...(commits.length?['','🔖 <b>Commits not approved</b>',...commits.slice(0,6).map(c=>`• <code>${html(String(c.sha||'').slice(0,7))}</code> ${html(clean(c.subject,90))}`),...(commits.length>6?[`… and ${commits.length-6} more`]:[])]:[]),
  '━━━━━━━━━━━━━━━━',
  kind==='release'?'Approve = release main with these changes now.':kind==='fix'?`Approve = PR #${pr} is merged and goes live at once.`:`Approve = PR #${pr} may be merged and go live.`,
  '<b>Mr Mohit Chadda</b> or <b>Mr Dhruv</b> — the first tap decides.',
 ].join('\n').replace(/\n{3,}/g,'\n\n');
}

export function registerBatchChangeApproval(app,{pool,verifyPrIdentity,verifyReleaseIdentity,verifyAgentIdentity=null,sendButtons,approverLogins=BATCH_APPROVER_LOGINS,now=()=>Date.now(),audit=()=>{}}){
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
   const commits=(Array.isArray(body.commits)?body.commits:[]).slice(0,50).map(c=>({sha:sha(c?.sha),subject:clean(c?.subject,120)})).filter(c=>c.sha);
   const request={kind,pr,head,title:clean(body.title,200),askedBy:clean(body.askedBy,80),files:files.slice(0,40),fileCount:files.length,commits,
    runId:String(claims.run_id||''),runUrl:clean(body.runUrl,300),actor:String(claims.triggering_actor||claims.actor||'')};
   const answer=await withList(async(list,save,client)=>{
    const done=list.find(r=>r.head===head&&r.status==='approved');
    if(done)return {status:'approved',id:done.id,by:done.decidedBy,already:true};
    const open=list.find(r=>r.head===head&&r.kind===kind&&r.status==='awaiting'&&!expired(r));
    if(open)return {status:'awaiting',id:open.id,expiresAt:open.expiresAt,already:true};
    const id=randomUUID().replace(/-/g,'').slice(0,16);
    const {rows}=await client.query('SELECT DISTINCT chat_id FROM mis_telegram_links WHERE login_name=ANY($1::text[])',[approvers]);
    const buttons=[[{text:kind==='release'?'✅ Approve release':`✅ Approve PR #${pr}`,callback_data:`bca:${id}:a`},{text:'❌ Reject',callback_data:`bca:${id}:r`}]];
    const text=batchApprovalMessage(request);
    let sent=0;for(const row of rows){try{if(await sendButtons(row.chat_id,text,buttons,{parse_mode:'HTML'}))sent++;}catch{}}
    if(!sent)fail('Neither Mohit Chadda nor Dhruv has Telegram linked to MIS, so no approval could be asked.',503);
    const at=now(),row={id,...request,status:'awaiting',requestedAt:new Date(at).toISOString(),expiresAt:new Date(at+BATCH_APPROVAL_TTL_MINUTES*60000).toISOString()};
    await save([...list.map(r=>expired(r)?{...r,status:'expired'}:r),row]);
    return {status:'awaiting',id,expiresAt:row.expiresAt,sentTo:sent};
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
   if(!by)return {answer:'Only Mohit Chadda or Dhruv can approve a batch change.'};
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
