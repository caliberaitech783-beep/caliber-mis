// Scope sharing to simultaneous reads with the same authorisation. Never retain
// completed responses or let a write join a read that started before it.
export function concurrentReads(){
 const pending=new Map();
 return {
  clear:()=>pending.clear(),
  run(key,read){
   if(pending.has(key))return pending.get(key);
   const job=Promise.resolve().then(read).finally(()=>{if(pending.get(key)===job)pending.delete(key)});
   pending.set(key,job);
   return job;
  }
 };
}

// Optional request counters. Preserve pg's callback, event and promise contracts.
// Times include driver queueing and can overlap across parallel connections.
export function observeCheckout(client,stats,waitMs,now=()=>performance.now()){
 if(!stats||typeof client.query!=='function')return ()=>{};
 stats.checkouts++; stats.waitMs+=waitMs;
 const original=client.query;
 client.query=function(...args){
  const start=now();
  stats.queries++;
  const finish=()=>{const ms=now()-start;stats.queryMs+=ms;stats.longestMs=Math.max(stats.longestMs,ms)};
  const cb=args.at(-1);
  if(typeof cb==='function')args[args.length-1]=function(...values){finish();return cb.apply(this,values)};
  const result=original.apply(this,args);
  if(typeof cb!=='function'&&typeof result?.then==='function')result.then(finish,finish);
  return result;
 };
 return ()=>{client.query=original};
}
export const requestMetrics=()=>({checkouts:0,queries:0,queryMs:0,waitMs:0,longestMs:0});
export function timingHeader(duration,stats){
 const base='app;dur='+duration.toFixed(1);
 return stats?base+', pool;dur='+stats.waitMs.toFixed(1)+', db;dur='+stats.queryMs.toFixed(1)+', longest;dur='+stats.longestMs.toFixed(1)+', queries;desc="'+stats.queries+'"':base;
}
