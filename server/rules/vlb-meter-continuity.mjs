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
// 2 Dec 2026 (option B, replaces the R8 "yes" above for November neighbours): November cards were saved before this
// check existed, so their readings may be wrong (Sasti OC MH34BZ6241: 30 Nov Shift B closed at KMR 396359, the first
// December card opened at 39704). A gap against a November neighbour is a warning: the card saves and keeps it in
// data.meterContinuityWarnings for MIS to review. A gap between two December cards still blocks the save.
import {vlbRecordShift} from '../../shared/vlb-batch-format.mjs';
import {SHIFT_ORDER} from '../../shared/meter-continuity-report.mjs';
import {newRulesApply} from '../../shared/duty-date-rules.mjs';
import {lockVehicleForSave} from '../../shared/vehicle-save-lock.mjs';
import {shiftWindowOf,shiftPosition} from '../../shared/shift-clock.mjs';
import {waivedMeters} from '../../shared/meter-fault.mjs';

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
 const c=compare(order(a),order(b));if(c)return c;
 if(cardNumber(a)&&cardNumber(a)===cardNumber(b))return null;
 const x=firstTripPosition(a),y=firstTripPosition(b);
 return x===null||y===null||x===y?null:x-y;
}

export const METER_NEIGHBOUR_SQL=`SELECT id,book_no,data FROM mis_log_books WHERE book_type='vehicle' AND deleted_at IS NULL
 AND book_date>=$$2026-11-01$$ AND asset_id=$1 AND book_date BETWEEN ($2::date-7) AND ($2::date+7)
 AND ($3::bigint IS NULL OR id<>$3)`;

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
// approved meter fault on this card. `issues` block the save (a December neighbour); `warnings` do not (a November
// neighbour, saved before this check existed): {meter, side, bookNo, bookDate, reading, neighbourReading, difference,
// message}.
export function meterContinuityCheck(data,{previous,next},{waived=new Set()}={}){
 const issues=[],warnings=[];
 const meters=[['Hmr','HMR',METER_RULE.hmrHours,'hours'],['Kmr','KMR',METER_RULE.kmrKm,'km']];
 const name=card=>`${card.book_no} (${ddmmyy(card.data.bookDate)}, ${shiftName[vlbRecordShift(card.data)]||'shift not recorded'})`;
 const limit=(allowed,unit)=>allowed?`The difference may be up to ${allowed} ${unit}`:'They must be the same reading';
 const add=(card,meter,side,reading,neighbourReading,message)=>{
  if(newRulesApply(card.data)){issues.push(message);return;}
  warnings.push({meter,side,bookNo:card.book_no,bookDate:card.data.bookDate,reading,neighbourReading,
   difference:Number(Math.abs(reading-neighbourReading).toFixed(3)),
   message:`Saved with a warning (November card): ${message.replace(/ If the meter is not working, ask for meter fault approval\.$/,'')}`});
 };
 for(const [meter,label,allowed,unit] of meters){
  if(waived.has(meter))continue;
  const opening=number(data['opening'+meter]),closing=number(data['closing'+meter]);
  const before=previous?number(previous.data['closing'+meter]):null,after=next?number(next.data['opening'+meter]):null;
  const over=(a,b)=>Math.abs(units(a)-units(b))>units(allowed);
  if(opening!==null&&before!==null&&over(opening,before))
   add(previous,meter,'previous',opening,before,`Opening ${label} ${fmt(opening)} does not continue from closing ${label} ${fmt(before)} on ${name(previous)}, the vehicle's previous card: a difference of ${fmt(Math.abs(opening-before))} ${unit}. ${limit(allowed,unit)}. Check both cards; if the earlier card is wrong, MIS corrects it first. If the meter is not working, ask for meter fault approval.`);
  if(closing!==null&&after!==null&&over(closing,after))
   add(next,meter,'next',closing,after,`Closing ${label} ${fmt(closing)} does not meet opening ${label} ${fmt(after)} on ${name(next)}, the vehicle's next card: a difference of ${fmt(Math.abs(after-closing))} ${unit}. ${limit(allowed,unit)}. Check both cards; if the later card is wrong, MIS corrects it first. If the meter is not working, ask for meter fault approval.`);
 }
 return {issues,warnings};
}
// The blocking messages only.
export function meterContinuityIssues(data,near,options){return meterContinuityCheck(data,near,options).issues;}

// Throws on a gap against a December neighbour. A gap against a November neighbour is recorded on
// data.meterContinuityWarnings (and returned); the field is removed when there is none, so a re-save clears it.
export async function assertMeterContinuity(client,data,{recordId=null}={}){
 if(data&&typeof data==='object')delete data.meterContinuityWarnings;
 if(!data||!data.assetId||!/^\d{4}-\d{2}-\d{2}$/.test(String(data.bookDate||'')))return [];
 if(!vlbRecordShift(data)||!newRulesApply(data))return [];
 await lockVehicleForSave(client,data.assetId);
 const cards=(await client.query(METER_NEIGHBOUR_SQL,[data.assetId,data.bookDate,recordId])).rows;
 const {issues,warnings}=meterContinuityCheck(data,meterNeighbours(data,cards),{waived:waivedMeters(data)});
 if(issues.length)fail(issues.join(' '));
 if(warnings.length)data.meterContinuityWarnings=warnings;
 return warnings;
}
