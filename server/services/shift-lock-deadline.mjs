import {canonicalSiteName} from '../../shared/site-location.mjs';
import {OPERATIONAL_START} from '../../shared/operational-start.mjs';
import {SHIFT_LABELS} from '../../shared/batch-status-report.mjs';
import {bookShiftCode} from '../../shared/trip-card-rules.mjs';
import {siteChannelKey} from '../../shared/shift-report-summary.mjs';
import {LOCK_DEADLINE_HOURS,LOCK_DEADLINE_KEY,LOCK_DEADLINE_EVENT,LOCK_DEADLINE_FROM,LOCK_DEADLINE_LOOKBACK_DAYS,missedLockDeadlines,misHeadsOf,lockDeadlineMessage,lockDeadlineScorecard} from '../../shared/shift-lock-deadline.mjs';
import {automationOn} from './automation-switches.mjs';
import {automationChannelFor} from './automation-channels.mjs';
import {ownerTelegramLogins} from './release-otp-delivery.mjs';
import {readShiftReportPeople,resolvePerson,userIndex} from './shift-report-summary.mjs';

// The 10-hour lock deadline, Automation Centre line A39 (shared/shift-lock-deadline.mjs holds the rule and the owner's
// words). Once a minute: the shifts whose deadline has passed without a locking in time are found; each gets one row in
// mis_shift_lock_marks (site, date and shift, so one mark and one message per shift whatever happens after) and one
// Telegram message to the site's channel, to the site's MIS Head and to the owner. A mark is never removed: the owner
// may cancel it with a reason, and the cancellation stays on the row. When the shift is locked at last, the time is
// written on its mark. With A39 switched OFF nothing is marked or sent, and what was missed then is not marked later
// than the look-back of three days.
export const LOCK_DEADLINE_SCHEMA=`
 CREATE TABLE IF NOT EXISTS mis_shift_lock_marks(site_key TEXT NOT NULL,book_date DATE NOT NULL,shift TEXT NOT NULL,site TEXT NOT NULL,deadline_at TIMESTAMPTZ NOT NULL,
  mis_head TEXT NOT NULL DEFAULT '',mis_head_login TEXT NOT NULL DEFAULT '',batch_name TEXT NOT NULL DEFAULT '',created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),locked_at TIMESTAMPTZ,
  sent INTEGER NOT NULL DEFAULT 0,note TEXT NOT NULL DEFAULT '',cancelled_at TIMESTAMPTZ,cancelled_by TEXT NOT NULL DEFAULT '',cancel_reason TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(site_key,book_date,shift));
 ALTER TABLE mis_shift_lock_marks ADD COLUMN IF NOT EXISTS deadline_hours INTEGER;`;
// The marks made while the deadline was 4 hours (owner, 2 Jan 2027, after the change to 10 hours: "cancel the old
// 4-hour negative marks of 1 and 2 January"; asked which, he chose only those locked within 10 hours). They are the
// rows written before the 10-hour release went live (2 Jan 2027, 2:36 pm IST) that carry no deadline_hours. Each is
// looked at once: its deadline moves from 4 to 10 hours after the shift end; a shift first locked by then has its mark
// cancelled with the reason below, a shift locked later or not locked keeps its mark. No message is sent.
export const OLD_RULE_UNTIL='2027-01-02T09:06:00Z',OLD_RULE_HOURS=4,OLD_RULE_CANCELLED_BY='system',
 OLD_RULE_REASON='Locked within 10 hours of the shift end: the deadline was changed from 4 to 10 hours on 2 Jan 2027';
const loginOf=value=>String(value??'').trim().toLowerCase();
// A site is looked at while it has a batch dated in the last 14 days: a site that stopped work is not marked for ever.
const IST_MS=5.5*3600000,ACTIVE_SITE_DAYS=14;
const indiaDay=ms=>new Date(ms+IST_MS).toISOString().slice(0,10);
const markOf=row=>({siteKey:row.site_key,site:row.site,date:row.date,shift:row.shift,shiftLabel:SHIFT_LABELS[row.shift]||row.shift,deadline:new Date(row.deadline_at).toISOString(),misHead:row.mis_head,batchName:row.batch_name,
 markedAt:new Date(row.created_at).toISOString(),lockedAt:row.locked_at?new Date(row.locked_at).toISOString():null,sent:row.sent,note:row.note,
 cancelledAt:row.cancelled_at?new Date(row.cancelled_at).toISOString():null,cancelledBy:row.cancelled_by,cancelReason:row.cancel_reason});
const MARK_COLUMNS='site_key,book_date::text AS date,shift,site,deadline_at,mis_head,batch_name,created_at,locked_at,sent,note,cancelled_at,cancelled_by,cancel_reason';

export function createLockDeadline({pool,drain=()=>{},inChannel=async()=>false,owners=()=>ownerTelegramLogins(pool),switchOn=()=>automationOn(LOCK_DEADLINE_KEY),people=()=>readShiftReportPeople(pool),resolve=null,now=()=>Date.now(),log=console}){
 let ready=null,running=false,last={at:null,marked:0,error:''};
 async function reviewOldRule(){
  const {rows}=await pool.query('SELECT site_key,book_date::text AS date,shift,deadline_at FROM mis_shift_lock_marks WHERE deadline_hours IS NULL AND created_at<$1 LIMIT 2000',[new Date(OLD_RULE_UNTIL)]);
  if(!rows.length)return 0;
  const dates=[...new Set(rows.map(row=>row.date))];
  const batches=(await pool.query(`SELECT v.site,v.book_date::text AS date,v.shift,v.closed_at,
    (SELECT min(a.occurred_at) FROM mis_vlb_batch_audit a WHERE a.batch_id=v.id AND a.action='saved_and_locked') AS "firstLockedAt"
   FROM mis_vlb_batches v WHERE v.deleted_at IS NULL AND v.archived_at IS NULL AND v.book_date=ANY($1::date[])`,[dates])).rows;
  let cancelled=0;
  for(const row of rows){
   const deadline=new Date(new Date(row.deadline_at).getTime()+(LOCK_DEADLINE_HOURS-OLD_RULE_HOURS)*3600000);
   const batch=batches.find(item=>item.date===row.date&&canonicalSiteName(item.site)===row.site_key&&(bookShiftCode(item.shift)||item.shift)===row.shift);
   const first=batch?.firstLockedAt||batch?.closed_at||null,inTime=!!first&&new Date(first).getTime()<=deadline.getTime();
   // deadline_hours IS NULL is the claim: two servers never both move a deadline.
   cancelled+=(await pool.query(`UPDATE mis_shift_lock_marks SET deadline_hours=$4,deadline_at=$5,locked_at=COALESCE(locked_at,$6),
     cancelled_at=CASE WHEN $7::boolean AND cancelled_at IS NULL THEN NOW() ELSE cancelled_at END,
     cancelled_by=CASE WHEN $7::boolean AND cancelled_at IS NULL THEN $8 ELSE cancelled_by END,
     cancel_reason=CASE WHEN $7::boolean AND cancelled_at IS NULL THEN $9 ELSE cancel_reason END
    WHERE site_key=$1 AND book_date=$2::date AND shift=$3 AND deadline_hours IS NULL RETURNING ($7::boolean) AS done`,
    [row.site_key,row.date,row.shift,LOCK_DEADLINE_HOURS,deadline,first?new Date(first):null,inTime,OLD_RULE_CANCELLED_BY,OLD_RULE_REASON])).rows.filter(done=>done.done).length;
  }
  log.info?.(`Lock deadline: ${rows.length} mark(s) of the 4-hour rule looked at, ${cancelled} cancelled (locked within ${LOCK_DEADLINE_HOURS} hours).`);
  return cancelled;
 }
 // The schema, then the one review of the 4-hour marks; a review that fails is tried again at the next start or tick.
 let reviewed=false;
 const schema=()=>ready||=pool.query(LOCK_DEADLINE_SCHEMA).catch(error=>{ready=null;throw error;});
 const ensure=async()=>{await schema();if(!reviewed){try{await reviewOldRule();reviewed=true;}catch(error){log.error?.('Lock deadline: the 4-hour marks were not reviewed:',error?.message||error);}}};
 const queue=(eventKey,chatId,message)=>pool.query("INSERT INTO mis_telegram_outbox(event_key,chat_id,message,parse_mode) VALUES($1,$2,$3,'HTML') ON CONFLICT(event_key) DO NOTHING RETURNING id",
  [eventKey,String(chatId),String(message).slice(0,4000)]).then(result=>result.rows.length);
 const chatsOf=async logins=>{const list=[...new Set(logins.map(loginOf).filter(Boolean))];if(!list.length)return [];
  return [...new Set((await pool.query('SELECT chat_id FROM mis_telegram_links WHERE login_name=ANY($1::text[])',[list])).rows.map(row=>String(row.chat_id)))];};

 async function missed(){
  const at=now(),from=[LOCK_DEADLINE_FROM,indiaDay(at-LOCK_DEADLINE_LOOKBACK_DAYS*86400000)].sort().at(-1),to=indiaDay(at);
  if(from>to)return [];
  const shifts=(await pool.query("SELECT id,record_data FROM master_records WHERE master_name='Shift Master' ORDER BY id")).rows.map(row=>({...row.record_data,id:String(row.id)}));
  const siteStarts=(await pool.query(`SELECT site,min(book_date)::text AS "firstDate" FROM mis_vlb_batches WHERE deleted_at IS NULL AND archived_at IS NULL AND book_date>=$1::date GROUP BY site HAVING max(book_date)>=$2::date-${ACTIVE_SITE_DAYS}`,[OPERATIONAL_START,to])).rows;
  const batches=(await pool.query(`SELECT v.id,v.name,v.site,v.book_date::text AS date,v.shift,v.closed_at,
    (SELECT min(a.occurred_at) FROM mis_vlb_batch_audit a WHERE a.batch_id=v.id AND a.action='saved_and_locked') AS "firstLockedAt"
   FROM mis_vlb_batches v WHERE v.deleted_at IS NULL AND v.archived_at IS NULL AND v.book_date BETWEEN $1::date AND $2::date`,[from,to])).rows;
  return missedLockDeadlines({now:at,shifts,siteStarts,batches});
 }
 async function tell(miss,list){
  const heads=misHeadsOf(list,miss.site),index=resolve||!heads.length?null:await userIndex(pool);
  const resolved=resolve?await Promise.all(heads.map(person=>resolve(person))):heads.map(person=>resolvePerson(person,index));
  const misHead=heads.map(person=>person.name||person.login).filter(Boolean).join(', ');
  const message=lockDeadlineMessage({...miss,misHead}),key=`${miss.siteKey}:${miss.date}:${miss.shift}`;
  const channel=await automationChannelFor(pool,siteChannelKey(miss.site)).catch(()=>null);
  let sent=0;
  if(channel)sent+=await queue(`channel:${LOCK_DEADLINE_EVENT}:${key}`,channel.chatId,message).catch(()=>0);
  const chats=await chatsOf([...(await owners().catch(()=>[])),...resolved.map(person=>person?.login)]);
  for(const chat of chats){
   if(channel&&await inChannel(channel.chatId,chat).catch(()=>false))continue;
   sent+=await queue(`${LOCK_DEADLINE_EVENT}:${key}:${chat}`,chat,message).catch(()=>0);
  }
  void Promise.resolve().then(()=>drain()).catch(()=>{});
  return {sent,misHead,login:loginOf(resolved[0]?.login)};
 }
 async function mark(){
  const found=await missed();
  let marked=0;const list=found.length?await people():null;
  for(const miss of found){
   const heads=misHeadsOf(list,miss.site).map(person=>person.name||person.login).filter(Boolean).join(', ');
   // The row is the claim: one mark and one message per shift, and two servers never both send.
   const claimed=(await pool.query(`INSERT INTO mis_shift_lock_marks(site_key,book_date,shift,site,deadline_at,mis_head,batch_name,locked_at,deadline_hours) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
    ON CONFLICT DO NOTHING RETURNING site_key`,[miss.siteKey,miss.date,miss.shift,miss.site,new Date(miss.deadline),heads,miss.batchName,miss.lockedAt?new Date(miss.lockedAt):null,LOCK_DEADLINE_HOURS])).rows.length;
   if(!claimed){
    if(miss.lockedAt)await pool.query('UPDATE mis_shift_lock_marks SET locked_at=$4 WHERE site_key=$1 AND book_date=$2 AND shift=$3 AND locked_at IS NULL',[miss.siteKey,miss.date,miss.shift,new Date(miss.lockedAt)]).catch(()=>{});
    continue;
   }
   let sent=0,note='',login='';
   try{const told=await tell(miss,list);sent=told.sent;login=told.login;if(!sent)note='Nobody to tell: no site channel, and neither the MIS Head nor the owner has connected Telegram';}
   catch(error){note=String(error?.message||error).slice(0,300);log.error?.('Lock deadline message not sent:',note);}
   await pool.query('UPDATE mis_shift_lock_marks SET sent=$4,note=$5,mis_head_login=$6 WHERE site_key=$1 AND book_date=$2 AND shift=$3',[miss.siteKey,miss.date,miss.shift,sent,note,login]).catch(()=>{});
   marked++;
  }
  return marked;
 }
 // The marks of a month ("2027-01"), newest first, with the totals per MIS Head.
 async function scorecard(month){
  await ensure();
  const value=/^\d{4}-\d{2}$/.test(String(month||''))?String(month):indiaDay(now()).slice(0,7);
  const {rows}=await pool.query(`SELECT ${MARK_COLUMNS} FROM mis_shift_lock_marks WHERE to_char(book_date,'YYYY-MM')=$1 ORDER BY book_date DESC,site,shift LIMIT 2000`,[value]);
  return {month:value,from:LOCK_DEADLINE_FROM,...lockDeadlineScorecard(rows.map(markOf),now())};
 }
 // The owner cancels a mark with a reason; the mark and the cancellation both stay.
 async function cancel({site,date,shift,reason,login}){
  await ensure();
  const why=String(reason??'').replace(/\s+/g,' ').trim().slice(0,300);
  if(why.length<5)throw Object.assign(new Error('Write the reason for cancelling the mark (at least 5 letters).'),{status:400});
  const {rows}=await pool.query(`UPDATE mis_shift_lock_marks SET cancelled_at=NOW(),cancelled_by=$4,cancel_reason=$5 WHERE site_key=$1 AND book_date=$2::date AND shift=$3 AND cancelled_at IS NULL RETURNING ${MARK_COLUMNS}`,
   [canonicalSiteName(site),String(date||''),String(shift||''),loginOf(login),why]);
  if(!rows.length)throw Object.assign(new Error('That mark was not found, or is already cancelled.'),{status:404});
  return markOf(rows[0]);
 }
 return {
  scorecard,cancel,missed,
  status:()=>({...last}),
  async tick(){
   if(running)return {skipped:true};running=true;
   try{await ensure();const marked=await switchOn()?await mark():0;last={at:new Date(now()).toISOString(),marked,error:''};return {marked};}
   catch(error){last={at:new Date(now()).toISOString(),marked:0,error:String(error?.message||error).slice(0,200)};throw error;}
   finally{running=false;}
  },
  start({intervalMs=60000}={}){
   const run=()=>this.tick().catch(error=>log.error?.('Lock deadline check failed:',error?.message||error));
   void run();const timer=setInterval(run,intervalMs);timer.unref?.();return ()=>clearInterval(timer);
  },
 };
}
