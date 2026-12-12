import {canonicalSiteName} from './site-location.mjs';
import {bookShiftCode} from './trip-card-rules.mjs';
import {DRILL_SHIFT_PERIODS} from './drill-log-book.mjs';

export const BATCH_SHIFT_LABELS={S1:'Shift I',S2:'Shift II',S3:'Shift III',D:'Day',N:'Night'};
export const DRILL_FIXED_BATCH_GUIDANCE='Use Shift I (A) for Day or Shift III (C) for Night on the same date.';
export const drillPeriodLabel=period=>DRILL_SHIFT_PERIODS.find(row=>row.id===period)?.label.replace(/\s*-.*$/,'')||period;

// These sites have historical DLB cards with both periods recorded under the same batch shift.
export const drillReadsByPeriod=site=>['jayant ob','sasti ob'].includes(canonicalSiteName(site));

const periodByBatchShift={S1:'day',S3:'night',D:'day',N:'night'};

export function batchDrillPeriods(batchShift,{site}={}){
 const code=bookShiftCode(batchShift);
 // Jayant and Sasti use the numbered batches for DLB. Keep dedicated 12-hour batches at other sites.
 if(drillReadsByPeriod(site)&&['D','N'].includes(code))return [];
 const period=periodByBatchShift[code];
 return period?[period]:[];
}

export function drillBatchShiftIssue(period,batchShift,context={}){
 if(batchDrillPeriods(batchShift,context).includes(period))return '';
 const code=bookShiftCode(batchShift);
 if(['D','N'].includes(code)&&!drillReadsByPeriod(context.site)){
  return `Open the ${drillPeriodLabel(period)} batch for this date to save this Drill Log Book.`;
 }
 return DRILL_FIXED_BATCH_GUIDANCE;
}

// A Shift Master entry may name the batch's own shift or the drill period's Day / Night shift.
export function drillShiftEntryAllowed(row,batchShift,period){
 const code=[row.shiftCode,row.shiftName,row.name,row.shift].map(bookShiftCode).find(Boolean);
 return Boolean(code)&&(code===bookShiftCode(batchShift)||code===(period==='day'?'D':period==='night'?'N':''));
}
