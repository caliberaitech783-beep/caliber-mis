// Shift Loss & Tipper Match (dashboard Sr 12). Owner, 15 Dec 2026, on the Shift Chart of Dhoptala OC, 04-12-26 Shift A:
// "the last loading time of some of the machines is 12:40, some is 12:39, some is 12:30, and their shift closing time is
// 1 p.m.", "inefficiency report based on the first and last reported loading time ... versus the shift timing", "in some
// cases the shift timing can be 4 to 12", "for each machine ... and also shift wise, operator wise, ranking also should
// come"; then, with his corrected Tipper Match proposal: "make this complete one in fresh called serial number 12".
// One report gives the whole shift of every loading machine. Every minute of the shift is in exactly one line:
//   loading            : the gaps between two loadings of up to IDLE_LIMIT minutes
//   late start         : shift start to the first loading
//   early stop         : last loading to shift end, split at the tipper due back first (no tipper due / tipper due)
//   idle stop          : a gap of more than IDLE_LIMIT minutes, split at the tipper due first: before it the machine was
//                        short of tippers, after it a tipper was due and was not loaded; the part inside a stop common
//                        to most machines of the shift is its own line
//   breakdown, exception: breakdown in Pulse and approved exception time, taken out of all of the above first
// and the tipper match of the proposal: usual return, loading interval, tipper cycle, tippers attached, match factor,
// tippers needed, tipper queue and tippers waiting for a machine in breakdown. The tipper cycle of the match factor takes
// the fastest quarter of the returns, not the middle one (owner, 16 Dec 2026), so tippers that queue do not hide themselves.
// The shift timing is the one Loading Equipment-wise Report (Chart) already reads for the shift: the Shift Master start
// saved on its cards and their shift hours (shared/loading-machine-report.mjs, `axis`), so a 04:00 to 12:00 shift is
// judged against 04:00 and 12:00.
// The allowances, the bands, the lost trips, how a tipper is counted as attached and the order of the rankings are the
// build's calls or the proposal's "proposed" values (docs/superpowers/specs/2026-12-15-shift-start-end-loss-design.md),
// not the owner's rulings: each is one constant or one function here.
// Pure rules only; the screen is src/shift-edge-report.jsx. It works on the machine shifts of the same download as
// Loading (Chart) and asks the server nothing.
import {mergePeriods,clockAt,IDLE_LIMIT} from './loading-machine-report.mjs';
import {exceptionPeriods,rankShift} from './shift-chart-report.mjs';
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
// A machine shift gets a match factor only with this many timed loadings (proposal, rule 8).
export const MIN_MATCH_LOADINGS=10;
// Match factor bands (proposal, "proposed"): matched inside MATCHED, amber up to NEAR, red outside.
export const MATCHED=[0.95,1.10];
export const NEAR=[0.85,1.25];
// A tipper loaded more than this long after an idle stop ended is not looked at for that stop.
const LOOK_AHEAD=180;
// An approved exception time that starts up to this long before the shift still belongs to it (as a loading does).
const EARLY=90;

const text=v=>String(v??'').trim();
const round1=n=>Math.round((n+Number.EPSILON)*10)/10;
const overlap=(spans,from,to)=>{let m=0;for(const p of spans)m+=Math.max(0,Math.min(to,p.to)-Math.max(from,p.from));return m;};
const median=values=>{const s=[...values].sort((a,b)=>a-b);return !s.length?null:s.length%2?s[(s.length-1)/2]:(s[s.length/2-1]+s[s.length/2])/2;};
// The fastest quarter of a set of times: the time a quarter of them were as quick as, or quicker than (owner, 16 Dec 2026:
// "Use the fastest quarter of returns for the match factor"). A tipper that queued at the machine took longer than this,
// so the queue does not stretch the tipper cycle the match factor is worked out with.
export const fastestQuarter=values=>{const s=[...values].sort((a,b)=>a-b);return s.length?s[Math.ceil(s.length/4)-1]:null;};
// A tipper's own breakdown in Pulse is not part of its return (29 Dec 2026): the minutes of a wait the tipper was in the
// workshop (`tipperBd`, shared/loading-machine-report.mjs) are taken out of the returns, the queue and when it is due.
const returnsOf=entry=>(entry.lines||[]).map(l=>Number.isFinite(l.to?.waited)?l.to.waited-(l.to.tipperBd||0):null).filter(v=>Number.isFinite(v)&&v>0);
// When a tipper due at `due` (minutes of the shift) is really due: later by each breakdown of its own that began before then.
// What is left of [from, to] outside the periods, as periods.
function outside(from,to,periods){const out=[];let at=from;for(const p of mergePeriods(periods)){if(p.to<=at)continue;if(p.from>=to)break;if(p.from>at)out.push({from:at,to:p.from});at=Math.max(at,p.to);}if(at<to)out.push({from:at,to});return out;}
const dueAfterBreakdown=(due,loading,spans)=>{for(const p of spans||[]){if(loading.off+p.from<due)due+=p.to-p.from;}return due;};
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

const free=(spans,from,to)=>to>from?Math.max(0,to-from-overlap(spans,from,to)):0;
// Breakdown and approved exception time of a machine shift as minutes from its shift start. `down`: breakdown;
// `out`: both, merged, so a minute in both is taken out once (as breakdown).
function hardOf(e,periods){
 const down=mergePeriods(e.bdPeriods||[]);
 const excepted=periods.map(p=>{let from=(p.start-e.axis.start+1440)%1440;if(from>=1440-EARLY)from-=1440;return {from,to:from+p.length};});
 return {down,out:mergePeriods([...down,...excepted])};
}
// The gaps of up to IDLE_LIMIT minutes between two loadings (breakdown and exception taken out): the machine loading one tipper after another.
const quickGaps=(e,out)=>(e.lines||[]).slice(1).map((l,i)=>free(out,e.lines[i].to.off,l.to.off)).filter(m=>m>0&&m<=IDLE_LIMIT);
export const matchTone=factor=>factor===null||factor===undefined?'none':factor>=MATCHED[0]&&factor<=MATCHED[1]?'green':factor>=NEAR[0]&&factor<=NEAR[1]?'orange':'red';
export const matchVerdict=factor=>factor===null||factor===undefined?'':factor<MATCHED[0]?'Too few tippers':factor>MATCHED[1]?'Too many tippers':'Matched';
const NOT_JUDGED={earlyStart:null,lateStart:null,earlyStop:null,lost:null,noTipper:null,stopDue:null,counted:null,bdOut:null,exceptionOut:null,lostTrips:null,splitKnown:false,dueClock:'',dueDoor:'',
 shiftMinutes:null,loading:null,idleShort:null,idleDue:null,idleUnknown:null,idleCommon:null,bd:null,exception:null,operatorMin:null,supplyMin:null,avoidable:null,queue:null,bdWait:null,idleStops:null,
 interval:null,haul:null,quickReturn:null,cycle:null,attached:null,matchFactor:null,needed:null,verdict:'',matchReason:'',tipperCount:null,stops:[],tippers:[],segments:[]};

// One line per machine shift. `entries`: machineShifts() of the download; `records`: its cards (for the tipper due back and
// the operators); `rules`: its approved exception times.
export function edgeLines(entries,{records=[],rules=[]}={}){
 const list=Array.isArray(entries)?entries:[],trips=tripIndex(records);
 const cardById=new Map((Array.isArray(records)?records:[]).filter(r=>r&&r.kind==='equipment').map(r=>[String(r.id),r]));
 const bySlot=new Map();
 for(const e of list){if(!bySlot.has(e.slotKey))bySlot.set(e.slotKey,[]);bySlot.get(e.slotKey).push(e);}
 // What a whole shift gives its machines: the approved exception times, the stops common to most machines, the usual
 // return and loading interval for a machine with too few of its own, and every tipper card's timed loadings in the shift.
 const facts=new Map();
 for(const [key,group] of bySlot){
  const periods=exceptionPeriods(rules,group[0]),cards=new Map(),returns=[],quick=[];
  for(const e of group){
   returns.push(...returnsOf(e));if(e.axis?.known)quick.push(...quickGaps(e,hardOf(e,periods).out));
   for(const l of e.lines||[]){const c=cards.get(l.to.recordId)||{n:0,lo:l.to.off,hi:l.to.off};c.n++;c.lo=Math.min(c.lo,l.to.off);c.hi=Math.max(c.hi,l.to.off);cards.set(l.to.recordId,c);}
  }
  facts.set(key,{periods,cards,usual:median(returns),quick:fastestQuarter(returns),interval:median(quick),common:rankShift(group,rules).common.map(c=>({from:c.from,to:c.to}))});
 }
 return list.map(e=>{
  const timed=(e.lines||[]).length,known=Boolean(e.axis?.known),operators=operatorsOf(e,cardById),slot=facts.get(e.slotKey);
  const head={id:e.id,slotKey:e.slotKey,machineKey:e.machineKey,site:e.site,date:e.date,shift:e.shift,shiftCode:e.shiftCode,stage:e.stage,door:e.door,machineName:e.machineName,category:e.category,
   operator:e.operator,operators,state:e.state,statusLabel:e.statusLabel,trips:e.trips,hours:e.hours,loadings:timed,untimed:e.notJudged||0,firstLoading:e.firstLoading,lastLoading:e.lastLoading,
   shiftFrom:known?clockAt(e.axis.start,0):'',shiftTo:known?clockAt(e.axis.start,e.axis.minutes):''};
  const reason=e.state!=='running'?e.statusLabel:!known?'Shift timing not known':!timed?'No loading with a time':(e.notJudged||0)>timed?'Most loadings have no time':'';
  if(reason)return {...head,...NOT_JUDGED,judged:false,reason};
  const S=e.axis.minutes,start=e.axis.start,clamp=v=>Math.min(S,Math.max(0,v)),clock=at=>clockAt(start,at);
  const offs=e.lines.map(l=>l.to.off),first=offs[0],last=offs.at(-1);
  const {down,out}=hardOf(e,slot.periods),soft=mergePeriods([...out,...slot.common]);
  // What is left of [from, to] after breakdown and exception time, with the minutes of each taken out. A minute in both counts as breakdown.
  const left=(from,to)=>{if(to<=from)return {minutes:0,bd:0,exception:0};const all=overlap(out,from,to),bd=overlap(down,from,to);return {minutes:Math.max(0,to-from-all),bd,exception:all-bd};};
  const late=left(0,clamp(first)),stop=left(clamp(last),S);
  const own=returnsOf(e),usual=own.length>=MIN_RETURNS?median(own):slot.usual,quickReturn=own.length>=MIN_RETURNS?fastestQuarter(own):slot.quick;
  // The tipper due back first after the last loading: of the tippers this machine loaded that were not loaded again in
  // the shift, the earliest unloading + usual return + allowance. Until then the machine had no tipper to load.
  let due=null,dueDoor='';
  if(stop.minutes>0&&usual!==null)for(const l of e.lines){
   const t=trips.get(l.to.recordId+'-'+l.to.row);if(!t||t.later||t.haul===null)continue;
   const at=dueAfterBreakdown(l.to.off+t.haul+usual+RETURN_ALLOWANCE,l.to,l.to.tipperDownAfter);
   if(at>last&&(due===null||at<due)){due=at;dueDoor=l.to.door;}
  }
  const tailCut=due===null?clamp(last):clamp(due);
  const noTipper=due===null?0:Math.min(stop.minutes,left(clamp(last),tailCut).minutes);
  const lost=late.minutes+stop.minutes,span=last-first-overlap(down,first,last);
  const rate=span>=MIN_RATE_MINUTES&&e.trips>0?e.trips/(span/60):null;
  // ---- The gaps between the loadings: loading, or an idle stop split at the tipper due first ----
  const stops=[],idleSpans=[],quick=[],paint=[];let loading=0,idleShort=0,idleDue=0,idleUnknown=0,idleCommon=0;
  const stopRow=(kind,a,b,parts,to)=>{const taken=left(a,b);return {id:e.id+'|stop|'+stops.length,kind,fromClock:clock(a),toClock:clock(b),minutes:round1(taken.minutes),short:0,due:0,unknown:0,common:0,...parts,bd:round1(taken.bd),exception:round1(taken.exception),
   door:to?.door||'',driver:to?.driver||'',recordId:to?.recordId||''};};
  if(late.minutes>0)stops.push(stopRow('Late start',0,clamp(first),{due:round1(late.minutes),dueClock:'',dueDoor:''},e.lines[0].to));
  paint.push({from:0,to:clamp(first),kind:'late'});
  for(let i=1;i<e.lines.length;i++){
   const a=clamp(offs[i-1]),b=clamp(offs[i]);if(b<=a)continue;
   const net=free(out,a,b);
   if(net<=IDLE_LIMIT){loading+=net;if(net>0)quick.push(net);continue;}
   // The tipper due first: of the tippers loaded when the stop ended or after it that had unloaded before it ended,
   // the earliest unloading + usual return + allowance.
   let at=null,door='';const waiting=[];
   if(usual!==null)for(let k=i;k<e.lines.length&&offs[k]-offs[i]<=LOOK_AHEAD;k++){
    const t=e.lines[k].to;if(t.waited===null||t.waited===undefined)continue;
    const unloaded=t.off-t.waited;if(unloaded>=offs[i])continue;
    const expected=unloaded+usual+RETURN_ALLOWANCE;if(at===null||expected<at){at=expected;door=t.door;}
    waiting.push({expected,down:(t.tipperDown||[]).map(p=>({from:t.off+p.from,to:t.off+p.to}))});
   }
   const cut=at===null?null:Math.min(b,Math.max(a,at)),common=net-free(soft,a,b);
   let short=cut===null?0:free(soft,a,cut),after=cut===null?0:free(soft,cut,b);const unknown=cut===null?free(soft,a,b):0;
   // A tipper in breakdown in Pulse is not a tipper due (29 Dec 2026): the stop is the machine's side only while a tipper
   // was due and not in the workshop; the rest of it is short of tippers.
   if(cut!==null&&waiting.some(w=>w.down.length)){
    const due=mergePeriods(waiting.flatMap(w=>outside(Math.max(a,w.expected),b,w.down)));
    after=due.reduce((sum,p)=>sum+free(soft,p.from,p.to),0);short=free(soft,a,b)-after;
   }
   idleShort+=short;idleDue+=after;idleUnknown+=unknown;idleCommon+=common;idleSpans.push({from:a,to:b});
   stops.push(stopRow('Idle stop',a,b,{short:round1(short),due:round1(after),unknown:round1(unknown),common:round1(common),dueClock:at!==null&&at<b?clock(Math.max(a,at)):'',dueDoor:at!==null&&at<b?door:''},e.lines[i].to));
   if(cut===null)paint.push({from:a,to:b,kind:'unknown'});else paint.push({from:a,to:cut,kind:'short'},{from:cut,to:b,kind:'due'});
  }
  if(stop.minutes>0)stops.push(stopRow('Early stop',clamp(last),S,{short:round1(noTipper),due:round1(stop.minutes-noTipper),dueClock:due!==null&&due<S?clock(due):'',dueDoor:due!==null&&due<S?dueDoor:''},null));
  paint.push({from:clamp(last),to:tailCut,kind:'stopno'},{from:tailCut,to:S,kind:'stopdue'});
  const bd=overlap(down,0,S),exception=overlap(out,0,S)-bd;
  // ---- Tipper match (the proposal's figures) ----
  const interval=quick.length>=MIN_RETURNS?median(quick):slot.interval;
  const haul=median(e.lines.map(l=>trips.get(l.to.recordId+'-'+l.to.row)?.haul).filter(v=>Number.isFinite(v)));
  // The tipper cycle of the match factor: the usual loading-to-unloading time + the fastest-quarter return. The usual
  // return (the middle one) stays the rule for when a tipper is due and for the queue.
  const cycle=haul!==null&&quickReturn!==null?haul+quickReturn:null;
  // Queue: a tipper that came back later than its usual return + allowance while the machine went on loading others.
  // The minutes of that wait inside a breakdown of the machine are "waiting for machine in BD"; the minutes inside an
  // idle stop, an exception time or before the first loading are neither (the idle stop already holds them).
  const busyNot=mergePeriods([...soft,...idleSpans,{from:-LOOK_AHEAD*8,to:first}]);
  const byCard=new Map();
  for(const l of e.lines){
   const t=l.to;if(!byCard.has(t.recordId))byCard.set(t.recordId,{id:e.id+'|tipper|'+t.recordId,recordId:t.recordId,door:t.door,driver:t.driver||'Name not recorded',here:0,queue:0,bdWait:0});
   const card=byCard.get(t.recordId);card.here++;
   if(usual===null||t.waited===null||t.waited===undefined)continue;
   const excess=t.waited-(t.tipperBd||0)-usual-RETURN_ALLOWANCE;if(excess<=0)continue;
   card.queue+=free(busyNot,t.off-excess,t.off);card.bdWait+=overlap(down,t.off-excess,t.off);
  }
  // Tippers attached: each tipper by the share of its timed loadings of the shift that were at this machine, and by the
  // part of the machine's loading time (first to last loading, plus one round) it was on the round.
  let attached=0;
  const tippers=[...byCard.values()].map(c=>{
   const all=slot.cards.get(c.recordId),present=cycle===null?1:Math.min(1,(all.hi-all.lo+cycle)/(last-first+cycle)),share=c.here/all.n*present;
   attached+=share;
   return {...c,all:all.n,share:round1(share*10)/10,queue:round1(c.queue),bdWait:round1(c.bdWait)};
  }).sort((a,b)=>b.queue-a.queue||b.here-a.here||String(a.door).localeCompare(String(b.door),undefined,{numeric:true}));
  const matchReason=timed<MIN_MATCH_LOADINGS?'Fewer than '+MIN_MATCH_LOADINGS+' timed loadings':e.stage==='vlb_open'?'VLB still open':interval===null?'Loading interval not known':cycle===null?'Tipper cycle not known':'';
  const matchFactor=matchReason?null:Math.round(attached*interval/cycle*100)/100;
  // ---- The shift as a strip of minutes, for the bar on the screen ----
  const cells=new Array(Math.ceil(S)).fill('load');
  const fill=(from,to,kind,only)=>{for(let m=Math.max(0,Math.round(from));m<Math.min(cells.length,Math.round(to));m++)if(!only||only.has(cells[m]))cells[m]=kind;};
  for(const p of paint)fill(p.from,p.to,p.kind);
  const idleKinds=new Set(['short','due','unknown']);
  for(const p of slot.common)fill(p.from,p.to,'common',idleKinds);
  for(const p of out)fill(p.from,p.to,'exception');
  for(const p of down)fill(p.from,p.to,'bd');
  const segments=[];
  cells.forEach((kind,m)=>{const prev=segments.at(-1);if(prev&&prev.kind===kind)prev.to=m+1;else segments.push({kind,from:m,to:m+1});});
  for(const g of segments){g.minutes=g.to-g.from;g.fromClock=clock(g.from);g.toClock=clock(g.to);}
  const stopDue=stop.minutes-noTipper,operatorMin=late.minutes+stopDue+idleDue,supplyMin=noTipper+idleShort;
  return {...head,judged:true,reason:'',earlyStart:round1(Math.max(0,-first)),lateStart:round1(late.minutes),earlyStop:round1(stop.minutes),afterEnd:round1(Math.max(0,last-S)),lost:round1(lost),
   noTipper:round1(noTipper),stopDue:round1(stopDue),counted:round1(lost-noTipper),bdOut:round1(late.bd+stop.bd),exceptionOut:round1(late.exception+stop.exception),
   splitKnown:stop.minutes>0?due!==null:true,dueClock:due!==null&&due<S?clock(due):'',dueDoor:due!==null&&due<S?dueDoor:'',usualReturn:usual===null?null:round1(usual),quickReturn:quickReturn===null?null:round1(quickReturn),
   tripsPerHour:rate===null?null:round1(rate),lostTrips:rate===null?null:round1(lost*rate/60),
   shiftMinutes:round1(S),loading:round1(loading),idleShort:round1(idleShort),idleDue:round1(idleDue),idleUnknown:round1(idleUnknown),idleCommon:round1(idleCommon),bd:round1(bd),exception:round1(exception),
   operatorMin:round1(operatorMin),supplyMin:round1(supplyMin),avoidable:round1(operatorMin+supplyMin+idleUnknown),idleStops:idleSpans.length,
   queue:round1(tippers.reduce((s,t)=>s+t.queue,0)),bdWait:round1(tippers.reduce((s,t)=>s+t.bdWait,0)),
   interval:interval===null?null:round1(interval),haul:haul===null?null:round1(haul),cycle:cycle===null?null:round1(cycle),tipperCount:tippers.length,attached:round1(attached),
   matchFactor,needed:matchReason?null:Math.max(1,Math.round(cycle/interval)),verdict:matchVerdict(matchFactor),matchReason,stops,tippers,segments};
 });
}

// The tipper moves the match factors of ONE shift point to: one tipper from a machine with too many to a machine with
// too few, when the move brings both nearer to 1. It is a figure to consider, not an order: the cards do not say where
// the faces and the dumps are.
export function moveSuggestions(lines,limit=3){
 const matched=(Array.isArray(lines)?lines:[]).filter(l=>l.judged&&l.matchFactor!==null&&l.cycle>0&&l.interval>0).map(l=>({line:l,attached:l.attached,factor:l.matchFactor}));
 const after=(m,by)=>(m.attached+by)*m.line.interval/m.line.cycle,off=f=>Math.abs(f-1),out=[];
 while(out.length<limit){
  const few=matched.filter(m=>m.factor<MATCHED[0]).sort((a,b)=>a.factor-b.factor)[0],many=matched.filter(m=>m.factor>MATCHED[1]&&m.attached>1).sort((a,b)=>b.factor-a.factor)[0];
  if(!few||!many||off(after(few,1))>=off(few.factor)||off(after(many,-1))>=off(many.factor))break;
  const move={from:many.line.door,to:few.line.door,fromBefore:Math.round(many.factor*100)/100,toBefore:Math.round(few.factor*100)/100,fromAfter:Math.round(after(many,-1)*100)/100,toAfter:Math.round(after(few,1)*100)/100};
  out.push(move);many.attached-=1;many.factor=move.fromAfter;few.attached+=1;few.factor=move.toAfter;
 }
 return out;
}

const worstFirst=(a,b)=>b.avoidable-a.avoidable||b.operatorMin-a.operatorMin||b.lost-a.lost||b.earlyStop-a.earlyStop||String(a.door).localeCompare(String(b.door),undefined,{numeric:true});
// The machines of ONE shift: the judged ones worst first with a rank, then the ones not judged.
export function rankEdgeShift(lines){
 const list=Array.isArray(lines)?lines:[];
 const ranked=list.filter(l=>l.judged).sort(worstFirst).map((l,i)=>({...l,rank:i+1}));
 return [...ranked,...list.filter(l=>!l.judged).map(l=>({...l,rank:null}))];
}

// The figures of a set of machine shifts added up. The averages are per judged machine shift; the average match factor
// is of the machine shifts that have one.
const SUMS=['earlyStart','lateStart','earlyStop','lost','noTipper','stopDue','counted','bdOut','exceptionOut','shiftMinutes','loading','idleShort','idleDue','idleUnknown','idleCommon','bd','exception','operatorMin','supplyMin','avoidable','queue','bdWait'];
export function edgeTotals(lines){
 const t={machineShifts:lines.length,judged:0,notJudged:0,...Object.fromEntries(SUMS.map(k=>[k,0])),lostTrips:0,lateAbove:0,stopAbove:0,onTime:0,few:0,matched:0,many:0,noMatch:0,worst:null};
 let factors=0;
 for(const l of lines){
  if(!l.judged){t.notJudged++;continue;}
  t.judged++;for(const key of SUMS)t[key]+=l[key];
  t.lostTrips+=l.lostTrips||0;
  const late=l.lateStart>EDGE_ALLOWANCE,early=l.earlyStop>EDGE_ALLOWANCE;
  if(late)t.lateAbove++;if(early)t.stopAbove++;if(!late&&!early)t.onTime++;
  if(l.matchFactor===null)t.noMatch++;else{factors+=l.matchFactor;t[l.matchFactor<MATCHED[0]?'few':l.matchFactor>MATCHED[1]?'many':'matched']++;}
  if(!t.worst||l.avoidable>t.worst.avoidable)t.worst={date:l.date,shift:l.shift,door:l.door,avoidable:l.avoidable};
 }
 for(const key of [...SUMS,'lostTrips'])t[key]=round1(t[key]);
 const per=key=>t.judged?round1(t[key]/t.judged):null,withMatch=t.few+t.matched+t.many;
 return {...t,avgLate:per('lateStart'),avgStop:per('earlyStop'),avgCounted:per('counted'),avgOperator:per('operatorMin'),avgSupply:per('supplyMin'),avgAvoidable:per('avoidable'),avgMatch:withMatch?Math.round(factors/withMatch*100)/100:null};
}
const grouped=(lines,keysOf)=>{const groups=new Map();for(const l of lines)for(const [key,head] of keysOf(l)){if(!groups.has(key))groups.set(key,{head,list:[]});groups.get(key).list.push(l);}return groups;};
const byWorstAverage=key=>(a,b)=>(b[key]??-1)-(a[key]??-1)||b.avoidable-a.avoidable||b.judged-a.judged||String(a.label).localeCompare(String(b.label),undefined,{numeric:true});
const ranks=(rows,key)=>{let n=0;return rows.sort(byWorstAverage(key)).map(r=>({...r,rank:r.judged?++n:null}));};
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
// The three rankings over the dates, the worst average on top. By operator: the minutes on the machine's side (late start,
// early stop with a tipper due, idle with a tipper due) per judged shift; a shift with two operators on the machine counts
// to both, because the cards do not say who loaded when. By machine and by shift (Shift A, B, C): all the minutes that
// were not loading, breakdown or exception, per judged shift.
export const RANK_KEY={operator:'avgOperator',machine:'avgAvoidable',shift:'avgAvoidable'};
export function edgeRanking(lines,by){
 const keysOf={
  operator:l=>l.operators.map(o=>[l.site+'\n'+o.key,{site:l.site,label:o.name,caliberId:o.caliberId}]),
  machine:l=>[[l.site+'\n'+l.machineKey,{site:l.site,label:l.door,machineName:l.machineName,category:l.category}]],
  shift:l=>[[l.site+'\n'+l.shift,{site:l.site,label:l.shift}]]}[by];
 const rows=[...grouped(lines,keysOf)].map(([key,g])=>({id:by+':'+key,key,...g.head,doors:[...new Set(g.list.map(l=>l.door))],lines:g.list,...edgeTotals(g.list)}));
 // A machine shift with no ELB card names no operator: it is in no operator line, and the total says how many there are.
 const unnamed=by==='operator'?lines.filter(l=>l.judged&&!l.operators.length).length:0;
 return {rows:ranks(rows,RANK_KEY[by]),total:{...total(by+':total','TOTAL',lines),site:'',unnamed},unnamed};
}
