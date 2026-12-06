// The OT & Multiple Duties screen works its steps out in the browser, from the reading it downloaded once
// (src/ot-steps-browser.mjs useOtSteps; owner, 6 Dec 2026: the old way). The screen tests render ManpowerReports without
// React, so they stand the hook in with this stub: the hook's own arithmetic (otAnswerHere) on the reading the test holds
// (the screen's own data slot), with no resolution read. It is the hook as it stands once the reading has come.
import {otAnswerHere} from '../../src/ot-steps-browser.mjs';
import {OT_LOG_BOOKS} from '../../shared/ot-steps.mjs';

const notRead=()=>Promise.reject(new Error('The report is still being read.'));
export const idleOtSteps={answer:null,answered:null,options:null,stats:null,busy:false,error:'',startedAt:0,loadMs:0,current:false,ask:notRead};

// reading(): the OT reading the screen holds for the dates (or nothing yet). hook.asks keeps every one-off question
// (the Dhruv lines, a REVIEW row's linked duties), which the hook answers from the same reading.
export function otStepsStub(reading){
 const asks=[];
 const hook=({filters,mode,logBook='',pick={},enabled=true,exceptions=false})=>{
  const payload=reading();
  if(!enabled||!payload)return idleOtSteps;
  const answer=otAnswerHere(payload,{filters,mode,logBook,pick,exceptions});
  return {...idleOtSteps,answer,answered:{mode:answer.mode,logBook:OT_LOG_BOOKS.includes(logBook)?logBook:'',pick:{...(pick||{})},exceptions:Boolean(exceptions)},
   options:payload.options||null,current:true,
   ask:extra=>{asks.push(extra);return Promise.resolve().then(()=>otAnswerHere(payload,{filters,mode,logBook,pick,...extra}));}};
 };
 hook.asks=asks;
 return hook;
}
