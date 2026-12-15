// Seconds are displayed by the UI. All measurements and targets here are milliseconds.
export const operationLimits=Object.freeze({
 'Batch list':1000,'Open batch':2000,'Open scan batch':1500,'Scan progress':1000,
 'Card preview':1000,'Draft save':2000,'Card auto-save':2000,'Save & next':2000,
 'View report':2000,'Request correction':2000,'Lock batch':4000,
 'Close batch':5000,'Reopen batch':2000,'Dashboard':3000,'Website':2000
});
export function workflowAction(method,path,query={}){
 if(method==='GET'){
  if(/^\/api\/(vlb|scan)-batches\/?$/.test(path))return 'Batch list';
  if(/^\/api\/vlb-batches\/[^/]+\/?$/.test(path))return query.view==='report'?'View report':'Open batch';
  if(/^\/api\/scan-batches\/[^/]+\/?$/.test(path))return query.progress==='1'?'Scan progress':'Open scan batch';
  if(/^\/api\/scan-cards\/[^/]+\/image\/?$/.test(path))return 'Card preview';
  if(path==='/api/dashboard')return 'Dashboard';
 }
 if(method==='PUT'&&/^\/api\/scan-cards\/[^/]+$/.test(path))return 'Draft save';
 if(method!=='POST')return;
 if(path==='/api/log-books/card-corrections')return 'Request correction';
 if(/^\/api\/scan-cards\/[^/]+\/auto-save$/.test(path))return 'Card auto-save';
 const action=path.match(/^\/api\/vlb-batches\/[^/]+\/(close|reopen|lock-vlb|lock-lmv|lock-dlb)$/)?.[1];
 if(action)return action==='close'?'Close batch':action==='reopen'?'Reopen batch':'Lock batch';
}
export function workflowSamples({now=Date.now,onSlow=()=>{}}={}){
 const history=new Map(),lastAlert=new Map(),windowMs=30*60*1000;
 const current=(name,time)=>(history.get(name)||[]).filter(s=>s.at>time-windowMs);
 function summarise(name,rows){
  const limit=operationLimits[name],count=rows.length;
  const percentile=key=>Math.round(rows.map(r=>r[key]||0).sort((a,b)=>a-b)[Math.ceil(.95*count)-1]);
  const failures=rows.filter(r=>r.failed).length;
  const within=rows.filter(r=>!r.failed&&r.ms<=limit).length;
  return {name,count,limit,p95:percentile('ms'),wait:percentile('waitMs'),db:percentile('queryMs'),queries:percentile('queries'),failures,within,
   worst:Math.round(Math.max(...rows.map(r=>r.ms))),average:Math.round(rows.reduce((a,r)=>a+r.ms,0)/count),
   slow:count>=20&&within/count<.95};
 }
 return {
  record(name,ms,failed=false,stats={}){
   if(!Object.hasOwn(operationLimits,name)||!Number.isFinite(ms)||ms<0)return;
   const time=now(),rows=current(name,time).slice(-199);
   rows.push({at:time,ms,failed,queries:stats.queries,queryMs:stats.queryMs,waitMs:stats.waitMs});
   history.set(name,rows);
   if(rows.length>=20&&time-(lastAlert.get(name)??-Infinity)>=windowMs&&rows.filter(r=>r.failed||r.ms>operationLimits[name]).length>rows.length*.05){
    lastAlert.set(name,time);onSlow(summarise(name,rows));
   }
  },
  snapshot(){
   const time=now();
   return [...history.keys()].flatMap(name=>{const rows=current(name,time);return rows.length?[summarise(name,rows)]:[]});
  }
 };
}
