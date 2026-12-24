import {activeBookReader} from './active-log-books.mjs';
// Previous readings of one machine (7 Dec 2026). A new card must open at the reading its machine's previous card closed
// at: the previous card closed at 100, so the new one starts at 100, not 105. The four manual screens (VLB, LMV, DLB,
// ELB) ask this for the machine, date and shift of the card being written, fill a blank opening with the previous
// closing and say so when a typed opening differs.
// The previous card is found by the order of the work (date, then shift), never by save time, and the machine is
// followed across sites: a meter does not restart when the machine moves. A card of the same date and shift (a relief
// card saved earlier) counts as previous; among cards of one date and shift the highest closing is the latest, because
// a meter only runs forward. DLB openings instead require a strictly earlier operational shift. A reading that says nothing about the meter is skipped: a blank and the 0 of an ELB card of
// a machine that did not work.
// A VLB or LMV card with an approved meter fault (11 Dec 2026): its closing is still the previous closing when it is
// written on the card and runs forward from that card's opening. When it is not, the meter's last reading is unknown: an
// older card's closing is not offered in its place (answered as `unknown` with the card), because the shift between is
// missing and the next card would read as a mismatch.
// Keep this shared browser/server module independent of server-only report and OTP code.
const SHIFT_ORDER=Object.freeze({S1:1,S2:2,S3:3,D:4,N:5});
import {drillReadsByPeriod} from './drill-batch-shift.mjs';
import {bookShiftCode} from './trip-card-rules.mjs';
import {waivedMeters} from './meter-fault.mjs';
import {SUGGEST_RUN_LIMIT} from './reading-suggestion.mjs';

// [meter, label, opening field, closing field]; the first meter of a kind orders cards of one date and shift.
export const READING_METERS=Object.freeze({
 vehicle:[['Hmr','HMR','openingHmr','closingHmr'],['Kmr','KMR','openingKmr','closingKmr']],
 lmv:[['Hmr','HMR','openingHmr','closingHmr'],['Kmr','KMR','openingKmr','closingKmr']],
 equipment:[['Hmr','HMR','openingHmr','closingHmr']],
 dlb:[['Machine','Machine HMR','machineOpening','machineClosing'],['Compressor','Compressor HMR','compressorOpening','compressorClosing']]
});
export const PREVIOUS_READING_DAYS=45;
export const PREVIOUS_READINGS_SQL=`SELECT id,book_no,book_type,book_date::text AS book_date,site,data-'manualAttachments' AS data FROM mis_log_books
 WHERE (book_type=$1 OR ($1 IN ('vehicle','lmv') AND book_type IN ('vehicle','lmv'))) AND deleted_at IS NULL AND asset_id=$2
  AND NOT EXISTS (SELECT 1 FROM mis_vlb_batches b WHERE b.deleted_at IS NOT NULL AND b.id::text=mis_log_books.data->>'batchId') AND book_date BETWEEN ($3::date-${PREVIOUS_READING_DAYS}) AND $3::date
  AND ($4::bigint IS NULL OR id<>$4) ORDER BY book_date DESC,id DESC LIMIT 400`;

const number=value=>value===null||value===undefined||String(value).trim()===''||!Number.isFinite(Number(value))?null:Number(value);
export const readingShift=(data={},kind)=>((kind==='dlb'&&drillReadsByPeriod(data.location||data.site))?bookShiftCode(data.shiftPeriod):'')||bookShiftCode(data.bookShiftCode)||bookShiftCode(data.cardShift)||bookShiftCode(data.manualShift)||bookShiftCode(data.shiftName)||bookShiftCode(data.shiftPeriod);
const rank=shift=>SHIFT_ORDER[shift]||0;

export const readingCardNumber=(data={},kind='vehicle')=>String(data.cardNumber||data.scanCardNumber||(kind==='equipment'?data.jobCardNo:kind==='dlb'?data.drillCardNo:data.aFormNo)||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
// Re-scans and additional sheets of one printed card are not meter neighbours.
// Card numbers can be reused on another duty date/shift or another machine.
export function sameReadingCard(a={},b={},kind='vehicle'){
 const number=readingCardNumber(a,kind),shift=readingShift(a,kind);
 return Boolean(number&&number===readingCardNumber(b,kind)&&a.bookDate&&a.bookDate===b.bookDate&&shift&&shift===readingShift(b,kind)
  &&(!a.assetId||!b.assetId||String(a.assetId)===String(b.assetId)));
}

const faultMeter=(kind,data,meter)=>(kind==='vehicle'||kind==='lmv')&&waivedMeters(data).has(meter);
// The closing a card leaves for the next one, or null when the card says nothing about the meter. The save check
// (server/rules/vlb-meter-continuity.mjs) reads the same, so the screen and the save always compare with one figure.
export function knownClosing(kind,data,meter,field){
 const value=number(data[field]);
 if(value===null||value<0)return null;
 if(kind==='equipment'&&value===0&&data.shiftStatus&&data.shiftStatus!=='working')return null;
 if(faultMeter(kind,data,meter)){
  const opening=number(data[field.replace('closing','opening')]);
  if(value===0||(opening!==null&&(value<opening||value-opening>SUGGEST_RUN_LIMIT[meter])))return null;
 }
 return value;
}

// cards: rows of PREVIOUS_READINGS_SQL. Answers the latest `limit` cards before the card being written and, for each
// opening field, the closing it should continue from with the card that closing is on.
export function previousReadings({kind,bookDate,shift,cardNumber='',assetId},cards=[],limit=3){
 const meters=READING_METERS[kind];
 if(!meters||!/^\d{4}-\d{2}-\d{2}$/.test(String(bookDate||'')))return {cards:[],previous:{}};
 const own=rank(bookShiftCode(shift));
 const current={bookDate,bookShiftCode:shift,cardNumber,assetId};
 const listed=cards.filter(card=>!sameReadingCard(current,{...card.data,bookDate:card.book_date||card.data?.bookDate},kind)).map(card=>{
  const data=card.data||{},code=readingShift({...data,location:data.location||card.site},kind);
  const readings=Object.fromEntries(meters.flatMap(([meter,,opening,closing])=>[[opening,number(data[opening])],[closing,knownClosing(kind,data,meter,closing)]]));
  const unknown=meters.filter(([meter,,,closing])=>readings[closing]===null&&faultMeter(kind,data,meter)).map(([,,opening])=>opening);
  return {id:String(card.id),bookNo:card.book_no,...(card.book_type&&card.book_type!==kind?{sourceKind:card.book_type}:{}),date:String(card.book_date||data.bookDate||''),shift:code,rank:rank(code),site:card.site||data.location||'',batch:data.batchName||'',cardNo:data.scanCardNumber||data.aFormNo||data.jobCardNo||data.drillCardNo||'',readings,position:Number(data.shiftCardOrder?.position)||0,unknown};
 }).filter(card=>card.date&&(card.date<bookDate||(card.date===bookDate&&own>0&&card.rank>0&&(kind==='dlb'?card.rank<own:card.rank<=own))));
 const lead=meters[0][3];
 // Cards of one date and shift marked first and second by the user (shared/shift-card-order.mjs) follow that order.
 listed.sort((a,b)=>b.date.localeCompare(a.date)||b.rank-a.rank||(a.position&&b.position?b.position-a.position:0)||(b.readings[lead]??-1)-(a.readings[lead]??-1)||Number(b.id)-Number(a.id));
 const previous={},unknown={};
 for(const [, ,opening,closing] of meters){
  const card=listed.find(item=>item.readings[closing]!==null||item.unknown.includes(opening));
  if(!card)continue;
  const from={bookNo:card.bookNo,date:card.date,shift:card.shift,site:card.site};
  if(card.readings[closing]===null)unknown[opening]=from;
  else previous[opening]={value:card.readings[closing],...from};
 }
 return {cards:listed.slice(0,limit).map(({rank:_,position:__,unknown:___,...card})=>card),previous,...(Object.keys(unknown).length?{unknown}:{})};
}

// Readings agree when they are the same to 3 decimals (100 and 100.0 agree).
export const sameReading=(a,b)=>number(a)!==null&&number(b)!==null&&Math.round(number(a)*1000)===Math.round(number(b)*1000);

export function registerPreviousReadings(app,{pool,access,ensureBooks,assertSite,extra=null}){
 app.get('/api/log-book-previous-readings',...access,async(req,res,next)=>{
  try{
   const kind=String(req.query.kind||''),assetId=String(req.query.assetId||''),bookDate=String(req.query.bookDate||''),exclude=String(req.query.excludeId||'');
   const invalid=message=>res.status(400).json({error:message});
   if(!READING_METERS[kind])return invalid('Invalid log book type.');
   if(!/^[1-9]\d{0,17}$/.test(assetId))return invalid('Invalid equipment ID.');
   if(!/^\d{4}-\d{2}-\d{2}$/.test(bookDate)||Number.isNaN(Date.parse(bookDate+'T00:00:00Z')))return invalid('Invalid book date.');
   if(exclude&&!/^[1-9]\d{0,17}$/.test(exclude))return invalid('Invalid log book ID.');
   assertSite(req,String(req.query.location||''));
   await ensureBooks();
   const {rows}=await activeBookReader(pool).query(PREVIOUS_READINGS_SQL,[kind,assetId,bookDate,exclude||null]);
   const cardNumber=String(req.query.cardNumber||'').slice(0,120);
   const more=extra?await extra({kind,assetId,bookDate,shift:String(req.query.shift||''),exclude,cardNumber}):{};
   res.set('Cache-Control','private, no-store').json({...previousReadings({kind,bookDate,shift:req.query.shift,cardNumber,assetId},rows),...more});
  }catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error)}
 });
}
