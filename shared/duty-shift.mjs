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
export const DAY_NIGHT_LMV_ONLY='Day / Night is for LMV only from 1 December 2026. Select the batch shift (Shift A, B or C); a 12-hour duty takes 12 Hrs.';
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

// Manual entry (owner, 24 Nov 2026): Shift and Shift Hrs are both mandatory on a manual ELB, and Day / Night is a 12-hour
// shift. `choice` is the Shift picked on the ELB Manual machine entry: 'batch' (the batch's own shift), 'day' or 'night'.
export const MANUAL_ENTRY_SHIFT_CHOICES=['batch','day','night'];
// `batchShift`: the batch's shift code; a Day or Night batch is 12 hours too. `bookDate`: the batch's duty date and
// `saved`: the Day / Night choice of the machine's saved card, for the LMV-only rule above.
export function manualEntryShiftIssue({choice,shiftHours,flexibleHours=false,batchShift='',bookDate='',saved=''}={}){
 const lmvOnly=dayNightEntryIssue({kind:'equipment',bookDate,choice,saved});
 if(lmvOnly)return lmvOnly;
 if(!MANUAL_ENTRY_SHIFT_CHOICES.includes(choice))return newRulesApplyOn(bookDate)?'Select the Shift. Shift is mandatory.':'Select the Shift (batch shift, Day or Night). Shift is mandatory.';
 if(flexibleHours)return '';
 if(shiftHours===undefined||shiftHours===null||shiftHours==='')return 'Select Shift Hrs (8 or 12). Shift Hrs is mandatory.';
 if((['day','night'].includes(choice)||choice==='batch'&&TWELVE_HOUR_CODES.includes(bookShiftCode(batchShift)))&&Number(shiftHours)!==12)return 'Day and Night are 12-hour shifts. Select 12 Hrs.';
 return '';
}
