// Previous readings of the card's machine (7 Dec 2026, shared/previous-readings.mjs). A new card opens at the reading
// the machine's previous card closed at: a blank opening is filled with it, and a typed opening that differs is shown
// beside the previous closing with one button to use that closing. Used on the VLB, LMV, DLB and ELB manual screens.
import React,{useEffect,useRef,useState} from 'react';
import './previous-readings.css';
import {isUnloadingOnlyTrip} from '../shared/trip-card-rules.mjs';
import {readingSuggestion} from '../shared/reading-suggestion.mjs';
import {savedReadingJump} from '../shared/reading-jump.mjs';
import {openingFills} from '../shared/opening-fill.mjs';
import {openingGaps,shownGap,gapLimit,gapTolerance,OTHER_REASON,DEFAULT_GAP_REASONS,GAP_REMARK_MIN} from '../shared/meter-gap.mjs';

const SHIFT_LABEL={S1:'Shift I',S2:'Shift II',S3:'Shift III',D:'Day',N:'Night'};
const blank=value=>value===null||value===undefined||String(value).trim()==='';
const same=(a,b)=>!blank(a)&&!blank(b)&&Number.isFinite(Number(a))&&Math.round(Number(a)*1000)===Math.round(Number(b)*1000);
const shown=value=>blank(value)?'—':String(Number(Number(value).toFixed(3)));
const day=date=>/^\d{4}-\d{2}-\d{2}$/.test(String(date))?date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(0,4):String(date||'');
const cardName=card=>[day(card.date),SHIFT_LABEL[card.shift]].filter(Boolean).join(' · ');
const EMPTY={loading:false,error:'',cards:[],previous:{},unknown:{},openTrip:null,key:''};

// Reads the previous cards of one machine before a date and shift. `enabled` false (a saved card, no machine yet)
// reads nothing.
export function usePreviousReadings({token,kind,assetId,bookDate,shift,location,excludeId,cardNumber='',enabled=true,siteBatchEdit=false,retryAttempt=0,retryOnTimeout=false}){
 const [result,setResult]=useState(EMPTY),[refresh,setRefresh]=useState(0);
 useEffect(()=>{const update=()=>{if(document.visibilityState!=='hidden')setRefresh(value=>value+1)};window.addEventListener('focus',update);document.addEventListener('visibilitychange',update);return()=>{window.removeEventListener('focus',update);document.removeEventListener('visibilitychange',update)};},[]);
 const ready=enabled&&/^\d+$/.test(String(assetId||''))&&/^\d{4}-\d{2}-\d{2}$/.test(String(bookDate||''))&&Boolean(location);
 const key=ready?[kind,assetId,bookDate,shift||'',location,excludeId||'',cardNumber].join('|'):'';
 useEffect(()=>{
  if(!key){setResult(EMPTY);return undefined;}
  const controller=new AbortController();
  const signal=!retryOnTimeout?controller.signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]);
  const query=new URLSearchParams({kind,assetId:String(assetId),bookDate,location,...(shift?{shift}:{}),...(excludeId?{excludeId:String(excludeId)}:{}),...(cardNumber?{cardNumber}:{}),...(siteBatchEdit?{siteBatchEdit:'1'}:{})});
  setResult(current=>current.key===key?{...current,loading:true}:{...EMPTY,loading:true});
  fetch('/api/log-book-previous-readings?'+query,{signal,cache:'no-store',headers:{Authorization:'Bearer '+token}})
   .then(async response=>{const body=await response.json().catch(()=>({}));if(!response.ok)throw Error(body.error||'Could not read the previous readings.');return body;})
   .then(body=>{if(!controller.signal.aborted)setResult({loading:false,error:'',cards:body.cards||[],previous:body.previous||{},unknown:body.unknown||{},openTrip:body.openTrip||null,key});})
   .catch(error=>{if(!controller.signal.aborted)setResult({...EMPTY,error:error.message});});
  return()=>controller.abort();
 },[key,token,refresh,retryAttempt,retryOnTimeout]);
 return result;
}

// Fills each blank opening once per answer, so a reading the user then clears or types is left alone. An opening
// filled for one machine follows the next machine chosen (shared/opening-fill.mjs): it is not left on the card.
export function useOpeningFromPrevious(result,values,fill,fields=[]){
 const done=useRef(''),filled=useRef({}),machine=useRef('');
 useEffect(()=>{
  // No machine chosen (not a wait for the answer, not a failed read): the next machine is the card's first.
  if(!result.key){done.current='';if(!result.loading&&!result.error)machine.current='';return;}
  if(done.current===result.key)return;
  done.current=result.key;
  // key: kind|assetId|date|shift|location|excludeId. Another machine replaces every opening of the screen.
  const asset=result.key.split('|')[1]||'',machineChanged=fields.length>0&&Boolean(machine.current)&&machine.current!==asset;
  machine.current=asset;
  const next=openingFills(result.previous,values,filled.current,{machineChanged,fields});
  filled.current=next.filled;
  for(const [field,value] of Object.entries(next.write))fill(field,value);
 },[result.key,result.loading,result.error,result.previous]);
}

// The list of reasons for a difference from the previous card (shared/meter-gap.mjs), read once per page.
let reasonListRead=null;
export function useGapReasons(token){
 const [list,setList]=useState({reasons:[...DEFAULT_GAP_REASONS],canEdit:false});
 useEffect(()=>{
  let live=true;
  reasonListRead=reasonListRead||fetch('/api/log-book-meter-gap-reasons',{cache:'no-store',headers:{Authorization:'Bearer '+token}}).then(response=>response.ok?response.json():null).catch(()=>null);
  reasonListRead.then(body=>{if(!body)reasonListRead=null;else if(live&&Array.isArray(body.reasons))setList(body);});
  return()=>{live=false};
 },[token]);
 return list;
}
export const forgetGapReasons=()=>{reasonListRead=null};

// The difference of one opening from the previous closing, with its reason (owner, 7 Dec 2026, Sl. No. 12).
// gap: {kind, reasons:[...], value:{Hmr:{reason,remark}}, onChange(next)}.
function GapReason({line,gap,disabled}){
 const entry=gap.value?.[line.meter]||{reason:'',remark:''};
 const set=patch=>gap.onChange({...(gap.value||{}),[line.meter]:{...entry,...patch}});
 const choices=[...gap.reasons,OTHER_REASON];
 if(line.overLimit&&gap.kind==='vehicle')return <span role="alert" className="previous-readings-gap">Difference {shownGap(line.difference)} {line.unit}: more than {gapLimit(line.meter)} {line.unit}, so a reason cannot pass it. Correct the reading, or ask for meter fault approval.</span>;
 return <span className="previous-readings-gap">
  <strong>Difference {shownGap(line.difference)} {line.unit}</strong>
  <label>Reason for the difference *<select value={choices.includes(entry.reason)?entry.reason:''} disabled={disabled} onChange={event=>set({reason:event.target.value})}><option value="">Choose the reason</option>{choices.map(reason=><option key={reason} value={reason}>{reason}</option>)}</select></label>
  {(entry.reason===OTHER_REASON||entry.remark)&&<label>Remark{entry.reason===OTHER_REASON?' * (at least '+GAP_REMARK_MIN+' letters)':''}<input type="text" maxLength={300} value={entry.remark||''} disabled={disabled} onChange={event=>set({remark:event.target.value})}/></label>}
  {entry.reason&&entry.reason!==OTHER_REASON&&!entry.remark&&<button type="button" disabled={disabled} onClick={()=>set({remark:' '})}>Add a remark</button>}
  {line.overLimit&&<small>More than {gapLimit(line.meter)} {line.unit}: check the reading again before saving.</small>}
 </span>;
}

// The previous card's trip that was loaded and never unloaded (owner, 7 Dec 2026, Sl. No. 8): when this card does not
// begin with that unloading, MIS types the time here and the save makes it the card's first row.
// unloading: {value, onChange(time), trips, timeMode}.
const filledTime=value=>!blank(value);
export const cardStartsWithUnloading=trips=>{const first=(trips||[]).find(row=>row&&(filledTime(row.loadingTime)||filledTime(row.unloadingTime)));return Boolean(first&&isUnloadingOnlyTrip(first));};
export const needsManualUnloading=(result,unloading)=>Boolean(unloading&&result?.openTrip&&unloading.timeMode!=='without'&&!cardStartsWithUnloading(unloading.trips));
function ManualUnloading({open,unloading,disabled}){
 return <div className="previous-readings-unloading" role="group" aria-label="Manual unloading time">
  <p><strong>{open.bookNo} ({day(open.bookDate)}, {open.shift})</strong> ends with trip {open.row} loaded at {open.loadingTime}{open.equipmentName?' by '+open.equipmentName:''} and never unloaded ({open.tripCount} trip{open.tripCount===1?'':'s'}).</p>
  <p>If the unloading time is written on this card, enter it as the first trip row (unloading time only). If it is not on the card, type it here:</p>
  <label>Manual unloading time (not on the card)<input type="time" value={String(unloading.value||'').slice(0,5)} disabled={disabled} onChange={event=>unloading.onChange(event.target.value)}/></label>
  {unloading.value&&<small>On saving, this becomes the card's first row: unloading at {String(unloading.value).slice(0,5)}, marked as entered by MIS.</small>}
 </div>;
}

// meters: [{label:'KMR',opening:'openingKmr',closing:'closingKmr'}]; values: the card's own readings by field.
// gap (optional): the difference and reason entry, see GapReason.
export default function PreviousReadings({result,meters,values,onUse,door,disabled=false,gap=null,unloading=null}){
 // The reasons belong to one machine, date and shift: another one starts with none.
 const reasonsFor=useRef(result.key);
 useEffect(()=>{if(reasonsFor.current&&reasonsFor.current!==result.key&&gap?.value&&Object.keys(gap.value).length)gap.onChange({});reasonsFor.current=result.key;},[result.key]);
 if(!result.key&&!result.loading&&!result.error)return null;
 const gaps=gap?openingGaps(gap.kind,values,result.previous):[];
 return <section className="logbook-section previous-readings" aria-label="Previous readings">
  <div className="logbook-section-title"><h2>Previous readings</h2><span>{door?'Last saved cards of '+door:'Last saved cards of this machine'}</span></div>
  {result.loading&&<p role="status">Reading the previous cards…</p>}
  {result.error&&<p role="alert">{result.error}</p>}
  {needsManualUnloading(result,unloading)&&<ManualUnloading open={result.openTrip} unloading={unloading} disabled={disabled}/>}
  {result.key&&!result.cards.length&&<p>No earlier card is saved for this machine. Type the opening reading from the card.</p>}
  {result.cards.length>0&&<><div className="logbook-table-wrap"><table className="logbook-table previous-readings-table">
   <thead><tr><th>Date · shift</th><th>Book number</th><th>Site</th>{meters.map(meter=><React.Fragment key={meter.opening}><th>Opening {meter.label}</th><th>Closing {meter.label}</th></React.Fragment>)}</tr></thead>
   <tbody>{result.cards.map((card,index)=><tr key={card.id} className={index===0?'previous-readings-latest':undefined}><td>{cardName(card)}{index===0&&<small> Previous card of this machine</small>}</td><td>{card.sourceKind==='lmv'?'LMV · ':card.sourceKind==='vehicle'?'VLB · ':''}{card.bookNo}</td><td>{card.site}</td>{meters.map(meter=><React.Fragment key={meter.opening}><td>{shown(card.readings[meter.opening])}</td><td>{shown(card.readings[meter.closing])}</td></React.Fragment>)}</tr>)}</tbody>
  </table></div>
  <ul className="previous-readings-compare">{meters.map(meter=>{
   const previous=result.previous[meter.opening],own=values[meter.opening];
   const lost=result.unknown?.[meter.opening];
   if(!previous)return <li key={meter.opening}><strong>Opening {meter.label}</strong><span>{lost?lost.bookNo+' ('+cardName(lost)+') was saved under a meter fault approval with no usable closing '+meter.label+': there is nothing to compare with. Take the reading from this card.':'No previous closing is saved.'}</span></li>;
   const match=same(own,previous.value);
   // Sl. No. 3: the same digits meet the previous closing once the decimal point is moved or a lost leading digit is put back.
   const jump=match||blank(own)?null:savedReadingJump({meter:meter.opening.slice(7),opening:own,cards:result.cards});
   const read=match||blank(own)||jump?null:readingSuggestion({meter:meter.opening.slice(7),opening:own,closing:values[meter.closing],previousClosing:previous.value});
   return <li key={meter.opening} className={blank(own)?undefined:match?'previous-readings-match':'previous-readings-mismatch'}>
    <strong>Opening {meter.label}</strong><span>On this card: {shown(own)}</span><span>Previous closing: {shown(previous.value)} ({previous.bookNo})</span>
    {blank(own)?<span>Not entered</span>:match?<span>Matches</span>:<span role="alert">Does not match</span>}
    {jump&&<span className="previous-readings-jump" role="alert">The saved cards may be wrong, not this one: {jump.card.bookNo} opened at {shown(jump.to)} although {jump.before.bookNo} closed at {shown(jump.from)}, and this card continues from the earlier figures. Check the paper of {jump.card.bookNo} and the cards saved after it, and correct them first, oldest first.</span>}
    {gap&&!blank(own)&&!match&&!jump&&(gaps.find(line=>line.field===meter.opening)?<GapReason line={gaps.find(line=>line.field===meter.opening)} gap={gap} disabled={disabled}/>:<span>Within {gapTolerance('Kmr')} km: no reason needed</span>)}
    {read&&<span className="previous-readings-suggestion" role="status">Possibly read wrongly from the card: with {read.how}, the opening is {read.opening}{read.closing?' and the closing '+read.closing:''}. Check the card.</span>}
    {read&&!disabled&&<button type="button" onClick={()=>{onUse(meter.opening,read.opening);if(read.closing)onUse(meter.closing,read.closing);}}>Use {read.opening}{read.closing?' and '+read.closing:''} (as on the card)</button>}
    {!match&&!jump&&!disabled&&<button type="button" onClick={()=>onUse(meter.opening,String(previous.value))}>Use {shown(previous.value)} as opening</button>}
   </li>;
  })}</ul></>}
 </section>;
}
