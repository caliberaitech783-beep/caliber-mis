// Previous readings of the card's machine (7 Dec 2026, shared/previous-readings.mjs). A new card opens at the reading
// the machine's previous card closed at: a blank opening is filled with it, and a typed opening that differs is shown
// beside the previous closing with one button to use that closing. Used on the VLB, LMV, DLB and ELB manual screens.
import React,{useEffect,useRef,useState} from 'react';
import './previous-readings.css';

const SHIFT_LABEL={S1:'Shift I',S2:'Shift II',S3:'Shift III',D:'Day',N:'Night'};
const blank=value=>value===null||value===undefined||String(value).trim()==='';
const same=(a,b)=>!blank(a)&&!blank(b)&&Number.isFinite(Number(a))&&Math.round(Number(a)*1000)===Math.round(Number(b)*1000);
const shown=value=>blank(value)?'—':String(Number(Number(value).toFixed(3)));
const day=date=>/^\d{4}-\d{2}-\d{2}$/.test(String(date))?date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(0,4):String(date||'');
const cardName=card=>[day(card.date),SHIFT_LABEL[card.shift]].filter(Boolean).join(' · ');
const EMPTY={loading:false,error:'',cards:[],previous:{},key:''};

// Reads the previous cards of one machine before a date and shift. `enabled` false (a saved card, no machine yet)
// reads nothing.
export function usePreviousReadings({token,kind,assetId,bookDate,shift,location,excludeId,enabled=true,siteBatchEdit=false}){
 const [result,setResult]=useState(EMPTY);
 const ready=enabled&&/^\d+$/.test(String(assetId||''))&&/^\d{4}-\d{2}-\d{2}$/.test(String(bookDate||''))&&Boolean(location);
 const key=ready?[kind,assetId,bookDate,shift||'',location,excludeId||''].join('|'):'';
 useEffect(()=>{
  if(!key){setResult(EMPTY);return undefined;}
  const controller=new AbortController();
  const query=new URLSearchParams({kind,assetId:String(assetId),bookDate,location,...(shift?{shift}:{}),...(excludeId?{excludeId:String(excludeId)}:{}),...(siteBatchEdit?{siteBatchEdit:'1'}:{})});
  setResult({...EMPTY,loading:true});
  fetch('/api/log-book-previous-readings?'+query,{signal:controller.signal,cache:'no-store',headers:{Authorization:'Bearer '+token}})
   .then(async response=>{const body=await response.json().catch(()=>({}));if(!response.ok)throw Error(body.error||'Could not read the previous readings.');return body;})
   .then(body=>{if(!controller.signal.aborted)setResult({loading:false,error:'',cards:body.cards||[],previous:body.previous||{},key});})
   .catch(error=>{if(!controller.signal.aborted)setResult({...EMPTY,error:error.message});});
  return()=>controller.abort();
 },[key,token]);
 return result;
}

// Fills each blank opening once per answer, so a reading the user then clears or types is left alone.
export function useOpeningFromPrevious(result,values,fill){
 const done=useRef('');
 useEffect(()=>{
  if(!result.key){done.current='';return;}
  if(done.current===result.key)return;
  done.current=result.key;
  for(const [field,previous] of Object.entries(result.previous))if(blank(values[field]))fill(field,String(previous.value));
 },[result.key]);
}

// meters: [{label:'KMR',opening:'openingKmr',closing:'closingKmr'}]; values: the card's own readings by field.
export default function PreviousReadings({result,meters,values,onUse,door,disabled=false}){
 if(!result.key&&!result.loading&&!result.error)return null;
 return <section className="logbook-section previous-readings" aria-label="Previous readings">
  <div className="logbook-section-title"><h2>Previous readings</h2><span>{door?'Last saved cards of '+door:'Last saved cards of this machine'}</span></div>
  {result.loading&&<p role="status">Reading the previous cards…</p>}
  {result.error&&<p role="alert">{result.error}</p>}
  {result.key&&!result.cards.length&&<p>No earlier card is saved for this machine. Type the opening reading from the card.</p>}
  {result.cards.length>0&&<><div className="logbook-table-wrap"><table className="logbook-table previous-readings-table">
   <thead><tr><th>Date · shift</th><th>Book number</th><th>Site</th>{meters.map(meter=><React.Fragment key={meter.opening}><th>Opening {meter.label}</th><th>Closing {meter.label}</th></React.Fragment>)}</tr></thead>
   <tbody>{result.cards.map((card,index)=><tr key={card.id} className={index===0?'previous-readings-latest':undefined}><td>{cardName(card)}{index===0&&<small> Previous card of this machine</small>}</td><td>{card.bookNo}</td><td>{card.site}</td>{meters.map(meter=><React.Fragment key={meter.opening}><td>{shown(card.readings[meter.opening])}</td><td>{shown(card.readings[meter.closing])}</td></React.Fragment>)}</tr>)}</tbody>
  </table></div>
  <ul className="previous-readings-compare">{meters.map(meter=>{
   const previous=result.previous[meter.opening],own=values[meter.opening];
   if(!previous)return <li key={meter.opening}><strong>Opening {meter.label}</strong><span>No previous closing is saved.</span></li>;
   const match=same(own,previous.value);
   return <li key={meter.opening} className={blank(own)?undefined:match?'previous-readings-match':'previous-readings-mismatch'}>
    <strong>Opening {meter.label}</strong><span>On this card: {shown(own)}</span><span>Previous closing: {shown(previous.value)} ({previous.bookNo})</span>
    {blank(own)?<span>Not entered</span>:match?<span>Matches</span>:<span role="alert">Does not match</span>}
    {!match&&!disabled&&<button type="button" onClick={()=>onUse(meter.opening,String(previous.value))}>Use {shown(previous.value)} as opening</button>}
   </li>;
  })}</ul></>}
 </section>;
}
