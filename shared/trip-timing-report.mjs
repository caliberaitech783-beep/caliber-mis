import {gapClock} from './batch-trip-exceptions.mjs';
// Trip Timing & Gap Report: delay bands for the two timings of a Vehicle Log Book trip row.
//   load-unload : loading time to unloading time of the same trip row
//   unload-load : unloading time of the row above to loading time of this row, on the same card
// Pure rules only; the screen is src/trip-timing-report.jsx.
import {tripSerialNumber} from './log-book-labels.mjs';
import {canonicalSiteName} from './site-location.mjs';
import {normalizeCardShift} from './trip-card-rules.mjs';
import {equipmentGroupName} from './equipment-group.mjs';
import {fleetDoorKey} from './scan-fleet-door.mjs';
import {cardOnShiftClock,shiftWindowOf,shiftClockNote,unloadsAfterNextLoading,loadsBeforePreviousUnloading,readOnShiftClock,shiftPosition,SLACK_BEFORE} from './shift-clock.mjs';
import {driverIdentityKey,isPersonKey} from './driver-identity.mjs';
import {newRulesApplyOn} from './duty-date-rules.mjs';
import {estimatedTime,withoutEstimatedTimes} from './trip-time-estimate.mjs';
import {tipperBreakdowns,breakdownInside,indiaClock} from './tipper-breakdown.mjs';

// Owner's limit (11 Nov 2026): a time above 15 minutes is a delay. It was 10 at first; real cards showed a usual trip takes 10 to 20 minutes.
export const DELAY_LIMIT=15;
// A time longer than a shift can only be a wrongly written clock time, so it is not judged.
export const DOUBTFUL_MINUTES=720;
export const BANDS=[{key:'b1',label:DELAY_LIMIT+' to 20 min',above:DELAY_LIMIT,upTo:20},{key:'b2',label:'20 to 30 min',above:20,upTo:30},{key:'b3',label:'30+ min',above:30,upTo:Infinity}];
export const BAND_LABELS={ok:'Within '+DELAY_LIMIT+' min',...Object.fromEntries(BANDS.map(b=>[b.key,b.label]))};
export const MODES={
 'load-unload':{label:'Loading → Unloading',unit:'Trips timed',noun:'trip'},
 'unload-load':{label:'Unloading → next Loading',unit:'Gaps timed',noun:'gap'}
};
export const GROUPS={driver:'Driver-wise',door:'Door no.-wise',machine:'Loading machine-wise'};
// Count of trips that an approved exception time (withExceptionTime below) moved to a lower band; 0 in the Standard view.
export const EXCEPTION_KEY='given';
export const EXCEPTION_LABEL='Approved exception';

const seconds=value=>{const m=String(value||'').trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);return m&&Number(m[1])<24&&Number(m[2])<60&&Number(m[3]||0)<60?Number(m[1])*3600+Number(m[2])*60+Number(m[3]||0):null;};
// Minutes from one clock time to the next, counting forward through midnight.
export function minutesBetween(start,end){const a=seconds(start),b=seconds(end);return a===null||b===null?null:Math.round(((b-a+86400)%86400)/60*10)/10;}
export function bandOf(minutes){if(minutes===null||minutes===undefined||minutes>DOUBTFUL_MINUTES)return null;if(minutes<=DELAY_LIMIT)return 'ok';return BANDS.find(b=>minutes>b.above&&minutes<=b.upTo).key;}
const text=v=>String(v??'').trim();
const clock=v=>text(v).slice(0,5);
const minuteOfDay=value=>{const s=seconds(value);return s===null?null:s/60;};
const round1=n=>Math.round(n*10)/10;
// One timing of a trip row. `minutes` and `band` are what the report counts; `rawMinutes` and `rawBand` are the clock
// times as written, and stay so when an exception time (below) takes minutes out. `start` is the minute of the day it begins.
// `outside`: a time of the row fits the card's shift neither way (shared/shift-clock.mjs), so it is not judged.
// `outOfOrder`: the row's unloading time falls after the loading time of the next trip on the card (see tripEntries).
// `loadsEarly`: the row's loading time falls before the row above unloaded, on the shift's own line (see tripEntries).
// `combined`: the number of trips written on this one row, when it is more than one (see tripEntries).
// `at`: the moment it begins, in epoch milliseconds (null when the card's date or the time cannot be placed), which the
// vehicle's breakdowns in Pulse are set against (withBreakdownTime below).
const timing=(counted,minutes,startsAt,{outside=false,outOfOrder=false,loadsEarly=false,combined=0,at=null}={})=>{
 const band=outside||outOfOrder||loadsEarly||combined?null:bandOf(minutes);
 return {counted,minutes,band,rawMinutes:minutes,rawBand:band,excepted:0,start:minuteOfDay(startsAt),at,...(outside?{outside:true}:{}),...(outOfOrder?{outOfOrder:true}:{}),...(loadsEarly?{loadsEarly:true}:{}),...(combined?{combined}:{})};
};
// A trip whose unloading comes after the next trip's loading on the same card (shared/shift-clock.mjs,
// unloadsAfterNextLoading), or whose loading comes before the trip above unloaded (loadsBeforePreviousUnloading), has a
// misread or wrongly written time, so it is not judged.
// Several trips on one row (owner, 29 Nov 2026): Dudhichua East 07-11-26 Shift C, a manual card wrote 19 trips on one
// line, 21:21 to 04:49. 448 minutes is the span of all 19 with the gaps between them, not one trip, and the time of each
// trip is not known; so such a row is never put in a delay band, a percentage or the longest time. It is counted under
// Not judged, and `combined` / `combinedTrips` say how many such rows and trips are among them. Its gaps before and after
// are real gaps and are judged as usual.
const severalTrips=value=>{const n=Number(value);return Number.isFinite(n)&&n>1?n:0;};
// One driver per person (owner, 29 Nov 2026): the driver lists counted each Caliber ID and name as written, so "MEHATA"
// and "MEHTA" on CMPL10001, or CMPL10001 and 10001, were two drivers. An Employee ID is now counted by its number
// (CMPL / CMLL / bare number are one person, personKey), whatever the name says. A shared dummy ID (many temporary
// drivers), an ID that is not such a number and a card with no ID keep the ID and the name, so two people are never
// joined only because their names match.
// Owner, 1 Dec 2026 (R4): the bare number of a dummy ID ("8856") is the dummy ID too, and a dummy ID never joins two people
// by itself: it is keyed with the written name, and a card with no name stays a driver of its own (`recordId`). The rule
// lives in shared/driver-identity.mjs, so every report counts drivers the same way.
// Owner, 1 Dec 2026 (cutoff): a card dated before 1 December 2026, Shift A, keeps the earlier key (date).
export function driverKeyOf(caliberId,driver,recordId='',date=''){
 return driverIdentityKey(caliberId,driver,recordId,date);
}

// Cards carry the site as it was typed or read ("Majri OB", "majri ob", "Dudhicua East OB"). All spellings of one site
// are shown as one site, under the spelling used most among those that are not all in small letters.
export function siteLabels(records){
 const spellings=new Map();
 for(const r of records){const name=text(r.location);if(!name)continue;const key=canonicalSiteName(name);if(!spellings.has(key))spellings.set(key,new Map());const count=spellings.get(key);count.set(name,(count.get(name)||0)+1);}
 const label=new Map([...spellings].map(([key,count])=>[key,[...count].sort((a,b)=>(a[0]===a[0].toLowerCase())-(b[0]===b[0].toLowerCase())||b[1]-a[1]||a[0].localeCompare(b[0]))[0][0]]));
 return name=>text(name)?label.get(canonicalSiteName(name)):'Unassigned';
}
// The equipment category of a card's vehicle: its group in the Equipment master, named as OT & Multiple Duties names it.
// The vehicle is the master record saved on the card; a card without one is matched by its door number at its site,
// only when one vehicle there has that door.
function vehicleCategories(assets){
 const byId=new Map(assets.map(a=>[String(a.id),a])),doors=new Map();
 for(const a of assets){if(a.kind==='equipment')continue;const key=canonicalSiteName(a.site)+'|'+fleetDoorKey(a.door);if(!fleetDoorKey(a.door))continue;doors.set(key,doors.has(key)?null:a);}
 return r=>{const asset=byId.get(String(r.assetId??''))||(text(r.door)?doors.get(canonicalSiteName(r.location)+'|'+fleetDoorKey(r.door)):null);return equipmentGroupName(asset?.group);};
}
// One entry per trip row of every saved Vehicle Log Book in `records` (rows from normalise()). `assets` is the
// Equipment master as the operations screen reads it; it names each trip's equipment category.
export function tripEntries(records,{assets=[]}={}){
 const out=[],siteName=siteLabels(records),categoryOf=vehicleCategories(assets);
 for(const record of records){
  if(record.kind!=='vehicle')continue;
  // Times are read on the card's shift clock (owner, 17 Nov 2026): "12:50" on a Shift C card is 00:50.
  const r=cardOnShiftClock(record),shiftWindow=shiftWindowOf(record),window=shiftWindow?.label||'';
  // A time that is still the 22-minute estimate was never on the card (owner, 30 Nov 2026, Pulse errors 6-10): it is
  // treated as not written, so the trip and the gap that depend on it are not judged and never meet an overlap.
  const timed=r.timeMode!=='without',estimated=(r.trips||[]).map(t=>['loadingTime','unloadingTime'].filter(key=>estimatedTime(t,key))),trips=(r.trips||[]).map(withoutEstimatedTimes);
  // The card's shift as a code (I, II, III, Day, Night; '' when none), which an approved exception rule is matched on.
  const shiftCode=normalizeCardShift(r.cardShift)||normalizeCardShift(r.bookShiftCode)||normalizeCardShift(r.shiftName);
  const caliberId=text(r.caliberId),driver=text(r.employeeName),category=categoryOf(r),driverKey=driverKeyOf(caliberId,driver,r.id,r.bookDate);
  // A gap is judged on its own two times: the unloading above and this loading. Until 29 Nov 2026 a wrong unloading time
  // on this row (outside the shift) also left the gap before it not judged.
  const outsideAt=value=>Boolean(shiftWindow&&value&&readOnShiftClock(value,shiftWindow).outside);
  // Where a written time falls in real time: on the card's shift line when it has one, else on the Book Date's own day.
  const day=dayNumber(r.bookDate),atOf=value=>{if(day===null||!value)return null;const p=shiftWindow?shiftPosition(value,shiftWindow):null,m=shiftWindow?(p===null?null:shiftWindow.start-SLACK_BEFORE+p):minuteOfDay(value);return m===null?null:(day*1440+m)*60000-19800000;};
  const vehicleKey=text(r.assetId)?'asset:'+text(r.assetId):fleetDoorKey(r.door)?'door:'+canonicalSiteName(r.location)+'|'+fleetDoorKey(r.door):'';
  trips.forEach((t,i)=>{
   const previous=i>0?trips[i-1]:null,next=trips[i+1]||null,outOfOrder=timed&&unloadsAfterNextLoading(t,next);
   const loadsEarly=timed&&loadsBeforePreviousUnloading(previous,t,shiftWindow),combined=timed?severalTrips(t.tripCount):0;
   const taken=timed?minutesBetween(t.loadingTime,t.unloadingTime):null,gap=timed&&previous?minutesBetween(previous.unloadingTime,t.loadingTime):null;
   out.push({id:r.id+'-'+i,recordId:String(r.id),book:r.book,date:r.bookDate,site:siteName(r.location),shift:r.shiftName||'',shiftCode,door:text(r.door)||'Not recorded',category,caliberId,driver,
    driverKey,vehicleKey,span:timed?absoluteSpan(r.bookDate,shiftWindow,t.loadingTime,t.unloadingTime):null,sr:tripSerialNumber(t,i),machine:text(t.equipmentName)||'Not recorded',trips:t.tripCount??'',
    loadingTime:clock(t.loadingTime),unloadingTime:clock(t.unloadingTime),previousUnloadingTime:previous?clock(previous.unloadingTime):'',first:i===0,
    clockNote:shiftClockNote(t,r.shiftName,window),...(estimated[i].length?{estimated:estimated[i].map(key=>key==='loadingTime'?'loading':'unloading')}:{}),writtenLoading:t.writtenLoadingTime||'',writtenUnloading:t.writtenUnloadingTime||'',outsideShift:Boolean(t.outsideShift),
    ...(outOfOrder?{nextLoadingTime:clock(next.loadingTime)}:{}),
    'load-unload':timing(true,taken,t.loadingTime,{outside:Boolean(t.outsideShift),outOfOrder,loadsEarly,combined,at:timed?atOf(t.loadingTime):null}),
    'unload-load':timing(i>0,gap,previous?.unloadingTime,{outside:i>0&&(outsideAt(previous.unloadingTime)||outsideAt(t.loadingTime)),loadsEarly,at:timed&&previous?atOf(previous.unloadingTime):null})});
  });
 }
 return markOverlaps(out);
}

// Overlaps across cards (owner, 29 Nov 2026). Gauri Pauni 01-11-26: one driver on one vehicle was saved on a Shift B card
// and on a Shift C card with the same trip, 21:36 to 21:58, so both cards put him on two trips at once. One of the two
// cards has a wrong time or shift, or it is the same paper saved twice; only the papers can say which, so nothing is
// dropped or re-timed here: both trips stay as judged, each carries `overlaps`, and the Overlaps view lists the pairs.
// Every trip is placed on one clock for all cards: the Book Date's day, from SLACK_BEFORE minutes before the card's shift
// starts (so a Shift C trip after 12 at night falls on the next day). Cards with no shift window have no place on it.
const dayNumber=date=>{const m=String(date||'').match(/^(\d{4})-(\d{2})-(\d{2})/);return m?Date.UTC(Number(m[1]),Number(m[2])-1,Number(m[3]))/86400000:null;};
function absoluteSpan(date,window,loading,unloading){
 const day=dayNumber(date);if(day===null||!window)return null;
 const from=shiftPosition(loading,window),to=shiftPosition(unloading,window);
 if(from===null||to===null||to<from)return null;
 const base=day*1440+window.start-SLACK_BEFORE;return [base+from,base+to];
}
// Two trips overlap when the same driver (an Employee ID number; never a dummy ID or a card with no ID) or the same
// vehicle (the master vehicle saved on the card, else its door number at the site) is on both for at least one minute.
// A trip ending at the minute the other starts does not overlap. Only trips that are judged take part: a trip already
// not judged for a misread or wrongly written time, a time outside the shift or several trips on one line would mark
// correct trips around it. Trips of one card are left to the order checks above. A pair matched by both the driver and
// the vehicle is one pair.
// Owner, 1 Dec 2026 (R4): only an Employee ID number is a person (isPersonKey); a shared, missing or unresolved ID makes no
// same-driver overlap, and its trips are still compared by vehicle.
const overlapKeys={driver:e=>isPersonKey(e.driverKey)?e.driverKey:'',vehicle:e=>e.vehicleKey};
function markOverlaps(entries){
 const candidates=entries.filter(e=>e.span&&e['load-unload'].band),pairs=new Map();
 for(const [by,keyOf] of Object.entries(overlapKeys)){
  const groups=new Map();
  for(const e of candidates){const key=keyOf(e);if(!key)continue;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(e);}
  for(const list of groups.values()){
   if(list.length<2)continue;
   list.sort((x,y)=>x.span[0]-y.span[0]||x.span[1]-y.span[1]);
   let open=[];
   for(const e of list){
    open=open.filter(o=>o.span[1]>e.span[0]);
    for(const o of open){
     if(o.recordId===e.recordId)continue;
     const minutes=Math.min(o.span[1],e.span[1])-Math.max(o.span[0],e.span[0]);if(minutes<=0)continue;
     const id=[o.id,e.id].sort().join('|');
     if(!pairs.has(id))pairs.set(id,{a:o,b:e,minutes,by:new Set()});
     pairs.get(id).by.add(by);
    }
    open.push(e);
   }
  }
 }
 if(!pairs.size)return entries;
 const marks=new Map(),about=(other,pair)=>({id:other.id,recordId:other.recordId,book:other.book,date:other.date,shift:other.shift,site:other.site,sr:other.sr,door:other.door,driver:other.driver,caliberId:other.caliberId,
  loadingTime:other.loadingTime,unloadingTime:other.unloadingTime,minutes:pair.minutes,by:[...pair.by].sort()});
 for(const pair of pairs.values())for(const [one,other] of [[pair.a,pair.b],[pair.b,pair.a]]){if(!marks.has(one.id))marks.set(one.id,[]);marks.get(one.id).push(about(other,pair));}
 return entries.map(e=>marks.has(e.id)?{...e,overlaps:marks.get(e.id)}:e);
}
// Every entry id an overlap pair joins, as overlapPairs names the pair: the two trip ids in sorted order.
export const overlapPairId=(a,b)=>[a,b].sort().join('|');
// The pairs behind the Overlaps view, from entries tripEntries marked; a pair whose other trip is not among `entries`
// is left out. `first` is the trip that starts first; the pair is listed under its site, date and shift, so a pair across
// 12 at night is listed (and counted) once. `match`: driver, vehicle or both.
// Owner, 1 Dec 2026 (R5): a filter such as the loading machine used to drop the trips before the pairs were made, so a
// summary could say 1 overlapping row while the list showed no pair. Now `entries` are all the trips (the full context the
// marks were made with) and `matches` is the filter: a pair stays when either trip matches it, both trips are kept, and the
// trip that does not match carries `firstInFilter` / `secondInFilter` false, shown as "outside the filter". A pair whose
// two trips both match is still one pair; a filter neither trip matches leaves no pair.
export function overlapPairs(entries,{matches=null}={}){
 const byId=new Map(entries.map(e=>[e.id,e])),pairs=new Map(),inFilter=e=>!matches||Boolean(matches(e));
 for(const e of entries)for(const o of e.overlaps||[]){
  const other=byId.get(o.id);if(!other)continue;
  const id=overlapPairId(e.id,o.id);if(pairs.has(id))continue;
  const order=(x,y)=>x.span[0]-y.span[0]||String(x.recordId).localeCompare(String(y.recordId),undefined,{numeric:true})||x.id.localeCompare(y.id,undefined,{numeric:true});
  const [first,second]=order(e,other)<=0?[e,other]:[other,e];
  const firstInFilter=inFilter(first),secondInFilter=inFilter(second);
  if(!firstInFilter&&!secondInFilter)continue;
  // Owner, 1 Dec 2026 (cutoff): a pair of two trips dated before 1 December 2026 keeps the earlier list rule: it is
  // listed only when both trips are in the filter, as November lists always were.
  if(!newRulesApplyOn(first.date)&&!newRulesApplyOn(second.date)&&!(firstInFilter&&secondInFilter))continue;
  pairs.set(id,{id,first,second,firstInFilter,secondInFilter,minutes:o.minutes,by:o.by,match:o.by.length>1?'both':o.by[0],site:first.site,date:first.date,shift:first.shift});
 }
 return [...pairs.values()].sort((a,b)=>String(b.date).localeCompare(String(a.date))||String(a.shift).localeCompare(String(b.shift),undefined,{numeric:true})||b.minutes-a.minutes||a.id.localeCompare(b.id));
}
// The words shown beside a trip of a pair that the filter on screen does not match.
export const OUTSIDE_FILTER='outside the filter (context)';
export const OVERLAP_MATCHES={driver:'Same driver',vehicle:'Same vehicle',both:'Same driver and vehicle'};
export const overlapSlotKey=p=>JSON.stringify([p.date,p.shift]);
// One line per site, or per date and shift, with the pairs in it. `rows` counts each trip row once (record and trip index)
// among the trips that match the filter; `context` counts the other trips of those pairs, outside the filter (R5).
export function summariseOverlaps(pairs,group){
 const keyOf=group==='site'?p=>p.site:overlapSlotKey,groups=new Map();
 for(const p of pairs){const key=keyOf(p);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(p);}
 const line=(key,list,extra)=>{const rows=new Set(),context=new Set();
  for(const p of list)for(const [trip,inside] of [[p.first,p.firstInFilter!==false],[p.second,p.secondInFilter!==false]])(inside?rows:context).add(trip.id);
  for(const id of rows)context.delete(id);
  return {id:group+':'+key,key,site:list[0]?.site||'',date:list[0]?.date||'',shift:list[0]?.shift||'',pairs:list.length,rows:rows.size,context:context.size,driver:list.filter(p=>p.match==='driver').length,vehicle:list.filter(p=>p.match==='vehicle').length,both:list.filter(p=>p.match==='both').length,
   longest:list.length?Math.max(...list.map(p=>p.minutes)):null,...extra};};
 const rows=[...groups.entries()].map(([key,list])=>line(key,list));
 if(group==='site')rows.sort((a,b)=>a.site.localeCompare(b.site));else rows.sort((a,b)=>String(b.date).localeCompare(String(a.date))||a.shift.localeCompare(b.shift,undefined,{numeric:true}));
 return {rows,total:line(null,pairs,{id:group+':total',total:true,site:'ALL SITES',date:'',shift:'ALL SHIFTS'})};
}

const keyOf={site:e=>e.site,shift:e=>JSON.stringify([e.date,e.shift]),category:e=>e.category,driver:e=>e.driverKey,door:e=>e.door,machine:e=>e.machine};
const OTHER={'load-unload':'unload-load','unload-load':'load-unload'};
// `bySite`: over All sites a driver, door or machine that worked at two sites is one line per site (owner, 16 Nov 2026:
// every All-sites list names the site of each line).
const keyFor=(group,bySite)=>bySite&&group!=='site'?e=>JSON.stringify([e.site,keyOf[group](e)]):keyOf[group];
export const groupKey=(group,entry,bySite=false)=>keyFor(group,bySite)(entry);
function counts(entries,mode){
 const c={timed:0,ok:0,b1:0,b2:0,b3:0,over:0,percent:null,longest:null,notJudged:0,combined:0,combinedTrips:0,overlapping:0,overlapPairs:0,[EXCEPTION_KEY]:0};const late=new Set(),pairs=new Set(),inView=new Set(entries.map(e=>e.id));
 for(const e of entries){const m=e[mode];if(!m.counted)continue;if(!m.band){c.notJudged++;if(m.combined){c.combined++;c.combinedTrips+=m.combined;}continue;}
  if(mode==='load-unload'&&e.overlaps?.length){c.overlapping++;for(const o of e.overlaps)if(newRulesApplyOn(e.date)||newRulesApplyOn(o.date)||inView.has(o.id))pairs.add(overlapPairId(e.id,o.id));}c.timed++;c[m.band]++;if(m.rawBand!==m.band)c[EXCEPTION_KEY]++;if(c.longest===null||m.minutes>c.longest)c.longest=m.minutes;if(m.band!=='ok'){c.over++;late.add(e.driverKey);}}
 // `overlapPairs` (R5): the pairs those rows are in, the same pairs the Overlaps view lists for this filter.
 c.percent=c.timed?Math.round(c.over/c.timed*1000)/10:null;c.driversLate=late.size;c.overlapPairs=pairs.size;
 // Delays of the same rows in the other timing, so one line shows everything against a driver.
 c.otherOver=entries.filter(e=>{const o=e[OTHER[mode]];return o.counted&&o.band&&o.band!=='ok';}).length;return c;
}
// One line per site, date and shift, driver, door or loading machine, with the count in each band. `total` is the line for all of them.
export function summarise(entries,mode,group,bySite=false){
 const groups=new Map(),keyOfEntry=keyFor(group,bySite);
 for(const e of entries){const key=keyOfEntry(e);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(e);}
 const rows=[...groups.entries()].map(([key,list])=>{const f=list[0];return {id:group+':'+key,key,site:f.site,date:f.date,shift:f.shift||'Not recorded',caliberId:f.caliberId||'ID not recorded',driver:f.driver||'Name not recorded',door:f.door,machine:f.machine,category:f.category,
  doors:[...new Set(list.map(e=>e.door))].join(', '),driverCount:new Set(list.map(e=>e.driverKey)).size,vehicleCount:new Set(list.map(e=>e.door)).size,...counts(list,mode)};}).filter(r=>r.timed+r.notJudged+r.otherOver>0);
 if(group==='site')rows.sort((a,b)=>a.site.localeCompare(b.site));
 else if(group==='shift')rows.sort((a,b)=>String(b.date).localeCompare(String(a.date))||a.shift.localeCompare(b.shift,undefined,{numeric:true}));
 else rows.sort((a,b)=>b.over-a.over||b.b3-a.b3||b.b2-a.b2||(b.longest??0)-(a.longest??0)||String(a.key).localeCompare(String(b.key)));
 const all=entries;
 return {rows,total:{id:group+':total',key:null,total:true,site:'ALL SITES',date:'',shift:'ALL SHIFTS',caliberId:'',driver:'TOTAL',door:'TOTAL',machine:'TOTAL',category:'ALL CATEGORIES',doors:'',driverCount:new Set(all.map(e=>e.driverKey)).size,vehicleCount:new Set(all.map(e=>e.door)).size,...counts(all,mode)}};
}
// The delayed trips (or gaps) behind one line, newest first. `band` keeps one band only; the exception key keeps the
// trips an exception time moved to a lower band, whether or not they are still a delay.
export function delayedEntries(entries,mode,band=''){
 return entries.filter(e=>{const m=e[mode];if(!m.counted||!m.band)return false;return band===EXCEPTION_KEY?m.rawBand!==m.band:m.band!=='ok'&&(!band||m.band===band);})
  .sort((a,b)=>String(b.date).localeCompare(String(a.date))||String(b.book).localeCompare(String(a.book))||Number(b.id.split('-').pop())-Number(a.id.split('-').pop()));
}
export function entryRemark(e){
 const notes=[];
 if(e.first)notes.push('First trip of the card: no gap before it');
 if(e.clockNote)notes.push(e.clockNote);
 if(e.estimated?.length)notes.push(`${e.estimated.map(word=>word[0].toUpperCase()+word.slice(1)).join(' and ')} time not written on the card: the 22-minute estimate is not counted, not judged`);
 const trip=e['load-unload'];
 if(trip.outOfOrder)notes.push(`Unloading ${e.unloadingTime} is after the next trip's loading ${e.nextLoadingTime}: a time on the card is misread or wrongly written, check the card, not judged`);
 if(trip.loadsEarly)notes.push(`Loading ${e.loadingTime} is before the trip above unloaded at ${e.previousUnloadingTime}: a time on the card is misread or wrongly written, check the card, not judged`);
 if(trip.combined)notes.push(`${trip.combined} trips written on one line (${e.loadingTime||'—'} to ${e.unloadingTime||'—'}${trip.minutes===null?'':', '+trip.minutes+' min in all'}): the time of each trip is not known, not judged`);
 if(!trip.band&&!trip.outside&&!trip.outOfOrder&&!trip.loadsEarly&&!trip.combined&&!e.estimated?.length)notes.push(trip.minutes===null?'Loading or unloading time not written: not judged':'Time is longer than a shift: check the times');
 if(!e.first&&!e['unload-load'].band)notes.push(e['unload-load'].loadsEarly?'Gap not judged: this loading is before the trip above unloaded':e['unload-load'].outside?'Gap not judged: a time is outside the shift':e['unload-load'].minutes===null?'Gap not judged: a time is not written':'Gap is longer than a shift: check the times');
 const ddmmyy=d=>/^\d{4}-\d{2}-\d{2}/.test(String(d))?d.slice(8,10)+'-'+d.slice(5,7)+'-'+d.slice(2,4):String(d||'');
 for(const o of e.overlaps||[])notes.push(`Overlaps ${o.minutes} min with ${o.book} trip ${o.sr} (${ddmmyy(o.date)} · ${o.shift||'shift not recorded'}, ${o.loadingTime} to ${o.unloadingTime}), ${o.by.length>1?'same driver and vehicle':'same '+o.by[0]}: check both papers`);
 for(const [mode,what] of [['load-unload','loading to unloading'],['unload-load','gap before this loading']]){const m=e[mode];
  // "Breakdown in Pulse REQ-1 16:01–17:14: 73 of 165 min not counted (gap before this loading)".
  if(m.bd>0)notes.push((m.bdStops||[]).map(s=>`Breakdown in Pulse${s.ref?' '+s.ref:''} ${s.from}–${s.to}: ${s.minutes} of ${m.rawMinutes} min not counted (${what})`).join(' + '));
  if(!(m.excepted>0))continue;
  // One part per approved rule that took minutes: "Blasting 06:00–07:00 (approved by Dhruv): 45 of 55 min not counted (…)".
  notes.push((m.stops||[]).map(s=>`${s.kind==='breakfast'?`Breakfast ${s.from}–${s.to} (fixed)`:`${reasonText(s)} ${s.from}–${s.to} (${s.kind==='vehicle'?'batch closed by':'approved by'} ${s.approverName})`}: ${s.minutes} of ${m.rawMinutes} min not counted (${what})`).join(' + '));}
 return notes.join(' · ');
}

// Approved exception time (owner, 13 Nov 2026; replaced the browser-only box on 4 Dec 2026). During blasting or breakfast
// every vehicle stands, and each of those trips showed as 30+ min. A site sets breakfast times and daily stops, and Dhruv or
// Mohit approve them by a Telegram OTP (shared/trip-exception-rules.mjs, server/routes/trip-exception*.mjs). The minutes of a
// trip or gap that fall inside an approved stop are not counted, and the band is judged on the minutes left. The report opens
// with them for everyone; the Standard view shows every trip as written. Nothing is kept in the browser.
const hhmm=value=>{const s=seconds(value);return s===null?'':String(Math.floor(s/3600)).padStart(2,'0')+':'+String(Math.floor(s%3600/60)).padStart(2,'0');};
const periodLength=(from,to)=>(minuteOfDay(to)-minuteOfDay(from)+1440)%1440;
// Minutes of [start, start+length] that fall inside any of the periods, on a 24-hour clock; overlapping periods count once.
function partsInside(start,length,periods){
 const end=start+length,parts=[];
 for(const p of periods)for(const turn of [-1440,0,1440]){const a=Math.max(start,p.start+turn),b=Math.min(end,p.start+p.length+turn);if(b>a)parts.push([a,b]);}
 return parts;
}
function minutesInside(start,length,periods){
 const parts=partsInside(start,length,periods);
 parts.sort((x,y)=>x[0]-y[0]);let total=0,reach=-Infinity;
 for(const [a,b] of parts){if(b<=reach)continue;total+=b-Math.max(a,reach);reach=b;}
 return total;
}
// The same entries, judged with the approved exception rules left out (shared/trip-exception-rules.mjs, rulesFromApproved:
// {kind 'breakfast'|'stop', site (canonical), shift 'I'|'II'|'III', date (stop) or since/until (breakfast), from, to, reason,
// approverName}). A rule applies to a trip of its own site, on a card of its own shift, dated its own date (a breakfast: from
// its `since` date up to, not including, its `until` date). A Day or Night card has no one shift, so it takes the rules of
// every shift of its site and date. A rule without a usable site, shift, date or time applies to nothing. An entry no rule
// touches is returned as it is. A time longer than a shift stays not judged: it is a wrongly written clock time, not a stop.
// What is left of [0, length] outside the parts [[from, to]] (minutes from the start of the timing), in order.
function freeParts(length,parts){const out=[];let at=0;for(const [a,b] of [...parts].sort((x,y)=>x[0]-y[0])){if(a>at)out.push([at,Math.min(a,length)]);at=Math.max(at,b);}if(at<length)out.push([at,length]);return out.filter(([a,b])=>b>a);}
const ruleApplies=(r,e)=>(r.date?r.date===e.date:r.since<=e.date&&(!r.until||e.date<r.until))&&(e.shiftCode==='Day'||e.shiftCode==='Night'||r.shift===e.shiftCode);
export function withExceptionTime(entries,rules,{keepParts=false}={}){
 const bySite=new Map(),byGap=new Map();
 for(const r of Array.isArray(rules)?rules:[]){
  if(r?.kind==='vehicle'){
   for(const match of r.matches){
    if(!byGap.has(match.id))byGap.set(match.id,[]);
    byGap.get(match.id).push({rule:r,match});
   }
   continue;
  }
  if(!r||typeof r!=='object'||!text(r.site)||!['I','II','III'].includes(r.shift)||!(text(r.date)||text(r.since)))continue;
  const from=hhmm(r.from),to=hhmm(r.to);if(!from||!to||from===to)continue;
  if(!bySite.has(r.site))bySite.set(r.site,[]);
  bySite.get(r.site).push({rule:{...r,date:text(r.date),since:text(r.since),until:text(r.until)},stop:{reason:text(r.reason),note:text(r.note),from,to,approverName:text(r.approverName),kind:r.kind==='breakfast'?'breakfast':'stop'},start:minuteOfDay(from),length:periodLength(from,to)});
 }
 if(!bySite.size&&!byGap.size)return entries;
 const siteKeys=new Map(),siteKey=name=>{if(!siteKeys.has(name))siteKeys.set(name,canonicalSiteName(name));return siteKeys.get(name);};
 return entries.map(e=>{
  const mine=(bySite.get(siteKey(e.site))||[]).filter(p=>ruleApplies(p.rule,e));
  const gap=e['unload-load'],specific=[];
  for(const {rule,match:m} of byGap.get(e.id)||[]){
   if(rule.site!==siteKey(e.site)||rule.date!==e.date||rule.shift!==e.shiftCode||m.vehicle!==e.vehicleKey||
      gap.at!==m.from*60000||gap.rawMinutes!==m.to-m.from)continue;
   const event=rule.events[m.event];
   specific.push({start:gap.start+m.start-m.from,length:m.until-m.start,stop:{kind:'vehicle',reason:event.reason,note:event.note,
    from:gapClock(m.start),to:gapClock(m.until),approverName:rule.approverName}});
  }
  if(!mine.length&&!specific.length)return e;
  let next=null;
  for(const mode of Object.keys(MODES)){
   const m=e[mode];if(!m.counted||!m.rawBand||m.start===null)continue;
   // Minutes already taken out as the vehicle's breakdown (withBreakdownTime) are not taken out a second time.
   const free=m.bdParts?.length?freeParts(m.rawMinutes,m.bdParts):[[0,m.rawMinutes]],left=round1(m.rawMinutes-(m.bd||0));
   const inside=periods=>round1(free.reduce((sum,[a,b])=>sum+minutesInside(m.start+a,b-a,periods),0));
   const applicable=mode==='unload-load'&&specific.length?mine.concat(specific):mine;
   const out=Math.min(left,inside(applicable));if(!(out>0))continue;
   // Each rule is credited with the minutes it adds to those of the rules before it, so overlapping rules count once.
   const stops=[];let before=0;
   applicable.forEach((p,i)=>{const upTo=Math.min(left,inside(applicable.slice(0,i+1))),added=round1(upTo-before);before=upTo;if(added>0)stops.push({...p.stop,minutes:added});});
   const minutes=round1(left-out);
   (next||(next={...e}))[mode]={...m,minutes,band:bandOf(minutes),excepted:out,stops,...(keepParts?{exceptionParts:partsInside(m.start,m.rawMinutes,applicable).map(([a,b])=>[a-m.start,b-m.start])}:{})};
  }
  return next||e;
 });
}

// The vehicle's own breakdown in Pulse is not a trip or a gap (29 Dec 2026, V-807 of Dudhichua East OB: a 165-minute gap
// held a 73-minute breakdown Pulse already counted; shared/tipper-breakdown.mjs). The minutes of a trip or gap inside a
// breakdown of the card's own vehicle are not counted, and the band is judged on the minutes left: `bd` the minutes,
// `bdStops` each breakdown with its clock times, `bdParts` where they sit in the timing. Run before withExceptionTime,
// which then leaves those minutes alone. The Standard view and a list Pulse did not give stay as written.
export function withBreakdownTime(entries,pulseBreakdowns,{assets=[],now=Date.now()}={}){
 const find=tipperBreakdowns(pulseBreakdowns,{assets,now});if(!find)return entries;
 return entries.map(e=>{
  const spans=find({site:e.site,assetId:e.vehicleKey?.startsWith('asset:')?e.vehicleKey.slice(6):'',door:e.door==='Not recorded'?'':e.door});
  if(!spans.length)return e;
  let next=null;
  for(const mode of Object.keys(MODES)){
   const m=e[mode];if(!m.counted||!m.rawBand||m.at===null||m.at===undefined)continue;
   const {parts,minutes:found}=breakdownInside(spans,m.at,m.at+m.rawMinutes*60000),bd=Math.min(m.rawMinutes,found);if(!(bd>0))continue;
   const minutes=round1(m.rawMinutes-bd);
   (next||(next={...e}))[mode]={...m,minutes,band:bandOf(minutes),bd,bdParts:parts.map(p=>[(p.from-m.at)/60000,(p.to-m.at)/60000]),
    bdStops:parts.map(p=>({ref:p.ref,reason:p.reason,from:indiaClock(p.from),to:indiaClock(p.to),minutes:round1((p.to-p.from)/60000)}))};
  }
  return next||e;
 });
}

// The panel under the Step headings: the approved stops that touch what is open. `rules` are the ones the answer applied;
// `site` is the site on screen ('' or the all-sites mark: every site), `slot` the date and shift line opened ({key} is
// JSON [date, shift name]; anything else, as All dates and shifts, is every date and shift). A breakfast touches a date from its
// `since` date up to, not including, its `until` date. A Day or Night card has no one shift, so it takes every shift of that date.
export function exceptionsTouching(rules,{site='',slot=null}={}){
 const wantSite=text(site)&&site!=='*'?canonicalSiteName(site):'';
 let date='',shift='';
 try{const [d,s]=JSON.parse(slot?.key);date=text(d);shift=normalizeCardShift(s);}catch{date='';}
 return (Array.isArray(rules)?rules:[]).filter(r=>{
  if(!r||typeof r!=='object')return false;
  if(wantSite&&r.site!==wantSite)return false;
  if(!date)return true;
  const sameShift=!shift||shift==='Day'||shift==='Night'||r.shift===shift;
  return r.kind==='breakfast'?sameShift&&r.since<=date&&(!r.until||date<r.until):r.date===date&&sameShift;
 });
}
// The reason with the site's note after it when there is one: "Other (pump check)". A breakfast is just "Breakfast".
function reasonText(r){const note=r.kind==='breakfast'?'':text(r.note);return (r.kind==='breakfast'?'Breakfast':text(r.reason))+(note?` (${note})`:'');}
// "Blasting 13:10–13:40 · approved by Dhruv"; a breakfast reads "Breakfast 09:00–09:30 · approved by Mohit".
export const exceptionStopText=r=>r.kind==='vehicle'?`${r.events.map(e=>e.reason).join(', ')} · ${r.matches.length} vehicle gaps · closed by ${r.approverName}`:`${reasonText(r)} ${hhmm(r.from)}–${hhmm(r.to)} · approved by ${text(r.approverName)}`;
const SHIFT_LABEL={I:'Shift A',II:'Shift B',III:'Shift C'};
const shortDate=d=>/^\d{4}-\d{2}-\d{2}/.test(String(d))?d.slice(8,10)+'-'+d.slice(5,7)+'-'+d.slice(2,4):text(d);
// Where it applies and when it was approved (IST), for the second half of a panel line.
export function exceptionStopWhere(r){
 const at=Date.parse(r.approvedAt),stamp=Number.isFinite(at)?new Date(at+330*60000).toISOString():'';
 return [text(r.siteLabel)||text(r.site),r.kind==='breakfast'?'from '+shortDate(r.since)+(r.until?' to '+shortDate(r.until):''):shortDate(r.date),SHIFT_LABEL[r.shift]||text(r.shift),
  stamp?'approved '+shortDate(stamp)+' '+stamp.slice(11,16):''].filter(Boolean).join(' · ');
}
// PR 210 kept each login's own exception times in the browser under this key (and removed the key with its last period).
// They are gone: the report no longer reads them, so each browser forgets them once, whoever was signed in. Returns how many.
export const OLD_EXCEPTION_KEY='caliber:trip-timing-exception:v1:';
export function forgetOldExceptionTimes(storage){
 try{
  const old=[];
  for(let i=0;i<storage.length;i++){const key=storage.key(i);if(typeof key==='string'&&key.startsWith(OLD_EXCEPTION_KEY))old.push(key);}
  for(const key of old)storage.removeItem(key);
  return old.length;
 }catch{return 0;}
}
