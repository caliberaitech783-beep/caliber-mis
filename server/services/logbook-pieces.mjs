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
import {withVlbTripHandovers} from '../../shared/vlb-trip-handover.mjs';
import {siteAllowed} from '../../shared/log-book-access.mjs';
import {TIMING_UNUSED_CARD_FIELDS,logBooksForTiming} from '../rules/timing-card-fields.mjs';
import {readPieces,writePieces,unpackPiece,pieceKey,reportPrebuildEnabled} from './report-pieces.mjs';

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
 const {rows}=await client.query(SIGNATURES_SQL,[from,to]);
 return new Map(rows.map(r=>[pieceKey(r.site,r.date),{site:r.site,date:r.date,fingerprint:fingerprint(r.mark)}]));
}

// The cards of the given site-days, read live, with each site-day's fingerprint from the same statement.
async function readDays(client,days){
 const wanted=new Set(days.map(d=>pieceKey(d.site,d.date)));
 const dates=[...new Set(days.map(d=>d.date))],sites=[...new Set(days.map(d=>d.site))];
 const {rows}=await client.query(DAYS_SQL,[dates,sites,TIMING_UNUSED_CARD_FIELDS]);
 const found=new Map();
 for(const {site,date,mark:value,...row} of rows){
  const key=pieceKey(site,date);if(!wanted.has(key))continue;
  if(!found.has(key))found.set(key,{site,date,fingerprint:fingerprint(value),rows:[]});
  found.get(key).rows.push(row);
 }
 return found;
}
const asPieces=(days,ms)=>[...days.values()].map(day=>({site:day.site,date:day.date,fingerprint:day.fingerprint,value:day.rows,rows:day.rows.length,buildMs:ms}));

export async function buildLogbookPieces(client,days){
 if(!days.length)return {written:0,bytes:0};
 const started=performance.now();
 const built=await readDays(client,days);
 return writePieces(client,LOGBOOK_FAMILY,asPieces(built,(performance.now()-started)/Math.max(1,built.size)));
}

export async function readLogbookRows(client,{from,to},{useStore=reportPrebuildEnabled(),store=true}={}){
 const started=performance.now();
 const done=(rows,stored,built)=>({rows,stats:{stored,built,ms:Math.round(performance.now()-started)}});
 if(!useStore)return done((await client.query(LIVE_SQL,[from,to,TIMING_UNUSED_CARD_FIELDS])).rows,0,0);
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
  const batches=staged?(await client.query("SELECT site,book_date::text AS date,shift,CASE WHEN closed_at IS NOT NULL THEN 'closed' ELSE stage END AS stage FROM mis_vlb_batches WHERE deleted_at IS NULL AND archived_at IS NULL AND book_date>=$$2026-11-01$$ AND book_date BETWEEN $1 AND $2 ORDER BY book_date,id",[from,to])).rows.filter(r=>siteAllowed(scope,r.site)):[];
  const fleet=staged?(await client.query("SELECT b.site,b.book_date::text AS date,b.shift,f.asset_id::text AS \"assetId\",f.door,f.equipment_name AS name,f.equipment_group AS \"group\" FROM mis_vlb_batch_fleet f JOIN mis_vlb_batches b ON b.id=f.batch_id WHERE b.deleted_at IS NULL AND b.archived_at IS NULL AND f.logbook_id IS NULL AND b.book_date>=$$2026-11-01$$ AND b.book_date BETWEEN $1 AND $2 ORDER BY b.book_date,b.id,f.door",[from,to])).rows.filter(r=>siteAllowed(scope,r.site)):[];
  return {records,assets,shifts,batches,fleet,stats};
 });
 // Loading Equipment-wise Report: the breakdowns in Pulse now, for each person apart (Pulse reads are per sign-in and
 // reused for a short while), so that a breakdown entered or closed after the ELB was saved still shows.
 const pulse=deps.readBreakdowns?await deps.readBreakdowns(login,{from,to,siteAllowed:site=>siteAllowed(scope,site)}):{pulseBreakdowns:null,pulseBreakdownsError:'Pulse is not connected.'};
 return {...body,...pulse};
}
