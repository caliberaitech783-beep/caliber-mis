// Daily mapping of a site's day, Roster 1 and Roster 2 (owner, 12 December 2026; rules in shared/daily-mapping.mjs).
// A mapping with no issue is locked at once; with an issue it is locked, or rejected, only with a Director's OTP; a
// locked mapping is opened again (Undo) only with a Director's OTP. The lock keeps the mapping as it was and changes
// nothing else: no card, batch, punch, attendance approval, roster or pay, and no batch waits for it.
import {randomUUID} from 'node:crypto';
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {REGION_DATA} from '../../shared/region-scope.mjs';
import {siteAllowed,requireLogBookSite,logBookSiteScope} from '../../shared/log-book-access.mjs';
import {indiaToday} from '../../shared/vtc-training.mjs';
import {monthRange} from '../../shared/attendance-masters.mjs';
import {approversFor,siteKey as approvalSiteKey} from '../../shared/attendance-approval.mjs';
import {generateOtp,hashOtp,otpExpiresAt,checkOtpAttempt,resendTooSoon,OTP_TTL_MINUTES} from '../../shared/otp-approval.mjs';
import {DAILY_MAPPING_FROM,DAILY_REASON_MIN,ROSTER_SHORT,ACTIONS,rosterNo,mapRoster,snapshotRows,changedSince,statusWords,dailyOtpText,mappingDate} from '../../shared/daily-mapping.mjs';

export const DAILY_MAPPING_SCHEMA=`
CREATE TABLE IF NOT EXISTS mis_daily_mapping(site_key TEXT NOT NULL,book_date DATE NOT NULL,roster SMALLINT NOT NULL,site TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'open',via TEXT NOT NULL DEFAULT '',counts JSONB,issues INTEGER NOT NULL DEFAULT 0,issue_lines JSONB,snapshot JSONB,
 reason TEXT NOT NULL DEFAULT '',acted_by TEXT NOT NULL DEFAULT '',acted_name TEXT NOT NULL DEFAULT '',acted_at TIMESTAMPTZ,otp_id UUID,
 trail JSONB NOT NULL DEFAULT '[]'::jsonb,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(site_key,book_date,roster));
CREATE TABLE IF NOT EXISTS mis_daily_mapping_otps(id UUID PRIMARY KEY,site_key TEXT NOT NULL,book_date DATE NOT NULL,roster SMALLINT NOT NULL,site TEXT NOT NULL,
 action TEXT NOT NULL,reason TEXT NOT NULL,requested_by TEXT NOT NULL,requested_name TEXT NOT NULL DEFAULT '',sent_to TEXT[] NOT NULL DEFAULT '{}',
 channels TEXT[] NOT NULL DEFAULT '{}',otp_hash TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'sent',
 expires_at TIMESTAMPTZ NOT NULL,requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),used_by TEXT,used_at TIMESTAMPTZ);`;

const fail=(status,message)=>Object.assign(new Error(message),{status});
const lower=value=>String(value||'').trim().toLowerCase();
const clean=(value,max)=>String(value??'').replace(/\s+/g,' ').trim().slice(0,max);
const isDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value||''));
const SITES=REGION_DATA.flatMap(region=>region.sites);
const knownSite=value=>{const key=canonicalSiteName(value);return key?SITES.find(site=>canonicalSiteName(site)===key)||'':'';};
const addDay=(date,days)=>{const at=new Date(date+'T00:00:00Z');at.setUTCDate(at.getUTCDate()+days);return at.toISOString().slice(0,10);};

// roster: the Final Attendance Roster service (dayRoster). approvers(): the attendance approvers (Level 4 = Directors).
// deliverOtp({logins,message,otp,eventKey}) → {sentTo,channels,failures}.
export function createDailyMapping({pool,roster,approvers=async()=>[],deliverOtp=null,now=()=>Date.now(),today=()=>indiaToday(now())}){
 let schema=null;
 const ensure=()=>schema??=pool.query(DAILY_MAPPING_SCHEMA).catch(error=>{schema=null;throw error;});
 const iso=()=>new Date(now()).toISOString();
 const place=(site,date)=>{
  const name=knownSite(site);
  if(!name)throw fail(400,'Choose a site.');
  if(!isDate(date)||date<DAILY_MAPPING_FROM)throw fail(400,`Choose a date from ${mappingDate(DAILY_MAPPING_FROM)}.`);
  return {site:name,siteKey:canonicalSiteName(name),date};
 };
 const publicRow=row=>row?{roster:Number(row.roster),status:row.status,words:statusWords(row),via:row.via||'',counts:row.counts||null,issues:Number(row.issues||0),issueLines:row.issue_lines||[],
  reason:row.reason||'',by:row.acted_name||row.acted_by||'',at:row.acted_at||null,trail:row.trail||[]}:null;
 const publicOtp=row=>row&&{id:row.id,roster:Number(row.roster),action:row.action,status:row.status,sentTo:row.sent_to||[],channels:row.channels||[],expiresAt:row.expires_at,
  requestedAt:row.requested_at,requestedBy:row.requested_name||row.requested_by,reason:row.reason};
 // The batches of the site and date: how many, and how many still open.
 async function batchesOf(db,{site,from,to}){
  const key=approvalSiteKey(site),out=new Map();
  let rows=[];
  try{rows=(await db.query('SELECT site,book_date::text AS date,closed_at FROM mis_vlb_batches WHERE deleted_at IS NULL AND archived_at IS NULL AND book_date BETWEEN $1::date AND $2::date',[from,to])).rows;}
  catch(error){if(error.code!=='42P01')throw error;}
  for(const row of rows){
   if(approvalSiteKey(row.site)!==key)continue;
   const one=out.get(row.date)||out.set(row.date,{total:0,open:0}).get(row.date);
   one.total++;if(!row.closed_at)one.open++;
  }
  return out;
 }
 const savedRows=async(db,siteKey,from,to)=>(await db.query('SELECT *,book_date::text AS date FROM mis_daily_mapping WHERE site_key=$1 AND book_date BETWEEN $2::date AND $3::date',[siteKey,from,to])).rows;
 const liveOtps=async(db,siteKey,date)=>(await db.query("SELECT * FROM mis_daily_mapping_otps WHERE site_key=$1 AND book_date=$2::date AND status='sent' AND expires_at>$3 ORDER BY requested_at DESC",[siteKey,date,iso()])).rows;

 // Step 1: the dates of a site's month (from 1 Dec 2026, up to yesterday), with where each roster's mapping stands.
 async function overview({site,month}){
  const name=knownSite(site),range=monthRange(month);
  if(!name)throw fail(400,'Choose a site.');
  if(!range||range.to<DAILY_MAPPING_FROM)throw fail(400,'Choose a month from December 2026.');
  await ensure();
  const siteKey=canonicalSiteName(name),from=range.from<DAILY_MAPPING_FROM?DAILY_MAPPING_FROM:range.from,last=addDay(today(),-1),to=range.to<last?range.to:last;
  if(to<from)return {site:name,month,today:today(),days:[]};
  const [saved,batches]=await Promise.all([savedRows(pool,siteKey,from,to),batchesOf(pool,{site:name,from,to})]);
  const of=new Map(saved.map(row=>[row.date+'|'+row.roster,row])),days=[];
  for(let date=to;date>=from;date=addDay(date,-1)){
   const b=batches.get(date)||{total:0,open:0};
   days.push({date,batches:b.total,openBatches:b.open,roster1:publicRow(of.get(date+'|1'))||{roster:1,status:'open',words:'Not locked'},roster2:publicRow(of.get(date+'|2'))||{roster:2,status:'open',words:'Not locked'}});
  }
  return {site:name,month,today:today(),days};
 }
 // The live mapping of both rosters for a date (heavy: it reads the month's roster).
 async function liveDay(at){
  const read=await roster.dayRoster({site:at.site,date:at.date});
  const batches=(await batchesOf(pool,{site:at.site,from:at.date,to:at.date})).get(at.date)||{total:0,open:0};
  const shared={people:read.people,punches:read.punches,batches,biometric:read.biometric,hrLeave:read.hrLeave,date:at.date,today:read.today};
  return {batches,biometric:read.biometric,maps:{1:mapRoster(1,shared),2:mapRoster(2,shared)}};
 }
 // Step 2: the date with both mappings, their state, what changed since a lock, and an OTP still waiting.
 async function day({site,date}){
  const at=place(site,date);
  await ensure();
  const [live,saved,otps]=await Promise.all([liveDay(at),savedRows(pool,at.siteKey,date,date),liveOtps(pool,at.siteKey,date)]);
  const rosters=[1,2].map(no=>{
   const row=saved.find(r=>Number(r.roster)===no),map=live.maps[no];
   return {...map,name:ROSTER_SHORT[no],state:publicRow(row)||{roster:no,status:'open',words:'Not locked',trail:[]},
    changed:row?.status==='locked'?changedSince(row.snapshot||[],map.rows):[],waiting:publicOtp(otps.find(o=>Number(o.roster)===no))||null};
  });
  return {site:at.site,date,today:today(),batches:live.batches,biometric:live.biometric,rosters};
 }
 const save=(db,at,no,fields,entry,old)=>db.query(`INSERT INTO mis_daily_mapping(site_key,book_date,roster,site,status,via,counts,issues,issue_lines,snapshot,reason,acted_by,acted_name,acted_at,otp_id,trail,updated_at)
   VALUES($1,$2::date,$3,$4,$5,$6,$7::jsonb,$8,$9::jsonb,$10::jsonb,$11,$12,$13,$14,$15,$16::jsonb,$14)
   ON CONFLICT(site_key,book_date,roster) DO UPDATE SET site=EXCLUDED.site,status=EXCLUDED.status,via=EXCLUDED.via,counts=EXCLUDED.counts,issues=EXCLUDED.issues,issue_lines=EXCLUDED.issue_lines,
    snapshot=EXCLUDED.snapshot,reason=EXCLUDED.reason,acted_by=EXCLUDED.acted_by,acted_name=EXCLUDED.acted_name,acted_at=EXCLUDED.acted_at,otp_id=EXCLUDED.otp_id,trail=EXCLUDED.trail,updated_at=EXCLUDED.updated_at`,
  [at.siteKey,at.date,no,at.site,fields.status,fields.via||'',fields.counts?JSON.stringify(fields.counts):null,fields.issues||0,JSON.stringify(fields.issueLines||[]),fields.snapshot?JSON.stringify(fields.snapshot):null,
   fields.reason||'',fields.by,fields.name,iso(),fields.otpId||null,JSON.stringify([...(old?.trail||[]),entry])]);
 const readRow=async(db,at,no,forUpdate=false)=>(await db.query(`SELECT * FROM mis_daily_mapping WHERE site_key=$1 AND book_date=$2::date AND roster=$3${forUpdate?' FOR UPDATE':''}`,[at.siteKey,at.date,no])).rows[0]||null;
 const entryOf=(step,{login,name,reason='',extra={}})=>({step,by:lower(login),name:clean(name,80)||lower(login),at:iso(),...(reason?{reason}:{}),...extra});

 // Lock a mapping. No issue: locked at once. With an issue: a Director's OTP is asked (reason needed) and nothing is
 // locked until it is entered.
 async function lock({site,date,roster:which,reason,login,name}){
  const at=place(site,date),no=rosterNo(which);
  if(!no)throw fail(400,'Choose Roster 1 or Roster 2.');
  await ensure();
  const old=await readRow(pool,at,no);
  if(old?.status==='locked')throw fail(409,`${ROSTER_SHORT[no]} of ${mappingDate(date)} is already locked.`);
  const map=(await liveDay(at)).maps[no];
  if(map.blockers.length)throw fail(409,map.blockers.join(' '));
  if(map.issues)return {request:await askOtp({at,no,action:'lock',reason,login,name,map})};
  await save(pool,at,no,{status:'locked',via:'direct',counts:map.counts,issues:0,issueLines:[],snapshot:snapshotRows(map.rows),by:lower(login),name:clean(name,80)||lower(login)},
   entryOf('locked',{login,name,extra:{people:map.counts.people,matched:map.counts.match}}),old);
  return {locked:true,site:at.site,date,roster:no,counts:map.counts};
 }
 // Reject a mapping back to the site, or open a locked one again: both only with a Director's OTP.
 async function reject({site,date,roster:which,reason,login,name}){
  const at=place(site,date),no=rosterNo(which);
  if(!no)throw fail(400,'Choose Roster 1 or Roster 2.');
  await ensure();
  const map=(await liveDay(at)).maps[no];
  return {request:await askOtp({at,no,action:'reject',reason,login,name,map})};
 }
 async function undo({site,date,roster:which,reason,login,name}){
  const at=place(site,date),no=rosterNo(which);
  if(!no)throw fail(400,'Choose Roster 1 or Roster 2.');
  await ensure();
  const old=await readRow(pool,at,no);
  if(old?.status!=='locked')throw fail(409,`${ROSTER_SHORT[no]} of ${mappingDate(date)} is not locked.`);
  return {request:await askOtp({at,no,action:'undo',reason,login,name,map:{counts:old.counts||{},issueLines:old.issue_lines||[]}})};
 }
 async function askOtp({at,no,action,reason,login,name,map}){
  const why=clean(reason,500);
  if(why.length<DAILY_REASON_MIN)throw fail(400,`Write why (at least ${DAILY_REASON_MIN} letters): the Director reads it with the OTP.`);
  if(!deliverOtp)throw fail(503,'OTP delivery is not set up on this server.');
  const directors=approversFor(await approvers(),at.site,4);
  if(!directors.length)throw fail(409,`No Director is set for ${at.site} on Masters › Attendance Approval (Trip Cards), so the OTP cannot be sent.`);
  const live=(await pool.query("SELECT * FROM mis_daily_mapping_otps WHERE site_key=$1 AND book_date=$2::date AND roster=$3 AND status='sent' ORDER BY requested_at DESC LIMIT 1",[at.siteKey,at.date,no])).rows[0];
  if(live&&resendTooSoon(live.requested_at,{now:now()}))throw fail(429,'An OTP was sent to the Directors less than a minute ago. Wait before asking again.');
  const id=randomUUID(),otp=generateOtp(),requestedName=clean(name,80)||lower(login);
  const delivery=await deliverOtp({logins:directors,otp,eventKey:'daily-mapping-otp:'+id,
   message:dailyOtpText({action,site:at.site,date:at.date,roster:no,requestedBy:requestedName,reason:why,otp,minutes:OTP_TTL_MINUTES,counts:map.counts,issueLines:map.issueLines||[]})});
  if(!delivery?.sentTo?.length)throw fail(409,(`The Directors of ${at.site} have no Telegram or mobile registered. `+(delivery?.failures||[]).join(' ')).trim());
  if(live)await pool.query("UPDATE mis_daily_mapping_otps SET status='cancelled' WHERE id=$1 AND status='sent'",[live.id]);
  const saved=(await pool.query(`INSERT INTO mis_daily_mapping_otps(id,site_key,book_date,roster,site,action,reason,requested_by,requested_name,sent_to,channels,otp_hash,expires_at,requested_at)
   VALUES($1,$2,$3::date,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,[id,at.siteKey,at.date,no,at.site,action,why,lower(login),requestedName,delivery.sentTo,delivery.channels||[],hashOtp(id,otp),otpExpiresAt(now()),iso()])).rows[0];
  return publicOtp(saved);
 }
 // The OTP entered by the person who asked, or by a Director it was sent to. It does the one thing it was asked for.
 async function verify({id,otp,login,name,allowed=null}){
  if(!/^[0-9a-f-]{36}$/i.test(String(id||'')))throw fail(400,'Invalid OTP reference.');
  await ensure();
  const who=lower(login);
  const first=(await pool.query("SELECT *,book_date::text AS date FROM mis_daily_mapping_otps WHERE id=$1",[id])).rows[0];
  // The mapping a lock keeps is worked out before the transaction: it reads the month's roster.
  const at=first&&{site:first.site,siteKey:first.site_key,date:first.date},no=first?Number(first.roster):0;
  const map=first?.action==='lock'&&first.status==='sent'?(await liveDay(at)).maps[no]:null;
  const client=await pool.connect();
  try{
   await client.query('BEGIN');
   const row=(await client.query('SELECT *,book_date::text AS date FROM mis_daily_mapping_otps WHERE id=$1 FOR UPDATE',[id])).rows[0];
   if(row&&who!==row.requested_by&&!(row.sent_to||[]).includes(who))throw fail(403,'Only the person who asked, or a Director, can enter this OTP.');
   if(row&&allowed&&!allowed(row.site)&&!(row.sent_to||[]).includes(who))throw fail(403,'This location is not assigned to your login.');
   const check=checkOtpAttempt(row,otp,{now:now()});
   if(!check.ok){
    if(row&&check.status!=='missing'&&(check.status!==row.status||(check.attempts??row.attempts)!==row.attempts))await client.query('UPDATE mis_daily_mapping_otps SET status=$2,attempts=$3 WHERE id=$1',[row.id,check.status,check.attempts??row.attempts]);
    await client.query('COMMIT');
    throw fail(400,check.message);
   }
   const old=await readRow(client,at,no,true),by={login,name},extra={otpId:row.id,askedBy:row.requested_name||row.requested_by,directors:row.sent_to||[]};
   const stop=async message=>{await client.query("UPDATE mis_daily_mapping_otps SET status='cancelled' WHERE id=$1",[row.id]);await client.query('COMMIT');throw fail(409,message);};
   const base={by:who,name:clean(name,80)||who,reason:row.reason,otpId:row.id};
   if(row.action==='lock'){
    if(old?.status==='locked')await stop('This mapping is already locked.');
    if(!map||map.blockers.length)await stop(map?.blockers.join(' ')||'The mapping could not be read. Ask for a new OTP.');
    await save(client,at,no,{...base,status:'locked',via:'director-otp',counts:map.counts,issues:map.issues,issueLines:map.issueLines,snapshot:snapshotRows(map.rows)},
     entryOf('locked-otp',{...by,reason:row.reason,extra:{...extra,people:map.counts.people,matched:map.counts.match,issues:map.issues}}),old);
   }else if(row.action==='reject'){
    await save(client,at,no,{...base,status:'rejected',via:'director-otp',counts:old?.counts||null,issues:old?.issues||0,issueLines:old?.issue_lines||[],snapshot:null},entryOf('rejected-otp',{...by,reason:row.reason,extra}),old);
   }else{
    if(old?.status!=='locked')await stop('This mapping is not locked any more.');
    await save(client,at,no,{...base,status:'open',via:'director-otp',counts:null,issues:0,issueLines:[],snapshot:null},entryOf('undone-otp',{...by,reason:row.reason,extra}),old);
   }
   await client.query("UPDATE mis_daily_mapping_otps SET status='used',used_by=$2,used_at=$3 WHERE id=$1",[row.id,who,iso()]);
   await client.query('COMMIT');
   return {done:ACTIONS[row.action]?.done||'Done',action:row.action,site:row.site,date:row.date,roster:no,reason:row.reason,directors:row.sent_to||[]};
  }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}
  finally{client.release();}
 }
 // A waiting OTP request is cancelled by the person who asked or a Director it went to; nothing was changed before it.
 async function cancel({id,login}){
  if(!/^[0-9a-f-]{36}$/i.test(String(id||'')))throw fail(400,'Invalid OTP reference.');
  await ensure();
  const row=(await pool.query('SELECT *,book_date::text AS date FROM mis_daily_mapping_otps WHERE id=$1',[id])).rows[0],who=lower(login);
  if(!row)throw fail(404,'This request is not there any more.');
  if(who!==row.requested_by&&!(row.sent_to||[]).includes(who))throw fail(403,'Only the person who asked, or a Director, can cancel this request.');
  const done=await pool.query("UPDATE mis_daily_mapping_otps SET status='cancelled' WHERE id=$1 AND status='sent'",[id]);
  if(!done.rowCount)throw fail(409,'This request was already used, replaced or cancelled.');
  return {cancelled:true,site:row.site,date:row.date,roster:Number(row.roster),action:row.action};
 }
 return {ensure,overview,day,lock,reject,undo,verify,cancel};
}

export function registerDailyMapping(app,{mapping,requireSession,requireAdministrator,getSiteScope=async session=>logBookSiteScope(session)}){
 const protect=[requireSession,requireAdministrator];
 const wrap=fn=>async(req,res,next)=>{try{res.set('Cache-Control','no-store');req.logBookScope=await getSiteScope(req.session);await fn(req,res);}catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error);}};
 const who=req=>({login:lower(req.session?.login||req.session?.name),name:String(req.session?.name||req.session?.login||'').trim()});
 const mine=(req,site)=>{const name=knownSite(site);if(!name)throw fail(400,'Choose a site.');requireLogBookSite(req.logBookScope,name);return name;};
 const audit=(req,action,reference,details)=>{req.audit={eventType:'Attendance',module:'Daily mapping',action,targetType:'Site day',targetReference:reference,details};};
 const ref=(site,date,roster)=>`${site} ${date} ${ROSTER_SHORT[rosterNo(roster)]||''}`.trim();

 // With no site: the sites of the login, for the page's site list.
 app.get('/api/daily-mapping',...protect,wrap(async(req,res)=>{if(!req.query.site)return res.json({sites:SITES.filter(site=>siteAllowed(req.logBookScope,site))});res.json(await mapping.overview({site:mine(req,req.query.site),month:String(req.query.month||'')}));}));
 app.get('/api/daily-mapping/day',...protect,wrap(async(req,res)=>{res.json(await mapping.day({site:mine(req,req.query.site),date:String(req.query.date||'')}));}));
 app.post('/api/daily-mapping/lock',...protect,wrap(async(req,res)=>{
  const body=req.body||{},site=mine(req,body.site),result=await mapping.lock({site,date:body.date,roster:body.roster,reason:body.reason,...who(req)});
  if(result.locked)audit(req,'Lock the daily mapping',ref(site,body.date,body.roster),{roster:result.roster,people:result.counts.people,matched:result.counts.match});
  else audit(req,'Ask a Director for the OTP to lock a mapping with issues',ref(site,body.date,body.roster),{roster:result.request.roster,reason:clean(body.reason,500),sentTo:result.request.sentTo,channels:result.request.channels});
  res.json(result);
 }));
 for(const action of ['reject','undo'])app.post('/api/daily-mapping/'+action,...protect,wrap(async(req,res)=>{
  const body=req.body||{},site=mine(req,body.site),result=await mapping[action]({site,date:body.date,roster:body.roster,reason:body.reason,...who(req)});
  audit(req,action==='undo'?'Ask a Director for the OTP to open a locked mapping again':'Ask a Director for the OTP to reject a mapping',ref(site,body.date,body.roster),
   {roster:result.request.roster,reason:clean(body.reason,500),sentTo:result.request.sentTo,channels:result.request.channels});
  res.json(result);
 }));
 app.post('/api/daily-mapping/verify',...protect,wrap(async(req,res)=>{
  const result=await mapping.verify({id:req.body?.id,otp:req.body?.otp,...who(req),allowed:site=>siteAllowed(req.logBookScope,site)});
  audit(req,result.done,ref(result.site,result.date,result.roster),{roster:result.roster,reason:result.reason,directors:result.directors});
  res.json(result);
 }));
 app.post('/api/daily-mapping/cancel',...protect,wrap(async(req,res)=>{
  const result=await mapping.cancel({id:req.body?.id,...who(req)});
  audit(req,'Cancel a daily mapping OTP request',ref(result.site,result.date,result.roster),{roster:result.roster,status:result.action});
  res.json(result);
 }));
}
