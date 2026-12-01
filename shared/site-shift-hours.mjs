import {canonicalSiteName} from './site-location.mjs';
import {bookShiftCode,CARD_SHIFTS,normalizeCardShift} from './trip-card-rules.mjs';
export function isJayantSite(r={}){return canonicalSiteName(r.location||r.site||r.siteName)==='jayant ob';}
export function isJayantSecondShift(r={}){return canonicalSiteName(r.location||r.site||r.siteName)==='jayant ob'&&!['day','night'].includes(r.manualShift)&&bookShiftCode(r.bookShiftCode||r.cardShift||r.shiftCode||r.shiftName||r.shift)==='S2';}
export function validShiftHours(hours,r={}){const value=Number(hours);return isJayantSite(r)?Number.isFinite(value)&&value>0&&value<=24:[8,12].includes(value);}

// The working-hours limit of one asset's shift, the one the card save uses (Shift Master): Jayant Shift B runs
// 12:00-21:00, nine hours; a manual shift override keeps its own hours; every other shift its card-shift hours.
// Shared by the save check and the production report so the two never disagree.
export function cardShiftHourLimit(data={},shift){
 if(isJayantSecondShift({...data,bookShiftCode:shift}))return 9;
 if(data.manualShiftOverride)return Number(data.shiftHours);
 return CARD_SHIFTS[normalizeCardShift(shift)]?.hours;
}
