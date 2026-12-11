// Attendance from every trip card, scanned or manual (owner, 24 Nov 2026): "attendance should mark whether any process is
// done through scan or manual entry". A saved VLB, ELB or LMV card with an employee is a duty in the shift it names, and that
// duty is the person's attendance (P) and the trip card side of the biometric punch check.
//
// The shift of a duty, read from the labels a card carries (book shift code, the shift marked on the card, the shift name
// saved from the Shift Master or the manual Shift choice, the Shift Master entry saved as shiftId):
//  - Day or Night (12 hours) chosen or marked on the card wins over the batch's 8-hour label. (The Day / Night choice is
//    for LMV only from duty date 1 Dec 2026, see dayNightEntryIssue below; cards saved with it are read as before.) A manual ELB or LMV entered
//    in a Shift I batch as "Day, 12 Hrs" keeps the batch's book shift code S1 and is saved with the shift name "Day"; it is
//    a Day duty. Before this rule the two labels were taken as a conflict and the card was left out of attendance.
//  - A card naming both Day and Night is a conflict and needs review.
//  - Otherwise the 8-hour labels (Shift I, II, III) must agree, as before.
// Do not remove this rule; test/duty-shift.test.mjs checks it.
import {bookShiftCode} from './trip-card-rules.mjs';
import {newRulesApplyOn} from './duty-date-rules.mjs';

export const TWELVE_HOUR_CODES=['D','N'];
export function cardDutyShift(data={},savedShift=null){
 const labels=[data.manualShift,data.bookShiftCode,data.cardShift,data.shiftName,savedShift?.shiftCode||savedShift?.shiftName].map(bookShiftCode).filter(Boolean);
 const twelve=[...new Set(labels.filter(code=>TWELVE_HOUR_CODES.includes(code)))];
 if(twelve.length===1)return {code:twelve[0],conflict:false};
 if(twelve.length>1)return {code:'',conflict:true};
 const codes=[...new Set(labels)];
 return codes.length>1?{code:'',conflict:true}:{code:codes[0]||'',conflict:false};
}

// Day / Night is an LMV rule (owner, 2 Dec 2026): "we had given rule for day and night duty in lmv only not in vlb and
// elb". No record shows him asking for the Day / Night choice on VLB or ELB entry; it was added there on 6 Nov 2026 and
// kept on 24 Nov. From duty date 1 December 2026 (by the card's duty date, never by save time) a VLB or ELB entry cannot
// newly pick Day or Night: a 12-hour duty is the batch shift with 12 Hrs. LMV keeps Day / Night. A card already saved as
// Day / Night is not changed and keeps that shift when it is saved again (`saved`: the Day / Night choice it holds now).
// A batch that is itself Day or Night, and a Shift Master entry named Day or Night, are not part of this rule.
// Do not remove this rule; test/day-night-lmv-only.test.mjs checks it.
export const DAY_NIGHT_LMV_ONLY='Day / Night is for LMV only from 1 December 2026. Select the batch shift (Shift A, B or C); VLB and ELB shifts are 8 hours.';
export function dayNightEntryIssue({kind,bookDate,choice,saved=''}={}){
 if(!['day','night'].includes(choice)||!['vehicle','equipment'].includes(kind)||!newRulesApplyOn(bookDate)||choice===saved)return '';
 return DAY_NIGHT_LMV_ONLY;
}
// The other half of the same decision (owner, 2 Dec 2026, "Yes, build it"): the no-OT rule of a Day / Night card stays.
// A VLB or ELB card of 12 Hrs under Shift A / B / C, duty date from 1 December 2026, is a 12-hour duty for the three OT
// rules (OT & Multiple Duties, the MIS-HR OT report, the Final Attendance Roster): beside another shift's duty of the same
// date it is read as a Day / Night card was. November cards are read as before, so the November salary cycle is not touched.
export function twelveHourCard({kind,bookDate,shift,shiftHours}={}){
 return ['vehicle','equipment'].includes(kind)&&/^S[123]$/.test(String(shift??''))&&Number(shiftHours)===12&&newRulesApplyOn(bookDate);
}

// The strict shift rule (owner, 3 Dec 2026): "in vlb and elb there will be a,b,c batch shift each of 8 hrs. and for lmv
// batch it will be locked in a batch, but it will not come under 8 hrs sheme, it will come under 12 hrs shift"; "we have
// to delete day and night option from vlb and elb dear, only lmv will have day and night and also in b shift lmv will not
// be allowed and in a shift day 12hrs entry and b shift lmv entry not allowed and c shift night lmv entry allowed, make
// this a very strict rule". A Day or Night batch: "No, LMV only". Jayant: "keep jayant as per photo only timing".
// By the card's duty date, from 1 December 2026 (never by save time); November cards are outside it:
//  - VLB and ELB: Shift A, B or C only. Day or Night is refused by every route: the choice on the card, a Day or Night
//    batch, a Shift Master entry named Day or Night, the shift marked on a scanned card. 12 Hrs is refused too (Jayant
//    keeps its own Shift Master hours: flexibleHours).
//  - LMV: in a Shift A batch (or a Day batch) the entry is Day only; in a Shift C batch (or a Night batch) Night only;
//    in a Shift B batch no LMV entry at all. The card's hours stay its own.
//  - The system changes no saved card: a card saved before this rule keeps the shift, batch and hours it holds when it is
//    saved again (`saved`: that card's data), but cannot be moved to another refused one.
// `data`: the card as it will be saved (bookShiftCode, cardShift, shiftName, manualShift, shiftHours). The card's batch
// is read from the same labels the batch match uses (vlbRecordShift in shared/vlb-batch-format.mjs).
// Do not remove this rule; test/strict-shift-rule.test.mjs checks it.
export const EIGHT_HOURS_ONLY='VLB and ELB shifts are 8 hours from 1 December 2026. 12 Hrs is for LMV only. Select 8 Hrs.';
export const DAY_NIGHT_BATCH_LMV_ONLY='A Day or Night batch is for LMV only from 1 December 2026. Enter VLB and ELB cards in the Shift A, B or C batch.';
export const LMV_NOT_IN_SHIFT_B='LMV entry is not allowed in a Shift B batch from 1 December 2026. Enter the LMV in the Shift A batch as Day or in the Shift C batch as Night.';
export const LMV_DAY_OR_NIGHT='LMV works in Day and Night shifts only from 1 December 2026. Select Day or Night for this LMV card.';
const BATCH_WORDS={S1:'Shift A',S3:'Shift C',D:'Day',N:'Night'};
const cardBatchShift=(data={})=>bookShiftCode(data.bookShiftCode)||bookShiftCode(data.cardShift)||bookShiftCode(data.shiftName);
const dayNightLabels=(data={})=>[...new Set([data.manualShift,data.bookShiftCode,data.cardShift,data.shiftName].map(bookShiftCode).filter(code=>TWELVE_HOUR_CODES.includes(code)))];
// The LMV shift a batch takes: 'day' (Shift A or Day batch), 'night' (Shift C or Night batch), '' (Shift B: none).
export const lmvBatchDuty=batchShift=>({S1:'day',D:'day',S3:'night',N:'night'})[bookShiftCode(batchShift)]||'';
export const lmvExcludedFromBatch=({report_date,book_date,shift}={})=>newRulesApplyOn(report_date||book_date)&&bookShiftCode(shift)==='S2';
export function strictShiftIssue({kind,bookDate,data={},saved=null,flexibleHours=false}={}){
 if(!newRulesApplyOn(bookDate))return '';
 if(kind==='vehicle'||kind==='equipment'){
  const labels=dayNightLabels(data),kept=saved?dayNightLabels(saved):[];
  if(labels.some(code=>!kept.includes(code)))return DAY_NIGHT_LMV_ONLY;
  if(!labels.length&&!flexibleHours&&Number(data.shiftHours)===12&&Number(saved?.shiftHours)!==12)return EIGHT_HOURS_ONLY;
  return '';
 }
 if(kind!=='lmv')return '';
 const duty=cardDutyShift(data),batch=cardBatchShift(data);
 if(saved&&!duty.conflict&&cardDutyShift(saved).code===duty.code&&cardBatchShift(saved)===batch)return '';
 if(lmvExcludedFromBatch({book_date:bookDate,shift:batch}))return LMV_NOT_IN_SHIFT_B;
 const need=lmvBatchDuty(batch);
 if(!need)return LMV_DAY_OR_NIGHT;
 if(duty.code===(need==='day'?'D':'N'))return '';
 return 'In a '+BATCH_WORDS[batch]+' batch an LMV entry is '+(need==='day'?'Day':'Night')+' (12 Hrs) only from 1 December 2026. Select '+(need==='day'?'Day':'Night')+'.';
}

// Manual entry (owner, 24 Nov 2026): Shift and Shift Hrs are both mandatory on a manual ELB, and Day / Night is a 12-hour
// shift. `choice` is the Shift picked on the ELB Manual machine entry: 'batch' (the batch's own shift), 'day' or 'night'.
export const MANUAL_ENTRY_SHIFT_CHOICES=['batch','day','night'];
// `batchShift`: the batch's shift code; a Day or Night batch is 12 hours too. `bookDate`: the batch's duty date and
// `saved`: the Day / Night choice of the machine's saved card, for the LMV-only rule above.
// `savedHours`: the Shift Hrs of the machine's saved card (the strict rule above: a saved card keeps its own).
export function manualEntryShiftIssue({choice,shiftHours,flexibleHours=false,batchShift='',bookDate='',saved='',savedHours=null}={}){
 const strict=newRulesApplyOn(bookDate),hasSaved=savedHours!==null&&savedHours!==undefined&&savedHours!=='';
 const lmvOnly=dayNightEntryIssue({kind:'equipment',bookDate,choice,saved});
 if(lmvOnly)return lmvOnly;
 if(!MANUAL_ENTRY_SHIFT_CHOICES.includes(choice))return strict?'Select the Shift. Shift is mandatory.':'Select the Shift (batch shift, Day or Night). Shift is mandatory.';
 // A Day or Night batch takes LMV cards only (owner, 3 Dec 2026).
 if(strict&&choice==='batch'&&TWELVE_HOUR_CODES.includes(bookShiftCode(batchShift))&&!hasSaved)return DAY_NIGHT_BATCH_LMV_ONLY;
 if(flexibleHours)return '';
 if(shiftHours===undefined||shiftHours===null||shiftHours==='')return strict?'Select Shift Hrs. Shift Hrs is mandatory.':'Select Shift Hrs (8 or 12). Shift Hrs is mandatory.';
 if(strict&&choice==='batch'&&!TWELVE_HOUR_CODES.includes(bookShiftCode(batchShift))&&Number(shiftHours)===12&&Number(savedHours)!==12)return EIGHT_HOURS_ONLY;
 if((['day','night'].includes(choice)||choice==='batch'&&TWELVE_HOUR_CODES.includes(bookShiftCode(batchShift)))&&Number(shiftHours)!==12)return 'Day and Night are 12-hour shifts. Select 12 Hrs.';
 return '';
}
