// Scan review: the difference of a scanned card's opening from the machine's previous card, with its reason
// (shared/meter-gap.mjs; owner, 7 Dec 2026, Sl. No. 12). Shown only when there is a difference, so a card whose
// readings continue looks as before. The reason travels with the draft as meterGapReasons.
import React,{useState} from 'react';
import PreviousReadings,{usePreviousReadings,useGapReasons,needsManualUnloading} from './previous-readings.jsx';
import {openingGaps} from '../shared/meter-gap.mjs';
import {bookShiftCode} from '../shared/trip-card-rules.mjs';
import {readingCardNumber} from '../shared/previous-readings.mjs';

const METERS={vehicle:[{label:'KMR',opening:'openingKmr',closing:'closingKmr'},{label:'HMR',opening:'openingHmr',closing:'closingHmr'}],lmv:[{label:'KMR',opening:'openingKmr',closing:'closingKmr'},{label:'HMR',opening:'openingHmr',closing:'closingHmr'}],equipment:[{label:'HMR',opening:'openingHmr',closing:'closingHmr'}]};

export default function ScanMeterGap({token,kind,draft,update,disabled=false}){
 const [retryAttempt,setRetryAttempt]=useState(0);
 const result=usePreviousReadings({token,kind,assetId:draft?.assetId,bookDate:draft?.bookDate,cardNumber:readingCardNumber(draft,kind),retryAttempt,retryOnTimeout:true,location:draft?.location,shift:bookShiftCode(draft?.bookShiftCode)||bookShiftCode(draft?.cardShift)||bookShiftCode(draft?.manualShift),enabled:Boolean(draft)&&Boolean(METERS[kind])});
 const list=useGapReasons(token);
 // Sl. No. 8: the previous card's open trip asks for its unloading time here when the scanned card does not begin with it.
 const unloading=kind==='vehicle'?{value:draft?.manualUnloadingTime,onChange:value=>update('manualUnloadingTime',value),trips:draft?.trips,timeMode:draft?.timeMode}:null;
 if(result.error)return <section aria-label="Previous readings"><p role="alert">Previous readings could not be loaded. Retry to check the opening meter gap.</p><button type="button" disabled={disabled} onClick={()=>setRetryAttempt(attempt=>attempt+1)}>Retry previous readings</button></section>;
 if(!draft||!METERS[kind]||!result.key||(!openingGaps(kind,draft,result.previous).length&&!Object.keys(result.unknown||{}).length&&!needsManualUnloading(result,unloading)))return null;
 return <PreviousReadings result={result} meters={METERS[kind]} values={draft} onUse={update} disabled={disabled} gap={{kind,reasons:list.reasons,value:draft.meterGapReasons,onChange:value=>update('meterGapReasons',value)}} unloading={unloading}/>;
}
