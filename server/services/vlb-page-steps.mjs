// The VLB batch page read (GET /api/vlb-batches/:id), 12 Dec 2026.
//
// 1. pageFork: the page's reads that do not depend on each other run side by side, each on a pooled connection of its
//    own, at most `extra` beside the page's own connection. Opening a VLB batch took 2.0 s on average (3.15 s for 95 of
//    100) on the night of 11-12 Dec, against the owner's 3 s limit; on a local database the same page takes 55 ms, so
//    the time was the live database answering about 20 statements one after another. When the pool already has
//    callers waiting, the reads stay on the page's own connection: the page never takes connections a card save needs.
// 2. pageSteps: how long each step of the page read took over the last 200 reads, so the speed page names the step
//    that is still slow instead of the whole page only.

// Only a real connection pool (node-postgres: waitingCount and options.max) is forked. A pool that hands out one
// connection at a time (the test databases) would wait for the page's own connection forever, so it gets none.
export function pageFork(pool,{extra=2}={}){
 if(!pool||typeof pool.connect!=='function'||!Number.isFinite(pool.waitingCount)||!(Number(pool.options?.max)>extra))return null;
 if(process.env.MIS_VLB_PAGE_SIDE_READS==='false')return null;
 let running=0;const queue=[];
 const next=()=>{if(running<extra&&queue.length){running++;queue.shift()();}};
 return fn=>{
  if(pool.waitingCount>0)return null;
  return new Promise((resolve,reject)=>{
   queue.push(async()=>{
    let db=null;
    try{db=await pool.connect();resolve(await fn(db));}
    catch(error){reject(error);}
    finally{db?.release();running--;next();}
   });
   next();
  });
 };
}

// Runs fn on its own connection when fork allows it, else on the given client. A promise started early that is never
// awaited (an earlier step failed) must not end the process: its failure is noted here and thrown where it is awaited.
export function sideRead(fork,client,fn){
 const promise=fork?.(fn)??fn(client);
 promise.catch(()=>{});
 return promise;
}

const KEEP=200;
const reads=[];
export function createPageTimer(now=()=>performance.now()){
 const started=now(),steps={};
 return {
  async step(name,work){const t=now();try{return await work;}finally{steps[name]=Math.round((steps[name]||0)+now()-t);}},
  done(){reads.push({at:Date.now(),ms:Math.round(now()-started),steps});if(reads.length>KEEP)reads.shift();},
 };
}
const p95=list=>{if(!list.length)return 0;const sorted=[...list].sort((a,b)=>a-b);return sorted[Math.min(sorted.length-1,Math.ceil(sorted.length*0.95)-1)];};
const median=list=>{if(!list.length)return 0;const sorted=[...list].sort((a,b)=>a-b);return sorted[Math.floor(sorted.length/2)];};
export function pageStepStats(){
 const names=[...new Set(reads.flatMap(read=>Object.keys(read.steps)))];
 return {reads:reads.length,medianMs:median(reads.map(r=>r.ms)),p95Ms:p95(reads.map(r=>r.ms)),
  steps:Object.fromEntries(names.map(name=>{const list=reads.map(r=>r.steps[name]).filter(Number.isFinite);return [name,{medianMs:median(list),p95Ms:p95(list)}];}))};
}
export function resetPageSteps(){reads.length=0;}
