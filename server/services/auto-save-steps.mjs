// Card auto-save (POST /api/scan-cards/:id/auto-save), step by step (16 Dec 2026).
//
// After the release check of 15-16 Dec 2026 card auto-save still read 4.2 s for 95 of 100 saves (limit 3 s), and the
// request's own figures named only the whole save. Each save now notes how long each of its steps took, in the order
// they run (lap), and the four reads made side by side before the transaction (part: their own times, inside "prefetch").
// The last 200 saves are kept on each server and shown on Admin › Diagnostics › Speed test as autoSaveSteps, so the step
// that is slow can be named and fixed. A save of 3 s or more is also written to the server log with its steps.
// It only measures: nothing a save checks, writes or answers changes.

const KEEP=200;
const saves=[];
export function createSaveTimer(now=()=>performance.now(),log=console.info){
 const started=now(),steps={};let last=started,ended=false;
 return {
  lap(name){const t=now();steps[name]=Math.round((steps[name]||0)+t-last);last=t;},
  async part(name,work){const t=now();try{return await work;}finally{steps['prefetch.'+name]=Math.round(now()-t);}},
  done(outcome){
   if(ended)return;ended=true;
   const ms=Math.round(now()-started);
   saves.push({at:Date.now(),ms,outcome,steps});if(saves.length>KEEP)saves.shift();
   if(ms>=3000)log(JSON.stringify({event:'scan_auto_save_timing',outcome,durationMs:ms,steps}));
  },
 };
}
const p95=list=>{if(!list.length)return 0;const sorted=[...list].sort((a,b)=>a-b);return sorted[Math.min(sorted.length-1,Math.ceil(sorted.length*0.95)-1)];};
const median=list=>{if(!list.length)return 0;const sorted=[...list].sort((a,b)=>a-b);return sorted[Math.floor(sorted.length/2)];};
export function autoSaveStepStats(){
 const names=[...new Set(saves.flatMap(save=>Object.keys(save.steps)))];
 const outcomes={};for(const save of saves)outcomes[save.outcome]=(outcomes[save.outcome]||0)+1;
 return {saves:saves.length,outcomes,medianMs:median(saves.map(s=>s.ms)),p95Ms:p95(saves.map(s=>s.ms)),
  steps:Object.fromEntries(names.map(name=>{const list=saves.map(s=>s.steps[name]).filter(Number.isFinite);return [name,{medianMs:median(list),p95Ms:p95(list),maxMs:list.length?Math.max(...list):0}];})),
  slowest:[...saves].sort((a,b)=>b.ms-a.ms).slice(0,5).map(s=>({at:new Date(s.at).toISOString(),ms:s.ms,outcome:s.outcome,steps:s.steps}))};
}
export function resetAutoSaveSteps(){saves.length=0;}
