import {activeBookReader} from '../../shared/active-log-books.mjs';
// Log book pieces (owner, 3 Dec 2026): the saved VLB and ELB cards Trip Timing & Gap and Loading (Chart) read, one piece
// per site and book date, built at 4 a.m. (server/services/report-prebuild.mjs) and kept in mis_report_pieces.
//
// A piece holds the rows exactly as the log-books-only reading reads them (id, book_no, book_type and the card data
// without the scan details in TIMING_UNUSED_CARD_FIELDS). Its fingerprint is worked out from the cards of that site-day:
// how many, the sum of their ids and of their revisions, and the newest change. Every save, edit, correction, delete and
// restore of a card raises its revision, so a card changed after 4 a.m. changes its site-day's fingerprint, and that
// site-day is read live at the next open and stored again ("Show at once"); the other site-days come from their pieces.
// The fingerprint and the rows of a site-day read live come from the same statement, so a piece never carries rows of a
// different moment than its fingerprint says.
//
// Only the raw rows are kept. The linking of handover trips (which can reach cards of other dates), the masters, the
// batches, the fleet and the Pulse breakdowns are still read at each open, as before.
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {withVlbTripHandovers,handoverDoorKey} from '../../shared/vlb-trip-handover.mjs';
import {siteAllowed} from '../../shared/log-book-access.mjs';
import {TIMING_UNUSED_CARD_FIELDS,logBooksForTiming} from '../rules/timing-card-fields.mjs';
import {readPieces,readPieceBuffers,writePieces,unpackPiece,pieceKey,reportPrebuildEnabled} from './report-pieces.mjs';

export const LOGBOOK_FAMILY='logbooks';
// Changing the fields the reading leaves out changes the form, so every stored piece is built again.
export const LOGBOOK_PIECE_FORM='logbooks-v1|'+createHash('sha1').update(JSON.stringify([...TIMING_UNUSED_CARD_FIELDS].sort())).digest('hex');

const CARDS="FROM mis_log_books WHERE deleted_at IS NULL AND book_date>=$$2026-11-01$$ AND book_date BETWEEN $1 AND $2 AND book_type IN ('vehicle','equipment')";
// The reading as it was before the pieces; still used when REPORT_PREBUILD=0.
const LIVE_SQL="SELECT id,book_no,book_type,data - $3::text[] AS data "+CARDS+" ORDER BY book_date,id";
const mark=over=>`(count(*)${over})::text||':'||(sum(id)${over})::text||':'||(sum(revision)${over})::text||':'||COALESCE(floor(extract(epoch FROM (max(updated_at)${over}))*1000000)::bigint::text,'')`;
const SIGNATURES_SQL=`SELECT site,book_date::text AS date,${mark('')} AS mark ${CARDS} GROUP BY site,book_date`;
const DAYS_SQL=`SELECT id,book_no,book_type,data - $3::text[] AS data,site,book_date::text AS date,${mark(' OVER w')} AS mark
 FROM mis_log_books WHERE book_type IN ('vehicle','equipment') AND deleted_at IS NULL AND book_date>=$$2026-11-01$$
 AND book_date=ANY($1::date[]) AND site=ANY($2::text[]) WINDOW w AS (PARTITION BY site,book_date) ORDER BY book_date,id`;
const fingerprint=value=>LOGBOOK_PIECE_FORM+'|'+value;

export async function logbookDaySignatures(client,{from,to}){
 const {rows}=await activeBookReader(client).query(SIGNATURES_SQL,[from,to]);
 return new Map(rows.map(r=>[pieceKey(r.site,r.date),{site:r.site,date:r.date,fingerprint:fingerprint(r.mark)}]));
}

// The cards of the given site-days, read live, with each site-day's fingerprint from the same statement.
async function readDays(client,days){
 const wanted=new Set(days.map(d=>pieceKey(d.site,d.date)));
 const dates=[...new Set(days.map(d=>d.date))],sites=[...new Set(days.map(d=>d.site))];
 const {rows}=await activeBookReader(client).query(DAYS_SQL,[dates,sites,TIMING_UNUSED_CARD_FIELDS]);
 const found=new Map();
 for(const {site,date,mark:value,...row} of rows){
  const key=pieceKey(site,date);if(!wanted.has(key))continue;
  if(!found.has(key))found.set(key,{site,date,fingerprint:fingerprint(value),rows:[]});
  found.get(key).rows.push(row);
 }
 return found;
}
const asPieces=(days,ms)=>[...days.values()].map(day=>({site:day.site,date:day.date,fingerprint:day.fingerprint,value:day.rows,rows:day.rows.length,buildMs:ms}));

// The same site-days as text (review of 3 Dec 2026): the database writes each row as JSON, and a site-day's text is its
// rows joined, so the server's main thread never parses the cards; the step thread does. The row has the fields and the
// order of the rows above (the id as text, as the database driver gives a bigint).
const ROW_TEXT="json_build_object('id',id::text,'book_no',book_no,'book_type',book_type,'data',data - $3::text[])::text";
const DAY_TEXTS_SQL=`SELECT site,book_date::text AS date,${mark(' OVER w')} AS mark,${ROW_TEXT} AS row
 FROM mis_log_books WHERE book_type IN ('vehicle','equipment') AND deleted_at IS NULL AND book_date>=$$2026-11-01$$
 AND book_date=ANY($1::date[]) AND site=ANY($2::text[]) WINDOW w AS (PARTITION BY site,book_date) ORDER BY book_date,id`;
async function readDayTexts(client,days){
 const wanted=new Set(days.map(d=>pieceKey(d.site,d.date)));
 const dates=[...new Set(days.map(d=>d.date))],sites=[...new Set(days.map(d=>d.site))];
 const {rows}=await activeBookReader(client).query(DAY_TEXTS_SQL,[dates,sites,TIMING_UNUSED_CARD_FIELDS]);
 const found=new Map();
 for(const {site,date,mark:value,row} of rows){
  const key=pieceKey(site,date);if(!wanted.has(key))continue;
  if(!found.has(key))found.set(key,{site,date,fingerprint:fingerprint(value),rows:[]});
  found.get(key).rows.push(row);
 }
 for(const day of found.values()){day.count=day.rows.length;day.text='['+day.rows.join(',')+']';delete day.rows;}
 return found;
}
const asTextPieces=(days,ms)=>[...days.values()].map(day=>({site:day.site,date:day.date,fingerprint:day.fingerprint,text:day.text,rows:day.count,buildMs:ms}));

export async function buildLogbookPieces(client,days){
 if(!days.length)return {written:0,bytes:0};
 const started=performance.now();
 const built=await readDayTexts(client,days);
 return writePieces(client,LOGBOOK_FAMILY,asTextPieces(built,(performance.now()-started)/Math.max(1,built.size)));
}

export async function readLogbookRows(client,{from,to},{useStore=reportPrebuildEnabled(),store=true}={}){
 const started=performance.now();
 const done=(rows,stored,built)=>({rows,stats:{stored,built,ms:Math.round(performance.now()-started)}});
 if(!useStore)return done((await activeBookReader(client).query(LIVE_SQL,[from,to,TIMING_UNUSED_CARD_FIELDS])).rows,0,0);
 const signatures=await logbookDaySignatures(client,{from,to});
 const pieces=signatures.size?await readPieces(client,{family:LOGBOOK_FAMILY,from,to}):new Map();
 const parts=[],stale=[];
 for(const [key,day] of signatures){
  const piece=pieces.get(key);
  let rows=null;
  if(piece&&piece.fingerprint===day.fingerprint)try{rows=unpackPiece(piece.piece);}catch{rows=null;}
  if(Array.isArray(rows))parts.push({date:day.date,rows});else stale.push(day);
 }
 const stored=parts.length;
 if(stale.length){
  const readStarted=performance.now();
  const built=await readDays(client,stale);
  for(const day of built.values())parts.push({date:day.date,rows:day.rows});
  // A piece that cannot be stored now is built again at the next open or at 4 a.m.; the open itself goes on.
  if(store)await writePieces(client,LOGBOOK_FAMILY,asPieces(built,(performance.now()-readStarted)/Math.max(1,built.size)))
   .catch(error=>console.warn('[report-pieces] log book pieces not stored:',error?.message||error));
 }
 const ordered=parts.flatMap(part=>part.rows.map(row=>[part.date,Number(row.id),row]))
  .sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:a[1]-b[1]).map(entry=>entry[2]);
 return done(ordered,stored,stale.length);
}

// Loading Equipment-wise Report: the stage of every batch in the dates, and the site machines of those batches with no
// saved ELB (only where the two-stage batch tables exist).
const BATCHES_SQL="SELECT site,book_date::text AS date,shift,CASE WHEN closed_at IS NOT NULL THEN 'closed' ELSE stage END AS stage FROM mis_vlb_batches WHERE deleted_at IS NULL AND archived_at IS NULL AND book_date>=$$2026-11-01$$ AND book_date BETWEEN $1 AND $2 ORDER BY book_date,id";
const FLEET_SQL="SELECT b.site,b.book_date::text AS date,b.shift,f.asset_id::text AS \"assetId\",f.door,f.equipment_name AS name,f.equipment_group AS \"group\" FROM mis_vlb_batch_fleet f JOIN mis_vlb_batches b ON b.id=f.batch_id WHERE b.deleted_at IS NULL AND b.archived_at IS NULL AND f.logbook_id IS NULL AND b.book_date>=$$2026-11-01$$ AND b.book_date BETWEEN $1 AND $2 ORDER BY b.book_date,b.id,f.door";

// The marks a held reading of Trip Timing & Gap or Loading (Chart) is kept by (server/routes/timing-steps-api.mjs). When
// any of them changes the reading may differ, so the next press reads it again:
//  pieces   the fingerprint of every site-day of the dates (the cards themselves, as the pieces above);
//  edges    the vehicle cards with a handover trip on the day before and the day after the dates: their rows can join a
//           trip of the dates (last night's open trip unloaded on the next morning's card);
//  batches, fleet  the batches of the dates and their machines with no ELB, site by site, exactly as the reading reads them;
//  masters  the Equipment and Shift masters.
// Only the caller's sites count, and every list is sorted, so the marks never depend on the order rows come back in.
// The queries run one after the other, so a press never takes more than one database connection.
const EDGE_SQL=`SELECT site,book_date::text AS date,${mark('')} AS mark FROM mis_log_books WHERE book_type='vehicle' AND deleted_at IS NULL
 AND book_date>=$$2026-11-01$$ AND book_date=ANY($1::date[]) AND mis_vlb_has_handover_trip(data) GROUP BY site,book_date`;
const MASTERS_SQL="SELECT md5(COALESCE(string_agg(id::text||':'||master_name||':'||record_data::text,'|' ORDER BY id),'')) AS mark FROM master_records WHERE master_name=ANY($1::text[])";
const perSite=sql=>`SELECT site,md5(string_agg(row_to_json(t)::text,'|' ORDER BY row_to_json(t)::text)) AS mark FROM (${sql}) t GROUP BY site`;
const dayFrom=(date,days)=>new Date(Date.parse(date+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);

export async function readingMarks(client,{from,to,scope={sites:null}}){
 const mine=list=>list.filter(r=>siteAllowed(scope,r.site));
 const signatures=await logbookDaySignatures(client,{from,to});
 const edges=(await activeBookReader(client).query(EDGE_SQL,[[dayFrom(from,-1),dayFrom(to,1)]])).rows;
 const masters=(await activeBookReader(client).query(MASTERS_SQL,[['Equipment master','Shift Master']])).rows[0]?.mark||'';
 const staged=(await client.query("SELECT to_regclass('mis_vlb_batch_fleet') AS fleet")).rows[0]?.fleet;
 const batches=staged?(await activeBookReader(client).query(perSite(BATCHES_SQL),[from,to])).rows:[];
 const fleet=staged?(await activeBookReader(client).query(perSite(FLEET_SQL),[from,to])).rows:[];
 return {pieces:mine([...signatures.values()]).map(d=>d.site+'|'+d.date+'|'+d.fingerprint).sort(),
  edges:mine(edges).map(r=>r.site+'|'+r.date+'|'+r.mark).sort(),
  batches:mine(batches).map(r=>r.site+'|'+r.mark).sort(),fleet:mine(fleet).map(r=>r.site+'|'+r.mark).sort(),masters};
}

// The log-books-only reading of Trip Timing & Gap and Loading (Chart): what /api/reports/operations?parts=logbooks
// answered before 3 Dec 2026, with the cards from the pieces. deps:
//  share(task)            runs the part every person with the same dates and site access shares (the report lane);
//  filterSites(scope)     the sites of the caller (handover linking reads partner cards inside them);
//  readMasters(scope)     {assets,shifts} inside the caller's sites;
//  readBreakdowns(login,{from,to,siteAllowed})  the Pulse breakdowns for that person, or null when Pulse is not connected.
export async function timingReading(client,{from,to,scope,login},deps={}){
 const share=deps.share||(task=>task());
 const body=await share(async()=>{
  const {rows:sourceRecords,stats}=await readLogbookRows(client,{from,to},{useStore:deps.useStore??reportPrebuildEnabled()});
  const visibleRecords=sourceRecords.filter(r=>siteAllowed(scope,r.data.location));
  const vehicleRecords=visibleRecords.filter(r=>r.book_type==='vehicle');
  const linked=await (deps.withHandovers||withVlbTripHandovers)(client,vehicleRecords,await deps.filterSites(scope));
  const records=logBooksForTiming([...linked,...visibleRecords.filter(r=>r.book_type!=='vehicle')]);
  const {assets,shifts}=await deps.readMasters(scope);
  // Loading Equipment-wise Report: the stage of every batch in the dates, and the site machines of those batches with no saved ELB.
  const staged=(await client.query("SELECT to_regclass('mis_vlb_batch_fleet') AS fleet")).rows[0]?.fleet;
  const batches=staged?(await activeBookReader(client).query(BATCHES_SQL,[from,to])).rows.filter(r=>siteAllowed(scope,r.site)):[];
  const fleet=staged?(await activeBookReader(client).query(FLEET_SQL,[from,to])).rows.filter(r=>siteAllowed(scope,r.site)):[];
  return {records,assets,shifts,batches,fleet,stats};
 });
 // Loading Equipment-wise Report: the breakdowns in Pulse now, for each person apart (Pulse reads are per sign-in and
 // reused for a short while), so that a breakdown entered or closed after the ELB was saved still shows.
 const pulse=deps.readBreakdowns?await deps.readBreakdowns(login,{from,to,siteAllowed:site=>siteAllowed(scope,site)}):{pulseBreakdowns:null,pulseBreakdownsError:'Pulse is not connected.'};
 return {...body,...pulse};
}

// The reading of Trip Timing & Gap and Loading (Chart) for the step thread (review of 3 Dec 2026). The main thread only
// reads the database and hands over bytes and text; the step thread (timing-steps-engine.mjs) unpacks, parses, links the
// handover trips and keeps each site-day by its fingerprint, so a card saved later sends only its own site-day across.
//
// timingDayList: every site-day of the dates inside the caller's sites with its fingerprint, the partner cards of the
// handover trips (as text), the masters, the batches and the fleet. deps as timingReading (filterSites, readMasters).
export async function timingDayList(client,{from,to,scope={sites:null}},deps){
 const started=performance.now();
 const days=[...(await logbookDaySignatures(client,{from,to})).values()].filter(day=>siteAllowed(scope,day.site))
  .map(({site,date,fingerprint:value})=>({key:pieceKey(site,date),site,date,fingerprint:value}));
 const partners=await readPartnerTexts(client,{from,to,permittedSites:await deps.filterSites(scope)});
 const {assets,shifts}=await deps.readMasters(scope);
 const staged=(await client.query("SELECT to_regclass('mis_vlb_batch_fleet') AS fleet")).rows[0]?.fleet;
 const batches=staged?(await activeBookReader(client).query(BATCHES_SQL,[from,to])).rows.filter(r=>siteAllowed(scope,r.site)):[];
 const fleet=staged?(await activeBookReader(client).query(FLEET_SQL,[from,to])).rows.filter(r=>siteAllowed(scope,r.site)):[];
 return {days,partners,assets,shifts,batches,fleet,stats:{listMs:Math.round(performance.now()-started)}};
}

// timingDays: the site-days asked, each as its stored piece (packed) while it matches, else read live as text and stored
// again. `live` names site-days to read live whatever is stored (the step thread could not use the piece).
export async function timingDays(client,{days,live=[]},{useStore=reportPrebuildEnabled(),store=true}={}){
 const forced=new Set(live),out=[],stale=[];
 const pieces=useStore?await readPieceBuffers(client,{family:LOGBOOK_FAMILY,keys:days.filter(d=>!forced.has(d.key)).map(d=>d.key)}):new Map();
 for(const day of days){
  const piece=pieces.get(day.key);
  if(piece&&piece.fingerprint===day.fingerprint)out.push({key:day.key,date:day.date,fingerprint:day.fingerprint,piece:piece.piece});
  else stale.push(day);
 }
 if(stale.length){
  const started=performance.now();
  const built=await readDayTexts(client,stale);
  for(const day of stale){
   const read=built.get(day.key);
   // Every card of the site-day was deleted after the list was read: it has no rows now.
   out.push(read?{key:day.key,date:day.date,fingerprint:read.fingerprint,text:read.text}:{key:day.key,date:day.date,fingerprint:day.fingerprint,text:'[]'});
  }
  if(useStore&&store&&built.size)await writePieces(client,LOGBOOK_FAMILY,asTextPieces(built,(performance.now()-started)/built.size))
   .catch(error=>console.warn('[report-pieces] log book pieces not stored:',error?.message||error));
 }
 return {days:out,stats:{stored:days.length-stale.length,built:stale.length}};
}

// The partner cards withVlbTripHandovers reads, as one JSON text: every VLB in the caller's sites since 1 Nov at a site and
// door where a card of the dates has a handover trip (no date limit, as the linking needs). The doors are chosen with the
// database's own test of a handover trip, which takes in every card the linking's own test does and a few more; the step
// thread leaves out partners at doors with no open trip (linkWithPartners), so the extra ones change nothing.
const OPEN_DOORS_SQL=`SELECT DISTINCT data->>'location' AS location,data->>'door' AS door FROM mis_log_books
 WHERE book_type='vehicle' AND deleted_at IS NULL AND book_date>=$$2026-11-01$$ AND book_date BETWEEN $1 AND $2 AND mis_vlb_has_handover_trip(data)`;
const CANDIDATES_SQL=`SELECT data->>'location' AS location,data->>'door' AS door,array_agg(id) AS ids FROM mis_log_books
 WHERE book_type='vehicle' AND deleted_at IS NULL AND book_date>=$$2026-11-01$$ AND ($1::text[] IS NULL OR site=ANY($1::text[]))
 AND mis_vlb_has_handover_trip(data) GROUP BY data->>'location',data->>'door'`;
const PARTNERS_SQL=`SELECT COALESCE(json_agg(json_build_object('id',id::text,'book_no',book_no,'book_type',book_type,'data',data - $3::text[]) ORDER BY id)::text,'[]') AS partners
 FROM mis_log_books WHERE id=ANY($1::bigint[]) AND book_type='vehicle' AND deleted_at IS NULL AND book_date>=$$2026-11-01$$ AND ($2::text[] IS NULL OR site=ANY($2::text[]))`;
async function readPartnerTexts(client,{from,to,permittedSites}){
 const doors=(await activeBookReader(client).query(OPEN_DOORS_SQL,[from,to])).rows;
 if(!doors.length)return '[]';
 const keys=new Set(doors.map(row=>handoverDoorKey(row)));
 const ids=(await activeBookReader(client).query(CANDIDATES_SQL,[permittedSites])).rows.filter(row=>keys.has(handoverDoorKey(row))).flatMap(row=>row.ids);
 if(!ids.length)return '[]';
 return (await activeBookReader(client).query(PARTNERS_SQL,[ids,permittedSites,TIMING_UNUSED_CARD_FIELDS])).rows[0]?.partners||'[]';
}
