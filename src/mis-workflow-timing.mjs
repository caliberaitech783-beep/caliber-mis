import {workflowSamples} from '../shared/mis-workflow-targets.mjs';
// Local browser samples contain only operation names and elapsed milliseconds.
// Wait through the next paint. Skip hidden-tab time instead of reporting it as lag.
export const browserSamples=workflowSamples();
export function recordPaint(name,start){
 if(typeof document==='undefined'||document.hidden||typeof requestAnimationFrame!=='function')return;
 requestAnimationFrame(()=>requestAnimationFrame(()=>{
  if(!document.hidden)browserSamples.record(name,performance.now()-start);
 }));
}
if(typeof window!=='undefined'){
 window.misRecordPaint=recordPaint;
 if(typeof window.addEventListener==='function')window.addEventListener('load',()=>recordPaint('Website',0),{once:true});
}
