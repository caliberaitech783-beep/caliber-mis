// Telegram notice at each stage of a salary sheet (owner, 30 Nov 2026). Rules: shared/salary-notices.mjs.
// A stage writes one line per person to tell into mis_salary_notices, in the transaction of the stage, so a notice is
// never lost and never sent for a stage that did not happen. A timer (live server only) sends the lines of one person and
// site as one summary once nothing new has come for them for quietMinutes, or the first has waited maxWaitMinutes.
// Sent through the MIS Telegram outbox (event key salary-stage:…), so the Automation Centre switch A30 stops it.
import {NOTICE_KINDS,noticeRecipients,noticeMessage} from '../../shared/salary-notices.mjs';

export const SALARY_NOTICES_SCHEMA=`
 CREATE TABLE IF NOT EXISTS mis_salary_notices(id BIGSERIAL PRIMARY KEY,login TEXT NOT NULL,site_key TEXT NOT NULL,site TEXT NOT NULL,month TEXT NOT NULL,
  calc_no TEXT,kind TEXT NOT NULL,details JSONB NOT NULL DEFAULT '{}'::jsonb,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),sent_at TIMESTAMPTZ,outcome TEXT);
 CREATE INDEX IF NOT EXISTS mis_salary_notices_waiting ON mis_salary_notices(login,site_key) WHERE sent_at IS NULL;`;
const SEND_PER_RUN=200;

// approvers(): [{level,scope,login}]; finance(): [{scope,login}]; send(login,text,eventKey) → true when queued for Telegram.
// live: only the live server sends (the test slot never tells anyone).
export function createSalaryNotices({pool,approvers=async()=>[],finance=async()=>[],send=null,now=()=>Date.now(),live=true,quietMinutes=10,maxWaitMinutes=30,log=console.error}){
 let schema=null;
 const ensure=()=>schema??=pool.query(SALARY_NOTICES_SCHEMA).catch(error=>{schema=null;throw error;});
 // In the caller's transaction (db). place: {site,siteKey,month,calcNo}; actor: the login that did it.
 async function queue(db,{site,siteKey,month,calcNo,kind,actor='',details={}}){
  if(!NOTICE_KINDS[kind])return 0;
  await ensure();
  const logins=noticeRecipients(kind,{approvers:await approvers(),finance:NOTICE_KINDS[kind].finance?await finance():[],site,actor});
  if(!logins.length)return 0;
  await db.query(`INSERT INTO mis_salary_notices(login,site_key,site,month,calc_no,kind,details,created_at)
   SELECT t.login,$2,$3,$4,$5,$6,$7::jsonb,$8 FROM unnest($1::text[]) AS t(login)`,[logins,siteKey,site,month,calcNo||null,kind,JSON.stringify(details),new Date(now()).toISOString()]);
  return logins.length;
 }
 async function sendDue(){
  if(!send||!live)return {sent:0};
  await ensure();
  const {rows}=await pool.query('SELECT * FROM mis_salary_notices WHERE sent_at IS NULL ORDER BY created_at,id LIMIT 2000');
  const groups=new Map();
  for(const row of rows)(groups.get(row.login+'|'+row.site_key)||groups.set(row.login+'|'+row.site_key,[]).get(row.login+'|'+row.site_key)).push(row);
  let sent=0;
  for(const items of groups.values()){
   if(sent>=SEND_PER_RUN)break;
   const times=items.map(item=>new Date(item.created_at).getTime()),newest=Math.max(...times),oldest=Math.min(...times);
   if(now()-newest<quietMinutes*60000&&now()-oldest<maxWaitMinutes*60000)continue;
   // Claimed first, so two servers never send the same line.
   const claimed=new Set((await pool.query('UPDATE mis_salary_notices SET sent_at=$2 WHERE id=ANY($1::bigint[]) AND sent_at IS NULL RETURNING id',[items.map(item=>item.id),new Date(now()).toISOString()])).rows.map(row=>String(row.id)));
   const mine=items.filter(item=>claimed.has(String(item.id)));
   if(!mine.length)continue;
   const login=mine[0].login,text=noticeMessage({site:mine[0].site,items:mine.map(item=>({kind:item.kind,month:item.month,calcNo:item.calc_no,details:item.details||{}}))});
   let outcome='sent';
   try{outcome=await send(login,text,`salary-stage:${login}:${mine[0].id}`)?'sent':'not sent (no Telegram, or switched off in the Automation Centre)';}
   catch(error){outcome='failed: '+String(error?.message||error).slice(0,200);log('Salary notice failed:',error?.message);}
   await pool.query('UPDATE mis_salary_notices SET outcome=$2 WHERE id=ANY($1::bigint[])',[mine.map(item=>item.id),outcome]).catch(()=>{});
   if(outcome==='sent')sent++;
  }
  return {sent};
 }
 let timer=null,running=false;
 async function tick(){if(running)return;running=true;try{await sendDue();}catch(error){log('Salary notices run failed:',error?.message);}finally{running=false;}}
 return {ensure,queue,sendDue,
  start({everyMs=120000,firstMs=60000}={}){if(timer||!live)return;setTimeout(()=>void tick(),firstMs).unref?.();timer=setInterval(()=>void tick(),everyMs);timer.unref?.();},
  stop(){clearInterval(timer);timer=null;}};
}
