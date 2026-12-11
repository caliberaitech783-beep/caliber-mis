// Trip Timing exception requests: breakfast sets and day sheets of stops.
// Pure rules shared by the server routes, the report and the page.
import {normalizeCardShift} from './trip-card-rules.mjs';
import {canonicalSiteName} from './site-location.mjs';
import {displaySiteName} from './region-scope.mjs';

export const TRIP_EXCEPTION_APPROVERS=[{login:'dhruv',name:'Dhruv Chachra'},{login:'mohitchadda',name:'Mohit Chadda'}];
export const STOP_REASONS=['Blasting','Strike','Other'];
export const MAX_STOPS_PER_SHIFT=6;
export const MAX_NOTE=80;
export const BACK_DAYS=30;
export const HISTORY_DAYS=60;
export const TRIP_EXCEPTION_EVENT='trip-exception-otp';

const SHIFT_LETTER={I:'A',II:'B',III:'C'};
const SHIFT_ORDER=['I','II','III'];
const DATE_RE=/^\d{4}-\d{2}-\d{2}$/;
const IST_OFFSET_MS=330*60*1000;

const approverName=(login)=>{
  const found=TRIP_EXCEPTION_APPROVERS.find((a)=>a.login===login);
  return found?found.name.split(/\s+/)[0]:String(login||'');
};

// ---- dates and times --------------------------------------------------------
const ddmmyy=(iso)=>{const m=DATE_RE.exec(String(iso||''));return m?`${iso.slice(8,10)}-${iso.slice(5,7)}-${iso.slice(2,4)}`:String(iso||'');};
const addDays=(iso,days)=>{const d=new Date(`${iso}T00:00:00Z`);d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);};
const validDate=(iso)=>DATE_RE.test(String(iso||''))&&!Number.isNaN(Date.parse(`${iso}T00:00:00Z`))&&new Date(`${iso}T00:00:00Z`).toISOString().slice(0,10)===iso;
const istStamp=(value)=>{
  const t=new Date(value).getTime();
  if(Number.isNaN(t))return '';
  const ist=new Date(t+IST_OFFSET_MS).toISOString();
  return `${ddmmyy(ist.slice(0,10))} ${ist.slice(11,16)}`;
};

const parseClock=(value)=>{
  const m=/^(\d{1,2}):(\d{2})$/.exec(String(value??'').trim());
  if(!m)return null;
  const h=Number(m[1]),min=Number(m[2]);
  return h<=23&&min<=59?h*60+min:null;
};
const cleanClock=(value)=>{
  const mins=parseClock(value);
  return mins===null?String(value??'').trim():`${String(Math.floor(mins/60)).padStart(2,'0')}:${String(mins%60).padStart(2,'0')}`;
};
const forward=(from,to)=>(to-from+1440)%1440;

// ---- Shift Master -----------------------------------------------------------
export function shiftWindowFor(shiftRows,site,shift,date){
  const wantSite=canonicalSiteName(site);
  const wantShift=normalizeCardShift(shift);
  if(!wantSite||!SHIFT_ORDER.includes(wantShift))return null;
  const matches=(Array.isArray(shiftRows)?shiftRows:[]).filter((row)=>{
    if(!row||row.sourceMissing||canonicalSiteName(row.site||row.siteName)!==wantSite)return false;
    const status=String(row.status||'').trim().toLowerCase();
    if(status&&status!=='active')return false;
    if(date&&((row.effectiveFrom&&row.effectiveFrom>date)||(row.effectiveTo&&row.effectiveTo<date)))return false;
    return [row.shiftCode,row.shiftName,row.name].some((value)=>normalizeCardShift(value)===wantShift);
  }).sort((a,b)=>String(b.effectiveFrom||'').localeCompare(String(a.effectiveFrom||'')));
  for(const row of matches){
    const start=parseClock(row.startTime||row.start);
    const end=parseClock(row.endTime||row.end);
    if(start===null||end===null)continue;
    return {start:cleanClock(row.startTime||row.start),end:cleanClock(row.endTime||row.end),minutes:forward(start,end)||1440};
  }
  return null;
}

// ---- items ------------------------------------------------------------------
export function cleanItems(items,kind){
  return (Array.isArray(items)?items:[]).map((item)=>({
    shift:normalizeCardShift(String(item?.shift??'').trim()),
    from:cleanClock(item?.from),
    to:cleanClock(item?.to),
    reason:kind==='breakfast'?'Breakfast':String(item?.reason??'').trim(),
    note:String(item?.note??'').replace(/\s+/g,' ').trim().slice(0,MAX_NOTE).trim()
  }));
}

// ---- request check ----------------------------------------------------------
export function requestProblem(request,{today,shiftRows}={}){
  const kind=request?.kind;
  if(kind!=='breakfast'&&kind!=='day')return 'Choose a breakfast set or a day sheet.';
  const site=String(request?.site||'').trim();
  if(!site)return 'Choose a site.';
  const label=displaySiteName(site);

  const date=kind==='breakfast'?request?.effectiveFrom:request?.date;
  const oldest=addDays(today,-BACK_DAYS);
  if(!validDate(date)||date<oldest||date>today)return `Choose a date from ${ddmmyy(oldest)} to ${ddmmyy(today)}.`;

  const items=cleanItems(request?.items,kind);
  if(kind==='breakfast'){
    if(!items.length)return 'Enter at least one breakfast time.';
    if(new Set(items.map((i)=>i.shift)).size!==items.length)return 'Enter one breakfast time per shift.';
  }else{
    for(const code of SHIFT_ORDER){
      if(items.filter((i)=>i.shift===code).length>MAX_STOPS_PER_SHIFT)return `Shift ${SHIFT_LETTER[code]} can have at most ${MAX_STOPS_PER_SHIFT} stops.`;
    }
  }

  for(const item of items){
    if(!SHIFT_ORDER.includes(item.shift))return 'Choose Shift A, B or C.';
    const from=parseClock(item.from),to=parseClock(item.to);
    if(from===null||to===null)return 'Enter times as HH:MM (24-hour).';
    if(from===to)return 'From and To are the same time. Enter the start and the end of the stop.';
    if(kind==='day'){
      if(!STOP_REASONS.includes(item.reason))return `Choose a reason: ${STOP_REASONS.slice(0,-1).join(', ')} or ${STOP_REASONS.at(-1)}.`;
      if(item.reason==='Other'&&item.note.length<3)return 'Write a note for "Other" (at least 3 characters).';
    }
    const letter=SHIFT_LETTER[item.shift];
    const window=shiftWindowFor(shiftRows,site,item.shift,date);
    if(!window)return `${label} has no Shift Master time for Shift ${letter}. Ask the MIS administrator to add it.`;
    const offset=forward(parseClock(window.start),from);
    if(offset+forward(from,to)>window.minutes)return `Shift ${letter}: ${item.from}–${item.to} is outside ${label} Shift ${letter} (${window.start}–${window.end}).`;
  }
  return '';
}

// ---- approved requests -> rules ---------------------------------------------
const isoOf=(value)=>value instanceof Date?value.toISOString():String(value||'');
const laterApproval=(a,b)=>isoOf(a.verifiedAt)>=isoOf(b.verifiedAt);

function makeRule(base,item){
  return {
    kind:base.kind,site:base.site,siteLabel:base.siteLabel,shift:item.shift,from:item.from,to:item.to,
    ...(base.kind==='stop'?{date:base.date}:{since:base.since,until:base.until}),
    reason:base.kind==='breakfast'?'Breakfast':item.reason,note:item.note||'',
    approvedBy:base.approvedBy,approverName:approverName(base.approvedBy),approvedAt:isoOf(base.approvedAt)
  };
}

export function rulesFromApproved({breakfasts=[],days=[]}={}){
  const rules=[];

  // One winner per site and from date, then versions chain by from date.
  const bySite=new Map();
  for(const request of breakfasts||[]){
    const key=canonicalSiteName(request?.site);
    if(!key||!request?.effectiveFrom)continue;
    const versions=bySite.get(key)||new Map();
    const held=versions.get(request.effectiveFrom);
    if(!held||laterApproval(request,held))versions.set(request.effectiveFrom,request);
    bySite.set(key,versions);
  }
  for(const [site,versions] of bySite){
    const ordered=[...versions.values()].sort((a,b)=>a.effectiveFrom.localeCompare(b.effectiveFrom));
    ordered.forEach((request,index)=>{
      const base={kind:'breakfast',site,siteLabel:displaySiteName(request.site),since:request.effectiveFrom,until:ordered[index+1]?.effectiveFrom??null,approvedBy:request.verifiedBy,approvedAt:request.verifiedAt};
      for(const item of cleanItems(request.items,'breakfast'))rules.push(makeRule(base,item));
    });
  }

  // One winner per site and date; an empty sheet removes every stop of that date.
  const dayWinners=new Map();
  for(const request of days||[]){
    const key=`${canonicalSiteName(request?.site)}|${request?.date}`;
    if(!canonicalSiteName(request?.site)||!request?.date)continue;
    const held=dayWinners.get(key);
    if(!held||laterApproval(request,held))dayWinners.set(key,request);
  }
  for(const request of dayWinners.values()){
    const base={kind:'stop',site:canonicalSiteName(request.site),siteLabel:displaySiteName(request.site),date:request.date,approvedBy:request.verifiedBy,approvedAt:request.verifiedAt};
    for(const item of cleanItems(request.items))rules.push(makeRule(base,item));
  }
  // A fixed order (kind, site, date or from date, shift, from), so the panel lists and the report cache key do not move with the read.
  const order=(rule)=>[rule.kind,rule.site,rule.date||rule.since||'',SHIFT_ORDER.indexOf(rule.shift),rule.from].join('|');
  return rules.sort((a,b)=>order(a).localeCompare(order(b)));
}

// ---- Telegram message (spec 5.3) --------------------------------------------
export function exceptionOtpMessage({kind,siteLabel,date,effectiveFrom,items,breakfastItems,replaces,requestedName,requestedLogin,otp}={}){
  const isBreakfast=kind==='breakfast';
  const line=(item,suffix='')=>`Shift ${SHIFT_LETTER[normalizeCardShift(item.shift)]||item.shift}: ${item.from}–${item.to} ${suffix}`.trimEnd();
  const lines=['⏱ Trip Timing exception — approval',`Site: ${siteLabel}`];

  if(isBreakfast){
    lines.push(`From date: ${ddmmyy(effectiveFrom)}`);
    const sorted=[...cleanItems(items,'breakfast')].sort((a,b)=>SHIFT_ORDER.indexOf(a.shift)-SHIFT_ORDER.indexOf(b.shift));
    for(const item of sorted)lines.push(line(item,'Breakfast'));
  }else{
    lines.push(`Date: ${ddmmyy(date)}`);
    const stops=cleanItems(items);
    const fixed=cleanItems(breakfastItems,'breakfast');
    if(!stops.length)lines.push('Removes every stop of this date');
    for(const code of SHIFT_ORDER){
      for(const item of fixed.filter((i)=>i.shift===code))lines.push(line(item,'Breakfast (fixed)'));
      for(const item of stops.filter((i)=>i.shift===code)){
        const minutes=forward(parseClock(item.from)??0,parseClock(item.to)??0);
        lines.push(line(item,`${item.reason} (${minutes} min)`)+(item.note?` — ${item.note}`:''));
      }
    }
  }

  if(replaces){
    lines.push(`Replaces: the ${isBreakfast?'breakfast set':'day sheet'} approved ${istStamp(replaces.verifiedAt)} by ${replaces.approverName}`);
  }
  lines.push(`Asked by: ${requestedName} (${requestedLogin})`,'',`OTP: ${otp}`);
  lines.push(isBreakfast
    ?'Valid for 10 minutes. Share it only if these breakfast times are right. They apply every day from that date, until a newer breakfast set starts, and the minutes inside them will not count as delay for every trip of this site and shift.'
    :'Valid for 10 minutes. Share it only if these stop times are right. Minutes inside them will not count as delay for every trip of this site, date and shift.');
  return lines.join('\n');
}
