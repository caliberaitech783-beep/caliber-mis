import {randomUUID} from 'node:crypto';
import {blockRows,SPEED_ACTIONS,istHour,blockLabel} from '../../shared/speed-report.mjs';
import {SPEED_FIX_FINAL,fixEstimate,stepKey,isOpenFix,minutesText,indiaClock} from '../../shared/speed-fix-steps.mjs';

// "Fix it" on the Speed report (owner, 12 Dec 2026): when a site action is slow, a user presses Fix it and an AI
// agent (Claude on GitHub, .github/workflows/speed-fix-agent.yml, every 10 minutes) prepares the speed fix. Autopilot
// (owner, 12 Dec 2026: "only to enhance the speed, so there is no approval required"): when every check passes it goes
// live with no Telegram tap. The MIS members (Automation Centre > Fix it people) are told on Telegram when a fix
// starts and again when it is resolved, or not. This server keeps the requests:
//   POST /api/speed-fix/request   a signed-in user asks to fix one action of one red or orange 2-hour block;
//   GET  /api/speed-fix/requests  the latest requests, each with Claude's updates and the expected time;
//   POST /api/speed-fix/claim     the agent takes the oldest waiting request, with today's speed figures;
//   POST /api/speed-fix/progress  the agent adds an update line, and may move the request to its next step;
//   POST /api/speed-fix/finish    the agent says how it ended (live, no fix found, failed).
export const SPEED_FIX_KEY='speed_fix_requests';
export const SPEED_FIX_DAILY=5;              // at most 5 fixes asked a day, all users together
export const SPEED_FIX_STALE_MS=3*3600000;   // no word from the agent for 3 hours: marked failed
const KEEP=200,MAX_UPDATES=60;
const MOVES=new Set(['working','checks','releasing']);
const FINISH=new Set(['live','no-fix','failed','rejected','pr','checks']);
const clean=(value,max)=>String(value??'').replace(/[\u0000-\u001f\u007f]+/g,' ').trim().slice(0,max);
const fail=(message,status)=>{throw Object.assign(new Error(message),{status});};
const stamp=at=>new Date(at).toISOString();
const lastWord=r=>Math.max(...[r.requestedAt,r.claimedAt,r.stageAt,...(r.updates||[]).map(u=>u.at)].map(v=>Date.parse(v)||0));
const withUpdate=(r,at,text)=>({...r,updates:[...(r.updates||[]),{at:stamp(at),text:clean(text,300)}].slice(-MAX_UPDATES)});
const userId=r=>String(r.requestedBy?.login||'').toUpperCase();
const who=r=>{const name=r.requestedBy?.name||'',id=userId(r);return name&&name.toUpperCase()!==id?`${name} (user ID ${id})`:`user ID ${id||'unknown'}`;};
const slowText=r=>`${r.actionName} was ${r.colour==='red'?'over its limit (red)':'close to its limit (orange)'} on ${r.date}, ${blockLabel(r.start)} India time.`;

// The Telegram messages to the MIS members (plain text: names may hold any character).
export function speedFixStartMessage(r,estimate){
 return ['🛠 PULSE-II · SPEED ISSUE OPENED','',slowText(r),`Fix started by: ${who(r)}`,'',
  'Claude AI is working on it now. This issue needs to be resolved.',
  ...(estimate?[`Expected to be resolved by: about ${indiaClock(estimate.readyAt)} IST (in about ${minutesText(estimate.minutes)})`]:[]),
  '','You will get another message when it is resolved.'].join('\n');
}
export function speedFixEndMessage(r){
 const resolved=r.status==='live',summary=clean(r.summary,500);
 return [resolved?'✅ PULSE-II · SPEED ISSUE RESOLVED':'⚠️ PULSE-II · SPEED ISSUE NOT RESOLVED','',slowText(r),`Fix started by: ${who(r)}`,'',
  resolved?`The fix is live on Pulse-II since ${indiaClock(r.finishedAt)} IST.`:`Claude could not fix it automatically. ${clean(r.note,300)}`.trim(),
  ...(resolved&&summary?['','What changed:',summary]:[]),
  ...(!resolved?['','It stays open for the IT team to look at.']:[])].join('\n');
}

export function registerSpeedFix(app,{pool,requireSession,verifyAgentIdentity,history,context=async()=>({}),recipients=async()=>[],drain=()=>{},now=()=>Date.now(),audit=()=>{}}){
 const withList=async work=>{
  const client=await pool.connect();
  let stale=[];
  try{
   await client.query('BEGIN');
   const value=(await client.query('SELECT setting_value FROM app_settings WHERE setting_key=$1 FOR UPDATE',[SPEED_FIX_KEY])).rows[0]?.setting_value;
   const list=(Array.isArray(value?.requests)?value.requests:[]).map(r=>{
    if(r.status==='waiting'||!isOpenFix(r.status)||now()-lastWord(r)<=SPEED_FIX_STALE_MS)return r;
    const ended={...withUpdate(r,now(),'No word from the agent for 3 hours; stopped.'),status:'failed',finishedAt:stamp(now()),note:'The agent did not report back within 3 hours.'};
    stale.push(ended);return ended;
   });
   const save=next=>client.query(`INSERT INTO app_settings (setting_key,setting_value,updated_at) VALUES ($1,$2::jsonb,NOW())
     ON CONFLICT (setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=NOW()`,[SPEED_FIX_KEY,JSON.stringify({requests:next.slice(-KEEP)})]);
   if(stale.length)await save(list);
   const result=await work(list,save);
   await client.query('COMMIT');
   return result;
  }catch(error){await client.query('ROLLBACK').catch(()=>{});stale=[];throw error}
  finally{client.release();for(const r of stale)void tell(r,'end');}
 };
 // One Telegram message per person through the MIS outbox; the person who pressed Fix it is always told too.
 async function tell(r,kind,estimate){
  try{
   const logins=[...new Set([...(await recipients()),String(r.requestedBy?.login||'')].map(l=>String(l).trim().toLowerCase()).filter(Boolean))];
   if(!logins.length)return {sent:0,people:0};
   const {rows}=await pool.query('SELECT DISTINCT chat_id FROM mis_telegram_links WHERE login_name=ANY($1::text[])',[logins]);
   const text=kind==='start'?speedFixStartMessage(r,estimate):speedFixEndMessage(r);
   for(const row of rows)await pool.query('INSERT INTO mis_telegram_outbox(event_key,chat_id,message) VALUES($1,$2,$3) ON CONFLICT(event_key) DO NOTHING',[`speed-fix:${r.id}:${kind}:${row.chat_id}`,row.chat_id,text]);
   if(rows.length)drain();
   return {sent:rows.length,people:logins.length};
  }catch(error){console.error('Speed fix Telegram message failed:',error?.message||error);return {sent:0,people:0};}
 }
 const agent=async req=>verifyAgentIdentity(String(req.headers.authorization||'').replace(/^Bearer\s+/i,'').trim());
 const failRes=(res,error)=>res.status(error.status||500).json({error:error.status?error.message:'The speed fix request could not be processed.'});
 const shown=(r,list=[])=>{
  const ahead=r.status==='waiting'?list.filter(o=>o.id!==r.id&&isOpenFix(o.status)&&Date.parse(o.requestedAt)<Date.parse(r.requestedAt)).length:0;
  return {id:r.id,date:r.date,start:r.start,action:r.action,actionName:r.actionName,colour:r.colour,requestedBy:r.requestedBy?.name||r.requestedBy?.login||'',userId:userId(r),
   requestedAt:r.requestedAt,status:stepKey(r.status),stageAt:r.stageAt||r.claimedAt||r.requestedAt,finishedAt:r.finishedAt||'',prNumber:r.prNumber||null,
   summary:r.summary||'',note:r.note||'',updates:r.updates||[],told:r.told||null,estimate:fixEstimate(r,{now:now(),ahead})};
 };
 const note=async(id,text)=>withList(async(list,save)=>{if(list.some(o=>o.id===id))await save(list.map(o=>o.id===id?withUpdate(o,now(),text):o));});
 const toldText=(told,what)=>told.sent?`Telegram sent to ${told.sent} chat${told.sent===1?'':'s'} (${told.people} people on the list): ${what}.`:`Nobody on the list has connected Telegram, so nobody was told (${what}).`;

 app.post('/api/speed-fix/request',requireSession,async(req,res)=>{
  try{
   const body=req.body||{},date=String(body.date||''),start=Number(body.start),actionKey=String(body.action||'');
   const action=SPEED_ACTIONS.find(a=>a.key===actionKey);
   if(!action)fail('Choose one of the five actions.',400);
   if(!Number.isInteger(start)||start<0||start>22||start%2)fail('Choose a block of 2 hours.',400);
   const row=blockRows(await history.day(date),start).rows.find(r=>r.key===action.key);
   if(!['red','orange'].includes(row.colour))fail(`${action.name} was not slow in that block, so there is nothing to fix.`,409);
   const login=String(req.session?.login||'').trim().toLowerCase(),name=clean(req.session?.name||login,80);
   const answer=await withList(async(list,save)=>{
    const open=list.find(r=>r.action===action.key&&isOpenFix(r.status));
    if(open)return {already:true,request:shown(open,list)};
    const today=istHour(now()).date;
    const asked=list.filter(r=>istHour(new Date(r.requestedAt).getTime()).date===today).length;
    if(asked>=SPEED_FIX_DAILY)fail(`${SPEED_FIX_DAILY} fixes were already asked for today. Ask again tomorrow.`,429);
    const request=withUpdate({id:randomUUID().replace(/-/g,'').slice(0,12),date,start,action:action.key,actionName:action.name,colour:row.colour,
     figures:{count:row.count,averageMs:row.averageMs,maxMs:row.maxMs,within:row.within,fast:row.fast,limitMs:action.limitMs},
     requestedBy:{login,name},requestedAt:stamp(now()),stageAt:stamp(now()),status:'waiting'},now(),`Fix it pressed by ${name||login}. Waiting for Claude to start (it looks every 10 minutes).`);
    const ahead=list.filter(r=>isOpenFix(r.status)).length;
    await save([...list,request]);
    return {request,ahead};
   });
   if(answer.already)return res.json(answer);
   const told=await tell(answer.request,'start',fixEstimate(answer.request,{now:now(),ahead:answer.ahead}));
   const saved=await withList(async(list,save)=>{
    const next=list.map(o=>o.id===answer.request.id?withUpdate({...o,told},now(),toldText(told,'issue opened')):o);
    await save(next);return {request:next.find(o=>o.id===answer.request.id)||answer.request,list:next};
   });
   audit(req,{action:'Speed fix asked',reference:answer.request.id,details:{action:action.key,date,start,told:told.sent}});
   res.json({request:shown(saved.request,saved.list)});
  }catch(error){failRes(res,error)}
 });

 app.get('/api/speed-fix/requests',requireSession,async(_req,res)=>{
  try{
   const {rows}=await pool.query('SELECT setting_value FROM app_settings WHERE setting_key=$1',[SPEED_FIX_KEY]);
   const list=Array.isArray(rows[0]?.setting_value?.requests)?rows[0].setting_value.requests:[];
   res.set('Cache-Control','no-store').json({requests:list.slice(-20).reverse().map(r=>shown(r,list)),dailyLimit:SPEED_FIX_DAILY});
  }catch(error){failRes(res,error)}
 });

 app.post('/api/speed-fix/claim',async(req,res)=>{
  try{
   const claims=await agent(req);
   const taken=await withList(async(list,save)=>{
    if(list.some(r=>isOpenFix(r.status)&&r.status!=='waiting'))return null; // one fix at a time
    const next=list.find(r=>r.status==='waiting');
    if(!next)return null;
    const claimed=withUpdate({...next,status:'working',claimedAt:stamp(now()),stageAt:stamp(now()),runId:String(claims.run_id||'')},now(),'Claude has started: reading the speed figures and the code of this action.');
    await save(list.map(r=>r.id===next.id?claimed:r));
    return claimed;
   });
   if(!taken)return res.json({request:null});
   res.json({request:taken,context:await context().catch(()=>({}))});
  }catch(error){failRes(res,error)}
 });

 app.post('/api/speed-fix/progress',async(req,res)=>{
  try{
   await agent(req);
   const body=req.body||{},move=String(body.status||''),text=clean(body.text,300);
   if(move&&!MOVES.has(move))fail('Unknown step.',400);
   if(!text&&!move)fail('Nothing to add.',400);
   const answer=await withList(async(list,save)=>{
    const row=list.find(r=>r.id===String(body.id||''));
    if(!row)fail('No such speed fix request.',404);
    if(!isOpenFix(row.status))return shown(row,list);
    const pr=Number(body.prNumber);
    let next={...row,...(move&&move!==stepKey(row.status)?{status:move,stageAt:stamp(now())}:{}),...(Number.isSafeInteger(pr)&&pr>0?{prNumber:pr}:{})};
    if(text)next=withUpdate(next,now(),text);
    await save(list.map(r=>r.id===row.id?next:r));
    return shown(next,list);
   });
   res.json({request:answer});
  }catch(error){failRes(res,error)}
 });

 app.post('/api/speed-fix/finish',async(req,res)=>{
  try{
   await agent(req);
   const body=req.body||{},status=String(body.status||'');
   if(!FINISH.has(status))fail('Unknown result.',400);
   const final=Boolean(SPEED_FIX_FINAL[status]);
   const answer=await withList(async(list,save)=>{
    const row=list.find(r=>r.id===String(body.id||''));
    if(!row)fail('No such speed fix request.',404);
    if(!isOpenFix(row.status))return {request:row,list,ended:false};
    const pr=Number(body.prNumber),why=clean(body.note,300);
    let next={...row,status:final?status:'checks',...(final?{finishedAt:stamp(now())}:{stageAt:stamp(now())}),summary:clean(body.summary,600)||row.summary||'',note:why,
     ...(Number.isSafeInteger(pr)&&pr>0?{prNumber:pr}:{})};
    next=withUpdate(next,now(),final?`${SPEED_FIX_FINAL[status]}.${why?' '+why:''}`:why||'Fix ready; tests running.');
    const all=list.map(r=>r.id===row.id?next:r);
    await save(all);
    return {request:next,list:all,ended:final};
   });
   if(answer.ended){const told=await tell(answer.request,'end');await note(answer.request.id,toldText(told,answer.request.status==='live'?'issue resolved':'issue not resolved'));}
   res.json({request:shown(answer.request,answer.list)});
  }catch(error){failRes(res,error)}
 });
}
