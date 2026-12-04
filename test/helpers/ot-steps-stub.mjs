// The OT & Multiple Duties screen asks the server for the steps on screen (src/ot-steps-client.mjs useOtSteps, Stage 2b,
// 4 Dec 2026). The screen tests render ManpowerReports without React, so they stand the hook in with this stub: it answers
// each render at once, from the reading the test holds (the screen's own data slot), with the model the server answers
// with (shared/ot-steps.mjs otStepsAnswer). It is the hook as it stands once the answer of the press has come.
import {otStepsAnswer} from '../../shared/ot-steps.mjs';
import {otStepsBody,otFiltersKey} from '../../src/ot-steps-client.mjs';

export const idleOtSteps={answer:null,answered:null,answeredFilters:'',options:null,stats:null,busy:false,error:'',startedAt:0,loadMs:0,current:false};

// The answer of one press, as the route sends it (the reading's generatedAt and notes with the steps).
export function otAnswerFor(payload,body){
 return {...otStepsAnswer(payload,{...body,site:body.filters.site}),generatedAt:payload.generatedAt,notes:payload.notes||[]};
}

// reading(): the whole OT answer the server holds for the dates (or nothing yet).
export function otStepsStub(reading){
 return ({filters,mode,logBook='',pick={},enabled=true,exceptions=false})=>{
  const payload=reading();
  if(!enabled||!payload)return idleOtSteps;
  const body=otStepsBody({filters,mode,logBook,pick,exceptions});
  return {...idleOtSteps,answer:otAnswerFor(payload,body),answered:{mode:body.mode,logBook:body.logBook,pick:body.pick,exceptions:Boolean(body.exceptions)},
   answeredFilters:otFiltersKey(filters),current:true};
 };
}

// askOtSteps for the one-off asks of the screen (the Dhruv lines, a REVIEW row's linked duties): answered from the same
// reading; `asked` keeps every body.
export function otAskStub(reading){
 const asked=[];
 const ask=async body=>{asked.push(body);return otAnswerFor(reading(),body);};
 ask.asked=asked;
 return ask;
}
