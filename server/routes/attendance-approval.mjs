// Attendance approval of trip card batches, day by day for every site (owner, 27 Nov 2026). Rules: shared/attendance-approval.mjs.
//   GET  /api/attendance-approval                 the days of the window for the sites the login may see, with levels;
//   GET  /api/attendance-approval/day?site=&date= one day: its batches, cards and trail;
//   POST /api/attendance-approval/act             {site,date,action:'approve'|'back'|'resume',reason} from the screen;
//   GET  /api/attendance-approval/approvers       the approver list (administrators change it);
//   PUT  /api/attendance-approval/approvers       {approvers:[{level,scope,login}]} replaces the list;
//   POST /api/attendance-approval/no-work         {site,date,reason}: Site HR marks a date with no batch "No work at site"
//                                                 (owner, 30 Nov 2026); the date is frozen and goes to Office HR.
// Telegram: one summary per approver, site and level, each day with its own Approve / Send back (att:<id>:a|b). Send back asks
// for the reason as the next message in that chat. A timer (one server at a time) moves days whose batches are all
// closed to Level 1 and sends the messages that are due.
// A frozen day (Site HR approved it, owner 29 Nov 2026; it was the Directors' lock until then): its raw site spellings
// and date go into mis_attendance_locked_sites, and database triggers on mis_log_books, mis_shift_attendance and
// mis_vlb_batches refuse every change of that day (SQLSTATE CA423), until a Director's OTP reopens it.
import {randomBytes,randomUUID} from 'node:crypto';
import {generateOtp,hashOtp,otpExpiresAt,checkOtpAttempt,resendTooSoon,OTP_TTL_MINUTES} from '../../shared/otp-approval.mjs';
import {APPROVAL_FROM,APPROVAL_LEVELS,LOCKED_LEVEL,FROZEN_HELP,isFrozenLevel,ALL_SITES,ATTENDANCE_LOCKED_SQLSTATE,approvalUntil,levelInfo,levelLabel,siteKey,siteLabel,siteRegion,normalScope,scopeCovers,
 approversFor,approverRoles,canApprove,groupDays,DAY_ORDER_FROM,earlierWaiting,heldBy,orderRefusal,reconcileDay,approveDay,sendBackDay,resumeDay,approvalSummaryMessages,dayHistory,BATCH_HISTORY_ACTIONS,summaryButtons,nextKeyboard,lockedMessage,sentBackMessage,callbackData,parseCallback,displayDate,
 UNLOCK_REASON_MIN,unlockDay,unlockOtpMessage,unlockedMessage,knownSites,withNoWorkDays,noBatchDates,markNoWorkDay,noWorkSignature,indiaDate} from '../../shared/attendance-approval.mjs';
import {VTC_TRAINING_REASON,OD_REASON} from '../../shared/vtc-training.mjs';

const LOCK_GUARD=`
 CREATE OR REPLACE FUNCTION mis_attendance_day_locked(p_site TEXT,p_date DATE) RETURNS BOOLEAN LANGUAGE sql STABLE AS
  $f$SELECT EXISTS(SELECT 1 FROM mis_attendance_locked_sites WHERE site=lower(btrim(p_site)) AND book_date=p_date)$f$;
 CREATE OR REPLACE FUNCTION mis_attendance_lock_guard() RETURNS trigger LANGUAGE plpgsql AS $g$
 BEGIN
  -- Site Sheet vs Trip Card (owner, 6 Dec 2026): the OTP of Mohit Chadda / Manish Chadda changes attendance on a frozen or
  -- locked day directly. Only a Present entry, only in the transaction that checked that OTP (hr-attendance-change.mjs).
  IF TG_TABLE_NAME='mis_shift_attendance' AND current_setting('mis.director_otp_change',true)='1' THEN
   IF TG_OP='DELETE' THEN RETURN OLD; END IF;
   RETURN NEW;
  END IF;
  -- A card's own content, site, date, machine or deletion is what a lock keeps; housekeeping columns (a search key
  -- filled in later, a counter) may still be written.
  -- Nested: the inner test names card columns, so it must only be planned for mis_log_books.
  IF TG_OP='UPDATE' AND TG_TABLE_NAME='mis_log_books' THEN
   IF NEW.data IS NOT DISTINCT FROM OLD.data AND NEW.site IS NOT DISTINCT FROM OLD.site AND NEW.book_date IS NOT DISTINCT FROM OLD.book_date
      AND NEW.asset_id IS NOT DISTINCT FROM OLD.asset_id AND NEW.deleted_at IS NOT DISTINCT FROM OLD.deleted_at THEN
    RETURN NEW;
   END IF;
  END IF;
  IF TG_OP IN ('UPDATE','DELETE') AND mis_attendance_day_locked(OLD.site,OLD.book_date) THEN
   RAISE EXCEPTION 'Attendance of % on % is frozen by attendance approval (Site HR approved it); only a Director reopens it with an OTP. Nothing of this day can change.',OLD.site,to_char(OLD.book_date,'DD-MM-YYYY') USING ERRCODE='${ATTENDANCE_LOCKED_SQLSTATE}';
  END IF;
  IF TG_OP IN ('INSERT','UPDATE') AND mis_attendance_day_locked(NEW.site,NEW.book_date) THEN
   RAISE EXCEPTION 'Attendance of % on % is frozen by attendance approval (Site HR approved it); only a Director reopens it with an OTP. Nothing of this day can change.',NEW.site,to_char(NEW.book_date,'DD-MM-YYYY') USING ERRCODE='${ATTENDANCE_LOCKED_SQLSTATE}';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
 END $g$;
 CREATE OR REPLACE FUNCTION mis_attendance_batch_guard() RETURNS trigger LANGUAGE plpgsql AS $g$
 BEGIN
  IF TG_OP='INSERT' AND mis_attendance_day_locked(NEW.site,NEW.book_date) THEN
   RAISE EXCEPTION 'Attendance of % on % is frozen by attendance approval (Site HR approved it); only a Director reopens it with an OTP. No batch can be added for this day.',NEW.site,to_char(NEW.book_date,'DD-MM-YYYY') USING ERRCODE='${ATTENDANCE_LOCKED_SQLSTATE}';
  END IF;
  IF TG_OP='DELETE' AND mis_attendance_day_locked(OLD.site,OLD.book_date) THEN
   RAISE EXCEPTION 'Attendance of % on % is frozen by attendance approval (Site HR approved it); only a Director reopens it with an OTP. Its batches cannot be deleted.',OLD.site,to_char(OLD.book_date,'DD-MM-YYYY') USING ERRCODE='${ATTENDANCE_LOCKED_SQLSTATE}';
  END IF;
  IF TG_OP='UPDATE' AND (mis_attendance_day_locked(OLD.site,OLD.book_date) OR mis_attendance_day_locked(NEW.site,NEW.book_date)) AND (
     NEW.closed_at IS DISTINCT FROM OLD.closed_at OR NEW.closure_revision IS DISTINCT FROM OLD.closure_revision OR NEW.site IS DISTINCT FROM OLD.site OR NEW.book_date IS DISTINCT FROM OLD.book_date
     OR NEW.shift IS DISTINCT FROM OLD.shift OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at OR NEW.archived_at IS DISTINCT FROM OLD.archived_at) THEN
   RAISE EXCEPTION 'Attendance of % on % is frozen by attendance approval (Site HR approved it); only a Director reopens it with an OTP. Its batches cannot be reopened, moved or deleted.',OLD.site,to_char(OLD.book_date,'DD-MM-YYYY') USING ERRCODE='${ATTENDANCE_LOCKED_SQLSTATE}';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
 END $g$;
 -- A trigger is made once; its function is replaced above, so no table is locked again at each start.
 DO $t$ BEGIN
  IF to_regclass('mis_log_books') IS NOT NULL AND NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='mis_attendance_lock_cards' AND tgrelid=to_regclass('mis_log_books')) THEN
   CREATE TRIGGER mis_attendance_lock_cards BEFORE INSERT OR UPDATE OR DELETE ON mis_log_books FOR EACH ROW EXECUTE FUNCTION mis_attendance_lock_guard();
  END IF;
  IF to_regclass('mis_shift_attendance') IS NOT NULL AND NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='mis_attendance_lock_present' AND tgrelid=to_regclass('mis_shift_attendance')) THEN
   CREATE TRIGGER mis_attendance_lock_present BEFORE INSERT OR UPDATE OR DELETE ON mis_shift_attendance FOR EACH ROW EXECUTE FUNCTION mis_attendance_lock_guard();
  END IF;
  IF to_regclass('mis_vlb_batches') IS NOT NULL AND NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='mis_attendance_lock_batches' AND tgrelid=to_regclass('mis_vlb_batches')) THEN
   CREATE TRIGGER mis_attendance_lock_batches BEFORE INSERT OR UPDATE OR DELETE ON mis_vlb_batches FOR EACH ROW EXECUTE FUNCTION mis_attendance_batch_guard();
  END IF;
 END $t$;`;

export const ATTENDANCE_APPROVAL_SCHEMA=`
 CREATE TABLE IF NOT EXISTS mis_attendance_approvers(level SMALLINT NOT NULL CHECK(level BETWEEN 1 AND 4),scope TEXT NOT NULL,login TEXT NOT NULL,
  added_by TEXT,added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(level,scope,login));
 CREATE TABLE IF NOT EXISTS mis_attendance_days(site_key TEXT NOT NULL,book_date DATE NOT NULL,site TEXT NOT NULL,level SMALLINT NOT NULL DEFAULT 1,
  status TEXT NOT NULL,signature TEXT NOT NULL DEFAULT '',corrected BOOLEAN NOT NULL DEFAULT FALSE,sent_back JSONB,trail JSONB NOT NULL DEFAULT '[]'::jsonb,
  creators JSONB NOT NULL DEFAULT '[]'::jsonb,locked_at TIMESTAMPTZ,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(site_key,book_date));
 CREATE TABLE IF NOT EXISTS mis_attendance_locked_sites(site TEXT NOT NULL,book_date DATE NOT NULL,locked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(site,book_date));
 CREATE TABLE IF NOT EXISTS mis_attendance_messages(id TEXT PRIMARY KEY,site_key TEXT NOT NULL,book_date DATE NOT NULL,level SMALLINT NOT NULL,signature TEXT NOT NULL,
  login TEXT NOT NULL,chat_id TEXT NOT NULL,sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE(site_key,book_date,level,signature,login));
 -- group_id: the days sent in one Telegram message ("Approve all", owner 29 Nov 2026).
 ALTER TABLE mis_attendance_messages ADD COLUMN IF NOT EXISTS group_id TEXT;
 CREATE INDEX IF NOT EXISTS mis_attendance_messages_group ON mis_attendance_messages(group_id) WHERE group_id IS NOT NULL;
 CREATE TABLE IF NOT EXISTS mis_attendance_reason_waits(chat_id TEXT PRIMARY KEY,message_id TEXT NOT NULL,login TEXT NOT NULL,expires_at TIMESTAMPTZ NOT NULL);
 CREATE TABLE IF NOT EXISTS mis_attendance_unlock_otps(id UUID PRIMARY KEY,site_key TEXT NOT NULL,book_date DATE NOT NULL,site TEXT NOT NULL,reason TEXT NOT NULL,
  requested_by TEXT NOT NULL,requested_name TEXT,sent_to TEXT[] NOT NULL,channels TEXT[] NOT NULL DEFAULT '{}',otp_hash TEXT NOT NULL,expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'sent',requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),used_at TIMESTAMPTZ,used_by TEXT);
 ALTER TABLE mis_attendance_unlock_otps ADD COLUMN IF NOT EXISTS dates JSONB;
 CREATE INDEX IF NOT EXISTS mis_attendance_unlock_otps_day ON mis_attendance_unlock_otps(site_key,book_date,requested_at DESC);
 -- A date with no batch that Site HR marked "No work at site" (owner, 30 Nov 2026). One live mark per site and date;
 -- a Director's OTP that reopens the date takes the mark away (removed_at), and the line is kept.
 CREATE TABLE IF NOT EXISTS mis_attendance_no_work(id TEXT PRIMARY KEY,site_key TEXT NOT NULL,book_date DATE NOT NULL,site TEXT NOT NULL,reason TEXT NOT NULL,
  marked_by TEXT NOT NULL,marked_name TEXT,marked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),removed_at TIMESTAMPTZ,removed_by TEXT,removed_reason TEXT);
 CREATE UNIQUE INDEX IF NOT EXISTS mis_attendance_no_work_live ON mis_attendance_no_work(site_key,book_date) WHERE removed_at IS NULL;
 ${LOCK_GUARD}`;

const REASON_WAIT_MINUTES=30;
const SEND_PER_RUN=300;
// Telegram after an approval waits this long for more approvals close behind it, and never longer than NOTIFY_LATEST_MS.
const NOTIFY_DELAY_MS=2500,NOTIFY_LATEST_MS=15000;
const ACT_MANY_MAX=62;
const fail=(status,message)=>Object.assign(new Error(message),{status});
const lower=value=>String(value||'').trim().toLowerCase();
const clean=(value,max)=>String(value??'').replace(/[\u0000-\u001f\u007f]+/g,' ').trim().slice(0,max);
const validDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value||''));
const asState=row=>row&&{level:Number(row.level),status:row.status,signature:row.signature,corrected:Boolean(row.corrected),sentBack:row.sent_back||null,trail:row.trail||[],lockedAt:row.locked_at||null};

// deliverOtp({logins,message,otp,eventKey}) → {sentTo,channels,failures}: Telegram, WhatsApp when Telegram is not connected.
// salaryLocked({site,date}) → why the day cannot be unlocked, or '': a day of a month whose Final Attendance Roster is locked for
// salary stays locked until a Director unlocks that roster (owner, 28 Nov 2026; server/routes/final-roster.mjs).
// quietMinutes / maxWaitMinutes (owner, 29 Nov 2026: 20 days approved one by one came as 20 messages): the days of one site
// and level wait until no day has reached that level for quietMinutes, or the first of them has waited maxWaitMinutes,
// and then go in one message.
export function createAttendanceApproval({pool,sendButtons=null,sendText=null,deliverOtp=null,salaryLocked=null,now=()=>Date.now(),env=process.env,log=console.error,notifyDelayMs=NOTIFY_DELAY_MS,quietMinutes=10,maxWaitMinutes=30,dayOrderFrom=DAY_ORDER_FROM}){
 let schema=null;
 const ensure=()=>schema??=pool.query(ATTENDANCE_APPROVAL_SCHEMA).catch(error=>{schema=null;throw error;});
 const iso=()=>new Date(now()).toISOString();
 const until=()=>approvalUntil(env);

 async function approvers(db=pool){await ensure();return (await db.query('SELECT level,scope,login FROM mis_attendance_approvers ORDER BY level,scope,login')).rows.map(r=>({level:Number(r.level),scope:r.scope,login:r.login}));}
 async function loginNames(db=pool){
  const {rows}=await db.query("SELECT record_data FROM master_records WHERE master_name='Users & employees'").catch(()=>({rows:[]}));
  const names=new Map();for(const {record_data:u} of rows){const login=lower(u?.login);if(login)names.set(login,String(u.name||u.employeeName||u.login||'').trim()||login);}
  return names;
 }
 async function readBatches(db,{site=null,date=null,from=null,before=null}={}){
  const params=[APPROVAL_FROM,until()];let extra='';
  if(date){params.push(date);extra=` AND book_date=$${params.length}`;}
  if(from){params.push(from);extra+=` AND book_date>=$${params.length}::date`;}
  if(before){params.push(before);extra+=` AND book_date<$${params.length}::date`;}
  const {rows}=await db.query(`SELECT id,site,book_date::text AS report_date,shift,closed_at,closure_revision,lower(COALESCE(creator_login,created_by,amendment_by,'')) AS created_by
   FROM mis_vlb_batches WHERE deleted_at IS NULL AND archived_at IS NULL AND book_date BETWEEN $1::date AND $2::date${extra}`,params);
  const batches=rows.map(r=>({id:r.id,site:r.site,reportDate:r.report_date,shift:r.shift,closedAt:r.closed_at,closureRevision:Number(r.closure_revision||0),createdBy:r.created_by}));
  return site?batches.filter(b=>siteKey(b.site)===siteKey(site)):batches;
 }
 async function saveDay(db,day,state,at){
  await db.query(`INSERT INTO mis_attendance_days(site_key,book_date,site,level,status,signature,corrected,sent_back,trail,creators,locked_at,updated_at)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10::jsonb,$11,$12)
   ON CONFLICT(site_key,book_date) DO UPDATE SET site=EXCLUDED.site,level=EXCLUDED.level,status=EXCLUDED.status,signature=EXCLUDED.signature,corrected=EXCLUDED.corrected,
    sent_back=EXCLUDED.sent_back,trail=EXCLUDED.trail,creators=EXCLUDED.creators,locked_at=EXCLUDED.locked_at,updated_at=EXCLUDED.updated_at`,
   [day.siteKey,day.date,day.site,state.level,state.status,state.signature||'',Boolean(state.corrected),JSON.stringify(state.sentBack||null),JSON.stringify(state.trail||[]),JSON.stringify(day.creators||[]),state.lockedAt||null,at]);
 }
 async function savedDays(db){return new Map((await db.query('SELECT *,book_date::text AS date FROM mis_attendance_days WHERE book_date BETWEEN $1::date AND $2::date',[APPROVAL_FROM,until()])).rows.map(r=>[r.site_key+'|'+r.date,r]));}
 // The live "No work at site" marks of the window, of one site and date when asked.
 async function readNoWork(db,{site=null,date=null,from=null,before=null}={}){
  const params=[APPROVAL_FROM,until()];let extra='';
  if(site){params.push(siteKey(site));extra+=` AND site_key=$${params.length}`;}
  if(date){params.push(date);extra+=` AND book_date=$${params.length}::date`;}
  if(from){params.push(from);extra+=` AND book_date>=$${params.length}::date`;}
  if(before){params.push(before);extra+=` AND book_date<$${params.length}::date`;}
  const {rows}=await db.query(`SELECT id,site_key,book_date::text AS date,site,reason,marked_by,marked_name,marked_at FROM mis_attendance_no_work
   WHERE removed_at IS NULL AND book_date BETWEEN $1::date AND $2::date${extra}`,params);
  return rows.map(r=>({id:r.id,site:r.site,siteKey:r.site_key,date:r.date,reason:r.reason,markedBy:r.marked_by,markedName:r.marked_name,markedAt:r.marked_at}));
 }
 // Every day of the window: the batch days, and the dates Site HR marked "No work at site".
 async function allDays(db,{site=null,date=null,from=null,before=null}={}){
  return withNoWorkDays(groupDays(await readBatches(db,{site,date,from,before})),await readNoWork(db,{site,date,from,before}));
 }
 // Days in date order (owner, 17 Dec 2026): date → {level, open} of one site's days, for earlierWaiting. saved: Map
 // "siteKey|date" → the day's line. A day with a batch open stands at Site HR, whatever its line says.
 const levelsOf=(key,days,saved)=>{
  const out=new Map();
  for(const day of days)if(day.siteKey===key)out.set(day.date,{level:day.ready?Number(saved.get(key+'|'+day.date)?.level)||1:1,open:!day.ready});
  return out;
 };
 const ordered=date=>date>dayOrderFrom;
 // The earlier dates of the site that hold this date at this level and that its approver cannot clear in date order.
 const holdOf=(key,date,level,days,saved)=>ordered(date)?heldBy(earlierWaiting({date,level,levels:levelsOf(key,days,saved),from:dayOrderFrom}),level):[];

 // The raw site spellings of a day (batches, cards, Present entries) go into mis_attendance_locked_sites: the triggers
 // then refuse every change of that day. Called from Site HR's approval on (the freeze) and for the Directors' lock.
 // A "No work at site" date has no batch to name its spelling, so every spelling the site has ever had is frozen, and
 // its own name: no batch, card or Present entry can then be made for that date under any of them.
 async function freezeDay(db,day,date){
  const key=day.siteKey,raws=new Set(day.rawSites);
  for(const table of ['mis_log_books','mis_shift_attendance']){
   const {rows}=await db.query(`SELECT DISTINCT lower(btrim(site)) AS site FROM ${table} WHERE book_date=$1::date`,[date]).catch(()=>({rows:[]}));
   for(const r of rows)if(siteKey(r.site)===key)raws.add(r.site);
  }
  if(day.noWork){
   for(const one of knownSites())if(siteKey(one.site)===key)raws.add(one.site.trim().toLowerCase());
   raws.add(String(day.site||'').trim().toLowerCase());
   // The plain column, so the site index answers it (an expression would read every card: RLS on mis_log_books).
   for(const table of ['mis_vlb_batches','mis_log_books','mis_shift_attendance']){
    const {rows}=await db.query(`SELECT DISTINCT site FROM ${table}`).catch(()=>({rows:[]}));
    for(const r of rows){const raw=String(r.site??'').trim().toLowerCase();if(raw&&siteKey(raw)===key)raws.add(raw);}
   }
  }
  raws.delete('');
  for(const raw of raws)await db.query('INSERT INTO mis_attendance_locked_sites(site,book_date) VALUES($1,$2::date) ON CONFLICT DO NOTHING',[raw,date]);
 }

 // Every closed day of the window gets its line; a changed day drops back to Level 1 (shared rule).
 // A day already past Site HR when the freeze came in (29 Nov 2026), or frozen with no lock line, gets its lock line here.
 async function reconcile(){
  await ensure();
  const at=iso(),days=await allDays(pool),saved=await savedDays(pool);
  let changed=0;const states=new Map();
  for(const day of days){
   const row=saved.get(day.siteKey+'|'+day.date);
   const result=reconcileDay(asState(row),day,{at});
   if(result.changed&&result.state){await saveDay(pool,day,result.state,at);changed++;}
   if(result.state)states.set(day.siteKey+'|'+day.date,result.state);
  }
  const frozen=days.filter(day=>isFrozenLevel(states.get(day.siteKey+'|'+day.date)?.level));
  if(frozen.length){
   const marked=new Set((await pool.query('SELECT site,book_date::text AS date FROM mis_attendance_locked_sites WHERE book_date BETWEEN $1::date AND $2::date',[APPROVAL_FROM,until()])).rows
    .map(r=>siteKey(r.site)+'|'+r.date));
   for(const day of frozen)if(!marked.has(day.siteKey+'|'+day.date))await freezeDay(pool,day,day.date);
  }
  return {days:days.length,changed};
 }

 async function chatsOf(db,logins){
  if(!logins.length)return [];
  return (await db.query('SELECT login_name,chat_id FROM mis_telegram_links WHERE lower(login_name)=ANY($1::text[])',[logins])).rows.map(r=>({login:lower(r.login_name),chatId:String(r.chat_id)}));
 }
 // The day's cards and Present entries under every spelling of the site ("Sasti OB" is Sasti OC).
 // The spellings are found first from the plain site column, so only this site's cards are read and opened
 // (29 Nov 2026: reading every site's cards of the date made each approval wait seconds on a busy server).
 // A read that fails is said (`failed`), never counted as 0 cards (17 Dec 2026).
 async function daySummary(db,day){
  let failed=false;const unread=error=>{failed=true;log('Attendance approval card count failed:',error?.message);return {rows:[]};};
  const ours=row=>siteKey(row.site)===day.siteKey;
  const spellings=(await db.query('SELECT DISTINCT site FROM mis_log_books WHERE deleted_at IS NULL AND book_date=$1::date',[day.date]).catch(unread)).rows
   .map(r=>r.site).filter(site=>site!=null&&siteKey(site)===day.siteKey);
  const cards=spellings.length?(await db.query(`SELECT site,book_type,NULLIF(COALESCE(data->>'employeeRecordId',data->>'employeeId',data->>'caliberId',''),'') AS person
   FROM mis_log_books WHERE deleted_at IS NULL AND book_date=$1::date AND site=ANY($2::text[])`,[day.date,spellings]).catch(unread)).rows.filter(ours):[];
  const present=(await db.query('SELECT site,employee_id::text AS id,reason FROM mis_shift_attendance WHERE book_date=$1::date',[day.date]).catch(unread)).rows.filter(ours);
  if(failed)return {failed:true};
  const by=type=>cards.filter(c=>c.book_type===type).length;
  const withPerson=cards.filter(c=>c.person);
  const people=new Set([...withPerson.map(c=>c.person),...present.map(p=>p.id)]);
  return {cards:cards.length,vlb:by('vehicle'),elb:by('equipment'),lmv:by('lmv'),present:withPerson.length+present.length,people:people.size,
   training:present.filter(p=>p.reason===VTC_TRAINING_REASON).length,od:present.filter(p=>p.reason===OD_REASON).length};
 }

 // One summary message per approver, site and level with every day due, each day with its own Approve / Send back row
 // (owner, 28 Nov 2026: "make it summary"; it was one message per day from 27 Nov 2026). Each day is still sent once
 // per batch signature: its button id is a line of mis_attendance_messages, as before.
 async function notifyDue(){
  if(!sendButtons)return {sent:0};
  await ensure();
  const list=await approvers(),lines=await savedDays(pool),saved=[...lines.values()].filter(r=>r.status==='waiting'&&Number(r.level)<LOCKED_LEVEL);
  if(!saved.length||!list.length)return {sent:0};
  const already=new Set((await pool.query('SELECT site_key,book_date::text AS date,level,signature,login FROM mis_attendance_messages WHERE book_date BETWEEN $1::date AND $2::date',[APPROVAL_FROM,until()])).rows
   .map(r=>[r.site_key,r.date,r.level,r.signature,r.login].join('|')));
  const windowDays=await allDays(pool),batchesByDay=new Map(windowDays.map(d=>[d.siteKey+'|'+d.date,d]));
  // login → chat, read once for every login that is due somewhere.
  const due=new Map();
  for(const row of saved.sort((a,b)=>a.date.localeCompare(b.date))){
   const day=batchesByDay.get(row.site_key+'|'+row.date);if(!day||day.signature!==row.signature)continue;
   // Held by an earlier date this approver cannot clear (owner, 17 Dec 2026): sent once that date has moved on.
   if(holdOf(row.site_key,row.date,Number(row.level),windowDays,lines).length)continue;
   for(const login of approversFor(list,row.site,row.level)){
    if(already.has([row.site_key,row.date,row.level,row.signature,login].join('|')))continue;
    const key=[login,row.site_key,row.level].join('|');
    if(!due.has(key))due.set(key,{login,site:day.site,siteKey:row.site_key,level:Number(row.level),days:[]});
    due.get(key).days.push({row,day});
   }
  }
  // Wait while days are still arriving at this level (an approver approving one day after another).
  const reached=({row})=>Date.parse(row.updated_at)||0;
  for(const [key,group] of due){
   const times=group.days.map(reached),newest=Math.max(...times),oldest=Math.min(...times);
   if(now()-newest<quietMinutes*60000&&now()-oldest<maxWaitMinutes*60000)due.delete(key);
  }
  if(!due.size)return {sent:0};
  const chats=new Map();for(const chat of await chatsOf(pool,[...new Set([...due.values()].map(g=>g.login))]))(chats.get(chat.login)||chats.set(chat.login,[]).get(chat.login)).push(chat);
  const summaries=new Map();
  const summaryOf=async day=>{const key=day.siteKey+'|'+day.date;if(!summaries.has(key))summaries.set(key,await daySummary(pool,day));return summaries.get(key);};
  let sent=0;
  for(const group of due.values()){
   const mine=chats.get(group.login);if(!mine?.length)continue;
   const days=[];for(const {row,day} of group.days)days.push({date:day.date,batches:day.batches,summary:await summaryOf(day),trail:row.trail||[],corrected:row.corrected,noWork:day.noWork||null,row});
   const messages=approvalSummaryMessages({site:group.site,region:siteRegion(group.site),level:group.level,days});
   for(const chat of mine){
    for(const message of messages){
     if(sent>=SEND_PER_RUN)return {sent};
     const entries=[],messageGroup=randomBytes(8).toString('hex');
     for(const date of message.dates){
      const {row}=days.find(d=>d.date===date);
      const id=randomBytes(8).toString('hex');
      const claimed=(await pool.query('INSERT INTO mis_attendance_messages(id,site_key,book_date,level,signature,login,chat_id,group_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING RETURNING id',[id,row.site_key,row.date,row.level,row.signature,chat.login,chat.chatId,messageGroup])).rows[0];
      if(claimed)entries.push({date,id});
     }
     if(!entries.length)continue;
     // Another server claimed some of these days at the same moment: send only the days this run claimed.
     const text=entries.length===message.dates.length?message.text:approvalSummaryMessages({site:group.site,region:siteRegion(group.site),level:group.level,days:days.filter(d=>entries.some(e=>e.date===d.date))})[0].text;
     const drop=()=>pool.query('DELETE FROM mis_attendance_messages WHERE id=ANY($1::text[])',[entries.map(e=>e.id)]);
     try{
      const ok=await sendButtons(chat.chatId,text,summaryButtons(entries,{group:messageGroup,level:group.level}),{parse_mode:'HTML'});
      if(ok)sent++;else await drop();
     }catch(error){await drop().catch(()=>{});log('Attendance approval message failed:',error?.message);}
    }
   }
  }
  return {sent};
 }

 async function tell(logins,text){
  if(!sendText)return;
  for(const chat of await chatsOf(pool,[...new Set(logins.map(lower).filter(Boolean))])){try{await sendText(chat.chatId,text,{parse_mode:'HTML'});}catch{/* the next one is tried */}}
 }

 // Telegram goes out after the approval has answered (owner, 29 Nov 2026: Approve took 8.5 s on average, up to 30 s,
 // because each one waited for notifyDue and its Telegram sends). Approvals close together share one run, so
 // "Approve all" gives the next level one summary instead of a message per day. idle() waits for all of it (tests).
 const pending=new Set();
 const background=work=>{const job=Promise.resolve().then(work).catch(error=>log('Attendance approval send failed:',error?.message)).finally(()=>pending.delete(job));pending.add(job);return job;};
 let notifyTimer=null,notifyBy=0,notifyRun=null,notifyAgain=false;
 function runNotify(){
  if(notifyRun){notifyAgain=true;return notifyRun;}
  notifyRun=background(async()=>{try{do{notifyAgain=false;await notifyDue();}while(notifyAgain);}finally{notifyRun=null;}});
  return notifyRun;
 }
 function notifySoon(){
  if(!sendButtons)return;
  const at=Date.now();if(!notifyTimer)notifyBy=at+NOTIFY_LATEST_MS;
  clearTimeout(notifyTimer);
  notifyTimer=setTimeout(()=>{notifyTimer=null;void runNotify();},Math.max(0,Math.min(notifyDelayMs,notifyBy-at)));notifyTimer.unref?.();
 }
 async function idle(){
  for(;;){
   if(notifyTimer){clearTimeout(notifyTimer);notifyTimer=null;void runNotify();}
   if(!pending.size)return;
   await Promise.all([...pending]);
  }
 }

 // Approve, send back or take back one day. Checked again under the day's row lock.
 async function act({site,date,action,login,name,source,reason}){
  if(!validDate(date))throw fail(400,'Choose a date.');
  if(date<APPROVAL_FROM||date>until())throw fail(400,`Only days from ${displayDate(APPROVAL_FROM)} to ${displayDate(until())} go through attendance approval.`);
  if(!['approve','back','resume'].includes(action))throw fail(400,'Choose Approve or Send back.');
  await ensure();
  const who=lower(login),key=siteKey(site),at=iso();
  // A day whose batches were closed since the last run has no line yet: make it first.
  if(!(await pool.query('SELECT 1 FROM mis_attendance_days WHERE site_key=$1 AND book_date=$2::date',[key,date])).rows[0])await reconcile();
  const client=await pool.connect();let after=null,day=null,before=null;
  try{
   await client.query('BEGIN');
   const row=(await client.query('SELECT *,book_date::text AS date FROM mis_attendance_days WHERE site_key=$1 AND book_date=$2::date FOR UPDATE',[key,date])).rows[0];
   if(!row)throw fail(409,'This day is not waiting for approval: not every batch of it is closed.');
   before=asState(row);
   day=(await allDays(client,{site:row.site,date}))[0];
   if(!day||!day.ready)throw fail(409,'A batch of this day is open again. It comes back to Site HR once every batch is closed.');
   if(day.signature!==before.signature)throw fail(409,'The batches of this day changed. It starts again at Site HR; refresh.');
   const list=await approvers(client);
   const level=action==='resume'?1:before.level;
   if(!canApprove(list,who,row.site,level))throw fail(403,`Only ${levelLabel(level)} of ${row.site} can ${action==='back'?'send this day back':'approve this day'} now.`);
   // Days in date order (owner, 17 Dec 2026): every earlier date of the site must be past this level first.
   if(action==='approve'&&ordered(date)){
    const earlier=await allDays(client,{site:row.site,from:dayOrderFrom,before:date});
    const lines=(await client.query('SELECT book_date::text AS date,level FROM mis_attendance_days WHERE site_key=$1 AND book_date>=$2::date AND book_date<$3::date',[key,dayOrderFrom,date])).rows;
    const waiting=earlierWaiting({date,level:before.level,levels:levelsOf(key,earlier,new Map(lines.map(r=>[key+'|'+r.date,r]))),from:dayOrderFrom});
    if(waiting.length)throw fail(409,orderRefusal({site:row.site,date,waiting}));
   }
   after=action==='approve'?approveDay(before,{login:who,name,at,source}):action==='back'?sendBackDay(before,{login:who,name,at,source,reason}):resumeDay(before,{login:who,name,at,source});
   await saveDay(client,{...day,site:row.site},after,at);
   // Frozen from Site HR's approval on (owner, 29 Nov 2026); the Directors' approval adds any new spelling.
   if(isFrozenLevel(after.level))await freezeDay(client,day,date);
   await client.query('COMMIT');
  }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}
  finally{client.release();}
  if(after.level>=LOCKED_LEVEL){
   background(async()=>{const list=await approvers();await tell([...APPROVAL_LEVELS.flatMap(l=>approversFor(list,day.site,l.level)),...day.creators],lockedMessage({site:day.site,date}));});
  }else if(action==='back'){
   background(async()=>{const list=await approvers();await tell([...day.creators,...approversFor(list,day.site,1)],sentBackMessage({site:day.site,date,level:before.level,by:name||who,reason:after.sentBack.reason}));});
  }else notifySoon();
  return {site:day.site,date,level:after.level,status:after.status};
 }

 // "Approve all day(s) waiting for me" in one request (owner, 29 Nov 2026: the screen sent one request per day and
 // waited for each). Every day is still its own approval with its own checks; one day refused does not stop the others.
 async function actMany({site,dates,action,login,name,source}){
  if(action!=='approve')throw fail(400,'Only Approve can be done for several days at once.');
  const list=[...new Set((Array.isArray(dates)?dates:[]).map(String))].sort();
  if(!list.length)throw fail(400,'Choose the days.');
  if(list.length>ACT_MANY_MAX)throw fail(400,`At most ${ACT_MANY_MAX} days at once.`);
  const done=[],failed=[];
  for(const date of list){
   try{done.push(await act({site,date,action,login,name,source}));}
   catch(error){if(!error.status)throw error;failed.push({date,error:error.message});}
  }
  return {site:done[0]?.site||siteLabel(site),done,failed};
 }

 // "No work at site" (owner, 30 Nov 2026): Site HR of the site marks a date of the window that has ended and has no batch.
 // The mark is Site HR's approval: the date is frozen at once and waits at Office HR.
 async function markNoWork({site,date,reason,login,name,source='MIS'}){
  if(!validDate(date))throw fail(400,'Choose a date.');
  if(date<APPROVAL_FROM||date>until())throw fail(400,`Only days from ${displayDate(APPROVAL_FROM)} to ${displayDate(until())} go through attendance approval.`);
  if(date>=indiaDate(now()))throw fail(400,'A date is marked "No work at site" only after it has ended.');
  const key=siteKey(site),label=knownSites().find(one=>siteKey(one.site)===key)?.site;
  if(!label)throw fail(400,'Choose a site.');
  await ensure();
  const who=lower(login),at=iso();
  if(!canApprove(await approvers(),who,label,1))throw fail(403,`Only Site HR of ${label} marks a date as no work at the site.`);
  const salary=await salaryLocked?.({site:label,date});
  if(salary)throw fail(423,salary);
  const client=await pool.connect();let state=null;
  try{
   await client.query('BEGIN');
   const batches=await readBatches(client,{site:label,date});
   if(batches.length)throw fail(409,`${label} has ${batches.length} batch${batches.length===1?'':'es'} on ${displayDate(date)} (${batches.map(b=>b.shift).filter(Boolean).join(', ')}). That day goes through approval once its batches are closed.`);
   if((await readNoWork(client,{site:label,date})).length)throw fail(409,`${label} · ${displayDate(date)} is already marked no work at the site.`);
   const row=(await client.query('SELECT *,book_date::text AS date FROM mis_attendance_days WHERE site_key=$1 AND book_date=$2::date FOR UPDATE',[key,date])).rows[0];
   const id=randomBytes(8).toString('hex');
   state=markNoWorkDay(asState(row),{login:who,name:clean(name,80)||who,at,source,reason,signature:noWorkSignature(id)});
   const why=state.trail.at(-2).reason;
   await client.query('INSERT INTO mis_attendance_no_work(id,site_key,book_date,site,reason,marked_by,marked_name,marked_at) VALUES($1,$2,$3::date,$4,$5,$6,$7,$8)',[id,key,date,label,why,who,clean(name,80)||null,at]);
   await saveDay(client,{siteKey:key,date,site:label,creators:[]},state,at);
   await freezeDay(client,{siteKey:key,site:label,rawSites:[],noWork:true},date);
   await client.query('COMMIT');
  }catch(error){
   await client.query('ROLLBACK').catch(()=>{});
   if(error?.code==='23505')throw fail(409,`${siteLabel(site)} · ${displayDate(date)} is already marked no work at the site.`);
   throw error;
  }finally{client.release();}
  notifySoon();
  return {site:label,date,level:state.level,status:state.status};
 }

 // "Send sample to my Telegram" (owner, 27 Nov 2026): the approval message as an approver gets it, and the RHR
 // unlock OTP message, to the login's own chat only. Marked SAMPLE; its buttons change nothing.
 const lastSample=new Map();
 async function sendSample({login}){
  const who=lower(login);
  if(!sendButtons)throw fail(503,'The Pulse-II Telegram bot is not set up on this server.');
  const at=now();if(at-(lastSample.get(who)||0)<30000)throw fail(429,'A sample was sent less than 30 seconds ago. Look in Telegram.');
  await ensure();
  const chats=await chatsOf(pool,[who]);
  if(!chats.length)throw fail(409,'Your login has not connected Telegram. Connect it on the Telegram Integration page first.');
  // The real closed days of the first site that has one (at most 3), so the figures are true; else an example day.
  const ready=groupDays(await readBatches(pool)).filter(d=>d.ready).sort((a,b)=>a.date.localeCompare(b.date));
  const picked=ready.length?ready.filter(d=>d.siteKey===ready[0].siteKey).slice(0,3):[];
  const site=picked[0]?.site||'Sasti OC',date=picked[0]?.date||'2026-11-18';
  const days=picked.length?await Promise.all(picked.map(async d=>({date:d.date,batches:d.batches,summary:await daySummary(pool,d),trail:[]})))
   :[{date,batches:[{shift:'Shift I'},{shift:'Shift II'},{shift:'Shift III'}],summary:{present:239,people:211,training:2,vlb:93,elb:35,lmv:17,cards:145},trail:[]}];
  const head='🧪 <b>SAMPLE</b> · this is how an approval reaches you. Tapping its buttons changes nothing.\n\n';
  const text=head+approvalSummaryMessages({site,region:siteRegion(site),level:1,days})[0].text;
  const buttons=summaryButtons(days.map(d=>({date:d.date,id:'sample'})),{group:'sample'}).map(row=>row.map(b=>({...b,callback_data:b.callback_data.startsWith('atg:')?'atts:g':b.callback_data.endsWith(':a')?'atts:a':'atts:b'})));
  const otpText='🧪 SAMPLE · this is how a Director gets the reopen OTP. Not a real OTP.\n\n'+unlockOtpMessage({site,region:siteRegion(site),date,requestedBy:'An MIS user',reason:'Shift III card of DT-112 has the wrong driver',otp:'123456',minutes:OTP_TTL_MINUTES});
  let sent=0;
  for(const chat of chats){
   try{
    if(await sendButtons(chat.chatId,text,buttons,{parse_mode:'HTML'}))sent++;
    if(sendText)await sendText(chat.chatId,otpText);
   }catch(error){log('Attendance approval sample failed:',error?.message);}
  }
  if(!sent)throw fail(503,'Telegram did not take the sample. Check the bot on the Telegram Integration page.');
  lastSample.set(who,at);
  return {sent,site,date,realDay:picked.length>0};
 }

 // keyboard: the message's buttons as Telegram shows them now. The answer's `buttons` is the keyboard after the tap
 // (only that day's ✅ / ↩ go, "Approve all" counts what is left); without a keyboard the old row rule applies.
 async function handleTelegramCallback({data,logins,chatId,keyboard=null}){
  const parsedAll=parseCallback(data);
  if(parsedAll?.group)return approveAllCallback({...parsedAll,logins,keyboard});
  const after=(id,answer)=>({...answer,done:true,keepOtherButtons:true,...(keyboard?{buttons:nextKeyboard(keyboard,{without:id})}:{})});
  if(/^atts:[abg]$/.test(String(data||'')))return {answer:String(data).endsWith('a')?'Sample only: nothing was approved. A real message has the same buttons.':String(data).endsWith('g')?'Sample only: nothing was approved. On a real message "Approve all" asks once more, then approves every date on it.':'Sample only: nothing was sent back. On a real day the bot asks for the reason next.'};
  const parsed=parsedAll;if(!parsed)return null;
  await ensure();
  const message=(await pool.query('SELECT *,book_date::text AS date FROM mis_attendance_messages WHERE id=$1',[parsed.id])).rows[0];
  // A summary message holds several days: an answer names its day, and only that day's buttons are taken away.
  if(!message)return after(parsed.id,{answer:'This button is no longer active.'});
  const mine=(logins||[]).map(lower);
  if(!mine.includes(lower(message.login)))return {answer:'This approval was sent to another login.'};
  const tag=`${displayDate(message.date).slice(0,5)}: `;
  const row=(await pool.query('SELECT level,status,signature FROM mis_attendance_days WHERE site_key=$1 AND book_date=$2::date',[message.site_key,message.date])).rows[0];
  if(!row||Number(row.level)!==Number(message.level)||row.signature!==message.signature||row.status!=='waiting'){
   return after(parsed.id,{answer:tag+(Number(row?.level)>=LOCKED_LEVEL?'This day is already locked.':'This day has moved on. See Masters › Attendance Approval (Trip Cards).')});
  }
  const names=await loginNames();
  // A Send back button of a message sent before the freeze (Office HR, RHR, Directors): the day is frozen now.
  if(parsed.action==='back'&&isFrozenLevel(message.level))return {answer:tag+'Frozen since Site HR approved it: it cannot be sent back. '+FROZEN_HELP};
  if(parsed.action==='back'){
   await pool.query(`INSERT INTO mis_attendance_reason_waits(chat_id,message_id,login,expires_at) VALUES($1,$2,$3,$4)
    ON CONFLICT(chat_id) DO UPDATE SET message_id=EXCLUDED.message_id,login=EXCLUDED.login,expires_at=EXCLUDED.expires_at`,[String(chatId||message.chat_id),message.id,lower(message.login),new Date(now()+REASON_WAIT_MINUTES*60000).toISOString()]);
   if(sendText)await sendText(String(chatId||message.chat_id),`Write why ${siteLabel(message.site_key)} · ${displayDate(message.date)} is sent back, as your next message (within ${REASON_WAIT_MINUTES} minutes).`,{reply_markup:{force_reply:true}}).catch(()=>{});
   return {answer:tag+'Write the reason as your next message.'};
  }
  try{
   const result=await act({site:message.site_key,date:message.date,action:'approve',login:message.login,name:names.get(lower(message.login)),source:'Telegram'});
   return after(parsed.id,{answer:'✅ '+tag+(result.level>=LOCKED_LEVEL?'Approved. The day is locked.':`Approved. Sent to ${levelLabel(result.level)}.`)});
  }catch(error){if(error.status)return after(parsed.id,{answer:tag+error.message});throw error;}
 }

 // "Approve all N days" (owner, 29 Nov 2026): the first tap only turns the row into "Yes, approve all N" / "Cancel";
 // Yes approves every day of that message still waiting for this login at its level, one by one as single taps do.
 async function approveAllCallback({group,action,logins,keyboard}){
  if(action==='all')return {answer:'Tap "Yes, approve all" to approve every date on this message.',buttons:nextKeyboard(keyboard,{mode:'confirm'})};
  if(action==='all-cancelled')return {answer:'Nothing was approved.',buttons:nextKeyboard(keyboard,{mode:'cancel'})};
  await ensure();
  const mine=(logins||[]).map(lower);
  const rows=(await pool.query('SELECT *,book_date::text AS date FROM mis_attendance_messages WHERE group_id=$1 ORDER BY book_date',[group])).rows;
  if(!rows.length)return {answer:'This button is no longer active.',done:true,buttons:[]};
  if(!rows.some(r=>mine.includes(lower(r.login))))return {answer:'This approval was sent to another login.'};
  // Only the dates still on the message: a date tapped on its own is already gone from it.
  const shown=keyboard?new Set(keyboard.flat().map(b=>/^att:([0-9a-f]{16}):a$/.exec(b?.callback_data||'')?.[1]).filter(Boolean)):null;
  const names=await loginNames();
  const approved=[],moved=[],refused=[];let lastLevel=null;
  for(const message of rows){
   if(!mine.includes(lower(message.login))||(shown&&!shown.has(message.id)))continue;
   const day=displayDate(message.date).slice(0,5);
   const row=(await pool.query('SELECT level,status,signature FROM mis_attendance_days WHERE site_key=$1 AND book_date=$2::date',[message.site_key,message.date])).rows[0];
   if(!row||Number(row.level)!==Number(message.level)||row.signature!==message.signature||row.status!=='waiting'){moved.push(day);continue;}
   try{
    const result=await act({site:message.site_key,date:message.date,action:'approve',login:message.login,name:names.get(lower(message.login)),source:'Telegram (Approve all)'});
    approved.push(day);lastLevel=result.level;
   }catch(error){if(!error.status)throw error;refused.push(`${day} (${error.message})`);}
  }
  const parts=[];
  if(approved.length)parts.push(`✅ Approved ${approved.length} day${approved.length===1?'':'s'}: ${approved.join(', ')}. ${lastLevel>=LOCKED_LEVEL?'Locked.':`Sent to ${levelLabel(lastLevel)}.`}`);
  if(moved.length)parts.push(`Already moved on: ${moved.join(', ')}.`);
  if(refused.length)parts.push(`Not approved: ${refused.join('; ')}`);
  return {answer:parts.join('\n')||'Nothing was left to approve.',done:true,buttons:[]};
 }

 // The next text in a chat after Send back is the reason. null = not ours.
 async function handleTelegramText({chatId,text,logins}){
  await ensure();
  const wait=(await pool.query('DELETE FROM mis_attendance_reason_waits WHERE chat_id=$1 RETURNING *',[String(chatId)])).rows[0];
  if(!wait)return null;
  if(new Date(wait.expires_at).getTime()<now())return {reply:'The time to write the reason has passed. Tap Send back again.'};
  if(!(logins||[]).map(lower).includes(lower(wait.login)))return {reply:'This chat is not linked to the login the approval was sent to.'};
  const message=(await pool.query('SELECT *,book_date::text AS date FROM mis_attendance_messages WHERE id=$1',[wait.message_id])).rows[0];
  if(!message)return {reply:'This approval is no longer active.'};
  const names=await loginNames();
  try{
   await act({site:message.site_key,date:message.date,action:'back',login:wait.login,name:names.get(lower(wait.login)),source:'Telegram',reason:text});
   return {reply:`↩ ${siteLabel(message.site_key)} · ${displayDate(message.date)} sent back. The batch creators and Site HR are told.`};
  }catch(error){if(error.status)return {reply:error.message};throw error;}
 }

 // The days for the screen: the sites the login approves (any level) or, for an administrator, every site.
 async function overview({login,admin}){
  await ensure();
  const who=lower(login),list=await approvers(),saved=await savedDays(pool),days=await allDays(pool);
  const visible=day=>admin||APPROVAL_LEVELS.some(l=>canApprove(list,who,day.site,l.level));
  // The dates with no batch and no mark, up to yesterday (India), of the sites the login sees; Site HR may mark them.
  const lastDay=[until(),indiaDate(now()-86400000)].sort()[0];
  const noBatch=noBatchDates({days,sites:knownSites().map(one=>one.site).filter(one=>visible({site:one})),from:APPROVAL_FROM,to:lastDay})
   .map(one=>({...one,mayMark:canApprove(list,who,one.site,1)}));
  return {from:APPROVAL_FROM,until:until(),levels:APPROVAL_LEVELS,noBatch,
   days:days.filter(visible).map(day=>{
    const state=asState(saved.get(day.siteKey+'|'+day.date));
    const level=state?.level||1,status=state?.status||(day.ready?'waiting':'not_ready');
    // The earlier dates that hold this one (owner, 17 Dec 2026: days in date order).
    const held=status==='waiting'&&level<LOCKED_LEVEL?holdOf(day.siteKey,day.date,level,days,saved).map(one=>({date:one.date,level:one.level,noBatch:one.noBatch,open:one.open})):[];
    return {site:day.site,siteKey:day.siteKey,region:siteRegion(day.site),date:day.date,batches:day.batches.length,open:day.open,shifts:day.batches.map(b=>b.shift),noWork:day.noWork||null,
     level,status,held,corrected:Boolean(state?.corrected),sentBack:state?.sentBack||null,trail:state?.trail||[],lockedAt:state?.lockedAt||null,
     mine:status==='waiting'&&level<LOCKED_LEVEL&&canApprove(list,who,day.site,level)||['sent_back','unlocked'].includes(status)&&canApprove(list,who,day.site,1),
     approvers:Object.fromEntries(APPROVAL_LEVELS.map(l=>[l.level,approversFor(list,day.site,l.level)]))};
   })};
 }
 // Who made, closed, reopened or deleted the day's batches, from the batches' own history; [] when it cannot be read.
 async function batchEvents(db,day,date){
  try{
   const {rows}=await db.query(`SELECT a.batch_id::text AS batch_id,a.actor,a.action,a.occurred_at,b.site,b.shift FROM mis_vlb_batches b JOIN mis_vlb_batch_audit a ON a.batch_id=b.id
    WHERE b.book_date=$1::date AND a.action=ANY($2::text[]) ORDER BY a.occurred_at,a.id`,[date,BATCH_HISTORY_ACTIONS]);
   const ours=rows.filter(r=>siteKey(r.site)===day.siteKey);
   if(!ours.length)return [];
   const names=await loginNames();
   return ours.map(r=>({batchId:r.batch_id,shift:r.shift,action:r.action,by:lower(r.actor),name:names.get(lower(r.actor))||lower(r.actor),at:new Date(r.occurred_at).toISOString()}));
  }catch(error){log('Attendance approval batch history failed:',error?.message);return [];}
 }
 async function dayDetail({site,date}){
  if(!validDate(date))throw fail(400,'Choose a date.');
  await ensure();
  const day=(await allDays(pool,{site,date}))[0];
  if(!day)throw fail(404,'No batch of this site on this date.');
  const saved=(await pool.query('SELECT trail FROM mis_attendance_days WHERE site_key=$1 AND book_date=$2::date',[day.siteKey,date])).rows[0];
  const history=dayHistory(saved?.trail||[],day.noWork?[]:await batchEvents(pool,day,date),{ready:day.ready});
  return {site:day.site,date,history,batches:day.batches.map(b=>({id:b.id,shift:b.shift,closed:Boolean(b.closedAt),createdBy:b.createdBy})),noWork:day.noWork||null,summary:await daySummary(pool,day)};
 }
 async function saveApprovers({list,login}){
  if(!Array.isArray(list)||list.length>500)throw fail(400,'Send the approver list.');
  const names=await loginNames(),rows=[];
  for(const item of list){
   const level=Number(item?.level),scope=normalScope(item?.scope),who=lower(item?.login);
   if(!levelInfo(level))throw fail(400,'Choose a level from 1 to 4.');
   if(!scope)throw fail(400,`"${clean(item?.scope,40)}" is not a site, a region or All sites.`);
   if(!/^[a-z0-9._@-]{2,80}$/.test(who))throw fail(400,`"${clean(item?.login,80)}" is not a login.`);
   if(names.size&&!names.has(who))throw fail(400,`No MIS login "${who}" in Login Details.`);
   rows.push([level,scope,who]);
  }
  await ensure();
  const client=await pool.connect();
  try{
   await client.query('BEGIN');
   await client.query('DELETE FROM mis_attendance_approvers');
   for(const [level,scope,who] of rows)await client.query('INSERT INTO mis_attendance_approvers(level,scope,login,added_by) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[level,scope,who,lower(login)]);
   await client.query('COMMIT');
  }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}
  finally{client.release();}
  void notifyDue().catch(error=>log('Attendance approval send failed:',error?.message));
  return approvers();
 }

 let timer=null,running=false;
 async function tick(){
  if(running)return;running=true;
  const client=await pool.connect().catch(()=>null);
  try{
   if(!client)return;
   // One server at a time (both Pulse-II slots run this timer).
   const got=(await client.query('SELECT pg_try_advisory_lock(709224127) AS ok')).rows[0]?.ok;
   if(!got)return;
   try{await reconcile();await notifyDue();}
   finally{await client.query('SELECT pg_advisory_unlock(709224127)').catch(()=>{});}
  }catch(error){log('Attendance approval run failed:',error?.message);}
  finally{client?.release();running=false;}
 }
 // ---- Reopen with a Director's OTP (owner, 27 Nov 2026 with RHR's OTP for a locked day; 29 Nov 2026: a Director's,
 // for every frozen day) ----
 const publicUnlock=row=>row&&{id:row.id,status:row.status,sentTo:row.sent_to||[],channels:row.channels||[],expiresAt:row.expires_at,requestedAt:row.requested_at,requestedBy:row.requested_name||row.requested_by,reason:row.reason};
 // Whether a site's day is frozen (`locked`, kept for the reopen window), and the OTP request waiting for it.
 // `final` = the Directors approved it. `rhr` carries the Directors too, for a screen file of a release before 29 Nov 2026.
 async function lockStatus({site,date}){
  if(!validDate(date))throw fail(400,'Choose a date.');
  await ensure();
  const key=siteKey(site);
  const row=(await pool.query('SELECT level,status,trail FROM mis_attendance_days WHERE site_key=$1 AND book_date=$2::date',[key,date])).rows[0];
  const locked=isFrozenLevel(row?.level);
  const live=locked?(await pool.query("SELECT * FROM mis_attendance_unlock_otps WHERE site_key=$1 AND book_date=$2::date AND status='sent' AND expires_at>$3 ORDER BY requested_at DESC LIMIT 1",[key,date,iso()])).rows[0]:null;
  const directors=approversFor(await approvers(),site,4);
  return {site:siteLabel(site),date,locked,final:Number(row?.level)>=LOCKED_LEVEL,status:row?.status||null,level:row?Number(row.level):null,
   levelLabel:row?levelLabel(row.level):'',directors,rhr:directors,request:publicUnlock(live)};
 }
 // A user who needs to reopen a batch of a frozen day asks; the Directors of the site (Level 4) get the OTP.
 async function requestUnlock({site,date,dates,reason,login,name}){
  const selected=[...new Set((Array.isArray(dates)&&dates.length?dates:[date]).map(String))].sort();
  if(!selected.length||selected.length>ACT_MANY_MAX||selected.some(day=>!validDate(day)))throw fail(400,'Choose valid attendance dates for one site.');
  const why=clean(reason,500);
  if(why.length<UNLOCK_REASON_MIN)throw fail(400,'Write why this day has to be reopened (at least '+UNLOCK_REASON_MIN+' letters).');
  if(!deliverOtp)throw fail(503,'OTP delivery is not set up on this server.');
  await ensure();
  const key=siteKey(site),label=siteLabel(site);
  const rows=(await pool.query('SELECT book_date::text AS date,level FROM mis_attendance_days WHERE site_key=$1 AND book_date=ANY($2::date[])',[key,selected])).rows,byDate=new Map(rows.map(row=>[row.date,row]));
  const open=selected.find(day=>!isFrozenLevel(byDate.get(day)?.level));
  if(open)throw fail(409,`${displayDate(open)} is not frozen: Site HR has not approved it yet. Reopen its batch as usual.`);
  for(const day of selected){const salary=await salaryLocked?.({site:label,date:day});if(salary)throw fail(423,salary);}
  const directors=approversFor(await approvers(),label,4);
  if(!directors.length)throw fail(409,'No Director is set for '+label+' on Masters › Attendance Approval (Trip Cards), so the OTP cannot be sent.');
  const live=(await pool.query("SELECT * FROM mis_attendance_unlock_otps WHERE site_key=$1 AND status='sent' AND (book_date=ANY($2::date[]) OR dates ?| $2::text[]) ORDER BY requested_at DESC LIMIT 1",[key,selected])).rows[0];
  if(live&&resendTooSoon(live.requested_at,{now:now()}))throw fail(429,'An OTP was sent to the Directors less than a minute ago. Wait before asking again.');
  const id=randomUUID(),otp=generateOtp(),requestedName=clean(name,80)||lower(login);
  const message=unlockOtpMessage({site:label,region:siteRegion(label),dates:selected,requestedBy:requestedName,reason:why,otp,minutes:OTP_TTL_MINUTES});
  const delivery=await deliverOtp({logins:directors,message,otp,eventKey:'attendance-unlock-otp:'+id});
  if(!delivery?.sentTo?.length)throw fail(409,('No Director of '+label+' has Telegram or a mobile registered. '+(delivery?.failures||[]).join(' ')).trim());
  if(live)await pool.query("UPDATE mis_attendance_unlock_otps SET status='cancelled' WHERE id=$1 AND status='sent'",[live.id]);
  const saved=(await pool.query(`INSERT INTO mis_attendance_unlock_otps(id,site_key,book_date,site,reason,requested_by,requested_name,sent_to,channels,otp_hash,expires_at,requested_at,dates)
   VALUES($1,$2,$3::date,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb) RETURNING *`,[id,key,selected[0],label,why,lower(login),requestedName,delivery.sentTo,delivery.channels||[],hashOtp(id,otp),otpExpiresAt(now()),iso(),JSON.stringify(selected)])).rows[0];
  return publicUnlock(saved);
 }
 // The OTP entered by the person who asked (or by a Director). Right: the day is reopened; wrong: counted, five at most.
 async function verifyUnlock({id,otp,login,name}){
  if(!/^[0-9a-f-]{36}$/i.test(String(id||'')))throw fail(400,'Invalid OTP reference.');
  await ensure();
  const who=lower(login),at=iso();
  const client=await pool.connect();let result=null;
  try{
   await client.query('BEGIN');
   const row=(await client.query('SELECT *,book_date::text AS date FROM mis_attendance_unlock_otps WHERE id=$1 FOR UPDATE',[id])).rows[0];
   if(row&&who!==row.requested_by&&!(row.sent_to||[]).includes(who))throw fail(403,'Only the person who asked, or a Director it was sent to, can enter this OTP.');
   const check=checkOtpAttempt(row,otp,{now:now()});
   if(!check.ok){
    if(row&&check.status!=='missing'&&(check.status!==row.status||(check.attempts??row.attempts)!==row.attempts))await client.query('UPDATE mis_attendance_unlock_otps SET status=$2,attempts=$3 WHERE id=$1',[row.id,check.status,check.attempts??row.attempts]);
    await client.query('COMMIT');
    throw fail(400,check.message);
   }
   const dates=Array.isArray(row.dates)&&row.dates.length?row.dates:[row.date];
   const days=(await client.query('SELECT *,book_date::text AS date FROM mis_attendance_days WHERE site_key=$1 AND book_date=ANY($2::date[]) FOR UPDATE',[row.site_key,dates])).rows;
   if(days.length!==dates.length||days.some(day=>!isFrozenLevel(day.level))){await client.query("UPDATE mis_attendance_unlock_otps SET status='cancelled' WHERE id=$1",[row.id]);await client.query('COMMIT');throw fail(409,'One of the selected days is not frozen any more.');}
   // The month was locked for salary after the OTP was asked: the day stays locked.
   for(const day of days){const salary=await salaryLocked?.({site:day.site,date:day.date});if(salary){await client.query("UPDATE mis_attendance_unlock_otps SET status='cancelled' WHERE id=$1",[row.id]);await client.query('COMMIT');throw fail(423,salary);}}
   const unlocked=[];
   for(const day of days){
    const state=unlockDay(asState(day),{login:row.requested_by,name:row.requested_name,at,reason:row.reason,approvedBy:row.sent_to,otpId:row.id});
    await saveDay(client,{siteKey:row.site_key,date:day.date,site:day.site,creators:day.creators||[]},state,at);
    const raws=(await client.query('SELECT site FROM mis_attendance_locked_sites WHERE book_date=$1::date',[day.date])).rows.map(r=>r.site).filter(raw=>siteKey(raw)===row.site_key);
    if(raws.length)await client.query('DELETE FROM mis_attendance_locked_sites WHERE book_date=$1::date AND site=ANY($2::text[])',[day.date,raws]);
    const noWork=(await client.query("UPDATE mis_attendance_no_work SET removed_at=$3,removed_by=$4,removed_reason=$5 WHERE site_key=$1 AND book_date=$2::date AND removed_at IS NULL RETURNING id",[row.site_key,day.date,at,'Director OTP for '+row.requested_by,row.reason])).rows.length>0;
    unlocked.push({day,noWork});
   }
   await client.query("UPDATE mis_attendance_unlock_otps SET status='used',used_at=$2,used_by=$3,attempts=$4 WHERE id=$1",[row.id,at,who,check.attempts]);
   // A "No work at site" date reopened: the mark goes, so its batches may be created (or Site HR marks it again).
   await client.query('COMMIT');
   result={row,unlocked};
  }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}
  finally{client.release();}
  const {row,unlocked}=result,list=await approvers();
  for(const {day,noWork} of unlocked)await tell([row.requested_by,...row.sent_to,...approversFor(list,day.site,1),...(day.creators||[])],unlockedMessage({site:day.site,date:day.date,by:row.requested_name||row.requested_by,reason:row.reason,directors:(row.sent_to||[]).join(', '),noWork}));
  return {site:unlocked[0].day.site,date:unlocked[0].day.date,dates:unlocked.map(one=>one.day.date),unlocked:true,status:'unlocked'};
 }
 return {myRoles:async({login})=>approverRoles(await approvers(),login),ensure,reconcile,notifyDue,idle,act,actMany,markNoWork,sendSample,lockStatus,requestUnlock,verifyUnlock,handleTelegramCallback,handleTelegramText,overview,dayDetail,approvers,saveApprovers,loginNames,
  start({everyMs=120000,firstMs=45000}={}){if(timer)return;setTimeout(()=>void tick(),firstMs).unref?.();timer=setInterval(()=>void tick(),everyMs);timer.unref?.();},
  stop(){clearInterval(timer);timer=null;}};
}

export function registerAttendanceApproval(app,{approval,requireSession,isAdministrator,siteAllowed=null}){
 const wrap=handler=>async(req,res,next)=>{
  try{await handler(req,res);}
  catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error);}
 };
 const who=req=>({login:lower(req.session?.login),name:req.session?.name||req.session?.login||''});
 const admin=req=>Boolean(isAdministrator?.(req.session));
 app.get('/api/attendance-approval',requireSession,wrap(async(req,res)=>{res.set('Cache-Control','no-store').json({...await approval.overview({...who(req),admin:admin(req)}),admin:admin(req)});}));
 app.get('/api/attendance-approval/day',requireSession,wrap(async(req,res)=>{
  const {days}=await approval.overview({...who(req),admin:admin(req)});
  if(!days.some(d=>d.siteKey===siteKey(req.query.site)&&d.date===req.query.date))throw fail(404,'This day is not one of yours.');
  res.set('Cache-Control','no-store').json(await approval.dayDetail({site:req.query.site,date:req.query.date}));
 }));
 app.post('/api/attendance-approval/act',requireSession,wrap(async(req,res)=>{
  const {site,date,dates,action,reason}=req.body||{};
  // {site,dates:[...],action:'approve'}: "Approve all day(s) waiting for me" in one request.
  if(Array.isArray(dates)){
   const result=await approval.actMany({site,dates,action,...who(req),source:'MIS'});
   req.audit={eventType:'Approval',module:'Attendance approval',action:'Approve attendance days',targetType:'Site day',targetReference:`${result.site} ${result.done.length} day(s)`,
    details:{approved:result.done.map(d=>({date:d.date,level:d.level,status:d.status})),refused:result.failed.length?result.failed:undefined}};
   return res.json(result);
  }
  const result=await approval.act({site,date,action,reason,...who(req),source:'MIS'});
  req.audit={eventType:'Approval',module:'Attendance approval',action:action==='approve'?(result.level>=LOCKED_LEVEL?'Approve and lock attendance day':'Approve attendance day'):action==='back'?'Send attendance day back':'Take attendance day back',
   targetType:'Site day',targetReference:`${result.site} ${date}`,details:{level:result.level,status:result.status,reason:clean(reason,500)||undefined}};
  res.json(result);
 }));
 // "No work at site" for a date with no batch (owner, 30 Nov 2026): Site HR of the site only (checked inside).
 app.post('/api/attendance-approval/no-work',requireSession,wrap(async(req,res)=>{
  const {site,date,reason}=req.body||{};
  const result=await approval.markNoWork({site,date,reason,...who(req),source:'MIS'});
  req.audit={eventType:'Approval',module:'Attendance approval',action:'Mark no work at site',targetType:'Site day',targetReference:`${result.site} ${date}`,details:{level:result.level,reason:clean(reason,500)}};
  res.status(201).json(result);
 }));
 // Reopen with a Director's OTP: any login that may reopen batches of the site (siteAllowed), an approver of the site or an administrator.
 const mayAsk=async(req,site)=>admin(req)||Boolean(await siteAllowed?.(req.session,site))||(await approval.approvers()).some(a=>lower(a.login)===who(req).login&&scopeCovers(a.scope,site));
 app.post('/api/attendance-approval/sample',requireSession,wrap(async(req,res)=>{
  const result=await approval.sendSample(who(req));
  req.audit={eventType:'Integration',module:'Attendance approval',action:'Send sample approval to own Telegram',targetType:'Telegram',targetReference:'attendance-approval-sample',details:result};
  res.json(result);
 }));
 app.get('/api/attendance-approval/lock',requireSession,wrap(async(req,res)=>{res.set('Cache-Control','no-store').json(await approval.lockStatus({site:req.query.site,date:req.query.date}));}));
 app.post('/api/attendance-approval/unlock',requireSession,wrap(async(req,res)=>{
  const {site,date,dates,reason}=req.body||{};
  if(!await mayAsk(req,site))throw fail(403,'This site is not assigned to your login.');
  const request=await approval.requestUnlock({site,date,dates,reason,...who(req)});
  req.audit={eventType:'Approval',module:'Attendance approval',action:'Ask a Director for the reopen OTP',targetType:'Site day',targetReference:siteLabel(site)+' '+(Array.isArray(dates)?dates.join(', '):date),details:{reason:clean(reason,500),sentTo:request.sentTo,channels:request.channels}};
  res.status(201).json({request});
 }));
 app.post('/api/attendance-approval/unlock/verify',requireSession,wrap(async(req,res)=>{
  const result=await approval.verifyUnlock({id:req.body?.id,otp:req.body?.otp,...who(req)});
  req.audit={eventType:'Approval',module:'Attendance approval',action:'Reopen attendance day with Director OTP',targetType:'Site day',targetReference:result.site+' '+result.dates.join(', '),details:{dates:result.dates}};
  res.json(result);
 }));
 // The levels and sites the signed-in login approves (the "connect your Telegram" pop-up asks this once per sign-in).
 app.get('/api/attendance-approval/mine',requireSession,wrap(async(req,res)=>{
  req.audit=false;
  res.set('Cache-Control','no-store').json({roles:await approval.myRoles(who(req))});
 }));
 app.get('/api/attendance-approval/approvers',requireSession,wrap(async(req,res)=>{
  const names=await approval.loginNames();
  res.set('Cache-Control','no-store').json({approvers:await approval.approvers(),admin:admin(req),logins:[...names].map(([login,name])=>({login,name})).sort((a,b)=>a.login.localeCompare(b.login))});
 }));
 app.put('/api/attendance-approval/approvers',requireSession,wrap(async(req,res)=>{
  if(!admin(req))throw fail(403,'Only an administrator can change the attendance approvers.');
  const list=await approval.saveApprovers({list:req.body?.approvers,login:who(req).login});
  req.audit={eventType:'Master data',module:'Attendance approval',action:'Change attendance approvers',targetType:'Approver list',targetReference:'Attendance approval',details:{count:list.length}};
  res.json({approvers:list});
 }));
}
export {ALL_SITES,scopeCovers};
