import {normalizedSiteSql,siteSqlSpellings} from './site-location-sql.mjs';
import {activeBookReader,activeLogBookFilter} from './active-log-books.mjs';
import {operationalDate} from './operational-start.mjs';
import {canonicalSiteName} from './site-location.mjs';
import {isUnloadingOnlyTrip} from './trip-card-rules.mjs';
import {fleetDoorKey} from './scan-fleet-door.mjs';

export const validTripTime=value=>/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value||'');
export function validTripTimes(row){
 return Boolean(row.loadingTime||row.unloadingTime)&&['loadingTime','unloadingTime'].every(key=>!row[key]||validTripTime(row[key]));
}
export const vlbCountedTrips=(row,timeMode)=>timeMode==='without'||validTripTime(row.loadingTime)&&!isUnloadingOnlyTrip(row)?Number(row.tripCount)||0:0;
const keyFor=data=>JSON.stringify([canonicalSiteName(data.location),fleetDoorKey(data.door)]);
const seconds=value=>String(value).split(':').reduce((n,v,i)=>n+Number(v)*[3600,60,1][i],0);
function eventTime(data,time){
 let stamp=Date.parse(data.bookDate+'T00:00:00Z')+seconds(time)*1000;
 if(data.masterShiftStart&&seconds(time)<seconds(data.masterShiftStart))stamp+=86400000;
 return stamp;
}
const reference=(record,index)=>({logBookId:String(record.id),bookNo:record.book_no,row:index+1,driverId:record.data.employeeId,driverName:record.data.employeeName,date:record.data.bookDate,shiftId:record.data.shiftId});

// Rebuild from active source cards on every read. Corrections, deletion, late scans
// and uploads in reverse order therefore cannot leave stale or duplicate links.
export function linkVlbTripHandovers(records){
 const output=records.filter(r=>operationalDate(r.data?.bookDate)).map(record=>({...record,data:{...record.data,trips:(record.data.trips||[]).map(row=>({...row,handoverLinks:[]}))}}));
 const groups=new Map();
 for(const record of output){
  const data=record.data;data.openingTrips=0;data.endingTrips=0;data.completedTrips=0;
  for(const [index,row] of data.trips.entries()){
   const count=Number(row.tripCount)||0,loading=Boolean(row.loadingTime)&&!isUnloadingOnlyTrip(row),unloading=Boolean(row.unloadingTime);
   data.openingTrips+=loading?count:0;data.endingTrips+=unloading?count:0;
   row.completedTrips=vlbCountedTrips(row,data.timeMode);data.completedTrips+=row.completedTrips;
   if(data.timeMode==='without'||loading&&unloading){row.tripStatus='closed';continue;}
   row.tripStatus=loading?'open':'awaiting-loading';row.unmatchedTrips=count;
   if(!validTripTimes(row)||!data.door||!data.location)continue;
   const key=keyFor(data);if(!groups.has(key))groups.set(key,[]);
   groups.get(key).push({record,index,row,loading,time:eventTime(data,loading?row.loadingTime:row.unloadingTime),remaining:count});
  }
 }
 for(const events of groups.values()){
  events.sort((a,b)=>a.time-b.time||String(a.record.id).localeCompare(String(b.record.id),undefined,{numeric:true})||a.index-b.index);
  const open=[];
  for(const end of events){
   if(end.loading){open.push(end);continue;}
   while(end.remaining&&open.length){
    const start=open[0],count=Math.min(start.remaining,end.remaining);
    if(!count){open.shift();continue;}
    const tripId=String(start.record.id)+':'+(start.index+1);
    const durationMinutes=(end.time-start.time)/60000;
    start.row.handoverLinks.push({tripId,role:'loading',tripCount:count,loadingTime:start.row.loadingTime,unloadingTime:end.row.unloadingTime,durationMinutes,counterpart:reference(end.record,end.index)});
    end.row.handoverLinks.push({tripId,role:'unloading',tripCount:count,loadingTime:start.row.loadingTime,unloadingTime:end.row.unloadingTime,durationMinutes,counterpart:reference(start.record,start.index)});
    start.remaining-=count;end.remaining-=count;start.row.unmatchedTrips=start.remaining;end.row.unmatchedTrips=end.remaining;
    start.row.tripStatus=start.remaining?'partly-closed':'closed';end.row.tripStatus=end.remaining?'partly-closed':'closed';
    if(!start.remaining)open.shift();
   }
  }
 }
 for(const record of output)record.data.totalTrips=record.data.completedTrips;
 return output;
}

// The trip counts linkVlbTripHandovers writes on each card (completed, opening, ending, total and each row's completed
// trips), without the handover links. They come from the card's own rows only, so a reading that keeps no handover
// detail (the full Operations reading) needs neither the other cards nor the second database read.
export function withVlbTripCounts(records){
 return records.filter(r=>operationalDate(r.data?.bookDate)).map(record=>{
  const data={...record.data,openingTrips:0,endingTrips:0,completedTrips:0};
  data.trips=(record.data.trips||[]).map(source=>{
   const row={...source},count=Number(row.tripCount)||0;
   data.openingTrips+=Boolean(row.loadingTime)&&!isUnloadingOnlyTrip(row)?count:0;data.endingTrips+=row.unloadingTime?count:0;
   row.completedTrips=vlbCountedTrips(row,data.timeMode);data.completedTrips+=row.completedTrips;
   return row;
  });
  data.totalTrips=data.completedTrips;
  return {...record,data};
 });
}

// The site and door of every card with a trip waiting for its other half (the cards whose partners are read).
export const handoverDoorKey=data=>keyFor(data);
export function handoverKeys(records){
 return new Set(records.filter(record=>record.data?.location&&record.data?.door&&record.data.timeMode!=='without'&&(record.data.trips||[]).some(row=>validTripTimes(row)&&Boolean(row.loadingTime&&!isUnloadingOnlyTrip(row))!==Boolean(row.unloadingTime))).map(record=>keyFor(record.data)));
}
// withVlbTripHandovers with the partner cards already read (3 Dec 2026: Trip Timing's step thread links the cards it holds;
// the server reads the partners as text and hands them over). Partners at a site and door with no open trip among the
// records are left out, so handing over more partners than needed changes nothing.
export function linkWithPartners(records,partners=[]){
 const keys=handoverKeys(records);
 if(!keys.size)return linkVlbTripHandovers(records);
 const all=new Map(partners.filter(row=>row?.data&&keys.has(keyFor(row.data))).map(row=>[String(row.id),row]));
 for(const row of records)all.set(String(row.id),row);
 const linked=new Map(linkVlbTripHandovers([...all.values()]).map(row=>[String(row.id),row]));
 return records.map(row=>linked.get(String(row.id)));
}

// Partner cards kept between reads (15 Dec 2026). Opening a VLB batch read, for every vehicle of the batch with a trip
// waiting for its other half, every such card of that vehicle since 1 Nov in full: on live 1 s typical and 2.6 s at worst
// of the page, and the whole cards parsed again at every build. Those cards are mostly days old and do not change, so the
// server keeps what the linker reads of each (the fields below) under the card's row version (xmin and ctid: every
// update, also two in one transaction, gives a version of its own). The cards found are those of the uncached search
// (cachedPartners says how); only a card new or changed since it was kept is read again.
// The query reads the table with ONLY and the active-card filter written in (activeLogBookFilter), because the active
// reader's subquery hides the row version; the cards found are the same.
// The server turns it on once (useHandoverPartnerCache in server.mjs) for its one database. Anything else (tests, the
// scan engines, the speed bench, which start more than one database in one process) reads as before.
export const PARTNER_CARD_FIELDS=['location','door','bookDate','masterShiftStart','timeMode','employeeId','employeeName','shiftId'];
export const PARTNER_TRIP_FIELDS=['tripCount','loadingTime','unloadingTime','timeEstimates'];
const own=(object,key)=>Object.prototype.hasOwnProperty.call(object,key);
const pickOwn=(object,fields)=>{const out={};for(const key of fields)if(own(object,key))out[key]=object[key];return out;};
// What the linker reads of a partner, exactly: a missing key stays missing and a null stays null.
export function partnerData(data){
 if(!data||typeof data!=='object'||Array.isArray(data))return data;
 const out=pickOwn(data,PARTNER_CARD_FIELDS);
 if(own(data,'trips'))out.trips=Array.isArray(data.trips)?data.trips.map(row=>row&&typeof row==='object'&&!Array.isArray(row)?pickOwn(row,PARTNER_TRIP_FIELDS):row):data.trips;
 return out;
}
const VERSION_SQL="xmin::text||':'||ctid::text";
// The cards kept as text (each read gets cards of its own, in little memory), up to maxCards, the oldest used dropped
// first. A card dropped is read again when it is wanted.
export function createPartnerCache({maxCards=100000}={}){
 const cards=new Map(),doors=new Map(),stats={reads:0,cardsRead:0,cardsKept:0,doorsRead:0};
 const put=(map,limit,key,value)=>{map.delete(key);map.set(key,value);while(map.size>limit)map.delete(map.keys().next().value);};
 const keep=(key,value)=>put(cards,maxCards,key,value);
 // doors: each handover card's site and door key under its row version (a few bytes a card, so many more are kept).
 const keepDoor=(key,value)=>put(doors,Math.max(maxCards,300000),key,value);
 return {cards,doors,stats,keep,keepDoor};
}
let activeCache=null;
export function useHandoverPartnerCache(cache=createPartnerCache()){activeCache=cache;return cache;}
export const handoverPartnerCacheStats=()=>activeCache?{...activeCache.stats,cards:activeCache.cards.size,doors:activeCache.doors.size}:null;
async function cachedPartners(client,records,keys,permittedSites,cache){
 const reader=activeBookReader(client),active=await activeLogBookFilter(client);
 cache.stats.reads++;
 // 22 Dec 2026: asking for every handover card's site and door opened each card's whole data several times over, at
 // every read, for every site. First ask only for ids and row versions, read site and door only of a card new or changed,
 // then apply the active-card and site filters only to the cards of this batch's doors.
 const handover=`book_type='vehicle' AND deleted_at IS NULL AND book_date>=$$2026-11-01$$ AND ($1::text[] IS NULL OR site=ANY($1::text[])) AND mis_vlb_has_handover_trip(data)`;
 const listed=(await reader.query(`SELECT id::text AS key,${VERSION_SQL} AS version FROM ONLY mis_log_books WHERE ${handover}`,[permittedSites])).rows;
 const possible=[],changed=[];
 for(const row of listed){const kept=cache.doors.get(row.key);if(kept?.version!==row.version)changed.push(row.key);else if(keys.has(kept.door))possible.push(row.key);}
 if(changed.length){
  const read=(await reader.query(`SELECT id::text AS key,${VERSION_SQL} AS version,data->>'location' AS location,data->>'door' AS door FROM ONLY mis_log_books WHERE id=ANY($1::bigint[])`,[changed])).rows;
  cache.stats.doorsRead+=read.length;
  for(const row of read){const door=keyFor(row);cache.keepDoor(row.key,{version:row.version,door});if(keys.has(door))possible.push(row.key);}
 }
 const found=possible.length?(await reader.query(`SELECT id::text AS key,${VERSION_SQL} AS version FROM ONLY mis_log_books
 WHERE ${active} AND ${handover}
 AND ${normalizedSiteSql("data->>'location'")}=ANY($2::text[]) AND id=ANY($3::bigint[])`,[permittedSites,siteSqlSpellings(records.map(record=>record.data?.location).filter(Boolean)),possible])).rows:[];
 const wanted=new Map(found.map(row=>[row.key,row.version]));
 const out=[],missing=[];
 for(const [id,version] of wanted){const kept=cache.cards.get(id);if(kept?.version===version){out.push(JSON.parse(kept.text));cache.keep(id,kept);}else missing.push(id);}
 cache.stats.cardsKept+=out.length;
 if(missing.length){
  // The uncached read's partner query, with the version: a card changed since it was found is answered as it is now.
  const read=(await reader.query(`SELECT id,id::text AS key,${VERSION_SQL} AS version,book_no,book_type,data FROM ONLY mis_log_books WHERE ${active} AND id=ANY($1::bigint[]) AND book_type='vehicle' AND deleted_at IS NULL AND book_date>=$$2026-11-01$$ AND ($2::text[] IS NULL OR site=ANY($2::text[]))`,[missing,permittedSites])).rows;
  cache.stats.cardsRead+=read.length;
  for(const row of read){const card={id:row.id,book_no:row.book_no,book_type:row.book_type,data:partnerData(row.data)};cache.keep(row.key,{version:row.version,text:JSON.stringify(card)});out.push(card);}
 }
 return out;
}

export async function withVlbTripHandovers(client,records,permittedSites=null,{cache=activeCache}={}){
 if(!records.length)return records;
 // Complete trips never enter the handover queue. Most manual saves need only
 // their own counts, not every historical card's trips and copied Pulse feed.
 const keys=handoverKeys(records);
 if(!keys.size)return linkVlbTripHandovers(records);
 if(cache){
  const partners=await cachedPartners(client,records,keys,permittedSites,cache);
  const all=new Map(partners.map(row=>[String(row.id),row]));for(const row of records)all.set(String(row.id),row);
  const linked=new Map(linkVlbTripHandovers([...all.values()]).map(row=>[String(row.id),row]));
  return records.map(row=>linked.get(String(row.id)));
 }
 // Match with the same JavaScript site/door rules as the linker. Fetch only
 // identity fields first so aliases and arbitrarily old open trips still work.
 const candidates=(await activeBookReader(client).query(`SELECT data->>'location' AS location,data->>'door' AS door,array_agg(id) AS ids FROM mis_log_books
 WHERE book_type='vehicle' AND deleted_at IS NULL AND book_date>=$$2026-11-01$$ AND ($1::text[] IS NULL OR site=ANY($1::text[]))
 AND ${normalizedSiteSql("data->>'location'")}=ANY($2::text[])
 AND mis_vlb_has_handover_trip(data)
 GROUP BY data->>'location',data->>'door'`,[permittedSites,siteSqlSpellings(records.map(record=>record.data?.location).filter(Boolean))])).rows;
 // Send each raw spelling once, while retaining the primary-key lookup for the
 // selected cards. Grouping must not add a date limit or change FIFO ordering.
 const ids=candidates.filter(row=>keys.has(keyFor(row))).flatMap(row=>row.ids);
 const partial=ids.length?(await activeBookReader(client).query('SELECT id,book_no,book_type,data FROM mis_log_books WHERE id=ANY($1::bigint[]) AND book_type=\'vehicle\' AND deleted_at IS NULL AND book_date>=$$2026-11-01$$ AND ($2::text[] IS NULL OR site=ANY($2::text[]))',[ids,permittedSites])).rows:[];
 const all=new Map(partial.map(row=>[String(row.id),row]));for(const row of records)all.set(String(row.id),row);
 const linked=new Map(linkVlbTripHandovers([...all.values()]).map(row=>[String(row.id),row]));
 return records.map(row=>linked.get(String(row.id)));
}

// Unfinished trips (Pulse errors 6-10, owner 30 Nov 2026: "for the unfinished trip we will not change anything in back
// but I don't want this thing to continue further"). Jayant V118, 1 Nov Shift C, record 7224: the last trip loaded at
// 04:03 and was never unloaded on any card. A card with a book date from 1 December 2026 (shared/duty-date-rules.mjs)
// follows two rules, on every save (manual, scan, approve, post, API); November cards keep what they hold:
// 1. On one card a trip with a loading time and no unloading time can only be the last trip: a later trip that loads
//    means the earlier one ended, and its unloading time must be entered from the card.
// 2. When the vehicle's card of the previous shift ends with such an open trip, this card must begin with that trip's
//    unloading (a row with the unloading time only) before its first new loading. The linker above then joins the two
//    rows and counts the trip once.
const filled=value=>String(value??'').trim()!=='';
const loadingOnlyRow=row=>Boolean(row)&&filled(row.loadingTime)&&!filled(row.unloadingTime)&&!isUnloadingOnlyTrip(row);
const timedRows=card=>(card?.trips||[]).filter(row=>row&&(filled(row.loadingTime)||filled(row.unloadingTime)));
export function unfinishedTripIssues(card){
 if(!card||card.timeMode==='without'||!Array.isArray(card.trips))return {};
 const trips=card.trips,issues={};
 trips.forEach((row,i)=>{
  if(!loadingOnlyRow(row))return;
  const j=trips.findIndex((next,k)=>k>i&&next&&filled(next.loadingTime)&&!isUnloadingOnlyTrip(next));
  if(j<0)return;
  issues[`trips.${i}.unloadingTime`]=`Trip ${i+1} loaded at ${String(row.loadingTime).trim()} has no unloading time, but trip ${j+1} loads after it. Enter trip ${i+1}'s unloading time from the card: a trip cannot stay unfinished while new trips start.`;
 });
 return issues;
}
// The open last trip of a card ({row, index}), or null.
export function openLastTrip(card){
 if(!card||card.timeMode==='without')return null;
 const last=timedRows(card).at(-1);
 return loadingOnlyRow(last)?{row:last,index:card.trips.indexOf(last)}:null;
}
export const startsWithUnloading=card=>{const first=timedRows(card)[0];return Boolean(first&&isUnloadingOnlyTrip(first));};
