import {activeBookReader} from '../../shared/active-log-books.mjs';
// December VLB / ELB cards still on Day, Night or 12 Hrs, on Telegram, once on 10 December 2026 (Automation line A31).
// Owner, 3 Dec 2026, asked what to do with the December VLB and ELB cards already saved as Day / Night or 12 Hrs when
// the strict shift rule came in (shared/duty-shift.mjs: VLB and ELB are Shift A, B or C of 8 hours from duty date
// 1 Dec 2026): "plz remind me on 10 th dec, how many such batches are pending through telegram."
//  - The system changes none of those cards. This only counts them, site-wise, and tells the release approvers (the
//    owner's logins and Mr Mohit Chadda) once, at or after 10:00 IST on 10 Dec 2026.
//  - Only the live server tells. The telling is claimed in one UPDATE of app_settings, so a restart, a release or a
//    second server never tells twice. A server that was down on the 10th tells at its first check after it.
//  - A card is counted by the same rule the save uses (strictShiftIssue), so the count is what the save would refuse today.
import {strictShiftIssue,EIGHT_HOURS_ONLY} from '../../shared/duty-shift.mjs';
import {isJayantSite} from '../../shared/site-shift-hours.mjs';
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {displaySiteName} from '../../shared/region-scope.mjs';
import {bookShiftCode} from '../../shared/trip-card-rules.mjs';
import {NEW_RULES_FROM_BOOK_DATE} from '../../shared/duty-date-rules.mjs';

export const SHIFT_REMINDER_DATE='2026-12-10';
export const SHIFT_REMINDER_HOUR_IST=10;
export const SHIFT_REMINDER_CHECK_MINUTES=30;
export const SHIFT_REMINDER_STATE_KEY='shift_rule_pending_reminder';
const SCHEMA="CREATE TABLE IF NOT EXISTS app_settings(setting_key TEXT PRIMARY KEY,setting_value JSONB NOT NULL DEFAULT '{}'::jsonb,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())";
const SEED_SQL="INSERT INTO app_settings(setting_key,setting_value) VALUES($1,'{}'::jsonb) ON CONFLICT (setting_key) DO NOTHING";
const READ_SQL='SELECT setting_value FROM app_settings WHERE setting_key=$1';
const PATCH_SQL='UPDATE app_settings SET setting_value=setting_value||$2::jsonb,updated_at=NOW() WHERE setting_key=$1';
const CLAIM_SQL=`UPDATE app_settings SET setting_value=setting_value||$2::jsonb,updated_at=NOW()
 WHERE setting_key=$1 AND COALESCE(setting_value->>'toldAt','')='' RETURNING setting_key`;
// Plain-column conditions only: mis_log_books is under row security (an expression condition would read every card).
export const SHIFT_REMINDER_CARDS_SQL=`SELECT site,book_date::text AS date,book_type,data->>'manualShift' AS manual_shift,data->>'bookShiftCode' AS book_shift,
 data->>'cardShift' AS card_shift,data->>'shiftName' AS shift_name,data->>'shiftHours' AS shift_hours
 FROM mis_log_books WHERE book_type IN ('vehicle','equipment') AND deleted_at IS NULL AND book_date>=$1::date`;

const istParts=at=>{const shifted=new Date(new Date(at).getTime()+330*60*1000).toISOString();return {date:shifted.slice(0,10),hour:Number(shifted.slice(11,13))};};
const dayMonth=date=>{const [,month,day]=String(date).split('-');return Number(day)+' '+['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][Number(month)-1];};

// rows: the December VLB / ELB cards as SHIFT_REMINDER_CARDS_SQL reads them. Site-wise: cards and batches (site, duty
// date and batch shift) still on Day / Night or 12 Hrs.
export function pendingShiftCards(rows=[]){
 const sites=new Map();
 for(const row of rows){
  const data={manualShift:row.manual_shift,bookShiftCode:row.book_shift,cardShift:row.card_shift,shiftName:row.shift_name,shiftHours:row.shift_hours};
  const issue=strictShiftIssue({kind:row.book_type,bookDate:row.date,data,flexibleHours:isJayantSite({site:row.site})});
  if(!issue)continue;
  const key=canonicalSiteName(row.site)||String(row.site||''),site=sites.get(key)||sites.set(key,{site:displaySiteName(row.site)||row.site,cards:0,vlb:0,elb:0,dayNight:0,twelve:0,batchKeys:new Set()}).get(key);
  site.cards++;site[row.book_type==='vehicle'?'vlb':'elb']++;site[issue===EIGHT_HOURS_ONLY?'twelve':'dayNight']++;
  site.batchKeys.add(row.date+'|'+(bookShiftCode(row.book_shift)||bookShiftCode(row.card_shift)||bookShiftCode(row.shift_name)));
 }
 const list=[...sites.values()].map(({batchKeys,...site})=>({...site,batches:batchKeys.size})).sort((a,b)=>b.cards-a.cards||String(a.site).localeCompare(String(b.site)));
 return {sites:list,cards:list.reduce((sum,site)=>sum+site.cards,0),batches:list.reduce((sum,site)=>sum+site.batches,0)};
}

export function shiftReminderMessage(pending,today=SHIFT_REMINDER_DATE){
 const head='📋 VLB / ELB cards on Day, Night or 12 Hrs: December cards still to correct (as on '+dayMonth(today)+')';
 const rule='Rule from 1 December: VLB and ELB work in Shift A, B or C of 8 hours only. Day, Night and 12 Hrs are for LMV only.';
 if(!pending.cards)return [head,rule,'Nothing is pending: no December VLB or ELB card is on Day, Night or 12 Hrs.'].join('\n');
 return [head,rule,'These cards were saved before the rule. The system has changed none of them.','',
  ...pending.sites.map(site=>`${site.site}: ${site.cards} card${site.cards===1?'':'s'} in ${site.batches} batch${site.batches===1?'':'es'} (VLB ${site.vlb}, ELB ${site.elb}; Day / Night ${site.dayNight}, 12 Hrs ${site.twelve})`),'',
  `Total: ${pending.cards} card${pending.cards===1?'':'s'} in ${pending.batches} batch${pending.batches===1?'':'es'}.`,
  'To correct a card: reopen its batch, open the card, select the batch shift (Shift A, B or C) and 8 Hrs, and save.'].join('\n');
}

// alert(message,key): tells the people. live: is this the live server?
export function createShiftRuleReminder({pool,now=()=>Date.now(),alert=async()=>{},live=true}){
 let schema=null,timer=null,running=false,last=null;
 const ensure=()=>schema??=pool.query(SCHEMA).then(()=>pool.query(SEED_SQL,[SHIFT_REMINDER_STATE_KEY])).catch(error=>{schema=null;throw error;});
 const due=at=>{const {date,hour}=istParts(at);return date>SHIFT_REMINDER_DATE||date===SHIFT_REMINDER_DATE&&hour>=SHIFT_REMINDER_HOUR_IST;};

 async function tick(){
  if(!live)return {skipped:'not the live server'};
  if(running)return {skipped:'running'};
  if(last?.toldAt)return {skipped:'told'};
  const at=new Date(now()).toISOString();
  if(!due(at))return {skipped:'not due'};
  running=true;
  try{
   await ensure();
   const state=(await pool.query(READ_SQL,[SHIFT_REMINDER_STATE_KEY])).rows[0]?.setting_value||{};
   if(state.toldAt){last=state;return {skipped:'told'};}
   const pending=pendingShiftCards((await activeBookReader(pool).query(SHIFT_REMINDER_CARDS_SQL,[NEW_RULES_FROM_BOOK_DATE])).rows);
   const told={toldAt:at,cards:pending.cards,batches:pending.batches,sites:pending.sites};
   if(!(await pool.query(CLAIM_SQL,[SHIFT_REMINDER_STATE_KEY,JSON.stringify(told)])).rows.length)return {skipped:'told'};
   // A message that could not be handed over frees the claim, so the next check tells.
   try{await alert(shiftReminderMessage(pending,istParts(at).date),`shift-rule-pending:${SHIFT_REMINDER_DATE}`);}
   catch(error){await pool.query(PATCH_SQL,[SHIFT_REMINDER_STATE_KEY,JSON.stringify({toldAt:null})]);throw error;}
   last=told;
   return {ok:true,told:true,...pending};
  }finally{running=false;}
 }
 return {
  tick,
  status:()=>({running:Boolean(timer),live,date:SHIFT_REMINDER_DATE,last}),
  start(){
   if(timer||!live)return;
   const run=()=>{tick().then(result=>{if(result?.skipped==='told'&&timer){clearInterval(timer);timer=null;}}).catch(error=>console.error('Shift rule reminder failed:',error?.message||error));};
   run();
   timer=setInterval(run,SHIFT_REMINDER_CHECK_MINUTES*60*1000);timer.unref?.();
  },
  stop(){if(timer)clearInterval(timer);timer=null;},
 };
}
