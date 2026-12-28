import {setImmediate as yieldLoop} from 'node:timers/promises';
import {activeBookReader} from '../../shared/active-log-books.mjs';
import {canonicalSiteName as canonicalSite} from '../../shared/site-location.mjs';
import {normalizedSiteSql,siteSqlSpellings} from '../../shared/site-location-sql.mjs';
import {vlbCountedTrips,validTripTime} from '../../shared/vlb-trip-handover.mjs';
import {isUnloadingOnlyTrip} from '../../shared/trip-card-rules.mjs';
import {cardDutyShift} from '../../shared/duty-shift.mjs';
import {shiftWindowOf,shiftPosition} from '../../shared/shift-clock.mjs';
import {waivedMeters} from '../../shared/meter-fault.mjs';
import {fleetDoorKey} from '../../shared/scan-fleet-door.mjs';
import {readingCardNumber,readingShift} from '../../shared/previous-readings.mjs';
import {markedOrder} from '../../shared/shift-card-order.mjs';

// Read-only monthly source for Pulse Performance Report; share the MIS rules used by saved-card reports.
const literal=value=>"'"+value.replaceAll("'","''")+"'";
const START='2026-12-01';
// Bound raw card memory to one site-month; a full-year answer retains summaries only.
const CARD_LIMIT=50000;
const MAX_READ_MS=90000;
const SUMMARY_LIMIT=50000;
const DAILY_CARD_LIMIT=96;
const text=value=>String(value??'').trim();
const numeric=value=>!['string','number'].includes(typeof value)||text(value)===''||!Number.isFinite(Number(value))?null:Number(value);
const validDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
const rank={S1:1,S2:2,S3:3,D:4,N:5};
function duty(data,kind){return kind==='dlb'?readingShift(data,kind):cardDutyShift(data).code;}
const cardNumber=readingCardNumber;
function shiftStart(card){return shiftWindowOf(card.data)?.start??null;}
function firstTrip(card){
 if(card.data.timeMode==='without')return null;
 const window=shiftWindowOf(card.data);if(!window)return null;
 const times=(Array.isArray(card.data.trips)?card.data.trips:[]).flatMap(row=>[row?.loadingTime,row?.unloadingTime]).filter(validTripTime).map(value=>shiftPosition(value,window)).filter(value=>value!==null);
 return times.length?Math.min(...times):null;
}
function compareWork(a,b){
 const date=a.date.localeCompare(b.date);if(date)return date;
 if(!a.shift||!b.shift)return null;
 if(a.shift!==b.shift){
  const x=shiftStart(a),y=shiftStart(b);
  if(x!==null&&y!==null&&x!==y)return x-y;
  if(a.shift.startsWith('S')===b.shift.startsWith('S'))return rank[a.shift]-rank[b.shift];
  return null;
 }
 const x=Number(a.data.shiftCardOrder?.position),y=Number(b.data.shiftCardOrder?.position);
 if(Number.isInteger(x)&&x>0&&Number.isInteger(y)&&y>0)return markedOrder(a.data,b.data);
 const at=firstTrip(a),bt=firstTrip(b);
 if(at!==null&&bt!==null&&at!==bt)return at-bt;
 // Separate ELB work segments are valid in one shift; only disjoint meter intervals establish order.
 if(a.kind==='equipment'&&b.kind==='equipment'){
  const ao=numeric(a.data.openingHmr),ac=numeric(a.data.closingHmr),bo=numeric(b.data.openingHmr),bc=numeric(b.data.closingHmr);
  if([ao,ac,bo,bc].every(value=>value!==null)&&ac>ao&&bc>bo){
   if(ac<=bo)return -1;if(bc<=ao)return 1;
  }
 }
 return null;
}
function countedTrips(card){
 if(card.kind!=='vehicle')return null;
 const rows=card.data.trips;if(!Array.isArray(rows))return null;
 if(!rows.length&&numeric(card.data.totalTrips)>0)return null;
 let total=0;
 for(const row of rows){
  if(!row||typeof row!=='object'||Array.isArray(row))return null;
  const count=numeric(row.tripCount),loading=text(row.loadingTime),unloading=text(row.unloadingTime);
  if(count===null&&!loading&&!unloading)continue;
  if(card.data.timeMode!=='without'&&isUnloadingOnlyTrip(row))continue;
  if(count===null||!Number.isSafeInteger(count)||count<0)return null;
  if(card.data.timeMode!=='without'&&!validTripTime(row.loadingTime)&&count>0)return null;
  total+=vlbCountedTrips(row,card.data.timeMode);
 }
 return Number.isSafeInteger(total)?total:null;
}
const faultMeters=waivedMeters;
function meterValues(card,meter){
 const data=card.data;
 if(card.kind==='dlb'&&meter==='Hmr')return [numeric(data.machineOpening),numeric(data.machineClosing)];
 return [numeric(data['opening'+meter]),numeric(data['closing'+meter])];
}
function aggregateCards(cards){
 const first=cards[0],flags=new Set(),byDay=new Map();
 for(const card of cards){if(!byDay.has(card.date))byDay.set(card.date,[]);byDay.get(card.date).push(card);}
 let ambiguous=false,duplicate=false;
 for(const day of byDay.values()){
  // An implausible duplicate stack must not make a quadratic comparison stall card saves.
  if(day.length>DAILY_CARD_LIMIT){ambiguous=true;duplicate=true;continue;}
  for(let i=0;i<day.length;i++)for(let j=i+1;j<day.length;j++){
  const a=day[i],b=day[j];
  if(a.shift===b.shift&&a.kind===b.kind&&cardNumber(a.data,a.kind)&&cardNumber(a.data,a.kind)===cardNumber(b.data,b.kind)){ambiguous=true;duplicate=true;}
  if(compareWork(a,b)===null)ambiguous=true;
  }
 }
 const ordered=[...cards].sort((a,b)=>compareWork(a,b)??a.id.localeCompare(b.id,undefined,{numeric:true}));
 // Partial marked positions can contradict the trip-time order of an unmarked relief card.
 // Do not let an inconsistent comparator choose monthly endpoints by incidental input order.
 for(const day of byDay.values()){
  if(day.length>DAILY_CARD_LIMIT)continue;
  const orderedDay=ordered.filter(card=>card.date===day[0].date);
  for(let i=0;i<orderedDay.length;i++)for(let j=i+1;j<orderedDay.length;j++)if(compareWork(orderedDay[i],orderedDay[j])>0)ambiguous=true;
 }
 if(ambiguous)flags.add('ambiguous-reading');
 const result={month:first.date.slice(0,7),site:first.site,door:first.door,assetId:first.assetId,registration:first.registration,openingHmr:null,closingHmr:null,openingKmr:null,closingKmr:null,totalTrips:null};
 for(const meter of ['Hmr','Kmr']){
  const relevant=ordered.filter(card=>meter==='Hmr'||['vehicle','lmv'].includes(card.kind));
  if(!relevant.length)continue;
  // Nonworking ELB zeroes are placeholders, not meter resets or real endpoint readings.
  const usable=relevant.filter(card=>!(card.kind==='equipment'&&card.data.shiftStatus&&card.data.shiftStatus!=='working'&&meterValues(card,meter).every(value=>value===0)));
  let faulty=false,missing=!usable.length,previous=null;
  for(const card of usable){
   const [opening,closing]=meterValues(card,meter),fault=faultMeters(card.data);
   if(fault.has(meter)||(card.kind==='dlb'&&meter==='Hmr'&&fault.has('MachineHmr')))faulty=true;
   if(opening===null||closing===null)missing=true;
   if(opening!==null&&closing!==null&&(opening<0||closing<opening))faulty=true;
   if(!ambiguous&&previous!==null&&opening!==null&&opening<previous-(meter==='Kmr'?2:0.0005))faulty=true;
   previous=closing;
  }
  if(faulty)flags.add(meter.toLowerCase()+'-faulty');
  else if(missing)flags.add(meter.toLowerCase()+'-incomplete');
  // Preserve the card's raw endpoints so the report can explain a reversal or approved fault.
  // A zero/empty replacement field alone is not a fault; MIS accepts it only with a real reversal.
  if(!ambiguous&&usable.length){
   result['opening'+meter]=meterValues(usable[0],meter)[0];
   result['closing'+meter]=meterValues(usable.at(-1),meter)[1];
  }
 }
 const vehicles=cards.filter(card=>card.kind==='vehicle');
 if(vehicles.length){
  const totals=vehicles.map(countedTrips);
  const sum=totals.reduce((sum,value)=>sum+(value??0),0);
  if(duplicate||totals.some(value=>value===null)||!Number.isSafeInteger(sum))flags.add('trips-incomplete');
  else result.totalTrips=sum;
 }
 if(flags.size)result.flags=[...flags].sort();
 return result;
}

// Project in SQL: employee details, scan payloads, attachments and approval identities never leave MIS.
const FIELDS=['door','registration','bookShiftCode','cardShift','batchShift','shiftName','manualShift','shiftPeriod','masterShiftStart','shiftHours','timeMode','openingHmr','closingHmr','openingKmr','closingKmr','replacementHmr','replacementKmr','machineOpening','machineClosing','shiftStatus','cardNumber','scanCardNumber','aFormNo','jobCardNo','drillCardNo','totalTrips'];
const projection=FIELDS.flatMap(field=>[literal(field),'mis_log_books.data->'+literal(field)]).join(',');
const DATA_SQL="jsonb_build_object("+projection+","
 +" 'shiftCardOrder',jsonb_build_object('position',mis_log_books.data#>'{shiftCardOrder,position}'),"
 +" 'meterFaultApproval',CASE WHEN mis_log_books.data#>>'{meterFaultApproval,id}' IS NOT NULL AND mis_log_books.data#>>'{meterFaultApproval,verifiedAt}' IS NOT NULL THEN jsonb_build_object('id',true,'verifiedAt',true,'meters',mis_log_books.data#>'{meterFaultApproval,meters}') ELSE NULL END,"
 +" 'trips',CASE WHEN jsonb_typeof(mis_log_books.data->'trips')='array' THEN (SELECT COALESCE(jsonb_agg(CASE WHEN jsonb_typeof(t)='object' THEN jsonb_build_object('tripCount',t->'tripCount','loadingTime',t->'loadingTime','unloadingTime',t->'unloadingTime','timeEstimates',jsonb_build_object('loadingTime',jsonb_build_object('value',t#>'{timeEstimates,loadingTime,value}','anchorField',t#>'{timeEstimates,loadingTime,anchorField}','anchorValue',t#>'{timeEstimates,loadingTime,anchorValue}'))) ELSE NULL END),'[]'::jsonb) FROM jsonb_array_elements(mis_log_books.data->'trips') t) ELSE NULL END)";


function monthWindows(from,to){
 const windows=[];let start=from;
 while(start<=to){
  const next=new Date(start+'T00:00:00Z');next.setUTCDate(1);next.setUTCMonth(next.getUTCMonth()+1);
  const nextDay=next.toISOString().slice(0,10),last=new Date(next.getTime()-86400000).toISOString().slice(0,10);
  windows.push([start,last<to?last:to]);start=nextDay;
 }
 return windows;
}

/** The caller supplies a read-only, request-scoped database and explicit authorized sites. */
export async function loadPerformanceReadings({pool,from,to,sites}){
 if(!validDate(from)||!validDate(to)||to<from||(Date.parse(to)-Date.parse(from))/86400000>365)throw new TypeError('Choose a valid MIS reading range of at most 366 days.');
 if(!Array.isArray(sites))throw new TypeError('Explicit authorized sites are required.');
 const allowed=[...new Set(sites.map(canonicalSite).filter(Boolean))];
 if(!allowed.length||to<START)return [];
 const started=Date.now(),reader=activeBookReader(pool);
 const available=(await pool.query("SELECT to_regclass('pulse_master_links')::text AS links,to_regclass('master_records')::text AS masters")).rows[0]||{};
 const master=available.masters?"LEFT JOIN master_records m ON m.id=mis_log_books.asset_id AND m.master_name='Equipment master'":'';
 const link=available.links?"LEFT JOIN pulse_master_links p ON p.local_id=mis_log_books.asset_id AND p.master_name='Equipment master'":'';
 const siteExpression="COALESCE(NULLIF(mis_log_books.data->>'location',''),mis_log_books.site)";
 const sql="SELECT mis_log_books.id::text AS id,mis_log_books.book_type,mis_log_books.book_date::text AS book_date,"+siteExpression+" AS site,mis_log_books.asset_id::text AS mis_asset_id,"
 +(available.links?'p.source_id':"''::text")+" AS pulse_asset_id,"+(available.masters?"m.record_data->>'door'":"''::text")+" AS master_door,"+(available.masters?"COALESCE(m.record_data->>'registration',m.record_data->>'reg','')":"''::text")+" AS registration,"+DATA_SQL+" AS data"
 +" FROM mis_log_books "+master+" "+link+" WHERE mis_log_books.book_type IN ('vehicle','equipment','lmv','dlb')"
 +" AND mis_log_books.book_date BETWEEN $1::date AND $2::date AND "+normalizedSiteSql(siteExpression)+"=ANY($3::text[])"
 +" ORDER BY mis_log_books.book_date,mis_log_books.id LIMIT "+(CARD_LIMIT+1);
 const result=[];
 // No parallel reads: one request cannot occupy a pool connection for each site.
 // The route's report lane and statement timeout bound concurrency and each in-flight SELECT.
 for(const [start,end] of monthWindows(from<START?START:from,to))for(const site of allowed){
  if(Date.now()-started>MAX_READ_MS)throw new Error('MIS performance reading took too long. Choose a shorter range.');
  const {rows}=await reader.query(sql,[start,end,siteSqlSpellings([site])]);
  if(rows.length>CARD_LIMIT)throw new Error('Too many MIS cards in one site-month for a performance reading.');
  const groups=new Map();
  for(const [index,row] of rows.entries()){
   if(index&&index%500===0)await yieldLoop();
   const recordSite=canonicalSite(row.site);if(recordSite!==site)continue;
   const data={...row.data,location:row.site},date=text(row.book_date);
   if(!validDate(date)||date<start||date>end||date<START)continue;
   const assetId=text(row.pulse_asset_id),door=text(row.master_door||data.door),localId=text(row.mis_asset_id);
   // A missing source link must never be replaced by numeric-ID equality across applications.
   const identity=localId?'mis:'+localId:'unlinked:'+fleetDoorKey(door)+':'+text(row.id);
   const card={id:text(row.id),date,site:recordSite,kind:row.book_type,data,assetId,door,registration:text(row.registration||data.registration),shift:duty(data,row.book_type)};
   if(!groups.has(identity))groups.set(identity,[]);groups.get(identity).push(card);
  }
  let index=0;
  for(const cards of groups.values()){
   if(++index%100===0)await yieldLoop();
   result.push(aggregateCards(cards));
   if(result.length>SUMMARY_LIMIT)throw new Error('Too many monthly equipment summaries for one performance reading. Choose fewer sites or months.');
  }
  await yieldLoop();
 }
 return result.sort((a,b)=>a.month.localeCompare(b.month)||a.site.localeCompare(b.site)||a.door.localeCompare(b.door,undefined,{numeric:true}));
}
