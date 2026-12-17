// Bounded per-instance counters. Expose only a decision and its figures in fixed
// words (action names, counts, milliseconds), never request paths, logins or site
// names. A fresh process starts with no traffic evidence.
export const releaseTargets=new Map([
 ['Open scan batch',3000],['Open batch',3000],['Card auto-save',3000],
 ['View report',5000],['Close batch',10000],['Request correction',3000]
]);
export function releaseMonitor(now=Date.now){
 const minutes=new Map();
 // Server errors of the last 5 minutes.
 function errors(){
  let requests=0,errors=0;
  const minute=Math.floor(now()/60000);
  for(const [key,row] of minutes)if(key>minute-5){
   requests+=row.requests;errors+=row.errors;
  }
  return {requests,errors};
 }
 // Each site action of the release rule that ran in the last 30 minutes.
 function actions(samples){
  return samples.filter(s=>releaseTargets.has(s.name)&&s.count>0)
   .map(s=>({name:s.name,count:s.count,p95:s.p95,target:releaseTargets.get(s.name)}));
 }
 // Why the release would need a review: an empty list means it would not.
 function reasons(samples){
  const list=[],e=errors();
  if(e.errors>=5&&e.errors/e.requests>=.01)list.push(`${e.errors} of ${e.requests} requests failed with a server error in the last 5 minutes`);
  for(const s of actions(samples))if(s.count>=20&&s.p95>s.target)
   list.push(`${s.name}: 95% within ${s.p95} ms, target ${s.target} ms (${s.count} in the last 30 minutes)`);
  return list;
 }
 return {
  record(status){
   const minute=Math.floor(now()/60000);
   let bucket=minutes.get(minute);
   if(!bucket){
    for(const key of minutes.keys())if(key<=minute-5)minutes.delete(key);
    bucket={requests:0,errors:0};minutes.set(minute,bucket);
   }
   bucket.requests++;
   if(status>=500)bucket.errors++;
  },
  errors,actions,reasons,
  review(samples){return reasons(samples).length>0;},
  // The health answer's figures.
  health(samples){
   const rollbackReasons=reasons(samples);
   return {rollbackReview:rollbackReasons.length>0,rollbackReasons,rollbackActions:actions(samples),rollbackErrors:errors()};
  }
 };
}
