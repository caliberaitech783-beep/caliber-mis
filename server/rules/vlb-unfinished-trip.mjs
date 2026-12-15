// The unfinished-trip rules at save (shared/vlb-trip-handover.mjs, owner 30 Nov 2026, Pulse errors 6-10). Since the owner's
// 1 December brief (R8) they apply by the card's book date from 1 December 2026 (shared/duty-date-rules.mjs), not by
// when it was saved: a November card, uploaded or edited in December, is not held to them, and an open trip on a November
// card never holds up a December card (its unknown unloading stays a November question).
// Owner, 1 Dec 2026 (R3): when the vehicle's previous card ends with an open trip, this card must close that trip
// before any new loading, and the closing is checked against the open trip itself:
// - the first row is that trip's unloading (unloading time only), for the same number of trips;
// - the unloading comes after the loading on a real date-and-time line (a 04:45 unloading cannot finish a trip loaded
//   at 04:50 the same morning; a genuine handover across midnight is fine);
// - a card without trip times, or a card starting with a fresh complete trip, cannot close it silently.
// The closing row keeps a stable link to the trip it finishes (handoverFrom), so the journey is counted once.
import {unfinishedTripIssues,openLastTrip} from '../../shared/vlb-trip-handover.mjs';
import {isUnloadingOnlyTrip as isUnloadingOnly} from '../../shared/trip-card-rules.mjs';
import {newRulesApply} from '../../shared/duty-date-rules.mjs';
import {lockVehicleForSave} from '../../shared/vehicle-save-lock.mjs';
import {shiftWindowOf,shiftPosition,SLACK_BEFORE} from '../../shared/shift-clock.mjs';
import {vlbRecordShift} from '../../shared/vlb-batch-format.mjs';
import {METER_NEIGHBOUR_SQL,meterNeighbours} from './vlb-meter-continuity.mjs';

const fail=message=>{throw Object.assign(new Error(message),{status:400});};
const shiftLabel=data=>({S1:'Shift A',S2:'Shift B',S3:'Shift C',D:'Day',N:'Night'})[vlbRecordShift(data)]||'shift not recorded';
const ddmmyy=date=>/^\d{4}-\d{2}-\d{2}$/.test(String(date))?date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(2,4):String(date||'');
const clock=value=>String(value??'').trim().slice(0,5);
const filled=value=>String(value??'').trim()!=='';

// Minutes since 1970 of a trip time on a card, placed on the card's own shift line, so a time after midnight on a
// Shift C card lands on the next day. A card with no shift window is read as written on its book date.
export function absoluteMinutes(card,time){
 const m=clock(time).match(/^(\d{2}):(\d{2})$/);const day=Date.parse(String(card?.bookDate||'')+'T00:00:00Z');
 if(!m||!Number.isFinite(day))return null;
 const days=day/86400000,window=shiftWindowOf(card),position=window?shiftPosition(time,window):null;
 if(position!==null)return days*1440+window.start-SLACK_BEFORE+position;
 return days*1440+Number(m[1])*60+Number(m[2]);
}

// Why `card` does not close `open` (the previous card's open last trip), or '' when it does.
export function closingIssue(previous,open,card){
 const name=`${previous.book_no} (${ddmmyy(previous.data.bookDate)}, ${shiftLabel(previous.data)})`;
 const loaded=clock(open.row.loadingTime),count=Number(open.row.tripCount)||1;
 const opening=`${name} ends with trip ${open.index+1} loaded at ${loaded} and never unloaded.`;
 if(card.timeMode==='without')return `${opening} A card without trip times cannot close that trip. Enter this card with its trip times, starting with that unloading; if the trip was unloaded in the earlier shift, MIS corrects ${previous.book_no} first.`;
 const first=(card.trips||[]).find(row=>row&&(filled(row.loadingTime)||filled(row.unloadingTime)));
 if(!first||!isUnloadingOnly(first))return `${opening} This card must begin with that trip's unloading: a first row with the unloading time only, before any new loading. If that trip was unloaded in the earlier shift, MIS corrects ${previous.book_no} first.`;
 if((Number(first.tripCount)||1)!==count)return `${opening} The first row unloads ${Number(first.tripCount)||1} trip(s) but ${count} trip(s) were loaded. Check the trip count on both cards.`;
 const start=absoluteMinutes(previous.data,open.row.loadingTime),end=absoluteMinutes(card,first.unloadingTime);
 if(start!==null&&end!==null&&end<=start)return `${opening} This card's first unloading, ${clock(first.unloadingTime)} on ${ddmmyy(card.bookDate)}, comes before that loading. Check both times against the cards.`;
 return '';
}

// The open last trip of the vehicle's previous card, for the card `data` ({previous, open}) or null.
export async function openTripBefore(client,data,{recordId=null}={}){
 if(!data?.assetId||!newRulesApply(data))return null;
 const cards=(await client.query(METER_NEIGHBOUR_SQL,[data.assetId,data.bookDate,recordId])).rows.filter(card=>newRulesApply(card.data));
 const {previous}=meterNeighbours(data,cards);
 const open=previous&&openLastTrip(previous.data);
 return open?{previous,open}:null;
}
export const openTripAnswer=found=>found?{logBookId:String(found.previous.id),bookNo:found.previous.book_no,bookDate:found.previous.data.bookDate,shift:shiftLabel(found.previous.data),row:found.open.index+1,loadingTime:clock(found.open.row.loadingTime),tripCount:Number(found.open.row.tripCount)||1,equipmentName:String(found.open.row.equipmentName||'')}:null;

// Owner, 7 Dec 2026 ("MIS Discussion Points & Solutions", Sl. No. 8): a tipper loaded at 12:30 is not unloaded before
// the shift ends at 1 o'clock, and the next driver does not write the unloading time on his card. "If the driver has
// put the unloading time on the card, you fetch it. If the unloading time is not there, you should provide a manual
// unloading-time row. Based on that, the MIS user will put the time manually, the entry will get closed".
// The time typed (input.manualUnloadingTime) becomes this card's first row: the unloading only, for the trips that
// were loaded, marked manualUnloading so every reader knows it is not from the card. It is added only when the
// previous card ends with an open trip and this card does not already begin with that unloading; the checks that
// follow (times in order, after the loading) judge it like a written row.
export const MANUAL_UNLOADING_REMARK='Unloading time entered by MIS: not written on the card';
export async function addManualUnloading(client,data,input,{recordId=null,lock=lockVehicleForSave}={}){
 const typed=String(input?.manualUnloadingTime??'').trim();
 if(!typed||!data||data.timeMode==='without'||!newRulesApply(data)||!data.assetId)return false;
 if(!/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(typed))fail('Manual unloading time '+typed+' is not a time. Enter it as HH:MM.');
 await lock(client,data.assetId);
 const found=await openTripBefore(client,data,{recordId});
 if(!found)return false;
 const first=(data.trips||[]).find(row=>row&&(filled(row.loadingTime)||filled(row.unloadingTime)));
 if(first&&isUnloadingOnly(first))return false;
 data.trips=[{equipmentName:'',originalEquipmentName:'',loadingTime:'',unloadingTime:clock(typed),tripCount:Number(found.open.row.tripCount)||1,remark:MANUAL_UNLOADING_REMARK,manualUnloading:true},...(data.trips||[])];
 return true;
}

export async function assertTripsFinished(client,data,{recordId=null,lock=lockVehicleForSave}={}){
 if(!data||!newRulesApply(data))return;
 if(data.timeMode!=='without'){const own=Object.values(unfinishedTripIssues(data));if(own.length)fail(own.join(' '));}
 if(!data.assetId)return;
 await lock(client,data.assetId);
 const cards=(await client.query(METER_NEIGHBOUR_SQL,[data.assetId,data.bookDate,recordId])).rows.filter(card=>newRulesApply(card.data));
 const {previous}=meterNeighbours(data,cards);
 const open=previous&&openLastTrip(previous.data);
 if(!open)return;
 const issue=closingIssue(previous,open,data);
 if(issue)fail(issue);
 const index=(data.trips||[]).findIndex(row=>row&&(filled(row.loadingTime)||filled(row.unloadingTime)));
 data.trips[index]={...data.trips[index],handoverFrom:{logBookId:String(previous.id),bookNo:previous.book_no,row:open.index+1,loadingTime:clock(open.row.loadingTime),bookDate:previous.data.bookDate}};
}
