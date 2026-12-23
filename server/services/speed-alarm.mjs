// Speed rule alarm (owner, 11 Dec 2026). Five actions the sites use all day have a hard limit:
// 95 of every 100 must finish inside it. When an action stays above its limit, the owner's
// speed-report people get one Telegram message, so a slow day is known the same hour, not from a
// site's phone call.
//
// The figures come from the request timings the server already keeps (performance-monitor.mjs,
// the last 200 requests of each action). Nothing is written to the database and nothing is
// measured twice. Each server reads its own timings; the Telegram key stops a second copy of the
// same alarm in the same hour.
import {escapeHtml} from './scan-batch-report.mjs';

export const SPEED_RULE=[
 {key:'scan-open',name:'Open scan batch',route:'GET /api/scan-batches/:id',limitMs:3000,minimum:20},
 {key:'scan-list',name:'Scan batch list',route:'GET /api/scan-batches',limitMs:2000,minimum:20},
 {key:'vlb-open',name:'Open VLB batch',route:'GET /api/vlb-batches/:id',limitMs:3000,minimum:20},
 {key:'auto-save',name:'Card auto-save',route:'POST /api/scan-cards/:id/auto-save',limitMs:3000,minimum:20},
 {key:'close',name:'Close batch',route:'POST /api/vlb-batches/:id/close',limitMs:10000,minimum:5},
];
export const SPEED_WINDOW_MS=30*60000;   // each check looks at the last 30 minutes
export const SPEED_CHECK_MS=5*60000;     // a check every 5 minutes
export const SPEED_STAYS=2;              // above the limit on two checks running = "stays above"
export const SPEED_QUIET_MS=60*60000;    // then at most one message an hour for that action
export const SPEED_WARMUP_MS=10*60000;   // the first minutes after a restart are not judged

// Stopped for everyone on 23 Dec 2026 (owner: "stop" this Telegram "to all people who were getting" it). It is sent
// again only when MIS_SPEED_ALARM is set to on; the Speed report still shows the same figures.
export const speedAlarmEnabled=(env=process.env)=>['on','1','true','yes'].includes(String(env.MIS_SPEED_ALARM??'').trim().toLowerCase());
const seconds=ms=>`${(ms/1000).toFixed(1)} s`;

// One line per action: how many finished in the window, the time 95 of 100 finished within, and the verdict.
export function speedRuleFigures(monitor,now=Date.now()){
 return SPEED_RULE.map(rule=>{
  const w=monitor.routeWindow(rule.route,now-SPEED_WINDOW_MS);
  const enough=w.count>=rule.minimum;
  return {key:rule.key,name:rule.name,limitMs:rule.limitMs,count:w.count,p95Ms:w.p95Ms,averageMs:w.averageMs,maxMs:w.maxMs,enough,over:enough&&w.p95Ms>rule.limitMs};
 });
}

export function speedAlarmMessage(rows,figures){
 const lines=['🚨 <b>PULSE-II SPEED RULE BROKEN</b>','Last 30 minutes, 95 of every 100 should finish inside the limit.',''];
 for(const row of rows)lines.push(`🔴 <b>${escapeHtml(row.name)}</b>: 95 of 100 took up to <b>${seconds(row.p95Ms)}</b> (limit ${seconds(row.limitMs)}). ${row.count} done, average ${seconds(row.averageMs)}, slowest ${seconds(row.maxMs)}.`);
 const rest=figures.filter(f=>!rows.includes(f));
 if(rest.length){lines.push('','Other actions:');for(const f of rest)lines.push(f.enough?`${f.over?'🔴':'🟢'} ${escapeHtml(f.name)}: ${seconds(f.p95Ms)} (limit ${seconds(f.limitMs)})`:`⚪ ${escapeHtml(f.name)}: too few to judge (${f.count})`);}
 return lines.join('\n');
}

export function createSpeedAlarm({monitor,telegram,recipients,now=()=>Date.now(),startedAt=now(),log=console}){
 const state=new Map(); // action key -> {streak,lastSentAt}
 async function tick(){
  const at=now();
  if(at-startedAt<SPEED_WARMUP_MS)return {warmingUp:true};
  const figures=speedRuleFigures(monitor,at),due=[];
  for(const f of figures){
   const s=state.get(f.key)||{streak:0,lastSentAt:0};
   // Too few requests says nothing either way: the streak is kept, not broken and not raised.
   if(f.enough)s.streak=f.over?s.streak+1:0;
   state.set(f.key,s);
   if(f.over&&s.streak>=SPEED_STAYS&&at-s.lastSentAt>=SPEED_QUIET_MS)due.push(f);
  }
  if(!due.length)return {figures,sent:0};
  for(const f of due)state.get(f.key).lastSentAt=at;
  const message=speedAlarmMessage(due,figures),hour=Math.floor(at/SPEED_QUIET_MS);
  const key=`speed-alarm:${due.map(f=>f.key).join('+')}:${hour}`;
  let sent=0;const people=await recipients();
  for(const person of people){try{if(await telegram.send(person,message,`${key}:${person}`,{html:true}))sent++;}catch(error){log.error?.('Speed alarm not sent:',error?.message||error);}}
  return {figures,alarm:due.map(f=>f.key),people:people.length,sent};
 }
 return {tick,
  // For the owner's speed page: the same figures the alarm judges, with no message sent.
  status(){return {windowMinutes:SPEED_WINDOW_MS/60000,figures:speedRuleFigures(monitor,now())};},
  start({intervalMs=SPEED_CHECK_MS}={}){
   const run=()=>tick().catch(error=>log.error?.('Speed alarm failed:',error?.message||error));
   const timer=setInterval(run,intervalMs);timer.unref?.();return ()=>clearInterval(timer);
  }};
}
