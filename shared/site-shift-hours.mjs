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

// ELB working hours never count above the card's fixed shift hours (MIS, 26 Dec 2026: "It should not show more than fixed
// hours if person works for extra time"). The readings stay as written on the job card; only the hours are held at the
// shift hours (Jayant Shift B: nine). elbCountedHours answers {hours, meterHours?}: meterHours is the closing less the
// opening, kept only when it was above the limit.
export function elbHourLimit(data={}){
 const hours=Number(data.shiftHours),limit=isJayantSecondShift(data)?Math.max(9,Number.isFinite(hours)?hours:0):hours;
 return Number.isFinite(limit)&&limit>0?limit:null;
}
export function elbCountedHours(working,data={}){
 const limit=elbHourLimit(data);
 if(working===null||working===undefined||limit===null||!(Number(working)>limit))return {hours:working};
 return {hours:limit,meterHours:Number(working)};
}
