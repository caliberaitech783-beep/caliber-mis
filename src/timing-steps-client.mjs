// Trip Timing & Gap and Loading (Chart) ask the server for the steps that are open (owner, 3 Dec 2026), as the twelve
// Operations step reports do: POST /api/reports/timing/steps (server/routes/timing-steps-api.mjs) answers each press from
// the reading of the dates it already holds (read at 4 a.m., or at the first open), instead of the browser downloading
// every card of the dates and working the steps out itself.
//
// One press at a time: a new press stops the one before it, and the step on screen stays until the next answer comes,
// so a person who presses quickly never sees an older answer arrive after a newer one.
import {useEffect,useRef,useState} from 'react';
import {formatDuration} from './report-load-clock.mjs';
// A list that appears twice in a step view comes once from the server; it is put back in both places here.
import {restoreView} from '../shared/timing-view-pack.mjs';

export const TIMING_FILTER_KEYS=['site','shift','asset','employee','workOrder','loading'];
const STEPS_URL='/api/reports/timing/steps';
const callFetch=(...args)=>fetch(...args);

// The body of one press. The server applies Trip Timing's approved exception times itself; the screen only says which
// view it wants, and only the standard view is sent ('approved' is the default). The "All rows" tab asks for the rows,
// and only that tab does.
export function timingStepsBody({id,filters,state,view='approved',options=false,fresh=false}){
 return {id,from:filters.from,to:filters.to,filters:Object.fromEntries(TIMING_FILTER_KEYS.map(k=>[k,String(filters[k]||'')])),state,
  ...(id==='timing'&&view==='standard'?{view:'standard'}:{}),...(state?.mode==='rows'?{rows:true}:{}),
  ...(options?{options:true}:{}),...(fresh?{fresh:true}:{})};
}

export async function askTimingSteps(body,{token,signal,fetchImpl=callFetch}={}){
 const response=await fetchImpl(STEPS_URL,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify(body),signal});
 const answer=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(answer.error||'Report data unavailable ('+response.status+')');
 return answer;
}

// The "All trip rows" / "All machines list" table of the dates and filters.
export async function fetchTimingRows({id,filters,token,signal,fetchImpl=callFetch}){
 const answer=await askTimingSteps(timingStepsBody({id,filters,state:{mode:'rows'}}),{token,signal,fetchImpl});
 return answer.rows||{columns:[],rows:[],note:''};
}

const EMPTY={view:null,answered:null,answeredView:'approved',answeredFilters:'',totals:null,options:null,rows:null,stats:null,exceptions:[],pulseBreakdownsError:'',busy:false,error:'',startedAt:0,loadMs:0};

// The presses without React: press() stops the press before it; only the newest press's answer or error is kept.
// Resolves true when its answer was kept.
export function createStepsAsker({ask=askTimingSteps,onChange=()=>{},now=()=>Date.now()}={}){
 let state=EMPTY,controller=null;
 const set=next=>{state={...state,...next};onChange(state);};
 return {
  get state(){return state;},
  press({filtersKey,state:asked,body,token}){
   controller?.abort();
   const mine=controller=new AbortController(),startedAt=now();
   set({busy:true,error:'',startedAt});
   return ask(body,{token,signal:mine.signal}).then(answer=>{
    if(mine!==controller)return false;
    controller=null;
    set({view:restoreView(answer.view??null),answered:asked,answeredView:body?.view==='standard'?'standard':'approved',answeredFilters:filtersKey,totals:answer.totals||null,options:answer.options||state.options,
     rows:answer.rows||null,stats:answer.stats||null,exceptions:Array.isArray(answer.exceptions)?answer.exceptions:[],pulseBreakdownsError:answer.pulseBreakdownsError||'',busy:false,
     // The time of opening the report (the press that asks for the filter choices), not of each step after it.
     loadMs:body?.options||!state.loadMs?now()-startedAt:state.loadMs});
    return true;
   },error=>{
    if(mine!==controller)return false;
    controller=null;
    set({busy:false,error:error?.message||String(error)});
    return false;
   });
  },
  stop(){const c=controller;controller=null;c?.abort();if(state.busy)set({busy:false});}
 };
}

// What the report's header says after an answer: how long it took, and whether the reading was ready (read at 4 a.m. or
// by someone before) or some mine-days were read now because a card was saved after their piece was made.
// The server sends the time as ISO text; a number of milliseconds is read too. A time it cannot read gives ''.
const istClock=value=>{
 const ms=typeof value==='number'?value:Date.parse(String(value||''));
 return Number.isFinite(ms)?new Date(ms+330*60000).toISOString().slice(11,16):'';
};
export function servedLoadText(stats,ms){
 if(!stats)return '';
 const took='loaded in '+formatDuration(ms),since=stats.held?istClock(stats.readySince):'';
 if(since)return took+' · ready since '+since;
 if(stats.built>0)return took+' · '+stats.built+' mine-day'+(stats.built===1?'':'s')+' updated now';
 return took;
}

// The shape of a view: the two delay views of Trip Timing share one; Overlaps, each Loading tab and the rows have their own.
// A screen shows a view only when it is of the kind of the step on screen.
export function stepKind(id,state){
 const mode=state?.mode;
 if(!mode)return '';
 if(id==='timing')return mode==='overlaps'||mode==='rows'?mode:'delay';
 return mode;
}

// While the next answer is on its way the screen keeps the answer it has, but only the steps that still hold for what is
// open now: `levels` lists, from the top, what each step was opened with in the answer and now ([was, now], or a list of
// them for a step opened by two choices); the answer holds down to the first step opened differently.
const stepValue=value=>JSON.stringify(value??null,(_key,x)=>x===''||x===undefined?null:x);
export const sameStep=(was,now)=>stepValue(was)===stepValue(now);
export function agreedLevel(levels){
 let level=1;
 for(const pair of levels){
  const pairs=Array.isArray(pair[0])?pair:[pair];
  if(!pairs.every(([was,now])=>sameStep(was,now)))break;
  level++;
 }
 return level;
}

// useTimingSteps: the presses of one report screen. `state` is what the screen has open (null until it says), `view`
// 'approved' (default) or 'standard' for Trip Timing's exception times. The filter choices are asked when the dates or filters
// change or Refresh is pressed; Refresh also asks the server to read the dates again.
export function useTimingSteps({id,filters,state,view='approved',token,reload=0,enabled=true}){
 const [answer,setAnswer]=useState(EMPTY);
 const asker=useRef(null);
 if(!asker.current)asker.current=createStepsAsker({onChange:setAnswer});
 const optionsFor=useRef(''),lastReload=useRef(reload),freshPending=useRef(false);
 const filtersKey=JSON.stringify([id,filters.from,filters.to,...TIMING_FILTER_KEYS.map(k=>filters[k]||'')]);
 const stateKey=JSON.stringify(state??null),viewKey=id==='timing'&&view==='standard'?'standard':'approved';
 useEffect(()=>{
  if(!enabled||!state)return undefined;
  if(lastReload.current!==reload){lastReload.current=reload;freshPending.current=true;}
  const fresh=freshPending.current,optionsKey=filtersKey+'|'+reload,options=optionsFor.current!==optionsKey;
  asker.current.press({filtersKey,state,body:timingStepsBody({id,filters,state,view,options,fresh}),token})
   .then(kept=>{if(!kept)return;if(options)optionsFor.current=optionsKey;if(fresh)freshPending.current=false;});
  return ()=>asker.current.stop();
 },[enabled,filtersKey,stateKey,viewKey,token,reload]);
 return {...answer,current:answer.answeredFilters===filtersKey};
}
