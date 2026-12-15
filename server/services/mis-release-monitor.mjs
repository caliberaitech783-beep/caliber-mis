// Bounded per-instance counters. Expose only a decision, never request paths,
// logins or site names. A fresh process starts with no traffic evidence.
const targets=new Map([
 ['Open scan batch',3000],['Open batch',3000],['Card auto-save',3000],
 ['View report',5000],['Close batch',10000],['Request correction',3000]
]);
export function releaseMonitor(now=Date.now){
 const minutes=new Map();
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
  review(samples){
   let requests=0,errors=0;
   const minute=Math.floor(now()/60000);
   for(const [key,row] of minutes)if(key>minute-5){
    requests+=row.requests;errors+=row.errors;
   }
   return (errors>=5&&errors/requests>=.01)||samples.some(s=>s.count>=20&&targets.has(s.name)&&s.p95>targets.get(s.name));
  }
 };
}
