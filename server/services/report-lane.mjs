// Heavy reports (Batch Status, Manpower / OT) read every saved card in their range plus the whole
// Equipment and Employee masters, and hold a database connection while they do it. The pool has 10
// connections, and the dashboard opens two of these reports for every user. Without a limit a few
// people opening MIS fill the pool, and sign-in, card saves and every page queue behind reports.
//
// The lane keeps reports to a few connections, lets identical requests (same report, same filters,
// same site access) share one read, and reuses a finished result for a few seconds, which covers
// everyone reloading at once after a release.
// priority (24 Dec 2026): a read a person is waiting on (opening a scan entry) is started before the waiting
// background refreshes, which the screens repeat by themselves. A background read that has already waited
// priorityYieldMs is not passed again, so refreshes cannot be starved. Without priority the order is arrival order.
export function createReportLane({slots=3,cacheMs=15_000,maxCached=200,priorityYieldMs=30_000,now=()=>Date.now()}={}){
 let active=0,served=0,shared=0,cached=0;
 const queue=[],inflight=new Map(),results=new Map();
 const acquire=(signal,priority=false)=>{
  if(signal?.aborted)return Promise.reject(signal.reason);
  if(active<slots){active++;return Promise.resolve();}
  return new Promise((resolve,reject)=>{
   const ready=()=>{
    signal?.removeEventListener('abort',cancel);
    resolve();
   };
   const cancel=()=>{
    queue.splice(queue.indexOf(ready),1);
    reject(signal.reason);
   };
   ready.priority=Boolean(priority);ready.since=now();
   queue.push(ready);
   signal?.addEventListener('abort',cancel,{once:true});
  });
 };
 const takeNext=()=>{
  const first=queue[0];
  if(first&&!first.priority&&now()-first.since<priorityYieldMs){
   const ahead=queue.findIndex(waiter=>waiter.priority);
   if(ahead>0)return queue.splice(ahead,1)[0];
  }
  return queue.shift();
 };
 const release=()=>{const next=takeNext();if(next)next();else active--;};
 const remember=(key,value)=>{
  if(cacheMs<=0)return;
  const time=now();
  for(const [k,entry] of results)if(entry.until<=time)results.delete(k);
  while(results.size>=maxCached)results.delete(results.keys().next().value);
  results.set(key,{value,until:time+cacheMs});
 };
 // cache:false: the result is never kept (the Trip Timing steps keep their reading themselves, 3 Dec 2026: a kept "loaded"
 // answered for a reading the step thread had already let go, and the press failed).
 // refresh: read again now, neither taking the kept result nor joining a read already running, and keep this result in
 // their place (OT & Multiple Duties, Stage 2b, 4 Dec 2026: the step presses after a Refresh use the plan it read). A read
 // that a newer one replaced still answers its own caller, but never puts its older result back.
 async function run(key,compute,{signal,cache=true,refresh=false,priority=false,joinOnly=false}={}){
  const hit=cache&&!refresh&&results.get(key);
  if(hit&&hit.until>now()){cached++;return hit.value;}
  const running=!refresh&&inflight.get(key);
  if(running){shared++;return running;}
  // A continuation must never start another build if the first failed or expired.
  if(joinOnly)throw Object.assign(new Error('This report is no longer available. Press Refresh reports to load it again.'),{status:409});
  const job=(async()=>{
   await acquire(signal,priority);
   try{const value=await compute();served++;if(cache&&inflight.get(key)===job)remember(key,value);return value;}
   finally{release();}
  })();
  inflight.set(key,job);
  try{return await job;}finally{if(inflight.get(key)===job)inflight.delete(key);}
 }
 return {run,stats:()=>({slots,active,waiting:queue.length,served,shared,cached})};
}

// Every report request is keyed by its path, its filters and the caller's site access, so two
// people only share a result when they would have been shown exactly the same report.
export const reportKey=(path,req,extra={})=>JSON.stringify([path,req.query||{},req.logBookScope?.sites??null,extra]);

const configuredSlots=Number(process.env.REPORT_DB_SLOTS);
export const reportLane=createReportLane({slots:Number.isInteger(configuredSlots)&&configuredSlots>0?configuredSlots:3});
// Tests and callers that pass no lane get the old behaviour: no limit, no sharing.
export const directLane={run:(_key,compute)=>compute(),stats:()=>null};
