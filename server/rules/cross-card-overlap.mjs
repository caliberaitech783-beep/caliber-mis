import {activeBookReader} from '../../shared/active-log-books.mjs';
// One vehicle or one driver cannot be in two places at once (owner, 1 Dec 2026, R1, E1, E2). A card with a December
// book date is refused when any of its timed trips overlaps, by at least one minute, a timed trip or job on another
// saved card of the same vehicle, or of the same driver / operator, in any book (VLB, ELB, LMV) and any shift label:
// Shift C on a VLB card and Night on an LMV card are compared by their clock times, never by their labels.
// - Times are placed on a real date-and-time line: each card's own shift clock for trips, the written dates for
//   ELB job rows, so midnight and the day either side are handled.
// - A trip ending at the minute another starts does not overlap. A row with one time, an estimate that was never on
//   the card, or a card without times proves nothing and is not compared.
// - A shared dummy ID (shared/dummy-employee-ids.mjs) or a card without a driver is not a person: it never makes a
//   same-driver conflict. A later sheet of the same printed card is the same card.
// - The other card may be a November card: the work happened, so a December card cannot overlap it.
// A genuine separate duty (A and C the same day, a relief driver after a handover) does not overlap and is allowed.
import {newRulesApply} from '../../shared/duty-date-rules.mjs';
import {cardOnShiftClock,shiftWindowOf,shiftPosition,SLACK_BEFORE} from '../../shared/shift-clock.mjs';
import {isDummyEmployeeId} from '../../shared/dummy-employee-ids.mjs';
import {withoutEstimatedTimes} from '../../shared/trip-time-estimate.mjs';
import {vlbRecordShift} from '../../shared/vlb-batch-format.mjs';
import {lockVehicleForSave} from '../../shared/vehicle-save-lock.mjs';
import {peopleKeysReady} from '../services/log-book-people.mjs';

const fail=message=>{throw Object.assign(new Error(message),{status:400});};
const clock=value=>String(value??'').trim().slice(0,5);
const ddmmyy=date=>/^\d{4}-\d{2}-\d{2}$/.test(String(date))?date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(2,4):String(date||'');
const shiftName={S1:'Shift A',S2:'Shift B',S3:'Shift C',D:'Day',N:'Night'};
const day=date=>{const t=Date.parse(String(date||'')+'T00:00:00Z');return Number.isFinite(t)?t/86400000:null;};
const minutesOf=time=>{const m=clock(time).match(/^(\d{2}):(\d{2})$/);return m?Number(m[1])*60+Number(m[2]):null;};
const bookLabel={vehicle:'VLB',equipment:'ELB',lmv:'LMV'};
const cardNumber=data=>String(data?.scanCardNumber||data?.aFormNo||data?.jobCardNo||'').toUpperCase().replace(/[^A-Z0-9]/g,'');

// The timed work of one card: [{from, to, label}] in minutes since 1970.
export function cardIntervals(kind,data){
 if(!data||data.timeMode==='without')return [];
 const out=[];
 if(kind==='vehicle'||kind==='lmv'){
  const card=cardOnShiftClock(data)||data,window=shiftWindowOf(card),d=day(card.bookDate);
  if(d===null)return out;
  (card.trips||[]).map(withoutEstimatedTimes).forEach((row,i)=>{
   if(!row||row.outsideShift||!clock(row.loadingTime)||!clock(row.unloadingTime))return;
   let from,to;
   if(window){const a=shiftPosition(row.loadingTime,window),b=shiftPosition(row.unloadingTime,window);if(a===null||b===null||b<a)return;const base=d*1440+window.start-SLACK_BEFORE;from=base+a;to=base+b;}
   else{const a=minutesOf(row.loadingTime),b=minutesOf(row.unloadingTime);if(a===null||b===null)return;from=d*1440+a;to=d*1440+b+(b<a?1440:0);}
   out.push({from,to,label:`trip ${i+1} (${clock(row.loadingTime)} to ${clock(row.unloadingTime)})`});
  });
 }
 if(kind==='equipment')(data.jobDetails||[]).forEach((row,i)=>{
  const a=day(row?.startDate),b=day(row?.endDate),x=minutesOf(row?.startTime),y=minutesOf(row?.endTime);
  if(a===null||b===null||x===null||y===null)return;
  const from=a*1440+x,to=b*1440+y;if(to<=from)return;
  out.push({from,to,label:`job ${i+1} (${clock(row.startTime)} to ${clock(row.endTime)})`});
 });
 return out;
}

const personOf=data=>{
 const id=String(data?.employeeId??'').trim(),code=String(data?.caliberId??'').trim();
 // The card's own date decides whether a bare dummy number (8856) is the dummy ID (shared/dummy-employee-ids.mjs). Only
 // the written Caliber ID is checked: employeeId is the Employee Master record number, never an Employee ID.
 if(!id||isDummyEmployeeId(code,{date:data?.bookDate}))return '';
 return id;
};

export const OVERLAP_CANDIDATES_SQL=`SELECT id,book_no,book_type,asset_id::text AS asset_id,data FROM mis_log_books
 WHERE deleted_at IS NULL AND book_date>=$$2026-11-01$$ AND book_date BETWEEN ($1::date-1) AND ($1::date+1)
 AND book_type IN ('vehicle','equipment','lmv') AND ($4::bigint IS NULL OR id<>$4)
 AND (asset_id=NULLIF($2,'')::bigint OR ($3::text<>'' AND data->>'employeeId'=$3))`;
// The same question once mis_log_book_people is ready (server/services/log-book-people.mjs): the card ids of the
// vehicle and the driver within a day of the card come from its index, and only those cards are read, with the
// conditions above still applied (the second operator's key may name a card more; the employeeId test leaves it out).
// Reading the 3,992 cards of three days took 166 ms under load on 18 Dec 2026. Same arguments, same rows.
export const OVERLAP_KEYS_ONE=`AND id=ANY(ARRAY(SELECT p.logbook_id FROM mis_log_book_people p WHERE p.book_date BETWEEN ($1::date-1) AND ($1::date+1) AND p.key IN ('a:'||NULLIF($2,'')::bigint::text,'e:'||$3)))`;
export const OVERLAP_KEYS_MANY=`AND id=ANY(ARRAY(SELECT p.logbook_id FROM mis_log_book_people p WHERE p.book_date BETWEEN ($1::date-1) AND ($1::date+1) AND p.key=ANY(ARRAY(SELECT 'a:'||v FROM unnest($2::bigint[]) v UNION ALL SELECT 'e:'||v FROM unnest($3::text[]) v))))`;
export const OVERLAP_CANDIDATES_KEYED_SQL=OVERLAP_CANDIDATES_SQL+'\n '+OVERLAP_KEYS_ONE;

// The conflicts of a card (kind, data) with other saved cards: [{message}].
export function crossCardConflicts(kind,data,others){
 const mine=cardIntervals(kind,data);if(!mine.length)return [];
 const person=personOf(data),asset=String(data.assetId??''),number=cardNumber(data),out=[],seen=new Set();
 for(const other of others){
  const otherKind=other.book_type,o=other.data||{};
  const sameVehicle=Boolean(asset)&&String(other.asset_id??o.assetId??'')===asset;
  const samePerson=Boolean(person)&&personOf(o)===person;
  if(!sameVehicle&&!samePerson)continue;
  if(sameVehicle&&number&&cardNumber(o)===number&&o.bookDate===data.bookDate&&vlbRecordShift(o)===vlbRecordShift(data))continue;
  for(const a of mine)for(const b of cardIntervals(otherKind,o)){
   const minutes=Math.min(a.to,b.to)-Math.max(a.from,b.from);
   if(minutes<1)continue;
   const key=other.id+'|'+a.label;if(seen.has(key))continue;seen.add(key);
   const who=sameVehicle&&samePerson?'the same vehicle and driver':sameVehicle?'the same vehicle':'the same driver / operator';
   out.push({message:`This card's ${a.label} overlaps ${bookLabel[otherKind]||otherKind} ${other.book_no} ${b.label} on ${ddmmyy(o.bookDate)}, ${shiftName[vlbRecordShift(o)]||'shift not recorded'}, by ${minutes} min: ${who} cannot be on two jobs at once. If this paper repeats a saved card, reject it; otherwise correct the times against both cards.`});
  }
 }
 return out;
}

export async function assertNoCrossCardOverlap(client,kind,data,{recordId=null,lock=lockVehicleForSave}={}){
 if(!data||!newRulesApply(data)||!cardIntervals(kind,data).length)return;
 // The vehicle first, then the person: every save takes them in this order, so two saves never wait on each other in a ring.
 if(data.assetId)await lock(client,data.assetId);
 if(personOf(data))await lock(client,'person:'+personOf(data));
 const sql=await peopleKeysReady(client)?OVERLAP_CANDIDATES_KEYED_SQL:OVERLAP_CANDIDATES_SQL;
 const rows=(await activeBookReader(client).query(sql,[data.bookDate,String(data.assetId??''),personOf(data),recordId])).rows;
 const conflicts=crossCardConflicts(kind,data,rows);
 if(conflicts.length)fail(conflicts.slice(0,5).map(row=>row.message).join(' ')+(conflicts.length>5?` And ${conflicts.length-5} more.`:''));
}
