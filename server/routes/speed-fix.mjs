import {randomUUID} from 'node:crypto';
import {blockRows,SPEED_ACTIONS,istHour,blockLabel,BLOCK_HOURS} from '../../shared/speed-report.mjs';
import {SPEED_FIX_FINAL,fixEstimate,fixProgress,stepKey,isOpenFix,minutesText,indiaClock,indiaWhen,inReleaseWindow} from '../../shared/speed-fix-steps.mjs';

// "Fix it" on the Speed report (owner, 12 Dec 2026): when a site action is slow, a user presses Fix it and an AI
// agent (Claude on GitHub, .github/workflows/speed-fix-agent.yml, every 10 minutes) prepares the speed fix. Autopilot
// (owner, 12 Dec 2026: "only to enhance the speed, so there is no approval required"): when every check passes it goes
// live with no Telegram tap, in the night window (02:00 to 05:00 India time) so no shift is slowed. Automatic Fix it
// (owner, 12 Dec 2026: "we authorise auto fix whenever the error comes"): when a 2-hour block ends with an action red,
// the server asks for the fix itself (autoCheck, rules below). The MIS members (Automation Centre > Fix it people) are
// told on Telegram when a fix starts and again when it is resolved, or not. This server keeps the requests:
//   POST /api/speed-fix/request   a signed-in user asks to fix one action of one red or orange 2-hour block;
//   GET  /api/speed-fix/requests  the latest requests, each with Claude's updates and the expected time;
//   POST /api/speed-fix/claim     the agent takes the oldest waiting request, with today's speed figures;
//   POST /api/speed-fix/claim-release  in the night window, the agent takes the oldest fix that is ready to go live;
//   POST /api/speed-fix/progress  the agent adds an update line, and may move the request to its next step; it also
//                                 sends Claude's own working lines as they happen ("Reading …", "Running tests …"),
//                                 kept apart under speed_fix_activity:<id>, the last ACTIVITY_KEEP of them;
//   GET  /api/speed-fix/requests?id=<id>  the same list, with that request's working lines (the live feed);
//   POST /api/speed-fix/finish    the agent says how it ended (live, no fix found, failed).
export const SPEED_FIX_KEY='speed_fix_requests';
export const SPEED_FIX_DAILY=5;              // at most 5 fixes asked a day with the button, all users together
export const SPEED_FIX_AUTO_DAILY=3;         // at most 3 automatic fixes a day
export const SPEED_FIX_AUTO_KEY='speed_fix_auto';
export const AUTOPILOT_LOGIN='autopilot';
const AUTO_AFTER_MS=10*60000;                // a block is judged 10 minutes after it ends, once its figures are saved
const RESTART_SLOW_MS=20*60000;              // a release makes the first 20 minutes after it slow
const SAME_ACTION_MS=24*3600000;             // the same action is fixed at most once in 24 hours
export const SPEED_FIX_STALE_MS=3*3600000;   // no word from the agent for 3 hours: marked failed
const KEEP=200,MAX_UPDATES=60;
export const ACTIVITY_KEY='speed_fix_activity:',ACTIVITY_KEEP=150;
const ACTIVITY_KINDS=new Set(['say','read','search','edit','run','test','error','done','plan']);
const MOVES=new Set(['working','checks','ready','releasing']);
const FINISH=new Set(['live','no-fix','failed','rejected','pr','checks']);
const clean=(value,max)=>String(value??'').replace(/[\u0000-\u001f\u007f]+/g,' ').trim().slice(0,max);
const fail=(message,status)=>{throw Object.assign(new Error(message),{status});};
const stamp=at=>new Date(at).toISOString();
const lastWord=r=>Math.max(...[r.requestedAt,r.claimedAt,r.stageAt,...(r.updates||[]).map(u=>u.at)].map(v=>Date.parse(v)||0));
const withUpdate=(r,at,text)=>({...r,updates:[...(r.updates||[]),{at:stamp(at),text:clean(text,300)}].slice(-MAX_UPDATES)});
const userId=r=>String(r.requestedBy?.login||'').toUpperCase();
// The answer when another fix is still open: which action, who started it, and when it is expected live.
const oneAtATime=r=>`Another fix is still open: ${r.actionName||r.action}, started by ${r.auto?'Autopilot':(r.requestedBy?.name||userId(r)||'a user')}. Fix it opens again once that one is live or has ended.`;
const who=r=>{if(r.auto)return 'Autopilot (the Speed report found it red; nobody pressed Fix it)';const name=r.requestedBy?.name||'',id=userId(r);return name&&name.toUpperCase()!==id?`${name} (user ID ${id})`:`user ID ${id||'unknown'}`;};
const slowText=r=>`${r.actionName} was ${r.colour==='red'?'over its limit (red)':'close to its limit (orange)'} on ${r.date}, ${blockLabel(r.start)} India time.`;

// The Telegram messages to the MIS members (plain text: names may hold any character).
export function speedFixStartMessage(r,estimate){
 return ['🛠 PULSE-II · SPEED ISSUE OPENED','',slowText(r),`Fix started by: ${who(r)}`,'',
  'Claude AI is working on it now. This issue needs to be resolved.',
  ...(estimate?[`Expected to be resolved by: about ${indiaWhen(estimate.readyAt,Date.parse(r.requestedAt)||Date.now())} (in about ${minutesText(estimate.minutes)})`]:[]),
  'A fix goes live only in the night window, 2 to 5 AM, so no shift is slowed.',
  '','You will get another message when it is resolved.'].join('\n');
}
export function speedFixEndMessage(r){
 const resolved=r.status==='live',summary=clean(r.summary,500);
 return [resolved?'✅ PULSE-II · SPEED ISSUE RESOLVED':'⚠️ PULSE-II · SPEED ISSUE NOT RESOLVED','',slowText(r),`Fix started by: ${who(r)}`,'',
  resolved?`The fix is live on Pulse-II since ${indiaClock(r.finishedAt)} IST.`:`Claude could not fix it automatically. ${clean(r.note,300)}`.trim(),
  ...(resolved&&summary?['','What changed:',summary]:[]),
  ...(!resolved?['','It stays open for the IT team to look at.']:[])].join('\n');
}

export function registerSpeedFix(app,{pool,requireSession,verifyAgentIdentity,history,context=async()=>({}),recipients=async()=>[],drain=()=>{},now=()=>Date.now(),audit=()=>{},
 autoOn=async()=>true,startedAt=Date.now()}){
 const withList=async work=>{
  const client=await pool.connect();
  let stale=[];
  try{
   await client.query('BEGIN');
   const value=(await client.query('SELECT setting_value FROM app_settings WHERE setting_key=$1 FOR UPDATE',[SPEED_FIX_KEY])).rows[0]?.setting_value;
   const list=(Array.isArray(value?.requests)?value.requests:[]).map(r=>{
    if(r.status==='waiting'||r.status==='ready'||!isOpenFix(r.status)||now()-lastWord(r)<=SPEED_FIX_STALE_MS)return r;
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
 const newRequest=({date,start,action,row,login,name,auto=false,text})=>withUpdate({id:randomUUID().replace(/-/g,'').slice(0,12),date,start,action:action.key,actionName:action.name,colour:row.colour,
  figures:{count:row.count,averageMs:row.averageMs,maxMs:row.maxMs,within:row.within,fast:row.fast,limitMs:action.limitMs},
  requestedBy:{login,name},...(auto?{auto:true}:{}),requestedAt:stamp(now()),stageAt:stamp(now()),status:'waiting'},now(),text);
 // Requests still before Claude and the tests: each makes a new one wait about 50 minutes.
 const queued=list=>list.filter(r=>['waiting','working','checks','pr'].includes(r.status)).length;
 const agent=async req=>verifyAgentIdentity(String(req.headers.authorization||'').replace(/^Bearer\s+/i,'').trim());
 const failRes=(res,error)=>res.status(error.status||500).json({error:error.status?error.message:'The speed fix request could not be processed.'});
 const shown=(r,list=[])=>{
  const ahead=r.status==='waiting'?list.filter(o=>o.id!==r.id&&['waiting','working','checks','pr'].includes(o.status)&&Date.parse(o.requestedAt)<Date.parse(r.requestedAt)).length:0;
  return {id:r.id,date:r.date,start:r.start,action:r.action,actionName:r.actionName,colour:r.colour,requestedBy:r.auto?'Autopilot':r.requestedBy?.name||r.requestedBy?.login||'',userId:r.auto?'':userId(r),auto:Boolean(r.auto),
   requestedAt:r.requestedAt,status:stepKey(r.status),stageAt:r.stageAt||r.claimedAt||r.requestedAt,finishedAt:r.finishedAt||'',prNumber:r.prNumber||null,
   summary:r.summary||'',note:r.note||'',updates:r.updates||[],told:r.told||null,estimate:fixEstimate(r,{now:now(),ahead}),progress:fixProgress(r,{now:now(),ahead})};
 };
 // Claude's working lines of one request: {lines:[{at,text,kind}],turns,at}.
 const readActivity=async ids=>{
  if(!ids.length)return {};
  const {rows}=await pool.query('SELECT setting_key,setting_value FROM app_settings WHERE setting_key=ANY($1::text[])',[ids.map(id=>ACTIVITY_KEY+id)]);
  return Object.fromEntries(rows.map(row=>[row.setting_key.slice(ACTIVITY_KEY.length),row.setting_value||{}]));
 };
 const cleanActivity=list=>(Array.isArray(list)?list:[]).slice(-ACTIVITY_KEEP).map(line=>({at:Number.isFinite(Date.parse(line?.at))?stamp(Date.parse(line.at)):stamp(now()),
  text:clean(line?.text,240),kind:ACTIVITY_KINDS.has(line?.kind)?line.kind:'say'})).filter(line=>line.text);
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
    // One fix at a time (owner, 12 Dec 2026): "till the time the request is not live other user cannot be allowed
    // to fix it". While any fix is open, nobody may start another, whatever the action.
    const busy=list.find(r=>isOpenFix(r.status));
    if(busy)fail(oneAtATime(busy),409);
    const today=istHour(now()).date;
    const asked=list.filter(r=>!r.auto&&istHour(new Date(r.requestedAt).getTime()).date===today).length;
    if(asked>=SPEED_FIX_DAILY)fail(`${SPEED_FIX_DAILY} fixes were already asked for today. Ask again tomorrow.`,429);
    const request=newRequest({date,start,action,row,login,name,text:`Fix it pressed by ${name||login}. Waiting for Claude to start (it looks every 10 minutes).`});
    const ahead=queued(list);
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
   const requests=list.slice(-20).reverse().map(r=>shown(r,list));
   // The live line of every open fix, and every line of the one whose pop-up is open (?id=).
   const want=String(_req.query?.id||'').slice(0,40);
   const activity=await readActivity([...new Set([...requests.filter(r=>isOpenFix(r.status)).map(r=>r.id),...(want?[want]:[])])]);
   for(const r of requests){
    const a=activity[r.id];if(!a)continue;
    const lines=Array.isArray(a.lines)?a.lines:[];
    r.live={text:lines.at(-1)?.text||'',at:a.at||lines.at(-1)?.at||'',turns:Number(a.turns)||0,lines:lines.length};
    if(r.id===want)r.activity=lines;
   }
   res.set('Cache-Control','no-store').json({requests,dailyLimit:SPEED_FIX_DAILY});
  }catch(error){failRes(res,error)}
 });

 app.post('/api/speed-fix/claim',async(req,res)=>{
  try{
   const claims=await agent(req);
   const taken=await withList(async(list,save)=>{
    if(list.some(r=>['working','checks','pr'].includes(r.status)))return null; // one fix at a time; ready ones wait for the night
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

 // The night window: the oldest fix that passed every test goes live, one at a time.
 app.post('/api/speed-fix/claim-release',async(req,res)=>{
  try{
   await agent(req);
   if(!inReleaseWindow(now()))return res.json({request:null,reason:'outside the night window'});
   const taken=await withList(async(list,save)=>{
    if(list.some(r=>r.status==='releasing'))return null;
    const next=list.find(r=>r.status==='ready');
    if(!next)return null;
    const moved=withUpdate({...next,status:'releasing',stageAt:stamp(now())},now(),'Night window: going live now (about 45 minutes).');
    await save(list.map(r=>r.id===next.id?moved:r));
    return moved;
   });
   res.json({request:taken});
  }catch(error){failRes(res,error)}
 });

 app.post('/api/speed-fix/progress',async(req,res)=>{
  try{
   await agent(req);
   const body=req.body||{},move=String(body.status||''),text=clean(body.text,300),lines=cleanActivity(body.activity),turns=Number(body.turns);
   if(move&&!MOVES.has(move))fail('Unknown step.',400);
   if(!text&&!move&&!lines.length&&!Number.isFinite(turns))fail('Nothing to add.',400);
   // Claude's working lines go to their own row, so the list of requests is not written for each of them.
   if(lines.length||Number.isFinite(turns)){
    const id=String(body.id||'').slice(0,40);
    const {rows}=await pool.query('SELECT setting_value FROM app_settings WHERE setting_key=$1',[SPEED_FIX_KEY]);
    const row=(rows[0]?.setting_value?.requests||[]).find(r=>r.id===id);
    if(!row)fail('No such speed fix request.',404);
    if(isOpenFix(row.status)){
     const kept=(await readActivity([id]))[id]||{};
     const value={lines:[...(Array.isArray(kept.lines)?kept.lines:[]),...lines].slice(-ACTIVITY_KEEP),turns:Number.isFinite(turns)&&turns>=0?Math.round(turns):Number(kept.turns)||0,at:stamp(now())};
     await pool.query(`INSERT INTO app_settings(setting_key,setting_value,updated_at) VALUES($1,$2::jsonb,NOW()) ON CONFLICT(setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=NOW()`,[ACTIVITY_KEY+id,JSON.stringify(value)]);
    }
    if(!text&&!move)return res.json({request:shown(row),activity:lines.length});
   }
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

 // Automatic Fix it (owner, 12 Dec 2026). Every 10 minutes on the live server: when the last 2-hour block has ended
 // (and its figures are saved), each action that was red in it is fixed without a press, unless
 //  - the block had a release in it, or one ended within 20 minutes before it (a release makes the site slow by itself);
 //  - the same action was asked for, by anyone, in the last 24 hours (a "no safe fix found" included);
 //  - 3 automatic fixes were already asked for today;
 //  - the Automation Centre switch A35 is OFF.
 // Orange stays with the Fix it button.
 async function autoCheck(){
  const at=now(),clock=istHour(at-AUTO_AFTER_MS);
  const start=clock.hour-clock.hour%BLOCK_HOURS-BLOCK_HOURS,day=start<0?istHour(at-AUTO_AFTER_MS-BLOCK_HOURS*3600000).date:clock.date,block=(start+24)%24;
  const key=`${day}:${block}`;
  const seen=(await pool.query('SELECT setting_value FROM app_settings WHERE setting_key=$1',[SPEED_FIX_AUTO_KEY])).rows[0]?.setting_value||{};
  if(seen.block===key)return {block:key,started:[],skipped:'already judged'};
  const mark=extra=>pool.query(`INSERT INTO app_settings(setting_key,setting_value,updated_at) VALUES($1,$2::jsonb,NOW()) ON CONFLICT(setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=NOW()`,
   [SPEED_FIX_AUTO_KEY,JSON.stringify({block:key,judgedAt:stamp(at),...extra})]);
  if(!await autoOn()){await mark({skipped:'A35 is OFF'});return {block:key,started:[],skipped:'A35 is OFF'};}
  const blockStart=Date.parse(`${day}T${String(block).padStart(2,'0')}:00:00+05:30`),blockEnd=blockStart+BLOCK_HOURS*3600000;
  const rows=blockRows(await history.day(day),block).rows.filter(r=>r.colour==='red');
  const made=await withList(async(list,save)=>{
   const released=startedAt>=blockStart-RESTART_SLOW_MS&&startedAt<blockEnd
    ||list.some(r=>r.status==='live'&&Date.parse(r.finishedAt)>=blockStart-RESTART_SLOW_MS&&Date.parse(r.finishedAt)<blockEnd);
   if(released)return {started:[],skipped:'a release in the block'};
   const today=istHour(at).date;
   let count=list.filter(r=>r.auto&&istHour(Date.parse(r.requestedAt)).date===today).length;
   const started=[],skipped=[],next=[...list];
   for(const row of rows){
    const action=SPEED_ACTIONS.find(a=>a.key===row.key);
    const busy=next.find(r=>isOpenFix(r.status));
    if(busy){skipped.push(`${row.key}: a fix is still open (${busy.actionName||busy.action})`);continue;}
    if(next.some(r=>r.action===row.key&&(isOpenFix(r.status)||at-Date.parse(r.requestedAt)<SAME_ACTION_MS))){skipped.push(`${row.key}: asked in the last 24 hours`);continue;}
    if(count>=SPEED_FIX_AUTO_DAILY){skipped.push(`${row.key}: ${SPEED_FIX_AUTO_DAILY} automatic fixes today`);continue;}
    const request=newRequest({date:day,start:block,action,row,login:AUTOPILOT_LOGIN,name:'Autopilot',auto:true,
     text:`Autopilot: ${action.name} was red in ${blockLabel(block)}. Fix started without a press. Waiting for Claude to start.`});
    next.push(request);started.push(request);count++;
   }
   if(started.length)await save(next);
   return {started,skipped:skipped.join('; '),list:next};
  });
  await mark({started:made.started.map(r=>r.action),skipped:made.skipped||''});
  for(const r of made.started){
   const told=await tell(r,'start',fixEstimate(r,{now:now(),ahead:queued(made.list.filter(o=>o.id!==r.id&&Date.parse(o.requestedAt)<=Date.parse(r.requestedAt)))}));
   await note(r.id,toldText(told,'issue opened'));
  }
  return {block:key,started:made.started.map(r=>r.action),skipped:made.skipped||''};
 }
 let timer=null;
 return {
  autoCheck,
  start(){if(timer)return;const tick=()=>autoCheck().catch(e=>console.error('Automatic Fix it check failed:',e?.message||e));timer=setInterval(tick,10*60000);timer.unref?.();setTimeout(tick,60000).unref?.();},
  stop(){if(timer)clearInterval(timer);timer=null;},
 };
}
