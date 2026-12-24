import {fewCardsReader} from '../../shared/active-log-books.mjs';
// Meter continuity at save (Pulse errors 6-10, owner 30 Nov 2026). Jayant V118, 1 Nov Shift B, record 6905: the card
// was saved with HMR 230.61 to 230.68 (0.07 hours) between cards reading 23056 to 23061 and 23068 to 23075. A card's
// opening HMR and KMR must continue from the closing of the vehicle's previous card, and its closing must meet the
// opening of the vehicle's next card when that one is already saved (a late card is checked on both sides).
// The neighbours are found by the order of the work (date, shift, and inside one shift the first trip time), never by
// save time. No neighbour means continuity is not checked, never "zero".
// Owner, 1 Dec 2026 (R8): a card is checked when its book date is 1 December 2026 or later, whenever it is saved. Its
// previous card may be a November card: the first December card must continue from the 30 November closing (owner:
// "yes"). A November card itself is not checked, and its own readings are never changed here.
// Owner, 1 Dec 2026 (R2): HMR must be the same reading (difference 0 after the usual 3 decimals: 19674 and 19674.0
// agree, 19674.01 does not); KMR may differ by up to 2 km, inclusive. A genuinely failed meter is waived only through
// the one-OTP meter fault approval (server/rules/vlb-meter-fault.mjs), for the meter it names.
// Owner, 1 Dec 2026 (R2): another card of the same vehicle in the same shift (a relief driver, a late card) is a
// neighbour too, ordered by its first trip time; a later sheet of the same printed card is the same card, not a
// neighbour. The vehicle is locked while its card is judged and saved, so two saves at once cannot both pass.
import {markedOrder} from '../../shared/shift-card-order.mjs';
import {sameReadingCard,knownClosing} from '../../shared/previous-readings.mjs';
import {vlbRecordShift} from '../../shared/vlb-batch-format.mjs';
import {SHIFT_ORDER} from '../../shared/meter-continuity-report.mjs';
import {newRulesApply} from '../../shared/duty-date-rules.mjs';
import {lockVehicleForSave} from '../../shared/vehicle-save-lock.mjs';
import {shiftWindowOf,shiftPosition} from '../../shared/shift-clock.mjs';
import {waivedMeters} from '../../shared/meter-fault.mjs';
import {gapLimit,gapUnit,gapReasonIssue,gapRecord,savedGapReasons} from '../../shared/meter-gap.mjs';

export const METER_RULE=Object.freeze({hmrHours:0,kmrKm:2});
const fail=message=>{throw Object.assign(new Error(message),{status:400});};
const number=value=>value===null||value===undefined||String(value).trim()===''||!Number.isFinite(Number(value))?null:Number(value);
const units=value=>Math.round(value*1000);
const ddmmyy=date=>/^\d{4}-\d{2}-\d{2}$/.test(String(date))?date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(2,4):String(date||'');
const shiftName={S1:'Shift A',S2:'Shift B',S3:'Shift C',D:'Day',N:'Night'};
const fmt=value=>String(Number(Number(value).toFixed(3)));
const cardNumber=data=>String(data?.scanCardNumber||data?.aFormNo||'').toUpperCase().replace(/[^A-Z0-9]/g,'');

// Minutes into the shift of the card's first trip time, or null when the card has no trip time.
function firstTripPosition(data){
 const window=shiftWindowOf(data);if(!window||data?.timeMode==='without')return null;
 const positions=(data.trips||[]).flatMap(row=>['loadingTime','unloadingTime'].map(key=>row?.[key])).filter(Boolean).map(time=>shiftPosition(time,window)).filter(value=>value!==null);
 return positions.length?Math.min(...positions):null;
}
const order=data=>[String(data.bookDate||''),SHIFT_ORDER[vlbRecordShift(data)]||9];
const compare=(a,b)=>a[0].localeCompare(b[0])||a[1]-b[1];
// Compare two cards by the order of their work: date and shift, then (same shift) the first trip time. null when two
// cards of one shift cannot be put in order (one has no trip time) or are sheets of the same printed card.
function workOrder(a,b){
 if(sameReadingCard(a,b,'vehicle'))return null;
 const c=compare(order(a),order(b));if(c)return c;
 // Owner, 7 Dec 2026 (Sl. No. 7): the first and second card of a vehicle as the user marked them go before anything else.
 const marked=markedOrder(a,b);if(marked!==null)return marked;
 if(cardNumber(a)&&cardNumber(a)===cardNumber(b))return null;
 const x=firstTripPosition(a),y=firstTripPosition(b);
 return x===null||y===null||x===y?null:x-y;
}

const neighbourSql=filter=>`SELECT id,book_no,data FROM mis_log_books WHERE book_type${filter} AND deleted_at IS NULL
 AND book_date>=$$2026-11-01$$ AND asset_id=$1 AND book_date BETWEEN ($2::date-7) AND ($2::date+7)
 AND ($3::bigint IS NULL OR id<>$3)`;

// Unfinished trip handovers stay within VLB. Only the meters follow the vehicle between books.
export const METER_NEIGHBOUR_SQL=neighbourSql("='vehicle'");
export const VEHICLE_METER_HISTORY_SQL=neighbourSql(" IN ('vehicle','lmv')");

// The neighbour cards of `data` among `cards` ({book_no, data}): the latest before it and the first after it.
export function meterNeighbours(data,cards){
 let previous=null,next=null;
 for(const card of cards){
  const c=workOrder(card.data||{},data);if(c===null)continue;
  if(c<0&&(!previous||workOrder(card.data,previous.data)>0))previous=card;
  if(c>0&&(!next||workOrder(card.data,next.data)<0))next=card;
 }
 return {previous,next};
}

// The messages for a card whose meters do not join its neighbours. `waived` holds the meters ('Hmr', 'Kmr') of an
// approved meter fault on this card.
// Owner, 7 Dec 2026 (Sl. No. 12, shared/meter-gap.mjs): an opening that does not continue from the previous card passes
// with a reason from the list when the difference is within the limit (10 hours, 50 km), forward or backward; its
// line is pushed to `gaps`, to be kept on the card. Above the limit, and on the next card's side, nothing changed.
export function meterContinuityIssues(data,{previous,next},{waived=new Set(),reasons={},list=[],gaps=[]}={}){
 const issues=[];
 const meters=[['Hmr','HMR',METER_RULE.hmrHours,'hours'],['Kmr','KMR',METER_RULE.kmrKm,'km']];
 const name=card=>`${card.book_no} (${ddmmyy(card.data.bookDate)}, ${shiftName[vlbRecordShift(card.data)]||'shift not recorded'})`;
 const limit=(allowed,unit)=>allowed?`The difference may be up to ${allowed} ${unit}`:'They must be the same reading';
 for(const [meter,label,allowed,unit] of meters){
  if(waived.has(meter))continue;
  const opening=number(data['opening'+meter]),closing=number(data['closing'+meter]);
  const before=previous?knownClosing('vehicle',previous.data,meter,'closing'+meter):null,after=next?number(next.data['opening'+meter]):null;
  const over=(a,b)=>Math.abs(units(a)-units(b))>units(allowed);
  if(opening!==null&&before!==null&&over(opening,before)){
   const difference=(units(opening)-units(before))/1000,overLimit=Math.abs(units(difference))>units(gapLimit(meter));
   const gap={meter,label,field:'opening'+meter,opening,previousClosing:before,previousBook:previous.book_no,difference,unit:gapUnit(meter),overLimit};
   const missing=overLimit?`The difference is more than ${gapLimit(meter)} ${unit}, so a reason cannot pass it.`:gapReasonIssue(gap,reasons?.[meter],list);
   if(missing)issues.push(`Opening ${label} ${fmt(opening)} does not continue from closing ${label} ${fmt(before)} on ${name(previous)}, the vehicle's previous card: a difference of ${fmt(Math.abs(opening-before))} ${unit}. ${limit(allowed,unit)}${allowed?' without a reason':''}. ${missing} Check both cards; if the earlier card is wrong, MIS corrects it first. If the meter is not working, ask for meter fault approval.`);
   else gaps.push(gapRecord(gap,reasons[meter]));
  }
  if(closing!==null&&after!==null&&over(closing,after))
   issues.push(`Closing ${label} ${fmt(closing)} does not meet opening ${label} ${fmt(after)} on ${name(next)}, the vehicle's next card: a difference of ${fmt(Math.abs(after-closing))} ${unit}. ${limit(allowed,unit)}. Check both cards; if the later card is wrong, MIS corrects it first. If the meter is not working, ask for meter fault approval.`);
 }
 return issues;
}

// Answers the difference lines that passed with a reason. With no reasons given, the reasons the card already holds
// (data.meterGaps) are used, so a correction of a saved card keeps them.
export async function assertMeterContinuity(client,data,{recordId=null,lock=lockVehicleForSave,reasons,list,requestCorrection=false}={}){
 if(!data||!data.assetId||!/^\d{4}-\d{2}-\d{2}$/.test(String(data.bookDate||'')))return [];
 if(!vlbRecordShift(data)||!newRulesApply(data))return [];
 if(!reasons){reasons=savedGapReasons(data.meterGaps);list=Object.values(reasons).map(entry=>entry.reason);}
 const gaps=[];
 await lock(client,data.assetId);
 const cards=(await fewCardsReader(client).query(VEHICLE_METER_HISTORY_SQL,[data.assetId,data.bookDate,recordId])).rows;
 const neighbours=meterNeighbours(data,cards);
 // The 1 Dec closing is the baseline for scan corrections. Still protect any saved next opening.
 if(requestCorrection&&data.bookDate==='2026-12-01')neighbours.previous=null;
 const issues=meterContinuityIssues(data,neighbours,{waived:waivedMeters(data),reasons,list,gaps});
 if(issues.length)fail(issues.join(' '));
 return gaps;
}
