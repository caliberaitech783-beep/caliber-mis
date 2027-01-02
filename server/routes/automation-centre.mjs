import {AUTOMATIONS,AUTOMATION_KEYS,automationRows} from '../rules/automation-catalogue.mjs';
import {readAutomationSwitches,writeAutomationSwitch} from '../services/automation-switches.mjs';
import {readMismatchSettings,writeMismatchSettings} from './equipment-pulse-mismatch.mjs';
import {readHealthReportPeople,writeHealthReportPeople,healthReportPeopleCheck} from '../services/health-report-people.mjs';
import {managerSiteSelection,reportScopeIncludesSite,userSiteScope} from '../../shared/region-scope.mjs';
import {parseShiftReportSheets,siteChannelKey,siteChannelName,shiftReportSites} from '../../shared/shift-report-summary.mjs';
import {lockDeadlineCsv} from '../../shared/shift-lock-deadline.mjs';
import {readShiftReportPeople,writeShiftReportPeople,shiftReportPeopleCheck,shiftReportChannels} from '../services/shift-report-summary.mjs';
import {CHANNEL_AUTOMATION_KEYS,channelPostCounts,createChannelCode,readAutomationChannels,unlinkAutomationChannel} from '../services/automation-channels.mjs';

// Telegram/WhatsApp Automation Centre: one list of every automatic message rule with its channels,
// recipients and the number of messages sent to date.
//
// Counting. MIS Telegram messages are counted straight from the MIS Telegram outbox, which is kept
// for good. Pulse messages (WhatsApp and the Pulse Telegram bot) are logged in a history that is
// cleared after some days, so their daily totals are copied into mis_automation_daily_counts before
// that happens; a day's total only ever grows. Counts therefore start from the oldest day on record.

export const AUTOMATION_CENTRE_SCHEMA=`
 CREATE TABLE IF NOT EXISTS mis_automation_daily_counts(
  source_key TEXT NOT NULL,channel TEXT NOT NULL,day DATE NOT NULL,sent INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(source_key,channel,day));`;
const ROLLUP=`INSERT INTO mis_automation_daily_counts(source_key,channel,day,sent)
 SELECT report_type,CASE WHEN recipient_phone='Telegram' OR recipient_name='Telegram group' OR status LIKE 'Sent by Telegram%' THEN 'telegram' ELSE 'whatsapp' END,
  (created_at AT TIME ZONE 'Asia/Kolkata')::date,count(*)::int
 FROM whatsapp_alert_history WHERE status LIKE 'Sent%' GROUP BY 1,2,3
 ON CONFLICT(source_key,channel,day) DO UPDATE SET sent=GREATEST(mis_automation_daily_counts.sent,EXCLUDED.sent)`;
const OUTBOX=`SELECT split_part(event_key,':',1) AS prefix,
  CASE WHEN event_key LIKE '%|not_created:%' THEN 'not_created' WHEN event_key LIKE '%|not_closed:%' THEN 'not_closed' ELSE '' END AS kind,
  count(*) FILTER (WHERE status='sent')::int AS sent,max(created_at) FILTER (WHERE status='sent') AS last,min(created_at) AS first
 FROM mis_telegram_outbox GROUP BY 1,2`;

const later=(a,b)=>!a?b:!b?a:new Date(a)>new Date(b)?a:b;
const earlier=(a,b)=>!a?b:!b?a:new Date(a)<new Date(b)?a:b;
const optional=async query=>{try{return (await query).rows;}catch(error){if(['42P01','42703'].includes(error.code))return [];throw error;}};

export function createAutomationCentre({pool,context,ensureSchema=async()=>{},log=console}){
 let ready,timer;
 const ensure=()=>ready??=(async()=>{await ensureSchema();await pool.query(AUTOMATION_CENTRE_SCHEMA);})().catch(e=>{ready=null;throw e;});
 const rollUp=async()=>{await ensure();await optional(pool.query(ROLLUP));};
 async function counts(){
  const outbox=new Map((await optional(pool.query(OUTBOX))).map(row=>[row.kind?row.prefix+'/'+row.kind:row.prefix,row]));
  const history=new Map();
  for(const row of await optional(pool.query('SELECT source_key,channel,sum(sent)::int AS sent,min(day)::text AS first,max(day)::text AS last FROM mis_automation_daily_counts GROUP BY 1,2'))){
   const entry=history.get(row.source_key)||{};entry[row.channel]=row;history.set(row.source_key,entry);
  }
  const oem=(await optional(pool.query('SELECT count(*) FILTER (WHERE sent_at IS NOT NULL)::int AS sent,max(sent_at) AS last,min(sent_at) AS first FROM oem_email_deliveries')))[0];
  const result={},claimed=new Set();
  for(const item of AUTOMATIONS){
   const source=item.count||{};
   if(source.outbox){
    const rows=source.outbox.flatMap(key=>key.includes('/')?[outbox.get(key)]:[...outbox].filter(([name])=>name===key||name.startsWith(key+'/')).map(([,row])=>row)).filter(Boolean);
    const telegram=rows.reduce((sum,row)=>sum+row.sent,0);
    result[item.key]={sent:telegram,telegram,lastSentAt:rows.reduce((last,row)=>later(last,row.last),null),from:rows.reduce((first,row)=>earlier(first,row.first),null)};
   }else if(source.history){
    // Rules that share one history type share one total; it is shown once, on the first of them.
    const signature=source.history.join('|');
    if(claimed.has(signature))continue;claimed.add(signature);
    const entries=source.history.map(type=>history.get(type)).filter(Boolean);
    const sum=channel=>entries.reduce((total,entry)=>total+(entry[channel]?.sent||0),0);
    const days=entries.flatMap(entry=>Object.values(entry));
    result[item.key]={sent:sum('telegram')+sum('whatsapp'),telegram:sum('telegram'),whatsapp:sum('whatsapp'),
     lastSentAt:days.reduce((last,row)=>later(last,row.last),null),from:days.reduce((first,row)=>earlier(first,row.first),null)};
   }else if(source.oem&&oem){
    result[item.key]={sent:oem.sent,email:oem.sent,lastSentAt:oem.last,from:oem.first};
   }
  }
  return result;
 }
 async function overview(){
  await rollUp();
  const switches=await readAutomationSwitches(pool).catch(()=>({}));
  const [channels,channelPosts]=await Promise.all([readAutomationChannels(pool).catch(()=>({})),channelPostCounts(pool).catch(()=>({}))]);
  const rows=automationRows({...await context(),mismatch:await readMismatchSettings(pool),switches,channels,channelPosts},await counts());
  return {rows,generatedAt:new Date().toISOString(),totals:{automations:rows.length,active:rows.filter(row=>row.active).length,
   telegramOn:rows.filter(row=>row.channels.telegram==='on').length,whatsappOn:rows.filter(row=>row.channels.whatsapp==='on').length,
   sentToDate:rows.reduce((sum,row)=>sum+(row.sent||0),0),sentTelegram:rows.reduce((sum,row)=>sum+(row.sentTelegram||0),0),
   sentWhatsApp:rows.reduce((sum,row)=>sum+(row.sentWhatsApp||0),0),sentEmail:rows.reduce((sum,row)=>sum+(row.sentEmail||0),0)}};
 }
 const start=()=>{if(timer)return;const tick=()=>void rollUp().catch(e=>log.error?.('Automation counts:',e.code||e.message));tick();timer=setInterval(tick,6*3600000);timer.unref?.();};
 const stop=()=>{if(timer)clearInterval(timer);timer=undefined;};
 return {overview,rollUp,counts,start,stop,ensure};
}

export function registerAutomationCentre(app,{pool,currentUserRecord,requireSession,requireAdministrator,centre,mismatchWorker=null,scanBatchReporter=null,healthReporter=null,misTelegram=null,exchangeFilingWatch=null,shiftReporter=null,lockDeadline=null,ownerLogins=null}){
 const guard=[requireSession,requireAdministrator];
 const people=async settings=>mismatchWorker?.recipientCheck?mismatchWorker.recipientCheck(settings).catch(()=>null):null;
 app.get('/api/automation-centre',...guard,async(req,res,next)=>{try{req.audit=false;const settings=await readMismatchSettings(pool);res.set('Cache-Control','private, no-store').json({...await centre.overview(),mismatchSettings:settings,recipientCheck:await people(settings)});}catch(e){next(e);}});
 app.put('/api/automation-centre/equipment-mismatch',...guard,async(req,res,next)=>{try{
  const input=req.body||{};
  if(input.intervalHours!==undefined&&![1,2,3,4,6,8,12,24].includes(Number(input.intervalHours)))return res.status(400).json({error:'Choose how often to check: 1, 2, 3, 4, 6, 8, 12 or 24 hours.'});
  if(input.logins!==undefined&&!Array.isArray(input.logins)&&typeof input.logins!=='string')return res.status(400).json({error:'Enter the logins or mobile numbers separated by commas.'});
  const saved=await writeMismatchSettings(pool,{...await readMismatchSettings(pool),...input});
  req.audit={eventType:'Administration',module:'Automation Centre',action:'Change equipment list mismatch automation',targetReference:'equipment-mismatch',
   // The people may be typed as mobile numbers: the Audit Trail keeps only how many (shared/audit-details.mjs).
   details:{enabled:saved.enabled,intervalHours:saved.intervalHours,popup:saved.popup,telegram:saved.telegram,whatsapp:saved.whatsapp,people:saved.logins.length}};
  res.set('Cache-Control','private, no-store').json({...await centre.overview(),mismatchSettings:saved,recipientCheck:await people(saved)});
 }catch(e){next(e);}});
 // A24 "Send sample to Telegram": the batch completion report of the most recently closed batch.
 app.post('/api/automation-centre/scan-batch-report/sample',...guard,async(req,res,next)=>{try{
  if(!scanBatchReporter)return res.status(503).json({error:'The batch completion report is not running on this server.'});
  const result=await scanBatchReporter.sendSample();
  req.audit={eventType:'Administration',module:'Automation Centre',action:'Send sample A24 Site-wise batch completion report',targetReference:'scan-batch-report',details:result};
  if(!result.batch)return res.status(404).json({error:'No closed batch with scanned cards was found to make a sample from.'});
  if(!result.people)return res.status(409).json({error:'Nobody can receive it: no MIS login on the owner\'s mobile number has connected Telegram.'});
  if(!result.sent)return res.status(409).json({error:'The sample was not sent. A24 may be switched OFF, or the owner\'s Telegram is not connected.'});
  res.set('Cache-Control','private, no-store').json(result);
 }catch(e){next(e);}});
 // A25 "Send sample to Telegram": the speed report of the time since the last report time, made now.
 app.post('/api/automation-centre/health-report/sample',...guard,async(req,res,next)=>{try{
  if(!healthReporter)return res.status(503).json({error:'The speed report is not running on this server.'});
  const result=await healthReporter.sendSample();
  req.audit={eventType:'Administration',module:'Automation Centre',action:'Send sample A25 Speed report',targetReference:'health-report',details:result};
  if(!result.people)return res.status(409).json({error:'Nobody can receive it: no MIS login on the owner\'s mobile number or on the Speed report people tab was found.'});
  if(!result.sent)return res.status(409).json({error:'The sample was not sent. A25 may be switched OFF, or nobody on the list has connected Telegram.'});
  res.set('Cache-Control','private, no-store').json(result);
 }catch(e){next(e);}});
 // A34 "Send sample to Telegram": the 5 Dec 2026 letter, marked as a sample, to the people a real filing goes to.
 app.post('/api/automation-centre/exchange-filing/sample',...guard,async(req,res,next)=>{try{
  if(!exchangeFilingWatch)return res.status(503).json({error:'The exchange filing watch is not running on this server.'});
  const result=await exchangeFilingWatch.sendSample();
  req.audit={eventType:'Administration',module:'Automation Centre',action:'Send sample A34 Caliber stock exchange filing',targetReference:'exchange-filing',details:result};
  if(!result.sent)return res.status(409).json({error:'The sample was not sent. A34 may be switched OFF, or Mr Mohit Chadda\'s login (mohitchadda) has not connected Telegram.'});
  res.set('Cache-Control','private, no-store').json(result);
 }catch(e){next(e);}});
 // A25 people besides the owner: Pulse-II logins or mobile numbers, kept in app settings (16 Nov 2026).
 app.get('/api/automation-centre/health-report/people',...guard,async(req,res,next)=>{try{
  req.audit=false;const settings=await readHealthReportPeople(pool);
  res.set('Cache-Control','private, no-store').json({settings,check:await healthReportPeopleCheck(pool,settings)});
 }catch(e){next(e);}});
 app.put('/api/automation-centre/health-report/people',...guard,async(req,res,next)=>{try{
  const input=req.body||{};
  if(!Array.isArray(input.people)&&typeof input.people!=='string')return res.status(400).json({error:'Enter the logins or mobile numbers, one per line.'});
  const saved=await writeHealthReportPeople(pool,input);
  req.audit={eventType:'Administration',module:'Automation Centre',action:'Change A25 Speed report people',targetReference:'health-report',details:{people:saved.people.length}};
  res.set('Cache-Control','private, no-store').json({settings:saved,check:await healthReportPeopleCheck(pool,saved)});
 }catch(e){next(e);}});
 // Telegram channel of one automation (16 Nov 2026). A bot cannot create a channel: the page shows the steps
 // and a one-time code; the code posted in the channel links it (MIS Telegram webhook).
 const channelItem=req=>{const key=String(req.body?.key??req.query?.key??'');const item=AUTOMATIONS.find(entry=>entry.key===key);
  if(!item||!CHANNEL_AUTOMATION_KEYS.has(key))throw Object.assign(Error('Choose an automation that can post to a channel.'),{status:400});return item;};
 // Whether the signed-in person has joined a channel already (29 Dec 2026): their own connected Telegram is asked
 // of Telegram (getChatMember). No connected Telegram, or no answer: not joined, and the join link stays.
 const JOINED_NO_MS=20000;
 const joinedBy=req=>{let chat;
  return async chatId=>{if(!misTelegram?.inChannel)return false;
   chat??=pool.query('SELECT chat_id FROM mis_telegram_links WHERE login_name=$1',[String(req.session?.login??'').trim().toLowerCase()]).then(result=>result.rows[0]?.chat_id||'',()=>'');
   const mine=await chat;return Boolean(mine)&&misTelegram.inChannel(chatId,mine,{noFor:JOINED_NO_MS});};};
 const channelView=async(item,req)=>{const linked=(await readAutomationChannels(pool))[item.key]||null;
  return {key:item.key,code:item.code,name:item.name,linked:linked?{title:linked.title,inviteLink:linked.inviteLink,linkedBy:linked.linkedBy,linkedAt:linked.linkedAt,lost:Boolean(linked.lostAt),lostAt:linked.lostAt,
   joined:Boolean(req&&!linked.lostAt&&await joinedBy(req)(linked.chatId).catch(()=>false))}:null};};
 const channelRoute=handler=>async(req,res,next)=>{try{res.set('Cache-Control','private, no-store');await handler(req,res);}catch(e){if(e.status&&e.status<500)return res.status(e.status).json({error:e.publicMessage||e.message});next(e);}};
 app.get('/api/automation-centre/channel',...guard,channelRoute(async(req,res)=>{req.audit=false;res.json(await channelView(channelItem(req),req));}));
 app.post('/api/automation-centre/channel/code',...guard,channelRoute(async(req,res)=>{
  const item=channelItem(req),bot=misTelegram?await misTelegram.botInfo():{ready:false,botUsername:''};
  if(!bot.ready)return res.status(409).json({error:'The Pulse-II Telegram bot is not connected. Set it up on the Telegram Integration page first.'});
  const {code,expiresInMinutes}=await createChannelCode(pool,{key:item.key,login:req.session?.login||''});
  req.audit={eventType:'Administration',module:'Automation Centre',action:'Start Telegram channel link for '+item.code+' '+item.name,targetReference:item.key,details:{code:item.code}};
  res.json({...await channelView(item,req),linkCode:code,expiresInMinutes,botUsername:bot.botUsername,suggestedName:'Pulse-II '+item.code+' '+item.name});
 }));
 app.post('/api/automation-centre/channel/test',...guard,channelRoute(async(req,res)=>{
  const item=channelItem(req),linked=(await readAutomationChannels(pool))[item.key];
  if(!linked)return res.status(409).json({error:'No channel is linked to '+item.code+' yet.'});
  if(!misTelegram)return res.status(503).json({error:'Telegram is not running on this server.'});
  try{await misTelegram.postNow(linked.chatId,`Test post: ${item.code} ${item.name} messages from Caliber Pulse-II will appear in this channel.`);}
  catch(e){return res.status(409).json({error:(e.publicMessage||'Telegram did not accept the post.')+' Check that the Pulse-II bot is still an administrator of the channel with "Post messages".'});}
  req.audit={eventType:'Administration',module:'Automation Centre',action:'Test post to Telegram channel of '+item.code+' '+item.name,targetReference:item.key,details:{channel:linked.title}};
  res.json({sent:true,...await channelView(item,req)});
 }));
 app.delete('/api/automation-centre/channel',...guard,channelRoute(async(req,res)=>{
  const item=channelItem(req),removed=await unlinkAutomationChannel(pool,item.key);
  req.audit={eventType:'Administration',module:'Automation Centre',action:'Unlink Telegram channel of '+item.code+' '+item.name,targetReference:item.key,details:{channel:removed?.title||''}};
  res.json(await channelView(item,req));
 }));
 // A37 Shift wise report summary (27 Dec 2026): the people list from the team's Excel, one Telegram channel per site,
 // and a sample to the administrator's own Telegram. The Audit Trail keeps counts only, never a name or a number.
 app.get('/api/automation-centre/my-channels',requireSession,channelRoute(async(req,res)=>{
  req.audit=false;
  // Match by login only. A similar employee name or a report region cannot grant invites.
  const record=await currentUserRecord({login:req.session.login});
  const profile=Object.keys(record).length?record:{...req.session.permissions,...req.session};
  const scope=userSiteScope(profile);
  if(!scope.sites.length)scope.sites=managerSiteSelection(profile.managerSites);
  const sites=shiftReportSites().filter(({site})=>Array.isArray(scope?.sites)&&reportScopeIncludesSite(scope,site));
  const linked=sites.length?await readAutomationChannels(pool):{};
  const member=joinedBy(req);
  const channels=await Promise.all(sites.map(async({site})=>{
   const entry=linked[siteChannelKey(site)];
   if(!entry||entry.lostAt)return {site,joined:false,inviteLink:''};
   const joined=await member(entry.chatId).catch(()=>false);
   return {site,joined,inviteLink:joined?'':entry.inviteLink};
  }));
  res.json({channels});
 }));
 const shiftView=async(req,people,extra={})=>({check:await shiftReportPeopleCheck(pool,people),channels:await shiftReportChannels(pool,{joined:joinedBy(req)}),...extra});
 const shiftSite=req=>{const site=String(req.body?.site??''),found=shiftReportSites().find(entry=>entry.site===site);
  if(!found)throw Object.assign(Error('Choose a site from the list.'),{status:400});return found.site;};
 app.get('/api/automation-centre/shift-report',...guard,channelRoute(async(req,res)=>{req.audit=false;res.json(await shiftView(req,await readShiftReportPeople(pool)));}));
 app.put('/api/automation-centre/shift-report/people',...guard,channelRoute(async(req,res)=>{
  const sheets=req.body?.sheets;
  if(!sheets||typeof sheets!=='object'||Array.isArray(sheets)||Object.keys(sheets).length>20||Object.values(sheets).some(rows=>!Array.isArray(rows)||rows.length>2000))return res.status(400).json({error:'Choose the filled Excel file of the Shift wise report summary people.'});
  const {people,problems}=parseShiftReportSheets(sheets);
  if(!people.siteHeads.length&&!people.hods.length)return res.status(400).json({error:'No person was found in this file. '+(problems[0]||'Fill the Site heads and HOD sheets.'),problems});
  const saved=await writeShiftReportPeople(pool,people,{login:req.session?.login||''});
  req.audit={eventType:'Administration',module:'Automation Centre',action:'Import A37 Shift wise report summary people',targetReference:'shift-report-summary',details:{siteHeads:saved.siteHeads.length,hods:saved.hods.length,rowsNotTaken:problems.length}};
  res.json(await shiftView(req,saved,{problems,imported:{siteHeads:saved.siteHeads.length,hods:saved.hods.length}}));
 }));
 app.post('/api/automation-centre/shift-report/channel/code',...guard,channelRoute(async(req,res)=>{
  const site=shiftSite(req),bot=misTelegram?await misTelegram.botInfo():{ready:false,botUsername:''};
  if(!bot.ready)return res.status(409).json({error:'The Pulse-II Telegram bot is not connected. Set it up on the Telegram Integration page first.'});
  const {code,expiresInMinutes}=await createChannelCode(pool,{key:siteChannelKey(site),login:req.session?.login||''});
  req.audit={eventType:'Administration',module:'Automation Centre',action:'Start Telegram channel link for A37 Shift wise report summary, '+site,targetReference:siteChannelKey(site),details:{site}};
  res.json({channels:await shiftReportChannels(pool,{joined:joinedBy(req)}),site,linkCode:code,expiresInMinutes,botUsername:bot.botUsername,suggestedName:siteChannelName(site)});
 }));
 app.post('/api/automation-centre/shift-report/channel/unlink',...guard,channelRoute(async(req,res)=>{
  const site=shiftSite(req),removed=await unlinkAutomationChannel(pool,siteChannelKey(site));
  req.audit={eventType:'Administration',module:'Automation Centre',action:'Unlink Telegram channel of A37 Shift wise report summary, '+site,targetReference:siteChannelKey(site),details:{site,channel:removed?.title||''}};
  res.json({channels:await shiftReportChannels(pool,{joined:joinedBy(req)})});
 }));
 // A39 10-hour lock deadline (28 Dec 2026): the negative marks of a month, and the owner cancelling one with a reason.
 app.get('/api/automation-centre/shift-report/marks',...guard,channelRoute(async(req,res)=>{req.audit=false;
  if(!lockDeadline)return res.status(503).json({error:'The 10-hour lock deadline is not running on this server.'});
  const card=await lockDeadline.scorecard(req.query?.month);
  if(req.query?.format==='csv')return res.set('Content-Type','text/csv; charset=utf-8').set('Content-Disposition',`attachment; filename="Lock deadline marks ${card.month}.csv"`).send('\ufeff'+lockDeadlineCsv(card));
  const owners=ownerLogins?(await ownerLogins().catch(()=>[])).map(login=>String(login).trim().toLowerCase()):[];
  res.json({...card,canCancel:owners.includes(String(req.session?.login||'').trim().toLowerCase())});
 }));
 app.post('/api/automation-centre/shift-report/marks/cancel',...guard,channelRoute(async(req,res)=>{
  if(!lockDeadline)return res.status(503).json({error:'The 10-hour lock deadline is not running on this server.'});
  const login=String(req.session?.login||'').trim().toLowerCase(),owners=ownerLogins?(await ownerLogins()).map(value=>String(value).trim().toLowerCase()):[];
  if(!login||!owners.includes(login))return res.status(403).json({error:'Only the owner can cancel a negative mark.'});
  const mark=await lockDeadline.cancel({site:req.body?.site,date:req.body?.date,shift:req.body?.shift,reason:req.body?.reason,login});
  req.audit={eventType:'Administration',module:'Automation Centre',action:'Cancel A39 negative mark of '+mark.site+', '+mark.date+' '+mark.shiftLabel,targetReference:'shift-lock-deadline',details:{site:mark.site,date:mark.date,shift:mark.shiftLabel,reason:mark.cancelReason}};
  res.json(await lockDeadline.scorecard(String(mark.date).slice(0,7)).then(card=>({...card,canCancel:true})));
 }));
 app.post('/api/automation-centre/shift-report/sample',...guard,channelRoute(async(req,res)=>{
  if(!shiftReporter)return res.status(503).json({error:'The Shift wise report summary is not running on this server.'});
  if(req.body?.kind==='daily'){
   const daily=await shiftReporter.sendDailySample(req.session?.login||'');
   req.audit={eventType:'Administration',module:'Automation Centre',action:'Send sample A38 Daily lock summary of all sites',targetReference:'shift-report-daily',details:{sent:daily.sent}};
   if(!daily.connected)return res.status(409).json({error:'Your login has not connected Telegram. Press Connect my Telegram on the Telegram Integration page, then send the sample again.'});
   return res.json(daily);
  }
  const result=await shiftReporter.sendSample(req.session?.login||'');
  req.audit={eventType:'Administration',module:'Automation Centre',action:'Send sample A37 Shift wise report summary',targetReference:'shift-report-summary',details:{batch:result.batch||'',sent:result.sent}};
  if(!result.connected)return res.status(409).json({error:'Your login has not connected Telegram. Press Connect my Telegram on the Telegram Integration page, then send the sample again.'});
  if(!result.batch)return res.status(404).json({error:'No locked batch was found to make a sample from.'});
  res.json(result);
 }));
 // The ON/OFF switch of one automation. A01 keeps its switch in its own settings.
 app.put('/api/automation-centre/switch',...guard,async(req,res,next)=>{try{
  const {key,enabled}=req.body||{};
  if(!AUTOMATION_KEYS.has(key))return res.status(400).json({error:'Choose an automation from the list.'});
  if(typeof enabled!=='boolean')return res.status(400).json({error:'Choose ON or OFF.'});
  const item=AUTOMATIONS.find(entry=>entry.key===key);
  const changedBy=String(req.session?.name||req.session?.login||'');
  if(key==='equipment-mismatch')await writeMismatchSettings(pool,{...await readMismatchSettings(pool),enabled});
  else await writeAutomationSwitch(pool,{key,enabled,changedBy});
  req.audit={eventType:'Administration',module:'Automation Centre',action:(enabled?'Switch on ':'Switch off ')+item.code+' '+item.name,targetReference:key,details:{code:item.code,enabled}};
  const settings=await readMismatchSettings(pool);
  res.set('Cache-Control','private, no-store').json({...await centre.overview(),mismatchSettings:settings,recipientCheck:await people(settings)});
 }catch(e){next(e);}});
}
