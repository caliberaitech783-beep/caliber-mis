import {Worker} from 'node:worker_threads';
import {activeBookReader} from '../../shared/active-log-books.mjs';
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {displaySiteName} from '../../shared/region-scope.mjs';
import {bookShiftCode} from '../../shared/trip-card-rules.mjs';
import {SHIFT_LABELS,shiftEndTime} from '../../shared/batch-status-report.mjs';
import {OPERATIONAL_START} from '../../shared/operational-start.mjs';
import {SHIFT_REPORT_KEY,SHIFT_REPORT_EVENT,SHIFT_REPORT_TITLE,SHIFT_REPORT_PEOPLE_KEY,normalizeShiftReportPeople,shiftReportPeopleFor,shiftReportSites,siteChannelKey,siteChannelName,
 buildShiftSummary,shiftSummaryCaption,shiftSummaryMessage,shiftReportDate,
 SHIFT_DAILY_KEY,SHIFT_DAILY_EVENT,SHIFT_DAILY_TITLE,buildDailySummary,dailySummaryCaption,dailySummaryMessage} from '../../shared/shift-report-summary.mjs';
import {ACTIVE_VLB_ENTRY_FROM,ACTIVE_VLB_ENTRY_FILTER} from '../rules/vlb-card-counts.mjs';
import {manpowerFilters} from '../rules/manpower-report.mjs';
import {slimCards,reportMastersText} from '../routes/manpower-report-api.mjs';
import {ATTENDANCE_CARD_FIELDS} from './attendance-day-store.mjs';
import {approvedExceptionRules} from '../routes/trip-exceptions.mjs';
import {reportBreakdowns} from '../rules/report-pulse-breakdowns.mjs';
import {automationOn} from './automation-switches.mjs';
import {automationChannelFor,readAutomationChannels} from './automation-channels.mjs';
import {ownerTelegramLogins} from './release-otp-delivery.mjs';
import {buildTableBundlePdf} from './table-export-pdf.mjs';

// Shift wise report summary on Telegram, Automation Centre line A37 (owner, 27 Dec 2026: "Whenever somebody locks a
// batch, the moment the batch is locked ... this message should go on automatic basis every time"; "make a diff channel
// of telegram for each site"; "a remark of what has increased in red or decreased in green").
//
// Once a minute the batches locked since the last look are found (the same way the batch completion report A24 finds
// them; the lock itself is not touched). For each: its figures are worked out on a thread of their own, the picture
// (shift-report-card.mjs) and a PDF of the names go to the site's Telegram channel and to the people of the site and
// of its region (shared/shift-report-summary.mjs; the list is imported from the team's Excel on the Automation Centre
// and kept in app_settings, never in this code). A person who has joined the site's channel reads it there and gets no
// personal copy, as with every channel. Each locking of a batch is reported once (mis_shift_report_summaries: batch and
// closing number), so a batch reopened and locked again is told again, marked RE-LOCKED. Only batches locked after this
// feature first started are reported. MIS_SHIFT_REPORT=off stops it; so does the switch of A37.

export const SHIFT_REPORT_SCHEMA=`
 CREATE TABLE IF NOT EXISTS mis_shift_report_summaries(batch_id UUID NOT NULL,revision INTEGER NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent INTEGER NOT NULL DEFAULT 0,note TEXT NOT NULL DEFAULT '',PRIMARY KEY(batch_id,revision));
 CREATE TABLE IF NOT EXISTS mis_shift_report_start(id INTEGER PRIMARY KEY CHECK(id=1),started_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
 INSERT INTO mis_shift_report_start(id) VALUES(1) ON CONFLICT DO NOTHING;
 ALTER TABLE mis_shift_report_summaries ADD COLUMN IF NOT EXISTS summary JSONB;
 CREATE TABLE IF NOT EXISTS mis_shift_report_daily(day DATE PRIMARY KEY,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),batches INTEGER NOT NULL DEFAULT 0,sent INTEGER NOT NULL DEFAULT 0,note TEXT NOT NULL DEFAULT '');`;
// The daily message of all sites (A38) goes at 12:15 am India time for the day that just ended. At most this many
// batches have their figures worked out then (a batch told when it was locked keeps its figures; the others are worked out).
const DAILY_AFTER_MINUTES=15,DAILY_WORK_LIMIT=40,IST_MS=5.5*3600000;
const indiaDay=ms=>new Date(ms+IST_MS).toISOString().slice(0,10);
const indiaMinutes=ms=>{const d=new Date(ms+IST_MS);return d.getUTCHours()*60+d.getUTCMinutes();};
const LOOKBACK_DAYS=3,PER_TICK=3,FIGURES_TIMEOUT_MS=120000;
const WORKER_URL=new URL('./shift-report-worker.mjs',import.meta.url);
export const shiftReportEnabled=(env=process.env)=>!['off','0','false','no'].includes(String(env.MIS_SHIFT_REPORT??'').trim().toLowerCase());

const loginOf=value=>String(value??'').trim().toLowerCase();
const mobileKey=value=>{const digits=String(value??'').replace(/\D/g,'');return digits.length>=10?digits.slice(-10):'';};
const previousDay=date=>new Date(Date.parse(date+'T00:00:00Z')-86400000).toISOString().slice(0,10);
const indiaClock=at=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'2-digit',hour:'numeric',minute:'2-digit',hour12:true}).formatToParts(new Date(at)).map(x=>[x.type,x.value]));
 return `${p.hour}:${p.minute} ${String(p.dayPeriod||'').toUpperCase()}, ${p.day}-${p.month}-${p.year}`;};

export async function readShiftReportPeople(pool){
 try{return normalizeShiftReportPeople((await pool.query('SELECT setting_value FROM app_settings WHERE setting_key=$1',[SHIFT_REPORT_PEOPLE_KEY])).rows[0]?.setting_value||{});}
 catch{return normalizeShiftReportPeople({});}
}
export async function writeShiftReportPeople(pool,people,{login=''}={}){
 const saved=normalizeShiftReportPeople({...people,importedBy:login,importedAt:new Date().toISOString()});
 await pool.query('INSERT INTO app_settings(setting_key,setting_value,updated_at) VALUES($1,$2::jsonb,NOW()) ON CONFLICT(setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=NOW()',
  [SHIFT_REPORT_PEOPLE_KEY,JSON.stringify(saved)]);
 return saved;
}
// The Pulse-II logins as Users & employees holds them, and the logins of each mobile number.
export async function userIndex(pool){
 const {rows}=await pool.query("SELECT record_data FROM master_records WHERE master_name='Users & employees'");
 const logins=new Map(),byMobile=new Map();
 for(const {record_data:user} of rows){
  const login=loginOf(user?.login);if(!user||user.sourceMissing||!login)continue;
  logins.set(login,String(user.employee||user.name||'').trim());
  for(const number of new Set([user.whatsapp,user.mobile,user.phone,user.contact].map(mobileKey).filter(Boolean))){if(!byMobile.has(number))byMobile.set(number,[]);byMobile.get(number).push(login);}
 }
 return {logins,byMobile};
}
// The login a listed person is sent to: the User ID as written when Pulse-II has it; else the one login that holds the
// person's mobile number (the team wrote some User IDs their own way). how: 'login', 'mobile', or '' (nobody found).
export function resolvePerson(person,index){
 if(person.login&&index.logins.has(person.login))return {login:person.login,how:'login'};
 const held=person.mobile?index.byMobile.get(person.mobile)||[]:[];
 return held.length===1?{login:held[0],how:'mobile'}:{login:'',how:'',several:held.length>1};
}
// For the Automation Centre: every listed person, the login found and whether that login has connected Telegram.
export async function shiftReportPeopleCheck(pool,people){
 const list=people||await readShiftReportPeople(pool),index=await userIndex(pool);
 const linked=new Set((await pool.query('SELECT login_name FROM mis_telegram_links').catch(()=>({rows:[]}))).rows.map(row=>loginOf(row.login_name)));
 const line=(person,where,role)=>{const found=resolvePerson(person,index),connected=Boolean(found.login&&linked.has(found.login));
  return {where,role,name:person.name,written:person.login,login:found.login,connected,
   note:!found.login?(found.several?'More than one Pulse-II login has this mobile number, and the User ID as written is not a Pulse-II login. Write the exact User ID.':'No Pulse-II login has this User ID or this mobile number. Check the spelling on the Users & employees page.')
    :(found.how==='mobile'?`The User ID as written is not a Pulse-II login; found by the mobile number as ${found.login}. `:'')+(connected?'Telegram connected.':'Telegram not connected yet: the person presses Connect my Telegram once, signed in with this login.')};};
 const rows=[...list.siteHeads.map(p=>line(p,p.site,p.role)),...list.hods.map(p=>line(p,p.region==='Both'?'All sites':p.region||p.site,p.designation||'HOD'))];
 return {rows,importedBy:list.importedBy,importedAt:list.importedAt,total:rows.length,found:rows.filter(r=>r.login).length,connected:rows.filter(r=>r.connected).length};
}
// The site channels as the page lists them: the name to give each, and the channel linked (never its chat id).
// joined(chatId): whether the person looking at the page is a member of that channel; the page then says
// "Already joined" in place of the join link (29 Dec 2026). A question Telegram does not answer reads as not joined.
export async function shiftReportChannels(pool,{joined=null}={}){
 const linked=await readAutomationChannels(pool).catch(()=>({}));
 return Promise.all(shiftReportSites().map(async({site,region})=>{const entry=linked[siteChannelKey(site)]||null;
  return {site,region,key:siteChannelKey(site),suggestedName:siteChannelName(site),linked:entry?{title:entry.title,inviteLink:entry.inviteLink,linkedBy:entry.linkedBy,linkedAt:entry.linkedAt,lost:Boolean(entry.lostAt),
   joined:Boolean(joined&&!entry.lostAt&&await Promise.resolve(joined(entry.chatId)).catch(()=>false))}:null};}));
}

function figuresInWorker(input){
 return new Promise((resolve,reject)=>{
  const worker=new Worker(WORKER_URL,{workerData:input,resourceLimits:{maxOldGenerationSizeMb:1024}});
  const timer=setTimeout(()=>{void worker.terminate();reject(new Error('The figures took too long.'));},FIGURES_TIMEOUT_MS);
  const end=(fn,value)=>{clearTimeout(timer);void worker.terminate();fn(value);};
  worker.once('message',message=>message?.error?end(reject,new Error(message.error)):end(resolve,message.result));
  worker.once('error',error=>end(reject,error));
 });
}

// The names behind the numbers, as a PDF: the OT drivers and the trips and gaps above 30 minutes. Null when there are none.
export async function shiftReportPdf(summary,figures){
 const ot=figures.ot?.list||[],late=figures.late?.list||[];
 if(!ot.length&&!late.length)return null;
 const column=label=>({label}),colour={red:'Red',orange:'Orange',review:'To check'};
 return buildTableBundlePdf({title:`${summary.site} · ${SHIFT_REPORT_TITLE}`,subtitle:`${shiftReportDate(summary.date)} · ${summary.shiftLabel} · locked ${summary.lockedAt}${summary.sample?' · SAMPLE':''}`,pageSize:'A4',light:true,tables:[
  {title:`OT drivers (${ot.length}) · a pattern on the cards, not a payroll approval`,columns:['Colour','Driver','ID','Door no.','Trips','Hours','Other shift','Why'].map(column),
   rows:ot.map(l=>[colour[l.flag]||l.flag,l.name,l.id,l.doors,l.trips,l.hours,l.others,l.why])},
  {title:`Trips and gaps above 30 minutes (${late.length}) · approved exception time taken out`,columns:['Kind','Driver','ID','Door no.','Loading machine','Card','Sr','From','To','Minutes'].map(column),
   rows:late.map(l=>[l.kind==='Trip'?'Loading → Unloading':'Unloading → next Loading',l.driver,l.caliberId,l.door,l.machine,l.book,l.sr,l.from,l.to,l.minutes])}]});
}

const BATCH_COLUMNS="v.id,v.name,v.site,v.book_date::text AS date,v.shift,v.closed_at,v.closure_revision AS revision";
const VLB_ROWS=`SELECT l.id::text AS id,l.book_no,l.book_type,l.book_date::text AS book_date,l.site,l.asset_id::text AS asset_id,l.data FROM ${ACTIVE_VLB_ENTRY_FROM} WHERE e.batch_id=$1 AND ${ACTIVE_VLB_ENTRY_FILTER} ORDER BY l.id`;

// The names of a day: the batches, the OT drivers and the trips above 30 minutes of every batch locked in it.
export async function shiftDailyPdf(daily,names){
 const column=label=>({label}),colour={red:'Red',orange:'Orange',review:'To check'},cell=value=>value===null||value===undefined?'':value;
 return buildTableBundlePdf({title:SHIFT_DAILY_TITLE,subtitle:`Batches locked on ${shiftReportDate(daily.day)} (12 am to 12 am IST)${daily.sample?' · SAMPLE':''}`,pageSize:'A4',light:true,tables:[
  {title:`Batches locked (${daily.rows.length})`,columns:['Site','Date','Shift','Locked at','Locked by','Hours after shift','Late','Trip cards','Trips','OT drivers','30+ min trips','30+ min gaps','Longest trip (min)'].map(column),
   rows:daily.rows.map(r=>[r.site,shiftReportDate(r.date),r.shiftLabel+(r.relocked?' (re-locked)':''),r.lockedAt,r.lockedBy,r.lockHours===null?'':Math.round(r.lockHours),r.late?'LATE':'',cell(r.cards),cell(r.trips),cell(r.ot),cell(r.late30),cell(r.gap30),cell(r.longest)])},
  {title:'OT drivers · a pattern on the cards, not a payroll approval',columns:['Site','Shift','Colour','Driver','ID','Door no.','Trips','Hours','Other shift'].map(column),
   rows:names.flatMap(n=>(n.ot||[]).map(l=>[n.site,shiftReportDate(n.date)+' '+n.shiftLabel,colour[l.flag]||l.flag,l.name,l.id,l.doors,l.trips,l.hours,l.others]))},
  {title:'Trips and gaps above 30 minutes · approved exception time taken out',columns:['Site','Shift','Kind','Driver','ID','Door no.','Loading machine','From','To','Minutes'].map(column),
   rows:names.flatMap(n=>(n.late||[]).map(l=>[n.site,shiftReportDate(n.date)+' '+n.shiftLabel,l.kind==='Trip'?'Loading → Unloading':'Unloading → next Loading',l.driver,l.caliberId,l.door,l.machine,l.from,l.to,l.minutes]))}]});
}

export function createShiftReporter({pool,readBreakdowns=null,drain=()=>{},inChannel=async()=>false,figures=figuresInWorker,owners=()=>ownerTelegramLogins(pool),switchOn=()=>automationOn(SHIFT_REPORT_KEY),dailyOn=()=>automationOn(SHIFT_DAILY_KEY),now=()=>Date.now(),log=console}){
 let ready=null,running=false,last={at:null,reported:0,error:''};
 const ensure=()=>ready||=pool.query(SHIFT_REPORT_SCHEMA).catch(error=>{ready=null;throw error;});
 // A file above 20 MB is not queued (28 Dec 2026: a queued row too large to read stopped the live server).
 const sendable=document=>Boolean(document?.buffer)&&document.buffer.length<=20*1024*1024;
 const queue=(eventKey,chatId,message,{photo=null,document=null}={})=>pool.query(
  'INSERT INTO mis_telegram_outbox(event_key,chat_id,message,parse_mode,photo,document,document_name) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(event_key) DO NOTHING RETURNING id',
  [eventKey,String(chatId),String(message).slice(0,4000),'HTML',photo?JSON.stringify(photo):null,sendable(document)?Buffer.from(document.buffer):null,sendable(document)?document.filename||null:null]).then(result=>result.rows.length);

 // What a locked batch's summary is made from, read in one read-only transaction.
 async function read(batch){
  const client=await pool.connect();
  try{
   await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
   const reader=activeBookReader(client),siteKey=canonicalSiteName(batch.site),code=bookShiftCode(batch.shift)||batch.shift,before=previousDay(batch.date);
   const earlier=before>=OPERATIONAL_START?(await client.query(`SELECT ${BATCH_COLUMNS} FROM mis_vlb_batches v WHERE v.book_date=$1::date AND v.closed_at IS NOT NULL AND v.deleted_at IS NULL AND v.archived_at IS NULL ORDER BY v.closed_at DESC`,[before])).rows
    .find(row=>canonicalSiteName(row.site)===siteKey&&(bookShiftCode(row.shift)||row.shift)===code)||null:null;
   const rowsOf=async id=>(await reader.query(VLB_ROWS,[id])).rows;
   const history=async id=>(await client.query("SELECT action,actor,occurred_at AS at FROM mis_vlb_batch_audit WHERE batch_id=$1 AND action IN ('card_updated','saved_and_locked') ORDER BY occurred_at,id",[id])).rows;
   const mine=await history(batch.id),theirs=earlier?await history(earlier.id):[];
   const changed=list=>list.filter(e=>e.action==='card_updated').length;
   const range=manpowerFilters({from:earlier?before:batch.date,to:batch.date});
   const sites=(await reader.query('SELECT DISTINCT site FROM mis_log_books WHERE book_date BETWEEN $1 AND $2',[range.contextFrom,range.contextTo])).rows.map(r=>r.site).filter(site=>canonicalSiteName(site)===siteKey);
   const rowsJson=sites.length?await slimCards(client,range,sites,ATTENDANCE_CARD_FIELDS,{asText:true,drill:true}):'[]';
   const {shifts,mastersJson}=await reportMastersText(client);
   const input={site:batch.site,date:batch.date,shift:code,previousDate:before,rowsJson,mastersJson,
    current:{rows:await rowsOf(batch.id),changed:changed(mine)},previous:earlier?{rows:await rowsOf(earlier.id),changed:changed(theirs)}:null};
   const locker=loginOf(mine.filter(e=>e.action==='saved_and_locked').at(-1)?.actor);
   const name=locker?(await client.query("SELECT COALESCE(NULLIF(trim(record_data->>'employee'),''),NULLIF(trim(record_data->>'name'),'')) AS name FROM master_records WHERE master_name='Users & employees' AND lower(trim(record_data->>'login'))=$1 LIMIT 1",[locker])).rows[0]?.name:'';
   await client.query('COMMIT');
   const shiftEnd=shiftEndTime(shifts,batch.site,code,batch.date),closed=new Date(batch.closed_at).getTime();
   return {input,code,earlier,lockedBy:name||locker,lockHours:shiftEnd===null?null:Math.max(0,closed-shiftEnd)/3600000};
  }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}
  finally{client.release();}
 }
 async function summaryOf(batch,{sample=false}={}){
  const {input,code,earlier,lockedBy,lockHours}=await read(batch);
  input.rules=await approvedExceptionRules(pool,{from:earlier?input.previousDate:batch.date,to:batch.date,scope:{sites:null}}).catch(()=>[]);
  // A vehicle's own breakdown in Pulse is not a 30+ minute trip or gap (29 Dec 2026). Pulse's list is read for this site and
  // these dates, for at most 8 s; when it cannot be read the trips are judged as written.
  input.breakdowns=readBreakdowns?await Promise.race([Promise.resolve().then(()=>readBreakdowns()).then(rows=>reportBreakdowns(rows,{from:earlier?input.previousDate:batch.date,to:batch.date,siteAllowed:site=>canonicalSiteName(site)===canonicalSiteName(batch.site)})),
   new Promise(resolve=>setTimeout(()=>resolve(null),8000).unref?.())]).catch(()=>null):null;
  const result=await figures(input),label=SHIFT_LABELS[code]||code;
  const summary=buildShiftSummary({batch:{site:batch.site,date:batch.date,shiftLabel:label,name:batch.name,lockedAt:indiaClock(batch.closed_at),lockedBy,lockHours,relocked:Number(batch.revision)>1,sample},
   current:result.current,previous:result.previous,previousLabel:earlier?`${shiftReportDate(input.previousDate)} ${label}`:''});
  return {summary,pdf:await shiftReportPdf(summary,result.current).catch(()=>null),names:{ot:result.current.ot?.list||[],late:result.current.late?.list||[]}};
 }
 // The chats a site's message goes to: each listed person's own chat once (logins of one phone share a chat).
 async function chatsFor(site){
  const people=shiftReportPeopleFor(await readShiftReportPeople(pool),site),index=await userIndex(pool);
  const logins=new Set([...(await owners().catch(()=>[])).map(loginOf),...people.map(person=>resolvePerson(person,index).login)].filter(Boolean));
  if(!logins.size)return [];
  const {rows}=await pool.query('SELECT login_name,chat_id FROM mis_telegram_links WHERE login_name=ANY($1::text[])',[[...logins]]);
  return [...new Map(rows.map(row=>[String(row.chat_id),row.login_name])).keys()];
 }
 async function deliver(key,site,{summary,pdf},{chats=null,toChannel=true}={}){
  const caption=shiftSummaryCaption(summary),message=shiftSummaryMessage(summary),photo={shiftCard:summary,caption};
  const file=pdf?{buffer:pdf,filename:`${summary.site} ${shiftReportDate(summary.date)} ${summary.shiftLabel} names.pdf`.replace(/[\\/:*?"<>|]+/g,'-')}:null;
  // eventKey: once per locking for the channel, once per locking and chat for a person.
  const send=async(eventKey,chatId)=>{
   const queued=await queue(eventKey,chatId,message,{photo});
   if(queued&&file)await queue(eventKey+':pdf',chatId,`${caption}\n📎 Names: OT drivers and 30+ minute trips`,{document:file});
   return queued;
  };
  const channel=toChannel?await automationChannelFor(pool,siteChannelKey(site)).catch(()=>null):null;
  let sent=0;
  if(channel)sent+=await send(`channel:${SHIFT_REPORT_EVENT}:${key}`,channel.chatId).catch(()=>0);
  for(const chat of chats||await chatsFor(site)){
   // One message per person: a person who has joined the site's channel reads it there.
   if(channel&&await inChannel(channel.chatId,chat).catch(()=>false))continue;
   sent+=await send(`${SHIFT_REPORT_EVENT}:${key}:${chat}`,chat).catch(()=>0);
  }
  void Promise.resolve().then(()=>drain()).catch(()=>{});
  return sent;
 }
 // The figures of a locking are kept with it, so the daily message of all sites does not work them out again.
 const keep=(batch,made)=>pool.query('UPDATE mis_shift_report_summaries SET summary=$3::jsonb WHERE batch_id=$1 AND revision=$2',[batch.id,batch.revision,JSON.stringify({summary:made.summary,names:made.names})]).catch(()=>{});
 // Every batch locked in one India day (12 am to 12 am), as it stands now: a batch reopened since is not in it.
 async function dailyOf(day,{sample=false}={}){
  const from=new Date(Date.parse(day+'T00:00:00Z')-IST_MS),to=new Date(from.getTime()+86400000);
  const {rows}=await pool.query(`SELECT ${BATCH_COLUMNS},(SELECT r.summary FROM mis_shift_report_summaries r WHERE r.batch_id=v.id AND r.revision=v.closure_revision) AS kept
   FROM mis_vlb_batches v WHERE v.closed_at>=$1 AND v.closed_at<$2 AND v.deleted_at IS NULL AND v.archived_at IS NULL AND v.book_date>=$3::date ORDER BY v.closed_at LIMIT 300`,[from,to,OPERATIONAL_START]);
  const batches=[],names=[];let worked=0;
  for(const batch of rows){
   let made=batch.kept?.summary?batch.kept:null;
   if(!made&&worked<DAILY_WORK_LIMIT){worked++;
    try{made=await summaryOf(batch);await pool.query('INSERT INTO mis_shift_report_summaries(batch_id,revision,note) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[batch.id,batch.revision,'Figures made for the daily message']).catch(()=>{});await keep(batch,made);}
    catch(error){log.error?.('Daily lock summary: figures of a batch not made:',String(error?.message||error).slice(0,200));}
   }
   const label=SHIFT_LABELS[bookShiftCode(batch.shift)||batch.shift]||batch.shift;
   batches.push({summary:made?.summary||null,site:batch.site,date:batch.date,shiftLabel:label});
   if(made?.names)names.push({site:displaySiteName(batch.site),date:batch.date,shiftLabel:label,...made.names});
  }
  const daily=buildDailySummary({day,batches,sample});
  return {daily,pdf:daily.rows.length?await shiftDailyPdf(daily,names).catch(()=>null):null};
 }
 async function deliverDaily(key,{daily,pdf},chats){
  const caption=dailySummaryCaption(daily);let sent=0;
  for(const chat of chats){
   const queued=await queue(`${SHIFT_DAILY_EVENT}:${key}:${chat}`,chat,dailySummaryMessage(daily),{photo:{shiftDaily:daily,caption}}).catch(()=>0);
   if(queued&&pdf)await queue(`${SHIFT_DAILY_EVENT}:${key}:${chat}:pdf`,chat,`${caption}\n📎 Batches, OT drivers and 30+ minute trips by name`,{document:{buffer:pdf,filename:`Daily lock summary ${shiftReportDate(daily.day)}.pdf`}}).catch(()=>0);
   sent+=queued;
  }
  void Promise.resolve().then(()=>drain()).catch(()=>{});
  return sent;
 }
 const ownerChats=async()=>{const logins=(await owners().catch(()=>[])).map(loginOf).filter(Boolean);if(!logins.length)return [];
  return [...new Set((await pool.query('SELECT chat_id FROM mis_telegram_links WHERE login_name=ANY($1::text[])',[logins])).rows.map(row=>String(row.chat_id)))];};
 // From 12:15 am India time, once: the day that just ended. A server that was down then sends it at its next look that day.
 async function reportDaily(){
  const at=now();if(indiaMinutes(at)<DAILY_AFTER_MINUTES)return 0;
  const day=indiaDay(at-86400000);
  if(!(await pool.query('INSERT INTO mis_shift_report_daily(day) VALUES($1) ON CONFLICT DO NOTHING RETURNING day',[day])).rows.length)return 0;
  let sent=0,note='',count=0;
  try{
   if(!await dailyOn())note='A38 is switched OFF';
   else{const made=await dailyOf(day);count=made.daily.rows.length;sent=await deliverDaily(day,made,await ownerChats());if(!sent)note='Nobody to send to: the owner has not connected Telegram';}
  }catch(error){note=String(error?.message||error).slice(0,300);log.error?.('Daily lock summary not made:',note);}
  await pool.query('UPDATE mis_shift_report_daily SET batches=$2,sent=$3,note=$4 WHERE day=$1',[day,count,sent,note]).catch(()=>{});
  return 1;
 }
 // "Send daily sample to my Telegram": yesterday's message, marked SAMPLE, to the administrator who pressed it.
 async function sendDailySample(login){
  await ensure();
  const chat=(await pool.query('SELECT chat_id FROM mis_telegram_links WHERE login_name=$1',[loginOf(login)])).rows[0]?.chat_id;
  if(!chat)return {connected:false,sent:0};
  const day=indiaDay(now()-86400000),made=await dailyOf(day,{sample:true});
  return {connected:true,day,batches:made.daily.rows.length,sent:await deliverDaily(`sample:${day}:${now()}`,made,[String(chat)])};
 }
 async function reportLocked(){
  const {rows}=await pool.query(`SELECT ${BATCH_COLUMNS} FROM mis_vlb_batches v,mis_shift_report_start s
   WHERE v.closed_at IS NOT NULL AND v.closed_at>=s.started_at AND v.closed_at>NOW()-make_interval(days=>${LOOKBACK_DAYS}) AND v.deleted_at IS NULL AND v.archived_at IS NULL
   AND NOT EXISTS(SELECT 1 FROM mis_shift_report_summaries r WHERE r.batch_id=v.id AND r.revision=v.closure_revision)
   ORDER BY v.closed_at LIMIT ${PER_TICK}`);
  let reported=0;
  for(const batch of rows){
   // Claimed before the work: a batch whose figures fail is not tried again every minute, and two servers never both send.
   if(!(await pool.query('INSERT INTO mis_shift_report_summaries(batch_id,revision) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING batch_id',[batch.id,batch.revision])).rows.length)continue;
   let sent=0,note='';
   try{
    if(!await switchOn())note='A37 is switched OFF';
    else{const made=await summaryOf(batch);await keep(batch,made);sent=await deliver(`${batch.id}:${batch.revision}`,batch.site,made);if(!sent)note='Nobody to send to: no site channel and no listed person has connected Telegram';}
   }catch(error){note=String(error?.message||error).slice(0,300);log.error?.('Shift report summary not made:',note);}
   await pool.query('UPDATE mis_shift_report_summaries SET sent=$3,note=$4 WHERE batch_id=$1 AND revision=$2',[batch.id,batch.revision,sent,note]).catch(()=>{});
   reported++;
  }
  return reported;
 }
 // "Send sample to my Telegram": the summary of the most recently locked batch, marked SAMPLE, to the administrator who
 // pressed it and nobody else. It is not recorded as reported.
 async function sendSample(login){
  await ensure();
  const chat=(await pool.query('SELECT chat_id FROM mis_telegram_links WHERE login_name=$1',[loginOf(login)])).rows[0]?.chat_id;
  if(!chat)return {batch:null,connected:false,sent:0};
  const batch=(await pool.query(`SELECT ${BATCH_COLUMNS} FROM mis_vlb_batches v WHERE v.closed_at IS NOT NULL AND v.deleted_at IS NULL AND v.archived_at IS NULL AND v.book_date>=$1::date ORDER BY v.closed_at DESC LIMIT 1`,[OPERATIONAL_START])).rows[0];
  if(!batch)return {batch:null,connected:true,sent:0};
  const sent=await deliver(`sample:${batch.id}:${now()}`,batch.site,await summaryOf(batch,{sample:true}),{chats:[String(chat)],toChannel:false});
  return {batch:batch.name,site:displaySiteName(batch.site),connected:true,sent};
 }
 return {
  sendSample,sendDailySample,summaryOf,dailyOf,
  status:()=>({...last}),
  async tick(){
   if(running)return {skipped:true};running=true;
   try{await ensure();const reported=await reportLocked();const daily=await reportDaily();last={at:new Date(now()).toISOString(),reported,daily,error:''};return daily?{reported,daily}:{reported};}
   catch(error){last={at:new Date(now()).toISOString(),reported:0,error:String(error?.message||error).slice(0,200)};throw error;}
   finally{running=false;}
  },
  start({intervalMs=60000}={}){
   const run=()=>this.tick().catch(error=>log.error?.('Shift report summary failed:',error?.message||error));
   void run();const timer=setInterval(run,intervalMs);timer.unref?.();return ()=>clearInterval(timer);
  },
 };
}
