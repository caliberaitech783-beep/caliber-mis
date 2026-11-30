// Meter continuity at save (Pulse errors 6-10, owner 30 Nov 2026). Jayant V118, 1 Nov Shift B, record 6905: the card
// was saved with HMR 230.61 to 230.68 (0.07 hours) between cards reading 23056 to 23061 and 23068 to 23075. A card's
// opening HMR and KMR must continue from the closing of the vehicle's previous card, and its closing must meet the
// opening of the vehicle's next card when that one is already saved (a late card is checked on both sides).
// The neighbours are found by date and shift order, never by save time, as the Meter Continuity report finds them,
// and within its tolerance (2 km, 0.5 hours). No neighbour means continuity is not checked, never "zero".
// Only cards saved from the rule date on take part: older cards are neither checked nor used as neighbours, so an
// old wrong reading never holds up a new card (the old records stay as they are).
import {vlbRecordShift} from '../../shared/vlb-batch-format.mjs';
import {SHIFT_ORDER,DEFAULT_TOLERANCE} from '../../shared/meter-continuity-report.mjs';
import {UNFINISHED_TRIP_RULE_FROM} from '../../shared/vlb-trip-handover.mjs';
import {unfinishedTripRuleApplies} from './vlb-unfinished-trip.mjs';

const fail=message=>{throw Object.assign(new Error(message),{status:400});};
const number=value=>value===null||value===undefined||String(value).trim()===''||!Number.isFinite(Number(value))?null:Number(value);
const ddmmyy=date=>/^\d{4}-\d{2}-\d{2}$/.test(String(date))?date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(2,4):String(date||'');
const shiftName={S1:'Shift A',S2:'Shift B',S3:'Shift C',D:'Day',N:'Night'};
const order=data=>[String(data.bookDate||''),SHIFT_ORDER[vlbRecordShift(data)]||9];
const compare=(a,b)=>a[0].localeCompare(b[0])||a[1]-b[1];
const fmt=value=>String(Number(Number(value).toFixed(3)));

export const METER_NEIGHBOUR_SQL=`SELECT id,book_no,data FROM mis_log_books WHERE book_type='vehicle' AND deleted_at IS NULL
 AND book_date>=$$2026-11-01$$ AND asset_id=$1 AND book_date BETWEEN ($2::date-7) AND ($2::date+7)
 AND created_at>=$3::timestamptz AND ($4::bigint IS NULL OR id<>$4)`;

// The neighbour cards of `data` among `cards` ({book_no, data}): the latest before it and the first after it.
export function meterNeighbours(data,cards){
 const at=order(data);let previous=null,next=null;
 for(const card of cards){
  const key=order(card.data||{}),c=compare(key,at);
  if(c<0&&(!previous||compare(key,order(previous.data))>0))previous=card;
  if(c>0&&(!next||compare(key,order(next.data))<0))next=card;
 }
 return {previous,next};
}

// The messages for a card whose meters do not join its neighbours.
export function meterContinuityIssues(data,{previous,next},tolerance=DEFAULT_TOLERANCE){
 const issues=[];
 const meters=[['Hmr','HMR',tolerance.hourTolerance,'hours'],['Kmr','KMR',tolerance.kmTolerance,'km']];
 const name=card=>`${card.book_no} (${ddmmyy(card.data.bookDate)}, ${shiftName[vlbRecordShift(card.data)]||'shift not recorded'})`;
 for(const [meter,label,allowed,unit] of meters){
  const opening=number(data['opening'+meter]),closing=number(data['closing'+meter]);
  const before=previous&&number(previous.data['closing'+meter]),after=next&&number(next.data['opening'+meter]);
  if(opening!==null&&before!==null&&before!==undefined&&Math.abs(opening-before)>allowed)
   issues.push(`Opening ${label} ${fmt(opening)} does not continue from closing ${label} ${fmt(before)} on ${name(previous)}, the vehicle's previous card. They must be the same reading (within ${allowed} ${unit}): check both cards, and if the earlier card is wrong correct it first.`);
  if(closing!==null&&after!==null&&after!==undefined&&Math.abs(after-closing)>allowed)
   issues.push(`Closing ${label} ${fmt(closing)} does not meet opening ${label} ${fmt(after)} on ${name(next)}, the vehicle's next card. They must be the same reading (within ${allowed} ${unit}): check both cards, and if the later card is wrong correct it first.`);
 }
 return issues;
}

export async function assertMeterContinuity(client,data,{recordId=null}={}){
 if(!data||!data.assetId||!/^\d{4}-\d{2}-\d{2}$/.test(String(data.bookDate||'')))return;
 if(!vlbRecordShift(data)||!await unfinishedTripRuleApplies(client,recordId))return;
 const cards=(await client.query(METER_NEIGHBOUR_SQL,[data.assetId,data.bookDate,UNFINISHED_TRIP_RULE_FROM,recordId])).rows;
 const issues=meterContinuityIssues(data,meterNeighbours(data,cards));
 if(issues.length)fail(issues.join(' '));
}
