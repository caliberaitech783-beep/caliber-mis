// Two cards of one vehicle in one shift: which was first and which was second.
// Owner, 7 Dec 2026, "MIS Discussion Points & Solutions", Sl. No. 7 (Sasti, door S38, VLB_S/1ST-DEC26/S2/103: "the
// later card is in the first batch, so readings do not meet the next card"): "In a batch, there is one door number,
// S38, which is driven by two drivers ... when the complete batch is being closed, the system is not able to recognise
// which card is the first and which is the second. In this scenario, we request you to ask the user manually which of
// the two was the first and which was the second. Also, whatever entries you have made in that particular card, or
// whatever you have scanned from it, should be kept open so that the user can manually cross-check and submit number
// one and number two. Then allow the batch to be closed."
// The order the user marks is kept on each card as shiftCardOrder {position, of, by, at}. Every rule that puts cards
// of one shift in order reads it first (server/rules/vlb-meter-continuity.mjs, shared/previous-readings.mjs,
// shared/meter-continuity-report.mjs); only without it do the first trip time, the closing reading or the save order
// decide, as before.
import {shiftWindowOf,shiftPosition} from './shift-clock.mjs';

// Close batch waits for the order from batches of this report date (the build's choice: batches already made are
// not stopped at their close). The Azure setting SHIFT_CARD_ORDER_FROM=YYYY-MM-DD moves it, =off keeps it a notice.
export const SHIFT_CARD_ORDER_FROM='2026-12-09';
const OFF=['0','off','false','no'];
export function shiftCardOrderFrom(env=typeof process==='undefined'?{}:process.env){
 const value=String(env?.SHIFT_CARD_ORDER_FROM||'').trim();
 if(OFF.includes(value.toLowerCase()))return null;
 return /^\d{4}-\d{2}-\d{2}$/.test(value)?value:SHIFT_CARD_ORDER_FROM;
}
export const shiftCardOrderStops=(reportDate,env)=>{const from=shiftCardOrderFrom(env);return Boolean(from)&&String(reportDate||'').slice(0,10)>=from;};

const number=value=>value===null||value===undefined||String(value).trim()===''||!Number.isFinite(Number(value))?null:Number(value);
const same=(a,b,tolerance=0)=>number(a)!==null&&number(b)!==null&&Math.abs(Math.round(number(a)*1000)-Math.round(number(b)*1000))<=tolerance*1000;
const clock=value=>String(value??'').trim().slice(0,5);

// The position marked on a card (1, 2, ...), or null.
export const cardPosition=data=>{const value=Number(data?.shiftCardOrder?.position);return Number.isInteger(value)&&value>0?value:null;};
// Two cards of one date and shift compared by their marked positions: negative when a is first, null when either has none.
export const markedOrder=(a,b)=>{const p=cardPosition(a),q=cardPosition(b);return p&&q&&p!==q?p-q:null;};

function firstTripPosition(data){
 const window=shiftWindowOf(data);if(!window||data?.timeMode==='without')return null;
 const positions=(data.trips||[]).flatMap(row=>[row?.loadingTime,row?.unloadingTime]).filter(Boolean).map(time=>shiftPosition(time,window)).filter(value=>value!==null);
 return positions.length?Math.min(...positions):null;
}
const tripTimes=data=>{const times=data?.timeMode==='without'?[]:(data?.trips||[]).flatMap(row=>[row?.loadingTime,row?.unloadingTime]).filter(Boolean).map(clock);return {first:times[0]||'',last:times.at(-1)||''};};

// What the screen shows of a card, side by side with the other card of the vehicle.
export function orderCard(record){
 const data=record?.data||{},times=tripTimes(data);
 return {id:String(record.id),bookNo:record.book_no||'',revision:Number(record.revision)||0,cardNo:String(data.scanCardNumber||data.aFormNo||''),driverId:String(data.employeeCode||data.employeeId||''),driverName:String(data.employeeName||''),
  openingHmr:number(data.openingHmr),closingHmr:number(data.closingHmr),openingKmr:number(data.openingKmr),closingKmr:number(data.closingKmr),
  firstTime:times.first,lastTime:times.last,trips:Number(data.totalTrips)||0,source:data.scanCardId?'Scanned':'Manual',position:cardPosition(data),markedBy:String(data.shiftCardOrder?.by||''),markedAt:String(data.shiftCardOrder?.at||'')};
}
// Whether each card's closing meets the next card's opening, in the order given (HMR exact, KMR within 2 km).
export function orderJoins(cards){
 for(let i=1;i<cards.length;i++){
  const a=cards[i-1],b=cards[i];
  if(number(a.closingHmr)!==null&&number(b.openingHmr)!==null&&!same(a.closingHmr,b.openingHmr))return false;
  if(number(a.closingKmr)!==null&&number(b.openingKmr)!==null&&!same(a.closingKmr,b.openingKmr,2))return false;
 }
 return true;
}

// records: the batch's VLB cards ({id, book_no, revision, data}). Answers one group for every vehicle with two or more
// cards: {assetId, door, cards (in the order marked, else worked out, else as saved), marked, suggested, joins, needsOrder}.
// A vehicle needs the user's answer when its order is not marked and the system cannot be sure of it: the first trip
// times do not put the cards in order, or the readings do not meet in that order.
export function shiftCardGroups(records=[]){
 const byAsset=new Map();
 for(const record of records){
  const data=record?.data||{},assetId=String(data.assetId||record.asset_id||'');
  if(!assetId||record.deleted_at)continue;
  if(!byAsset.has(assetId))byAsset.set(assetId,[]);byAsset.get(assetId).push(record);
 }
 const groups=[];
 for(const [assetId,list] of byAsset){
  if(list.length<2)continue;
  const positions=list.map(record=>cardPosition(record.data));
  const marked=positions.every(Boolean)&&new Set(positions).size===list.length;
  const trip=list.map(record=>firstTripPosition(record.data));
  const suggested=!marked&&trip.every(value=>value!==null)&&new Set(trip).size===list.length;
  const ordered=marked?[...list].sort((a,b)=>cardPosition(a.data)-cardPosition(b.data)):suggested?[...list].sort((a,b)=>firstTripPosition(a.data)-firstTripPosition(b.data)):[...list].sort((a,b)=>Number(a.id)-Number(b.id));
  const cards=ordered.map(orderCard),joins=orderJoins(cards);
  // The order the first trip times give, whether or not the user marked one (the screen offers it as a hint).
  const tripOrder=trip.every(value=>value!==null)&&new Set(trip).size===list.length?[...list].sort((a,b)=>firstTripPosition(a.data)-firstTripPosition(b.data)).map(record=>String(record.id)):null;
  groups.push({assetId,door:String(list[0].data?.door||list[0].data?.assetDoor||list[0].data?.assetName||''),cards,marked,suggested,tripOrder,joins,needsOrder:!marked&&!(suggested&&joins)});
 }
 return groups.sort((a,b)=>a.door.localeCompare(b.door,undefined,{numeric:true}));
}
export const groupsNeedingOrder=groups=>(groups||[]).filter(group=>group.needsOrder);
export function orderBlockers(groups){
 const open=groupsNeedingOrder(groups);
 return open.length?['Vehicles with more than one card in this shift, first and second not marked: '+open.map(group=>(group.door||'machine '+group.assetId)+' ('+group.cards.map(card=>card.bookNo).join(', ')+')').join('; ')+'. Mark which card is number one and number two under "Two cards of one vehicle" on the batch page.']:[];
}

// The order sent by the screen, checked against the group: every card of the vehicle exactly once.
export function orderIssue(group,ids){
 if(!group)return 'This vehicle does not have two cards in this batch.';
 const wanted=group.cards.map(card=>card.id).sort(),given=[...new Set((ids||[]).map(String))].sort();
 if(given.length!==(ids||[]).length)return 'Each card takes one number.';
 if(wanted.length!==given.length||wanted.some((id,i)=>id!==given[i]))return 'Give a number to every card of this vehicle in the batch: '+group.cards.map(card=>card.bookNo).join(', ')+'.';
 return '';
}
