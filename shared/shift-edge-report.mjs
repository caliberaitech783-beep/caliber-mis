// Shift Start & End Loss (owner, 15 Dec 2026, on the Shift Chart of Dhoptala OC, 04-12-26 Shift A: "the last loading time
// of some of the machines is 12:40, some is 12:39, some is 12:30, and their shift closing time is 1 p.m.", "inefficiency
// report based on the first and last reported loading time ... versus the shift timing", "in some cases the shift timing
// can be 4 to 12", "for each machine ... and also shift wise, operator wise, ranking also should come"; Dashboard Sr 12).
//   late start  : the first loading of a machine in a shift, against the start of the shift
//   early start : a first loading before the shift starts. It is shown and takes nothing off the lost minutes.
//   early stop  : the end of the shift, against the last loading
//   lost minutes: late start + early stop, after breakdown in Pulse and approved exception time are taken out
// The shift timing is the one Loading Equipment-wise Report (Chart) already reads for the shift: the Shift Master start
// saved on its cards and their shift hours (shared/loading-machine-report.mjs, `axis`), so a 04:00 to 12:00 shift is
// judged against 04:00 and 12:00.
// The allowance, the split of the early stop by the tipper due back, the lost trips and the order of the rankings are the
// build's calls (docs/superpowers/specs/2026-12-15-shift-start-end-loss-design.md), not the owner's words: each is one
// constant or one function here.
// Pure rules only; the screen is src/shift-edge-report.jsx. It works on the machine shifts of the same download as
// Loading (Chart) and asks the server nothing.
import {mergePeriods,clockAt} from './loading-machine-report.mjs';
import {exceptionPeriods} from './shift-chart-report.mjs';
import {cardOnShiftClock} from './shift-clock.mjs';
import {isUnloadingOnlyTrip} from './trip-card-rules.mjs';
import {minutesBetween,DOUBTFUL_MINUTES} from './trip-timing-report.mjs';
import {driverIdentityKey} from './driver-identity.mjs';
import {secondOperatorOf} from './one-elb-card-per-person.mjs';

// Minutes at each end of the shift that are shown but not coloured red, and not counted as "above the allowance".
export const EDGE_ALLOWANCE=10;
// A tipper is due back at the machine this long after its usual empty run from the dump.
export const RETURN_ALLOWANCE=5;
// Timed tipper returns a machine shift needs for a usual return of its own; with fewer, the usual return of its shift.
export const MIN_RETURNS=3;
// The loading rate of a machine is read between its first and last loading when they are at least this far apart.
export const MIN_RATE_MINUTES=60;
// An approved exception time that starts up to this long before the shift still belongs to it (as a loading does).
const EARLY=90;

const text=v=>String(v??'').trim();
const round1=n=>Math.round((n+Number.EPSILON)*10)/10;
const overlap=(spans,from,to)=>{let m=0;for(const p of spans)m+=Math.max(0,Math.min(to,p.to)-Math.max(from,p.from));return m;};
const median=values=>{const s=[...values].sort((a,b)=>a-b);return !s.length?null:s.length%2?s[(s.length-1)/2]:(s[s.length/2-1]+s[s.length/2])/2;};
const returnsOf=entry=>(entry.lines||[]).map(l=>l.to?.waited).filter(v=>Number.isFinite(v)&&v>0);
export const toneOf=minutes=>minutes>EDGE_ALLOWANCE?'red':minutes>0?'orange':'green';

// Every trip row of the tipper cards that carries a loading, by card and row: the minutes from its loading to its unloading
// (null when a time is missing or wrongly written) and whether the same card has a later loading. A tipper with a later
// loading went on working; one without is free once it has unloaded.
export function tripIndex(records){
 const out=new Map();
 for(const r of Array.isArray(records)?records:[]){
  if(!r||r.kind!=='vehicle')continue;
  const rows=cardOnShiftClock(r).trips||[];let later=false;
  for(let i=rows.length-1;i>=0;i--){
   const t=rows[i];if(isUnloadingOnlyTrip(t))continue;
   const haul=r.timeMode==='without'||t.outsideShift?null:minutesBetween(t.loadingTime,t.unloadingTime);
   out.set(String(r.id)+'-'+i,{haul:haul!==null&&haul>0&&haul<=DOUBTFUL_MINUTES?haul:null,later});
   later=true;
  }
 }
 return out;
}
// The operators written on the ELB cards of a machine shift, each once, as every report counts a person.
function operatorsOf(entry,cardById){
 const seen=new Map();
 for(const id of entry.cardIds||[]){
  const r=cardById.get(String(id));if(!r)continue;
  const second=secondOperatorOf(r);
  for(const who of [{id:r.caliberId,name:r.employeeName},...(second?[{id:second.caliberId||second.id,name:second.name}]:[])]){
   if(!text(who.id)&&!text(who.name))continue;
   const key=driverIdentityKey(who.id,who.name,id,entry.date);
   if(!seen.has(key))seen.set(key,{key,caliberId:text(who.id),name:text(who.name)||'Name not recorded'});
  }
 }
 return [...seen.values()];
}

// One line per machine shift. `entries`: machineShifts() of the download; `records`: its cards (for the tipper due back and
// the operators); `rules`: its approved exception times.
export function edgeLines(entries,{records=[],rules=[]}={}){
 const list=Array.isArray(entries)?entries:[],trips=tripIndex(records);
 const cardById=new Map((Array.isArray(records)?records:[]).filter(r=>r&&r.kind==='equipment').map(r=>[String(r.id),r]));
 // The usual return of a whole shift, for a machine with too few timed returns of its own.
 const slotReturns=new Map();
 for(const e of list){if(!slotReturns.has(e.slotKey))slotReturns.set(e.slotKey,[]);slotReturns.get(e.slotKey).push(...returnsOf(e));}
 const periodsOf=new Map();
 const periods=e=>{if(!periodsOf.has(e.slotKey))periodsOf.set(e.slotKey,exceptionPeriods(rules,e));return periodsOf.get(e.slotKey);};
 return list.map(e=>{
  const timed=(e.lines||[]).length,known=Boolean(e.axis?.known),operators=operatorsOf(e,cardById);
  const head={id:e.id,slotKey:e.slotKey,machineKey:e.machineKey,site:e.site,date:e.date,shift:e.shift,shiftCode:e.shiftCode,stage:e.stage,door:e.door,machineName:e.machineName,category:e.category,
   operator:e.operator,operators,state:e.state,statusLabel:e.statusLabel,trips:e.trips,hours:e.hours,loadings:timed,untimed:e.notJudged||0,firstLoading:e.firstLoading,lastLoading:e.lastLoading,
   shiftFrom:known?clockAt(e.axis.start,0):'',shiftTo:known?clockAt(e.axis.start,e.axis.minutes):''};
  const reason=e.state!=='running'?e.statusLabel:!known?'Shift timing not known':!timed?'No loading with a time':(e.notJudged||0)>timed?'Most loadings have no time':'';
  if(reason)return {...head,judged:false,reason,earlyStart:null,lateStart:null,earlyStop:null,lost:null,noTipper:null,counted:null,bdOut:null,exceptionOut:null,lostTrips:null,splitKnown:false,dueClock:'',dueDoor:''};
  const first=e.lines[0].to.off,last=e.lines.at(-1).to.off,shiftMinutes=e.axis.minutes;
  const down=mergePeriods(e.bdPeriods||[]);
  const excepted=periods(e).map(p=>{let from=(p.start-e.axis.start+1440)%1440;if(from>=1440-EARLY)from-=1440;return {from,to:from+p.length};});
  const out=mergePeriods([...down,...excepted]);
  // What is left of [from, to] after breakdown and exception time, with the minutes of each taken out. A minute in both counts as breakdown.
  const left=(from,to)=>{if(to<=from)return {minutes:0,bd:0,exception:0};const all=overlap(out,from,to),bd=overlap(down,from,to);return {minutes:Math.max(0,to-from-all),bd,exception:all-bd};};
  const late=left(0,Math.max(0,first)),stop=left(Math.min(last,shiftMinutes),shiftMinutes);
  // The tipper due back first after the last loading: of the tippers this machine loaded that were not loaded again in
  // the shift, the earliest unloading + usual return + allowance. Until then the machine had no tipper to load.
  const own=returnsOf(e),usual=own.length>=MIN_RETURNS?median(own):median(slotReturns.get(e.slotKey)||[]);
  let due=null,dueDoor='';
  if(stop.minutes>0&&usual!==null)for(const l of e.lines){
   const t=trips.get(l.to.recordId+'-'+l.to.row);if(!t||t.later||t.haul===null)continue;
   const at=l.to.off+t.haul+usual+RETURN_ALLOWANCE;
   if(at>last&&(due===null||at<due)){due=at;dueDoor=l.to.door;}
  }
  const noTipper=due===null?0:Math.min(stop.minutes,left(last,Math.min(due,shiftMinutes)).minutes);
  const lost=late.minutes+stop.minutes,span=last-first-overlap(down,first,last);
  const rate=span>=MIN_RATE_MINUTES&&e.trips>0?e.trips/(span/60):null;
  return {...head,judged:true,reason:'',earlyStart:round1(Math.max(0,-first)),lateStart:round1(late.minutes),earlyStop:round1(stop.minutes),afterEnd:round1(Math.max(0,last-shiftMinutes)),lost:round1(lost),
   noTipper:round1(noTipper),counted:round1(lost-noTipper),bdOut:round1(late.bd+stop.bd),exceptionOut:round1(late.exception+stop.exception),
   splitKnown:stop.minutes>0?due!==null:true,dueClock:due!==null&&due<shiftMinutes?clockAt(e.axis.start,due):'',dueDoor:due!==null&&due<shiftMinutes?dueDoor:'',usualReturn:usual===null?null:round1(usual),
   tripsPerHour:rate===null?null:round1(rate),lostTrips:rate===null?null:round1(lost*rate/60)};
 });
}

const worstFirst=(a,b)=>b.counted-a.counted||b.lost-a.lost||b.earlyStop-a.earlyStop||String(a.door).localeCompare(String(b.door),undefined,{numeric:true});
// The machines of ONE shift: the judged ones worst first with a rank, then the ones not judged.
export function rankEdgeShift(lines){
 const list=Array.isArray(lines)?lines:[];
 const ranked=list.filter(l=>l.judged).sort(worstFirst).map((l,i)=>({...l,rank:i+1}));
 return [...ranked,...list.filter(l=>!l.judged).map(l=>({...l,rank:null}))];
}

// The figures of a set of machine shifts added up. The averages are per judged machine shift.
export function edgeTotals(lines){
 const t={machineShifts:lines.length,judged:0,notJudged:0,earlyStart:0,lateStart:0,earlyStop:0,lost:0,noTipper:0,counted:0,bdOut:0,exceptionOut:0,lostTrips:0,lateAbove:0,stopAbove:0,onTime:0,worst:null};
 for(const l of lines){
  if(!l.judged){t.notJudged++;continue;}
  t.judged++;for(const key of ['earlyStart','lateStart','earlyStop','lost','noTipper','counted','bdOut','exceptionOut'])t[key]+=l[key];
  t.lostTrips+=l.lostTrips||0;
  const late=l.lateStart>EDGE_ALLOWANCE,early=l.earlyStop>EDGE_ALLOWANCE;
  if(late)t.lateAbove++;if(early)t.stopAbove++;if(!late&&!early)t.onTime++;
  if(!t.worst||l.counted>t.worst.counted)t.worst={date:l.date,shift:l.shift,door:l.door,counted:l.counted};
 }
 for(const key of ['earlyStart','lateStart','earlyStop','lost','noTipper','counted','bdOut','exceptionOut','lostTrips'])t[key]=round1(t[key]);
 const per=key=>t.judged?round1(t[key]/t.judged):null;
 return {...t,avgLate:per('lateStart'),avgStop:per('earlyStop'),avgCounted:per('counted')};
}
const grouped=(lines,keysOf)=>{const groups=new Map();for(const l of lines)for(const [key,head] of keysOf(l)){if(!groups.has(key))groups.set(key,{head,list:[]});groups.get(key).list.push(l);}return groups;};
const byWorstAverage=(a,b)=>(b.avgCounted??-1)-(a.avgCounted??-1)||b.counted-a.counted||b.judged-a.judged||String(a.label).localeCompare(String(b.label),undefined,{numeric:true});
const ranks=rows=>{let n=0;return rows.sort(byWorstAverage).map(r=>({...r,rank:r.judged?++n:null}));};
const total=(id,label,lines)=>({id,total:true,label,rank:null,...edgeTotals(lines)});

// Step 1: one line per site.
export function edgeSites(lines){
 const rows=[...grouped(lines,l=>[[l.site,{site:l.site}]])].map(([key,g])=>({id:'site:'+key,key,label:key,...g.head,...edgeTotals(g.list)})).sort((a,b)=>a.site.localeCompare(b.site));
 return {rows,total:{...total('site:total','ALL SITES',lines),site:'ALL SITES'}};
}
// Step 2: one line per site, date and shift, newest first.
export function edgeSlots(lines){
 return [...grouped(lines,l=>[[l.slotKey,{site:l.site,date:l.date,shift:l.shift,stage:l.stage}]])].map(([key,g])=>({id:'slot:'+key,key,...g.head,...edgeTotals(g.list)}))
  .sort((a,b)=>String(b.date).localeCompare(String(a.date))||a.shift.localeCompare(b.shift,undefined,{numeric:true}));
}
// The three rankings over the dates, the worst average on top: by operator (a shift with two operators on the machine
// counts to both, because the cards do not say who loaded first or last), by machine, and by shift (Shift A, B, C).
export function edgeRanking(lines,by){
 const keysOf={
  operator:l=>l.operators.map(o=>[l.site+'\n'+o.key,{site:l.site,label:o.name,caliberId:o.caliberId}]),
  machine:l=>[[l.site+'\n'+l.machineKey,{site:l.site,label:l.door,machineName:l.machineName,category:l.category}]],
  shift:l=>[[l.site+'\n'+l.shift,{site:l.site,label:l.shift}]]}[by];
 const rows=[...grouped(lines,keysOf)].map(([key,g])=>({id:by+':'+key,key,...g.head,doors:[...new Set(g.list.map(l=>l.door))],lines:g.list,...edgeTotals(g.list)}));
 // A machine shift with no ELB card names no operator: it is in no operator line, and the total says how many there are.
 const unnamed=by==='operator'?lines.filter(l=>l.judged&&!l.operators.length).length:0;
 return {rows:ranks(rows),total:{...total(by+':total','TOTAL',lines),site:'',unnamed},unnamed};
}
