// One person, one site per shift (owner, 9 Dec 2026, trial of "Working here on this date only": "The driver is getting
// saved in both ... DCH WEST and DCH EAST in same shift of 1st November shift A").
//
// A driver or operator on a card of one site for a date and shift may not be on a saved card of ANOTHER site for the
// same date and the same duty shift. Until 9 Dec 2026 a person could be at only one site on a date, so this never had
// to be checked; the one-date OTP (and HR Pulse's "Working at another site") lets him be at two sites on that date, so
// the save now checks it. Every book counts (VLB, LMV, ELB, DLB) and the second operator of an ELB too.
// Not changed: two cards of the same site in one shift (relief drivers, a second sheet), a shift continuation into
// another shift, and a dummy ID (it stands for many temporary drivers: shareCardOperator).
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {displaySiteName} from '../../shared/region-scope.mjs';
import {cardDutyShift} from '../../shared/duty-shift.mjs';
import {shareCardOperator} from '../../shared/log-book-shared-shift.mjs';

const text=value=>String(value??'').trim();
const people=data=>[[text(data?.employeeId),text(data?.caliberId).toUpperCase()],[text(data?.operatorSplit?.secondOperatorId),text(data?.operatorSplit?.secondOperatorCaliberId).toUpperCase()]].filter(([id,code])=>id||code);
const SHIFT_NAMES={S1:'Shift A',S2:'Shift B',S3:'Shift C',D:'Day',N:'Night'};
const dmy=value=>{const m=text(value).match(/^(\d{4})-(\d{2})-(\d{2})/);return m?`${m[3]}-${m[2]}-${m[1]}`:text(value);};

const OTHER_CARDS_SQL=`SELECT id,book_no,book_type,data FROM mis_log_books
 WHERE deleted_at IS NULL AND book_date=$1::date AND ($2::bigint IS NULL OR id<>$2::bigint)
  AND (data->>'employeeId'=ANY($3::text[]) OR upper(data->>'caliberId')=ANY($4::text[])
   OR data->'operatorSplit'->>'secondOperatorId'=ANY($3::text[]) OR upper(data->'operatorSplit'->>'secondOperatorCaliberId')=ANY($4::text[]))
 ORDER BY id LIMIT 50`;

/** The saved card of another site, same date and duty shift, that shares a person with `data`; null when there is none. */
export async function otherSiteSameShift(client,data,recordId=null){
 const site=canonicalSiteName(data?.location),duty=cardDutyShift(data||{});
 const who=people(data);
 if(!site||!duty.code||duty.conflict||!who.length||!text(data?.bookDate))return null;
 const ids=who.map(([id])=>id).filter(Boolean),codes=who.map(([,code])=>code).filter(Boolean);
 const {rows}=await client.query(OTHER_CARDS_SQL,[text(data.bookDate).slice(0,10),recordId==null||recordId===''?null:String(recordId),ids,codes]);
 for(const row of rows){
  const other=row.data||{},otherSite=canonicalSiteName(other.location),otherDuty=cardDutyShift(other);
  if(!otherSite||otherSite===site||otherDuty.conflict||otherDuty.code!==duty.code)continue;
  if(!shareCardOperator(data,other))continue;
  return {id:String(row.id),bookNo:text(row.book_no),bookType:text(row.book_type),site:displaySiteName(other.location)||text(other.location),shift:duty.code,
   name:text(other.employeeName)||text(data.employeeName),caliberId:text(other.caliberId)||text(data.caliberId)};
 }
 return null;
}

export function otherSiteSameShiftMessage(found,data){
 const shift=SHIFT_NAMES[found.shift]||found.shift,person=[found.name,found.caliberId].filter(Boolean).join(' · ')||'This driver / operator';
 return `${person} is already on card ${found.bookNo||found.id} at ${found.site} on ${dmy(data?.bookDate)}, ${shift}. One person cannot be on cards of two sites in the same shift. Check the paper card; if the other card is wrong, delete it first.`;
}
