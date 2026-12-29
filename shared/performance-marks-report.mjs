// Performers · Marks out of 100 (owner, 10 Dec 2026: "can we give them nos out of 100", "1) select site 2) from date to
// date 3) then show category ... we need to cover all in ours like dozer and grader all 4) then upon clicking any category
// then top 200 good and top 200 bad perfomers in each category", "Volvo and Scania tippers ... a single category").
//
// A performer is a person: the driver or operator written on the cards, counted as every report counts a person
// (shared/driver-identity.mjs). People are ranked only against people of the same equipment category at the same site.
// The marks split, the limits and the least shifts below are the build's (docs/superpowers/specs/2026-12-10-performers-
// marks-out-of-100-design.md): the owner saw them in the sample and did not rule on each. Every figure is one constant here.
//
// Pure rules only; the screen is src/performance-marks-report.jsx. Nothing here reads the server: it works on the same
// download as Loading Equipment-wise Report (Chart) and reuses its machine shifts, Trip Timing's trips and the approved
// exception times, so the figures agree with those reports.
import {tripEntries,withExceptionTime,withBreakdownTime,siteLabels,DELAY_LIMIT} from './trip-timing-report.mjs';
import {machineShifts,mergePeriods,clockAt,IDLE_LIMIT} from './loading-machine-report.mjs';
import {exceptionPeriods,minutesInside} from './shift-chart-report.mjs';
import {equipmentGroupName,normalizeEquipmentGroup} from './equipment-group.mjs';
import {driverIdentityKey} from './driver-identity.mjs';
import {canonicalSiteName} from './site-location.mjs';
import {fleetDoorKey} from './scan-fleet-door.mjs';
import {shiftWindowOf,shiftPosition,SLACK_BEFORE,SLACK_AFTER} from './shift-clock.mjs';
import {cardWorkingHmr} from './log-book-shared-shift.mjs';
import {secondOperatorOf} from './one-elb-card-per-person.mjs';
import {pulseMachineKey,pulseMachineKeys} from './pulse-machine-key.mjs';

// Owner, 10 Dec 2026: Volvo and Scania tippers are the same size of vehicle and are one category in this report.
export const MERGED_TIPPERS='Volvo and Scania Tippers';
// The build's figures. MIN_SHIFTS: fewer shifts than this in the dates are listed, not ranked. LIST_SIZE: the owner's
// "top 200". SHIFT_GRACE: minutes after the shift start for the first loading, and before its end for the last.
// MIN_COMPARED: people of a category in one shift needed to compare trips. MIN_POSSIBLE: points of the 100 that must be
// judged for a person to be ranked.
export const MIN_SHIFTS=5,LIST_SIZE=200,SHIFT_GRACE=45,MIN_COMPARED=3,MIN_POSSIBLE=50,DUTY_DAYS_A_WEEK=6,LOADING_SHARE=1/3;
export const MARK_BANDS=[{key:'m90',label:'90 and above',from:90},{key:'m75',label:'75 to 89',from:75},{key:'m60',label:'60 to 74',from:60},{key:'m0',label:'Below 60',from:0}];
export const TYPE_LABELS={trips:'Judged on trips',loading:'Judged on loadings',hours:'Judged on hours'};
// What the 100 marks are made of, by the kind of category: `trips` a vehicle whose cards carry trips, `loading` a machine
// that loads tippers, `hours` every other machine and vehicle. `short` is the column heading of the part in the lists.
export const PARTS={
 trips:[{key:'trips',short:'Trips',label:'Trips against the best of the same shift',outOf:40},{key:'loaded',short:'Loading to unloading',label:'Loading to unloading within '+DELAY_LIMIT+' minutes',outOf:25},
  {key:'empty',short:'Unloading to loading',label:'Unloading to next loading within '+DELAY_LIMIT+' minutes',outOf:15},{key:'time',short:'On time',label:'Shift started and finished on time',outOf:20}],
 loading:[{key:'steady',short:'Steady loading',label:'Loadings without an idle stop above '+IDLE_LIMIT+' minutes',outOf:35},{key:'waiting',short:'No tipper waiting',label:'No tipper kept waiting',outOf:30},
  {key:'hours',short:'Hours worked',label:'Hours worked of the hours available',outOf:15},{key:'time',short:'On time',label:'Shift started and finished on time',outOf:20}],
 hours:[{key:'hours',short:'Hours worked',label:'Hours worked of the hours available',outOf:50},{key:'worked',short:'Shifts worked',label:'Available shifts worked',outOf:30},{key:'attendance',short:'Attendance',label:'Attendance',outOf:20}]};

const text=v=>String(v??'').trim();
const num=v=>v===null||v===undefined||text(v)===''||!Number.isFinite(Number(v))?null:Number(v);
const round1=n=>Math.round((n+Number.EPSILON)*10)/10;
const round2=n=>Math.round((n+Number.EPSILON)*100)/100;
const DAY=86400000;
const mostCommon=count=>[...count].sort((a,b)=>b[1]-a[1]||String(a[0]).localeCompare(String(b[0])))[0]?.[0]||'';
const tally=(count,value)=>{const v=text(value);if(v)count.set(v,(count.get(v)||0)+1);};
const overlap=(spans,from,to)=>{let m=0;for(const p of spans)m+=Math.max(0,Math.min(to,p.to)-Math.max(from,p.from));return m;};

export function marksCategory(group){
 return /^(VOLVO|SCANIA)( TIPPERS?)?$/.test(normalizeEquipmentGroup(group))?MERGED_TIPPERS:equipmentGroupName(group);
}
// The figure the best tenth reaches: of ten or fewer the best one, of eleven the second best. A single wrong card among
// many does not set the target.
export function bestTenth(values){
 const list=(Array.isArray(values)?values:[]).filter(Number.isFinite).sort((a,b)=>a-b);
 return list.length?list[Math.ceil(list.length*9/10)-1]:null;
}
export const rangeDays=(from,to)=>{const days=Math.round((Date.parse(to)-Date.parse(from))/DAY)+1;return Number.isFinite(days)&&days>=1?days:null;};
// Five shifts, or half the days when the dates are fewer than ten: over two dates one shift is enough.
export function minShiftsFor(days){return Number.isFinite(days)&&days>=1?Math.min(MIN_SHIFTS,Math.max(1,Math.ceil(days/2))):MIN_SHIFTS;}
export function bandOfMarks(marks){return marks===null||marks===undefined?'':MARK_BANDS.find(b=>marks>=b.from).key;}
// The working days expected of a person in the dates: six days of every seven.
export const expectedDutyDays=days=>Math.max(1,Math.round(days*DUTY_DAYS_A_WEEK/7));

// Statuses of an ELB card that are nobody's hours: the machine was down, or was not given work or an operator.
const DOWN=new Set(['breakdown','maintenance']),NOT_GIVEN=new Set(['not_in_use','no_operator']);

// One line per person, equipment category and site, with the marks. `records` are rows from normalise() of every log
// book kind; `assets`, `pulseBreakdowns` and `tripExceptions` come with them from GET /api/reports/operations.
// `from` / `to`: the dates chosen (for attendance and the least shifts); without them, the first and last date of the cards.
export function performers(records,{assets=[],pulseBreakdowns=null,tripExceptions=[],from='',to='',now=Date.now()}={}){
 const list=(Array.isArray(records)?records:[]).filter(r=>r&&['vehicle','equipment','lmv','dlb'].includes(r.kind)&&text(r.bookDate));
 if(!list.length)return [];
 const dates=list.map(r=>r.bookDate).sort(),days=rangeDays(from||dates[0],to||dates.at(-1))||1,minShifts=minShiftsFor(days),expected=expectedDutyDays(days);
 const siteName=siteLabels(list),byId=new Map(assets.map(a=>[String(a.id),a]));
 // A card's machine: the master record saved on it, else the one machine of its kind with that door at its site.
 const doors={machine:new Map(),vehicle:new Map()};
 for(const a of assets){const door=fleetDoorKey(a.door);if(!door)continue;const map=doors[a.kind==='equipment'?'machine':'vehicle'],key=canonicalSiteName(a.site)+'|'+door;map.set(key,map.has(key)?null:a);}
 const assetOf=r=>byId.get(String(r.assetId??''))||(text(r.door)?doors[r.kind==='equipment'?'machine':'vehicle'].get(canonicalSiteName(r.location)+'|'+fleetDoorKey(r.door)):null)||null;
 const cards=list.map(r=>{const asset=assetOf(r);return {r,asset,site:siteName(r.location),category:marksCategory(asset?.group),slot:r.bookDate+'|'+text(r.shiftName)};});
 const cardById=new Map(cards.map(c=>[String(c.r.id),c]));
 const rules=Array.isArray(tripExceptions)?tripExceptions:[];

 // Breakdowns in Pulse of each site, for the tippers (the loading machines take theirs from machineShifts).
 const requests=new Map();
 if(Array.isArray(pulseBreakdowns))for(const b of pulseBreakdowns){const site=canonicalSiteName(b.site);if(!requests.has(site))requests.set(site,[]);requests.get(site).push({start:b.start,end:b.end,keys:pulseMachineKeys([b.door,b.equipment,b.reg]),chassisKey:pulseMachineKey(b.chassis)});}
 const downOf=(c,window,shiftMinutes)=>{
  const mine=requests.get(canonicalSiteName(c.r.location));if(!mine||!window)return [];
  const shiftAt=Date.parse(c.r.bookDate+'T'+clockAt(window.start)+':00+05:30');if(!Number.isFinite(shiftAt))return [];
  const aliases=new Set(pulseMachineKeys([c.asset?.door,/\d/.test(text(c.asset?.name))?c.asset.name:'',c.r.door])),chassis=pulseMachineKey(c.asset?.chassis),spans=[];
  for(const b of mine){
   if(!(chassis&&b.chassisKey?chassis===b.chassisKey:b.keys.some(k=>aliases.has(k))))continue;
   const a=Date.parse(b.start),z=b.end?Date.parse(b.end):now,start=Math.max(0,(a-shiftAt)/60000),end=Math.min(shiftMinutes,(z-shiftAt)/60000);
   if(Number.isFinite(start)&&end>start)spans.push({from:start,to:end});
  }
  return mergePeriods(spans);
 };

 // The kind of every category of a site: trips when its vehicles carry trips, loading when its machines load tippers.
 const shifts=machineShifts(list,{assets,pulseBreakdowns,now});
 const typeOf=new Map(),typeKey=(site,category)=>site+'\n'+category;
 // One stray trip row on a water tanker, or a dozer named once on a tipper card, must not change how its whole category
 // is judged: half of the category's vehicle cards carry trips, or a third of its running machine shifts loaded tippers.
 const seenOf=new Map(),seen=(key,field,hit)=>{if(!seenOf.has(key))seenOf.set(key,{cards:0,withTrips:0,running:0,loaded:0});const count=seenOf.get(key);count[field]++;if(hit)count[hit]++;};
 for(const c of cards)if(c.r.kind==='vehicle')seen(typeKey(c.site,c.category),'cards',(c.r.trips||[]).length>0||(num(c.r.tripsTotal)??0)>0?'withTrips':'');
 for(const e of shifts)if(e.state==='running')seen(typeKey(e.site,marksCategory(e.category)),'running',e.trips>0||e.loadings>0?'loaded':'');
 for(const [key,count] of seenOf)if(count.withTrips>0&&count.withTrips*2>=count.cards)typeOf.set(key,'trips');else if(count.loaded>0&&count.loaded>=count.running*LOADING_SHARE)typeOf.set(key,'loading');
 const kindOf=(site,category)=>typeOf.get(typeKey(site,category))||'hours';

 const people=new Map(),duty=new Map();
 const personOf=(site,category,type,id,name,recordId,date)=>{
  const key=driverIdentityKey(id,name,recordId,date),lineKey=JSON.stringify([site,category,key]);
  if(!people.has(lineKey))people.set(lineKey,{id:lineKey,site,category,type,key,ids:new Map(),names:new Map(),doors:new Set(),slots:new Set(),cards:[],
   own:0,target:0,timed:0,timedOk:0,gaps:0,gapsOk:0,loaderDown:0,checks:0,onTime:0,lateStarts:0,earlyFinishes:0,
   between:0,stops:0,kept:0,worked:0,available:0,availableShifts:0,workedShifts:0});
  const p=people.get(lineKey);tally(p.ids,id);tally(p.names,name);
  if(!duty.has(key))duty.set(key,new Set());duty.get(key).add(date);
  return p;
 };
 const cardPeople=r=>{const second=secondOperatorOf(r);return [{id:r.caliberId,name:r.employeeName},...(second?[{id:second.caliberId||second.id,name:second.name}]:[])].filter(p=>text(p.id)||text(p.name));};
 // Late start and early finish of a shift, in minutes, after breakdown and approved exception time are taken out.
 const onTime=(firstOff,lastOff,start,shiftMinutes,down,periods)=>{
  const late=Math.max(0,firstOff),early=Math.max(0,shiftMinutes-lastOff);
  return {late:late-overlap(down,0,late)-minutesInside(start,late,periods)>SHIFT_GRACE,early:early-overlap(down,shiftMinutes-early,shiftMinutes)-minutesInside(start+shiftMinutes-early,early,periods)>SHIFT_GRACE};
 };

 // ---- Vehicles with trips ----
 // A tipper's own breakdown in Pulse is taken out of its trips and gaps first, as Trip Timing & Gap does (29 Dec 2026).
 const entries=withExceptionTime(withBreakdownTime(tripEntries(list,{assets}),pulseBreakdowns,{assets,now}),rules),rowsOf=new Map();
 for(const e of entries){if(!rowsOf.has(e.recordId))rowsOf.set(e.recordId,[]);rowsOf.get(e.recordId).push(e);}
 // Each timed loading of a machine shift, by the trip row it is: a tipper's gap that ends at a machine in breakdown is not the driver's.
 const loadingOf=new Map();
 for(const e of shifts){const down=mergePeriods(e.bdPeriods||[]);if(!down.length)continue;for(const line of e.lines||[])loadingOf.set(line.to.recordId+'-'+line.to.row,{loading:line.to,down});}
 const compared=new Map();
 for(const c of cards){
  if(c.r.kind!=='vehicle'||kindOf(c.site,c.category)!=='trips')continue;
  const r=c.r,[who]=cardPeople(r);if(!who)continue;
  const p=personOf(c.site,c.category,'trips',who.id,who.name,r.id,r.bookDate),rows=rowsOf.get(String(r.id))||[];
  const window=shiftWindowOf(r),shiftMinutes=(window?.hours||num(r.shiftHours)||8)*60,down=downOf(c,window,shiftMinutes),bdMinutes=round1(overlap(down,0,shiftMinutes));
  const trips=num(r.tripsTotal)??0;
  p.doors.add(text(r.door)||'Not recorded');p.slots.add(c.slot);
  let slow=0,slowGaps=0,firstOff=null,lastOff=null;
  for(const e of rows){
   const m=e['load-unload'],g=e['unload-load'];
   if(m.counted&&m.band){p.timed++;if(m.band==='ok')p.timedOk++;else slow++;}
   if(g.counted&&g.band){
    p.gaps++;
    const at=g.band==='ok'?null:loadingOf.get(e.id),waited=at?.loading.waited??null;
    if(g.band==='ok')p.gapsOk++;
    else if(waited!==null&&g.minutes-overlap(at.down,at.loading.off-waited,at.loading.off)<=DELAY_LIMIT){p.gapsOk++;p.loaderDown++;}
    else slowGaps++;
   }
   if(!window||e.outsideShift||m.outside)continue;
   const loaded=shiftPosition(e.loadingTime,window),unloaded=shiftPosition(e.unloadingTime,window);
   for(const position of [loaded,unloaded]){if(position===null)continue;const off=position-SLACK_BEFORE;if(off>shiftMinutes+SLACK_AFTER)continue;if(firstOff===null||off<firstOff)firstOff=off;if(lastOff===null||off>lastOff)lastOff=off;}
  }
  let time=null;
  if(window&&firstOff!==null){time=onTime(firstOff,lastOff,window.start,shiftMinutes,down,exceptionPeriods(rules,{site:c.site,date:r.bookDate,shiftCode:rows[0]?.shiftCode||''}));p.checks+=2;p.onTime+=(time.late?0:1)+(time.early?0:1);if(time.late)p.lateStarts++;if(time.early)p.earlyFinishes++;}
  const detail={recordId:String(r.id),book:text(r.book),date:r.bookDate,shift:text(r.shiftName),door:text(r.door)||'Not recorded',trips,best:null,slow,slowGaps,bdMinutes,late:time?time.late:null,early:time?time.early:null};
  p.cards.push(detail);
  // Trips are compared person by person inside one shift of one category: a driver on two vehicles in a shift is one figure.
  const group=JSON.stringify([c.site,c.slot,c.category]);
  if(!compared.has(group))compared.set(group,new Map());
  const mine=compared.get(group);if(!mine.has(p.id))mine.set(p.id,{p,trips:0,share:0,details:[]});
  const one=mine.get(p.id);one.trips+=trips;one.share=Math.max(one.share,shiftMinutes?Math.max(0,1-bdMinutes/shiftMinutes):1);one.details.push(detail);
 }
 for(const mine of compared.values()){
  if(mine.size<MIN_COMPARED)continue;
  const best=bestTenth([...mine.values()].map(one=>one.trips));
  for(const one of mine.values()){one.p.own+=one.trips;one.p.target+=best*one.share;for(const d of one.details)d.best=best;}
 }

 // ---- Machines that load tippers ----
 const unnamed=new Map(),onMachineShift=new Set(shifts.flatMap(e=>e.cardIds||[]));
 for(const e of shifts){
  const category=marksCategory(e.category);
  if(kindOf(e.site,category)!=='loading')continue;
  const names=(e.cardIds||[]).flatMap(id=>{const c=cardById.get(id);return c?cardPeople(c.r).map(who=>({...who,recordId:id})):[];});
  if(!names.length){if(e.state==='running')unnamed.set(typeKey(e.site,category),(unnamed.get(typeKey(e.site,category))||0)+1);continue;}
  const periods=exceptionPeriods(rules,{site:e.site,date:e.date,shiftCode:e.shiftCode}),down=mergePeriods(e.bdPeriods||[]);
  let stops=0,kept=0;
  for(const line of e.stopList||[]){
   const out=periods.length&&line.from?.at!==undefined?Math.min(line.minutes,minutesInside(line.from.at,line.gap??line.minutes,periods)):0;
   if(line.minutes-out<=IDLE_LIMIT)continue;
   stops++;if(line.delayed?.length)kept++;
  }
  const between=e.state==='running'?e.gaps:0,status=text(e.status);
  const judgedHours=e.hours!==null&&e.hours!==undefined&&e.shiftHours>0&&e.state!=='breakdown'&&!DOWN.has(status)&&!NOT_GIVEN.has(status);
  const available=judgedHours?Math.max(0,e.shiftHours-Math.max(e.bdHours||0,(e.bdMinutes||0)/60)):0,worked=judgedHours?Math.min(e.hours,available):0;
  const time=e.axis?.known&&e.lines?.length?onTime(e.lines[0].to.off,e.lines.at(-1).to.off,e.axis.start,e.axis.minutes,down,periods):null;
  const seen=new Set();
  for(const who of names){
   const p=personOf(e.site,category,'loading',who.id,who.name,who.recordId,e.date);
   if(seen.has(p.id))continue;seen.add(p.id);
   p.doors.add(e.door);p.slots.add(e.date+'|'+e.shift);
   p.between+=between;p.stops+=between?stops:0;p.kept+=between?kept:0;p.worked+=worked;p.available+=available;
   if(time){p.checks+=2;p.onTime+=(time.late?0:1)+(time.early?0:1);if(time.late)p.lateStarts++;if(time.early)p.earlyFinishes++;}
   p.cards.push({recordId:who.recordId,book:e.elbBooks,date:e.date,shift:e.shift,door:e.door,machine:e.machineName,trips:e.trips,loadings:e.loadings,stops:between?stops:null,kept:between?kept:null,
    hours:e.hours,available:judgedHours?round1(available):null,status:e.statusLabel,bdMinutes:e.bdMinutes||0,first:e.firstLoading,last:e.lastLoading,late:time?time.late:null,early:time?time.early:null});
  }
 }

 // ---- Every other machine and vehicle, and a machine of a loading category that is on no machine shift ----
 for(const c of cards){
  const kind=kindOf(c.site,c.category);
  if(kind==='trips'||kind==='loading'&&(c.r.kind!=='equipment'||onMachineShift.has(String(c.r.id))))continue;
  const r=c.r,hours=r.kind==='equipment'?cardWorkingHmr(r):num(r.hours),shiftHours=num(r.shiftHours),bd=num(r.breakdownHours)??0,status=text(r.shiftStatus);
  const notGiven=NOT_GIVEN.has(status),isDown=DOWN.has(status)||shiftHours>0&&bd>=shiftHours,there=!notGiven&&!isDown;
  const moved=(hours??0)>0||(num(r.km)??0)>0||(num(r.tripsTotal)??0)>0,metered=hours!==null||num(r.km)!==null;
  const available=there&&hours!==null&&shiftHours>0?Math.max(0,shiftHours-bd):0;
  for(const who of cardPeople(r)){
   const p=personOf(c.site,c.category,kind,who.id,who.name,r.id,r.bookDate);
   p.doors.add(text(r.door)||'Not recorded');p.slots.add(c.slot);
   if(available>0){p.worked+=Math.min(hours,available);p.available+=available;}
   if(there&&metered){p.availableShifts++;if(moved)p.workedShifts++;}
   p.cards.push({recordId:String(r.id),book:text(r.book),date:r.bookDate,shift:text(r.shiftName),door:text(r.door)||'Not recorded',machine:text(r.assetName||c.asset?.name),hours,available:available>0?round1(available):null,
    status:notGiven?(status==='no_operator'?'No operator':'Not in use'):isDown?(status==='maintenance'?'Maintenance':'Breakdown'):moved?'Worked':metered?'No hours':'No meter reading',bdMinutes:Math.round(bd*60)});
  }
 }

 // ---- The marks ----
 const used=p=>p.available>0?p.worked/p.available:null,bestUse=new Map();
 // The best of a category is set by people with enough shifts to be ranked; by everyone when nobody has that many.
 for(const p of people.values()){const key=typeKey(p.site,p.category);if(!bestUse.has(key))bestUse.set(key,{enough:[],all:[]});const share=used(p);if(share===null)continue;bestUse.get(key).all.push(share);if(p.slots.size>=minShifts)bestUse.get(key).enough.push(share);}
 for(const [key,values] of bestUse)bestUse.set(key,bestTenth(values.enough.length?values.enough:values.all));
 const percent=share=>Math.round(share*100)+'%';
 const hoursPart=p=>{const share=used(p),best=bestUse.get(typeKey(p.site,p.category));
  return share===null||!(best>0)?{value:null,text:'Not judged: no card with hour meter readings on an available machine'}
   :{value:Math.min(1,share/best),text:`${round1(p.worked)} of ${round1(p.available)} hours available (${percent(share)}); the best of the category ${percent(best)}`};};
 const timePart=p=>p.checks?{value:p.onTime/p.checks,text:`${p.onTime} of ${p.checks} on time: ${p.lateStarts} late starts, ${p.earlyFinishes} early finishes (more than ${SHIFT_GRACE} minutes)`}:{value:null,text:'Not judged: no loading with a time'};
 const judge={
  trips:p=>({
   trips:p.target>0?{value:Math.min(1,p.own/p.target),text:`${p.own} trips against ${round1(p.target)} by the best of the same shifts`}:{value:null,text:`Not judged: fewer than ${MIN_COMPARED} people of the category in each of the shifts`},
   loaded:p.timed?{value:p.timedOk/p.timed,text:`${p.timedOk} of ${p.timed} timed trips within ${DELAY_LIMIT} minutes`}:{value:null,text:'Not judged: no trip with both times'},
   empty:p.gaps?{value:p.gapsOk/p.gaps,text:`${p.gapsOk} of ${p.gaps} timed gaps within ${DELAY_LIMIT} minutes`+(p.loaderDown?` (${p.loaderDown} of them while the loading machine was in breakdown)`:'')}:{value:null,text:'Not judged: no gap with both times'},
   time:timePart(p)}),
  loading:p=>({
   steady:p.between?{value:(p.between-p.stops)/p.between,text:`${p.between-p.stops} of ${p.between} gaps between loadings within ${IDLE_LIMIT} minutes`}:{value:null,text:'Not judged: fewer than two loadings with a time'},
   waiting:p.between?{value:(p.between-p.kept)/p.between,text:`${p.kept} stops kept a tipper waiting, of ${p.between} gaps between loadings`}:{value:null,text:'Not judged: fewer than two loadings with a time'},
   hours:hoursPart(p),time:timePart(p)}),
  hours:p=>{const mine=duty.get(p.key)?.size||0;return {
   hours:hoursPart(p),
   worked:p.availableShifts?{value:p.workedShifts/p.availableShifts,text:`${p.workedShifts} of ${p.availableShifts} available shifts worked`}:{value:null,text:'Not judged: no shift with a meter reading on an available machine'},
   attendance:{value:Math.min(1,mine/expected),text:`${mine} duty days against ${expected} expected (six days a week of ${days} dates)`}};}};
 const out=[...people.values()].map(p=>{
  const results=judge[p.type](p);let possible=0,earned=0;
  const parts=PARTS[p.type].map(part=>{const {value,text:said}=results[part.key];if(value!==null){possible+=part.outOf;earned+=part.outOf*value;}return {...part,value,earned:value===null?null:round2(part.outOf*value),text:said};});
  const marks=possible?Math.round(earned/possible*1000)/10:null,shiftCount=p.slots.size;
  const reason=shiftCount<minShifts?`Fewer than ${minShifts} shifts in the dates`:possible<MIN_POSSIBLE?`Too little to judge: only ${possible} of 100 points could be judged`:'';
  return {id:p.id,site:p.site,category:p.category,type:p.type,key:p.key,caliberId:mostCommon(p.ids)||'ID not recorded',name:mostCommon(p.names)||'Name not recorded',doors:[...p.doors].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})),
   shifts:shiftCount,dutyDays:duty.get(p.key)?.size||0,parts,possible,earned:round2(earned),marks,band:bandOfMarks(marks),ranked:!reason&&marks!==null,reason,rank:null,of:0,
   cards:p.cards.sort((a,b)=>String(a.date).localeCompare(String(b.date))||String(a.shift).localeCompare(String(b.shift),undefined,{numeric:true})||String(a.door).localeCompare(String(b.door),undefined,{numeric:true})),
   unnamed:unnamed.get(typeKey(p.site,p.category))||0};
 });
 // Best first inside one category of one site: marks, then more shifts, then the name.
 const best=(a,b)=>b.marks-a.marks||b.shifts-a.shifts||a.name.localeCompare(b.name)||a.id.localeCompare(b.id),groups=new Map();
 for(const l of out){const key=typeKey(l.site,l.category);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(l);}
 for(const group of groups.values()){const ranked=group.filter(l=>l.ranked).sort(best);ranked.forEach((l,i)=>{l.rank=i+1;l.of=ranked.length;});for(const l of group)l.of=ranked.length;}
 return out.sort((a,b)=>a.site.localeCompare(b.site)||a.category.localeCompare(b.category)||(a.rank??Infinity)-(b.rank??Infinity)||a.name.localeCompare(b.name));
}

// The two lists of one category (owner: "top 200 good and top 200 bad"): the best first and the worst first. With fewer
// than twice `size` ranked people the lists are cut at the middle, so that nobody stands in both.
export function rankedLists(lines,{size=LIST_SIZE}={}){
 const all=Array.isArray(lines)?lines:[],ranked=all.filter(l=>l.ranked).sort((a,b)=>a.rank-b.rank),n=ranked.length;
 const good=Math.min(size,Math.ceil(n/2)),bad=Math.min(size,Math.floor(n/2));
 return {ranked:n,good:ranked.slice(0,good),bad:ranked.slice(n-bad).reverse(),notRanked:all.filter(l=>!l.ranked).sort((a,b)=>a.name.localeCompare(b.name)),between:n-good-bad};
}

const summary=(list,extra)=>{
 const ranked=list.filter(l=>l.ranked),bands=Object.fromEntries(MARK_BANDS.map(b=>[b.key,ranked.filter(l=>l.band===b.key).length]));
 return {people:list.length,ranked:ranked.length,notRanked:list.length-ranked.length,average:ranked.length?round1(ranked.reduce((sum,l)=>sum+l.marks,0)/ranked.length):null,
  machines:new Set(list.flatMap(l=>l.doors.map(door=>l.site+'\n'+door))).size,...bands,...extra};
};
const grouped=(lines,keyOf)=>{const groups=new Map();for(const l of Array.isArray(lines)?lines:[]){const key=keyOf(l);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(l);}return [...groups].sort((a,b)=>a[0].localeCompare(b[0]));};
// Step 3: one line per equipment category (of the lines given, one site's), and the line of all of them.
export function categoryLines(lines){
 const rows=grouped(lines,l=>l.category).map(([category,list])=>summary(list,{id:'category:'+category,key:category,category,type:list[0].type,unnamed:list[0].unnamed||0}));
 return {rows,total:summary(Array.isArray(lines)?lines:[],{id:'category:total',key:null,total:true,category:'All categories',type:'',unnamed:rows.reduce((sum,r)=>sum+r.unnamed,0)})};
}
// Step 1: one line per site, and the line of all of them.
export function siteLines(lines){
 const rows=grouped(lines,l=>l.site).map(([site,list])=>summary(list,{id:'site:'+site,key:site,site,categories:new Set(list.map(l=>l.category)).size}));
 const all=Array.isArray(lines)?lines:[];
 return {rows,total:summary(all,{id:'site:total',key:null,total:true,site:'All sites',categories:new Set(all.map(l=>l.site+'\n'+l.category)).size})};
}
