import {BANDS,BAND_LABELS,machineShifts,mergePeriods,summarise} from './loading-machine-report.mjs';
import {fleetDoorKey} from './scan-fleet-door.mjs';
import {tripTimeConflicts} from './shift-clock.mjs';
import {estimatedTime} from './trip-time-estimate.mjs';
import {isUnloadingOnlyTrip} from './trip-card-rules.mjs';
import {workbookCardDecisions} from './timing-workbook.mjs';
import {canonicalSiteName} from './site-location.mjs';
import {vlbRecordShift} from './vlb-batch-format.mjs';

const metricColumns=[
 ['Loader shifts','machineShifts'],['Trips loaded','trips'],['Timed loadings','loadings'],
 ['Judged gaps','gaps'],['Gaps for review','review'],['Within 5 min','ok'],
 ...BANDS.map(({key,label})=>[label,key]),['Idle stops','stops'],['Idle minutes','idleMinutes'],
 ['Longest judged gap (min)','longest'],['Untimed loading rows','notJudged'],
 ['ELB worked HMR','hours'],['ELB shift hours','shiftHours'],['Shift worked %','percent'],
 ['Breakdown minutes in scope','bdMinutes'],
];

const text=value=>String(value??'').trim();
const columns=metricColumns.map(([label])=>label);
const metrics=entry=>metricColumns.map(([,key])=>entry[key]??null);
const keyOf=(recordId,index)=>JSON.stringify([String(recordId),index]);
const timelineKey=entry=>JSON.stringify([entry.site,entry.machineKey]);
const entryKey=entry=>JSON.stringify([entry.slotKey,entry.machineKey]);
const dayMinute=date=>Date.parse(date+'T00:00:00Z')/60000;
const round1=value=>Math.round(value*10)/10;
const clockAt=(entry,point)=>point&&entry.axis?.known?dayMinute(entry.date)+entry.axis.start+point.off:NaN;

function loadingIssue(record,trip,index,conflicts){
 if(isUnloadingOnlyTrip(trip)){
  const hasLoader=trip.equipmentId||fleetDoorKey(trip.equipmentName);
  return index>0&&hasLoader?'Mid-card unload only. Loading is unverified.':'';
 }
 if(record.timeMode==='without')return 'Card saved without trip times';
 if(Number(trip.tripCount)>1)return 'Combined trip row. Individual loadings are unknown.';
 if(estimatedTime(trip,'loadingTime'))return 'Loading time is an estimate';
 return conflicts.get('trips.'+index+'.loadingTime')||(!text(trip.loadingTime)?'Missing loading time':'');
}

// Keep original card positions in the worksheets. A withheld clock is cleared
// in this copy only so the usual machine sequence cannot treat it as a loading.
function prepareRecords(records,reviews,decisions){
 return records.map(record=>{
  if(record.kind!=='vehicle'||!record.trips?.length)return record;
  const id=String(record.id);
  const cardIssue=decisions.duplicates.get(id)||decisions.review.get(id);
  if(cardIssue){
   // Keep every saved row visible for review, but an uncertain or redundant
   // card cannot establish a counted load or any point in the loader timeline.
   return {...record,trips:record.trips.map((trip,index)=>{
    reviews.set(keyOf(id,index),cardIssue);
    return {...trip,tripCount:0,completedTrips:0,loadingTime:'',unloadingTime:''};
   })};
  }
  const checks=new Map(tripTimeConflicts(record).map(issue=>[issue.key,issue.message]));
  let changed=false;
  const trips=record.trips.map((trip,index)=>{
   const issue=loadingIssue(record,trip,index,checks);
   if(!issue)return trip;
   reviews.set(keyOf(record.id,index),issue);
   if(!trip.loadingTime&&!trip.unloadingTime)return trip;
   changed=true;
   const quantity=isUnloadingOnlyTrip(trip)?{tripCount:0,completedTrips:0}:{};
   return {...trip,...quantity,loadingTime:'',unloadingTime:''};
  });
  return changed?{...record,trips}:record;
 });
}

function reportModel(records,options,filters){
 const dates=new Set(records.map(record=>record.bookDate));
 if(options.date)dates.add(options.date);
 return machineShifts(records,{
  ...options,filters,
  fleet:(options.fleet||[]).filter(item=>dates.has(item.date)),
  batches:(options.batches||[]).filter(item=>dates.has(item.date)),
 });
}

function loadIndex(entries){
 const index=new Map();
 for(const entry of entries){
  if(!entry.machineKey.startsWith('id:')||!entry.axis?.known)continue;
  const key=timelineKey(entry);
  if(!index.has(key))index.set(key,[]);
  const list=index.get(key);
  for(const {to} of entry.lines)list.push({minute:clockAt(entry,to),entry,to});
 }
 for(const list of index.values())list.sort((left,right)=>left.minute-right.minute);
 return index;
}

function insideAnotherDuty(entry,line,index){
 if(!line.from||!entry.axis?.known)return null;
 const list=index.get(timelineKey(entry));
 if(!list)return null;
 const from=clockAt(entry,line.from),to=clockAt(entry,line.to);
 let low=0,high=list.length;
 while(low<high){
  const middle=Math.floor((low+high)/2);
  if(list[middle].minute<=from)low=middle+1;
  else high=middle;
 }
 for(let at=low;at<list.length&&list[at].minute<to;at++){
  const event=list[at];
  if(event.entry.date!==entry.date||event.entry.shiftCode!==entry.shiftCode)return event;
 }
 return null;
}

function unplacedLoadingWindows(records,entries,decisions){
 const slots=new Map(),points=new Map(),windows=new Map();
 for(const entry of entries){
  if(!slots.has(entry.slotKey))slots.set(entry.slotKey,{machines:new Map(),names:new Map()});
  const slot=slots.get(entry.slotKey);
  slot.machines.set(entry.machineKey,entry);
  for(const name of new Set([entry.door,...entry.names].map(value=>fleetDoorKey(value)).filter(Boolean))){
   const incumbent=slot.names.get(name);
   slot.names.set(name,incumbent===undefined||incumbent===entry?entry:null);
  }
  for(const {to} of entry.lines){
   if(!points.has(to.recordId))points.set(to.recordId,new Map());
   points.get(to.recordId).set(to.row,clockAt(entry,to));
  }
 }
 for(const record of records){
  const id=String(record.id), trips=record.trips||[];
  if(record.kind!=='vehicle'||!trips.length||decisions.duplicates.has(id))continue;
  const code=vlbRecordShift(record)||text(record.shiftName)||'Not recorded';
  const slot=slots.get(JSON.stringify([canonicalSiteName(record.location),record.bookDate,code]));
  if(!slot)continue;
  const timestamps=points.get(id)||new Map(), following=[];
  let next;
  for(let index=trips.length-1;index>=0;index--){
   following[index]=next;
   const point=timestamps.get(index);
   if(Number.isFinite(point))next=point;
  }
  let previous;
  for(const [index,trip] of trips.entries()){
   if(timestamps.has(index)){
    const point=timestamps.get(index);
    if(Number.isFinite(point))previous=point;
    continue;
   }
   if(!(Number(trip.tripCount)>0||Number(trip.completedTrips)>0)||index===0&&isUnloadingOnlyTrip(trip))continue;
   const entry=trip.equipmentId?slot.machines.get('id:'+trip.equipmentId):slot.names.get(fleetDoorKey(trip.equipmentName));
   if(!entry)continue;
   const key=entryKey(entry);
   const start=entry.axis?.known?dayMinute(entry.date)+entry.axis.start:null;
   const low=start===null?-Infinity:start-90, high=start===null?Infinity:start+entry.axis.minutes+120;
   let from=previous??low,to=following[index]??high;
   if(from>=to){from=low;to=high;}
   if(!windows.has(key))windows.set(key,[]);
   windows.get(key).push({from,to});
  }
 }
 for(const [key,periods] of windows)windows.set(key,mergePeriods(periods));
 return windows;
}

function unplacedInside(entry,line,windows){
 const periods=windows.get(entryKey(entry));
 if(!line.from||line.gap<=0||!periods?.length)return false;
 if(!entry.axis?.known)return true;
 const from=clockAt(entry,line.from), to=clockAt(entry,line.to);
 return periods.some(period=>period.from<to&&from<period.to);
}

function addMeasure(result,line){
 if(line.review){
  result.review++;
  return;
 }
 if(line.minutes==null)return;
 result.gaps++;
 result[line.band]++;
 result.longest=result.longest===null?line.minutes:Math.max(result.longest,line.minutes);
 if(line.band!=='ok'){
  result.stops++;
  result.idleMinutes+=line.minutes;
 }
}

function selectedMachine(entry,canonical,index,unplaced){
 const linesByCard=new Map((canonical?.lines||[]).map(line=>[keyOf(line.to.recordId,line.to.row),line]));
 const stats={gaps:0,review:0,ok:0,...Object.fromEntries(BANDS.map(band=>[band.key,0])),stops:0,idleMinutes:0,longest:null};
 const lines=entry.lines.map(selected=>{
  const fromContext=linesByCard.get(keyOf(selected.to.recordId,selected.to.row));
  const line=fromContext||selected;
  const context=fromContext?canonical:entry;
  const intruder=insideAnotherDuty(context,line,index);
  const crossDuty=intruder?
   'Same loader recorded loading on '+intruder.entry.date+' '+intruder.entry.shift+' at '+intruder.to.clock+
   ' ('+intruder.to.book+', row '+(intruder.to.sr??intruder.to.row+1)+')':'';
  const missing=unplacedInside(context,line,unplaced)?'An unplaced loading could fall inside this gap':'';
  const review=[crossDuty,missing].filter(Boolean).join('. ');
  const result={...line,review};
  addMeasure(stats,result);
  return result;
 });
 return {...entry,...stats,idleMinutes:round1(stats.idleMinutes),lines};
}

function groupReviews(entries,key){
 const result=new Map();
 for(const entry of entries){
  const group=key(entry);
  result.set(group,(result.get(group)||0)+entry.review);
 }
 return result;
}

const sorted=(left,right)=>left.shiftCode.localeCompare(right.shiftCode,undefined,{numeric:true})||
 left.site.localeCompare(right.site)||left.door.localeCompare(right.door,undefined,{numeric:true});

function reportEntryMatches(entry,loading){
 return !loading||entry.names.includes(loading)||entry.door===loading;
}

function scanId(record,trip){
 return text(trip?.sourceScanId||trip?.sourceScanCardId||(!record?.joinedSheets?.length&&record?.scanCardId)||'');
}

function* detailRows(entries,byRecord){
 for(const entry of entries){
  for(const line of entry.lines){
   const event=line.to, record=byRecord.get(String(event.recordId));
   const trip=record?.trips?.[event.row];
   yield [
    entry.shift,entry.site,entry.category,entry.door,event.door,event.driver,event.caliberId,
    event.book,event.recordId,event.sr??event.row+1,event.row+1,scanId(record,trip),text(trip?.loadingTime),
    event.clock,line.from?.clock||'',line.from?.book||'',line.from?.sr??null,line.gap??null,
    line.from?line.bdMinutes:null,line.review?null:line.minutes,line.review?'Review':line.band==='first'?'First loading':BAND_LABELS[line.band],
    line.review,line.breakdown||'',event.waited??null,
   ];
  }
 }
}

function* sourceRows(records,timed,reviews,loading,matchedAssets){
 for(const record of records){
  if(record.kind!=='vehicle')continue;
  for(const [index,trip] of (record.trips||[]).entries()){
   const key=keyOf(record.id,index);
   if(timed.has(key)||(!reviews.has(key)&&isUnloadingOnlyTrip(trip)))continue;
   const keyFromLabel=fleetDoorKey(loading);
   if(loading&&!matchedAssets.has(String(trip.equipmentId))&&trip.equipmentName!==loading
     &&(!keyFromLabel||fleetDoorKey(trip.equipmentName)!==keyFromLabel))continue;
   yield [
    record.shiftName,record.location,trip.equipmentName,trip.equipmentId,record.door,record.employeeName,
    record.book,record.id,index+1,scanId(record,trip),trip.completedTrips??trip.tripCount,trip.loadingTime||'',trip.unloadingTime||'',
    reviews.get(key)||'Loading not timed on the report’s shift clock',
   ];
  }
 }
}

export function equipmentWorkbookDay({date,records,context=[],options={},filters={}}){
 const reviews=new Map();
 const allCards=[...new Map([...context,...records].map(record=>[String(record.id),record])).values()];
 const decisions=workbookCardDecisions(allCards);
 const daily=prepareRecords(records,reviews,decisions);
 const preparedContext=prepareRecords(allCards,new Map(),decisions);
 const modelOptions={...options,date,now:options.now??Date.now()};
 const contextEntries=reportModel(preparedContext,{...modelOptions,fleet:[]},{});
 const canonical=new Map(contextEntries.map(entry=>[entryKey(entry),entry]));
 const otherDuty=loadIndex(contextEntries);
 const unplaced=unplacedLoadingWindows(allCards,contextEntries,decisions);
 const entries=reportModel(daily,modelOptions,filters)
  .filter(entry=>entry.date===date&&reportEntryMatches(entry,filters.loading))
  .map(entry=>selectedMachine(entry,canonical.get(entryKey(entry)),otherDuty,unplaced))
  .sort(sorted);
 const byRecord=new Map(records.map(record=>[String(record.id),record]));
 const timed=new Set(entries.flatMap(entry=>entry.lines.map(line=>keyOf(line.to.recordId,line.to.row))));
 const shiftReviews=groupReviews(entries,entry=>entry.slotKey);
 const shifted=summarise(entries,'shift');
 const shifts=shifted.rows.map(entry=>({...entry,review:shiftReviews.get(entry.key)||0}));
 const matchedAssets=new Set(entries.filter(entry=>entry.machineKey.startsWith('id:')).map(entry=>entry.machineKey.slice(3)));
 const breakdownBasis=Array.isArray(options.pulseBreakdowns)?'Pulse breakdown snapshot':'Saved ELB breakdown copies where available';
 const sections=[
  {
   title:'Site and shift totals',
   columns:['Shift','Site','Entry stage',...columns],
   rows:shifts.map(entry=>[entry.shift,entry.site,entry.stageLabel,...metrics(entry)]),
  },
  {
   title:'Loading equipment by shift',
   columns:['Shift','Site','Equipment category','Loader door','Machine','Operator','Status','ELB books',...columns],
   rows:entries.map(entry=>[entry.shift,entry.site,entry.category,entry.door,entry.machineName,entry.operator,
    entry.statusLabel,entry.elbBooks,...metrics({...entry,machineShifts:1})]),
  },
  {
   title:'Loading and idle gaps',
   columns:['Shift','Site','Equipment category','Loader door','Vehicle','Driver','Caliber ID','Trip card','Record ID',
    'Trip row','Saved row index','Source scan ID','Saved loading','Loading (IST)','Previous loading (IST)','Previous loading card',
    'Previous trip row','Observed gap (min)','Breakdown in gap (min)','Judged gap (min)','Gap band','Review reason','Breakdown references','Tipper wait (min)'],
   rows:detailRows(entries,byRecord),filter:true,
  },
  {
   title:'Untimed source rows for review',
   columns:['Shift','Site','Saved loader name','Saved loader ID','Vehicle','Driver','Trip card','Record ID','Saved row index',
    'Source scan ID','Saved quantity','Saved loading','Saved unloading','Review reason'],
   rows:sourceRows(records,timed,reviews,filters.loading,matchedAssets),
  },
 ];
 const review=entries.reduce((sum,entry)=>sum+entry.review,0);
 return {sections,summary:{columns:[...columns,'Breakdown source'],values:[...metrics({...shifted.total,review}),breakdownBasis]}};
}
