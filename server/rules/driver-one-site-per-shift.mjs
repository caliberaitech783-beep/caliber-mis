import {activeBookReader} from '../../shared/active-log-books.mjs';
// One person, one site per shift (owner, 9 Dec 2026, trial of "Working here on this date only": "The driver is getting
// saved in both ... DCH WEST and DCH EAST in same shift of 1st November shift A").
//
// A driver or operator on a card of one site for a date and shift may not be on a saved card of ANOTHER site for the
// same date and the same duty shift. Until 9 Dec 2026 a person could be at only one site on a date, so this never had
// to be checked; the one-date OTP (and HR Pulse's "Working at another site") lets him be at two sites on that date, so
// the save now checks it. Every book counts (VLB, LMV, ELB, DLB) and the second operator of an ELB too.
// Not changed: two cards of the same site in one shift (relief drivers, a second sheet), a shift continuation into
// another shift, and a dummy ID (it stands for many temporary drivers).
//
// Change request of 9 Dec 2026 (System Development, Point 1: "Same date is OK, but not the same shift. If a driver is
// saved at one site (East/West), block the other site for that shift"), two holes closed the same day:
// - A Day card (LMV) is entered in the Shift A batch and a Night card in the Shift C batch (strict shift rule, 3 Dec
//   2026), so across two sites Day is the same shift as Shift A and Night the same shift as Shift C. Until then an LMV
//   Day card at East beside a Shift A trip card at West was let through, because "Day" is not "Shift A" by name.
// - One person whatever the prefix (CMPL19759 = CMLL19759 = 19759) and whatever master line the card holds: the cards
//   are matched by the employee number too, never only by the whole code.
//
// 10 Dec 2026 (owner, "it is for the 4th time": MANJESH KUMAR · CMPL12752 on LMV card 188 at Dudhichua East and on card
// 189 at Dudhichua West, 1 Dec, Day, with this rule live). The cause, checked on live for these two cards (card 188
// followed the one-date OTP asked by an East-only login, card 189 is in a West batch entered by a West-only login): the
// live database keeps a site wall on mis_log_books (server/services/row-security.mjs), so a query made for a login
// returns the cards of that login's sites only. This rule looks for a card of ANOTHER site, and it asked as the login
// that was saving. A login of one site was therefore always answered "no card"; only an all-sites login was ever
// refused, and the rule's tests ran on a database without the wall, so they passed.
// The read below is made as the server (withoutRowSecurityRequest), on the same connection and inside the save's own
// transaction; the next query of the request puts the login's wall back by itself. Nothing of the other site's card
// leaves the server except what the refusal says: its number, site, date, shift and the person's own name and code.
// Never read this rule's cards as the login again; test/driver-one-site-per-shift.test.mjs checks it with the wall on.
import {canonicalSiteName} from '../../shared/site-location.mjs';
import {displaySiteName} from '../../shared/region-scope.mjs';
import {cardDutyShift} from '../../shared/duty-shift.mjs';
import {isDummyEmployeeId} from '../../shared/dummy-employee-ids.mjs';
import {employeeNumber} from '../../shared/hr-employee-master.mjs';
import {withoutRowSecurityRequest} from '../services/row-security.mjs';
import {peopleKeysReady} from '../services/log-book-people.mjs';

const text=value=>String(value??'').trim();
const people=data=>[[text(data?.employeeId),text(data?.caliberId).toUpperCase()],[text(data?.operatorSplit?.secondOperatorId),text(data?.operatorSplit?.secondOperatorCaliberId).toUpperCase()]].filter(([id,code])=>id||code);
const SHIFT_NAMES={S1:'Shift A',S2:'Shift B',S3:'Shift C',D:'Day',N:'Night'};
const dmy=value=>{const m=text(value).match(/^(\d{4})-(\d{2})-(\d{2})/);return m?`${m[3]}-${m[2]}-${m[1]}`:text(value);};

// The batch shift a duty falls in: Day is entered in the Shift A batch, Night in the Shift C batch.
const BATCH_SHIFT={D:'S1',N:'S3'};
const batchShift=code=>BATCH_SHIFT[code]||code;
// The employee number of a code as SQL: spaces, slashes and dashes out, then the CMPL / CMLL prefix and leading zeros.
const numberSql=field=>`regexp_replace(regexp_replace(upper(coalesce(${field},'')),'[[:space:]/-]','','g'),'^(CMPL|CMLL)?0*','')`;
// The scan entry preview asks this once for all its cards (server/rules/scan-validation-cache.mjs): it reads the columns
// below beside each row and applies the same six comparisons per card, so they are written once, here.
export const OTHER_CARD_PEOPLE_COLUMNS=`data->>'employeeId' AS __e1,upper(data->>'caliberId') AS __c1,data->'operatorSplit'->>'secondOperatorId' AS __e2,upper(data->'operatorSplit'->>'secondOperatorCaliberId') AS __c2,${numberSql("data->>'caliberId'")} AS __n1,${numberSql("data->'operatorSplit'->>'secondOperatorCaliberId'")} AS __n2`;
export const OTHER_CARDS_SQL=`SELECT id,book_no,book_type,data FROM mis_log_books
 WHERE deleted_at IS NULL AND book_date=$1::date AND ($2::bigint IS NULL OR id<>$2::bigint)
  AND (data->>'employeeId'=ANY($3::text[]) OR upper(data->>'caliberId')=ANY($4::text[])
   OR data->'operatorSplit'->>'secondOperatorId'=ANY($3::text[]) OR upper(data->'operatorSplit'->>'secondOperatorCaliberId')=ANY($4::text[])
   OR ${numberSql("data->>'caliberId'")}=ANY($5::text[]) OR ${numberSql("data->'operatorSplit'->>'secondOperatorCaliberId'")}=ANY($5::text[]))
 ORDER BY id LIMIT 200`;
// The same question once mis_log_book_people is ready (server/services/log-book-people.mjs): the card ids of the people
// on that date come from its index, and only those cards are read, with every comparison above still applied. Reading
// all 3,212 cards of a date took 240 ms under load on 18 Dec 2026, because row security keeps an index on the card's
// fields from being searched. Same arguments, same rows.
export const OTHER_CARDS_KEYED_SQL=OTHER_CARDS_SQL.replace(' ORDER BY id LIMIT 200',`
  AND id=ANY(ARRAY(SELECT p.logbook_id FROM mis_log_book_people p WHERE p.book_date=$1::date AND p.key=ANY(ARRAY(
   SELECT 'e:'||v FROM unnest($3::text[]) v UNION ALL SELECT 'c:'||v FROM unnest($4::text[]) v UNION ALL SELECT 'n:'||v FROM unnest($5::text[]) v))))
 ORDER BY id LIMIT 200`);
// The same real person on both cards: the same master line, the same code, or the same employee number. A dummy ID
// stands for many temporary drivers and is nobody in particular.
function samePerson(data,other){
 const real=([,code])=>!isDummyEmployeeId(code,{date:data?.bookDate||other?.bookDate});
 return people(data).filter(real).some(([id,code])=>people(other).filter(real).some(([otherId,otherCode])=>
  (id&&id===otherId)||(code&&code===otherCode)||(employeeNumber(code)&&employeeNumber(code)===employeeNumber(otherCode))));
}

// Two sites saving the same person in the same instant (10 Dec 2026): each save reads before the other has committed,
// so both would find "no other card". Each save therefore holds the person for its date and batch shift until its own
// transaction ends, and the second one reads only after the first has finished. It never waits inside the database (no
// deadlock with the batch locks): it asks, and asks again for about three seconds, then tells the user to save again.
// A shared dummy ID is on many cards at once and is never held.
export const PERSON_HOLD_SQL='SELECT pg_try_advisory_xact_lock(hashtext($1)) AS held';
export const PERSON_BUSY='This driver / operator is being saved on another card at this moment. Save this card again.';
const HOLD_TRIES=25,HOLD_PAUSE_MS=120;
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function holdPeople(client,data,shift){
 const date=text(data.bookDate).slice(0,10);
 const keys=[...new Set(people(data).filter(([,code])=>!isDummyEmployeeId(code,{date})).map(([id,code])=>employeeNumber(code)||(code?'code:'+code:'id:'+id)))].sort();
 for(const key of keys){
  for(let attempt=1;;attempt++){
   const result=await client.query(PERSON_HOLD_SQL,[`one-site-per-shift|${key}|${date}|${shift}`]);
   if(result?.rows?.[0]?.held!==false)break;
   if(attempt>=HOLD_TRIES)throw Object.assign(new Error(PERSON_BUSY),{status:409});
   await pause(HOLD_PAUSE_MS);
  }
 }
}

/** The saved card of another site, same date and (batch) shift, that shares a person with `data`; null when there is none. */
export async function otherSiteSameShift(client,data,recordId=null){
 const site=canonicalSiteName(data?.location),duty=cardDutyShift(data||{});
 const who=people(data);
 if(!site||!duty.code||duty.conflict||!who.length||!text(data?.bookDate))return null;
 const ids=who.map(([id])=>id).filter(Boolean),codes=who.map(([,code])=>code).filter(Boolean),numbers=[...new Set(codes.map(employeeNumber).filter(Boolean))];
 await holdPeople(client,data,batchShift(duty.code));
 const sql=await peopleKeysReady(client)?OTHER_CARDS_KEYED_SQL:OTHER_CARDS_SQL;
 const {rows}=await withoutRowSecurityRequest(()=>activeBookReader(client).query(sql,[text(data.bookDate).slice(0,10),recordId==null||recordId===''?null:String(recordId),ids,codes,numbers]));
 for(const row of rows){
  const other=row.data||{},otherSite=canonicalSiteName(other.location),otherDuty=cardDutyShift(other);
  if(!otherSite||otherSite===site||otherDuty.conflict||!otherDuty.code||batchShift(otherDuty.code)!==batchShift(duty.code))continue;
  if(!samePerson(data,other))continue;
  return {id:String(row.id),bookNo:text(row.book_no),bookType:text(row.book_type),site:displaySiteName(other.location)||text(other.location),shift:otherDuty.code,ownShift:duty.code,
   name:text(other.employeeName)||text(data.employeeName),caliberId:text(other.caliberId)||text(data.caliberId)};
 }
 return null;
}

/**
 * Refuses (409) a card that would put a person on cards of two sites in one shift. EVERY code path that puts a person,
 * a date, a shift or a site on a saved card, or brings a deleted card back, runs the rule: the card save through
 * resolveLogBookData, the others through this. test/one-site-per-shift-every-door.test.mjs lists every statement that
 * writes mis_log_books and fails when a new one appears, so a new door cannot be added without deciding about this rule.
 */
export async function assertOneSitePerShift(client,data,recordId=null){
 const elsewhere=await otherSiteSameShift(client,data,recordId);
 if(elsewhere)throw Object.assign(new Error(otherSiteSameShiftMessage(elsewhere,data)),{status:409});
}

export function otherSiteSameShiftMessage(found,data){
 const name=code=>SHIFT_NAMES[code]||code,shift=name(found.shift),person=[found.name,found.caliberId].filter(Boolean).join(' · ')||'This driver / operator';
 const own=found.ownShift||found.shift;
 // Day beside Shift A (or Night beside Shift C): say why the two are one shift.
 const why=own===found.shift?'':BATCH_SHIFT[own]?` This card is ${name(own)}, which is entered in the ${name(batchShift(own))} batch.`:` A ${shift} card is entered in the ${name(batchShift(found.shift))} batch, the shift of this card.`;
 return `${person} is already on card ${found.bookNo||found.id} at ${found.site} on ${dmy(data?.bookDate)}, ${shift}.${why} One person cannot be on cards of two sites in the same shift. Check the paper card; if the other card is wrong, delete it first.`;
}
