import {canonicalSiteName} from './site-location.mjs';
import {displaySiteName} from './region-scope.mjs';
import {bookShiftCode} from './trip-card-rules.mjs';
import {SHIFT_LABELS,shiftEndTime,dueShifts} from './batch-status-report.mjs';
const escapeHtml=value=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

// The 10-hour lock deadline (4 hours until 2 Jan 2027), Automation Centre line A39 (owner, 28 Dec 2026: "to be implemented from 1st of jan-27, a
// batch has to be closed within 4 hrs of shift closure, otherwise negative marking to be given to the mis head of the
// site, post 4 hrs, one message has to come to the channel that the shift report has not arrived and 4 hr deadline has
// completed"; then "Plz build it", on the plan's suggestions).
// Owner, 2 Jan 2027, from a photo of the Gauri Pauni channel: "We had given the deadline time of 4 hours, change that
// deadline time to 10 hours. If somebody crosses 10 hours, then the message should come."
//
// A shift of a site is due 10 hours after its end in the Shift Master. A shift whose batch was not locked by then, or
// has no batch at all, gets one negative mark against the site's MIS Head and one message. A batch locked in time and
// reopened later gets none: its first locking met the deadline. Shifts dated before 1 January 2027 are never marked.
export const LOCK_DEADLINE_KEY='shift-lock-deadline',LOCK_DEADLINE_EVENT='shift-deadline';
export const LOCK_DEADLINE_HOURS=10,LOCK_DEADLINE_FROM='2027-01-01',LOCK_DEADLINE_LOOKBACK_DAYS=3;
const IST_MS=5.5*3600000,HOUR=3600000;
const indiaDay=ms=>new Date(ms+IST_MS).toISOString().slice(0,10);
const nextDay=date=>new Date(Date.parse(date+'T00:00:00Z')+86400000).toISOString().slice(0,10);
const ddmmyy=date=>/^\d{4}-\d{2}-\d{2}$/.test(date||'')?date.slice(8)+'-'+date.slice(5,7)+'-'+date.slice(2,4):date||'';
const text=(value,max=120)=>String(value??'').replace(/\s+/g,' ').trim().slice(0,max);

// The hours a locking may take before it is late: 10 for a shift dated from 1 January 2027, 24 before.
export const lateTargetHours=date=>String(date||'')>=LOCK_DEADLINE_FROM?LOCK_DEADLINE_HOURS:24;
export const lockDeadlineOf=(shifts,site,code,date)=>{const end=shiftEndTime(shifts,site,code,date);return end===null?null:end+LOCK_DEADLINE_HOURS*HOUR;};

// India clock of a moment: "5:00 PM, 01-01-27".
export const indiaClock=at=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'2-digit',hour:'numeric',minute:'2-digit',hour12:true}).formatToParts(new Date(at)).map(x=>[x.type,x.value]));
 return `${p.hour}:${p.minute} ${String(p.dayPeriod||'').toUpperCase()}, ${p.day}-${p.month}-${p.year}`;};

// The shifts whose deadline has passed without a locking in time.
// siteStarts: [{site,firstDate}], the date of a site's first batch. batches: those of the dates looked at, each
// {id,site,date,shift,closed_at,firstLockedAt}; firstLockedAt is the first time the batch was ever locked.
export function missedLockDeadlines({now=Date.now(),shifts=[],siteStarts=[],batches=[]}={}){
 const today=indiaDay(now),from=[LOCK_DEADLINE_FROM,indiaDay(now-LOCK_DEADLINE_LOOKBACK_DAYS*86400000)].sort().at(-1),missed=[];
 if(from>today)return missed;
 const sites=new Map();
 for(const {site,firstDate} of siteStarts){const key=canonicalSiteName(site);if(!key)continue;const known=sites.get(key);if(!known||firstDate<known.firstDate)sites.set(key,{key,site:displaySiteName(site),firstDate});}
 const codeOf=batch=>bookShiftCode(batch.shift)||batch.shift;
 for(const entry of sites.values()){
  const own=batches.filter(batch=>canonicalSiteName(batch.site)===entry.key),used=new Set(own.map(codeOf));
  for(let date=from;date<=today;date=nextDay(date)){
   if(date<entry.firstDate)continue;
   for(const code of dueShifts(shifts,entry.site,date,used)){
    const deadline=lockDeadlineOf(shifts,entry.site,code,date);
    if(deadline===null||now<deadline)continue;
    const batch=own.find(row=>row.date===date&&codeOf(row)===code)||null;
    const first=batch?.firstLockedAt?new Date(batch.firstLockedAt).getTime():batch?.closed_at?new Date(batch.closed_at).getTime():null;
    if(first!==null&&first<=deadline)continue;
    missed.push({siteKey:entry.key,site:entry.site,date,shift:code,shiftLabel:SHIFT_LABELS[code]||code,deadline,batchId:batch?.id||null,batchName:batch?.name||'',lockedAt:first});
   }
  }
 }
 return missed;
}

// The MIS Head of a site in the imported people list (Shift report people tab): the rows of the site whose role says MIS.
export const misHeadsOf=(people,site)=>{const key=canonicalSiteName(site);
 return (people?.siteHeads||[]).filter(row=>canonicalSiteName(row.site)===key&&/\bmis\b/i.test(row.role||''));};

export function lockDeadlineMessage({site,date,shiftLabel,deadline,batchName,misHead}){
 return [`🔴 <b>${escapeHtml(String(site).toUpperCase())} · SHIFT REPORT NOT ARRIVED</b>`,
  `📋 ${escapeHtml(ddmmyy(date)+' · '+shiftLabel)}`,
  `The ${LOCK_DEADLINE_HOURS}-hour deadline completed at <b>${escapeHtml(indiaClock(deadline))}</b>.`,
  batchName?'The batch is not locked yet.':'No batch has been created for this shift.',
  `Negative mark recorded: <b>${escapeHtml(misHead||'MIS Head (name not in the list)')}</b>.`].join('\n');
}

// Hours a marked shift was late: from the deadline to its locking, or to now while it is still open.
export const hoursLate=(mark,now=Date.now())=>{const end=mark.lockedAt?new Date(mark.lockedAt).getTime():now;return Math.max(0,Math.round((end-new Date(mark.deadline).getTime())/HOUR*10)/10);};

// The scorecard of a month: the marks, and a total per MIS Head (cancelled marks are listed and not counted).
export function lockDeadlineScorecard(marks,now=Date.now()){
 const rows=marks.map(mark=>({...mark,hoursLate:hoursLate(mark,now),counted:!mark.cancelledAt})),totals=new Map();
 for(const row of rows){
  const key=(row.misHead||'')+'|'+row.site,total=totals.get(key)||{misHead:row.misHead||'',site:row.site,marks:0,cancelled:0,hoursLate:0,open:0};
  if(row.counted){total.marks++;total.hoursLate=Math.round((total.hoursLate+row.hoursLate)*10)/10;if(!row.lockedAt)total.open++;}else total.cancelled++;
  totals.set(key,total);
 }
 return {rows,totals:[...totals.values()].sort((a,b)=>b.marks-a.marks||a.site.localeCompare(b.site)),marks:rows.filter(row=>row.counted).length};
}

const csvCell=value=>{const s=text(value,300);return /[",\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;};
export function lockDeadlineCsv(card){
 const lines=[['Site','Date','Shift','MIS Head','Deadline','Locked at','Hours late','Status','Cancelled by','Reason']];
 for(const row of card.rows)lines.push([row.site,ddmmyy(row.date),row.shiftLabel,row.misHead,indiaClock(row.deadline),row.lockedAt?indiaClock(row.lockedAt):'Not locked',row.hoursLate,row.counted?'Negative mark':'Cancelled',row.cancelledBy||'',row.cancelReason||'']);
 return lines.map(line=>line.map(csvCell).join(',')).join('\r\n')+'\r\n';
}
export {ddmmyy as lockDeadlineDate};
