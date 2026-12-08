// One person, one ELB card: converting the old cards (owner, 5 Dec 2026: "Approved, build it").
//
// The "Second operator" field of ELB Manual machine entry ran from 5 Nov to 4 Dec 2026 and left 94 cards that hold a
// second person on someone else's card (shared/one-elb-card-per-person.mjs). The owner saw the list and approved this:
// the old card stays the first operator's, with its book number, and now closes at the handover HMR; the second
// operator gets a relief card in his own name from the handover HMR to the old closing HMR, same machine, date, shift
// and batch. Who is Present, each person's hours, the machine's hours, BD hours, meter readings and trips do not change.
// Each card then shows its own idle hours (shift hours less its own hours and the BD hours), as every relief card does.
//
// This file only works one saved card out and says what would be written; server/routes/second-operator-conversion.mjs
// lists (dry run) and writes, and only the cards an MIS administrator names.
//
// Not converted, each with its reason in the list:
//  - the four cards the owner held for the site (HELD_CARDS);
//  - a card whose second operator has a card of his own in the same shift (28 cards on 5 Dec 2026): one person with two
//    cards in one shift waits for the owner's ruling;
//  - a card whose second operator has a card of his own in another shift of that date, or in the shift that meets this one
//    overnight (22 cards on 5 Dec 2026). Until now he is only Present in the shift of the other person's card. A relief
//    card makes that shift a duty of his, and the OT & Multiple Duties report, the MIS-HR OT Report and the Final
//    Attendance Roster would then count his two shifts as an OT case (server/rules/manpower-report.mjs). Whether that is
//    OT is the owner's ruling, not this tool's;
//  - a card whose second operator is a site dummy ID (shared/dummy-employee-ids.mjs; 3 cards, one of them held): a dummy
//    ID is many temporary operators, and whether it gets a relief card waits for the owner's ruling too. A dummy ID as
//    the first operator does not stop a real second operator from getting his card;
//  - a card whose people, readings or hours do not hold together, or that shares its readings with another card of the
//    machine on that date: the site corrects it first.
import {createHash} from 'node:crypto';
import {idleShiftHours} from '../../shared/breakdown-hours-source.mjs';
import {cardDutyShift} from '../../shared/duty-shift.mjs';
import {isDummyEmployeeId} from '../../shared/dummy-employee-ids.mjs';
import {vlbRecordShift} from '../../shared/vlb-batch-format.mjs';
import {NON_WORKING_STATUSES} from './vlb-two-stage.mjs';

// Held for the site by the owner's list of 5 Dec 2026 (ELB-Second-Operator-Conversion-List-05-Dec-2026.xlsx). A card
// leaves this list only on the owner's word, after the site has corrected it.
export const HELD_CARDS=Object.freeze({
 'CAL/ELB/01-12-26/059':'the same opening, handover and closing HMR are saved on this Shift A card and on the Shift B card CAL/ELB/01-12-26/203 of the machine.',
 'CAL/ELB/01-12-26/203':'the same opening, handover and closing HMR are saved on this Shift B card and on the Shift A card CAL/ELB/01-12-26/059 of the machine.',
 'CAL/ELB/07-11-26/896':'its HMR readings (6734.0 to 6739.0) are out of line with the machine\'s readings of the day before and the day after.',
 'CAL/ELB/09-11-26/622':'the second operator is saved under the name TESTING, which is the dummy ID CMPL15602 of the site for temporary operators.',
});

const text=value=>String(value??'').trim();
const num=value=>value===null||value===undefined||value===''||!Number.isFinite(Number(value))?null:Number(value);
const round=value=>Math.round((value+Number.EPSILON)*1000)/1000;
const near=(a,b,by=0.0015)=>Math.abs(a-b)<=by;
const SITE_FIRST=' The site must correct the card first.';

// What belongs to the old card alone and is not copied to the relief card: the second operator, the marks of a repair or
// correction made on that card for its first operator, its attachments, and the scan it was read from.
const NOT_COPIED=['operatorSplit','pulseRepair','manualAttachments','secondOperatorConversion','caliberCorrection','meterCorrectionHistory',
 'scanCardId','scanBatchId','scanEntrySource','scanCardNumber','reviewedBy','reviewedAt','tripCardSheet','joinedSheets'];

// The number of an ID: CMPL6770, CMLL6770, "cmll 6770" and 6770 are one person (shared/employee-identity.mjs, personKey).
// '' for a value that is not such an ID. The SQL of the route reads the same number (PERSON_NUMBER there).
export const personNumber=value=>text(value).toUpperCase().replace(/[\s/-]/g,'').match(/^(?:CMPL|CMLL)?0*([1-9]\d{0,8})$/)?.[1]||'';
// Two written IDs of one person: the same text, or the same number under either prefix.
export const samePersonId=(a,b)=>Boolean(text(a)&&text(b))&&(text(a).toUpperCase()===text(b).toUpperCase()||Boolean(personNumber(a))&&personNumber(a)===personNumber(b));

// Shift A with Day and Shift C with Night count as one shift here (an LMV is Day in a Shift A batch, Night in a Shift C
// batch: shared/duty-shift.mjs), so a person's Day card is "a card of his own" for a Shift A ELB.
const SHIFT_FAMILY={S1:'A',D:'A',S2:'B',S3:'C',N:'C'};
const shiftsOf=data=>[...new Set([vlbRecordShift(data||{}),cardDutyShift(data||{}).code].filter(Boolean).map(code=>SHIFT_FAMILY[code]||code))];
const dayFrom=(date,days)=>{const at=new Date(date+'T00:00:00Z');if(Number.isNaN(at.getTime()))return '';at.setUTCDate(at.getUTCDate()+days);return at.toISOString().slice(0,10);};
const OT_RULING=' A relief card would put him on duty in two shifts, which the OT reports count as an OT case; this waits for the ruling of the owner.';

// The save reference of the relief card made from one old card: the same for every attempt, so the table's own rule
// (one card per save reference) refuses a second relief card for the same old card.
export function conversionRequestKey(id){
 const hex=createHash('sha1').update('second-operator-conversion:'+text(id)).digest('hex').slice(0,32).split('');
 hex[12]='5';hex[16]=(parseInt(hex[16],16)&3|8).toString(16);
 const s=hex.join('');
 return [s.slice(0,8),s.slice(8,12),s.slice(12,16),s.slice(16,20),s.slice(20)].join('-');
}

// One saved card worked out. `card`: {id, book_no, book_type, data}. `machineCards`: the other saved ELB cards of the
// same machine and date. `personCards`: the other saved cards (any log book, any site) that name the second operator, of
// the card's date and of the day before and after; each carries its `date` (one without a date is read as of the card's date).
// Returns {skip} with the reason, or {first:{data,patch,remove}, relief:{data}, change}: `patch` is merged into the old
// card and `remove` names the fields taken off it; `relief.data` is the new card.
export function planSecondOperatorConversion(card,{machineCards=[],personCards=[],at=new Date().toISOString(),by=''}={}){
 const data=card?.data||{},split=data.operatorSplit,book=text(card?.book_no);
 if(text(card?.book_type||'equipment')!=='equipment')return {skip:'This is not an ELB card.'};
 if(!split||!text(split.secondOperatorId))return {skip:'The card has no second operator.'};
 if(HELD_CARDS[book])return {skip:'Held for the site: '+HELD_CARDS[book]};
 if(data.entrySource!=='batch-fleet'||data.elbEntryMode!=='working-only'||!text(data.batchId))return {skip:'This card is not an ELB Manual machine entry of a batch; convert it by hand.'};
 if(NON_WORKING_STATUSES.includes(text(data.shiftStatus)))return {skip:'This is not a working card.'};
 const secondId=text(split.secondOperatorId),secondName=text(split.secondOperatorName),secondCode=text(split.secondOperatorCaliberId);
 if(secondId===text(data.employeeId)||samePersonId(secondCode,data.caliberId))return {skip:'The first and the second operator are the same person.'+SITE_FIRST};
 if(!secondName||!secondCode||!Number.isSafeInteger(Number(secondId))||Number(secondId)<=0)return {skip:'The second operator is not named in full on the card (name and Caliber ID).'+SITE_FIRST};
 // A dummy ID is many temporary operators (its other cards are other people), so it is judged before the own-card check.
 if(isDummyEmployeeId(secondCode,{date:text(data.bookDate)}))return {skip:'The second operator is the dummy ID of the site for temporary operators ('+secondCode+'). Whether a dummy ID gets a relief card waits for the ruling of the owner.'};
 const opening=num(data.openingHmr),handover=num(split.handoverHmr),closing=num(data.closingHmr);
 if(opening===null||handover===null||closing===null||!(handover>opening)||!(closing>handover))return {skip:'The opening, handover and closing HMR readings are not in order.'+SITE_FIRST};
 const firstHours=round(handover-opening),secondHours=round(closing-handover),total=num(data.totalWorkingHmr);
 const hoursAgree=total!==null&&near(firstHours+secondHours,total)
  &&(num(split.firstHours)===null||near(num(split.firstHours),firstHours,0.0051))&&(num(split.secondHours)===null||near(num(split.secondHours),secondHours,0.0051))
  &&['runningHours','availabilityHours'].every(field=>num(data[field])===null||near(num(data[field]),total));
 if(!hoursAgree)return {skip:'The hours on the card do not agree with its meter readings.'+SITE_FIRST};
 const twin=machineCards.find(other=>text(other.id)!==text(card.id)&&num(other.data?.openingHmr)!==null&&near(num(other.data.openingHmr),opening,0.0005)&&num(other.data?.closingHmr)!==null&&near(num(other.data.closingHmr),closing,0.0005));
 if(twin)return {skip:'Card '+text(twin.book_no)+' of the same machine and date holds the same meter readings.'+SITE_FIRST};
 const mine=shiftsOf(data),bookDate=text(data.bookDate);
 const others=personCards.filter(other=>text(other.id)!==text(card.id)).map(other=>({other,date:text(other.date)||bookDate,theirs:shiftsOf(other.data)}));
 const sameDate=others.filter(o=>o.date===bookDate);
 const unclear=sameDate.find(o=>!o.theirs.length);
 if(unclear)return {skip:'The second operator has another card on this date ('+text(unclear.other.book_no)+') whose shift is not clear. Check that card first.'};
 const sameShift=sameDate.find(o=>o.theirs.some(shift=>mine.includes(shift)));
 if(sameShift)return {skip:'The second operator has a card of his own in this shift ('+text(sameShift.other.book_no)+'). One person with two cards in one shift waits for the owner\'s ruling.'};
 const named=o=>text(o.other.book_no)+', '+text(o.other.data?.shiftName||o.other.data?.bookShiftCode);
 if(sameDate.length)return {skip:'The second operator has a card of his own in another shift of this date ('+named(sameDate[0])+').'+OT_RULING};
 // Shift C and the next day's Shift A meet (Night and Day likewise): the overnight case of the OT reports.
 const before=mine.includes('A')&&others.find(o=>o.date===dayFrom(bookDate,-1)&&o.theirs.includes('C'));
 if(before)return {skip:'The second operator has a card of his own in '+text(before.other.data?.shiftName||'Shift C')+' of the day before ('+text(before.other.book_no)+'), back to back with this shift.'+OT_RULING};
 const after=mine.includes('C')&&others.find(o=>o.date===dayFrom(bookDate,1)&&o.theirs.includes('A'));
 if(after)return {skip:'The second operator has a card of his own in '+text(after.other.data?.shiftName||'Shift A')+' of the next day ('+text(after.other.book_no)+'), back to back with this shift.'+OT_RULING};
 const scheduled=num(data.scheduledHours)??num(data.shiftHours),bd=num(data.breakdownHours);
 // Idle hours as the machine entry saves them: shift hours less the card's own hours and the BD hours; unset when the
 // three do not fit in the shift (saveFleetEntry).
 const idle=hours=>{const left=idleShiftHours(scheduled,hours,bd);return left!==null&&left>=0?left:null;};
 const kept=field=>num(data[field])!==null;
 const patch={closingHmr:handover,totalWorkingHmr:firstHours,...(kept('runningHours')?{runningHours:firstHours}:{}),...(kept('availabilityHours')?{availabilityHours:firstHours}:{}),idleHours:idle(firstHours),
  secondOperatorConversion:{at,by:text(by),previous:{closingHmr:data.closingHmr,totalWorkingHmr:data.totalWorkingHmr,runningHours:data.runningHours??null,availabilityHours:data.availabilityHours??null,idleHours:data.idleHours??null,operatorSplit:split}}};
 const firstData={...data,...patch};delete firstData.operatorSplit;
 const reliefData={...data};for(const field of NOT_COPIED)delete reliefData[field];
 Object.assign(reliefData,{employeeId:Number(secondId),employeeName:secondName,caliberId:secondCode,openingHmr:handover,closingHmr:closing,totalWorkingHmr:secondHours,
  ...(kept('runningHours')?{runningHours:secondHours}:{}),...(kept('availabilityHours')?{availabilityHours:secondHours}:{}),idleHours:idle(secondHours),
  secondOperatorConversion:{at,by:text(by),from:{id:text(card.id),bookNo:book,firstOperator:text(data.employeeName),firstOperatorCaliberId:text(data.caliberId)}}});
 const change={door:text(data.door),date:text(data.bookDate),shift:text(data.shiftName||data.bookShiftCode),shiftHours:scheduled,breakdownHours:bd,openingHmr:opening,handoverHmr:handover,closingHmr:closing,
  first:{name:text(data.employeeName),caliberId:text(data.caliberId),closingHmr:[closing,handover],hours:[total,firstHours],idleHours:[num(data.idleHours),patch.idleHours]},
  relief:{name:secondName,caliberId:secondCode,openingHmr:handover,closingHmr:closing,hours:secondHours,idleHours:reliefData.idleHours}};
 return {first:{data:firstData,patch,remove:['operatorSplit']},relief:{data:reliefData},change};
}
