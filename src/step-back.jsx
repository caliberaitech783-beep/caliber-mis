// The violet Back button of a screen that opens step by step. It goes back one
// step, and while it is on screen the round back arrow in the top bar takes the
// same step (see step-back-registry.mjs).
import React,{useEffect,useRef,useState} from 'react';
import {ArrowLeft} from 'lucide-react';
import {useIsInnermostStep,useStepBackTarget} from './step-back-registry.mjs';
import {STEP_SELECTOR,showStepAbove,stepAbove,stepNumber} from './step-heading-back.js';
import './step-back.css';

export {useStepBack,useStepBackTarget} from './step-back-registry.mjs';

// onlyWhenInnermost: an outer Back (such as Back to reports) hides while the
// screen inside it shows its own Back, so only one Back is on screen.
export function StepBackButton({onBack,label='Back',className='',disabled=false,onlyWhenInnermost=false}){
  const step=useStepBackTarget(onBack);
  const innermost=useIsInnermostStep(step);
  if(onlyWhenInnermost&&onBack&&!innermost)return null;
  return <button type="button" className={('step-back-button '+className).trim()} disabled={disabled} onClick={()=>step.current?.()} title="Go back one step"><ArrowLeft aria-hidden="true"/><span>{label}</span></button>;
}

// Owner, 3 Dec 2026: the Back button on a step heading, from Step 2 onwards, beside Smart Print. Back on Step 4 takes
// the page up to Step 3 (step-heading-back.js). It closes nothing, so it is not registered with the round arrow of the
// top bar: that arrow, and the Back above Step 1, still go back one step of the report.
export function StepHeadingBack({step}){
  const usual=Number(step)-1;
  const [before,setBefore]=useState(usual);
  const button=useRef(null);
  // The button names the step it really goes to. That is the step before by number, except where a step opens straight
  // under an earlier one (Salary Processing: Step 5, the bank file, sits under Step 1), so it is read from the page.
  useEffect(()=>{
    const found=stepNumber(stepAbove(button.current?.closest(STEP_SELECTOR)));
    if(found&&found!==before)setBefore(found);
  });
  if(!(usual>=1))return null;
  return <button ref={button} type="button" className="step-back-button step-heading-back" onClick={event=>showStepAbove(event.currentTarget.closest(STEP_SELECTOR))} title={`Go up to Step ${before}`}><ArrowLeft aria-hidden="true"/><span>Back to Step {before}</span></button>;
}
