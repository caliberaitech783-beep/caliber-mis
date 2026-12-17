import {AsyncResource} from 'node:async_hooks';

export const priorities=['highest','high','normal','background'];
export function workPriority(req){
 if(!req||req.res?.writableEnded)return 3;
 const path=(req.originalUrl||req.path||'').split('?')[0].toLowerCase().replace(/\/$/,'');
 const write=['PUT','POST','PATCH','DELETE'].includes(req.method);
 if(/\/((?:generate-)?pdf|archives?|backups?|scheduled-reports?)(\/|$)|\.pdf$/.test(path))return 3;
 if(write&&(/^\/api\/(scan-cards|log-books|request-corrections?)(\/|$)/.test(path)||
    /^\/api\/scan-batches\/[^/]+\/post$/.test(path)||/\/corrections?(\/|$)/.test(path)))return 0;
 if(req.headers?.['x-mis-background']==='1'||req.query?.progress==='1'||req.query?.view==='report')return 2;
 if(/^\/api\/(?:vlb|scan|lmv|dlb|elb)-batches(?:\/[^/]+)?$/.test(path)&&
    (write||/batches\//.test(path)))return 1;
 if(write&&/^\/api\/(?:vlb|scan|lmv|dlb|elb)-batches\/[^/]+\/(?:close|reopen|(?:un)?lock(?:-\w+)?|cards|validate-context)$/.test(path))return 1;
 return 2;
}

// Schedule only new checkouts. Never interrupt an active statement, split a
// transaction, or change the role or request context of a pooled connection.
export function installWorkPriority(pool,{request,now=Date.now,graceMs=250,ageMs=1500}={}){
 const max=pool.options.max,timeout=pool.options.connectionTimeoutMillis||10000;
 const native=pool.connect.bind(pool),queues=priorities.map(()=>[]);
 const metrics=priorities.map(name=>({name,served:0,timeouts:0,maxWaitMs:0}));
 // When the pool is busy, let writes use the last slot, and batch actions
 // the one before it. Release the reservation after a short grace period
 // so nested checkouts and maintenance can always make progress.
 const limits=[max,Math.max(1,max-1),Math.max(1,max-2),Math.max(1,Math.floor(max/3))];
 // Keep existing pool diagnostics and optional side-read throttling accurate.
 // Use the public pg waitingCount accessor, without touching its internal queue.
 let proto=Object.getPrototypeOf(pool),waiting;
 while(proto&&!waiting){
  waiting=Object.getOwnPropertyDescriptor(proto,'waitingCount')?.get;
  proto=Object.getPrototypeOf(proto);
 }
 if(waiting&&!Object.hasOwn(pool,'waitingCount'))Object.defineProperty(pool,'waitingCount',{
  configurable:true,get:()=>waiting.call(pool)+queues.reduce((n,q)=>n+q.length,0)
 });
 let active=0,wake=null,draining=false,sequence=0;
 function drain(){
  if(draining)return;
  draining=true;
  clearTimeout(wake);wake=null;
  try{
   while(active<max){
    const time=now();
    let next=null,delay=Infinity;
    for(const q of queues){
     const w=q[0];if(!w)continue;
     const elapsed=time-w.at;
     if(active>=limits[w.rank]&&elapsed<graceMs){delay=Math.min(delay,graceMs-elapsed);continue}
     if(!next||(elapsed>=ageMs&&w.order<next.order))next=w;
    }
    if(!next){
     if(Number.isFinite(delay))wake=setTimeout(drain,delay);
     break;
    }
    queues[next.rank].shift();clearTimeout(next.timer);
    active++;next.run();
   }
  }finally{draining=false}
 }
 pool.connect=function prioritizedConnect(callback){
  if(!callback)return new Promise((resolve,reject)=>prioritizedConnect((err,client)=>err?reject(err):resolve(client)));
  const rank=workPriority(request()),stats=metrics[rank],q=queues[rank];
  const item={rank,at:now(),order:sequence++};
  const done=()=>{active--;drain()};
  item.run=AsyncResource.bind(()=>{
   stats.maxWaitMs=Math.max(stats.maxWaitMs,now()-item.at);
   native((error,client,release)=>{
    if(error){done();return callback(error)}
    stats.served++;
    let released=false;
    client.release=function(...args){
     if(released)return release(...args);
     released=true;
     try{return release(...args)}finally{done()}
    };
    callback(null,client,client.release);
   });
  });
  item.timer=setTimeout(()=>{
   const index=q.indexOf(item);if(index<0)return;
   q.splice(index,1);stats.timeouts++;
   callback(Object.assign(new Error('timeout exceeded when trying to connect'),{code:'ETIMEDOUT'}));
   drain();
  },timeout);
  q.push(item);drain();
 };
 return {connectionWaiting:()=>waiting?waiting.call(pool):(pool.waitingCount??0),status:()=>({active,max,tiers:metrics.map((m,i)=>({...m,waiting:queues[i].length}))})};
}
