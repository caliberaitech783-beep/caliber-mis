import {randomUUID} from 'node:crypto';
import {blockRows,SPEED_ACTIONS,istHour} from '../../shared/speed-report.mjs';

// "Fix it" on the Speed report (owner, 12 Dec 2026): when a site action is slow, a user presses Fix it and an AI
// agent prepares the speed fix on its own, with no IT step. It goes live after one Telegram tap from Mohit Chadda or
// Dhruv (the batch change approval). The agent runs on GitHub (.github/workflows/speed-fix-agent.yml, every 10
// minutes) with the Claude sign-in saved there; this server only keeps the requests:
//   POST /api/speed-fix/request   a signed-in user asks to fix one action of one red or orange 2-hour block;
//   GET  /api/speed-fix/requests  the latest requests and how far each got;
//   POST /api/speed-fix/claim     the agent takes the oldest waiting request, with today's speed figures;
//   POST /api/speed-fix/finish    the agent says how it ended (pull request, no fix found, failed, live, rejected).
export const SPEED_FIX_KEY='speed_fix_requests';
export const SPEED_FIX_DAILY=5;              // at most 5 fixes asked a day, all users together
export const SPEED_FIX_STALE_MS=3*3600000;   // a run that never reported back after 3 hours is marked failed
const KEEP=200;
const OPEN=new Set(['waiting','working','pr']);
const FINISH=new Set(['pr','no-fix','failed','live','rejected']);
const clean=(value,max)=>String(value??'').replace(/[\u0000-\u001f\u007f]+/g,' ').trim().slice(0,max);
const fail=(message,status)=>{throw Object.assign(new Error(message),{status});};

export function registerSpeedFix(app,{pool,requireSession,verifyAgentIdentity,history,context=async()=>({}),now=()=>Date.now(),audit=()=>{}}){
 const withList=async work=>{
  const client=await pool.connect();
  try{
   await client.query('BEGIN');
   const value=(await client.query('SELECT setting_value FROM app_settings WHERE setting_key=$1 FOR UPDATE',[SPEED_FIX_KEY])).rows[0]?.setting_value;
   const list=(Array.isArray(value?.requests)?value.requests:[]).map(r=>r.status==='working'&&now()-new Date(r.claimedAt).getTime()>SPEED_FIX_STALE_MS?{...r,status:'failed',note:'The agent did not report back within 3 hours.'}:r);
   const save=next=>client.query(`INSERT INTO app_settings (setting_key,setting_value,updated_at) VALUES ($1,$2::jsonb,NOW())
     ON CONFLICT (setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=NOW()`,[SPEED_FIX_KEY,JSON.stringify({requests:next.slice(-KEEP)})]);
   const result=await work(list,save);
   await client.query('COMMIT');
   return result;
  }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error}
  finally{client.release()}
 };
 const agent=async req=>verifyAgentIdentity(String(req.headers.authorization||'').replace(/^Bearer\s+/i,'').trim());
 const failRes=(res,error)=>res.status(error.status||500).json({error:error.status?error.message:'The speed fix request could not be processed.'});
 const shown=r=>({id:r.id,date:r.date,start:r.start,action:r.action,actionName:r.actionName,colour:r.colour,requestedBy:r.requestedBy?.name||r.requestedBy?.login||'',requestedAt:r.requestedAt,status:r.status,prNumber:r.prNumber||null,summary:r.summary||'',note:r.note||''});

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
    const open=list.find(r=>r.action===action.key&&OPEN.has(r.status));
    if(open)return {already:true,request:shown(open)};
    const today=istHour(now()).date;
    const asked=list.filter(r=>istHour(new Date(r.requestedAt).getTime()).date===today).length;
    if(asked>=SPEED_FIX_DAILY)fail(`${SPEED_FIX_DAILY} fixes were already asked for today. Ask again tomorrow.`,429);
    const request={id:randomUUID().replace(/-/g,'').slice(0,12),date,start,action:action.key,actionName:action.name,colour:row.colour,
     figures:{count:row.count,averageMs:row.averageMs,maxMs:row.maxMs,within:row.within,fast:row.fast,limitMs:action.limitMs},
     requestedBy:{login,name},requestedAt:new Date(now()).toISOString(),status:'waiting'};
    await save([...list,request]);
    return {request:shown(request)};
   });
   if(!answer.already)audit(req,{action:'Speed fix asked',reference:answer.request.id,details:{action:action.key,date,start}});
   res.json(answer);
  }catch(error){failRes(res,error)}
 });

 app.get('/api/speed-fix/requests',requireSession,async(_req,res)=>{
  try{
   const {rows}=await pool.query('SELECT setting_value FROM app_settings WHERE setting_key=$1',[SPEED_FIX_KEY]);
   const list=Array.isArray(rows[0]?.setting_value?.requests)?rows[0].setting_value.requests:[];
   res.set('Cache-Control','no-store').json({requests:list.slice(-20).reverse().map(shown),dailyLimit:SPEED_FIX_DAILY});
  }catch(error){failRes(res,error)}
 });

 app.post('/api/speed-fix/claim',async(req,res)=>{
  try{
   const claims=await agent(req);
   const taken=await withList(async(list,save)=>{
    if(list.some(r=>r.status==='working'))return null; // one fix at a time
    const next=list.find(r=>r.status==='waiting');
    if(!next){await save(list);return null;}
    const claimed={...next,status:'working',claimedAt:new Date(now()).toISOString(),runId:String(claims.run_id||'')};
    await save(list.map(r=>r.id===next.id?claimed:r));
    return claimed;
   });
   if(!taken)return res.json({request:null});
   res.json({request:taken,context:await context().catch(()=>({}))});
  }catch(error){failRes(res,error)}
 });

 app.post('/api/speed-fix/finish',async(req,res)=>{
  try{
   await agent(req);
   const body=req.body||{},status=String(body.status||'');
   if(!FINISH.has(status))fail('Unknown result.',400);
   const answer=await withList(async(list,save)=>{
    const row=list.find(r=>r.id===String(body.id||''));
    if(!row)fail('No such speed fix request.',404);
    const pr=Number(body.prNumber);
    const next={...row,status,finishedAt:new Date(now()).toISOString(),summary:clean(body.summary,600)||row.summary||'',note:clean(body.note,300),
     ...(Number.isSafeInteger(pr)&&pr>0?{prNumber:pr}:{})};
    await save(list.map(r=>r.id===row.id?next:r));
    return shown(next);
   });
   res.json({request:answer});
  }catch(error){failRes(res,error)}
 });
}
