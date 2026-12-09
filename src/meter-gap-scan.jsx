// Scan review: the difference of a scanned card's opening from the machine's previous card, with its reason
// (shared/meter-gap.mjs; owner, 7 Dec 2026, Sl. No. 12). Shown only when there is a difference, so a card whose
// readings continue looks as before. A card dated before 2 December 2026 is not compared with its previous card (user,
// 9 Dec 2026), so the box is not shown for it and its own fields come first. The reason travels with the draft as meterGapReasons.
import React from 'react';
import PreviousReadings,{usePreviousReadings,useGapReasons,needsManualUnloading} from './previous-readings.jsx';
import {openingGaps,meterContinuityApplies} from '../shared/meter-gap.mjs';
import {bookShiftCode} from '../shared/trip-card-rules.mjs';

const METERS={vehicle:[{label:'KMR',opening:'openingKmr',closing:'closingKmr'},{label:'HMR',opening:'openingHmr',closing:'closingHmr'}],lmv:[{label:'KMR',opening:'openingKmr',closing:'closingKmr'},{label:'HMR',opening:'openingHmr',closing:'closingHmr'}],equipment:[{label:'HMR',opening:'openingHmr',closing:'closingHmr'}]};

export default function ScanMeterGap({token,kind,draft,update,disabled=false}){
 const result=usePreviousReadings({token,kind,assetId:draft?.assetId,bookDate:draft?.bookDate,location:draft?.location,shift:bookShiftCode(draft?.bookShiftCode)||bookShiftCode(draft?.cardShift)||bookShiftCode(draft?.manualShift),enabled:Boolean(draft)&&Boolean(METERS[kind])});
 const list=useGapReasons(token);
 // Sl. No. 8: the previous card's open trip asks for its unloading time here when the scanned card does not begin with it.
 const unloading=kind==='vehicle'?{value:draft?.manualUnloadingTime,onChange:value=>update('manualUnloadingTime',value),trips:draft?.trips,timeMode:draft?.timeMode}:null;
 if(!draft||!METERS[kind]||!result.key||(!(meterContinuityApplies(draft.bookDate)&&openingGaps(kind,draft,result.previous).length)&&!needsManualUnloading(result,unloading)))return null;
 return <PreviousReadings result={result} meters={METERS[kind]} values={draft} onUse={update} disabled={disabled} gap={{kind,reasons:list.reasons,value:draft.meterGapReasons,onChange:value=>update('meterGapReasons',value)}} unloading={unloading}/>;
}
