// The 22-minute trip estimate (Uptime errors 6-10, owner 30 Nov 2026). Jayant V118, 1 Nov Shift C, record 7224, trip 15:
// the paper has no unloading time; the scan filled loading + 22 minutes and Trip Timing counted that guess as an orange
// 20-30 minute delay. From now on the estimate is only a hint on the review screen: it is never put in the time field
// and never saved. Cards saved before this keep their stored estimate, and every report treats a time that still equals
// its estimate as not written: such a trip, and the gap that depends on it, is not judged.
const clock=value=>String(value??'').trim().slice(0,5);
const writtenKey=key=>'written'+key[0].toUpperCase()+key.slice(1);

// True when the row's time in `key` is the stored 22-minute estimate, not a time a person entered.
export function estimatedTime(row,key){
 const estimate=row?.timeEstimates?.[key];
 if(!estimate||estimate.hint||!clock(row[key]))return false;
 const value=clock(estimate.value);
 return clock(row[key])===value||clock(row[writtenKey(key)])===value;
}

// A trip row as it may be saved: an estimated time that nobody changed is cleared, and its estimate record goes with
// it. A hint (an estimate that was never filled in) is dropped too: it belongs to the review screen only.
export function withoutEstimatedTimes(row){
 if(!row||typeof row!=='object'||!row.timeEstimates)return row;
 const next={...row};
 for(const key of ['loadingTime','unloadingTime'])if(estimatedTime(row,key)){next[key]='';delete next[writtenKey(key)];}
 delete next.timeEstimates;
 return next;
}
