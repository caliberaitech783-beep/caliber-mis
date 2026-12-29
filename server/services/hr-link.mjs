// The line from Pulse-II to HR Pulse's server (asked 29 Dec 2026: "many users will be working at the same time, so the
// connection between Pulse-II and HR Pulse should hold up under that load").
//
// Every call Pulse-II makes to HR Pulse goes through one line:
//  - the same read asked again while it is still running is answered by that one request (several people opening
//    rosters of one month all need the month's leave, punches and Final Attendance of every site);
//  - at most `atOnce` requests are with HR Pulse at a time; the others wait their turn, in arrival order, and one that
//    has waited `waitMs` is given up, as a request HR Pulse did not answer is;
//  - what each kind of call took and how it ended is counted for /api/health (`hrLink`).
// Nothing is kept after a request ends: an answer is never older than the request that fetched it.
export const HR_LINK_AT_ONCE=6;
export const HR_LINK_WAIT_MS=30_000;
export const hrLinkAtOnce=value=>{const n=Number(value);return Number.isInteger(n)&&n>=1&&n<=20?n:HR_LINK_AT_ONCE;};

const bodyText=async response=>{
 try{return typeof response.text==='function'?await response.text():JSON.stringify(await response.json());}
 catch{return '';}
};

export function createHrLink({atOnce=hrLinkAtOnce(process.env.HR_LINK_AT_ONCE),waitMs=HR_LINK_WAIT_MS,now=Date.now}={}){
 let running=0,turnedAway=0,longestWaitMs=0;
 const waiting=[],reads=new Map(),kinds=new Map();
 const kind=name=>{let k=kinds.get(name);if(!k){k={calls:0,shared:0,failed:0,lastMs:0,slowestMs:0,lastStatus:0,lastError:'',lastAt:''};kinds.set(name,k);}return k;};
 const turn=()=>{
  if(running<atOnce){running++;return Promise.resolve();}
  return new Promise((resolve,reject)=>{
   const entry={at:now(),resolve};
   entry.timer=setTimeout(()=>{const i=waiting.indexOf(entry);if(i>=0)waiting.splice(i,1);turnedAway++;reject(new Error('HR Pulse line is full'));},waitMs);
   entry.timer.unref?.();
   waiting.push(entry);
  });
 };
 // The place goes straight to the next in line, so `running` never passes `atOnce`.
 const done=()=>{
  const next=waiting.shift();
  if(!next){running--;return;}
  clearTimeout(next.timer);longestWaitMs=Math.max(longestWaitMs,now()-next.at);next.resolve();
 };
 // → {status, ok, text}; throws when HR Pulse did not answer in time or the line stayed full.
 async function send(request,name,url,init,timeoutMs){
  const k=kind(name);k.calls++;
  let started=now();
  try{
   await turn();started=now();
   let answer;
   try{
    const response=await request(url,{...init,redirect:'error',signal:AbortSignal.timeout(timeoutMs)});
    answer={status:response.status,ok:Boolean(response.ok),text:await bodyText(response)};
   }finally{done();}
   k.lastStatus=answer.status;k.lastError=answer.ok?'':'HTTP '+answer.status;if(!answer.ok)k.failed++;
   return answer;
  }catch(error){
   k.failed++;k.lastStatus=0;k.lastError=String(error?.name==='TimeoutError'?'no answer in '+Math.round(timeoutMs/1000)+' s':error?.message||error).slice(0,120);
   throw error;
  }finally{
   k.lastMs=now()-started;k.slowestMs=Math.max(k.slowestMs,k.lastMs);k.lastAt=new Date(now()).toISOString();
  }
 }
 return {
  send,
  // A read: the same address asked again while its request is running takes that request's answer.
  read(request,name,url,init,timeoutMs){
   const key=String(url),held=reads.get(key);
   if(held){kind(name).shared++;return held;}
   const mine=send(request,name,url,init,timeoutMs).finally(()=>{if(reads.get(key)===mine)reads.delete(key);});
   reads.set(key,mine);
   return mine;
  },
  status:()=>({atOnce,running,waiting:waiting.length,longestWaitMs,turnedAway,
   calls:Object.fromEntries([...kinds].sort(([a],[b])=>a.localeCompare(b)).map(([name,k])=>[name,{...k}]))}),
 };
}

// The one line of this server to the real HR Pulse.
let shared=null;
export const sharedHrLink=()=>shared??=createHrLink();
