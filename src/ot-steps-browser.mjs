// OT & Multiple Duties works its steps out in the browser again (owner, 6 Dec 2026: "do the same old way for loading chart
// also and all the connected report", after a drill-down did not open in front of a visitor). The screen downloads the OT
// reading of the dates once when it opens (GET /api/reports/manpower?view=ot&parts=steps: the joined answer without the
// attendance lists the steps never read) and every press after that is answered here, at once, with the step model the
// server answered with (shared/ot-steps.mjs otStepsAnswer). Nothing goes back to the server for a step, the list for the
// MIS team, the Dhruv lines or a REVIEW row's linked duties. A card saved meanwhile shows on Refresh.
//
// From 4 to 6 Dec 2026 each press asked the server (src/ot-steps-client.mjs, POST /api/reports/manpower/ot-steps); that
// way stays in place, used by no screen.
import {useEffect,useMemo,useState} from 'react';
import {otStepsAnswer,OT_LOG_BOOKS} from '../shared/ot-steps.mjs';

const RESOLUTIONS_URL='/api/reports/ot-review/resolutions';
const NO_RESOLUTIONS=[];
const callFetch=(...args)=>fetch(...args);

// The REVIEW rows checked and resolved whose cards are unchanged since (R6), as the step model takes them: [[dutyKey, row]].
// The server read them at every press; here they are read when the report opens, on Refresh and after a row is resolved.
export async function readOtResolutions({from,to,token,signal,fetchImpl=callFetch}){
 const response=await fetchImpl(RESOLUTIONS_URL+'?'+new URLSearchParams({from,to}),{headers:{Authorization:`Bearer ${token}`},signal});
 const body=response.ok?await response.json().catch(()=>({})):{};
 return (Array.isArray(body.resolutions)?body.resolutions:[]).filter(row=>row.valid).map(row=>[row.dutyKey,row]);
}

// One press, answered from the reading on this computer, in the shape the server's answer had: the steps of
// otStepsAnswer with the reading's time and notes. extra: {exceptions, dayFile, linked}, each only when asked.
export function otAnswerHere(reading,{filters,mode,logBook='',pick={},resolved=[],...extra}){
 const press={mode:mode==='shift'?'shift':'dates',from:filters.from,to:filters.to,site:String(filters.site||''),logBook:OT_LOG_BOOKS.includes(logBook)?logBook:'',
  pick:{...(pick||{})},resolved,exceptions:extra.exceptions===true,dayFile:extra.dayFile===true,linked:typeof extra.linked==='string'?extra.linked:''};
 return {...otStepsAnswer(reading,press),generatedAt:reading.generatedAt,notes:reading.notes||[]};
}

// useOtSteps: the steps of the OT & Multiple Duties screen, from `reading` (the OT answer the screen downloaded for its
// dates and filters; null until it has come). It is called on every render of the Manpower reports; only the OT tab
// turns it on (enabled). reload: Refresh pressed; again: a REVIEW row was resolved here (the resolutions are read again).
// It gives what the server asker gave (answer, answered, options, current, busy, error) and `ask`, which answers a
// one-off question (the Dhruv lines, a REVIEW row's linked duties) from the same reading. It is never busy: an answer is
// worked out as the screen draws.
export function useOtSteps({reading,filters,mode,logBook='',pick={},token,reload=0,again=0,enabled=true,exceptions=false}){
 const [resolutions,setResolutions]=useState({key:'',list:[]});
 const on=enabled&&Boolean(reading),datesKey=enabled?filters.from+'|'+filters.to+'|'+reload+'|'+again:'';
 useEffect(()=>{
  if(!datesKey)return undefined;
  const controller=new AbortController();
  // The list before stays until the new one comes, so a resolved row does not lose its mark while it is read again.
  readOtResolutions({from:filters.from,to:filters.to,token,signal:controller.signal})
   .then(list=>{if(!controller.signal.aborted)setResolutions({key:datesKey,list});},()=>{if(!controller.signal.aborted)setResolutions(held=>held.key===datesKey?held:{key:datesKey,list:[]});});
  return ()=>controller.abort();
 },[datesKey,token]);
 const sameDates=resolutions.key.split('|').slice(0,2).join('|')===filters.from+'|'+filters.to;
 const resolved=sameDates?resolutions.list:NO_RESOLUTIONS;
 const pickKey=JSON.stringify(pick||{}),site=String(filters.site||'');
 const answer=useMemo(()=>on?otAnswerHere(reading,{filters,mode,logBook,pick,resolved,exceptions}):null,
  [on,reading,filters.from,filters.to,site,mode,logBook,pickKey,resolved,exceptions]);
 const answered=answer?{mode:answer.mode,logBook:OT_LOG_BOOKS.includes(logBook)?logBook:'',pick:{...(pick||{})},exceptions:Boolean(exceptions)}:null;
 const ask=extra=>on?Promise.resolve().then(()=>otAnswerHere(reading,{filters,mode,logBook,pick,resolved,...extra})):Promise.reject(new Error('The report is still being read.'));
 return {answer,answered,options:on?reading.options||null:null,current:Boolean(answer),busy:false,error:'',stats:null,startedAt:0,loadMs:0,ask};
}
