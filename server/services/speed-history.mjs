// Hourly speed history for the dashboard's Speed report (Sr 1, owner, 12 Dec 2026).
// The performance monitor keeps timings in memory only, so they are lost at a restart and each server has its own.
// This counts every call of the five site actions per India hour and adds the counts to one record per day in
// app_settings ("speed_history:2026-12-12") every 5 minutes. Counts add up, so both servers write into the same day.
// Kept for 40 days.
import {SPEED_ACTIONS,addCall,emptyFigures,istHour,mergeFigures} from '../../shared/speed-report.mjs';

export const SPEED_HISTORY_PREFIX='speed_history:';
export const SPEED_HISTORY_FLUSH_MS=5*60000;
export const SPEED_HISTORY_KEEP_DAYS=40;
const byRoute=new Map(SPEED_ACTIONS.map(a=>[a.route,a]));
const DATE=/^\d{4}-\d{2}-\d{2}$/;

export function createSpeedHistory({pool,now=()=>Date.now(),log=console}){
 let pending=new Map(); // "date|hour|action" -> figures not yet written
 let lastPrune='';
 const history={
  // From the performance monitor: every finished API request.
  record(route,durationMs,status=200){
   const action=byRoute.get(route);
   if(!action||status>=400&&status<500)return; // a refused call (403, 409) says nothing about speed
   const {date,hour}=istHour(now()),key=`${date}|${hour}|${action.key}`;
   addCall(pending.get(key)||pending.set(key,emptyFigures()).get(key),Math.max(0,Number(durationMs)||0),action.limitMs);
  },
  async flush(){
   if(!pending.size)return 0;
   const batch=pending;pending=new Map();
   const days=new Map();
   for(const [key,figures] of batch){const [date,hour,action]=key.split('|');(days.get(date)||days.set(date,[]).get(date)).push({hour,action,figures});}
   let written=0;
   for(const [date,items] of days){
    const client=await pool.connect();
    try{
     await client.query('BEGIN');
     const setting=SPEED_HISTORY_PREFIX+date;
     const value=(await client.query('SELECT setting_value FROM app_settings WHERE setting_key=$1 FOR UPDATE',[setting])).rows[0]?.setting_value;
     const hours=value?.hours&&typeof value.hours==='object'?value.hours:{};
     for(const {hour,action,figures} of items){hours[hour]={...hours[hour],[action]:mergeFigures(hours[hour]?.[action],figures)};written+=figures.count;}
     await client.query(`INSERT INTO app_settings (setting_key,setting_value,updated_at) VALUES ($1,$2::jsonb,NOW())
       ON CONFLICT (setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=NOW()`,[setting,JSON.stringify({hours})]);
     await client.query('COMMIT');
    }catch(error){
     await client.query('ROLLBACK').catch(()=>{});
     // Not lost: put back to be written with the next flush.
     for(const {hour,action,figures} of items){const key=`${date}|${hour}|${action}`;pending.set(key,mergeFigures(pending.get(key),figures));}
     log.error?.('Speed history not saved:',error?.message||error);
    }finally{client.release()}
   }
   const today=istHour(now()).date;
   if(lastPrune!==today){
    lastPrune=today;
    const oldest=istHour(now()-SPEED_HISTORY_KEEP_DAYS*86400000).date;
    await pool.query(`DELETE FROM app_settings WHERE setting_key LIKE $1 AND setting_key<$2`,[SPEED_HISTORY_PREFIX+'%',SPEED_HISTORY_PREFIX+oldest]).catch(()=>{});
   }
   return written;
  },
  // One day's hours, with this server's calls not yet written added in, so the screen is never 5 minutes behind here.
  async day(date){
   if(!DATE.test(String(date||'')))throw Object.assign(new Error('Choose a date as YYYY-MM-DD.'),{status:400});
   const value=(await pool.query('SELECT setting_value FROM app_settings WHERE setting_key=$1',[SPEED_HISTORY_PREFIX+date])).rows[0]?.setting_value;
   const hours=JSON.parse(JSON.stringify(value?.hours||{}));
   for(const [key,figures] of pending){const [d,hour,action]=key.split('|');if(d!==date)continue;hours[hour]={...hours[hour],[action]:mergeFigures(hours[hour]?.[action],figures)};}
   return hours;
  },
  start({intervalMs=SPEED_HISTORY_FLUSH_MS}={}){
   const timer=setInterval(()=>{history.flush().catch(error=>log.error?.('Speed history failed:',error?.message||error));},intervalMs);
   timer.unref?.();return ()=>clearInterval(timer);
  },
 };
 return history;
}
