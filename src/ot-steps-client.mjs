// OT & Multiple Duties asks the server for the steps that are open (Stage 2b of "every report ready at 4 a.m.", 4 Dec 2026),
// as Trip Timing & Gap does (src/timing-steps-client.mjs). Until then the screen downloaded the whole OT answer of the dates
// (about 143 MB on live for a month of every site) and worked every step out itself. POST /api/reports/manpower/ot-steps
// (server/routes/ot-steps-api.mjs) answers each press from the joined reading it holds, with the step model the screen
// used (shared/ot-steps.mjs).
//
// One press at a time: a new press stops the one before it, and the steps on screen stay until the next answer comes, so a
// person who presses quickly never sees an older answer arrive after a newer one.
import {useEffect,useRef,useState} from 'react';

export const OT_FILTER_KEYS=['site','shift','batch','employee','asset'];
const STEPS_URL='/api/reports/manpower/ot-steps';
const callFetch=(...args)=>fetch(...args);
export const otFiltersKey=filters=>JSON.stringify([filters.from,filters.to,...OT_FILTER_KEYS.map(k=>String(filters[k]||''))]);

// The body of one press: the dates and filters, the sub-tab ('dates' Date by shift, 'shift' Shift-wise OT drivers), the log
// book and what is open. Each extra only when asked: the filter choices (options), a new reading of the dates (fresh, on
// Refresh), the list for the MIS team (exceptions), the Dhruv lines (dayFile), a REVIEW row's linked duties (linked).
export function otStepsBody({filters,mode,logBook='',pick={},options=false,fresh=false,exceptions=false,dayFile=false,linked=''}){
 return {from:filters.from,to:filters.to,filters:Object.fromEntries(OT_FILTER_KEYS.map(k=>[k,String(filters[k]||'')])),
  mode:mode==='shift'?'shift':'dates',logBook:logBook||'',pick:{...(pick||{})},
  ...(options?{options:true}:{}),...(fresh?{fresh:true}:{}),...(exceptions?{exceptions:true}:{}),...(dayFile?{dayFile:true}:{}),...(linked?{linked:String(linked)}:{})};
}

export async function askOtSteps(body,{token,signal,fetchImpl=callFetch}={}){
 const response=await fetchImpl(STEPS_URL,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify(body),signal});
 const answer=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(answer.error||'Report data unavailable ('+response.status+')');
 return answer;
}

// answer: the last answer kept; answered: the press it is for ({mode, logBook, pick, exceptions}); answeredFilters: its dates
// and filters. options: the filter choices, kept while the dates and filters stay.
const EMPTY={answer:null,answered:null,answeredFilters:'',options:null,stats:null,busy:false,error:'',startedAt:0,loadMs:0};

// The presses without React. The asker remembers which dates and filters it has the choices for, and whether a Refresh is
// still to be read: the first press of new dates (or after Refresh) asks the choices; the press after Refresh asks the
// server to read the dates again. A press that is stopped before its answer leaves both to the next press.
// press() resolves true when its answer was kept.
export function createOtAsker({ask=askOtSteps,onChange=()=>{},now=()=>Date.now()}={}){
 let state=EMPTY,controller=null,optionsFor='',lastReload=null,freshPending=false;
 const set=next=>{state={...state,...next};onChange(state);};
 return {
  get state(){return state;},
  press({filters,mode,logBook='',pick={},exceptions=false,reload=0,token}){
   if(lastReload!==null&&lastReload!==reload)freshPending=true;
   lastReload=reload;
   const filtersKey=otFiltersKey(filters),optionsKey=filtersKey+'|'+reload,options=optionsFor!==optionsKey,fresh=freshPending;
   const body=otStepsBody({filters,mode,logBook,pick,options,fresh,exceptions});
   controller?.abort();
   const mine=controller=new AbortController(),startedAt=now();
   set({busy:true,error:'',startedAt});
   return ask(body,{token,signal:mine.signal}).then(answer=>{
    if(mine!==controller)return false;
    controller=null;
    if(options)optionsFor=optionsKey;
    if(fresh)freshPending=false;
    set({answer,answered:{mode:body.mode,logBook:body.logBook,pick:body.pick,exceptions:Boolean(body.exceptions)},answeredFilters:filtersKey,
     options:answer.options||(state.answeredFilters===filtersKey?state.options:null),stats:answer.stats||null,busy:false,
     // The time of opening the report (the press that asks the filter choices), not of each step after it.
     loadMs:options||!state.loadMs?now()-startedAt:state.loadMs});
    return true;
   },error=>{
    if(mine!==controller)return false;
    controller=null;
    set({busy:false,error:error?.message||String(error)});
    return false;
   });
  },
  stop(){const c=controller;controller=null;c?.abort();if(state.busy)set({busy:false});},
  // The OT tab was left: the next press opens the report again (asks the choices), so the server reads the cards saved
  // meanwhile; a step press stays on the reading of its open (review of Stage 2b, 5 Dec 2026).
  forget(){optionsFor='';}
 };
}

// useOtSteps: the presses of the OT & Multiple Duties screen. It is called on every render of the Manpower reports; only
// the OT tab turns it on (enabled). reload: Refresh pressed (the dates are read again); again: ask the same steps again
// (after a REVIEW row is resolved, so its resolution shows); exceptions: the list for the MIS team is open.
export function useOtSteps({filters,mode,logBook='',pick={},token,reload=0,again=0,enabled=true,exceptions=false}){
 const [state,setState]=useState(EMPTY);
 const asker=useRef(null);
 if(!asker.current)asker.current=createOtAsker({onChange:setState});
 const filtersKey=otFiltersKey(filters),pickKey=JSON.stringify(pick||{});
 useEffect(()=>{
  if(!enabled){asker.current.forget();return undefined;}
  asker.current.press({filters,mode,logBook,pick,exceptions,reload,token});
  return ()=>asker.current.stop();
 },[enabled,filtersKey,mode,logBook,pickKey,token,reload,again,exceptions]);
 return {...state,current:state.answeredFilters===filtersKey};
}
